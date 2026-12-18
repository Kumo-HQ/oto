import { mount } from "svelte";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
const view = isTauri() ? getCurrentWindow().label : "main";
const target = document.getElementById("app")!;
if (
  view === "mini" ||
  view === "lyrics" ||
  view === "wave" ||
  view === "island"
) {
  document.body.style.background = "transparent";
  import("./Desktop.svelte").then(({ default: Desktop }) =>
    mount(Desktop, { target, props: { view } }),
  );
} else {
  import("./App.svelte").then(({ default: App }) => mount(App, { target }));
}
