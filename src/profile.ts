import { invoke, isTauri } from "@tauri-apps/api/core";

type Documents = Record<string, string>;
type Data = { documents: Documents; recent: Record<string, number> };
type Outcome = "playing" | "paused" | "skipped" | "completed" | "interrupted";
type Listen = {
  event: string;
  song: string;
  started: number;
  listened: number;
  duration: number;
  outcome: Outcome;
  qualified: boolean;
};

export class Profile {
  docs: Documents = Object.create(null);
  recent: Record<string, number> = Object.create(null);
  private sql = false;
  private listen?: Listen;
  private lastTime = 0;
  private lastTick = 0;
  private writeFailed = false;
  private writes = Promise.resolve();
  constructor(
    readonly scope: string,
    private warn: (message: string) => void,
  ) {}
  async open() {
    const legacy: Documents = {};
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(this.scope)) continue;
      const name = k.slice(this.scope.length);
      if (
        [
          "offlineOrder",
          "offlineResume",
          "order",
          "libraryInterval",
          "firstSeen",
          "resume",
          "tags",
          "tagAliases",
          "presets",
          "presetRules",
          "recommend",
          "weeklyMixes",
          "playback",
          "overrides",
          "autoLyrics",
          "prepareLyrics",
          "prepareMood",
          "uploadOptions",
        ].includes(name) ||
        name.startsWith("offline:") ||
        name.startsWith("jp:") ||
        name.startsWith("emotion:") ||
        name.startsWith("lyrics:")
      )
        legacy[name] = localStorage.getItem(k)!;
    }
    this.docs = legacy;
    if (!isTauri()) return this;
    try {
      const data = await invoke<Data>("local_profile", {
        profile: this.scope,
        legacy,
      });
      this.docs = data.documents;
      this.recent = Object.assign(Object.create(null), data.recent);
      this.sql = true;
    } catch {
      this.warn(
        "SQLite unavailable. Playback changes will use browser storage. History is unavailable.",
      );
    }
    return this;
  }
  read(name: string) {
    try {
      return JSON.parse(this.docs[name] ?? "null");
    } catch {
      return null;
    }
  }
  save(changes: Documents, listen?: Listen) {
    Object.assign(this.docs, changes);
    if (!this.sql) {
      try {
        for (const [name, value] of Object.entries(changes))
          localStorage.setItem(this.scope + name, value);
      } catch {
        this.writeFailed = true;
        this.warn("Local storage is full. Changes may not be saved.");
      }
      return;
    }
    const event = listen ? { ...listen } : null;
    this.writes = this.writes
      .then(() =>
        invoke<void>("save_local", {
          profile: this.scope,
          changes,
          listen: event,
        }),
      )
      .catch(() => {
        this.writeFailed = true;
        this.warn("Oto could not save changes to its local database.");
      });
  }
  async beforeUpdate() {
    await this.flush();
    if (this.writeFailed)
      throw "Update stopped because Oto could not save local changes. Check free space and restart Oto.";
  }
  async history() {
    if (!this.sql) return null;
    if (this.listen) this.checkpoint({});
    await this.flush();
    return invoke<import("./insights").EventRow[]>("listening_history", {
      profile: this.scope,
    });
  }
  flush() {
    return this.writes;
  }
  start(id: string, time: number, duration: number) {
    this.listen ??= {
      event: crypto.randomUUID(),
      song: id,
      started: Date.now(),
      duration: Number.isFinite(duration) ? Math.round(duration * 1000) : 0,
      listened: 0,
      qualified: false,
      outcome: "playing",
    };
    this.listen.outcome = "playing";
    this.anchor(time);
    this.save({}, this.listen);
  }
  anchor(time: number) {
    this.lastTime = time;
    this.lastTick = performance.now();
  }
  sample(time: number, duration: number) {
    const l = this.listen;
    if (!l || l.outcome !== "playing") return;
    const ms = (time - this.lastTime) * 1000;
    const elapsed = performance.now() - this.lastTick;
    this.anchor(time);
    // Large position jumps are seeks, not listening time.
    if (ms <= 0 || ms > elapsed + 500) return;
    l.listened += Math.round(ms);
    if (Number.isFinite(duration) && duration > 0)
      l.duration = Math.round(duration * 1000);
    if (l.listened >= Math.min(30000, (l.duration || 60000) / 2))
      this.qualify(l);
  }
  private qualify(l: Listen) {
    l.qualified = true;
    this.recent[l.song] = l.started;
  }
  checkpoint(changes: Documents) {
    this.save(changes, this.listen);
  }
  finish(outcome: Outcome) {
    const l = this.listen;
    if (!l) return;
    l.outcome = outcome;

    this.save({}, l);
    if (outcome !== "paused") this.listen = undefined;
  }
}
