import type { Track } from "./music.ts";

export function nextForPreparation(
  queue: Track[],
  pos: number,
  repeatOne: boolean,
  wrap: boolean,
) {
  if (repeatOne || queue.length < 2 || !queue[pos]) return;
  const next = queue[pos + 1] ?? (wrap ? queue[0] : undefined);
  return next?.id !== queue[pos].id ? next : undefined;
}

export function recentMiss(entry: unknown, track: Track, now = Date.now()) {
  if (!Array.isArray(entry)) return false;
  const [at, title, artist] = entry;
  return (
    Number.isFinite(at) &&
    at <= now &&
    now - at < 86400000 &&
    title === track.title &&
    artist === track.artist
  );
}

export function playbackProgress(
  previous: number,
  current: number,
  elapsed: number,
) {
  const delta = current - previous;
  return delta < 0 || delta > 2 ? 0 : elapsed + delta;
}

export function upcomingAudio(
  queue: Track[],
  pos: number,
  repeatOne: boolean,
  wrap: boolean,
) {
  if (repeatOne || !queue[pos]) return [];
  const ids = new Set<string>();
  for (let offset = 1; offset <= 2; offset++) {
    const track =
      queue[pos + offset] ??
      (wrap ? queue[(pos + offset) % queue.length] : undefined);
    if (track && track.id !== queue[pos].id) ids.add(track.id);
  }
  return [...ids];
}
