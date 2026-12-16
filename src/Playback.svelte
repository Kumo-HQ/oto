<script lang="ts">
  import Icon from "./Icon.svelte";
  import { modes, type Mode, type Preferences } from "./music";
  export let prefs: Preferences;
  export let configure: (next: Preferences) => void;
  const help: Record<Mode, string> = {
    Balanced:
      "Space artists apart. For one artist, spread out albums. For one album, mix tracks freely.",
    "True Random": "Give every track an equal chance at every position.",
    Discovery:
      "Start with unheard songs, then play the least recently heard first.",
    "Album Shuffle":
      "Mix albums and keep each release in disc and track order.",
    "Smart Shuffle":
      "Balance artists and move recently heard songs later when possible.",
  };
</script>

<div class="playback" role="group" aria-labelledby="playback-title">
  <h2 id="playback-title"><Icon name="shuffle" size={20} /> Playback</h2>
  <p>Default shuffle mode</p>
  <div class="choices">
    {#each modes as mode}
      <button
        aria-pressed={mode === prefs.mode}
        onclick={() => configure({ ...prefs, mode })}
      >
        {mode}
      </button>
    {/each}
  </div>
  <p class="hint">{help[prefs.mode]}</p>
  <div class="options">
    <label>
      Artist or album spacing
      <select
        value={prefs.gap}
        onchange={(e) =>
          configure({ ...prefs, gap: Number(e.currentTarget.value) })}
      >
        {#each [1, 2, 3, 5, 10] as n}<option value={n}>
            {n}
            {n === 1 ? "song" : "songs"} between
          </option>{/each}
      </select>
    </label>
    <label>
      Recent tracks in Smart Shuffle
      <select
        value={prefs.days}
        onchange={(e) =>
          configure({ ...prefs, days: Number(e.currentTarget.value) })}
      >
        {#each [0, 1, 7, 14, 30, 90] as n}<option value={n}>
            {n === 0
              ? "No delay"
              : n === 1
                ? "Delay for 1 day"
                : "Delay for " + n + " days"}
          </option>{/each}
      </select>
    </label>
  </div>
  <label class="cycle">
    <input
      type="checkbox"
      checked={prefs.reshuffle}
      onchange={(e) =>
        configure({ ...prefs, reshuffle: e.currentTarget.checked })}
    />Reshuffle each time the queue repeats
  </label>
  <p class="hint">
    Changes apply to the next shuffle. Right-click the player’s shuffle button
    to pick a mode for one queue. Listening history stays on this PC.
  </p>
</div>

<style>
  h2,
  .cycle {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  h2 :global(svg) {
    color: var(--gold);
  }
  p {
    margin: 8px 0;
  }
  .choices {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
    background: #180f18aa;
    padding: 5px;
    border-radius: 10px;
    border: 1px solid var(--line);
  }
  .choices button {
    flex: 1 1 118px;
    display: flex;
    justify-content: center;
    align-items: center;
    text-align: center;
    font-size: 14px;
    font-weight: 600;
    padding: 10px 8px;
    white-space: nowrap;
    transition:
      background 0.18s,
      color 0.18s;
  }
  button[aria-pressed="true"] {
    background: linear-gradient(#ffd38b, #ffae53);
    color: #301827;
    box-shadow: 0 2px #9e573b;
  }
  .options {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px;
  }
  label {
    font-size: 14px;
    margin: 12px 0;
  }
  .cycle {
    margin: 4px 0 10px;
  }
  .cycle input {
    accent-color: var(--gold);
    width: 16px;
    height: 16px;
    margin: 0;
  }
</style>
