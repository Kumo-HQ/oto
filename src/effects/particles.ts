import { noise, type Context } from "./geometry";
const { sin, cos, PI } = Math;
const sprites: Record<string, string[]> = {
  snow: [
    ".....#.....",
    "...#.#.#...",
    ".#..###..#.",
    "..#..#..#..",
    ".###.#.###.",
    "....###....",
    ".###.#.###.",
    "..#..#..#..",
    ".#..###..#.",
    "...#.#.#...",
    ".....#.....",
  ],
  hearts: [
    ".###...###.",
    "##++#.#####",
    "#+#########",
    "###########",
    ".#########.",
    "..#######..",
    "...#####...",
    "....###....",
    ".....#.....",
  ],
  rain: ["#", "#", "#", "#", "#", "#", "#"],
  stars: [
    "...#...",
    "...#...",
    "..###..",
    "###+###",
    "..###..",
    "...#...",
    "...#...",
  ],
  sparks: [".#.", "#+#", "###", ".#."],
  petals: [".##.##.", "###+###", "##++###", ".####..", "..##..."],
  bats: [
    "#...........#",
    "###..#.#..###",
    ".###########.",
    "..###+++###..",
    "...#.###.#...",
    "......#......",
  ],
  flap: [
    ".............",
    ".....#.#.....",
    "...#######...",
    "###.##+##.###",
    "#....###....#",
    "......#......",
  ],
};
const colors: Record<string, string> = {
  snow: "#e2f5ff",
  hearts: "#ff84ad",
  stars: "#ffe9a1",
  sparks: "#ffad53",
  rain: "#a7caff",
  petals: "#ffaccf",
  bats: "#140c23",
  flap: "#140c23",
};
const cache = new Map<string, HTMLCanvasElement>();
function sprite(kind: string) {
  const cached = cache.get(kind);
  if (cached) return cached;
  const rows = sprites[kind],
    c = document.createElement("canvas");
  c.width = rows[0].length;
  c.height = rows.length;
  const ctx = c.getContext("2d")!;
  rows.forEach((row, y) =>
    [...row].forEach((cell, x) => {
      if (cell === ".") return;
      ctx.fillStyle =
        cell === "+"
          ? kind === "bats" || kind === "flap"
            ? "#b05787"
            : "#fff3ee"
          : colors[kind];
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  cache.set(kind, c);
  return c;
}

// Stable cell coordinates keep the same particles in view when the frame grows.
export function particles(g: Context, kind: string, t: number, energy: number) {
  const { width: w, height: h } = g.canvas;
  const bats = kind === "bats",
    rain = kind === "rain",
    stars = kind === "stars",
    hearts = kind === "hearts",
    sparks = kind === "sparks",
    petals = kind === "petals";
  const spacing = Math.max(
    bats ? 142 : rain ? 44 : hearts ? 105 : stars ? 68 : 84,
    Math.sqrt((w * h) / 150),
  );
  const art = sprite(kind);
  const flap = bats ? sprite("flap") : art;
  // Horizontal flight uses the same field as falling particles, with axes swapped.
  const across = bats ? h : w,
    along = bats ? w : h;
  for (let col = 0; col * spacing < across + 24; col++) {
    const speed = 0.72 + noise(col) * 0.56;
    const travel =
      t *
      speed *
      (bats ? 44 : rain ? 145 : stars || hearts ? 0 : sparks ? -42 : 27);
    const start = Math.floor(-travel / spacing) - 1;
    const end = start + Math.ceil(along / spacing) + 2;
    for (let row = start; row <= end; row++) {
      const f = noise(col * 73 + row * 9.77);
      const phase = t * (1.1 + f) + f * 31;
      const life = (t / (3.3 + f) + f * 7) % 1;
      const lateral =
        col * spacing +
        spacing * (0.12 + 0.76 * f) +
        sin(phase) * (rain ? 2 : stars ? 1 : petals ? 19 : 10);
      const axial =
        row * spacing + travel + spacing * (hearts ? 1 - life : (f * 17) % 1);
      const x = bats ? axial : lateral,
        y = bats ? lateral : axial;
      if (x > w + 18 || y > h + 18 || x < -18 || y < -18) continue;
      const image = bats && sin(t * 8 + f * 17) > 0 ? flap : art;
      const pulse = 1 + 0.11 * sin(phase * 1.35);
      const pop = hearts
        ? Math.min(1, life * 6) + 0.22 * sin(Math.min(1, life * 3) * PI)
        : 1;
      const scale =
        (0.88 + f * 0.55) *
        pulse *
        pop *
        (stars ? 0.77 : sparks ? 1.1 : bats ? 1.4 : 1);
      const angle = rain
        ? 0.2 + 0.07 * sin(phase)
        : petals
          ? phase
          : sin(phase) * (bats ? 0.19 : hearts ? 0.24 : 0.48);
      g.globalAlpha = hearts
        ? 0.72 * sin(life * PI)
        : rain
          ? 0.33
          : bats
            ? 0.8
            : stars
              ? 0.43 + 0.28 * sin(phase * 1.8) + 0.18 * energy
              : 0.46 + 0.26 * f;
      g.save();
      g.translate(x, y);
      g.rotate(angle);
      g.scale(scale, scale);
      g.drawImage(image, -image.width / 2, -image.height / 2);
      g.restore();
    }
  }
}
