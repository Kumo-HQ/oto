export const styles = ["Mirror", "Skyline", "Pixels", "Ribbon"] as const;
export const palettes = {
  Sunset: ["#ffdc96", "#ffa458", "#eb7396"],
  Lagoon: ["#acffeb", "#39e7ce", "#509afd"],
  Iris: ["#ffc6ef", "#cf94ff", "#7466ff"],
  Mint: ["#f6ff9f", "#7decb4", "#30aca3"],
  Ice: ["#ffffff", "#dfeaff", "#93b5ff"],
};
export type WavePrefs = {
  style: (typeof styles)[number];
  color: keyof typeof palettes;
  strength: number;
};
export function wavePrefs(raw?: Partial<WavePrefs>): WavePrefs {
  return {
    style: raw?.style && styles.includes(raw.style) ? raw.style : "Mirror",
    color:
      raw?.color && Object.hasOwn(palettes, raw.color) ? raw.color : "Sunset",
    strength:
      typeof raw?.strength === "number"
        ? Math.max(25, Math.min(250, raw.strength))
        : 100,
  };
}
export const sample = Array.from(
  { length: 64 },
  (_, i) =>
    0.06 +
    Math.abs(Math.sin(i * 0.13) * Math.cos(i * 0.26) * 0.67) +
    0.15 * Math.sin(i * 1.45) ** 2,
);
