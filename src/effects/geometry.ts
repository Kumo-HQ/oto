export type Context = CanvasRenderingContext2D;
const { sin } = Math;
const wrap = (v: number, n: number) => ((v % n) + n) % n;
export const noise = (i: number) =>
  wrap(sin(i * 12.9898 + 3.17) * 43758.5453, 1);
