<script lang="ts">
  export let value: string | number | undefined;
  export let options: { value: string | number; label: string }[];
  export let change: (value: string) => void;
</script>

<div class="dropdown">
  <select
    value={String(value ?? "")}
    onchange={(e) => change(e.currentTarget.value)}
  >
    {#each options as item}<option value={String(item.value)}>
        {item.label}
      </option>{/each}
  </select>
  <svg width="14" height="8" viewBox="0 0 14 8" aria-hidden="true">
    <path
      fill="#ffc376"
      d="M0 0h4v2h2v2h2V2h2V0h4v2h-2v2h-2v2H8v2H6V6H4V4H2V2H0z"
    />
  </svg>
</div>

<style>
  .dropdown {
    position: relative;
    width: 100%;
    margin-top: 7px;
  }
  .dropdown select {
    margin: 0;
  }
  svg {
    position: absolute;
    right: 14px;
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none;
  }
</style>
