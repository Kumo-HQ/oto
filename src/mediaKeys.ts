export type Command =
  "play" | "pause" | "toggle" | "next" | "previous" | "stop";

const keys = new Map<string, Command>([
  ["MediaPlayPause", "toggle"],
  ["MediaPlay", "play"],
  ["MediaPause", "pause"],
  ["MediaTrackNext", "next"],
  ["MediaTrackPrevious", "previous"],
  ["MediaStop", "stop"],
]);

export function mediaKey(
  event: KeyboardEvent,
  studio: boolean,
): Command | undefined {
  if (event.defaultPrevented || event.isComposing) return;
  const dedicated = keys.get(event.key) ?? keys.get(event.code);
  if (dedicated) return dedicated;
  if (
    event.altKey ||
    event.shiftKey ||
    studio ||
    (event.target instanceof Element &&
      event.target.closest(
        "input,textarea,select,[contenteditable],dialog,[role=slider]",
      ))
  )
    return;
  if (event.ctrlKey || event.metaKey) {
    if (event.key === "ArrowRight") return "next";
    if (event.key === "ArrowLeft") return "previous";
  } else if (
    event.code === "Space" &&
    !(
      event.target instanceof Element &&
      event.target.closest("button,a,[role=button]")
    )
  )
    return "toggle";
}

// System controls for WebKit and other hosts without native Windows integration.
export function webTransport(send: (command: Command) => void) {
  if (!navigator.mediaSession) return;
  const actions = {
    play: "play",
    pause: "pause",
    stop: "stop",
    nexttrack: "next",
    previoustrack: "previous",
  } as const;
  for (const action of Object.keys(actions) as (keyof typeof actions)[]) {
    try {
      navigator.mediaSession.setActionHandler(action, () =>
        send(actions[action]),
      );
    } catch {
      /* Some WebKit versions only expose a subset of actions. */
    }
  }
}
