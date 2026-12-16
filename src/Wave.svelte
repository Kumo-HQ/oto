<script lang="ts">
  import { palettes, type WavePrefs } from "./wave";
  export let prefs: WavePrefs;
  export let bars: number[];
  $: colors = palettes[prefs.color];
  $: levels = bars.map((v) =>
    Math.max(0.035, Math.min(1, (v * prefs.strength) / 100)),
  );
  $: skyline = prefs.style === "Skyline";
  $: pixels = prefs.style === "Pixels";
</script>

<div
  class="signal"
  class:skyline
  class:pixels
  style:--paint={"linear-gradient(" + colors.join(",") + ")"}
  aria-hidden="true"
>
  {#if prefs.style === "Ribbon"}
    <svg
      width="100%"
      height="100%"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      {#each [1, -1] as dir}
        <polyline
          fill="none"
          stroke={colors[dir === 1 ? 0 : 2]}
          stroke-width="2"
          stroke-linejoin="round"
          vector-effect="non-scaling-stroke"
          points={levels
            .map((v, i) =>
              [(i * 100) / (levels.length - 1), 50 + dir * v * 46].join(","),
            )
            .join(" ")}
        />
      {/each}
    </svg>
  {:else}
    {#each levels as v}<i style:height={100 * v + "%"}></i>{/each}
  {/if}
</div>

<style>
  .signal {
    height: 100%;
    width: 100%;
    display: flex;
    align-items: center;
    gap: 0.29%;
    overflow: hidden;
  }
  .skyline {
    align-items: flex-end;
  }
  .signal i {
    flex: 1;
    min-height: 1px;
    background: var(--paint);
    transition: height 75ms linear;
  }
  .skyline i {
    border-radius: 4px 4px 0 0;
  }
  .pixels {
    mask-image: repeating-linear-gradient(0deg, black 0 7%, transparent 7% 10%);
    gap: 0.48%;
  }
</style>
