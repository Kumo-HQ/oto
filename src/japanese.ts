export type Part = { text: string; reading?: string };
export type Reading = {
  title: string;
  kana: string;
  lines: Part[][];
  search: string;
};
export type Preference = "auto" | "on" | "off";
export function hiragana(text: string) {
  return text
    .normalize("NFKC")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
}
export function japanese(text: string, mode: Preference = "auto") {
  return (
    mode === "on" ||
    (mode === "auto" &&
      /[ぁ-ゖァ-ヺ][\s\S]*[ぁ-ゖァ-ヺ]/u.test(text.normalize("NFKC")))
  );
}
export function splitReading(text: string, raw?: string): Part[] {
  if (!raw || !/\p{Script=Han}/u.test(text)) return [{ text }];
  const reading = hiragana(raw),
    surface = hiragana(text);
  if (surface.length !== text.length || !/^[ぁ-ゖー]+$/u.test(reading))
    return [{ text }];
  let left = 0,
    right = 0;
  while (left < surface.length && surface[left] === reading[left]) left++;
  while (
    right < surface.length - left &&
    surface.at(-1 - right) === reading.at(-1 - right)
  )
    right++;
  const middle = text.slice(left, text.length - right);
  const kana = reading.slice(left, reading.length - right);
  if (!kana) return [{ text }];
  return [
    { text: text.slice(0, left) },
    { text: middle, reading: kana },
    { text: text.slice(text.length - right) },
  ].filter((p) => p.text);
}
export function annotate(
  text: string,
  tokenize: (s: string) => { surface_form: string; reading?: string }[],
) {
  if (!/\p{Script=Han}/u.test(text) || text.length > 1200) return [{ text }];
  const parts = tokenize(text).flatMap((t) =>
    splitReading(t.surface_form, t.reading),
  );
  return parts.map((p) => p.text).join("") === text ? parts : [{ text }];
}
export function spoken(parts: Part[]) {
  return hiragana(parts.map((p) => p.reading ?? p.text).join(""));
}
export function kanaMatch(text: string, query: string) {
  const compact = (v: string) =>
    hiragana(v)
      .replace(/[^\p{L}\p{N}]/gu, "")
      .toLowerCase();
  const q = compact(query);
  return q.length >= 2 && /[ぁ-ゖ]/.test(q) && compact(text).includes(q);
}

// UTF-16 offsets refer to the unmodified cue string. Never split a reading at the API length limit.
export function cueReadings(text: string, parts?: Part[], limit = 160) {
  const spans: [number, number, string][] = [];
  if (!parts || parts.map((p) => p.text).join("") !== text) return spans;
  let offset = 0;
  for (const part of parts) {
    const end = offset + part.text.length;
    if (end > limit) break;
    if (part.reading) spans.push([offset, end, part.reading]);
    offset = end;
  }
  return spans;
}
