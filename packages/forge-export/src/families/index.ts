/**
 * The registry of Forge effect families: the one shared file a new family touches
 * in this package.
 *
 * A family is a file in this directory exporting `{ fields, effects }`: the
 * field shape `FORGE_EFFECT_FIELDS` lists for its kinds and the rows
 * `FORGE_EFFECTS` holds. To add one, create its file and append two lines here,
 * its import and its name at the end of `FORGE_FAMILIES`.
 *
 * `effect-script.ts` spreads `FAMILY_FORGE_EFFECTS` into `FORGE_EFFECTS`, which
 * is still a table total over `AnyEffectKind`, so a DSL kind with no row in
 * either place is a compile error. A family file imports `effect-script.ts` for
 * types only: a value import would close a run-time cycle through this module.
 */
import type { ForgeEffectShape } from '../effect-fields';
import { adjustEachCounterKindForge } from './adjust-each-counter-kind';
import { castCopiesOfCardsExiledForge } from './cast-copies-of-exiled-cards';
import { chooseFromRevealedHandForge } from './choose-from-revealed-hand';
import { delayedLifeGainLossForge } from './delayed-life-gain-loss';
import { doubleEachCounterKindForge } from './double-each-counter-kind';
import { exileAndReturnSelfTransformedForge } from './exile-and-return-self-transformed';
import { exileHandsAndGraveyardsForge } from './exile-hands-and-graveyards';
import { mayDrawThenDiscardForge } from './may-draw-then-discard';
import { playTargetFromGraveyardForge } from './play-target-from-graveyard';
import { putCreatureFromHandForge } from './put-creature-from-hand';
import { putLinkedExileCreatureForge } from './put-linked-exile-creature';
import { removeCountersForge } from './remove-counters';
import { revealTopCardPutLandOntoBattlefieldOtherwiseHandForge } from './reveal-top-to-battlefield-if-land-else-hand';
import { getEnergyForge } from './get-energy';
import { payEnergyForge } from './pay-energy';
import { becomeArtifactCreatureForge } from './become-artifact-creature';
import { exileTopFaceDownForge } from './exile-top-face-down';
import { payXRevealMatchingForge } from './pay-x-reveal-matching';
import { wave17fM10LimitedForge } from './wave17f-m10-limited';
import { wave18dM14LimitedForge } from './wave18d-m14-limited';

import { wave20aDkaEffectsForge } from './wave20a-dka-effects';
import { domMechanicsForge } from './dom-mechanics';
import { gtcGeneralEffectsForge } from './gtc-general-effects';
import { gtcRareEffectsForge } from './gtc-rare-effects';
import { moveCountersForge } from './move-counters';
import { revealUntilLandsAndMillForge } from './reveal-until-lands-and-mill';
import { wheelDiscardAndDrawGreatestForge } from './wheel-discard-and-draw-greatest';
import { chooseUpToOneDestroyRestForge } from './choose-up-to-one-destroy-rest';
import { deflectNextDamageForge } from './deflect-next-damage';
import { delayedDeathLifeGainForge } from './delayed-death-life-gain';
import { destroyBlockingGrantBlockedTrampleForge } from './destroy-blocking-grant-blocked-trample';
import { destroyCreaturesAndAttachedForge } from './destroy-creatures-and-attached';
import { destroyIfCounterCreateTokenForge } from './destroy-if-counter-create-token';
import { exileSelfReturnAttackingForge } from './exile-self-return-attacking';
import { exileTopCastUpToXFreeForge } from './exile-top-cast-up-to-x-free';
import { lookAtForge } from './look-at';
import { mustBeBlockedByAllThisTurnForge } from './must-be-blocked-by-all';
import { returnRandomCreatureTemporaryForge } from './return-random-creature-temporary';
import { revealTopPutCreaturesForge } from './reveal-top-put-creatures';
import { shuffleTargetGraveyardForge } from './shuffle-target-graveyard';
import { wave20eXlnForge } from './wave20e-xln';
import { combatAndStackActionsForge } from './combat-and-stack-actions';
import { delayedResolutionsForge } from './delayed-resolutions';
import { graveyardLibraryActionsForge } from './graveyard-library-actions';
import { tokenCopyForge } from './token-copy';
import { returnEnchantedCardToHandForge } from './return-enchanted-card-to-hand';
import { switchPtUntilEotForge } from './switch-pt-until-eot';
import { wave20hIsdLimitedForge } from './wave20h-isd-limited';
import { wave20iOriLimitedForge } from './wave20i-ori-limited';

import { becomeChosenBasicLandTypeForge } from './become-chosen-basic-land-type';
import { grantCastFromGraveyardThisTurnForge } from './grant-cast-from-graveyard-this-turn';
import { grantLandwalkForge } from './grant-landwalk';
import { setControlledCreaturesBasePtAndAllTypesForge } from './set-controlled-creatures-base-pt-and-all-types';
import { wave19aSomLimitedForge } from './wave19a-som-limited';
import { wave19bNphLimitedForge } from './wave19b-nph-limited';

import { wave20jKldAerLimitedForge } from './wave20j-kld-aer-limited';
import { wave20kLrwLimitedForge } from './wave20k-lrw-limited';

import { pareto22cKeywordCostsForge } from './pareto22c-keyword-costs';
import { pareto22aBattleboxForge } from './pareto22a-battlebox';

import { pareto23bBattleboxForge } from './pareto23b-battlebox';
import { pareto23cTokensMonarchForge } from './pareto23c-tokens-monarch';
import { pareto23dLandsForge } from './pareto23d-lands';
import { pareto23eCommanderStartersForge } from './pareto23e-commander-starters';
import { pareto24aSearchLookForge } from './pareto24a-search-look';
import { pareto24bRemovalCounterForge } from './pareto24b-removal-counter';
import { pareto24cKeywordsForge } from './pareto24c-keywords';
import { pareto25aLandsForge } from './pareto25a-lands';
import { pareto25bTransformForge } from './pareto25b-transform';
import { pareto25cModalModifiersForge } from './pareto25c-modal-modifiers';
import { pareto26aCloseLimitedForge } from './pareto26a-close-limited';
import { pareto26bAurasEquipmentForge } from './pareto26b-auras-equipment';
import { pareto26cTokensManaForge } from './pareto26c-tokens-mana';
import { pareto26dCommanderKeywordsForge } from './pareto26d-commander-keywords';
import { pareto27aModalRemovalForge } from './pareto27a-modal-removal';
import { pareto27bTriggersSplitForge } from './pareto27b-triggers-split';

import { pareto27cEldraziClassForge } from './pareto27c-eldrazi-class';
import { pareto28aCloseLimitedForge } from './pareto28a-close-limited';
import { pareto28bActivatedImpulseForge } from './pareto28b-activated-impulse';
import { pareto28cSuspendRingLandsForge } from './pareto28c-suspend-ring-lands';
import { pareto29aTokensManaForge } from './pareto29a-tokens-mana';
import { pareto30aScdCommanderForge } from './pareto30a-scd-commander';
import { akhHouClosureForge } from './akh-hou-closure';
import { pareto29bAurasEquipmentForge } from './pareto29b-auras-equipment';
import { pareto29cTriggerEventsForge } from './pareto29c-trigger-events';
import { pareto29dBattlesSpeedFlashbackForge } from './pareto29d-battles-speed-flashback';
import { cmdElvenPlunderForge } from './cmd-elven-plunder';

import { pareto31aCubePreconsForge } from './pareto31a-cube-precons';
import { pareto32aTriggerEventsForge } from './pareto32a-trigger-events';
import { pareto32cCloseJouCdaForge } from './pareto32c-close-jou-cda';
import { pareto32bTokenActivatedForge } from './pareto32b-token-activated';
import { pareto33aClassicStandardUnlocksForge } from './pareto33a-classic-standard-unlocks';
import { pareto33bCombatStaticForge } from './pareto33b-combat-static';
import { pareto33cSearchModalForge } from './pareto33c-search-modal';
import { pareto34aTriggerStepForge } from './pareto34a-trigger-step';

import { pareto34bAttachmentAuraForge } from './pareto34b-attachment-aura';
import { pareto34cTriggerEntryForge } from './pareto34c-trigger-entry';

import { pareto34dModalEquipmentForge } from './pareto34d-modal-equipment';

import { pareto35aTriggerEventsForge } from './pareto35a-trigger-events';

import { pareto35bTokenCreateForge } from './pareto35b-token-create';

import { pareto35cAbilityActivatedForge } from './pareto35c-ability-activated';

import { pareto35dMechanicsPackForge } from './pareto35d-mechanics-pack';

import { pareto36aTriggerEventForge } from './pareto36a-trigger-event';
import { pareto36bTokenCreateForge } from './pareto36b-token-create';
import { pareto36cAbilityActivatedForge } from './pareto36c-ability-activated';
import { pareto36dAuraStepEntryForge } from './pareto36d-aura-step-entry';

import { pareto37cClassicMatchupsForge } from './pareto37c-classic-matchups';

import { pareto37aTopBlockersForge } from './pareto37a-top-blockers';

import { pareto37dModernClassicsForge } from './pareto37d-modern-classics';

import { pareto37bTokenAbilityForge } from './pareto37b-token-ability';

import { pareto38cAttachmentAuraForge } from './pareto38c-attachment-aura';

import { pareto38aTriggerEventForge } from './pareto38a-trigger-event';

import { pareto38bTokenCreateForge } from './pareto38b-token-create';

import { pareto39aTriggerEntryForge } from './pareto39a-trigger-entry';
import { pareto39bTriggerStepForge } from './pareto39b-trigger-step';
import { pareto39cChoiceModalForge } from './pareto39c-choice-modal';
import { pareto40aTriggerEventForge } from './pareto40a-trigger-event';
import { pareto40bActivatedAndTokensForge } from './pareto40b-activated-and-tokens';
import { pareto40cSetClosureForge } from './pareto40c-set-closure';

import { pareto41bTokensAbilitiesForge } from './pareto41b-tokens-abilities';
import { pareto41aTriggerForge } from './pareto41a-triggers';
import { wave21CommanderPreconsForge } from './wave21-commander-precons';
import { wave21KldAerForge } from './wave21-kld-aer';
import { pareto42CoverageForge } from './pareto42-coverage';
import { wave22CommanderPreconsForge } from './wave22-commander-precons';
import { wave22LegacyCubeForge } from './wave22-legacy-cube';
import { pareto43bCommanderWave4Forge } from './pareto43b-commander-wave4';
import { pareto43aDgmLegacyForge } from './pareto43a-dgm-legacy';
import { pareto43cTriggerEventForge } from './pareto43c-trigger-event';
import { pareto43dTokenActivatedForge } from './pareto43d-token-activated';
import { pareto44aRavnicaRgdForge } from './pareto44a-ravnica-rgd';
import { pareto44bVintageCubeForge } from './pareto44b-vintage-cube';
import { pareto44cCommanderWave5Forge } from './pareto44c-commander-wave5';

import { pareto44dPauperGlobalForge } from './pareto44d-pauper-global';
import { pareto45aRgdCloseForge } from './pareto45a-rgd-close';
import { pareto45bVintageCubeCloseForge } from './pareto45b-vintage-cube-close';
import { pareto45cCommanderWave6Forge } from './pareto45c-commander-wave6';

import { pareto45dPauperGlobalForge } from './pareto45d-pauper-global';

export const FORGE_FAMILIES = [
  exileHandsAndGraveyardsForge,
  chooseFromRevealedHandForge,
  castCopiesOfCardsExiledForge,
  removeCountersForge,
  adjustEachCounterKindForge,
  doubleEachCounterKindForge,
  exileAndReturnSelfTransformedForge,
  revealTopCardPutLandOntoBattlefieldOtherwiseHandForge,
  getEnergyForge,
  payEnergyForge,
  becomeArtifactCreatureForge,
  exileTopFaceDownForge,
  payXRevealMatchingForge,
  putLinkedExileCreatureForge,
  putCreatureFromHandForge,
  playTargetFromGraveyardForge,
  delayedLifeGainLossForge,
  mayDrawThenDiscardForge,
  wave17fM10LimitedForge,
  wave18dM14LimitedForge,
  wave20aDkaEffectsForge,
  domMechanicsForge,
  gtcGeneralEffectsForge,
  gtcRareEffectsForge,
  moveCountersForge,
  revealUntilLandsAndMillForge,
  wheelDiscardAndDrawGreatestForge,
  chooseUpToOneDestroyRestForge,
  deflectNextDamageForge,
  delayedDeathLifeGainForge,
  destroyBlockingGrantBlockedTrampleForge,
  destroyCreaturesAndAttachedForge,
  destroyIfCounterCreateTokenForge,
  exileSelfReturnAttackingForge,
  exileTopCastUpToXFreeForge,
  lookAtForge,
  mustBeBlockedByAllThisTurnForge,
  returnRandomCreatureTemporaryForge,
  revealTopPutCreaturesForge,
  shuffleTargetGraveyardForge,
  wave20eXlnForge,
  combatAndStackActionsForge,
  delayedResolutionsForge,
  graveyardLibraryActionsForge,
  tokenCopyForge,
  returnEnchantedCardToHandForge,
  switchPtUntilEotForge,
  wave20hIsdLimitedForge,
  wave20iOriLimitedForge,
  becomeChosenBasicLandTypeForge,
  grantCastFromGraveyardThisTurnForge,
  grantLandwalkForge,
  setControlledCreaturesBasePtAndAllTypesForge,
  wave19aSomLimitedForge,
  wave19bNphLimitedForge,
  wave20jKldAerLimitedForge,
  wave20kLrwLimitedForge,
  pareto22cKeywordCostsForge,
  pareto22aBattleboxForge,
  pareto23bBattleboxForge,
  pareto23cTokensMonarchForge,
  pareto23dLandsForge,
  pareto23eCommanderStartersForge,
  pareto24aSearchLookForge,
  pareto24bRemovalCounterForge,
  pareto24cKeywordsForge,
  pareto25aLandsForge,
  pareto25bTransformForge,
  pareto25cModalModifiersForge,
  pareto26aCloseLimitedForge,
  pareto26bAurasEquipmentForge,
  pareto26cTokensManaForge,
  pareto26dCommanderKeywordsForge,
  pareto27aModalRemovalForge,
  pareto27bTriggersSplitForge,
  pareto27cEldraziClassForge,
  pareto28aCloseLimitedForge,
  pareto28bActivatedImpulseForge,
  pareto28cSuspendRingLandsForge,
  pareto29aTokensManaForge,
  pareto30aScdCommanderForge,
  akhHouClosureForge,
  pareto29bAurasEquipmentForge,
  pareto29cTriggerEventsForge,
  pareto29dBattlesSpeedFlashbackForge,
  cmdElvenPlunderForge,
  pareto31aCubePreconsForge,
  pareto32aTriggerEventsForge,
  pareto32cCloseJouCdaForge,
  pareto32bTokenActivatedForge,
  pareto33aClassicStandardUnlocksForge,
  pareto33bCombatStaticForge,
  pareto33cSearchModalForge,
  pareto34aTriggerStepForge,
  pareto34bAttachmentAuraForge,
  pareto34cTriggerEntryForge,
  pareto34dModalEquipmentForge,
  pareto35aTriggerEventsForge,
  pareto35bTokenCreateForge,
  pareto35cAbilityActivatedForge,
  pareto35dMechanicsPackForge,
  pareto36aTriggerEventForge,
  pareto36bTokenCreateForge,
  pareto36cAbilityActivatedForge,
  pareto36dAuraStepEntryForge,
  pareto37cClassicMatchupsForge,
  pareto37aTopBlockersForge,
  pareto37dModernClassicsForge,
  pareto37bTokenAbilityForge,
  pareto38cAttachmentAuraForge,
  pareto38aTriggerEventForge,
  pareto38bTokenCreateForge,
  pareto39aTriggerEntryForge,
  pareto39bTriggerStepForge,
  pareto39cChoiceModalForge,
  pareto40aTriggerEventForge,
  pareto40bActivatedAndTokensForge,
  pareto40cSetClosureForge,
  pareto41bTokensAbilitiesForge,
  pareto41aTriggerForge,
  wave21CommanderPreconsForge,
  wave21KldAerForge,
  pareto42CoverageForge,
  wave22CommanderPreconsForge,
  wave22LegacyCubeForge,
  pareto43bCommanderWave4Forge,
  pareto43aDgmLegacyForge,
  pareto43cTriggerEventForge,
  pareto43dTokenActivatedForge,
  pareto44aRavnicaRgdForge,
  pareto44bVintageCubeForge,
  pareto44cCommanderWave5Forge,
  pareto44dPauperGlobalForge,
  pareto45aRgdCloseForge,
  pareto45bVintageCubeCloseForge,
  pareto45cCommanderWave6Forge,
  pareto45dPauperGlobalForge,
] as const;

type Family = (typeof FORGE_FAMILIES)[number];
type Intersection<U> = (U extends unknown ? (value: U) => void : never) extends (value: infer I) => void
  ? I
  : never;

/** The `FORGE_EFFECTS` rows every registered family declares. */
export const FAMILY_FORGE_EFFECTS: Intersection<Family['effects']> = Object.assign(
  {},
  ...FORGE_FAMILIES.map((family) => family.effects),
);

/** The `FORGE_EFFECT_FIELDS` shapes every registered family declares. */
export const FAMILY_FORGE_FIELDS: Readonly<Record<string, ForgeEffectShape>> = Object.assign(
  {},
  ...FORGE_FAMILIES.map((family) => family.fields),
);
