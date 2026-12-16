import { invoke } from "@tauri-apps/api/core";
export type Receipt = { version: string; emotions: string[]; changed: boolean };
export async function emotionPreview(id: string, tags: string[]) {
  if (tags.length > 56 || tags.some((t) => !/^[a-z][a-z0-9-]{0,47}$/.test(t)))
    throw Error(
      "Sync supports up to 56 English emotion names using letters, numbers and hyphens, up to 48 characters each.",
    );
  const cfg = await invoke<{ url: string; prefix: string } | null>(
    "bridge_config",
    { config: null, forget: false },
  );
  if (!cfg) throw Error("Connect Oto Bridge in Settings first.");
  const target = JSON.stringify([cfg.url, cfg.prefix]);
  const path =
    (await invoke<string>("bridge_path", { id })) ||
    (await invoke<string>("bridge_resolve", { id }));
  if (!path)
    throw Error(
      "Could not identify one recording. Try again after the Navidrome scan.",
    );
  if (!/\.mp3$/i.test(path))
    throw Error("Emotion sync currently supports MP3 files only.");
  const current = await invoke<Receipt>("bridge_emotions", {
    path,
    target,
    version: null,
    emotions: null,
  });
  return { path, target, current, tags };
}
export function sameTags(a: string[], b: string[]) {
  return (
    JSON.stringify([...new Set(a)].sort()) ===
    JSON.stringify([...new Set(b)].sort())
  );
}
export async function publishEmotions({
  path,
  target,
  current,
  tags,
}: Awaited<ReturnType<typeof emotionPreview>>) {
  const result = await invoke<Receipt>("bridge_emotions", {
    path,
    target,
    version: current.version,
    emotions: tags,
  });
  if (!sameTags(result.emotions, tags))
    throw Error("Bridge returned different tags. Check the file.");
}
