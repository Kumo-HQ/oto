import type { Track } from "./music";

function albumKey(track: Track) {
  if (track.albumId) return track.albumId;
  if (!track.album) return "";
  return JSON.stringify([track.album, track.albumArtist || track.artist]);
}

export function albumCovers(library: Track[]) {
  const covers = new Map<string, string[]>();
  for (const track of library) {
    const key = albumKey(track);
    if (!key || !track.cover) continue;
    const ids = covers.get(key) || [];
    if (ids.length < 2 && !ids.includes(track.cover)) ids.push(track.cover);
    covers.set(key, ids);
  }
  return covers;
}

export function coverIds(track: Track, covers: Map<string, string[]>) {
  const ids = new Set(
    [track.cover, ...(covers.get(albumKey(track)) || []), track.albumId].filter(
      (id): id is string => !!id,
    ),
  );
  return [...ids];
}

export function artwork(
  media: string,
  track: Track,
  covers: Map<string, string[]>,
  small = false,
) {
  if (!media) return ["/night.png"];
  const ids = coverIds(track, covers);
  const urls = Array.from(
    ids,
    (id) => media + (small ? "/thumb/" : "/cover/") + encodeURIComponent(id),
  );
  return [...urls, "/oto.png"];
}
