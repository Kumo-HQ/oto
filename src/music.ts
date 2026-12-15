export type Track = {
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
