<div align="center">

<img src="assets/images/icon.png" width="96" alt="Rip IT icon" />

# Rip IT

**Turn any video/audio link or local file into clean text — right on your Android phone.**  
On-device AI transcription, free, and private (local files work 100% offline; internet is only used when fetching a link).

![Version 2.2.0](https://img.shields.io/badge/Version-2.2.0-A3E635?style=flat-square&labelColor=0A0A0A)
![Platform Android](https://img.shields.io/badge/Platform-Android-3DDC84?style=flat-square&labelColor=0A0A0A)
![Offline AI](https://img.shields.io/badge/Offline_AI-On_Device-00D4AA?style=flat-square&labelColor=0A0A0A)
![No Ads](https://img.shields.io/badge/No_Ads-Zero_Tracking-8B5CF6?style=flat-square&labelColor=0A0A0A)
![License GPLv3](https://img.shields.io/badge/License-GPLv3-blue?style=flat-square&labelColor=0A0A0A)

</div>

---

<div align="center">
  <img src="assets/screenshots/transcribe.png" width="240" alt="Rip IT — Transcribe screen" />
  &nbsp;&nbsp;
  <img src="assets/screenshots/history.png" width="240" alt="Rip IT — History screen" />
  &nbsp;&nbsp;
  <img src="assets/screenshots/settings.png" width="240" alt="Rip IT — Settings screen" />
</div>

---

## Quick Download & Install (For Everyone)

Want to just use the app without building anything? Download the ready-to-install APK directly onto your phone:

1. Open the [**Releases**](https://github.com/MohammedElansary-dev/rip-it/releases) page on your Android phone and download the latest `.apk` file.
2. Tap the downloaded file to open it.
3. If Android asks, tap **Settings** and allow **Install unknown apps** for your browser or file manager, then tap **Install**. *(If Google Play Protect shows an "Unrecognized developer" prompt because the app isn't on the Play Store yet, tap **More details → Install anyway**.)*

[![Get it on Obtainium](https://img.shields.io/badge/Get_it_on-Obtainium-6B4CE6?style=for-the-badge&logo=android&logoColor=white)](https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22com.riplabs.ripit%22%2C%22url%22%3A%22https%3A%2F%2Fgithub.com%2FMohammedElansary-dev%2Frip-it%22%2C%22author%22%3A%22MohammedElansary-dev%22%2C%22name%22%3A%22Rip%20IT%22%7D)

*(Clicking the button opens Obtainium on your phone for automatic updates straight from GitHub Releases.)*

---

## Why You'll Love Rip IT

- **Private & On-Device AI** — Speech recognition runs completely offline on your phone (local files need zero internet; links only use internet to fetch the audio). No accounts, no subscriptions, no ads, no tracking, and no audio or transcript leaves your phone unless you tap Send.
- **Local Video & Audio Files** — Pick any video or audio file directly from your phone to transcribe it 100% offline using built-in FFmpeg and Whistle.
- **Share From Any App** — Tap **Share → Rip IT** from your browser or media apps (or paste any link directly), powered by [yt-dlp](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md) with support for thousands of sites.
- **Plain Text, SRT Subtitles & Timestamped Export** — Switch between clean **Plain** text, **SRT** subtitles (copy or save directly as `.srt`), or **Timed** `[MM:SS]` transcripts paired with the source link/file.
- **Custom `.cact` Model Support** — Import any community fine-tuned Cactus `.cact` speech model in Settings and switch between models right on the Transcribe screen.
- **7 Languages, Automatically Detected** — Understands **English, Spanish, French, German, Italian, Dutch, and Polish** automatically — or you can pick the language manually.
- **One-Tap Send to AI Apps** — Instantly send any transcript to **ChatGPT, Claude, Gemini, Copilot, Perplexity, or NotebookLM** with your own custom prompt prefix or suffix (like *"Summarize this in 5 bullet points:"*).
- **Works in the Background & Saves History** — Switch apps while a video processes and find up to 500 searchable transcripts saved privately on your phone.

---

## How It Works

1. **Share/paste a link** or **pick a local video/audio file** in Rip IT.
2. **Rip IT extracts the audio** and turns speech into text completely offline on your device, then immediately deletes the temporary audio file.
3. **Copy, save as `.srt`, share, or send** the finished transcript straight to your favorite AI assistant.

---

## Build Your Own APK (Free Cloud Build via Expo EAS)

Prefer to build the app yourself? **No Android Studio or heavy local setup is needed.** Expo's free cloud build service compiles the Android APK in the cloud and gives you a QR code to install it straight onto your phone.

### What you need

- [Node.js 18+](https://nodejs.org/) installed on your computer
- [Git](https://git-scm.com/) installed on your computer
- A free account at [expo.dev](https://expo.dev)

### Step-by-step instructions

**Step 1 — Download the code and install packages**

```sh
git clone https://github.com/MohammedElansary-dev/rip-it.git
cd rip-it
npm install
```

**Step 2 — Sign in to your Expo account**

```sh
npx eas-cli login
```

**Step 3 — Connect your own free Expo project**

Run:

```sh
npx eas-cli init
```

Follow the prompt to create a project under your Expo account — it will display your new **Project ID**.  
Then copy `eas.local.example.json` to `eas.local.json` and fill in your Expo username (`owner`) and `projectId`:

```json
{
  "owner": "your-expo-username-or-org",
  "projectId": "your-eas-project-id"
}
```

> `eas.local.json` is automatically ignored by git so your personal Expo project details stay local.

**Step 4 — Build the Android APK in the cloud**

```sh
npx eas-cli build --platform android --profile preview
```

*(Want a Google Play `.aab` bundle instead? Replace `--profile preview` with `--profile production`.)*

**Step 5 — Install on your phone**

When the cloud build finishes (usually 5–10 minutes), Expo prints a download link and a QR code in your terminal. Scan the QR code with your Android phone, download the `.apk`, and install!

---

## Acknowledgments & Open-Source Credits

Rip IT stands on the shoulders of incredible open-source projects. Massive thanks to the maintainers and contributors behind:

- **[Whistle](https://huggingface.co/Cactus-Compute/whistle) & [Cactus Runtime](https://github.com/cactus-compute/cactus)** by Cactus Compute — Fast on-device speech recognition model (`whistle.cact`) and C++ inference engine (`Apache-2.0`)
- **[youtubedl-android](https://github.com/junkfood02/youtubedl-android)** *(originally created by [yausername](https://github.com/yausername/youtubedl-android))* — Android library packaging `yt-dlp`, `FFmpeg`, and `aria2c` (`GPL-3.0`)
- **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** — Media link resolution and audio extraction across hundreds of sites (`The Unlicense`)
- **[FFmpeg](https://ffmpeg.org/)** — Audio decoding and conversion to 16 kHz mono PCM WAV (`LGPL / GPL`)
- **[aria2](https://aria2.github.io/)** (`aria2c`) — Fast native downloader for reliable media fetching (`GPL-2.0+`)
- **[Expo](https://expo.dev/) & [React Native](https://reactnative.dev/)** — App framework, navigation (`expo-router`), local storage (`expo-sqlite`), and Android Share Sheet (`expo-share-intent`) (`MIT`)
- **[Material Icons](https://fonts.google.com/icons)** (via `@expo/vector-icons`) — Clean UI iconography (`Apache-2.0 / MIT`)
- **[cobalt](https://github.com/imputnet/cobalt)** — Inspiration for public web embed media resolution

---

## Contributing

Contributions, bug reports, and ideas are always welcome!

- **Found a broken link or bug, or want a new feature/language?** Open a friendly [GitHub Issue](https://github.com/MohammedElansary-dev/rip-it/issues) — no coding knowledge needed.
- **Want to improve the code or add a language/shortcut?** Fork the repo, create a branch, and open a Pull Request.
- **Find Rip IT useful?** Leaving a ⭐ on GitHub helps others discover it!

---

## License

Licensed under the **GNU General Public License v3.0** (`GPL-3.0-or-later`). See [LICENSE](LICENSE) for the full text.
