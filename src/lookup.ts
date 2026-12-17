import type { Track } from "./music.ts";
import { stamp } from "./music.ts";

export type Result = {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  syncedLyrics?: string;
  plainLyrics?: string;
};
const clean = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const base = (s: string) =>
  s
    .normalize("NFKC")
    .replace(
      /\s*(?:[-–—]|\()[^()]*\b(?:live|remaster(?:ed)?|version|ver|edit|mix|acoustic|instrumental)\b[^()]*\)?$/i,
      "",
    )
    .trim();
export function aliases(s: string) {
  return [
    ...new Set(
      [
        s,
        ...(s
          .normalize("NFKC")
          .match(
            /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+|[\p{Script=Latin}][\p{Script=Latin} .'-]*/gu,
          ) || []),
      ]
        .map(clean)
        .filter((x) => x.length >= 2),
    ),
  ];
}
export async function variants(title: string) {
  const name = title.normalize("NFKC").trim(),
    simple = base(name) || name;
  const names = new Set([name, simple]);
  if (/\p{Script=Han}/u.test(simple) && !/[ぁ-ヿ]/u.test(simple)) {
    const { Converter } = await import("opencc-js");
    names.add(Converter({ from: "hk", to: "cn" })(simple));
    names.add(Converter({ from: "cn", to: "hk" })(simple));
  }
  return [...names].filter(Boolean);
}
export function rank(
  rows: Result[],
  song: Track,
  titles: string[],
  artist: string,
) {
  const names = aliases(artist),
    seen = new Set<number>();
  return rows
    .filter((r) => {
      if (seen.has(r.id) || !(r.syncedLyrics?.trim() || r.plainLyrics?.trim()))
        return false;
      seen.add(r.id);
      return true;
    })
    .map((r) => {
      const delta = Math.abs(song.duration - r.duration);
      const exact = clean(song.title) === clean(r.trackName);
      const by =
        clean(artist) === clean(r.artistName) ||
        aliases(r.artistName).some((a) => names.includes(a));
      const title =
        !!clean(r.trackName) &&
        titles.some((t) => clean(t) === clean(r.trackName));
      const synced = !!r.syncedLyrics?.match(/\[\d+:\d+/);
      const credited =
        names.includes(clean(r.artistName)) ||
        aliases(r.artistName).includes(clean(artist)) ||
        (!!clean(artist) && clean(artist) === clean(r.artistName));
      const strong =
        exact &&
        !!clean(song.title) &&
        credited &&
        !!clean(artist) &&
        song.duration > 0 &&
        delta <= 2 &&
        synced;
      return {
        ...r,
        delta,
        titleMatch: title,
        synced,
        strong,
        score:
          (strong ? 200 : 0) +
          (exact ? 50 : title ? 30 : 0) +
          (by ? 45 : 0) +
          (clean(artist) === clean(r.artistName) ? 8 : 0) +
          (synced ? 15 : 0) +
          (song.album && clean(song.album) === clean(r.albumName || "")
            ? 10
            : 0) -
          Math.min(50, delta * 2),
      };
    })
    .sort(
      (a, b) =>
        Number(b.titleMatch) - Number(a.titleMatch) || b.score - a.score,
    );
}
export function firstTitleMatch(rows: ReturnType<typeof rank>) {
  return rows.find((row) => row.titleMatch);
}

type Query = { title: string; artist: string; general: boolean };
type FetchLyrics = (query: Query) => Promise<Result[]>;

function parseSearch(input: string) {
  const raw = input.normalize("NFKC").replace(/\s+/g, " ").trim();
  const text =
    raw
      .replace(
        /\s*[(【\[]?\s*\b(?:official (?:music video|video|mv|audio)|mv|music video)\b\s*[)】\]]?$/i,
        "",
      )
      .trim() || raw;
  const separated = text.split(
    /\s*(?:[–—|｜·]|\s-|-\s)\s*|(?<=[\p{Script=Han}ぁ-ヿ])-(?=[\p{Script=Han}ぁ-ヿ])/u,
  );
  const parts = separated.length === 2 ? separated : text.split(" ");
  const pairs: [string, string][] = [];
  for (let i = 1; i < parts.length; i++) {
    const a = parts.slice(0, i).join(" ").trim(),
      b = parts.slice(i).join(" ").trim();
    if (clean(a) && clean(b)) pairs.push([a, b], [b, a]);
  }
  // Prefer a boundary between scripts over a space inside an English name.
  const priority = ([a, b]: [string, string]) =>
    Number(
      /[\p{Script=Han}ぁ-ヿ]/u.test(a) !== /[\p{Script=Han}ぁ-ヿ]/u.test(b),
    );
  pairs.sort((a, b) => priority(b) - priority(a));
  return { text, pairs };
}

export function defaultLyricsQuery(song: Pick<Track, "title" | "artist">) {
  return [song.title.trim(), song.artist?.trim()].filter(Boolean).join(" - ");
}

export async function lookup(
  song: Track,
  active: () => boolean = () => true,
  input = song.title,
  fetchLyrics: FetchLyrics = async (query) => {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<Result[]>("search_lyrics", query);
  },
  incomplete: () => void = () => {},
) {
  const { text, pairs } = parseSearch(input);
  const titles = await variants(text);
  const known = clean(song.title);
  const preferred = pairs.find(([part]) => clean(part) === known);
  if (preferred) pairs.unshift(preferred, [preferred[1], preferred[0]]);
  const expanded = [...pairs];
  for (const [name, artist] of pairs.slice(0, 2)) {
    for (const alt of await variants(name)) {
      if (alt !== name && alt !== base(name)) expanded.push([alt, artist]);
    }
  }
  const rows: Result[] = [];
  const queries: Query[] = [];
  function add(title: string, artist = "", general = false) {
    if (
      title &&
      !queries.some(
        (q) =>
          q.title === title && q.artist === artist && q.general === general,
      )
    )
      queries.push({ title, artist, general });
  }
  add(text);
  if (pairs.length) {
    add(pairs[0].join(" "), "", true);
    for (const [part] of pairs.slice(0, 2)) add(part);
  }
  for (const [name] of expanded.slice(pairs.length)) add(name);
  for (const name of titles) add(name);
  if (song.artist.trim() && (!pairs.length || input === song.title))
    add(text, song.artist.trim());
  if (pairs.length > 2)
    for (const [part] of pairs.slice(-2).reverse()) add(part);
  const target = { ...song, title: text };
  let success = false;
  for (const query of queries.slice(0, 5)) {
    if (!active()) return [];
    try {
      const found = await fetchLyrics(query);
      if (!active()) return [];
      rows.push(...found);
      success = true;
      if (rank(found, target, titles, song.artist).some((r) => r.strong)) break;
    } catch (error) {
      incomplete();
      const cooldown = /^LRCLIB cooldown (\d+)$/.exec(String(error));
      if (cooldown)
        throw Error(
          "LRCLIB is cooling down. Try again after " +
            new Date(Number(cooldown[1]) * 1000).toLocaleString() +
            ".",
        );
      if (!success || !rows.length) throw Error("LRCLIB unavailable");
      break;
    }
  }
  return rank(rows, target, titles, song.artist)
    .map((row) => {
      // A fragment alone can be an unrelated song. Only auto-use a split
      // when both parts identify the recording.
      const paired = expanded.some(
        ([name, artist]) =>
          clean(name) === clean(row.trackName) &&
          (clean(artist) === clean(row.artistName) ||
            aliases(row.artistName).includes(clean(artist))),
      );
      return {
        ...row,
        titleMatch: row.titleMatch || paired,
        score: row.score + (paired ? 85 : 0),
      };
    })
    .sort(
      (a, b) =>
        Number(b.titleMatch) - Number(a.titleMatch) || b.score - a.score,
    );
}

export function captions(raw: string) {
  const lines: string[] = [];
  let previous = "";
  for (const block of raw.replace(/\r/g, "").split(/\n[ \t]*\n/)) {
    const match = block.match(
      /^(?:(\d+):)?(\d{2}):(\d{2}[.,]\d+)\s+-->[^\n]*\n([\s\S]+)/m,
    );
    if (!match) continue;
    const time =
      Number(match[1] || 0) * 3600 +
      Number(match[2]) * 60 +
      Number(match[3].replace(",", "."));
    const parts = match[4]
      .replace(/<[^>]*>/g, "")
      .replaceAll("&amp;", "&")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 1 && parts[0] === previous) parts.shift();
    if (parts.length) {
      lines.push("[" + stamp(time) + "]" + parts.join(" "));
      previous = parts.at(-1)!;
    }
  }
  return lines.join("\n");
}
export function shift(raw: string, ms: number) {
  return ms
    ? raw.replace(
        /\[(\d+):(\d+(?:\.\d+)?)\]/g,
        (_, m, s) => "[" + stamp(Math.max(0, +m * 60 + +s + ms / 1000)) + "]",
      )
    : raw;
}
