# MTG Lab (Taproom)

Play Magic: The Gathering offline against a lookahead AI bot — Draft, Sealed, Constructed, Cube, Momir, and Battle Box — and design your own playable custom sets.

> **Work in progress.** Active research & app engineering project published as it develops. This public repository is automatically synced from the private development tree with private fixtures and operator tooling stripped out.

New to Taproom? Start with the [Taproom User Journey Guide](docs/USER_JOURNEY.md) for a screenshot walkthrough of Play Library classics, Commander, Cubes, Draft/Sealed deckbuilding, and mobile touch controls.

![A Magic 2013 game on mobile](docs/screenshots/gameplay-mobile.png)

## Quick start

You need Node 22 or newer.

```bash
git clone https://github.com/sjarmak/mtg.git
cd mtg
npm ci
npm run play        # opens http://localhost:5273
```

With just `npm run play` — **zero external engine install or API key needed** — you can:

- **Play printed Magic formats & Custom Sets natively on our own TypeScript DSL engine**: Core and expansion Limited (Draft/Sealed with print-sheet & color-balanced collation), Constructed, Momir / MoJhoSto, Battle Box, and **Tideglass Reach** (the example custom set).
- **Build & test decks offline**: London mulligans, seeded sample hands, interactive sealed/draft deck builders, and card gallery browsing.
- **Design a set** under _Customize_. Run `npm run design` instead of `npm run play` for live set-skeleton and balance diagnostics as you edit.

## Rules engine & card DSL

Instead of scripting cards ad hoc in an external imperative engine, cards compile into a strict typed schema (`@mtg/dsl`) executed by an immutable, event-sourced Comprehensive Rules kernel (`@mtg/kernel`):

- **Full CR 613 layers & CR 613.8 dependency ordering**, replacement effects, state-based actions (including CR 506.4 combat cleanup), stack/priority, and deterministic event logs.
- **Zero-dependency portability**: the exact same TypeScript rules kernel runs in browser Web/PWA, Node simulations, macOS desktop, iOS, and Android builds without Java or network access.

## How the Strong Bot works

Our default bot (`@mtg/sim`) is a deterministic, observation-only **determinized rollout & search agent**, not a hand-coded single-state script or an opaque LLM:

- **Fair hidden-information determinization (`worlds: 4`)**: samples plausible opponent hands/libraries strictly from publicly observed information (revealed cards, zones, deck counts) without peeking at hidden zones.
- **Horizon search (`turnHorizon: 1`, `decisionBudget: 6000`, `screenTopK: 2`)**: screens candidate plays across sampled worlds and evaluates surviving branches deeply over immutable `GameState` snapshots.
- **Neural value evaluation**: leaf states are scored by a compact 38→16 feedforward value network trained over ~190k self-play positions (combining board presence, life/tempo, card advantage, and mana development) paired with tactical combat math (exact multi-block threat assignment and lethal/trade scoring).
- **Memoized deterministic replay**: shared state transitions and transpositions are cached across worlds for responsive turn times even on mobile hardware.

## Native desktop & mobile apps (Tauri)

Prebuilt **Taproom** sideload packages for iOS (SideStore / AltStore / Sideloadly) and Android (`.apk`) are published on [GitHub Releases (`taproom-latest`)](https://github.com/sjarmak/mtg/releases/tag/taproom-latest), or you can build locally from source:

Native targets live under `src-tauri/` and bundle the offline Web client with localized card art and platform input support (including touch portrait/landscape layouts and gamepad controller navigation on Android handhelds):

- **macOS Desktop:** `npm run native:mac`
- **Android APK:** `npm run native:android:apk` (debug/signed local builds; release builds track `sjarmak/mtg-lab`)
- **iOS:** `npm run native:ios:init && npm run native:ios`

## Optional: Forge cross-check bridge & Scryfall catalog

[Forge](https://github.com/Card-Forge/forge) is **optional** and only used for optional side-by-side comparison on legacy PC setups (JDK 21 required):

```bash
npm run forge:install   # optional Forge 2.0.14 sidecar (~300 MB)
npm run play
```

To fetch Scryfall Oracle card metadata for extended local catalogs:

```bash
npx tsx packages/data/src/cli.ts ingest --kind oracle_cards   # ~25 MB from Scryfall
```

## What it looks like

Taproom is built for both **casual offline sessions** (Draft, Sealed, Cubes, Momir + Emblems, Commander, Historical Standard/Modern) and **fast tournament prep** (Strong Bot lookahead testing, deterministic replays, sample-hand checks, and Limited pool reviews) across desktop, iPad, and phone:

| Desktop Playtesting & Analysis                                                                                                                 | iPad Cube & Draft Builder                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| ![Taproom desktop tour across constructed matchups, deck explorer, analysis tools, and combat](docs/screenshots/user-journey/desktop-tour.gif) | ![Taproom iPad Cube browser, live booster draft picks, and deckbuilder](docs/screenshots/user-journey/ipad-draft-and-cube.gif) |
| **Mobile Landscape Gameplay**                                                                                                                  | **Mobile Momir + Format Emblems**                                                                                              |
| ![Taproom mobile landscape gameplay with instant tap-to-zoom card inspection and combat](docs/screenshots/user-journey/mobile-gameplay.gif)    | ![Taproom mobile Momir Vig match with Cascade and Treasure-per-Upkeep emblems](docs/screenshots/user-journey/mobile-momir.gif) |

![Drafting Khans of Tarkir](docs/screenshots/cube-draft.png)

_Khans of Tarkir draft: eight seats, bots in the other seven, sortable by rarity, color, or native 17Lands rating._

![A Momir Basic game](docs/screenshots/momir-game.png)

_Momir Basic: discard a card and pay X to conjure a random creature with mana value X._

![The Magic 2011 card gallery](docs/screenshots/gallery-m11.png)

_Card gallery for a printed set, filterable by color, type, rarity, and mana value._

![A Magic 2011 sealed pool and suggested build](docs/screenshots/sealed-m11.png)

_Sealed: open a pool, inspect the suggested 40-card build, and refine your mana base._

![A Dungeon Crawler Carl Commander game](docs/screenshots/commander-game.png)

_Commander: 1v1 tabletop play featuring the Dungeon Crawler Carl Commander decks against the native bot._

## Making your own set

A set starts from a brief JSON file specifying the world, mechanics, and size. The bundled custom example is Dungeon Crawler Carl (`packages/setgen/briefs/dcc-prototype.json`, alongside `packages/setgen/fixtures/sets/dcc-prototype.set.json` and `packages/setgen/fixtures/decks/dcc-commander.table.json`).

```bash
# Play or rebuild from the Dungeon Crawler Carl example brief (offline, no API key)
npx tsx packages/setgen/src/cli.ts \
  --brief packages/setgen/briefs/dcc-prototype.json --out out/set
```

The generator writes cards directly in `@mtg/dsl` and rejects mechanics the kernel cannot represent cleanly rather than approximating them. Check a custom set's simulated balance with:

```bash
npm run slice         # generate, build decks, simulate thousands of games, report
npm run test:balance  # seeded balance verification gate
```

## Repository architecture

TypeScript throughout (plus Rust/Tauri shell in `src-tauri/`):

| Package                                  | What it does                                                    |
| ---------------------------------------- | --------------------------------------------------------------- |
| `dsl`                                    | Typed Magic rules language cards compile into                   |
| `kernel`                                 | Immutable event-sourced rules engine (layers, stack, combat)    |
| `deckbuild`, `limited`, `sim`, `metrics` | Deck building, bots, determinized lookahead, balance gates      |
| `llm`, `design-data`, `setgen`           | Set generator, color pie, and skeleton diagnostics              |
| `data`, `decklab`, `cube`, `image-cache` | Card data ingest and offline image caching                      |
| `forge-export`, `draft-export`           | Optional Forge comparison bridge and Draftmancer export         |
| `ui`, `card-render`, `render-spec`       | Responsive web & mobile client, card geometry, token/frame spec |
| `netplay`, `slice`, `referee`            | Local HTTP two-player netplay server and end-to-end pipelines   |

Checks:

```bash
npm run typecheck
npm test
npm run lint
npm run format
```

Read `AGENTS.md` for coding conventions before sending changes.

## Known gaps

- Commander pods are 1v1 (no four-player multiplayer tables yet).
- Cloning includes card catalogs and fixtures (~420 MB on disk); offline mobile bundles stage localized art separately.
- Active compiler coverage expansion and TestFlight/APK release sync continue upstream and land here periodically.

## License

Code is AGPL-3.0-or-later (`LICENSE`). Files derived from Forge remain GPL-3.0 as noted in `LICENSE`; Forge itself is optional and never bundled. Attribution for card data and fonts is in `NOTICE` and `THIRD-PARTY-NOTICES.md`.

Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.

MTG Lab is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards.

Card metadata and images come from Scryfall, which doesn't own the artwork.
