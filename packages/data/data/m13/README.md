# Magic 2013 printed format

## Calibrated 24-land constructed rebuild (#371)

Four of the five previously staged decks ship after the handoff rebuild with
`openai/gpt-6.1-sol`. Each has 60 cards, 24 lands, passing conditional color
floors, and a completed Forge game bound to the final four-deck candidate checksum.

| Deck | Sources / calibrated floor |
| --- | --- |
| White-Blue Flyers | W 14/14; U 14/13 |
| White-Black Exalted | W 13/13; B 15/15 |
| Red-Green Aggro | R 13/13; G 15/15 |
| Red-White Tokens | W 14/13; R 14/13 |

Blue-Black Control passed its source floors (U 14/13; B 18/18) but failed its
Forge game at decision 197 with `choose-pile: no reviewed action role identifies
a legal move`. It is dropped; all four remaining decks completed a new proof
against the reduced candidate, so no receipt for the five-deck hash is reused.
Requests, answers, initial and final candidates and receipts are retained under
`out/constructed-rebuild-371-batch2/` on ds-5090. No admission, bridge or adapter
changed. The [castability model](../../../../docs/research/decklab-castability.md)
checks each color separately and does not model tapped-land timing.

## Product and identity

This standalone Magic 2013 format was built from the complete pinned MTGJSON
and Scryfall sources. The exact catalog contains all 249 official positions and
resolves to 234 distinct Forge scripts. Draft uses three `m13-draft` packs;
sealed uses six. Basic lands are removed from opened packs.

The source pin is `data/cache/m13-20260927-mtg-5s3inm6-source-pin/`. It pins
MTGJSON 5.3.0+20260927 and the matching 249-printing Scryfall snapshot. The
catalog hash is `8c1e9e7c...`, the Limited format hash is `ebf34c05...`, and
`build-evidence.json` binds the complete hashes to the source manifest and
Forge 2.0.14 archive.

## Limited archetypes

The recorded lanes are White-Blue Flyers, White-Black Exalted, Blue-Black
Control, Red-Green Aggro, and Red-White Tokens. Their plans follow the
contemporary [Face to Face Games M13 Limited overview](https://magic.facetofacegames.com/limited-experience-m13/)
and the [MTG Salvation sealed discussion](https://www.mtgsalvation.com/forums/the-game/limited-sealed-draft/limited-archives/131423-m13-sealed-tips).
`archetypes-v1.json` names an exact catalog signpost for every lane.

## Play admission and constructed decks

`play-admission-v2/` admits all 249 physical printings and all 234 scripts with
no residual. The reusable scenario contracts and all four match probes passed
against real Forge. Ten token printings are bound and have art. Liliana of the
Dark Realms' emblem is not a token creature and is intentionally absent from
the token-printing document.

`m13-constructed-format-v1.json` contains the White-Blue Flyers, White-Black
Exalted, Red-Green Aggro and Red-White Tokens decks from the calibrated rebuild
above. The earlier five-deck pilot included Blue-Black Control; its rebuilt
list failed the new Forge proof and is not shipped.
