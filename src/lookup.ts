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

export async function lookup(
  song: Track,
  title = song.title,
  artist = song.artist,
  active: () => boolean = () => true,
  filterArtist = false,
) {
  const { invoke } = await import("@tauri-apps/api/core");
  const titles = await variants(title);
  let rows: Result[] = [],
    success = false;
  for (const name of titles) {
    if (!active()) return [];
    try {
      const found = await invoke<Result[]>("search_lyrics", {
        title: name,
        artist: filterArtist ? artist.trim() : "",
      });
      rows.push(...found);
      success = true;
      if (
        active() &&
        !filterArtist &&
        found.length >= 20 &&
        artist.trim() &&
        !rank(found, song, [name], artist).some((r) => r.strong)
      )
        rows.push(
          ...(await invoke<Result[]>("search_lyrics", {
            title: name,
            artist: artist.trim(),
          })),
        );
    } catch {
      if (!success) throw Error("LRCLIB unavailable");
    }
  }
  return rank(rows, song, titles, artist);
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
