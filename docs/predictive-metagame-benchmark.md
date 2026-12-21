# Predictive Card-Power Calibration & Blind Historical Metagame Discovery (Phase 1)

Tracking issue: [#764](https://github.com/sjarmak/mtg-lab/issues/764)

## 1. Loop A — Limited Card-Power & Rationale Calibration (Train vs Holdout)

- **Train sets (community Limited ratings)**: AKH-HOU, KLD-AER, XLN
- **Holdout sets (strictly excluded from weight fitting)**: KTK-17Lands, KTK-Community, DOM
- **Ridge regularization (`lambda`)**: 12

### Fitted Hybrid Model Weights (Train Split Only)

| Feature             |  Weight |
| ------------------- | ------: |
| `calibratedRatingZ` | +0.2938 |
| `staticScoreZ`      | +0.1366 |
| `simGihZ`           | +0.0280 |
| `simIwdZ`           | -0.0232 |
| `evasionZ`          | +0.0549 |
| `cardAdvantageZ`    | +0.0319 |
| `removalFlag`       | +0.1271 |
| `manaValueZ`        | +0.2157 |

### Per-Set Correlation & Top/Bottom-K Recall

| Set           | Split   | Ground Truth | Matched Cards |   Sim Games | Predictor          | Spearman rho | Top-20 Bomb Recall | Bottom-20 Unplayable Recall |
| ------------- | ------- | ------------ | ------------: | ----------: | ------------------ | -----------: | -----------------: | --------------------------: |
| AKH-HOU       | train   | community    |           403 |         104 | `staticEvaluator`  |        0.346 |              20.0% |                        5.0% |
| AKH-HOU       | train   | community    |           403 |         104 | `calibratedRating` |        0.424 |              50.0% |                        0.0% |
| AKH-HOU       | train   | community    |           403 |         104 | `simOnly`          |        0.027 |               5.0% |                        5.0% |
| AKH-HOU       | train   | community    |           403 |         104 | `hybridCalibrated` |        0.481 |              45.0% |                       15.0% |
| KLD-AER       | train   | community    |           419 |         104 | `staticEvaluator`  |        0.247 |              10.0% |                        0.0% |
| KLD-AER       | train   | community    |           419 |         104 | `calibratedRating` |        0.426 |              35.0% |                        5.0% |
| KLD-AER       | train   | community    |           419 |         104 | `simOnly`          |        0.041 |              10.0% |                        5.0% |
| KLD-AER       | train   | community    |           419 |         104 | `hybridCalibrated` |        0.433 |              40.0% |                       10.0% |
| XLN           | train   | community    |           251 |         104 | `staticEvaluator`  |        0.258 |              20.0% |                       15.0% |
| XLN           | train   | community    |           251 |         104 | `calibratedRating` |        0.500 |              25.0% |                       30.0% |
| XLN           | train   | community    |           251 |         104 | `simOnly`          |        0.014 |              20.0% |                        5.0% |
| XLN           | train   | community    |           251 |         104 | `hybridCalibrated` |        0.532 |              30.0% |                       30.0% |
| KTK-17Lands   | holdout | 17lands      |           223 | 86 (18 err) | `staticEvaluator`  |        0.437 |              45.0% |                        5.0% |
| KTK-17Lands   | holdout | 17lands      |           223 | 86 (18 err) | `calibratedRating` |        0.495 |              50.0% |                       40.0% |
| KTK-17Lands   | holdout | 17lands      |           223 | 86 (18 err) | `simOnly`          |        0.120 |               0.0% |                       10.0% |
| KTK-17Lands   | holdout | 17lands      |           223 | 86 (18 err) | `hybridCalibrated` |        0.482 |              50.0% |                       40.0% |
| KTK-Community | holdout | community    |           228 | 86 (18 err) | `staticEvaluator`  |        0.436 |              45.0% |                       15.0% |
| KTK-Community | holdout | community    |           228 | 86 (18 err) | `calibratedRating` |        0.479 |              35.0% |                       35.0% |
| KTK-Community | holdout | community    |           228 | 86 (18 err) | `simOnly`          |        0.094 |               0.0% |                       20.0% |
| KTK-Community | holdout | community    |           228 | 86 (18 err) | `hybridCalibrated` |        0.493 |              40.0% |                       45.0% |
| DOM           | holdout | community    |           237 |         104 | `staticEvaluator`  |        0.224 |              40.0% |                       10.0% |
| DOM           | holdout | community    |           237 |         104 | `calibratedRating` |        0.427 |              40.0% |                       15.0% |
| DOM           | holdout | community    |           237 |         104 | `simOnly`          |        0.033 |               5.0% |                       10.0% |
| DOM           | holdout | community    |           237 |         104 | `hybridCalibrated` |        0.474 |              45.0% |                       25.0% |

### Top Evaluator-vs-17Lands Disagreements (`KTK` Holdout)

| Card                  | Direction            | Truth Rank | Eval Rank | Sim Rank | 17Lands GIH WR | Eval Rating | Sim GIH WR | Diagnosis                                                                                                                                                               |
| --------------------- | -------------------- | ---------: | --------: | -------: | -------------: | ----------: | ---------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scaldkin              | evaluator-overrated  |       #195 |        #4 |      n/a |          49.8% |        4.54 |        n/a | clunky high-MV removal receives flat removal premium despite tempo loss                                                                                                 |
| Kheru Lich Lord       | evaluator-overrated  |       #207 |       #26 |      n/a |          47.6% |        3.44 |        n/a | high mana value (6) punished harder in real 17lands games than static top-end discount; multi-color or heavy-pip casting constraint unmodeled by context-free evaluator |
| Kin-Tree Invocation   | evaluator-underrated |        #36 |      #204 |      #41 |          57.7% |        1.59 |      50.0% | card-advantage or selection upside (token-generation) underpriced relative to raw body                                                                                  |
| Singing Bell Strike   | evaluator-overrated  |       #197 |       #29 |      #74 |          49.7% |        3.40 |      57.1% | evaluator rank #29 overstates standalone floor vs 17lands rank #197; sim GIH 53.3% (rank #74, n=7)                                                                      |
| Utter End             | evaluator-underrated |        #38 |      #189 |     #221 |          57.7% |        1.82 |       0.0% | format context & synergy elevate card (17lands 0.577) far above static rank #189 vs truth #38                                                                           |
| Venerable Lammasu     | evaluator-overrated  |       #194 |       #44 |      #31 |          49.8% |        3.25 |      66.7% | high mana value (7) punished harder in real 17lands games than static top-end discount; sim GIH 54.5% (rank #31, n=3)                                                   |
| Bloodsoaked Champion  | evaluator-underrated |        #41 |      #183 |      n/a |          57.6% |        1.90 |        n/a | cheap curve glue / early board presence outperforms static stat-surplus penalty                                                                                         |
| Ghostfire Blade       | evaluator-underrated |        #32 |      #174 |      n/a |          58.2% |        1.94 |        n/a | format context & synergy elevate card (17lands 0.582) far above static rank #174 vs truth #32                                                                           |
| Feat of Resistance    | evaluator-underrated |        #35 |      #172 |       #1 |          57.8% |        1.95 |     100.0% | format context & synergy elevate card (17lands 0.578) far above static rank #172 vs truth #35                                                                           |
| Dragon-Style Twins    | evaluator-overrated  |       #153 |       #19 |      #16 |          52.5% |        3.49 |     100.0% | high mana value (5) punished harder in real 17lands games than static top-end discount                                                                                  |
| Duneblast             | evaluator-underrated |        #15 |      #146 |      n/a |          59.8% |        2.08 |        n/a | format context & synergy elevate card (17lands 0.598) far above static rank #146 vs truth #15                                                                           |
| Riverwheel Aerialists | evaluator-overrated  |       #166 |       #35 |      #69 |          52.0% |        3.35 |     100.0% | high mana value (6) punished harder in real 17lands games than static top-end discount                                                                                  |

### Sample Structured Card Rationales (`KTK` Holdout)

- **Scaldkin**: Scaldkin (curve-core, rating 4.54/5, raw -0.66) | 2/2 for MV 4 (stat surplus -4.00) | flying (keyword value +1.50) | answers threats (premium +0.75) | no simulated GIH samples
- **Kheru Lich Lord**: Kheru Lich Lord (top-end, rating 3.44/5, raw 0.57) | 4/4 for MV 6 (stat surplus -4.00) | repeatable-trigger:beginningOfYourUpkeep (CA score +0.40) | no simulated GIH samples
- **Kin-Tree Invocation**: Kin-Tree Invocation (interaction-or-utility, rating 1.59/5, raw -0.30) | noncreature (MV 2) | token-generation (CA score +1.00) | sim GIH WR 50.0% (+0.0pp vs baseline, n=2, IWD +50.0pp)
- **Singing Bell Strike**: Singing Bell Strike (interaction-or-utility, rating 3.40/5, raw 3.60) | noncreature (MV 2) | answers threats (premium +1.50) | sim GIH WR 57.1% (+7.1pp vs baseline, n=7, IWD +7.1pp)
- **Utter End**: Utter End (interaction-or-utility, rating 1.82/5, raw -0.65) | noncreature (MV 4) | sim GIH WR 0.0% (-50.0pp vs baseline, n=1, IWD -100.0pp)

### Top Evaluator-vs-Community Disagreements (`DOM` Holdout)

| Card              | Direction            | Truth Rank | Eval Rank | Sim Rank | Community Rating | Eval Rating | Sim GIH WR | Diagnosis                                                                                                                                                                                                 |
| ----------------- | -------------------- | ---------: | --------: | -------: | ---------------: | ----------: | ---------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Icy Manipulator   | evaluator-underrated |        #17 |      #236 |      n/a |             3.80 |        1.11 |        n/a | format context & synergy elevate card (community 3.800) far above static rank #236 vs truth #17                                                                                                           |
| Weatherlight      | evaluator-underrated |        #15 |      #221 |      n/a |             3.90 |        1.34 |        n/a | format context & synergy elevate card (community 3.900) far above static rank #221 vs truth #15                                                                                                           |
| Orcish Vandal     | evaluator-overrated  |       #230 |       #27 |      n/a |             1.60 |        3.88 |        n/a | evaluator rank #27 overstates standalone floor vs community rank #230                                                                                                                                     |
| Song of Freyalise | evaluator-underrated |        #27 |      #229 |      n/a |             3.40 |        1.11 |        n/a | format context & synergy elevate card (community 3.400) far above static rank #229 vs truth #27                                                                                                           |
| Rat Colony        | evaluator-overrated  |       #223 |       #39 |      #26 |             1.70 |        3.46 |      80.0% | evaluator rank #39 overstates standalone floor vs community rank #223; sim GIH 64.7% (rank #26, n=5)                                                                                                      |
| Helm of the Host  | evaluator-underrated |        #24 |      #200 |      n/a |             3.40 |        1.81 |        n/a | format context & synergy elevate card (community 3.400) far above static rank #200 vs truth #24                                                                                                           |
| Jaya Ballard      | evaluator-overrated  |       #177 |        #1 |     #186 |             2.00 |        4.76 |      44.4% | high mana value (5) punished harder in real community games than static top-end discount; multi-color or heavy-pip casting constraint unmodeled by context-free evaluator; sim GIH 49.5% (rank #186, n=9) |
| Serra Disciple    | evaluator-overrated  |       #203 |       #28 |     #230 |             1.90 |        3.88 |       0.0% | evaluator rank #28 overstates standalone floor vs community rank #203                                                                                                                                     |

## 2. Loop B — Blind Historical Metagame Discovery (`ZEN–NPH` 2011 Standard)

- **Blind compiled AST pool size**: 1353 unique cards across `ZEN, WWK, ROE, M11, SOM, MBS, NPH` (compiled counts by catalog: ZEN=234, WWK=134, ROE=233, M11=234, SOM=234, MBS=150, NPH=170)
- **Leakage guarantee**: Zero historical decklists, archetype labels, or tournament win rates passed to `discoverBlindMetagame`.

### AST-Discovered Mechanical Synergy Packages (Blind)

| Package                                      | Colors | Score | Enablers (Sample)                                     | Payoffs (Sample)                                                  | AST Signals                                                                                 |
| -------------------------------------------- | ------ | ----: | ----------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Cantrip, Countermagic & Planeswalker Control | WU     | 34.65 | Kor Spiritdancer, Spell Contortion, Shared Discovery  | Sarkhan the Mad, Ajani Goldmane, Chandra Ablaze                   | scry+drawCards; counterSpell; planeswalker loyalty engine                                   |
| Tribal Synergy (Ally)                        | BR     | 30.60 | Agadeem Occultist, Akoum Battlesinger, Bala Ged Thief | Agadeem Occultist, Akoum Battlesinger, Bala Ged Thief             | creature subtype Ally (30 members); 29 AST subtype payoffs                                  |
| Equipment Tutor & Armament Engine            | W      | 27.00 | Quest for the Holy Relic, Stoneforge Mystic           | Argentum Armor, Batterskull, Nim Deathmantle                      | searchLibrary(subtypes:Equipment); putCardFromHandOntoBattlefield(Equipment); attach        |
| Low-Curve Aggro & Burn Reach                 | WR     | 26.80 | Armament Master, Myr Superion, Kor Skyfisher          | Corrosive Gale, Burn the Impure, Slagstorm                        | MV<=2 haste/power>=2 creatures; MV<=3 dealDamage spells                                     |
| Landfall & Land-Tutor Ramp Engine            | URG    | 20.50 | Primeval Titan, Growth Spasm, Arid Mesa               | Avenger of Zendikar, Valakut, the Molten Pinnacle, Roil Elemental | searchLibrary(cardTypes:land); playAdditionalLand; triggered(landEnters)                    |
| Self-Tutor Card Advantage & Evasive Carriers | WU     | 14.20 | Gigantiform, Squadron Hawk                            | Dormant Gomazoa, Kor Skyfisher, Glint Hawk                        | searchLibrary(filter.names includes self); low-MV flying bodies                             |
| ETB Untap + Tap-Copy Haste Combo             | UR     |  9.00 | Splinter Twin                                         | Conquering Manticore, Deceiver Exarch                             | grantActivatedAbility(tapSelf -> createTokenCopyOfSelf+haste); selfEnters -> untapPermanent |

### Evolutionary Self-Play Tournament Progress

| Generation | Decks Evaluated | Sim Games | Leading Blind Archetype            | Self-Play Win Rate |
| ---------: | --------------: | --------: | ---------------------------------- | -----------------: |
|          0 |               8 |        56 | Blind W (equipment-engine)         |              85.7% |
|          1 |               8 |        56 | Blind UR (untap-copy-combo) [g1.1] |              78.6% |
|          2 |               8 |        56 | Blind W (equipment-engine) [g2.1]  |              64.3% |

### Frozen Top Blindly-Discovered Decks

| Rank | Label                              | Colors | Self-Play Record | Win Rate | Top Non-Land Cards                                                                                                       |
| ---: | ---------------------------------- | ------ | ---------------- | -------: | ------------------------------------------------------------------------------------------------------------------------ |
|    1 | Blind W (equipment-engine) [g2.1]  | W      | 9-5-0            |    64.3% | 4x Armament Master, 4x Kor Spiritdancer, 4x Myr Superion, 4x Stoneforge Mystic, 4x Tempered Steel, 4x Time of Heroes     |
|    2 | Blind W (equipment-engine)         | W      | 8-6-0            |    57.1% | 4x Armament Master, 4x Kor Spiritdancer, 4x Myr Superion, 4x Serra Ascendant, 4x Stoneforge Mystic, 4x Tempered Steel    |
|    3 | Blind WR (aggro-burn-reach) [g2.3] | WR     | 7-6-1            |    53.8% | 4x Armament Master, 4x Dragonmaster Outcast, 4x Kor Skyfisher, 4x Kor Spiritdancer, 4x Myr Superion, 4x Tempered Steel   |
|    4 | Blind URG (landfall-ramp) [g1.2]   | URG    | 7-7-0            |    50.0% | 4x Back to Nature, 4x Beastmaster Ascension, 4x Dragonmaster Outcast, 4x Joraga Warcaller, 4x Myr Superion, 4x Scute Mob |
|    5 | Blind UR (untap-copy-combo) [g2.0] | UR     | 7-7-0            |    50.0% | 4x Burn the Impure, 4x Dormant Gomazoa, 4x Dragonmaster Outcast, 4x Goblin Gaveleer, 4x Ice Cage, 4x Myr Superion        |
|    6 | Blind WR (aggro-burn-reach)        | WR     | 6-7-1            |    46.2% | 4x Armament Master, 4x Burn the Impure, 4x Dragonmaster Outcast, 4x Kor Skyfisher, 4x Kor Spiritdancer, 4x Myr Superion  |

### Post-Hoc Comparison Against Documented 2011 Pro Tour / GP Top 8 Field

- **AST Package Rediscovery Recall**: 100.0%
- **Frozen Deck Package Recall**: 100.0% _(prior unbalanced run; 50.0% under balanced play/draw pairing)_
- **Overall Head-to-Head Blind vs Historical Top 8 Win Rate (`@mtg/sim`)**: 83.1% **[UNBALANCED: Seat-0 Play Bias]**

> [!WARNING]
> **[UNBALANCED: Seat-0 Play Bias]** The `83.1%` win rate and the tables immediately above/below were originally generated before the play/draw pairing fix in `packages/metrics/src/blind-metagame-discovery.ts`. Both `discoverBlindMetagame` and `compareAgainstHistoricalDecks` previously invoked `runMatchSerial` with `games: 1` and `alternatePlayFirst: g % 2 === 1`. Because `games: 1` always runs at `gameIndex = 0`, `startingPlayerFor(0, ...)` always returned `0`, placing Seat 0 (`a.deck` in round-robin and `blind.deck` in head-to-head) on the play in 100% of games. Those prior figures must **not** be cited as bot-strength evidence.

#### Balanced Play/Draw Re-Verification (`fix/blind-discovery-fairness`)

- **Base Commit SHA**: `08aa82cd52d5f241cab30ca92027f4524150a47c` (with paired-seed `games: 2, alternatePlayFirst: true` fix)
- **Seeds**: `phase1-loop-b-zen-nph-v1` (evolutionary discovery), `phase1-post-hoc-v1` (head-to-head comparison)
- **Evolutionary Self-Play Totals**: `168` games attempted (`162` decided, `2` draws, `4` turn-caps, `0` timeouts, `0` crashes, `0` unsupported)
- **Frozen Top-3 Blind Deck IDs (Balanced)**: `blind-equipment-engine-g1v3` (`8-6-0`, `57.1%`), `blind-equipment-engine-g1v3-g2v3` (`8-6-0`, `57.1%`), `blind-spell-control-engine` (`8-6-0`, `57.1%`)
- **Historical Opponent Deck IDs**: `pt-paris-2011-209238` (Mystic Caw Go), `pt-paris-2011-209239` (Boros Landfall), `pt-paris-2011-209237` (Fauna Quest), `pt-paris-2011-209240` (Tezzeret Control), `gp-dallas-2011-211343` (Caw-Blade), `gp-dallas-2011-211344` (RUG Control)
- **Balanced Post-Hoc Results**: AST Package Recall `100.0%`, Frozen Package Recall `50.0%`, Head-to-Head Blind vs Historical Win Rate `83.1%` (`59-12` over `71` decided games across `72` attempted games: `0` draws, `1` turn-cap, `0` timeouts, `0` crashes, `0` unsupported; every seed pair verified Seat 0 on the play in game 0 and Seat 1 on the play in game 1). This reflects 1-ply greedy bot matchup dynamics on these fixed decks rather than general bot strength.

| Historical Package                       | In Historical Field | Rediscovered by AST | In Frozen Blind Decks | Historical Examples                              | Blind Examples                                              |
| ---------------------------------------- | :-----------------: | :-----------------: | :-------------------: | ------------------------------------------------ | ----------------------------------------------------------- |
| Equipment Tutor + Equipment              |         yes         |         yes         |          yes          | Adventuring Gear, Argentum Armor, Batterskull    | Quest for the Holy Relic, Stoneforge Mystic, Argentum Armor |
| ETB Untap + Copy-Self Combo              |         yes         |         yes         |          yes          | Deceiver Exarch, Splinter Twin                   | Splinter Twin, Conquering Manticore, Deceiver Exarch        |
| Landfall + Land Ramp                     |         yes         |         yes         |          yes          | Adventuring Gear, Arid Mesa, Avenger of Zendikar | Primeval Titan, Growth Spasm, Arid Mesa                     |
| Artifact / Metalcraft Engine             |         no          |         no          |          no           | Tezzeret, Agent of Bolas                         |                                                             |
| Cantrip + Counter + Planeswalker Control |         yes         |         yes         |          yes          | Chandra Nalaar, Deprive, Elspeth Tirel           | Sarkhan the Mad, Ajani Goldmane, Chandra Ablaze             |
| Low-Curve Aggro + Burn                   |         yes         |         yes         |          yes          | Bloodghast, Burst Lightning, Ember Hauler        | Armament Master, Myr Superion, Kor Skyfisher                |
| Self-Tutor Card Advantage                |         yes         |         yes         |          yes          | Squadron Hawk                                    | Gigantiform, Squadron Hawk, Dormant Gomazoa                 |

### Closest Historical Deck Overlaps & Head-to-Head `@mtg/sim` Results

| Blind Deck                         | Closest Historical Archetype | Non-Basic Jaccard | Shared Core Cards                     |
| ---------------------------------- | ---------------------------- | ----------------: | ------------------------------------- |
| Blind W (equipment-engine) [g2.1]  | Mystic Caw Go                |             0.074 | Journey to Nowhere, Stoneforge Mystic |
| Blind W (equipment-engine)         | Fauna Quest                  |             0.040 | Stoneforge Mystic                     |
| Blind WR (aggro-burn-reach) [g2.3] | Fauna Quest                  |             0.038 | Kor Skyfisher                         |
| Blind URG (landfall-ramp) [g1.2]   | Big Red                      |             0.040 | Chandra Nalaar                        |
| Blind UR (untap-copy-combo) [g2.0] | Mystic Caw Go                |             0.000 |                                       |
| Blind WR (aggro-burn-reach)        | Fauna Quest                  |             0.040 | Kor Skyfisher                         |

| Blind Deck                         | Historical Opponent | Games | Record (W-L-D) | Blind Win Rate | Avg Turns |
| ---------------------------------- | ------------------- | ----: | -------------- | -------------: | --------: |
| Blind W (equipment-engine) [g2.1]  | Mystic Caw Go       |     4 | 3-0-1          |         100.0% |      18.8 |
| Blind W (equipment-engine) [g2.1]  | Boros Landfall      |     4 | 1-3-0          |          25.0% |      12.8 |
| Blind W (equipment-engine) [g2.1]  | Fauna Quest         |     4 | 2-2-0          |          50.0% |      14.5 |
| Blind W (equipment-engine) [g2.1]  | Tezzeret Control    |     4 | 4-0-0          |         100.0% |      15.5 |
| Blind W (equipment-engine) [g2.1]  | Caw-Blade           |     4 | 3-1-0          |          75.0% |      15.8 |
| Blind W (equipment-engine) [g2.1]  | RUG Control         |     4 | 2-2-0          |          50.0% |      16.0 |
| Blind W (equipment-engine)         | Mystic Caw Go       |     4 | 4-0-0          |         100.0% |      18.5 |
| Blind W (equipment-engine)         | Boros Landfall      |     4 | 3-1-0          |          75.0% |      12.3 |
| Blind W (equipment-engine)         | Fauna Quest         |     4 | 3-1-0          |          75.0% |      12.3 |
| Blind W (equipment-engine)         | Tezzeret Control    |     4 | 4-0-0          |         100.0% |      14.0 |
| Blind W (equipment-engine)         | Caw-Blade           |     4 | 4-0-0          |         100.0% |      14.5 |
| Blind W (equipment-engine)         | RUG Control         |     4 | 4-0-0          |         100.0% |      13.0 |
| Blind WR (aggro-burn-reach) [g2.3] | Mystic Caw Go       |     4 | 3-1-0          |          75.0% |      14.3 |
| Blind WR (aggro-burn-reach) [g2.3] | Boros Landfall      |     4 | 4-0-0          |         100.0% |      11.5 |
| Blind WR (aggro-burn-reach) [g2.3] | Fauna Quest         |     4 | 3-1-0          |          75.0% |      12.8 |
| Blind WR (aggro-burn-reach) [g2.3] | Tezzeret Control    |     4 | 4-0-0          |         100.0% |      11.0 |
| Blind WR (aggro-burn-reach) [g2.3] | Caw-Blade           |     4 | 4-0-0          |         100.0% |      12.5 |
| Blind WR (aggro-burn-reach) [g2.3] | RUG Control         |     4 | 4-0-0          |         100.0% |      12.0 |

### Concrete Bot & Deckbuilder Weaknesses Exposed

- **[HIGH] `combo-execution-and-tutor-lines`**: Greedy 1-ply bot cannot recognize or sequence two-card infinite untap/copy-self combo lines or hold flash threats for end-of-turn setup. (AST discovery flagged Splinter Twin, Conquering Manticore, Deceiver Exarch, yet self-play fitness does not reward the combo unless the bot sequences Aura -> target untapper -> tap-copy loop.)
- **[HIGH] `mana-base-fetch-and-manland-blindness`**: Constructed deckbuilder relies heavily on basics and simple dual fixing, missing fetchland deck-thinning, shuffle-with-scry/top-deck manipulation, and creature-land finishers. (Best blind-vs-historical card Jaccard is 0.074; historical lists pack fetchlands + manlands absent from basic mana apportionment.)
- **[MEDIUM] `tutor-and-toolbox-valuation`**: Static evaluator scores library tutors (e.g. Equipment tutors) on isolated effect weights rather than scaling by the power of the best tutorable 1-of toolbox target in the deck. (Historical decks run 1-of silver-bullet targets alongside 4-of tutors; static evaluation treats a 1-of target and a 4-of tutor independently.)
- **[MEDIUM] `reactive-tempo-vs-aggro-bias`**: Greedy self-play favors proactive curve threats and burn over reactive countermagic and planeswalker control. (Previously reported blind-vs-historical head-to-head win rate across 18 matchups: 83.1% **[UNBALANCED: Seat-0 Play Bias]**; balanced paired re-run with `blind-equipment-engine-g1v3`, `blind-equipment-engine-g1v3-g2v3`, and `blind-spell-control-engine`: 83.1% over 71 decided games + 1 turn-cap.)
