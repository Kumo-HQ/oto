import { effects } from "./effects/catalog.ts";
export type Analysis = {
  model: string;
  energy: number;
  valence: number;
  scores: Record<string, number>;
};
export type Mood = {
  analysis?: Analysis;
  added?: string[];
  removed?: string[];
};
export function suggestions(m?: Analysis) {
  return Object.entries(m?.scores ?? {})
    .filter(
      ([k, v]) =>
        v >= 0.75 &&
        (!["christmas", "horror", "holiday"].includes(k) || v >= 0.97),
    )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k]) => k);
}
export function hasServerEmotions(moods?: string[] | null) {
  return !!moods?.some(
    (tag) => tag.startsWith("oto-emotion:") && tag.slice(12).trim(),
  );
}

// Playback and look-ahead may request the same track while a lookup is in flight.
export function moodLookup(read: (id: string) => Promise<string[]>) {
  const pending = new WeakMap<object, Promise<string[]>>();
  return (track: { id: string; moods?: string[] }) => {
    if (hasServerEmotions(track.moods)) return Promise.resolve(track.moods!);
    let job = pending.get(track);
    if (!job) {
      job = read(track.id).finally(() => pending.delete(track));
      pending.set(track, job);
    }
    return job;
  };
}

export function moodInfo(m: Mood = {}, embedded: string[] = []) {
  const server = (embedded ?? [])
    .filter((s) => s.startsWith("oto-emotion:"))
    .map((s) => s.slice(12).trim())
    .filter(Boolean);
  const tags = [
    ...new Set([...(m.added || []), ...server, ...suggestions(m.analysis)]),
  ].filter((k) => !m.removed?.includes(k));
  const effect =
    tags
      .map((k) => (Object.hasOwn(effects, k) ? effects[k] : null))
      .find(Boolean) || "none";
  return {
    tags,
    primary: tags[0] ?? null,
    energy: m.analysis?.energy ?? null,
    valence: m.analysis?.valence ?? null,
    effect,
  };
}

export function permissionCheck(path: string) {
  const quoted = "'" + path.replaceAll("'", "'\"'\"'") + "'";
  return (
    'docker compose exec -T oto-bridge sh -c \'id; stat -c "owner=%u group=%g mode=%a links=%h" -- "${MUSIC_ROOT:-/music}/$1"\' sh ' +
    quoted
  );
}
