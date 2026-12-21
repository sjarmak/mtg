/**
 * The registry of kernel effect families: the one shared file a new family
 * touches in this package for an effect that `EFFECT_EXECUTION` applies.
 *
 * A family is a file in this directory exporting rows for `EFFECT_EXECUTION`.
 * To add one, create its file and append two lines here: its import and a
 * spread of its rows into `familyEffectExecution`. `effects.ts` spreads that
 * object into the table, which is still total over `AnyEffectKind`, so a DSL
 * kind with no row in either place is a compile error.
 *
 * A family file imports `effects.ts` for types only. A value import would close
 * a run-time cycle through this module. Family files do import `turn.ts` and
 * `trace.ts`, which import this module, so every table here is built on first
 * call rather than at module load: a process whose first import is a family
 * file would otherwise read a row before its module has initialized.
 */
import { adjustEachCounterKindExecution, adjustEachCounterKindPause } from './adjust-each-counter-kind';
import { castCopiesOfCardsExiledExecution } from './cast-copies-of-exiled-cards';
import { chooseFromRevealedHandExecution } from './choose-from-revealed-hand';
import {
  chooseUpToOneDestroyRestExecution,
  chooseUpToOneDestroyRestPause,
} from './choose-up-to-one-destroy-rest';
import { deflectNextDamageExecution } from './deflect-next-damage';
import { delayedDeathLifeGainExecution } from './delayed-death-life-gain';
import { delayedLifeGainLossExecution } from './delayed-life-gain-loss';
import { destroyBlockingGrantBlockedTrampleExecution } from './destroy-blocking-grant-blocked-trample';
import { destroyCreaturesAndAttachedExecution } from './destroy-creatures-and-attached';
import { destroyIfCounterCreateTokenExecution } from './destroy-if-counter-create-token';
import { doubleEachCounterKindExecution } from './double-each-counter-kind';
import { exileAndReturnSelfTransformedExecution } from './exile-and-return-self-transformed';
import { exileHandsAndGraveyardsExecution } from './exile-hands-and-graveyards';
import { exileSelfReturnAttackingExecution } from './exile-self-return-attacking';
import { exileTopCastUpToXFreeExecution } from './exile-top-cast-up-to-x-free';
import { lookAtExecution } from './look-at';
import { loyaltyEmblemStepHooks } from './loyalty-emblem-step';
import { mayDrawThenDiscardExecution } from './may-draw-then-discard';
import { mustBeBlockedByAllThisTurnExecution } from './must-be-blocked-by-all';
import { playTargetFromGraveyardExecution } from './play-target-from-graveyard';
import { putCreatureFromHandExecution } from './put-creature-from-hand';
import { putLinkedExileCreatureExecution, putLinkedExileCreaturePause } from './put-linked-exile-creature';
import type { StepEntryHooks } from './step-hooks';
import { removeCountersExecution } from './remove-counters';
import { returnRandomCreatureTemporaryExecution } from './return-random-creature-temporary';
import { returnEnchantedCardToHandExecution } from './return-enchanted-card-to-hand';
import { switchPtUntilEotExecution } from './switch-pt-until-eot';
import { revealTopCardPutLandOntoBattlefieldOtherwiseHandExecution } from './reveal-top-to-battlefield-if-land-else-hand';
import { revealTopPutCreaturesExecution } from './reveal-top-put-creatures';
import { shuffleTargetGraveyardExecution } from './shuffle-target-graveyard';
import { tapOrUntapPermanentExecution, tapOrUntapPermanentPause } from './tap-or-untap-permanent';
import { getEnergyExecution } from './get-energy';
import { payEnergyExecution, payEnergyPause } from './pay-energy';
import { becomeArtifactCreatureExecution } from './become-artifact-creature';
import {
  becomeChosenBasicLandTypeExecution,
  becomeChosenBasicLandTypePause,
} from './become-chosen-basic-land-type';
import { exileTopFaceDownExecution } from './exile-top-face-down';
import { grantCastFromGraveyardThisTurnExecution } from './grant-cast-from-graveyard-this-turn';
import { grantLandwalkExecution } from './grant-landwalk';
import { payXRevealMatchingExecution, payXRevealMatchingPause } from './pay-x-reveal-matching';
import { wave17fM10LimitedExecution } from './wave17f-m10-limited';
import {
  wave18hResolutionChoiceExecution,
  wave18hResolutionChoicePauses,
} from './wave18h-resolution-choices';
import { setControlledCreaturesBasePtAndAllTypesExecution } from './set-controlled-creatures-base-pt-and-all-types';
import { wave19aSomLimitedExecution } from './wave19a-som-limited';
import { wave19bNphLimitedExecution } from './wave19b-nph-limited';
import { wave18dM14LimitedExecution } from './wave18d-m14-limited';
import { wave18eThsExecution } from './wave18e-ths';
import { wave20aDkaEffectsExecution } from './wave20a-dka-effects';
import { domMechanicsExecution, domMechanicsPause } from './dom-mechanics';
import { wave20hIsdLimitedExecution } from './wave20h-isd-limited';
import { wave20iOriLimitedExecution } from './wave20i-ori-limited';
import { wave20jKldAerLimitedExecution, wave20jKldAerLimitedPause } from './wave20j-kld-aer-limited';
import { wave20kLrwLimitedExecution } from './wave20k-lrw-limited';
import { revealUntilLandsAndMillExecution } from './reveal-until-lands-and-mill';
import { wheelDiscardAndDrawGreatestExecution } from './wheel-discard-and-draw-greatest';
import { moveCountersExecution } from './move-counters';
import { gtcGeneralEffectsExecution } from './gtc-general-effects';
import { gtcRareEffectsExecution } from './gtc-rare-effects';
import { wave20eXlnExecution } from './wave20e-xln';
import { tokenCopyExecution } from './token-copy';
import { delayedResolutionsExecution } from './delayed-resolutions';
import { graveyardLibraryActionsExecution } from './graveyard-library-actions';
import { combatAndStackActionsExecution } from './combat-and-stack-actions';
import { pareto22cKeywordCostsExecution } from './pareto22c-keyword-costs';
import {
  pareto22aBattleboxExecution,
  pareto22aBattleboxPause,
  pareto22aBattleboxStepHooks,
} from './pareto22a-battlebox';
import { pareto23bBattleboxExecution } from './pareto23b-battlebox';
import { pareto23cTokensMonarchExecution, pareto23cTokensMonarchStepHooks } from './pareto23c-tokens-monarch';
import { pareto23dLandsExecution } from './pareto23d-lands';
import {
  pareto23eCommanderStartersExecution,
  pareto23eCommanderStartersPause,
} from './pareto23e-commander-starters';
import { pareto24aSearchLookExecution, pareto24aSearchLookPause } from './pareto24a-search-look';
import { pareto24bRemovalCounterExecution } from './pareto24b-removal-counter';
import { pareto24cKeywordsExecution } from './pareto24c-keywords';
import { pareto25aLandsExecution } from './pareto25a-lands';
import { pareto25bTransformExecution } from './pareto25b-transform';
import { pareto25cModalModifiersExecution } from './pareto25c-modal-modifiers';
import { pareto26aCloseLimitedExecution } from './pareto26a-close-limited';
import { pareto26bAurasEquipmentKernel } from './pareto26b-auras-equipment';
import { pareto26cTokensManaExecution } from './pareto26c-tokens-mana';
import { pareto26dCommanderKeywordsExecution } from './pareto26d-commander-keywords';
import { pareto27aModalRemovalExecution } from './pareto27a-modal-removal';
import { pareto27bTriggersSplitExecution } from './pareto27b-triggers-split';
import { pareto27cEldraziClassExecution } from './pareto27c-eldrazi-class';
import { pareto28aCloseLimitedExecution } from './pareto28a-close-limited';
import { pareto28bActivatedImpulseExecution } from './pareto28b-activated-impulse';
import {
  pareto28cSuspendRingLandsExecution,
  pareto28cSuspendRingLandsStepHooks,
} from './pareto28c-suspend-ring-lands';
import { pareto29aTokensManaExecution } from './pareto29a-tokens-mana';
import { pareto30aScdCommanderExecution } from './pareto30a-scd-commander';
import { akhHouClosureExecution } from './akh-hou-closure';
import { pareto29bAurasEquipmentKernel } from './pareto29b-auras-equipment';
import { pareto29cTriggerEventsExecution } from './pareto29c-trigger-events';
import { pareto29dBattlesSpeedFlashbackExecution } from './pareto29d-battles-speed-flashback';
import { cmdElvenPlunderExecution } from './cmd-elven-plunder';
import {
  pareto31aCubePreconsExecution,
  pareto31aCubePreconsPause,
  pareto31aCubePreconsStepHooks,
} from './pareto31a-cube-precons';
import { pareto32aTriggerEventsExecution } from './pareto32a-trigger-events';
import { pareto32cCloseJouCdaExecution } from './pareto32c-close-jou-cda';
import { pareto32bTokenActivatedExecution, pareto32bTokenActivatedPause } from './pareto32b-token-activated';
import {
  pareto33aClassicStandardUnlocksExecution,
  pareto33aClassicStandardUnlocksPause,
  pareto33aClassicStandardUnlocksStepHooks,
} from './pareto33a-classic-standard-unlocks';
import { pareto33bCombatStaticExecution } from './pareto33b-combat-static';
import { pareto33cSearchModalExecution } from './pareto33c-search-modal';
import { pareto34aTriggerStepExecution } from './pareto34a-trigger-step';
import { pareto34bAttachmentAuraExecution } from './pareto34b-attachment-aura';
import { pareto34cTriggerEntryExecution } from './pareto34c-trigger-entry';
import { pareto34dModalEquipmentExecution } from './pareto34d-modal-equipment';
import { pareto35aTriggerEventsExecution } from './pareto35a-trigger-events';
import { pareto35bTokenCreateExecution } from './pareto35b-token-create';
import {
  pareto35cAbilityActivatedExecution,
  pareto35cAbilityActivatedPause,
} from './pareto35c-ability-activated';
import { pareto35dMechanicsPackExecution } from './pareto35d-mechanics-pack';
import { pareto36aTriggerEventExecution } from './pareto36a-trigger-event';
import { pareto36bTokenCreateExecution } from './pareto36b-token-create';
import { pareto36cAbilityActivatedExecution } from './pareto36c-ability-activated';
import { pareto36dAuraStepEntryExecution } from './pareto36d-aura-step-entry';
import { pareto37aTopBlockersExecution } from './pareto37a-top-blockers';
import { pareto37bTokenAbilityExecution } from './pareto37b-token-ability';
import { pareto37cClassicMatchupsExecution } from './pareto37c-classic-matchups';
import {
  pareto37dModernClassicsExecution,
  pareto37dModernClassicsStepHooks,
} from './pareto37d-modern-classics';
import { pareto38cAttachmentAuraExecution } from './pareto38c-attachment-aura';
import { pareto38aTriggerEventExecution } from './pareto38a-trigger-event';
import { pareto38bTokenCreateExecution } from './pareto38b-token-create';
import { pareto39aTriggerEntryExecution } from './pareto39a-trigger-entry';
import { pareto39bTriggerStepExecution } from './pareto39b-trigger-step';
import { pareto39cChoiceModalExecution } from './pareto39c-choice-modal';
import { pareto40aTriggerEventExecution } from './pareto40a-trigger-event';
import { pareto40bActivatedAndTokensExecution } from './pareto40b-activated-and-tokens';
import { pareto40cSetClosureExecution } from './pareto40c-set-closure';
import { pareto41bTokensAbilitiesExecution } from './pareto41b-tokens-abilities';
import { pareto41aTriggerExecution } from './pareto41a-triggers';
import { wave21CommanderPreconsExecution, wave21CommanderPreconsPause } from './wave21-commander-precons';
import { wave21KldAerExecution, wave21KldAerPause } from './wave21-kld-aer';
import { pareto42CoverageExecution } from './pareto42-coverage';
import { wave22CommanderPreconsExecution, wave22CommanderPreconsPause } from './wave22-commander-precons';
import { pareto43dTokenActivatedExecution } from './pareto43d-token-activated';
import { pareto44aRavnicaRgdExecution, pareto44aRavnicaRgdStepHooks } from './pareto44a-ravnica-rgd';
import {
  wave22LegacyCubeExecution,
  wave22LegacyCubePause,
  wave22LegacyCubeStepHooks,
} from './wave22-legacy-cube';
import {
  pareto43bCommanderWave4Execution,
  pareto43bCommanderWave4Pause,
  pareto43bCommanderWave4StepHooks,
} from './pareto43b-commander-wave4';
import { pareto43aDgmLegacyExecution } from './pareto43a-dgm-legacy';
import { pareto43cTriggerEventExecution } from './pareto43c-trigger-event';
import { pareto44bVintageCubeExecution, pareto44bVintageCubeStepHooks } from './pareto44b-vintage-cube';
import { pareto44cCommanderWave5Execution, pareto44cCommanderWave5Pause } from './pareto44c-commander-wave5';
import { pareto44dPauperGlobalExecution } from './pareto44d-pauper-global';
import { pareto45aRgdCloseExecution, pareto45aRgdCloseStepHooks } from './pareto45a-rgd-close';
import { pareto45bVintageCubeCloseExecution } from './pareto45b-vintage-cube-close';
import { pareto45cCommanderWave6Effects } from './pareto45c-commander-wave6';
import { pareto45dPauperGlobalExecution } from './pareto45d-pauper-global';

const buildEffectExecution = () => ({
  ...exileHandsAndGraveyardsExecution,
  ...chooseFromRevealedHandExecution,
  ...castCopiesOfCardsExiledExecution,
  ...tapOrUntapPermanentExecution,
  ...removeCountersExecution,
  ...adjustEachCounterKindExecution,
  ...doubleEachCounterKindExecution,
  ...exileAndReturnSelfTransformedExecution,
  ...revealTopCardPutLandOntoBattlefieldOtherwiseHandExecution,
  ...getEnergyExecution,
  ...payEnergyExecution,
  ...becomeArtifactCreatureExecution,
  ...exileTopFaceDownExecution,
  ...payXRevealMatchingExecution,
  ...putLinkedExileCreatureExecution,
  ...putCreatureFromHandExecution,
  ...playTargetFromGraveyardExecution,
  ...delayedLifeGainLossExecution,
  ...mayDrawThenDiscardExecution,
  ...wave17fM10LimitedExecution,
  ...wave18hResolutionChoiceExecution,
  ...becomeChosenBasicLandTypeExecution,
  ...grantLandwalkExecution,
  ...setControlledCreaturesBasePtAndAllTypesExecution,
  ...grantCastFromGraveyardThisTurnExecution,
  ...wave19aSomLimitedExecution,
  ...wave19bNphLimitedExecution,
  ...wave18dM14LimitedExecution,
  ...wave18eThsExecution,
  ...wave20aDkaEffectsExecution,
  ...domMechanicsExecution,
  ...wave20hIsdLimitedExecution,
  ...wave20iOriLimitedExecution,
  ...wave20jKldAerLimitedExecution,
  ...wave20kLrwLimitedExecution,
  ...revealUntilLandsAndMillExecution,
  ...wheelDiscardAndDrawGreatestExecution,
  ...moveCountersExecution,
  ...gtcGeneralEffectsExecution,
  ...gtcRareEffectsExecution,
  ...lookAtExecution,
  ...mustBeBlockedByAllThisTurnExecution,
  ...destroyIfCounterCreateTokenExecution,
  ...revealTopPutCreaturesExecution,
  ...destroyCreaturesAndAttachedExecution,
  ...delayedDeathLifeGainExecution,
  ...chooseUpToOneDestroyRestExecution,
  ...destroyBlockingGrantBlockedTrampleExecution,
  ...shuffleTargetGraveyardExecution,
  ...deflectNextDamageExecution,
  ...exileTopCastUpToXFreeExecution,
  ...returnRandomCreatureTemporaryExecution,
  ...exileSelfReturnAttackingExecution,
  ...wave20eXlnExecution,
  ...tokenCopyExecution,
  ...delayedResolutionsExecution,
  ...graveyardLibraryActionsExecution,
  ...combatAndStackActionsExecution,
  ...returnEnchantedCardToHandExecution,
  ...switchPtUntilEotExecution,
  ...pareto22cKeywordCostsExecution,
  ...pareto22aBattleboxExecution,
  ...pareto23bBattleboxExecution,
  ...pareto23cTokensMonarchExecution,
  ...pareto23dLandsExecution,
  ...pareto23eCommanderStartersExecution,
  ...pareto24aSearchLookExecution,
  ...pareto24bRemovalCounterExecution,
  ...pareto24cKeywordsExecution,
  ...pareto25aLandsExecution,
  ...pareto25bTransformExecution,
  ...pareto25cModalModifiersExecution,
  ...pareto26aCloseLimitedExecution,
  ...pareto26bAurasEquipmentKernel,
  ...pareto26cTokensManaExecution,
  ...pareto26dCommanderKeywordsExecution,
  ...pareto27aModalRemovalExecution,
  ...pareto27bTriggersSplitExecution,
  ...pareto27cEldraziClassExecution,
  ...pareto28aCloseLimitedExecution,
  ...pareto28bActivatedImpulseExecution,
  ...pareto28cSuspendRingLandsExecution,
  ...pareto29aTokensManaExecution,
  ...pareto30aScdCommanderExecution,
  ...akhHouClosureExecution,
  ...pareto29bAurasEquipmentKernel,
  ...pareto29cTriggerEventsExecution,
  ...pareto29dBattlesSpeedFlashbackExecution,
  ...cmdElvenPlunderExecution,
  ...pareto31aCubePreconsExecution,
  ...pareto32aTriggerEventsExecution,
  ...pareto32cCloseJouCdaExecution,
  ...pareto32bTokenActivatedExecution,
  ...pareto33aClassicStandardUnlocksExecution,
  ...pareto33bCombatStaticExecution,
  ...pareto33cSearchModalExecution,
  ...pareto34aTriggerStepExecution,
  ...pareto34bAttachmentAuraExecution,
  ...pareto34cTriggerEntryExecution,
  ...pareto34dModalEquipmentExecution,
  ...pareto35aTriggerEventsExecution,
  ...pareto35bTokenCreateExecution,
  ...pareto35cAbilityActivatedExecution,
  ...pareto35dMechanicsPackExecution,
  ...pareto36aTriggerEventExecution,
  ...pareto36bTokenCreateExecution,
  ...pareto36cAbilityActivatedExecution,
  ...pareto36dAuraStepEntryExecution,
  ...pareto37aTopBlockersExecution,
  ...pareto37cClassicMatchupsExecution,
  ...pareto37bTokenAbilityExecution,
  ...pareto37dModernClassicsExecution,
  ...pareto38cAttachmentAuraExecution,
  ...pareto38aTriggerEventExecution,
  ...pareto38bTokenCreateExecution,
  ...pareto39aTriggerEntryExecution,
  ...pareto39bTriggerStepExecution,
  ...pareto39cChoiceModalExecution,
  ...pareto40aTriggerEventExecution,
  ...pareto40bActivatedAndTokensExecution,
  ...pareto40cSetClosureExecution,
  ...pareto41bTokensAbilitiesExecution,
  ...pareto41aTriggerExecution,
  ...wave21CommanderPreconsExecution,
  ...wave21KldAerExecution,
  ...pareto42CoverageExecution,
  ...wave22CommanderPreconsExecution,
  ...wave22LegacyCubeExecution,
  ...pareto43bCommanderWave4Execution,
  ...pareto43aDgmLegacyExecution,
  ...pareto43cTriggerEventExecution,
  ...pareto43dTokenActivatedExecution,
  ...pareto44aRavnicaRgdExecution,
  ...pareto44bVintageCubeExecution,
  ...pareto44cCommanderWave5Execution,
  ...pareto44dPauperGlobalExecution,
  ...pareto45aRgdCloseExecution,
  ...pareto45bVintageCubeCloseExecution,
  ...pareto45cCommanderWave6Effects,
  ...pareto45dPauperGlobalExecution,
});
let effectExecution: ReturnType<typeof buildEffectExecution> | undefined;
export function familyEffectExecution(): ReturnType<typeof buildEffectExecution> {
  effectExecution ??= buildEffectExecution();
  return effectExecution;
}

/**
 * Stops a family makes while a resolution runs, keyed by effect kind. A family
 * that pauses appends one spread here as well. `scry.ts` consults it before it
 * falls through to `applyEffect`.
 */
const buildResolutionPauses = () => ({
  ...tapOrUntapPermanentPause,
  ...adjustEachCounterKindPause,
  ...payEnergyPause,
  ...payXRevealMatchingPause,
  ...putLinkedExileCreaturePause,
  ...wave18hResolutionChoicePauses,
  ...becomeChosenBasicLandTypePause,
  ...wave20jKldAerLimitedPause,
  ...pareto32bTokenActivatedPause,
  ...chooseUpToOneDestroyRestPause,
  ...domMechanicsPause,
  ...pareto22aBattleboxPause,
  ...pareto23eCommanderStartersPause,
  ...pareto24aSearchLookPause,
  ...pareto31aCubePreconsPause,
  ...pareto33aClassicStandardUnlocksPause,
  ...pareto35cAbilityActivatedPause,
  ...wave21CommanderPreconsPause,
  ...wave21KldAerPause,
  ...wave22CommanderPreconsPause,
  ...wave22LegacyCubePause,
  ...pareto43bCommanderWave4Pause,
  ...pareto44cCommanderWave5Pause,
});
let resolutionPauses: ReturnType<typeof buildResolutionPauses> | undefined;
export function familyResolutionPauses(): ReturnType<typeof buildResolutionPauses> {
  resolutionPauses ??= buildResolutionPauses();
  return resolutionPauses;
}

/**
 * Hooks that run when a turn step begins, per step. A family that needs a step
 * appends one list here. `turn.ts` merges the lists in the order below.
 */
let stepEntryHooks: StepEntryHooks | undefined;
export function familyStepEntryHooks(): StepEntryHooks {
  stepEntryHooks ??= {
    ...loyaltyEmblemStepHooks,
    beginCombat: [
      ...loyaltyEmblemStepHooks.beginCombat,
      ...(pareto44bVintageCubeStepHooks.beginCombat ?? []),
    ],
    untap: [...pareto28cSuspendRingLandsStepHooks.untap],
    upkeep: [
      ...pareto22aBattleboxStepHooks.upkeep,
      ...(pareto37dModernClassicsStepHooks.upkeep ?? []),
      ...(wave22LegacyCubeStepHooks.upkeep ?? []),
    ],
    endCombat: [
      ...pareto28cSuspendRingLandsStepHooks.endCombat,
      ...(pareto44aRavnicaRgdStepHooks.endCombat ?? []),
      ...(pareto45aRgdCloseStepHooks.endCombat ?? []),
    ],
    end: [
      ...pareto22aBattleboxStepHooks.end,
      ...pareto23cTokensMonarchStepHooks.end,
      ...(pareto31aCubePreconsStepHooks.end ?? []),
      ...(pareto33aClassicStandardUnlocksStepHooks.end ?? []),
      ...(pareto37dModernClassicsStepHooks.end ?? []),
      ...(pareto43bCommanderWave4StepHooks.end ?? []),
      ...(pareto44bVintageCubeStepHooks.end ?? []),
      ...(pareto45aRgdCloseStepHooks.end ?? []),
    ],
    cleanup: [...(wave22LegacyCubeStepHooks.cleanup ?? [])],
  };
  return stepEntryHooks;
}
