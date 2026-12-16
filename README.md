# Oto

Oto is a Windows desktop player for Navidrome. Browse a collection of pixel-art CDs, shuffle your entire library, and follow time-synced lyrics. A built-in instrumental demo works without a server.

![Oto playing the built-in Midnight Rain demo with timed lyrics and a pixel-art CD](docs/now-playing.png)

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

Open **Now Playing → Manage tags** or click a tag. Save personal tags and emotions per account. Added emotions take priority over predictions. Removed emotions remain hidden after re-analysis. Local tags participate in library search. **Save tags** keeps changes on this PC.

Enable **Settings → Automatic publishing → Auto-sync emotion tags** to publish on playback, completed analysis and saved corrections. This is off by default. Additional file emotions require manual review unless explicitly removed. In **Manage tags**, click the top-right tick to recheck without writing. **Waiting for scan** means the file is saved. **Verified in Navidrome** means a fresh song lookup matched the Oto emotions.

For optional per-song publishing, enable `OTO_ENABLE_EMOTIONS=true` in the Bridge 0.4.0 container and recreate it. In Manage tags choose **Sync emotions**, review the MP3 path and before/after lists, then **Save and sync**. This replaces the file’s Oto emotion tags, including clearing them when the new list is empty. The bridge backs up the MP3 first. Existing unrelated moods are preserved. Navidrome reads the new moods after scanning. Personal tags, scores and correction history stay local. Use supported ID3v2.4 MP3s and lowercase ASCII emotion names with digits or hyphens.

On Windows x64, choose **Settings → Emotions → Download analyzer**. Allow 5 GB free and keep Oto open. This installs a private CPU runtime under the app data folder in `AnalyzerSetup`, using uv, Python, PyPI and PyTorch libraries, GitHub and Hugging Face. Oto verifies the setup tool and model files against pinned SHA-256 hashes before use. If interrupted, retry from Settings. Existing installations are retained. Analysis runs locally. Dynamic atmosphere and Emotion effects together control the effects on the main screen, mini player, desktop overlays and connected displays.

The manually installed Windows worker expects a trusted Python environment under `%LOCALAPPDATA%\music.oto.desktop\Analyzer\env` and [Music2Emotion](https://github.com/AMAAI-Lab/Music2Emotion/tree/c5f7984f78d9928b841f25bd05a47377c12c58ca) under the adjacent `Music2Emotion` folder, with the [MERT-v1-95M](https://huggingface.co/m-a-p/MERT-v1-95M/tree/12af15fef9d0ac838c3f475bfbbf26d2060dd4f5) Transformers checkpoint and Python files in `mert95`. The worker runs Python code from these directories. Use only trusted dependencies. Models are not bundled.

Under **Settings → Emotions**, Analyze on play starts after 3.2 seconds. The analyzer downloads the original recording from Navidrome (128 MiB limit), decodes a temporary WAV locally, then exits and caches the result. Automatic analysis runs once per song. GPU protection defers startup for 30 seconds when the NVIDIA utility reports at least 70% utilization. It does not pause an active job. Manual analysis bypasses this check.

The authenticated controller status includes `emotion` (tags, personal, primary, energy, valence and suggested effect) and `atmosphere` (enabled, effect and RGB palette). The effect is none if Dynamic atmosphere or Emotion effects is disabled. Energy and valence are on a 1–9 scale or null before analysis.

## Desktop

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

The queue stays below the CD on the left. The right column shows saved lyrics or lyrics from Navidrome. If neither is available, choose **Search lyrics by title** to review [LRCLIB](https://lrclib.net/docs) matches. Expand a recording and choose **Use these lyrics** to save it on this PC. Searches try alternative Chinese title spellings using OpenCC. See [OpenCC notices](public/opencc-notices.txt).

**Settings > Lyrics** enables optional online matching for missing lyrics during playback. Saved lyrics take priority, followed by Navidrome. Online search sends the song title and sometimes the artist to LRCLIB. The search uses a separate HTTPS client without Navidrome credentials. Auto-find saves the first result with a matching title, including normalized title variants. Artist, album, timing and duration help rank recordings. If the wrong version plays, choose **Change version** in Now Playing. When lyrics are missing, use **Now Playing > Search lyrics by title** to review the results in place. **Auto-find** controls playback lookup for the signed-in profile. Only songs you play are eligible for automatic lookup.

In **Now Playing**, open **Change version** and choose **No version is correct** below the results to hide this song’s lyrics and pause automatic matching and publishing for this local profile. Your edits remain available. Choose **Undo rejection** or manually select a replacement to resume.

Rejection alone leaves the server untouched. For a recorded upload, **Undo server upload** lets you review the audio path and restore the previous LRC or archive a newly created LRC (Bridge 0.3.0 or later). **Restore archived upload** reverses that server action. Changed files are protected. Allow Navidrome time to rescan.

## Lyrics Studio

For plain lyrics, open Lyrics Studio and press **Space** or **Mark line** at the first word of each highlighted line. Each new mark ends the previous block. Oto saves progress on this PC. **Undo** removes the last mark and seeks to two seconds before it. After the final line, choose **Save timeline** to enable synced playback and individual timing adjustments.

Open Lyrics Studio while a song with synced lyrics is playing. Both lanes follow the same playhead. The audio lane fills in as you listen. Click it to seek. Drag the text to shift all lyrics. Drag a divider right to extend the previous line and delay the next one, or left to start it earlier. Later timestamps stay fixed. The timing controls apply to the selected divider until you choose **All lyrics**. Zoom for finer control. The arrow keys adjust by 50 ms or 10 ms with Shift when the lyrics lane has focus.

Choose **Save timing** to remember the offset for this track on this PC. The original timestamps stay intact. **Reset** previews zero offset. Save to keep the reset. Leaving the page or changing tracks discards unsaved adjustments.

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
