# Saitama Fit

> **100 Push-ups. 100 Sit-ups. 100 Squats. 10 km Run. Every single day.**

**Saitama Fit** is a native Android fitness tracker built with **Rust** and **Tauri v2**, inspired by One-Punch Man's legendary daily training regimen. Zero-bloat mobile UI, offline-first local persistence, built-in stopwatch/rest timer, Hero Association rank progression, and automated signed Android APK builds via GitHub Actions.

---

## Features

- **Daily Saitama Training Tracker**: Track Push-ups, Sit-ups, Squats (`+1`, `+10`, `+25`, `-5`) and Running distance (`+0.5 km`, `+1 km`, `+2 km`, `-0.5 km`) with live progress bars and a celebratory **LIMITER BROKEN** banner when all four daily targets are complete.
- **Built-in Workout & Rest Timer**: Integrated stopwatch right inside the training view.
- **Daily Saitama Rules**: Toggle daily discipline habits — *No AC / Heat*, *Banana Breakfast*, and *3 Meals a Day*.
- **Difficulty Tiers**: Scale daily targets to match your current level:
  - `Beginner` (25% — 25 reps / 2.5 km)
  - `Class C` (50% — 50 reps / 5 km)
  - `Class B` (75% — 75 reps / 7.5 km)
  - `Saitama` (100% — 100 reps / 10 km)
  - `Limiter Broken` (150% — 150 reps / 15 km)
- **30-Day Heatmap & Hero Class Ladder**: View your 30-day completion history, current streak, lifetime totals, and climb from **C-Class** → **B-Class** → **A-Class** → **S-Class** → **One Punch**.
- **Offline-First Rust Core**: State is persisted locally on-device as JSON via the Tauri v2 Rust backend.

---

## Install on Android (APK)

1. Open the [**Releases**](https://github.com/aMelonGod1/saitama-fit/releases/latest) page and download **`saitama-fit-arm64.apk`**.
2. Tap the downloaded `.apk` file on your Android phone (arm64-v8a).
3. If prompted, allow **Install unknown apps** for your browser or file manager.
4. Tap **Install** and start breaking your limiter!

---

## Project Structure

```text
saitama-fit/
├── .github/workflows/build-apk.yml   # CI: Rust tests + signed arm64 APK build & Release
├── src-tauri/                        # Rust + Tauri v2 backend & Android config
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── capabilities/default.json
│   └── src/
└── ui/                               # Zero-build mobile-first HTML/CSS/JS frontend
    ├── index.html
    ├── styles.css
    └── app.js
```

---

## Development

### Run Rust Unit Tests

```bash
cargo test --manifest-path src-tauri/Cargo.toml
```

### Build Android APK Locally

Requires Rust (`aarch64-linux-android` target), Java 17, Android SDK & NDK (`ANDROID_HOME`, `NDK_HOME`), and `tauri-cli` v2:

```bash
rustup target add aarch64-linux-android
cargo install tauri-cli --version "^2" --locked
cargo tauri android init --ci
cargo tauri android build --apk --target aarch64
```
