<script lang="ts">
  import ReadingText from "./ReadingText.svelte";
  import type { Part } from "./japanese";
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { miniLayout } from "./mini";
  let layout = miniLayout(),
    showLyrics = true;
  function fitPlayer(node: HTMLElement) {
    const observer = new ResizeObserver(() => {
      void invoke("mini_height", { height: node.offsetHeight });
    });
    observer.observe(node);
    return { destroy: () => observer.disconnect() };
  }
  import Wave from "./Wave.svelte";
  import { wavePrefs, sample } from "./wave";
  let prefs = wavePrefs();
  import Icon from "./Icon.svelte";
  export let view: string;
  import { overlayEffect } from "./effects/overlay";
  let effect = "none";
  const island = view === "island",
    mini = view === "mini",
    wave = view === "wave";
  type Box = {
    x: number;
    y: number;
    width: number;
    height: number;
    monitor: string;
  };
  let box: Box,
    editing = false,
    karaoke = false,
    fraction = 0;
  let rows: { id: number; text: string; offset: number; parts?: Part[] }[] = [];
  let start:
    { x: number; y: number; box: Box; resize: boolean; id: number } | undefined;
  import { islandLine } from "./island";
  let gap = 0,
    near = true;
  onMount(() => {
    if (!island) return;
    let stopped = false,
      timer = 0;
    async function update() {
      try {
        const state = await invoke<[number, boolean] | null>("island_state");
        if (state) [gap, near] = state;
      } catch {
        near = true;
      }
      if (!stopped) timer = window.setTimeout(update, playing ? 125 : 500);
    }
    void update();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  });
  $: lyric = islandLine(line, rows[2]?.parts, title, artist);
  function followLine(node: HTMLElement, progress: number) {
    let excess = 0;
    const scroll = () =>
      (node.style.transform =
        "translateX(-" +
        Math.round(
          excess * Math.max(0, Math.min(1, (progress - 0.12) / 0.76)),
        ) +
        "px)");
    const measure = () => {
      excess = Math.max(
        0,
        node.scrollWidth -
          (node.parentElement?.clientWidth ?? node.scrollWidth),
      );
      scroll();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (node.parentElement) observer.observe(node.parentElement);
    measure();
    return {
      update(value: number) {
        progress = value;
        scroll();
      },
      destroy: () => observer.disconnect(),
    };
  }
  function begin(e: PointerEvent) {
    if (
      !editing ||
      !box ||
      e.button !== 0 ||
      (e.target as HTMLElement).closest("button")
    )
      return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start = {
      x: e.screenX,
      y: e.screenY,
      box,
      resize: (e.target as HTMLElement).classList.contains("grip"),
      id: e.pointerId,
    };
  }
  function move(e: PointerEvent, done = false) {
    if (!editing || !start || start.id !== e.pointerId) return;
    if (done) {
      start = undefined;
      bus.postMessage({ saveLayout: true });
      return;
    }
    const dx = e.screenX - start.x,
      dy = e.screenY - start.y,
      b = start.box;
    bus.postMessage({
      layout: view,

      box: start.resize
        ? { ...b, width: b.width + dx, height: b.height + dy }
        : { ...b, x: b.x + dx, y: b.y + dy },
    });
  }

  let title = "Oto",
    artist = "",
    line = "",
    playing = false,
    pixel = true,
    opacity = 1,
    artId = "",
    cover = "",
    time = 0,
    duration = 0;
  let bars: number[] = [],
    bus: BroadcastChannel;
  const action = (action: string) => invoke("mini_action", { action });
  function control(command: string) {
    bus.postMessage({ command });
  }
  function drag(e: PointerEvent) {
    if (e.button === 0 && !(e.target as HTMLElement).closest("button"))
      void action("drag");
  }
  onMount(() => {
    bus = new BroadcastChannel("oto-desktop");
    let timer: number,
      waiting = false;
    function request() {
      if (waiting) return;
      waiting = true;
      bus.postMessage({ request: view, artId });
      timer = window.setTimeout(() => {
        waiting = false;
        request();
      }, 1500);
    }
    bus.onmessage = ({ data: d }) => {
      if (d.view !== view) return;
      waiting = false;
      clearTimeout(timer);
      if (mini) {
        layout = d.miniLayout;
        showLyrics = layout.lyrics && (!d.miniAuto || d.hasLyrics);
      }
      effect = wave ? "none" : d.effect || "none";
      title = d.title;
      artist = d.artist;
      line = d.line;
      playing = d.playing;
      pixel = d.pixel;
      editing = d.editing;
      box = d.box;
      rows = d.rows;
      karaoke = island ? d.islandKaraoke : mini ? d.miniKaraoke : d.karaoke;
      prefs = mini ? d.miniStyle : d.overlayStyle;
      fraction = d.fraction;
      if (!editing) start = undefined;
      opacity = d.opacity;
      time = d.time;
      duration = d.duration;
      if (mini && d.artId !== artId) {
        if (cover) URL.revokeObjectURL(cover);
        artId = d.artId;
        cover = "";
        if (d.image) {
          const [header, payload] = d.image.split(",");
          const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
          cover = URL.createObjectURL(
            new Blob([bytes], { type: header.slice(5, -7) }),
          );
        }
      }
      if (mini) {
        // Keep quiet recordings legible without changing playback gain.
        const peak = Math.max(0.22, ...d.bars);
        bars = d.bars.map((v: number) => (v <= 0.04 ? 0.06 : v / peak));
      } else if (wave || island) bars = d.bars;
      timer = window.setTimeout(
        request,
        playing
          ? (mini && layout.wave) || wave || karaoke
            ? 40
            : 90
          : island
            ? 450
            : 180,
      );
    };
    request();
    return () => {
      clearTimeout(timer);
      bus.close();
      if (cover) URL.revokeObjectURL(cover);
    };
  });
</script>

{#snippet captions()}
  <div
    class="reel"
    class:annotated={rows.some((r) => r.parts?.some((p) => p.reading))}
  >
    {#each rows as row (row.id)}
      <div
        class="row"
        class:current={row.offset === 0}
        aria-hidden={Math.abs(row.offset) > 1}
        style:--offset={row.offset}
        style:opacity={Math.abs(row.offset) > 1
          ? 0
          : row.offset === 0
            ? 1
            : 0.72}
      >
        <div class="words">
          <span
            class:sweep={karaoke && row.offset === 0 && !!row.text}
            style:--progress={fraction * 100 + "%"}
          >
            {#if row.text}<ReadingText
                text={row.text}
                parts={row.parts}
              />{:else}{row.offset === 0
                ? mini
                  ? playing
                    ? "Playing"
                    : "Paused"
                  : editing
                    ? "Desktop lyrics"
                    : ""
                : ""}{/if}
          </span>
        </div>
      </div>
    {/each}
  </div>
{/snippet}
{#if island}
  <div
    class="island"
    class:playing={playing && !near}
    aria-label="Lyric Island"
    class:notched={gap > 0}
    style:--gap={gap + "px"}
  >
    {#if gap > 0}
      <div class="crown">
        <b>{line ? title : "Oto"}</b>
        <div class="artist">
          <b>{line ? artist : ""}</b>
          <div class="levels" aria-hidden="true">
            {#each [0, 1, 2, 3, 4] as j}
              <i
                style:transform={"scaleY(" +
                  (0.16 + (bars[j] || 0) * 0.84) +
                  ")"}
              ></i>
            {/each}
          </div>
        </div>
      </div>
    {/if}
    {#key title + ":" + rows[2]?.id + ":" + lyric.text}
      <div class="islandLine">
        <span
          use:followLine={fraction}
          class:sweep={karaoke && !!line}
          style:--progress={fraction * 100 + "%"}
        >
          <ReadingText text={lyric.text} parts={lyric.parts} />
        </span>
      </div>
    {/key}
  </div>
{:else if mini}
  <div
    class="mini"
    use:fitPlayer
    role="group"
    aria-label="Mini player"
    onpointerdown={drag}
  >
    {#if effect !== "none"}<canvas
        class="particles"
        aria-hidden="true"
        use:overlayEffect={{ effect, playing }}
      ></canvas>{/if}
    <div class="track">
      {#if layout.art}<img
          src={cover || "/oto.png"}
          alt=""
          class:pixel
          class:playing
        />{/if}
      <div class="meta"><strong>{title}</strong><small>{artist}</small></div>
      <button title="Open Oto" onclick={() => action("open")}>
        <Icon name="expand" size={15} />
      </button>
      <button title="Close mini player" onclick={() => action("close")}>
        ×
      </button>
    </div>
    {#if showLyrics}<div class="line" title={line}>
        {@render captions()}
      </div>{/if}
    {#if layout.wave}<div class="miniWave">
        <Wave {prefs} bars={bars.length ? bars : Array(128).fill(0.06)} />
      </div>
    {/if}{#if layout.controls}<div class="controls">
        <button title="Volume down" onclick={() => control("volume-down")}>
          −
        </button>
        <button title="Previous" onclick={() => control("previous")}>
          <Icon name="prev" size={16} />
        </button>
        <button
          class="gold"
          title={playing ? "Pause" : "Play"}
          onclick={() => control("toggle")}
        >
          <Icon name={playing ? "pause" : "play"} size={18} />
        </button>
        <button title="Next" onclick={() => control("next")}>
          <Icon name="next" size={16} />
        </button>
        <button title="Volume up" onclick={() => control("volume-up")}>
          +
        </button>
      </div>
    {/if}{#if layout.progress}
      <div
        class="progress"
        style:width={(duration ? (100 * time) / duration : 0) + "%"}
      ></div>{/if}
  </div>
{:else}
  <div
    class="overlay"
    class:editing
    class:lyrics={!wave}
    role="group"
    aria-label={wave ? "Waveform" : "Lyrics"}
    onpointerdown={begin}
    onpointermove={(e) => move(e)}
    onpointerup={(e) => move(e, true)}
    onlostpointercapture={() => (start = undefined)}
  >
    {#if effect !== "none"}<canvas
        class="particles"
        aria-hidden="true"
        use:overlayEffect={{ effect, playing }}
      ></canvas>{/if}
    {#if !wave && (line || rows[3]?.text || editing)}
      <div class="caption" style:opacity>{@render captions()}</div>
    {:else if wave && (playing || editing)}
      <div class="wave" style:opacity>
        <Wave {prefs} bars={bars.length ? bars : sample} />
      </div>
    {/if}
    {#if editing}
      <button onclick={() => bus.postMessage({ lock: true })}>Lock</button>
      <div class="grip" title="Resize"></div>
    {/if}
  </div>
{/if}

<style>
  .island {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100vh;
    box-sizing: border-box;
    padding: 0 22px;
    background: black;
    color: #fff5ea;
    pointer-events: none;
    opacity: 0;
    clip-path: inset(0 42% 100% round 0 0 12px 12px);
    transition: clip-path 260ms ease-in, opacity 80ms 180ms;
  }
  .island.notched {
    clip-path: inset(0 calc((100% - var(--gap)) / 2) 46px round 0 0 12px 12px);
  }
  .island.playing {
    opacity: 1;
    clip-path: inset(0 0 0 round 0 0 23px 23px);
    transition: clip-path 420ms cubic-bezier(.18,.88,.22,1), opacity 70ms;
  }
  .crown {
    width: 100%;
    height: calc(100vh - 46px);
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: calc(var(--gap) + 24px);
    align-items: center;
    color: #ffd095;
    font: 12px system-ui;
  }
  .crown b {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .artist {
    color: #d1c5bf;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    min-width: 0;
    gap: 10px;
  }
  .levels {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .levels i {
    width: 3px;
    height: 12px;
    background: #ffb563;
    transition: transform 95ms linear;
  }
  .levels i:nth-child(even) {
    height: 16px;
  }
  .islandLine {
    display: flex;
    align-items: center;
    height: 46px;
    max-width: 100%;
    padding-bottom: 4px;
    box-sizing: border-box;
    overflow: hidden;
    font:
      600 18px/1.25 -apple-system,
      system-ui,
      sans-serif;
    animation: rise 0.24s ease-out;
  }
  .islandLine span {
    flex: none;
    display: block;
    width: max-content;
    white-space: nowrap;
    transition: transform 95ms linear;
  }
  .islandLine :global(rt) {
    color: #ffc483;
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(7px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .island, .island.playing {
      transition: none;
    }
    .levels i,
    .islandLine,
    .islandLine span {
      animation: none;
      transition: none;
    }
  }
  .particles {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    opacity: 0.48;
    image-rendering: pixelated;
    border-radius: inherit;
  }

  :global(body) {
    margin: 0;
    overflow: hidden;
    font:
      15px "Segoe UI",
      sans-serif;
    color: #fff0df;
    user-select: none;
  }
  .mini {
    box-sizing: border-box;

    position: relative;
    overflow: hidden;
    background: linear-gradient(125deg, #432637, #231621 70%);
    border: 1px solid #935865;
    border-radius: 17px;
    padding: 10px 14px 14px;
    cursor: move;
  }
  .track {
    height: 44px;
  }
  .track + .controls {
    margin-top: 10px;
  }
  .track,
  .controls {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  img {
    height: 44px;
    width: 44px;
    border-radius: 50%;
    object-fit: cover;
    pointer-events: none;
    animation: spin 22s linear infinite paused;
    mask-image: radial-gradient(circle, transparent 0 10%, black 12%);
    margin-right: 6px;
  }
  img.playing {
    animation-play-state: running;
  }
  .pixel {
    image-rendering: pixelated;
  }
  .meta {
    flex: 1;
    min-width: 0;
  }
  .meta > * {
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  small {
    color: #d9abba;
    margin-top: 3px;
  }
  button {
    background: none;
    color: #ffe4cf;
    border: 0;
    display: grid;
    place-items: center;
    width: 30px;
    height: 32px;
    cursor: pointer;
    border-radius: 8px;
    font-size: 21px;
    padding: 0;
  }
  button:hover {
    background: #ffffff1c;
    color: #ffc475;
  }
  .controls {
    justify-content: center;
    gap: 14px;
  }
  .gold {
    background: linear-gradient(#ffcf87, #ffa64d);
    color: #381e27;
    width: 44px;
    box-shadow: 0 3px #a95641;
  }
  .gold:hover {
    background: #ffcf87;
    color: #341821;
  }
  .line {
    height: 100px;
    font-size: 16px;
    font-weight: 600;
  }
  .miniWave {
    display: flex;
    align-items: center;
    height: 32px;
    gap: 1px;
    margin: 4px 0 10px;
  }
  .reel {
    position: relative;
    overflow: hidden;
    height: 100%;
    width: 100%;
    text-align: center;
    line-height: 1.2;
  }
  .row {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    transform: translateY(calc(var(--offset) * 36%));
    transition:
      transform 0.38s cubic-bezier(0.2, 0.72, 0.25, 1),
      opacity 0.36s;
    color: #fff4eb;
  }
  .words {
    max-width: 98%;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 1;
    line-clamp: 1;
    overflow: hidden;
    overflow-wrap: anywhere;
    font-size: 0.72em;
    transition:
      font-size 0.36s,
      color 0.36s;
  }
  .current .words {
    font-size: 1em;
    color: #ffcf89;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .annotated .words {
    display: block;
    white-space: nowrap;
    text-overflow: ellipsis;
    line-height: 1.65;
    font-size: 0.65em;
  }
  .annotated .current .words {
    font-size: 0.91em;
  }
  .annotated .sweep {
    display: inline-block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    vertical-align: middle;
  }
  .sweep {
    background: linear-gradient(
      90deg,
      #ffb45e var(--progress),
      #fff2e2 var(--progress)
    );
    background-clip: text;
    color: transparent;
    text-shadow: none;
  }
  .progress {
    position: absolute;
    bottom: 0;
    left: 0;
    height: 3px;
    background: #ffb15e;
  }
  .overlay {
    position: relative;
    pointer-events: none;
    height: 100vh;
    touch-action: none;
    display: grid;
    place-items: center;
  }
  .overlay.editing {
    pointer-events: auto;
    cursor: move;
    background: #271827b8;
    box-shadow: inset 0 0 0 2px #ffc274;
    border-radius: 10px;
  }
  .overlay button {
    position: absolute;
    top: 4px;
    left: 5px;
    width: 48px;
    height: 24px;
    font-size: 13px;
    background: #ffbf73;
    color: #301926;
    font-weight: bold;
  }
  .grip {
    position: absolute;
    bottom: 0;
    right: 0;
    width: 26px;
    height: 26px;
    cursor: nwse-resize;
    background: linear-gradient(
      135deg,
      transparent 48%,
      #ffc274 49% 55%,
      transparent 56% 65%,
      #ffc274 66% 72%,
      transparent 73%
    );
  }
  .caption {
    pointer-events: none;
    display: grid;
    place-items: center;
    grid-template-rows: 100%;
    grid-template-columns: 100%;
    height: 100vh;
    width: 94vw;
    padding: 0 3vw;
    text-align: center;
    font-size: clamp(13px, min(4vw, 19vh), 72px);
    font-weight: 700;
    line-height: 1.25;
    text-shadow:
      0 2px 3px #100a13,
      0 0 10px black;
    color: #ffcf89;
    background: linear-gradient(
      90deg,
      transparent,
      #1b0d1ecc 15% 85%,
      transparent
    );
  }
  .wave {
    display: flex;
    align-items: center;
    gap: 0.32vw;
    width: 98vw;
    height: 94vh;
    filter: drop-shadow(0 2px 3px #12091dcc);
    pointer-events: none;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    img {
      animation: none;
    }
    .row,
    .words {
      transition: none;
    }
  }
</style>
