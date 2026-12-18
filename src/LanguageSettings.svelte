<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Icon from "./Icon.svelte";
  import type { Preference } from "./japanese";
  export let syncEnabled: boolean,
    setSync: (value: boolean) => void,
    connected: boolean;
  let configured = false,
    checking = false;
  onMount(() => {
    if (!connected) return;
    checking = true;
    void invoke("bridge_config", { config: null, forget: false })
      .then((result) => (configured = !!result))
      .catch(() => (configured = false))
      .finally(() => (checking = false));
  });
  export let enabled: boolean, mode: Preference, title: string, status: string;
  export let back: () => void,
    change: (value: boolean) => void,
    select: (choice: Preference) => void;
</script>

<div class="preferences language">
  <div>
    <button class="back" onclick={back}>← Settings</button>
    <h2><Icon name="Lyrics Studio" size={20} /> Japanese</h2>
    <div class="example" lang="ja">
      <ruby>優<rt>やさ</rt></ruby>しい<ruby>彗星<rt>すいせい</rt></ruby>
    </div>
    <button
      class="effect"
      aria-pressed={enabled}
      onclick={() => change(!enabled)}
    >
      <Icon name="Lyrics Studio" size={22} /><strong>Furigana</strong><span>
        {enabled ? "On" : "Off"}
      </span>
    </button>
    <p class="hint">
      Show hiragana above kanji in Now Playing and fullscreen lyrics. Readings
      are estimated on this PC and can differ from the singer’s pronunciation.
    </p>
    <button
      class="effect"
      aria-label="Auto-sync Furigana"
      aria-pressed={syncEnabled}
      disabled={!syncEnabled && (!enabled || !configured)}
      onclick={() => setSync(!syncEnabled)}
    >
      <Icon name="monitor" size={22} /><strong>Auto-sync Furigana</strong><span>
        {syncEnabled ? "On" : "Off"}
      </span>
    </button>
    <p class="hint">
      {#if !enabled}
        Turn on Furigana to sync readings.
      {:else if checking}
        Checking Bridge settings…
      {:else if !configured}
        Connect Oto Bridge in Settings to sync readings across PCs.
      {:else}
        Share readings as you listen using Oto Bridge 0.6.0 or later.
      {/if}
    </p>
    {#if enabled}
      <h2>Current song</h2>
      <strong>{title}</strong>
      <div
        role="group"
        aria-label="Japanese readings for this song"
        class="choices"
      >
        {#each ["auto", "on", "off"] as option, i}
          <button
            aria-pressed={mode === option}
            class:gold={mode === option}
            onclick={() => select(option as Preference)}
          >
            {["Auto", "Always show", "Always hide"][i]}
          </button>
        {/each}
      </div>
      <p class="hint" role="status">{status}</p>
    {/if}
  </div>
  <div>
    <h2>Local readings</h2>
    <p class="hint">
      Auto checks the title and lyrics for Japanese kana. Choose Always show for
      kanji-only songs. Oto caches readings here for local song and lyric
      searches. Your original lyrics and Navidrome files stay unchanged.
    </p>
  </div>
</div>

<style>
  .language .effect:disabled {
    opacity: 0.55;
  }
  .language .effect {
    margin-top: 16px;
  }
  .example {
    font-size: 32px;
    letter-spacing: 0.06em;
    text-align: center;
    padding: 24px;
    background: #160d1566;
    border-radius: 12px;
    margin: 16px 0;
  }
  rt {
    font-size: 0.48em;
    color: var(--gold);
  }
  .choices {
    display: flex;
    gap: 6px;
    padding: 5px;
    background: #160d1566;
    border-radius: 9px;
    margin-top: 16px;
  }
  .choices button {
    flex: 1;
    justify-content: center;
    font-size: 14px;
  }
  .language .back {
    padding: 6px 0;
    color: var(--gold);
    margin-bottom: 16px;
  }
  .language h2:not(:first-of-type) {
    margin-top: 26px;
  }
</style>
