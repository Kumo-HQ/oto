import { paintMood } from "./renderer";
type State = { effect: string; playing: boolean };
export function overlayEffect(canvas: HTMLCanvasElement, state: State) {
  const g = canvas.getContext("2d")!;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let elapsed = 0,
    last = 0,
    frameId = 0;
  function draw() {
    g.clearRect(0, 0, canvas.width, canvas.height);
    paintMood(g, state.effect, elapsed, 0.35);
  }
  const observer = new ResizeObserver(([entry]) => {
    canvas.width = Math.max(1, Math.round(entry.contentRect.width));
    canvas.height = Math.max(1, Math.round(entry.contentRect.height));
    draw();
  });
  observer.observe(canvas);
  function update(now: number) {
    if (!last || now - last >= 32) {
      if (last) elapsed += Math.min(100, now - last) / 1000;
      last = now;
      draw();
    }
    frameId = requestAnimationFrame(update);
  }
  function refresh() {
    cancelAnimationFrame(frameId);
    last = 0;
    draw();
    if (state.playing && !motion.matches)
      frameId = requestAnimationFrame(update);
  }
  motion.addEventListener("change", refresh);
  refresh();
  return {
    update(next: State) {
      if (state.effect === next.effect && state.playing === next.playing)
        return;
      state = next;
      refresh();
    },
    destroy() {
      cancelAnimationFrame(frameId);
      motion.removeEventListener("change", refresh);
      observer.disconnect();
    },
  };
}
