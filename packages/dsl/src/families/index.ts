/**
 * The registry of effect families: the one shared file a new family touches.
 *
 * A family is a file in this directory that exports one or more
 * `defineEffectKind` declarations. To add one, create its file and append two
 * lines here: its import, and its name at the end of `EFFECT_FAMILIES`. The
 * shared files read what this module derives:
 *
 * - `effects.ts` appends `FAMILY_EFFECT_OPTIONS` to the card-effect union and
 *   `FAMILY_LISTINGS` to its capability lists;
 * - `oracle.ts` sends a family effect to `renderFamilyEffect`;
 * - `validate/effects.ts` spreads `FAMILY_RULES` into `EFFECT_RULES`;
 * - `effect-capabilities.ts` spreads `FAMILY_CAPABILITIES` into its table.
 *
 * Each of those tables is still total over `AnyEffectKind`, and
 * `AnyEffectKind` is read off the union this registry feeds, so a kind that a
 * family declares and a table cannot find is a compile error exactly where it
 * was before. What moved is who writes the row, not whether one is required.
 *
 * Order is part of the contract. The options join the union in registry order,
 * at the one spread in `cardEffectOptions`, and `@mtg/llm` hashes the JSON
 * Schema of that union into its fixture keys. Append; never insert.
 *
 * This module imports no shared module that reaches `effects.ts` at run time,
 * so `effects.ts` can import it. A declaration's schema reaches only leaf
 * modules (`targets`, `card-filter`, ...).
 */
import type { core, ZodLiteral, ZodNumber, ZodObject, ZodString, ZodType } from 'zod';
import type { CounterKind, CounterKindSchema } from '../counters';
import type { TargetSpec, TargetSpecSchema } from '../targets';
import type { Color, ColorSchema } from '../vocabulary';
import type { EffectKindListings, EffectKindRules, EffectRenderContext } from './family';
import { adjustEachCounterKindFamily } from './adjust-each-counter-kind';
import { castCopiesOfCardsExiledFamily } from './cast-copies-of-exiled-cards';
import { chooseFromRevealedHandFamily } from './choose-from-revealed-hand';
import { chooseUpToOneDestroyRestFamily } from './choose-up-to-one-destroy-rest';
import { deflectNextDamageFamily } from './deflect-next-damage';
import { delayedDeathLifeGainFamily } from './delayed-death-life-gain';
import { delayedLifeGainLossFamily } from './delayed-life-gain-loss';
import { destroyBlockingGrantBlockedTrampleFamily } from './destroy-blocking-grant-blocked-trample';
import { destroyCreaturesAndAttachedFamily } from './destroy-creatures-and-attached';
import { destroyIfCounterCreateTokenFamily } from './destroy-if-counter-create-token';
import { doubleEachCounterKindFamily } from './double-each-counter-kind';
import { exileAndReturnSelfTransformedFamily } from './exile-and-return-self-transformed';
import { exileHandsAndGraveyardsFamily } from './exile-hands-and-graveyards';
import { exileSelfReturnAttackingFamily } from './exile-self-return-attacking';
import { exileTopCastUpToXFreeFamily } from './exile-top-cast-up-to-x-free';
import { lookAtFamily } from './look-at';
import { mayDrawThenDiscardFamily } from './may-draw-then-discard';
import { mustBeBlockedByAllThisTurnFamily } from './must-be-blocked-by-all';
import { playTargetFromGraveyardFamily } from './play-target-from-graveyard';
import { putCreatureFromHandFamily } from './put-creature-from-hand';
import { putLinkedExileCreatureFamily } from './put-linked-exile-creature';
import { removeCountersFamily } from './remove-counters';
import { returnRandomCreatureTemporaryFamily } from './return-random-creature-temporary';
import { returnEnchantedCardToHandFamily } from './return-enchanted-card-to-hand';
import { switchPtUntilEotFamily } from './switch-pt-until-eot';
import { revealTopCardPutLandOntoBattlefieldOtherwiseHandFamily } from './reveal-top-to-battlefield-if-land-else-hand';
import { revealTopPutCreaturesFamily } from './reveal-top-put-creatures';
import { shuffleTargetGraveyardFamily } from './shuffle-target-graveyard';
import { getEnergyFamily } from './get-energy';
import { payEnergyFamily } from './pay-energy';
import { becomeArtifactCreatureFamily } from './become-artifact-creature';
import { becomeChosenBasicLandTypeFamily } from './become-chosen-basic-land-type';
import { exileTopFaceDownFamily } from './exile-top-face-down';
import { grantCastFromGraveyardThisTurnFamily } from './grant-cast-from-graveyard-this-turn';
import { grantLandwalkFamily } from './grant-landwalk';
import { payXRevealMatchingFamily } from './pay-x-reveal-matching';
import { wave17fM10LimitedFamily } from './wave17f-m10-limited';
import { setControlledCreaturesBasePtAndAllTypesFamily } from './set-controlled-creatures-base-pt-and-all-types';
import { wave19aSomLimitedFamily } from './wave19a-som-limited';
import { wave19bNphLimitedFamily } from './wave19b-nph-limited';
import { wave18dM14LimitedFamily } from './wave18d-m14-limited';
import { wave18eThsFamily } from './wave18e-ths';
import { wave20aDkaEffectsFamily } from './wave20a-dka-effects';
import { domMechanicsFamily } from './dom-mechanics';
import { wave20hIsdLimitedFamily } from './wave20h-isd-limited';
import { wave20iOriLimitedFamily } from './wave20i-ori-limited';
import { wave20jKldAerLimitedFamily } from './wave20j-kld-aer-limited';
import { wave20kLrwLimitedFamily } from './wave20k-lrw-limited';
import { revealUntilLandsAndMillFamily } from './reveal-until-lands-and-mill';
import { wheelDiscardAndDrawGreatestFamily } from './wheel-discard-and-draw-greatest';
import { moveCountersFamily } from './move-counters';
import { gtcGeneralEffectsFamily } from './gtc-general-effects';
import { gtcRareEffectsFamily } from './gtc-rare-effects';
import { wave20eXlnFamily } from './wave20e-xln';
import { tokenCopyFamily } from './token-copy';
import { delayedResolutionsFamily } from './delayed-resolutions';
import { graveyardLibraryActionsFamily } from './graveyard-library-actions';
import { combatAndStackActionsFamily } from './combat-and-stack-actions';
import { pareto22cKeywordCostsFamily } from './pareto22c-keyword-costs';
import { pareto22aBattleboxFamily } from './pareto22a-battlebox';
import { pareto23bBattleboxFamily } from './pareto23b-battlebox';
import { pareto23cTokensMonarchFamily } from './pareto23c-tokens-monarch';
import { pareto23dLandsFamily } from './pareto23d-lands';
import { pareto23eCommanderStartersFamily } from './pareto23e-commander-starters';
import { pareto24aSearchLookFamily } from './pareto24a-search-look';
import { pareto24bRemovalCounterFamily } from './pareto24b-removal-counter';
import { pareto24cKeywordsFamily } from './pareto24c-keywords';
import { pareto25aLandsFamily } from './pareto25a-lands';
import { pareto25bTransformFamily } from './pareto25b-transform';
import { pareto25cModalModifiersFamily } from './pareto25c-modal-modifiers';
import { pareto26aCloseLimitedFamily } from './pareto26a-close-limited';
import { pareto26bAurasEquipmentFamily } from './pareto26b-auras-equipment';
import { pareto26cTokensManaFamily } from './pareto26c-tokens-mana';
import { pareto26dCommanderKeywordsFamily } from './pareto26d-commander-keywords';
import { pareto27aModalRemovalFamily } from './pareto27a-modal-removal';
import { pareto27bTriggersSplitFamily } from './pareto27b-triggers-split';
import { pareto27cEldraziClassFamily } from './pareto27c-eldrazi-class';
import { pareto28aCloseLimitedFamily } from './pareto28a-close-limited';
import { pareto28bActivatedImpulseFamily } from './pareto28b-activated-impulse';
import { pareto28cSuspendRingLandsFamily } from './pareto28c-suspend-ring-lands';
import { pareto29aTokensManaFamily } from './pareto29a-tokens-mana';
import { pareto30aScdCommanderFamily } from './pareto30a-scd-commander';
import { akhHouClosureFamily } from './akh-hou-closure';
import { pareto29bAurasEquipmentFamily } from './pareto29b-auras-equipment';
import { pareto29cTriggerEventsFamily } from './pareto29c-trigger-events';
import { pareto29dBattlesSpeedFlashbackFamily } from './pareto29d-battles-speed-flashback';
import { cmdElvenPlunderFamily } from './cmd-elven-plunder';
import { pareto31aCubePreconsFamily } from './pareto31a-cube-precons';
import { pareto32aTriggerEventsFamily } from './pareto32a-trigger-events';
import { pareto32cCloseJouCdaFamily } from './pareto32c-close-jou-cda';
import { pareto32bTokenActivatedFamily } from './pareto32b-token-activated';
import { pareto33aClassicStandardUnlocksFamily } from './pareto33a-classic-standard-unlocks';
import { pareto33bCombatStaticFamily } from './pareto33b-combat-static';
import { pareto33cSearchModalFamily } from './pareto33c-search-modal';
import { pareto34aTriggerStepFamily } from './pareto34a-trigger-step';
import { pareto34bAttachmentAuraFamily } from './pareto34b-attachment-aura';
import { pareto34cTriggerEntryFamily } from './pareto34c-trigger-entry';
import { pareto34dModalEquipmentFamily } from './pareto34d-modal-equipment';
import { pareto35aTriggerEventsFamily } from './pareto35a-trigger-events';
import { pareto35bTokenCreateFamily } from './pareto35b-token-create';
import { pareto35cAbilityActivatedFamily } from './pareto35c-ability-activated';
import { pareto35dMechanicsPackFamily } from './pareto35d-mechanics-pack';
import { pareto36aTriggerEventFamily } from './pareto36a-trigger-event';
import { pareto36bTokenCreateFamily } from './pareto36b-token-create';
import { pareto36cAbilityActivatedFamily } from './pareto36c-ability-activated';
import { pareto36dAuraStepEntryFamily } from './pareto36d-aura-step-entry';
import { pareto37aTopBlockersFamily } from './pareto37a-top-blockers';
import { pareto37cClassicMatchupsFamily } from './pareto37c-classic-matchups';
import { pareto37bTokenAbilityFamily } from './pareto37b-token-ability';
import { pareto37dModernClassicsFamily } from './pareto37d-modern-classics';
import { pareto38cAttachmentAuraFamily } from './pareto38c-attachment-aura';
import { pareto38aTriggerEventFamily } from './pareto38a-trigger-event';
import { pareto38bTokenCreateFamily } from './pareto38b-token-create';
import { pareto39aTriggerEntryFamily } from './pareto39a-trigger-entry';
import { pareto39bTriggerStepFamily } from './pareto39b-trigger-step';
import { pareto39cChoiceModalFamily } from './pareto39c-choice-modal';
import { pareto40aTriggerEventFamily } from './pareto40a-trigger-event';
import { pareto40bActivatedAndTokensFamily } from './pareto40b-activated-and-tokens';
import { pareto40cSetClosureFamily } from './pareto40c-set-closure';
import { pareto41bTokensAbilitiesFamily } from './pareto41b-tokens-abilities';
import { pareto41aTriggerFamily } from './pareto41a-triggers';
import { wave21CommanderPreconsFamily } from './wave21-commander-precons';
import { wave21KldAerFamily } from './wave21-kld-aer';
import { pareto42CoverageFamily } from './pareto42-coverage';
import { wave22CommanderPreconsFamily } from './wave22-commander-precons';
import { wave22LegacyCubeFamily } from './wave22-legacy-cube';
import { pareto43bCommanderWave4Family } from './pareto43b-commander-wave4';
import { pareto43aDgmLegacyFamily } from './pareto43a-dgm-legacy';
import { pareto43cTriggerEventFamily } from './pareto43c-trigger-event';
import { pareto43dTokenActivatedFamily } from './pareto43d-token-activated';
import { pareto44aRavnicaRgdFamily } from './pareto44a-ravnica-rgd';
import { pareto44bVintageCubeFamily } from './pareto44b-vintage-cube';
import { pareto44cCommanderWave5Family } from './pareto44c-commander-wave5';
import { pareto44dPauperGlobalFamily } from './pareto44d-pauper-global';
import { pareto45aRgdCloseFamily } from './pareto45a-rgd-close';
import { pareto45bVintageCubeCloseFamily } from './pareto45b-vintage-cube-close';
import { pareto45cCommanderWave6Family } from './pareto45c-commander-wave6';
import { pareto45dPauperGlobalFamily } from './pareto45d-pauper-global';

/**
 * Registration order is union order. The three below were listed in `effects.ts`
 * in this order before families existed.
 */
export const EFFECT_FAMILIES = [
  exileHandsAndGraveyardsFamily,
  chooseFromRevealedHandFamily,
  castCopiesOfCardsExiledFamily,
  removeCountersFamily,
  adjustEachCounterKindFamily,
  doubleEachCounterKindFamily,
  exileAndReturnSelfTransformedFamily,
  revealTopCardPutLandOntoBattlefieldOtherwiseHandFamily,
  getEnergyFamily,
  payEnergyFamily,
  becomeArtifactCreatureFamily,
  exileTopFaceDownFamily,
  payXRevealMatchingFamily,
  putLinkedExileCreatureFamily,
  putCreatureFromHandFamily,
  playTargetFromGraveyardFamily,
  delayedLifeGainLossFamily,
  mayDrawThenDiscardFamily,
  wave17fM10LimitedFamily,
  becomeChosenBasicLandTypeFamily,
  grantLandwalkFamily,
  setControlledCreaturesBasePtAndAllTypesFamily,
  grantCastFromGraveyardThisTurnFamily,
  wave19aSomLimitedFamily,
  wave19bNphLimitedFamily,
  wave18dM14LimitedFamily,
  wave18eThsFamily,
  wave20aDkaEffectsFamily,
  domMechanicsFamily,
  wave20hIsdLimitedFamily,
  wave20iOriLimitedFamily,
  wave20jKldAerLimitedFamily,
  wave20kLrwLimitedFamily,
  revealUntilLandsAndMillFamily,
  wheelDiscardAndDrawGreatestFamily,
  moveCountersFamily,
  gtcGeneralEffectsFamily,
  gtcRareEffectsFamily,
  lookAtFamily,
  mustBeBlockedByAllThisTurnFamily,
  destroyIfCounterCreateTokenFamily,
  revealTopPutCreaturesFamily,
  destroyCreaturesAndAttachedFamily,
  delayedDeathLifeGainFamily,
  chooseUpToOneDestroyRestFamily,
  destroyBlockingGrantBlockedTrampleFamily,
  shuffleTargetGraveyardFamily,
  deflectNextDamageFamily,
  exileTopCastUpToXFreeFamily,
  returnRandomCreatureTemporaryFamily,
  exileSelfReturnAttackingFamily,
  wave20eXlnFamily,
  tokenCopyFamily,
  delayedResolutionsFamily,
  graveyardLibraryActionsFamily,
  combatAndStackActionsFamily,
  returnEnchantedCardToHandFamily,
  switchPtUntilEotFamily,
  pareto22cKeywordCostsFamily,
  pareto22aBattleboxFamily,
  pareto23bBattleboxFamily,
  pareto23cTokensMonarchFamily,
  pareto23dLandsFamily,
  pareto23eCommanderStartersFamily,
  pareto24aSearchLookFamily,
  pareto24bRemovalCounterFamily,
  pareto24cKeywordsFamily,
  pareto25aLandsFamily,
  pareto25bTransformFamily,
  pareto25cModalModifiersFamily,
  pareto26aCloseLimitedFamily,
  pareto26bAurasEquipmentFamily,
  pareto26cTokensManaFamily,
  pareto26dCommanderKeywordsFamily,
  pareto27aModalRemovalFamily,
  pareto27bTriggersSplitFamily,
  pareto27cEldraziClassFamily,
  pareto28aCloseLimitedFamily,
  pareto28bActivatedImpulseFamily,
  pareto28cSuspendRingLandsFamily,
  pareto29aTokensManaFamily,
  pareto30aScdCommanderFamily,
  akhHouClosureFamily,
  pareto29bAurasEquipmentFamily,
  pareto29cTriggerEventsFamily,
  pareto29dBattlesSpeedFlashbackFamily,
  cmdElvenPlunderFamily,
  pareto31aCubePreconsFamily,
  pareto32aTriggerEventsFamily,
  pareto32cCloseJouCdaFamily,
  pareto32bTokenActivatedFamily,
  pareto33aClassicStandardUnlocksFamily,
  pareto33bCombatStaticFamily,
  pareto33cSearchModalFamily,
  pareto34aTriggerStepFamily,
  pareto34bAttachmentAuraFamily,
  pareto34cTriggerEntryFamily,
  pareto34dModalEquipmentFamily,
  pareto35aTriggerEventsFamily,
  pareto35bTokenCreateFamily,
  pareto35cAbilityActivatedFamily,
  pareto35dMechanicsPackFamily,
  pareto36aTriggerEventFamily,
  pareto36bTokenCreateFamily,
  pareto36cAbilityActivatedFamily,
  pareto36dAuraStepEntryFamily,
  pareto37aTopBlockersFamily,
  pareto37cClassicMatchupsFamily,
  pareto37bTokenAbilityFamily,
  pareto37dModernClassicsFamily,
  pareto38cAttachmentAuraFamily,
  pareto38aTriggerEventFamily,
  pareto38bTokenCreateFamily,
  pareto39aTriggerEntryFamily,
  pareto39bTriggerStepFamily,
  pareto39cChoiceModalFamily,
  pareto40aTriggerEventFamily,
  pareto40bActivatedAndTokensFamily,
  pareto40cSetClosureFamily,
  pareto41bTokensAbilitiesFamily,
  pareto41aTriggerFamily,
  wave21CommanderPreconsFamily,
  wave21KldAerFamily,
  pareto42CoverageFamily,
  wave22CommanderPreconsFamily,
  wave22LegacyCubeFamily,
  pareto43bCommanderWave4Family,
  pareto43aDgmLegacyFamily,
  pareto43cTriggerEventFamily,
  pareto43dTokenActivatedFamily,
  pareto44aRavnicaRgdFamily,
  pareto44bVintageCubeFamily,
  pareto44cCommanderWave5Family,
  pareto44dPauperGlobalFamily,
  pareto45aRgdCloseFamily,
  pareto45bVintageCubeCloseFamily,
  pareto45cCommanderWave6Family,
  pareto45dPauperGlobalFamily,
] as const;

type SchemaOf<D> = D extends { readonly schema: infer S } ? S : never;

type SchemaOutput<S> = S extends { readonly _zod: { readonly output: infer E } }
  ? E
  : S extends ZodType<infer E>
    ? E
    : never;

type InferredEffect<D> = D extends { readonly schema: infer S } ? SchemaOutput<S> : never;

type FamilyDeclarationItem = (typeof EFFECT_FAMILIES)[number][number];

type KindOfDeclaration<D> = D extends { readonly schema: infer S }
  ? SchemaOutput<S> extends { readonly kind: infer K extends string }
    ? K
    : never
  : never;

type ZeroFieldFamilyDeclaration = FamilyDeclarationItem extends infer D
  ? D extends { readonly schema: infer S }
    ? SchemaOutput<S> extends infer E
      ? Exclude<keyof E, 'kind'> extends never
        ? D
        : never
      : never
    : never
  : never;

/** Family effect kinds whose schema carries no fields besides `kind`. */
export type ZeroFieldFamilyEffectKind = KindOfDeclaration<ZeroFieldFamilyDeclaration>;

type TargetOnlyFamilyDeclaration = FamilyDeclarationItem extends infer D
  ? D extends { readonly schema: infer S }
    ? SchemaOutput<S> extends infer E
      ? [Exclude<keyof E, 'kind'>] extends ['target']
        ? ['target'] extends [Exclude<keyof E, 'kind'>]
          ? E extends { readonly target: infer T }
            ? [T] extends [TargetSpec]
              ? [TargetSpec] extends [T]
                ? D
                : never
              : never
            : never
          : never
        : never
      : never
    : never
  : never;

/** Family effect kinds whose schema carries only `{ kind, target: TargetSpec }`. */
export type TargetOnlyFamilyEffectKind = KindOfDeclaration<TargetOnlyFamilyDeclaration>;

type ExactOneFieldFamilyDeclaration<Field extends string, T> = FamilyDeclarationItem extends infer D
  ? D extends { readonly schema: infer S }
    ? SchemaOutput<S> extends infer E
      ? [Exclude<keyof E, 'kind'>] extends [Field]
        ? [Field] extends [Exclude<keyof E, 'kind'>]
          ? E extends { readonly [P in Field]: infer V }
            ? [V] extends [T]
              ? [T] extends [V]
                ? D
                : never
              : never
            : never
          : never
        : never
      : never
    : never
  : never;

type ExactFieldTargetFamilyDeclaration<Field extends string, T> = FamilyDeclarationItem extends infer D
  ? D extends { readonly schema: infer S }
    ? SchemaOutput<S> extends infer E
      ? [Exclude<keyof E, 'kind'>] extends [Field | 'target']
        ? [Field | 'target'] extends [Exclude<keyof E, 'kind'>]
          ? E extends { readonly [P in Field]: infer V }
            ? E extends { readonly target: infer Tg }
              ? [V] extends [T]
                ? [T] extends [V]
                  ? [Tg] extends [TargetSpec]
                    ? [TargetSpec] extends [Tg]
                      ? D
                      : never
                    : never
                  : never
                : never
              : never
            : never
          : never
        : never
      : never
    : never
  : never;

type ExactTwoFieldsFamilyDeclaration<
  FieldA extends string,
  TypeA,
  FieldB extends string,
  TypeB,
> = FamilyDeclarationItem extends infer D
  ? D extends { readonly schema: infer S }
    ? SchemaOutput<S> extends infer E
      ? [Exclude<keyof E, 'kind'>] extends [FieldA | FieldB]
        ? [FieldA | FieldB] extends [Exclude<keyof E, 'kind'>]
          ? E extends { readonly [P in FieldA]: infer ValueA }
            ? E extends { readonly [P in FieldB]: infer ValueB }
              ? [ValueA] extends [TypeA]
                ? [TypeA] extends [ValueA]
                  ? [ValueB] extends [TypeB]
                    ? [TypeB] extends [ValueB]
                      ? D
                      : never
                    : never
                  : never
                : never
              : never
            : never
          : never
        : never
      : never
    : never
  : never;

type ExactPowerToughnessTargetFamilyDeclaration = FamilyDeclarationItem extends infer D
  ? D extends { readonly schema: infer S }
    ? SchemaOutput<S> extends infer E
      ? [Exclude<keyof E, 'kind'>] extends ['power' | 'toughness' | 'target']
        ? ['power' | 'toughness' | 'target'] extends [Exclude<keyof E, 'kind'>]
          ? E extends {
              readonly power: infer P;
              readonly toughness: infer To;
              readonly target: infer Tg;
            }
            ? [P] extends [number]
              ? [number] extends [P]
                ? [To] extends [number]
                  ? [number] extends [To]
                    ? [Tg] extends [TargetSpec]
                      ? [TargetSpec] extends [Tg]
                        ? D
                        : never
                      : never
                    : never
                  : never
                : never
              : never
            : never
          : never
        : never
      : never
    : never
  : never;

type CountOnlyFamilyDeclaration = ExactOneFieldFamilyDeclaration<'count', number>;
type AmountOnlyFamilyDeclaration = ExactOneFieldFamilyDeclaration<'amount', number>;
type SubtypeOnlyFamilyDeclaration = ExactOneFieldFamilyDeclaration<'subtype', string>;
type CounterOnlyFamilyDeclaration = ExactOneFieldFamilyDeclaration<'counter', CounterKind>;
type ColorOnlyFamilyDeclaration = ExactOneFieldFamilyDeclaration<'color', Color>;
type AmountTargetFamilyDeclaration = ExactFieldTargetFamilyDeclaration<'amount', number>;
type CountTargetFamilyDeclaration = ExactFieldTargetFamilyDeclaration<'count', number>;
type SubtypeTargetFamilyDeclaration = ExactFieldTargetFamilyDeclaration<'subtype', string>;
type CounterTargetFamilyDeclaration = ExactFieldTargetFamilyDeclaration<'counter', CounterKind>;
type CountCounterFamilyDeclaration = ExactTwoFieldsFamilyDeclaration<'count', number, 'counter', CounterKind>;
type PowerToughnessTargetFamilyDeclaration = ExactPowerToughnessTargetFamilyDeclaration;

/** Family effect kinds whose schema carries only `{ kind, count: number }`. */
export type CountOnlyFamilyEffectKind = KindOfDeclaration<CountOnlyFamilyDeclaration>;
/** Family effect kinds whose schema carries only `{ kind, amount: number }`. */
export type AmountOnlyFamilyEffectKind = KindOfDeclaration<AmountOnlyFamilyDeclaration>;
/** Family effect kinds whose schema carries only `{ kind, subtype: string }`. */
export type SubtypeOnlyFamilyEffectKind = KindOfDeclaration<SubtypeOnlyFamilyDeclaration>;
/** Family effect kinds whose schema carries only `{ kind, counter: CounterKind }`. */
export type CounterOnlyFamilyEffectKind = KindOfDeclaration<CounterOnlyFamilyDeclaration>;
/** Family effect kinds whose schema carries only `{ kind, color: Color }`. */
export type ColorOnlyFamilyEffectKind = KindOfDeclaration<ColorOnlyFamilyDeclaration>;
/** Family effect kinds whose schema carries only `{ kind, amount: number, target: TargetSpec }`. */
export type AmountTargetFamilyEffectKind = KindOfDeclaration<AmountTargetFamilyDeclaration>;
/** Family effect kinds whose schema carries only `{ kind, count: number, target: TargetSpec }`. */
export type CountTargetFamilyEffectKind = KindOfDeclaration<CountTargetFamilyDeclaration>;
/** Family effect kinds whose schema carries only `{ kind, subtype: string, target: TargetSpec }`. */
export type SubtypeTargetFamilyEffectKind = KindOfDeclaration<SubtypeTargetFamilyDeclaration>;
/** Family effect kinds whose schema carries only `{ kind, counter: CounterKind, target: TargetSpec }`. */
export type CounterTargetFamilyEffectKind = KindOfDeclaration<CounterTargetFamilyDeclaration>;
/** Family effect kinds whose schema carries only `{ kind, count: number, counter: CounterKind }`. */
export type CountCounterFamilyEffectKind = KindOfDeclaration<CountCounterFamilyDeclaration>;
/** Family effect kinds whose schema carries only `{ kind, power: number, toughness: number, target: TargetSpec }`. */
export type PowerToughnessTargetFamilyEffectKind = KindOfDeclaration<PowerToughnessTargetFamilyDeclaration>;
type PowerToughnessFamilyDeclaration = ExactTwoFieldsFamilyDeclaration<'power', number, 'toughness', number>;
export type PowerToughnessFamilyEffectKind = KindOfDeclaration<PowerToughnessFamilyDeclaration>;
type LifeLossTargetFamilyDeclaration = ExactFieldTargetFamilyDeclaration<'lifeLoss', number>;
export type LifeLossTargetFamilyEffectKind = KindOfDeclaration<LifeLossTargetFamilyDeclaration>;

type CompactedFamilyDeclaration =
  | ZeroFieldFamilyDeclaration
  | TargetOnlyFamilyDeclaration
  | CountOnlyFamilyDeclaration
  | AmountOnlyFamilyDeclaration
  | SubtypeOnlyFamilyDeclaration
  | CounterOnlyFamilyDeclaration
  | ColorOnlyFamilyDeclaration
  | AmountTargetFamilyDeclaration
  | CountTargetFamilyDeclaration
  | SubtypeTargetFamilyDeclaration
  | CounterTargetFamilyDeclaration
  | CountCounterFamilyDeclaration
  | PowerToughnessTargetFamilyDeclaration
  | PowerToughnessFamilyDeclaration
  | LifeLossTargetFamilyDeclaration;

type CompactedFamilyEffectKind =
  | ZeroFieldFamilyEffectKind
  | TargetOnlyFamilyEffectKind
  | CountOnlyFamilyEffectKind
  | AmountOnlyFamilyEffectKind
  | SubtypeOnlyFamilyEffectKind
  | CounterOnlyFamilyEffectKind
  | ColorOnlyFamilyEffectKind
  | AmountTargetFamilyEffectKind
  | CountTargetFamilyEffectKind
  | SubtypeTargetFamilyEffectKind
  | CounterTargetFamilyEffectKind
  | CountCounterFamilyEffectKind
  | PowerToughnessTargetFamilyEffectKind
  | PowerToughnessFamilyEffectKind
  | LifeLossTargetFamilyEffectKind;

type PayloadFamilyEffectSchema = SchemaOf<Exclude<FamilyDeclarationItem, CompactedFamilyDeclaration>>;
type ZeroFieldFamilyEffectSchema = ZodObject<{ kind: ZodLiteral<ZeroFieldFamilyEffectKind> }, core.$strict>;
type TargetOnlyFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<TargetOnlyFamilyEffectKind>; target: typeof TargetSpecSchema },
  core.$strict
>;
type CountOnlyFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<CountOnlyFamilyEffectKind>; count: ZodNumber },
  core.$strict
>;
type AmountOnlyFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<AmountOnlyFamilyEffectKind>; amount: ZodNumber },
  core.$strict
>;
type SubtypeOnlyFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<SubtypeOnlyFamilyEffectKind>; subtype: ZodString },
  core.$strict
>;
type CounterOnlyFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<CounterOnlyFamilyEffectKind>; counter: typeof CounterKindSchema },
  core.$strict
>;
type ColorOnlyFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<ColorOnlyFamilyEffectKind>; color: typeof ColorSchema },
  core.$strict
>;
type AmountTargetFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<AmountTargetFamilyEffectKind>; amount: ZodNumber; target: typeof TargetSpecSchema },
  core.$strict
>;
type CountTargetFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<CountTargetFamilyEffectKind>; count: ZodNumber; target: typeof TargetSpecSchema },
  core.$strict
>;
type SubtypeTargetFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<SubtypeTargetFamilyEffectKind>; subtype: ZodString; target: typeof TargetSpecSchema },
  core.$strict
>;
type CounterTargetFamilyEffectSchema = ZodObject<
  {
    kind: ZodLiteral<CounterTargetFamilyEffectKind>;
    counter: typeof CounterKindSchema;
    target: typeof TargetSpecSchema;
  },
  core.$strict
>;
type CountCounterFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<CountCounterFamilyEffectKind>; count: ZodNumber; counter: typeof CounterKindSchema },
  core.$strict
>;
type PowerToughnessTargetFamilyEffectSchema = ZodObject<
  {
    kind: ZodLiteral<PowerToughnessTargetFamilyEffectKind>;
    power: ZodNumber;
    toughness: ZodNumber;
    target: typeof TargetSpecSchema;
  },
  core.$strict
>;
type PowerToughnessFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<PowerToughnessFamilyEffectKind>; power: ZodNumber; toughness: ZodNumber },
  core.$strict
>;
type LifeLossTargetFamilyEffectSchema = ZodObject<
  { kind: ZodLiteral<LifeLossTargetFamilyEffectKind>; lifeLoss: ZodNumber; target: typeof TargetSpecSchema },
  core.$strict
>;
/**
 * Collapses uniform-shape family schemas (`{ kind }`, `{ kind, target }`, `{ kind, count }`,
 * `{ kind, amount }`, `{ kind, subtype }`, `{ kind, counter }`, `{ kind, color }`,
 * `{ kind, count, counter }`, `{ kind, power, toughness, target }`, `{ kind, power, toughness }`,
 * `{ kind, lifeLoss, target }`, and `+ target` variants)
 * into single TypeScript union constituents while keeping the runtime Zod option array untouched.
 * TypeScript's `removeSubtypes` throws TS2590 once a union exceeds 1,001 object constituents;
 * collapsing uniform-shape variants preserves exact `kind` checking, excess-property checking,
 * and `EffectOf<K>` narrowing while keeping `Effect` well below that ceiling.
 */
type CompactFamilyEffectSchema =
  | PayloadFamilyEffectSchema
  | ZeroFieldFamilyEffectSchema
  | TargetOnlyFamilyEffectSchema
  | CountOnlyFamilyEffectSchema
  | AmountOnlyFamilyEffectSchema
  | SubtypeOnlyFamilyEffectSchema
  | CounterOnlyFamilyEffectSchema
  | ColorOnlyFamilyEffectSchema
  | AmountTargetFamilyEffectSchema
  | CountTargetFamilyEffectSchema
  | SubtypeTargetFamilyEffectSchema
  | CounterTargetFamilyEffectSchema
  | CountCounterFamilyEffectSchema
  | PowerToughnessTargetFamilyEffectSchema
  | PowerToughnessFamilyEffectSchema
  | LifeLossTargetFamilyEffectSchema;

type FamilyDeclarationByKind = {
  readonly [D in FamilyDeclarationItem as KindOfDeclaration<D>]: D;
};

type RawFamilyEffect = InferredEffect<FamilyDeclarationItem>;

/** Every effect a registered family declares. */
export type FamilyEffect =
  | Exclude<RawFamilyEffect, { readonly kind: CompactedFamilyEffectKind }>
  | { readonly kind: ZeroFieldFamilyEffectKind }
  | { readonly kind: TargetOnlyFamilyEffectKind; readonly target: TargetSpec }
  | { readonly kind: CountOnlyFamilyEffectKind; readonly count: number }
  | { readonly kind: AmountOnlyFamilyEffectKind; readonly amount: number }
  | { readonly kind: SubtypeOnlyFamilyEffectKind; readonly subtype: string }
  | { readonly kind: CounterOnlyFamilyEffectKind; readonly counter: CounterKind }
  | { readonly kind: ColorOnlyFamilyEffectKind; readonly color: Color }
  | { readonly kind: AmountTargetFamilyEffectKind; readonly amount: number; readonly target: TargetSpec }
  | { readonly kind: CountTargetFamilyEffectKind; readonly count: number; readonly target: TargetSpec }
  | { readonly kind: SubtypeTargetFamilyEffectKind; readonly subtype: string; readonly target: TargetSpec }
  | {
      readonly kind: CounterTargetFamilyEffectKind;
      readonly counter: CounterKind;
      readonly target: TargetSpec;
    }
  | { readonly kind: CountCounterFamilyEffectKind; readonly count: number; readonly counter: CounterKind }
  | {
      readonly kind: PowerToughnessTargetFamilyEffectKind;
      readonly power: number;
      readonly toughness: number;
      readonly target: TargetSpec;
    }
  | { readonly kind: PowerToughnessFamilyEffectKind; readonly power: number; readonly toughness: number }
  | { readonly kind: LifeLossTargetFamilyEffectKind; readonly lifeLoss: number; readonly target: TargetSpec };
export type FamilyEffectKind = RawFamilyEffect['kind'];

type FamilyEffectByKind = {
  readonly [E in RawFamilyEffect as E['kind']]: E;
};

const DECLARATIONS: readonly FamilyDeclarationItem[] = EFFECT_FAMILIES.flat();

/** The schema options a card's own effect list may print, in registry order. */
export const FAMILY_EFFECT_OPTIONS = DECLARATIONS.map(
  (declaration) => declaration.schema,
) as unknown as readonly [CompactFamilyEffectSchema, ...CompactFamilyEffectSchema[]];

function kindOf(declaration: FamilyDeclarationItem): FamilyEffectKind {
  // A declaration's schema is a strict object with a literal `kind`; the shape
  // is read once at load, where a family that breaks it fails at import.
  const kind = (declaration.schema as unknown as { shape: { kind: { value: unknown } } }).shape.kind.value;
  if (typeof kind !== 'string') throw new Error('an effect family declared a schema without a literal kind');
  return kind as FamilyEffectKind;
}

/** Targeting legality and parameter checks, keyed by kind, for `EFFECT_RULES`. */
export const FAMILY_RULES = Object.fromEntries(
  DECLARATIONS.map((declaration) => [kindOf(declaration), declaration.rules]),
) as { readonly [K in FamilyEffectKind]: EffectKindRules<FamilyEffectByKind[K]> };

/** The capability rows, keyed by kind, for `EFFECT_CAPABILITIES`. */
export const FAMILY_CAPABILITIES = Object.fromEntries(
  DECLARATIONS.map((declaration) => [kindOf(declaration), declaration.capability]),
) as { readonly [K in FamilyEffectKind]: FamilyDeclarationByKind[K]['capability'] };

export const FAMILY_KINDS: readonly FamilyEffectKind[] = DECLARATIONS.map((declaration) =>
  kindOf(declaration),
);

const BY_KIND = new Map(DECLARATIONS.map((declaration) => [kindOf(declaration), declaration] as const));

/** The kinds that declared themselves members of each list `effects.ts` keeps by hand. */
export const FAMILY_LISTINGS: { readonly [L in keyof EffectKindListings]-?: readonly FamilyEffectKind[] } = {
  targetCount: FAMILY_KINDS.filter((_, i) => DECLARATIONS[i]?.listings?.targetCount === true),
  anyNumberTarget: FAMILY_KINDS.filter((_, i) => DECLARATIONS[i]?.listings?.anyNumberTarget === true),
  sourceBody: FAMILY_KINDS.filter((_, i) => DECLARATIONS[i]?.listings?.sourceBody === true),
  mana: FAMILY_KINDS.filter((_, i) => DECLARATIONS[i]?.listings?.mana === true),
};

export function isFamilyEffect<E extends { readonly kind: string }>(
  effect: E,
): effect is Extract<E, { readonly kind: FamilyEffectKind }> {
  return Object.hasOwn(FAMILY_RULES, effect.kind);
}

export function renderFamilyEffect(effect: FamilyEffect, ctx: EffectRenderContext): string {
  const declaration = BY_KIND.get(effect.kind);
  if (declaration === undefined) throw new Error(`no effect family declares ${effect.kind}`);
  return (declaration.render as (e: FamilyEffect, c: EffectRenderContext) => string)(effect, ctx);
}
