import { noise, type Context } from "./geometry";
const { sin, cos, PI } = Math;
const cache = new Map<string, HTMLCanvasElement>();
function disc(
  g: Context,
  x: number,
  y: number,
  r: number,
  top: string,
  bottom: string,
  striped = false,
) {
  const gradient = g.createLinearGradient(0, y - r, 0, y + r);
  gradient.addColorStop(0, top);
  gradient.addColorStop(1, bottom);
  g.fillStyle = gradient;
  for (let i = -r; i < r; i++) {
    if (striped && i > 0 && i % 4 === 0) continue;
    const dx = Math.round(Math.sqrt(r * r - i * i));
    g.fillRect(x - dx, y + i, 2 * dx, 1);
  }
}

// Keep the high-contrast details along the edges so lyrics remain readable.
export function landscape(g: Context, kind: string, t: number) {
  const { width: w, height: h } = g.canvas;
  const r = Math.max(4, Math.min(27, Math.floor(Math.min(w, h) * 0.105)));
  const x = Math.round(w * 0.79),
    y = Math.round(h * 0.22 + 2 * sin(t * 0.55));
  const retro = kind === "retrowave",
    sea = kind === "tide";
  g.globalAlpha = 0.78;
  disc(
    g,
    x,
    y,
    r,
    sea ? "#fffcdc" : "#ffe796",
    sea ? "#a8deff" : "#ff5b95",
    retro,
  );
  if (retro) {
    const horizon = h * 0.72;
    g.strokeStyle = "#f993de";
    g.lineWidth = 1;
    g.globalAlpha = 0.53;
    g.beginPath();
    for (let i = -11; i <= 11; i++) {
      const offset = (i * w) / 12 + sin(t * 0.39) * w * 0.04;
      g.moveTo(w / 2 + offset * 0.27, horizon);
      g.lineTo(w / 2 + offset, h);
    }
    for (let i = 0; i < 8; i++) {
      const z = ((i + t * 1.65) % 8) / 8;
      const yy = horizon + (h - horizon) * z * z;
      g.moveTo(0, yy);
      g.lineTo(w, yy);
    }
    g.stroke();
    return;
  }
  const step = Math.max(2, Math.ceil(w / 100));
  for (let band = 0; band < 3; band++) {
    g.fillStyle = sea
      ? ["#70d8ec", "#5785da", "#355490"][band]
      : ["#d99bba", "#967bbe", "#66589b"][band];
    g.globalAlpha = 0.32 + band * 0.11;
    const scroll = t * (band + 1) * (sea ? 0.68 : 0.12);
    for (let i = 0; i < w; i += step) {
      const u = (i / w) * PI * 2 + scroll + band * 3;
      const ridge = sea
        ? 0.022 * sin(2 * u) + 0.013 * cos(5 * u)
        : 0.11 * sin(u) + 0.035 * cos(4 * u) + 0.016 * sin(13 * u);
      const top = Math.floor(h * ((sea ? 0.75 : 0.72) + band * 0.085 + ridge));
      g.fillRect(i, top, step, h - top);
    }
  }
  if (sea) {
    g.fillStyle = "#d7ffff";
    for (let i = 0; i < 12; i++) {
      g.globalAlpha = 0.4 + 0.23 * sin(t * 2 + i);
      g.fillRect(
        x + sin(i * 42 + t) * r - r * 0.6,
        h * (0.8 + i * 0.016),
        r * (0.7 + 0.55 * cos(t + i)),
        1,
      );
    }
  }
}

export function lights(g: Context, stage: boolean, t: number, energy: number) {
  const { width: w, height: h } = g.canvas;
  for (let i = 0; i < 3; i++) {
    const hue = (
      stage
        ? ["#ff7ab6", "#ffcc85", "#9293ff"]
        : ["#77fada", "#74cfff", "#b087ff"]
    )[i];
    const phase = t * (stage ? 0.75 : 0.42) + i * 2.1;
    if (stage) {
      const grad = g.createLinearGradient(0, 0, 0, h * 0.95);
      grad.addColorStop(0, hue);
      grad.addColorStop(1, hue + "00");
      g.fillStyle = grad;
      g.globalAlpha = 0.26 + 0.09 * sin(phase) + energy * 0.18;
      const origin = w * (0.13 + i * 0.37),
        focus = origin + w * 0.32 * sin(phase);
      g.beginPath();
      g.moveTo(origin - 2, 0);
      g.lineTo(origin + 2, 0);
      g.lineTo(focus + w * 0.21, h);
      g.lineTo(focus - w * 0.21, h);
      g.fill();
    } else {
      let beam = cache.get(hue);
      if (!beam) {
        beam = document.createElement("canvas");
        beam.width = 1;
        beam.height = 96;
        const ctx = beam.getContext("2d")!;
        const grad = ctx.createLinearGradient(0, 0, 0, 96);
        grad.addColorStop(0, hue + "00");
        grad.addColorStop(0.64, hue + "55");
        grad.addColorStop(0.85, hue);
        grad.addColorStop(1, hue + "00");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 1, 96);
        cache.set(hue, beam);
      }
      const dx = Math.max(2, Math.ceil(w / 125));
      const strength = 0.42 + 0.1 * sin(phase) + energy * 0.15;
      for (let x = 0; x < w; x += dx) {
        const u = (x / w) * 6;
        const edge =
          h *
          (0.24 +
            0.1 * sin(u + phase) +
            0.038 * cos(3 * u - phase) +
            0.036 * i);
        const length =
          h * (0.34 + 0.09 * sin(u * 2 - phase) + 0.09 * noise(x + i));
        g.globalAlpha =
          strength * (0.58 + 0.28 * sin(u * 4 + phase) + 0.14 * noise(i + x));
        g.drawImage(beam, x, edge - 0.85 * length, dx, length);
      }
    }
  }
}
