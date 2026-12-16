import { noise, type Context } from "./geometry";

const { round, sin, cos, PI } = Math;
function surface(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext("2d")!;
}

// Paint a five-petal blossom once, including the split tips and gold stamens.
function flower(color: string) {
  const g = surface(17, 17);
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * PI) / 5;
    for (let y = 1; y <= 7; y++) {
      const span = [0, 1, 2, 3, 3, 3, 2, 2][y];
      for (let x = -span; x <= span; x++) {
        if (y === 7 && x === 0) continue;
        g.fillStyle = y < 4 ? "#ed7298" : y === 7 ? "#fff2e6" : color;
        g.fillRect(
          round(8 + y * sin(a) + x * cos(a)),
          round(8 - y * cos(a) + x * sin(a)),
          1,
          1,
        );
      }
    }
  }
  for (let i = 0; i < 5; i++) {
    g.fillStyle = "#ffd688";
    g.fillRect(
      round(8 + 2 * sin((i * 2 * PI) / 5)),
      round(8 - 2 * cos((i * 2 * PI) / 5)),
      1,
      1,
    );
  }
  return g.canvas;
}
let blooms: HTMLCanvasElement[] | undefined;
function canopy(
  g: Context,
  length: number,
  seed: number,
  flowers: HTMLCanvasElement[],
) {
  const stems: number[][] = [];
  function twig(x: number, y: number, dx: number, dy: number, r: number) {
    const n = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        px = round(x + dx * u),
        py = round(y + dy * u - 2 * sin(PI * u));
      const thick = Math.ceil(r * (1 - u * 0.65));
      g.fillStyle = "#47203b";
      g.fillRect(px, py, thick, thick);
      g.fillStyle = "#8c4759";
      g.fillRect(px, py, thick, 1);
    }
  }
  const depth = Math.min(34, g.canvas.height * 0.18);
  twig(-4, depth, length, -depth + 3, 6);
  for (let i = 0; i < 10; i++) {
    const u = i / 10,
      x = round(u * length),
      y = round(depth * (1 - u) + 3 * u - 2 * sin(PI * u));
    const dx = round(length * (0.06 + 0.12 * noise(seed + i)));
    const dy = round((i % 2 ? -1 : 1) * depth * (0.28 + noise(i + 3) * 0.58));
    twig(x, y, dx, dy, 2);
    stems.push([x + dx, y + dy], [x, y]);
  }
  for (const [x, y] of stems) {
    for (let j = 0; j < 5; j++) {
      const f = noise(seed++),
        size = round(4 + f * 7);
      const px = round(x + noise(seed + 10) * 14 - 7),
        py = round(y + noise(seed + 20) * 10 - 5);
      g.fillStyle = j < 3 ? "#b05078" : "#f38ca3";
      g.fillRect(px - 2, py - 2, 4, 4);
      if (j >= 2)
        g.drawImage(
          flowers[j % 2],
          (px - size / 2) | 0,
          (py - size / 2) | 0,
          size,
          size,
        );
    }
  }
}
function backdrop(w: number, h: number, flowers: HTMLCanvasElement[]) {
  const g = surface(w, h);
  g.imageSmoothingEnabled = false;
  const base = round(h * 0.91),
    peak = round(h * 0.61),
    cx = round(w * 0.71);
  const rise = base - peak,
    span = Math.min(w * 0.35, rise * 2.3);
  const sun = round(cx + span * 0.44),
    sy = round(peak + rise * 0.19),
    r = Math.max(3, round(Math.min(w * 0.085, h * 0.116)));
  const glow = g.createRadialGradient(sun, sy, 0, sun, sy, r * 3.6);
  glow.addColorStop(0, "#ffab6dad");
  glow.addColorStop(0.48, "#ff7b6944");
  glow.addColorStop(1, "#f05e7800");
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
  const light = g.createLinearGradient(0, sy - r, 0, sy + r);
  light.addColorStop(0, "#ffe8ac");
  light.addColorStop(1, "#f97474");
  g.fillStyle = light;
  for (let i = -r; i < r; i++) {
    const dx = round(Math.sqrt(r * r - i * i));
    g.fillRect(sun - dx, sy + i, dx * 2, 1);
  }
  // The snow line breaks into narrow gullies on the shaded face.
  for (let x = -Math.floor(span); x <= span; x++) {
    const u = x / span,
      d = Math.max(0, (Math.abs(u) - 0.09) / 0.91);
    const top = peak + round(rise * (1 - Math.pow(1 - d, 1.55)));
    const snow =
      peak +
      round(
        rise *
          (0.32 +
            0.055 * sin(x * 0.57) +
            0.08 * cos(x * 0.21) +
            0.07 * noise(x)),
      );
    g.fillStyle = "#595287";
    g.fillRect(cx + x, top, 1, base - top);
    if (snow > top) {
      g.fillStyle = "#b3b4df";
      g.fillRect(cx + x, top, 1, snow - top);
    }
  }
  // The sun catches the eastern face along a diagonal ridge.
  for (let y = 0; y < rise; y++) {
    const progress = y / rise;
    const edge = span * (0.09 + 0.91 * (1 - Math.pow(1 - progress, 1 / 1.55)));
    const ridge = span * (0.036 - 0.23 * progress + 0.014 * sin(y * 0.65));
    for (let x = round(ridge); x < edge; x++) {
      const line =
        0.32 + 0.055 * sin(x * 0.57) + 0.08 * cos(x * 0.21) + 0.07 * noise(x);
      g.fillStyle =
        progress < line
          ? "#ffe0cf"
          : x < ridge + span * 0.045
            ? "#b97e99"
            : "#98688f";
      g.fillRect(cx + x, peak + y, 1, 1);
    }
  }
  for (let band = 0; band < 2; band++) {
    g.fillStyle = band ? "#49385e" : "#73537b";
    for (let x = 0; x < w; x++) {
      const y =
        round(
          h *
            (0.86 +
              band * 0.064 +
              0.045 * sin((13 * x) / w + band * 3) +
              0.018 * cos(x * 0.13)),
        ) - round(noise(x) * 3);
      g.fillRect(x, y, 1, h - y);
    }
  }
  // A vermilion gate on the opposite shoreline.
  const unit = Math.min(w / 165, h / 107);
  if (unit >= 0.6) {
    g.save();
    g.translate(round(w * 0.15), round(h * 0.92));
    g.scale(unit, unit);
    g.fillStyle = "#bb4351";
    for (const x of [-10, 7]) {
      g.fillRect(x, -22, 3, 23);
      g.fillStyle = "#522642";
      g.fillRect(x, -4, 3, 5);
      g.fillStyle = "#bb4351";
    }
    g.fillRect(-14, -23, 28, 3);
    g.fillRect(-13, -16, 26, 2);
    g.fillRect(-2, -20, 4, 4);
    g.fillStyle = "#49223e";
    g.fillRect(-15, -25, 30, 2);
    for (const x of [-17, 13]) g.fillRect(x, -26, 4, 2);
    g.fillStyle = "#ffc680";
    g.fillRect(-1, -19, 2, 3);
    g.restore();
  }
  canopy(g, Math.min(round(w * 0.32), 132), 8, flowers);
  g.save();
  g.translate(w, 0);
  g.scale(-1, 1);
  canopy(g, Math.min(round(w * 0.19), 86), 45, flowers);
  g.restore();
  return g.canvas;
}

const gardens = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
export function sakuraGarden(g: Context, time: number) {
  const { width: w, height: h } = g.canvas;
  blooms ??= [flower("#ffb1c5"), flower("#ffe3ee")];
  // Limit the cached landscape resolution. Falling flowers keep their own pixel sizes.
  const scale = Math.max(1, w / 520, h / 310),
    bw = Math.max(1, round(w / scale)),
    bh = Math.max(1, round(h / scale));
  let view = gardens.get(g.canvas);
  if (!view || view.width !== bw || view.height !== bh) {
    view = backdrop(bw, bh, blooms);
    gardens.set(g.canvas, view);
  }
  g.globalAlpha = 0.88;
  g.drawImage(view, 0, 0, w, h);
  g.fillStyle = "#ffe1de";
  for (let i = 0; i < 11; i++) {
    const x = w * (0.32 + noise(i) * 0.61 + 0.08 * sin(time * 0.17 + i * 13));
    const y = h * (0.78 + 0.13 * noise(i + 17));
    g.globalAlpha = 0.12 + 0.07 * sin(time * 0.6 + i);
    g.fillRect(
      round(x),
      round(y),
      round(w * (0.05 + noise(i + 23) * 0.13)),
      Math.max(1, round(h * 0.009)),
    );
  }
  const spacing = Math.max(70, Math.sqrt((w * h) / 96));
  const breeze = 42 * Math.pow(0.5 + 0.5 * sin(time * 0.79), 5);
  for (let col = -1; col * spacing < w + 30; col++) {
    const fall = time * (19 + noise(col) * 19),
      start = -Math.floor(fall / spacing) - 1;
    for (let row = start; row < start + h / spacing + 3; row++) {
      const f = noise(col * 47 + row * 13.7),
        phase = time * (0.75 + f) + f * 31;
      const x =
        spacing * (col + 0.1 + 0.8 * f) + sin(phase) * 13 + breeze * (0.5 + f);
      const y = spacing * (row + noise(f * 79)) + fall + 3 * cos(phase);
      if (x < -12 || x > w + 12 || y < -12 || y > h + 12) continue;
      const size = (0.72 + 0.39 * f) * (1 + 0.11 * sin(phase * 1.6));
      g.save();
      g.translate(x, y);
      g.rotate(phase * 0.65);
      g.scale(size, size);
      g.globalAlpha = 0.5 + 0.26 * f;
      if (f > 0.73) g.drawImage(blooms[f > 0.88 ? 1 : 0], -7, -7, 14, 14);
      else {
        g.scale(0.42 + 0.58 * Math.abs(cos(phase)), 1);
        g.fillStyle = f > 0.33 ? "#ffaccb" : "#ffe2ed";
        g.fillRect(-2, -3, 4, 6);
        g.fillRect(-3, -2, 6, 3);
        g.fillStyle = "#ef759a";
        g.fillRect(-1, 2, 2, 2);
      }
      g.restore();
    }
  }
}
