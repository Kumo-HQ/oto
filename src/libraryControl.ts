import { kanaMatch, type Reading } from "./japanese.ts";
import { albumKey, shuffle, type Track } from "./music.ts";

type Kind = "artist" | "album" | "song" | "lyrics" | "mood" | "library";
export type Request = {
  action: "searchLibrary" | "playSelection" | "queueControl";
  kind?: Kind | "auto";
  query?: string;
  listAll?: boolean;
  artist?: string;
  id?: string;
  mode?: "shuffle" | "ordered" | "only";
  control?: string;
};
type Choice = {
  id: string;
  kind: Kind;
  name: string;
  artist: string;
  score: number;
  tracks: Track[];
};
const norm = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['’]/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const artists = (t: Track) => [
  ...new Set(
    [...(t.artists || []).map((a) => a.name), t.artist].filter(Boolean),
  ),
];
const groups = [
  "relax relaxing relaxed calm calming peaceful chill soothing mellow soft",
  "study studying focus focused coding concentration productivity work",
  "upbeat energetic energy workout gym running",
  "sleep bedtime sleepy nighttime",
  "happy joyful cheerful",
  "sad melancholy melancholic",
].map((g) => g.split(" "));
function score(text: string, q: string) {
  const n = norm(text);
  if (!n || !q) return 0;
  if (n === q) return 100;
  if ((" " + n + " ").includes(" " + q + " ")) return 80;
  return q.length >= 2 && n.includes(q) ? 60 : 0;
}

export function searchLibrary(
  req: Request,
  library: Track[],
  tags: Record<string, string[]>,
  lyrics: (track: Track) => string,
  reading?: (track: Track) => Reading | undefined,
) {
  const q = norm(req.query || ""),
    artist = norm(req.artist || ""),
    kind = req.kind || "auto";
  const useKana = reading && /[ぁ-ゖァ-ヺ]/u.test(q) && q.length >= 2;
  const found = new Map<string, Choice>();
  // The private controller can enumerate names for speech matching. Never
  // enumerate lyric text or allow a blank playback selection.
  const listing =
    req.action === "searchLibrary" &&
    req.listAll === true &&
    !q &&
    ["artist", "album", "song"].includes(kind);
  if (!library.length || (!q && kind !== "library" && !listing)) return [];
  if (kind === "library")
    return [
      {
        id: "library",
        kind,
        name: "Library",
        artist: "",
        score: 100,
        tracks: library,
      } as Choice,
    ];
  function add(
    t: Track,
    k: Kind,
    id: string,
    name: string,
    by: string,
    rank: number,
  ) {
    if (listing) rank = 1;
    if (!rank) return;
    const key = k + ":" + id;
    let item = found.get(key);
    if (!item) {
      item = { id: key, kind: k, name, artist: by, score: rank, tracks: [] };
      found.set(key, item);
    }
    if (item.tracks.at(-1) !== t) item.tracks.push(t);
    item.score = Math.max(item.score, rank);
  }
  const related = groups.find((g) => g.includes(q)) || [];
  for (const t of library) {
    const names = artists(t);
    if (
      artist &&
      ![...names, t.albumArtist || ""].some((n) => norm(n) === artist)
    )
      continue;
    if (kind === "artist" || kind === "auto")
      for (const n of names) add(t, "artist", norm(n), n, "", score(n, q));
    if ((kind === "album" || kind === "auto") && t.album)
      add(
        t,
        "album",
        albumKey(t),
        t.album,
        t.albumArtist || t.artist,
        score(t.album, q),
      );
    if (kind === "song" || kind === "auto")
      add(
        t,
        "song",
        t.id,
        t.title,
        t.artist,
        score(t.title, q) ||
          (useKana && kanaMatch(reading(t)?.kana || "", q) ? 90 : 0),
      );
    if (kind === "mood" || kind === "auto") {
      const labels = [
        ...(tags[t.id] || []),
        ...(t.moods || []),
        t.genre || "",
        ...(t.genres || []).map((g) => g.name),
      ];
      if (
        labels.some(
          (l) => score(l, q) >= 80 || related.some((w) => score(l, w) >= 80),
        )
      )
        add(t, "mood", q, q, "", kind === "mood" ? 100 : 85);
    }
  }
  if (
    kind === "lyrics" ||
    ((kind === "song" || kind === "auto") &&
      !found.size &&
      (q.length >= 6 || useKana))
  ) {
    for (const t of library) {
      if (artist && !artists(t).some((n) => norm(n) === artist)) continue;
      if (
        norm(lyrics(t).replace(/\[[^\]]*\]/g, " ")).includes(q) ||
        (useKana && kanaMatch(reading(t)?.search || "", q))
      )
        add(t, "lyrics", t.id, t.title, t.artist, 100);
    }
  }
  if (listing) return [...found.values()];
  return [...found.values()].sort((a, b) => b.score - a.score).slice(0, 10);
}

export function selection(
  choice: Choice,
  library: Track[],
  mode: Request["mode"],
) {
  const first = choice.tracks[0];
  const single = choice.kind === "song" || choice.kind === "lyrics";
  const random = mode ? mode === "shuffle" : choice.kind !== "album";
  const tracks = single
    ? mode === "only"
      ? [first]
      : library
    : choice.tracks.slice();
  if (choice.kind === "album" || choice.kind === "artist")
    tracks.sort(
      (a, b) =>
        (a.album || "").localeCompare(b.album || "") ||
        (a.discNumber || 1) - (b.discNumber || 1) ||
        (a.track || 0) - (b.track || 0),
    );
  const queue = random
    ? single
      ? [first, ...shuffle(tracks.filter((t) => t.id !== first.id))]
      : shuffle(tracks)
    : tracks;
  return {
    original: tracks,
    queue,
    random,
    index: single && !random ? queue.indexOf(first) : 0,
  };
}
