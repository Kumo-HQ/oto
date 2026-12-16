import { noise, type Context } from "./geometry";
import { moodKinds } from "./catalog";
import { sakuraGarden } from "./sakura";
import { particles } from "./particles";
import { lights, landscape } from "./scenes";
export { moodKinds };
const { sin, PI } = Math;
export function paintMood(
  g: Context,
  kind: string,
  time: number,
  energy: number,
) {
  if (!moodKinds.some((name) => name === kind)) return;
  const { width: w, height: h } = g.canvas;
  if (!w || !h) return;
  g.save();
  g.globalCompositeOperation = "source-over";
  g.imageSmoothingEnabled = false;
  if (kind === "sakura") sakuraGarden(g,time);
  else if (kind === "aurora" || kind === "stage")
    lights(g, kind === "stage", time, energy);
  else if (kind === "peaks" || kind === "tide" || kind === "retrowave")
    landscape(g, kind, time);
  else if (kind === "meteor") {
    particles(g, "stars", time, energy);
    const flight = Math.floor(time / 3.8),
      progress = (time % 3.8) / 1.8;
    if (progress < 1) {
      const x = w * (1.1 - progress * 1.25),
        y = h * (noise(flight) * 0.25 + progress * 0.52);
      g.fillStyle = "#baf4ff";
      for (let i = 0; i < 22; i++) {
        g.globalAlpha = sin(progress * PI) * (1 - i / 22);
        g.fillRect(
          Math.round(x + i * 2),
          Math.round(y - i),
          i < 2 ? 3 : 2,
          i < 2 ? 3 : 1,
        );
      }
    }
  } else particles(g, kind, time, energy);
  g.restore();
}
