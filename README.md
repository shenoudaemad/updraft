# Updraft

A voice agent that runs on **Windows and Android** from one shared brain and understands **Arabic and English**. The planner and the typing run on the device: no model, no API key, no telemetry.

Updraft competes with the voice-command layers that ship inside the operating systems themselves - Windows Voice Access and Google Voice Access. Both are closed source and exist only on their own platform. Updraft takes a different bet: one small deterministic planner that runs on the device, understands Arabic and English, and works offline, so a plain "افتح يوتيوب" or "type: on my way" works on a phone as well as a PC.

```
updraft/
├── core/            the brain: Arabic + English command grammar, plans, risk rules
├── ui/              the whole interface (one page, RTL and LTR)
├── shell/windows/   Go: local server + Win32 action layer (SendInput, ShellExecute, GDI)
├── shell/android/   Java: WebView host + AccessibilityService + speech
├── build/           two build scripts, no Gradle, no Electron
└── tests/           37 tests over the shared brain
```

`core/` and `ui/` are the **same files** in both builds. The Windows binary embeds them; the APK ships them as assets. Only the action layer is native.

## Screenshots

All three are the real UI (`ui/index.html` + `core/updraft-core.js`) running in Chrome,
typing into the command box and pressing Run.

**1. An Arabic command typed in the RTL interface.**

![updraft command box with an Arabic command](assets/updraft-command.png)

**2. Pressing Run: the shared brain turns "شغّل أغنية فيروز على يوتيوب" into a YouTube search.**

![updraft plan for an Arabic command](assets/updraft-plan.png)

**3. The same build in English.**

![updraft English interface](assets/updraft-english.png)

## What it does today

| | Windows | Android |
|---|---|---|
| Open a site or a link | yes | yes |
| Open an app | yes, by name or Arabic alias | yes, by label |
| Google / YouTube search | yes | yes |
| Type text (Arabic included) | yes, `SendInput` with UTF-16 | yes, into the focused field |
| Press keys | yes | Enter / Back / Home only |
| Screenshot | yes, saved to `Pictures\Updraft` | yes on Android 11+ |
| Scroll | yes | yes |
| Read the screen aloud | no | yes, through the accessibility tree |
| Tap a control by its label | no | yes |
| Dial a number, WhatsApp draft | no | yes, never sends by itself |
| Voice input | none in this build: type the command | on-device `SpeechRecognizer` only (Android 12+, Arabic pack installed) |

Everything in that table is planned by the same code. If a step is not supported on a platform, the brain refuses it before anything runs, and says so.

## Why it is different from Freefall

| | Updraft | Freefall |
|---|---|---|
| Platforms | Windows, Android | macOS, Windows and Linux (preview) |
| Phone | yes, and it can drive other apps | no |
| Arabic | first-class, RTL interface | English command grammar |
| A model is required | no: the planner is local and deterministic | yes for anything past its instant commands |
| Screen and voice leave the device | never | screen streamed to the model you choose |
| Build | one Go binary, one signed APK | Swift app, Python brain |

Updraft is not a screen agent that guesses. It is a small, auditable agent that does a fixed set of things perfectly, in two languages, on the two platforms people actually carry. Anything it cannot do, it says it cannot do.

## What leaves your device

- The planner, the grammar and the typing are local. There is no telemetry and no analytics.
- **Voice on Android** goes through the phone's **on-device** recogniser only. If the phone has no on-device recogniser (Android 12+ with the Arabic language pack), Updraft says so and does not fall back to a cloud recogniser. The older `SpeechRecognizer` API and the browser's Web Speech API both upload audio to a vendor, so this build uses neither.
- **The Windows build has no microphone input at all.** You type the command. That is a deliberate limit, not an oversight.
- The only network traffic is the page or app you asked it to open.

## Risk rules

- The plan is shown before anything runs.
- Sending a WhatsApp message or dialling a number asks first. WhatsApp opens a **draft**; Updraft never presses send.
- Nothing is uploaded. There is no telemetry and no network call except the site you asked it to open.

## Build

### Windows

```bash
./build/build-windows.sh        # -> dist/updraft.exe  (single file, ~6.5 MB)
```

Go 1.22 or newer. Cross-compiles from Linux or macOS with `CGO_ENABLED=0`.

### Android

```bash
export ANDROID_SDK=$HOME/android-sdk    # needs build-tools 34.0.0 + platforms/android-34
./build/build-android.sh                # -> dist/Updraft-0.1.0.apk (signed)
```

No Gradle: the script runs `aapt2`, `javac`, `d8`, `zipalign` and `apksigner` directly, which keeps the build a few seconds long and the APK 62 KB.

### Tests

```bash
node --test tests/core.test.mjs
```

## Using it on Android

1. Install the APK, open Updraft, allow the microphone.
2. Optional: Settings → Accessibility → **Updraft screen control** → on. This lets Updraft read what is on your screen and tap or type in other apps when you ask it to. It is off until you turn it on, it only acts on your spoken or typed command, and you can switch it off at any time.
3. Say or type a command. Examples: «افتح يوتيوب»، «دوّر على الطقس في اسكندرية»، «دوس على كلمة موافق»، «اقرأ الشاشة»، «اكتب: جاي بعد ساعة».

## الأوامر بالعربي

| تقول | يعمل |
|---|---|
| افتح يوتيوب / افتح github.com | يفتح اللينك |
| افتح كروم | يفتح التطبيق |
| دوّر على … / ابحث عن … | بحث جوجل |
| شغل أغنية … على يوتيوب | بحث يوتيوب |
| اكتب: … | يكتب النص في المكان المفتوح |
| دوس انتر / دوس كنترول+C | ضغط أزرار |
| خد سكرين شوت | يصوّر الشاشة |
| انزل تحت / اطلع فوق | تمرير |
| كلم 01012345678 | لوحة الاتصال (بعد تأكيد) |
| ابعت واتساب لـ 0101… النص | مسودة واتساب (بعد تأكيد، مش بيبعت لوحده) |
| دوس على كلمة … | يضغط على العنصر (أندرويد) |
| اقرأ الشاشة | يقرأ اللي على الشاشة (أندرويد) |
| مساعدة | يعرض اللي يعرفه |

## License

MIT. See [LICENSE](LICENSE).
