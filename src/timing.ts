export function dragOffset(
  initialMs: number,
  deltaPx: number,
  pxPerSecond: number,
) {
  return initialMs + Math.round((deltaPx * 100) / pxPerSecond) * 10;
}
export function applyTiming(
  lines: { time: number; text: string }[],
  ms: number,
) {
  if (!ms) return lines;
  return lines.map((line) =>
    line.time < 0
      ? line
      : {
          ...line,
          time: Math.max(0, Math.round(line.time * 1000 + ms) / 1000),
        },
  );
}
export type Cuts = Record<number, number>;

// Equal timestamps (e.g. translations) share a boundary.
export function moveBoundary(
  lines: { time: number }[],
  cuts: Cuts,
  key: number,
  desired: number,
  duration: number,
  offset: number,
) {
  let low = Math.max(0, -offset),
    high = Math.round((duration || 3600) * 1000) - offset - 50;
  for (const line of lines) {
    if (line.time < 0) continue;
    const start = Math.round(line.time * 1000);
    const at = cuts[start] ?? start;
    if (start < key) low = Math.max(low, at + 50);
    if (start > key) {
      high = Math.min(high, at - 50);
      break;
    }
  }
  if (low > high) return cuts;
  const result = { ...cuts };
  const ms = Math.max(low, Math.min(high, desired));
  if (ms === key) delete result[key];
  else result[key] = ms;
  return result;
}

export function retime(lines: { time: number; text: string }[], cuts: Cuts) {
  return lines.map((line) => {
    const at = cuts[Math.round(line.time * 1000)];
    return line.time >= 0 && Number.isSafeInteger(at)
      ? { ...line, time: at / 1000 }
      : line;
  });
}
export function appendMark(
  marks: number[],
  seconds: number,
  count: number,
  duration: number,
) {
  const ms = Math.round(seconds * 100) * 10;
  if (
    !Number.isFinite(ms) ||
    ms < 0 ||
    marks.length >= count ||
    (duration > 0 && ms >= duration * 1000) ||
    (marks.length && ms < marks[marks.length - 1] + 50)
  )
    return marks;
  return [...marks, ms];
}
