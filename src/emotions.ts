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
export const effects: Record<string, string> = {
  christmas: "snow",
  winter: "snow",
  horror: "bats",
  scary: "bats",
  sad: "rain",
  melancholic: "rain",
  romantic: "petals",
  energetic: "sparks",
  dreamy: "stars",
  happy: "stars",
  upbeat: "sparks",
  relaxing: "stars",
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
export function moodInfo(m: Mood = {}, embedded: string[] = []) {
  const server = embedded
    .filter((s) => s.startsWith("oto-emotion:"))
    .map((s) => s.slice(12));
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
