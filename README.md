# Oto

Oto is a Windows desktop player for Navidrome. Shuffle your entire library, follow lyrics as you listen, and let each song set the mood with animated pixel art. Try the built-in instrumental demo without a server.

[Build on Windows](#build-on-windows) · [Connect to Navidrome](#connect-to-navidrome) · [Desktop overlays](#desktop)

![Now Playing with Auto-find enabled, a pixel-art CD and the current line highlighted under shooting stars](docs/now-playing.png)

- **[Automatic lyrics](#lyrics-in-now-playing)** checks saved lyrics and Navidrome first. Turn on Auto-find to search LRCLIB for missing lyrics as you play each song.
- **[Lyrics Studio](#lyrics-studio)** lets you drag the whole timeline, adjust one line, or tap along to create timestamps from plain text.
- **[Emotion tags](#local-emotions)** bring 14 animated scenes to the player, mini player and desktop overlays. Pick tags yourself or let Music2Emo suggest them on your PC.

*Screenshots use the Midnight Rain demo with sample connection, lyrics and emotion data.*

## Build on Windows

Install Node.js 24, stable Rust with the MSVC toolchain, Visual Studio C++ Build Tools, and WebView2. From the repository root, run

```powershell
npm ci
npm run tauri build -- --no-bundle
```

Launch `src-tauri/target/release/oto.exe`. Close the window to keep listening from the system tray. Right-click the cassette to quit.

## Connect to Navidrome

Open **Settings**, enter the server base URL without `/rest`, and choose a username and password or an API key. API keys require a server that supports `tokenInfo`. Use HTTPS for remote connections. Oto indexes songs through paginated `search3` requests and requests MP3 streams on demand. Seeking depends on server support.

**Keep me signed in** saves one login in Windows Credential Manager after a successful sync. Sign out or select **Forget saved login** to remove it. Uncheck the option for a session-only login. The server address and username remain in local WebView storage. After syncing, Oto restores the current track paused.

## Publish synced lyrics

[Oto Bridge](https://github.com/Kumo-HQ/oto-bridge) is an optional Docker service with write access to your music folder. Connect to Navidrome, then use **Settings → Oto Bridge** to test and save a separate bridge URL and key in Windows Credential Manager. Enter a base URL such as `http://192.168.1.50:4534` using the server’s LAN IP and published port. Do not append `/health`. HTTP sends the key and lyrics unencrypted and is limited to private IPs and loopback. Use HTTPS outside a trusted LAN.

In **Lyrics Studio**, save the timeline locally, then choose **Publish lyrics**. Check the audio path relative to the shared folder, preview the LRC and confirm. Navidrome may supply a virtual path. If real paths are unavailable, enter the relative filename manually. The bridge backs up existing lyrics, and Oto reads the server's synced lyrics back for verification. Publishing is manual by default. Under **Settings → Oto Bridge → Automatic publishing**, enable either option after testing your connection.

- **Auto-upload discovered lyrics** publishes the timed match you see during playback, including previous local matches and versions you select. Artist and duration help rank results but never require approval. Enable Auto-find separately to search for missing lyrics.
- **Auto-upload edited lyrics** publishes saved timing changes and completed timelines. Saved local lyrics are checked again on playback, one song at a time. Rejected songs and untimed text are skipped.
- Both modes can update an unchanged file previously published and verified by this profile. Existing unrelated lyrics and outside edits are protected. Use **Change version** to correct a recording.
- For virtual paths, Bridge 0.3.0 can locate a unique file by size and SHA-256 of the middle 64 KiB. This requires access to original audio downloads with range support. Only the size and hash go to the bridge. If there is no unique match, set the relative path in Lyrics Studio. While the server catches up, **Saved · awaiting Navidrome** means the bridge has saved the file. Oto retries the read five times over roughly 48 seconds without repeating the write, then checks again when the track loads. **Verified in Navidrome** means the returned lines and timing match.

## Local emotions

Open **Now Playing → Manage tags** or click a tag. Try `sakura` for falling blossoms over Mount Fuji, `retro` for a neon highway, or `dream` for the northern lights. Turn on **Dynamic atmosphere** and **Emotion effects** in Settings to see the scene.

![Manage tags showing sample energy and positivity scores, editable emotions and Sakura Garden behind the dialog](docs/emotion-tags.png)

Music2Emo can suggest emotions and estimate energy and positivity as you listen. Your added emotions take priority, and removed ones stay hidden after re-analysis. **Save tags** stores changes in your local profile. You can search your library by these tags.

Enable **Settings → Automatic publishing → Auto-sync emotion tags** to publish on playback, completed analysis and saved corrections. This is off by default. Additional file emotions require manual review unless explicitly removed. In **Manage tags**, click the top-right tick to recheck without writing. **Waiting for scan** means the file is saved. **Verified in Navidrome** means a fresh song lookup matched the Oto emotions.

For optional per-song publishing, enable `OTO_ENABLE_EMOTIONS=true` in the Bridge 0.4.0 container and recreate it. In Manage tags choose **Sync emotions**, review the MP3 path and before/after lists, then **Save and sync**. This replaces the file’s Oto emotion tags, including clearing them when the new list is empty. The bridge backs up the MP3 first. Existing unrelated moods are preserved. Navidrome reads the new moods after scanning. Personal tags, scores and correction history stay local. Use supported ID3v2.4 MP3s and lowercase ASCII emotion names with digits or hyphens.

On Windows x64, choose **Settings → Emotions → Download analyzer**. Allow 5 GB free and keep Oto open. This installs a private CPU runtime under the app data folder in `AnalyzerSetup`, using uv, Python, PyPI and PyTorch libraries, GitHub and Hugging Face. Oto verifies the setup tool and model files against pinned SHA-256 hashes before use. If interrupted, retry from Settings. Existing installations are retained. Analysis runs locally.

The manually installed Windows worker expects a trusted Python environment under `%LOCALAPPDATA%\music.oto.desktop\Analyzer\env` and [Music2Emotion](https://github.com/AMAAI-Lab/Music2Emotion/tree/c5f7984f78d9928b841f25bd05a47377c12c58ca) under the adjacent `Music2Emotion` folder, with the [MERT-v1-95M](https://huggingface.co/m-a-p/MERT-v1-95M/tree/12af15fef9d0ac838c3f475bfbbf26d2060dd4f5) Transformers checkpoint and Python files in `mert95`. The worker runs Python code from these directories. Use only trusted dependencies. Models are not bundled.

Under **Settings → Emotions**, Analyze on play starts after 3.2 seconds. The analyzer downloads the original recording from Navidrome (128 MiB limit), decodes a temporary WAV locally, then exits and caches the result. Automatic analysis runs once per song. GPU protection defers startup for 30 seconds when the NVIDIA utility reports at least 70% utilization. It does not pause an active job. Manual analysis bypasses this check.

The authenticated controller status includes `emotion` (tags, personal, primary, energy, valence and suggested effect) and `atmosphere` (enabled, effect and RGB palette). The effect is none if Dynamic atmosphere or Emotion effects is disabled. Energy and valence are on a 1–9 scale or null before analysis.

## Desktop

![Oto mini player on the left with separate karaoke lyrics and waveform overlays on the right](docs/desktop.png)

Use **Settings → Mini player** and **Settings → Desktop overlays** or right-click Oto in the Windows tray to toggle three independent features. They start off and Oto remembers your choices on this PC.

- **Mini player** stays on top and accepts clicks. Drag the song title to move it. Use its buttons to change volume, skip tracks, pause, return to Oto or close the mini player. The small window icon beside Search also toggles it.
- **Desktop lyrics** shows the previous, current and next lines when a track has timed lyrics.
- **Waveform** displays live audio from Oto while music plays.

In **Settings → Desktop overlays**, enable lyrics and waveform separately and choose a display for each. Select **Edit layout** to drag each overlay or resize it from the lower-right corner. **Lock** on either overlay saves both positions and allows clicks through to the apps underneath. You can also toggle editing from the tray. Oto starts with the layout locked. **Reset layout** restores the default sizes and positions on the selected displays. Desktop lyrics and the mini player scroll through three lines. Enable **Karaoke highlight** to sweep across each line between timestamps. This estimates progress within a line. In **Settings → Mini player**, select Default, Compact, Karaoke or Visualizer, then toggle artwork, lyrics, waveform, controls and progress individually. The window adjusts its height automatically. You can also hide the lyrics area for tracks without synced lyrics. **Mini player** and **Desktop overlays** each have independent karaoke and waveform settings. Choose Mirror, Skyline, Pixels or Ribbon, select a color palette and adjust sync strength from 25% to 250% to control visual sensitivity without changing volume.

Closing Oto's main window leaves these views running. Choose **Quit Oto** in the tray to exit completely.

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

## Local data

Oto stores metadata, tags, presets, lyric edits, playback settings, queue order, position and listening history in %LOCALAPPDATA%\music.oto.desktop\oto.sqlite3, separated by server and username. These records survive sign-out. Existing WebView data is imported on first use and retained as a backup. Credentials stay separate in Windows Credential Manager.

Listening history stays on this PC. Discovery and Smart Shuffle count a track after 30 seconds of playback or half its duration, whichever comes first. Seeking forward does not add listening time. The database records elapsed playback and how a listen ended so future statistics can distinguish skips from completed tracks.

## Listening

- Press **Ctrl+K** to search or **Ctrl+B** to collapse the sidebar.
- Open an album to play it in disc and track order. Hover over a CD or focus it with the keyboard to turn it slightly.
- Shuffle all matching songs across every page, or restrict playback to an artist or album.
- Click the spinning CD to toggle rotation. While paused, click to rotate it a quarter turn. Pixelation is optional in Settings.
- Click a synced lyric to seek or drag the lyrics and release at the desired timestamp.
- Add personal tags in Now Playing and save searches as presets.

## Lyrics in Now Playing

Turn on **Auto-find** in Now Playing or **Settings → Lyrics**. When you play a song, Oto checks this PC, then Navidrome. If neither has lyrics, Oto searches [LRCLIB](https://lrclib.net/docs) and saves the first matching title locally. Only tracks you play trigger a lookup. [Publishing to Navidrome](#publish-synced-lyrics) is a separate option.

If you hear a different recording, choose **Change version**. If there are no lyrics yet, choose **Search lyrics by title**. Edit the title or artist, expand a result, then choose **Use these lyrics**. For lines that appear too early or too late, open [Lyrics Studio](#lyrics-studio).

Online lookup sends the title and sometimes the artist to LRCLIB through a separate HTTPS client without Navidrome credentials. Oto uses artist, album, timing and duration to rank recordings. It also tries alternate Chinese spellings with OpenCC. See [OpenCC notices](public/opencc-notices.txt).

In **Now Playing**, open **Change version** and choose **No version is correct** below the results to hide this song’s lyrics and pause automatic matching and publishing for this local profile. Your edits remain available. Choose **Undo rejection** or manually select a replacement to resume.

Rejection alone leaves the server untouched. For a recorded upload, **Undo server upload** lets you review the audio path and restore the previous LRC or archive a newly created LRC (Bridge 0.3.0 or later). **Restore archived upload** reverses that server action. Changed files are protected. Allow Navidrome time to rescan.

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

## Development

The Rust backend handles authentication and library discovery. It relays media through a loopback port with a random per-session URL. The Svelte interface uses WebView2 for audio playback and visualization.

```powershell
npm run check
npm test
npm run tauri dev
```

The demo includes generated cover art, locally synthesized audio, and illustrative lyrics.

## Local playback controls

Launch Oto.exe without arguments to show its window. Use `Oto.exe --control toggle` to control playback without bringing an existing window to the front. Other actions are `play`, `pause`, `previous`, `next`, `mute`, `volume-up` and `volume-down`. Volume changes in five percentage point steps and only affects Oto. Track changes are ignored during lyric editing.

If Oto is closed, the command starts it and waits for the saved library to sync. Keep a login saved for automatic Navidrome playback. With no saved account the player starts in demo mode.

To create Windows shortcuts for launchers such as Kuma, run `./New-Controls.ps1 -Executable "C:\Apps\Oto\Oto.exe"` with your installed path. Import the resulting files from the adjacent Controls folder as App shortcuts. Leave focus-existing-window disabled for playback actions.

### Presets for local agents

In **Presets**, combine individual songs and albums, then narrow the selection by search words, tags, moods or genres. Leave the collection empty to search the whole library. Choose a shuffle mode for each preset. Oto evaluates membership again when launching a mix. The current queue stays intact when you edit a preset.

**Oto Recommend** is optional and off by default. It suggests up to four mixes from your tags and local listening history. Names and rules are stored per profile. Suggestions refresh on Monday, on manual refresh or when the library size changes by at least 20% and 10 tracks. Dismissals last until Monday. Select a name to preview, customize or dismiss it. Saved copies keep their own dynamic rules. No additional model or online recommendation service is required.

While Oto is running, read the current port and token from `%LOCALAPPDATA%\music.oto.desktop\controller.json`. Keep the token private. Send JSON via POST to `http://127.0.0.1:<port>/controller` with the `x-oto-key` header set to the token. Browser origins are rejected.

1. Send `{"action":"presets","query":"relaxing"}` to search names and keywords. Omit `query` to list all saved and enabled suggested mixes.
2. Choose an entry with a positive `count` from the returned `presets` array. Use its exact `id` in `{"action":"playPreset","id":"<returned-id>"}`.
3. A `queued` response acknowledges the command. Use `{"action":"status"}` to check playback. An unknown ID returns 404 and an empty preset returns 409.

These controls provide discovery and playback. Changes to saved rules and recommendation preferences stay in the Oto editor.

## Audio Studio

Open the current track in **Audio Studio**. Drag the selection edges, press **Set here** during playback or use the 0.1-second adjustments. Preview the selection or its last five seconds. The waveform fills as the song plays. The lyric lane shows which line starts remain and the list shows their new times.

To publish, use a bridge build with audio editing enabled (`OTO_ENABLE_AUDIO=true`) and a writable backup mount outside the library. Select **Check recording and backup**. Oto checks for a unique original MP3 using Navidrome download access. Confirm the relative path, check the server lyrics, then choose **Review trim → Back up and replace**. The existing simple synced LRC takes priority. If absent, Oto sends its timed lyrics when available. Plain text cannot be shifted. MP3 frame boundaries can introduce a small timing difference.

After Navidrome rescans, check the recording again and choose **Restore previous** to undo a trim. This requires the exact edited MP3 and lyric version. Later metadata or lyric edits can require manual recovery from the backup folder. See the Oto Bridge README for limitations.
