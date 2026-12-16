<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import type { Proof, Receipt } from "./lyricSync";
  import type { Profile } from "./profile";
  export let owner: Profile, id: string;
  const key = "lyrics:bridge:" + id,
    undoKey = "lyrics:withdrawn:" + id;
  let proof: Proof | null = owner.read(key),
    withdrawn: { proof: Proof; current: string } | null = owner.read(undoKey);
  let dialog: HTMLDialogElement,
    busy = false,
    message = "";
  $: record = proof || withdrawn?.proof;
  $: action = proof
    ? proof.previous
      ? "Restore previous lyrics"
      : "Archive uploaded lyrics"
    : "Restore archived upload";
  async function change() {
    if (!record || busy) return;
    busy = true;
    message = "";
    try {
      const result = await invoke<Receipt>("bridge_undo", {
        path: record.path,
        target: record.target,
        version: proof?.version ?? withdrawn?.current,
        restore: proof ? (proof.previous ?? null) : record.version,
      });
      if (proof) {
        withdrawn = { proof, current: result.version };
        proof = null;
        message =
          result.version === "missing"
            ? "Upload archived. Other lyric sources may still appear in Navidrome."
            : "Previous server lyrics restored.";
      } else {
        proof = record;
        withdrawn = null;
        message =
          "Uploaded file restored. Oto will keep it hidden until you undo rejection.";
      }
      owner.save({
        [key]: JSON.stringify(proof),
        [undoKey]: JSON.stringify(withdrawn),
      });
      dialog.close();
    } catch (e) {
      message = String(e);
    } finally {
      busy = false;
    }
  }
</script>

{#if record}
  <button
    onclick={() => {
      message = "";
      dialog.showModal();
    }}
  >
    {proof ? "Undo server upload…" : "Restore archived upload…"}
  </button>
  <dialog
    bind:this={dialog}
    aria-label="Server lyrics"
    oncancel={(e) => {
      if (busy) e.preventDefault();
    }}
  >
    <h2>{action}</h2>
    <p>Audio file</p>
    <strong>{record.path}</strong>
    <p>
      {proof
        ? proof.previous
          ? "This will back up the uploaded lyrics and restore the previous LRC file."
          : "This will back up the uploaded LRC and remove it from the music folder. The audio file stays in place."
        : "This will restore the archived LRC to the music folder."}
    </p>
    <p>If the file has changed since Oto saved it, the bridge will stop.</p>
    <div role="status">{message}</div>
    <div class="buttons">
      <button disabled={busy} onclick={() => dialog.close()}>
        Cancel
      </button><button class="gold" disabled={busy} onclick={change}>
        {busy ? "Updating…" : action}
      </button>
    </div>
  </dialog>
  {#if message}<small role="status">{message}</small>{/if}
{:else}
  <small>
    No verified Oto upload is linked to this track. Server files stay unchanged.
  </small>
{/if}

<style>
  dialog {
    background: #291c29;
    color: #fff0de;
    max-width: min(440px, 80vw);
    padding: 22px;
    border: 1px solid #98616b;
    border-radius: 14px;
    text-align: left;
    overflow-wrap: anywhere;
  }
  dialog::backdrop {
    background: #130b17bf;
  }
  p,
  small {
    font-size: 14px;
    color: #dfc4cb;
  }
  strong,
  [role="status"] {
    color: var(--gold);
  }
  .buttons {
    margin-top: 16px;
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    flex-wrap: wrap;
  }
  small {
    display: block;
    max-width: 330px;
    margin: 8px auto;
    line-height: 1.4;
  }
</style>
