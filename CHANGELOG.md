# Changelog

## 0.1.0 - 2026-12-20

First release. One shared brain, two shells.

**Windows** (`Updraft-0.1.0-windows-x64.zip`)
- Single 6.5 MB `updraft.exe`, no installer, no runtime to install.
- Serves the interface on `127.0.0.1` and opens it in a Chromium app window.
- Acts through Win32: `ShellExecute` for apps and links, `SendInput` for Unicode
  typing and key combos, GDI `BitBlt` for screenshots.

**Android** (`Updraft-0.1.0.apk`, signed)
- 62 KB APK, minSdk 24, targetSdk 34.
- WebView host over the same `ui/` and `core/` files.
- `AccessibilityService` for reading the screen, tapping a control by its label
  and typing into the focused field.
- On-device `SpeechRecognizer`, Arabic (`ar-EG`) and English.

**Shared**
- 30+ bilingual commands, 37 tests.
- Plan preview before execution; confirmation for messages and calls.
- No model, no API key, no telemetry.
