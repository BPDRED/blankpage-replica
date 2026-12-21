# Android, macOS and Windows apps

All three load the same web app, bundled inside the app, so they open and work with no internet and sync when they can.

## Getting the files

GitHub → Actions → **Apps** → Run workflow. When it finishes (about 20 minutes, the macOS build is the slowest), the run page has three downloads:

- `android` → `app-debug.apk` (install directly on your phone: open the file, allow "install from this source")
- `desktop-macos` → `Page_0.1.0_universal.dmg`
- `desktop-windows` → `Page_0.1.0_x64_en-US.msi` and a `-setup.exe`

Pushing a tag such as `v0.1.0` does the same and puts the files in a draft Release.

## Not signed yet

- **macOS** will say the app is from an unidentified developer. Right-click the app → Open → Open (once). Signing needs an Apple Developer account ($99/year) and its certificate added as repository secrets.
- **Windows** SmartScreen may warn on first run: More info → Run anyway. Signing needs a code-signing certificate.
- **Android**: the debug APK installs fine. For the Play Store (internal track) you need a release keystore; add it as the secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` and the workflow builds a signed `.aab` too.

## What the apps add

**Android**
- Share to Page from any app (text, links, images) → a new page
- Long-press the app icon → New page
- Dictation with the phone's own speech recognition (no time limit)
- Back button closes panels, then the sidebar, then leaves the app
- Exports are saved to Documents

**macOS and Windows**
- Quick capture from anywhere: ⌥⌘N on Mac, Ctrl+Alt+N on Windows
- Native menu (File, Edit, Format, View, Window) with all formatting commands
- Multiple windows (File → New Window, ⇧⌘N)
- Tray / menu bar icon: New page, Show, Start at login, Quit
- Window size and position remembered
- Second launch focuses the open app
- Downloads use the native Save dialog; links open in your browser

Dictation on desktop uses the web view's speech recognition when it has one. The system dictation (press Fn twice on Mac, Win+H on Windows) works in the editor everywhere.

## Auto-update

Prepared but off: it needs an update signing key (`npx tauri signer generate`) whose private half is stored as a repository secret. Until then, install new versions from the Apps workflow.
