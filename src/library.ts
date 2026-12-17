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

export type PresetRules = {
  include: string;
  exclude: string;
  all: boolean;
  id?: string;
  albums?: string[];
  songs?: string[];
  history?: "unheard" | "forgotten";
};
export function presetLabels(song: Track, tags: Record<string, string[]>) {
  return [
    ...(tags[song.id] || []),
    ...(song.moods || []).flatMap((m) =>
      m.startsWith("oto-emotion:")
        ? Object.hasOwn(tags, song.id)
          ? []
          : [m.slice(12)]
        : [m],
    ),
    song.genre || "",
    ...(song.genres || []).map((g) => g.name),
  ]
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
}
export function mix(
  tracks: Track[],
  query: string,
  tags: Record<string, string[]>,
  rules?: PresetRules,
  recent: Record<string, number> = {},
  now = Date.now(),
) {
  const albums = new Set(rules?.albums),
    songs = new Set(rules?.songs);
  const source =
    albums.size || songs.size
      ? tracks.filter((t) => songs.has(t.id) || albums.has(collectionAlbum(t)))
      : tracks;
  const found = matchSongs(
    rules?.history
      ? source.filter((t) =>
          rules.history === "unheard"
            ? !recent[t.id]
            : recent[t.id] > 0 && recent[t.id] < now - 30 * 86400000,
        )
      : source,
    query,
    tags,
  );
  if (
    !rules ||
    typeof rules.include !== "string" ||
    typeof rules.exclude !== "string"
  )
    return found;
  const parse = (v: string) =>
    v
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
  const yes = parse(rules.include),
    no = parse(rules.exclude);
  if (!yes.length && !no.length) return found;
  return found.filter((song) => {
    const labels = presetLabels(song, tags);
    const has = (t: string) => labels.includes(t);
    return (
      !no.some(has) &&
      (!yes.length || (rules.all ? yes.every(has) : yes.some(has)))
    );
  });
}

export const collectionAlbum = (t: Track) =>
  t.albumId || JSON.stringify([t.albumArtist || t.artist, t.album]);

export type Suggestion = {
  id: string;
  name: string;
  keywords: string;
  reason: string;
  rules: PresetRules;
};
export type Weekly = {
  week: number;
  size: number;
  items: Suggestion[];
  hidden: string[];
};
export function monday(now: number) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
const imagery: Record<string, string> = {
  japanese: "Sakura",
  cantonese: "Harbour",
  calm: "Still",
  relaxing: "Quiet",
  happy: "Sunlit",
  romantic: "Velvet",
  sad: "Blue",
  energetic: "Neon",
  dreamy: "Moonlit",
  chill: "Evening",
  acoustic: "Woodland",
  love: "Velvet",
};
const endings: Record<string, string> = {
  calm: "Breeze",
  relaxing: "Drift",
  sad: "Rain",
  romantic: "Letters",
  love: "Letters",
  happy: "Sunrise",
  energetic: "Rush",
  dreamy: "Clouds",
  chill: "Tide",
};
const pretty = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export function weeklyMixes(
  tracks: Track[],
  tags: Record<string, string[]>,
  recent: Record<string, number>,
  now: number,
  saved: { name: string; tracks: Track[] }[],
  previous?: Weekly,
  refresh = false,
): Weekly {
  const week = monday(now),
    hidden = previous?.week === week ? previous.hidden : [];
  const buckets = new Map<string, Track[]>();
  for (const t of tracks) {
    const labels = [...new Set(presetLabels(t, tags))]
      .filter((l) => !l.includes(",") && l.length < 48)
      .sort();
    const add = (keys: string[]) => {
      const k = keys.join(", ");
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k)!.push(t);
    };
    for (const [i, l] of labels.entries()) {
      add([l]);
      if (i < 8) for (const b of labels.slice(i + 1, 8)) add([l, b]);
    }
  }
  const minimum = Math.min(5, Math.ceil(tracks.length / 10));
  const candidates: {
    item: Suggestion;
    pool: Track[];
    score: number;
    kind: string;
  }[] = [];
  function offer(key: string, pool: Track[], history?: PresetRules["history"]) {
    if (!pool.length || pool.length < minimum) return;
    const id = "oto:" + (history || "tags") + ":" + encodeURIComponent(key);
    if (hidden.includes(id)) return;
    const labels = key ? key.split(", ") : [];
    labels.sort(
      (a, b) =>
        Number(!!Object.hasOwn(endings, a)) -
        Number(!!Object.hasOwn(endings, b)),
    );
    const [first, last] = labels;
    const prefix = first
      ? Object.hasOwn(imagery, first)
        ? imagery[first]
        : pretty(first)
      : "";
    const suffix = last
      ? Object.hasOwn(endings, last)
        ? endings[last]
        : pretty(last)
      : "Echoes";
    const name = history
      ? (prefix ? prefix + " " : "") +
        (history === "unheard"
          ? prefix
            ? "Discoveries"
            : "Hidden Gems"
          : "Rewind")
      : prefix + " " + suffix;
    const keywords = [
      ...labels.map(pretty),
      history === "unheard"
        ? "Never played"
        : history
          ? "Last played over 30 days ago"
          : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const played = pool.filter(
      (t) => recent[t.id] >= now - 30 * 86400000,
    ).length;
    const kind = history || (labels.length === 2 ? "pair" : "single");
    const reason =
      history === "unheard"
        ? "No recorded listens in Oto."
        : history
          ? "Bring back songs you last heard more than a month ago."
          : played
            ? played +
              (played === 1
                ? " song in this mix was"
                : " songs in this mix were") +
              " played in the last 30 days."
            : "Based on tags in your library.";
    const score =
      (labels.length === 2 ? 0.5 : 0) +
      played / pool.length +
      Math.log1p(pool.length) * 0.08 +
      Math.random() * 0.45 -
      ((refresh || previous?.week !== week) &&
      previous?.items.some((x) => x.id === id)
        ? 3
        : 0);
    candidates.push({
      item: {
        id,
        name,
        keywords,
        reason,
        rules: { include: key, exclude: "", all: true, history },
      },
      pool,
      score,
      kind,
    });
  }
  for (const [key, pool] of buckets) offer(key, pool);
  for (const [key, pool] of [
    ["", tracks] as [string, Track[]],
    ...Array.from(buckets).filter(([k]) => !k.includes(",")),
  ]) {
    offer(
      key,
      pool.filter((t) => !recent[t.id]),
      "unheard",
    );
    offer(
      key,
      pool.filter(
        (t) => recent[t.id] > 0 && recent[t.id] < now - 30 * 86400000,
      ),
      "forgotten",
    );
  }
  candidates.sort((a, b) => b.score - a.score);
  const items: Suggestion[] = [],
    seen = saved.map((s) => new Set(s.tracks.map((t) => t.id))),
    names = new Set(saved.map((s) => s.name.toLowerCase()));
  for (const kind of ["pair", "forgotten", "unheard", "single", "*"]) {
    for (const { item, pool, kind: k } of candidates) {
      if (items.length >= 4) break;
      if ((kind !== "*" && kind !== k) || names.has(item.name.toLowerCase()))
        continue;
      if (
        seen.some(
          (set) =>
            pool.reduce((sum, t) => sum + Number(set.has(t.id)), 0) >=
            0.8 * Math.max(set.size, pool.length),
        )
      )
        continue;
      items.push(item);
      names.add(item.name.toLowerCase());
      seen.push(new Set(pool.map((t) => t.id)));
      if (kind !== "*") break;
    }
  }
  return { week, size: tracks.length, hidden, items };
}
