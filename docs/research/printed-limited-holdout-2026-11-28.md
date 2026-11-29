# AKH/HOU authored judgments do not establish a strength gain

All four frozen AKH/HOU holdouts retain their baseline. The authored evaluator's paired estimates are inconclusive, and failures exceed the preregistered 2% limit. This completes the bounded measurement requested in [#21](https://github.com/sjarmak/mtg-lab/issues/21); it does not establish generalized strength or justify changing the existing application policy.

## The comparisons use independent pools and pods

Effects below are authored minus baseline in downstream Forge game-score points. The intervals are the campaign's simultaneous two-sided 95% paired-normal intervals, computed over complete independent pools or pods. Individual games are repeated observations within those units.

| Stage | Baseline | Complete pairs / scheduled units | Effect | 95% interval | Excluded units |
| --- | --- | ---: | ---: | --- | ---: |
| Construction | Legacy | 46 / 50 | +0.0598 | -0.0058 to +0.1254 | 4 |
| Construction | Ranked | 24 / 50 | +0.0521 | -0.0827 to +0.1869 | 26 |
| Draft | Legacy | 65 / 88 | +0.0500 | -0.0511 to +0.1511 | 23 |
| Draft | Ranked | 72 / 88 | -0.0035 | -0.0838 to +0.0769 | 16 |

Each unit schedules two frozen opponents in both seats for each arm, or eight games per paired unit. The four campaigns scheduled 2,208 games in total. Each has its own seed namespace; comparisons across campaigns are not additional paired contrasts.

The plans froze a +0.10 smallest useful effect, 0.05 regression margin, maximum 0.02 failure rate, and fixed stopping counts of 50 pools or 88 pods. The paired-normal power calculation assumed standard deviation 0.25, alpha 0.05 and power 0.8, requiring 50 independent units; draft deliberately scheduled 88. Every comparison falls short of its complete-unit requirement after exclusions. Construction against ranked and draft against legacy also exceed the planned variance. The secondary Hoeffding intervals, retained in each `comparison.json`, are wider and include zero in every comparison.

These estimates condition on both arms completing all four games for a unit. A failure in either arm excludes the whole unit from strength estimation under the frozen comparison rule, while remaining in completion and cost counts. Deck-dependent failures can bias that successful-pair subset, especially the ranked construction comparison; none of these estimates supports promotion or equivalence.

## Construction and draft interventions stay separate

Construction holds sealed pools, gameplay policy, frozen opponents and seat schedule fixed while changing only the builder. `legacy` uses the score-ranked Limited builder, `ranked` uses Forge rankings with structural fallback for 54 unranked MP2 cards, and `authored` uses the existing AKH/HOU/MP2 judgments. Frozen opponents are ranked builds from two separate fixed pools.

Draft holds the initial pack-generation schedule, downstream builder, gameplay and opponents fixed, rotates the focal seat, and changes the draft policy for all eight seats. Both arms use the existing authored AKH/HOU construction policy after drafting. This measures an all-seats draft-policy change, including the resulting pack ecology; it does not isolate one new drafter among seven fixed-policy opponents and is not a full factorial interaction study.

All gameplay outcomes come from Forge 2.0.14 with `forge-observed-strongest-play@51` against Forge Default AI. The draft runtime's `kind: native` names the TypeScript draft executor, not native-kernel gameplay. No native gameplay-strength result is claimed. Admission was checked before the original campaigns began; that qualification did not prevent the whole-match failures below.

The harness now explicitly selects each construction reading. Previously `suggestPrintedDeck` preferred authored judgments for covered AKH/HOU pools even when rankings were supplied, so using the existing campaign there could compare authored construction against itself. The two new AKH/HOU regression cases exercise the campaign and require different deck outputs under legacy/authored and ranked/authored. The application's normal deck-selection behavior remains unchanged.

## Reliability prevents a promotion claim

The completion figures here count arm-trials, each requiring four completed games. An unsupported choice or engine failure ends that arm-trial early; unstarted games are not silently counted as completed or as played losses.

| Stage / baseline | Baseline complete arm-trials | Authored complete arm-trials | Baseline failures | Authored failures |
| --- | ---: | ---: | --- | --- |
| Construction / legacy | 50/50 (100%) | 46/50 (92%) | none | 3 unsupported, 1 engine failure |
| Construction / ranked | 24/50 (48%) | 43/50 (86%) | 7 unsupported, 19 engine failures | 6 unsupported, 1 engine failure |
| Draft / legacy | 78/88 (88.64%) | 74/88 (84.09%) | 7 unsupported, 3 engine failures | 9 unsupported, 5 engine failures |
| Draft / ranked | 81/88 (92.05%) | 78/88 (88.64%) | 6 unsupported, 1 engine failure | 9 unsupported, 1 engine failure |

Individual-game completion has a different denominator because a failed arm-trial stops early:

| Stage / baseline | Baseline completed / attempted games | Authored completed / attempted games | Baseline completed / scheduled | Authored completed / scheduled |
| --- | --- | --- | --- | --- |
| Construction / legacy | 200/200 (100%) | 191/195 (97.95%) | 200/200 (100%) | 191/200 (95.50%) |
| Construction / ranked | 120/146 (82.19%) | 176/183 (96.17%) | 120/200 (60%) | 176/200 (88%) |
| Draft / legacy | 328/338 (97.04%) | 311/325 (95.69%) | 328/352 (93.18%) | 311/352 (88.35%) |
| Draft / ranked | 329/336 (97.92%) | 323/333 (97%) | 329/352 (93.47%) | 323/352 (91.76%) |

Overall, 1,978 of 2,056 attempted games completed, out of 2,208 scheduled. All 200 construction-stage outputs and 352 full-pod draft-stage outputs completed (100%); the focal decks passed the existing builder's physical 40-card deck validation before their Forge games. A legal deck is not a promise that the bridge supports every decision it reaches.

In ranked construction, 17 failures explicitly identify the bridge's refusal to pay the creature-tap mana cost on Survivors' Encampment outside `chosen-cost-payment-v26`. Other recorded failures include Forge `GameCopier` combat-copy exceptions and unsupported reviewed-action roles such as confirm-action, surveil-keep, copy-target-selection and choose-pile. These are frozen historical failures, not findings that every one still reproduces on today's main. Repairing bridge or adapter behavior belongs to the coordinated admission batch; no such source or admission hash changes are part of this work.

## Blind deck review supports coherence, with limited scope

The prior lane obtained an independent model-based review of six sealed pools with shuffled X/Y/Z labels, before decoding the policy names. Decoding its saved key gives:

| Pool | Preferred builder | Other ordering |
| --- | --- | --- |
| 03 | Authored | Ranked > legacy |
| 11 | Ranked | Authored > legacy |
| 17 | Ranked | Authored > legacy |
| 26 | Authored | Ranked > legacy |
| 38 | Authored | Ranked > legacy |
| 44 | Authored | Ranked > legacy |

Legacy was last in all six pools, with poorly supported four/five-color mana bases. Authored and ranked both produced more coherent decks, but the reviewer found missed color pairs, narrow maindeck cards, excess mana, and weak synergy support in both. Its card-specific advice remains qualitative: this was neither a human review nor a gameplay experiment, and the model's individual rules claims were not independently audited. No tuning followed this review.

The inputs, blinded decks, key and review remain in `.amp/in/deck-review-{input,blinded,key}.json` and `.amp/in/deck-review-output.md` in the `issue-21` worktree. The takeover launched no additional model review or metered run.

## Frozen artifacts identify the original runtime

The original implementation was local commit `5fa57a0b895fb7497ce29f57e7d4419ba99fec29` on `work/issue-21`, based on `baaa453083`. The takeover rebased that work rather than rebuilding it; these results continue to describe the original frozen executable bundles, not a measurement of the rebased source. The old lane's direct handover message bounced because it was usage-paused; the [ownership comment](https://github.com/sjarmak/mtg-lab/issues/21#issuecomment-7232569337) records the takeover.

Each directory below is under the main checkout's `out/`, and retains `plan.json`, `runtime.json`, the executable `.mjs`, `installed-adapter.mjs`, append-only `trials.jsonl` and `comparison.json`. Plans and runtime bundles were persisted before trials; holdout seeds derive from their preregistered IDs. No campaign was rerun, topped up or tuned after viewing its outcomes.

| Directory | Canonical plan SHA-256 | Canonical evidence SHA-256 |
| --- | --- | --- |
| `akh-hou-limited-construction-legacy-authored-holdout-v1` | `c04ee58342256dfa5a74915397b21a1cbe3dbe98fc6f2b30a1ee4e0057e90aaa` | `dc22b6a2028a1d2105e00c06771b90c523b8cdfd412ea1a634fbd9aeb60a3b1d` |
| `akh-hou-limited-construction-ranked-authored-holdout-v1` | `e783d1048e2850be59634e022e92d7d951fb84d279df6e81760e7846e7864a95` | `d5c1db4ad3f72745e2bdec2825b27cbfc626d0740a23a0d418e54cb95b180408` |
| `akh-hou-limited-draft-legacy-authored-holdout-v1` | `b836bbd741b38ad740e880e99bbf869fb73396a9ee0889cddd390e19eb7e09a4` | `86d557bed26999075825de995e9967c79a4b3598262cf8ab10db6b93d70dcc00` |
| `akh-hou-limited-draft-ranked-authored-holdout-v1` | `7279081672cd45a8d926e63f1bcb102921c9869933d1a307aee0b7c63a447b9a` | `2bb8788388c8fc54ca833c3f50d69f2e8cd78751dbe85b9e347e887493bbd49f` |

Both construction runs use executable SHA-256 `2a22a95d3d49ec4961afbfff366468bc07d3c48e2f45ee71e827381d1e3e21a6`; both draft runs use `21d790347ba3744139ac845604fec2830b8e5058d336036bea6af05e7c674f05`. All four bind adapter `2dcd5a231bd5dfb91e6742745bf5d1f986fd4e2f738c6c092f437bca9f5654c2` and compiled bridge `6b3c7b7638775da6f974c282a3f9f7335894b70049f532d39c34f07ecf2d8841`. Their manifests also record exact catalog, format, Forge jar, resources, ranking and opponent hashes.

The takeover recomputed all four comparisons from the original plans and complete trial logs using `finalizeStageStrengthCampaignArtifacts` in separate output directories. All four exactly match the saved comparisons, including canonical evidence digests, and each saved executable and adapter matches its manifest's SHA-256. A separate traversal counted stage completions, games and failure messages. The audit receipt is `.amp/in/verified-evidence.json` and recomputed comparisons are under `.amp/in/recomputed/`, both in the `issue-21` worktree. The audit changed no original evidence and started no Forge process.

## Cost and the next measurement

The four comparisons record $0 external API spend and 20,991,179 ms (5.83 hours) of summed per-trial elapsed time. That sum includes local construction/draft execution and downstream matches; it is not isolated host wall time or CPU time, since the original jobs overlapped. Prior deck-review model usage is not metered in those campaign receipts, so its cost is unavailable rather than included as zero.

Keep these holdouts spent. The useful next experiment would follow gameplay reliability repairs, freeze a new runtime and seed namespace, and distinguish all-seats drafting from an individual drafter among fixed opponents. Such a campaign would need its own authorization; this work changes no deployed bot default, art, token, admission contract, bridge or adapter.
