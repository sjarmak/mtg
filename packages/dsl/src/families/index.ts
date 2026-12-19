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
import type { core, ZodLiteral, ZodObject, ZodType } from 'zod';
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
] as const;

type SchemaOf<D> = D extends { readonly schema: infer S } ? S : never;

type InferredEffect<D> = D extends { readonly schema: ZodType<infer E> } ? E : never;

type FamilyDeclarationItem = (typeof EFFECT_FAMILIES)[number][number];

type KindOfDeclaration<D> = D extends { readonly schema: ZodType<{ readonly kind: infer K extends string }> }
  ? K
  : never;

type ZeroFieldFamilyDeclaration = FamilyDeclarationItem extends infer D
  ? D extends { readonly schema: ZodType<infer E> }
    ? Exclude<keyof E, 'kind'> extends never
      ? D
      : never
    : never
  : never;

/** Family effect kinds whose schema carries no fields besides `kind`. */
export type ZeroFieldFamilyEffectKind = KindOfDeclaration<ZeroFieldFamilyDeclaration>;

type PayloadFamilyEffectSchema = SchemaOf<Exclude<FamilyDeclarationItem, ZeroFieldFamilyDeclaration>>;
type ZeroFieldFamilyEffectSchema = ZodObject<{ kind: ZodLiteral<ZeroFieldFamilyEffectKind> }, core.$strict>;
/**
 * Collapses zero-field `{ kind: '...' }` family schemas into one TypeScript
 * union constituent while keeping the runtime Zod option array untouched.
 * TypeScript's `removeSubtypes` throws TS2590 once a union exceeds 1,001
 * object constituents; collapsing zero-field variants preserves exact `kind`
 * checking, excess-property checking, and `EffectOf<K>` narrowing while
 * keeping `Effect` well below that ceiling.
 */
type CompactFamilyEffectSchema = PayloadFamilyEffectSchema | ZeroFieldFamilyEffectSchema;

type FamilyDeclarationByKind = {
  readonly [D in FamilyDeclarationItem as KindOfDeclaration<D>]: D;
};

type RawFamilyEffect = InferredEffect<FamilyDeclarationItem>;

/** Every effect a registered family declares. */
export type FamilyEffect =
  | Exclude<RawFamilyEffect, { readonly kind: ZeroFieldFamilyEffectKind }>
  | { readonly kind: ZeroFieldFamilyEffectKind };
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
