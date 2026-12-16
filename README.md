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
- Click a synced lyric to seek or drag the lyrics and release at the desired timestamp. Lyrics Studio accepts plain text and LRC files. Timing corrections stay on this PC.
- Add personal tags in Now Playing and save searches as presets.

## Lyrics Studio

Open **Lyrics Studio > Find lyrics** to search [LRCLIB](https://lrclib.net/docs) for the current recording. You can edit the title and artist without changing your library. Compare the artist, release, length and preview, then choose **Use in editor**. Searches try full-width normalization and alternative Chinese title spellings using OpenCC. The original lyric text stays in its source script. See [OpenCC notices](public/opencc-notices.txt).

**Settings > Lyrics** enables optional online matching for missing lyrics during playback. Saved lyrics take priority, followed by Navidrome. Online search sends the song title and sometimes the artist to LRCLIB. The search uses a separate HTTPS client without Navidrome credentials. Automatic matching requires a single synced candidate with a matching normalized title, matching artist or alias and duration within two seconds. Review ambiguous matches manually.

- Import a UTF-8 TXT, LRC, SRT or WebVTT file up to 1 MB. For a YouTube video you manage, export captions first. Oto converts cue start times to LRC. Styling and end times are discarded.
- In **Sync**, choose a line and use **Stamp & advance** as each line starts. Use the waveform to seek, adjust a line by 100 ms, or enter a global offset. Positive offsets delay the lyrics.
- **Save locally** keeps your edit and an original copy on this PC. **Export LRC** writes the draft with its offset to Downloads. Existing files are preserved. Oto does not upload lyrics to Navidrome.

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
