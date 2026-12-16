<script lang="ts">
  import type { Status } from "./lyricSync";
  export let status: Status;
</script>

<div
  class="syncBadge"
  role="status"
  title={status.detail || status.state}
  data-state={status.state}
>
  <i></i>{status.state}
  {#if status.detail}<span>{status.detail}</span>{/if}
</div>

<style>
  .syncBadge {
    display: flex;
    align-items: center;
    gap: 7px;
    color: #d9bbcb;
    font-size: 12px;
    line-height: 18px;
    flex-wrap: wrap;
    padding: 5px 0;
    flex: none;
  }
  i {
    height: 7px;
    width: 7px;
    background: currentColor;
    box-shadow: 0 0 7px currentColor;
    border-radius: 50%;
  }
  [data-state="Verified in Navidrome"],
  [data-state="On Navidrome"] {
    color: #78dfb8;
  }
  [data-state="Local only"] {
    color: #a8ceff;
  }
  [data-state="Local changes"],
  [data-state="Review required"] {
    color: #ffc276;
  }
  [data-state="Sync failed"] {
    color: #ff99a0;
  }
  [data-state="Uploading…"] {
    color: #dfa6ff;
  }
  span {
    min-width: 0;
    flex: 1;
    color: #d3b4c1;
    text-overflow: ellipsis;
    white-space: nowrap;
    overflow: hidden;
  }
</style>
