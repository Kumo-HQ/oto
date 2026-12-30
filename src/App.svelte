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
  import {
    intervals,
    refreshMinutes,
    markFirstSeen,
    candidates,
    mergeQueue,
    type QueueSource,
  } from "./librarySync";
  import AudioStudio from "./AudioStudio.svelte";
  import Studio from "./Studio.svelte";
  import { applyTiming, retime, type Cuts } from "./timing";
  import { cueReadings } from "./japanese";
  import { exchangeReading } from "./metadata";
  import LanguageSettings from "./LanguageSettings.svelte";
  import { japanese, type Reading, type Preference } from "./japanese";
  let furigana = false,
    japaneseMode: Preference = "auto",
    languageStatus = "";
  let readings: Reading | undefined;
  let dictionary: Worker | undefined,
    requestNumber = 0;
  let modeVersion = 0,
    idleDictionary = 0;
  function releaseDictionary() {
    clearTimeout(idleDictionary);
    dictionary?.terminate();
    dictionary = undefined;
  }
  function cachedReading(owner: Profile | undefined, id: string) {
    return owner?.read("jp:reading:" + id) as Reading | undefined;
  }
  function setLanguage(enabled: boolean) {
    furigana = enabled;
    profile?.save({ "jp:enabled": JSON.stringify(enabled) });
  }
  function setMode(mode: Preference) {
    profile?.save({ ["jp:mode:" + song.id]: JSON.stringify(mode) });
    modeVersion++;
  }
  $: japaneseMode = readMode(profile, song.id, modeVersion);
  function readMode(
    owner: Profile | undefined,
    id: string,
    _version: number,
  ): Preference {
    return owner?.read("jp:mode:" + id) || "auto";
  }
  $: syncReadings =
    !offline && !!uploads.furigana &&
    !!media &&
    isTauri() &&
    playedRevision === revision &&
    !rejected;
  $: void prepareReadings(
    profile,
    song,
    originalLines,
    furigana,
    japaneseMode,
    syncReadings,
  );
  async function prepareReadings(
    owner: Profile | undefined,
    track: Track,
    lines: Line[],
    enabled: boolean,
    mode: Preference,
    syncEnabled: boolean,
  ) {
    const id = ++requestNumber;
    if (dictionary && !idleDictionary)
      idleDictionary = window.setTimeout(releaseDictionary, 60000);
    readings = undefined;
    if (!enabled || !owner) {
      releaseDictionary();
      return;
    }
    const texts = lines.map((l) => l.text);
    if (!japanese([track.title, ...texts].join("\n"), mode)) {
      languageStatus =
        mode === "off"
          ? "Hidden for this song."
          : "No clear Japanese kana detected.";
      return;
    }
    const saved = cachedReading(owner, track.id);
    const cached =
      saved?.title === track.title &&
      saved.lines.length === texts.length &&
      saved.lines.every(
        (parts, i) => parts.map((p) => p.text).join("") === texts[i],
      );
    if (cached) {
      readings = saved;
      languageStatus = "Using saved readings.";
    }
    let syncError = "";
    let target = "";
    const active = () =>
      id === requestNumber &&
      owner === profile &&
      track.id === song.id &&
      furigana &&
      !offline && !!uploads.furigana &&
      playedRevision === revision;
    async function exchange(local?: Reading) {
      if (!syncEnabled || !active() || syncError) return false;
      try {
        if (!target) {
          const config = await invoke<{ url: string; prefix: string } | null>(
            "bridge_config",
            { config: null, forget: false },
          );
          if (!config) throw Error("Connect Oto Bridge in Settings.");
          target = JSON.stringify([config.url, config.prefix]);
        }
        const result = await exchangeReading(
          track.title,
          texts,
          (key, data) =>
            invoke("bridge_metadata", { target, metadata: { ...key, data } }),
          active,
          local,
        );
        if (!result || !active()) return false;
        readings = result.reading;
        if (!local || JSON.stringify(result.reading) !== JSON.stringify(local))
          owner?.save({
            ["jp:reading:" + track.id]: JSON.stringify(result.reading),
          });
        languageStatus = result.created
          ? "Synced to Oto Bridge."
          : local
            ? "Verified on Oto Bridge."
            : "Loaded from Oto Bridge.";
        return true;
      } catch (e) {
        if (active()) {
          syncError =
            "Local only. " + (e instanceof Error ? e.message : String(e));
          languageStatus = syncError;
        }
        return false;
      }
    }
    if (syncEnabled && lines.length) {
      languageStatus = "Checking Oto Bridge…";
      if ((await exchange(cached ? saved : undefined)) || id !== requestNumber)
        return;
    }
    if (cached) return;
    languageStatus = syncError || "Preparing readings on this PC…";
    const fail = () => {
      if (id !== requestNumber) return;
      languageStatus =
        "The Japanese dictionary could not load. Turn Furigana off and on to retry.";
      releaseDictionary();
    };
    try {
      clearTimeout(idleDictionary);
      idleDictionary = 0;
      dictionary ??= new Worker(
        new URL("./japanese.worker.ts", import.meta.url),
        { type: "module" },
      );
      dictionary.onerror = fail;
      dictionary.onmessage = ({ data }) => {
        if (data.id !== id || id !== requestNumber || owner !== profile) return;
        if (!data.result) {
          fail();
          return;
        }
        idleDictionary = window.setTimeout(releaseDictionary, 60000);
        readings = data.result;
        owner.save({ ["jp:reading:" + track.id]: JSON.stringify(data.result) });
        languageStatus = syncError || "Readings ready.";
        if (syncEnabled && lines.length && !syncError) {
          languageStatus = "Saving readings to Oto Bridge…";
          void exchange(data.result);
        }
      };
      dictionary.postMessage({ id, title: track.title, texts });
    } catch {
      fail();
    }
  }
  function searchReadings(t: Track) {
    if (
      !furigana ||
      profile?.read("jp:mode:" + t.id) === "off" ||
      profile?.read("lyrics:rejected:" + t.id)
    )
      return;
    const saved = cachedReading(profile, t.id);
    return saved?.title === t.title ? saved : undefined;
  }
  onMount(() => releaseDictionary);

  import Lyrics from "./Lyrics.svelte";
  import FullLyrics from "./FullLyrics.svelte";

  let fullLyrics = false,
    switchingScreen = false;
  let enterLyrics: HTMLButtonElement;
  function leaveScreen() {
    fullLyrics = false;
    void tick().then(() => enterLyrics?.focus({ preventScroll: true }));
  }
  async function setScreen(enabled: boolean) {
    if (switchingScreen || enabled === fullLyrics) return;
    switchingScreen = true;
    try {
      if (isTauri()) await invoke("lyrics_fullscreen", { enabled });
      else if (enabled) await document.documentElement.requestFullscreen();
      else if (document.fullscreenElement) await document.exitFullscreen();
      if (enabled) fullLyrics = true;
      else leaveScreen();
    } catch {
      error = "Could not change fullscreen mode.";
    } finally {
      switchingScreen = false;
    }
  }
  function browserScreen() {
    if (!isTauri() && !document.fullscreenElement) leaveScreen();
  }
  onMount(() => {
    window.addEventListener("oto-leave-fullscreen", leaveScreen);
    document.addEventListener("fullscreenchange", browserScreen);
    return () => {
      window.removeEventListener("oto-leave-fullscreen", leaveScreen);
      document.removeEventListener("fullscreenchange", browserScreen);
    };
  });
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
  import { albumCovers, artwork, coverIds } from "./artwork";
  import { parts, layouts, miniLayout } from "./mini";
  import WaveDesigner from "./WaveDesigner.svelte";
  import { wavePrefs } from "./wave";
  import Dropdown from "./Dropdown.svelte";
  import Icon from "./Icon.svelte";
  import { Profile } from "./profile";

  import { lookup, firstTitleMatch, defaultLyricsQuery } from "./lookup";
  let automatic = false,
    pendingLyrics = false,
    attempted = -1;
  let showTags = false,
    reviewing = false,
    finding = false,
    searchJob: ReturnType<typeof lookup> | undefined;
  let searchTitle = "",
    manualJob: ReturnType<typeof lookup> | undefined;
  import UndoUpload from "./UndoUpload.svelte";
  let rejected = false;
  function rejectLyrics(persist = true) {
    if (!profile || (persist && sync.state === "Uploading…")) return;
    ++syncEpoch;
    pendingUpload = false;
    rejected = true;
    reviewing = false;
    finding = false;
    pendingLyrics = false;
    source = "";
    marks = [];
    cuts = savedCuts = {};
    timing = savedTiming = 0;
    sync = { state: "Lyrics rejected" };
    if (persist) profile.save({ ["lyrics:rejected:" + song.id]: "true" });
  }
  function undoRejection() {
    profile?.save({ ["lyrics:rejected:" + song.id]: "false" });
    rejected = false;
    attempted = -1;
    loadLyrics(revision);
  }
  function reviewLyrics() {
    searchTitle = defaultLyricsQuery(song);
    reviewing = true;
    manualJob = currentSearch();
  }
  function searchVersions() {
    const title = searchTitle.trim(),
      version = revision;
    if (!title) return;
    if (title === defaultLyricsQuery(song)) {
      manualJob = currentSearch();
      return;
    }
    const job = lookup(
      song,
      () => revision === version && reviewing && manualJob === job,
      title,
    );
    manualJob = job;
  }
  import {
    upcomingAudio,
    nextForPreparation,
    recentMiss,
    playbackProgress,
  } from "./preload";
  let prepareLyrics = false,
    prepareMood = false,
    playedRevision = -1;
  let progress = 0,
    lastPosition = NaN,
    checkedLyrics = "",
    checkedMood = "";
  let prepared: { track: Track; job: ReturnType<typeof lookup> } | undefined;

  function miss(track: Track) {
    return recentMiss(profile?.read("lyrics:miss:" + track.id), track);
  }

  async function automaticSearch(track: Track, active: () => boolean) {
    const owner = profile;
    let completed = true;
    const rows = await lookup(track, active, track.title, undefined, () => {
      completed = false;
    });
    if (completed && active() && owner === profile && !firstTitleMatch(rows)) {
      owner?.save({
        ["lyrics:miss:" + track.id]: JSON.stringify([
          Date.now(),
          track.title,
          track.artist,
        ]),
      });
    }
    return rows;
  }

  function upcoming() {
    return nextForPreparation(
      queue,
      pos,
      repeatOne,
      repeat && !(shuffled && prefs.reshuffle),
    );
  }

  function prepareNext() {
    const owner = profile;
    if (
      !owner ||
      !media ||
      !playing ||
      audio.paused ||
      audio.seeking ||
      playedRevision !== revision ||
      (!prepareLyrics && !prepareMood)
    )
      return;
    if (Number.isFinite(lastPosition))
      progress = playbackProgress(lastPosition, time, progress);
    lastPosition = time;
    if (progress < 15) return;
    const track = upcoming();
    if (!track) return;
    const id = track.id;
    if (prepareLyrics && automatic && !finding && checkedLyrics !== id) {
      checkedLyrics = id;
      if (
        !owner.docs["lyrics:" + id] &&
        !owner.docs["lyrics:remote:" + id] &&
        !owner.read("lyrics:rejected:" + id) &&
        !miss(track)
      ) {
        const active = () =>
          owner === profile &&
          prepareLyrics &&
          automatic &&
          (song.id === id || (playing && upcoming()?.id === id));
        void (offline ? Promise.resolve([]) : invoke<any[]>("lyrics", { id }))
          .then((result) => {
            if (
              !active() ||
              song.id === id ||
              result?.length ||
              owner.docs["lyrics:" + id]
            )
              return;
            const job = automaticSearch(track, active);
            prepared = { track, job };
            job.then(
              (rows) => {
                if ((!rows.length || !active()) && prepared?.job === job)
                  prepared = undefined;
              },
              () => {
                if (prepared?.job === job) prepared = undefined;
              },
            );
          })
          .catch(() => {
            /* Leave normal playback lookup enabled. */
          });
      }
    }
    if (
      prepareMood &&
      available &&
      autoMood &&
      !working &&
      !hasServerEmotions(track.moods) &&
      !moods[id]?.analysis &&
      checkedMood !== id
    ) {
      checkedMood = id;
      working = id;
      void (offline ? Promise.resolve(track.moods ?? []) : lookupMoods(track))
        .then((remote) => {
          if (
            owner !== profile ||
            !prepareMood ||
            !autoMood ||
            (song.id !== id && upcoming()?.id !== id)
          )
            return;
          if (hasServerEmotions(remote)) {
            track.moods = remote;
            library = library;
            if (song === track) song = track;
            return;
          }
          if (!moods[id]?.analysis && !hasServerEmotions(track.moods))
            return invoke<Analysis>("analyze_emotion", { id, guard, cachedOnly: offline });
        })
        .then((analysis) => {
          if (!analysis) return;
          if (
            owner !== profile ||
            !prepareMood ||
            !autoMood ||
            (song.id !== id && upcoming()?.id !== id)
          )
            return;
          saveMood(id, { ...moods[id], analysis });
          if (
            song.id === id &&
            playedRevision === revision &&
            playing &&
            !audio.paused
          )
            void syncMood("auto");
        })
        .catch(() => {
          /* GPU busy or offline. Retry normally on playback. */
        })
        .finally(() => {
          working = "";
          scheduleMood();
        });
    }
  }

  function currentSearch(background = false) {
    const version = revision;
    const active = () => version === revision;
    const job = (searchJob ??= background
      ? automaticSearch(song, active)
      : lookup(song, active));
    job.catch(() => {
      if (searchJob === job) searchJob = undefined;
    });
    return job;
  }
  import {
    publishAutomatically,
    waiting,
    verifySaved,
    confirmed,
    type UploadOptions,
    type UploadKind,
    type Line,
    type Status,
    type Proof,
  } from "./lyricSync";
  import LyricStatus from "./LyricStatus.svelte";
  let uploads: UploadOptions = { discovered: false, edited: false };
  let sync: Status = { state: "No lyrics" },
    syncEpoch = 0;
  function configureUploads(next: UploadOptions) {
    const before = uploads;
    uploads = next;
    if (next.emotions && !before.emotions && playing) void syncMood("auto");
    if (!next.emotions && before.emotions) resetVerification();
    profile?.save({ uploadOptions: JSON.stringify(next) });
    if (
      !before[savedKind()] &&
      next[savedKind()] &&
      sync.state !== "Uploading…" &&
      sync.state !== "Verified in Navidrome" &&
      sync.state !== waiting &&
      sync.state !== "Checking…"
    ) {
      pendingUpload = true;
      publishOnPlayback();
    }
  }
  function proofKey(id: string) {
    return "lyrics:bridge:" + id;
  }
  function recordSync(status: Status) {
    sync = status;
    if (status.state !== "Uploading…")
      profile?.save({
        ["lyrics:issue:" + song.id]: JSON.stringify(
          status.state === waiting ||
            status.state === "Sync failed" ||
            status.state === "Review required"
            ? status
            : null,
        ),
      });
    if (status.state === waiting) {
      const epoch = syncEpoch,
        owner = profile,
        id = song.id;
      const timeline = applyTiming(
        retime(parseLyrics(source), savedCuts),
        savedTiming,
      );
      const active = () =>
        syncEpoch === epoch &&
        owner === profile &&
        sync.state === waiting &&
        !rejected;
      void verifySaved(() => invoke("lyrics", { id }), timeline, active).then(
        (ok) => {
          if (!active()) return;
          if (ok) recordSync({ state: "Verified in Navidrome" });
          else
            sync = {
              state: waiting,
              detail:
                "Still waiting. Check the Navidrome library scan and lyrics priority.",
            };
        },
      );
    }
  }
  let pendingUpload = false;
  function savedKind(): UploadKind {
    return profile?.read("lyrics:origin:" + song.id) === "edited" ||
      savedTiming ||
      Object.keys(savedCuts).length
      ? "edited"
      : "discovered";
  }
  function publishOnPlayback() {
    if (offline) return;
    if (
      !pendingUpload ||
      !media ||
      !profile ||
      rejected ||
      audio.paused ||
      !playing ||
      reviewing
    )
      return;
    const saved = profile.docs["lyrics:" + song.id];
    if (!saved || !uploads[savedKind()]) return;
    pendingUpload = false;
    syncSave(
      savedKind(),
      applyTiming(retime(parseLyrics(saved), savedCuts), savedTiming),
    );
  }
  function syncSave(kind: UploadKind, timeline: Line[]) {
    pendingUpload = false;
    const epoch = ++syncEpoch,
      id = song.id,
      owner = profile;
    const state = kind === "edited" ? "Local changes" : "Local only";
    recordSync({ state });
    owner?.save({ ["lyrics:origin:" + id]: JSON.stringify(kind) });
    if (!media || !owner || !uploads[kind]) return;
    if (offline) {
      pendingUpload = true;
      return;
    }
    sync = { state: "Uploading…" };
    void publishAutomatically({
      kind,
      lines: timeline,
      id,
      proof: owner.read(proofKey(id)),
      call: invoke,
      active: () => epoch === syncEpoch && owner === profile && uploads[kind],
      remember: (proof) =>
        owner.save({
          [proofKey(id)]: JSON.stringify(proof),
          ["lyrics:withdrawn:" + id]: "null",
        }),
    }).then((status) => {
      if (epoch === syncEpoch) recordSync(status);
    });
  }
  function publisher(version: number) {
    return (status: Status, proof?: Proof | null) => {
      if (version !== revision) return;

      ++syncEpoch;
      recordSync(status);
      if (proof !== undefined)
        profile?.save({
          [proofKey(song.id)]: JSON.stringify(proof),
          ["lyrics:withdrawn:" + song.id]: "null",
        });
    };
  }
  function useLyrics(text: string, fromTimeline = false) {
    if (!text.trim() || (source.trim() && !reviewing && !fromTimeline)) return;
    rejected = false;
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
      ["lyrics:rejected:" + song.id]: "false",
      ["lyrics:timing:" + song.id]: "0",
      ["lyrics:marks:" + song.id]: "[]",
      ["lyrics:cuts:" + song.id]: "{}",
    });
    syncSave(fromTimeline ? "edited" : "discovered", parseLyrics(text));
  }
  function setAutomatic(enabled: boolean) {
    automatic = enabled;
    profile?.save({ autoLyrics: JSON.stringify(automatic) });
    if (automatic) void autoFind();
  }
  let lyricRetry = 0, lyricFailures = 0;
  function retryLyrics() {
    if (!lyricRetry) return;
    clearTimeout(lyricRetry);
    lyricRetry = 0;
    attempted = -1;
    void autoFind();
  }
  function connectionRestored() {
    retryLyrics();
    if (offline && !manualCache && media && !busy) void syncLibrary();
  }
  async function autoFind() {
    const version = revision;
    if (
      rejected ||
      !automatic ||
      reviewing ||
      !media ||
      !playing ||
      audio.paused ||
      pendingLyrics ||
      playedRevision !== version ||
      source.trim() ||
      attempted === version
    )
      return;
    attempted = version;
    if (miss(song)) return;
    finding = true;
    try {
      const job = currentSearch(true);
      const best = firstTitleMatch(await job);
      if (!best && searchJob === job) searchJob = undefined;
      if (
        rejected ||
        !automatic ||
        reviewing ||
        version !== revision ||
        source.trim() ||
        !best
      )
        return;
      useLyrics(best.syncedLyrics?.trim() || best.plainLyrics || "");
    } catch {
      if (version === revision) {
        searchJob = undefined;
        // Provider outages are not negative matches. Keep the normal rate limiter.
        if (automatic && !rejected && !source.trim()) {
          clearTimeout(lyricRetry);
          const delay = [30000, 90000, 300000][Math.min(lyricFailures++, 2)];
          lyricRetry = window.setTimeout(retryLyrics, delay);
        }
      }
    } finally {
      if (version === revision) finding = false;
    }
  }
  import BridgeSettings from "./BridgeSettings.svelte";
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
    manualCache = false,
    offline = false,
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
  import AudioCache from "./AudioCache.svelte";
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
  import Insights from "./Insights.svelte";
  import TagManager from "./TagManager.svelte";
  import {
    cleanTags,
    resolveFilter,
    type Tags,
    type Aliases,
  } from "./personalTags";
  let tagAliases: Aliases = {};
  function savePersonal(next: Tags, aliases: Aliases) {
    tags = next;
    tagAliases = aliases;
    profile?.save({
      tags: JSON.stringify(tags),
      tagAliases: JSON.stringify(tagAliases),
    });
  }
  import TagDialog from "./TagDialog.svelte";
  import {
    hasServerEmotions,
    moodLookup,
    moodInfo,
    type Analysis,
    type Mood,
  } from "./emotions";
  import { Channel } from "@tauri-apps/api/core";
  import { createUpdates } from "./updates";
  function showUpdate(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
  let installedVersion = "";
  const updates = createUpdates({
    check: () => invoke<string | null>("check_update"),
    download: (version, notify) => {
      const progress = new Channel<number>();
      progress.onmessage = notify;
      return invoke<void>("download_update", { version, progress });
    },
    save: async () => {
      pausePlayback();
      checkpoint();
      await profile?.beforeUpdate();
    },
    install: () => invoke<void>("install_update"),
  });
  $: updating =
    $updates.phase === "downloading" || $updates.phase === "installing";
  onMount(() => {
    if (!isTauri()) return;
    void invoke<string>("installed_version")
      .then((v) => (installedVersion = v))
      .catch(() => {});
    const first = window.setTimeout(updates.check, 1500);
    const repeat = window.setInterval(updates.check, 6 * 60 * 60 * 1000);
    return () => {
      clearTimeout(first);
      clearInterval(repeat);
    };
  });
  const mac = navigator.platform.startsWith("Mac");
  const lookupMoods = moodLookup((id) =>
    invoke<string[]>("navidrome_moods", { id }),
  );
  let moodChecked = -1,
    checkingMood = -1;
  async function checkPlaybackMoods() {
    if (offline) return;
    if (!media || checkingMood === revision || moodChecked === revision) return;
    const version = revision,
      track = song,
      owner = profile;
    checkingMood = version;
    moodMessage = "";
    try {
      const remote = await lookupMoods(track);
      if (version !== revision || owner !== profile) return;
      if (hasServerEmotions(remote) && track.moods !== remote) {
        track.moods = remote;
        song = track;
        library = library;
      }
      moodChecked = version;
      if (playing && attemptedMoodSync !== revision) void syncMood("auto");
      scheduleMood();
    } catch {
      if (version === revision)
        moodMessage =
          "Could not check Navidrome tags. Automatic analysis deferred.";
    } finally {
      if (checkingMood === version) checkingMood = -1;
    }
  }
  let installing = false,
    setupStage = "",
    setupError = "",
    checkedAnalyzer = !isTauri();
  async function installAnalyzer() {
    if (installing) return;
    installing = true;
    setupStage = "Starting setup";
    setupError = "";
    try {
      const progress = new Channel<string>();
      progress.onmessage = (stage) => (setupStage = stage);
      await invoke("install_analyzer", { progress });
      available = await invoke<boolean>("emotion_available");
      if (!available) throw Error("Installation incomplete. Please retry.");
      scheduleMood();
    } catch (e) {
      setupError = String(e);
    } finally {
      installing = false;
    }
  }
  let moods: Record<string, Mood> = {},
    available = false,
    autoMood = localStorage.otoMood !== "off",
    guard = localStorage.otoGuard !== "off",
    effectsOn = localStorage.otoEffects !== "off";
  let working = "",
    moodMessage = "",
    attemptMood = -1,
    queuedMood = -1,
    moodTimer = 0;
  $: waitingMood =
    available &&
    autoMood &&
    media &&
    (offline || moodChecked === revision) &&
    !hasServerEmotions(song.moods) &&
    !moods[song.id]?.analysis &&
    (queuedMood === revision || (playing && attemptMood !== revision));
  $: localStorage.otoMood = autoMood ? "on" : "off";
  $: localStorage.otoGuard = guard ? "on" : "off";
  $: localStorage.otoEffects = effectsOn ? "on" : "off";
  $: emotion = moodInfo(moods[song.id], song.moods);
  $: effect = atmosphere && effectsOn ? emotion.effect : "none";
  $: embeddedMoods = new Map(library.map((track) => [track.id, track.moods]));
  $: searchTags = Object.fromEntries(
    [...new Set([...Object.keys(tags), ...Object.keys(moods)])].map((id) => [
      id,
      [...(tags[id] || []), ...moodInfo(moods[id], embeddedMoods.get(id)).tags],
    ]),
  );
  import { emotionPreview, publishEmotions, sameTags } from "./emotionSync";
  let verification = "Local only",
    detail = "",
    run = 0,
    attemptedMoodSync = -1;
  let receipt: string[] | undefined;
  function resetVerification() {
    run++;
    attemptedMoodSync = -1;
    receipt = undefined;
    verification = "Local only";
    detail = "";
  }
  async function syncMood(
    mode: "auto" | "check" | "published",
    reanalyzed = false,
  ) {
    const { id } = song,
      owner = profile,
      m = moods[id];
    if (!owner || !media || !isTauri()) return;
    if (offline) return;
    const tags = moodInfo(m, song.moods).tags;
    if (
      mode === "auto" &&
      (playedRevision !== revision ||
        !uploads.emotions ||
        (!reanalyzed &&
          hasServerEmotions(song.moods) &&
          !m?.added?.length &&
          !m?.removed?.length) ||
        !(m?.added?.length || m?.removed?.length || m?.analysis) ||
        (!tags.length && !m.removed?.length))
    )
      return;
    const token = ++run;
    const active = () => token === run && owner === profile && song.id === id;
    detail = "";
    if (mode === "published") receipt = tags;
    if (mode === "auto") {
      attemptedMoodSync = revision;
      verification = "Syncing...";
      try {
        const preview = await emotionPreview(id, tags);
        if (!active() || !uploads.emotions) return;
        if (!sameTags(preview.current.emotions, tags)) {
          if (
            preview.current.emotions.some(
              (t) => !tags.includes(t) && !m.removed?.includes(t),
            )
          )
            throw Error(
              "The file has additional emotions. Review them with Sync emotions.",
            );
          await publishEmotions(preview);
          if (!active()) return;
        }
        receipt = tags;
      } catch (e) {
        if (active()) {
          verification = "Sync failed";
          detail = String(e);
        }
        return;
      }
    }
    const saved = receipt && sameTags(receipt, tags);
    verification = "Checking...";
    for (const delay of saved ? [0, 1500, 3000, 6000, 12000, 25000] : [0]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (!active()) return;
      try {
        const remote = await invoke<string[]>("navidrome_moods", { id });
        if (!active()) return;
        const actual = moodInfo({}, remote).tags;
        if (
          (tags.length || saved || m?.removed?.length) &&
          sameTags(actual, tags)
        ) {
          verification = "Verified in Navidrome";
          detail = "";
          return;
        }
        verification = saved
          ? "Waiting for scan"
          : actual.length
            ? "Tags differ"
            : "Local only";
        detail = saved
          ? "File saved. Tap the tick after Navidrome scans the song."
          : "";
      } catch {
        if (!active()) return;
        verification = "Check failed";
        detail =
          (saved ? "File saved. " : "") +
          "Could not read emotions from Navidrome. Tap to retry.";
      }
    }
  }
  function saveMood(id: string, m: Mood) {
    moods = { ...moods, [id]: m };
    profile?.save({ ["emotion:" + id]: JSON.stringify(m) });
  }
  function scheduleMood(delay = 3200) {
    if (
      !available ||
      !autoMood ||
      !media ||
      (!offline && moodChecked !== revision) ||
      hasServerEmotions(song.moods) ||
      moods[song.id]?.analysis
    ) {
      clearTimeout(moodTimer);
      moodTimer = 0;
      queuedMood = -1;
      return;
    }
    if (attemptMood === revision) return;
    if (queuedMood === revision) {
      if (!working) void analyzeMood(false);
      return;
    }
    if (!playing || moodTimer) return;
    const version = revision;
    moodTimer = window.setTimeout(() => {
      moodTimer = 0;
      if (version !== revision || !playing) return;
      queuedMood = version;
      scheduleMood();
    }, delay);
  }
  async function analyzeMood(manual: boolean) {
    if (
      working ||
      !media ||
      !available ||
      !profile ||
      (!manual &&
        (!autoMood ||
          (!offline && moodChecked !== revision) ||
          hasServerEmotions(song.moods) ||
          queuedMood !== revision ||
          moods[song.id]?.analysis))
    )
      return;
    clearTimeout(moodTimer);
    moodTimer = 0;
    queuedMood = -1;
    const id = song.id,
      owner = profile,
      version = revision;
    working = id;
    moodMessage = "";
    attemptMood = version;
    let delay = 3200;
    try {
      const analysis = await invoke<Analysis>("analyze_emotion", {
        id,
        guard: !manual && guard,
        cachedOnly: offline,
      });
      if (owner === profile) {
        saveMood(id, { ...moods[id], analysis });
        if (song.id === id) void syncMood("auto", manual);
      }
    } catch (e) {
      if (owner === profile && version === revision) {
        if (String(e) === "System busy") {
          moodMessage = "System busy · retrying in 30 seconds";
          attemptMood = -1;
          delay = 30000;
        } else moodMessage = String(e);
      }
    } finally {
      working = "";
      scheduleMood(delay);
    }
  }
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
  $: timedRows = lyrics
    .map((l, i) => ({ ...l, index: i, parts: readings?.lines[i] }))
    .filter((l) => l.time >= 0);
  $: visibleCues = timedRows.filter(
    (l) =>
      l.index >= Math.max(0, current - 6) && l.index < Math.max(0, current) + 7,
  );
  $: cueIndex = visibleCues.findIndex((l) => l.index === current);
  $: furiganaCues = readings
    ? visibleCues.map((l) => cueReadings(l.text, l.parts))
    : undefined;
  function saveTiming() {
    profile?.save({
      ["lyrics:timing:" + song.id]: JSON.stringify(timing),
      ["lyrics:cuts:" + song.id]: JSON.stringify(cuts),
      ["lyrics:" + song.id]: source,
    });
    savedTiming = timing;
    savedCuts = cuts;
    syncSave("edited", lyrics);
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
  import {
    collectionAlbum,
    weeklyMixes,
    monday,
    type Weekly,
    type Suggestion,
    mix,
    presetLabels,
    type PresetRules,
  } from "./library";
  const emptyRules: PresetRules = { include: "", exclude: "", all: false };
  let rules: Record<string, PresetRules> = {},
    draft = { ...emptyRules },
    editingMix = "",
    words = "";

  let recommend = false,
    pickingAlbums = true,
    needle = "",
    pickPage = 1;
  let weekly: Weekly | undefined,
    expanded = "",
    copying = "",
    today = Date.now();
  function persistWeek(value: Weekly) {
    weekly = value;
    profile?.save({ weeklyMixes: JSON.stringify(value) });
    expanded = "";
  }
  function refreshWeek(manual = false, saved = personal) {
    if (!profile || busy || !recommend || !library.length) return;
    persistWeek(
      weeklyMixes(
        library,
        searchTags,
        profile.recent,
        Date.now(),
        saved,
        weekly,
        manual,
      ),
    );
  }
  function dismiss(id: string) {
    if (weekly)
      persistWeek({
        ...weekly,
        items: weekly.items.filter((x) => x.id !== id),
        hidden: [...weekly.hidden, id],
      });
  }
  function copySuggestion(item: Suggestion, edit: boolean) {
    resetDraft();
    draft = { ...item.rules };
    preset = item.name;
    copying = item.id;
    if (item.rules.history) presetMode = "Discovery";
    if (edit || Object.hasOwn(presets, preset)) void showBuilder();
    else storeMix();
  }
  $: if (
    recommend &&
    !offline &&
    !busy &&
    profile &&
    library.length &&
    (!weekly ||
      weekly.week !== monday(today) ||
      Math.abs(library.length - weekly.size) >= Math.max(10, weekly.size * 0.2))
  )
    refreshWeek(false, personal);
  $: suggestions =
    recommend && weekly
      ? weekly.items
          .map((item) => ({
            ...item,
            tracks: mix(
              library,
              "",
              searchTags,
              resolveFilter(item.rules, tagAliases),
              profile?.recent,
              Date.now(),
            ),
          }))
          .filter((x) => x.tracks.length)
      : [];
  $: personal = [
    ...presetEntries.map(([name, q]) => ({
      name,
      id: rules[name]?.id || "saved:" + name,
      keywords: [q, rules[name]?.include].filter(Boolean).join(" "),
      tracks: mix(
        library,
        q,
        searchTags,
        resolveFilter(rules[name], tagAliases),
        profile?.recent,
        Date.now(),
      ),
      mode: Object.hasOwn(overrides, name) ? overrides[name] : prefs.mode,
    })),
  ];
  $: catalog = [
    ...personal,
    ...suggestions.map(({ rules: filter, ...x }) => ({
      ...x,
      keywords:
        x.keywords +
        (/\b(calm|chill|peaceful|mellow|soft)\b/i.test(x.keywords)
          ? " relaxing"
          : ""),
      mode: filter.history ? ("Discovery" as Mode) : prefs.mode,
    })),
  ];
  $: if (isTauri())
    void invoke("publish_presets", {
      items: catalog.map(({ tracks, ...info }) => ({
        ...info,
        count: tracks.length,
      })),
    }).catch(console.warn);
  import {
    searchLibrary as lookupMusic,
    selection,
    type Request as LibraryRequest,
  } from "./libraryControl";
  let repeatOne = false;
  function libraryCommand(req: LibraryRequest) {
    if (busy || !profile || !media) return { error: "Library unavailable" };
    if (req.action === "queueControl") {
      switch (req.control) {
        case "replay":
          load(pos, true);
          break;
        case "repeatOne":
          repeatOne = true;
          if (audio.paused) void play();
          break;
        case "repeatAll":
          repeatOne = false;
          repeat = true;
          break;
        case "repeatOff":
          repeatOne = repeat = false;
          break;
        case "shuffleOn":
          if (!shuffled) flip("True Random");
          break;
        case "shuffleOff":
          if (shuffled) flip();
          break;
        default:
          return { error: "Unknown queue control" };
      }
      checkpoint();
      publish();
      return { ok: true, revision, repeatOne, repeat, shuffled };
    }
    const matches = lookupMusic(
      req,
      library,
      searchTags,
      (t) =>
        profile?.docs["lyrics:rejected:" + t.id] === "true"
          ? ""
          : profile?.docs["lyrics:" + t.id] || profile?.docs["lyrics:remote:" + t.id] || "",
      furigana ? searchReadings : undefined,
    );
    if (req.action === "searchLibrary")
      return {
        matches: matches.map(({ tracks, ...info }) => ({
          ...info,
          count: tracks.length,
        })),
      };
    const choice = matches.find((m) => m.id === req.id);
    if (!choice || !choice.tracks.length) return { error: "Selection changed" };
    const result = selection(choice, library, req.mode);
    queueSource =
      choice.kind === "library" || result.original === library ? {} : null;
    original = result.original;
    queue = result.queue;
    context =
      choice.kind === "artist"
        ? "Artists"
        : choice.kind === "album"
          ? "Albums"
          : "Songs";
    shuffled = result.random;
    queueMode = "True Random";
    repeatOne = false;
    if (req.mode === "only") repeat = false;
    go("Now Playing");
    load(result.index, true);
    return { queued: choice.id, revision, shuffled, count: queue.length };
  }
  function playMix(id: string) {
    const item = catalog.find((x) => x.id === id);
    if (item?.tracks.length && !busy)
      choose(item.tracks, 0, true, "Songs", item.mode, { preset: id });
  }
  $: sourceKey = pickingAlbums ? ("albums" as const) : ("songs" as const);
  $: chosenIds = draft[sourceKey] || [];
  $: choices =
    page === "Presets"
      ? Array.from(
          new Map(
            library
              .filter((t) => !pickingAlbums || t.album)
              .map((t) => [
                pickingAlbums ? collectionAlbum(t) : t.id,
                (pickingAlbums ? t.album : t.title) +
                  " - " +
                  (pickingAlbums ? t.albumArtist || t.artist : t.artist),
              ]),
          ).entries(),
        ).filter(([, text]) =>
          text.toLowerCase().includes(needle.trim().toLowerCase()),
        )
      : [];
  $: pickPage = Math.max(1, Math.min(pickPage, Math.ceil(choices.length / 6)));
  function toggleChoice(id: string) {
    draft = {
      ...draft,
      [sourceKey]: chosenIds.includes(id)
        ? chosenIds.filter((x) => x !== id)
        : [...chosenIds, id],
    };
  }
  $: selectedMode =
    activePreset && Object.hasOwn(overrides, activePreset)
      ? overrides[activePreset]
      : prefs.mode;
  $: visibleLibrary = activePreset
    ? mix(
        library,
        presets[activePreset],
        searchTags,
        resolveFilter(rules[activePreset], tagAliases),
        profile?.recent,
        Date.now(),
      )
    : library;
  $: preview =
    page === "Presets"
      ? mix(
          library,
          words,
          searchTags,
          resolveFilter(draft, tagAliases),
          profile?.recent,
          Date.now(),
        )
      : [];
  $: labels =
    page === "Presets"
      ? Array.from(
          new Set(library.flatMap((t) => presetLabels(t, searchTags))),
        ).sort()
      : [];
  $: duplicate =
    preset.trim() !== editingMix && Object.hasOwn(presets, preset.trim());
  let buildingMix = false;
  async function showBuilder() {
    buildingMix = true;
    await tick();
    const input = document.querySelector<HTMLInputElement>("#presetName");
    input?.focus({ preventScroll: true });
    input?.closest("section")?.scrollTo(0, 0);
  }
  function resetDraft() {
    copying = "";
    buildingMix = false;
    preset = editingMix = words = presetMode = "";
    draft = { ...emptyRules };
    needle = "";
    pickPage = 1;
  }
  function storeMix(remove?: string) {
    if (remove || editingMix) {
      const key = remove || editingMix;
      delete presets[key];
      delete overrides[key];
      delete rules[key];
    }
    if (!remove) {
      const name = preset.trim();
      presets = { ...presets, [name]: words.trim() };
      rules = {
        ...rules,
        [name]: {
          ...draft,
          id:
            draft.id ||
            (editingMix ? "saved:" + editingMix : crypto.randomUUID()),
        },
      };
      if (presetMode) overrides = { ...overrides, [name]: presetMode };
    }
    presets = { ...presets };
    rules = { ...rules };
    overrides = { ...overrides };
    profile?.save({
      presets: JSON.stringify(presets),
      overrides: JSON.stringify(overrides),
      presetRules: JSON.stringify(rules),
    });
    if (!remove && copying) dismiss(copying);
    if (!remove || editingMix === remove) resetDraft();
  }
  function openMix(name: string) {
    go("Library");
    activePreset = name;
    browser?.reset("Songs", "");
  }

  let queueSource: QueueSource | null = {};
  let syncMinutes = 30,
    syncTimer = 0,
    syncingLibrary = false,
    syncError = "";
  let lastSync: Date | undefined,
    addedSongs = 0;

  let nextRefresh = 0;
  function catchUpSync() {
    if (
      document.visibilityState === "visible" &&
      nextRefresh &&
      Date.now() >= nextRefresh
    )
      void syncLibrary();
  }
  function scheduleSync() {
    clearTimeout(syncTimer);
    const delay = offline ? (manualCache ? 0 : 60000) : syncMinutes * 60000;
    nextRefresh = media && delay ? Date.now() + delay : 0;
    if (nextRefresh) syncTimer = window.setTimeout(syncLibrary, delay);
  }
  function setSyncMinutes(value: string) {
    syncMinutes = refreshMinutes(Number(value));
    profile?.save({ libraryInterval: JSON.stringify(syncMinutes) });
    scheduleSync();
  }
  function rememberDates(owner: Profile, tracks: Track[]) {
    const previous = owner.read("firstSeen");
    const dates = JSON.stringify(markFirstSeen(tracks, previous, Date.now()));
    if (owner.docs.firstSeen !== dates) owner.save({ firstSeen: dates });
  }
  function extendQueue(added?: Set<string>) {
    const pool = candidates(queueSource, context, library, catalog, searchTags);
    const merged = mergeQueue(
      queue,
      original,
      pos,
      library,
      added ? pool.filter((t) => added.has(t.id)) : pool,
      shuffled ? queueMode : null,
      prefs.gap,
      (list) => planned(list, queueMode, song),
    );
    original = merged.original;
    queue = merged.queue;
    checkpoint();
  }
  import { offlineMoods, queueExtras, serverLyrics } from "./queueExtras";
  let queueSearch = false, queueAnalysis = false;
  let downloadingQueue = false,
    stoppingQueue = false,
    downloadReady = 0,
    downloadTotal = 0,
    downloadPhase = "",
    downloadNote = "";

  function addOfflineMoods(owner: Profile, tracks: Track[]) {
    for (const track of tracks) {
      const tags = offlineMoods(owner, track);
      if (tags?.length) track.moods = tags;
    }
  }

  type OfflineReport = {
    deferred?: boolean; scanned: number; downloaded: number; updates: string[]; details: string[];
    waiting: number; removed: number; reclaimed: number;
  };
  let syncReport: OfflineReport | undefined, statusIssue = "";
  let updateSongs = true, updateDetails = true, removeDeleted = false;
  async function checkOffline(completed: string[] = [], stamp = 0, reset = false) {
    const base = media;
    if (!base || !isTauri()) return;
    try {
      const data = await invoke<OfflineReport>("offline_status", {
        media: base, active: song?.id || null, completed, stamp, reset,
      });
      if (base !== media) return;
      syncReport = data;
      statusIssue = "";
    } catch (e) {
      if (base === media) statusIssue = String(e);
    }
  }
  function needsDownloads() {
    return mirrorAudio || mirrorDetails ||
      (updateSongs && !!syncReport?.updates.length) ||
      (updateDetails && !!syncReport?.details.length);
  }

  let mirrorAudio = false, mirrorDetails = false, idleDownloads = false;
  let autoDownloadTimer = 0, autoStatus = "", autoRunning = false;
  function scheduleDownloads(delay = 2500) {
    clearTimeout(autoDownloadTimer);
    autoStatus = "";
    if (!profile || offline || !media || !needsDownloads()) return;
    autoStatus = idleDownloads ? "Waiting for five minutes of inactivity." : "Checking for missing downloads…";
    autoDownloadTimer = window.setTimeout(async () => {
      if (offline || !media || !profile || !needsDownloads()) return;
      if (busy || updating || syncingLibrary || downloadingQueue) {
        scheduleDownloads(15000);
        return;
      }
      await downloadQueue(true);
    }, delay);
  }

  function saveDownloads() {
    profile?.save({"offline:automatic": JSON.stringify({mirrorAudio, mirrorDetails, idleDownloads, updateSongs, updateDetails, removeDeleted})});
    if (autoRunning) stoppingQueue = true;
    scheduleDownloads();
  }

  async function downloadQueue(background = false) {
    if (downloadingQueue || offline || !media || !profile) return;
    const base = media, owner = profile, albumArt = covers;
    const updates = new Set(syncReport?.updates);
    const changed = new Set(syncReport?.details);
    const stamp = syncReport?.scanned || 0;
    const completed: string[] = [];
    const allowAudio = (id: string) => !background || (updates.has(id) ? updateSongs : mirrorAudio);
    const allowDetails = (id: string) => !background || mirrorDetails || (updateDetails && changed.has(id));
    const pool = background ? library.filter(t => allowAudio(t.id) || allowDetails(t.id)) : queue;
    const tracks = new Map(pool.map(t => [t.id, t]));
    if (!tracks.size) return;
    const ids = [...tracks.keys()];
    const audioEnabled = ids.some(allowAudio);
    const detailsEnabled = ids.some(allowDetails);
    const active = () => !stoppingQueue && media === base && !offline && owner === profile;
    let idlePaused = false, nextIdleCheck = 0;
    async function ready() {
      if (!active()) return false;
      if (background && idleDownloads && Date.now() >= nextIdleCheck) {
        const idle = await invoke<boolean>("download_idle");
        if (!active()) return false;
        if (!idle) {
          idlePaused = true;
          return false;
        }
        nextIdleCheck = Date.now() + 3000;
      }
      return active();
    }
    autoRunning = background;
    if (background) autoStatus = "";
    downloadingQueue = true;
    stoppingQueue = false;
    downloadPhase = "Audio";
    downloadTotal = ids.length;
    downloadReady = 0;
    downloadNote = "";
    let saved = 0, errors = 0, audioError = "";
    try {
      if (!(await ready())) return;
      const prepare = (batch: string[], pinnedOnly: boolean) =>
        invoke<{ missing: string[]; generation: number }>("queue_download",
          { media: base, ids: batch, generation: null, pinnedOnly });
      const audioIds = ids.filter(allowAudio);
      const detailsOnly = ids.filter(id => !allowAudio(id));
      const { missing, generation } = await prepare(audioEnabled ? audioIds : detailsOnly, !audioEnabled);
      const absentAudio = audioEnabled && detailsOnly.length ? (await prepare(detailsOnly, true)).missing : [];
      const missingSet = new Set(missing);
      const pending = new Set([...missingSet, ...absentAudio]);
      saved = downloadReady = ids.length - pending.size;
      if (audioEnabled) for (const id of missing) {
        if (!(await ready())) break;
        try {
          const ok = await invoke<boolean>("queue_download", { media: base, ids: [id], generation });
          if (ok) {
            pending.delete(id);
            saved++;
          }
          downloadReady++;
        } catch (e) {
          audioError = String(e);
          break;
        }
      }
      const failures = audioIds.filter(id => pending.has(id)).length;
      const audioSummary = audioError || (failures ? failures + " audio failed" : "Ready offline");
      if (!detailsEnabled || idlePaused || !active() || !saved) {
        downloadNote = stoppingQueue ? "Stopped" : !audioEnabled && !saved ? "No saved songs yet." : audioSummary;
        return;
      }
      downloadPhase = "Details";
      downloadReady = 0;
      downloadTotal = ids.filter(id => allowDetails(id) && !pending.has(id)).length;

      let target: Promise<string> | undefined;
      async function bridgeTarget() {
        const config = await invoke<{url:string;prefix:string} | null>("bridge_config", {config:null,forget:false});
        if (!config) throw Error("Connect Oto Bridge first.");
        return JSON.stringify([config.url, config.prefix]);
      }
      const fill = queueExtras(owner, {
        active,
        cover: (id,refresh) => invoke("queue_cover", {media:base, generation, id,refresh}),
        lyrics: id => invoke("lyrics", {id}),
        moods: lookupMoods,
        reading: furigana && uploads.furigana ? async key => {
          target ??= bridgeTarget();
          return invoke("bridge_metadata", {target: await target, metadata:key});
        } : undefined,
        search: queueSearch ? async track => {
          if (miss(track)) return "";
          const match = firstTitleMatch(await automaticSearch(track, active));
          return match?.syncedLyrics?.trim() || match?.plainLyrics || "";
        } : undefined,
        analyze: queueAnalysis && available ? async id => {
          if (working || moods[id]?.analysis) return;
          working = id;
          try {
            const analysis = await invoke<Analysis>("analyze_emotion", {id, guard, cachedOnly:true});
            if (owner === profile && !moods[id]?.analysis) saveMood(id, {...moods[id], analysis});
          } finally {
            if (working === id) working = "";
          }
        } : undefined,
      });
      const absent = new Map<string,number>();
      const options = JSON.stringify([queueSearch, queueAnalysis && available, furigana, uploads.furigana]);
      for (const [id,track] of tracks) {
        if (pending.has(id) || !allowDetails(id)) continue;
        const refresh = changed.has(id) && (!background || updateDetails);
        if (!(await ready())) break;
        const key = "offline:retry:" + id;
        const retry = owner.read(key);
        if (background && !refresh && retry?.options === options && retry.after > Date.now() && !missingSet.has(id)) {
          for (const name of retry.gaps || []) absent.set(name, (absent.get(name) || 0) + 1);
          downloadReady++;
          continue;
        }
        const result = await fill(track, coverIds(track, albumArt), refresh);
        if (refresh && active() && !result.errors) completed.push(id);
        for (const name of result.absent) absent.set(name,(absent.get(name) || 0)+1);
        if (active() && (result.absent.length || retry)) {
          // Do not repeat unsuccessful provider lookups on every library refresh.
          owner.save({[key]: JSON.stringify(result.absent.length ? {
            options, gaps: result.absent, after: Date.now() + (result.errors ? 3600000 : 86400000),
          } : null)});
        }
        errors += result.errors;
        downloadReady++;
      }
      await owner.flush();
      const gaps = Array.from(absent, ([key,n]) => key + " " + n).join(", ");
      downloadNote = stoppingQueue ? "Stopped" : [
        audioSummary,
        gaps && "Missing: " + gaps,
        errors && errors + " lookup errors",
      ].filter(Boolean).join(" · ");
    } catch (e) {
      downloadNote = String(e);
    } finally {
      if (owner === profile && media === base && (!idlePaused || completed.length)) {
        await owner.flush();
        await checkOffline(completed,stamp);
      }
      const count = audioEnabled ? saved + " / " + ids.length : String(saved);
      downloadNote = count + " saved · " + downloadNote;
      downloadingQueue = stoppingQueue = autoRunning = false;
      if (background) {
        if (idlePaused) scheduleDownloads(30000);
        else if (!autoStatus) autoStatus = downloadNote;
        downloadNote = "";
      }
    }
  }


  async function useCachedSongs() {
    if (!media || busy || syncingLibrary || offline || downloadingQueue || !profile) return;
    busy = true;
    syncError = "";
    try {
      const tracks = await invoke<Track[]>("offline_library");
      checkpoint();
      manualCache = true;
      offline = true;
      scheduleDownloads();
      scheduleSync();
      savedQueue = undefined;
      clearTimeout(moodTimer);
      moodTimer = 0;
      queuedMood = -1;
      prepared = undefined;
      addOfflineMoods(profile, tracks);
      library = tracks;
      const ids = new Set(tracks.map(t => t.id));
      if (ids.has(song.id)) {
        const byId = new Map(tracks.map(t => [t.id, t]));
        const local = (t: Track) => byId.get(t.id) || t;
        queue = queue.filter(t => ids.has(t.id)).map(local);
        original = original.filter(t => ids.has(t.id)).map(local);
        song = local(song);
        scheduleMood();
        if (!source && !rejected) loadLyrics(revision);
        pos = queue.findIndex(t => t.id === song.id);
        queuePage = Math.floor(pos / queueSize) + 1;
        checkpoint();
      } else {
        pausePlayback();
        queue = original = tracks;
        shuffled = false;
        context = "Songs";
        queueSource = {};
        load(0, false);
      }
      go("Library");
    } catch (e) {
      syncError = String(e);
    } finally {
      busy = false;
    }
  }

  async function syncLibrary() {
    const owner = profile,
      session = media;
    if (!owner || !session || syncingLibrary) return;
    if (busy || updating) {
      scheduleSync();
      return;
    }
    syncingLibrary = true;
    syncError = "";
    clearTimeout(syncTimer);
    try {
      await owner.flush();
      const data = await invoke<{ songs: Track[]; cacheFailed: boolean }>(
        "refresh_library", {active:song?.id || null},
      );
      if (owner !== profile || session !== media) return;
      const returning = offline;
      offline = false;
      if (returning) {
        manualCache = false;
        if (!reviewing && !rejected && !source.trim() && !finding) loadLyrics(revision);
        else if (pendingUpload) publishOnPlayback();
        if (playing) void checkPlaybackMoods();
        savedQueue = undefined;
        // Preserve the current playback position while restoring the online order.
        const saved = owner.read("order");
        const byId = new Map(data.songs.map(t => [t.id, t]));
        const resolve = (ids: string[]) => ids.map(id => byId.get(id)).filter((t): t is Track => !!t);
        if (Array.isArray(saved?.order) && saved.order.includes(song.id) && byId.has(song.id)) {
          queue = resolve(saved.order);
          shuffled = Array.isArray(saved.original);
          original = shuffled ? resolve(saved.original) : queue;
          pos = queue.findIndex(t => t.id === song.id);
          queuePage = Math.floor(pos / queueSize) + 1;
          const state = owner.read("resume");
          queueSource = state?.queueSource ?? null;
          if (modes.includes(state?.queueMode)) queueMode = state.queueMode;
          context = state?.context || "Songs";
        }
      }
      const known = new Set((returning ? queue : library).map((t) => t.id));
      const added = new Set(
        data.songs.filter((t) => !known.has(t.id)).map((t) => t.id),
      );
      rememberDates(owner, data.songs);
      library = data.songs;
      // Wait until preset membership and filters reflect the new library.
      await tick();
      if (owner !== profile || session !== media) return;
      extendQueue(added);
      addedSongs = returning ? 0 : added.size;
      lastSync = new Date();
      await checkOffline();
      scheduleDownloads();
      if (data.cacheFailed)
        syncError =
          "Library refreshed, but the local cache could not be updated.";
    } catch (e) {
      if (owner === profile) syncError = "Sync failed. " + String(e);
    } finally {
      syncingLibrary = false;
      scheduleSync();
    }
  }
  function configure(next: Preferences) {
    prefs = next;
    profile?.save({ playback: JSON.stringify(prefs) });
  }
  function useProfile(next: Profile) {
    profile = next;
    const storedUploads = next.read("uploadOptions");
    uploads = {
      discovered: storedUploads?.discovered === true,
      emotions: storedUploads?.emotions === true,
      furigana: storedUploads?.furigana === true,
      edited: storedUploads?.edited === true,
    };
    furigana = next.read("jp:enabled") === true;
    automatic = next.read("autoLyrics") === true;
    prepareLyrics = next.read("prepareLyrics") === true;
    prepareMood = next.read("prepareMood") === true;
    const downloads = next.read("offline:automatic");
    updateSongs = downloads?.updateSongs !== false;
    updateDetails = downloads?.updateDetails !== false;
    removeDeleted = downloads?.removeDeleted === true;
    mirrorAudio = downloads?.mirrorAudio === true;
    mirrorDetails = downloads?.mirrorDetails === true;
    idleDownloads = downloads?.idleDownloads === true;
    queueSearch = next.read("offline:search") === true;
    queueAnalysis = next.read("offline:analysis") === true;
    prepared = undefined;
    prefs = preferences(next.read("playback") || {});
    tags = next.read("tags") || {};
    tagAliases = next.read("tagAliases") || {};
    moods = Object.fromEntries(
      Object.keys(next.docs)
        .filter((k) => k.startsWith("emotion:"))
        .map((k) => [k.slice(8), next.read(k)]),
    );
    moodMessage = "";
    attemptMood = -1;
    resetDraft();
    weekly = next.read("weeklyMixes") || undefined;
    expanded = "";
    recommend = next.read("recommend") === true;
    rules = next.read("presetRules") || {};
    presets = next.read("presets") || {};
    let migrated = false;
    for (const name of Object.keys(presets)) {
      if (!rules[name]?.id) {
        rules = {
          ...rules,
          [name]: {
            ...emptyRules,
            ...(Object.hasOwn(rules, name) ? rules[name] : {}),
            id: crypto.randomUUID(),
          },
        };
        migrated = true;
      }
    }
    if (migrated) next.save({ presetRules: JSON.stringify(rules) });
    overrides = next.read("overrides") || {};
    activePreset = "";
    presetMode = "";
    context = "Songs";
    queueSource = {};
    queueMode = prefs.mode;
    shuffled = false;
    savedQueue = undefined;
    repeatOne = repeat = false;
    audio.volume = volume = 0.55;
    recover();
  }
  function checkpoint(force = true) {
    if (!profile) return;
    const second = Math.floor(time);
    if (!force && second === lastSecond) return;
    lastSecond = second;
    const changes: Record<string, string> = {
      [offline ? "offlineResume" : "resume"]: JSON.stringify({
        id: song.id,
        time,
        repeat,
        volume: audio.volume,
        queueMode,
        queueSource,
        context,
      }),
    };
    if (savedQueue !== queue) {
      changes[offline ? "offlineOrder" : "order"] = JSON.stringify({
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
      const local = offline && profile?.read("offlineResume");
      const state = local || profile?.read("resume");
      if (state && library.some((t) => t.id === state.id)) {
        const saved = profile?.read(local ? "offlineOrder" : "order");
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
          queueSource =
            state.queueSource === undefined
              ? list.length === library.length && context === "Songs"
                ? {}
                : null
              : state.queueSource;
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
  // Media element properties are not reactive. A paused reload may never
  // advance currentTime, so listen for duration updates independently.
  let measuredDuration = 0;
  const editedAudio = new Map<string, number>();
  function readDuration() {
    measuredDuration = audio.readyState >= 1 && Number.isFinite(audio.duration)
      ? audio.duration : 0;
  }
  $: duration = measuredDuration || song.duration || 0;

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
  import { mediaKey, webTransport, type Command } from "./mediaKeys";
  function transport(action: Command) {
    if (!audio || busy || !queue.length) return;
    switch (action) {
      case "play":
        if (!wantPlayback) void play();
        break;
      case "pause":
        pausePlayback();
        break;
      case "toggle":
        toggle();
        break;
      case "stop":
        pausePlayback();
        audio.onloadedmetadata = null;
        seek(0);
        break;
      case "next":
        step(1);
        break;
      case "previous":
        step(-1);
        break;
    }
  }
  const windowsKeys = isTauri() && navigator.platform.startsWith("Win");
  let directKeys = false,
    changingKeys = false,
    keyWarning = "";
  async function configureKeys(enabled: boolean | null) {
    changingKeys = true;
    try {
      const [active, unavailable] = await invoke<[boolean, string[]]>(
        "direct_keys",
        { enabled },
      );
      directKeys = active;
      keyWarning = unavailable.length
        ? "Already reserved by another app: " + unavailable.join(", ")
        : "";
    } catch {
      keyWarning = "Windows shortcuts could not be registered.";
    } finally {
      changingKeys = false;
    }
  }
  let usingWebTransport = false;
  function syncMediaKeys(track: Track, active: boolean) {
    const info = {
      title: track.title,
      artist: track.artist,
      album: track.album || "",
    };
    if (
      !usingWebTransport &&
      isTauri() &&
      navigator.platform.startsWith("Win")
    ) {
      void invoke("media_keys", { ...info, playing: active }).catch(() => {
        usingWebTransport = true;
        syncMediaKeys(song, playing);
      });
      return;
    }
    if (!usingWebTransport) usingWebTransport = true;
    if (!navigator.mediaSession) return;
    webTransport(transport);
    if (typeof MediaMetadata !== "undefined")
      navigator.mediaSession.metadata = new MediaMetadata(info);
    navigator.mediaSession.playbackState = active ? "playing" : "paused";
  }
  $: if (playedRevision >= 0 || (media && !busy)) syncMediaKeys(song, playing);
  function shortcut(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.repeat) return;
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
    if (fullLyrics && p !== "Now Playing") void setScreen(false);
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
  // Only prefetch a stable queue. Never start lyrics, analysis or history for these tracks.
  let prefetchTimer = 0,
    prefetchEpoch = 0;
  function planDownloads(base: string, ids: string[]) {
    const epoch = ++prefetchEpoch;
    clearTimeout(prefetchTimer);
    if (!base || !ids.length || !isTauri()) return;
    prefetchTimer = window.setTimeout(async () => {
      for (const id of ids) {
        if (epoch !== prefetchEpoch || !wantPlayback || audio.paused) return;
        await invoke("prefetch_audio", { media: base, id }).catch(() => false);
      }
    }, 2000);
  }
  $: planDownloads(
    playing && wantPlayback && !busy && !offline && !downloadingQueue ? media : "",
    upcomingAudio(
      queue,
      pos,
      repeatOne,
      repeat && !(shuffled && prefs.reshuffle),
    ),
  );

  function logPlayback(reason: string) {
    if (media && isTauri())
      void invoke("playback_event", {
        reason,
        seconds: Math.max(0, Math.floor(time || 0)),
        attempt: retries,
      }).catch(() => {});
  }
  const streamFailure =
    "Audio unavailable. Press Play to retry from this position.";
  const offlineFailure =
    "Offline playback stopped. Press Play to retry from this position.";
  let wantPlayback = false,
    retries = 0,
    retryTimer = 0,
    stallTimer = 0,
    playbackEpoch = 0,
    pauseTimer = 0,
    retryMessage = "",
    stableTimer = 0;

  function cancelRecovery() {
    playbackEpoch++;
    wantPlayback = false;
    clearTimeout(pauseTimer);
    clearTimeout(retryTimer);
    clearTimeout(stallTimer);
    clearTimeout(stableTimer);
    retryTimer = stallTimer = stableTimer = retries = 0;
    retryMessage = "";
  }
  function pausePlayback() {
    cancelRecovery();
    audio.pause();
  }
  function watchBuffer() {
    if (!media || !wantPlayback || stallTimer || retryTimer) return;
    clearTimeout(stableTimer);
    stallTimer = window.setTimeout(() => {
      stallTimer = 0;
      if (audio.readyState < 3 && !audio.ended) recoverAudio("stall");
    }, 12000);
  }
  function recoverAudio(reason = "error") {
    if (!wantPlayback || retryTimer || audio.ended) return;
    clearTimeout(stallTimer);
    clearTimeout(stableTimer);
    stallTimer = 0;
    const code = audio.error?.code;
    logPlayback(
      code
        ? ["error", "abort", "network", "decode", "source"][code] || reason
        : reason,
    );
    // A WebView decoder error can be transient. Never delete a download
    // in response to a media event (which may even belong to the last song).
    if (!media || retries >= 4) {
      logPlayback("failed");
      pausePlayback();
      error = offline ? offlineFailure : streamFailure;
      return;
    }
    const delay = (offline ? [250, 750, 1500, 3000] : [1000, 2500, 5000, 10000])[retries++];
    retryMessage = (offline ? "Retrying local playback… " : "Reconnecting audio… ") + retries + " of 4";
    retryTimer = window.setTimeout(() => {
      retryTimer = 0;
      if (!wantPlayback) return;
      resumeStream();
      void play();
    }, delay);
  }
  function resumeStream() {
    const position = time;
    audio.onloadedmetadata = () => {
      audio.onloadedmetadata = null;
      if (position > 0) seek(position);
    };
    // Open a fresh loopback request even if the WebView cached a failure.
    if (media)
      audio.src = media + "/audio/" + encodeURIComponent(song.id) + "?retry=" + Date.now();
    audio.load();
  }
  async function play() {
    if (retryTimer) return;
    const failed = error === streamFailure || error === offlineFailure;
    if (!wantPlayback && (audio.error || failed))
      resumeStream();
    if (failed) error = "";
    wantPlayback = true;
    const epoch = playbackEpoch;
    watchBuffer();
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
      if (epoch !== playbackEpoch || !wantPlayback) return;
      await audio.play();
    } catch (e) {
      if (epoch !== playbackEpoch || (e as Error).name === "AbortError") return;
      if (audio.error && media) recoverAudio();
      else if (wantPlayback) {
        cancelRecovery();
        error = "Playback failed. Check your connection or try another track.";
      }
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
          if (action.startsWith("library:")) {
            const { ticket, body, deadline } = JSON.parse(action.slice(8));
            if (Date.now() > deadline) continue;
            let result;
            try {
              result = libraryCommand(body);
            } catch {
              result = { error: "Library request failed" };
            }
            await invoke("library_reply", { ticket, result }).catch(() => {});
            continue;
          }
          if (retry && !media) continue;
          if (action.startsWith("preset:")) {
            playMix(action.slice(7));
            continue;
          }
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
            case "pause":
            case "stop":
            case "toggle":
            case "next":
            case "previous":
              transport(action);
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
    if (audio.paused && !wantPlayback) play();
    else pausePlayback();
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
    source: QueueSource | null = null,
  ) {
    queueSource =
      source && activePreset && !source.preset
        ? {
            ...source,
            preset: rules[activePreset]?.id || "saved:" + activePreset,
          }
        : source;
    repeatOne = false;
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
  let audioNotice = "";
  async function audioChanged(
    id: string,
    owner: Profile,
    words: string,
    durationAfter: number,
    message: string,
    mode: "replace" | "preserve" | "reject",
  ) {
    if (mode !== "preserve") owner.save({
      ["lyrics:rejected:" + id]: JSON.stringify(mode === "reject"),
      ["lyrics:remote:" + id]: mode === "reject" ? "" : words,
      ["lyrics:" + id]: words,
      ["lyrics:timing:" + id]: "0",
      ["lyrics:cuts:" + id]: "{}",
      ["lyrics:marks:" + id]: "[]",
      ["lyrics:original:" + id]: words,
      ["lyrics:bridge:" + id]: "null",
      ["lyrics:withdrawn:" + id]: "null",
      ["lyrics:issue:" + id]: JSON.stringify({ state: waiting }),
    });
    if (profile !== owner) return;
    const track = library.find((t) => t.id === id);
    editedAudio.set(id, Date.now());
    if (durationAfter > 0) {
      if (track) track.duration = durationAfter;
      for (const item of queue) if (item.id === id) item.duration = durationAfter;
    }
    try {
      await invoke("invalidate_audio", { id });
    } catch {
      message += " Clear the audio cache before replaying this song.";
    }
    if (profile !== owner) return;
    if (song.id !== id) return;
    pausePlayback();
    load(pos, false);
    audioNotice = message;
    audio.preload = "metadata";
    audio.load();
  }
  function load(i: number, start: boolean, seconds = 0) {
    cancelRecovery();
    profile?.finish("skipped");
    pos = i;
    queuePage = Math.floor(i / queueSize) + 1;
    audioNotice = "";
    const previousId = song.id;
    song = queue[i];
    if (syncReport?.deferred && previousId !== song.id) void checkOffline();
    clearTimeout(moodTimer);
    moodTimer = 0;
    queuedMood = -1;
    moodMessage = "";
    levels = new Map();
    time = seconds;
    error = "";
    measuredDuration = 0;
    const edit = editedAudio.get(song.id);
    audio.src = media ? media + "/audio/" + encodeURIComponent(song.id) +
      (edit ? "?edit=" + edit : "") : loop;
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
    clearTimeout(lyricRetry);
    lyricRetry = lyricFailures = 0;
    progress = 0;
    lastPosition = NaN;
    checkedLyrics = checkedMood = "";
    searchJob =
      prepareLyrics &&
      automatic &&
      prepared?.track.id === song.id &&
      !miss(song)
        ? prepared.job
        : undefined;
    prepared = undefined;
    resetVerification();
    loadLyrics(++revision);
    if (start) play();
  }
  function loadLyrics(version: number) {
    pendingUpload = false;
    rejected = profile?.read("lyrics:rejected:" + song.id) === true;
    if (rejected) {
      rejectLyrics(false);
      showTags = false;
      return;
    }
    marks = profile?.read("lyrics:marks:" + song.id) || [];
    cuts = savedCuts = profile?.read("lyrics:cuts:" + song.id) || {};
    const stored = profile?.read("lyrics:timing:" + song.id);
    timing = savedTiming = Number.isSafeInteger(stored) ? stored : 0;

    const saved = profile?.docs["lyrics:" + song.id] ?? null;
    reviewing = showTags = false;
    const cached = profile?.docs["lyrics:remote:" + song.id] || "";
    source = saved || (media ? cached : sample);
    const epoch = ++syncEpoch;
    const localState: Status = profile?.read("lyrics:issue:" + song.id) ?? {
      state:
        profile?.read("lyrics:origin:" + song.id) === "edited"
          ? "Local changes"
          : "Local only",
    };
    sync = { state: media ? "Checking…" : "No lyrics" };
    if (offline) {
      pendingLyrics = false;
      if (!source.trim()) void autoFind();
      sync = saved ? localState : { state: source ? "Local only" : "No lyrics" };
      return;
    }
    pendingLyrics = !!media && !saved;
    if (media)
      invoke<any[]>("lyrics", { id: song.id })
        .then((result) => {
          if (version !== revision || epoch !== syncEpoch) return;
          if (saved) {
            const timeline = applyTiming(
              retime(parseLyrics(saved), savedCuts),
              savedTiming,
            );
            if (confirmed(result, timeline)) {
              sync = { state: "Verified in Navidrome" };
              if (profile?.read("lyrics:issue:" + song.id)) recordSync(sync);
            } else if (
              localState.state === waiting ||
              localState.detail?.startsWith("File saved, but Navidrome") ||
              localState.detail === "Saved but not confirmed by Navidrome."
            ) {
              recordSync({ state: waiting });
            } else {
              sync = localState;
              pendingUpload = true;
              publishOnPlayback();
            }
            return;
          }
          if (!result?.length) {
            sync = { state: cached ? "Local only" : "No lyrics" };
            return;
          }
          source = serverLyrics(result) || cached;
          if (source.trim()) profile?.save({ ["lyrics:remote:" + song.id]: source });
          sync = confirmed(result, parseLyrics(source))
            ? { state: "Verified in Navidrome" }
            : { state: source.trim() ? "On Navidrome" : "No lyrics" };
        })
        .catch(() => {
          if (epoch === syncEpoch)
            sync = {
              state: "Sync failed",
              detail: "Could not verify lyrics with Navidrome.",
            };
        })
        .finally(() => {
          if (version === revision) {
            pendingLyrics = false;
            void autoFind();
          }
        });
  }

  async function signOut() {
    try {
      pausePlayback();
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
      if (!isTauri()) throw "Use the desktop app to connect.";
      const data = await invoke<{
        media: string;
        songs: Track[];
        url: string;
        user: string;
        apiKey: boolean;
        offline?: boolean;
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
      pausePlayback();
      profile?.finish("interrupted");
      await profile?.flush();
      scope = JSON.stringify([url, user]) + ":";
      const next = await new Profile(scope, (m) => (storageWarning = m)).open();
      manualCache = false;
      offline = !!data.offline;
      media = data.media;
      syncMinutes = refreshMinutes(next.read("libraryInterval"));
      rememberDates(next, data.songs);
      if (offline) addOfflineMoods(next, data.songs);
      library = original = queue = data.songs;
      useProfile(next);
      lastSync = offline ? undefined : new Date();
      addedSongs = 0;
      syncError = "";
      scheduleSync();
      await tick();
      if (queue !== library) extendQueue();
      await checkOffline();
      scheduleDownloads();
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
      shuffled,
      repeat,
      repeatOne,
      queueLength: queue.length,
      positionMs: Math.round(audio.currentTime * 1000),
      revision,
      cues: visibleCues.map((line) => [line.time, line.text.slice(0, 160)]),
      cueIndex,
      furigana: furiganaCues,
      spectrum: spectrum(),
      emotion: { ...emotion, personal: tags[song.id] || [] },
      atmosphere: { effect, palette, enabled: atmosphere },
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
  type Overlay = "lyrics" | "wave";
  type Part = "mini" | "island" | Overlay;
  type DisplayInfo = {
    id: string;
    current: boolean;
    width: number;
    height: number;
    resolution: string;
  };
  type Box = {
    monitor: string;
    x: number;
    y: number;
    width: number;
    height: number;
  };
  let displays: DisplayInfo[] = [];
  let editing = false;
  const layers: Overlay[] = ["lyrics", "wave"];
  let boxes: Partial<Record<Overlay, Box>> = {};
  function fit(view: Overlay, box?: Box) {
    const d =
      displays.find((m) => m.id === box?.monitor) ??
      displays.find((m) => m.current) ??
      displays[0];
    if (!d) return;
    const lyric = view === "lyrics";
    const limit = (v: number, min: number, max: number) =>
      Math.min(max, Math.max(min, Math.round(v)));
    const width = limit(box?.width ?? (lyric ? 850 : 760), 240, d.width);
    const height = limit(
      box?.height ?? (lyric ? 160 : 72),
      lyric ? 95 : 48,
      d.height,
    );
    const inset = lyric ? 100 : 16;
    return {
      monitor: d.id,
      width,
      height,
      x: limit(box?.x ?? (d.width - width) / 2, 0, d.width - width),
      y: limit(
        box?.y ?? (desktop.top ? inset : d.height - height - inset),
        0,
        d.height - height,
      ),
    };
  }
  function saveBoxes() {
    localStorage.setItem("oto.overlayLayout", JSON.stringify(boxes));
  }
  function resetBox(v: Overlay, monitor?: string, keepSize = false) {
    const base = fit(v, keepSize ? boxes[v] : undefined);
    if (!base) return;
    const target = displays.find((m) => m.id === monitor);
    boxes[v] = fit(
      v,
      target
        ? {
            ...base,
            monitor: target.id,
            x: (target.width - base.width) / 2,
            y: desktop.top
              ? v === "lyrics"
                ? 100
                : 16
              : target.height - base.height - (v === "lyrics" ? 100 : 16),
          }
        : base,
    );
    saveBoxes();
    syncDesktop(v);
  }
  async function screens() {
    displays = await invoke<DisplayInfo[]>("desktop_monitors");
    for (const v of layers) boxes[v] = fit(v, boxes[v]);
  }

  let desktop = {
    island: false,
    islandKaraoke: false,
    islandMonitor: "",
    mini: false,
    lyrics: false,
    wave: false,
    top: false,
    miniLayout: miniLayout(),
    miniAuto: false,
    miniStyle: wavePrefs(),
    overlayStyle: wavePrefs(),
    fullKaraoke: false,
    miniKaraoke: false,
    karaoke: false,
    opacity: 1,
  };
  function saveDesktop() {
    localStorage.setItem("oto.desktop", JSON.stringify(desktop));
  }
  let changes = Promise.resolve();
  const pendingMoves = new Set<Part>();
  function syncDesktop(view: Part, moving = false) {
    if (!isTauri() || (moving && pendingMoves.has(view))) return;
    if (moving) pendingMoves.add(view);
    changes = changes.then(async () => {
      if (moving) pendingMoves.delete(view);
      try {
        if (!displays.length) await screens();
        await invoke("desktop_window", {
          view,
          enabled: desktop[view],
          editing,
          rect:
            view === "island"
              ? {
                  monitor: desktop.islandMonitor,
                  x: 0,
                  y: 0,
                  width: 620,
                  height: 72,
                }
              : view === "mini"
                ? null
                : (boxes[view] ?? null),
          moving,
        });
      } catch {
        error = "Could not update the desktop " + view + ".";
      }
      if (!moving) localStorage.setItem("oto.desktop", JSON.stringify(desktop));
    });
  }
  function toggleDesktop(part: Part | "edit") {
    if (part === "edit") {
      if (!desktop.lyrics && !desktop.wave) return;
      editing = !editing;
      saveBoxes();
      for (const v of layers) if (desktop[v]) syncDesktop(v);
      return;
    }
    if (part === "island" && !mac) return;
    desktop[part] = !desktop[part];
    if (!desktop.lyrics && !desktop.wave) {
      editing = false;
      saveBoxes();
    }
    syncDesktop(part);
  }
  function setupDesktop() {
    if (!isTauri()) return;
    const bus = new BroadcastChannel("oto-desktop");
    const tray = (e: Event) => toggleDesktop((e as CustomEvent).detail);
    window.addEventListener("oto-desktop", tray);
    try {
      const prefs = JSON.parse(localStorage.getItem("oto.desktop") || "{}");
      for (const key of ["mini", "lyrics", "wave", "top"] as const)
        desktop[key] = prefs[key] === true;
      desktop.island = mac && prefs.island === true;
      desktop.islandKaraoke = prefs.islandKaraoke === true;
      desktop.islandMonitor =
        typeof prefs.islandMonitor === "string" ? prefs.islandMonitor : "";
      desktop.fullKaraoke = prefs.fullKaraoke === true;
      desktop.karaoke = prefs.karaoke === true;
      desktop.miniKaraoke = (prefs.miniKaraoke ?? prefs.karaoke) === true;
      desktop.miniLayout = miniLayout(prefs.miniLayout);
      desktop.miniAuto = prefs.miniAuto === true;
      desktop.miniStyle = wavePrefs(prefs.miniStyle);
      desktop.overlayStyle = wavePrefs(prefs.overlayStyle);
      if (prefs.opacity >= 0.25 && prefs.opacity <= 1)
        desktop.opacity = Number(prefs.opacity);
    } catch {
      /* Use defaults. */
    }
    try {
      const stored = JSON.parse(
        localStorage.getItem("oto.overlayLayout") || "{}",
      );
      for (const v of layers) {
        const b = stored[v];
        if (b && [b.width, b.height, b.x, b.y].every(Number.isFinite))
          boxes[v] = b;
      }
    } catch {}
    for (const v of layers) syncDesktop(v);
    window.addEventListener("focus", refreshDisplays);
    async function refreshDisplays() {
      const prev = JSON.stringify(displays);
      await screens();
      if (prev !== JSON.stringify(displays)) {
        for (const v of layers) if (desktop[v]) syncDesktop(v);
        if (desktop.island) syncDesktop("island");
      }
    }

    if (desktop.island) syncDesktop("island");
    syncDesktop("mini");
    const buffer = new Uint8Array(1024);
    bus.onmessage = ({ data }) => {
      if (editing && data.lock) {
        toggleDesktop("edit");
        return;
      }
      if (editing && data.saveLayout) {
        saveBoxes();
        return;
      }
      const layer: Overlay = data.layout;
      if (editing && layers.includes(layer) && desktop[layer]) {
        const b = data.box;
        if (b && [b.x, b.y, b.width, b.height].every(Number.isFinite)) {
          boxes[layer] = fit(layer, b);
          syncDesktop(layer, true);
        }
        return;
      }
      if (data.command && desktop.mini && !busy) {
        switch (data.command) {
          case "toggle":
            toggle();
            break;
          case "next":
            step(1);
            break;
          case "previous":
            step(-1);
            break;
          case "volume-up":
          case "volume-down":
            audio.volume = volume = Math.max(
              0,
              Math.min(
                1,
                volume + (data.command === "volume-up" ? 0.05 : -0.05),
              ),
            );
        }
        return;
      }
      const view = data.request;
      if (
        view !== "mini" &&
        view !== "wave" &&
        view !== "lyrics" &&
        view !== "island"
      )
        return;
      const t = audio.currentTime;
      const timed = view === "wave" ? [] : timedRows;
      const idx = timed.findLastIndex((l) => l.time <= t);
      const line = timed[idx]?.text || "";
      const bars: number[] = [];
      if (view === "island" && playing && analyser) {
        analyser.getByteFrequencyData(bins);
        for (const index of [2, 6, 14, 32, 68]) bars.push(bins[index] / 255);
      }
      if (
        (view === "wave" || (view === "mini" && desktop.miniLayout.wave)) &&
        playing &&
        analyser
      ) {
        analyser.getByteTimeDomainData(buffer);
        for (let j = 0; j < 1024; j += 8) {
          let peak = 0;
          for (let k = j; k < j + 8; k++)
            peak = Math.max(peak, Math.abs(buffer[k] - 128));
          bars.push(Math.max(0.04, Math.sqrt(peak / 128)));
        }
      }
      bus.postMessage({
        ...desktop,
        effect,
        hasLyrics: timed.length > 0,
        editing,
        box:
          view === "mini" || view === "island" ? null : boxes[view as Overlay],
        idx,
        rows: [-2, -1, 0, 1, 2].map((offset) => ({
          id: idx + offset,
          text: timed[idx + offset]?.text || "",
          parts: timed[idx + offset]?.parts,
          offset,
        })),
        fraction:
          idx < 0
            ? 0
            : Math.min(
                1,
                Math.max(
                  0,
                  (t - timed[idx].time) /
                    Math.max(
                      0.01,
                      (timed[idx + 1]?.time ?? duration) - timed[idx].time,
                    ),
                ),
              ),
        view,
        playing,
        title: song.title,
        artist: song.artist,
        pixel,
        artId,
        image: view === "mini" && data.artId !== artId ? image : undefined,
        time: t,
        duration,
        line,
        bars,
      });
    };
    return () => {
      bus.close();
      window.removeEventListener("focus", refreshDisplays);
      window.removeEventListener("oto-desktop", tray);
    };
  }
  onMount(() => {
    if (isTauri())
      void invoke<boolean>("emotion_available")
        .then((ok) => {
          checkedAnalyzer = true;
          available = ok;
          scheduleMood();
        })
        .catch(() => {});
    window.addEventListener("online", connectionRestored);
    document.addEventListener("visibilitychange", catchUpSync);
    const cleanupDesktop = setupDesktop();
    const weekClock = window.setInterval(() => {
      const now = Date.now();
      if (new Date(now).toDateString() !== new Date(today).toDateString())
        today = now;
    }, 60000);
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
    if (windowsKeys) void configureKeys(null);
    window.addEventListener("oto-toggle", toggle);
    return () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(loop);
      cleanupDesktop?.();
      clearInterval(weekClock);
      clearTimeout(syncTimer);
      clearTimeout(autoDownloadTimer);
      clearTimeout(lyricRetry);
      window.removeEventListener("online", connectionRestored);
      document.removeEventListener("visibilitychange", catchUpSync);
      clearInterval(reporter);
      planDownloads("", []);
      cancelRecovery();
      clearTimeout(moodTimer);
      clearTimeout(labelTimer);
      navigator.mediaDevices?.removeEventListener("devicechange", nameOutput);
      window.removeEventListener("oto-control", controls);
      window.removeEventListener("oto-toggle", toggle);
    };
  });
</script>

{#if updating}
  <dialog
    class="updateDialog"
    use:showUpdate
    oncancel={(e) => e.preventDefault()}
    aria-label="Updating Oto"
  >
    <strong>Updating Oto to {$updates.version}</strong>
    <p role="status">
      {$updates.phase === "installing"
        ? "Saving playback and restarting…"
        : $updates.percent
          ? "Downloading · " + $updates.percent + "%"
          : "Downloading and verifying…"}
    </p>
    <progress
      aria-label="Update progress"
      max="100"
      value={$updates.phase === "installing" ? 100 : $updates.percent}
    ></progress>
  </dialog>
{/if}
<svelte:window
  onkeydown={(e) => {
    const action = mediaKey(
      e,
      page === "Lyrics Studio" || page === "Audio Studio",
    );
    if (action) {
      e.preventDefault();
      if (!e.repeat) transport(action);
      return;
    }
    if (fullLyrics) {
      if (e.key === "Escape") {
        e.preventDefault();
        void setScreen(false);
      }
      return;
    }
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
  ondurationchange={readDuration}
  ontimeupdate={() => {
    if (!retryTimer && !audio.error && !audio.onloadedmetadata && audio.readyState >= 1 && !audio.seeking) {
      time = audio.currentTime;
      const stamp = profile?.recent[song.id];
      profile?.sample(time, audio.duration || song.duration);
      prepareNext();
      if (stamp !== profile?.recent[song.id]) profile = profile;
      checkpoint(false);
    }
  }}
  onvolumechange={() => checkpoint()}
  onseeking={() => {
    progress = 0;
    lastPosition = NaN;
  }}
  onwaiting={watchBuffer}
  onstalled={watchBuffer}
  onplaying={() => {
    clearTimeout(pauseTimer);
    if (retryMessage) logPlayback("resumed");
    clearTimeout(stallTimer);
    clearTimeout(retryTimer);
    clearTimeout(stableTimer);
    stallTimer = retryTimer = 0;
    retryMessage = "";
    if (retries) stableTimer = window.setTimeout(() => (retries = 0), 10000);
    playedRevision = revision;
    playing = true;
    void checkPlaybackMoods();
    scheduleMood();
    publishOnPlayback();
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
    // load() can also emit pause. Ignore transient pauses and deliberate controls.
    clearTimeout(pauseTimer);
    if (media && playing && wantPlayback && !audio.ended && !retryTimer) {
      const epoch = playbackEpoch;
      pauseTimer = window.setTimeout(() => {
        if (
          epoch === playbackEpoch &&
          wantPlayback &&
          audio.paused &&
          !audio.ended
        )
          recoverAudio("pause");
      }, 800);
    }
    playing = false;
    profile?.finish("paused");
    checkpoint();
  }}
  onended={() => {
    cancelRecovery();
    profile?.finish("completed");
    if (page === "Audio Studio" || (page === "Lyrics Studio" && marks.length))
      return;
    if (repeatOne) load(pos, true);
    else step(1, true);
  }}
  onerror={() => recoverAudio()}
></audio>

{#if showTags}
  {#key revision}<TagDialog
      {song}
      mood={moods[song.id] || {}}
      canSync={!!media && isTauri()}
      personal={tags[song.id] || []}
      close={() => (showTags = false)}
      {verification}
      {detail}
      check={() => syncMood("check")}
      save={(m, t, published) => {
        saveMood(song.id, m);
        tags = { ...tags, [song.id]: cleanTags(t, tagAliases) };
        profile?.save({ tags: JSON.stringify(tags) });
        if (published) void syncMood("published");
        else {
          showTags = false;
          void syncMood("auto");
        }
      }}
      available={available && !!media}
      running={!!working}
      status={working === song.id
        ? "Analyzing locally…"
        : working
          ? "Finishing the previous song…"
          : moodMessage || (waitingMood ? "Waiting to analyze…" : "")}
      analyze={() => analyzeMood(true)}
    />{/key}
{/if}
{#if atmosphere}<Atmosphere
    {effect}
    {playing}
    {palette}
    track={song.id}
    {analyser}
  />{/if}
{#if fullLyrics}
  <FullLyrics
    rubyLines={readings?.lines}
    karaoke={desktop.fullKaraoke}
    toggleKaraoke={() => {
      desktop.fullKaraoke = !desktop.fullKaraoke;
      saveDesktop();
    }}
    {audio}
    {duration}
    title={song.title}
    artist={song.artist}
    {lyrics}
    {current}
    {playing}
    {seek}
    {step}
    {toggle}
    exit={() => setScreen(false)}
  />
{/if}
<aside class:compact id="sidebar" aria-label="Oto navigation">
  <div class="brand">
    <img src="/oto.png" alt="Oto" /><span aria-hidden="true">Oto</span>
  </div>
  {#snippet sidebarItem(p: string)}
    <button
      title={compact ? p : undefined}
      aria-label={p}
      aria-current={page === p ? "page" : undefined}
      class:active={page === p}
      onclick={() => go(p)}
    >
      <Icon name={p} size={22} /><span>{p}</span>
    </button>
  {/snippet}
  {#each ["Now Playing", "Library", "Presets", "Insights"] as p}
    {@render sidebarItem(p)}
  {/each}
  <div class="saved">
    {#if !compact && Object.keys(presets).length}
      <small>Saved presets</small>
      {#each Object.keys(presets).slice((sidePage - 1) * 5, sidePage * 5) as name}
        <button
          title={name}
          onclick={() => {
            openMix(name);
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
  {@render sidebarItem("Tag Manager")}
  {@render sidebarItem("Lyrics Studio")}
  {@render sidebarItem("Audio Studio")}
  <hr class="studioDivider" />
  <button
    class="settings"
    title={$updates.version
      ? "Oto " + $updates.version + " available"
      : compact
        ? "Settings"
        : undefined}
    aria-label={$updates.version ? "Settings, update available" : "Settings"}
    class:updateReady={!!$updates.version}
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
    {#if isTauri()}<button
        class="miniToggle"
        title="Toggle mini player"
        aria-label="Toggle mini player"
        aria-pressed={desktop.mini}
        onclick={() => toggleDesktop("mini")}
      >
        <Icon name="mini" size={19} />
      </button>{/if}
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
      <i class:live={media && !offline}></i>{busy
        ? "Connecting…"
        : offline ? "Offline \u00b7 " + library.length : media
          ? "Navidrome"
          : "Local demo"}
    </button>
  </header>
  {#if retryMessage || error || storageWarning}<div role="alert">
      {retryMessage || error || storageWarning}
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
                  <div class="moodChips">
                    {#each [...emotion.tags, ...(tags[song.id] || [])].slice(0, 3) as tag}
                      <button
                        title="Manage tags"
                        onclick={() => (showTags = true)}
                      >
                        {tag}
                      </button>
                    {/each}
                    {#if working === song.id || moodMessage || waitingMood}<button
                        onclick={() => (showTags = true)}
                        title={moodMessage ||
                          (working && working !== song.id
                            ? "Finishing the previous song"
                            : "Analyzing locally")}
                      >
                        {working === song.id
                          ? "Analyzing…"
                          : moodMessage.startsWith("System busy")
                            ? mac
                              ? "Waiting for CPU"
                              : "Waiting for GPU"
                            : moodMessage
                              ? "Analysis unavailable"
                              : "Queued for analysis"}
                      </button>{/if}
                  </div>
                </div>
              </div>
              <div class="listenHead">
                <strong>Queue</strong><small>{pos + 1} / {queue.length}</small>
                <button
                  aria-haspopup="dialog"
                  onclick={() => (showTags = true)}
                >
                  Manage tags
                </button>
              </div>
              {#if media && !offline && isTauri()}
                <div class="queueDownload">
                  {#if downloadingQueue}
                    <progress aria-label="Queue download" max={downloadTotal} value={downloadReady}></progress>
                    <small>{autoRunning ? "Auto · " : ""}{downloadPhase} {downloadReady} / {downloadTotal}</small>
                    <button disabled={stoppingQueue} onclick={() => (stoppingQueue = true)}>
                      {stoppingQueue ? "Stopping…" : "Stop"}
                    </button>
                  {:else}
                    <button onclick={() => downloadQueue()} title="Save all songs in this queue for offline playback">
                      <Icon name="download" size={16} /> Download queue
                    </button>
                    {#if downloadNote}<small role="status">{downloadNote}</small>{/if}
                  {/if}
                </div>
              {/if}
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
                    onclick={reviewLyrics}
                  >
                    Change version
                  </button>
                {/if}
                {#if media}<label
                    title="Find missing lyrics on LRCLIB during playback"
                  >
                    <input
                      type="checkbox"
                      checked={automatic && !rejected}
                      disabled={rejected}
                      onchange={(e) => setAutomatic(e.currentTarget.checked)}
                    /> Auto-find
                  </label>{/if}
              </div>
              {#if media}<div class="lyricState">
                  <LyricStatus
                    status={timing !== savedTiming || cuts !== savedCuts
                      ? { state: "Local changes" }
                      : sync}
                  />
                </div>{/if}
              {#if lyrics.length && !reviewing}
                {#if !fullLyrics}
                  {#key source}<Lyrics
                      {lyrics}
                      {current}
                      {seek}
                      rubyLines={readings?.lines}
                    />{/key}
                {/if}
                <button
                  class="enterLyrics"
                  title="Fullscreen lyrics"
                  aria-label="Fullscreen lyrics"
                  bind:this={enterLyrics}
                  onclick={() => setScreen(true)}
                >
                  <Icon name="fullscreen" size={19} />
                </button>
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
                    <form
                      class="lyricSearch"
                      onsubmit={(e) => {
                        e.preventDefault();
                        searchVersions();
                      }}
                      oninput={() => (manualJob = undefined)}
                    >
                      <label>
                        Lyrics search<input
                          required
                          maxlength="256"
                          bind:value={searchTitle}
                          placeholder="Title, artist - title, or title artist"
                        />
                      </label>
                      <button
                        type="submit"
                        class="gold"
                        disabled={!searchTitle.trim()}
                      >
                        <Icon name="search" size={15} /> Search
                      </button>
                    </form>
                    <div class="searchTip">
                      <small>
                        Use a space or dash in either order. Song details stay
                        unchanged.
                      </small>
                      <button onclick={reviewLyrics}>Reset</button>
                    </div>
                    {#if manualJob}
                      {#await manualJob}<p>Searching LRCLIB…</p>
                      {:then results}
                        {#each results as r}
                          <details>
                            <summary>
                              {r.artistName} · {r.trackName}<small>
                                {r.albumName || "Single"} · {clock(r.duration)} ·
                                {r.synced ? "Synced" : "Plain"}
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
                        {:else}<p>
                            No matches. Try the title alone or another spelling.
                          </p>{/each}
                      {:catch reason}<p>
                          {reason instanceof Error
                            ? reason.message
                            : "Could not reach LRCLIB. Try again later."}
                        </p>{/await}{/if}
                    {#if media && !rejected && lyrics.length}
                      <button
                        class="reject"
                        disabled={sync.state === "Uploading…"}
                        onclick={() => rejectLyrics()}
                      >
                        No version is correct
                      </button>
                    {/if}
                  </div>
                {/key}
              {:else}
                <div class="emptyLyrics">
                  <Icon name="Lyrics Studio" size={34} />
                  {#if rejected}
                    <p>Auto-find is paused for this song.</p>
                    <button onclick={undoRejection}>Undo rejection</button>
                  {:else}<p>
                      {pendingLyrics || finding
                        ? "Finding lyrics…"
                        : "No lyrics available"}
                    </p>{/if}
                  {#if media && !pendingLyrics && !finding}
                    <button
                      class="gold"
                      title="Search LRCLIB for this song"
                      onclick={reviewLyrics}
                    >
                      <Icon name="search" size={16} />Search lyrics
                    </button>
                  {/if}
                  {#if rejected && profile}<div class="serverUndo">
                      {#key revision}<UndoUpload
                          owner={profile}
                          id={song.id}
                        />{/key}
                    </div>{/if}
                </div>
              {/if}
            </div>
          </div>
        {:else if page === "Audio Studio"}
          {#key revision}
            <AudioStudio
              pause={pausePlayback}
              {song}
              {audio}
              {time}
              {duration}
              {playing}
              {seek}
              {toggle}
              {levels}
              {lyrics}
              {cover}
              {pixel}
              connected={!!media && isTauri()}
              {profile}
              locked={sync.state === "Uploading…" ||
                pendingLyrics ||
                finding ||
                !!marks.length}
              onChanged={audioChanged}
              {audioNotice}
            />
          {/key}
        {:else if page === "Lyrics Studio"}
          {#key revision}
            <Studio
              rubyLines={readings?.lines}
              {sync}
              publishEvent={publisher(revision)}
              connected={!!media}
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
        {:else if page === "Language settings"}
          <LanguageSettings
            syncEnabled={!!uploads.furigana}
            setSync={(value) =>
              configureUploads({ ...uploads, furigana: value })}
            connected={!!media && isTauri()}
            enabled={furigana}
            mode={japaneseMode}
            status={languageStatus}
            title={song.title}
            change={setLanguage}
            select={setMode}
            back={() => go("Settings")}
          />
        {:else if page === "Settings"}
          <div class="preferences">
            <div
              class="connection form"
              role="group"
              aria-labelledby="connection-title"
            >
              <h2 id="connection-title">
                <Icon name="monitor" size={19} /> Connection
              </h2>
              {#if media}
                <div class="account">
                  <div>
                    <strong>{#if !offline}<i></i>{/if} Navidrome {offline ? "\u00b7 Offline" : ""}</strong>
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
                        ? "Your system credential store saves your login. "
                        : ""}Use HTTPS for remote servers.
                    </p>
                    <button class="gold" disabled={busy}>
                      {busy ? "Connecting…" : "Connect and sync"}
                    </button>
                  </fieldset>
                </form>{/if}
              {#if media}
                <div class="libraryRefresh">
                  {#if offline}
                    <strong>{library.length} songs available offline</strong>
                  {:else}
                  <label>
                    Refresh library
                    <Dropdown
                      value={syncMinutes}
                      options={intervals}
                      change={setSyncMinutes}
                    />
                  </label>
                  <button disabled={busy || syncingLibrary || updating || downloadingQueue} onclick={useCachedSongs}>
                    <Icon name="download" size={17} /> Use cached audio
                  </button>
                  {/if}
                  <button
                    disabled={busy || syncingLibrary || updating}
                    onclick={syncLibrary}
                  >
                    <Icon name="sync" size={17} />{syncingLibrary
                      ? "Syncing…"
                      : offline ? "Reconnect" : "Sync now"}
                  </button>
                </div>
                <p class="hint" role="status">
                  {syncError ||
                    (syncingLibrary
                      ? "Checking Navidrome for new songs…"
                      : offline ? (manualCache ? "Using cached audio. Enabled online lyric searches still run." : "Playing downloads while Oto retries Navidrome. Enabled lyric searches still run.") : "Last synced " +
                        lastSync?.toLocaleString() +
                        " · " +
                        library.length +
                        " songs" +
                        (addedSongs ? " · " + addedSongs + " new" : ""))}
                </p>
              {/if}
            </div>
            {#if isTauri()}
              {#if windowsKeys}
                <div
                  class="appearance"
                  role="group"
                  aria-labelledby="keys-title"
                >
                  <h2 id="keys-title">
                    <Icon name="monitor" size={19} /> Media keys
                  </h2>
                  <label>
                    <input
                      type="checkbox"
                      checked={directKeys}
                      disabled={changingKeys}
                      onchange={(e) => configureKeys(e.currentTarget.checked)}
                    />
                    Send media keys directly to Oto
                  </label>
                  <p class="hint">
                    While Oto is open, it takes priority over other players,
                    even in the tray. Turn this off to let Windows choose.
                  </p>
                  {#if directKeys}
                    <p class="hint">
                      Hold Ctrl + Shift and press F5 for Previous, F6 for
                      Play/Pause, F7 for Next or F8 for Stop.
                    </p>
                  {/if}
                  {#if keyWarning}<p role="alert">{keyWarning}</p>{/if}
                </div>
              {/if}
              {#if !offline}
                <AudioCache {library} locked={downloadingQueue} changed={() => void checkOffline()} />
                {#if profile && media}
                  <div class="appearance">
                    <h2><Icon name="download" size={19} /> Offline downloads</h2>
                    <label>
                      <input type="checkbox" checked={mirrorAudio} onchange={e => {
                        mirrorAudio = e.currentTarget.checked;
                        saveDownloads();
                      }} />
                      Automatically download new songs
                    </label>
                    <p class="hint">Save all missing songs in your library when enabled, at startup and after each library refresh. Uses the Audio cache limit above.</p>
                    <label>
                      <input type="checkbox" checked={mirrorDetails} onchange={e => {
                        mirrorDetails = e.currentTarget.checked;
                        saveDownloads();
                      }} />
                      Automatically download missing details
                    </label>
                    <p class="hint">Check saved songs for artwork, lyrics, emotion tags and enabled Bridge readings. This works independently of automatic audio downloads.</p>
                    <label>
                      <input type="checkbox" checked={idleDownloads} onchange={e => {
                        idleDownloads = e.currentTarget.checked;
                        saveDownloads();
                      }} />
                      Download only when idle
                    </label>
                    <p class="hint">Automatic downloads wait for five minutes without input. Manual queue downloads always start immediately.</p>
                    <label>
                      <input type="checkbox" checked={updateSongs} onchange={e => {
                        updateSongs = e.currentTarget.checked;
                        saveDownloads();
                      }} />
                      Automatically update modified songs
                    </label>
                    <p class="hint">Keep the previous download until its replacement is saved. Updates use the same storage limit.</p>
                    <label>
                      <input type="checkbox" checked={updateDetails} onchange={e => {
                        updateDetails = e.currentTarget.checked;
                        saveDownloads();
                      }} />
                      Automatically refresh changed metadata
                    </label>
                    <p class="hint">Refresh artwork, server lyrics and emotion tags when Navidrome reports a change. Local edits take priority.</p>
                    <label>
                      <input type="checkbox" checked={removeDeleted} onchange={e => {
                        removeDeleted = e.currentTarget.checked;
                        saveDownloads();
                        if (!removeDeleted) void checkOffline([], 0, true);
                      }} />
                      Remove songs deleted from Navidrome
                    </label>
                    <p class="hint">After seven days missing, a successful sync removes the local copy. Returning songs and turning this off cancel scheduled removals. History and personal edits stay on this device.</p>
                    <div class="offlineReport">
                      <strong>Sync status</strong>
                      {#if statusIssue}<p role="alert">{statusIssue}</p>{/if}
                      {#if syncReport}
                        <p class="hint">Last library sync · {syncReport.scanned ? new Date(syncReport.scanned * 1000).toLocaleString() : "Waiting for sync"}</p>
                        <dl>
                          <div><dt>Downloaded</dt><dd>{syncReport.downloaded.toLocaleString()}</dd></div>
                          <div><dt>Pending updates</dt><dd>{new Set([...syncReport.updates, ...syncReport.details]).size}</dd></div>
                          <div><dt>In grace period</dt><dd>{syncReport.waiting}</dd></div>
                          <div><dt>Removed</dt><dd>{syncReport.removed}</dd></div>
                          <div><dt>Space reclaimed</dt><dd>{(syncReport.reclaimed / 1e6).toFixed(1)} MB</dd></div>
                        </dl>
                      {/if}
                    </div>
                    {#if autoRunning}
                      <div class="queueDownload">
                        <progress aria-label="Automatic downloads" max={downloadTotal} value={downloadReady}></progress>
                        <small>{downloadPhase} {downloadReady} / {downloadTotal}</small>
                        <button disabled={stoppingQueue} onclick={() => (stoppingQueue = true)}>
                          {stoppingQueue ? "Stopping…" : "Stop"}
                        </button>
                      </div>
                    {:else if autoStatus}
                      <p class="hint" role="status">{autoStatus}</p>
                    {/if}

                  </div>
                  <div class="appearance">
                    <h2><Icon name="download" size={19} /> Queue downloads</h2>
                    <p class="hint">Download queue saves artwork, Navidrome lyrics and emotion tags. Run it again to fill gaps without downloading saved audio. Enable Furigana and its Bridge sync to include available readings.</p>
                    <label>
                      <input type="checkbox" disabled={downloadingQueue} checked={queueSearch}
                        onchange={e => {
                          queueSearch = e.currentTarget.checked;
                          profile?.save({"offline:search":JSON.stringify(queueSearch)});
                        }} />
                      Search online for missing lyrics
                    </label>
                    <label>
                      <input type="checkbox" disabled={downloadingQueue || !available} checked={queueAnalysis && available}
                        onchange={e => {
                          queueAnalysis = e.currentTarget.checked;
                          profile?.save({"offline:analysis":JSON.stringify(queueAnalysis)});
                        }} />
                      Analyze missing emotions from saved audio
                    </label>
                    <p class="hint">{available ? "Local analysis uses CPU and can take time for large queues." : "Install the emotion analyzer to enable local analysis."} Queue downloads do not publish changes to the server.</p>
                  </div>
                {/if}
              {/if}
              <div
                role="group"
                aria-labelledby="updates-title"
                class="appearance"
              >
                <h2 id="updates-title">
                  <Icon name="download" size={19} /> Updates
                </h2>
                <div class="analyzerSetup">
                  <div aria-live="polite">
                    <strong>Oto {installedVersion}</strong>
                    <p class="hint">
                      {#if $updates.phase === "checking"}Checking GitHub…
                      {:else if $updates.error}{$updates.error}
                      {:else if $updates.version}Version {$updates.version} is available.
                        Oto will save your position and restart.
                      {:else if $updates.checked}You're up to date. Checked {$updates.checked.toLocaleString()}.
                      {:else}Checks automatically on launch and every six hours.{/if}
                    </p>
                  </div>
                  {#if $updates.version}
                    <button
                      class="gold"
                      disabled={updating ||
                        installing ||
                        busy ||
                        $updates.phase === "checking"}
                      onclick={updates.install}
                    >
                      <Icon name="download" size={19} />Update now
                    </button>
                  {:else}
                    <button
                      disabled={$updates.phase === "checking"}
                      onclick={updates.check}
                    >
                      Check for updates
                    </button>
                  {/if}
                </div>
              </div>
            {/if}
            <div
              class="appearance"
              class:first={!!media}
              role="group"
              aria-labelledby="appearance-title"
            >
              <h2 id="appearance-title">
                <Icon name="artwork" size={19} /> Appearance
              </h2>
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
            <div
              class="appearance"
              role="group"
              aria-labelledby="emotion-title"
            >
              <h2 id="emotion-title">
                <Icon name="waveform" size={19} />Emotions
              </h2>
              {#if !checkedAnalyzer}<p class="hint">Checking installation...</p>
              {:else if !available}
                <div class="analyzerSetup">
                  <div>
                    <strong>Music2Emo</strong>
                    <p class="hint">
                      Detect moods on this device and bring songs to life with
                      pixel effects. Includes Python and the MERT model. Allow 5
                      GB of free space.
                    </p>
                  </div>
                  <button
                    class="gold"
                    disabled={installing || !isTauri()}
                    onclick={installAnalyzer}
                  >
                    <Icon name="download" size={20} />{installing
                      ? "Installing..."
                      : setupError
                        ? "Retry download"
                        : "Download analyzer"}
                  </button>
                </div>
                {#if installing}<p class="hint" role="status">
                    {setupStage} · Keep Oto open
                  </p>
                  <progress aria-label="Installing Music2Emo"></progress>{/if}
                {#if setupError}<p role="alert">{setupError}</p>{/if}
                <p class="hint">
                  Manual tagging is always available in Manage tags.
                </p>
              {/if}
              <div class="effects">
                {#if available}
                  <button
                    class="effect"
                    disabled={!available}
                    aria-pressed={available && autoMood}
                    onclick={() => {
                      autoMood = !autoMood;
                      scheduleMood();
                    }}
                  >
                    <Icon name="waveform" size={30} /><strong>
                      Analyze on play
                    </strong><span>{available && autoMood ? "On" : "Off"}</span>
                  </button>
                  <button
                    class="effect"
                    disabled={!available}
                    aria-pressed={guard}
                    onclick={() => {
                      guard = !guard;
                      scheduleMood();
                    }}
                  >
                    <Icon name="monitor" size={30} /><strong>
                      {mac ? "CPU protection" : "GPU protection"}
                    </strong><span>{guard ? "On" : "Off"}</span>
                  </button>
                {/if}
                <button
                  class="effect"
                  aria-pressed={effectsOn}
                  onclick={() => (effectsOn = !effectsOn)}
                >
                  <Icon name="atmosphere" size={30} /><strong>
                    Emotion effects
                  </strong><span>{effectsOn ? "On" : "Off"}</span>
                </button>
              </div>
              <p class="hint">
                Oto uses existing Navidrome emotion tags before analyzing a
                track.
                {#if available}
                  {mac
                    ? "CPU protection delays analysis during high system load."
                    : "GPU protection delays analysis at 70% NVIDIA usage."}
                {/if}
                Effects use Dynamic atmosphere. Personal tags stay local.
              </p>
            </div>
            {#if isTauri()}
              {#snippet control(
                id:
                  | Part
                  | "karaoke"
                  | "miniKaraoke"
                  | "fullKaraoke"
                  | "islandKaraoke",
                label: string,
                icon: string,
              )}
                <button
                  class="effect"
                  aria-label={label}
                  aria-pressed={desktop[id]}
                  onclick={() => {
                    if (
                      id === "karaoke" ||
                      id === "islandKaraoke" ||
                      id === "miniKaraoke" ||
                      id === "fullKaraoke"
                    ) {
                      desktop[id] = !desktop[id];
                      saveDesktop();
                    } else toggleDesktop(id);
                  }}
                >
                  <Icon name={icon} size={22} /><strong>{label}</strong><span>
                    {desktop[id] ? "On" : "Off"}
                  </span>
                </button>
              {/snippet}
              <div
                class="desktopPrefs"
                role="group"
                aria-label="Fullscreen lyrics settings"
              >
                <h2><Icon name="fullscreen" size={22} /> Fullscreen lyrics</h2>
                <div class="desktopOptions">
                  {@render control(
                    "fullKaraoke",
                    "Karaoke highlight",
                    "Lyrics Studio",
                  )}
                </div>
                <p class="hint">
                  Fill each line with gold as it plays. Timing follows the start
                  of each line.
                </p>
              </div>
              {#if mac}
                <div
                  class="desktopPrefs"
                  role="group"
                  aria-label="Lyric Island settings"
                >
                  <h2><Icon name="island" size={22} /> Lyric Island</h2>
                  <div class="desktopOptions">
                    {@render control("island", "Lyric Island", "island")}
                    {#if desktop.island}
                      {@render control(
                        "islandKaraoke",
                        "Karaoke highlight",
                        "sound",
                      )}
                    {/if}
                  </div>
                  {#if desktop.island}
                    <div class="displayRow">
                      <label>
                        <b><Icon name="monitor" size={16} /> Island display</b>
                        <Dropdown
                          value={desktop.islandMonitor}
                          change={(id) => {
                            desktop.islandMonitor = id;
                            syncDesktop("island");
                          }}
                          options={[
                            { value: "", label: "Oto’s display" },
                            ...displays.map((m, i) => ({
                              value: m.id,
                              label:
                                "Display " + (i + 1) + " · " + m.resolution,
                            })),
                          ]}
                        />
                      </label>
                    </div>
                  {/if}
                  <p class="hint">
                    Lyrics expand from the top of the display during playback.
                    Move the pointer into the menu bar to reveal your menus.
                  </p>
                </div>
              {/if}
              <div
                class="desktopPrefs miniPrefs"
                role="group"
                aria-label="Mini player settings"
              >
                <h2><Icon name="mini" size={22} /> Mini player</h2>
                <div class="desktopOptions">
                  {@render control("mini", "Mini player", "Now Playing")}
                  {#if desktop.mini && desktop.miniLayout.lyrics}{@render control(
                      "miniKaraoke",
                      "Karaoke highlight",
                      "Lyrics Studio",
                    )}{/if}
                </div>
                <p class="hint">Drag the title to move the floating player.</p>
                <div class="miniConfig">
                  <div class="miniPresets">
                    <strong><Icon name="Presets" size={16} /> Layout</strong>
                    {#each Object.entries(layouts) as [label, layout]}
                      <button
                        aria-pressed={parts.every(
                          ({ id }) => desktop.miniLayout[id] === layout[id],
                        )}
                        onclick={() => {
                          desktop.miniLayout = { ...layout };
                          saveDesktop();
                        }}
                      >
                        {label}
                      </button>
                    {/each}
                  </div>
                  <div class="miniParts">
                    {#each parts as part}
                      <button
                        aria-pressed={desktop.miniLayout[part.id]}
                        onclick={() => {
                          desktop.miniLayout[part.id] =
                            !desktop.miniLayout[part.id];
                          saveDesktop();
                        }}
                      >
                        <Icon name={part.icon} size={16} />{part.label}
                      </button>
                    {/each}
                  </div>
                  {#if desktop.miniLayout.lyrics}
                    <label>
                      <input
                        type="checkbox"
                        checked={desktop.miniAuto}
                        onchange={(e) => {
                          desktop.miniAuto = e.currentTarget.checked;
                          saveDesktop();
                        }}
                      /> Hide lyrics when the song has no synced lines
                    </label>
                  {/if}
                </div>
                {#if desktop.miniLayout.wave}<WaveDesigner
                    prefs={desktop.miniStyle}
                    update={(v) => {
                      desktop.miniStyle = v;
                      saveDesktop();
                    }}
                  />{/if}
              </div>
              <div
                class="desktopPrefs overlayPrefs"
                role="group"
                aria-label="Desktop overlays"
              >
                <h2><Icon name="monitor" size={22} /> Desktop overlays</h2>
                <div class="desktopOptions">
                  {@render control("lyrics", "Desktop lyrics", "Lyrics Studio")}
                  {#if desktop.lyrics}{@render control(
                      "karaoke",
                      "Karaoke highlight",
                      "sound",
                    )}{/if}
                  {@render control("wave", "Waveform", "waveform")}
                </div>
                {#if desktop.lyrics || desktop.wave}
                  <div class="displayRow">
                    {#each layers as v}
                      {#if desktop[v]}
                        <label>
                          <b>
                            <Icon name="monitor" size={16} />{v === "lyrics"
                              ? "Lyrics"
                              : "Waveform"} display
                          </b>
                          <Dropdown
                            value={boxes[v]?.monitor}
                            change={(id) => resetBox(v, id, true)}
                            options={displays.map((m, i) => ({
                              value: m.id,
                              label:
                                "Display " + (i + 1) + " · " + m.resolution,
                            }))}
                          />
                        </label>
                      {/if}
                    {/each}
                  </div>
                  {#if desktop.wave}<WaveDesigner
                      prefs={desktop.overlayStyle}
                      update={(v) => {
                        desktop.overlayStyle = v;
                        saveDesktop();
                      }}
                    />{/if}
                  <div class="desktopAdjust">
                    <button
                      aria-pressed={editing}
                      onclick={() => toggleDesktop("edit")}
                    >
                      <Icon name="sliders" size={16} />{editing
                        ? "Lock layout"
                        : "Edit layout"}
                    </button>
                    <button
                      onclick={() => {
                        for (const v of layers)
                          if (desktop[v]) resetBox(v, boxes[v]?.monitor);
                      }}
                    >
                      <Icon name="repeat" size={16} /> Reset layout
                    </button>
                    <button
                      onclick={() => {
                        desktop.top = !desktop.top;
                        for (const v of layers)
                          if (desktop[v]) resetBox(v, boxes[v]?.monitor, true);
                      }}
                    >
                      <Icon name="snap" size={16} /> Snap to {desktop.top
                        ? "bottom"
                        : "top"}
                    </button>
                    <label>
                      <Icon name="drop" size={16} /> Opacity<input
                        type="range"
                        min="0.25"
                        max="1"
                        step=".05"
                        value={desktop.opacity}
                        oninput={(e) => {
                          desktop.opacity = e.currentTarget.valueAsNumber;
                          localStorage.setItem(
                            "oto.desktop",
                            JSON.stringify(desktop),
                          );
                        }}
                      />{Math.round(desktop.opacity * 100)}%
                    </label>
                  </div>
                  <p class="hint">
                    {editing
                      ? "Drag an overlay to move it or its lower-right corner to resize. Lock to restore click-through."
                      : "Locked overlays let clicks pass through to other apps."}
                  </p>
                {/if}
              </div>{/if}
            <Playback {prefs} {configure} />
            {#if profile && media}
              <div>
                <h2><Icon name="shuffle" size={19} /> Prepare next song</h2>
                <label>
                  <input
                    type="checkbox"
                    checked={prepareLyrics}
                    onchange={(e) => {
                      prepareLyrics = e.currentTarget.checked;
                      profile?.save({
                        prepareLyrics: JSON.stringify(prepareLyrics),
                      });
                      if (!prepareLyrics) prepared = undefined;
                      checkedLyrics = "";
                    }}
                  /> Find lyrics ahead of playback
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={prepareMood}
                    onchange={(e) => {
                      prepareMood = e.currentTarget.checked;
                      profile?.save({
                        prepareMood: JSON.stringify(prepareMood),
                      });
                      checkedMood = "";
                    }}
                  /> Analyze emotions for the next atmosphere
                </label>
                <p class="hint">
                  After 15 seconds of listening, Oto prepares only the next
                  queued song. Lyrics require Auto-find. Atmosphere requires
                  automatic emotion analysis. Publishing waits until the song
                  plays and follows your sync settings.
                </p>
              </div>
            {/if}
            <div>
              <h2><Icon name="Lyrics Studio" size={19} /> Lyrics</h2>
              <button class="effect" onclick={() => go("Language settings")}>
                <Icon name="Lyrics Studio" size={19} /><strong>
                  Language settings
                </strong><span>Japanese →</span>
              </button>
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
            {#if media && isTauri()}<BridgeSettings
                {uploads}
                {configureUploads}
              />{/if}
            <div>
              <h2><Icon name="atmosphere" size={20} />Oto Recommend</h2>
              <button
                class="effect mixToggle"
                aria-pressed={recommend}
                aria-label="Suggest mixes on this device"
                onclick={() => {
                  recommend = !recommend;
                  profile?.save({ recommend: JSON.stringify(recommend) });
                }}
              >
                <Icon name="waveform" size={26} /><strong>
                  Suggest mixes on this device
                </strong><span>{recommend ? "On" : "Off"}</span>
              </button>
              <p class="hint">
                Weekly suggestions use local tags and listening history. Saved
                mixes stay in your collection.
              </p>
            </div>
            <p class="hint tray-hint">
              Closing the window keeps Oto in the system tray. Right-click the
              cassette to quit.
            </p>
          </div>
        {:else if page === "Insights"}
          {#if profile}{#key profile.scope}
              <Insights
                {profile}
                {library}
                emotions={Object.fromEntries(
                  library.map((t) => [
                    t.id,
                    moodInfo(moods[t.id], t.moods).tags,
                  ]),
                )}
                play={(tracks) => choose(tracks, 0, true)}
              />
            {/key}{/if}
        {:else if page === "Tag Manager"}
          {#if profile}{#key profile.scope}
              <TagManager
                {library}
                {tags}
                aliases={tagAliases}
                save={savePersonal}
              />
            {/key}{/if}
        {:else if page === "Presets"}
          <div class="preferences mixes">
            {#if !buildingMix}
              <div>
                <h2>
                  <Icon name="Presets" size={20} />Saved presets<button
                    class="gold"
                    onclick={() => {
                      resetDraft();
                      void showBuilder();
                    }}
                  >
                    + New preset
                  </button>
                </h2>
                {#if presetEntries.length}
                  {#each presetEntries.slice((presetPage - 1) * 10, presetPage * 10) as [name, q]}{@const matches =
                      catalog.find((item) => item.name === name)!}
                    <div class="mixRow">
                      <button class="mixMain" onclick={() => openMix(name)}>
                        {#if matches.tracks.length}<Artwork
                            kind="thumbnail"
                            {pixel}
                            sources={artwork(
                              media,
                              matches.tracks[0],
                              covers,
                              true,
                            )}
                          />{:else}<Icon name="Presets" size={24} />{/if}
                        <span>
                          <strong>{name}</strong>
                          <small>
                            {Object.hasOwn(overrides, name)
                              ? overrides[name]
                              : prefs.mode}
                          </small>
                        </span>
                      </button>

                      <button
                        class="mixPlay"
                        aria-label={"Shuffle " + name}
                        disabled={busy || !matches.tracks.length}
                        onclick={() => playMix(matches.id)}
                      >
                        <Icon name="shuffle" size={16} />{matches.tracks.length}
                      </button>
                      <button
                        class="mixEdit"
                        aria-label={"Edit preset " + name}
                        onclick={() => {
                          preset = editingMix = name;
                          words = q;
                          draft = {
                            ...resolveFilter(
                              rules[name] || emptyRules,
                              tagAliases,
                            ),
                          };
                          presetMode = Object.hasOwn(overrides, name)
                            ? overrides[name]
                            : "";
                          void showBuilder();
                        }}
                      >
                        <Icon name="sliders" size={16} /> Edit
                      </button>
                    </div>{/each}<Pager
                    label="Preset pages"
                    page={presetPage}
                    count={presetEntries.length}
                    size={10}
                    change={(p) => (presetPage = p)}
                  />
                {:else}<p class="hint">
                    Save a mix of albums, songs or tags for one-click playback.
                  </p>{/if}
              </div>
              {#if recommend}
                <div>
                  <h2>
                    <Icon name="atmosphere" size={20} />Suggested for you<button
                      class="mixEdit"
                      disabled={busy}
                      onclick={() => refreshWeek(true)}
                    >
                      <Icon name="repeat" size={16} />Refresh
                    </button>
                  </h2>
                  {#each suggestions as item (item.id)}
                    <div class="mixRow suggestedRow">
                      <button
                        class="mixMain"
                        aria-expanded={expanded === item.id}
                        onclick={() =>
                          (expanded = expanded === item.id ? "" : item.id)}
                      >
                        <Artwork
                          kind="thumbnail"
                          {pixel}
                          sources={artwork(media, item.tracks[0], covers, true)}
                        />
                        <span>
                          <strong>{item.name}</strong><small>
                            {item.keywords} &middot; {item.tracks.length}
                            {item.tracks.length === 1 ? "song" : "songs"}
                          </small>
                        </span>
                      </button>
                      <button
                        class="mixPlay"
                        disabled={busy}
                        aria-label={"Shuffle " + item.name}
                        onclick={() => playMix(item.id)}
                      >
                        <Icon name="shuffle" size={16} />Play
                      </button>
                      <button
                        class="mixEdit"
                        aria-label={"Save " + item.name}
                        onclick={() => copySuggestion(item, false)}
                      >
                        + Save
                      </button>
                    </div>
                    {#if expanded === item.id}
                      <div class="whyMix">
                        <p class="hint">{item.reason}</p>
                        {#each item.tracks.slice(0, 5) as track}<div
                            class="mixSample"
                          >
                            <strong>{track.title}</strong><small>
                              {track.artist}
                            </small>
                          </div>{/each}
                        <div class="mixActions">
                          <button
                            class="mixEdit"
                            onclick={() => copySuggestion(item, true)}
                          >
                            <Icon name="sliders" size={16} />Customize
                          </button><button
                            class="mixRemove"
                            onclick={() => dismiss(item.id)}
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    {/if}
                  {:else}<p class="hint">
                      No new mixes this week. Refresh after adding more music or
                      tags.
                    </p>{/each}
                  <p class="hint">
                    Select a mix to preview it. Suggestions refresh on Mondays.
                  </p>
                </div>
              {:else}<div>
                  <h2><Icon name="atmosphere" size={20} />Oto Recommend</h2>
                  <button
                    class="mixEdit"
                    onclick={() => {
                      recommend = true;
                      profile?.save({ recommend: "true" });
                    }}
                  >
                    Enable weekly suggestions
                  </button>
                  <p class="hint">
                    Uses your tags and listening history on this device. Change
                    this in Settings.
                  </p>
                </div>{/if}
            {:else}<div>
                <h2>
                  <Icon name="Presets" size={20} />{editingMix
                    ? "Edit preset"
                    : "Create a preset"}
                </h2>
                <div class="mixFields">
                  <label>
                    Preset name<input
                      id="presetName"
                      bind:value={preset}
                      placeholder="Late Night"
                    />
                  </label><label>
                    Search words<input
                      bind:value={words}
                      placeholder="Artist, album, title or tag"
                    />
                  </label>
                </div>
                <details>
                  <summary>
                    <Icon name="Library" size={18} />
                    Collection &middot; {#if draft.albums?.length || draft.songs?.length}
                      {draft.albums?.length || 0}
                      {draft.albums?.length === 1 ? "album" : "albums"}, {draft
                        .songs?.length || 0}
                      {draft.songs?.length === 1 ? "song" : "songs"}
                    {:else}Whole library{/if}
                  </summary>
                  <p class="hint">
                    Select albums and individual tracks together. Leave both
                    empty for the whole library. Filters below narrow your
                    selection.
                  </p>
                  <div class="row tabs">
                    {#each [true, false] as albums}
                      <button
                        class:active={pickingAlbums === albums}
                        onclick={() => {
                          pickingAlbums = albums;
                          needle = "";
                          pickPage = 1;
                        }}
                      >
                        {albums ? "Albums" : "Songs"}
                      </button>
                    {/each}<button
                      onclick={() =>
                        (draft = { ...draft, albums: [], songs: [] })}
                    >
                      Clear selection
                    </button>
                  </div>
                  <input
                    aria-label="Find in collection"
                    placeholder="Search by name or artist"
                    bind:value={needle}
                    oninput={() => (pickPage = 1)}
                  />
                  {#each choices.slice((pickPage - 1) * 6, pickPage * 6) as [id, text]}
                    <label>
                      <input
                        type="checkbox"
                        checked={chosenIds.includes(id)}
                        onchange={() => toggleChoice(id)}
                      />
                      {text}
                    </label>
                  {/each}
                  <Pager
                    label="Collection pages"
                    page={pickPage}
                    count={choices.length}
                    size={6}
                    change={(p) => (pickPage = p)}
                  />
                </details>
              </div>
              <div>
                <h2><Icon name="sliders" size={20} />Tags, moods and genres</h2>
                <p class="hint">
                  Separate exact names with commas. Exclusions always win.
                </p>
                <div class="mixFields">
                  <label>
                    Include<input
                      bind:value={draft.include}
                      placeholder="happy, energetic"
                    />
                  </label>
                  <label>
                    Exclude<input
                      bind:value={draft.exclude}
                      placeholder="live, sad"
                    />
                  </label>
                </div>
                {#if labels.length}<div class="mixLabels scroll">
                    {#each labels.filter((l) => !l.includes(",")) as l}
                      {@const chosen = draft.include
                        .toLowerCase()
                        .split(",")
                        .map((x) => x.trim())
                        .includes(l)}
                      <button
                        aria-pressed={chosen}
                        class:gold={chosen}
                        onclick={() => {
                          const items = draft.include
                            .split(",")
                            .map((x) => x.trim())
                            .filter(Boolean);
                          draft.include = (
                            chosen
                              ? items.filter((x) => x.toLowerCase() !== l)
                              : [...items, l]
                          ).join(", ");
                        }}
                      >
                        {l}
                      </button>{/each}
                  </div>{/if}
                <label>
                  <input type="checkbox" bind:checked={draft.all} /> Require every
                  included tag
                </label>{#if draft.history}<label>
                    <input
                      type="checkbox"
                      checked
                      onchange={() =>
                        (draft = { ...draft, history: undefined })}
                    />
                    {draft.history === "unheard"
                      ? "Only songs never played in Oto"
                      : "Only songs last played over 30 days ago"}
                  </label>{/if}
              </div>
              <div>
                <h2 aria-live="polite">
                  <Icon name="shuffle" size={20} />{preview.length} matching {preview.length ===
                  1
                    ? "song"
                    : "songs"}
                </h2>
                {#each preview.slice(0, 3) as t}<div class="mixSample">
                    <Artwork
                      kind="thumbnail"
                      {pixel}
                      sources={artwork(media, t, covers, true)}
                    /><strong>{t.title}</strong><small>{t.artist}</small>
                  </div>{:else}<p class="hint">
                    Try removing a filter or adding another album.
                  </p>{/each}
                {#if duplicate}<p class="hint">
                    That preset name is already in use.
                  </p>{/if}

                <label>
                  Shuffle mode
                  <Dropdown
                    value={presetMode}
                    change={(v) => (presetMode = v as Mode | "")}
                    options={[
                      { value: "", label: "Use playback default" },
                      ...modes.map((value) => ({ value, label: value })),
                    ]}
                  />
                </label>
                <div class="mixActions">
                  <button
                    class="gold"
                    disabled={!profile || !preset.trim() || duplicate}
                    onclick={() => storeMix()}
                  >
                    Save preset
                  </button>
                  <button onclick={resetDraft}>
                    Cancel
                  </button>{#if editingMix}<button
                      class="mixRemove"
                      onclick={() => storeMix(editingMix)}
                    >
                      Remove preset
                    </button>{/if}
                </div>
              </div>
            {/if}
          </div>
        {:else}
          {#if activePreset}<button
              onclick={() => {
                go("Library");
                browser?.reset();
              }}
            >
              {activePreset} &times; Clear preset
            </button>{/if}
          <Library
            bind:this={browser}
            {covers}
            {pixel}
            {media}
            library={visibleLibrary}
            tags={searchTags}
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
    <button
      title={wantPlayback ? "Pause" : "Play"}
      class="gold"
      onclick={toggle}
    >
      <Icon name={wantPlayback ? "pause" : "play"} />
    </button>
    <button title="Next" onclick={() => step(1)}>
      <Icon name="next" size={18} />
    </button>
    <button
      title={repeatOne ? "Repeat song" : "Repeat queue"}
      class:lit={repeat || repeatOne}
      onclick={() => {
        if (repeatOne) repeatOne = false;
        else repeat = !repeat;
        checkpoint();
      }}
    >
      <Icon name="repeat" />{#if repeatOne}1{/if}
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
