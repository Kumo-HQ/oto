// Draw in the same 480 × 300 pixel space as the album lighting.
export function paintMood(
  g: CanvasRenderingContext2D,
  kind: string,
  time: number,
  energy: number,
) {
  if (kind === "none") return;
  const bats = kind === "bats",
    rain = kind === "rain",
    snow = kind === "snow",
    sparks = kind === "sparks",
    stars = kind === "stars";
  const { width: w, height: h } = g.canvas;
  g.save();
  g.globalCompositeOperation = "source-over";
  g.fillStyle = bats
    ? "#170f24"
    : rain
      ? "#a7caff"
      : snow
        ? "#fffafa"
        : sparks
          ? "#ffad53"
          : stars
            ? "#ffde95"
            : "#ff99bf";
  for (let i = 0; i < (bats ? 7 : rain ? 86 : 36); i++) {
    const seed = i * 3.47,
      speed = 0.7 + ((i * 17) % 23) / 32;
    const x =
      Math.floor(
        (i * 137 +
          53 +
          (bats
            ? time * 30 * speed
            : rain
              ? -time * 27
              : Math.sin(time * speed + seed) * 14) +
          w * 10000) %
          (w + 18),
      ) - 9;
    const y = Math.floor(
      (i * 97 +
        21 +
        (bats
          ? 15 * Math.cos(seed + time * 1.8)
          : stars
            ? 0
            : time * speed * (rain ? 115 : sparks ? -36 : 17)) +
        h * 10000) %
        h,
    );
    g.globalAlpha = bats
      ? 0.72
      : rain
        ? 0.26
        : Math.min(0.9, 0.36 + 0.19 * Math.sin(time * 2 + seed) + 0.5 * energy);
    if (bats) {
      const flap = Math.sin(time * 8 + seed) > 0 ? -2 : 1;
      g.fillRect(x - 2, y, 4, 3);
      for (const d of [-1, 1]) {
        g.fillRect(x + d * 3 - 1, y - 1, 3, 2);
        g.fillRect(x + d * 6 - 1, y + flap, 3, 2);
        g.fillRect(x + d * 7, y + flap - 1, 1, 2);
        g.fillRect(x + d, y - 2, 1, 2);
      }
    } else if (rain) {
      g.fillRect(x, y, 1, 4);
      g.fillRect(x - 1, y + 4, 1, 3);
    } else if (stars || snow) {
      g.fillRect(x, y, 1, 1);
      if (i % 3 === 0) {
        g.fillRect(x - 1, y, 3, 1);
        g.fillRect(x, y - 1, 1, 3);
      }
    } else {
      g.fillRect(x, y, 2, 2);
      if (!sparks) g.fillRect(x + 1, y - 1, 2, 2);
    }
  }
  g.restore();
}
