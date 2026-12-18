import { stamp } from "./music.ts";
export type Line = { text: string; time: number };
export type Remote = {
  synced: boolean;
  offset?: number;
  line?: { start?: number; value: string }[];
};
export type Receipt = {
  version: string;
  path: string;
  previous: string | null;
  changed: boolean;
};
export type SyncState =
  | "Lyrics rejected"
  | "No lyrics"
  | "Checking…"
  | "Saved · awaiting Navidrome"
  | "Local only"
  | "Local changes"
  | "Uploading…"
  | "Verified in Navidrome"
  | "Sync failed"
  | "Review required"
  | "On Navidrome";
export type Status = { state: SyncState; detail?: string };
export type UploadKind = "discovered" | "edited";
export type UploadOptions = Record<UploadKind, boolean> & {
  emotions?: boolean;
  furigana?: boolean;
};
export type Proof = {
  path: string;
  version: string;
  previous?: string | null;
  target: string;
};
export function lrc(lines: Line[]) {
  return lines.map((l) => "[" + stamp(l.time) + "]" + l.text).join("\n") + "\n";
}
export function confirmed(sets: Remote[] | null, lines: Line[]) {
  return (
    !!lines.length &&
    !!sets?.some(
      (set) =>
        set.synced &&
        set.line?.length === lines.length &&
        set.line.every(
          (l, i) =>
            l.start != null &&
            l.value === lines[i].text &&
            Math.abs(l.start + (set.offset || 0) - lines[i].time * 1000) <= 10,
        ),
    )
  );
}
export const waiting = "Saved · awaiting Navidrome";
export async function verifySaved(
  read: () => Promise<Remote[] | null>,
  lines: Line[],
  active: () => boolean,
  delays = [1500, 3000, 6000, 12000, 25000],
) {
  for (const ms of delays) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    if (!active()) return false;
    try {
      const sets = await read();
      if (!active()) return false;
      if (confirmed(sets, lines)) return true;
    } catch {
      // The bridge already saved the file. Only retry the read.
    }
  }
  return false;
}
export function canPublish(
  kind: UploadKind,
  path: string,
  version: string,
  hasServerLyrics: boolean,
  proof?: Proof,
) {
  if (version === "missing") return !hasServerLyrics;
  return proof?.path === path && proof.version === version;
}
export async function publishAutomatically(input: {
  kind: UploadKind;
  lines: Line[];
  id: string;
  proof?: Proof;
  active: () => boolean;
  call: <T>(name: string, args: Record<string, unknown>) => Promise<T>;
  remember: (proof: Proof) => void;
}): Promise<Status> {
  const { kind, lines, id, active, call, remember } = input;
  const local: Status = {
    state: kind === "edited" ? "Local changes" : "Local only",
  };
  if (!lines.length || lines.some((l) => l.time < 0))
    return { ...local, detail: "Save a synced timeline first." };
  try {
    const config = await call<{ url: string; prefix: string } | null>(
      "bridge_config",
      { config: null, forget: false },
    );
    if (!config)
      return {
        state: "Sync failed",
        detail: "Connect Oto Bridge in Settings.",
      };
    const target = JSON.stringify([config.url, config.prefix]);
    const proof = input.proof?.target === target ? input.proof : undefined;
    const remote = await call<Remote[] | null>("lyrics", { id });
    if (confirmed(remote, lines)) return { state: "Verified in Navidrome" };
    const reported = await call<string>("bridge_path", { id });
    if (!active()) return local;
    const path =
      reported || proof?.path || (await call<string>("bridge_resolve", { id }));
    if (!path)
      return {
        state: "Review required",
        detail: "No unique recording found. Set its path in Lyrics Studio.",
      };
    if (!active()) return local;
    const preview = await call<Receipt>("bridge_sync", {
      path,
      version: null,
      lyrics: null,
      restore: null,
    });
    if (
      !canPublish(
        kind,
        path,
        preview.version,
        !!remote?.some((set) => set.line?.length),
        proof,
      )
    )
      return {
        state: "Review required",
        detail:
          "Existing lyrics protected. Review in Lyrics Studio before replacing.",
      };
    if (!active()) return local;
    const saved = await call<Receipt>("bridge_sync", {
      path,
      version: preview.version,
      lyrics: lrc(lines),
      restore: null,
    });
    remember({
      path,
      version: saved.version,
      target,
      previous:
        proof && proof.version === saved.previous
          ? proof.previous
          : saved.previous,
    });
    if (!active()) return local;
    try {
      if (confirmed(await call<Remote[] | null>("lyrics", { id }), lines))
        return { state: "Verified in Navidrome" };
    } catch {
      /* Retry verification in the background. */
    }
    return { state: waiting };
  } catch (e) {
    return { state: "Sync failed", detail: String(e) };
  }
}
