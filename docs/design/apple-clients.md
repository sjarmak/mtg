# Mac, iPhone and iPad clients

Owner and work record: [issue 413](https://github.com/sjarmak/mtg-lab/issues/413), [implementation thread](https://ampcode.com/threads/T-01a2420f-9e00-7175-9302-ffce7bd439c5).

## Current delivery

Use the [Apple runbook](../../src-tauri/README.md#internal-testflight-updates) for internal TestFlight updates and the current delivery issue for actual build status. The rollout stages and original host setup below are historical. Check current ownership before building.

## Decisions

Wrap the existing React DOM UI. Run qualified local activities on the TypeScript kernel. Keep the private remote connection for remaining bridge routes during [Forge retirement](../adr/0001-engine-strategy.md#13-retiring-forge). Downloading a catalog alone cannot qualify an activity. Losing the network must never turn a remote match into a local game or pause the server's clocks.

the playtester selected platform-specific conventions, tap followed by explicit confirmation on the phone, and one Mac window first. Separate deck windows are deferred. Preserve the complete legal-actions path and explicit inspection. The [selected design](https://ampcode.com/artifacts/mtg-lab-native-design-choices-7e0db703-46c3-42d7-b0cc-9637d9e79fbf) covers phone portrait, landscape, iPad and Mac. Those mockups are design references, not shipped behavior.

the playtester's standing source rule on December 4, 2026: "Keep the native apps aligned with main after the 5327 UI lands." Integrate the retained 5327 UI into private main, then build Mac, iPhone and iPad from current private-main UI and kernel sources. Each tested bundle records its exact commit, tree and portable content receipt. Do not maintain a retained-source snapshot product or copy the UI into a native fork. This is source alignment, not authorization for automatic deployment, remote Forge access or publication. The retained UI integration is [issue 414](https://github.com/sjarmak/mtg-lab/issues/414).

The [December 6 play-lab restart rule](../handoff/private-landing-policy.md#play-lab-restarts-december-6-2026) separately authorizes keeping the three named ds-5090 labs on main. It does not authorize native deployment, HTTPS, Apple signing or publication.

Use Tauri 2 for the native shells. Both Apple targets use WebKit and the same built web UI. This adds a small Rust host, but avoids maintaining a Capacitor iOS host and a separate Mac host with different networking and persistence contracts. The host owns native menus, lifecycle, file dialogs and the narrowly scoped remote transport; game rules and interaction state remain in the existing UI. Do not port the UI to React Native. No Tauri dependency or native project has been added in the first stage.

The shell must bundle the web assets rather than load a remote website as its only view. Native offline loading must be proved independently of the service worker: support in a browser does not establish support in WKWebView or a custom app origin. Remote requests need a native transport or an equivalent same-origin bridge; the existing gateway has no CORS support. Restrict the bridge to the configured HTTPS lab and the engine/table paths, preserving response status, cancellation and long polling. Reconnection must fetch the current revision before offering another action, never resend a choice automatically.

## Stage 1: isolated offline web build

From the repository root, with an existing parent directory and a new output directory:

```bash
npx tsx packages/ui/tools/client-build.ts \
  --set packages/setgen/fixtures/sets/tideglass-reach.set.json \
  --out out/apple-client-web
```

The builder validates the named set through the existing set reader, builds the full application with relative asset URLs, and includes that set as `set.json`. It does not run a launcher, stage into `packages/ui/public`, copy a machine's catalogs or art cache, start Forge, download assets, or change a running lab. Existing output directories and locations inside `packages/ui` are refused. Use a new directory for each build; failed builds can leave a partial directory that must not be released.

The artifact contains a standalone manifest, a basic icon and an opt-in service worker used only by this build. Serve it over loopback HTTP for local checks, or approved HTTPS for a real device. Plain HTTP on the tailnet does not enable offline installation. An initial successful online visit must finish caching before browser offline use. Merely opening the HTML from disk is not an offline installation.

The cache contains exactly the emitted application files and named set, plus explicitly selected resources when requested below. It is versioned by their content and isolated by the service worker's scope. Generation runs after Vite emits HTML. Request fragments are removed before matching hash routes. Only selected mana-symbol files normalize their cache-busting query strings; other query variants, API requests, writes, external URLs, user decks and match tokens are not cached. A new worker waits for the old client's windows to close rather than replacing a running game's code. This does not add game recovery or cross-device saved-deck synchronization.

The first bundle can deal sealed pools, draft and run kernel games, using existing controls. It deliberately carries no preconstructed deck file, printed catalogs or card illustrations; cards show the existing labeled pending-art frame and original symbols. Packaging chosen set art, licensed icon assets and explicit preconstructed decks belongs to a later bundle stage. The manifest is not evidence of successful iOS installation or distribution.

Focused checks:

```bash
MTG_TEST_WORKERS=1 npx vitest run --project unit packages/ui/test/tools/client-build.test.ts
MTG_TEST_WORKERS=1 MTG_REQUIRE_BROWSER=1 npx vitest run --project browser packages/ui/test/tools/client-offline.browser.test.ts
```

The browser test builds the actual app, waits for service-worker control, disables network access, reloads a hash route, reads all 90 cards from the bundled set, deals sealed, begins a game and keeps an opening hand. It also verifies that previously contacted engine and table APIs still fail offline rather than receiving cached pages. This is Chromium evidence, not WebKit or physical-device evidence.

## Selected content packaging

The same builder optionally takes a portable asset manifest and resource root. Source always comes from the checkout running the builder, not from the resource root:

```bash
npx tsx packages/ui/tools/client-build.ts \
  --set /path/to/resources/set.json \
  --assets /path/to/assets-manifest.json \
  --public-dir /path/to/resources \
  --out out/apple-client-with-content
```

Both optional flags must be supplied together. The manifest shape is `{ "formatVersion": 1, "symbolSet": "local", "setIcons": "M11,M13", "files": [{ "path": "set-icons/M11.svg", "sha256": "<64 lowercase hex characters>" }], "limitations": ["State remaining online dependencies here."] }`. This shape illustration omits the other required symbol and icon files. `symbolSet` is `local` or `original`; `setIcons` carries the exact comma-separated uppercase code list, not a roster inferred from the machine. Local symbols require the complete registered symbol set; every listed set icon must be selected. `limitations` is optional and defaults to an empty list, which is not an offline-capability assertion.

Only named, hash-matched files are emitted at their original relative paths. Allowed content roots are `sets`, `formats`, `printed-formats`, `art`, `symbols` and `set-icons`, plus root `set.json`, `art.json`, `precons.json` and named Legacy Cube JSON documents. Duplicate paths, unsafe paths, symlinks escaping the resource root, missing resources and hash mismatches fail before output creation. A selected root `set.json` must match `--set` byte for byte. Output cannot be inside the source UI or selected resource root, including through a parent symlink. There are no downloads, art rewrites or implicit copies of launcher state, feedback, user data, stores or caches.

Every successful build writes `client-build.json` after Vite finishes. It contains `formatVersion: 1`, source `commit`, `tree` and `dirty`, raw `defines`, the validated asset manifest (or `null` for the minimal build), and SHA-256 hashes of every output file except the receipt itself. The receipt is not precached and cannot hash itself; keep its own hash in the native build evidence. A dirty source receipt is development evidence, not a clean release identity. Native packaging consumes the entire output directory and verifies these hashes. A receipt proves byte identity, not that a listed catalog can play offline or that its URLs are all local.

The retained 5327 content selection contains 1,744 files and 126,717,033 bytes: 15 kernel-set rows, 34 printed formats, the cube catalogs, local symbols and 424 set icons. The release owner verified all 472 local XMP art references and 319 local DCC references. Thirteen reference-set art manifests still contain 1,389 remote image references; printed and cube catalogs also retain remote images, and printed gameplay needs remote Forge. Preserve these limits in the manifest's `limitations` and in native evidence. Do not describe this selection as wholly offline, mirror remote images or change admissions merely to package it. The content selection is independent of the current-main source revision.

## Original rollout plan

After the first stage's landing checks, add the Tauri shells and prove local loading on macOS and the iPhone/iPad simulators before connecting remote Forge. Keep one implementation owner and keep each stage runnable on its own. Build native navigation and confirmation changes against the selected designs, using the repository's staged full-app screenshot workflow. Test window resizing, both phone orientations, iPad split widths, keyboard routing, safe areas, background/foreground transitions and accessibility on the actual platform.

Then add persistence and resume, the HTTPS remote transport, and explicit disconnected/reconnecting states. Remote gameplay needs a real Forge receipt. A passing offline kernel test cannot substitute for that check.

the playtester selected her own MacBook Air for native builds on December 4, 2026: "we can use the macbook air for it" and "should not use mac-omni". Use only that machine for this work; neither mac-omni nor a cloud Mac is authorized. Its connected runner is `mac-air-mtg`, on `the playtesters-MacBook-Air.local`, serving `/Users/sjarmak/projects/mtg-lab`. Runner presence does not establish that Xcode or the repository is installed. No account or signing material is needed for the current web stage. Ask separately before paying for Apple Developer membership, connecting App Store Connect or publishing anything. HTTPS on ds-5090 requires approval of the concrete service configuration before changing shared infrastructure. None of these actions is authorized by private source landing.

## Initial delivery history

Stage 1 landed on private main as `18b9ba97f45b1f5b4b27f01b5132da38352bd848`, with isolated-orb review/merge gates and explicit scanners/binding checks. The selected-content extension is being verified separately. The Air owner reports successful Mac and iPhone/iPad simulator loader/kernel smoke checks against the earlier minimal bundle; those do not establish retained 5327 UI parity. Current-main integration, content-bearing native builds and their full-app visual/runtime checks remain. Physical-device installs, remote transport, recovery and publication are not complete. No live lab has been changed by this work.
