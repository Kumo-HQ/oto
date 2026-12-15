export type Palette = [number[], number[], number[]];
export const fallback: Palette = [
  [188, 73, 124],
  [113, 85, 184],
  [255, 166, 85],
];

// Reduce the cover to color bins, then reward both prevalence and separation.
export function extractPalette(data: Uint8ClampedArray): Palette {
  const bins = new Map<number, number[]>();
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    if (data[i + 3] < 128 || Math.max(r, g, b) < 26) continue;
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bin = bins.get(key) || [0, 0, 0, 0];
    bin[0] += r;
    bin[1] += g;
    bin[2] += b;
    bin[3]++;
    bins.set(key, bin);
  }
  const colors = Array.from(bins.values(), (bin) => {
    const rgb = bin.slice(0, 3).map((x) => x / bin[3]);
    const peak = Math.max(...rgb);
    const chroma = (peak - Math.min(...rgb)) / peak;
    return {
      rgb: rgb.map((x) => Math.round((x * 230) / peak)),
      weight: Math.sqrt(bin[3]) * (0.09 + chroma) * Math.sqrt(peak),
    };
  });
  if (!colors.length) return fallback;
  const chosen: number[][] = [];
  for (let i = 0; i < 3; i++) {
    let best = -1,
      next = colors[0].rgb;
    for (const { rgb, weight } of colors) {
      let distance = 300;
      for (const c of chosen)
        distance = Math.min(
          distance,
          Math.hypot(rgb[0] - c[0], rgb[1] - c[1], rgb[2] - c[2]),
        );
      const score = weight * distance;
      if (score > best) {
        best = score;
        next = rgb;
      }
    }
    chosen.push(next);
  }
  return [chosen[0], chosen[1], chosen[2]];
}

export function songPhase(id: string) {
  let hash = 0;
  for (const c of id) hash = (Math.imul(31, hash) + c.charCodeAt(0)) >>> 0;
  return (hash % 101) * 0.062;
}
