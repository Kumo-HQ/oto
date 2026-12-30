# Oto

Oto is a Windows and macOS music player for Navidrome. Shuffle your entire library, sing along with timed lyrics, and let the artwork and mood of each song change the room. You can try the built-in *Midnight Rain* demo without a server.

## Installation

[Download for Windows x64](https://github.com/Kumo-HQ/oto/releases/latest/download/Oto-Windows-x64.exe) | [Download for macOS](https://github.com/Kumo-HQ/oto/releases/latest/download/Oto-macOS-universal.dmg) | [Releases and SHA-256 checksums](https://github.com/Kumo-HQ/oto/releases/latest)

- **Windows x64** — Run the EXE installer. Windows may warn about an unknown publisher because the installer is unsigned.
- **macOS 12 or later** — Open the universal DMG, drag Oto into **Applications**, then launch it from there. The same download works on Apple Silicon and Intel.

### If Apple cannot verify Oto

Oto is ad hoc signed and has not been notarized by Apple. Only follow these steps if you trust the build and downloaded it from [Oto’s GitHub releases](https://github.com/Kumo-HQ/oto/releases).

1. Try opening Oto from **Applications** and dismiss the verification warning.
2. Open **System Settings → Privacy & Security** and scroll to **Security**. On macOS Monterey, use **System Preferences → Security & Privacy → General**.
3. Click **Open Anyway** next to Oto, authenticate if prompted, then click **Open**.

This creates an exception for Oto only. Leave Gatekeeper enabled. If macOS reports malware or says the app is damaged, stop and check the download. See the [installation guide](INSTALL.md) and [Apple’s instructions](https://support.apple.com/en-us/102445).

Oto uses existing Navidrome emotion tags without installing a model. For untagged songs, choose **Settings → Emotions → Download analyzer**.

### Updating Oto

Oto checks GitHub on launch and every six hours while open. A dot on **Settings** indicates an update. Open **Settings → Updates** to check manually or select **Update now**. Finish any unsaved edits first. Oto downloads the package, verifies its signature and version, saves the current playback position and restarts. Your local library, settings, playlists, lyrics and downloaded analyzer stay in place. The update signature is separate from Apple notarization and Windows publisher certification.

If your version has no Updates section, install the latest EXE over your Windows installation or replace Oto in Applications with the copy from the DMG. Quit the old app first, including the tray or menu bar. Keep your app data. For portable Windows copies, switch to the installed app and update any old shortcuts.

Each push to `main` runs the tests and packages both installers. GitHub publishes a versioned release after both builds pass.

[Build on Windows](#build-on-windows) · [Connect to Navidrome](#connect-to-navidrome) · [Presets](#presets-and-oto-recommend) · [Atmospheres](#emotion-atmospheres) · [Desktop overlays](#desktop)

![Oto playing Midnight Rain with the Sakura Garden scene, spinning disc, queue and synced lyrics](docs/now-playing.png)

**Now Playing**, **Library**, **Presets** and **Insights** sit at the top of the sidebar. **Tag Manager** and the two studios sit above **Settings**. Both studios open the current song. Press **Ctrl+B** to collapse the sidebar or **Ctrl+K** to search.

| What you want to do | Where to start |
| --- | --- |
| Find lyrics while you listen | Turn on [Auto-find](#lyrics-in-now-playing) in Now Playing. |
| Keep lyrics visible over fullscreen Mac apps | Turn on [Lyric Island](#lyric-island-on-macos) and choose a display. |
| Sing along on a second display | Move Oto to that display and open [Fullscreen lyrics](#fullscreen-lyrics). |
| Fix late lyrics or add timestamps by ear | Open [Lyrics Studio](#lyrics-studio). |
| Remove a music video intro and keep lyrics in sync | Preview a trim in [Audio Studio](#audio-studio). |
| Change the scene for a song | Open [Manage tags](#local-emotions) in Now Playing. |

*Screenshots use the demo recording and sample library, connection, lyrics and emotion data.*

## Build on Windows

Install Node.js 24, stable Rust with the MSVC toolchain, Visual Studio C++ Build Tools, and WebView2. From the repository root, run

```powershell
npm ci
npm run tauri build -- --no-bundle
```

Launch `src-tauri/target/release/oto.exe`. Close the window to keep listening from the system tray. Right-click the cassette to quit.

## Connect to Navidrome

Open **Settings**, enter the server base URL without `/rest`, and choose a username and password or an API key. API keys require a server that supports `tokenInfo`. Use HTTPS for remote connections. Oto indexes songs through paginated `search3` requests and requests MP3 streams on demand. Seeking depends on server support.

**Keep me signed in** saves one login in Windows Credential Manager or macOS Keychain after a successful sync. Sign out or select **Forget saved login** to remove it. Uncheck the option for a session-only login. The server address and username remain in local WebView storage. After syncing, Oto restores the current track paused.

### Keyboard controls

Use your keyboard’s **Play/Pause**, **Next**, **Previous** and **Stop** media keys. Pause keeps your place. Stop returns to the beginning of the song. In the background, the operating system chooses which media session receives these keys.

On Windows, enable **Settings → Media keys → Send media keys directly to Oto** to give Oto priority while it runs, including in the tray. This also enables **Ctrl + Shift + F5 / F6 / F7 / F8** for Previous, Play/Pause, Next and Stop respectively. Turn it off to return control to Windows.

With Oto focused, use **Space** to play or pause and **Ctrl + ← / →** (**⌘ + ← / →** on Mac) to move through the queue. These shortcuts leave text fields and studio editing controls alone.

### Audio cache and stream recovery

Open **Settings → Audio cache** to see how much music is stored on this device. Adjust the slider from **Off** to **100 GB** (default **5 GB**). The library estimate uses track durations and source bitrates, assuming 192 kbps when unknown. Navidrome transcoding can change the actual size.

Oto downloads complete MP3s up to 64 MiB independently of the player. Playback uses a local copy when available. If the download takes over four seconds, the player can stream directly while the download finishes. After two seconds of playback, Oto prepares the next two predictable queue entries in order. Repeat-one and unpredictable reshuffles skip unnecessary downloads. Turning the cache off disables these downloads. It removes the least recently played files first. The limit covers all accounts on the device, with separate files for each server and user. **Clear cache** removes local audio copies without changing Navidrome or listening history. Setting the limit to **Off** also clears the cache.

### Offline playback

Save your login and play music with the audio cache on. If Navidrome is unreachable on the next launch, Oto opens the saved account's playable tracks. To try this while connected, choose **Settings → Connection → Use cached audio**. The header shows the offline song count. Choose **Reconnect** in the same section to restore the full library without stopping the current track.

Choose **Now Playing → Download queue** to save every track across all queue pages. Oto protects existing copies and downloads missing songs one at a time. Stop finishes the current transfer. Click Download queue again to pick up missing songs. If the queue exceeds your limit, raise it in **Settings → Audio cache** and retry.

The **Details** pass saves artwork once per cover ID, existing Navidrome lyrics and available emotion tags for saved songs. Enable Furigana and its Bridge sync to fetch available readings. Repeat **Download queue** to retry missing details. Existing audio for the same account and track version is reused. Oto preserves edited lyrics, rejected versions and manual tags.

**Settings → Offline downloads** stores the following preferences per account. Full-library downloads, missing details, idle-only scheduling and deletion are off by default.

- **Automatically download new songs** saves missing audio from the entire library when enabled, at online startup and after each successful refresh. The existing audio cache limit applies. This can download your entire collection on first use.
- **Automatically download missing details** checks protected songs only, even if automatic audio downloads are disabled. Unavailable details are retried after a day, or an hour for request errors. Download queue bypasses that delay.
- **Download only when idle** waits for five minutes without system input. Automatic downloads pause between tracks when you return. Manual queue downloads start immediately.

- **Automatically update modified songs** (on by default) replaces protected downloads when Navidrome reports a change to size, duration, creation time or modification time. A title or tag change alone reuses the audio. A file rewrite that also changes these fields can trigger a download. The old file stays available offline until a new copy is saved and protected. Allow space for both versions during the swap.
- **Automatically refresh changed metadata** (on by default) refreshes artwork, server lyrics and moods for downloaded tracks when their library record changes. Unreported changes, such as replacing a sidecar without changing the library record, may be missed. Edited lyrics and manual tag overrides are preserved.
- **Remove songs deleted from Navidrome** starts a seven-day grace period on the first successful sync that misses a song. A later successful sync must confirm the absence before Oto removes the local audio and catalog entry. Returning tracks and disabling cleanup cancel the countdown. Oto leaves listening history and personal edits intact. This setting never deletes files from Navidrome.

**Sync status** shows the last successful scan, protected downloads, pending updates, grace period count, cumulative removals and audio space reclaimed for the account.

The app must be running. Use **Settings → Connection → Refresh library** to choose the interval (30 minutes by default). Automatic downloads leave playback and the queue alone. Stopping a run keeps completed downloads. Turn off the switches to prevent future runs.

**Settings → Queue downloads** offers two optional steps, both off by default. Search online for missing lyrics using the normal provider limits, or run the installed emotion analyzer on saved MP3s. The queue job does not upload changes. Stop takes effect between requests. Clearing the audio cache also removes downloaded artwork. Lyrics, readings and tags stay in your local profile.

Offline playback uses complete cached MP3s on this device. Queue downloads are protected from automatic eviction. Other cached tracks can be evicted as the cache fills. Clearing it removes offline audio. Local lyrics and previously saved tags work without a connection. Oto checks saved lyrics first. When automatic lyrics are enabled, Oto can still search LRCLIB while using cached audio. Failed searches retry after connectivity returns. The installed emotion analyzer can run locally. If startup falls back to cached audio, Oto automatically retries Navidrome every minute. Choosing **Use cached audio** keeps Navidrome disconnected until you choose **Reconnect**. An invalid login does not trigger automatic fallback.

### Stream recovery

When a stream fails, stops buffering or pauses unexpectedly, Oto retries up to four times from the last playback position. Pause or switch songs to cancel. **Settings → Audio cache → Playback diagnostics** shows the last 30 events for the current session, including cache activity, stream failures and retries. No song titles, server addresses or credentials are recorded there.

### Library refresh

Oto checks the connected library every 30 minutes. In **Settings → Connection**, choose 15 minutes, 30 minutes, 1 hour, 3 hours or **Manual only**. **Sync now** checks immediately. Navidrome must finish scanning the music files before Oto can see them.

Open **Library → Recently Added** for the newest songs first. Oto uses the dates supplied by Navidrome. When a date is missing, it remembers when the song first appeared after the initial import.

Refreshing leaves the current stream, playback position and history alone. New songs join the remaining shuffle queue without changing the order of existing tracks. Artist, album, search and preset queues only receive matching additions. Ordered queues append new songs. A failed request leaves the library available for another attempt.

## Listening

- Open an album to play it in disc and track order. Hover over an album cover or focus it with the keyboard to reveal the disc.
- Shuffle all matching songs across every page, or restrict playback to an artist or album.
- Click the spinning CD to toggle rotation. While paused, click to rotate it a quarter turn. Pixelation is optional in Settings.
- Click a synced lyric to seek or drag the lyrics and release at the desired timestamp.
- Add personal tags in Now Playing and save searches as presets.

## Listening insights

Open **Insights** to see the last 7, 30 or 365 calendar days or all recorded history for this profile. Refresh to include the current session. The line chart shows daily or monthly listening time. Switch the donut between primary emotion and artist to see how you spent that time. History is local to Oto on this PC and excludes other Navidrome clients. The activity grid shows up to one year. Hover over a day for its listening time. Oto groups a listen by the day it started on this PC.

Time includes short visits. Play counts and library coverage require 30 seconds or half a track, whichever comes first. Rankings use elapsed listening time and the current library metadata, including the current primary emotion. Songs removed from the library still contribute to total time and play counts. The two shuffle buttons always use your full Oto history, even when a shorter date range is selected.

## Tag Manager

Search the library by artist, album or title, select individual songs across pages or choose **Select all matches**, then add or remove a personal tag. **Untagged** finds songs without personal tags. Changing the search or filter clears the selection.

To fix a typo, choose the misspelled tag and enter its replacement. Choosing an existing tag merges the two. Check the affected track count and confirm. The old spelling becomes an alias for future assignments and preset include/exclude filters. Forgetting an alias keeps existing corrections. **Undo** reverts the last change while the manager is open.

Personal tags are stored per profile on this PC. Bulk edits leave audio files, Navidrome metadata and emotion analysis untouched. Use **Manage tags** in Now Playing for per-track emotion corrections.

## Presets and Oto Recommend

In **Presets**, combine individual songs and albums, then narrow the selection by search words, tags, moods or genres. Leave the collection empty to search the whole library. Choose a shuffle mode for each preset. Oto evaluates membership again when launching a mix. The current queue stays intact when you edit a preset.

![Two saved presets and three suggested mixes with tag descriptions, song counts and playback controls](docs/presets.png)

Turn on **Oto Recommend** in Settings or choose **Enable weekly suggestions** in Presets. Oto suggests up to four mixes from your tags and local listening history. Names and rules are stored per profile. Suggestions refresh each Monday, when you click **Refresh**, or when the library size changes by at least 20% and at least 10 tracks. Dismissals last until Monday.

Click a suggestion to see why it was picked and preview up to five songs. Choose **Play** to shuffle it, **+ Save** to keep it, or expand the row for **Customize** and **Dismiss**. Saved copies keep their own dynamic rules. No additional model or online recommendation service is required.

## Shuffle

Choose a default in **Settings > Playback**. Click **Shuffle all** to include every matching track across all pages once per cycle. Right-click the player's shuffle button to change the current queue only. A saved search preset can use its own mode or follow the default.

| Mode | Play order |
| --- | --- |
| Balanced | Spaces artists where possible. Within an artist it spaces albums. Within one album it shuffles freely. |
| True Random | Gives each track an equal chance at each position. |
| Discovery | Starts with unheard tracks, then plays the least recently heard first. |
| Album Shuffle | Randomizes releases and preserves disc and track order within each release. |
| Smart Shuffle | Combines spacing with a preference for tracks outside the recent listening window. |

Adjust the spacing, recent listening window and whether to generate a new order on repeat in Playback. Spacing relaxes when there are too few choices. No selection is capped.

## Emotion atmospheres

**Dynamic atmosphere** draws colors from the current artwork. Turn on **Emotion effects** in Settings too, then open **Now Playing → Manage tags** and add an emotion. Try `sakura` for drifting blossoms over Mount Fuji or `retro` for a neon highway. The first recognized tag selects the scene. You can pick tags by hand without installing an analyzer.

![Six scenes rendered by Oto, each labeled with the tag that activates it](docs/atmospheres.png)

Oto has 14 effects. Here are tags you can use to try each one.

| Scene | Example tag | Scene | Example tag |
| --- | --- | --- | --- |
| Sakura Garden | `sakura` | Drifting petals | `spring` |
| Northern lights | `calm` | Shooting stars | `space` |
| Neon highway | `retro` | Stage lights | `party` |
| Mountain peaks | `adventure` | Ocean tides | `relaxing` |
| Snowflakes | `winter` | Rain | `sad` |
| Hearts | `love` | Bats | `horror` |
| Sparks | `energetic` | Stars | `dreamy` |

The mini player and desktop lyrics follow the song's effect. The standalone desktop waveform stays clear of particles so you can see the audio levels.

## Local emotions

![Manage tags showing sample energy and positivity scores, editable emotions and Sakura Garden behind the dialog](docs/emotion-tags.png)

Music2Emo can suggest emotions and estimate energy and positivity as you listen. Your added emotions take priority, and removed ones stay hidden after re-analysis. **Save tags** stores changes in your local profile. You can search your library by these tags.

Enable **Settings → Automatic publishing → Auto-sync emotion tags** to publish on playback, completed analysis and saved corrections. This is off by default. Additional file emotions require manual review unless explicitly removed. In **Manage tags**, click the top-right tick to recheck without writing. **Waiting for scan** means the file is saved. **Verified in Navidrome** means a fresh song lookup matched the Oto emotions.

For optional per-song publishing, enable `OTO_ENABLE_EMOTIONS=true` in Oto Bridge 0.4.0 or later and recreate it. In Manage tags choose **Sync emotions**, review the MP3 path and before/after lists, then **Save and sync**. This replaces the file’s Oto emotion tags, including clearing them when the new list is empty. The bridge backs up the MP3 first. Existing unrelated moods are preserved. Navidrome reads the new moods after scanning. Personal tags, scores and correction history stay local. Use supported ID3v2.4 MP3s and lowercase ASCII emotion names with digits or hyphens.

### Install the optional analyzer

On Windows x64, Apple Silicon or Intel Mac, choose **Settings → Emotions → Download analyzer**. Allow 5 GB free and keep Oto open. This installs a private runtime under the app data folder in `AnalyzerSetup`, using uv, Python, PyPI and PyTorch libraries, GitHub and Hugging Face. Oto verifies the setup tool and model files against pinned SHA-256 hashes before use. If interrupted, retry from Settings. Existing installations are retained. Analysis runs locally.

Before each local analysis, Oto checks the installed Python packages. If a required package is missing, Oto restores it to a private `repair/packages` folder using the pinned installer and package versions. Healthy checks work offline. Repairs may need internet access. A failed repair pauses further attempts for five minutes and records details in `repair/repair.log` under the active analyzer folder. The check covers missing dependencies and top-level modules. It does not replace missing model weights or a broken Python runtime.

The manually installed Windows worker expects a trusted Python environment under `%LOCALAPPDATA%\music.oto.desktop\Analyzer\env` and [Music2Emotion](https://github.com/AMAAI-Lab/Music2Emotion/tree/c5f7984f78d9928b841f25bd05a47377c12c58ca) under the adjacent `Music2Emotion` folder, with the [MERT-v1-95M](https://huggingface.co/m-a-p/MERT-v1-95M/tree/12af15fef9d0ac838c3f475bfbbf26d2060dd4f5) Transformers checkpoint and Python files in `mert95`. The worker runs Python code from these directories. Use only trusted dependencies. Models are not bundled.

Under **Settings → Emotions**, Analyze on play starts after 3.2 seconds. The analyzer downloads the original recording from Navidrome (128 MiB limit), decodes a temporary WAV locally, then exits and caches the result. Playback and next-song preparation skip automatic analysis if Navidrome already provides `oto-emotion:` tags. If the library has no such tags, Oto checks the song directly before analyzing. A failed lookup defers automatic analysis. You can still choose manual analysis in Manage tags.

On Apple Silicon, Oto tries Metal for MERT feature extraction and falls back to CPU. Intel Macs use CPU. Mac CPU protection delays analysis when one-minute system load reaches 80% of the logical CPU count. On Windows, GPU protection defers startup for 30 seconds when the NVIDIA utility reports at least 70% utilization. It does not pause an active job. Manual analysis bypasses this check.

The authenticated controller status includes `emotion` (tags, personal, primary, energy, valence and suggested effect) and `atmosphere` (enabled, effect and RGB palette). The effect is none if Dynamic atmosphere or Emotion effects is disabled. Energy and valence are on a 1–9 scale or null before analysis.

## Desktop

### Lyric Island on macOS

**Lyric Island stays visible above other apps, even in fullscreen.** Switch apps or swipe between macOS Spaces while the lyrics keep playing on your chosen display. Clicks pass through the island, so you can keep working without giving Oto keyboard focus.

Turn on **Settings → Lyric Island** and choose **Island display**. You can also toggle it from Oto’s menu bar icon. Lyric Island works independently of the desktop lyrics overlay.

Closing the main window keeps playback and Lyric Island running. Click Oto in the Dock or choose **Open Oto** from the menu bar icon to bring the player back. Choose **Quit Oto** to close all windows and stop playback.

During playback, the island expands from the top edge of the screen. On a Mac with a notch, the song title and artist sit on either side of the camera, with one continuous lyric line centered inside the expanded island below it. During instrumental passages, the title and artist take the place of the lyrics.

- Turn on **Karaoke highlight** to follow the current line. Long lines scroll with the music, and Japanese readings follow your language settings.
- Move the pointer into the menu bar to reveal the menus. Move it away to bring the lyrics back.
- Pause playback to collapse the island. Oto also hides it while its own [fullscreen lyrics](#fullscreen-lyrics) are in focus on the same display.

![Oto mini player on the left with separate karaoke lyrics and waveform overlays on the right](docs/desktop.png)

Use **Settings → Mini player** and **Settings → Desktop overlays** or right-click Oto in the Windows tray or open its macOS menu bar menu to toggle three independent features. They start off and Oto remembers your choices on this PC.

- **Mini player** stays on top and accepts clicks. Drag the song title to move it. Use its buttons to change volume, skip tracks, pause, return to Oto or close the mini player. The small window icon beside Search also toggles it.
- **Desktop lyrics** shows the previous, current and next lines when a track has timed lyrics.
- **Waveform** displays live audio from Oto while music plays.

In **Settings → Desktop overlays**, enable lyrics and waveform separately and choose a display for each. Select **Edit layout** to drag each overlay or resize it from the lower-right corner. **Lock** on either overlay saves both positions and allows clicks through to the apps underneath. You can also toggle editing from the tray. Oto starts with the layout locked. **Reset layout** restores the default sizes and positions on the selected displays. Desktop lyrics and the mini player scroll through three lines. Enable **Karaoke highlight** to sweep across each line between timestamps. This estimates progress within a line. In **Settings → Mini player**, select Default, Compact, Karaoke or Visualizer, then toggle artwork, lyrics, waveform, controls and progress individually. The window adjusts its height automatically. You can also hide the lyrics area for tracks without synced lyrics. **Mini player** and **Desktop overlays** each have independent karaoke and waveform settings. Choose Mirror, Skyline, Pixels or Ribbon, select a color palette and adjust sync strength from 25% to 250% to control visual sensitivity without changing volume.

Closing Oto's main window leaves these views running. Choose **Quit Oto** in the tray to exit completely.

## Lyrics in Now Playing

Turn on **Auto-find** in Now Playing or **Settings → Lyrics**. When you play a song, Oto checks this PC, then Navidrome. If neither has lyrics, Oto searches [LRCLIB](https://lrclib.net/docs) and saves the first matching title locally. By default, only tracks you play trigger a lookup. [Publishing to Navidrome](#publish-synced-lyrics) is a separate option.

In **Settings → Prepare next song**, opt into finding lyrics or analyzing emotions for the next queued track after 15 seconds of playback. Each requires its corresponding automatic feature. Oto skips repeat-one and unpredictable reshuffles. It keeps upcoming lyrics in memory and emotion analysis in the local profile. Preparation never publishes to the Bridge. Automatic publishing waits for playback.

LRCLIB requests run one at a time with at least 350 ms between them. Oto respects Retry-After on throttling. Unsuccessful automatic searches are cached per profile for 24 hours unless the title or artist changes. Manual searches bypass that cache but still respect throttling.

If you hear a different recording, choose **Change version**. If there are no lyrics yet, choose **Search lyrics**. Enter a title alone or combine it with the artist in either order using spaces or a dash, expand a result, then choose **Use these lyrics**. For lines that appear too early or too late, open [Lyrics Studio](#lyrics-studio).

Oto tries up to five searches and merges duplicate results. The library artist is a hint so collection names can stay in your tags. Online lookup sends your query or song title and sometimes the artist to LRCLIB through a separate HTTPS client without Navidrome credentials. Oto uses artist, album, timing and duration to rank recordings. It also tries alternate Chinese spellings with OpenCC. See [OpenCC notices](public/opencc-notices.txt).

In **Now Playing**, open **Change version** and choose **No version is correct** below the results to hide this song’s lyrics and pause automatic matching and publishing for this local profile. Your edits remain available. Choose **Undo rejection** or manually select a replacement to resume.

Rejection alone leaves the server untouched. For a recorded upload, **Undo server upload** lets you review the audio path and restore the previous LRC or archive a newly created LRC (Bridge 0.3.0 or later). **Restore archived upload** reverses that server action. Changed files are protected. Allow Navidrome time to rescan.

### Japanese readings

Open **Settings → Lyrics → Language settings** to enable **Furigana**. This is off by default. Oto shows hiragana above kanji in Now Playing, fullscreen, the Lyrics Studio preview, the mini player and the desktop lyrics overlay. Karaoke highlighting includes the readings. Auto looks for kana in the title and lyrics. Use **Always show** for a kanji-only song or **Always hide** to correct a false match.

Oto uses the bundled [Kuromoji dictionary and tokenizer](https://github.com/faanau/kuromoji-js) offline. The dictionary loads on demand. Readings are estimates and may differ from an artist’s pronunciation. Oto caches them for the current profile without editing lyric files. The local player status includes an optional `furigana` array aligned with `cues`. Each entry contains ranges of the form `[start, end, reading]` using UTF-16 offsets with an exclusive end. `cueIndex` identifies the active cue, or -1 before the first line. The local search API can match kana against previously analyzed titles and lyrics when Furigana is enabled. For example, use `{"action":"searchLibrary","kind":"song","query":"やさしいすいせい"}` to find 優しい彗星. No voice recording is required.

#### Share readings between computers

Connect each PC to the same [Oto Bridge v0.6.0 or later](https://github.com/Kumo-HQ/oto-bridge#supplementary-metadata-060). Under **Settings → Lyrics → Language settings → Japanese**, enable **Furigana** and **Auto-sync Furigana**. Both are off by default. Play the track, then check Language settings for its sync status.

Oto shares the title reading, Japanese reading ranges and a fingerprint of the title and lyric text. The Bridge stores these under its existing backup mount. The original song and lyrics must still be available on the other PC. Exact matches reuse the first stored readings. Timing changes keep the same key, while title or text changes start a new record. Per-song display preferences stay local. If the Bridge is unavailable, Oto uses local readings and tries again on subsequent playback.

## Fullscreen lyrics

Move Oto to the monitor you want to use. In **Now Playing**, select **Fullscreen lyrics** in the bottom-right corner of the lyrics panel. The current line stays centered as the song plays, with the song title and artist above it. Dynamic atmosphere stays visible when enabled.

![Oto showing Midnight Rain in fullscreen with the active lyric highlighted in gold, playback controls below and the exit button at bottom right](docs/fullscreen-lyrics.png)

Toggle **Karaoke** in the bottom-left corner or use **Settings → Fullscreen lyrics → Karaoke highlight**. The gold highlight moves across each line using line timestamps to estimate progress. This setting is independent of the mini player and desktop overlay.

Click a timed line or drag the lyrics to seek. Use the controls at the bottom to pause, resume or change songs without leaving fullscreen.

Oto temporarily hides its lyrics overlay, waveform and mini player on this monitor. They stay visible on other monitors. Press **Esc** or click **Exit fullscreen** in the bottom-right corner to restore the desktop layout.

## Lyrics Studio

### Adjust synced lyrics

Open **Lyrics Studio** while the song plays. The audio waveform fills in as you listen. The gold playhead shows where you are in both lanes.

![Lyrics Studio with the audio waveform above editable lyric blocks and a 0.30-second delay applied to all lines](docs/lyrics-studio.png)

- **Every line is early or late.** Drag the lyric blocks together. For example, if the words appear 0.30 seconds early, move **All lyrics** to **+0.30 s**.
- **Only one transition is off.** Drag the divider between two lines. Moving it right extends the previous line and delays the next. Later timestamps stay fixed.

Click the audio lane to seek. Zoom in for finer control. With the lyrics lane focused, use the arrow keys for 50 ms steps or hold **Shift** for 10 ms steps. Choose **All lyrics** to return from a selected divider to the whole track.

Choose **Save timing** before leaving the page or changing songs. Oto keeps the original timestamps on this PC. **Reset** previews the original timing. Save to keep the reset.

### Time plain lyrics by ear

![Lyrics Studio in Mark line mode with three of six lines timed and the fourth line ready to mark](docs/mark-lines.png)

Press **Space** or click **Mark line** as you hear the first word of each highlighted line. Each mark closes the previous block. Oto saves your progress locally. If you miss a cue, **Undo** removes the last mark and rewinds to two seconds before it. After the final line, choose **Save timeline**. You can now fine-tune individual transitions in the editor.

## Audio Studio

Trim an intro or outro from the current MP3 and keep the same filename in Navidrome. You can preview the edit in Oto before connecting a bridge.

![Audio Studio keeping 3 to 19 seconds of Midnight Rain and showing four shifted lyric timestamps](docs/audio-studio.png)

### Listen to the cut

1. Drag the gold boundaries around the part to keep. You can also play the song and click **Set here** at each boundary, then adjust in 0.1-second steps.
2. Choose **Play selection** to hear the kept audio or **Play ending** to check the ending. The waveform fills as you listen. MP3 cuts snap to audio frames.
3. Check the lyric lane and timestamp list. In the example above, keeping **00:03 to 00:19** produces a 16-second clip. The first retained line moves from **00:04 to 00:01**. Lines starting before the selection or at or beyond its end are removed.

### Save audio and lyrics independently

In **Save audio**, choose **Audio only** to leave both local and server lyrics unchanged. Use this if you already adjusted the lyrics or plan to edit them later. Oto selects it automatically when you rejected the lyrics or no lines start inside the cut.

Choose **Crop and shift lyrics with audio** to move matching lines with the cut. **Back up and remove lyrics** removes the matching server LRC for all listeners and leaves lyrics hidden for this song on this PC. The Bridge keeps the MP3 and LRC backup for restoration. Independent edits with an existing server LRC require Oto Bridge 0.6.1 or later.

### Library requests for local agents

Use the authenticated controller above. Send {"action":"searchLibrary","kind":"artist","query":"Kai"} to search the loaded profile. Kinds include auto, artist, album, song, lyrics, mood and library. The library kind needs no query. An optional artist narrows a song or album. By default, Oto returns up to ten ranked matches with IDs and counts. For local speech matching, send `{"action":"searchLibrary","kind":"artist","listAll":true}` without a query to list all artists. This also works for `album` and `song`. Lyrics are searched locally in saved text and are omitted from the search response.

To start a match, resend the search fields with action playSelection and the exact returned id. Oto resolves again before replacing the queue. Albums default to disc and track order. Artists and moods shuffle their matches. A song or lyric match starts first, followed by the shuffled library. Override mode with ordered, shuffle or only (single song). Check status for the returned revision, playback progress and shuffle state.

Use action next or previous for navigation. For action queueControl, pass control replay, repeatOne, repeatAll, repeatOff, shuffleOn or shuffleOff. A replay starts the current track again. RepeatOne loops it until disabled or another selection starts.

### Publish and restore

Publishing requires [Oto Bridge v0.5.0 or later](https://github.com/Kumo-HQ/oto-bridge#readme), Navidrome download access and a writable backup folder outside the music library. Set `OTO_ENABLE_AUDIO=true` in the bridge container and recreate it. Connect the bridge in **Settings → Oto Bridge**.

1. Select **Save audio**. Oto looks for a unique MP3 match. Verify the relative path and review the lyric timestamps again.
2. Confirm with **Back up and replace**. The bridge backs up the original MP3 and any matching `.lrc` file before replacing them. Allow Navidrome to rescan so other listeners see the new duration and lyrics.
3. To undo a trim, choose **Restore previous backup**, then **Confirm restore**. If the trim created a new sidecar, restoring removes it.

**Before editing a shared library**, try a copy first. The bridge supports standard MP3s up to 128 MiB and simple UTF-8 LRC timestamps such as `[00:04.00]`. An existing same-name `.lrc` takes priority over local lyrics. If absent, Oto supplies its synced lyrics when available. Plain text has no timestamps to shift. Embedded lyrics and some ID3 variants are unsupported.

One-click restore requires the exact edited audio and lyric version. Later tag or lyric changes can require manual recovery. Keep the backup folder and its JSON manifests.

## Publish synced lyrics

[Oto Bridge](https://github.com/Kumo-HQ/oto-bridge) is an optional Docker service with write access to your music folder. Connect to Navidrome, then use **Settings → Oto Bridge** to test and save a separate bridge URL and key in Windows Credential Manager or macOS Keychain. Enter a base URL such as `http://192.168.1.50:4534` using the server’s LAN IP and published port. Do not append `/health`. HTTP sends the key and lyrics unencrypted and is limited to private IPs and loopback. Use HTTPS outside a trusted LAN.

In **Lyrics Studio**, save the timeline locally, then choose **Publish lyrics**. Check the audio path relative to the shared folder, preview the LRC and confirm. Navidrome may supply a virtual path. If real paths are unavailable, enter the relative filename manually. The bridge backs up existing lyrics, and Oto reads the server's synced lyrics back for verification. Publishing is manual by default. Under **Settings → Oto Bridge → Automatic publishing**, enable either option after testing your connection.

- **Auto-upload discovered lyrics** publishes the timed match you see during playback, including previous local matches and versions you select. Artist and duration help rank results but never require approval. Enable Auto-find separately to search for missing lyrics.
- **Auto-upload edited lyrics** publishes saved timing changes and completed timelines. Saved local lyrics are checked again on playback, one song at a time. Rejected songs and untimed text are skipped.
- Both modes can update an unchanged file previously published and verified by this profile. Existing unrelated lyrics and outside edits are protected. Use **Change version** to correct a recording.
- For virtual paths, Bridge 0.3.0 can locate a unique file by size and SHA-256 of the middle 64 KiB. This requires access to original audio downloads with range support. Only the size and hash go to the bridge. If there is no unique match, set the relative path in Lyrics Studio. While the server catches up, **Saved · awaiting Navidrome** means the bridge has saved the file. Oto retries the read five times over roughly 48 seconds without repeating the write, then checks again when the track loads. **Verified in Navidrome** means the returned lines and timing match.

## Local data

Oto stores metadata, tags, presets, lyric edits, playback settings, queue order, position and listening history on Windows in %LOCALAPPDATA%\music.oto.desktop\oto.sqlite3, separated by server and username. These records survive sign-out. Existing WebView data is imported on first use and retained as a backup. Credentials stay separate in Windows Credential Manager or macOS Keychain.

Listening history stays on this PC. Discovery and Smart Shuffle count a track after 30 seconds of playback or half its duration, whichever comes first. Seeking forward does not add listening time. The database records elapsed playback and how a listen ended so future statistics can distinguish skips from completed tracks.

## Local playback controls

Launch Oto.exe without arguments to show its window. Use `Oto.exe --control toggle` to control playback without bringing an existing window to the front. Other actions are `play`, `pause`, `previous`, `next`, `mute`, `volume-up` and `volume-down`. Volume changes in five percentage point steps and only affects Oto. Track changes are ignored during lyric editing.

If Oto is closed, the command starts it and waits for the saved library to sync. Keep a login saved for automatic Navidrome playback. With no saved account the player starts in demo mode.

To create Windows shortcuts for launchers such as Kuma, run `./New-Controls.ps1 -Executable "C:\Apps\Oto\Oto.exe"` with your installed path. Import the resulting files from the adjacent Controls folder as App shortcuts. Leave focus-existing-window disabled for playback actions.

### Presets for local agents

See [Presets and Oto Recommend](#presets-and-oto-recommend) for mix rules and refresh timing.

While Oto is running, read the current port and token from `%LOCALAPPDATA%\music.oto.desktop\controller.json`. Keep the token private. Send JSON via POST to `http://127.0.0.1:<port>/controller` with the `x-oto-key` header set to the token. Browser origins are rejected.

1. Send `{"action":"presets","query":"relaxing"}` to search names and keywords. Omit `query` to list all saved and enabled suggested mixes.
2. Choose an entry with a positive `count` from the returned `presets` array. Use its exact `id` in `{"action":"playPreset","id":"<returned-id>"}`.
3. A `queued` response acknowledges the command. Use `{"action":"status"}` to check playback. An unknown ID returns 404 and an empty preset returns 409.

These controls provide discovery and playback. Changes to saved rules and recommendation preferences stay in the Oto editor.

## Development

The Rust backend handles authentication and library discovery. It relays media through a loopback port with a random per-session URL. The Svelte interface uses WebView2 for audio playback and visualization.

```powershell
npm run check
npm test
npm run tauri dev
```

The demo includes generated cover art, locally synthesized audio, and illustrative lyrics.

## Roadmap

Next priorities after Insights and Tag Manager

1. Expand lyric provider coverage for Cantonese and Japanese recordings. Compare match quality, timestamps and provider permissions before enabling additional sources.
2. Suggest song languages with confidence indicators. Give manual choices priority and leave uncertain recordings unclassified, especially when written lyrics alone cannot distinguish Cantonese from Mandarin.

A later experiment will compare hummed melodies against a small local music index. Humming search is not available yet.
