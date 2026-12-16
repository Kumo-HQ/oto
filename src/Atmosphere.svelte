<script lang="ts">
  import { onMount } from "svelte";
  import { fallback, songPhase, type Palette } from "./atmosphere";
  import { paintMood } from "./effects/renderer";
  export let effect = "none";
  export let palette: Palette;
  export let track: string;
  export let playing: boolean;
  export let analyser: AnalyserNode | undefined;
  let canvas: HTMLCanvasElement;
  let refresh = () => {};
  $: phase = songPhase(track);
  $: refreshOnChange(refresh, palette, phase, playing, effect);
  function refreshOnChange(fn: () => void, ..._inputs: unknown[]) {
    fn();
  }

  onMount(() => {
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return;
    const g = context;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const bins = new Uint8Array(12);
    let shown = fallback.flat(),
      offset = phase,
      elapsed = 0,
      energy = 0,
      last = 0,
      timer = 0;
    const { width: w, height: h } = canvas;
    function paint() {
      timer = 0;
      if (document.hidden) return;
      const now = performance.now();
      const dt = Math.min(0.12, (now - last) / 1000);
      last = now;
      const animate = playing && !reduced.matches;
      if (animate) elapsed += dt;
      if (animate && analyser) analyser.getByteFrequencyData(bins);
      const bass = animate
        ? bins.reduce((a, b) => a + b, 0) / (255 * bins.length)
        : 0;
      const blend = reduced.matches ? 1 : 1 - Math.exp(-dt * 2.6);
      energy += (bass - energy) * (reduced.matches ? 1 : 1 - Math.exp(-dt * 7));
      offset += (phase - offset) * blend;
      const target = palette.flat();
      shown = shown.map((v, i) => v + (target[i] - v) * blend);
      const rgb = (i: number) =>
        shown
          .slice(i * 3, i * 3 + 3)
          .map(Math.round)
          .join(",");
      const t = elapsed * 0.16 + offset;
      g.globalCompositeOperation = "source-over";
      g.fillStyle = "#130f1b";
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = "lighter";
      function pool(i: number, x: number, y: number, r: number, a: number) {
        const grad = g.createRadialGradient(
          x * w,
          y * h,
          0,
          x * w,
          y * h,
          r * w,
        );
        grad.addColorStop(0, "rgba(" + rgb(i) + "," + a + ")");
        grad.addColorStop(0.5, "rgba(" + rgb(i) + "," + a * 0.42 + ")");
        grad.addColorStop(1, "rgba(" + rgb(i) + ",0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
      }
      pool(
        0,
        0.31 + 0.12 * Math.sin(t),
        0.28 + 0.14 * Math.cos(t),
        0.55,
        0.32 + energy * 0.11,
      );
      pool(
        1,
        0.85 + 0.14 * Math.cos(t * 0.8),
        0.82 + 0.17 * Math.sin(t),
        0.55,
        0.24 + energy * 0.08,
      );
      pool(2, 0.68 + 0.21 * Math.sin(t * 0.7), -0.06, 0.38, 0.17);
      // Soft, curved bands along the lower edge, with a subtle bass response.
      for (let i = 0; i < 18; i++) {
        const u = i / 17;
        const y = h * (0.76 + u * 0.19 + 0.06 * Math.sin(t));
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(
          w * 0.38,
          h * (0.34 + u * 0.6 + 0.12 * Math.cos(t)),
          w * 0.58,
          h * (1.14 - u * 0.37),
          w,
          h * (0.47 + u * 0.56 + 0.1 * Math.cos(t)),
        );
        g.lineWidth = 6;
        g.strokeStyle =
          "rgba(" +
          rgb(2) +
          "," +
          (0.009 + energy * 0.009) * Math.sin(u * Math.PI) +
          ")";
        g.stroke();
      }
      paintMood(g, effect, elapsed, energy);
      if (
        animate ||
        Math.abs(offset - phase) > 0.005 ||
        energy > 0.002 ||
        shown.some((v, i) => Math.abs(v - target[i]) > 0.45)
      )
        timer = window.setTimeout(paint, 55);
    }
    function restart() {
      clearTimeout(timer);
      paint();
    }
    refresh = restart;
    document.addEventListener("visibilitychange", restart);
    reduced.addEventListener("change", restart);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", restart);
      reduced.removeEventListener("change", restart);
    };
  });
</script>

<canvas
  aria-hidden="true"
  class="atmosphere"
  width="480"
  height="300"
  bind:this={canvas}
></canvas>

<style>
  .atmosphere {
    position: fixed;
    inset: 0;
    z-index: -1;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
</style>
