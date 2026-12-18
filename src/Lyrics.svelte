<script lang="ts">
  import ReadingText from "./ReadingText.svelte";
  import type { Part } from "./japanese";
  export let rubyLines: Part[][] | undefined = undefined;
  import { onMount } from "svelte";
  export let lyrics: { time: number; text: string }[];
  export let current: number;
  export let karaokeAudio: HTMLAudioElement | undefined = undefined;
  export let duration = 0;
  function highlight(node: HTMLSpanElement, audio: HTMLAudioElement) {
    let raf = 0;
    function paint() {
      cancelAnimationFrame(raf);
      const start = lyrics[current]?.time;
      if (start !== undefined) {
        const end = lyrics[current + 1]?.time ?? duration;
        const ratio = (audio.currentTime - start) / Math.max(0.01, end - start);
        node.style.setProperty(
          "--fill",
          Math.min(100, Math.max(0, ratio * 100)) + "%",
        );
      }
      if (!audio.paused && !audio.ended) raf = requestAnimationFrame(paint);
    }
    const events = ["playing", "seeked", "pause", "loadedmetadata"];
    for (const event of events) audio.addEventListener(event, paint);
    paint();
    return {
      destroy() {
        cancelAnimationFrame(raf);
        for (const event of events) audio.removeEventListener(event, paint);
      },
    };
  }
  export let seek: (seconds: number) => void;
  let frame: HTMLDivElement, sheet: HTMLDivElement;
  let centers: number[] = [];
  let pointer: number | null = null,
    origin = 0,
    initial = 0,
    moved = false,
    shift = 0,
    preview = -1;
  $: timed = lyrics.some((l) => l.time >= 0);
  $: active = preview >= 0 ? preview : current;
  $: position = pointer !== null ? shift : centers[Math.max(0, current)] || 0;
  function measure() {
    centers = Array.from(sheet.children, (el) => {
      const line = el as HTMLElement;
      return line.offsetTop + line.offsetHeight / 2;
    });
  }
  onMount(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    observer.observe(sheet);
    measure();
    return () => observer.disconnect();
  });
  function start(e: PointerEvent) {
    if (!timed || e.button !== 0 || pointer !== null) return;
    origin = e.clientY;
    initial = shift =
      frame.getBoundingClientRect().top +
      frame.clientHeight / 2 -
      sheet.getBoundingClientRect().top;
    moved = false;
    pointer = e.pointerId;
    (e.target as HTMLElement).setPointerCapture(pointer);
  }
  function move(e: PointerEvent) {
    if (pointer !== e.pointerId) return;
    const delta = origin - e.clientY;
    if (!moved && Math.abs(delta) < 5) return;
    moved = true;
    shift = Math.max(
      centers[0],
      Math.min(centers[centers.length - 1], initial + delta),
    );
    let distance = Infinity;
    centers.forEach((v, i) => {
      if (lyrics[i].time >= 0 && Math.abs(v - shift) < distance) {
        distance = Math.abs(v - shift);
        preview = i;
      }
    });
  }
  function finish(e: PointerEvent) {
    if (pointer !== e.pointerId) return;
    const target = preview;
    pointer = null;
    preview = -1;
    if (e.type === "pointerup" && target >= 0) seek(lyrics[target].time);
  }
  function tap(e: MouseEvent, t: number) {
    if (t >= 0 && (!moved || e.detail === 0)) seek(t);
  }
  function clock(t: number) {
    return (
      Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0")
    );
  }
</script>

{#snippet words(text: string, index: number)}
  <ReadingText {text} parts={rubyLines?.[index]} />
{/snippet}
<div
  class="lyrics"
  class:timed
  class:dragging={pointer !== null}
  bind:this={frame}
  role="group"
  aria-label="Lyrics"
  onpointerdown={start}
  onpointermove={move}
  onpointerup={finish}
  onpointercancel={finish}
  onlostpointercapture={finish}
>
  <div
    class="sheet"
    bind:this={sheet}
    style:transform={timed ? "translateY(" + -position + "px)" : "none"}
  >
    {#each lyrics as line, i}
      <button
        class:lit={i === active}
        aria-current={i === active ? "true" : undefined}
        title={line.time >= 0 ? "Seek to " + clock(line.time) : undefined}
        disabled={line.time < 0}
        onclick={(e) => tap(e, line.time)}
      >
        {#if karaokeAudio && current === i && preview < 0 && line.time >= 0}
          <span class="sweep" use:highlight={karaokeAudio}>
            {@render words(line.text, i)}
          </span>
        {:else}{@render words(line.text, i)}{/if}
      </button>
    {/each}
  </div>
  {#if preview >= 0}<output>{clock(lyrics[preview].time)}</output>{/if}
</div>

<style>
  .lyrics {
    position: relative;
    flex: 1;
    overflow: auto;
    min-height: 0;
    scrollbar-width: thin;
    margin-top: 12px;
  }
  .timed {
    overflow: clip;
    touch-action: none;
    user-select: none;
    cursor: grab;
    mask-image: linear-gradient(transparent, #000 14%, #000 86%, transparent);
  }
  .sheet {
    position: relative;
  }
  .timed .sheet {
    position: absolute;
    top: 50%;
    width: 100%;
    transition: transform 300ms cubic-bezier(0.24, 0.75, 0.27, 1);
  }
  .dragging .sheet {
    transition: none;
  }
  .dragging {
    cursor: grabbing;
  }
  .sheet button {
    width: 100%;
    display: block;
    text-align: center;
    white-space: normal;
    overflow-wrap: anywhere;
    font-size: clamp(17px, 1.65vw, 28px);
    color: #be99aa;
    padding: 12px 4px;
    line-height: 1.4;
    font-weight: 600;
    cursor: inherit;
    transition: color 180ms;
  }
  .sheet button:hover:enabled {
    background: transparent;
    color: #ffe2bb;
  }
  .sheet button.lit {
    color: var(--gold);
    text-shadow: 0 0 18px #ffaa3940;
  }
  .sweep:has(:global(ruby)) {
    display: inline-block;
    padding-top: 0.65em;
    margin-top: -0.65em;
  }
  .sweep {
    background: linear-gradient(
      90deg,
      var(--gold) var(--fill, 0%),
      #fff2e2 var(--fill, 0%)
    );
    background-clip: text;
    color: transparent;
  }
  output {
    position: absolute;
    left: 50%;
    bottom: 12%;
    transform: translateX(-50%);
    background: #20131df5;
    color: #ffd193;
    border: 1px solid #976a50;
    padding: 4px 11px;
    border-radius: 6px;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
</style>
