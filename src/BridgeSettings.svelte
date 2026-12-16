<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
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
      saved = url = info?.url || "";
      prefix = info?.prefix ?? "/music";
      key = "";
      message = forget
        ? "Bridge credentials removed."
        : check
          ? "Connected. Saved in Windows Credential Manager."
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
    Publish synced lyrics from Lyrics Studio to a mounted music folder. Uploads
    are manual.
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
          placeholder="https://bridge.example.com"
        />
      </label>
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
</div>

<style>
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
