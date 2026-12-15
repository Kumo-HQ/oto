<script lang="ts">
  import Icon from "./Icon.svelte";
  export let page: number;
  export let size: number;
  export let count: number;
  export let label: string;
  export let change: (p: number) => void;
  export let compact = false;
  export let tiny = false;
  $: pages = Math.ceil(count / size);
  $: current = Math.max(1, Math.min(page, pages));
  $: width = compact ? 3 : 5;
  $: numbers = Array.from(
    { length: Math.min(width, pages) },
    (_, i) =>
      Math.max(
        1,
        Math.min(current - Math.floor(width / 2), pages - width + 1),
      ) + i,
  );
</script>

{#if pages > 1}
  <nav class="pager" class:compact class:tiny aria-label={label}>
    {#if !compact}<span aria-live="polite">
        {(current - 1) * size + 1}–{Math.min(current * size, count)} of {count}
      </span>{/if}
    <button
      aria-label="Previous page"
      disabled={current === 1}
      onclick={() => change(current - 1)}
    >
      <Icon name="prev" size={14} />
    </button>
    {#if tiny}<span>{current} / {pages}</span>
    {:else}
      {#if numbers[0] > 1}<button onclick={() => change(1)}>
          1
        </button>{#if numbers[0] > 2}…{/if}{/if}
      {#each numbers as n}<button
          class:active={n === current}
          aria-current={n === current ? "page" : undefined}
          onclick={() => change(n)}
        >
          {n}
        </button>{/each}
      {#if numbers[numbers.length - 1] < pages}{#if numbers[numbers.length - 1] < pages - 1}…{/if}<button
          onclick={() => change(pages)}
        >
          {pages}
        </button>{/if}
    {/if}
    <button
      aria-label="Next page"
      disabled={current === pages}
      onclick={() => change(current + 1)}
    >
      <Icon name="next" size={14} />
    </button>
  </nav>
{/if}

<style>
  .pager {
    display: flex;
    align-items: center;
    position: sticky;
    bottom: -24px;
    gap: 4px;
    justify-content: flex-end;
    margin: 0 0 -24px;
    padding: 10px 0;
    color: #d9b5bf;
    border-top: 1px solid var(--line);
    background: #23151f;
    font-size: 14px;
  }
  .pager span {
    margin-right: auto;
    padding-left: 8px;
    font-variant-numeric: tabular-nums;
  }
  .pager button {
    justify-content: center;
    padding: 6px;
    min-width: 32px;
    height: 32px;
  }
  .pager button:disabled {
    opacity: 0.35;
  }
  .pager.compact {
    position: static;
    flex: none;
    justify-content: center;
    margin: 0;
    gap: 2px;
    background: none;
    padding-bottom: 0;
    flex-wrap: wrap;
  }
  .compact button {
    min-width: 26px;
    font-size: 13px;
    padding: 4px;
  }
  .tiny span {
    margin: 0;
    padding: 0;
    font-size: 12px;
  }
</style>
