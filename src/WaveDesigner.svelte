<script lang="ts">
  import Wave from "./Wave.svelte";
  import Icon from "./Icon.svelte";
  import { palettes, styles, sample, type WavePrefs } from "./wave";
  export let prefs: WavePrefs;
  export let update: (next: WavePrefs) => void;
</script>

<div class="designer">
  <div class="heading"><Icon name="waveform" size={16} />Waveform style</div>
  <div class="variants">
    {#each styles as style}
      <button
        aria-pressed={prefs.style === style}
        onclick={() => update({ ...prefs, style })}
      >
        <div class="preview">
          <Wave prefs={{ ...prefs, style }} bars={sample} />
        </div>
        {style}
      </button>
    {/each}
  </div>
  <div class="adjust">
    <div class="heading">
      <Icon name="artwork" size={16} />Color
      {#each Object.keys(palettes) as key}
        {@const color = key as keyof typeof palettes}
        <button
          class="swatch"
          aria-label={color}
          title={color}
          aria-pressed={prefs.color === color}
          style:background={"linear-gradient(135deg," +
            palettes[color].join(",") +
            ")"}
          onclick={() => update({ ...prefs, color })}
        ></button>
      {/each}
    </div>
    <label
      class="heading"
      title="Change how strongly the waveform reacts to sound"
    >
      <Icon name="sliders" size={16} />Sync strength<input
        type="range"
        min="25"
        max="250"
        step="5"
        value={prefs.strength}
        oninput={(e) =>
          update({ ...prefs, strength: e.currentTarget.valueAsNumber })}
      /><output>{prefs.strength}%</output>
    </label>
  </div>
</div>

<style>
  .designer {
    margin: 18px 0 4px;
  }
  .heading {
    display: flex;
    align-items: center;
    gap: 10px;
    color: #f4d7cc;
    font-size: 14px;
    margin: 0;
  }
  .variants {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 9px;
    margin: 10px 0 16px;
  }
  .variants button {
    display: grid;
    justify-items: stretch;
    gap: 7px;
    background: #201522bb;
    border: 1px solid #724552;
    padding: 11px 10px;
    font-size: 13px;
    color: #e5c5c9;
  }
  .preview {
    height: 31px;
    width: 100%;
  }
  .variants button:hover {
    border-color: var(--gold);
  }
  .variants button[aria-pressed="true"] {
    border-color: var(--gold);
    color: var(--gold);
    background: #583431;
  }
  .adjust {
    display: flex;
    flex-wrap: wrap;
    gap: 16px 32px;
    align-items: center;
    justify-content: space-between;
  }
  .swatch {
    border-radius: 50%;
    border: 2px solid #311c29;
    padding: 0;
    width: 23px;
    height: 23px;
    min-height: 0;
  }
  .swatch[aria-pressed="true"] {
    outline: 2px solid var(--gold);
    outline-offset: 1px;
  }
  label.heading {
    flex: 1;
    min-width: 260px;
  }
  .heading input {
    flex: 1;
    min-width: 60px;
    width: 95px;
    accent-color: var(--gold);
    padding: 0;
  }
  output {
    width: 42px;
    font-variant-numeric: tabular-nums;
  }
</style>
