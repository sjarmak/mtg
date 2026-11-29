# Dominaria (DOM) printed Limited format

Registered, play-supported printed format, imported from its recipe alone: no
Dominaria-specific source file exists in the workspace beyond the thin probe
files every set carries, and neither `ForgeBridge.java` nor the bundled Node
adapter was edited. It is the first set imported with
`packages/data/tools/import-printed-set.ts`, which runs the whole import phase
from `onboarding-format-v1.json` and a source pin. The repo-local
`make-set-playable` skill describes the full process.

## Product and identity

Eight-seat draft is DOM, DOM, DOM; sealed is six DOM boosters. Dominaria's
draft booster lists `sourceSetCodes: [DOM]` alone, so no dependency catalog
ships beside it. Basic lands are removed from the packs
(`basicLandPolicy: remove`). The catalog holds the 280 exact Scryfall printings
of the set, including the buy-a-box promo Firesong and Sunspeaker (DOM 280),
which the edition list omits.

| artifact                    | sha256                                                             |
| --------------------------- | ------------------------------------------------------------------ |
| format `contentSha256`      | `2107bdfe9fb33f5336ce8d8a742015c57413150502a36648269c00f646f6ae25` |
| catalog DOM `contentSha256` | `bf48acc6be1e8cee5a3e6a4df454b63813fa0fb90162f1d3c17cfd2854c0364a` |
| source pin (`sources.json`) | `782c9e3c87db6bdd590b75b977c939340f3b48ef1639bbba883c1384ecccb11e` |
| Forge script archive        | `5264d718bb87c209cb6367c492378fde070e499824bad009251c0a2d783e0173` |
| token printings file        | `fe8278198c7e8ba64a484d5c1f2159965e3d02d28803880acb798c43112bcd0e` |
| display metadata file       | `94e285a1b4960f50ff6ed6a473458b8c82bf448257044fb2d2d363cc038a233c` |

`play-admission/provenance.json` names the compiled bridge and adapter digests
the admission binds.

## Rebuilding

The source pin is `data/cache/dom-20261123-source-pin/` (MTGJSON and Scryfall
snapshots fetched 2026-11-23; the raw snapshots are not vendored). One command
builds and installs the catalog, the format, the build evidence, the source
pin, the display metadata and the token printings beside the recipe. It refuses
an existing output, so a rebuild names a new `out/dom/build-vN` and starts from
a directory without the installed files:

```sh
npx tsx packages/data/tools/fetch-printed-sources.ts --sets DOM --out <new-source-directory>
npx tsx packages/data/tools/import-printed-set.ts --recipe packages/data/data/dom/onboarding-format-v1.json --sources data/cache/dom-20261123-source-pin --out out/dom/build-v2
```

The build is deterministic: two builds from the same pin wrote byte-identical
files.

## Draft archetypes

`archetypes-v1.json` names the ten color-pair strategies and uncommon legendary
signposts from Marshall Sutcliffe's
[A Whirlwind Tour of the Archetypes of Dominaria](https://magic.wizards.com/en/news/feature/whirlwind-tour-archetypes-dominaria-2018-04-24)
(Wizards of the Coast, April 24, 2018). The plans are authored summaries of that
guide, not a paid model generation. Each signpost is bound to its exact printing
in the committed catalog.

## Token printings

`dom-token-printings-v1.json` holds the eleven token printings the set's
scripts create, each from the **oldest** Scryfall printing that states it, as
card art is: Cleric, Zombie Knight, Nightmare Horror, Demon, Karox Bladewing
and Construct from `TDOM`, Saproling from `T10E`, Elemental from `TBFZ`, Knight
from `TRTR`, Soldier and Goblin from `TUGL`. Every token script the decision
inventory generates is bound, so no token is left to the pending frame.

## Closure and coverage

One Forge syntax token was open after import and was added to the shared
review table (`packages/data/data/forge-syntax-review-v1.json`):
`parameter-key:Spell`, on Firesong and Sunspeaker's life-gain trigger, is
`non-choice` because `TriggerLifeGained` calls no `PlayerController` method.
The decision inventory then reports no residual syntax. Cost-shape checking
against the bridge (#323) leaves seven of the 265 scripts partial; the other
258 are complete over the reusable controller contracts, with no card-specific
claims. A retained scenario obligation leaves Grand Warlord Radha unqualified
until its split-mana attack trigger is witnessed (#390). The qualification
bundle therefore holds 257 qualified scripts and eight residual scripts.
Syntax closure alone is not a claim that the bridge pays every cost or handles
every controller prompt.

`packages/data/test/dom-printed-format.test.ts` rebuilds the decision inventory
and the complete coverage plan in-process and re-verifies the installed
admission against the staged format and catalog on every run.

## Scenario and match witnesses

`packages/forge-export/test/observed-dom-contract-witness.integration.test.ts`
carries the two `scope: "scenario"` witnesses: a local Eviscerate caster killing
the only legal target, and Forge attacking with Cabal Evangel while the local
seat only answers its own decisions. The match probes cover starting-player,
mulligan, priority and the local pregame over Forest and Llanowar Elves
(`packages/forge-export/test/support/dom-match-fixture.ts`).

## Play admission

`play-admission/` accounts for all 280 printings against Forge 2.0.14 and the
generalized bridge protocol 2. It admits 272 and excludes the seven whose costs
the bridge refuses: Aryel, Knight of Windgrace; Fungal Plots; Multani,
Yavimaya's Avatar; Sanctum Spirit; Torgaar, Famine Incarnate; Whisper, Blood
Liturgist; and Zahid, Djinn of the Lamp. Grand Warlord Radha is the eighth
exclusion: its split-mana trigger is not in the bridge's closed source-name
guard. The play surface names these exclusions, and a deck containing one
cannot start. The four match witnesses still pass.

Radha's re-admission is tracked in #390, after the #316 rebind. It requires a
direct Forge attack-trigger witness covering the red/green split, the amount,
mana persistence and spending. Resolve the retained
`unreviewed-split-mana-trigger` coverage obligation only with that evidence,
then rebuild the qualification and admission; landing #316 alone is not proof
that Radha is supported.

Rebuild the inventory, coverage plan, scenario probes, qualifications and match
probes together, then build the admission with `--refuse-residual` (the rebind
tool supplies it). Only install after the build reports `BUILT`:

```sh
node packages/data/tools/printed-admission-rebind-all.mjs build out/dom/rebind-vN dom
node packages/data/tools/printed-admission-rebind-all.mjs install out/dom/rebind-vN
```

A later edit to `ForgeBridge.java` or the adapter strands the admission, and
the rebind recipe in `qualify-printed-set/SKILL.md` applies.

## Registration

`packages/data/data/printed-formats-v1.json` carries the `dom` entry with
`play.status: supported` and `admissionDirectory: play-admission`. The launcher
reads every supported entry at boot, so a launcher started before this entry
serves Dominaria only after a restart.
