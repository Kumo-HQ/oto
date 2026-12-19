import { parseLyrics, stamp, type Track } from "./music.ts";
import { hasServerEmotions, type Mood } from "./emotions.ts";
import { japanese, type Reading } from "./japanese.ts";
import { exchangeReading, type MetadataKey } from "./metadata.ts";
import type { Profile } from "./profile.ts";

type SetLines = {
  synced?: boolean;
  offset?: number;
  line?: { start?: number; value: string }[];
};

export function serverLyrics(sets?: SetLines[] | null) {
  const set =
    sets?.find((x) => x.synced && x.line?.length) ||
    sets?.find((x) => x.line?.length);
  return (set?.line || [])
    .map(
      (l) =>
        (l.start == null
          ? ""
          : "[" +
            stamp(Math.max(0, (l.start + (set?.offset || 0)) / 1000)) +
            "]") + l.value,
    )
    .join("\n");
}

type Sources = {
  active: () => boolean;
  cover: (id: string, refresh: boolean) => Promise<boolean>;
  lyrics: (id: string) => Promise<SetLines[] | null>;
  moods: (track: Track) => Promise<string[]>;
  search?: (track: Track) => Promise<string>;
  analyze?: (id: string) => Promise<void>;
  reading?: (key: MetadataKey) => Promise<{ created: boolean; data: unknown }>;
};

export function offlineMoods(owner: Profile, track: Track) {
  if (hasServerEmotions(track.moods)) return track.moods;
  return owner.read("offline:moods:" + track.id) as string[] | undefined;
}

// Keep one artwork lookup per cover ID per pass, including failed fallbacks.
export function queueExtras(owner: Profile, sources: Sources) {
  const covers = new Map<string, boolean>();
  const { active } = sources;
  const refreshed = new Set<string>();
  return async (track: Track, ids: string[], refresh = false) => {
    const { id } = track;
    const absent: string[] = [];
    let errors = 0;
    async function attempt<T>(fn: () => Promise<T>) {
      if (!active()) return;
      try {
        return await fn();
      } catch {
        errors++;
      }
    }

    let art = false;
    for (const cover of ids) {
      if (!active()) break;
      if (!covers.has(cover) || (refresh && !refreshed.has(cover))) {
        covers.set(
          cover,
          !!(await attempt(() => sources.cover(cover, refresh))),
        );
        if (refresh) refreshed.add(cover);
      }
      if (covers.get(cover)) {
        art = true;
        break;
      }
    }
    if (!art) absent.push("artwork");

    const rejected = () => owner.read("lyrics:rejected:" + id);
    const saved = () =>
      owner.docs["lyrics:" + id] || owner.docs["lyrics:remote:" + id];
    if (!rejected() && active()) {
      let text = saved();
      if (!text || (refresh && !owner.docs["lyrics:" + id])) {
        const sets = await attempt(() => sources.lyrics(id));
        text = serverLyrics(sets);
        if (!text.trim() && sets !== undefined && sources.search)
          text = (await attempt(() => sources.search!(track))) || "";
        if (
          text.trim() &&
          active() &&
          !rejected() &&
          (!saved() || (refresh && !owner.docs["lyrics:" + id]))
        )
          owner.save({ ["lyrics:remote:" + id]: text });
      }
      text = saved();
      if (!text?.trim()) absent.push("lyrics");
      else if (sources.reading && active() && !rejected()) {
        const lines = parseLyrics(text).map((l) => l.text);
        const prior = owner.read("jp:reading:" + id) as Reading | undefined;
        const valid =
          prior?.title === track.title &&
          prior.lines.length === lines.length &&
          prior.lines.every(
            (parts, i) => parts.map((p) => p.text).join("") === lines[i],
          );
        if (
          !valid &&
          lines.length &&
          japanese(
            [track.title, ...lines].join("\n"),
            owner.read("jp:mode:" + id) || "auto",
          )
        ) {
          const result = await attempt(() =>
            exchangeReading(
              track.title,
              lines,
              (key) => sources.reading!(key),
              active,
            ),
          );
          if (result && active() && !rejected() && saved() === text)
            owner.save({
              ["jp:reading:" + id]: JSON.stringify(result.reading),
            });
          else absent.push("readings");
        }
      }
    }

    const local = () => {
      const m = owner.read("emotion:" + id) as Mood | undefined;
      return m?.analysis || m?.added?.length || m?.removed?.length;
    };
    if (
      active() &&
      (refresh || (!hasServerEmotions(offlineMoods(owner, track)) && !local()))
    ) {
      const tags = await attempt(() => sources.moods(track));
      if (active() && (hasServerEmotions(tags) || (refresh && tags)))
        owner.save({ ["offline:moods:" + id]: JSON.stringify(tags) });
      if (!hasServerEmotions(tags) && tags && sources.analyze && !local())
        await attempt(() => sources.analyze!(id));
      if (!hasServerEmotions(tags) && !local()) absent.push("tags");
    }
    return { absent, errors };
  };
}
