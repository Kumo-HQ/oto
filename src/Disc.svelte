<script lang="ts">
  import DiscFace from "./DiscFace.svelte";
  import Artwork from "./Artwork.svelte";
  export let sources: string[];
  export let playing: boolean;
  export let pixel: boolean;
  let spin = localStorage.getItem("oto.spin") !== "off";
  let angle = 0;
  function rotate() {
    if (playing) {
      spin = !spin;
      localStorage.setItem("oto.spin", spin ? "on" : "off");
    } else {
      angle += 90;
      spin = true;
      localStorage.setItem("oto.spin", "on");
    }
  }
</script>

<button
  class="disc"
  class:spinning={playing && spin}
  onclick={rotate}
  title={playing
    ? spin
      ? "Stop rotation"
      : "Start rotation"
    : "Rotate CD a quarter turn"}
  aria-label={playing
    ? spin
      ? "Stop rotation"
      : "Start rotation"
    : "Rotate CD a quarter turn"}
>
  <DiscFace>
    <span class="turn" style:transform={"rotate(" + angle + "deg)"}>
      <span class="label"><Artwork {sources} kind="cover" {pixel} /></span>
    </span>
  </DiscFace>
</button>

<style>
  .disc,
  .disc:enabled:hover {
    display: block;
    position: relative;
    isolation: isolate;
    aspect-ratio: 1;
    flex: none;
    width: 100%;
    padding: 0;
    margin: 0 auto 18px;
    border: 0;
    border-radius: 50%;
    background: none;
    box-shadow: 0 12px 28px #10091477;
  }
  .turn,
  .label {
    position: absolute;
    inset: 0;
    display: block;
    border-radius: 50%;
    pointer-events: none;
  }
  .turn {
    transition: transform 0.55s ease;
    overflow: hidden;
  }
  .label {
    animation: revolve 24s linear infinite;
    animation-play-state: paused;
  }
  .spinning .label {
    animation-play-state: running;
  }
  .disc:hover {
    filter: brightness(1.05);
  }
  @keyframes revolve {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .turn {
      transition: none;
    }
  }
</style>
