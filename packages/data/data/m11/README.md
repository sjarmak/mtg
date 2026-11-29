# Magic 2011 printed format

## Calibrated 24-land constructed rebuild (#371)

The staged Red-Green Ramp deck was re-picked through the handoff provider with
`openai/gpt-6.1-sol`. Its 60 cards include 24 lands; it passes G 15/15 and
R 13/13 conditional source floors and completed its Forge game, with the receipt
bound to the exact candidate checksum.

The list retains Llanowar Elves, Cultivate and both Titans while delaying red
to Prodigal Pyromancer. No staged deck was dropped; the four already-unstaged
archetypes were outside this rebuild. Requests, answers, the candidate and the
receipt are retained under `out/constructed-rebuild-371-batch2/` on ds-5090.
No admission, bridge or adapter changed. The
[castability model](../../../../docs/research/decklab-castability.md) checks each
color separately and gives no credit for ramp or land-search spells.

## Product and identity

This standalone Magic 2011 format was built from the complete pinned MTGJSON
and Scryfall sources. The exact catalog contains all 249 official positions and
resolves to 234 distinct Forge scripts. Draft uses three `m11-draft` packs;
sealed uses six. Basic lands are removed from opened packs.

The source pin is `data/cache/m11-20260927-mtg-5s3inm6-source-pin/`. It pins
MTGJSON 5.3.0+20260927 and the matching 249-printing Scryfall snapshot. The
catalog hash is `ea0c6153...`, the Limited format hash is `81a3157c...`, and
`build-evidence.json` binds the complete hashes to the source manifest and
Forge 2.0.14 archive.

## Limited archetypes

The recorded lanes are White-Blue Flyers, Blue-Black Control, Black-Red
Sacrifice, Red-Green Ramp, and Green-White Creatures. The plans are grounded in
Craig Wescoe's contemporary two-part M11 analysis: [part one](https://articles.starcitygames.com/articles/the-wescoe-connection-comprehensive-m11-limited-archetype-analysis-part-1-of-2/)
and [part two](https://articles.starcitygames.com/articles/the-wescoe-connection-comprehensive-m11-limited-archetype-analysis-part-2-of-2/).
`archetypes-v1.json` names an exact catalog signpost for every lane.

## Play admission and constructed decks

`play-admission-v2/` admits all 249 physical printings and all 234 scripts with
no residual. The reusable scenario contracts and all four match probes passed
against real Forge. Six token printings are bound and have art.

`m11-constructed-format-v1.json` ships the legal 60-card Red-Green Ramp deck
rebuilt with the constructed power floor. Every card is in the catalog and the
installed admission, and its full-game Forge pilot completed. White-Blue
Flyers, Blue-Black Control, Black-Red Sacrifice and Green-White Creatures remain
unshipped because exact-plan rebuilds failed structural deck or mana checks
before the Forge sweep.
