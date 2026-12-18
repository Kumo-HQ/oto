<script lang="ts">
  import { onMount } from "svelte";
  import type { Status, Proof } from "./lyricSync";
  import LyricStatus from "./LyricStatus.svelte";
  export let sync: Status,
    publishEvent: (status: Status, proof?: Proof | null) => void;
  import Publish from "./Publish.svelte";
  export let connected = false;
  import Disc from "./Disc.svelte";
  import type { Part } from "./japanese";
  export let rubyLines: Part[][] | undefined;
  import Lyrics from "./Lyrics.svelte";
  import { stamp, type Track } from "./music";
  import { appendMark, dragOffset, moveBoundary, type Cuts } from "./timing";
  export let song: Track,
    cover: string[],
    playing: boolean,
    pixel: boolean,
    audio: HTMLAudioElement,
    duration: number,
    levels: Map<number, number>,
    lines: { text: string; time: number }[],
    preview: { text: string; time: number }[],
    offset: number,
    saved: number,
    marks: number[],
    storeMarks: (next: number[]) => void,
    finishMarks: () => void,
    toggle: () => void,
    originalLines: { time: number; text: string }[],
    cuts: Cuts,
    savedCuts: Cuts,
    save: () => void,
    seek: (t: number) => void,
    back: () => void;
  let now = audio.currentTime,
    width = 0,
    canvas: HTMLCanvasElement,
    drag:
      | {
          x: number;
          ms: number;
          id: number;
          scale: number;
          key?: number;
          before: Cuts;
          at: number;
        }
      | undefined;
  let span = 12;
  let warning = "",
    root: HTMLDivElement;
  $: tapping = lines.length > 0 && lines.every((l) => l.time < 0);
  $: complete = marks.length === lines.length;
  $: timed = tapping
    ? marks.map((ms, i) => ({ time: ms / 1000, text: lines[i].text }))
    : lines.filter((l) => l.time >= 0);
  function mark() {
    const next = appendMark(marks, audio.currentTime, lines.length, duration);
    if (next === marks) {
      warning = "Move past the last mark or undo it first.";
      return;
    }
    warning = "";
    storeMarks(next);
  }
  function undo() {
    if (!marks.length) return;
    warning = "";
    seek(Math.max(0, marks[marks.length - 1] / 1000 - 2));
    storeMarks(marks.slice(0, -1));
  }
  function key(e: KeyboardEvent) {
    if (
      !tapping ||
      root?.closest("[inert]") ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.code !== "Space"
    )
      return;
    if ((e.target as HTMLElement)?.matches("input,textarea,select")) return;
    e.preventDefault();
    if (!e.repeat && !complete) mark();
  }

  $: keys = originalLines
    .filter((l) => l.time >= 0)
    .map((l) => Math.round(l.time * 1000));
  $: dirty =
    offset !== saved || JSON.stringify(cuts) !== JSON.stringify(savedCuts);
  let selected: number | undefined;
  $: value =
    selected === undefined ? offset : (cuts[selected] ?? selected) - selected;

  $: scale = width / span;
  $: start = (drag?.key !== undefined ? drag.at : now) - span / 2;
  $: first = Math.ceil(start);
  $: current = preview.findLastIndex((l) => l.time >= 0 && l.time <= now);
  $: limit = Math.ceil(duration || 3600) * 1000;
  $: formatted =
    (value > 0 ? "+" : value < 0 ? "−" : "") +
    Math.abs(value / 1000).toFixed(2) +
    " s";
  $: blocks = timed.map((line, i) => ({
    text: line.text,
    key: keys[i],
    at: line.time + offset / 1000,
    end:
      (timed[i + 1]?.time ?? Math.max(duration, line.time + 4)) + offset / 1000,
  }));
  $: clips = blocks.filter((l) => l.at < start + span && l.end > start);
  function adjust(ms: number) {
    offset = Math.max(-limit, Math.min(limit, ms));
  }
  function nudge(ms: number) {
    if (selected === undefined) adjust(offset + ms);
    else
      cuts = moveBoundary(
        originalLines,
        cuts,
        selected,
        (cuts[selected] ?? selected) + ms,
        duration,
        offset,
      );
  }
  function reset() {
    if (selected === undefined) adjust(0);
    else
      cuts = moveBoundary(
        originalLines,
        cuts,
        selected,
        selected,
        duration,
        offset,
      );
  }
  function down(e: PointerEvent) {
    if (tapping || e.button !== 0 || !e.isPrimary || !scale) return;
    const lane = e.currentTarget as HTMLElement;
    lane.setPointerCapture(e.pointerId);
    const handle = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-boundary]",
    );
    selected = handle ? Number(handle.dataset.boundary) : undefined;
    drag = {
      x: e.clientX,
      ms: selected === undefined ? offset : (cuts[selected] ?? selected),
      id: e.pointerId,
      scale,
      key: selected,
      before: cuts,
      at: now,
    };
  }
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const ms = dragOffset(drag.ms, e.clientX - drag.x, drag.scale);
    if (drag.key === undefined) adjust(ms);
    else
      cuts = moveBoundary(
        originalLines,
        drag.before,
        drag.key,
        ms,
        duration,
        offset,
      );
  }
  function finish(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    if (e.type === "pointercancel") {
      if (drag.key === undefined) offset = drag.ms;
      else cuts = drag.before;
    } else if (e.type === "pointerup") move(e);
    drag = undefined;
  }
  onMount(() => {
    let frame = 0;
    function paint() {
      now = audio.currentTime || 0;
      if (canvas && width) {
        const ctx = canvas.getContext("2d")!;
        const left = start;
        ctx.clearRect(0, 0, width, 40);
        const x0 = Math.max(0, -left * scale),
          x1 = Math.min(width, (duration - left) * scale);
        ctx.fillStyle = "#284347";
        ctx.fillRect(x0, 2, x1 - x0, 36);
        ctx.fillStyle = "#649b96";
        ctx.fillRect(x0, 19, x1 - x0, 2);
        ctx.fillStyle = "#93e1ca";
        for (
          let i = Math.max(0, Math.floor(left * 20));
          i <= (left + span) * 20;
          i++
        ) {
          const peak = levels.get(i);
          if (peak === undefined) continue;
          const h = 2 + 32 * Math.sqrt(peak);
          ctx.fillRect(
            (i / 20 - left) * scale,
            20 - h / 2,
            Math.max(1, scale / 20 - 1),
            h,
          );
        }
      }
      frame = requestAnimationFrame(paint);
    }
    paint();
    return () => cancelAnimationFrame(frame);
  });
</script>

<svelte:window onkeydown={key} />
<div class="studio" bind:this={root}>
  <div class="stage">
    <div class="record">
      <div class="sleeve"><Disc sources={cover} {pixel} {playing} /></div>
      <div class="meta">
        <h2 title={song.title}>{song.title}</h2>
        <small>{song.artist}</small>
        {#if connected}<LyricStatus
            status={dirty ? { state: "Local changes" } : sync}
          />{/if}
      </div>
    </div>
    {#if tapping}
      <div class="prompt">
        <small>
          {complete
            ? "All lines marked"
            : "Next line · " + (marks.length + 1) + " / " + lines.length}
        </small>
        <div class="previous">{lines[marks.length - 1]?.text || ""}</div>
        <strong>
          {complete ? "Ready to review timing" : lines[marks.length].text}
        </strong>
        <div>{lines[marks.length + 1]?.text || ""}</div>
      </div>
    {:else if timed.length}
      <Lyrics {rubyLines} lyrics={preview} {current} {seek} />
    {:else}
      <div class="empty">
        <p>Find lyrics in Now Playing to start timing.</p>
        <button onclick={back}>Go to Now Playing</button>
      </div>
    {/if}
  </div>
  {#if timed.length || tapping}
    <div class="editor">
      <div class="tools">
        {#if tapping}
          <button onclick={toggle}>{playing ? "Pause" : "Play"}</button>
          <button class="gold" disabled={complete} onclick={mark}>
            Mark line · Space
          </button>
          <button disabled={!marks.length} onclick={undo}>Undo</button>
          <output>{marks.length} / {lines.length}</output>
        {:else}
          <button
            class:chosen={selected === undefined}
            onclick={() => (selected = undefined)}
          >
            All lyrics
          </button>
          {#if selected !== undefined}<strong>
              Line {keys.indexOf(selected) + 1}
            </strong>{/if}
          <button title="Earlier by 50 ms" onclick={() => nudge(-50)}>
            −
          </button>
          <output>{formatted}</output>
          <button title="Later by 50 ms" onclick={() => nudge(50)}> + </button>
          <button disabled={!value} onclick={reset}>Reset</button>{/if}
        <span></span>
        <button
          disabled={span === 24}
          title="Zoom out"
          onclick={() => (span *= 2)}
        >
          Zoom −
        </button>
        <button
          disabled={span === 6}
          title="Zoom in"
          onclick={() => (span /= 2)}
        >
          Zoom +
        </button>
      </div>
      <div class="tracks">
        <div class="heads"><b>{stamp(now)}</b><b>Audio</b><b>Lyrics</b></div>
        <div class="lanes" bind:clientWidth={width}>
          <div class="ruler">
            {#each Array(span + 1) as _, i}
              {#if first + i >= 0 && first + i <= duration}<span
                  style:left={(first + i - start) * scale + "px"}
                >
                  {(first + i) % Math.max(1, Math.ceil(50 / scale)) === 0
                    ? stamp(first + i).slice(0, -3)
                    : ""}
                </span>{/if}
            {/each}
          </div>
          <button
            class="sound"
            title="Seek in audio"
            aria-label="Seek in audio"
            onkeydown={(e) => {
              if (tapping) return;
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                seek(now + (e.key === "ArrowLeft" ? -1 : 1));
              }
            }}
            onclick={(e) => {
              if (e.detail)
                seek(
                  start +
                    (e.clientX - e.currentTarget.getBoundingClientRect().left) /
                      scale,
                );
            }}
          >
            <canvas bind:this={canvas} {width} height="40"></canvas>
          </button>
          <div
            role="slider"
            tabindex={tapping ? -1 : 0}
            aria-disabled={tapping}
            class:marking={tapping}
            aria-label="Lyrics timing"
            aria-valuemin={-limit}
            aria-valuemax={limit}
            aria-valuenow={value}
            aria-valuetext={formatted}
            class="lane"
            class:dragging={!!drag}
            onpointerdown={down}
            onpointermove={move}
            onpointercancel={finish}
            onlostpointercapture={finish}
            onpointerup={finish}
            onkeydown={(e) => {
              if (tapping) return;
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                nudge(
                  (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 10 : 50),
                );
              }
            }}
          >
            {#each clips as clip}
              <div
                class="clip"
                class:active={clip.at <= now && clip.end > now}
                style:left={(clip.at - start) * scale + "px"}
                style:width={Math.max(1, (clip.end - clip.at) * scale - 2) +
                  "px"}
              >
                <span
                  style:padding-left={Math.max(0, (start - clip.at) * scale) +
                    8 +
                    "px"}
                >
                  {clip.text}
                </span>
              </div>
            {/each}
            {#each clips as clip}
              {#if !tapping && clip.at >= start}
                <span
                  class="edge"
                  class:chosen={selected === clip.key}
                  data-boundary={clip.key}
                  title="Drag to move only this line’s start"
                  style:left={(clip.at - start) * scale + "px"}
                ></span>
              {/if}
            {/each}
          </div>
          <i style:left={(now - start) * scale + "px"}></i>
        </div>
      </div>
      <div class="tools bottom">
        {#if tapping}
          <small role="status">
            {warning ||
              (complete
                ? "Save to adjust individual dividers."
                : "Tap at each first word. Progress saves locally.")}
          </small><span></span>
          <button onclick={back}>Back</button>
          <button
            class="gold"
            disabled={!complete}
            onclick={() => {
              warning = "";
              finishMarks();
            }}
          >
            Save timeline
          </button>
        {:else}
          <small>
            Drag a divider for one line, or text for all lyrics.
          </small><span></span>
          <button
            onclick={() => {
              cuts = savedCuts;
              offset = saved;
              back();
            }}
          >
            Cancel
          </button>
          {#if connected}<Publish
              {publishEvent}
              {song}
              lines={preview}
              {dirty}
            />{/if}<button class="gold" disabled={!dirty} onclick={save}>
            Save timing
          </button>{/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .prompt {
    flex: 1;
    min-width: 0;
    text-align: center;
    align-self: center;
    color: #cdaebb;
    display: grid;
    gap: clamp(5px, 1.3vh, 14px);
  }
  .prompt small {
    letter-spacing: 0.05em;
    font-variant-numeric: tabular-nums;
  }
  .prompt strong {
    color: var(--gold);
    font-size: clamp(19px, 2vw, 32px);
    line-height: 1.3;
    overflow-wrap: anywhere;
    max-height: 3.9em;
    overflow: auto;
  }
  .prompt div {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-height: 1.3em;
  }
  .prompt .previous {
    opacity: 0.6;
  }
  .lane.marking {
    cursor: default;
  }

  .studio {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .stage {
    display: flex;
    flex: 1;
    min-height: 120px;
    align-items: stretch;
    gap: 22px;
  }
  .record {
    width: 31%;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    container-type: size;
    border-right: 1px solid var(--line);
    padding-right: 18px;
  }
  .sleeve {
    width: min(82cqw, calc(100cqh - 98px));
    aspect-ratio: 1;
  }
  .sleeve :global(button.disc) {
    margin: 0 !important;
  }
  .meta {
    width: 100%;
    text-align: center;
  }
  .meta h2 {
    font-size: 18px;
  }
  small {
    color: #d5bbc5;
    font-size: 14px;
  }
  .meta small {
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .empty {
    text-align: center;
    margin: auto;
  }
  .empty button {
    margin: auto;
    color: var(--gold);
  }
  .editor {
    background: #1b111ccc;
    border: 1px solid #704553;
    border-radius: 13px;
    padding: 12px 15px;
    display: grid;
    gap: 10px;
  }
  .tools {
    display: flex;
    gap: 7px;
    align-items: center;
  }
  .tools strong {
    margin-right: 8px;
  }
  .tools span {
    flex: 1;
  }
  .tools button {
    height: 30px;
    justify-content: center;
    min-width: 32px;
    padding: 4px 10px;
    border: 1px solid #60414f;
    font-size: 14px;
  }
  button:disabled {
    opacity: 0.5;
  }
  output,
  .heads b:first-child {
    color: var(--gold);
    font-variant-numeric: tabular-nums;
    text-align: center;
    font-size: 14px;
  }
  output {
    min-width: 76px;
  }
  .tracks {
    display: grid;
    grid-template-columns: 85px minmax(0, 1fr);
    gap: 8px;
  }
  .heads,
  .lanes {
    display: grid;
    grid-template-rows: 24px 40px 40px;
    gap: 4px;
  }
  .heads b {
    display: grid;
    place-items: center;
    font-size: 14px;
    border-radius: 5px;
  }
  .heads b:nth-child(2) {
    color: #a0e8d4;
    background: #253f43;
  }
  .heads b:last-child {
    background: #60334c;
    color: #ffc0ce;
  }
  .lanes {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    border-radius: 5px;
  }
  .ruler {
    position: relative;
    overflow: hidden;
  }
  .ruler span {
    position: absolute;
    bottom: 0;
    padding: 0 0 7px 4px;
    color: #d8bcca;
    font-size: 11px;
    white-space: nowrap;
  }
  .ruler span:after {
    content: "";
    position: absolute;
    bottom: 0;
    left: 0;
    height: 6px;
    width: 1px;
    background: #a16b80;
  }
  .sound,
  .lane {
    display: block;
    position: relative;
    overflow: hidden;
    width: 100%;
    padding: 0;
    border: 0;
    background: #110d16;
    border-radius: 5px;
  }
  .sound canvas {
    display: block;
    width: 100%;
    height: 40px;
  }
  .lane {
    background: repeating-linear-gradient(
      115deg,
      #301f31 0 6px,
      #392337 6px 9px
    );
    touch-action: none;
    cursor: grab;
    user-select: none;
    outline-offset: -2px;
  }
  .dragging {
    cursor: grabbing;
  }
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 16px;
    transform: translateX(-50%);
    cursor: ew-resize;
    display: grid;
    place-items: center;
  }
  .edge::before {
    content: "";
    width: 7px;
    height: 24px;
    border-radius: 4px;
    background: linear-gradient(
      90deg,
      #f8b6c7 0 35%,
      #673244 35% 65%,
      #f8b6c7 65%
    );
    box-shadow: 0 0 0 2px #422033;
  }
  .edge.chosen::before,
  .edge:hover::before {
    background: var(--gold);
    height: 32px;
  }
  .tools .chosen {
    color: var(--gold);
    border-color: #b8774a;
  }
  .clip {
    position: absolute;
    top: 2px;
    height: 36px;
    border-radius: 4px;
    background: #703853;
    box-shadow: inset 3px 0 #dd809e;
    pointer-events: none;
    font-size: 14px;
    line-height: 36px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .active {
    background: #994e61;
    box-shadow: inset 3px 0 var(--gold);
  }
  i {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 2px;
    background: var(--gold);
    pointer-events: none;
    box-shadow: 0 0 6px #ffb45580;
  }
  i:before {
    content: "";
    position: absolute;
    left: -5px;
    border: 6px solid transparent;
    border-top: 9px solid var(--gold);
  }
  @media (max-height: 690px) {
    .studio {
      gap: 6px;
    }
    .editor {
      gap: 5px;
      padding: 8px 12px;
    }
    .record {
      flex-direction: row;
      width: 40%;
      text-align: left;
    }
    .sleeve {
      width: min(42cqw, 90cqh);
      flex: none;
    }
    .meta {
      min-width: 0;
    }
  }
</style>
