# Color-source floors are conditional on enough land drops

At 24 lands, all ten ISD constructed candidates failed decklab's previous
castability checks. Their warnings claimed that meeting the color floors
required 27–38 lands. That was not a justified land-count recommendation.
This review for mtg-lab#371 changes the calculation, without rebuilding or
restaging any deck.

## The old calculation mixed land quantity with color availability

The old floor solved an unconditional hypergeometric probability of finding
a color among the first `6 + turn` cards. It required 90% for the color's
earliest single-pip requirement and 80% for its heaviest fixed-pip requirement.
A missed land drop therefore counted against the color ratio. The lower heavy
band was an ad hoc compensation, not the published colored-source model.
Summing those floors, less overlapping nonbasic sources, then called the
result a required land count even though adding lands changes the question.

The new calculation measures
`P(at least N colored sources | at least M lands drawn by turn M)`, on the
play with seven starting cards and no mulligans. It uses the actual land count
and deck size, weighting each possible number of drawn lands by its exact
hypergeometric probability and testing the colored subset of those lands.
Impossible conditioning reports zero availability, never a vacuous success.
Both checks target `min(96%, (89 + M)%)`: 90% on turn one, 91% on turn two,
92% on turn three, through 96% on turn seven and later.

This follows Frank Karsten's definition in
[How Many Sources Do You Need to Consistently Cast Your Spells? A 2022 Update](https://www.tcgplayer.com/content/article/How-Many-Sources-Do-You-Need-to-Consistently-Cast-Your-Spells-A-2022-Update/dc23a7d2-0a16-4c0b-ad36-586fcca03ad8).
His reference land counts are 17/40 and 25/60. Twelve regression cases match
his published floors for single- and double-pip costs on turns two through
four at those counts: respectively 9/8/7 and 14/12/11 sources in 40 cards,
13/12/10 and 21/18/16 in 60 cards.

This remains a simpler model than Karsten's simulation, which includes London
mulligans. In particular, the no-mulligan turn-one floor at 24/60 is 15 sources;
his 25/60 turn-one recommendation is 14. The calculation also retains the
existing limitations: per-color checks rather than joint gold-card casting,
no land-entry timing, no mana creatures, ramp, card selection, alternative
costs or spell-in-hand conditioning. A pass is a color-source diagnostic,
not a measured game win rate or an overall on-curve cast rate.

The real [Spectral Legions intro pack](https://mtg.wtf/deck/isd/spectral-legions)
has 14 Plains and 10 Islands in 60 cards. That supports 24 as a normal land
count, but does not imply that every color-intensive spell in an intro pack
meets a tournament consistency target. Double-pip early spells can legitimately
require more fixing or lighter colored costs at 24 lands.

## One unchanged ISD land split passes, and nine retain specific deficits

The following CPU-only measurement uses the exact existing spells and land
splits, the canonical printed-pool conversion (including transform front-face
costs), and the corrected source calculation. Nine decks come from the staged
`isd-constructed-format-v1.json`; Green-White is the retained 24-land candidate
from the preceding ISD build, excluded from staging by its Forge failure.
`sources / floor` is the current supply and new required supply; arrows show
the old floor to the new floor. Percentages are conditional color availability,
rounded here to one decimal; the UI rounds down.

| Deck | Old → new floors | Exact 24-land result |
| --- | --- | --- |
| White-Blue Spirits | W 18→18; U 15→13 | Fail: W 16/18, 87.8% vs 92% (Fiend Hunter); U 6/13, 63.1% vs 91% (Mindshrieker) |
| Blue-Black Zombies | U 18→18; B 18→18 | Fail: U 8/18, 41.6% vs 92% (Stitched Drake); B 16/18, 87.8% vs 92% (1BB three-drop) |
| Black-Red Vampires | B 20→21; R 18→18 | Fail: B 13/21, 61.3% vs 91% (Victim of Night); R 11/18, 62.7% vs 92% (Crossway Vampire) |
| Red-Green Werewolves | R 18→18; G 16→15 | Fail: R 9/18, 49.0% vs 92% (Kruin Outlaw); G 13/15, 85.6% vs 90% (Prey Upon) |
| Green-White Humans | W 18→18; G 16→15 | Fail: W 13/18, 74.5% vs 92% (Fiend Hunter); G 9/15, 71.6% vs 90% (Avacyn's Pilgrim) |
| White-Black Reanimator | W 18→18; B 19→16 | Fail W: 10/18, 56.0% vs 92% (Fiend Hunter). B passes: 18/16, 98.9% vs 95% (Reaper from the Abyss) |
| Blue-Red Flashback | U 18→18; R 16→15 | Fail: U 15/18, 83.9% vs 92% (Dissipate); R 13/15, 85.6% vs 90% (Geistflame) |
| Black-Green Graveyard | B 16→15; G 15→13 | Fail B: 10/15, 75.8% vs 90% (Dead Weight). G passes: 18/13, 98.4% vs 91% (Mulch) |
| Red-White Aggro | W 20→21; R 18→18 | Fail: W 17/21, 80.1% vs 91% (Elite Inquisitor); R 11/18, 62.7% vs 92% (Kruin Outlaw) |
| Green-Blue Self-Mill | U 16→15; G 15→13 | Pass: U 15/15, 90.2% vs 90% (Silent Departure); G 13/13, 91.7% vs 91% (Mulch) |

Black-Green can satisfy both floors without adding a land: the allocator now
chooses 11 Swamp, 9 Forest and the existing 4 Woodland Cemetery, rather than
6 Swamp, 14 Forest and 4 Cemetery. This was evaluated in memory only. The
other eight failing combinations cannot fit their tested color floors into
the current fixing at 24 lands. Their warnings should guide spell selection
or fixing; the sum is now explicitly labeled as source slots at the chosen
count, with no instruction to raise the land count to that sum.

Historical artifacts keep their original numbers and 90%/80% explanation.
New artifacts and workbench variations carry
`castabilityModel: 'conditional-land-drops-v1'`; the retained serialized
`heavyCastabilityTarget` field is the 96% ceiling only for that model.

## A future rebuild must keep 24 lands and obtain fresh Forge receipts

This recipe is documentation only; no model answer, handoff request, rebuild,
restaging or Forge deck-proof campaign was executed for this calibration.
The constructed staging fix in `cc102d0f51` (#377) must be present. Use a fresh
output directory per run so an old candidate or receipt cannot be mistaken
for current evidence. For each format, take every archetype's `id`, `name`,
`colors` and `plan` from `packages/data/data/<format>/archetypes-v1.json`.
Run once per archetype, substituting those exact fields:

```sh
MTG_LLM_PROVIDER=handoff MTG_LLM_HANDOFF_DIR=out/<format>-handoff/<id> npx tsx packages/decklab/src/cli.ts --printed-format <format> --archetype '<name>' --colors <colors> --prompt '<plan>' --lands 24 --max-usd 20 --output out/<format>-constructed/<id>.json
```

The handoff provider from `8f8c7ecd7c` writes requests and waits for an external
answer; it does not make a paid provider call. While the builder waits, the
answering session uses these commands, preserving the request and response
files and stating the actual answering model:

```sh
npx tsx packages/llm/tools/handoff.ts pending --dir out/<format>-handoff/<id>
npx tsx packages/llm/tools/handoff.ts show --dir out/<format>-handoff/<id> --id <request-id>
npx tsx packages/llm/tools/handoff.ts answer --dir out/<format>-handoff/<id> --id <request-id> --model <actual-model> --file <answer.json>
```

The answer command checks the request's schema and refuses an overwrite;
repeat for any subsequent selection or repair request. The default wait is
one hour (`MTG_LLM_HANDOFF_TIMEOUT_MS` overrides it). Handoff cost is unknown,
so `--max-usd 20` is not a measurement or enforcement of the external
answerer's cost. Authorize that separate rebuild work before running it.

After all archetype artifacts for a format exist:

```sh
npx tsx packages/data/tools/build-printed-constructed.ts --format <format> --artifacts out/<format>-constructed --candidate --out out/<format>-constructed/candidate.json
MTG_TEST_WORKERS=1 npx tsx packages/ui/tools/verify-printed-constructed.ts --format <format> --candidate out/<format>-constructed/candidate.json --out out/<format>-constructed/forge-receipt.json
npx tsx packages/data/tools/build-printed-constructed.ts --format <format> --artifacts out/<format>-constructed --receipt out/<format>-constructed/forge-receipt.json --out packages/data/data/<format>/<format>-constructed-format-v1.json
```

The receipt must bind the exact candidate `contentSha256` and record a completed
Forge game for every deck shipped. The verifier uses the strongest registered
CPU policy, the next deck as opponent, a 5000-decision limit by default, and
closes its service. Failed or stalled games are exclusions to resolve, not
receipts to waive. Green-White's earlier `GameCopier` Wolf Token failure remains
unresolved. Close every Forge process after the run. Any admission, bridge or
adapter hash movement belongs to the #316 batch, never an incidental rebind
inside the deck rebuild.
