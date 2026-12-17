<script lang="ts">
  import type { Track } from "./music";
  import { matchSongs } from "./library";
  import {
    cleanTags,
    renameTag,
    updateTags,
    keyOf,
    type Tags,
    type Aliases,
  } from "./personalTags";
  import Pager from "./Pager.svelte";
  import Icon from "./Icon.svelte";
  export let library: Track[],
    tags: Tags,
    aliases: Aliases,
    save: (tags: Tags, aliases: Aliases) => void;
  let query = "",
    filter = "",
    target = "",
    rename = "",
    selected: string[] = [],
    page = 1,
    untagged = false,
    confirming = "",
    message = "";
  let pendingAction = "";
  let undo: { tags: Tags; aliases: Aliases } | undefined;
  $: groups = Array.from(
    new Map(
      Object.values(tags)
        .flat()
        .map((n) => [keyOf(n), n]),
    ).values(),
  ).sort((a, b) => a.localeCompare(b));
  $: counts = count(tags);
  function count(all: Tags) {
    const totals = new Map<string, number>();
    for (const names of Object.values(all))
      for (const key of new Set(names.map(keyOf)))
        totals.set(key, (totals.get(key) || 0) + 1);
    return totals;
  }
  $: found = matchSongs(library, query, tags).filter((t) =>
    untagged
      ? !tags[t.id]?.length
      : !filter || tags[t.id]?.some((n) => keyOf(n) === keyOf(filter)),
  );
  $: page = Math.max(1, Math.min(page, Math.ceil(found.length / 10)));
  $: picked = new Set(selected);
  $: all = found.length > 0 && found.every((t) => picked.has(t.id));
  $: destination = cleanTags([target], aliases)[0] || "";
  function clear() {
    confirming = "";
    message = "";
    selected = [];
    page = 1;
  }
  function selectTag(name: string) {
    clear();
    filter = name;
    untagged = false;
    rename = name;
    target = name;
  }
  function change(action: string) {
    const label =
      action === "rename"
        ? "Rename " +
          filter +
          " to " +
          rename.trim() +
          " on " +
          counts.get(keyOf(filter)) +
          " tracks in this profile"
        : (action === "remove"
            ? "Remove " + destination + " from "
            : "Add " + destination + " to ") +
          selected.length +
          " selected tracks";
    if (confirming !== label) {
      pendingAction = action;
      confirming = label;
      return;
    }
    undo = { tags, aliases };
    if (action === "rename") {
      const next = renameTag(tags, aliases, filter, rename.trim());
      save(next.tags, next.aliases);
      selectTag(rename.trim());
    } else {
      save(
        updateTags(tags, aliases, selected, target, action === "remove"),
        aliases,
      );
      clear();
    }
    message = "Saved on this PC.";
  }
  function reverse() {
    if (!undo) return;
    save(undo.tags, undo.aliases);
    undo = undefined;
    selectTag("");
    message = "Last change undone.";
  }
</script>

{#snippet review()}{#if confirming}<div class="review" role="status">
      {confirming}?<button class="gold" onclick={() => change(pendingAction)}>
        Confirm
      </button><button onclick={() => (confirming = "")}>Cancel</button>
    </div>{:else if message}<p role="status" class="hint">{message}</p>{/if}
{/snippet}
<div class="preferences manager">
  <div>
    <h2>
      <Icon name="Tag Manager" size={20} />Personal tags
      {#if undo}<button onclick={reverse}>Undo</button>{/if}
    </h2>
    <p class="hint">
      Organize this profile’s songs. Personal tags stay local. Use Manage tags
      in Now Playing for emotion effects.
    </p>
    <div class="chips">
      <button class:active={!filter && !untagged} onclick={() => selectTag("")}>
        All songs
      </button>
      <button
        class:active={untagged}
        onclick={() => {
          selectTag("");
          untagged = true;
        }}
      >
        Untagged
      </button>
      {#each groups as name}<button
          class:active={filter === name}
          onclick={() => selectTag(name)}
        >
          {name}<small>{counts.get(keyOf(name))}</small>
        </button>{/each}
    </div>
    {#if filter}
      <div class="tools">
        <label>
          Rename or merge “{filter}”<input
            bind:value={rename}
            oninput={() => (confirming = "")}
            placeholder="Correct spelling"
          />
        </label>
        <button
          class="gold"
          disabled={!rename.trim() ||
            rename.trim() === filter ||
            rename.includes(",")}
          onclick={() => change("rename")}
        >
          {counts.has(keyOf(rename)) && keyOf(rename) !== keyOf(filter)
            ? "Merge tags"
            : "Rename"}
        </button>
      </div>
      <p class="hint">
        Applies across the profile, including songs outside the search. The old
        spelling becomes an alias.
      </p>
    {/if}
    {#if pendingAction === "rename"}{@render review()}{/if}
    {#if Object.keys(aliases).length}
      <details>
        <summary>Saved aliases · {Object.keys(aliases).length}</summary>
        {#each Object.entries(aliases) as [from, to]}
          <div class="alias">
            {from} → {to}<button
              onclick={() => {
                undo = { tags, aliases };
                const next = { ...aliases };
                delete next[from];
                save(tags, next);
                clear();
              }}
            >
              Forget alias
            </button>
          </div>
        {/each}
      </details>{/if}
  </div>
  <div>
    <h2><Icon name="Library" size={20} />{found.length} matching songs</h2>
    <input
      type="search"
      aria-label="Search tracks"
      placeholder="Find a song, album, artist or tag"
      bind:value={query}
      oninput={clear}
    />
    <div class="tools">
      <label>
        Tag for selected songs<input
          bind:value={target}
          oninput={() => (confirming = "")}
          placeholder="e.g. Cantonese"
          list="known-tags"
        />
      </label>
      <datalist id="known-tags">
        {#each groups as name}<option value={name}></option>{/each}
      </datalist>
      <button
        class="gold"
        disabled={!selected.length || !destination || target.includes(",")}
        onclick={() => change("add")}
      >
        Add
      </button>
      <button
        disabled={!selected.length || !destination || target.includes(",")}
        onclick={() => change("remove")}
      >
        Remove
      </button>
    </div>
    {#if pendingAction !== "rename"}{@render review()}{/if}
    <label class="check">
      <input
        type="checkbox"
        disabled={!found.length}
        checked={all}
        onchange={() => {
          selected = all ? [] : found.map((t) => t.id);
          confirming = "";
        }}
      />Select all matches · {selected.length} selected
    </label>
    {#each found.slice((page - 1) * 10, page * 10) as song (song.id)}
      <label class="trackRow">
        <input
          type="checkbox"
          checked={picked.has(song.id)}
          onchange={() => {
            selected = picked.has(song.id)
              ? selected.filter((id) => id !== song.id)
              : [...selected, song.id];
            confirming = "";
          }}
        /><span>
          <strong>{song.title}</strong><small>
            {song.artist} · {song.album || "Single"}
          </small>
        </span><span>{(tags[song.id] || []).join(" · ") || "—"}</span>
      </label>
    {:else}<p>No matching songs.</p>{/each}
    <Pager
      compact
      {page}
      size={10}
      count={found.length}
      label="Track pages"
      change={(n) => (page = n)}
    />
  </div>
</div>

<style>
  .manager {
    font-size: 14px;
  }
  .manager button {
    padding: 8px 11px;
    border-color: #aa708357;
    gap: 8px;
  }
  .manager button:disabled {
    opacity: 0.5;
  }
  h2 button,
  .alias button {
    margin-left: auto;
    font-size: 14px;
  }
  .chips,
  .tools,
  .review,
  .alias,
  .check {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    margin: 12px 0;
  }
  .chips {
    max-height: 160px;
    overflow: auto;
  }
  .chips button {
    overflow-wrap: anywhere;
  }
  .tools {
    align-items: end;
  }
  .tools label {
    min-width: 160px;
    margin: 0;
  }
  .tools input {
    margin-bottom: 0;
  }
  small,
  summary {
    color: #ddbac9;
  }
  summary {
    cursor: pointer;
  }
  .review {
    padding: 10px;
    background: #4a2c37;
    border-radius: 10px;
    overflow-wrap: anywhere;
  }
  input[type="checkbox"] {
    accent-color: var(--gold);
    width: 16px;
    height: 16px;
  }
  .trackRow {
    cursor: pointer;
    display: grid;
    grid-template-columns: 24px 2fr 1fr;
    align-items: center;
    gap: 10px;
    border-top: 1px solid var(--line);
    padding: 10px 0;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .trackRow:hover {
    background: #ffffff08;
  }
  .trackRow small {
    display: block;
    margin-top: 3px;
  }
  .trackRow span:last-child {
    color: var(--gold);
    text-align: right;
  }
</style>
