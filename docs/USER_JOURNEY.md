# Taproom User Journey Guide

Welcome to **Taproom**, the offline-first Magic: The Gathering desktop and mobile client powered by the **MTG Lab** TypeScript rules kernel (`@mtg/kernel`), mechanics DSL (`@mtg/dsl`), and lookahead Strong Bot (`@mtg/sim`).

Whether you are playing on your browser, iPhone/iPad (TestFlight), Android APK, or macOS desktop, everything runs locally on your device with **no internet connection, API key, or external Java/Forge installation required**.

---

## Table of Contents

1. [Getting Started](#1-getting-started)
2. [Play Library & Classic Tournaments](#2-play-library--classic-tournaments)
3. [Constructed Formats & Deck Matchups](#3-constructed-formats--deck-matchups)
4. [Commander Hub](#4-commander-hub)
5. [Draft, Popular Cubes & Set Guides](#5-draft-popular-cubes--set-guides)
6. [Sealed & Deckbuilding Tools](#6-sealed--deckbuilding-tools)
7. [Quick Modes & Format Card Pool Explorer](#7-quick-modes--format-card-pool-explorer)
8. [Playing a Match (Desktop & Mobile)](#8-playing-a-match-desktop--mobile)
9. [Learning to Play, Replays & Custom Sets](#9-learning-to-play-replays--custom-sets)

---

## 1. Getting Started

### Animated Feature Tour

Taproom runs completely offline across macOS, iOS, iPadOS, Android, and local browsers — built equally for jamming Drafts, Cubes, Commander, and Momir on the go and for focused tournament-prep playtesting against a lookahead Strong Bot with deterministic replays.

| Desktop Playtesting & Analysis                                                                                                            | iPad Cube & Draft Builder                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| ![Taproom desktop tour across constructed matchups, deck explorer, analysis tools, and combat](screenshots/user-journey/desktop-tour.gif) | ![Taproom iPad Cube browser, live booster draft picks, and deckbuilder](screenshots/user-journey/ipad-draft-and-cube.gif) |
| **Mobile Landscape Gameplay**                                                                                                             | **Mobile Momir + Format Emblems**                                                                                         |
| ![Taproom mobile landscape gameplay with instant tap-to-zoom card inspection and combat](screenshots/user-journey/mobile-gameplay.gif)    | ![Taproom mobile Momir Vig match with Cascade and Treasure-per-Upkeep emblems](screenshots/user-journey/mobile-momir.gif) |

### Web / Desktop (`Node.js 22+`)

```bash
npm ci
npm run play
```

This stages the compiled offline formats and opens Taproom in your browser. To launch a local two-player server on your LAN or Tailnet instead of playing against the bot, run:

```bash
npm run netplay
```

### Mobile (iOS / iPadOS & Android)

- **iOS / iPadOS:** Install **Taproom** from internal TestFlight or sync the simulator bundle locally. Portrait and landscape layouts adapt automatically to phone and tablet aspect ratios, keeping controls clear of hardware safe-area insets.
- **Android:** Sideload the signed APK (`Taproom-0.1.0-aarch64.apk`) for offline phone/tablet play or controller-navigable handheld sessions.
- **Quick Home Navigation:** On mobile, the floating **d20 Home button** returns you to the Play Library hub from any screen.

---

## 2. Play Library & Classic Tournaments

When you open Taproom, the **Play** hub gives you one-tap access to **Continue / Unfinished Saves**, **Play Again**, and the browsable **Play Library**.

![Taproom Play Library showing tournament classics and filter shelves](screenshots/user-journey/01-play-library.png)

Use the category pills (**Constructed**, **Classics**, **Draft & Sealed**, **Commander**, **Learn to Play**, **Quick Modes**) and collapsible **Filters** drawer to browse by:

- **Format & Era:** Jump straight into **Classic Standard** tournaments (`2011 Caw-Blade`, `2013 GP Miami`, `2014 PT Khans of Tarkir`), **Modern Classics** (`2012 PT Return to Ravnica`, `2014 PT Born of the Gods`, `2015 PT Fate Reforged`, `2016 GP Los Angeles`), or **Classic Limited** GP/Pro Tour sealed & draft pods.
- **Sets & Favorite Eras:** Filter to decks containing cards from specific sets (such as `RTR`, `KTK`, `ISD`, `AKH-HOU`, `ROE`, `M11`, `M13`, or `ORI`).
- **Matchup Briefings:** Select any featured matchup to read a concise tactical overview, swap player/bot sides (`Swap`), or jump straight into Game 1.

---

## 3. Constructed Formats & Deck Matchups

Switch to **Constructed** in the top navigation bar to pick any qualified format directly from the set selector and pair two decks side by side.

![Constructed matchup picker showing Return to Ravnica deck art tiles](screenshots/user-journey/02-constructed-explorer.png)

- **Card-Art Deck Tiles:** Every deck card displays signature artwork alongside its mana curve, guild/color identity, and **Inspect** link to view the full 60+15 list before playing.
- **Play Against Bot or Over Network:** Choose **Strong Bot** (multi-world determinized rollout search, default) for realistic tournament playtesting, or switch to a faster bot / local network play.

---

## 4. Commander Hub

Select **Commander** to explore ready-to-play offline preconstructed Commander decks and thematic tables, including official precons and **Dungeon Crawler Carl** (`Carl` & `Princess Donut`).

![Commander Hub displaying explorable commander art tiles and matchup controls](screenshots/user-journey/03-commander-hub.png)

Each Commander tile lets you:

- **Play a Random Good Matchup:** Deal immediately into a balanced 1v1 Command Zone game.
- **Choose Opposing Deck:** Pair any two commanders manually.
- **Inspect Decklist:** Browse the commander, signature spells, and mana base before shuffling up.

During play, your **Command Zone** panel tracks cast counts and commander tax automatically, and collapses cleanly on compact mobile screens.

---

## 5. Draft, Popular Cubes & Set Guides

Open **Draft** and switch cleanly between three draft formats:

- **Set Draft:** Draft the active set in an **8-seat pod (`3×15`)**, launch solo **Supreme Draft (`18×2`)**, or inspect the **Set guide**.
- **Chaos Draft:** Build any three-pack lineup (**Pack 1 / Pack 2 / Pack 3**) or click **Random Chaos** for a mixed-set pod.
- **Cubes:** Browse **Popular Cubes** grouped by origin (**Taproom Curated**, **MTGO Official**, and **Community**) and **Power Level** (`Vintage / Powered`, `Legacy / High Power`, `Peasant`, `Pauper`, `Thematic / Era`), inspect archetype breakdowns, explore pools, or launch immediately with **Draft Cube**.

![Draft setup switched to Popular Cubes grouped by origin and power level](screenshots/user-journey/04-cubes-hub.png)

### Live Pack Picks & Set Guides

During a draft:

- **Sort Pack By:** Reorder packs by **Rarity**, **Color**, or **Rating** (`Global`, `Recs`, or `Off`).
- **Strength & Fit Cues:** Quick chips highlight strong cards (`Strength`) and how well a pick matches your drafted lane (`Fit`).
- **Set Guide:** Tap **Set guide** anytime before or during a draft for supported two-color archetypes, key mechanics, and signpost uncommons.

![Eight-seat draft pack view showing card art, ratings, and inspector panel](screenshots/user-journey/05-draft-pack.png)

---

## 6. Sealed & Deckbuilding Tools

Both **Sealed** (6-pack pools) and post-draft deckbuilding share the unified 40-card workbench:

![Sealed deckbuilder showing suggested 40-card maindeck and Lands split sheet](screenshots/user-journey/06-sealed-deckbuilder.png)

- **Suggest:** Automatically builds a legal 40-card maindeck (`23 spells + 17 lands` baseline) using mana curve, fixing, and card ratings, leaving remaining cards in **Sideboard**.
- **Your Deck / Sideboard & Sorting:** View cards as stacked columns or sorted rows by **Mana value**, **Color**, **Card type**, **Rarity**, or **Rating**, and tap any card to move it between maindeck and sideboard.
- **Lands Sheet:** Tap **Lands** to open the interactive basic-land adjuster (`Plains`, `Island`, `Swamp`, `Mountain`, `Forest`), see your combined **basic + chosen nonbasic** count breakdown, or hit **Suggest** to rebalance basic counts automatically after editing spells.
- **Last Cuts to 40 & Compare a Swap:** When trimming down above 40 cards, expand **Last cuts to 40** and **Compare a swap** for curve, splash-pip, and mana-base comparisons without overwriting your manual edits.

---

## 7. Quick Modes & Format Card Pool Explorer

From **Quick Modes** (or the top bar's **Momir** and **Battle Box** links), you can jump straight into casual rules-heavy variants:

- **Momir / MoJho / MoJhoSto:** Play with offline Vanguard avatars (`Momir Vig`, `Jhoira of the Ghitu`, `Stonehewer Giant`) to conjure random creatures, instants, sorceries, or equipment straight to the table.
- **Battle Box:** Share balanced high-interaction spells with curated Land Station lands.
- **Jumpstart:** Combine two themed half-decks for instant 40-card mashups.

### Explore Format Card Pools

On **Momir / MoJho / MoJhoSto**, **Battle Box**, and **Cubes**, click **Explore cards** to jump into the **Cards** tab scoped exclusively to that format's legal card pool (`#/cards?set=pool:...`).

![Cards gallery exploring the Taproom Classics Cube pool with color and type filters](screenshots/user-journey/07-pool-cards-explorer.png)

---

## 8. Playing a Match (Desktop & Mobile)

### Opening Roll & Mulligans

Every match starts with an interactive tabletop 3D **d20 Opening Roll** to decide who plays or draws first, followed by interactive London mulligan selection.

![Opening d20 tabletop roll deciding play or draw order](screenshots/user-journey/08-opening-roll-d20.png)

### Live Table & Mobile Touch Gestures

In mobile **landscape** and **portrait**, Taproom maximizes battlefield clarity while keeping full card text readable:

![Mobile landscape gameplay showing battlefield lanes, phase bar, and hand row](screenshots/user-journey/09-mobile-gameplay-landscape.png)

- **Tap:** Select a playable card, declare attackers/blockers, or inspect any permanent.
- **Long-Press (Hold):** Opens the full-screen high-legibility card reader (`Close` button or backdrop tap dismisses). On landscape phones, action buttons, ratings, and card details sit cleanly side-by-side beside the card face.
- **Sideways Hand Scrub (Mobile Touch):** Press and slide left/right along your hand to read cards above your thumb without accidentally casting them.
- **Lift to Play (Mobile Touch):** Pull a playable card upward from your hand past the threshold to cast or play it directly.
- **Undo, Priority & Stack:** Use **Undo**, tap steps on the **Phase Bar** to toggle stops, tap **Pass turn** when holding no responses you wish to play, and expand the stack or **Log / Graveyard / Exile** tabs in the side panel.

![Landscape mobile card inspection showing full card face, Power/Toughness, and draft controls](screenshots/user-journey/10-mobile-card-inspect-landscape.png)

---

## 9. Learning to Play, Replays & Custom Sets

- **Learn to Play Magic:** Under **Play -> Learn to Play**, guided lessons (Levels 1–13 covering combat, stack/priority, planeswalkers, vehicles, and auras/equipment) plus the 5-deck **Intro to Archetypes** gauntlet teach core rules hands-on.
- **Saved Game Replays:** Finished or recorded games are stored locally under **Replay** so you can step backward and forward through every decision, combat declaration, and stack resolution.
- **Custom Set Workbench & Analysis:** Run `npm run design` to author and validate custom DSL sets, or run `npm run analyze` to inspect seeded simulation balance metrics in the **Analysis** tab.
