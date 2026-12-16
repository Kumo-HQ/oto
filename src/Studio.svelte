<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { lookup, shift, captions } from "./lookup";
  import { stamp, type Track } from "./music";
  import { tick, onDestroy } from "svelte";
  export let song: Track,
    draft: string,
    editing: boolean,
    offset: number,
    source: string,
    original: string,
    save: (initial: string) => void,
    position: () => number,
    seek: (n: number) => void;
  let alive = true,
    initial = "";
  onDestroy(() => (alive = false));
  let title = song.title,
    artist = song.artist,
    results: Awaited<ReturnType<typeof lookup>> = [],
    busy = false,
    status = "",
    panel = "Edit",
    idx = 0,
    selected = 0,
    box: HTMLDivElement,
    file: HTMLInputElement;
  $: rows = draft.split(/\r?\n/);
  $: candidate = results[idx];
  $: preview = candidate?.syncedLyrics?.trim() || candidate?.plainLyrics || "";
  function replace(text: string) {
    if (editing && !confirm("Replace unsaved changes in this draft?")) return;
    initial = text;
    draft = text;
    editing = true;
    offset = selected = 0;
    panel = "Edit";
    status = "";
  }
  async function search() {
    busy = true;
    results = [];
    idx = 0;
    status = "";
    try {
      results = await lookup(song, title, artist);
      if (!results.length)
        status = "No matches. Try a shorter title or another spelling.";
    } catch {
      status = "Could not reach LRCLIB. Try again later or import a file.";
    } finally {
      busy = false;
    }
  }
  async function read(f?: File) {
    if (!f) return;
    const before = draft;
    try {
      if (f.size > 1024 * 1024) throw Error();
      const raw = await f.text();
      const text = /\.(srt|vtt)$/i.test(f.name) ? captions(raw) : raw;
      if (!text.trim()) throw Error();
      if (alive && before === draft) replace(text);
    } catch {
      status =
        "Could not read lyrics. Choose a UTF-8 file under 1 MB with valid text or captions.";
    }
  }
  async function download() {
    try {
      status =
        "Saved in Downloads · " +
        (await invoke<string>("export_lrc", {
          title: song.title,
          body: shift(draft, offset),
        }));
    } catch {
      status = "Could not export to Downloads.";
    }
  }
  function start(line: string) {
    const m = line.match(/\[(\d+):(\d+(?:\.\d+)?)\]/);
    return m ? +m[1] * 60 + +m[2] : -1;
  }
  async function mark(delta?: number) {
    const line = rows[selected];
    if (!line?.trim()) return;
    const t =
      delta === undefined
        ? position() - (offset || 0) / 1000
        : start(line) + delta;
    const next = rows.slice();
    next[selected] =
      "[" +
      stamp(Math.max(0, t)) +
      "]" +
      line.replace(/^(?:\s*\[\d+:\d+(?:\.\d+)?\])+/, "");
    draft = next.join("\n");
    editing = true;
    if (delta === undefined) {
      const i = rows.findIndex((l, i) => i > selected && l.trim() !== "");
      if (i >= 0) selected = i;
      await tick();
      box?.children[selected]?.scrollIntoView({ block: "nearest" });
    }
  }
  function open(p: string) {
    panel = p;
    status = "";
    if (p === "Sync") {
      const expanded = draft.replace(
        /((?:\[\d+:\d+(?:\.\d+)?\]){2,})([^\n]*)/g,
        (_, times: string, text: string) =>
          times
            .match(/\[[^\]]+\]/g)!
            .map((t) => t + text)
            .join("\n"),
      );
      if (expanded !== draft) {
        draft = expanded;
        editing = true;
      }
      selected = Math.max(
        0,
        expanded.split("\n").findIndex((l) => !!l.trim()),
      );
    }
  }
</script>

<div class="studio">
  <h2>{song.title}</h2>
  <small>{song.artist}</small>
  <div class="bar">
    {#each ["Edit", "Sync", "Find lyrics"] as p}<button
        class:active={panel === p}
        onclick={() => open(p)}
      >
        {p}
      </button>{/each}
    <button onclick={() => file.click()}>Import</button><input
      hidden
      type="file"
      accept=".txt,.lrc,.srt,.vtt"
      bind:this={file}
      onchange={() => {
        read(file.files?.[0]);
        file.value = "";
      }}
    />
    <button disabled={!draft.trim()} onclick={download}>Export LRC</button>
  </div>
  {#if panel === "Find lyrics"}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        if (!busy) search();
      }}
    >
      <label>Title<input bind:value={title} required /></label><label>
        Artist<input bind:value={artist} />
      </label>
      <button class="gold" disabled={busy || !title.trim()}>
        {busy ? "Searching…" : "Search LRCLIB"}
      </button>
    </form>
    <small>
      Search shares the title and, when needed, artist with LRCLIB. Review the
      recording before saving.
    </small>
    {#if candidate}
      <div class="split">
        <div class="list">
          {#each results as r, i}
            <button class:active={idx === i} onclick={() => (idx = i)}>
              <strong>{r.trackName} · {r.artistName}</strong>
              <small>
                {r.albumName || "Single"} · {stamp(r.duration).slice(0, -3)} · {r.synced
                  ? "Synced"
                  : "Plain"}
                {r.strong ? " · Close match" : ""}
              </small>
            </button>
          {/each}
        </div>
        <div>
          <pre>{preview}</pre>
          <button class="gold" onclick={() => replace(preview)}>
            Use in editor
          </button>
        </div>
      </div>
    {/if}
  {:else if panel === "Sync"}
    <small>
      Choose the first line. Press Stamp as each line starts. Use the waveform
      below to seek.
    </small>
    <div class="list" bind:this={box}>
      {#each rows as line, i}
        <button
          class:active={selected === i}
          disabled={!line.trim()}
          onclick={() => (selected = i)}
        >
          {line || "—"}
        </button>
      {/each}
    </div>
    <div class="bar">
      <button
        class="gold"
        disabled={!rows[selected]?.trim()}
        onclick={() => mark()}
      >
        Stamp & advance
      </button>
      <button
        disabled={start(rows[selected] || "") < 0}
        onclick={() => seek(start(rows[selected]) + (offset || 0) / 1000)}
      >
        Seek to line
      </button>
      {#each [-0.1, 0.1] as d}<button
          disabled={start(rows[selected] || "") < 0}
          onclick={() => mark(d)}
        >
          {d > 0 ? "+" : "−"}100 ms
        </button>{/each}
    </div>
  {:else}
    <textarea
      aria-label="Lyrics"
      placeholder="Paste lyrics here, find lyrics online, or import LRC, TXT, SRT or VTT."
      bind:value={draft}
      oninput={() => (editing = true)}></textarea>
    <div class="bar">
      <button
        disabled={!editing}
        onclick={() => {
          initial = "";
          draft = source;
          offset = 0;
          editing = false;
        }}
      >
        Reset draft
      </button>
      {#if original && original !== draft}<button
          onclick={() => replace(original)}
        >
          Restore original
        </button>{/if}
    </div>
  {/if}
  {#if status}<p role="status">{status}</p>{/if}
  {#if panel !== "Find lyrics"}
    <div class="bar bottom">
      <label>
        Offset (ms)<input
          type="number"
          step="100"
          bind:value={offset}
          oninput={() => (editing = true)}
        />
      </label>
      <small>{editing ? "Unsaved changes" : "Positive delays lyrics"}</small>
      <button
        class="gold"
        disabled={!draft.trim()}
        onclick={() => save(initial)}
      >
        Save locally
      </button>
    </div>
  {/if}
</div>

<style>
  .studio {
    max-width: 960px;
  }
  h2 {
    margin: 0 0 4px;
  }
  small {
    color: #d5bbc5;
    font-size: 14px;
  }
  .bar,
  form {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    margin: 12px 0;
  }
  form {
    align-items: flex-end;
  }
  form button {
    margin-bottom: 8px;
  }
  label {
    margin: 0;
    font-size: 14px;
  }
  input[hidden] {
    display: none !important;
  }
  button {
    font-size: 14px;
    border: 1px solid var(--line);
    padding: 9px 13px;
    justify-content: center;
  }
  button.active {
    color: var(--gold);
    background: #503034;
    border-color: #a96948;
  }
  button:disabled {
    opacity: 0.48;
  }
  textarea,
  .list,
  pre {
    height: clamp(160px, 32vh, 400px);
    overflow: auto;
    background: #190f19;
    border: 1px solid #704b59;
    border-radius: 10px;
    margin: 10px 0;
    padding: 10px;
    font: inherit;
    line-height: 1.65;
  }
  textarea {
    width: 100%;
    resize: vertical;
  }
  .split {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .split > div {
    min-width: 0;
  }
  .split .list {
    height: calc(clamp(160px, 32vh, 400px) + 60px);
  }
  .list button {
    display: block;
    width: 100%;
    text-align: left;
    overflow-wrap: anywhere;
    margin: 3px 0;
  }
  strong {
    display: block;
    margin-bottom: 3px;
  }
  pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .bottom {
    border-top: 1px solid var(--line);
    padding-top: 12px;
    gap: 18px;
  }
  .bottom label {
    flex: 0 0 130px;
  }
  .bottom button {
    margin-left: auto;
  }
</style>
