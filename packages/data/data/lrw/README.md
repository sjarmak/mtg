# Lorwyn printed format

## Product and identity

This standalone Lorwyn format contains all 301 official LRW positions from the
pinned MTGJSON 5.3.0+20260929 and Scryfall snapshots. The catalog resolves to
286 distinct Forge scripts. Draft uses three `lrw-draft` packs and sealed uses
six; basic lands are removed from opened packs.

The source pin is `data/cache/lrw-20260929-worker3-source-pin/`. The Limited
format hash is
`0f3ac5264d0a3ca5d99f513e674a732713d49060045ec5987818176b232611be`, the
catalog hash is
`5563a5eb1e2b24a42f12ffc836cfbe2b483f4d9e757dcdaa1e8d40ca2d791657`, and
the source manifest hash is
`d3722e012ea73716d638c131db5ce57ae1db1c484baf99b03122d623747bfcfe`.
`build-evidence.json` binds those artifacts to Forge archive
`5264d718bb87c209cb6367c492378fde070e499824bad009251c0a2d783e0173`.

## Mechanics and art

The catalog includes Champion, Changeling, Clash, Evoke, Hideaway, Kindred,
the original five planeswalkers, and Lorwyn's tribal card types. Kinship and
hybrid mana do not occur in the official LRW positions. Every card carries its
original Lorwyn printing's Scryfall art, and all 11 token printings required by
the 12 generated-token references carry art from their oldest printing.

## Play admission

`play-admission-v3/` admits all 301 physical printings and all 286 scripts with
no residual. Qualification uses the reusable real-Forge scenario contracts and
all four match probes. The observed catalog sweep opens 30 coverage-directed
sealed games with a ten-turn, 600-decision bound.

## Constructed pilot decks

The mtg-lab#371 batch 4 rebuild keeps two of the three previously staged archetypes
at 60 cards and 24 lands each. All colors pass the conditional source floors
in [`decklab-castability.md`](../../../../docs/research/decklab-castability.md).

| Deck | Sources / calibrated floor |
| --- | --- |
| Five-Color Elementals | W 11/11; U 10/9; B 9/9; R 16/15; G 10/10 |
| White-Black-Green Treefolk | W 12/11; B 14/13; G 18/15 |

White-Blue Merfolk failed at an unreviewed `ability-selection` action and
is dropped. Elementals and Treefolk
each use eight Vivid lands, whose off-color production consumes counters;
the diagnostic counts their colors without tracking those finite charges.
Elementals also has Smokebraider for tribal mana, while Treefolk has four
Gilt-Leaf Palace. Neither list includes Cloudthresher's four-green cost.
Tapped-land timing, finite charges and simultaneous multicolor costs keep a
floor pass from establishing an overall on-curve cast rate.

The handoff requests, answers, deck artifacts, candidate, Forge receipt and
CPU measurements are retained at `out/constructed-rebuild-371-batch4/` on
ds-5090. Staging requires completed games bound to the exact candidate
checksum. The five previously excluded archetypes remain outside this batch.
Both surviving decks completed fresh games at their final candidate checksum.

### Historical pilot recipe

`lrw-constructed-format-v1.json` contains White-Blue Merfolk, Five-Color
Elementals and White-Black-Green Treefolk. Each deck passed structural
validation and completed a game against the Forge bot.

White-Green Kithkin and Black-Green Elves failed at an unreviewed
`ability-selection` action. Blue-Black Faeries failed at an unreviewed
`confirm-action` action. Black-Red Goblins and Red-White Giants failed at an
unreviewed `library-top-or-bottom` action. Those five decks remain excluded
from the constructed format.

Build each archetype artifact from `archetypes-v1.json` with an explicit model
ceiling and the account selected at dispatch time:

```sh
CLAUDE_CONFIG_DIR=<claude-config> npx tsx packages/decklab/src/cli.ts --printed-format lrw --archetype 'White-Blue Merfolk' --colors W,U --prompt 'Build around Summon the School: Use Merfolk tap and untap synergies to create a widening board, then turn repeated token production into inevitability.' --lands 24 --max-usd 20 --output out/lrw-constructed/white-blue-merfolk.json
```

After every archetype artifact exists, assemble the candidate, run the serial
Forge proof through the Constructed page's table builder and HTTP gateway, then
emit only completed decks:

```sh
npx tsx packages/data/tools/build-printed-constructed.ts --format lrw --artifacts out/lrw-constructed --candidate --out out/lrw-constructed/candidate.json
MTG_TEST_WORKERS=1 npx tsx packages/ui/tools/verify-printed-constructed.ts --format lrw --candidate out/lrw-constructed/candidate.json --out out/lrw-constructed/forge-receipt.json
npx tsx packages/data/tools/build-printed-constructed.ts --format lrw --artifacts out/lrw-constructed --receipt out/lrw-constructed/forge-receipt.json --out packages/data/data/lrw/lrw-constructed-format-v1.json
```

### Cost-refusal repair (#371, after #323)

White-Blue Merfolk is no longer staged. Both Summon the School and Drowner of
Secrets are excluded by the strict cost admission. Losing the recurring token
maker and the tap-to-mill payoff removes the deck's central engine; replacing
eight cards with generic Merfolk would make a different deck, not repair this
one. The two remaining decks retain every card and their 24-land mana bases.
Their fresh exact-candidate Forge receipt and passing conditional color floors
are retained under `out/constructed-cost-refused-371/` on ds-5090.
