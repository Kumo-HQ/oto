import type { Track } from "./music";
export type EventRow = [
  song: string,
  started: number,
  ms: number,
  qualified: boolean,
];
export function dateKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
function dayStart(now: number, back: number) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - back);
  return d;
}
export function totals(
  rows: EventRow[],
  library: Track[],
  days: number,
  now: number,
  emotions: Record<string, string[]>,
) {
  const since = days ? dayStart(now, days - 1).getTime() : 0;
  const byId = new Map(library.map((t) => [t.id, t]));
  const played = new Set<string>(),
    latest = new Map<string, number>();
  const artists = new Map<string, number>(),
    albums = new Map<string, number>(),
    songs = new Map<string, number>(),
    moods = new Map<string, number>(),
    dates = new Map<string, number>();
  function add(map: Map<string, number>, k: string, ms: number) {
    if (k) map.set(k, (map.get(k) || 0) + ms);
  }
  let duration = 0,
    plays = 0;
  for (const [id, started, ms, qualified] of rows) {
    if (ms <= 0 || started > now) continue;
    if (qualified) latest.set(id, Math.max(started, latest.get(id) || 0));
    if (started < since) continue;
    duration += ms;
    add(dates, dateKey(new Date(started)), ms);
    if (qualified) plays++;
    const t = byId.get(id);
    if (!t) continue;
    if (qualified) played.add(id);
    add(artists, t.artist, ms);
    if (t.album) add(albums, t.album + " · " + (t.albumArtist || t.artist), ms);
    add(songs, t.title + " · " + t.artist, ms);
    const mood = emotions[id]?.[0];
    if (mood) add(moods, mood, ms);
  }
  const rank = (m: Map<string, number>) =>
    Array.from(m)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  const old = dayStart(now, 90).getTime();
  const calendar = Array.from(
    { length: Math.min(days || 365, 365) },
    (_, i) => {
      const key = dateKey(dayStart(now, i));
      return { key, ms: dates.get(key) || 0 };
    },
  ).reverse();
  const first = days
    ? calendar[0].key
    : Array.from(dates.keys()).sort()[0] || dateKey(new Date(now));
  const monthly = days === 365 || (!days && first < dateKey(dayStart(now, 44)));
  const trend = monthly
    ? monthSeries(dates, first, now)
    : days
      ? calendar
      : calendar.filter((d) => d.key >= first);
  return {
    trend,
    monthly,
    duration,
    plays,
    unique: played.size,
    active: dates.size,
    calendar,
    artists: rank(artists),
    albums: rank(albums),
    songs: rank(songs),
    moods: rank(moods),
    unheard: library.filter((t) => !latest.has(t.id)),
    forgotten: library.filter(
      (t) => latest.has(t.id) && latest.get(t.id)! < old,
    ),
  };
}
export function elapsed(ms: number) {
  const sec = Math.floor(ms / 1000),
    min = Math.floor(sec / 60);
  return min >= 60
    ? Math.floor(min / 60) + "h " + (min % 60) + "m"
    : min
      ? min + "m " + (sec % 60) + "s"
      : sec + "s";
}

function monthSeries(dates: Map<string, number>, first: string, now: number) {
  const sums = new Map<string, number>();
  for (const [key, ms] of dates) {
    const month = key.slice(0, 7);
    sums.set(month, (sums.get(month) || 0) + ms);
  }
  const cursor = new Date(first + "T00:00:00");
  cursor.setDate(1);
  const result = [];
  while (cursor.getTime() <= now) {
    const key = dateKey(cursor).slice(0, 7);
    result.push({ key, ms: sums.get(key) || 0 });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return result;
}
export function breakdown(
  entries: [string, number][],
  duration: number,
  missing: string,
) {
  const parts = entries.map(([name, ms]) => ({ name, ms }));
  const rest = duration - entries.reduce((sum, [, ms]) => sum + ms, 0);
  if (rest > 0) parts.push({ name: missing, ms: rest });
  let offset = 0;
  return parts.map(({ name, ms }) => {
    const start = offset;
    offset += (100 * ms) / duration;
    return { name, ms, start, end: offset };
  });
}
