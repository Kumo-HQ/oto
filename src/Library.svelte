<script lang="ts">
  import { newestFirst, type QueueSource } from "./librarySync";
  import Icon from "./Icon.svelte";
  import DiscFace from "./DiscFace.svelte";
  import Artwork from "./Artwork.svelte";
  import { artwork } from "./artwork";
  export let covers: Map<string, string[]>;
  import Pager from "./Pager.svelte";
  export let pixel: boolean;
  let page = 1;
  import { fade } from "svelte/transition";
  import type { Track, Mode } from "./music";
  import { groupsFor, matchSongs, type View, type Group } from "./library";
  export let library: Track[];
  export let tags: Record<string, string[]>;
  export let media: string;
  export let query: string;
  export let choose: (
    list: Track[],
    index: number,
    random?: boolean,
    context?: View,
    mode?: Mode,
    source?: QueueSource,
  ) => void;
  export let selectedMode: Mode;
  type Tab = View | "Recently Added";
  let view: Tab = "Songs",
    selected: Group | null = null,
    previous = "",
    previousPage = 1,
    previousScroll = 0;
  const views: Tab[] = ["Songs", "Artists", "Albums", "Recently Added"];
  let root: HTMLDivElement;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  $: context = view === "Recently Added" ? "Songs" : view;
  $: groups = groupsFor(library, context);
  $: pool = view === "Recently Added" ? newestFirst(library) : library;
  $: selection = selected
    ? (groups.find((g) => g.id === selected?.id)?.tracks ?? [])
    : pool;
  $: source = {
    query: query.trim(),
    group: selected?.id,
    recent: view === "Recently Added",
  };
  $: matches = groups.filter((g) =>
    query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((term) => (g.name + " " + g.artist).toLowerCase().includes(term)),
  );
  $: showSongs = selected !== null || context === "Songs";
  $: songs = showSongs ? matchSongs(selection, query, tags) : [];

  $: pageSize = showSongs ? 50 : 24;
  $: count = showSongs ? songs.length : matches.length;
  $: pages = Math.max(1, Math.ceil(count / pageSize));
  $: currentPage = Math.min(page, pages);
  $: start = (currentPage - 1) * pageSize;
  function jump(target: number) {
    page = Math.min(pages, Math.max(1, target));
    top();
  }
  function top(y = 0) {
    requestAnimationFrame(() => {
      const section = root?.closest("section");
      if (section) section.scrollTop = y;
    });
  }
  export function reset(next: Tab = "Songs", search = "") {
    view = next;
    selected = null;
    query = search;
    page = 1;
    top();
  }
  function open(group: Group) {
    previous = query;
    previousPage = page;
    previousScroll = root.closest("section")?.scrollTop || 0;
    selected = group;
    query = "";
    page = 1;
    top();
  }
  function back() {
    selected = null;
    query = previous;
    page = previousPage;
    top(previousScroll);
  }
  function clock(n: number) {
    return (
      Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0")
    );
  }
</script>

<div bind:this={root}>
  <nav aria-label="Browse library">
    {#each views as v}
      <button
        class:active={view === v}
        aria-pressed={view === v}
        onclick={() => reset(v)}
      >
        {v}
      </button>
    {/each}
  </nav>
  {#if selected}
    <div class="detail">
      <button onclick={back}>‹ {view}</button>
      <h2>{selected.name}</h2>
      {#if selected.artist}<span>{selected.artist}</span>{/if}
    </div>
  {/if}
  <div class="row tools">
    <input
      aria-label="Search"
      placeholder={selected
        ? "Search within selection"
        : context === "Songs"
          ? "Search songs, artists, albums or tags"
          : view === "Artists"
            ? "Search artists"
            : "Search albums or album artists"}
      bind:value={query}
      oninput={() => {
        page = 1;
      }}
    />
    {#if showSongs}
      {#if selected}<button
          disabled={!songs.length}
          onclick={() => choose(songs, 0, false, context, selectedMode, source)}
        >
          Play
        </button>{/if}
      <button
        class="gold"
        disabled={!songs.length}
        title={"Shuffle · " + selectedMode}
        onclick={() => choose(songs, 0, true, context, selectedMode, source)}
      >
        <Icon name="shuffle" size={18} />{selected ? "Shuffle" : "Shuffle all"}
      </button>
    {/if}
  </div>
  {#key selected?.id || view}
    <div in:fade={{ duration: reduced.matches ? 0 : 165 }}>
      {#if showSongs}
        <div class="track labels">
          <span>Song</span><span>Artist</span><span>Album</span><span>
            Time
          </span>
        </div>
        {#each songs.slice(start, start + pageSize) as s, i (s.id)}
          <button
            class="track"
            onclick={() =>
              choose(songs, start + i, false, context, selectedMode, source)}
          >
            <strong>
              <Artwork
                kind="thumbnail"
                {pixel}
                sources={artwork(media, s, covers, true)}
              /><b>{s.title}</b>
            </strong><span>{s.artist}</span><span>
              {s.album || "—"}
            </span>{clock(s.duration || 0)}
          </button>
        {:else}<p>No matching tracks.</p>{/each}
      {:else}
        <div class="cards" class:artists={view === "Artists"}>
          {#each matches.slice(start, start + pageSize) as group (group.id)}
            {@const sources = artwork(
              media,
              group.tracks.find((t) => t.cover) || group.tracks[0],
              covers,
            )}
            <button class="card" title={group.name} onclick={() => open(group)}>
              <div class="portrait">
                {#if view === "Albums"}
                  <div class="disc-tray" aria-hidden="true">
                    <DiscFace><div class="foil"></div></DiscFace>
                  </div>
                  <div class="jewel">
                    <Artwork {pixel} kind="card" {sources} />
                  </div>
                {:else}
                  <Artwork {pixel} kind="card" {sources} />
                {/if}
              </div>
              <strong>{group.name}</strong>
              <span>
                {group.artist ? group.artist + " · " : ""}{group.tracks.length}
                {group.tracks.length === 1 ? "song" : "songs"}
              </span>
            </button>
          {:else}<p>No matching {view.toLowerCase()}.</p>{/each}
        </div>
      {/if}
      <Pager
        label={showSongs ? "Song pages" : view + " pages"}
        {count}
        page={currentPage}
        size={pageSize}
        change={jump}
      />
    </div>
  {/key}
</div>

<style>
  nav {
    flex-wrap: wrap;
  }
  nav,
  .detail {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
  }
  .detail button {
    color: var(--gold);
    padding-left: 0;
    white-space: nowrap;
  }
  .detail span {
    color: #c7a6b2;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tools {
    margin-bottom: 12px;
  }
  .tools input {
    min-width: 0;
  }
  .labels {
    font-size: 13px;
    color: #c7a6b2;
    padding-block: 8px;
    gap: 14px;
    align-items: center;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 16px;
  }
  .card {
    display: block;
    min-width: 0;
    padding: 10px;
    background: #180e1644;
    border-color: var(--line);
  }
  .card .portrait {
    display: block;
    width: 100%;
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: 6px;
    margin-bottom: 12px;
  }
  .cards .card {
    text-align: center;
  }

  .card:is(:hover, :focus-visible) {
    border-color: #ffbd635c;
    background: #ffb2600d;
  }
  .cards:not(.artists) .portrait {
    position: relative;
    aspect-ratio: 1.18;
    isolation: isolate;
  }
  .jewel,
  .disc-tray {
    position: absolute;
    aspect-ratio: 1;
    transition: transform 480ms cubic-bezier(0.18, 0.75, 0.2, 1);
  }
  .jewel {
    width: 81%;
    top: 2%;
    left: 7%;
    background: #181521;
    padding: 3% 2% 3% 8%;
    border-radius: 4px;
    box-shadow:
      inset 0 0 0 1px #fff7ea82,
      inset 0 0 0 3px #ab9daa44,
      0 5px 10px #10081788;
  }
  .jewel :global(img.card) {
    width: 100%;
    height: 100%;
    border-radius: 1px;
  }
  .jewel::before,
  .jewel::after {
    content: "";
    position: absolute;
    pointer-events: none;
  }
  .jewel::before {
    left: 1%;
    top: 2%;
    bottom: 2%;
    width: 7%;
    border-right: 1px solid #fff3df66;
    background: repeating-linear-gradient(
      90deg,
      #453e49 0 1px,
      #1b1920 1px 3px
    );
  }
  .jewel::after {
    inset: 0;
    border-radius: 4px;
    background: linear-gradient(
      120deg,
      #fff2 0%,
      transparent 22% 32%,
      #fff1 33% 38%,
      transparent 39% 75%,
      #fff2
    );
    border-block: 2px solid #ffffff35;
  }
  .disc-tray {
    width: 74%;
    left: 20%;
    top: 6%;
    transform: rotate(-12deg);
  }
  .foil {
    aspect-ratio: 1;
    border-radius: 50%;
    mask-image: radial-gradient(
      circle closest-side,
      transparent 8%,
      black 8.5%
    );
    background:
      radial-gradient(
        circle closest-side,
        transparent 18%,
        #493549 19% 31%,
        #f8cd95 32% 33%,
        transparent 34% 90%,
        #ffffff5c 91%,
        transparent 92%
      ),
      repeating-radial-gradient(circle, #fff1 0 1px, transparent 1px 3px),
      conic-gradient(
        #645770,
        #98d4e4,
        #ffdfae,
        #94738f,
        #6e5877,
        #fcd8db,
        #b1dcd9,
        #81718d,
        #645770
      );
  }
  .card:is(:hover, :focus-visible) .disc-tray {
    transform: translateX(13%) rotate(42deg);
  }
  .card:is(:hover, :focus-visible) .jewel {
    transform: translateX(-12%) scale(0.91) perspective(480px) rotateY(-29deg);
    transform-origin: left center;
  }
  .artists .portrait {
    overflow: hidden;
    transition: box-shadow 290ms;
  }
  .artists .portrait :global(img) {
    transition: transform 480ms ease;
  }
  .artists .card:is(:hover, :focus-visible) .portrait {
    box-shadow:
      0 0 0 2px #ffc283a8,
      0 4px 21px #ff934a35;
  }
  .artists .card:is(:hover, :focus-visible) .portrait :global(img) {
    transform: scale(1.08);
  }
  @media (prefers-reduced-motion: reduce) {
    .card:is(:hover, :focus-visible) .jewel,
    .artists .card:is(:hover, :focus-visible) .portrait :global(img) {
      transform: none;
    }
    .card:is(:hover, :focus-visible) .disc-tray {
      transform: rotate(-12deg);
    }
  }
  .artists .portrait {
    border-radius: 50%;
    width: 86%;
    margin-inline: auto;
  }
  .card strong,
  .card span {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .card span {
    color: #c7a6b2;
    font-size: 13px;
    font-weight: 400;
    margin-top: 4px;
  }

  button.track {
    padding-block: 7px;
  }
  .track strong {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .track b {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .labels span:first-child {
    padding-left: 50px;
  }
  .tools button.gold {
    gap: 9px;
  }
</style>
