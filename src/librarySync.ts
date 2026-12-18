import { albumKey, type Track, type Mode, type Context } from "./music.ts";
import { groupsFor, matchSongs } from "./library.ts";

export const intervals = [
  { value: 15, label: "15 minutes" },
  { value: 30, label: "30 minutes" },
  { value: 60, label: "1 hour" },
  { value: 180, label: "3 hours" },
  { value: 0, label: "Manual only" },
];
export function refreshMinutes(value: unknown) {
  return intervals.find((i) => i.value === value)?.value ?? 30;
}

export type QueueSource = {
  preset?: string;
  group?: string;
  query?: string;
  recent?: boolean;
};

// Prefer the server's added date. An initial import with no dates has unknown age.
export function markFirstSeen(
  tracks: Track[],
  previous: Record<string, number> | null,
  now: number,
) {
  const missing: Record<string, number> = Object.create(null);
  for (const track of tracks) {
    if (!Number.isFinite(Date.parse(track.created ?? ""))) {
      track.firstSeen = missing[track.id] =
        previous && Object.hasOwn(previous, track.id)
          ? previous[track.id]
          : previous
            ? now
            : 0;
    }
  }
  return missing;
}
export function newestFirst(tracks: Track[]) {
  const dates = new Map(
    tracks.map((t) => [t, Date.parse(t.created ?? "") || t.firstSeen || 0]),
  );
  return tracks.slice().sort((a, b) => dates.get(b)! - dates.get(a)!);
}

export function candidates(
  source: QueueSource | null,
  context: Context,
  library: Track[],
  catalog: { id: string; tracks: Track[] }[],
  tags: Record<string, string[]>,
) {
  if (!source) return [];
  let pool = source.preset
    ? (catalog.find((p) => p.id === source.preset)?.tracks ?? [])
    : library;
  if (source.group)
    pool =
      groupsFor(pool, context).find((g) => g.id === source.group)?.tracks ?? [];
  if (source.query) pool = matchSongs(pool, source.query, tags);
  return source.recent ? newestFirst(pool) : pool;
}

// Only insert into gaps after the playhead. Preserve the relative order of
// every existing entry, even when the user switches shuffle off later.
export function mergeQueue(
  queue: Track[],
  original: Track[],
  pos: number,
  library: Track[],
  eligible: Track[],
  mode: Mode | null,
  gap: number,
  plan: (items: Track[]) => Track[],
  random = Math.random,
) {
  const byId = new Map(library.map((t) => [t.id, t]));
  const seen = new Set(queue.map((t) => t.id));
  const fresh = eligible.filter((t) => {
    if (seen.has(t.id) || !byId.has(t.id)) return false;
    seen.add(t.id);
    return true;
  });
  const prefix = queue.slice(0, pos + 1);
  const future = queue.slice(pos + 1).flatMap((t) => byId.get(t.id) ?? []);
  const base = original
    .filter((t) => byId.has(t.id) || t.id === queue[pos]?.id)
    .map((t) => byId.get(t.id) ?? t)
    .concat(fresh);
  if (!mode) {
    const list = prefix.concat(future, fresh);
    return { queue: list, original: list };
  }
  if (!fresh.length) return { queue: prefix.concat(future), original: base };

  const additions = plan(fresh);
  if (mode === "Album Shuffle") {
    const groups = new Map<string, Track[]>();
    for (const t of additions) {
      const key = albumKey(t);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(t);
    }
    const merged = prefix.slice();
    const number = (t: Track) => (t.discNumber || 1) * 100000 + (t.track || 0);
    const currentAlbum = albumKey(queue[pos]);
    if (
      (!future.length || albumKey(future[0]) !== currentAlbum) &&
      groups.has(currentAlbum)
    ) {
      merged.push(...groups.get(currentAlbum)!);
      groups.delete(currentAlbum);
    }
    // Keep each upcoming album intact, even if the current album is half played.
    for (let i = 0; i < future.length;) {
      const key = albumKey(future[i]);
      const extra = groups.get(key) ?? [];
      let j = 0;
      while (i < future.length && albumKey(future[i]) === key) {
        while (j < extra.length && number(extra[j]) < number(future[i]))
          merged.push(extra[j++]);
        merged.push(future[i++]);
      }
      merged.push(...extra.slice(j));
      groups.delete(key);
    }
    for (const group of groups.values()) merged.push(...group);
    return { queue: merged, original: base };
  }
  const slots = new Map<number, Track[]>();
  const count = future.length + 1;
  const artist = (t?: Track) => t?.artistId || t?.artist;
  for (const t of additions) {
    let i = Math.floor(random() * count);
    if (mode !== "True Random" && gap > 0) {
      for (let tries = 0; tries < Math.min(count, 12); tries++) {
        const neighbors = queue.slice(
          Math.max(0, pos + 1 + i - gap),
          pos + 1 + i + gap,
        );
        if (
          artist(slots.get(i)?.at(-1)) !== artist(t) &&
          !neighbors.some((n) => artist(n) === artist(t))
        )
          break;
        i = (i + 1) % count;
      }
    }
    if (!slots.has(i)) slots.set(i, []);
    slots.get(i)!.push(t);
  }
  const merged = prefix.slice();
  for (let i = 0; i < count; i++) {
    if (slots.has(i)) merged.push(...slots.get(i)!);
    if (i < future.length) merged.push(future[i]);
  }
  return { queue: merged, original: base };
}
