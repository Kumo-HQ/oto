<script lang="ts">
  import { onMount } from "svelte";
  import type { Profile } from "./profile";
  import type { Track } from "./music";
  import { totals, elapsed, type EventRow } from "./insights";
  import ListeningCharts from "./ListeningCharts.svelte";
  import Icon from "./Icon.svelte";
  export let profile: Profile,
    library: Track[],
    emotions: Record<string, string[]>,
    play: (tracks: Track[]) => void;
  let rows: EventRow[] = [],
    days = 30,
    now = Date.now(),
    loading = false,
    notice = "";
  async function refresh() {
    loading = true;
    notice = "";
    try {
      const data = await profile.history();
      if (!data)
        notice =
          "Listening history is available in the Windows app when local storage is connected.";
      rows = data || [];
      now = Date.now();
    } catch {
      notice = "Could not read this profile’s listening history.";
    } finally {
      loading = false;
    }
  }
  onMount(() => {
    void refresh();
  });
  $: info = totals(rows, library, days, now, emotions);
  $: peak = Math.max(1, ...info.calendar.map((d) => d.ms));
  $: coverage = library.length
    ? Math.round((info.unique * 100) / library.length)
    : 0;
</script>

<div class="preferences insights">
  <div>
    <h2>
      <Icon name="Insights" size={20} />Listening time<button
        aria-label="Refresh statistics"
        disabled={loading}
        onclick={refresh}
      >
        <Icon name="repeat" size={17} />Refresh
      </button>
    </h2>
    <div class="row tabs">
      {#each [7, 30, 365, 0] as period}
        <button
          class:active={days === period}
          aria-pressed={days === period}
          onclick={() => (days = period)}
        >
          {period ? period + " days" : "All time"}
        </button>{/each}
    </div>
    {#if notice}<p class="hint">
        {notice}
      </p>{:else if !rows.length && !loading}<p class="hint">
        Play a song to start recording listening time on this PC.
      </p>{/if}
    <div class="metrics">
      {#each [[elapsed(info.duration), "Listened"], [info.plays, "Plays"], [info.unique, "Library songs"], [info.active, "Active days"]] as metric}<div>
          <strong>{metric[0]}</strong><small>{metric[1]}</small>
        </div>{/each}
    </div>
    {#if info.duration}<ListeningCharts {info} />{:else if rows.length}<p
        class="hint"
      >
        No listening time in this period. Try a longer range.
      </p>{/if}
    <p class="hint">
      History comes from Oto on this PC for the current profile. Plays in other
      Navidrome clients are excluded.
    </p>
    <p class="hint">
      Plays count after 30 seconds or half a song, whichever comes first.
      Listening time includes shorter visits.
    </p>
  </div>
  <div>
    <h2><Icon name="Library" size={20} />Library coverage · {coverage}%</h2>
    <div class="meter"><i style:width={coverage + "%"}></i></div>
    <p class="hint">
      {info.unique} of {library.length} songs played in this period. Explore your
      full history below.
    </p>
    <div class="activity" class:year={!days || days === 365}>
      {#each info.calendar as d}<span
          title={d.key + " · " + elapsed(d.ms)}
          style:opacity={d.ms ? 0.3 + (0.7 * d.ms) / peak : 1}
          class:lit={d.ms > 0}
        ></span>{/each}
    </div>
    <div class="scale">
      <small>{info.calendar[0].key}</small><small>
        {days ? "Daily activity" : "Last 365 days"}
      </small><small>Today</small>
    </div>
    <div class="actions">
      {#each [[info.unheard, "Never played"], [info.forgotten, "Last played over 90 days ago"]] as item}
        <button
          disabled={!!notice || loading || !item[0].length}
          onclick={() => play(item[0] as Track[])}
        >
          <Icon name="shuffle" size={16} />{item[1]} · {item[0].length}
        </button>{/each}
    </div>
  </div>
  {#snippet ranking(name: string, icon: string, values: [string, number][])}
    <div>
      <h2><Icon name={icon} size={20} />{name}</h2>
      {#each values as [title, ms]}<div class="rank">
          <span {title}>{title}</span><small>{elapsed(ms)}</small>
          <div class="meter">
            <i style:width={(100 * ms) / values[0][1] + "%"}></i>
          </div>
        </div>
      {:else}<p class="hint">
          No matching listening history in this period.
        </p>{/each}
    </div>
  {/snippet}
  {@render ranking("Top artists", "Library", info.artists)}
  {@render ranking("Top albums", "artwork", info.albums)}
  {@render ranking("Top songs", "Now Playing", info.songs)}
  {@render ranking("Primary emotions", "atmosphere", info.moods)}
</div>

<style>
  .insights {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-content: start;
    container-type: inline-size;
  }
  .insights > div:nth-child(-n + 2) {
    grid-column: 1/-1;
  }
  .insights h2 button {
    margin-left: auto;
    font-size: 14px;
    padding: 5px;
  }
  .insights .tabs button {
    flex: 1;
    font-size: 14px;
    white-space: nowrap;
  }
  .metrics {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
    margin: 18px 0;
  }
  .metrics strong {
    display: block;
    color: var(--gold);
    font-size: clamp(18px, 3.3cqw, 27px);
  }
  small {
    color: #dec3cc;
  }
  .activity {
    display: flex;
    gap: 4px;
    height: 26px;
  }
  .activity span {
    flex: 1;
    border-radius: 3px;
    background: #ffffff14;
  }
  .activity .lit,
  .meter i {
    background: linear-gradient(100deg, #ee9056, #ffcf7b);
  }
  .activity.year {
    display: grid;
    grid-template-columns: repeat(53, 1fr);
    grid-template-rows: repeat(7, 1fr);
    grid-auto-flow: column;
    height: 95px;
    gap: 2px;
  }
  .scale,
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px;
    margin-top: 9px;
  }
  .actions {
    justify-content: start;
  }
  .actions button {
    font-size: 14px;
    border-color: #aa708357;
    gap: 8px;
  }
  .actions button:disabled {
    opacity: 0.55;
  }
  .meter {
    height: 6px;
    background: #ffffff14;
    border-radius: 6px;
    overflow: hidden;
  }
  .meter i {
    display: block;
    height: 100%;
  }
  .rank {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 6px 10px;
    font-size: 15px;
    margin-top: 14px;
  }
  .rank span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rank .meter {
    grid-column: 1/-1;
    height: 3px;
  }
  @container (max-width:560px) {
    .insights > div {
      grid-column: 1/-1;
    }
    .metrics {
      grid-template-columns: 1fr 1fr;
    }
    .insights .tabs button {
      padding: 6px 2px;
    }
  }
</style>
