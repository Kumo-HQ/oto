<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import type { UploadOptions } from "./lyricSync";
  export let uploads: UploadOptions,
    configureUploads: (next: UploadOptions) => void;
  const rules = [
    {
      key: "discovered",
      label: "Auto-upload discovered lyrics",
      hint: "Publish timed lyrics automatically when found, selected or played from local storage.",
    },
    {
      key: "edited",
      label: "Auto-upload edited lyrics",
      hint: "Publish when you save timing changes or finish a new timeline.",
    },
    {
      key: "emotions",
      label: "Auto-sync emotion tags",
      hint: "Back up and update supported MP3s when you play a tagged song, finish analysis or save emotions. Personal tags stay local.",
    },
  ] as const;
  import Icon from "./Icon.svelte";
  let url = "",
    prefix = "/music",
    key = "",
    saved = "",
    message = "",
    busy = true;
  async function configure(check = false, forget = false) {
    busy = true;
    message = "";
    try {
      const info = await invoke<{ url: string; prefix: string } | null>(
        "bridge_config",
        { config: check ? { url, prefix, key } : null, forget },
      );
      if (forget || (check && saved && info?.url !== saved))
        configureUploads({
          discovered: false,
          edited: false,
          emotions: false,
          furigana: false,
        });
      saved = url = info?.url || "";
      prefix = info?.prefix ?? "/music";
      key = "";
      message = forget
        ? "Bridge credentials removed."
        : check
          ? "Connected. Saved in the system credential store."
          : info
            ? "Saved for this Navidrome account."
            : "";
    } catch (e) {
      message = String(e);
    } finally {
      busy = false;
    }
  }
  onMount(() => {
    void configure();
  });
</script>

<div class="bridgeSettings">
  <h2><Icon name="sliders" size={19} /> Oto Bridge</h2>
  <p class="hint">
    Connect a mounted music folder to publish synced lyrics from Oto.
  </p>
  <form
    onsubmit={(e) => {
      e.preventDefault();
      void configure(true);
    }}
  >
    <fieldset disabled={busy}>
      <label>
        Bridge URL<input
          required
          type="url"
          bind:value={url}
          placeholder="http://192.168.1.50:4534"
        />
      </label>
      {#if url.trim().toLowerCase().startsWith("http://")}
        <p class="hint">
          HTTP sends the API key and lyrics unencrypted. Use it only on a
          trusted private network.
        </p>
      {/if}
      <div class="pair">
        <label>
          Bridge API key<input
            type="password"
            bind:value={key}
            required={!saved || saved !== url}
            placeholder={saved && saved === url
              ? "Keep saved key"
              : "Enter key"}
            autocomplete="new-password"
          />
        </label>
        <label>
          Navidrome music root<input
            type="text"
            bind:value={prefix}
            placeholder="/music"
          />
        </label>
      </div>
      <p class="hint">
        Use the folder as Navidrome sees it. Leave blank to enter file paths
        manually.
      </p>
      <div class="actions">
        <button class="gold">Test and save</button>
        {#if saved}<button type="button" onclick={() => configure(false, true)}>
            Disconnect bridge
          </button>{/if}
      </div>
    </fieldset>
  </form>
  <div role="status">{message}</div>
  <div class="autoRules">
    <strong>Automatic publishing</strong>
    {#each rules as rule}
      <label>
        <span>{rule.label}<small>{rule.hint}</small></span>
        <input
          type="checkbox"
          role="switch"
          aria-label={rule.label}
          checked={uploads[rule.key]}
          disabled={busy || !saved}
          onchange={(e) =>
            configureUploads({
              ...uploads,
              [rule.key]: e.currentTarget.checked,
            })}
        />
      </label>
    {/each}
    <p class="hint">
      {saved
        ? "Existing lyrics stay protected. Only previously published, verified files that haven't changed can be updated automatically."
        : "Test and save your bridge connection to enable automatic publishing."}
    </p>
  </div>
</div>

<style>
  .autoRules {
    margin-top: 18px;
    padding: 15px 16px;
    background: #1b111b88;
    border: 1px solid #81505b88;
    border-radius: 10px;
  }
  .autoRules strong {
    font-size: 14px;
    color: var(--gold);
  }
  .autoRules label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    color: #fff0de;
    padding: 13px 0;
    margin: 0;
    font-size: 15px;
    border-bottom: 1px solid #ffffff16;
    cursor: pointer;
  }
  .autoRules small {
    display: block;
    font-size: 13px;
    color: #c9acb8;
    margin-top: 5px;
  }
  .autoRules input {
    appearance: none;
    width: 40px;
    height: 22px;
    background: #543947;
    padding: 3px;
    border-radius: 18px;
    margin: 0;
    flex: none;
    cursor: pointer;
  }
  .autoRules input:before {
    content: "";
    display: block;
    height: 16px;
    width: 16px;
    border-radius: 50%;
    background: #ffe8d7;
    transition: transform 0.2s;
  }
  .autoRules input:checked {
    background: #ffb965;
  }
  .autoRules input:checked:before {
    transform: translateX(18px);
    background: #412031;
  }
  .autoRules input:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .autoRules .hint {
    margin: 10px 0 0;
  }

  h2,
  .actions,
  .pair {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .pair {
    flex-wrap: wrap;
  }
  .pair label {
    min-width: 200px;
    margin: 0;
  }
  fieldset {
    border: 0;
    padding: 0;
    min-width: 0;
  }
  .actions {
    margin-top: 12px;
  }
  [role="status"] {
    margin-top: 10px;
    color: var(--gold);
    font-size: 14px;
  }
</style>
