<script lang="ts">
  import type { Part } from "./japanese";
  export let text: string, parts: Part[] | undefined;
</script>

{#if parts && parts.map((p) => p.text).join("") === text}
  {#each parts as part}{#if part.reading}<ruby lang="ja">
        {part.text}<rt>{part.reading}</rt>
      </ruby>{:else}{part.text}{/if}{/each}
{:else}{text}{/if}

<style>
  rt {
    font-size: 0.48em;
    letter-spacing: 0.03em;
    font-weight: 500;
  }
</style>
