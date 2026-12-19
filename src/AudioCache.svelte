<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import type { Track } from "./music";
  export let library: Track[];
  export let locked = false;
  export let changed = () => {};
  type Stats = {
    pinned?: number;
    pinnedBytes?: number;
    pending: number;
    events: { at: number; message: string }[];
    bytes: number;
    count: number;
    limit: number;
  };
  let stats: Stats | undefined;
  let limit = 5,
    busy = false,
    warning = "",
    editing = false;
  const gb = 1e9;
  const size = (n: number) =>
    n >= gb ? (n / gb).toFixed(2) + " GB" : Math.ceil(n / 1e6) + " MB";
  $: estimate = library.reduce(
    (n, t) => n + (t.duration || 0) * (t.bitRate || 192) * 125,
    0,
  );
  $: fits = estimate
    ? Math.min(
        library.length,
        Math.floor((library.length * limit * gb) / estimate),
      )
    : 0;

  async function update(value?: number, clear = false) {
    if (busy || (editing && value === undefined)) return;
    if (stats?.pinned && (clear || value === 0) &&
        !window.confirm("Remove all cached audio, including downloaded queues?")) {
      limit = stats.limit;
      return;
    }
    busy = true;
    try {
      stats = await invoke<Stats>("audio_storage", {
        limit: value ?? null,
        clear,
      });
      if (!editing) limit = stats.limit;
      if (clear || value !== undefined) changed();
      warning = clear && stats.bytes ? "Some files are still in use." : "";
    } catch (e) {
      warning = String(e);
      if (stats) limit = stats.limit;
    } finally {
      busy = false;
    }
  }
  onMount(() => {
    void update();
    const timer = setInterval(() => update(), 15000);
    return () => clearInterval(timer);
  });
</script>

<div class="appearance" role="group" aria-labelledby="cache-title">
  <h2 id="cache-title"><Icon name="download" size={19} /> Audio cache</h2>
  {#if stats}
    <div class="usage">
      <strong>
        {size(stats.bytes)} used · {stats.count.toLocaleString()} cached
      </strong>
      <button
        disabled={busy || locked || !stats.bytes}
        onclick={() => update(undefined, true)}
      >
        Clear cache
      </button>
    </div>
    {#if stats.pinned}
      <p class="hint">{stats.pinned} protected queue downloads · {size(stats.pinnedBytes || 0)}</p>
    {/if}
    <label>
      <span>Maximum storage <b>{limit ? limit + " GB" : "Off"}</b></span>
      <input
        type="range"
        min="0"
        max="100"
        step="1"
        disabled={busy || locked}
        value={limit}
        aria-valuetext={limit ? limit + " GB" : "Off"}
        oninput={(e) => {
          editing = true;
          limit = e.currentTarget.valueAsNumber;
        }}
        onchange={(e) => {
          editing = false;
          void update(e.currentTarget.valueAsNumber);
        }}
      />
    </label>
    {#if estimate}
      <p class="hint">
        {library.length.toLocaleString()} songs · about {size(estimate)} for the library
        at source bitrates (192 kbps if unknown). {limit
          ? "Fits roughly " + fits.toLocaleString() + " songs."
          : ""} Actual stream sizes vary.
      </p>
    {/if}
    <p class="hint">
      Downloads the current song and prepares the next two across accounts on
      this device. Queue downloads are protected from automatic eviction. Clearing
      the cache or turning it off removes them too.
    </p>
    <details>
      <summary>
        Playback diagnostics{stats.pending
          ? " · " + stats.pending + " pending"
          : ""}
      </summary>
      <p class="hint">
        Recent activity on this device. Cleared when Oto closes.
      </p>
      <button disabled={busy} onclick={() => update()}>Refresh</button>
      <ol>
        {#each stats.events ?? [] as entry}
          <li>
            <time>
              {new Date(entry.at).toLocaleTimeString()}
            </time>{entry.message}
          </li>
        {:else}
          <li>No playback events yet.</li>
        {/each}
      </ol>
    </details>
  {/if}
  {#if warning}<p role="alert">{warning}</p>{/if}
</div>

<style>
  summary {
    cursor: pointer;
    color: #ffbd77;
    margin-top: 14px;
  }
  ol {
    list-style: none;
    padding: 0;
    max-height: 190px;
    overflow: auto;
    font-size: 13px;
  }
  li {
    display: flex;
    gap: 14px;
    padding: 5px 0;
  }
  time {
    font-variant-numeric: tabular-nums;
    opacity: 0.8;
    white-space: nowrap;
  }
  .usage,
  label span {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  label {
    display: block;
    margin-top: 14px;
  }
  input {
    width: 100%;
    margin: 12px 0 4px;
    accent-color: #ffb563;
    cursor: pointer;
  }
  b {
    color: #ffbd77;
  }
  .hint {
    line-height: 1.5;
    margin: 6px 0 0;
  }
</style>
