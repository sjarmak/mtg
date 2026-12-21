/**
 * Turns a partial deck-build config into a whole, validated one.
 *
 * It lives apart from `config.ts` so the two config modules do not import each
 * other (mtg-lab issue 297): `config-unknown-keys.ts` derives the admissible
 * key set from the defaults in `config.ts`, and this module is the one caller
 * of that check, so the defaults, the key check and the resolver now form a
 * line rather than a loop.
 */
import type { AnyEffectKind, KeywordAbility } from '@mtg/dsl';
import {
  ALL_EFFECT_KINDS,
  CARD_KINDS,
  EFFECT_SCOPES,
  KEYWORD_ABILITY_KINDS,
  KEYWORDS,
  STATIC_SCOPES,
  TriggerConditionSchema,
} from '@mtg/dsl';
import type {
  CardScoreWeights,
  CardScoreWeightsInput,
  DeckBuildConfig,
  DeckBuildConfigInput,
  EffectWeight,
  KeywordAbilityWeight,
  ManaBaseConfig,
} from './config';
import {
  DEFAULT_CURVE_PRIORITY,
  DEFAULT_DECK_BUILD_CONFIG,
  DEFAULT_MANA_BASE_CONFIG,
  DEFAULT_SCORE_WEIGHTS,
  DEFAULT_TARGET_CURVE,
  spellCount,
} from './config';
import { checkUnknownConfigKeys } from './config-unknown-keys';
import { normalizeExternalRatings } from './evaluate';
import type { CurveBucket, CurveHistogram } from './curve-bucket';
import { CURVE_BUCKETS, curveTotal } from './curve-bucket';

function mergeNumberRecord<K extends string>(
  base: Readonly<Record<K, number>>,
  keys: readonly K[],
  override: Partial<Record<K, number>> | undefined,
): Readonly<Record<K, number>> {
  if (override === undefined) return base;
  const merged = {} as Record<K, number>;
  for (const key of keys) {
    const value = override[key];
    merged[key] = value ?? base[key];
  }
  return merged;
}

/**
 * An override replaces a primitive's whole price rather than half of it.
 *
 * `mergeNumberRecord`'s per-key merge is wrong here for the reason
 * `exileTarget` states in the table above: a base and a rate are two halves of
 * one decision, and a caller who moves one without the other has silently
 * repriced the card. Stating both is the cost of overriding either.
 */
function mergeEffectValue(
  base: Readonly<Record<AnyEffectKind, EffectWeight>>,
  override: Partial<Record<AnyEffectKind, EffectWeight>> | undefined,
): Readonly<Record<AnyEffectKind, EffectWeight>> {
  if (override === undefined) return base;
  const merged = {} as Record<AnyEffectKind, EffectWeight>;
  for (const kind of ALL_EFFECT_KINDS) {
    merged[kind] = override[kind] ?? base[kind];
  }
  return merged;
}

/**
 * A keyword ability's override replaces its whole price, for
 * `mergeEffectValue`'s reason and one more of its own.
 *
 * `KeywordAbilityWeight`'s three parts are three halves of one decision the way
 * `EffectWeight`'s two are, and a per-key merge would let a caller move
 * `doubleStrike`'s `perPower` while `flat` kept paying `firstStrike`'s base.
 * The extra reason is that the parts are not independent even in principle: a
 * row that states `bodyShare` states `perPower: 0` *because* the ability scales
 * on survival rather than on combat, and a merge that carried a stale
 * `perPower` through would price it on both at once.
 */
function mergeKeywordAbilityValue(
  base: Readonly<Record<KeywordAbility['kind'], KeywordAbilityWeight>>,
  override: Partial<Record<KeywordAbility['kind'], KeywordAbilityWeight>> | undefined,
): Readonly<Record<KeywordAbility['kind'], KeywordAbilityWeight>> {
  if (override === undefined) return base;
  const merged = {} as Record<KeywordAbility['kind'], KeywordAbilityWeight>;
  for (const kind of KEYWORD_ABILITY_KINDS) {
    merged[kind] = override[kind] ?? base[kind];
  }
  return merged;
}

function mergeCurve(base: CurveHistogram, override: Partial<CurveHistogram> | undefined): CurveHistogram {
  if (override === undefined) return base;
  const merged = {} as Record<CurveBucket, number>;
  for (const bucket of CURVE_BUCKETS) {
    merged[bucket] = override[bucket] ?? base[bucket];
  }
  return merged;
}

function mergeWeights(overrides: CardScoreWeightsInput | undefined): CardScoreWeights {
  const base = DEFAULT_SCORE_WEIGHTS;
  if (overrides === undefined) return base;
  return {
    creaturePremium: overrides.creaturePremium ?? base.creaturePremium,
    creatureStatBaselinePerMana: overrides.creatureStatBaselinePerMana ?? base.creatureStatBaselinePerMana,
    creaturePowerWeight: overrides.creaturePowerWeight ?? base.creaturePowerWeight,
    creatureToughnessWeight: overrides.creatureToughnessWeight ?? base.creatureToughnessWeight,
    keywordBase: mergeNumberRecord(base.keywordBase, KEYWORDS, overrides.keywordBase),
    keywordPowerScale: mergeNumberRecord(base.keywordPowerScale, KEYWORDS, overrides.keywordPowerScale),
    keywordAbilityValue: mergeKeywordAbilityValue(base.keywordAbilityValue, overrides.keywordAbilityValue),
    effectValue: mergeEffectValue(base.effectValue, overrides.effectValue),
    removalPremium: overrides.removalPremium ?? base.removalPremium,
    removalPremiumActivatedScale: overrides.removalPremiumActivatedScale ?? base.removalPremiumActivatedScale,
    removalDamageFloor: overrides.removalDamageFloor ?? base.removalDamageFloor,
    spellManaPenaltyPerMana: overrides.spellManaPenaltyPerMana ?? base.spellManaPenaltyPerMana,
    instantSpeedPremium: overrides.instantSpeedPremium ?? base.instantSpeedPremium,
    vanillaArtifactBaseline: overrides.vanillaArtifactBaseline ?? base.vanillaArtifactBaseline,
    staticScopeReach: mergeNumberRecord(base.staticScopeReach, STATIC_SCOPES, overrides.staticScopeReach),
    effectScopeReach: mergeNumberRecord(base.effectScopeReach, EFFECT_SCOPES, overrides.effectScopeReach),
    computedAmountAssumption: overrides.computedAmountAssumption ?? base.computedAmountAssumption,
    staticSubtypeReachFactor: overrides.staticSubtypeReachFactor ?? base.staticSubtypeReachFactor,
    protectionLiveBodyShare: overrides.protectionLiveBodyShare ?? base.protectionLiveBodyShare,
    enabledWhileFactor: overrides.enabledWhileFactor ?? base.enabledWhileFactor,
    battleBackFaceFactor: overrides.battleBackFaceFactor ?? base.battleBackFaceFactor,
    costReductionCastShare: mergeNumberRecord(
      base.costReductionCastShare,
      CARD_KINDS,
      overrides.costReductionCastShare,
    ),
    restrictedTargetFactor: overrides.restrictedTargetFactor ?? base.restrictedTargetFactor,
    tolledSpellFactor: overrides.tolledSpellFactor ?? base.tolledSpellFactor,
    heldTapFactor: overrides.heldTapFactor ?? base.heldTapFactor,
    triggerFireCount: mergeNumberRecord(
      base.triggerFireCount,
      TriggerConditionSchema.options,
      overrides.triggerFireCount,
    ),
    activationUseCount: overrides.activationUseCount ?? base.activationUseCount,
    activationTapFactor: overrides.activationTapFactor ?? base.activationTapFactor,
    sacrificeSelfUseCap: overrides.sacrificeSelfUseCap ?? base.sacrificeSelfUseCap,
    activationCostPerMana: overrides.activationCostPerMana ?? base.activationCostPerMana,
    equipHostCount: overrides.equipHostCount ?? base.equipHostCount,
    auraCombatDenialShare: overrides.auraCombatDenialShare ?? base.auraCombatDenialShare,
    combatDenialReferencePower: overrides.combatDenialReferencePower ?? base.combatDenialReferencePower,
    auraControlMultiple: overrides.auraControlMultiple ?? base.auraControlMultiple,
    planeswalkerActivations: overrides.planeswalkerActivations ?? base.planeswalkerActivations,
    formatMedianRounds: overrides.formatMedianRounds ?? base.formatMedianRounds,
    topEndReachability: overrides.topEndReachability ?? base.topEndReachability,
    removalSaturation: overrides.removalSaturation ?? base.removalSaturation,
  };
}

function mergeManaBase(overrides: Partial<ManaBaseConfig> | undefined): ManaBaseConfig {
  const base = DEFAULT_MANA_BASE_CONFIG;
  if (overrides === undefined) return base;
  return {
    pipWeightByManaValue: overrides.pipWeightByManaValue ?? base.pipWeightByManaValue,
    minSourcesPerColor: overrides.minSourcesPerColor ?? base.minSourcesPerColor,
    colorFloorShareThreshold: overrides.colorFloorShareThreshold ?? base.colorFloorShareThreshold,
    castabilityTarget: overrides.castabilityTarget ?? base.castabilityTarget,
    openingHandSize: overrides.openingHandSize ?? base.openingHandSize,
    onThePlay: overrides.onThePlay ?? base.onThePlay,
  };
}

/**
 * Merges overrides onto the defaults and validates the result.
 *
 * Config is a boundary: a target curve that does not sum to the spell count, or
 * a priority list that skips a bucket, would silently produce a mis-shaped deck,
 * so both fail loudly here instead. The key set is part of that boundary and
 * used not to be — an override this function does not read was simply never
 * read, which is the one failure that returns the answer a null result looks
 * like. `checkUnknownConfigKeys` refuses it by name, and names the real path
 * when the key belongs somewhere else in the config.
 */
export function resolveConfig(input: DeckBuildConfigInput = {}): DeckBuildConfig {
  checkUnknownConfigKeys(input);
  const config: DeckBuildConfig = {
    deckSize: input.deckSize ?? DEFAULT_DECK_BUILD_CONFIG.deckSize,
    landCount: input.landCount ?? DEFAULT_DECK_BUILD_CONFIG.landCount,
    minCreatures: input.minCreatures ?? DEFAULT_DECK_BUILD_CONFIG.minCreatures,
    copyLimit: input.copyLimit ?? DEFAULT_DECK_BUILD_CONFIG.copyLimit,
    targetCurve: mergeCurve(DEFAULT_TARGET_CURVE, input.targetCurve),
    curvePriority: input.curvePriority ?? DEFAULT_CURVE_PRIORITY,
    weights: mergeWeights(input.weights),
    manaBase: mergeManaBase(input.manaBase),
    set: input.set ?? null,
    externalRatings: normalizeExternalRatings(input.externalRatings),
  };

  if (!Number.isInteger(config.deckSize) || config.deckSize <= 0) {
    throw new Error(`deckBuild config: deckSize must be a positive integer, got ${config.deckSize}`);
  }
  if (!Number.isInteger(config.landCount) || config.landCount < 0) {
    throw new Error(`deckBuild config: landCount must be a non-negative integer, got ${config.landCount}`);
  }
  const spells = spellCount(config);
  if (spells <= 0) {
    throw new Error(
      `deckBuild config: landCount ${config.landCount} leaves no room for spells in a ${config.deckSize}-card deck`,
    );
  }
  const curveSum = curveTotal(config.targetCurve);
  if (curveSum !== spells) {
    throw new Error(
      `deckBuild config: targetCurve sums to ${curveSum} but the deck needs ${spells} spells; supply a matching targetCurve`,
    );
  }
  if (!Number.isInteger(config.minCreatures) || config.minCreatures < 0 || config.minCreatures > spells) {
    throw new Error(
      `deckBuild config: minCreatures must be an integer in [0, ${spells}], got ${config.minCreatures}`,
    );
  }
  if (config.copyLimit !== null && (!Number.isInteger(config.copyLimit) || config.copyLimit < 1)) {
    throw new Error(
      `deckBuild config: copyLimit must be null or a positive integer, got ${String(config.copyLimit)}`,
    );
  }
  const missingBuckets = CURVE_BUCKETS.filter((bucket) => !config.curvePriority.includes(bucket));
  if (missingBuckets.length > 0) {
    throw new Error(
      `deckBuild config: curvePriority must list every bucket; missing ${missingBuckets.join(', ')}`,
    );
  }
  if (config.manaBase.pipWeightByManaValue.length === 0) {
    throw new Error('deckBuild config: pipWeightByManaValue must have at least one entry');
  }
  if (config.manaBase.castabilityTarget <= 0 || config.manaBase.castabilityTarget > 1) {
    throw new Error(
      `deckBuild config: castabilityTarget must be in (0, 1], got ${config.manaBase.castabilityTarget}`,
    );
  }
  if (!Number.isInteger(config.manaBase.openingHandSize) || config.manaBase.openingHandSize < 0) {
    throw new Error(
      `deckBuild config: openingHandSize must be a non-negative integer, got ${config.manaBase.openingHandSize}`,
    );
  }
  return config;
}
