<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import Lyrics from "./Lyrics.svelte";
  export let title: string,
    artist: string,
    lyrics: { time: number; text: string }[],
    current: number,
    playing: boolean;
  export let seek: (seconds: number) => void,
    step: (n: number) => void,
    toggle: () => void,
    exit: () => void;
  let close: HTMLButtonElement;
  onMount(() => close.focus());
</script>

<section class="fullscreenLyrics" aria-label="Fullscreen lyrics">
  <div class="songHeading"><strong>{title}</strong><span>{artist}</span></div>
  {#if lyrics.length}
    <Lyrics {lyrics} {current} {seek} />
  {:else}
    <div class="empty">No lyrics available</div>
  {/if}
  <div class="controls">
    <button aria-label="Previous song" onclick={() => step(-1)}>
      <Icon name="prev" size={18} />
    </button>
    <button
      class="gold"
      aria-label={playing ? "Pause" : "Play"}
      onclick={toggle}
    >
      <Icon name={playing ? "pause" : "play"} />
    </button>
    <button aria-label="Next song" onclick={() => step(1)}>
      <Icon name="next" size={18} />
    </button>
  </div>
  <button
    class="exit"
    bind:this={close}
    title="Exit fullscreen (Esc)"
    aria-label="Exit fullscreen"
    onclick={exit}
  >
    <Icon name="restore" size={22} />
  </button>
</section>

<style>
  section {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    padding: clamp(18px, 3vh, 48px) 8vw;
    background: linear-gradient(#180e1b66, #180e1b26 45%, #180e1b77);
    animation: enter 200ms ease-out;
  }
  @keyframes enter {
    from {
      opacity: 0;
    }
  }
  .songHeading {
    text-align: center;
    font-size: clamp(16px, 1.4vw, 28px);
  }
  .songHeading > * {
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  span {
    color: #e4bbc7;
    font-size: 0.8em;
    margin-top: 4px;
  }
  section :global(.sheet button) {
    font-size: clamp(24px, min(3.35vw, 5.6vh), 86px);
    padding: 1.7vh 0;
  }
  section :global(.sheet button:not(.lit)) {
    color: #edd7e0b5;
  }
  .controls {
    display: flex;
    justify-content: center;
    gap: 16px;
    margin-top: 16px;
  }
  .controls button,
  .exit {
    justify-content: center;
    width: 48px;
    height: 48px;
    padding: 0;
  }
  .exit {
    position: absolute;
    right: 3vw;
    bottom: clamp(18px, 3vh, 48px);
    color: var(--gold);
  }
  .empty {
    flex: 1;
    display: grid;
    place-items: center;
    color: #e4bbc7;
  }
  @media (prefers-reduced-motion: reduce) {
    section {
      animation: none;
    }
  }
</style>
