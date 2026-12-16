import type { Track } from "./music";
export type View = "Songs" | "Artists" | "Albums";
export type Group = {
  id: string;
  name: string;
  artist: string;
  tracks: Track[];
  cover?: string;
};
export function groupsFor(tracks: Track[], view: View) {
  const groups = new Map<string, Group>();
  if (view === "Songs") return [];
  for (const track of tracks) {
    const albumArtist = track.albumArtist || track.artist || "Unknown artist";
    const items =
      view === "Albums"
        ? [
            {
              name: track.album || "Unknown album",
              id: track.albumId || JSON.stringify([track.album, albumArtist]),
            },
          ]
        : track.artists?.length
          ? track.artists
          : [{ name: track.artist, id: track.artistId }];
    for (const item of items) {
      const name = item.name || "Unknown artist";
      const id = item.id || name;
      let group = groups.get(id);
      if (!group) {
        group = {
          id,
          name,
          artist: view === "Albums" ? albumArtist : "",
          tracks: [],
          cover: track.cover,
        };
        groups.set(id, group);
      }
      group.cover ||= track.cover;
      group.tracks.push(track);
    }
  }
  const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
  });
  if (view === "Albums")
    for (const group of groups.values())
      group.tracks.sort(
        (a, b) =>
          (a.discNumber || 1) - (b.discNumber || 1) ||
          (a.track || 0) - (b.track || 0),
      );
  return Array.from(groups.values()).sort(
    (a, b) =>
      collator.compare(a.name, b.name) || collator.compare(a.artist, b.artist),
  );
}
export function matchSongs(
  tracks: Track[],
  query: string,
  tags: Record<string, string[]>,
) {
  const terms = query.trim().toLowerCase().split(/\s+/);
  if (!terms[0]) return tracks;
  return tracks.filter((s) => {
    const index = [
      s.artist,
      s.title,
      s.album,
      s.albumArtist,
      s.genre,
      ...(s.artists || []).map((a) => a.name),
      ...(s.genres || []).map((g) => g.name),
      ...(s.moods || []).filter(
        (m) =>
          !m.startsWith("oto-emotion:") ||
          !Object.hasOwn(tags, s.id) ||
          tags[s.id].includes(m.slice(12)),
      ),
      ...(tags[s.id] || []),
    ]
      .join(" ")
      .toLowerCase();
    return terms.every((term) => index.includes(term));
  });
}
