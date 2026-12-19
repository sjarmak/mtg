# Apple client builds

`npm run native:mac` and `npm run native:ios` bundle this checkout's web UI in Tauri. Follow clean private main, as recorded in [the Apple design](../docs/design/apple-clients.md); keep the source commit/tree and selected content receipt with each verified build.

## Internal TestFlight updates

The existing Air watcher handles signing and upload. Confirm the current internal release authority and latest delivery record in the Apple client issue before acting. Use the existing paid team, app record and bundle ID. Keep one uploader. Check the latest accepted build and pending attempts before choosing a higher unused number.

- Release verified play and UI changes on clean private main. Skip proof-only and other non-play updates. Record source, tree, content receipt, version and build. Verify the embedded assets, the changed journeys in WebKit, and the signed iPhoneOS archive for both device families. For newly local play, also test with the Forge endpoint unavailable.
- Use TestFlight Internal Only. Confirm `testFlightInternalTestingOnly=true` in the effective export settings. Keep signing and upload on the Air. Use other runners for unsigned QA only where authorized. No external testing, invitations, Beta App Review, App Store submission, direct device replacement or public release under this approval.
- Distinguish uploaded, processing, valid, available to the internal group and installed. Report the last confirmed state. A simulator check supplies no evidence of physical installation.

## Select content explicitly

Run commands from the repository root. The content snapshot contains a validated kernel set, an asset manifest and its resource directory. Set these paths before building either shell:

```bash
export MTG_NATIVE_SET="$PWD/.amp/in/portable-00815194/resources/set.json"
export MTG_NATIVE_ASSETS="$PWD/.amp/in/portable-00815194/assets-manifest.json"
export MTG_NATIVE_PUBLIC_DIR="$PWD/.amp/in/portable-00815194/resources"
```

The snapshot path above identifies the initial private transfer; later snapshots need their own verified paths and hashes. `native:web` also accepts `--set`, `--assets` and `--public-dir`. There is no default demo set. Assets and public-dir must be supplied together, and the selected file hashes are checked by the shared web builder.

For a full Magic 2011 reference set, stage the matching `set.json` and `reduced.json` together so the ordinary stager can produce the Constructed inventory. Select the staged `sets/index.json`, the executable set, and the inventory named by `nativeConstructedInventoryUrl` in the asset manifest. Keep `reduced.json` out of the package. The Apple build rejects a missing inventory or a pair that fails the chooser's existing qualification check before replacing the previous bundle.

When the build includes Curated Momir or Local Commander, select `art/native-tables.json` and every image it references in the snapshot's `files` list. This is a version 2 art manifest (`{ "formatVersion": 2, "art": { "<DSL card ID>": [{ "href": "art/<image>", "alt": "<description>" }] } }`). Use client-root-relative image paths. Key the entries by the actual card IDs used at the table, including the five `mom-*` basic lands, the curated creature pool, and both Commander decks and their selectable commanders. Reuse existing illustrations where available. The builder refuses missing IDs, remote URLs, and unselected images; it does not download art or use an implicit cache. Older snapshots without this manifest must be updated before building either table.

The wrapper builds in a fresh sibling directory and replaces `out/apple-client-web` only after the web build succeeds. It refuses overlapping input/output paths, including symlink aliases, and replaces an existing directory only when it has a client build receipt. Keep source sets, manifests and resources outside that output directory. The complete output, including `client-build.json`, is embedded in the native app. Missing optional files and API paths receive empty 404 responses instead of the SPA HTML fallback; hash routes still load through `index.html`.

## Build on the Air

Use Node 22, Rust, Xcode, CocoaPods and the Tauri CLI pinned in the root lockfile. Keep Xcode's real binaries first on PATH because some Tauri subprocesses do not retain `DEVELOPER_DIR`; the system-wide `xcode-select` setting need not change.

```bash
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
export PATH="$DEVELOPER_DIR/usr/bin:$HOME/.cargo/bin:$PATH"
export CARGO_BUILD_JOBS=4
npm run native:mac
npm run native:ios
```

The Mac app is `src-tauri/target/debug/bundle/macos/MTG Lab.app`. The unsigned arm64 simulator app is `src-tauri/gen/apple/build/arm64-sim/MTG Lab.app`; the generated Xcode project supports iPhone and iPad. These commands do not create a TestFlight build, sign for a physical device or publish anything.

The Mac debug command applies and verifies a local ad-hoc bundle signature after Tauri builds it. This seals the application resources without an Apple account or a distribution identity; it is not notarization or a signature another Mac should trust as a published app.

The iOS deployment target is 26.0, matching the shared UI's WebKit floor. Keep `project.yml` and the generated Xcode project in agreement; Tauri's default iOS 15 target is too old for this UI.

The Air uses Xcode 27.2 and one iOS 27.2 simulator runtime. Use a toolchain supported on the host macOS version and an SDK/runtime pairing Xcode recognizes without a local override. Run one simulator at a time and check `df -h .` before native builds or additional downloads.

## Verify the delivered source and content

```bash
npm run native:test
cargo test --manifest-path src-tauri/Cargo.toml --lib
cargo fmt --manifest-path src-tauri/Cargo.toml --check
```

Repository landing gates run in an orb on the pushed native branch. Mac and simulator builds run on the Air, with real WebKit gameplay and inspected screenshots required in addition to the repository checks. Keep final-main-push coordination separate from test execution.

The selected manifest states which illustrations are local and which remain remote. Printed and cube catalogs do not bundle Forge, and remote gameplay, physical-device signing, App Store Connect and publication remain separate work. Current delivery status and remaining verification belong to [issue 413](https://github.com/sjarmak/mtg-lab/issues/413).

## Configure the private Forge transport

Set `TAURI_ENV_MTG_LAB_ORIGIN` to the approved HTTPS origin when compiling Rust. The `TAURI_` prefix is required: the mobile CLI forwards that family of variables to Xcode's Rust build, but drops arbitrary variables. Without it, native Forge requests explicitly report that remote play is not configured. The origin is compiled into the host, not supplied by page content. Bundled set data and artwork still load locally; browser builds keep their existing same-origin fetch behavior.

The native commands allow only Forge readiness, engine sessions, observed tables and their invites/decks/moves. They reject other methods, path escapes, credentials and non-HTTPS origins. They preserve HTTP status and JSON bodies, do not follow redirects, never retry requests, and propagate an aborted fetch to the native request. Long polls have a five-minute transport budget rather than a short ordinary-request deadline.

After an uncertain solo move response, the client reads `GET /engine-api/sessions/:token?snapshot=1` before offering another decision. This requires the additive gateway snapshot route; an old gateway's heartbeat is not a snapshot and is refused. A busy gateway refuses the read rather than returning the decision still being answered. If recovery itself fails, the game remains stopped instead of sending the choice again. Observed seats disable their old board during disconnection and reconnect with an immediate snapshot before resuming revision polls. Neither path changes the server's clock or substitutes a kernel game.

Enabling a private HTTPS listener or releasing/restarting the lab is a separate approved infrastructure action, not an effect of building this client. Do not reuse a public Funnel origin or expose UI/dev/helper routes through the native endpoint.

## TestFlight uses a device archive

The enrollment, registration and first-build notes below describe initial setup. For routine updates, use the existing account and the internal process above. Never reset the build number or recreate the record.

The registered bundle ID is `com.sjarmak.mtg-lab`, with app name `MTG Lab`. Keep it stable. iPhone and iPad share one app record and build; the deployment target is iOS 26.0.

Before each upload, read the app's uploaded build numbers in App Store Connect and select an unused higher number. Change `bundle.iOS.bundleVersion` and the generated/source metadata together; do not upload the same version/build twice or let export silently renumber it. The app uses no non-exempt encryption beyond the operating system; the iOS Info.plist records that answer.

After enrollment is active, open **Xcode → Settings → Accounts → + → Apple Account**, sign in there and accept any account prompts. Use the paid team, not a free Personal Team. Set `APPLE_DEVELOPMENT_TEAM` to that team's ten-character ID in the build shell. Signing is automatic; do not commit certificates, profiles, credentials or a guessed team ID. A connected Amp App Store Connect key needs Admin access for automatic provisioning, and belongs in Amp's integration dialog, never in chat.

Prepare the device build with the content and toolchain environment above. This account-free check produces an unsigned archive and cannot be installed through TestFlight:

```bash
rustup target add aarch64-apple-ios
npx tauri ios build --target aarch64 --archive-only --no-sign --ci --export-method app-store-connect
```

Once the paid team and signing are available, run the same archive command without `--no-sign`. The archive is `src-tauri/gen/apple/build/mtg-lab_iOS.xcarchive`. Check its application Info.plist for bundle ID, version/build, `iphoneos` support and both device families, and verify its signature and embedded provisioning profile. A simulator archive is not an upload candidate. Use a clean main checkout, verify the embedded client receipt and retain its source/content identity with the archive.

The checked-in `ExportOptions-TestFlight.plist` requests an upload and preserves the selected build number. It omits the internal-only flag. Use the existing Air workflow or the one-command runner below and verify the effective export settings include `testFlightInternalTestingOnly=true` before export. Do not upload with the unmodified template. Never commit signing credentials or transfer them to a QA runner.

### One-command Internal TestFlight upload (mac-pro)

From any clean `main` checkout on a host signed into the paid Apple team in Xcode (usable from `agy`, `amp`, or a local shell):

```bash
npm run native:ios:testflight
```

`src-tauri/testflight-internal.mjs` enforces clean `main`, resolves the local snapshot (`MTG_NATIVE_SNAPSHOT`, `--snapshot <dir>`, or `~/.mtg-lab/native-snapshot`), detects the single `Apple Distribution` team ID from Keychain (or `APPLE_DEVELOPMENT_TEAM`), selects the next unused build number above the highest build logged on issue 413, rebuilds and hash-verifies `out/apple-client-web`, runs `native:test` and Rust checks, archives and verifies the signed arm64 `iphoneos` bundle, exports/uploads with `testFlightInternalTestingOnly=true` and `manageAppVersionAndBuildNumber=false`, restores `src-tauri/gen/apple/`, and posts the delivery record to issue 413. Pass `--dry-run` to validate prerequisites without building, or `--no-upload` to stop after archive verification.

`npm run native:ios:testflight` reads `~/.mtg-lab/native-snapshot-internal` by default (seed it once with `cp -R ~/.mtg-lab/native-snapshot ~/.mtg-lab/native-snapshot-internal`) and runs `npm run native:ios:localize-art` against it so official M11/RTR card and token art bundles offline. The shared `~/.mtg-lab/native-snapshot` that the external profile pins is never changed. `localize-art` also runs on its own (`--snapshot <dir>`, `--sets m11,rtr`, `--dry-run`, `--probe`).

After processing reaches `VALID`, verify availability in the existing internal group where authorized. Report missing access or assignment separately. Never infer installation from a successful upload.
