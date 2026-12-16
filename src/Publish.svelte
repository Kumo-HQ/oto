<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { stamp, type Track } from "./music";
  export let song: Track,
    lines: { time: number; text: string }[],
    dirty: boolean;
  type Receipt = {
    version: string;
    path: string;
    previous: string | null;
    changed: boolean;
  };
  let modal: HTMLDialogElement,
    path = "",
    busy = false,
    message = "",
    receipt: Receipt | undefined,
    done = false,
    body = "";
  async function open() {
    modal.showModal();
    busy = true;
    message = "";
    done = false;
    receipt = undefined;
    body =
      lines.map((l) => "[" + stamp(l.time) + "]" + l.text).join("\n") + "\n";
    try {
      if (!path) path = await invoke<string>("bridge_path", { id: song.id });
      if (!path)
        message =
          "No real file path was reported. Enter the exact audio path relative to your music folder.";
    } catch (e) {
      message = String(e);
    } finally {
      busy = false;
    }
  }
  async function send(action: "preview" | "publish" | "restore") {
    busy = true;
    message = "";
    try {
      const result = await invoke<Receipt>("bridge_sync", {
        path: path.trim(),
        version: action === "preview" ? null : receipt?.version,
        lyrics: action === "publish" ? body : null,
        restore: action === "restore" ? receipt?.previous : null,
      });
      receipt = result;
      done = action !== "preview";
      if (done) {
        message =
          action === "restore"
            ? "Backup restored."
            : result.changed
              ? "Saved to the music folder."
              : "Already identical.";
        try {
          const sets = await invoke<
            {
              synced: boolean;
              offset?: number;
              line: { start: number; value: string }[];
            }[]
          >("lyrics", { id: song.id });
          const matches = sets?.some(
            (set) =>
              set.synced &&
              set.line?.length === lines.length &&
              set.line.every(
                (l, i) =>
                  l.value === lines[i].text &&
                  Math.abs(
                    l.start + (set.offset || 0) - lines[i].time * 1000,
                  ) <= 10,
              ),
          );
          if (action === "publish")
            message += matches
              ? " Verified in Navidrome."
              : " Navidrome has not confirmed these lines. Check lyrics priority or refresh the library.";
        } catch {
          message += " Navidrome verification unavailable.";
        }
      }
    } catch (e) {
      receipt = undefined;
      done = false;
      message = String(e);
    } finally {
      busy = false;
    }
  }
</script>

<button
  class="publish"
  title={dirty
    ? "Save your timing edits first"
    : "Publish the synced timeline to Oto Bridge"}
  disabled={dirty || !lines.length || lines.some((l) => l.time < 0)}
  onclick={open}
>
  Publish lyrics
</button>
<dialog
  bind:this={modal}
  aria-label="Publish lyrics"
  oncancel={(e) => {
    if (busy) e.preventDefault();
  }}
>
  <h2>Publish lyrics</h2>
  <p>{song.artist} · {song.title}</p>
  <label>
    Audio file inside the music folder<input
      type="text"
      bind:value={path}
      disabled={busy}
      oninput={() => {
        receipt = undefined;
        done = false;
        message = "";
      }}
      placeholder="Artist/Album/01 - Song.flac"
    />
  </label>
  {#if receipt}
    <strong>{receipt.path}</strong>
    {#if !done}<p>
        {receipt.version === "missing"
          ? "Create a new LRC file."
          : "An LRC file exists. It will be backed up before replacement."}
      </p>
      <pre>{body}</pre>{/if}
  {/if}
  <div role="status">{busy ? "Checking…" : message}</div>
  <div class="publishActions">
    <button disabled={busy} onclick={() => modal.close()}>
      {done ? "Close" : "Cancel"}
    </button>
    {#if !receipt}<button
        class="gold"
        disabled={busy || !path.trim()}
        onclick={() => send("preview")}
      >
        Preview
      </button>
    {:else if !done}<button
        class="gold"
        disabled={busy}
        onclick={() => send("publish")}
      >
        {receipt.version === "missing"
          ? "Save to server"
          : "Back up and replace"}
      </button>
    {:else if receipt.previous}<button
        disabled={busy}
        onclick={() => send("restore")}
      >
        Restore previous
      </button>{/if}
  </div>
</dialog>

<style>
  .publish {
    font-size: 14px;
    padding: 5px 10px;
    height: 30px;
  }
  dialog {
    color: #fff0df;
    background: #291c29;
    border: 1px solid #925964;
    border-radius: 14px;
    width: min(520px, 85vw);
    max-height: 80vh;
    padding: 24px;
    overflow-wrap: anywhere;
  }
  dialog::backdrop {
    background: #110914bb;
  }
  p,
  label {
    font-size: 14px;
    color: #e5c5c9;
  }
  strong,
  [role="status"] {
    color: var(--gold);
  }
  pre {
    padding: 12px;
    max-height: 22vh;
    overflow: auto;
    background: #180f19;
    font: inherit;
    white-space: pre-wrap;
  }
  .publishActions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 18px;
  }
</style>
