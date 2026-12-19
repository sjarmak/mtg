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

## Constructed decks (#75, #411)

The four-deck roster adds Blue-Black Faeries to the White-Blue Merfolk redesign
and the two decks retained by #371. The three existing deck objects are unchanged.
Each list has 60 cards and exactly 24 lands, using only installed Forge-admitted
printings. All colors pass the conditional source floors in
[`decklab-castability.md`](../../../../docs/research/decklab-castability.md).

| Deck | Sources / calibrated floor |
| --- | --- |
| White-Blue Merfolk | W 13/13; U 19/18 |
| Blue-Black Faeries | U 14/13; B 14/13 |
| Five-Color Elementals | W 11/11; U 10/9; B 9/9; R 16/15; G 10/10 |
| White-Black-Green Treefolk | W 12/11; B 14/13; G 18/15 |

Merrow Reejerey strengthens Merfolk and taps blockers, Tideshaper Mystic
enables islandwalk, and Mirror Entity turns the board into a combat finish.
Sygg, River Guide protects creatures; Oblivion Ring, Crib Swap and Faerie
Trickery provide interaction. Summon the School and Drowner of Secrets remain
excluded. The first redesign candidate used Broken Ambitions and failed at
an unreviewed `library-top-or-bottom` choice; its Clash script requests that
choice. The revised list omits Clash cards without changing the bridge.

Faeries uses flash creatures and instant removal to trigger Dreamspoiler Witches,
with Scion of Oona protecting and strengthening its evasive threats. Its lands
are four Secluded Glen, ten Island and ten Swamp.

Merfolk uses four Wanderwine Hub, four Vivid Creek, five Plains and eleven
Island. The Elementals and Treefolk deck objects are unchanged. Their eight
Vivid lands, and Merfolk's four, have finite counters for off-color mana;
the diagnostic does not track those charges. Tapped-land timing, reveal
conditions, finite charges and simultaneous multicolor costs keep a floor
pass from establishing an overall on-curve cast rate or matchup strength.

The decklab handoff selections used `openai/gpt-6.1-sol` through the approved
ChatGPT subscription, without metered API calls. All four decks completed
fresh Forge games: Merfolk in 320 decisions, Faeries in 204, Elementals in 150,
and Treefolk in 169. The receipt binds to content SHA-256
`4bd2ab6b40a094dca18a4314cbad7b17640def79fa98247631f6de1f4ecc14f3`.
Finalization reproduced that candidate byte-for-byte. No deck failed the final
run, and no admission, bridge or adapter changed. Requests, answers, artifacts,
audits and receipts are retained in `out/constructed-variety/lrw/` on ds-5090;
the earlier Merfolk redesign evidence remains in `out/lrw-merfolk-411/` in its
redesign worktree.

Build through decklab with `--printed-format lrw`, the exact archetype name,
plan and colors from `archetypes-v1.json`, `--lands 24`, and
`MTG_LLM_PROVIDER=handoff` with a fresh `MTG_LLM_HANDOFF_DIR`. Preserve existing
deck artifacts, then build and prove the exact candidate:

```sh
npx tsx packages/data/tools/build-printed-constructed.ts --format lrw --artifacts out/constructed-variety/lrw/artifacts --candidate --out out/constructed-variety/lrw/candidate.json
MTG_TEST_WORKERS=1 npx tsx packages/slice/tools/test-load/with-forge-lock.ts --label lrw-four-matchups -- npx tsx packages/ui/tools/verify-printed-constructed.ts --format lrw --candidate out/constructed-variety/lrw/candidate.json --out out/constructed-variety/lrw/forge-receipt.json
npx tsx packages/data/tools/build-printed-constructed.ts --format lrw --artifacts out/constructed-variety/lrw/artifacts --receipt out/constructed-variety/lrw/forge-receipt.json --out packages/data/data/lrw/lrw-constructed-format-v1.json
```

The original #371 pilot and its cost-refusal repair are historical. The repair
dropped Merfolk because the excluded recurring token maker and tap-to-mill
payoff defined that deck; #411 authorizes the new plan. Four other
previously excluded archetypes remain outside this roster. Historical
receipts are retained in `out/constructed-rebuild-371-batch4/` and
`out/constructed-cost-refused-371/` in the main checkout on ds-5090.
