# Install Oto

Download Oto from https://github.com/Kumo-HQ/oto/releases/latest. Choose the installer for your computer. No development tools are required.

## Windows x64

Run Oto-Windows-x64.exe and follow the installer. Windows may show an unknown publisher warning because the installer is unsigned. Proceed only if you trust the download.

## macOS 12 or later

1. Open Oto-macOS-universal.dmg on an Apple Silicon or Intel Mac.
2. Drag the Oto icon on the left onto the Applications folder on the right. Wait for the copy to finish.
3. Open **Applications → Oto**. Launching the copy on the disk image prevents in-app updates.
4. Once Oto opens, eject the disk image in Finder.

### If Apple cannot verify Oto

Oto is ad hoc signed and has not been notarized by Apple. Only follow these steps if you trust the build and downloaded it from [Oto’s GitHub releases](https://github.com/Kumo-HQ/oto/releases).

1. Try opening Oto from **Applications** and dismiss the verification warning with **Done** or **Cancel**. Don’t click **Move to Trash** for this warning.
2. Open **System Settings → Privacy & Security** and scroll to **Security**. On macOS Monterey, use **System Preferences → Security & Privacy → General**.
3. Click **Open Anyway** next to Oto, authenticate if prompted, then click **Open**.

This creates an exception for Oto only. Leave Gatekeeper enabled. If macOS reports malware or says the app is damaged, stop and check the download. See Apple’s instructions at https://support.apple.com/en-us/102445.

Oto uses existing Navidrome emotion tags without installing a model. For untagged songs, choose **Settings → Emotions → Download analyzer**.

### Updating Oto

Oto checks GitHub on launch and every six hours while open. A dot on **Settings** indicates an update. Open **Settings → Updates** to check manually or select **Update now**. Finish any unsaved edits first. Oto downloads the package, verifies its signature and version, saves the current playback position and restarts. Your local library, settings, playlists, lyrics and downloaded analyzer stay in place. The update signature is separate from Apple notarization and Windows publisher certification.

If your version has no Updates section, install the latest EXE over your Windows installation or replace Oto in Applications with the copy from the DMG. Quit the old app first, including the tray or menu bar. Keep your app data. For portable Windows copies, switch to the installed app and update any old shortcuts.

## Check the download

Download SHA256SUMS.txt from the same release. In Terminal or PowerShell, open the folder containing the installer and run the command for your system.

- macOS — `shasum -a 256 Oto-macOS-universal.dmg`
- Windows — `Get-FileHash .\Oto-Windows-x64.exe -Algorithm SHA256`

Compare the hash with the entry for that filename in SHA256SUMS.txt. If they differ, do not install the file.
