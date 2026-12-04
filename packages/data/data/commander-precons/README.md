# Commander Preconstructed Decks (commander-precons) printed Commander precon format

Registered, playable printed format: the union of the existing Starter
Commander Decks format (`packages/data/data/scd/README.md`) with thirteen more
Commander precons. Six came in one wave over six products (`mtg-6cbd4l.1`); seven more
(Elven Empire, Veloci-Ramp-Tor, Explorers of the Deep, Undead Unleashed, World
Shaper, Dance of the Elements and Mardu Surge) came from later deck-scoped
builds with their own recipes and source pins (#65). Every deck is
closed for Forge syntax and play-admitted in `play-admission/`. The five
Starter Commander decks stay playable under their own `scd` format, which
this directory leaves untouched. `build-evidence.json` still carries the
build-time `status: catalog-only-not-play-admitted`; the admission is
recorded in `play-admission/`. The Commander plan is `mtg-bc2.154.6.5`.

## Product and identity

Eighteen 1v1 Commander precons (`rules: { variant: commander, startingLife: 40 }`),
each one commander over ninety-nine cards, every card an exact printing from
one of twenty source sets:

| deck                   | commander                  | product                       |
| ---------------------- | -------------------------- | ----------------------------- |
| `chaos-incarnate`      | Kardur, Doomscourge        | SCD (Starter Commander Decks) |
| `draconic-destruction` | Atarka, World Render       | SCD                           |
| `first-flight`         | Isperia, Supreme Judge     | SCD                           |
| `grave-danger`         | Gisa and Geralf            | SCD                           |
| `token-triumph`        | Emmara, Soul of the Accord | SCD                           |
| `draconic-domination`  | The Ur-Dragon              | C17 (Commander 2017)          |
| `vampiric-bloodlust`   | Edgar Markov               | C17                           |
| `heavenly-inferno`     | Kaalia of the Vast         | CMA (Commander Anthology)     |
| `plunder-the-graves`   | Meren of Clan Nel Toth     | CMA                           |
| `invent-superiority`   | Breya, Etherium Shaper     | C16 (Commander 2016)          |
| `eldrazi-unbound`      | Zhulodok, Void Gorger      | CMM (Commander Masters)       |
| `elven-empire`          | Lathril, Blade of the Elves | KHC (Kaldheim Commander)      |
| `veloci-ramp-tor`       | Pantlaza, Sun-Favored       | LCC (Lost Caverns of Ixalan Commander) |
| `explorers-of-the-deep` | Hakbal of the Surging Soul  | LCC                           |
| `undead-unleashed`      | Wilhelt, the Rotcleaver     | MIC (Midnight Hunt Commander) |
| `world-shaper`          | Hearthhull, the Worldseed   | EOC (Edge of Eternities Commander) |
| `dance-of-the-elements` | Ashling, the Limitless      | ECC (Lorwyn Eclipsed Commander) |
| `mardu-surge`           | Zurgo Stormrender           | TDC (Tarkir: Dragonstorm Commander) |

`C13` (Commander 2013) and `ALA` (Shards of Alara) carry no deck of their own;
both are pinned because a card the new-wave deck lines name resolves, by the
same first-printing-in-catalog-order rule SCD's builder uses, to a printing
from that set rather than from the deck's own product. `vampiric-bloodlust`
draws one card from C13; `draconic-domination`'s Savage Lands draws its
earliest printing from ALA.

Each of the three later decks also draws a few cards from its main set (KHM,
LCI, MID). Their six catalogs are deck-scoped
(`catalogScope: decks`): each holds only the printings its deck uses (#67),
while the seven older catalogs stay whole-set.

Current identity:

| artifact                                                          | sha256                                                             |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| merged format `contentSha256`                                     | `f665e47e14702601b098772ad825392c81fe207af3e7e0b1fcf5a925d9776147` |
| catalog SCD `contentSha256`                                       | `be47a0caa4d133d2bb924b2a77cf0699ff1dd1cf64f607e717e3c7b3f2cc7763` |
| catalog C17 `contentSha256`                                       | `f612772ab7fbfad49200803af69de916d1df2f6fbf4d211af3a6e446a6c91efe` |
| catalog ALA `contentSha256`                                       | `abe5935109de9d9ec7bcef2280de14d81259a817ab5b55dce5368b330a8aa442` |
| catalog C13 `contentSha256`                                       | `021c35fda0857ac542869b4d302c8706222b659103dd2ab57d77c4b6e0f1e742` |
| catalog CMA `contentSha256`                                       | `375e31a91e286611bd87b13839deca0e9fda434113a3da3077cbf66b1fea027c` |
| catalog C16 `contentSha256`                                       | `01366bcb864d48eb20d107803850b122395ba3a7e52485df1ca5e8e29f3d46c3` |
| catalog CMM `contentSha256`                                       | `ac3ef371a92e55b552841433c4bbd994fdd270a93b5457b221caa6d8a209cba0` |
| catalog KHC `contentSha256` (59 printings)                        | `fb6f67f9db66394a629f60e1f7c96249d89e64bdb7b00b6b91e3968a1ad82fe5` |
| catalog KHM `contentSha256` (14)                                  | `71c166e1c281077584ff4b03755feec8c0decd3c1c76090a25352485f4003032` |
| catalog LCC `contentSha256` (80)                                  | `2791f81e422bb438cb67cefee033429070fb01df6bd67a9215fc54aa9af5a567` |
| catalog LCI `contentSha256` (7)                                   | `511efc55278f6cb5dec38f0a5ceec7155f4723cfce9409d37653f98e8f14bc00` |
| catalog MIC `contentSha256` (73)                                  | `0d6fb1ef9466489aed1bf12d4aa3d42e9fc13ffa89cd23ca728a44254193cfc5` |
| catalog MID `contentSha256` (2)                                   | `fbae2b96e1e119aadb096a34866bdab003329f6e044a084e4340419db3baba33` |
| recipe (`onboarding-format-v1.json`)                              | `42552cdf368129fccf300de51ee8ba0fed59f085fa8aee3020efed85ae2b2579` |
| SCD source pin (`scd-printed-sources-v1.json`)                    | `c1694b761d3b0ffd3440be2ba14ea5514cb5cccf9f4c4dbd5ed13b325bbc36d6` |
| new-wave source pin (`commander-precons-printed-sources-v1.json`) | `564e567bd53812d7adeec53c246fcd2cadc5fc33b820eb3bc4746d0fa9ccde2c` |
| Forge script archive                                              | `5264d718bb87c209cb6367c492378fde070e499824bad009251c0a2d783e0173` |

## The first wave: which precons shipped

Nine Commander precons across six further products were candidates for the
first wave. Three were dropped, each for a root cause unrelated to that deck's own cards (no
blocking card named below is referenced by the dropped deck's own `.dck`):

- **Elven Empire** (needs KHC+KHM) — MTGJSON's KHM printing set is missing an
  exact printing for `KHM 333 Vorinclex, Monstrous Raider`, a genuine
  Scryfall/MTGJSON identity gap.
- **Explorers of the Deep** (needs LCC+LCI+PIP) — PIP ships no Forge script at
  all for "C.A.M.P."; LCI additionally files a double-faced card under its
  front-face-only slug while the catalog builder expects the combined name.
  Two separate per-card Forge-filing inconsistencies, not a systemic gap.
- **Undead Unleashed** (needs MIC+MID) — MID's own script spells "Corruptor"
  (-or) where the official printing reads "Corrupter" (-er); the exact-match
  name lookup does not tolerate the one-letter divergence.

No alias or correction mechanism exists for any of these three mismatches.
Fixing one means editing the shared catalog-building infrastructure
(`source-fetch.ts` and friends) for a single unrelated card, judged out of
scope for this wave.

Elven Empire and Undead Unleashed have since been built on their own, with deck-scoped
catalogs (#65). Explorers of the Deep and Mardu Surge
were held while the AI's land-play simulation crashed Forge on a token copy:
Sage of Fables' replacement (#406) and a `CopyPermanentEffect` with no paper
card (#407). The d20 bridge retries that lookahead with Forge's own heuristics,
and both decks are admitted on it. Explorers of the Deep shares LCC, LCI and PIP
with Veloci-Ramp-Tor, so the two decks are one build (`lcc-lci-pip`);
Veloci-Ramp-Tor keeps the same printings, only their catalog positions moved. World Shaper (Hearthhull, EOC+EOE) is built
and admitted on #316's bridge; Hearthhull is a legendary Spacecraft with
printed power and toughness, which `checkCommanderDeck` accepts as a commander. Dance of the Elements
(Ashling, ECC+ECL) was held until #388: its Flamebraider makes the same
split-mana payment as Smokebraider, and the bridge now chooses combo mana
during the announced payment, so the deck is admitted on that bridge.

Two of the six surviving decks needed a second source-code decision because
their stated product resolves ambiguously:

- **Heavenly Inferno** was printed in both Commander Anthology (COM, the
  bare product code) and Commander Anthology 2018, but MTGJSON's `COM` set
  returns HTTP 404 — unresolvable. CMA is forced, non-discretionary.
- **Plunder the Graves** was printed in both C15 (Commander 2015) and CMA.
  Both resolve cleanly; CMA was chosen deliberately over C15 to avoid adding
  a seventh source code when CMA was already required for Heavenly Inferno.

## Rebuilding

SCD's own rebuild recipe (`packages/data/data/scd/README.md`, "Rebuilding")
is unchanged and still produces `scd-constructed-format-v1.json`,
`scd-printed-catalog-v1.json` and `scd-printed-sources-v1.json` independently
of this directory. The new wave is a second, independent build over its own
six-code source pin, then the two are unioned. Each tool refuses an existing
output path, so bump the version segment of every `out/...` path on a
rebuild.

```sh
npx tsx packages/data/tools/fetch-printed-sources.ts --sets C17,ALA,C13,CMA,C16,CMM --out <new-source-directory>
npx tsx packages/data/tools/import-forge-precons.ts --deck <path/to/draconic-domination.dck> --deck <path/to/vampiric-bloodlust.dck> --deck <path/to/heavenly-inferno.dck> --deck <path/to/plunder-the-graves.dck> --deck <path/to/invent-superiority.dck> --deck <path/to/eldrazi-unbound.dck> --id commander-precons --name "Commander Preconstructed Decks" --out out/commander-precons/recipe-v1.json
npx tsx packages/data/tools/build-printed-format.ts --config out/commander-precons/recipe-v1.json --sources <new-source-directory> --forge-scripts tools/forge/dist/res/cardsfolder/cardsfolder.zip --forge-version 2.0.14 --out out/commander-precons/build-v1
npx tsx packages/data/tools/merge-printed-constructed-formats.ts --format packages/data/data/scd/scd-constructed-format-v1.json --format out/commander-precons/build-v1/commander-precons-constructed-format-v1.json --id commander-precons --name "Commander Preconstructed Decks" --out out/commander-precons/build-v1/commander-precons-constructed-format-merged-v1.json
cp out/commander-precons/build-v1/commander-precons-constructed-format-merged-v1.json packages/data/data/commander-precons/commander-precons-constructed-format-v1.json
cp out/commander-precons/build-v1/{c17,ala,c13,cma,c16,cmm}-printed-catalog-v1.json packages/data/data/commander-precons/
cp packages/data/data/scd/scd-printed-catalog-v1.json packages/data/data/commander-precons/
cp out/commander-precons/build-v1/recipe.json packages/data/data/commander-precons/onboarding-format-v1.json
cp <new-source-directory>/sources.json packages/data/data/commander-precons/commander-precons-printed-sources-v1.json
```

Each later build: `<deck>-recipe-v1.json` and
`<deck>-printed-sources-v1.json` are its recipe and source pin, built with
`build-printed-format.ts` over a deck-scoped recipe and merged into the format
with `merge-printed-constructed-formats.ts` (which refuses two catalogs for one set).

`build-evidence.json` is hand-assembled rather than copied from a single
build: it carries `builds: []`, one entry per independent build (SCD's own
source/archive hashes, the six-code pin's, and one per later deck), a
`catalogs` array over all twenty installed catalogs, and an `artifactSha256`
map over every file this directory installs.

`commander-precons-display-metadata-v1.json` is the concatenation of two
separate `printed-display-metadata` runs, since the tool resolves each
catalog against exactly one source-pin directory and SCD and the new wave
pin different ones:

```sh
npx tsx packages/data/tools/printed-display-metadata.ts --sources data/cache/scd-20260915-source-pin --catalog packages/data/data/scd/scd-printed-catalog-v1.json > out/commander-precons/display-scd.json
npx tsx packages/data/tools/printed-display-metadata.ts --sources <new-source-directory> --catalog packages/data/data/commander-precons/c17-printed-catalog-v1.json --catalog packages/data/data/commander-precons/ala-printed-catalog-v1.json --catalog packages/data/data/commander-precons/c13-printed-catalog-v1.json --catalog packages/data/data/commander-precons/cma-printed-catalog-v1.json --catalog packages/data/data/commander-precons/c16-printed-catalog-v1.json --catalog packages/data/data/commander-precons/cmm-printed-catalog-v1.json > out/commander-precons/display-new-wave.json
```

with the two `catalogs` arrays concatenated by hand into
`commander-precons-display-metadata-v1.json`.

`packages/data/test/commander-precons-printed-format.test.ts` binds the
installed artifacts to the evidence and re-derives every one of the eighteen
decks from the shipped recipes, so a Forge bump that
changes a precon fails there rather than in a game.

## Token printings

`commander-precons-token-printings-v1.json` holds the token sheet for all
eighteen decks: every token any of the twenty catalogs' cards can create, bound
to the Scryfall token printing matching its Forge script facts, derived
straight from the installed catalogs rather than stated as a fixed set list
(a precon's token needs can span dozens of historical token sets, unlike a
single booster set's own sheet):

```sh
npx tsx packages/data/tools/fetch-token-printings.ts --catalog packages/data/data/commander-precons/scd-printed-catalog-v1.json --catalog packages/data/data/commander-precons/c17-printed-catalog-v1.json --catalog packages/data/data/commander-precons/ala-printed-catalog-v1.json --catalog packages/data/data/commander-precons/c13-printed-catalog-v1.json --catalog packages/data/data/commander-precons/cma-printed-catalog-v1.json --catalog packages/data/data/commander-precons/c16-printed-catalog-v1.json --catalog packages/data/data/commander-precons/cmm-printed-catalog-v1.json --catalog packages/data/data/commander-precons/khc-printed-catalog-v1.json --catalog packages/data/data/commander-precons/khm-printed-catalog-v1.json --catalog packages/data/data/commander-precons/lcc-printed-catalog-v1.json --catalog packages/data/data/commander-precons/lci-printed-catalog-v1.json --catalog packages/data/data/commander-precons/mic-printed-catalog-v1.json --catalog packages/data/data/commander-precons/mid-printed-catalog-v1.json --forge-scripts tools/forge/dist/res/cardsfolder/cardsfolder.zip --forge-tokenscripts tools/forge/dist/res/tokenscripts --forge-version 2.0.14 --out <new-file>
```

The committed sheet is exactly that command's output, each token at its
oldest printing. Until #311 it was not: it also carried SCD's whole token
sheet (all 25 TSCD rows), and the Zombie Army that seven SCD and CMM cards amass
was bound only through TSCD 14. Amass, Afterlife and Investigate create tokens
whose card scripts name none, so the scanner now reads them as well, and the
rebuild binds the Zombie Army at TWAR 8, the Sliver Army at TCMM 68, the Clue
at TSOI 11 and Afterlife's white-black Spirit at TEVE 4.

Since #320 the tool prefers the oldest printing whose rules text agrees with
the Forge script, and the sheet was rebuilt with it (#65). Eleven tokens had
been bound by body alone to an older printing with other rules text, and each
now draws a printing that says what the token does: the deathtouch-haste
Assassin at TCN2 5 (not TRTR 4's "loses the game" Assassin), the vanilla Wurm
at TAKH 24 (not TRTR 11's trample Wurm), the vanilla Construct at TZNR 10 (not
TCNS 8's defender), the vanilla Vampire at TC17 4 (not TDKA 2's lifelink), the
hasty and the trample-haste 3/1 Elementals at TCMM 25 and TBFZ 9 (not both at
TCON 2), the deathtouch Rat at TC17 3, the lifelink Soldier at TGRN 2, the
flying-deathtouch Insect at TM15 10 and the all-attack Goblin at TC16 12. Every
token script the catalogs create keeps a row; the sheet goes from 106 rows
to 111. Adding the three later decks' six catalogs left those 111 rows
unchanged and added four: Elemental at TDD1 1, Dinosaur Beast at TIKO 11, the
decayed Zombie at TMID 5 and Dinosaur at TXLN 5, for 115 rows. World Shaper's
EOC and EOE left those 115 rows unchanged and added six: Elemental at TBFZ 11,
Insect at TDMU 7, Shapeshifter at TDSC 1, Lander at TEOE 4, Pest at TSTX 5 and
Golem at TTHS 10, for 121 rows. That rebuild refetched each token set, so every
set's recorded `sourceSha256` and `fetchedAt` moved while its rows did not.
Dance of the Elements' ECC and ECL left those 121 rows unchanged and added three: Elemental at TDGM 1, Shapeshifter at TLRW 11 and Rhino
Warrior at TSNC 11, for 124 rows. Explorers of the Deep and Mardu Surge left
those 124 rows unchanged and added ten: Human at TDKA 1, Bird at TEVE 2, Frog
Lizard at TGTC 3, Map at TLCI 17, Dog at TM21 19, Citizen at TSNC 12, Warrior
at TTDM 13, Boar at TTHS 8 and Merfolk at TXLN 3 and TZEN 5, for 134 rows.

The registry entry names it as `tokenPrintingsFile`, the launcher stages it
beside the catalogs, and `packages/data/test/token-printings.test.ts`
re-derives every binding from the installed Forge token scripts.
`commander-precons-printed-format.test.ts` fails if any token the twenty
catalogs create has no row matching its name and colors.

## Closure and coverage

`packages/data/test/forge-syntax-closure.test.ts` pins all seven catalogs at
`scripted === closed`: SCD at 337 of 337 (unchanged), ALA at 234 of 234, C13 at
340 of 340, C16 at 339 of 339, C17 at 299 of 299, CMA at 289 of 289 and CMM at
737 of 737. The six new editions needed 93 previously-unreviewed tokens
closed in the shared review table
(`packages/data/data/forge-syntax-review-v1.json`, 1038 entries before this
wave, 1131 after): 15 `ability-api`, 13 `keyword` and 65 `parameter-key`.
Each entry's evidence names the Forge class or bridge method it was checked
against, read with `javap` from the installed Forge 2.0.14 jar
(`tools/forge/dist/forge-gui-desktop-2.0.14-jar-with-dependencies.jar`).

Among the 93, sixteen ask the player something and are `mapped`: `ChangeCombatants`,
`ChooseDirection`, `OptionalCost`, `Phases` (ability-api), `Devour`, `Myriad`,
`Read ahead`, `Reinforce`, `Retrace`, `Storm` (keyword), `Bolster`,
`PlayerChoices`, `Redistribute`, `RepeatOptionalForEachPlayer`, `Upto` and
`WithDifferentNames` (parameter-key). The rest are non-choice: trigger and static-ability classes
with zero `PlayerController` calls, enum constants that share a dispatch
class with an already-reviewed token (`AttackersDeclaredOneTarget`,
`SpellAbilityCast` and `SpellCastOrCopy` all dispatch through classes the
plain `AttackersDeclared` and `SpellAbilityCastOrCopy` triggers already use),
and effect parameters that name a fixed literal rather than asking a player
to choose one.

## Conditional computer cost policy (#323)

Syntax closure does not mean the strict bridge can pay every cost. Of the
2,307 scripts in these twenty catalogs, 54 retain `review: partial` because
the bridge refuses a cost. Their 72 printings are `computer-answered`, not
`reviewed`, in the admission. The other 3,504 printings remain reviewed; none
are excluded. This Commander-only policy preserves all eighteen precons and
requires `unreviewedCostPolicy: computer` plus a runtime explicitly configured
with `unreviewedChoices: computer`. Other formats exclude their refused costs.

The current deck lists contain twenty-eight affected names across fourteen decks:

| deck | cards requiring computer cost answers |
| --- | --- |
| First Flight | Sephara, Sky's Blade |
| Grave Danger | Gravespawn Sovereign; Scourge of Nel Toth |
| Token Triumph | Nullmage Shepherd |
| Draconic Domination | Ramos, Dragon Engine |
| Vampiric Bloodlust | Blood Tribute; Captivating Vampire; New Blood |
| Plunder the Graves | Champion of Stray Souls; Eater of Hope; Lotleth Troll; Scourge of Nel Toth |
| Invent Superiority | Breya, Etherium Shaper |
| Eldrazi Unbound | Kozilek, the Great Distortion; Metalwork Colossus |
| Elven Empire | Lathril, Blade of the Elves; Lys Alana Scarblade; Nullmage Shepherd; Voice of the Woods |
| Undead Unleashed | Eater of Hope; Gravespawn Sovereign; Hordewing Skaab |
| World Shaper | Multani, Yavimaya's Avatar; Soul of Windgrace |
| Dance of the Elements | Cavalier of Thorns; Endurance; Fury; Greenwarden of Murasa |
| Explorers of the Deep | Kumena, Tyrant of Orazca; Sage of Fables |
| Mardu Surge | Eliminate the Competition; Gix, Yawgmoth Praetor |

`computer-cost-payment-v1` binds the shared controller policy to reviewed bridge
source regions and five payment witnesses: local Breya, Lathril, Lotleth Troll
and Hordewing Skaab, plus engine Hordewing Skaab. These are not individual proofs
for every affected card. Forge declined the other optional engine activations,
which are not counted as witnesses. Rebinding this admission requires a bundle
containing that contract, selected through `MTG_PRINTED_CONTROLLER_CONTRACT_BUNDLE`;
the rebind tool refuses a bundle without it before running probes.

## Whole-match sweep and stop counts

`packages/forge-export/test/observed-commander-precons-whole-match-sweep.integration.test.ts`
plays twelve mirror games per deck against Forge (two pilots, both seat
orders, three seeds), once with unreviewed choices answered by the computer
and once with them stopped. On this admission's bridge and adapter, all 216
computer-mode games reach a result or the turn cap with no bridge boundary,
no other bridge failure and no stall. In stop mode all 216 also pass; 25 end
at a reviewed boundary, a choice no reviewed contract covers, which is what
stop mode exists to find. Each deck's stop count is out of its twelve
stop-mode games:

| deck | stops | where |
| --- | --- | --- |
| Chaos Incarnate | 4 | Syphon Mind discard (2); Wildfire Devils graveyard choice (2) |
| Draconic Destruction | 0 | |
| First Flight | 0 | |
| Grave Danger | 1 | Necromantic Selection graveyard choice |
| Token Triumph | 1 | Nullmage Shepherd tap cost |
| Draconic Domination | 0 | |
| Vampiric Bloodlust | 2 | Blood Tribute tap cost; Syphon Mind discard |
| Heavenly Inferno | 0 | |
| Plunder the Graves | 3 | Primal Growth library search; Scourge of Nel Toth sacrifice cost; Skullwinder graveyard choice |
| Invent Superiority | 2 | Breya, Etherium Shaper sacrifice cost; Daretti, Scrap Savant discard |
| Eldrazi Unbound | 0 | |
| Elven Empire | 2 | Myriad Landscape library search; Nullmage Shepherd tap cost |
| Veloci-Ramp-Tor | 1 | Dinosaur Egg optional payment |
| Explorers of the Deep | 2 | Myriad Landscape library search (2) |
| Undead Unleashed | 1 | Myriad Landscape library search |
| World Shaper | 6 | Eumidian Wastewaker discard (2); Hearthhull, the Worldseed tap cost (2); Multani, Yavimaya's Avatar return cost; Myriad Landscape library search |
| Dance of the Elements | 0 | |
| Mardu Surge | 0 | |

The play surface runs this format with `unreviewedChoices: computer` (see
above), so these stops are where a strict runtime would ask rather than where
a game breaks.

Dealt through a backend service carrying this admission (the service `play.ts`
starts, run on loopback with computer cost answers), every deck seats and
starts. One game per deck against the next deck in the list reaches a result
for eight decks; nine end where the proof's own seat policy names no move for
a mana payment or confirmation, which is a limit of that policy rather than of
the server; Mardu Surge's game against Chaos Incarnate crashes Forge's AI
simulation with `Couldn't map Abrade` (#409), the same class as #373.

## Registration

`packages/data/data/printed-formats-v1.json` carries the `commander-precons`
entry with `formatFile: commander-precons-constructed-format-v1.json`, browse
available, draft and sealed unavailable (there is no pack), and play
`supported` with `admissionDirectory: play-admission`. Its `catalogs` list
names all twenty catalogs. The launcher (`packages/ui/tools/play.ts`) stages it beside the
other constructed formats through `stage-printed-formats.ts`.

Card art is not staged: the catalogs carry each printing's Scryfall image
URIs, the same as every other printed format.
