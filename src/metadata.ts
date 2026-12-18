import { cueReadings, spoken, type Part, type Reading } from "./japanese.ts";

export type MetadataKey = {
  language: string;
  feature: string;
  schema: number;
  fingerprint: string;
};
type Transport = (
  key: MetadataKey,
  data?: unknown,
) => Promise<{ created: boolean; data: unknown }>;
export async function readingKey(
  title: string,
  texts: string[],
): Promise<MetadataKey> {
  const bytes = new TextEncoder().encode(JSON.stringify([title, ...texts]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const fingerprint = Array.from(new Uint8Array(digest), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  return { language: "ja", feature: "furigana", schema: 1, fingerprint };
}
function invalid(): never {
  throw Error("Invalid reading data on the Bridge.");
}
export function decodeReading(
  title: string,
  texts: string[],
  raw: unknown,
): Reading {
  const data = raw as { kana: string; lines: unknown[] };
  if (
    !data ||
    typeof data.kana !== "string" ||
    data.kana.length > 4096 ||
    !Array.isArray(data.lines) ||
    data.lines.length !== texts.length
  )
    invalid();
  const lines = data.lines.map((ranges, i) => {
    const text = texts[i],
      parts: Part[] = [];
    if (!Array.isArray(ranges)) invalid();
    let cursor = 0;
    for (const range of ranges) {
      if (!Array.isArray(range) || range.length !== 3) invalid();
      const [start, end, reading] = range;
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < cursor ||
        end <= start ||
        end > text.length ||
        typeof reading !== "string" ||
        !/^[ぁ-ゖー]+$/u.test(reading) ||
        !/\p{Script=Han}/u.test(text.slice(start, end))
      )
        invalid();
      if (start > cursor) parts.push({ text: text.slice(cursor, start) });
      parts.push({ text: text.slice(start, end), reading });
      cursor = end;
    }
    if (cursor < text.length) parts.push({ text: text.slice(cursor) });
    return parts;
  });
  return { title, kana: data.kana, lines, search: lines.map(spoken).join(" ") };
}
export async function exchangeReading(
  title: string,
  texts: string[],
  send: Transport,
  active: () => boolean,
  local?: Reading,
) {
  const key = await readingKey(title, texts);
  if (!active()) return;
  const payload = local
    ? {
        kana: local.kana,
        lines: local.lines.map((parts, i) =>
          cueReadings(texts[i], parts, Infinity),
        ),
      }
    : undefined;
  const result = await send(key, payload);
  if (!active()) return;
  if (result.data === null && !local) return;
  return {
    reading: decodeReading(title, texts, result.data),
    created: result.created,
  };
}
