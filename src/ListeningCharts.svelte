<script lang="ts">
  import { type totals, elapsed, breakdown } from "./insights";
  export let info: ReturnType<typeof totals>;
  const colors = [
    "#ffb45b",
    "#ed759a",
    "#ab92ef",
    "#63cebf",
    "#96bfff",
    "#80677d",
  ];
  let artists = false,
    hover = -1,
    focus = -1;
  $: points = info.trend;
  $: if (points) {
    hover = -1;
    focus = -1;
  }
  $: top = Math.max(...points.map((d) => d.ms), 1);
  $: index =
    hover < 0
      ? points.findIndex((p) => p.ms === top)
      : Math.min(hover, points.length - 1);
  $: positions = points.map((d, i) => ({
    x: points.length === 1 ? 50 : (i * 100) / (points.length - 1),
    y: 100 - (100 * d.ms) / top,
  }));
  $: path = positions.map((p) => p.x + "," + p.y).join(" ");
  $: slices = breakdown(
    artists ? info.artists : info.moods,
    info.duration,
    artists ? "Other / unknown" : "Other / untagged",
  );
  $: segments = slices
    .map((s, i) => colors[i] + " " + s.start + "% " + s.end + "%")
    .join(",");
  function date(key: string) {
    const month = key.length === 7;
    return new Date(
      key + (month ? "-01" : "") + "T12:00:00",
    ).toLocaleDateString(
      undefined,
      month
        ? { month: "short", year: "numeric" }
        : { month: "short", day: "numeric" },
    );
  }
  function point(event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    hover = Math.max(
      0,
      Math.round(
        ((event.clientX - box.left) / box.width) * (points.length - 1),
      ),
    );
  }
</script>

<div class="charts">
  <div class="trend">
    <h3>
      {info.monthly ? "Monthly" : "Daily"} listening
      <small>
        {hover < 0 ? "Peak · " : ""}{date(points[index].key)} · {elapsed(
          points[index].ms,
        )}
      </small>
    </h3>
    <div class="plot">
      {#each [1, 0.5, 0] as n}<div class="tick" style:top={100 * (1 - n) + "%"}>
          <span>{elapsed(top * n)}</span>
        </div>{/each}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="listening-fill" x1="0" y1="0" x2="0" y2="1">
            <stop stop-color="#ffb455" stop-opacity=".38" /><stop
              offset="1"
              stop-color="#eb6287"
              stop-opacity=".04"
            />
          </linearGradient>
        </defs>
        {#if points.length > 1}<polygon
            fill="url(#listening-fill)"
            points={"0,100 " + path + " 100,100"}
          />
        {/if}<polyline
          vector-effect="non-scaling-stroke"
          fill="none"
          stroke="#ffb455"
          stroke-width="2.5"
          stroke-linejoin="round"
          points={path}
        />
      </svg>
      <div
        class="marker"
        style:left={positions[index].x + "%"}
        style:top={positions[index].y + "%"}
      ></div>
      <input
        type="range"
        aria-label="Explore listening time"
        aria-valuetext={date(points[index].key) +
          " " +
          elapsed(points[index].ms)}
        min="0"
        max={points.length - 1}
        value={index}
        onpointermove={point}
        onpointerleave={() => (hover = -1)}
        oninput={(e) => (hover = +e.currentTarget.value)}
        onblur={() => (hover = -1)}
      />
    </div>
    <div class="axis">
      {#each [...new Set( [0, Math.floor((points.length - 1) / 2), points.length - 1] )] as i}<span>
          {date(points[i].key)}
        </span>{/each}
    </div>
  </div>
  <div class="shares">
    <h3>
      Time by <span>
        {#each ["Emotion", "Artist"] as name, i}<button
            class:active={artists === !!i}
            aria-pressed={artists === !!i}
            onclick={() => {
              artists = !!i;
              focus = -1;
            }}
          >
            {name}
          </button>{/each}
      </span>
    </h3>
    <div class="breakdown-grid">
      <div
        class="ring"
        style:background={"conic-gradient(" + segments + ")"}
        aria-hidden="true"
      >
        <div>
          <strong>{elapsed(slices[focus]?.ms ?? info.duration)}</strong><small>
            {slices[focus]?.name ?? "Total"}
          </small>
        </div>
      </div>
      <div class="legend">
        {#each slices as s, i}
          <button
            aria-label={s.name + " · " + elapsed(s.ms)}
            title={s.name + " · " + elapsed(s.ms)}
            onpointerenter={() => (focus = i)}
            onpointerleave={() => (focus = -1)}
            onfocus={() => (focus = i)}
            onblur={() => (focus = -1)}
            onclick={() => (focus = i)}
          >
            <i style:background={colors[i]}></i><span>{s.name}</span><b>
              {s.end - s.start < 0.5 ? "<1" : Math.round(s.end - s.start)}%
            </b>
          </button>
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  .charts {
    display: grid;
    grid-template-columns: 1.18fr 1fr;
    gap: 22px;
    border-block: 1px solid var(--line);
    padding: 14px 0 20px;
  }
  .trend,
  .shares {
    min-width: 0;
  }
  h3,
  .axis {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  h3 {
    font-size: 15px;
    margin: 0 0 15px;
    min-height: 30px;
    flex-wrap: wrap;
  }
  small,
  .axis,
  .tick {
    color: #dcbcca;
    font-weight: 400;
    font-size: 12px;
  }
  .plot {
    position: relative;
    margin: 20px 6px 0 56px;
    height: 128px;
  }
  .plot svg,
  .plot input {
    position: absolute;
    width: 100%;
    height: 100%;
    inset: 0;
    margin: 0;
    filter: none;
    overflow: visible;
  }
  .plot input {
    opacity: 0;
    cursor: crosshair;
  }
  .plot:focus-within {
    outline: 1px dashed var(--gold);
    outline-offset: 5px;
  }
  .tick {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px dashed #ffffff21;
  }
  .tick span {
    position: absolute;
    right: calc(100% + 7px);
    transform: translateY(-50%);
    white-space: nowrap;
  }
  .marker {
    position: absolute;
    transform: translate(-50%, -50%);
    background: #ffbf68;
    border: 2px solid #ffebc7;
    box-shadow: 0 0 10px #ffae4877;
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .axis {
    margin: 13px 0 0 55px;
  }
  .shares {
    border-left: 1px solid var(--line);
    padding-left: 20px;
  }
  h3 span {
    display: flex;
    background: #160d1577;
    border-radius: 8px;
  }
  h3 button {
    font-size: 12px;
    padding: 6px 9px;
  }
  .breakdown-grid {
    display: grid;
    grid-template-columns: 42% 1fr;
    align-items: center;
    gap: 10px;
    min-height: 155px;
    align-self: center;
  }
  .ring {
    aspect-ratio: 1;
    border-radius: 50%;
    display: grid;
    place-items: center;
    max-width: 154px;
    width: 100%;
    justify-self: center;
  }
  .ring div {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    width: 73%;
    height: 73%;
    background: #241521;
    font-size: 14px;
  }
  .ring small,
  .legend span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 90%;
    text-transform: capitalize;
  }
  .legend {
    min-width: 0;
  }
  .legend button {
    display: grid;
    grid-template-columns: 9px 1fr auto;
    gap: 6px;
    padding: 5px 3px;
    font-size: 12px;
    width: 100%;
  }
  .legend i {
    height: 9px;
    border-radius: 2px;
  }
  .legend b {
    font-variant-numeric: tabular-nums;
  }
  @container (max-width:760px) {
    .charts {
      grid-template-columns: 1fr;
    }
    .shares {
      border-left: none;
      padding: 12px 0 0;
      border-top: 1px solid var(--line);
    }
    .legend button {
      font-size: 14px;
    }
  }
</style>
