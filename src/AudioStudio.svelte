<script lang="ts">
  import { onDestroy } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { stamp, parseLyrics, type Track } from "./music";
  import { lrc, type Line } from "./lyricSync";
  import type { Profile } from "./profile";
  import Artwork from "./Artwork.svelte";
  import Icon from "./Icon.svelte";
  export let song: Track,
    audio: HTMLAudioElement,
    time: number,
    duration: number,
    playing: boolean,
    seek: (t: number) => void,
    toggle: () => void,
    levels: Map<number, number>,
    lyrics: Line[],
    cover: string[],
    pixel: boolean,
    connected: boolean,
    profile: Profile | undefined,
    locked: boolean,
    audioNotice: string,
    onChanged: (
      id: string,
      p: Profile,
      words: string,
      length: number,
      msg: string,
    ) => void;
  type Review = {
    path: string;
    target: string;
    version: string;
    canRestore: boolean;
    lyrics: string | null;
  };
  let start = 0,
    tail = 0,
    busy = false,
    message = "",
    review: Review | undefined,
    action: "trim" | "restore" | "" = "",
    previewing = false,
    frame = 0;
  $: end = Math.round((duration - tail) * 100) / 100;
  $: valid =
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start >= 0 &&
    tail >= 0 &&
    end - start >= 1 &&
    (start > 0 || tail > 0);
  $: timed = lyrics.length > 0 && lyrics.every((line) => line.time >= 0);
  $: local = timed ? lrc(lyrics) : "";
  $: cues = review?.lyrics ? parseLyrics(review.lyrics) : timed ? lyrics : [];
  $: kept = cues.filter((l) => l.time >= start && l.time < end);
  $: blocked = !!cues.length && !kept.length;
  function mark(which: string, value: number) {
    if (!Number.isFinite(value)) return;
    value = Math.round(Math.max(0, Math.min(duration, value)) * 100) / 100;
    if (which === "start") start = Math.min(value, Math.max(0, end - 1));
    else tail = Math.max(0, duration - Math.max(start + 1, value));
    action = "";
  }
  function stop() {
    cancelAnimationFrame(frame);
    if (previewing) audio.pause();
    previewing = false;
  }
  onDestroy(() => {
    cancelAnimationFrame(frame);
    if (previewing && audio.src === previewSource) audio.pause();
  });
  function dragEdge(event: PointerEvent, which: string) {
    const node = event.currentTarget as HTMLElement;
    if (event.type === "pointerdown") node.setPointerCapture(event.pointerId);
    if (!node.hasPointerCapture(event.pointerId) || busy) return;
    const box = node.parentElement!.getBoundingClientRect();
    mark(which, ((event.clientX - box.left) / box.width) * duration);
  }
  let previewSource = "";
  function watch() {
    if (!previewing) return;
    if (audio.ended || (audio.currentTime >= end && !audio.seeking)) {
      stop();
      return;
    }
    frame = requestAnimationFrame(watch);
  }
  function preview(last = false) {
    if (previewing) {
      stop();
      return;
    }
    seek(last ? Math.max(start, end - 5) : start);
    if (audio.paused) toggle();
    previewSource = audio.src;
    previewing = true;
    watch();
  }
  function peaks(map: Map<number, number>, length: number, _time: number) {
    const bars = Array(140).fill(0);
    for (const [i, h] of map) {
      const j = Math.floor((i * 140) / (length * 20));
      if (j < 140) bars[j] = Math.max(bars[j], h);
    }
    return bars;
  }
  async function inspect() {
    busy = true;
    message = "";
    review = undefined;
    action = "";
    try {
      const cfg = await invoke<{ url: string; prefix: string } | null>(
        "bridge_config",
        { config: null, forget: false },
      );
      if (!cfg) throw Error("Connect Oto Bridge in Settings first.");
      const target = JSON.stringify([cfg.url, cfg.prefix]);
      const path = await invoke<string>("bridge_resolve", { id: song.id });
      if (!path || !path.toLowerCase().endsWith(".mp3"))
        throw Error(
          "No unique MP3 match. Check the recording and allow Navidrome to rescan.",
        );
      const info = await invoke<Review>("bridge_audio", {
        target,
        edit: { action: "inspect", path },
      });
      review = { ...info, path, target };
    } catch (e) {
      message = String(e);
    } finally {
      busy = false;
    }
  }
  async function publish() {
    if (
      !review ||
      !action ||
      !profile ||
      busy ||
      locked ||
      (action === "trim" && (!valid || blocked))
    )
      return;
    const { version, target, path } = review,
      id = song.id,
      owner = profile,
      restore = action === "restore";
    const key = "lyrics:audioBackup:" + id + ":" + version;
    const length = end - start;
    const original = local || lyrics.map((l) => l.text).join("\n");
    stop();
    audio.pause();
    busy = true;
    message = "";
    if (!restore) owner.save({ [key]: JSON.stringify({ original, duration }) });
    try {
      const result = await invoke<{
        previous: string;
        version: string;
        lyrics: string | null;
      }>("bridge_audio", {
        target,
        edit: {
          path,
          version,
          action,
          ...(restore
            ? {}
            : {
                startMs: Math.round(start * 1000),
                endMs: Math.round(end * 1000),
                lyrics: local || null,
              }),
        },
      });
      const saved = restore
        ? owner.read("lyrics:audioBackup:" + id + ":" + result.version)
        : null;
      onChanged(
        id,
        owner,
        restore
          ? saved?.original || result.lyrics || ""
          : (result.lyrics ?? original),
        restore ? saved?.duration || 0 : length,
        restore
          ? "Original files restored. Allow Navidrome to rescan."
          : "Trim saved with a backup. Allow Navidrome to rescan.",
      );
    } catch (e) {
      message = String(e);
      review = undefined;
    } finally {
      action = "";
      busy = false;
    }
  }
</script>

<div class="preferences cutter">
  <div>
    <h2><Icon name="Audio Studio" size={20} />Audio Studio</h2>
    <div class="song">
      <Artwork sources={cover} kind="thumbnail" {pixel} /><strong>
        {song.title}
      </strong><small>{song.artist}</small><button
        onclick={() => {
          if (previewing) stop();
          else toggle();
        }}
      >
        <Icon name={playing ? "pause" : "play"} size={16} />{stamp(time)}
      </button>
    </div>
    <div
      class="timeline"
      style:--a={(100 * start) / duration + "%"}
      style:--b={(100 * end) / duration + "%"}
    >
      <div class="bars">
        {#each peaks(levels, duration, time) as h}<i
            style:height={Math.max(3, h * 100) + "%"}
          ></i>{/each}
      </div>
      <div class="lane">
        {#each cues as line}<i
            style:left={(100 * line.time) / duration + "%"}
            title={line.text}
          ></i>{/each}
      </div>
      <div class="range"></div>
      <div class="cursor" style:left={(100 * time) / duration + "%"}></div>
      <input
        class="scrub"
        type="range"
        min="0"
        max={duration}
        step=".01"
        value={time}
        aria-label="Seek recording"
        oninput={(e) => seek(+e.currentTarget.value)}
      />
      {#each ["start", "end"] as edge}
        <button
          type="button"
          aria-label={"Drag " + edge + " boundary"}
          class="boundary"
          class:right={edge === "end"}
          style:left={edge === "start" ? "var(--a)" : "var(--b)"}
          onpointerdown={(e) => dragEdge(e, edge)}
          onpointermove={(e) => dragEdge(e, edge)}
          onclick={() => seek(edge === "start" ? start : end)}
        ></button>
      {/each}
    </div>
    <div class="ticks">
      <span>0:00</span><span>Audio &middot; Lyrics</span><span>
        {stamp(duration)}
      </span>
    </div>
    <div class="points">
      {#each ["start", "end"] as point}
        {@const value = point === "start" ? start : end}
        <div>
          <div class="edge">
            <strong>
              {point === "start" ? "Start" : "End"} &middot; {stamp(value)}
            </strong><button onclick={() => mark(point, audio.currentTime)}>
              Set here
            </button>
          </div>
          <input
            type="range"
            min="0"
            max={duration}
            step=".01"
            aria-label={point + " trim"}
            {value}
            oninput={(e) => mark(point, +e.currentTarget.value)}
          />
          <div class="edge">
            <button onclick={() => mark(point, value - 0.1)}>
              -0.1s
            </button><button onclick={() => mark(point, value + 0.1)}>
              +0.1s
            </button>
          </div>
        </div>
      {/each}
    </div>
    <div class="actions">
      <button class="gold" disabled={!valid || busy} onclick={() => preview()}>
        <Icon name={previewing ? "pause" : "play"} size={16} />{previewing
          ? "Stop preview"
          : "Preview selection"}
      </button><button
        disabled={!valid || busy || previewing}
        onclick={() => preview(true)}
      >
        Last 5s
      </button><button
        onclick={() => {
          stop();
          start = tail = 0;
          action = "";
        }}
      >
        Reset
      </button><strong>Keep {stamp(end - start)}</strong>
    </div>
    <p class="hint">
      Gold marks the part to keep. The waveform fills as you listen. MP3 cuts
      snap to audio frames.
    </p>
  </div>
  <div>
    <h2>
      <Icon name="Lyrics Studio" size={19} />Lyrics &middot; {kept.length} of {cues.length}
      lines
    </h2>
    {#if cues.length}
      <p class="hint">
        {review?.lyrics
          ? "Using the bridge LRC file."
          : "Using the current synced lyrics."} Lines outside the selection are removed.
      </p>
      <div class="cueList">
        {#each kept as l}<div>
            <small>
              {stamp(l.time)} → <b>{stamp(l.time - start)}</b>
            </small>{l.text}
          </div>{/each}
      </div>
      {#if blocked}<p>Select at least one lyric line to keep.</p>{/if}
    {:else}<p class="hint">
        No timed lyrics. Plain text cannot be trimmed automatically.
      </p>{/if}
  </div>
  <div>
    <h2><Icon name="monitor" size={19} />Oto Bridge</h2>
    {#if audioNotice}<p role="status">{audioNotice}</p>{/if}
    {#if !connected}<p class="hint">
        Connect to Navidrome to edit MP3 files. Preview is available in demo
        mode.
      </p>
    {:else}
      {#if locked}<p class="hint">
          Finish lyric timing or wait for lyric sync to complete first.
        </p>{/if}
      {#if !review}<button disabled={busy || locked} onclick={inspect}>
          {busy ? "Checking…" : "Check recording and backup"}
        </button>
      {:else}
        <p class="hint">{review.path}</p>
        {#if review.lyrics && review.lyrics.trim() !== local.trim()}<p>
            The server lyrics differ. The server version will replace the local
            lyrics. Check the timeline above.
          </p>{/if}
        {#if !action}
          <div class="actions">
            <button
              class="gold"
              disabled={!valid || blocked || locked}
              onclick={() => (action = "trim")}
            >
              Review trim
            </button>
            {#if review.canRestore}<button onclick={() => (action = "restore")}>
                Restore previous
              </button>{/if}
          </div>
        {:else}
          <p>
            {action === "restore"
              ? "Replace the current audio and lyrics with the previous backup?"
              : "Keep " +
                stamp(start) +
                " to " +
                stamp(end) +
                " and replace the MP3 and synced lyrics at this path?"}
          </p>
          <p class="hint">
            The bridge will back up the current files first. This affects every
            listener. Other clients may need a Navidrome rescan.
          </p>
          <div class="actions">
            <button class="gold" disabled={busy || locked} onclick={publish}>
              {busy
                ? "Saving…"
                : action === "restore"
                  ? "Confirm restore"
                  : "Back up and replace"}
            </button><button disabled={busy} onclick={() => (action = "")}>
              Cancel
            </button>
          </div>
        {/if}{/if}{/if}
    {#if message}<p role="alert">{message}</p>{/if}
  </div>
</div>

<style>
  .cutter {
    font-size: 14px;
  }
  .song,
  .actions,
  .edge,
  .ticks {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .song button,
  .actions strong {
    margin-left: auto;
  }
  .cutter button {
    border: 1px solid #82536580;
    padding: 8px 12px;
    font-size: 14px;
  }
  button:disabled {
    opacity: 0.48;
  }
  .timeline {
    position: relative;
    background: #140f19;
    border-radius: 8px;
    overflow: hidden;
    margin-top: 16px;
  }
  .bars {
    display: flex;
    gap: 2px;
    height: 78px;
    align-items: center;
  }
  .bars i {
    flex: 1;
    background: var(--gold);
  }
  .lane {
    border-top: 1px solid var(--line);
    height: 34px;
    position: relative;
  }
  .lane i {
    position: absolute;
    top: 6px;
    bottom: 6px;
    width: 3px;
    background: #f0a7c2;
  }
  .range,
  .cursor {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .range {
    left: var(--a);
    right: calc(100% - var(--b));
    box-shadow: 0 0 0 100vw #1c101cc9;
    background: #ffbd5714;
    border-inline: 2px solid var(--gold);
  }
  .cursor {
    width: 2px;
    background: #fff;
  }
  .scrub {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: crosshair;
  }
  .timeline:focus-within {
    outline: 2px solid var(--gold);
  }
  .ticks,
  .edge {
    justify-content: space-between;
  }
  .ticks,
  small {
    color: #d9bccc;
    font-size: 13px;
  }
  .points {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    margin: 16px 0;
  }
  .points input {
    width: 100%;
    accent-color: var(--gold);
    margin: 12px 0;
  }
  .cueList {
    max-height: 145px;
    overflow: auto;
    margin-top: 10px;
  }
  .cueList div {
    display: flex;
    gap: 15px;
    padding: 6px;
    border-top: 1px solid var(--line);
  }
  .cueList small {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .cueList b {
    color: var(--gold);
  }
  .timeline button.boundary {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 16px;
    transform: translateX(-50%);
    padding: 0;
    background: none;
    border: 0;
    touch-action: none;
    cursor: ew-resize;
  }
  .boundary::before {
    content: "";
    position: absolute;
    top: 0;
    left: 50%;
    width: 8px;
    height: 16px;
    border-radius: 0 0 4px 0;
    background: var(--gold);
  }
  .boundary.right::before {
    left: 0;
    border-radius: 0 0 0 4px;
  }
</style>
