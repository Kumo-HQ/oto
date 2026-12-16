<script lang="ts">
  import { permissionCheck } from "./emotions";
  import { onMount, tick, onDestroy } from "svelte";
  import {
    emotionPreview,
    publishEmotions,
    sameTags,
    type Receipt,
  } from "./emotionSync";
  export let verification: string, check: () => void, detail: string;
  $: dirty =
    !!text.trim() || !sameTags(info.tags, moodInfo(mood, song.moods).tags);
  $: busy = verification === "Syncing..." || verification === "Checking...";

  export let canSync = false;
  import type { Track } from "./music";
  import { effects } from "./effects/catalog";
  import { moodInfo, type Mood } from "./emotions";
  export let song: Track,
    mood: Mood,
    personal: string[],
    close: () => void,
    save: (m: Mood, t: string[], published?: boolean) => void,
    analyze: () => void,
    running: boolean,
    status: string,
    available: boolean;
  let dialog: HTMLDialogElement,
    added = [...(mood.added || [])],
    removed = [...(mood.removed || [])],
    custom = [...personal],
    text = "",
    personalText = "";
  onMount(() => {
    dialog.showModal();
    if (canSync && !busy && verification !== "Sync failed") check();
  });
  $: info = moodInfo({ ...mood, added, removed }, song.moods);
  $: choices = [
    ...new Set([
      ...removed,
      ...Object.keys(effects),
      ...Object.keys(mood.analysis?.scores || {}).sort(
        (a, b) =>
          (mood.analysis?.scores[b] || 0) - (mood.analysis?.scores[a] || 0),
      ),
    ]),
  ].filter((k) => !info.tags.includes(k));
  function add(value: string) {
    const name = value.toLowerCase().trim().replace(/\s+/g, "-");
    if (!name) return;
    added = [name, ...added.filter((x) => x !== name)];
    removed = removed.filter((x) => x !== name);
    text = "";
  }
  function addPersonal() {
    custom = [
      ...new Set([
        ...custom,
        ...personalText
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      ]),
    ];
    personalText = "";
  }
  function submit() {
    if (text.trim()) add(text);
    addPersonal();
    save({ ...mood, added, removed }, custom);
  }

  let diagnosticPath = "";
  let syncing = false,
    writing = false,
    note = "",
    alive = true;
  let preview: {
    path: string;
    target: string;
    current: Receipt;
    tags: string[];
  } | null = null;
  onDestroy(() => {
    alive = false;
  });
  async function prepare() {
    if (text.trim()) add(text);
    addPersonal();
    diagnosticPath = "";
    syncing = true;
    note = "";
    try {
      await tick();
      const tags = [...info.tags];
      preview = await emotionPreview(song.id, tags);
    } catch (e) {
      note = String(e);
    } finally {
      syncing = false;
    }
  }
  async function publish() {
    if (!preview || writing) return;
    const { path } = preview;
    writing = true;
    note = "";
    try {
      await publishEmotions(preview);
      if (!alive) return;
      preview = null;
      save({ ...mood, added, removed }, custom, true);
    } catch (e) {
      note = String(e);
      if (note.startsWith("MP3 permissions conflict")) diagnosticPath = path;
      preview = null;
    } finally {
      writing = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="tag-title"
  onclose={close}
  oncancel={(e) => {
    if (writing) e.preventDefault();
  }}
>
  <header>
    <h2 id="tag-title">Manage tags</h2>
    {#if canSync}<button
        class="verify"
        class:confirmed={!dirty && verification === "Verified in Navidrome"}
        disabled={dirty || busy || writing}
        onclick={check}
        title="Check emotions in Navidrome again"
        aria-live="polite"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <path d="M2 8l4 4 8-8" />
        </svg>{dirty ? "Unsaved changes" : verification}
      </button>{/if}
  </header>
  {#if detail && !dirty}<small role="status">{detail}</small>{/if}
  {#if preview}
    <div class="contents">
      <p>{preview.path}</p>
      <h3>Current Oto emotions</h3>
      <p>{preview.current.emotions.join(" · ") || "None"}</p>
      <h3>After sync</h3>
      <p>{preview.tags.join(" · ") || "Remove all Oto emotions"}</p>
      <small>
        The bridge backs up this MP3 before replacing its Oto emotions. Personal
        tags stay local. Navidrome shows changes after scanning.
      </small>
    </div>
    <footer>
      <button disabled={writing} onclick={() => (preview = null)}>
        Back
      </button><button disabled={writing} class="gold" onclick={publish}>
        {writing ? "Syncing…" : "Save and sync"}
      </button>
    </footer>
  {:else}
    <div class="contents" inert={syncing}>
      <p>{song.title} · {song.artist}</p>
      {#if song.genre || song.moods?.length}<small>
          Navidrome · {[song.genre, ...(song.moods || [])]
            .filter(Boolean)
            .join(" · ")}
        </small>{/if}
      <div class="heading">
        <strong>Emotions</strong><button
          disabled={!available || running}
          onclick={analyze}
        >
          {running
            ? "Analyzing…"
            : mood.analysis
              ? "Re-analyze"
              : "Analyze now"}
        </button>
      </div>
      {#if status}<small role="status">{status}</small>{/if}
      {#if mood.analysis}<div class="meters">
          {#each [["Energy", mood.analysis.energy], ["Positivity", mood.analysis.valence]] as pair}<label>
              {pair[0]} <b>{Number(pair[1]).toFixed(1)} / 9</b><meter
                min="1"
                max="9"
                value={Number(pair[1])}
              ></meter>
            </label>{/each}
        </div>{/if}
      <div class="chips">
        {#each info.tags as tag}<button
            class="on"
            aria-label={"Remove " + tag}
            onclick={() => {
              added = added.filter((x) => x !== tag);
              removed = [...removed, tag];
            }}
          >
            {tag} ×
          </button>{:else}<small>No emotions yet</small>{/each}
      </div>
      <form
        onsubmit={(e) => {
          e.preventDefault();
          add(text);
        }}
      >
        <input
          aria-label="New emotion"
          placeholder="Add an emotion"
          maxlength="48"
          bind:value={text}
        /><button>Add</button>
      </form>
      <div class="chips options">
        {#each choices as name}<button
            title={effects[name] || "Add emotion"}
            onclick={() => add(name)}
          >
            + {name}
          </button>{/each}
      </div>
      <small>
        {info.effect === "none"
          ? "No matching effect"
          : "Atmosphere · " + info.effect} · Added emotions take priority.
      </small>
      <h3>Personal tags</h3>
      <div class="chips">
        {#each custom as tag}<button
            aria-label={"Remove personal tag " + tag}
            onclick={() => (custom = custom.filter((x) => x !== tag))}
          >
            {tag} ×
          </button>{/each}
      </div>
      <form
        onsubmit={(e) => {
          e.preventDefault();
          addPersonal();
        }}
      >
        <input
          aria-label="New personal tag"
          placeholder="Anime, Driving"
          maxlength="160"
          bind:value={personalText}
        /><button>Add</button>
      </form>
    </div>
    {#if note}<small role="status">{note}</small>{/if}
    {#if diagnosticPath}
      <details>
        <summary>Check this file on the Docker host</summary>
        <small>
          Run in the bridge Compose folder using a POSIX shell. This only reads
          file information.
        </small>
        <pre>{permissionCheck(diagnosticPath)}</pre>
      </details>
    {/if}
    <footer>
      {#if canSync}<button
          disabled={running || syncing || verification === "Syncing..."}
          onclick={prepare}
        >
          {syncing ? "Checking…" : "Sync emotions"}
        </button>{/if}<button onclick={close}> Cancel </button><button
        class="gold"
        disabled={syncing}
        onclick={submit}
      >
        Save tags
      </button>
    </footer>
  {/if}
</dialog>

<style>
  details {
    overflow: auto;
    max-height: 30vh;
    margin-top: 8px;
    flex-shrink: 0;
  }
  summary {
    color: var(--gold);
    cursor: pointer;
  }
  pre {
    user-select: text;
    white-space: pre-wrap;
    font-size: 13px;
    background: #180f19;
    padding: 10px;
  }
  dialog {
    color: #fff0df;
    background: #291c29;
    border: 1px solid #925964;
    border-radius: 14px;
    width: min(540px, 90vw);
    max-height: 86vh;
    padding: 22px;
    overflow-wrap: anywhere;
    font-size: 15px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  button.verify {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    padding: 6px 10px;
    color: #f5c286;
  }
  button.confirmed {
    color: #93efbf;
    background: #18362e;
    border-color: #39785c;
  }
  header h2 {
    flex: none;
    line-height: 1.3;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .contents {
    overflow: auto;
    min-height: 0;
    scrollbar-width: thin;
    padding-right: 6px;
  }
  footer {
    flex-shrink: 0;
    border-top: 1px solid var(--line);
    padding: 12px 0 0;
    background: none;
  }
  dialog::backdrop {
    background: #110914bb;
  }
  h2,
  h3,
  p {
    margin: 0 0 6px;
  }
  h3,
  .heading {
    font-size: 16px;
    border-top: 1px solid var(--line);
    margin-top: 16px;
    padding-top: 14px;
  }
  small,
  p {
    color: #d4b8c4;
  }
  form,
  .chips,
  footer,
  .heading,
  .meters {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
  }
  .heading {
    justify-content: space-between;
  }
  .chips {
    flex-wrap: wrap;
    margin-top: 9px;
  }
  .options {
    max-height: 88px;
    overflow: auto;
  }
  button {
    font-size: 14px;
    padding: 6px 10px;
    overflow-wrap: anywhere;
  }
  .on {
    background: #583431;
    color: var(--gold);
    border: 1px solid #986247;
  }
  form input {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 9px;
  }
  footer {
    margin: 10px 0 0;
    justify-content: flex-end;
  }
  footer button:first-child:nth-last-child(3) {
    margin-right: auto;
    color: var(--gold);
  }
  .meters label {
    flex: 1;
    font-size: 13px;
  }
  .meters b {
    float: right;
    color: var(--gold);
  }
  meter {
    display: block;
    width: 100%;
    height: 14px;
  }
  meter::-webkit-meter-optimum-value {
    background: var(--gold);
  }
</style>
