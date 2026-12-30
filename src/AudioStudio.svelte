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
    pause: () => void,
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
      mode: "replace" | "preserve" | "reject",
    ) => void;
  type Review = {
    path: string;
    target: string;
    version: string;
    canRestore: boolean;
    lyricModes?: string[];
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
  let mode: "preserve" | "shift" | "detach" = "preserve";
  $: noOverlap = !!cues.length && !kept.length;
  $: unsupported = !!review && review.lyrics != null && mode !== "shift" &&
    !review.lyricModes?.includes(mode);
  $: rejected = profile?.read("lyrics:rejected:" + song.id) === true;
  let modal: HTMLDialogElement;
  $: trimHint =
    !Number.isFinite(duration) || duration <= 0
      ? "Waiting for the track duration. Try playing the song."
      : duration < 1 || end - start < 1
        ? "Keep at least one second between Start and End."
        : !valid
          ? "The whole song is selected. To cut an intro, seek to the first part you want to keep and click Set here beside Start."
          : "";
  $: reason = !connected
    ? "Connect to Navidrome to save. You can still play the selection."
    : locked
      ? "Finish lyric timing or wait for lyric sync to complete."
      : trimHint;
  function mark(which: string, value: number) {
    if (!Number.isFinite(value)) return;
    value = Math.round(Math.max(0, Math.min(duration, value)) * 100) / 100;
    if (which === "start") start = Math.min(value, Math.max(0, end - 1));
    else tail = Math.max(0, duration - Math.max(start + 1, value));
  }
  function stop() {
    cancelAnimationFrame(frame);
    if (previewing) pause();
    previewing = false;
  }
  onDestroy(() => {
    cancelAnimationFrame(frame);
    if (previewing && audio.src === previewSource) pause();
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
  async function inspect(kind: "trim" | "restore") {
    if (busy || locked || !connected || (kind === "trim" && reason)) return;
    stop();
    busy = true;
    message = "";
    review = undefined;
    action = kind;
    modal.showModal();
    try {
      const cfg = await invoke<{ url: string; prefix: string } | null>(
        "bridge_config",
        { config: null, forget: false },
      );
      if (!cfg) throw Error("Connect Oto Bridge in Settings first.");
      const target = JSON.stringify([cfg.url, cfg.prefix]);
      const path = await invoke<string>("bridge_resolve", { id: song.id, expectedSeconds: kind === "trim" ? duration : null });
      if (!path || !path.toLowerCase().endsWith(".mp3"))
        throw Error(
          "No unique MP3 match. Check the recording and allow Navidrome to rescan.",
        );
      const info = await invoke<Review>("bridge_audio", {
        target,
        edit: { action: "inspect", path },
      });
      review = { ...info, path, target };
      const lines = info.lyrics ? parseLyrics(info.lyrics) : timed ? lyrics : [];
      mode = !rejected && lines.some(l => l.time >= start && l.time < end)
        ? "shift" : "preserve";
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
      (action === "trim" && (!valid || unsupported || (mode === "shift" && !kept.length)))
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
    pause();
    busy = true;
    message = "";
    if (!restore) owner.save({ [key]: JSON.stringify({ original, duration, rejected, preserve: mode === "preserve" }) });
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
                lyrics: mode === "shift" ? local || null : null,
                ...(mode !== "shift" && review.lyrics != null ? { lyricMode: mode } : {}),
              }),
        },
      });
      const saved = restore
        ? owner.read("lyrics:audioBackup:" + id + ":" + result.version)
        : null;
      // Never leave the original interval selected after a successful write.
      start = tail = 0;
      review = undefined;
      modal.close();
      onChanged(
        id,
        owner,
        restore
          ? saved?.original || result.lyrics || ""
          : mode === "detach" ? "" : (result.lyrics ?? original),
        restore ? saved?.duration || 0 : length,
        restore
          ? "Original files restored. Allow Navidrome to rescan."
          : "Trim saved with a backup. Allow Navidrome to rescan.",
        restore
          ? saved?.preserve ? "preserve" : saved?.rejected ? "reject" : "replace"
          : mode === "preserve" ? "preserve" : mode === "detach" ? "reject" : "replace",
      );
    } catch (e) {
      message = String(e);
      review = undefined;
    } finally {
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
    <div class="actions trimBar">
      <button onclick={() => preview()} disabled={busy || !duration}>
        <Icon name={previewing ? "pause" : "play"} size={16} />
        {previewing ? "Stop playback" : "Play selection"}
      </button>
      <button
        disabled={!duration || busy || previewing}
        onclick={() => preview(true)}
        title="Play the last five seconds of the selection"
      >
        <Icon name="next" size={15} />Play ending
      </button>
      <button
        disabled={busy || (!start && !tail)}
        onclick={() => {
          stop();
          start = tail = 0;
          message = "";
        }}
      >
        Reset
      </button>
      <button
        class="gold saveAudio"
        disabled={busy || !!reason}
        aria-describedby="cut-reason"
        onclick={() => inspect("trim")}
      >
        <Icon name="Audio Studio" size={17} /> Save audio
      </button>
    </div>
    <p class="trimHint" id="cut-reason" role="status">
      {reason ||
        "Keep " +
          stamp(start) +
          " to " +
          stamp(end) +
          " · New length " +
          stamp(end - start)}
    </p>
    {#if audioNotice}<p role="status">{audioNotice}</p>{/if}
    {#if connected}
      <button
        class="backup"
        disabled={busy || locked}
        onclick={() => inspect("restore")}
      >
        Restore previous backup
      </button>
    {/if}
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
      {#if noOverlap}<p>No lines in this selection. You can still save audio only.</p>{/if}
    {:else}<p class="hint">
        No timed lyrics. Plain text cannot be trimmed automatically.
      </p>{/if}
  </div>
  <dialog
    bind:this={modal}
    aria-labelledby="cut-heading"
    oncancel={(e) => {
      if (busy) e.preventDefault();
    }}
  >
    <h2 id="cut-heading">
      <Icon name="Audio Studio" size={20} />{action === "restore"
        ? "Restore previous backup"
        : "Save audio"}
    </h2>
    <strong>{song.title}</strong> · {song.artist}
    {#if review}
      <p class="path">{review.path}</p>
      {#if action === "restore"}
        {#if review.canRestore}<p>
            Replace the current MP3 and lyrics with the previous backup for
            everyone using this library?
          </p>
        {:else}<p>No matching backup is available for this version.</p>{/if}
      {:else}
        <div class="summary">
          <span>Keep <b>{stamp(start)} – {stamp(end)}</b></span>
          <span>New length <b>{stamp(end - start)}</b></span>
          <span>
            Lyrics <b>
              {mode === "preserve" ? "Unchanged" : mode === "detach" ? "Removed" : cues.length
                ? kept.length + " / " + cues.length
                : "No synced lines"}
            </b>
          </span>
        </div>
        <fieldset disabled={busy}>
          <legend>Lyrics</legend>
          <label><input type="radio" bind:group={mode} value="preserve" />Audio only · leave lyrics unchanged</label>
          {#if kept.length && !rejected}
            <label><input type="radio" bind:group={mode} value="shift" />Crop and shift lyrics with audio</label>
          {/if}
          {#if review.lyrics != null || lyrics.length}
            <label><input type="radio" bind:group={mode} value="detach" />Back up and remove lyrics</label>
          {/if}
        </fieldset>
        {#if unsupported}
          <p role="alert">Update Oto Bridge to 0.6.1 or later to save audio independently of server lyrics.</p>
        {:else if mode === "preserve"}
          <p>{rejected ? "Lyrics stay hidden on this PC. Any server lyrics remain in place." : "Keep the current timing. You can edit it separately in Lyrics Studio."}</p>
        {:else if mode === "detach"}
          <p>The trimmed recording will have no matching LRC for anyone on this server. Automatic lyrics will stay off for this song on this PC.</p>
        {/if}
        {#if mode === "shift" && review.lyrics && review.lyrics.trim() !== local.trim()}
          <p>
            The server lyrics differ from this PC. Saving uses the server
            version and replaces your local lyrics.
          </p>
        {/if}
        {#if mode === "shift" && kept.length}
          <p>First line at {stamp(kept[0].time - start)} · {kept[0].text}</p>
        {/if}
        <p>
          Oto Bridge will back up the original MP3 and any matching LRC file,
          then replace the recording for everyone using this library.
        </p>
        {#if reason}<p role="alert">{reason}</p>{/if}
      {/if}
    {/if}
    {#if message}<p role="alert">{message}</p>{/if}
    {#if busy}<p role="status">
        {review ? "Saving…" : "Checking the MP3 and backup…"}
      </p>{/if}
    <div class="actions confirm">
      <button disabled={busy} onclick={() => modal.close()}>
        {message || (action === "restore" && !review?.canRestore)
          ? "Close"
          : "Cancel"}
      </button>
      {#if review && (action === "trim" || review.canRestore)}
        <button
          class="gold"
          disabled={busy || locked || (action === "trim" && (!!reason || unsupported))}
          onclick={publish}
        >
          {action === "restore" ? "Confirm restore" : "Back up and replace"}
        </button>
      {/if}
    </div>
  </dialog>
</div>

<style>
  .cutter {
    font-size: 14px;
  }
  dialog {
    color: #fff0df;
    background: #291c29;
    border: 1px solid #925964;
    border-radius: 14px;
    width: min(540px, 88vw);
    max-height: 85vh;
    padding: 24px;
    overflow-wrap: anywhere;
    line-height: 1.5;
  }
  dialog::backdrop {
    background: #110914bb;
  }
  dialog h2 { display:flex; align-items:center; gap:10px; }
  dialog p {
    color: #e5c5c9;
    margin: 12px 0;
  }
  dialog fieldset { border: 1px solid #64424f; border-radius: 10px; margin: 14px 0; padding: 6px 14px; }
  dialog legend { color: #ffc477; padding: 0 6px; }
  dialog label { display: flex; align-items: center; gap: 9px; padding: 6px 0; cursor: pointer; }
  dialog input[type="radio"] { accent-color: #ffb558; width: 16px; height: 16px; }
  dialog .path {
    font-size: 13px;
  }
  .summary {
    display: flex;
    gap: 16px;
    justify-content: space-between;
    flex-wrap: wrap;
    background: #180f19;
    padding: 14px;
    border-radius: 9px;
  }
  .summary b {
    display: block;
    color: var(--gold);
  }
  .confirm {
    justify-content: flex-end;
    margin-top: 20px;
  }
  .trimBar {
    border-top: 1px solid var(--line);
    padding-top: 16px;
  }
  .trimBar button {
    gap: 8px;
  }
  .cutter button.backup {
    color: #d9bccc;
    border: 0;
    padding: 4px 0;
    font-size: 13px;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .trimHint {
    margin: 10px 0 14px;
    color: #ffdbab;
    line-height: 1.5;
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
  .saveAudio {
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
