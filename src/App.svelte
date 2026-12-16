<script lang="ts">
  import { onMount, tick } from "svelte";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { fade } from "svelte/transition";
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  function dissolve(node: Element, enter: boolean) {
    const duration = enter ? 175 : 95;
    return fade(node, {
      duration: reduced.matches ? 0 : duration,
      delay: enter && !reduced.matches ? 45 : 0,
    });
  }
  import Studio from "./Studio.svelte";
  import { applyTiming, retime, type Cuts } from "./timing";
  import Lyrics from "./Lyrics.svelte";
  import Library from "./Library.svelte";
  let browser: Library;
  import Atmosphere from "./Atmosphere.svelte";
  import { extractPalette, fallback } from "./atmosphere";
  let palette = fallback;
  let atmosphere = localStorage.getItem("oto.atmosphere") !== "off";
  $: localStorage.setItem("oto.atmosphere", atmosphere ? "on" : "off");
  function sampleCover(pixels: Uint8ClampedArray) {
    palette = extractPalette(pixels);
  }
  import Disc from "./Disc.svelte";
  import Pager from "./Pager.svelte";
  import Artwork from "./Artwork.svelte";
  import { albumCovers, artwork } from "./artwork";
  import Icon from "./Icon.svelte";
  import { Profile } from "./profile";

  import { lookup, firstTitleMatch } from "./lookup";
  let automatic = false,
    pendingLyrics = false,
    attempted = -1;
  let showTags = false,
    reviewing = false,
    finding = false,
    searchJob: ReturnType<typeof lookup> | undefined;
  function currentSearch() {
    const version = revision;
    const job = (searchJob ??= lookup(
      song,
      song.title,
      song.artist,
      () => version === revision,
    ));
    job.catch(() => {
      if (searchJob === job) searchJob = undefined;
    });
    return job;
  }
  function useLyrics(text: string, fromTimeline = false) {
    if (!text.trim() || (source.trim() && !reviewing && !fromTimeline)) return;
    const originalKey = "lyrics:original:" + song.id;
    const original = profile?.docs[originalKey] || source || text;
    marks = [];
    savedTiming = timing = 0;
    cuts = savedCuts = {};
    source = text;
    reviewing = false;
    profile?.save({
      ["lyrics:" + song.id]: text,
      [originalKey]: original,
      ["lyrics:timing:" + song.id]: "0",
      ["lyrics:marks:" + song.id]: "[]",
      ["lyrics:cuts:" + song.id]: "{}",
    });
  }
  function setAutomatic(enabled: boolean) {
    automatic = enabled;
    profile?.save({ autoLyrics: JSON.stringify(automatic) });
    if (automatic) void autoFind();
  }
  async function autoFind() {
    const version = revision;
    if (
      !automatic ||
      !media ||
      !playing ||
      audio.paused ||
      pendingLyrics ||
      source.trim() ||
      attempted === version
    )
      return;
    attempted = version;
    finding = true;
    try {
      const best = firstTitleMatch(await currentSearch());
      if (!automatic || version !== revision || source.trim() || !best) return;
      useLyrics(best.syncedLyrics?.trim() || best.plainLyrics || "");
    } catch {
      if (version === revision) searchJob = undefined;
    } finally {
      if (version === revision) finding = false;
    }
  }
  import Playback from "./Playback.svelte";
  import {
    albumKey,
    plan,
    modes,
    defaults,
    preferences,
    type Mode,
    type Context,
    type Preferences,
    parseLyrics,
    stamp,
    demoAudio,
    type Track,
  } from "./music";
  import "./style.css";
  const demo: Track = {
    title: "Midnight Rain",
    artist: "Oto",
    album: "Night Sessions",
    id: "demo",
    duration: 24,
  };
  const sample =
    "[00:00.00]Streetlights blur into gold\n[00:04.00]A train slips out of sight\n[00:08.00]Rain taps on the glass\n[00:12.00]We drift through the city lights\n[00:16.00]Every window holds a star\n[00:20.00]And the night is ours";
  let page = "Now Playing",
    query = "",
    url = localStorage.server || "",
    user = localStorage.user || "",
    password = "",
    apiKey = false,
    remember = true,
    retry = false,
    media = "",
    scope = "demo:",
    busy = false,
    error = "";
  let library = [demo],
    queue = [demo],
    original = [demo],
    song = demo,
    pos = 0,
    shuffled = false,
    repeat = false;
  let audio: HTMLAudioElement,
    time = 0,
    playing = false,
    volume = 0.55,
    loop = "",
    canvas: HTMLCanvasElement;
  let ctx: AudioContext,
    analyser: AnalyserNode,
    frame = 0;
  $: covers = albumCovers(library);
  $: cover = artwork(media, song, covers);
  let source = sample,
    revision = 0,
    pixel = localStorage.getItem("oto.pixel") !== "off";
  $: localStorage.setItem("oto.pixel", pixel ? "on" : "off");
  let tags: Record<string, string[]> = {},
    presets: Record<string, string> = {},
    preset = "";
  const queueSize = 20;
  let queuePage = 1,
    queueList: HTMLDivElement,
    presetPage = 1,
    sidePage = 1;
  $: queueStart = (queuePage - 1) * queueSize;
  $: presetEntries = Object.entries(presets);
  $: presetPage = Math.min(
    presetPage,
    Math.max(1, Math.ceil(presetEntries.length / 10)),
  );
  $: sidePage = Math.min(
    sidePage,
    Math.max(1, Math.ceil(presetEntries.length / 5)),
  );
  async function revealTrack(page: number, index: number, el: HTMLDivElement) {
    await tick();
    if (!el) return;
    const line = el.children[index - (page - 1) * queueSize] as HTMLElement;
    el.scrollTop = line
      ? line.offsetTop -
        el.offsetTop -
        el.clientHeight / 2 +
        line.offsetHeight / 2
      : 0;
  }
  $: if (queueList) revealTrack(queuePage, pos, queueList);

  let timing = 0,
    savedTiming = 0,
    levels = new Map<number, number>();
  const samples = new Uint8Array(1024);
  let cuts: Cuts = {},
    savedCuts: Cuts = {};
  let marks: number[] = [];
  function storeMarks(next: number[]) {
    marks = next;
    profile?.save({
      ["lyrics:marks:" + song.id]: JSON.stringify(next),
      ["lyrics:" + song.id]: source,
    });
  }
  function finishMarks() {
    if (
      !marks.length ||
      marks.length !== originalLines.length ||
      originalLines.some((l) => l.time >= 0)
    )
      return;
    useLyrics(
      originalLines
        .map((line, i) => "[" + stamp(marks[i] / 1000) + "]" + line.text)
        .join("\n"),
      true,
    );
  }
  $: originalLines = parseLyrics(source);
  $: lines = retime(originalLines, cuts);
  $: lyrics = applyTiming(lines, timing);
  function saveTiming() {
    profile?.save({
      ["lyrics:timing:" + song.id]: JSON.stringify(timing),
      ["lyrics:cuts:" + song.id]: JSON.stringify(cuts),
      ["lyrics:" + song.id]: source,
    });
    savedTiming = timing;
    savedCuts = cuts;
  }

  $: current = lyrics.findLastIndex((l) => l.time >= 0 && l.time <= time);

  let savedQueue: Track[] | undefined,
    lastSecond = -1;
  let storageWarning = "",
    profile: Profile | undefined;
  let prefs: Preferences = { ...defaults },
    queueMode: Mode = "Balanced",
    context: Context = "Songs";
  let overrides: Record<string, Mode> = {},
    activePreset = "",
    presetMode: Mode | "" = "";
  let menu = false;
  $: selectedMode =
    activePreset && presets[activePreset] === query
      ? overrides[activePreset] || prefs.mode
      : prefs.mode;
  function configure(next: Preferences) {
    prefs = next;
    profile?.save({ playback: JSON.stringify(prefs) });
  }
  function useProfile(next: Profile) {
    profile = next;
    automatic = next.read("autoLyrics") === true;
    prefs = preferences(next.read("playback") || {});
    tags = next.read("tags") || {};
    presets = next.read("presets") || {};
    overrides = next.read("overrides") || {};
    activePreset = "";
    presetMode = "";
    context = "Songs";
    queueMode = prefs.mode;
    shuffled = false;
    savedQueue = undefined;
    repeat = false;
    audio.volume = volume = 0.55;
    recover();
  }
  function checkpoint(force = true) {
    if (!profile) return;
    const second = Math.floor(time);
    if (!force && second === lastSecond) return;
    lastSecond = second;
    const changes: Record<string, string> = {
      resume: JSON.stringify({
        id: song.id,
        time,
        repeat,
        volume: audio.volume,
        queueMode,
        context,
      }),
    };
    if (savedQueue !== queue) {
      changes.order = JSON.stringify({
        order: queue.map((t) => t.id),
        original: shuffled ? original.map((t) => t.id) : null,
      });
      savedQueue = queue;
    }
    profile.checkpoint(changes);
  }
  function recover() {
    let index = 0,
      seconds = 0;
    try {
      const state = profile?.read("resume");
      if (state && library.some((t) => t.id === state.id)) {
        const saved = profile?.read("order");
        if (modes.includes(state.queueMode)) queueMode = state.queueMode;
        if (["Artists", "Albums"].includes(state.context))
          context = state.context;
        const tracks = new Map(library.map((t) => [t.id, t]));
        const resolve = (ids: unknown) =>
          Array.isArray(ids)
            ? ids.map((id) => tracks.get(id)).filter((t): t is Track => !!t)
            : [];
        const list = resolve(saved?.order);
        if (list.some((t) => t.id === state.id)) {
          const base = resolve(saved.original);
          shuffled =
            base.length === list.length && base.some((t) => t.id === state.id);
          original = shuffled ? base : list;
          queue = list;
        }
        index = queue.findIndex((t) => t.id === state.id);
        if (Number.isFinite(state.time) && state.time > 0) seconds = state.time;
        repeat = state.repeat === true;
        if (
          Number.isFinite(state.volume) &&
          state.volume >= 0 &&
          state.volume <= 1
        )
          audio.volume = volume = state.volume;
      }
    } catch {
      /* Ignore an unreadable checkpoint. */
    }
    load(index, false, seconds);
  }
  function seek(seconds: number) {
    const target = Math.max(0, Math.min(seconds, duration || seconds));
    audio.currentTime = target;
    time = target;
    profile?.anchor(target);
    checkpoint();
  }
  $: duration =
    song && audio && time >= 0 && Number.isFinite(audio.duration)
      ? audio.duration
      : song.duration || 0;

  let compact = localStorage.getItem("oto.sidebar") === "compact";
  function toggleSidebar() {
    compact = !compact;
    localStorage.setItem("oto.sidebar", compact ? "compact" : "expanded");
  }
  async function searchLibrary() {
    if (busy) return;
    if (page !== "Library") go("Library");
    if (page !== "Library") return;
    await tick();
    browser?.reset();
    await tick();
    document
      .querySelector<HTMLInputElement>(
        'section:not([inert]) input[aria-label="Search"]',
      )
      ?.select();
  }
  function shortcut(e: KeyboardEvent) {
    if (!e.ctrlKey || e.shiftKey || e.altKey || e.repeat) return;
    if (e.key.toLowerCase() === "b") {
      e.preventDefault();
      toggleSidebar();
    }
    if (e.key.toLowerCase() === "k") {
      e.preventDefault();
      searchLibrary();
    }
  }
  function go(p: string) {
    if (page === "Lyrics Studio" && p !== page) {
      timing = savedTiming;
      cuts = savedCuts;
    }
    reviewing = showTags = false;
    page = p;
    activePreset = "";
    query = "";

    error = "";
    queuePage = Math.floor(pos / queueSize) + 1;
  }
  function clock(n: number) {
    return (
      Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0")
    );
  }
  function draw() {
    const c = canvas.getContext("2d")!,
      data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    if (playing && !audio.seeking && audio.readyState >= 2) {
      const bin = Math.floor(audio.currentTime * 20);
      analyser.getByteTimeDomainData(samples);
      let peak = levels.get(bin) || 0;
      for (let i = 0; i < samples.length; i += 4)
        peak = Math.max(peak, Math.abs(samples[i] - 128) / 128);
      levels.set(bin, peak);
    }
    c.clearRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < 100; i++) {
      const h = 3 + (data[Math.floor((i / 100) ** 2 * 180)] / 255) * 38;
      c.fillStyle = i < (time / duration) * 100 ? "#ffb65c" : "#91506f";
      c.fillRect(i * 8, 22 - h / 2, 5, h);
    }
    if (playing) frame = requestAnimationFrame(draw);
  }
  async function play() {
    try {
      if (!ctx) {
        ctx = new AudioContext();
        analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx
          .createMediaElementSource(audio)
          .connect(analyser)
          .connect(ctx.destination);
      }
      await ctx.resume();
      await audio.play();
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        error = "Playback failed. Check your connection or try another track.";
    }
  }
  let labelTimer: number;
  function nameOutput() {
    if (!isTauri()) return;
    clearTimeout(labelTimer);
    labelTimer = window.setTimeout(() => {
      void invoke("name_audio").catch(() => {});
    }, 600);
  }
  // Drain commands after initial sync so a cold launch targets the recovered queue.
  let draining = false,
    pending = false,
    audibleVolume = 0.55;
  async function controls() {
    if (!isTauri() || busy) return;
    pending = true;
    if (draining) return;
    draining = true;
    try {
      while (pending) {
        pending = false;
        for (const action of await invoke<string[]>("take_controls")) {
          if (retry && !media) continue;
          if (action.startsWith("seek:")) {
            const [, version, ms] = action.split(":");
            if (Number(version) === revision && Number.isFinite(Number(ms)))
              seek(Number(ms) / 1000);
            continue;
          }
          if (action.startsWith("volume:")) {
            audio.volume = volume = Number(action.slice(7)) / 100;
            continue;
          }
          switch (action) {
            case "play":
              if (audio.paused) await play();
              break;
            case "pause":
              audio.pause();
              break;
            case "toggle":
              if (audio.paused) await play();
              else audio.pause();
              break;
            case "next":
            case "previous":
              step(action === "next" ? 1 : -1);
              break;
            case "mute":
              if (volume > 0) audibleVolume = volume;
              audio.volume = volume = volume > 0 ? 0 : audibleVolume;
              break;
            case "volume-up":
            case "volume-down":
              audio.volume = volume = Math.max(
                0,
                Math.min(
                  1,
                  Math.round(volume * 100 + (action === "volume-up" ? 5 : -5)) /
                    100,
                ),
              );
              break;
          }
        }
      }
    } finally {
      draining = false;
    }
  }
  function toggle() {
    if (audio.paused) play();
    else audio.pause();
  }
  function planned(list: Track[], mode: Mode, previous?: Track) {
    return plan(list, { ...prefs, mode }, profile?.recent, context, previous);
  }
  function choose(
    list: Track[],
    index: number,
    random = false,
    view: Context = "Songs",
    mode: Mode = selectedMode,
  ) {
    original = list;
    context = view;
    queueMode = mode;
    queue = random ? planned(list, mode) : list;
    shuffled = random;
    go("Now Playing");
    load(index, true);
  }
  function flip(mode?: Mode) {
    if (!profile || busy) return;
    menu = false;
    shuffled = !!mode || !shuffled;
    if (shuffled) {
      queueMode = mode || prefs.mode;
      if (queueMode === "Album Shuffle") {
        const albums = planned(original, queueMode);
        // Start with the current release, leaving earlier tracks before the playhead.
        const i = albums.findIndex((t) => albumKey(t) === albumKey(song));
        queue = albums.slice(i).concat(albums.slice(0, i));
      } else
        queue = [
          song,
          ...planned(
            original.filter((t) => t.id !== song.id),
            queueMode,
            song,
          ),
        ];
    } else queue = original;
    pos = queue.findIndex((t) => t.id === song.id);
    checkpoint();
    queuePage = Math.floor(pos / queueSize) + 1;
  }
  function step(n: number, auto = false) {
    if (auto && !repeat && pos === queue.length - 1) {
      time = 0;
      checkpoint();
      return;
    }
    if (pos + n === queue.length && repeat && shuffled && prefs.reshuffle) {
      queue = planned(original, queueMode, song);
      if (
        queue.length > 1 &&
        queue[0].id === song.id &&
        queueMode !== "Album Shuffle"
      )
        queue.push(queue.shift()!);
    }
    load((pos + n + queue.length) % queue.length, true);
  }
  function load(i: number, start: boolean, seconds = 0) {
    profile?.finish("skipped");
    pos = i;
    queuePage = Math.floor(i / queueSize) + 1;
    song = queue[i];
    levels = new Map();
    marks = profile?.read("lyrics:marks:" + song.id) || [];
    cuts = savedCuts = profile?.read("lyrics:cuts:" + song.id) || {};
    const stored = profile?.read("lyrics:timing:" + song.id);
    timing = savedTiming = Number.isSafeInteger(stored) ? stored : 0;

    time = seconds;
    error = "";
    audio.src = media ? media + "/audio/" + encodeURIComponent(song.id) : loop;
    audio.onloadedmetadata = seconds
      ? () => {
          audio.onloadedmetadata = null;
          if (Number.isFinite(audio.duration) && seconds >= audio.duration)
            seek(0);
          else seek(time);
        }
      : null;
    audio.preload = seconds ? "metadata" : "none";
    checkpoint();
    finding = false;
    searchJob = undefined;
    const version = ++revision;
    const saved = profile?.docs["lyrics:" + song.id] ?? null;
    reviewing = showTags = false;
    source = saved ?? (media ? "" : sample);
    pendingLyrics = !!media && !saved;
    if (pendingLyrics)
      invoke<any[]>("lyrics", { id: song.id })
        .then((result) => {
          if (version !== revision || !result?.length) return;
          const set = result.find((x) => x.synced) || result[0];
          source = (set.line || [])
            .map(
              (l: any) =>
                (l.start != null
                  ? "[" +
                    stamp(Math.max(0, (l.start + (set.offset || 0)) / 1000)) +
                    "]"
                  : "") + l.value,
            )
            .join("\n");
        })
        .catch(() => {})
        .finally(() => {
          if (version === revision) {
            pendingLyrics = false;
            void autoFind();
          }
        });
    if (start) play();
  }

  async function signOut() {
    try {
      audio.pause();
      profile?.finish("interrupted");
      await profile?.flush();
      await invoke("disconnect");
      location.reload();
    } catch (e) {
      error = String(e);
    }
  }
  async function connect(restore = false) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      if (!isTauri()) throw "Use the Windows app to connect.";
      const data = await invoke<{
        media: string;
        songs: Track[];
        url: string;
        user: string;
        apiKey: boolean;
        cacheFailed: boolean;
        warning: string | null;
      } | null>("connect", {
        login: restore
          ? null
          : {
              url: url.trim(),
              user: apiKey ? "" : user.trim(),
              secret: apiKey ? password.trim() : password,
              api_key: apiKey,
            },
        remember: restore || remember,
      });
      if (!data) {
        retry = false;
        return;
      }
      url = data.url;
      user = data.user;
      apiKey = data.apiKey;
      retry = false;
      remember = (restore || remember) && !data.warning;
      localStorage.method = apiKey ? "key" : "password";
      localStorage.server = url;
      localStorage.user = user;
      audio.pause();
      profile?.finish("interrupted");
      await profile?.flush();
      scope = JSON.stringify([url, user]) + ":";
      const next = await new Profile(scope, (m) => (storageWarning = m)).open();
      media = data.media;
      library = original = queue = data.songs;
      useProfile(next);
      go("Library");
      error =
        data.warning ||
        (data.cacheFailed ? "Local library cache unavailable." : "");
    } catch (e) {
      if (restore) {
        retry = true;
        go("Settings");
      }
      error = String(e);
    } finally {
      busy = false;
      password = "";
      void controls();
    }
  }
  let artId = "",
    image = "",
    artVersion = 0;
  let remoteImage: HTMLImageElement | undefined;
  function renderCover(img: HTMLImageElement | undefined, pixelated: boolean) {
    image = artId = "";
    if (!img) return;
    const canvas = document.createElement("canvas");
    const size = Math.min(img.naturalWidth, pixelated ? 96 : 512);
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.imageSmoothingQuality = pixelated ? "low" : "high";
    context.drawImage(img, 0, 0, size, size);
    image = pixelated
      ? canvas.toDataURL()
      : canvas.toDataURL("image/jpeg", 0.92);
    artId = crypto.randomUUID();
  }
  $: renderCover(remoteImage, pixel);
  async function remoteCover(urls: string[]) {
    const version = ++artVersion;
    remoteImage = undefined;
    for (const url of urls) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = url;
      try {
        await img.decode();
        if (version !== artVersion) return;
        remoteImage = img;
        return;
      } catch {
        /* Try the album fallback. */
      }
    }
  }
  $: if (isTauri()) void remoteCover(cover);
  let lastPlayer = "",
    publishedArt = "";
  const bins = new Uint8Array(180);
  function spectrum() {
    if (!playing || !analyser) return [];
    analyser.getByteFrequencyData(bins);
    return Array.from(
      { length: 100 },
      (_, i) => bins[Math.floor((i / 100) ** 2 * bins.length)],
    );
  }
  function publish() {
    if (!isTauri() || busy) return;
    const player = {
      title: song.title,
      artist: song.artist,
      album: song.album || "",
      playing,
      volume: Math.round(volume * 100),
      time: Math.floor(time),
      revision,
      cues: lyrics
        .slice(Math.max(0, current - 6), Math.max(0, current) + 7)
        .filter((line) => line.time >= 0)
        .map((line) => [line.time, line.text.slice(0, 160)]),
      spectrum: spectrum(),
      duration: Math.floor(duration || 0),
      artId,
      pixelated: pixel,
      lines: [-1, 0, 1].map(
        (i) => lyrics[Math.max(0, current) + i]?.text.slice(0, 400) || "",
      ),
    };
    const key = JSON.stringify(player);
    if (lastPlayer === key) return;
    lastPlayer = key;
    const changed = publishedArt !== artId;
    publishedArt = artId;
    void invoke("publish_player", {
      player: changed ? { ...player, image } : player,
    }).catch(() => {
      lastPlayer = publishedArt = "";
    });
  }
  onMount(() => {
    const reporter = window.setInterval(publish, 125);
    apiKey = localStorage.method === "key";
    loop = demoAudio();
    busy = true;
    void new Profile(scope, (m) => (storageWarning = m)).open().then((next) => {
      useProfile(next);
      busy = false;
      if (isTauri()) void connect(true);
    });
    navigator.mediaDevices?.addEventListener("devicechange", nameOutput);
    window.addEventListener("oto-control", controls);
    window.addEventListener("oto-toggle", toggle);
    return () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(loop);
      clearInterval(reporter);
      clearTimeout(labelTimer);
      navigator.mediaDevices?.removeEventListener("devicechange", nameOutput);
      window.removeEventListener("oto-control", controls);
      window.removeEventListener("oto-toggle", toggle);
    };
  });
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape") menu = false;
    shortcut(e);
  }}
  onpointerdown={(e) => {
    if (!(e.target as Element)?.closest(".shuffleControl")) menu = false;
  }}
/>

<!-- svelte-ignore a11y_media_has_caption -->
<audio
  preload="none"
  bind:this={audio}
  crossorigin="anonymous"
  ontimeupdate={() => {
    if (!audio.onloadedmetadata && audio.readyState >= 1 && !audio.seeking) {
      time = audio.currentTime;
      profile?.sample(time, audio.duration || song.duration);
      checkpoint(false);
    }
  }}
  onvolumechange={() => checkpoint()}
  onplaying={() => {
    playing = true;
    void autoFind();
    profile?.start(
      song.id,
      audio.currentTime,
      audio.duration || song.duration || 0,
    );
    nameOutput();
    cancelAnimationFrame(frame);
    draw();
  }}
  onpause={() => {
    playing = false;
    profile?.finish("paused");
    checkpoint();
  }}
  onended={() => {
    profile?.finish("completed");
    if (page === "Lyrics Studio" && marks.length) return;
    step(1, true);
  }}
  onerror={() =>
    (error = "Audio unavailable. Check the stream or choose another song.")}
></audio>

{#if atmosphere}<Atmosphere
    {playing}
    {palette}
    track={song.id}
    {analyser}
  />{/if}
<aside class:compact id="sidebar" aria-label="Oto navigation">
  <div class="brand">
    <img src="/oto.png" alt="Oto" /><span aria-hidden="true">Oto</span>
  </div>
  {#each ["Now Playing", "Library", "Lyrics Studio", "Presets"] as p}
    <button
      title={compact ? p : undefined}
      aria-label={p}
      aria-current={page === p ? "page" : undefined}
      class:active={page === p}
      onclick={() => go(p)}
    >
      <Icon name={p} size={22} /><span>{p}</span>
    </button>
  {/each}
  <div class="saved">
    {#if !compact && Object.keys(presets).length}
      <small>Saved presets</small>
      {#each Object.keys(presets).slice((sidePage - 1) * 5, sidePage * 5) as name}
        <button
          title={name}
          onclick={() => {
            go("Library");
            if (page === "Library") {
              activePreset = name;
              query = presets[name];
              browser?.reset("Songs", query);
            }
          }}
        >
          <Icon name="Presets" size={16} /><span>{name}</span>
        </button>
      {/each}<Pager
        label="Sidebar preset pages"
        page={sidePage}
        count={presetEntries.length}
        size={5}
        compact
        tiny
        change={(p) => (sidePage = p)}
      />
    {/if}
  </div>
  <button
    class="settings"
    title={compact ? "Settings" : undefined}
    aria-label="Settings"
    aria-current={page === "Settings" ? "page" : undefined}
    class:active={page === "Settings"}
    onclick={() => go("Settings")}
  >
    <Icon name="Settings" size={22} /><span>Settings</span>
  </button>
</aside>
<main>
  <header>
    <button
      class="collapse"
      title={(compact ? "Expand" : "Collapse") + " sidebar (Ctrl+B)"}
      aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
      aria-controls="sidebar"
      aria-expanded={!compact}
      onclick={toggleSidebar}
    >
      <Icon name={compact ? "expand" : "collapse"} size={22} />
    </button>
    <h1 class="layers">
      {#key page}<span in:dissolve={true} out:dissolve={false}>
          {page}
        </span>{/key}
    </h1>
    <button
      class="find"
      onclick={searchLibrary}
      title="Search library (Ctrl+K)"
    >
      <Icon name="search" size={16} />Search<kbd>Ctrl K</kbd>
    </button>
    <button
      class="status"
      title={media ? "Connection settings" : "Connect to Navidrome"}
      onclick={() => go("Settings")}
    >
      <i class:live={media}></i>{busy
        ? "Connecting…"
        : media
          ? "Navidrome"
          : "Local demo"}
    </button>
  </header>
  {#if error || storageWarning}<div role="alert">
      {error || storageWarning}
    </div>{/if}
  <div class="layers pages">
    {#key page}
      <section inert={busy} in:dissolve={true} out:dissolve={false}>
        {#if page === "Now Playing"}
          <div class="listening">
            <div class="recordColumn">
              <div class="recordSummary">
                <div class="recordSleeve">
                  <Disc sources={cover} {playing} {pixel} />
                </div>
                <div class="recordMeta">
                  <h2 title={song.title}>{song.title}</h2>
                  <div class="artist" title={song.artist}>{song.artist}</div>
                  {#if song.album}<small title={song.album}>
                      {song.album}
                    </small>{/if}
                </div>
              </div>
              <div class="listenHead">
                <strong>Queue</strong><small>{pos + 1} / {queue.length}</small>
                <button
                  aria-expanded={showTags}
                  onclick={() => (showTags = !showTags)}
                >
                  Tags
                </button>
              </div>
              {#if showTags}<div class="tagDrawer">
                  <p>
                    {[song.genre, ...(song.moods || [])]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <label>
                    Personal tags, separated by commas<input
                      value={tags[song.id]?.join(", ") || ""}
                      onchange={(e) => {
                        tags[song.id] = e.currentTarget.value
                          .split(",")
                          .map((t) => t.trim())
                          .filter(Boolean);
                        profile?.save({ tags: JSON.stringify(tags) });
                      }}
                      placeholder="Anime, Driving"
                    />
                  </label>
                </div>{/if}
              <div class="scroll queue" bind:this={queueList}>
                {#each queue.slice(queueStart, queueStart + queueSize) as s, i (s.id)}
                  <button
                    class:lit={song === s}
                    onclick={() => load(queueStart + i, true)}
                  >
                    <Artwork
                      {pixel}
                      kind="thumbnail"
                      sources={artwork(media, s, covers, true)}
                    />
                    <span>
                      <strong>{s.title}</strong><small>
                        {s.artist}
                      </small>
                    </span>
                  </button>
                {/each}
              </div>
              <Pager
                label="Queue pages"
                page={queuePage}
                count={queue.length}
                size={queueSize}
                compact
                tiny
                change={(p) => (queuePage = p)}
              />
            </div>
            <div class="lyricColumn">
              <div class="listenHead">
                <Icon name="Lyrics Studio" size={19} /><strong>Lyrics</strong>
                {#if media && lyrics.length && !reviewing}
                  <button
                    title="Choose another recording on LRCLIB"
                    onclick={() => (reviewing = true)}
                  >
                    Change version
                  </button>
                {/if}
                {#if media}<label
                    title="Find missing lyrics on LRCLIB during playback"
                  >
                    <input
                      type="checkbox"
                      checked={automatic}
                      onchange={(e) => setAutomatic(e.currentTarget.checked)}
                    /> Auto-find
                  </label>{/if}
              </div>
              {#if lyrics.length && !reviewing}
                {#key source}<Lyrics {lyrics} {current} {seek} />{/key}
              {:else if reviewing}
                {#key revision}
                  <div class="matches">
                    <div class="listenHead">
                      <strong>{song.title}</strong><button
                        onclick={() => (reviewing = false)}
                      >
                        Back
                      </button>
                    </div>
                    {#await currentSearch()}<p>Searching LRCLIB…</p>
                    {:then results}
                      {#each results as r}
                        <details>
                          <summary>
                            {r.artistName} · {r.trackName}<small>
                              {r.albumName || "Single"} · {clock(r.duration)} · {r.synced
                                ? "Synced"
                                : "Plain"}
                            </small>
                          </summary>
                          <pre>{r.syncedLyrics?.trim() || r.plainLyrics}</pre>
                          <button
                            class="gold"
                            onclick={() =>
                              useLyrics(
                                r.syncedLyrics?.trim() || r.plainLyrics || "",
                              )}
                          >
                            Use these lyrics
                          </button>
                        </details>
                      {:else}<p>No matches on LRCLIB.</p>{/each}
                    {:catch}<p>
                        Could not reach LRCLIB. Try again later.
                      </p>{/await}
                  </div>
                {/key}
              {:else}
                <div class="emptyLyrics">
                  <Icon name="Lyrics Studio" size={34} />
                  <p>
                    {pendingLyrics || finding
                      ? "Finding lyrics…"
                      : "No lyrics available"}
                  </p>
                  {#if media && !pendingLyrics && !finding}
                    <button
                      class="gold"
                      title="Search LRCLIB for this song"
                      onclick={() => (reviewing = true)}
                    >
                      <Icon name="search" size={16} />Search lyrics by title
                    </button>
                  {/if}
                </div>
              {/if}
            </div>
          </div>
        {:else if page === "Lyrics Studio"}
          {#key revision}
            <Studio
              {song}
              {cover}
              {playing}
              {pixel}
              {duration}
              {levels}
              {audio}
              {lines}
              preview={lyrics}
              bind:offset={timing}
              {marks}
              {storeMarks}
              {finishMarks}
              {toggle}
              {originalLines}
              bind:cuts
              {savedCuts}
              saved={savedTiming}
              save={saveTiming}
              {seek}
              back={() => go("Now Playing")}
            />
          {/key}
        {:else if page === "Settings"}
          <div class="preferences">
            <div
              class="connection form"
              role="group"
              aria-labelledby="connection-title"
            >
              <h2 id="connection-title">Connection</h2>
              {#if media}
                <div class="account">
                  <div>
                    <strong><i></i> Navidrome</strong>
                    <p>
                      Signed in as {user} · {apiKey ? "API key" : "Password"}
                    </p>
                  </div>
                  <button
                    onclick={signOut}
                    title="Sign out and remove this PC’s saved login"
                  >
                    Sign out
                  </button>
                </div>
                <p class="hint">
                  {remember
                    ? "Automatic sign-in is on. Signing out removes the saved login from this PC."
                    : "Connected for this session only."}
                </p>
              {:else}
                {#if retry}<div class="row">
                    <button disabled={busy} onclick={() => connect(true)}>
                      Retry saved login
                    </button><button disabled={busy} onclick={signOut}>
                      Forget saved login
                    </button>
                  </div>{/if}
                <form
                  onsubmit={(e) => {
                    e.preventDefault();
                    connect();
                  }}
                >
                  <fieldset disabled={busy} style="padding:0;border:0;margin:0">
                    <div class="row tabs" style="margin-top:14px">
                      <button
                        type="button"
                        class:active={!apiKey}
                        aria-pressed={!apiKey}
                        onclick={() => {
                          if (!apiKey) return;
                          apiKey = false;
                          password = "";
                        }}
                      >
                        Password
                      </button>
                      <button
                        type="button"
                        style="flex:1"
                        class:active={apiKey}
                        aria-pressed={apiKey}
                        onclick={() => {
                          if (apiKey) return;
                          apiKey = true;
                          password = "";
                        }}
                      >
                        API key
                      </button>
                    </div>
                    <label>
                      Server URL<input
                        type="url"
                        required
                        placeholder="https://music.example.com"
                        bind:value={url}
                      />
                    </label>
                    <div class="layers">
                      {#key apiKey}<div
                          class="row"
                          in:dissolve={true}
                          out:dissolve={false}
                        >
                          {#if !apiKey}<label>
                              Username<input
                                autocomplete="username"
                                required
                                bind:value={user}
                              />
                            </label>{/if}
                          <label>
                            {apiKey ? "Navidrome API key" : "Password"}<input
                              required
                              type="password"
                              autocomplete={apiKey ? "off" : "current-password"}
                              bind:value={password}
                            />
                          </label>
                        </div>{/key}
                    </div>
                    <label>
                      <input type="checkbox" bind:checked={remember} /> Keep me signed
                      in on this PC
                    </label>
                    <p>
                      {remember
                        ? "Windows Credential Manager stores your login. "
                        : ""}Use HTTPS for remote servers.
                    </p>
                    <button class="gold" disabled={busy}>
                      {busy ? "Connecting…" : "Connect and sync"}
                    </button>
                  </fieldset>
                </form>{/if}
            </div>
            <div
              class="appearance"
              class:first={!!media}
              role="group"
              aria-labelledby="appearance-title"
            >
              <h2 id="appearance-title">Appearance</h2>
              <div class="effects">
                <button
                  type="button"
                  class="effect"
                  aria-pressed={atmosphere}
                  aria-label="Dynamic atmosphere"
                  onclick={() => (atmosphere = !atmosphere)}
                >
                  <Icon name="atmosphere" size={36} /><strong>
                    Dynamic atmosphere
                  </strong>
                  <span>{atmosphere ? "On" : "Off"}</span>
                </button>
                <button
                  type="button"
                  class="effect"
                  aria-pressed={pixel}
                  aria-label="Pixelate artwork"
                  onclick={() => (pixel = !pixel)}
                >
                  <Icon name="artwork" size={36} /><strong>
                    Pixelate artwork
                  </strong>
                  <span>{pixel ? "On" : "Off"}</span>
                </button>
              </div>
            </div>
            <Playback {prefs} {configure} />
            <div>
              <h2>Lyrics</h2>
              <label>
                <input
                  type="checkbox"
                  checked={automatic}
                  onchange={(e) => setAutomatic(e.currentTarget.checked)}
                /> Find missing lyrics automatically
              </label>
              <p class="hint">
                When playing a track without local or Navidrome lyrics, send its
                title and, if needed, artist to LRCLIB. The first matching title
                is saved on this PC. Use Change version in Now Playing to pick
                another recording.
              </p>
            </div>
            <p class="hint tray-hint">
              Closing the window keeps Oto in the system tray. Right-click the
              cassette to quit.
            </p>
          </div>
        {:else if page === "Presets"}
          <div class="form">
            <h2>Save a library search</h2>
            <p>
              Combine words from tags, genres, songs, albums and artists. All
              words must match.
            </p>
            <label>
              Preset name<input
                id="presetName"
                bind:value={preset}
                placeholder="Late Night"
              />
            </label><label>
              Search<input bind:value={query} placeholder="Japanese anime" />
            </label>
            <label>
              Shuffle mode
              <select bind:value={presetMode}>
                <option value="">Use playback default</option>
                {#each modes as mode}<option value={mode}>{mode}</option>{/each}
              </select>
            </label>
            <button
              class="gold"
              disabled={!preset.trim() || !query.trim()}
              onclick={() => {
                presets = { ...presets, [preset.trim()]: query };
                if (presetMode) overrides[preset.trim()] = presetMode;
                else delete overrides[preset.trim()];
                profile?.save({
                  presets: JSON.stringify(presets),
                  overrides: JSON.stringify(overrides),
                });
                preset = "";
                presetMode = "";
                query = "";
              }}
            >
              Save preset
            </button>
            {#each presetEntries.slice((presetPage - 1) * 10, presetPage * 10) as [name, q]}<div
                class="row"
              >
                <button
                  onclick={() => {
                    go("Library");
                    activePreset = name;
                    query = q;
                  }}
                >
                  {name} · {q}
                  {#if overrides[name]}<small> / {overrides[name]}</small>{/if}
                </button><button
                  aria-label={"Edit preset " + name}
                  onclick={() => {
                    preset = name;
                    query = q;
                    presetMode = overrides[name] || "";
                    document
                      .querySelector<HTMLInputElement>("#presetName")
                      ?.focus();
                  }}
                >
                  Edit
                </button><button
                  onclick={() => {
                    delete presets[name];
                    presets = { ...presets };
                    delete overrides[name];
                    profile?.save({
                      presets: JSON.stringify(presets),
                      overrides: JSON.stringify(overrides),
                    });
                  }}
                >
                  Remove
                </button>
              </div>{/each}<Pager
              label="Preset pages"
              page={presetPage}
              count={presetEntries.length}
              size={10}
              change={(p) => (presetPage = p)}
            />
          </div>
        {:else}
          <Library
            bind:this={browser}
            {covers}
            {pixel}
            {media}
            {library}
            {tags}
            bind:query
            {choose}
            {selectedMode}
          />
        {/if}
      </section>
    {/key}
  </div>
</main>
<footer>
  <div class="row">
    {clock(time)}
    <div class="wave">
      <canvas width="800" height="44" bind:this={canvas}></canvas><input
        aria-label="Seek"
        type="range"
        min="0"
        max={duration}
        step=".1"
        value={time}
        oninput={(e) => seek(+e.currentTarget.value)}
      />
    </div>
    {clock(duration)}
  </div>
  <div class="controls">
    <button
      class="now"
      title="Go to Now Playing"
      onclick={() => go("Now Playing")}
    >
      <Artwork sources={cover} kind="mini" {pixel} {sampleCover} />
      <span><strong>{song.title}</strong><small>{song.artist}</small></span>
    </button>
    <div class="shuffleControl">
      {#if menu}
        <div class="modeMenu" role="group" aria-label="Shuffle this queue">
          <strong>This queue only</strong>
          {#each modes as mode}
            <button
              aria-pressed={shuffled && mode === queueMode}
              onclick={() => flip(mode)}
            >
              {mode}
            </button>
          {/each}
        </div>
      {/if}
      <button
        aria-label="Shuffle"
        title={shuffled ? "Turn off " + queueMode : "Shuffle · " + prefs.mode}
        class:lit={shuffled}
        aria-pressed={shuffled}
        onclick={() => flip()}
        oncontextmenu={(e) => {
          e.preventDefault();
          menu = !menu;
        }}
      >
        <Icon name="shuffle" />
      </button>
    </div>
    <button title="Previous" onclick={() => step(-1)}>
      <Icon name="prev" size={18} />
    </button>
    <button title={playing ? "Pause" : "Play"} class="gold" onclick={toggle}>
      <Icon name={playing ? "pause" : "play"} />
    </button>
    <button title="Next" onclick={() => step(1)}>
      <Icon name="next" size={18} />
    </button>
    <button
      title="Repeat queue"
      class:lit={repeat}
      onclick={() => {
        repeat = !repeat;
        checkpoint();
      }}
    >
      <Icon name="repeat" />
    </button>
    <div class="volume">
      <Icon name="sound" size={18} /><input
        aria-label="Volume"
        type="range"
        min="0"
        max="1"
        step=".01"
        bind:value={volume}
        oninput={(e) => (audio.volume = +e.currentTarget.value)}
      />
    </div>
  </div>
</footer>
