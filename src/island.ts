import type { Part } from "./japanese.ts";

const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const glyphs = (s: string) => Array.from(segments.segment(s), (x) => x.segment);
const width = (s: string) =>
  glyphs(s).reduce((n, c) => n + (/^[\x00-\x7f]/.test(c) ? 1 : 2), 0);

export function islandLines(
  line: string,
  parts: Part[] | undefined,
  title: string,
  artist: string,
  split: boolean,
) {
  const make = (text: string, parts?: Part[]) => ({ text, parts });
  const full = line || [title, artist].filter(Boolean).join(" · ");
  if (!split) return [make(full, line ? parts : undefined)];
  if (!line) return [make(title), make(artist)];
  // Keep readings attached to their complete base text. Prefer whitespace and punctuation.
  const source =
    parts?.map((p) => p.text).join("") === line ? parts : [{ text: line }];
  const units = source.flatMap((p) =>
    p.reading ? [p] : glyphs(p.text).map((text) => ({ text })),
  );
  const total = width(line);
  let cut = 0,
    best = Infinity,
    used = 0;
  for (let i = 1; i < units.length; i++) {
    const prev = units[i - 1].text,
      next = units[i].text;
    used += width(prev);
    if (/[a-zA-Z0-9’']$/.test(prev) && /^[a-zA-Z0-9’']/.test(next)) continue;
    const cost =
      Math.abs(used - total / 2) +
      (/[\s,，。！？、.!?]$/u.test(prev) ? 0 : total * 0.13);
    if (cost < best) {
      best = cost;
      cut = i;
    }
  }
  if (!cut) return [make(""), make(line, parts)];
  const side = (items: Part[]) =>
    make(items.map((p) => p.text).join(""), parts ? items : undefined);
  return [side(units.slice(0, cut)), side(units.slice(cut))];
}

export function islandProgress(lines: { text: string }[], fraction: number) {
  const counts = lines.map((l) => width(l.text));
  let remaining = counts.reduce((a, b) => a + b, 0) * fraction;
  return counts.map((count) => {
    const progress = count ? Math.max(0, Math.min(1, remaining / count)) : 0;
    remaining -= count;
    return progress;
  });
}
