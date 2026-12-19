# Taproom Android APK Guide (Android & Retroid Pocket 6)

Builds a standalone, 100% offline **arm64 (`aarch64`)** `.apk` for Android devices — including modern Android phones and the **Retroid Pocket 6** — for personal peer-to-peer sharing.

## What is bundled
- **Zero Forge dependencies**: runs exclusively on the local TypeScript/Tauri rules kernel (`nativeOnly: true` in the UI, `--features external` / `target_os = "android"` in Rust). Forge formats, Legacy Cube, and Forge network checks are compiled out and omitted.
- **Included playable content** (from the internal snapshot):
  - **XMP** (the flagship set custom set: Draft, Sealed, Constructed)
  - **DCC Commander** (preconstructed Commander table against Strong Bot)
  - **Momir Basic** (on-device compiled card pool)
  - **DSL Constructed, Draft & Sealed** across all qualified official sets, with localized card/token art bundled inside the APK (~500 MB) for offline play with no internet connection.

---

## Quickest Way for Collaborators: Pull the Prebuilt Signed `.apk`

No Android SDK, NDK, or Rust toolchain needed — once you have `gh auth login` collaborator access to `sjarmak/mtg-lab`:

```bash
npm run native:android:pull
```

This downloads and SHA-256-verifies `Taproom-latest-aarch64.apk` from GitHub Release `android-latest` into `out/android/Taproom-latest-aarch64.apk`.

Or download directly via GitHub CLI without cloning dependencies:

```bash
gh release download android-latest --repo sjarmak/mtg-lab -p 'Taproom-latest-aarch64.apk'
```

To push an updated prebuilt APK (maintainers):

```bash
npm run native:android:apk && npm run native:android:push
```

To install directly onto a USB-connected Retroid Pocket 6:

```bash
"$HOME/Library/Android/sdk/platform-tools/adb" install -r out/android/Taproom-0.1.0-aarch64.apk
```

---

## Building From Source: One-time Collaborator Setup (macOS)

1. **Install JDK 17 and Android command-line tools**:
   ```bash
   brew install openjdk@17 android-commandlinetools
   ```
2. **Install the Rust Android target**:
   ```bash
   rustup target add aarch64-linux-android
   ```
3. **Install Android SDK, build-tools, and NDK 27**:
   ```bash
   export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
   export ANDROID_HOME="$HOME/Library/Android/sdk"
   mkdir -p "$ANDROID_HOME"
   SDKMGR="$(command -v sdkmanager || echo "$(brew --prefix)/share/android-commandlinetools/cmdline-tools/latest/bin/sdkmanager")"
   yes | "$SDKMGR" --sdk_root="$ANDROID_HOME" --licenses
   "$SDKMGR" --sdk_root="$ANDROID_HOME" "platform-tools" "platforms;android-35" "build-tools;35.0.0" "ndk;27.2.12479018"
   ```
   *(On Linux, install OpenJDK 17, Android SDK/NDK r27 into `~/Android/Sdk`, and run `rustup target add aarch64-linux-android`; the build script auto-detects `~/Android/Sdk` and standard `/usr/lib/jvm/java-17*` paths.)*

4. **Pull the offline art snapshot** (once per machine, or whenever art updates):
   ```bash
   # Downloads XMP art, DCC Commander table art, symbols, tokens, Momir, and all 28 official DSL sets (~489 MB)
   # Requires GitHub CLI (`gh auth login`) with collaborator access to sjarmak/mtg-lab
   npm run native:snapshot:pull
   ```
   *(To publish updated art as a maintainer: run `npm run native:snapshot:push`.)*

---

## Updating & Building From Source: Signed `.apk`

```bash
git pull && npm run native:snapshot:pull && npm run native:android:apk
```

Useful flags:
- `-- --snapshot /path/to/snapshot` — override snapshot directory (defaults to `$MTG_NATIVE_SNAPSHOT_INTERNAL` or `~/.mtg-lab/native-snapshot-internal`).
- `-- --out ~/Downloads/Taproom.apk` — write the signed `.apk` to a specific path (defaults to `out/android/Taproom-<version>-aarch64.apk`).
- `-- --debug` — build an unsigned/debug APK instead of release-signing.

---

## Sideloading on Android Phones & Retroid Pocket 6

### Retroid Pocket 6 (File Manager or ADB)
- **No-cable / SD Card / Drive**: copy `Taproom-0.1.0-aarch64.apk` to Downloads or your microSD card, open **Files**, tap the `.apk`, and allow installs from that source when Android prompts.
- **USB Debugging (`adb`)**:
  1. On the Retroid Pocket 6: **Settings -> About handheld console** (tap Build number 7 times) -> **Developer options -> USB debugging**.
  2. Connect USB-C to your Mac and run:
     ```bash
     adb install -r out/android/Taproom-0.1.0-aarch64.apk
     ```

### Sharing with a Friend
- Send the signed `.apk` directly (Drive, AirDrop-alternative, Signal, local web server). Your friend taps it on Android and accepts "Install unknown apps" once.

---

## Keystore & In-Place Upgrades
- On your first release build, `build-apk.ts` creates a persistent self-signed keystore and credentials file (`chmod 0600`) at:
  - `~/.mtg-lab/android/taproom-release.keystore`
  - `~/.mtg-lab/android/keystore.json`
- **Never commit `.keystore` or `.jks` files to git** (already ignored in `.gitignore`). Keep your keystore backed up locally so future `.apk` builds can upgrade an existing install cleanly (`adb install -r`) without losing saved decks or game checkpoints.
- To sign with an existing keystore instead, set `MTG_ANDROID_KEYSTORE`, `MTG_ANDROID_KEYSTORE_PASSWORD`, and optionally `MTG_ANDROID_KEY_ALIAS` / `MTG_ANDROID_KEY_PASSWORD`.
