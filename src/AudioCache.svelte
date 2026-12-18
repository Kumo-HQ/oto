<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import type { Track } from "./music";
  export let library: Track[];
  type Stats = { bytes: number; count: number; limit: number };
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
    busy = true;
    try {
      stats = await invoke<Stats>("audio_storage", {
        limit: value ?? null,
        clear,
      });
      if (!editing) limit = stats.limit;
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
        disabled={busy || !stats.bytes}
        onclick={() => update(undefined, true)}
      >
        Clear cache
      </button>
    </div>
    <label>
      <span>Maximum storage <b>{limit ? limit + " GB" : "Off"}</b></span>
      <input
        type="range"
        min="0"
        max="100"
        step="1"
        disabled={busy}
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
      Saves complete songs as you listen across accounts on this device. Least
      recently played songs are removed first. Set to Off to clear and disable
      caching.
    </p>
  {/if}
  {#if warning}<p role="alert">{warning}</p>{/if}
</div>

<style>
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
