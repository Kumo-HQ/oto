export type Track = {
  bitRate?: number | null;
  created?: string | null;
  firstSeen?: number;
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration: number;
  cover?: string;
  genre?: string;
  genres?: { name: string }[];
  moods?: string[];
  albumId?: string;
  artistId?: string;
  albumArtist?: string;
  artists?: { name: string; id?: string }[];
  track?: number;
  discNumber?: number;
};
export function shuffle<T>(items: T[], random = Math.random) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
export function stamp(seconds: number) {
  const n = Math.round(seconds * 100);
  return (
    String(Math.floor(n / 6000)).padStart(2, "0") +
    ":" +
    ((n % 6000) / 100).toFixed(2).padStart(5, "0")
  );
}
export function parseLyrics(source: string) {
  return source
    .split(/\r?\n/)
    .flatMap((line) => {
      const tokens = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
      const text = line.replace(/\[[^\]]*\]/g, "").trim();
      if (!text) return [];
      return tokens.length
        ? tokens.map((t) => ({ time: +t[1] * 60 + +t[2], text }))
        : [{ time: -1, text }];
    })
    .sort((a, b) => a.time - b.time);
}
export function demoAudio() {
  // Original eight-bar electric piano loop, rendered locally as mono PCM.
  const rate = 22050,
    samples = rate * 24;
  const buf = new ArrayBuffer(44 + samples * 2),
    d = new DataView(buf);
  function ascii(at: number, s: string) {
    for (let i = 0; i < s.length; i++) d.setUint8(at + i, s.charCodeAt(i));
  }
  ascii(0, "RIFF");
  d.setUint32(4, buf.byteLength - 8, true);
  ascii(8, "WAVEfmt ");
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 1, true);
  d.setUint32(24, rate, true);
  d.setUint32(28, rate * 2, true);
  d.setUint16(32, 2, true);
  d.setUint16(34, 16, true);
  ascii(36, "data");
  d.setUint32(40, samples * 2, true);
  const chords = [
    [41, 57, 60, 64, 67],
    [40, 55, 59, 62, 67],
    [38, 53, 57, 60, 64],
    [43, 53, 57, 59, 62],
  ];
  const mix = new Float32Array(samples);
  function note(start: number, midi: number, gain: number) {
    const f = 2 * Math.PI * 440 * 2 ** ((midi - 69) / 12);
    for (let i = 0; i < rate * 3 && start + i < samples; i++) {
      const t = i / rate;
      mix[start + i] +=
        gain *
        Math.min(1, t * 50) *
        Math.exp(-1.6 * t) *
        (Math.sin(f * t) + 0.24 * Math.sin(2.004 * f * t));
    }
  }
  for (let b = 0; b < 8; b++) {
    const chord = chords[b % 4];
    chord.forEach((m, j) => note(rate * b * 3 + j * 500, m, 0.085));
    [3, 2, 4, 1].forEach((j, k) =>
      note(Math.floor(rate * (b * 3 + 0.375 + k * 0.75)), chord[j] + 12, 0.095),
    );
  }
  mix.forEach((v, i) =>
    d.setInt16(44 + i * 2, 32767 * v * Math.min(1, (samples - i) / rate), true),
  );
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

export const modes = [
  "Balanced",
  "True Random",
  "Discovery",
  "Album Shuffle",
  "Smart Shuffle",
] as const;
export type Mode = (typeof modes)[number];
export type Context = "Songs" | "Artists" | "Albums";
export type Preferences = {
  mode: Mode;
  gap: number;
  days: number;
  reshuffle: boolean;
};
export const defaults: Preferences = {
  mode: "Balanced",
  gap: 1,
  days: 7,
  reshuffle: true,
};
export function preferences(raw?: Partial<Preferences>): Preferences {
  return {
    mode: raw?.mode && modes.includes(raw.mode) ? raw.mode : defaults.mode,
    gap: [1, 2, 3, 5, 10].includes(raw?.gap ?? 0) ? raw!.gap! : 1,
    days: [0, 1, 7, 14, 30, 90].includes(raw?.days ?? -1) ? raw!.days! : 7,
    reshuffle: raw?.reshuffle !== false,
  };
}

const artistKey = (t: Track) =>
  t.artistId || t.artists?.[0]?.id || t.artist || "";
export const albumKey = (t: Track) =>
  t.albumId ||
  (t.album ? JSON.stringify([t.albumArtist || t.artist, t.album]) : t.id);
type Bucket = { items: Track[]; tie: number };

// A max heap avoids scanning every artist for every song in a large library.
function spread(
  items: Track[],
  key: (t: Track) => string,
  gap: number,
  rank: (t: Track) => number,
  random: () => number,
  previous?: Track,
) {
  const groups = new Map<string, Bucket>();
  for (const song of items) {
    const id = key(song);
    let group = groups.get(id);
    if (!group) groups.set(id, (group = { items: [], tie: random() }));
    group.items.push(song);
  }
  const heap: Bucket[] = [],
    held: Bucket[] = [];
  const compare = (a: Bucket, b: Bucket) =>
    a.items.length - b.items.length ||
    rank(b.items[b.items.length - 1]) - rank(a.items[a.items.length - 1]) ||
    a.tie - b.tie;
  function push(g: Bucket) {
    let i = heap.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (compare(heap[parent], g) >= 0) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = g;
  }
  function pop(remaining: number) {
    // Vary the artist at the front when there's enough room to satisfy the
    // cooldown. Keep the largest group first when it risks filling the tail.
    const urgent = (heap[0].items.length - 1) * (gap + 1) + 1;
    if (
      heap.length > gap + 1 &&
      remaining > urgent + gap &&
      !rank(heap[0].items.at(-1)!)
    ) {
      const i = Math.floor(random() * heap.length);
      if (!rank(heap[i].items.at(-1)!)) {
        const selected = heap[i];
        // Removing an arbitrary leaf would break heap order. Promote it
        // through its ancestors, then remove the root normally.
        for (let j = i; j > 0; j = (j - 1) >> 1) heap[j] = heap[(j - 1) >> 1];
        heap[0] = selected;
      }
    }
    const first = heap[0],
      tail = heap.pop()!;
    if (heap.length) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1;
        if (
          child + 1 < heap.length &&
          compare(heap[child + 1], heap[child]) > 0
        )
          child++;
        if (compare(tail, heap[child]) >= 0) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = tail;
    }
    return first;
  }
  for (const [id, g] of groups) {
    g.items.sort((a, b) => rank(b) - rank(a));
    if (previous && id === key(previous)) held.push(g);
    else push(g);
  }
  const out: Track[] = [];
  while (out.length < items.length) {
    while (held.length && (held.length > gap || !heap.length)) {
      const g = held.shift()!;
      if (g.items.length) push(g);
      if (heap.length && held.length <= gap) break;
    }
    const g = pop(items.length - out.length);
    out.push(g.items.pop()!);
    g.tie = random();
    held.push(g);
  }
  return out;
}

export function plan(
  list: Track[],
  prefs: Preferences,
  recent: Record<string, number> = {},
  context: Context = "Songs",
  previous?: Track,
  random = Math.random,
  now = Date.now(),
) {
  const unique = Array.from(new Map(list.map((t) => [t.id, t])).values());
  const { mode, gap, days } = prefs;
  if (mode === "Album Shuffle") {
    const groups = new Map<string, Track[]>();
    for (const t of unique) {
      const id = albumKey(t);
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id)!.push(t);
    }
    const albums = shuffle([...groups.values()], random);
    if (
      previous &&
      albums.length > 1 &&
      albumKey(albums[0][0]) === albumKey(previous)
    )
      albums.push(albums.shift()!);
    return albums.flatMap((a) =>
      a.sort(
        (a, b) =>
          (a.discNumber || 1) - (b.discNumber || 1) ||
          (a.track || 0) - (b.track || 0),
      ),
    );
  }
  const all = shuffle(unique, random);
  const cutoff = now - days * 86400000;
  const rank = (t: Track) => {
    const stamp = Object.hasOwn(recent, t.id) ? recent[t.id] : 0;
    if (!stamp) return 0;
    if (mode === "Discovery") return stamp;
    return mode === "Smart Shuffle" && days && stamp >= cutoff ? stamp : 0;
  };
  if (mode === "Discovery") return all.sort((a, b) => rank(a) - rank(b));
  if (mode === "True Random") return all;
  const oneAlbum =
    context === "Albums" || all.every((t) => albumKey(t) === albumKey(all[0]));
  if (oneAlbum) return all.sort((a, b) => rank(a) - rank(b));
  const oneArtist =
    context === "Artists" ||
    all.every((t) => artistKey(t) === artistKey(all[0]));
  return spread(
    all,
    oneArtist ? albumKey : artistKey,
    gap,
    rank,
    random,
    previous,
  );
}
