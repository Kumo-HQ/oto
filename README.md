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

**Keep me signed in** saves one login in Windows Credential Manager after a successful sync. Sign out or select **Forget saved login** to remove it. Uncheck the option for a session-only login. The server URL, username, personal tags, presets, and lyric edits remain in local WebView storage after sign-out. Oto stores queue IDs, playback position, shuffle order, repeat and volume locally per server and user, including after sign-out. After syncing, it restores the track paused. The library index stays in memory.

## Listening

- Press **Ctrl+K** to search or **Ctrl+B** to collapse the sidebar.
- Open an album to play it in disc and track order. Hover over a CD or focus it with the keyboard to turn it slightly.
- Shuffle all matching songs across every page, or restrict playback to an artist or album.
- Click the spinning CD to toggle rotation. While paused, click to rotate it a quarter turn. Pixelation is optional in Settings.
- Click a synced lyric to seek or drag the lyrics and release at the desired timestamp. Lyrics Studio accepts plain text and LRC files. Timing corrections stay on this PC.
- Add personal tags in Now Playing and save searches as presets.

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
