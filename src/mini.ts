export const parts = [
  { id: "art", label: "Artwork", icon: "artwork" },
  { id: "lyrics", label: "Lyrics", icon: "Lyrics Studio" },
  { id: "wave", label: "Waveform", icon: "waveform" },
  { id: "controls", label: "Controls", icon: "play" },
  { id: "progress", label: "Progress", icon: "sliders" },
] as const;
export type MiniLayout = Record<(typeof parts)[number]["id"], boolean>;
const full = {
  art: true,
  lyrics: true,
  wave: true,
  controls: true,
  progress: true,
};
export const layouts: Record<string, MiniLayout> = {
  Default: full,
  Compact: { ...full, lyrics: false, wave: false },
  Karaoke: { ...full, wave: false, controls: false },
  Visualizer: { ...full, lyrics: false, controls: false },
};
export function miniLayout(saved?: Partial<MiniLayout>) {
  const layout = { ...full };
  for (const { id } of parts) layout[id] = saved?.[id] !== false;
  return layout;
}
