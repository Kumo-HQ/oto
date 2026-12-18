import { writable } from "svelte/store";

type Phase =
  "idle" | "checking" | "ready" | "downloading" | "installing" | "error";
type Status = {
  phase: Phase;
  version?: string;
  checked?: Date;
  error?: string;
  percent?: number;
};

export function createUpdates(api: {
  check: () => Promise<string | null>;
  download: (
    version: string,
    progress: (percent: number) => void,
  ) => Promise<void>;
  save: () => Promise<void>;
  install: () => Promise<void>;
}) {
  let state: Status = { phase: "idle" };
  const store = writable(state);
  const set = (value: Status) => store.set((state = value));
  const busy = () =>
    ["checking", "downloading", "installing"].includes(state.phase);

  async function check() {
    if (busy()) return;
    set({ ...state, phase: "checking", error: undefined });
    try {
      const version = await api.check();
      set({
        phase: "ready",
        version: version ?? undefined,
        checked: new Date(),
      });
    } catch (e) {
      set({ phase: "error", error: String(e) });
    }
  }

  async function install() {
    const version = state.version;
    if (busy() || !version) return;
    set({ phase: "downloading", version });
    try {
      await api.download(version, (percent) => {
        if (state.phase === "downloading") set({ ...state, percent });
      });
      set({ phase: "installing", version });
      await api.save();
      await api.install();
    } catch (e) {
      set({ phase: "error", error: String(e) });
    }
  }

  return { subscribe: store.subscribe, check, install };
}
