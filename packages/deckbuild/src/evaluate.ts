/**
 * The card-evaluation function.
 *
 * Deliberately transparent: every card's score decomposes into named
 * components, and every component comes from a named weight in
 * `CardScoreWeights`. `evaluateCard` is a pure function of (card, weights), so
 * two runs over the same pool always produce the same ordering, and a
 * disagreement with the later LLM tier can be attributed to a specific weight.
 */
import type {
  Ability,
  ActivatedAbility,
  AnyEffectKind,
  Aura,
  AuraModification,
  BasicLandType,
  Card,
  Color,
  ComputedAmount,
  Condition,
  Effect,
  EffectOf,
  EffectScope,
  GrantableKeyword,
  Keyword,
  KeywordAbility,
  LoyaltyAbility,
  Modes,
  PlaneswalkerCard,
  PermanentTally,
  ProtectionQuality,
  PumpAmount,
  SacrificeOther,
  StaticModification,
  TargetFilter,
  TokenSpec,
} from '@mtg/dsl';
import {
  ALL_EFFECT_KINDS,
  amountOrAssume,
  assertNever,
  cardManaValue,
  COLORS,
  colorsFromCost,
  counterGrantedKeywords,
  counterStatBonus,
  hasAbilityEffects,
  hasTarget,
  isAttachingAbility,
  isAuraCard,
  isBasicLand,
  isCreature,
  isCreatureTokenSpec,
  isGrantableKeywordAbilityKind,
  isLand,
  isLiteralAmount,
  isLoyaltyAbility,
  isPlaneswalker,
  isRateAmount,
  isStaticAuraModification,
  isVariableLoyaltyCost,
  manaValue,
  printedEntryReplacement,
  sortColors,
  targetFilterIsEmpty,
  tokenAbilities,
  transformedBackFaceOf,
} from '@mtg/dsl';
import type { CardScoreWeights, EffectWeight, ExternalRatings, ExternalRatingsInput } from './config';
import type { CurveBucket } from './curve-bucket';
import { curveBucket } from './curve-bucket';
import type { DeckContext, SubtypeBody } from './deck-context';
import {
  conditionSupply,
  counterSupply,
  creatureBodies,
  expectedBestDrawnBody,
  expectedCounterBearers,
  matchingPermanentBodies,
  matchingPermanentSupply,
  subtypeShare,
  subtypeSupply,
} from './deck-context';
import type { FormatContext } from './format-context';
import {
  formatColorShare,
  formatIntimidateShare,
  formatLandwalkShare,
  formatSubtypeShare,
} from './format-context';
import { hypergeometricAtLeast } from './hypergeometric';
import { tokenCount } from './token-count';

type SacrificeMatching = NonNullable<ActivatedAbility['cost']['sacrificeMatching']>;

/** One named contribution to a card's score. */
export interface ScoreComponent {
  readonly name: string;
  readonly value: number;
}

export interface CardEvaluation {
  readonly card: Card;
  /** Sum of `components`. Higher is a better pick. */
  readonly score: number;
  readonly components: readonly ScoreComponent[];
  readonly manaValue: number;
  readonly bucket: CurveBucket;
  /** Color identity used for playability: declared colors unioned with the cost's. */
  readonly colors: readonly Color[];
  readonly isCreature: boolean;
  /** True when the card can answer an opposing creature. */
  readonly isRemoval: boolean;
}

/** Optional external calibration inputs for `evaluateCard` and `evaluatePool`. */
export interface EvaluateCardOptions {
  readonly externalRatings?: ExternalRatingsInput | null;
}

const EXTERNAL_RATING_BASELINE = 2.4;
const EXTERNAL_RATING_SLOPE = 1.25;
const EXTERNAL_RATING_BOMB_THRESHOLD = 3.6;
const EXTERNAL_RATING_BOMB_EXTRA_SLOPE = 0.75;
const EXTERNAL_RATING_TRAP_THRESHOLD = 1.0;
const EXTERNAL_RATING_TRAP_CLIFF = 4.0;
const EXTERNAL_RATING_TRAP_EXTRA_SLOPE = 1.25;

/**
 * Normalizes a `Map` or plain record of card-name -> 0-5 Limited ratings into
 * a trimmed, lowercase-keyed `ReadonlyMap` with ratings clamped to `[0, 5]`.
 */
export function normalizeExternalRatings(
  input: ExternalRatingsInput | null | undefined,
): ExternalRatings | null {
  if (input === null || input === undefined) return null;
  const entries = input instanceof Map ? [...input.entries()] : Object.entries(input);
  if (entries.length === 0) return null;
  const normalized = new Map<string, number>();
  for (const [name, raw] of entries) {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    const key = name.trim().toLowerCase();
    if (key.length === 0) continue;
    normalized.set(key, Math.max(0, Math.min(5, raw)));
  }
  return normalized.size === 0 ? null : normalized;
}

function lookupExternalRating(card: Card, externalRatings: ExternalRatingsInput): number | undefined {
  const trimmed = card.name.trim();
  const lower = trimmed.toLowerCase();
  const slash = lower.indexOf(' // ');
  const frontLower = slash > 0 ? lower.slice(0, slash) : undefined;
  const frontTrimmed = slash > 0 ? trimmed.slice(0, trimmed.indexOf(' // ')) : undefined;

  if (externalRatings instanceof Map) {
    const direct =
      externalRatings.get(lower) ??
      (trimmed === lower ? undefined : externalRatings.get(trimmed)) ??
      (frontLower === undefined ? undefined : externalRatings.get(frontLower)) ??
      (frontTrimmed === undefined || frontTrimmed === frontLower
        ? undefined
        : externalRatings.get(frontTrimmed));
    if (direct !== undefined) return direct;
    for (const [key, value] of externalRatings.entries()) {
      const normalizedKey = key.trim().toLowerCase();
      if (normalizedKey === lower || (frontLower !== undefined && normalizedKey === frontLower)) {
        return value;
      }
    }
    return undefined;
  }

  const record = externalRatings as Readonly<Record<string, number>>;
  const direct =
    record[lower] ??
    (trimmed === lower ? undefined : record[trimmed]) ??
    (frontLower === undefined ? undefined : record[frontLower]) ??
    (frontTrimmed === undefined || frontTrimmed === frontLower ? undefined : record[frontTrimmed]);
  if (direct !== undefined) return direct;
  for (const [key, value] of Object.entries(record)) {
    const normalizedKey = key.trim().toLowerCase();
    if (normalizedKey === lower || (frontLower !== undefined && normalizedKey === frontLower)) {
      return value;
    }
  }
  return undefined;
}

/**
 * Converts a calibrated 0-5 Limited rating into an additive score adjustment
 * centered at a playable Limited baseline (2.4), rewarding solid playables and
 * format bombs while strongly penalizing unplayable traps (`<= 1.0`).
 */
export function externalRatingAdjustment(rating: number): number {
  if (!Number.isFinite(rating)) return 0;
  const clamped = Math.max(0, Math.min(5, rating));
  const linear = EXTERNAL_RATING_SLOPE * (clamped - EXTERNAL_RATING_BASELINE);
  const bombBonus =
    clamped > EXTERNAL_RATING_BOMB_THRESHOLD
      ? EXTERNAL_RATING_BOMB_EXTRA_SLOPE * (clamped - EXTERNAL_RATING_BOMB_THRESHOLD)
      : 0;
  const trapPenalty =
    clamped <= EXTERNAL_RATING_TRAP_THRESHOLD
      ? -EXTERNAL_RATING_TRAP_CLIFF -
        EXTERNAL_RATING_TRAP_EXTRA_SLOPE * (EXTERNAL_RATING_TRAP_THRESHOLD - clamped)
      : 0;
  return linear + bombBonus + trapPenalty;
}

/** Applies an `externalRating` component to a non-land card evaluation when rated. */
export function applyExternalRating(
  evaluation: CardEvaluation,
  externalRatings: ExternalRatingsInput | null | undefined,
): CardEvaluation {
  if (externalRatings === null || externalRatings === undefined || isLand(evaluation.card)) {
    return evaluation;
  }
  const rating = lookupExternalRating(evaluation.card, externalRatings);
  if (rating === undefined || !Number.isFinite(rating)) return evaluation;
  const adjustment = externalRatingAdjustment(rating);
  if (adjustment === 0) return evaluation;
  const components: readonly ScoreComponent[] = [
    ...evaluation.components,
    { name: 'externalRating', value: adjustment },
  ];
  return {
    ...evaluation,
    components,
    score: evaluation.score + adjustment,
  };
}

/**
 * Colors a card's own abilities have to be paid in, which its mana cost never
 * mentions.
 *
 * `checkColorIdentity` derives `colors` from the printed cost alone. A
 * noncreature artifact may not print colored pips in its cost, so
 * "{1}{G}, {T}: Destroy target creature" is printed on a card the DSL calls
 * colorless. Without that green pip it is a blank card, so colorless
 * noncreature artifacts with no standalone colorless function adopt their
 * activation colors in `cardColors`.
 *
 * By contrast, a colored spell (such as a `{3}{R}{G}` creature with an
 * optional `{W}, {T}` activated ability) is already castable in its own colors
 * (`castColors`) and must not be locked out of R/G or forced into 3-color
 * splashes because of an optional off-color activation pip.
 */
function activationColors(card: Card): readonly Color[] {
  return card.abilities.flatMap((ability) =>
    ability.kind === 'activated' ? colorsFromCost(ability.cost.mana) : [],
  );
}

/**
 * Required cast colors of a card: declared colors unioned with printed cast pips.
 * Optional activated ability colors are intentionally excluded.
 */
export function castColors(card: Card): readonly Color[] {
  const declared = card.colors;
  if (isLand(card)) return sortColors(declared);
  return sortColors([...new Set([...declared, ...colorsFromCost(card.manaCost)])]);
}

function hasOffColorActivationCost(card: Card, ability: ActivatedAbility): boolean {
  const required = cardColors(card);
  return colorsFromCost(ability.cost.mana).some((color) => !required.includes(color));
}

/**
 * Color identity for deck-building playability.
 *
 * Uses `castColors(card)` for lands, creatures, colored spells, and colorless
 * cards with standalone colorless text/abilities. Only colorless noncreature
 * cards whose sole function comes from colored activated abilities (e.g.
 * `{2}` artifacts with `{1}{G}: Draw` or `Equip {2}{W}`) inherit those
 * activation colors so they are not treated as playable in off-color pairs.
 */
export function cardColors(card: Card): readonly Color[] {
  const cast = castColors(card);
  if (isLand(card) || cast.length > 0 || isCreature(card)) return cast;
  const hasColorlessFunction =
    card.effects.length > 0 ||
    (card.modes?.length ?? 0) > 0 ||
    (card.keywordAbilities?.length ?? 0) > 0 ||
    card.abilities.some(
      (ability) => ability.kind !== 'activated' || colorsFromCost(ability.cost.mana).length === 0,
    );
  if (hasColorlessFunction) return cast;
  return sortColors(activationColors(card));
}

/** Tiny upside multiplier for optional off-color activated abilities on castable cards. */
const OFF_COLOR_ACTIVATION_FACTOR = 0.05;

/** Stat contribution of a body, before the cost baseline is subtracted. */
function statValue(power: number, toughness: number, weights: CardScoreWeights): number {
  return weights.creaturePowerWeight * power + weights.creatureToughnessWeight * toughness;
}

/**
 * Keywords whose whole benefit is combat damage getting through, and are
 * worth nothing on a body that deals none.
 *
 * The test is not "is this an evasion keyword" but "does the reminder text
 * name a thing that happens only when this creature deals combat damage":
 *
 *  - `flying`, `trample` and `menace` change *whether* damage gets through.
 *    Zero power carried through is still zero, so the keyword changes nothing.
 *  - `firstStrike` changes *when* combat damage is dealt, and a 0-power
 *    creature dealing it first is dealing zero first — no favorable trade it
 *    could not already get by not existing.
 *  - `deathtouch` reads "damage dealt by this creature is lethal" — no damage
 *    dealt, nothing is lethal.
 *  - `lifelink` reads "you gain life equal to the damage dealt" — the same
 *    dependency as deathtouch, and the task that named this set flagged it as
 *    arguable rather than settled; it is included here on the same reminder-
 *    text test the others pass, not as a special case.
 *
 * `vigilance` and `reach` are excluded because neither reads off combat
 * damage dealt: vigilance is worth exactly as much on a 0-power creature
 * (it still blocks a real threat without tapping down, and still attacks to
 * pressure a planeswalker even at 0 power), and reach only changes what the
 * creature may block, never what it deals. `haste` is excluded for the same
 * reason: what it grants is an untapped, unsummoning-sick body a turn early,
 * which a 0-power creature still has a use for (an activated ability, an
 * `enters`-triggered token) independent of whether it can attack for damage.
 *
 * Before this fix every keyword here scaled linearly through zero power and
 * flattened to its flat `keywordBase` at exactly zero rather than vanishing,
 * so a {W} 0/2 flier priced flying's entire base value onto a body that can
 * never deal the damage flying is for.
 */
const ZERO_AT_ZERO_POWER: ReadonlySet<Keyword> = new Set([
  'flying',
  'trample',
  'menace',
  'firstStrike',
  'deathtouch',
  'lifelink',
]);

/** Keyword contribution of a body; scaling keywords read the body's power. */
function keywordValue(keywords: readonly Keyword[], power: number, weights: CardScoreWeights): number {
  return keywords.reduce((sum, keyword) => {
    if (power === 0 && ZERO_AT_ZERO_POWER.has(keyword)) return sum;
    return sum + weights.keywordBase[keyword] + weights.keywordPowerScale[keyword] * power;
  }, 0);
}

/**
 * The keyword abilities whose whole benefit is combat damage getting through,
 * on `ZERO_AT_ZERO_POWER`'s test rather than a second one.
 *
 * `landwalk` is `flying` in that docblock's own words — it changes *whether*
 * damage gets through, and zero power carried through is still zero — and it is
 * priced off `keywordBase.flying` for exactly that reason, so it floors where
 * flying floors. `doubleStrike` is `firstStrike` one step later: CR 702.4b puts
 * its object in a second damage step, and a 0-power creature dealing zero
 * twice has dealt zero. `intimidate` is `landwalk` with the evasion read off
 * the defender's colors instead of their lands (CR 702.13), so it floors the
 * same way: without a format its flat row would otherwise price an unblockable
 * zero (mtg-lab issue 217).
 *
 * The rest are absent and each for its own reason. `defender` is the case
 * the exclusion list up there settles: `vigilance` is out of it because a
 * 0-power creature "still attacks to pressure a planeswalker even at 0 power,"
 * and defender is the word that takes that attack away, so it costs the same on
 * a 0/6 as on a 6/6. The survival-shaped abilities (`hexproof`, `shroud`,
 * `indestructible`, `protection`) are priced mostly as a share of the body's
 * stat value, so flooring them on power would be flooring on a term they barely
 * have, and a 0/6 indestructible wall is the card the floor would be most wrong
 * about. `flash` buys timing and `unleash` buys a counter, neither of which is
 * zero on a 0-power body.
 */
const ZERO_AT_ZERO_POWER_ABILITIES: ReadonlySet<KeywordAbility['kind']> = new Set([
  'landwalk',
  'doubleStrike',
  'intimidate',
]);

/**
 * Keyword-ability contribution of a permanent.
 *
 * The second keyword vocabulary, priced on `keywordValue`'s terms one function
 * up: a flat part plus a rate read off the body. What is new is the third term,
 * because the seven do not all scale on the same thing —
 * `DEFAULT_KEYWORD_ABILITY_VALUE` argues the split at length and every number
 * it uses.
 *
 * `body` is the thing the survival-shaped abilities keep alive, in `statValue`
 * units: a creature's own stats, a planeswalker's loyalty priced the way the
 * walker arm already prices it, and for an artifact or an enchantment the
 * card's own text value, which `permanentTextBody` sums. Every caller states
 * it; this function never decides what a permanent's body is.
 *
 * The `protection` narrowing is the one place a price depends on the ability's
 * payload rather than only on its kind. `ProtectionQualitySchema`'s color arm
 * carries the table's rate outright; its subtype arm is narrowed by
 * `staticSubtypeReachFactor`, this file's existing number for how much of a
 * board a named creature type covers.
 *
 * Both of those, and `landwalk`'s discount beside them, are what a caller that
 * stated no set gets. Three of the abilities are live only against what the
 * *opponent* brought — a landwalk against their basic land types, a protection
 * against the color or the creature type they play, an intimidate against the
 * colors their creatures are not — and none of the constants standing in for
 * those was ever a measurement of it. `context.format` is, when a caller stated
 * the set the deck is being built for, and the measured arms below read it. The
 * shape is `subtypeReachFactor`'s: a measured share where there is one, the
 * shipped constant where there is not, and never a half-measured mixture of the
 * two.
 *
 * `colors` is the priced permanent's own, and it is here for `intimidate`
 * alone: what that word gets past is decided by what it does *not* share with
 * the format, so it is the one row whose price depends on the body carrying it
 * rather than only on the ability and the census.
 */
function keywordAbilityValue(
  abilities: readonly KeywordAbility[],
  power: number,
  colors: readonly Color[],
  body: number,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  const format = context?.format ?? null;
  return abilities.reduce((sum, ability) => {
    if (power === 0 && ZERO_AT_ZERO_POWER_ABILITIES.has(ability.kind)) return sum;
    // The second narrowing, and the second place a price depends on more than
    // the ability's kind. `defender` is the one row whose value is a curve
    // rather than a line through this table's three terms, because the same
    // rules text is also reachable as a `cantAttack` static and both spellings
    // have to come out of one function; `combatDenialValue` is that function
    // and this row is the value it is pinned through.
    if (ability.kind === 'defender') return sum + combatDenialValue(power, weights);
    if (format !== null) {
      // The measured arms. Each recomputes the row from the number the row was
      // derived from rather than scaling the row, because the row is already
      // that number times the constant being replaced and dividing a weight
      // back out is a division by a thing a caller may set to zero.
      if (ability.kind === 'landwalk') {
        return sum + conditionalEvasionValue(power, formatLandwalkShare(format, ability.landType), weights);
      }
      if (ability.kind === 'intimidate') {
        return sum + conditionalEvasionValue(power, formatIntimidateShare(format, colors), weights);
      }
    }
    // Outside the branch above because it carries both arms itself: a static
    // that *grants* protection prices the identical word off the identical
    // function, and a granted protection worth a different number from a
    // printed one is a card that is worth more enchanted than printed.
    if (ability.kind === 'protection') {
      return sum + protectionValue(ability.quality, power, body, weights, format);
    }
    const weight = weights.keywordAbilityValue[ability.kind];
    return sum + weight.flat + weight.perPower * power + weight.bodyShare * body;
  }, 0);
}

/**
 * What one protection is worth on a body of `body`, printed or granted.
 *
 * The same two arms every measured row here has: the live share where a caller
 * stated the set, the shipped row where none was stated. It is a function
 * rather than an expression at each site because `staticModificationValue`
 * prices a granted protection through it too, and the two must not drift.
 *
 * The color quality carries the table's rate outright; the subtype quality is
 * narrowed by `staticSubtypeReachFactor` on the unmeasured arm, this file's
 * existing number for how much of a board a named creature type covers. The
 * measured arm needs no narrowing, because measuring the creature type *is*
 * the answer that constant was standing in for.
 */
function protectionValue(
  quality: ProtectionQuality,
  power: number,
  body: number,
  weights: CardScoreWeights,
  format: FormatContext | null,
): number {
  if (format !== null) {
    const live =
      quality.kind === 'color'
        ? formatColorShare(format, quality.color)
        : quality.kind === 'subtype'
          ? formatSubtypeShare(format, quality.subtype)
          : quality.kind === 'chosenCreatureType'
            ? 0.2
            : quality.kind === 'multicolored'
              ? 0.15
              : 0.4;
    return weights.protectionLiveBodyShare * live * body;
  }
  const weight = weights.keywordAbilityValue.protection;
  const narrowing = quality.kind === 'subtype' ? weights.staticSubtypeReachFactor : 1;
  return (weight.flat + weight.perPower * power + weight.bodyShare * body) * narrowing;
}

/**
 * Evasion that is live only some of the time, priced at flying's pair times how
 * often that is.
 *
 * Flying's base and rate are the anchor `DEFAULT_KEYWORD_ABILITY_VALUE`'s
 * `landwalk` row is already derived from — the row is this expression with
 * `enabledWhileFactor` in the share's place — so measuring the share means
 * evaluating the same expression against a census instead of against a guess,
 * rather than adding a second price for one ability.
 *
 * `intimidate` carries the same bound and comes through here too, at a
 * different reading of the same census: the share of the format's creatures
 * that can neither block it by color nor block it as an artifact
 * (`formatIntimidateShare`). One expression, two abilities, two shares —
 * which is what `DEFAULT_KEYWORD_ABILITY_VALUE` shipped them as before either
 * share was measured, both rows being flying's pair at `enabledWhileFactor`.
 */
function conditionalEvasionValue(power: number, liveShare: number, weights: CardScoreWeights): number {
  return (weights.keywordBase.flying + weights.keywordPowerScale.flying * power) * liveShare;
}

/**
 * Total value of a creature body, used for both printed creatures and tokens.
 *
 * `keywordAbilities` is required rather than defaulted, and that is the whole
 * of `mtg-gloz`'s fix at this call site. The seven were invisible here for as
 * long as they existed because nothing passed them and nothing had to; a
 * defaulted empty list would have kept every existing caller compiling and kept
 * the same seven priced at zero on whichever of them forgot. A `TokenSpec` is the
 * one caller that legitimately has none — `TokenSpecSchema` carries `keywords`
 * and no `keywordAbilities` field at all, so a token cannot print one — and it
 * says so by passing an empty list at a site the compiler named.
 */
export function bodyValue(
  power: number,
  toughness: number,
  colors: readonly Color[],
  keywords: readonly Keyword[],
  keywordAbilities: readonly KeywordAbility[],
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  const stats = statValue(power, toughness, weights);
  return (
    stats +
    keywordValue(keywords, power, weights) +
    keywordAbilityValue(keywordAbilities, power, colors, stats, weights, context)
  );
}

/**
 * A body, read out of the creature arm's currency and into the spell arm's.
 *
 * One exchange rate off two weights this file already carries, rather than a
 * constant tuned until a card looked right (`mtg-pxzq`).
 *
 * The two arms of `evaluateCard` charge a card's mana at different rates and
 * have to. A creature is scored cost-relative: `creatureStatBaselinePerMana`
 * stat points per mana is what a fair vanilla body costs, so a creature card's
 * whole cost is charged inside `statSurplus` and it pays nothing else. A spell
 * is charged `spellManaPenaltyPerMana` per mana and its text is then priced
 * absolutely. A token is a body a spell delivers, so it sits between the two,
 * and reading it in either arm's raw units charges the same mana twice or not
 * at all:
 *
 *  - at the full `bodyValue` a creature is credited, a five-mana sorcery making
 *    a 4/4 flier comes out near seven while the identical 4/4 flier printed as a
 *    five-mana creature comes out at 0.6, because the spell paid 0.55 a mana for
 *    what the creature paid 2.0 for;
 *  - at a flat fraction of `bodyValue` (the 0.4 rate this replaces), the
 *    fraction is standing in for a mana charge the spell arm is already making,
 *    which is the double charge the bug is.
 *
 * So the body is read as what it is worth *in mana of fair creature*
 * (`bodyValue / creatureStatBaselinePerMana`), and that mana is priced at the
 * rate the spell arm already prices mana. The two arms then agree exactly where
 * they must: a token spell delivering a fair body for its cost scores
 * `creaturePremium`, which is what a fair creature card of that cost scores, at
 * every cost. Above the rate they diverge, a creature card gaining a full point
 * per point of stats over fair where a token spell gains
 * `spellManaPenaltyPerMana / creatureStatBaselinePerMana` of one, and that is
 * the understating direction, which is the one this file takes wherever it has
 * to pick.
 *
 * A non-positive baseline is the one input this cannot convert at, because it is
 * the divisor: a config that sets it there has said a body has no cost
 * calibration at all. The body half is dropped rather than allowed to reach
 * Infinity, since an Infinity here does not fail; it silently sorts every token
 * spell to the front of every ordering `comparePoolCards` produces.
 *
 * Exported because the rate belongs in one place: a test that restated
 * `bodyValue / baseline * penalty` by hand would pass against a mistake in it.
 */
export function bodyEffectValue(body: number, weights: CardScoreWeights): number {
  const baseline = weights.creatureStatBaselinePerMana;
  if (baseline <= 0) return 0;
  return (body / baseline) * weights.spellManaPenaltyPerMana;
}

/**
 * What one token is worth: its body priced as a body, plus what its printed
 * abilities do.
 *
 * A token with no body is worth its abilities and nothing else, which is the
 * right answer rather than a fallback — a part token is an artifact that does
 * one thing when you spend it, and pricing it as a 0/0 creature would make
 * every Monster in the flagship set score as if it dropped nothing.
 *
 * A token that has a body is a creature, so it is credited `creaturePremium` on
 * the terms that weight states: a flat bonus every creature receives, because
 * Limited decks are won on the board. That is a claim about a permanent rather
 * than about a card, so it is per token and a bodiless part is not one. Said as
 * a derivation: one token is a creature card whose mana cost somebody else
 * paid, and the creature arm scores such a card at `creaturePremium` plus the
 * stats it got over fair, so a token is worth that premium plus the fair mana
 * the spell did not spend on it, priced at the rate the spell arm prices mana.
 * The two arms can be read against each other at the limit and this one comes
 * out lower: the creature arm would score a free 0/1 card at 1.65 and this
 * scores a 0/1 token at 1.03, which is the understating direction again.
 *
 * The ability half goes through `abilityValue`, the same function a printed
 * card's abilities are scored with, and it is added **unconverted**: an
 * ability's value is already denominated in the spell arm's currency, so
 * `bodyEffectValue` reaches the body and nothing else. That is what makes this
 * docblock's oldest sentence true rather than merely intended (a Fuse ability
 * on a token and the same ability on a card cannot be priced differently),
 * because until `mtg-pxzq` the `createToken` row multiplied all of this by 0.4,
 * abilities included, and a Part's Fuse was worth 0.4 of the counter it puts.
 *
 * The body half is `permanentBodyValue` rather than the expression written out,
 * because a `sacrificeOther` cost prices the body it eats with the same one
 * (`sacrificedValue` below) and the two must not drift. The creature premium is
 * deliberately added here rather than inside that shared function: it is the
 * credit for adding a creature to a Limited board, not a second price on the
 * body's stats, and the sacrifice-cost docblock argues why spending the body
 * does not reverse it.
 */
function permanentBodyValue(
  body: SubtypeBody | null,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  if (body === null) return 0;
  return bodyEffectValue(
    bodyValue(
      body.power,
      body.toughness,
      body.colors,
      body.keywords,
      body.keywordAbilities,
      weights,
      context,
    ),
    weights,
  );
}

function tokenValue(token: TokenSpec, weights: CardScoreWeights): number {
  const creature = isCreatureTokenSpec(token);
  // No context, and nothing lost by it: a `TokenSpec` has no `keywordAbilities`
  // field, so the empty list below is the only one it can pass and there is
  // nothing on a token for a format census to price.
  const body = permanentBodyValue(
    creature
      ? {
          power: token.power,
          toughness: token.toughness,
          colors: token.colors,
          keywords: token.keywords,
          keywordAbilities: [],
        }
      : null,
    weights,
    undefined,
  );
  const premium = creature ? weights.creaturePremium : 0;
  return tokenAbilities(token).reduce(
    (sum, ability) => sum + abilityValue(ability, weights, undefined, token.power),
    body + premium,
  );
}

/**
 * A quantity this evaluator cannot compute, resolved to the one assumption it
 * is willing to name.
 *
 * Every magnitude below reads its numbers through this, so there is one place
 * where "the card says X and we guessed 3" happens.
 *
 * A rate is the one shape whose printed number is not the guess: "-1/-1 for
 * each Swamp you control" states the -1 outright and leaves only the count
 * unknown, so `amountOrAssume` multiplies the assumption by the rate instead of
 * replacing it — Mutilate prices as -3/-3 under the standing assumption of
 * three, not as -1/-1.
 */
function assumed(
  amount:
    | PumpAmount
    | { readonly kind: 'opponentsLifeLostThisTurn' }
    | { readonly kind: 'otherSubtypeControlledAndInGraveyard'; readonly subtype: string }
    | { readonly kind: 'creaturesDiedThisTurn' },
  weights: CardScoreWeights,
  context?: DeckContext | undefined,
): number {
  // All three are counts of a board the isolated card cannot see, so each takes the standing assumption.
  if (
    typeof amount !== 'number' &&
    (amount.kind === 'opponentsLifeLostThisTurn' ||
      amount.kind === 'otherSubtypeControlledAndInGraveyard' ||
      amount.kind === 'creaturesDiedThisTurn')
  ) {
    return weights.computedAmountAssumption;
  }
  const measured = measuredAmount(amount, context);
  return measured ?? amountOrAssume(amount, weights.computedAmountAssumption);
}

/**
 * The one board count a deck list can actually take, or `null` for every other
 * quantity in the union.
 *
 * `countWithCounter` is a property of the deck rather than of the game in
 * progress: how many permanents carry a hide counter is decided by how many of
 * the deck's cards place one, and `expectedCounterBearers` counts them.
 *
 * `countMatching` is the near miss, and it is refused, but no longer because
 * the census cannot answer it. The deck knows a *supply* — how many Parts the
 * cards drawn will mint over a game — and "for each Part you control" asks an
 * *occupancy*, how many are on the battlefield at one moment. The two differ by
 * whatever is spent, and in the flagship most Parts sacrifice themselves for a
 * counter, so the supply runs far ahead of the board. Handing the supply figure
 * over as if it were the occupancy was not a rounding difference: it rewrote
 * all ten flagship set decks down to their mana bases and put a color pair at
 * 29.4% against a 40% floor. `countWithCounter` does not have the same gap,
 * because a counter stays on the permanent it was placed on, so for counters
 * supply *is* occupancy.
 *
 * ## The estimator exists, is measured, and is waiting on a design pass
 *
 * `mtg-q94w` wrote the occupancy estimator that closes that gap and measured
 * what it costs. It lives on the `mtg-q94w-occupancy` branch, argued and
 * pinned, and it is not wired in here for a reason that is about the set rather
 * than about the scoring:
 *
 * The estimator reads the flagship's Parts at 0.000 to 0.897 against the
 * standing guess of three, so `xmp-hero-s-armory` — three mana, "creatures you
 * control get +1/+1 for each Part you control" — leaves all ten decks, which is
 * the right answer and the whole of the problem. Rebuilding every pair moves 35
 * of 400 positions. On the pinned 10,035-game sweep `balance.pair.WR` comes off
 * the floor, 40.4% to 48.3%, and its waiver goes stale; `balance.pair.BR` falls
 * 39.6% to 35.1% [95% CI 33.0%-37.2%] and stops being a pair sitting on the
 * bound at all; `balance.pair.WB` drops into the seed noise at 41.5%. Removing
 * a colorless card ten decks were auto-including exposes each pair's real
 * twenty-third card, and BR's is worse than the card it replaces.
 *
 * So the flat assumption stands here on content grounds, not on measurement
 * ones, and the content question is `mtg-3e2m`. That is the ordinary reading of
 * this repo's own rule that a gate which used to pass and now fails is a
 * regression to fix rather than a waiver to write: the fix is a design pass on
 * one color pair, and a scoring change is not allowed to buy itself a waiver
 * list. When BR is off the floor, the branch is one merge.
 *
 * Every other member reads a live zone (`cardsInGraveyard`), a span of the
 * resolution (`damageDealtThisResolution`), an announcement (`chosenX`) or the
 * other side of the table, and no census of a card list answers any of them, so
 * they keep the one named guess. `landsWithSubtype` is a second near miss and
 * stays with them deliberately: how many Swamps a deck plays is `mana-base.ts`'s
 * decision, and the cards this context counts are the spells, so measuring it
 * here would answer a Cabal Coffers zero in every deck that plays it.
 *
 * `null` rather than the assumption, so the caller with no deck and the count
 * this module cannot take reach the same fallback through one expression
 * instead of two that can drift (`mtg-cosl`).
 */
function measuredTally(
  tally: ComputedAmount | PermanentTally,
  context: DeckContext | undefined,
): number | null {
  if (context === undefined) return null;
  if (tally.kind === 'countWithCounter') return expectedCounterBearers(context, tally.counters);
  if (tally.kind === 'countMatching' && tally.whose === 'you') {
    const p1 = matchingPermanentSupply(context, tally.filter, 1);
    if (p1 === null) return null;
    const p2 = matchingPermanentSupply(context, tally.filter, 2) ?? 0;
    const p3 = matchingPermanentSupply(context, tally.filter, 3) ?? 0;
    return p1 + p2 + p3;
  }
  return null;
}

/** `measuredTally` over a printed amount, rate included, or `null`. */
function measuredAmount(amount: PumpAmount, context: DeckContext | undefined): number | null {
  if (isLiteralAmount(amount) || amount.kind === 'countZoneCards') return null;
  // A rate multiplies the count for `amountOrAssume`'s stated reason, and it
  // multiplies the measured one for the same one: the printed rate is the half
  // that is known either way.
  if (isRateAmount(amount)) {
    const each = measuredTally(amount.each, context);
    return each === null ? null : amount.rate * each;
  }
  return measuredTally(amount, context);
}

/**
 * What one spell-effect primitive is worth: a flat part, a rate, and the
 * magnitude the rate is charged against.
 *
 * All three in one row rather than the numbers in `config.ts` and the magnitude
 * in a `switch` here, which is what they were. The split was visible in the
 * prose: `EffectWeight.perUnit` had to say "the unit differs per primitive and
 * is defined by `effectMagnitude` in `evaluate.ts`", and `exileTarget`'s comment
 * had to describe a pricing decision a reader could see only half of from either
 * site. A rate and the thing it is a rate *of* are one decision.
 *
 * The magnitude is not a tunable, which is why `CardScoreWeights` still carries
 * `base` and `perUnit` alone: retuning the evaluator moves numbers, and what a
 * unit of an effect *is* is structural. `DEFAULT_EFFECT_VALUE` below is these
 * rows with the structure dropped.
 */
export interface EffectPricing<K extends AnyEffectKind = AnyEffectKind> {
  /** Flat value of the primitive, before its magnitude. */
  readonly base: number;
  /** Value per unit of `magnitude`. */
  readonly perUnit: number;
  /**
   * How many units of itself this effect is, on this card.
   *
   * The deck is the third parameter because one printed quantity is a count of
   * the deck's own permanents (`measuredTally`); every row that does not read
   * an amount takes the two it always took.
   */
  readonly magnitude: (
    effect: EffectOf<K>,
    weights: CardScoreWeights,
    context: DeckContext | undefined,
  ) => number;
}

/**
 * Every primitive's price. Mapped over the whole union, so a primitive added to
 * `@mtg/dsl` without a price is a compile error here exactly as the
 * `assertNever` default on the old `switch` was.
 */
export type EffectPricingTable = {
  readonly [E in Effect as E['kind']]: {
    readonly base: number;
    readonly perUnit: number;
    readonly magnitude: (effect: E, weights: CardScoreWeights, context: DeckContext | undefined) => number;
  };
};

/**
 * One row with the caller's kind unknown: the union of the rows, not
 * `EffectPricing<AnyEffectKind>`. `magnitude`'s parameter is contravariant, so
 * the widened row is a type nothing can satisfy.
 */
type EffectPricingRow = EffectPricingTable[AnyEffectKind];

/**
 * How many bodies one effect reaches: one, or an assumed group when it is
 * scoped.
 *
 * Written once because six rows now ask it and every one of them must answer it
 * the same way. The reach is a *weight* rather than a constant for the reason
 * `exileTarget`'s row gives at length — it is an assumption about board width,
 * and this package names its assumptions where a caller can override them — and
 * reading the group any other way here (counting the live battlefield, say)
 * would let this evaluator price a sweeper the kernel does not perform.
 */
function scopeReach(effect: { readonly scope?: EffectScope | undefined }, w: CardScoreWeights): number {
  return effect.scope === undefined ? 1 : w.effectScopeReach[effect.scope];
}

export const EFFECT_PRICING: EffectPricingTable = {
  // Scoped, the same damage is dealt to every member of a group (CR 120.3), so
  // the printed number is multiplied by the assumed reach exactly as
  // `putCounters` multiplies the counters it places.
  dealDamage: {
    base: 0.4,
    perUnit: 0.55,
    magnitude: (effect, w, deck) => {
      const primary = assumed(effect.amount, w, deck);
      if (effect.scopeAmount !== undefined) {
        const extraTargets = Math.max(0, scopeReach(effect, w) - 1);
        return primary + extraTargets * assumed(effect.scopeAmount, w, deck);
      }
      return primary * scopeReach(effect, w);
    },
  },
  // `exileTarget`'s split, for `exileTarget`'s reason: once a row can price a
  // group, the whole price has to sit in `perUnit`, because per-unit is the only
  // place a group can be multiplied. Unscoped the two forms are the same number
  // to the last bit — `2.6 + 0.0 * 1` and `0.0 + 2.6 * 1` — so no card that
  // existed before this widening is priced differently by it.
  destroyPermanent: { base: 0.0, perUnit: 2.6, magnitude: (effect, w) => scopeReach(effect, w) },
  destroyAttachedPermanents: { base: 0.0, perUnit: 2.6, magnitude: () => 1 },
  additionalCombatPhase: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  // Half of a destroy, and the half is the point: a fight answers a creature
  // only when the body it is printed on is big enough, it answers nothing at
  // all if that body is dealt with in response, and it can cost the fighter as
  // well as the fought. Priced at 1.3 rather than at 2.6, which puts it just
  // above a held tap (1.2) and well under unconditional removal — the ordering
  // the printed cards have.
  //
  // Flat rather than a function of the source's power, because this evaluator
  // prices an effect list and not a body: the power that matters is on the card
  // the effect is printed on, and that card's own `creatureBaseValue` term
  // already counts it. Charging for it twice would make a fight on a 5/5 read
  // as a better card than the 5/5 plus a removal spell.
  //
  // No `scopeReach`: `fight` carries no scope. The DSL prints one fight against
  // one creature, which is CR 701.12's whole shape.
  fight: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  petrifyCreature: { base: 2.6, perUnit: 0.0, magnitude: () => 1 },
  // A buff and a shrink are not the same primitive priced two ways: a buff
  // adds power the attacker gets to swing with and toughness that keeps it
  // alive, so the unit is the sum of both; a shrink that takes toughness away
  // is removal-shaped (CR 704.5g, toughness <= 0 is a state-based death), and
  // its unit is how much toughness it takes, not the sum — a card that reads
  // "target creature gets -2/-2" spends its whole effect on the toughness
  // line, and the old sum-of-both formula charged the *negative* power term
  // as a further penalty on top, so a stronger shrink scored as a worse card.
  // The floor read at `isRemovalEffect` below is the same floor a burn spell
  // has to clear, so the two paths agree on when a shrink is an answer.
  pumpUntilEndOfTurn: {
    base: 0.2,
    perUnit: 0.18,
    magnitude: (effect, w, deck) => {
      const toughness = assumed(effect.toughness, w, deck);
      if (toughness < 0) return -toughness * scopeReach(effect, w);
      return (assumed(effect.power, w, deck) + toughness) * scopeReach(effect, w);
    },
  },
  drawCards: { base: 0.15, perUnit: 0.75, magnitude: (effect, w, deck) => assumed(effect.count, w, deck) },
  gainLife: { base: 0.0, perUnit: 0.1, magnitude: (effect, w, deck) => assumed(effect.amount, w, deck) },
  counterSpell: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  // A token that enters the battlefield is a body, so `tokenValue` prices it as
  // one and this row multiplies by how many of them the effect makes. Count is
  // half the card: four 0/1s are not one 4/4, and one row that read only the
  // per-token body would price them the same.
  //
  // The whole price is therefore the magnitude, and `base` and `perUnit` are 0
  // and 1. That is not a rate withheld; it is a price this row does not get to
  // name. What a body is worth against a spell's mana is already settled by
  // `creatureStatBaselinePerMana` and `spellManaPenaltyPerMana`, and a third
  // number beside those two would be a third opinion about the same mana,
  // which is exactly what the 0.2/0.4 pair here was, and what charged a token
  // spell for its mana twice. `perUnit` stays overridable, so a caller who wants
  // tokens dearer still has the one lever, and it moves the derived price rather
  // than competing with it.
  //
  // Reached from an ability as well as from a spell, and that is correct rather
  // than incidental: `abilityValue` prices a trigger's and an activation's
  // effects through this same table, and a 1/1 is the same 1/1 whether a sorcery
  // or a death trigger put it on the battlefield. What differs between them is
  // the cost of reaching it, and every one of those costs is charged where it
  // lives: `triggerFireCount` for a trigger, `activationCostPerMana` and
  // `activationUses` for an activation, the printed mana for a spell. Pricing a
  // token by which line of the card printed it is the same mistake `tokenValue`
  // refuses for the token's own abilities.
  createToken: {
    base: 0.0,
    perUnit: 1.0,
    magnitude: (effect, w) => tokenCount(effect.count) * tokenValue(effect.token, w),
  },
  exileTopWithLinkedSpirit: {
    base: 0.0,
    perUnit: 1.0,
    magnitude: (_effect, w) =>
      tokenValue(
        {
          name: 'Spirit',
          power: 2,
          toughness: 2,
          colors: [],
          subtypes: ['Spirit'],
          keywords: [],
        },
        w,
      ),
  },
  // Populate is state-dependent: the copied token is chosen from the live battlefield.
  populate: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // A hand-authored source copy is board-dependent and never independently priced.
  createTokenCopyOfSelf: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // The first token does not depend on the library. Do not assume that self-mill
  // helps the deck, that it hits the subtype, or that the extra loyalty matters.
  createTokenMillRepeat: { base: 0.0, perUnit: 1.0, magnitude: (effect, w) => tokenValue(effect.token, w) },
  // One answer, paid for with a creature. Use the printed +1's plain 1/1 body
  // as a reference cost, not as a prediction that there is fodder on the board.
  // The player can decline, so the trade cannot have negative value.
  sacrificeCreatureForReflexiveDestroy: {
    base: 0.0,
    perUnit: 1.0,
    magnitude: (_effect, w) =>
      Math.max(0, singleCreatureAnswerValue(w) - bodyEffectValue(statValue(1, 1, w), w)),
  },
  // `destroyPermanent`'s split, for its reason; `0.6 + 0.0 * 1` and
  // `0.0 + 0.6 * 1` are the same number.
  //
  // The hold multiplies the reach rather than adding to the base, so it is
  // bought once per permanent the effect reached; `heldTapFactor` states what a
  // second turn of denial is worth and why. An effect without the rider is
  // priced by the same arithmetic it always was, to the last bit.
  tapPermanent: {
    base: 0.0,
    perUnit: 0.6,
    magnitude: (effect, w) => scopeReach(effect, w) * (effect.doesNotUntap === true ? w.heldTapFactor : 1),
  },
  // A bounce is the middle rung of this stretch of the table, and 1.0 is where
  // the rungs either side of it put it. Under it: `tapPermanent`'s 0.6, which
  // denies the same creature one turn and hands it back untapped, and
  // `setBasePtUntilEndOfTurn`'s 0.8, which is removal against the right body and
  // wears off at cleanup. Over it: a held tap at 1.2 (`0.6 * heldTapFactor`),
  // which denies the creature for good and never gives it back at all, then
  // `fight`'s 1.3 and `counterSpell`'s 1.4. Far over it: `destroyPermanent`'s
  // 2.6, and the gap is the whole of what a bounce is not — the creature goes to
  // a hand that can cast it again, so the only thing spent for good is tempo.
  //
  // Placed against those neighbors rather than derived from one of them, which
  // is `cantBeBlockedThisTurn`'s and `attacksYouThisTurnIfAble`'s situation too,
  // and said outright here because `mtg-zyh7` was filed against a row that
  // carried no comment at all: a reader could not tell an argued number from a
  // leftover. The ordering is the part that is checkable, and
  // `../test/bounce-value.test.ts` checks it, so a retune that swaps two rungs
  // fails instead of drifting.
  //
  // ## The card the bead was filed about (`mtg-zyh7`)
  //
  // {U} "return target attacking creature to its owner's hand" (Merfolk's Undertow,
  // printed, `mtg-85d4`) measured at -0.050 when the bead was written: the row
  // halved by `restrictedTargetFactor` for the combat filter, less one mana of
  // `spellManaPenaltyPerMana`. A negative score is under a blank card, and the
  // reading was that the builder would never play it. `instantSpeedPremium`
  // landed afterwards (`mtg-x5pv`), the same card now measures 0.200, and over
  // 400 sealed pools on seed `zyh7/pool` the builder takes it in 15 of the 38
  // that open it on color, against 19 of 31 for the unconditional bounce beside
  // it. The test carries both readings against the weights they are derived
  // from. So the row stands as the intended pricing, and what would move it is a
  // sweep showing bounce winning or losing games at a rate this ladder does not
  // predict, not one card sitting low in one pool.
  returnToHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  millCards: { base: 0.0, perUnit: 0.02, magnitude: (effect, w, deck) => assumed(effect.count, w, deck) },
  putCounters: {
    base: 0.3,
    perUnit: 0.5,
    // A counter is worth what it declares, per counter placed: the stat half
    // priced like a permanent pump, the keyword half at its flat value. A
    // shrinking counter (gloom, minusOneMinusOne) is `pumpUntilEndOfTurn`'s
    // shrink arm's reason again: `statValue` charges the negative toughness as
    // a further penalty on top of itself, so a card whose whole point is
    // taking toughness away scored worse the more toughness it took. Priced
    // instead by the toughness removed, the same unit a burn spell is priced
    // by, so a permanent shrink and a temporary one agree on what a point of
    // toughness taken away is worth.
    magnitude: (effect, w, deck) => {
      const bonus = counterStatBonus(effect.counter);
      const keywords = counterGrantedKeywords(effect.counter);
      const perCounter =
        bonus.toughness < 0
          ? -bonus.toughness
          : statValue(bonus.power, bonus.toughness, w) +
            keywords.reduce((total, keyword) => total + w.keywordBase[keyword], 0);
      // Scoped, the same counters land on every member of a group, so the
      // magnitude is multiplied by the same assumed reach `exileTarget` below
      // is multiplied by. Reading the group a second way here — counting the
      // board, say — would let this package value a sweeper the kernel does not
      // perform.
      return assumed(effect.count, w, deck) * perCounter * scopeReach(effect, w);
    },
  },
  exileTarget: {
    // Zero base and the whole price in `perUnit`, which is the one row that
    // splits that way and the reason is `scope`. An unscoped exile answers one
    // creature and comes out at `destroyPermanent`'s 2.6 exactly; a scoped one
    // answers a group, and per-unit is where a group can be multiplied. Every
    // other kind's magnitude is a printed number, so its base and its rate can
    // be read apart; this kind's magnitude is a reach assumption, and pricing it
    // as a base plus a rate would be two numbers where the card has one idea.
    //
    // What exile is *worth over* a destroy is still nothing here: the graveyard
    // it denies is a zone this evaluator does not read, and a number invented
    // for it would be a claim nothing measures.
    base: 0.0,
    perUnit: 2.6,
    // One body unscoped, an assumed group scoped. The reach is a weight rather
    // than a constant because it is an assumption about board width, and this
    // package names its assumptions where they can be overridden.
    magnitude: (effect, w) => scopeReach(effect, w),
  },
  revealHand: {
    // Information, priced as information: it tells the caster what to play
    // around for one turn and changes nothing on the board. Small and nonzero,
    // because a card that does it is measurably better than a card that does
    // not, and nothing here can measure how much better.
    base: 0.3,
    perUnit: 0.0,
    // One reveal, whatever the hand holds. Scaling it by hand size would be a
    // claim that seeing six cards is twice seeing three, which nothing measures.
    magnitude: () => 1,
  },
  revealRandomCardFromHand: {
    // One random identity is less information than the whole hand, but still
    // nonzero: it changes what the controller can play around without moving a
    // card or affecting the board.
    base: 0.1,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  // A hand-authored engine instruction rather than an independently priced
  // generator primitive. Its value depends entirely on the unknown hand card.
  playRandomHandCardWithoutPayingManaCost: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts: {
    base: 0.0,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  // Information quality depends on the deck and next draws, neither of which
  // this single-card evaluator holds.
  scry: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  surveil: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  explore: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  proliferate: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  investigate: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  returnFromGraveyard: {
    // `exileTarget`'s split for `exileTarget`'s reason: the magnitude is a reach
    // assumption rather than a printed number, so the whole price is the rate
    // and there is no base to read apart from it.
    //
    // 2.6 per body is `destroyPermanent`'s number, and it is that number on
    // purpose. This evaluator measures a card by what it does to the board, and
    // one creature leaving the opponent's side and one creature arriving on
    // yours are the same one-body swing to it. What reanimation is worth *over*
    // a removal spell — that the body is one somebody already paid for, and that
    // it is chosen from a zone whose contents this evaluator cannot read — is
    // deliberately not priced, exactly as `exileTarget` refuses to price the
    // graveyard it denies. A number invented for it would be a claim nothing
    // measures.
    base: 0.0,
    perUnit: 2.6,
    magnitude: (effect, w) => (effect.scope === undefined ? 1 : w.effectScopeReach[effect.scope]),
  },
  // Mana, priced as the mana it is, by the one number this package already
  // holds for what a point of mana is worth. `spellManaPenaltyPerMana` is what
  // a spell *loses* per point it costs; a mana added is that point handed back,
  // so a ritual for three is worth three of them and a Llanowar-style tap is
  // worth one. Deriving it rather than naming a fresh constant is
  // `createToken`'s reason verbatim: a second opinion about the value of a mana
  // would compete with the one every other row is already priced against, and
  // the two would drift.
  //
  // The whole price is therefore the magnitude, with `base` at zero and
  // `perUnit` at one, and `perUnit` stays the caller's lever — a format where
  // acceleration is dearer moves that number and moves this row with it.
  //
  // What is deliberately not priced: the color *choice*. A source that offers
  // two colors is better than one that offers one, and nothing here measures
  // how much better — the same refusal `exileTarget` makes about the graveyard
  // it denies. Repeatability is not priced here either, and that is not a
  // refusal but a division of labor: a mana ability is reached through
  // `abilityValue`, which charges `activationCostPerMana` and multiplies by
  // `activationUses`, so a permanent that taps every turn and a sorcery that
  // does it once already come out differently without this row knowing which
  // printed it.
  addMana: {
    base: 0.0,
    perUnit: 1.0,
    magnitude: (effect, w, deck) => assumed(effect.amount, w, deck) * w.spellManaPenaltyPerMana,
  },
  createEmblem: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  giveEmblem: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  putThreeCountersAndAnimateArtifact: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  untapArtifactOrCreatureAndCounterIfArtifactCreature: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // The library and graveyard vocabulary, priced by what it does to the board:
  // four of the five do nothing to it at all, and the fifth is removal.
  //
  // A bare shuffle changes no zone contents and no board. It is worth something
  // to a deck that wants to re-randomize a known top, and this evaluator holds
  // one card rather than a deck, so what that is worth is a claim nothing here
  // measures — `scry`'s reason above, and the same zero.
  shuffleLibrary: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // `revealHand`'s number and `revealHand`'s argument, one zone over: it is
  // information, it changes nothing on the board, and how much a look at the
  // top of a library is worth depends on the deck under it. Priced at the same
  // 0.3 rather than at a number invented to separate the two, because nothing
  // here can measure the difference between seeing an opponent's hand and
  // seeing your own next three draws. Flat in the count for `revealHand`'s
  // reason: scaling by cards seen would claim three is three times one.
  revealTopCards: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  // One card reaches hand, so price the move exactly like a one-card draw. The
  // linked life payment is priced by its own following `loseLife` effect.
  revealTopCardToHand: { base: 0.15, perUnit: 0.75, magnitude: () => 1 },
  revealTopCardMayCastSharingType: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  // A tuck is removal (CR 701.19a puts the permanent in a hidden zone, off the
  // battlefield), so it is `destroyPermanent`'s 2.6 with `destroyPermanent`'s
  // split. What a tuck is worth *over* a destroy — the card has to be drawn
  // again rather than reanimated — and what it is worth *under* one — a tuck to
  // the top hands its owner their next draw — are two claims in opposite
  // directions that this single-card evaluator cannot weigh, so it makes
  // neither, exactly as `exileTarget` declines to price the graveyard it
  // denies. No `scopeReach`: the effect carries no scope and reaches one
  // permanent.
  putOnLibrary: { base: 0.0, perUnit: 2.6, magnitude: () => 1 },
  // One opposing body leaves, but the source leaves with it. Half a destroy is
  // the same conservative exchange price used for fight: useful interaction,
  // not unconditional one-card removal.
  putSourceAndTargetOnOwnersLibrariesThenShuffle: {
    base: 1.3,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  // Graveyard denial against a graveyard this evaluator cannot read. It is the
  // hate card whose whole value is the deck across the table, and a
  // single-card evaluator holds neither deck. Small and nonzero for
  // `revealHand`'s reason — a card that does it is better than a card that does
  // not — and flat in `whose`, because "both graveyards" is worth more than
  // "theirs" only when the reader knows what is in them.
  exileGraveyard: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  // Zero, and `setLife`'s reason for a zero rather than a small nonzero: what a
  // shuffle-back is worth is the graveyard it reads and the library it feeds,
  // and its *sign* flips with the deck. It is the whole engine in a deck that
  // mills itself and a blank in a deck that does not, and this evaluator holds
  // one card and no game state. `includeSelf` does not move the number either:
  // a permanent that shuffles itself away is buying repetition, which is a fact
  // about the games ahead rather than about the card.
  shuffleGraveyardIntoLibrary: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  shuffleTargetCardsFromGraveyardIntoLibrary: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // A whole-table reset and a resolving spell's destination are both values of
  // the surrounding game rather than of one card in a deck list. Time
  // Reversal's draw carries the measurable value; these machinery clauses do
  // not receive invented bonuses of their own.
  shuffleHandsAndGraveyardsIntoLibraries: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  exileThisSpell: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // The card was already priced by the search that put it in exile. Returning
  // that same card is the delayed half of one linked operation, so pricing it
  // again would double-count Hoarding Dragon's tutor rather than value a new
  // card. The link is hand-authored and cannot appear without its writer.
  moveSourceLinkedExile: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // Graveyard denial plus a variable hidden-zone purge. Its worth is entirely
  // matchup-dependent, so it takes the same small flat recognition as the
  // graveyard-only primitive and invents no per-card magnitude.
  exileNonbasicGraveyardAndMatchingLibrary: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  // The reveal can become a draw for either seat and depends on a name chosen
  // from outside this evaluator's one-card view. A fixed price would invent
  // deck knowledge this package deliberately does not hold.
  eachPlayerNamesCardThenRevealsTop: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  nameNonlandCardAndExileMatchingOpponentZones: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryThenOwnerNamesCard: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  // The bodies found depend on the deck around this card, which this
  // one-card evaluator deliberately does not inspect.
  revealUntilCreatureCards: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  revealTopCardsToHandMatching: { base: 0.15, perUnit: 0.75, magnitude: () => 1 },
  revealTopCardToHandIfMatching: { base: 0.1, perUnit: 0.4, magnitude: () => 1 },
  exileTopCardsMayPlay: { base: 0.15, perUnit: 0.5, magnitude: () => 1 },
  exileTopCardsPutOntoBattlefield: { base: 0.15, perUnit: 0.5, magnitude: () => 1 },
  // A tutor is worth the card it finds, and which card that is depends on the
  // deck it is in. `@mtg/deckbuild` builds the deck *from* these scores, so a
  // row that read the deck would be circular; the value it wants is the best
  // card the filter reaches, which is not a fact about this card. Priced above
  // a bare draw's 0.9 (`drawCards` at one card) because a search chooses and a
  // draw does not, and well under a removal spell, which is the ordering the
  // printed cards have. Flat in the filter and the destination for the reason
  // every unmeasurable rider in this table is flat: a number invented to
  // separate "put it onto the battlefield" from "put it into your hand" would
  // be a claim nothing measures.
  searchLibrary: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  // The hand vocabulary, priced against the draw it is the mirror of.
  //
  // `drawCards` charges 0.75 per card, and a discard takes one card away for
  // every card a draw adds, so the naive reading is 0.75 back. It is priced
  // under that, at 0.55, and the discount is the one thing this evaluator can
  // say about a discard with a straight face: a drawn card is chosen by the
  // deck it came from and a discarded card is chosen by the player losing it,
  // who pitches the one they wanted least. That is a real gap and its size is
  // not measurable from one card, so the row takes the conservative end rather
  // than inventing a coefficient. Per-card rather than flat, unlike every other
  // information effect here, because a discard is card advantage and card
  // advantage is the one quantity this table already scales linearly
  // (`drawCards`, `millCards`).
  //
  // A fixed discard scales by its printed count. A whole-hand discard has no
  // printed magnitude this one-card evaluator can know, so it uses the same
  // explicit assumption as every other board- or state-dependent amount.
  discardCards: {
    base: 0.0,
    perUnit: 0.55,
    magnitude: (effect, w) => (effect.count === 'all' ? w.computedAmountAssumption : effect.count),
  },
  // The same discard with the choice moved across the table, which is strictly
  // better and is priced strictly higher: 0.75, which is `drawCards`' rate
  // exactly, because the discount above was the whole of the gap between a
  // discard and a draw and choosing closes it. It is not priced *above* a draw
  // even though taking an opponent's best card plausibly beats drawing your
  // own, because how much better depends on what is in their hand and this
  // evaluator holds one card. `revealHand`'s 0.3 is not added on top: the
  // reveal here is the mechanism of the choice rather than a rider, and a card
  // that reveals and then takes is one effect, not two.
  chooseDiscard: { base: 0.0, perUnit: 0.75, magnitude: (effect) => effect.count },
  // `gainLife`'s rate, in the other direction, and the anchor is deliberate: a
  // drain moves a life total by N and does nothing to the board, which is the
  // whole of what a life gain does too. It is emphatically *not*
  // `dealDamage`'s 0.55, because that rate is paid for killing creatures and a
  // life-loss effect kills none — the asymmetry `loseLife`'s own docblock in
  // `@mtg/dsl` names is a reason to price it *below* damage, and this is the
  // number that does. No `scopeReach`: the effect carries no scope.
  loseLife: { base: 0.0, perUnit: 0.1, magnitude: (effect, w, deck) => assumed(effect.amount, w, deck) },
  // Zero, and `shuffleLibrary`'s reason for a zero rather than a withheld rate.
  // What this effect is worth is `|N - your current life|` and its *sign* flips
  // with which side of N the total is on: the same printed card is a heal at 4
  // life and a self-inflicted loss at 30. This evaluator holds one card and no
  // game state, so it cannot read the term that decides even the direction, and
  // a number invented here would be a claim about a life total nothing has
  // measured.
  setLife: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  takeExtraTurn: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  setPlayerLifeTotal: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  givePoisonCounters: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  loseGame: { base: 0.0, perUnit: 8.0, magnitude: () => 1 },
  creaturesAttackSourceNextTurnIfAble: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  creatureAttacksSourceNextTurnIfAble: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  winGame: { base: 0.0, perUnit: 8.0, magnitude: () => 1 },
  exileColoredPermanentsManaValueChosenX: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  chooseUpToSevenPermanentsFromHand: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // A Fog: small, nonzero, and flat, for `exileGraveyard`'s reason. What it is
  // worth is the size of the combat step across the table, which is a fact
  // about the opponent's board rather than about this card — but a deck that
  // holds one is better off than a deck that holds a blank, so the row is not a
  // zero. `revealTopCards`' 0.3 rather than a number invented to separate the
  // two, because nothing here can measure the difference.
  preventCombatDamage: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  // Druid's Deliverance protects fewer recipients than Fog, but this
  // context-free evaluator cannot measure either combat's recipients. Keep the
  // same small nonzero floor rather than inventing a board-width distinction.
  preventCombatDamageToYou: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  transformCreatureUntilEndOfTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  chooseBlockersThisCombat: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // The row above, aimed rather than blanket, and worth more for it: a Fog
  // stops one combat step for the whole table, this stops every source of
  // damage — combat or a burn spell — aimed at one chosen creature, which is
  // Dawn Charm's first mode rather than a wider Holy Day. Still flat and still
  // small, for `preventCombatDamage`'s reason unchanged: what it is worth is
  // which removal spell or which attack it answers, a fact this evaluator
  // holds one card and no game state to read. Priced above the Fog it sits
  // beside and below `gainLife`'s per-point rate, because "saves a creature
  // outright" is worth more than "saves some damage" but is still a number
  // this row cannot pin to a real trade.
  preventAllDamageToTarget: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  preventNextDamage: { base: 0.3, perUnit: 0.1, magnitude: (effect) => effect.amount },
  // Safe Passage's wider one-sided shield. It remains flat because the value
  // is the damage events the future turn presents, not a magnitude on the card.
  preventAllDamageToYouAndCreaturesYouControl: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  // The prevention half is contextual like Safe Passage, while every point
  // actually prevented becomes a point of ordinary source-attributed damage.
  // Price the shield once, then use damage's established per-point rate for
  // the linked retaliation rather than inventing a second damage valuation.
  // Harm's Way: a one-shot shield that turns the next two points of a chosen source's damage into
  // damage at a target of the caster's choice, priced like the shield-and-retaliate it resembles.
  redirectNextDamageFromChosenSource: { base: 0.7, perUnit: 0.55, magnitude: (effect) => effect.amount },
  preventNextDamageToYouAndRetaliate: {
    base: 0.7,
    perUnit: 0.55,
    magnitude: (effect, w, deck) => assumed(effect.amount, w, deck),
  },
  // Silence's value is the unknown future spell it denies. Keep the estimate
  // flat and small, as with Fog: a deck list has no opposing hand to inspect,
  // but the effect is not a blank merely because its answer is contextual.
  cantCastSpellsThisTurn: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  castSorceriesAsThoughFlashUntilYourNextTurn: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // A loot box roll is one noncreature box token, so it takes a small flat
  // value; the tier it lands on is unknown at deck building.
  rollForLootBox: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  // Autumn's Veil is likewise contextual interaction. The color count is not
  // a magnitude: two narrow colors do not make twice the future stack or
  // targeting event available, so the static evaluator keeps one flat value.
  protectSpellsAndCreaturesFromSpellColorsThisTurn: {
    base: 0.5,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  // Both are contextual stack interaction. A static card evaluator has no
  // target spell or replacement tuple to value, so it records a small flat
  // interaction value rather than inventing a magnitude from absent state.
  changeSpellTargets: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  copySpell: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  copyNextInstantOrSorceryThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  // One fair deterministic coin has half of each printed branch's value. The
  // nested union excludes another flip, so this expected-value calculation is
  // finite and delegates every instruction to its ordinary pricing row.
  flipCoin: {
    base: 0.0,
    perUnit: 1.0,
    magnitude: (effect, weights, deck) => {
      const branchValue = (effects: readonly Effect[] | undefined): number =>
        (effects ?? []).reduce((sum, nested) => {
          const pricing = weights.effectValue[nested.kind];
          return sum + pricing.base + pricing.perUnit * effectMagnitude(nested, weights, deck);
        }, 0);
      return (branchValue(effect.winEffects) + branchValue(effect.loseEffects)) / 2;
    },
  },
  // Recursion, priced as the card it buys back, which is a card this evaluator
  // does hold — unlike `searchLibrary`, whose value is the best card in a deck
  // it cannot read. What it buys back is nonetheless a *spent* card rather than
  // a chosen one, so it prices under a tutor's 1.2 and above a bare draw's 0.9:
  // the graveyard is a smaller and worse-ordered pool than a library, and the
  // effect still chooses within it.
  //
  // Flat in `whose`, `filter` and `destination` for the reason every
  // unmeasurable rider in this table is flat. The destination is the one that
  // tempts a coefficient — putting a creature onto the battlefield is plainly
  // worth more than putting it into a hand, since it skips the mana — and the
  // temptation is refused here for `searchLibrary`'s stated reason: the size of
  // that gap is the mana value of a card in a graveyard this row is not handed.
  chooseFromGraveyard: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  chooseFromHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  // A mandatory self-bounce is usually a drawback, but this evaluator prices
  // effect magnitude rather than controller-relative sign. Keep it flat like
  // the graveyard choice: the board state determines whether replaying an ETB
  // is upside or whether the returned creature is pure tempo loss.
  chooseFromBattlefield: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  // CR 702.95a: an optional pairing; what it buys is the paired static printed beside it.
  pairCreatures: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  // CR 400.7: re-triggering entry abilities is the whole of a blink's value, and
  // the board decides how much that is, so it is flat like the other choices.
  blinkPermanent: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  // A revealed-hand choice is always linked to a second, outcome-specific
  // operation. The hand contents decide its true value, so keep one flat card
  // of value here rather than pretending the filter measures that hidden zone.
  chooseFromRevealedHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  // Flat, and low, and the reason is the one `vocabulary.ts` gives for leaving
  // the kind unpriced by the color pie: an untap is worth whatever the board
  // makes it worth. Untapping a mana source is a ritual, untapping a blocker is
  // a Fog, untapping a permanent that was never tapped is nothing at all, and
  // this evaluator holds one card and no board. It prices a shade under the
  // `tapPermanent` a Voltaic Key untaps for, because a tap takes an opponent's
  // permanent out of a turn it wanted and an untap gives back one this seat
  // spent on purpose, which is the smaller half of the same trade.
  untapPermanent: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  untapPermanents: { base: 0.0, perUnit: 0.5, magnitude: (effect) => effect.upTo },
  tapOrUntapPermanent: { base: 0, perUnit: 0, magnitude: () => 1 },
  // A one-turn shield from the color the opponent is about to use, priced as the keyword grant is.
  grantProtectionFromChosenColorUntilEndOfTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  grantChosenKeywordUntilEndOfTurn: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  removeAllCounters: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  removeCounters: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  adjustEachCounterKind: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  doubleEachCounterKind: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  exileAndReturnSelfTransformed: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  revealTopCardPutLandOntoBattlefieldOtherwiseHand: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  getEnergy: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  payEnergy: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  becomeArtifactCreatureUntilEndOfTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  exileTopCardFaceDownLinked: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  returnLinkedExileToOwnersHands: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  payXRevealMatchingToHand: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  putLinkedExileCreature: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  revealTopPlayFreeOrExile: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  revealTopCreatureToBattlefieldOrMayBottom: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfAtEndStepIfActivatedAtLeast: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetAtNextEndStep: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  destroyOneOfTargetsAtRandom: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  tapSubtypeDealDamageAndBacklash: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  exileLibraryPutExiledOnTop: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  eachOtherPlayerCopiesSpell: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  shuffleOwnedPermanentsRevealToBattlefield: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  returnRandomFromGraveyard: { base: 0.6, perUnit: 0.3, magnitude: (e) => e.count },
  putCounterAndIfAtLeastRemoveAndTransform: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  lookTopMayRevealMatchingTransform: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  dealTriggeringDamageToDamagedPlayersCreatures: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  createTokenCopy: { base: 1.5, perUnit: 1.0, magnitude: (e) => e.count ?? 1 },
  eachPlayerChoosesCreatureDestroyRest: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  choosePermanentTypeReturnFromGraveyard: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  millAndDealGreatestManaValueDamage: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  shuffleSelfRevealSameNameToBattlefieldMillRest: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  exchangeLifeWithSourceToughness: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  millBottomIfCreatureCreateToken: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  exileGraveyardCardIfCreatureGainLife: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  returnAllCreaturesFromAllGraveyardsAsBlackZombies: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  putCounterAndCreateLinkedCounterToken: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  defendingPlayerRevealUntilLandMillAndPump: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  destroyAllAttachedToController: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  dealDamageAndTargetDealsPowerToSource: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificeCreatureThenSearchCreatureToHand: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  exileTriggeringCardAndCreateToken: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  exileFromGraveyardCount: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToEnchantedPlayerOrPlaneswalker: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  grantProtectionFromNonSubtypeCreaturesUntilEndOfTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryForAuraSubtypeAttachToTargetPlayer: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  clashWithOpponent: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  modifyCreatureTypesUntilEndOfTurn: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  copyTriggeringActivatedAbility: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  eachPlayersLifeBecomesHighest: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  preventAllDamageFromChosenColorSourceThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  putIncrementalCounters: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  revealUntilNonlandCards: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  setTargetLandBasicTypeUntilEndOfTurn: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  animateTargetLandBySubtypeCount: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  putCounterAndGrantLandType: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  becomeCopyUntilNextTurn: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  createHasteCopyTokenExileAtEndStep: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerDiscardsHandThenDrawsSame: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  thirdResolutionBonus: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  returnCreatureWithFragileCounter: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  sacrificeEnchantedAndReattachAura: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  revealCountedHandCardsChooseDiscard: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  chooseControlledSubtypeDealsPowerDamage: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  playLinkedHideawayCardIf: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  castHandSpellMatchingCastNameFree: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  nameCardMillAndGainLife: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  targetCreatureBlocksTargetCreatureThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  putCreatureFromHandAndAttachSource: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  exileTriggeringCardLinked: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfAndReturnLinkedExile: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  exileTopCardsFaceDownLinked: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  putAnyNumberGraveyardCreaturesOnTop: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerShufflesLibrary: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  returnFromGraveyardGainHasteIfSubtype: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  damageAttackingOrBlockingOfTargetPlayer: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificeTargetAtNextEndStep: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToEachNonSubtypeCreature: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  tapTargetAndFreezeIfWonClash: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  createTokenWithHasteIfWonClash: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  tapAllLandsTargetPlayerControls: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  tapAllCreaturesOpponentsControl: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  destroyAllCreaturesByManaValue: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  drawCardIfControlSubtype: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  returnCreatureFromGraveyardMvAtMostX: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  upToXTargetCreaturesGainKeyword: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  damageTargetCreatureController: { base: 0.5, perUnit: 0.2, magnitude: (e) => e.amount },
  maySacrificeSubtypeForExtraTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToAnyTargetDealtDamageThisTurn: { base: 0.5, perUnit: 0.2, magnitude: (e) => e.amount },
  exileTargetCreateChangelingToken: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  exileAnotherReturnAtNextEndStep: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  createTappedAttackingToken: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  triggeringPlayerDrawsCards: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  untapAllSubtypeYouControl: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  debuffBySubtypeCountUntilEndOfTurn: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetCreatureWithAnyCounter: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  threatenTargetSubtype: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  pumpGrantAndSacrificeAtNextEndStep: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  addOneManaOfAnyColor: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  putCounterOnSelfPermanent: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryToGraveyard: { base: 1.0, perUnit: 0.2, magnitude: (e) => e.count ?? 1 },
  searchLibraryConstrained: { base: 1.6, perUnit: 0.3, magnitude: () => 1 },
  searchLibrarySameNameAsTarget: { base: 1.3, perUnit: 0.2, magnitude: (e) => e.count ?? 1 },
  searchLibraryAndGraveyard: { base: 1.8, perUnit: 0.3, magnitude: (e) => e.count ?? 1 },
  lookTopSelect: { base: 1.4, perUnit: 0.2, magnitude: () => 1 },
  lookTopSplitZones: { base: 1.6, perUnit: 0.2, magnitude: (e) => e.count },
  lookTargetPlayerTopLibrary: { base: 0.8, perUnit: 0.1, magnitude: () => 1 },
  lookTopOneBranch: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  // Pareto 28A
  addManaOfChosenColorPerCounter: { base: 0.0, perUnit: 0.0, magnitude: () => 0 },
  mayExchangeControlWithTriggeringSpell: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  lookTopXRevealToHandRestBottomRandom: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerSeparatesIntoThreePilesSacrificeRandom: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  exileTopLibraryOfTargetPlayerLinked: { base: 0.4, perUnit: 0.1, magnitude: (e) => e.count },
  counterTargetSpellWithSameNameAsLinkedExiled: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  preventAllDamageToAndByTargetPermanentUntilNextTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  createEmblemEndStepToken: { base: 4.0, perUnit: 0.0, magnitude: () => 1 },
  revealTopMayPutOntoBattlefieldWithCounterAndType: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  mayPayCreateEnchantmentCopyTokenHasteExileEndStep: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  preventNextDevotionDamageToTargetCreature: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  reflectPreventedDevotionDamage: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  dealGraduatedDamageThreeDistinctTargets: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  pumpAndGrantKeywordsUpToOneTargetCreatureUntilEndOfTurn: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  createEmblemPreventAllButOneDamage: { base: 4.0, perUnit: 0.0, magnitude: () => 1 },
  createLandMineTokenAndFlipCoinSelfDamage: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  mayPayCopyTriggeringAbility: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  createTappedTokenIfPaidDiscardSubtype: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  preventAllDamageToTargetFromChosenColor: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  giveEmblemAttackersAgainstOwnerPumpTrample: { base: 4.0, perUnit: 0.0, magnitude: () => 1 },
  grantExtraLoyaltyActivationThisTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putEachAttackingCreatureOnOwnersChoiceTopOrBottomOfLibrary: { base: 2.8, perUnit: 0.0, magnitude: () => 1 },
  chooseHandCardOpponentGuessesManaValueGreaterThan: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  preventAllDamageToSelfFromTargetCreature: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToCreatureAndIfEnchantmentController: { base: 1.6, perUnit: 0.2, magnitude: (e) => e.amount },
  returnTargetCreatureAndAttachedAurasToHand: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  putTargetCreatureBeneathTopLandCountCards: { base: 2.1, perUnit: 0.0, magnitude: () => 1 },
  destroyAllPermanentsAtNextEndStep: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  mayExileCombatPartnerLinked: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  takeExtraTurnsPerCountersRemoved: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  createXXCreatureTokens: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  tapTargetCreatureDoesNotUntapWhileSourceTapped: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  addOneManaOfAnyTypeLandProduced: { base: 0.0, perUnit: 0.0, magnitude: () => 0 },
  bounceOpponentsCreaturesWithToughnessAtMostLandCount: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerRevealsTopMayMillOrAllDraw: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  mayExchangeControlNonlandAndOpponentSharingType: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  exileTargetCreatureFromGraveyardOwnerCreatesToken: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  distributeCountersAmongUpToNTargets: { base: 1.8, perUnit: 0.2, magnitude: (e) => e.count },
  gainExactLife: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  striveGrantAttackTokenUntilEndOfTurn: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  striveExileCreaturesAndAttachedAuras: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  striveTargetsBecomeCopyOfChosenCreatureUntilEndOfTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  striveExileCreaturesControllersCreateTokens: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  striveCreateHasteTokenCopiesExileAtEndStep: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  strivePumpAndGrantTapFightUntilEndOfTurn: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  extraLandPlayThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  changeTargetToSelf: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  revealTopCardMayPlayOrExile: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  revealTopCardBranchByType: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerDiscardsHandDrawsGreatest: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  chooseCardInHandDiscardRest: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  setCreatureCharacteristicsUntilEndOfTurn: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfAtEndOfCombat: { base: 0.0, perUnit: 0.0, magnitude: () => 0 },
  skipNextCombatPhase: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  endTheTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  drawCardsWhenCreatureDealsCombatDamageThisTurn: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  controlPlayerNextTurn: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  searchZonesForCardAndAttach: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryForCopiesOfControlledCreatures: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  scrambleControl: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  putSourceCardOnTopOfLibrary: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  exileUncastEnteringCreaturesUntilEndOfTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  millCardsRepeatIfNonlandShareColor: { base: 0.6, perUnit: 0.3, magnitude: (e) => e.count },
  revealOpponentTopCastSpellsFree: { base: 2.8, perUnit: 0.5, magnitude: (e) => e.count },
  revealTopXPutLandsOntoBattlefieldTapped: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  revealTopToHandRestGraveyard: { base: 0.9, perUnit: 0.4, magnitude: (e) => e.count },
  revealHandMayChooseCardDiscardElseDiscard: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentWithoutSubtypeLosesLife: { base: 0.4, perUnit: 0.4, magnitude: (e) => e.amount },
  targetCreatureDealsPowerDamageToEachOtherCreatureAndEachOpponent: {
    base: 3.2,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  createTokenCopyOfTriggeringCreatureHasteExileEndStep: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  preventCombatDamageByFilterThisTurn: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  shuffleHandAndOwnedPermanentsDrawPutLands: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  revealTopIfCreatureDrawPowerGainToughness: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  returnNonlandPermanentsManaValueChosenXOrLess: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToEachOpponentAndGiveUpkeepDamageEmblem: { base: 3.5, perUnit: 0.3, magnitude: (e) => e.damage },
  returnTriggeringCreatureAtNextEndStep: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  regenerateAllOtherControlledCreatures: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pumpTriggeringCreaturePerOtherControlledCreature: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  untapTargetIfRenowned: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  addManaPerRemovedCounter: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  addManaAnyCombinationRemovedCounters: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  returnSubtypeCreatureOrPlaneswalkerFromGraveyard: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  searchBasicLandTappedUntapIfLandsAtLeast: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  searchBasicSubtypesTappedGainLife: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  animateLandSpecial: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  exileUpToCardsFromGraveyardsLinked: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  sacrificeUnlessLandEntry: { base: -0.4, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfIfNoCounters: { base: -0.2, perUnit: 0.0, magnitude: () => 1 },
  skipSelfNextUntap: { base: -0.3, perUnit: 0.0, magnitude: () => 1 },
  putGraveyardCardOnLibrary: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  destroyNonlandEqualSourceCounters: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  mayExileHandCardToUntapSelf: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  drawAndLoseLifeEqualHandSize: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  searchGateAndWinIfTenDifferent: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  nextSpellCantBeCounteredThisTurn: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  millAndReturnCreatureFromGraveyard: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  createMapToken: { base: 0.7, perUnit: 0.4, magnitude: (e) => e.count },
  exileTargetGraveyardCard: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  addManaUrzaTron: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  addManaChosenColorEqualChosenTypeCount: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  exileTopCardPlayUntilNextEndStep: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  mayDiscardThenDraw: { base: 0.6, perUnit: 0.2, magnitude: (e) => e.count },
  preventCombatDamageByTarget: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopOfTargetLibrary: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  removeDisjunctivePermanent: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  removeTargetAndSameName: { base: 2.6, perUnit: 0.0, magnitude: () => 1 },
  removeTargetWithFollowup: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  conditionalRemovePermanent: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  destroyPermanentUnlessPenalty: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  counterAbilityFiltered: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  counterSpellUnlessDynamicToll: { base: 1.9, perUnit: 0.0, magnitude: () => 1 },
  conditionalCounterSpell: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  counterSpellUnlessPenalty: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  exileGraveyardWithFollowup: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  watchTargetCreatureDamageDiesControllerLosesLife: { base: 0.7, perUnit: 0.2, magnitude: (e) => e.lifeLoss },
  revealUntilLandsAndMill: { base: 1.0, perUnit: 0.3, magnitude: () => 1 },
  createTokenCopyOfTarget: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  wheelDiscardAndDrawGreatest: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  moveCounters: { base: 0.8, perUnit: 0.2, magnitude: () => 1 },
  setTeamBasePtUntilEndOfTurn: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  returnCreaturesWithManaValue: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  createDynamicPtToken: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  turnLifeAndPreventionLock: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  preventCombatDamageByCreaturesWithoutCounter: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  returnPermanentAndOwnerDiscards: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  gainLifeEqualToTargetPowerPlusToughness: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificeMultipleTypesAndDamage: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  millAndDrawPerMatching: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  forceBlockUntapOthersCantBlock: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  gainControlOfAllPermanentsYouOwn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  exileSelfReturnAtNextUpkeepWithHaste: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  shuffleSelfAndTargetGraveyardCards: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  pumpSelfPerBlockedCreature: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  creaturesYouControlEnterWithAdditionalCounterThisTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  forEachOpponentPrimordial: { base: 2.6, perUnit: 0.0, magnitude: () => 1 },
  becomeCopyOfTargetLandKeepingAbility: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  becomeCopyOfTriggeringCreatureCardKeepingTraits: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putLoyaltyPerTargetOpponentCreature: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  animatePlaneswalkerEqualToLoyalty: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  exileAllOtherPermanents: { base: 3.5, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopMayRevealCardTypeToHand: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  counterSpellUnlessPaysGreatestPower: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  chooseCombatKeywordForTeam: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  drawLibraryPutOneOnTopNoMaxHandSize: { base: 3.5, perUnit: 0.0, magnitude: () => 1 },
  exileTopAndPutCreatureOntoBattlefield: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  gainControlOfAllArtifactsPlayerControls: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  dividedXDamageTapAndLockNoncreature: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  drawThenExileFromHandLinked: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  returnLinkedExiledToHand: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  revealTopPutMatchingToHandRestGraveyard: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  createTokenWithReanimateNamedAbility: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  createDelayedOpponentGraveyardLifeLoss: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerRevealTopLoseLifeAndDraw: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  searchDistinctCreaturesRandomToHand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  shuffleRevealTopCastOrPutLandAndBounce: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  payAnyLifeRevealHandExileOne: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  defendingPlayerDiscards: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  destroyArtifactOrEnchantmentDefendingPlayerControls: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  controllerSacrificesSourceAndDraws: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  enchantedLandControllerAddsAnyColorMana: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  destroyNonlandPermanentsMvXDamagedControllers: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  destroyNonlandPermanentsMvEqualsSourceCounters: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  destroyAllOtherPermanentsExcept: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  destroyAllTappedCreatures: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerSacrificesAttackingCreatures: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  tapTargetsAndUnattachEquipment: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  exileUntilNextEndStep: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfUnlessBounceControlled: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfUnlessDiscardCard: { base: -0.7, perUnit: 0.0, magnitude: () => 1 },
  createTokensForEachAttachedEquipment: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  preventAllDamageDealtByTargets: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  preventAllDamageFromChosenSourceToYou: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  payXToGainXLife: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  payManaToDealDamage: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  returnTriggeringPermanentToOwnersHand: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  loseLifeUnlessDiscard: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  addCardTypeUntilEndOfTurn: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  grantProtectionFromCardTypeUntilEndOfTurn: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  creatureDealsPowerDamageToTargetWithKeyword: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToTwoDistinctTargets: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  destroyLandAndDamageController: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  destroyArtifactAndPumpSelfByManaValue: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  returnCardTypeFromGraveyardAndGainManaValueLife: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  destroyCreatureControllerLosesLifeCreaturesDiedThisTurn: { base: 1.9, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentLosesXLifeYouGainLifeLost: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  discardCardReturnSelfIfLand: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  revealTopDealMvDamageAndReturnIfLand: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerShufflesHandDrawsSameMetalcraftDamage: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  sacrificeTargetThenRevealUntilPutOntoBattlefield: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  revealTopXPutPermanentsMvAtMostXRestGraveyard: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  gainControlOfEquipmentAndAttachUntilEndOfTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  tapXUntappedSubtypePumpAndDamage: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  returnOpponentGraveyardCardMvXTappedAndMillX: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  putCountersOnEachCreatureTargetPlayerControls: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  putCountersOnEachOtherCreature: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putCountersOnAnyNumberControlledLands: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  becomeArtifactCreatureWithCounterPt: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  imprintExileCardFromHand: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  imprintLookTopExileFaceDownRestBottom: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  turnLinkedExileFaceUpPutIfCreature: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  imprintExileTriggeringCardReplacingPrevious: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  createTokenCopyOfLinkedExile: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  imprintSearchLibraryLand: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  returnTriggeringCardAndAttachSelfIfPaid: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  sacrificeUnattachedPermanent: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  copySpellTargetingOnlySingleSubtype: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  tapTargetArtifactLockWhileSourceTapped: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  untapEachOtherMatchingYouControl: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  counterTargetSpellTargetingControlledPermanent: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  nameNonlandCardAndExileAllPlayerZones: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  exileTopLibrary: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  becomeChosenBasicLandTypeUntilEndOfTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  grantLandwalkUntilEndOfTurn: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  setControlledCreaturesBasePtAndAllTypesUntilEndOfTurn: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  grantCastFromGraveyardThisTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  // One future untap denied, without the immediate board swing a tap buys.
  // Flat because the effect reaches one permanent and carries no magnitude.
  skipNextUntap: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  // Detain denies combat and every activation for roughly one turn cycle.
  detainPermanent: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  // One keyword on one creature for one turn: a combat trick, which is what
  // the row above `pumpUntilEndOfTurn` prices a small pump as. A flat base and
  // no per-unit term, because there is no unit — the magnitude of a grant is
  // the body it lands on, and a deck evaluator holding a card list has not
  // seen a board.
  //
  // `scopeReach` is the one thing this row can say about size, and it says it
  // for the reason the pump above does: the number of bodies is the one part of
  // "how big is this" that does not need a board, and Overwhelming Stampede
  // handing a whole team trample is not a combat trick priced at 0.8.
  grantKeywordUntilEndOfTurn: {
    base: 0.8,
    perUnit: 0.0,
    magnitude: (effect, w) => scopeReach(effect, w),
  },
  // Evasion for one turn on one creature, priced level with the grant above and
  // for the same reason: a deck evaluator holds a card list and no board, so the
  // magnitude of "gets through this turn" is the body it is aimed at, which this
  // seat cannot see. Slightly under `grantKeywordUntilEndOfTurn` because that
  // row's keyword can be lifelink or deathtouch or trample and this one is
  // always the narrowest of the three.
  cantBeRegeneratedThisTurn: { base: 0.1, perUnit: 0.0, magnitude: () => 1 },
  cantBeBlockedThisTurn: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  // Pulling a blocker out of position is the same trade `tapPermanent` makes —
  // an opponent's creature spends the turn somewhere it did not choose — and it
  // is priced under it, because a tap removes the creature from combat outright
  // while a lure only decides where it stands, and it may kill the thing that
  // lured it on the way in.
  attacksYouThisTurnIfAble: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  // Diminish. Flat and boardless for the third time in this stretch of the
  // table, and here the reason is sharpest: the size of a base P/T set is the *gap*
  // between the printed numbers and the numbers the creature already has, and
  // a deck evaluator holds a card list. "Base 1/1" is removal aimed at a 5/5
  // and a blank aimed at a 1/1, and no per-unit term over `effect.power` can
  // tell the two apart without the body.
  //
  // Level with `grantKeywordUntilEndOfTurn` rather than under
  // `cantBeBlockedThisTurn`, and above neither by accident: a set can take an
  // attacker out of a combat outright and finishes a damaged creature the way
  // no evasion grant does, but it lasts a turn, which is what keeps it under
  // `returnToHand`'s 1.0 for a bounce that is gone for good.
  setBasePtUntilEndOfTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  animateLandWhileSourceOnBattlefield: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  animateSourceUntilEndOfTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  animateTargetLands: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  // The first negative row in this table, and the sign is the whole entry. Every
  // other primitive here is something a card does to the board on its
  // controller's behalf; this one takes a permanent off that controller's own
  // board (CR 701.17). Ball Lightning and Arc Runner pay for their stats with
  // it, which is exactly a cost, and a zero would have priced them as free.
  //
  // `-destroyPermanent`'s magnitude, because that is what it is: the same
  // removal, aimed at the wrong side of the table. Flat, with no `scopeReach` —
  // the effect names the source and only the source, so there is no group for a
  // reach to multiply.
  sacrificeSelf: { base: -2.6, perUnit: 0.0, magnitude: () => 1 },
  // Removal, but not the caster's own pick (CR 701.17a): the target answers
  // with whichever creature they can most afford to lose, never the one this
  // seat would have named, and answers with nothing at all when they control
  // none. `destroyPermanent`'s 2.6 prices a caster naming the exact card that
  // dies; this row prices the same removal with the choice handed to the other
  // side of the table, so it sits below that ceiling for what the choice gives
  // away rather than at it. No `scopeReach`: the effect names one player and
  // no sweep, `sacrificePermanentEffect`'s stated cut in `@mtg/dsl`.
  sacrificePermanent: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  keepPermanentOfEachTypeThenSacrificeRest: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  separateIntoPilesSacrifice: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfIfEnchantedCreatureHasCounters: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // A fixed source card bought back from its own graveyard. It is below the
  // chooser-based recursion row because it cannot select the best spent card;
  // repeatability is priced by the activated-ability cost path around it.
  returnSourceFromGraveyard: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  returnDepartedSourceToOwnerHand: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  putDepartedSourceOnTopOfOwnerLibrary: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  shuffleSourceIntoOwnerLibrary: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // Necrotic Plague's return is neither a free creature nor ordinary card
  // recursion: it restores the Aura as a hostile attachment to the chosen
  // creature. Price the board swing at the single-creature-answer anchor.
  attachSource: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  returnSourceAuraToOwnerHand: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  returnSourceAuraAttached: { base: 2.6, perUnit: 0.0, magnitude: () => 1 },
  // A regeneration shield is contextual future protection, priced at the
  // same flat combat-trick baseline as a temporary keyword grant. The live
  // permanent it protects is a board fact this card-only evaluator cannot
  // inspect, so the row deliberately carries no magnitude.
  regeneratePermanent: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  // Its magnitude is the live source counter count, which this boardless
  // evaluator does not know. Keep the authored effect neutral rather than
  // inventing a fixed board state.
  doubleSourceCounters: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  monstrosity: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // A temporary color overwrite is contextual glue rather than standalone
  // power; Incite's attack requirement carries the card's board value.
  setColorsUntilEndOfTurn: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  attacksThisTurnIfAble: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  canAttackThisTurnAsThoughNoDefender: { base: 0.25, perUnit: 0.0, magnitude: () => 1 },
  cantBlockThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  blocksThisTurnIfAble: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  blocksSourceThisTurnIfAble: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  canBlockAdditionalCreatureThisTurn: { base: 0.25, perUnit: 0.0, magnitude: () => 1 },
  mustBeBlockedThisTurnIfAble: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  watchCreatureDiesThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  cantBlockSourceThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  // Temporary control is board-dependent twice over: the stolen body's value
  // and the combat it enters both live outside a deck list. Keep the row flat
  // at a removal-shaped baseline; the simulator prices the actual body.
  gainControlUntilEndOfTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  // Permanent control is both removal and a body gained, but the body's live
  // value remains board-dependent. Keep one conservative flat hand-authored
  // price; the simulator evaluates the actual target.
  gainControl: { base: 3.4, perUnit: 0.0, magnitude: () => 1 },
  // A control exchange is the difference between two live permanents. A deck
  // list has neither body nor controller state, so it stays neutral here and
  // the simulator prices the actual pair.
  exchangeControl: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // A subtype is worth only what another card makes it worth.
  addSubtype: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  // A source donation is a contextual exchange, not standalone card value:
  // the recipient gains the permanent, while cards such as Jinxed Idol make
  // that permanent a liability. The simulator can read the live board; a deck
  // list cannot choose a generally correct sign.
  targetPlayerGainsControlOfSelfPermanent: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  reorderTopLibrary: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  selectFromTopLibrary: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  separateTopLibraryIntoPiles: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  // A symmetric hidden-zone reset has no stable deck-list value without both
  // live hands and graveyards; the simulator observes the actual operation.
  exileHandsAndGraveyards: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  grantFlashbackUntilEndOfTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  exileSelfUnlessSacrificeAnotherCreature: { base: -1.0, perUnit: 0.0, magnitude: () => 1 },
  opponentMayTakeDamageToSacrificeSelf: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  sacrificeRandomPermanentRepeatIfNonland: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfUnlessPayManaPerOtherCreature: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  exileXPerPlayerPermanentsOrHand: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  attachAurasToSelf: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  castSpellsAsThoughFlashThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  putCardFromHandOnBottomOfLibrary: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  forEachCreatureSacrificeUnlessPayLife: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileTopPermanentRepeat: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  orderedTypeSacrifice: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileOpponentLibraryUntilNonlandMayCastFree: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  preventAllCombatDamageToAndBySourceThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  preventAllCombatDamageByOtherCreaturesThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  allCreaturesAbleToBlockTargetDoSoThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  preventNextDamageToYouAndPermanentsAndRetaliate: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  copyEnchantedCreatureOntoOtherNontokenControlledCreatures: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  transformSelf: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  putCreatureFromHand: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  playTargetFromGraveyardFree: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  thisTurnOnLifeGainOpponentsLose: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  mayDrawThenDiscard: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  transformMatching: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  preventCombatDamageExceptBySubtypes: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToTargetAndControlledCreature: { base: 1.5, perUnit: 0.5, magnitude: () => 2 },
  moveCounter: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  moveAura: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  revealTopCardLandToBattlefieldOrHand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryExileThenOpponentMayReturnOrDraw: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopPutMatchingToBattlefield: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopRevealToHandRestBottom: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  returnAllFromYourGraveyardToHand: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  grantNoMaximumHandSizeForRestOfGame: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopMayCastFree: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  becomeCopyOfTargetExceptSelfAbility: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  animateTargetArtifact: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  createTokenCopyOfTriggeringObject: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  imprintEachPlayerTopCards: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  exileTriggeringSpellMayCastOtherLinked: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  attachTargetEquipmentToTargetCreature: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  // Wave 19B New Phyrexia Limited primitives (unmeasured conservative baselines).
  grantProtectionFromArtifactOrChosenColorUntilEndOfTurn: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  returnEquipmentFromGraveyardMayAttachToSelf: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToBlockedCreaturesThisCombat: { base: 0.0, perUnit: 0.8, magnitude: (e) => e.amount },
  permanentsEnterTappedThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  becomesArtifactInAdditionUntilEndOfTurn: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  creaturesGainBounceOnDamageToOpponentUntilEndOfTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  castOpponentGraveyardInstantOrSorceryFree: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopXPutOneHandRestBottom: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopTwoOpponentMayExileOneRestTop: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  exileCardFromHandLinked: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  restartGameLeavingLinkedExile: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  searchOpponentLibraryPutIntoGraveyard: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  searchOpponentLibraryExileFaceDownPlayable: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileMatchingNameFromOwnerZones: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryBySacrificedManaValuePlusOne: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryPutOnTopAfterShuffle: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  putOnBottomOfOwnersLibrary: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  exileTopCardLandToBattlefieldOrCastFree: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  addManaMatchingTappedLand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  addManaOfChosenColor: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  addManaSpendOnlyCardTypes: { base: 0.0, perUnit: 0.6, magnitude: (e) => e.produces.length },
  nonartifactCreaturesCantBlockThisTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  removeUpToXCountersAndPumpSelf: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  removeUpToNCountersFromNoncreatureArtifact: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  tapCreatureAndExileIfMetalcraft: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnCreatureWithManaValueXHasteExileEndStep: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  sacrificeEnchantedPermanent: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  enchantedPermanentDealsDamageToOwner: { base: 0.0, perUnit: 0.8, magnitude: (e) => e.amount },
  thatLandDoesNotUntapNextStep: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  counterTriggeringSpellUnlessPays: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  triggeringPlayerLosesLifeUnlessPays: { base: 0.0, perUnit: 0.5, magnitude: (e) => e.amount },
  sacrificePermanentsEqualToTriggeringDamage: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  lookAtTargetPlayerHand: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetPermanentControllerLosesLife: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetCreatureTriggeringPlayerControls: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  triggeringPlayerDiscardsPerPoison: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToTriggeringPlayer: { base: 0.0, perUnit: 0.6, magnitude: (e) => e.amount },
  addManaForEachSourceCounter: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  dealDamageEqualToSourceCounters: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  discardPerSourceCounter: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  createMyrTokensPerSourceCounter: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  triggeringPlayerMillsEqualToLifeLost: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageEqualToTriggeringSpellManaValue: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerLosesLifeEqualToSourcePower: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  gainLifeEqualToCreaturesPlusArtifacts: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  switchPowerAndToughnessUntilEndOfTurn: { base: 0.25, perUnit: 0.0, magnitude: () => 1 },
  becomeCopyUntilEndOfTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  attachAuraToCreature: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  sacrificeAllMatching: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  returnTriggeringCardToBattlefieldUnderYourControl: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  tapAnyNumberOfCreaturesGainLifePer: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  exileTopMayCastFree: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  castFromOutsideGame: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopLibrary: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  revealTopCardManaValuePayoff: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  revealUntilNonlandDealDamageAndPutInHand: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  returnCardAtRandomFromGraveyard: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryOpponentSplitsToGraveyardAndHand: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  shuffleCardFromHandIntoLibrary: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  targetOpponentRevealsHandChooseToLibrary: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  equalizeLifeToLowest: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  exileXCardsFromGraveyardDrain: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  removeKeywordUntilEndOfTurn: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  eachControlledSubtypeDealsPowerDamage: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  doublePlusOnePlusOneCountersOnEachControlledCreature: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  destroyNonlandPermanentsManaValueSourceChargeCounters: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  returnResolvingSpellToOwnerHand: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  redirectAndCopyInstantOrSorcerySpell: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  loseDefenderAndGainTrample: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  damageTargetAndControlledCreatureCantBlock: { base: 1.0, perUnit: 0.5, magnitude: (e) => e.amount },
  exileTopChooseInstantOrSorceryCopyAndCast: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  preventAllDamageFromChosenSourceThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopMayPutLandOntoBattlefield: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  exileGraveyardCardIfCreatureCounterAndGainLife: { base: 0.8, perUnit: 0.2, magnitude: (e) => e.life },
  millAndMayCastInstantOrSorceryWithoutPaying: { base: 2.0, perUnit: 0.2, magnitude: (e) => e.count },
  tapAnyNumberCreaturesCreateTokens: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  createTokenWithOptionalAuraAttach: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  nextCreatureSpellFlashUncounterableCounter: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  exileInstantFromHandLinked: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  copyAndCastLinkedExiledCard: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  copyTargetTriggeredAbility: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  distributeLastKnownCounters: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  destroyAttachedEquipmentCreature: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnDepartedSourceToOwnerBattlefieldTapped: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  grantColorCreaturesProtectionFromChosenColorUntilEndOfTurn: {
    base: 1.5,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  allCreaturesAttackThisTurnIfAble: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  returnCreatureCardDiedThisTurnFromGraveyard: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  preventCombatDamageToPlayers: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  preventNextCombatDamageToYou: { base: 0.2, perUnit: 0.15, magnitude: (e) => e.amount },
  creaturesAttackThisTurnIfAble: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  returnCreatureFromGraveyardHasteExile: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  pumpPerBasicLandTypeControlled: { base: 0.8, perUnit: 0.3, magnitude: () => 2 },
  drawCardsAtNextUpkeep: { base: 0.9, perUnit: 0.5, magnitude: (e) => e.count },
  sacrificeSelfUnlessManaColorSpent: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  returnTargetCreatureDamagedPlayerControlsToHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  returnTargetCreatureYouOwnToHand: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopThreeOneHandOneTopOneBottom: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  reorderTopCardsOfTargetPlayerLibrary: { base: 0.4, perUnit: 0.1, magnitude: (e) => e.count },
  returnTargetCreatureUnlessPays: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerDiscardsOrMorbidChooseDiscard: { base: 1.0, perUnit: 0.5, magnitude: (e) => e.count },
  exchangeLifeTotalWithSourceToughness: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pumpSelfAndBecomeChosenColorUntilEndOfTurn: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  untapTargetAttackingAndPreventCombatDamage: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  returnSelfTransformedAtNextEndStep: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  exileGraveyardCreatureBecomeCopyKeepingAbility: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  counterTargetSpellExileWithSuspend: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  changeSingleTargetSpellTarget: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  becomeMonarch: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  exileUntilOpponentBecomesMonarch: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  putCountersAndGrantKeywordTeam: { base: 1.8, perUnit: 0.4, magnitude: (e) => e.count },
  optionalPayManaLookTopRevealCardToHandRestBottom: {
    base: 1.0,
    perUnit: 0.2,
    magnitude: (e) => e.lookCount,
  },
  createFoodOrTreasureToken: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  createPredefinedTokenPerOpponent: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  monarchConditionalUpkeepToken: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  monarchConditionalDamage: { base: 1.5, perUnit: 0.3, magnitude: (e) => e.baseAmount },
  chooseCreatureTypeBoardEffect: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  chooseCreatureTypeTargetedEffect: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  victimizeReanimate: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  searchZonesForAuraAttachedToSelf: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  amassKeywordAction: { base: 0.8, perUnit: 0.5, magnitude: (e) => e.count },
  sacrificeSelfUnlessRemoveCounter: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  eachCreatureDealsDamageToController: { base: 1.2, perUnit: 0.3, magnitude: (e) => e.amount },
  pumpFilteredCombatCreaturesUntilEndOfTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  grantKeywordToTriggeringCreatureUntilEndOfTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetAndLoseLifeEqualManaValue: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentSacrificesAndControllerCreatesTokens: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentDiscardsAndControllerDraws: { base: 1.6, perUnit: 0.4, magnitude: (e) => e.count },
  eachOpponentSacrificesGreatestManaValue: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  destroyAllCreaturesEachPlayerLosesLifePerDestroyed: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  doubleTargetCreaturePowerUntilEndOfTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  addManaPerOpponentTappedLand: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  dealDamageAndIfCreaturePump: { base: 1.4, perUnit: 0.2, magnitude: (e) => e.amount },
  returnOwnCreatureThenDestroyAllCreatures: { base: 2.6, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerGainsControlOfOwnedCreatures: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  drawCardsPerOpponent: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  targetOpponentDrawsAndYouDraw: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  drawCardsForCreaturesDiedUnderYourControlThisTurn: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  dealDamageUnlessSacrificeCreature: { base: 1.8, perUnit: 0.2, magnitude: (e) => e.amount },
  dealDamageToOpponentFlyersAndTap: { base: 1.8, perUnit: 0.2, magnitude: (e) => e.amount },
  pumpTargetPlayerCreaturesAndUntap: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetCreateSaprolingsEqualMv: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  chaosWarpShuffleAndRevealPermanent: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  pumpXAndFightUpToOneOpponentCreature: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  fieryConfluenceChooseThree: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  exileTopChooseOnePlayUntilNextTurn: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  addManaAndRetainUntilEndOfTurn: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToTargetAndUpToTwoOtherTargets: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  dredgeTheMireEachOpponentChoosesGraveyardCreature: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  archfiendKeepUpToTwoSacrificeRest: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  dealDamageEqualToSourceDamageReceivedToTargetOpponent: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  opponentsCantGainLifeThisTurn: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  putLandFromHandOntoBattlefieldOptional: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificePermanentThenDraw: { base: 1.2, perUnit: 0.3, magnitude: (e) => e.count },
  exileAllOpponentsGraveyards: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerDrawsAndDiscards: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  shamanicRevelationFerociousLife: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  youAndPermanentsGainHexproofUntilEndOfTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToCreatureAndGainEqualLife: { base: 1.8, perUnit: 0.2, magnitude: (e) => e.amount },
  returnOwnCreatureToHandAndSearchBasicLandTapped: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  returnSelfFromGraveyardToHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  destroyAllNontokenCreatures: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  blinkPermanentWithCounter: { base: 1.0, perUnit: 0.3, magnitude: (e) => e.count },
  doubleTargetPowerUntilEndOfTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  conditionalCastFromGraveyardDraw: { base: 0.8, perUnit: 0.6, magnitude: (e) => e.baseCount },
  investigateIfCastFromGraveyard: { base: 0.7, perUnit: 0.5, magnitude: (e) => e.baseCount },
  putCounterOnTargetAndOthersIfCastFromGraveyard: { base: 1.0, perUnit: 0.5, magnitude: (e) => e.count },
  colorsCantBlockThisTurn: { base: 0.8, perUnit: 0.2, magnitude: (e) => e.colors.length },
  putCounterAndGrantKeywordToCreatureOrVehicle: { base: 1.0, perUnit: 0.4, magnitude: (e) => e.count },
  eachPlayerGainsControlOfOwnedPermanents: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  putUpToOneTargetCardFromGraveyardOnTopOfLibrary: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  pumpTargetPerControlledTypesUntilEndOfTurn: {
    base: 1.2,
    perUnit: 0.2,
    magnitude: (e) => e.power + e.toughness,
  },
  pumpAndGrantTwoKeywordsUntilEndOfTurn: {
    base: 1.1,
    perUnit: 0.2,
    magnitude: (e) => Math.max(1, e.power + e.toughness),
  },
  putCounterOnTargetThenTransformIfToughnessAtLeast: { base: 1.1, perUnit: 0.4, magnitude: (e) => e.count },
  returnSelfTransformedFromGraveyard: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  dealDamageAndDamagedCreatureCantBlockThisTurn: { base: 0.9, perUnit: 0.4, magnitude: (e) => e.amount },
  millAndTransformIfMilledMatches: { base: 0.9, perUnit: 0.2, magnitude: (e) => e.count },
  ascendSweepPump: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  ascendEachOpponentSacrifices: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  ascendBounceOrTopOfLibrary: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  ascendUpkeepDraw: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  ascendPutCountersOnTeam: { base: 1.6, perUnit: 0.4, magnitude: (e) => e.baseCount },
  revealTopToHandAndDrainByManaValue: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  addManaLoseLifeUnlessCitysBlessing: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  pumpChooseKeywordUntilEndOfTurn: {
    base: 1.0,
    perUnit: 0.2,
    magnitude: (e) => Math.abs(e.power) + Math.abs(e.toughness),
  },
  pumpWhileSourceTapped: {
    base: 0.8,
    perUnit: 0.2,
    magnitude: (e) => Math.abs(e.power) + Math.abs(e.toughness),
  },
  pumpNegativeXWithSubtypeBonus: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pumpNegativeXAndCreateDemonIfThreshold: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  returnGraveyardCreatureAndShrinkByToughness: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  opponentSkipsNextUntapStep: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  creaturesDontUntapNextUntapStep: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  opponentLosesLifeEqualToLifeLostThisTurn: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  sacrificeArtifactForCounters: { base: 1.0, perUnit: 0.4, magnitude: (e) => e.count },
  exileReturnIfControlledElseDetective: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  maxTribalCountLifeEffect: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  destroyEnchantmentAndLoseManaValueLife: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentSacrificesPermanentKind: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  putUpToNCreaturesFromHandOntoBattlefield: { base: 2.2, perUnit: 0.4, magnitude: (e) => e.maxCount },
  devourCountEffect: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  conditionalForetellEffect: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  returnDiscardedOrMilledCardToHand: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  krarkFlipReturnOrCopyTriggeringSpell: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnPermanentFromGraveyardCopyIfCastFromGraveyard: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  scryThenRevealTopLandToBattlefieldOrDraw: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  returnOpponentsCreaturesLessToughnessThanExploited: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  exileAllFlashbackFromTargetGraveyard: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  createTokensWithNonHandBonusCounters: { base: 1.8, perUnit: 0.3, magnitude: (e) => e.count },
  grantTeamLifelinkIndestructibleProtectionFromEachColor: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  blinkNonlegendaryWithControllerBranch: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  destroyCreaturesWithManaValueEqualToSourceCounters: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  // Pareto 28C: The Ring tempts you, absent mana cost / Suspend 0-cost, Discover & lands
  ringTemptsYou: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  ringTemptsYouThenEachPlayerMillsRingBearerPower: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  revealLandsPerLegendaryOntoBattlefieldTapped: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  opponentRevealsUntilLandOntoYourBattlefieldTapped: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  counterSpellAndIfLegendaryRingTemptsYou: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  targetOpponentCreatureDealsPowerDamageToAnother: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryCardSharingColorWithLegendaryCreature: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  ifSelfIsRingBearerAndTemptedAtLeastDraw: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerDiscardsHandDrawsFixed: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  livingEndSwapGraveyardAndBattlefieldCreatures: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  searchOpponentLibraryCreatureOntoYourBattlefield: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  restoreBalanceEqualizeResources: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  playLandsAndCastSpellsFromGraveyardUntilEot: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  shuffleOwnedPermanentsRevealPutOntoBattlefield: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  repeatEachPlayerMayPutPermanentFromHand: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  targetCreatureDealsDamageToItself: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  discover: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  putSelfFromHandOntoBattlefield: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  phaseOutUpToOneTargetCreature: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  putCounterOnEachCreatureEnteredThisTurn: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  putCounterOnTargetCreatureEnteredThisTurn: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  opponentsCreaturesLoseHexproofAndShroudUntilEot: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  targetLegendaryBecomesGodAndGetsCounter: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  destroyOpponentPermanentMaySearchBasicLand: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  putCommanderFromCommandZoneIntoHand: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  mayCastCreatureSpellsWithFlashThisTurn: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  drawCardIfArtifactAndIfEnchantment: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  becomeCopyOfGraveyardPermanentUntilEot: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  returnSelfFromGraveyardToBattlefieldTapped: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  addManaForEachMonocoloredPermanentColor: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  addManaAnyTypeControlledSubtypeCouldProduce: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  addManaColorOfControlledPermanent: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  addManaAndGainLifeForX: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  addManaAndReturnSelfNextUntap: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  addManaAndEachOpponentGainsLife: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  addManaAndPutCounterOnSelf: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  addManaAndGetPoisonCounter: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  addManaCommanderIdentityWithCounterRider: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  addManaPerControlledSubtype: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  earthbend: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  targetCreatureOwnerShufflesIntoLibrary: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  moveCounterBetweenTargetPermanents: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  exileTargetCreatureLinkedToSource: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  returnAllLinkedExiledCreaturesToOwners: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  createPilotTokenForRoads: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  createTwoAttackingWarriorsDelayedSacrificeOnAttackThisTurn: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  targetCreatureCantBeBlockedByMostLifePlayerThisTurn: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  exileTopMayCastInstantOrSorceryUntilNextTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  targetVehicleBecomesArtifactCreatureUntilEot: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  scryOneMayRevealBasicLandOntoBattlefieldTapped: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  lookTopMayRevealSubtypeToHandOrBottom: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  targetCreaturesSharingTypeCantBeBlockedThisTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  untapTargetSubtypeAndIfCreaturePump: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  putCountersOnUpToTwoTargetsAndGrantKeywords: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryForAuraAndOrEquipmentToHand: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  lookTopRevealBasicLandToTopRestBottom: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  lookTopRevealHistoricToHandRestBottom: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  millThenReturnCreatureOrPlaneswalkerFromGraveyard: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryAnyNumberOfSubtypeOntoBattlefield: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  nextSpellHasImproviseThisTurn: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  targetCreatureConnivesX: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  moveCounterFromSelfToTargetCreature: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  returnAdventureCardFromGraveyardToHand: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  returnHistoricCardFromGraveyardAndExileAllGraveyards: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  createTokensWithHasteUntilEot: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  returnLandYouControlToHandIfSubtypeSurveil: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  putShadowCounterMakeWraith: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  counterTriggeringSpell: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  amassChosenX: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  putLandFromHandOntoBattlefieldTappedOptional: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  optionalPayLifeAndDraw: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  combatDamageTriggersInvestigateUntilEot: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  addTwoManaAnyOneColorKeepUntilEot: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  gainLifeIfPaidSacrificeSubtype: { base: 0.4, perUnit: 0.1, magnitude: (e) => e.amount },
  grantChosenCreatureIndestructibleUntilEndOfTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  setTargetPlayerLifeToHalfStarting: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  drawCardsEqualToLifeGained: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileResourcesForLifeLost: { base: -1.5, perUnit: 0.0, magnitude: () => 1 },
  returnSelfFromGraveyardTappedAndAttacking: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  destroyAllEquipmentAttachedToThatCreatureAtEndOfCombat: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetCreatureWithPowerAtMostX: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  removeCounterAndReturnFromExileIfNone: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileTargetHistoricFromGraveyardLinked: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  exileTopLibraryLinked: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  mayReturnTriggeringCardToHandAtNextEndStep: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToTargetPlayerAndTheirCreaturesAndPlaneswalkers: {
    base: 2.5,
    perUnit: 0.3,
    magnitude: (e) => e.amount,
  },
  returnTargetCreatureFromGraveyardIndestructible: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetIfSubtype: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  tapXTargetCreatures: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  grantProtectionFromOpponentsCreaturesUntilEndOfTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  dealDamageUnlessOpponentSacrificesCreature: { base: 1.5, perUnit: 0.2, magnitude: (e) => e.amount },
  pumpGrantTrampleAndCombatDamageDrawUntilEndOfTurn: { base: 2.0, perUnit: 0.3, magnitude: (e) => e.power },
  createAttackingToken: { base: 1.2, perUnit: 0.2, magnitude: (e) => e.token.power + e.token.toughness },
  createBlockingToken: { base: 1.2, perUnit: 0.2, magnitude: (e) => e.token.power + e.token.toughness },
  returnXTargetCreaturesFromGraveyard: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  putSelfFromGraveyardOnTopOfLibrary: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  grantHasteAndDeathReturnToHand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  mayCastInstantOrSorceryFromHandFree: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  grantTapAbilityUntilEndOfTurn: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  putCountersEqualToLifeGained: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  drawThenDiscardIfControlColoredCreature: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfUnlessReturnAnotherCreature: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  exileTargetCreatureFromGraveyardAndGainItsToughnessLife: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  returnSelfTappedAtOwnersNextUpkeep: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  drawCardPerColorAmongControlledPermanents: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToPlayerOrPlaneswalkerAndTheirCreature: { base: 2.2, perUnit: 0.3, magnitude: (e) => e.amount },
  putSubtypeCreatureFromHandTappedAndAttacking: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  drawUnlessOpponentSacrificesCreatureOrPaysLife: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  polymorphNonlegendaryCreature: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryCreatureWithMvEqualToCounters: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToOpponentNonFlyingCreatures: { base: 2.0, perUnit: 0.3, magnitude: (e) => e.amount },
  lookTopTwoOneToGraveyardRestTop: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerShufflesHandAndGraveyardDrawN: { base: 2.5, perUnit: 0.2, magnitude: (e) => e.drawCount },
  untapUpToNTargetSubtypes: { base: 1.6, perUnit: 0.3, magnitude: (e) => e.count },
  searchBasicLandsAndAnimate: { base: 3.0, perUnit: 0.2, magnitude: (e) => e.power },
  counterTriggeringSpellOrAbilityUnlessGeneric: { base: 1.4, perUnit: 0.2, magnitude: (e) => e.generic },
  addManaConditional: { base: 0.8, perUnit: 0.25, magnitude: (e) => e.bonusAmount },
  addManaDifferentColors: { base: 0.9, perUnit: 0.3, magnitude: (e) => e.amount },
  becomeCopyOfTargetNontokenArtifactMvX: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  createRoleToken: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  mayDiscardDrawCards: { base: 0.8, perUnit: 0.4, magnitude: (e) => e.drawCount },
  incubate: { base: 0.8, perUnit: 0.3, magnitude: (e) => (typeof e.count === 'number' ? e.count : 2) },
  endure: { base: 0.8, perUnit: 0.3, magnitude: (e) => e.count },
  createPredefinedArtifactToken: { base: 0.7, perUnit: 0.35, magnitude: (e) => e.count },
  createTokenUnlessControllerPays: { base: 1.1, perUnit: 0.35, magnitude: (e) => e.count },
  createTokenWithCounters: { base: 1.0, perUnit: 0.3, magnitude: () => 2 },
  whenTargetDiesThisTurnCreateToken: { base: 0.9, perUnit: 0.3, magnitude: (e) => e.count },
  addManaForOpponentHandSize: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  returnCommanderToHand: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  sacrificeAnyNumberGainLife: { base: 0.8, perUnit: 0.2, magnitude: (e) => e.lifePerSacrifice },
  payAnyLifeLookTopOneToHandRestExile: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  opponentsSacrificeGreatestPowerAndLoseLife: {
    base: 2.0,
    perUnit: 0.2,
    magnitude: (e) => Math.max(1, e.lifeLoss),
  },
  createTokenEqualToTargetHandSize: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  extractNamedCards: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  chooseCardNameAction: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  copyTargetsWithHasteExileAtEndStep: { base: 2.0, perUnit: 0.4, magnitude: (e) => e.countPerTarget ?? 1 },
  targetsBecomeCopyOfChosenCreature: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  masterOfPredicamentsGuess: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  arcbondRadiateDamage: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  chooseQualitySweep: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  chooseTargetAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto27aRemoval: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  manifestDread: { base: 1.4, perUnit: 0.2, magnitude: (e) => 1 + (e.plusOneCounters ?? 0) },
  dealDamageGainExcessLife: { base: 1.2, perUnit: 0.3, magnitude: (e) => e.amount },
  exileTopPlayUntilEndOfNextTurn: { base: 1.2, perUnit: 0.5, magnitude: (e) => e.count },
  tapAndPutStunCounters: { base: 1.1, perUnit: 0.3, magnitude: (e) => e.count },
  createSpiritTokenPerUnlockedDoor: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  millAndReturnCards: { base: 1.3, perUnit: 0.3, magnitude: (e) => e.maxReturn },
  surveilAndWinIfUnlockedDoors: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  connive: { base: 1.2, perUnit: 0.4, magnitude: (e) => e.count },
  goadOpponentsCreaturesUntilNextTurn: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  detainOpponentNonlandsMaxMv: { base: 2.0, perUnit: 0.2, magnitude: (e) => Math.max(1, e.maxManaValue) },
  destroyUpToNAndCreateControllerTokens: { base: 2.0, perUnit: 0.4, magnitude: (e) => e.maxTargets },
  exchangeControlByMaxPower: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfAndEffectTriggeringCreature: { base: 1.2, perUnit: 0.2, magnitude: (e) => e.damage ?? 2 },
  mayCostThenEffect: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  attachSelfOrEquipmentToCreature: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  castInstantOrSorceryFromGraveyardFreeExile: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfUnlessEscaped: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  suspectAndGoadTargetCreature: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  removeAllChargeCountersAddAnyColorMana: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  shareControlledKeywordsUntilEot: { base: 1.6, perUnit: 0.1, magnitude: (e) => e.keywords.length },
  triggeringPlayerStepAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  stepBoardAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  advanceClassLevel: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  drawToHandSize: { base: 2.5, perUnit: 0.2, magnitude: (e) => e.targetSize },
  exilePermanentsBelowRevealedManaValue: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  gainControlUntapSetBasePtAndKeywords: { base: 2.8, perUnit: 0.0, magnitude: () => 1 },
  revealTopPutPermanentIfMaxMvElseHand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  revealTopCopyCreaturesIfCreature: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  switchPtAnyNumberOfTargetsUntilEot: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  selectiveObliteration: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  eldraziExileAndGainLtbDraw: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  eldraziGrantProtectionFromEachColor: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  eldraziLinebreakerCombatPump: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  eldraziConfluenceModes: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  animateTargetLandWithLandCountPt: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  putCountersAndAnimateArtifact: { base: 1.8, perUnit: 0.3, magnitude: (e) => e.counters },
  eachOpponentDiscardsTwoUnlessNonland: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  drawPerLowHandOpponent: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  reanimateAndGainToughnessLife: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  attackingCreaturePumpPerOtherAttackerAndDoubleStrike: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  revealTopUntilCardTypeToHand: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  sacrificeOthersReanimateWithFinality: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  revealTopLandCreateTokenThenDraw: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  millAndExileGraveyardRandomPlayable: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  exileTopImpulsePlayThisTurn: { base: 1.3, perUnit: 0.3, magnitude: (e) => e.count },
  classSorcererSpellDamage: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  backgroundAttackHighestLifeEffect: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  backgroundHauntedOneBoost: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  goadTargetCreature: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  doomsdaySearch: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryAttachAura: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryGraveyardAndCopy: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryExileFaceDownCastOrHand: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryOpponentSplit: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryBySacrificedManaValue: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryConditional: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  createSpiritTokensForDyingCreaturePower: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnSelfFromGraveyardAttachedToTriggeringCreature: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  returnSelfFromGraveyardAttachedToTarget: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  doubleEquippedCreaturePowerUntilEndOfTurn: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  microsizerUnblockableAndBasePtUntilEndOfTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  attachEquipmentAndBonus: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  manifestDreadAndAttachSelf: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  createArtifactAndCreatureTokenAndAttachSelf: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  attachAuraToTargetCreature: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  createModifiedTokenCopyOfEnchantedCreature: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  attachmentHostDealsPowerDamageOrFights: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  gainLifeEqualToTriggeringDamage: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  putCountersEqualToTriggeringDamageOnHost: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  hostControllerLosesTriggeringDamageLife: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  drawCardsEqualToTriggeringDamage: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  gainLifeAndDrawEqualToHostToughness: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  drawForEachModifiedOrEquipmentYouControl: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  enchantedCreatureAndSharedTypeBonusUntilEndOfTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  destroyAttachmentRelatedCreatures: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  unattachAttachmentAndEffect: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  tapAndModifyEnchantedHost: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  addManaEqualToTriggeringCreaturePower: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  goadAllCreaturesDefendingPlayerControls: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  sacrificeAttachmentOrHostForCardDraw: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  becomeCopyOfTargetWhileAttached: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  enchantedHostAction: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  attachmentHostDoesNotUntapNextTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  exileGraveyardCardAndGrowSelf: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  delayedNextUpkeepDraw: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  optionalReturnLandToPumpEquipped: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  tapDefendingCreatureWithEquipmentBonus: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  drawDiscardAndOpponentLosesDiscardedMvLife: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  reconfigureOrEquipmentPump: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  putSoulCounterPerLifeLossPlayer: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  createAttackingTokenOnEquippedAttack: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  triggeringPlayerSacrificesLand: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  sacrificeAttachmentOrHostUnlessCondition: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfEquipmentToDealDamage: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  drawIfThreeOrMoreAttackers: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  speedEngineAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  siegeFrontAction: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  siegeBackAction: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  commanderWalkerAction: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  visionsSpellAction: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  flashbackGraveyardBonusAction: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  flashbackBoardSpellAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  flashbackLibraryAndCombatAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileTargetAndSurgicalSameName: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  counterSpellAndSurgicalSameName: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  mayDiscardSearchSameManaValue: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryMaxManaValueEqualCount: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  drawForEachColorAmongControlled: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  createZeroZeroTokenWithXCountersAndAttach: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  returnFromGraveyardMaxManaValueX: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  putGraveyardCardOnTopOfLibrary: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  createTokenExtended: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  createTokenGeneralized: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  createTokenCopyGeneralized: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  tokenKeywordGeneralized: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  createTokenCopyAction: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  spellCompositeTokenAction: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  tokenKeywordAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  activatedCombatEvasion: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  activatedDamageShield: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  activatedDynamicPumpOrBurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  activatedPermanentManipulation: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  activatedCardZoneAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  activatedManaExtended: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  budgetedModalAction: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  equipmentTokenAndAttach: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  equipmentHostAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  equipmentCombatPayoff: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  modalBodyAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  chooseTargetSpellAction: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  pareto35cActivatedBuff: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  pareto35cActivatedDamageShield: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  pareto35cActivatedZoneAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto35cActivatedControlAndCounter: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto36cActivatedBuffAndCombat: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  pareto36cActivatedAnimateAndTransform: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto36cActivatedDamageLifeAndStack: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto36cActivatedZoneTapAndCounters: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto37bTokenCreate: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto37bTokenCopy: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  pareto37bActivatedCombatAndEvolution: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto37bActivatedZoneAndResource: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto38cAuraHostCombatAndStat: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto38cAuraZoneAndRecursion: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto38cAuraTokenAndMechanic: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto38cAuraStaticAndRule: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  pareto38aTriggerCombatAndCounters: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto38aTriggerLibraryAndCardFlow: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto38aTriggerGraveyardAndRemoval: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto38aTriggerDamageLifeManaAndCopy: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto38bTokenCreate: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto38bTokenCopy: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  pareto38bTokenReplacementOrTrigger: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto38bTokenKeywordAndGrant: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto39aEntryRemovalAndControl: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto39aEntryDamageLifeAndStats: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto39aEntryLibraryAndCardFlow: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto39aEntryGraveyardAndExile: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto39bStepCombatCountersAndBoard: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto39bStepLibraryCardFlowAndKinship: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto39bStepGraveyardRemovalAndBlink: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto39bStepDamageLifeManaAndDelayed: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto39cModalChoiceSpell: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto39cModalPermanentAndTrigger: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto39cEquipmentAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto39cEquipmentStaticRule: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  pareto40aTriggerCombatAndCounters: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto40aTriggerCastAndFlow: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto40bActivatedAndBoardControl: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto40bTokenAndSpecialActions: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto40cStaticAndReplacement: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  pareto40cSpellAndTriggerActions: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto41bActivatedAction: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto41bManaAction: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  pareto41bTokenAndSpellAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto41aTriggerAttackAndCombat: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto41aTriggerCastAndFlow: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  wave21ArtifactAndImprintAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto42KeywordAndBoardAction: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto42SpellAndRemovalAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto42CreatureAndTriggerAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto43dCounterActivation: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto43dSacrificeAndScaledActivation: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto43dPermanentAndCombatActivation: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto43dTokenAndSagaAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  addActivatedMana: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  backupTargetCreature: { base: 0.8, perUnit: 0.5, magnitude: (e) => e.amount },
  kickedDualEntryBonus: { base: 0.7, perUnit: 0.4, magnitude: (e) => e.counters },
  adaptSelf: { base: 0.6, perUnit: 0.4, magnitude: (e) => e.count },
  upgradeSelfCharacteristics: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pumpSelfEitherWayUntilEndOfTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  becomeChosenCreatureTypeUntilEndOfTurn: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  becomeColorOrColorlessUntilEndOfTurn: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  eachControlledLandBecomesChosenBasicTypeUntilEndOfTurn: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopCardsOfLibrary: { base: 0.2, perUnit: 0.1, magnitude: (e) => e.count },
  addManaBasePlusRemovedCounters: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  addManaEqualSacrificedArtifactMv: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  cantBeBlockedExceptByTraitThisTurn: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  animateNoncreatureArtifactUntilEndOfTurn: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  drawCardRevealDiscardUnlessLand: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  phaseOutSelf: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  exileTopOfTargetLibraryGainLifeIfLand: { base: 0.4, perUnit: 0.1, magnitude: (e) => e.life },
  dealDamageHalfLifeRoundedDownEachPlayer: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  opponentLosesLifeOrMoreIfPlaneswalker: { base: 0.7, perUnit: 0.3, magnitude: (e) => e.bonusAmount },
  mayReturnAnotherCreatureGrantIndestructible: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  attachAllControlledEquipmentToSelf: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  dealXDamageToCreatureControllerDrawsX: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  addManaWithSpendRule: {
    base: 0.85,
    perUnit: 0.2,
    magnitude: (e) => (typeof e.amount === 'number' ? e.amount : 2),
  },
  createDecayedToken: {
    base: 0.9,
    perUnit: 0.4,
    magnitude: (e) => (typeof e.count === 'number' ? e.count : 2),
  },
  scheduleSelfSacrificeAtEndOfCombat: { base: -0.2, perUnit: 0.0, magnitude: () => 1 },
  createDynamicToken: {
    base: 1.0,
    perUnit: 0.35,
    magnitude: (e) => (typeof e.count === 'number' ? e.count : 2),
  },
  investigateDynamic: { base: 0.75, perUnit: 0.25, magnitude: () => 1 },
  createTokenCopyExtended: { base: 1.6, perUnit: 0.4, magnitude: (e) => e.count ?? 1 },
  incubateDynamic: { base: 1.1, perUnit: 0.3, magnitude: (e) => e.times },
  amassDynamic: { base: 1.0, perUnit: 0.3, magnitude: () => 2 },
  mayPayCreateToken: { base: 0.9, perUnit: 0.25, magnitude: (e) => e.count ?? 1 },
  parleyCreateTokenAndDraw: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  temptWithToken: { base: 1.4, perUnit: 0.0, magnitude: () => 2 },
  putTargetGraveyardCardsOnBottomOfLibrary: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  addManaDevotionChosenColor: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  revealHandDevotionChooseDiscard: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  endOfCombatTriggeringCreatureAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  triggeringPlayerAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  unlessTriggeringPlayerPays: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  triggeringCombatAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  bottomHandAndDrawThatMany: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  reflexiveTriggerCostAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  selfAnimateUntilEot: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  selfGainProtectionFromChosenColorUntilEot: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  revealTopCardTypeToHandRestBottom: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  millCardIfLandGainLifeElseDamageEachOpponent: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  tapOrPutStunCounterOnTarget: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  exileTopUntilNonlandMayCastFree: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  exileTopIfSubtypeMayCastUntilNextTurn: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfUnlessCost: { base: -0.6, perUnit: 0.0, magnitude: () => 1 },
  addBonusManaFromTappedLand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  triggeringEventScalingAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  triggeringPermanentAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  returnSelfFromGraveyardAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  triggeringPlayerEventAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  triggerOptionalCostAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  winOrLoseGameAction: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  conditionalStepOrEventAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  selfTransformOrStatChangeAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  stepConditionalAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  stepActivePlayerAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  stepOptionalCostAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  stepBoardAndResourceAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  delayedStepTriggerAction: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  entryOptionalCostAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  entryCastFromGraveyardFree: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  entryRevealTopPickToHand: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  entryHandDisruptionAction: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  entryExileTopFreeCast: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  entryControlDurationAction: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  entryBoardSweepOrMultiTargetAction: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  entryZoneOrLibraryAction: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  entryAdversaryMultiPayAction: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  tapBlockedByAtEndOfCombat: { base: 0.75, perUnit: 0.0, magnitude: () => 1 },
  grantTriggeredAbilityUntilEndOfTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  becomeBasicLandType: { base: 0.25, perUnit: 0.0, magnitude: () => 1 },
  becomeCopyOfTargetCreature: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToEachOpponentEqualToHandSize: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  exileTargetAndControllerDraws: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  giveControlToOpponent: { base: -1.0, perUnit: 0.0, magnitude: () => 1 },
  redirectControllerAndPermanentsDamageToEnchantedThisTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  putCountersEqualToLifeGainedOnSelf: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  createTokenAndAttachSelf: { base: 1.8, perUnit: 0.2, magnitude: (e) => e.token.power + e.token.toughness },
  attachSelfToTriggeringCreature: { base: 0.9, perUnit: 0.0, magnitude: () => 1 },
  attachTriggeringEquipmentToTargetCreature: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificeUnattachedHost: { base: -0.8, perUnit: 0.0, magnitude: () => 1 },
  enchantedPlayerSacrificeOrLoseLife: { base: 2.2, perUnit: 0.2, magnitude: (e) => e.lifeLoss },
  enchantedPlayerTorment: { base: 1.6, perUnit: 0.2, magnitude: (e) => e.lifeLoss },
  millEnchantedPlayerForGraveyardThisTurn: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  enchantedPlayerRevealUntilCreatureToYourBattlefield: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  curseAttackedSharedReward: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  curseAttackingPlayerMayAction: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  curseCreatureAttackedReward: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  cursePlayerLosesReward: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  curseCreateDecayedZombie: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  enchantedPlayerLosesLifeAndYouGainLife: { base: 1.0, perUnit: 0.3, magnitude: (e) => e.amount },
  returnEnchantedCreatureToBattlefieldUnderYourControl: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  enchantedControllerLosesLifeEqualToHostToughness: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  returnEnchantedCreatureAndAurasToHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  createTokenCopyOfAttachmentOrHost: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  createTokensEqualToCombatDamage: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  equippedCreatureDealsPowerDamageToTarget: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  exileHostAndAurasUntilEndStep: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  returnAuraToBattlefieldAtNextEndStep: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfOrReturnLand: { base: -0.6, perUnit: 0.0, magnitude: () => 1 },
  enchantedCreatureAttacksThisTurnIfAble: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  gainControlAndUntapEnchantedUntilEndOfTurn: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  enchantedPlayerDrawsAdditionalCards: { base: 1.0, perUnit: 0.3, magnitude: (e) => e.count },
  enchantedPlayerDiscardsHand: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  exileDyingHostAndCreateToken: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToEnchantedPlayer: { base: 1.0, perUnit: 0.4, magnitude: (e) => e.amount },
  exileTopLibraryFaceDownLinked: { base: 0.25, perUnit: 0.0, magnitude: () => 1 },
  turnFaceUpPutPermanentsFromLinkedExile: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putLinkedExiledCreatureOntoBattlefield: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  exileTopAndCastAnyColorGainLife: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  chooseNonlandFromOpponentGraveyardOrHandExileCastAnyColor: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  returnEnchantedAndSelfAtEndStep: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  returnAllCreatureCardsFromEachGraveyardToHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  pumpSelfOrEnchantedUntilEndOfTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  exileTargetsCreateTokenPerController: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  counterSpellCreateToken: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  createTokenEachOpponent: { base: -1.0, perUnit: 0.0, magnitude: () => 1 },
  damageCantBePreventedThisTurn: { base: 0.25, perUnit: 0.0, magnitude: () => 1 },
  grantOpponentHexproofUntilEndOfTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  loseKeywordUntilEndOfTurn: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  chooseCardTypeEachPlayerSacrifices: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  doubleTargetControllerLifeTotal: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  putSelfAndBlockedCreaturesOnOwnersLibrariesThenShuffle: {
    base: 1.2,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  sacrificeSelfUnlessReturnLand: { base: -1.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSelfUnlessSacrificeLand: { base: -1.2, perUnit: 0.0, magnitude: () => 1 },
  revealAndChooseDiscard: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  revealAllMatchingAndDiscard: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  defendingPlayerRevealsTopIfLandToHand: { base: -0.3, perUnit: 0.0, magnitude: () => 1 },
  untapAllAttackingCreatures: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  putBlazeCounterOnLand: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  putMatchingCardFromHandOntoBattlefield: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopCardsMayPutCreatureOntoBattlefield: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopCardMayPutLandTapped: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  controlTargetPlayerNextTurn: { base: 3.5, perUnit: 0.0, magnitude: () => 1 },
  castMatchingFromGraveyardWithoutPayingManaCost: { base: 3.5, perUnit: 0.0, magnitude: () => 1 },
  skipNextTurn: { base: -2.0, perUnit: 0.0, magnitude: () => 1 },
  loseHalfLifeRoundedUp: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  destroyCreatureAndCreateTokenWithItsStats: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  copyTriggeringSpell: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  doubleDamageFromYourSourcesThisTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putCountersOnCreaturesEnteredThisTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  exileAnyNumberOfTargetSpells: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  selfDamageEqualToPower: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  discardHandThenDrawThatMany: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  returnRandomCardFromGraveyardToHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  removeFromCombat: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  revealTopIfMatchingRemoveFromCombat: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  exileControlledNonlandsReturnAtNextEndStep: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  returnAllMatchingFromGraveyardTapped: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  creatureBrawlWithControllerOthers: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToAttackedPlayerOrPlaneswalker: { base: 0.5, perUnit: 0.5, magnitude: (e) => e.amount },
  triggeringCreatureDealsTriggeringDamageToController: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  discardOrChooseFromRevealedHandIf: { base: 1.5, perUnit: 0.5, magnitude: (e) => e.count },
  lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToEnchantedPlayerPerCurse: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  eachOtherPlayerMayCopyTriggeringSpell: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryForDistinctCurseAttachToEnchantedPlayer: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificeSubtypeOrTapAndDamageYou: { base: -1.5, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetArtifactAndDamageControllerIfPutInGraveyard: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer: {
    base: 2.5,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  triggeringCreatureDealsPowerDamage: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  lookTopRemovedCountersPutOneHandRestBottom: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnLinkedExileToBattlefieldUnderOwnersControl: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  sacrificeNontokenCreatureCreateTokensEqualToToughness: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  destroyUpToTargetCreaturesOrOtherPlaneswalkersReturnUnderYourControl: {
    base: 4.0,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  counterSpellMayCastSharingCardTypeFromHandFree: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  mayCastTargetGraveyardCreatureGainActivatedAbilitiesThisTurn: {
    base: 1.8,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  exileTargetGraveyardCreatureCreateTokenCopyWithSubtypeExileAtEndStep: {
    base: 1.8,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  doublePowerAndToughness: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  exchangeLifeWithSourcePower: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  damageBonusFromColorThisTurn: { base: 0.5, perUnit: 0.5, magnitude: () => 1 },
  returnAllMatchingFromGraveyard: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  animateControlledPermanents: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  addBasicLandTypeUntilEndOfTurn: { base: 0.1, perUnit: 0.0, magnitude: () => 1 },
  copyInstantOrSorcerySpellsThisTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibrarySplitHandAndGraveyard: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerReturnsFromGraveyard: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  addCardTypePermanently: { base: 0.1, perUnit: 0.0, magnitude: () => 1 },
  sacrificeMatchingThenEffects: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  grantManaAbilityUntilNextTurn: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  mayReturnCardFromGraveyard: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  sacrificeAnotherCreatureOrDamage: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  createTokenWithRules: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  attachSourceToTarget: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  createTokenCopyOfSubject: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putCardFromHandOntoBattlefield: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  discardUnlessExileFromGraveyard: { base: -0.2, perUnit: 0.0, magnitude: () => 1 },
  conditionalGrantKeywordIfLegendary: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  conditionalPutCounterIfLegendary: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  discardAtRandomOrControllerDraws: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  flipTwoCoinsAttackBonus: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  exileTopUntilNonlandRepeatAtManaValue: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  lookTopPutMatchingOntoBattlefield: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  addManaPerAttackingCreature: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  untapLandsAtNextEndStep: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  discardUpToThenDrawThatMany: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  revealTopOpponentPicksHandExileWithCounter: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  returnExiledWithCounterToHand: { base: 0.7, perUnit: 0.0, magnitude: () => 1 },
  shuffleUpToCardsFromGraveyardIntoLibrary: { base: 0.2, perUnit: 0.0, magnitude: () => 1 },
  putCountersOnOpponentsNonenchantments: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  destroyRandomOpponentPermanentWithCounter: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  lookAt: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  mustBeBlockedByAllThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetIfCounterCreateToken: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  revealTopPutCreaturesOntoBattlefieldRestGraveyard: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  destroyAllCreaturesAndAttached: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  thisTurnOnCreatureDeathGainLife: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  chooseUpToOneCreatureDestroyRest: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  destroyBlockingAndGrantBlockedTrample: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  shuffleTargetGraveyardIntoLibrary: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  preventNextDamageFromChosenSourceToYouAndRetaliate: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  exileTopLibraryCastUpToXFree: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  returnRandomCreatureFromGraveyardExileEot: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileSelfReturnAttackingNextTurn: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  exchangeLifeTotals: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  searchLibrarySameNameToHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  mayRevealSubtypeFromHandGainLife: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  putThisSpellOnBottomOfLibrary: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  exileAttackingCreaturesSearchBasicLands: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentMaySearchBasicLandTapped: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  lookTopRevealMatchingToHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  blinkCreatureDrawIfSubtype: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  counterSpellOrAbilityTargetingYouOrControlledCreature: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnOneOfEachSubtypeFromGraveyard: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  drawDiscardRandomCountersIfSharedType: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putXCountersAndAnimateLand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  revealTopByDamagePutSubtypeCreatures: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  exileUntilSourceLeavesMayCastAnyMana: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  mayDiscardToUntapSelf: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  becomeCopyOfTargetUntilEndOfTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  revealTopBySpellManaValueCastFree: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  revealTopPunisherPayLifeToExile: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileGraveyardCreaturesOpponentPilesReanimate: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  grantCombatDamageLootUntilEndOfTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  createTokenWithSpellTargetSacrifice: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  createNonlegendaryTokenCopiesOfSelf: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryOrGraveyardNamedCardToHand: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  subtypeCreatureBite: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pumpWithPlaneswalkerSubtypeBonus: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  surveilThenMayTransformIfGraveyardAtLeast: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  putCounterThenTransformIfAtLeast: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  scheduleExileReturnSelfTransformedAtEndOfCombat: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  untapAndRemoveFromCombat: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  addManaAndCopyNextInstantOrSorcery: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnSelfToHandAtNextEndStep: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  delayedLoseGame: { base: -1.0, perUnit: 0.0, magnitude: () => 1 },
  skipControlledLandsNextUntap: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  setLifeTotalToStarting: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  doubleDamageAndCantPreventThisTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  chooseCardNameOpponentsCantCastUntilNextTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  returnMatchingGraveyardToHand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  discardAnyNumberThenDraw: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  lookTopMayPutCreatureElseHand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileTopPlayableUntilEndOfTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  shuffleAllGraveyardsIntoLibraries: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  returnUpToCyclingCardsFromGraveyard: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileUpToFromSingleGraveyard: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  drawThenDiscardUnlessReturnLand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putOnLibraryFromTop: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  castInstantOrSorceryFromHandFree: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  addManaForOpponentLifeLostThisTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  removeAllCountersOrPutAndDrawElseAddMana: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  tormentChoice: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  grantCombatDamagePlayerTriggerUntilEndOfTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  counterAbility: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  returnSpellToHand: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToSpellControllerEqualToManaValue: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentChoosesCreatureGainControl: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  exileOpponentsGraveyardExceptTwo: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  counterSpellUnlessPayGraveyardCount: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  counterSpellIfManaValueEqualsX: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  allCreaturesLoseKeywordUntilEndOfTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToCreaturesAndPlaneswalkers: { base: 2.5, perUnit: 0.3, magnitude: (e) => e.amount },
  targetPlayerDiscardsEqualToDamage: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putCountersEqualToSourceCounters: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  enchantedCreatureFightsTarget: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  moveCounterBetweenCreatures: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  forceOpponentsCreaturesToAttackAndSkipUntap: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  targetedColorHoser: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileTargetAndHandCopiesIfSubtype: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  optionalSacrificeOtherCreatureDealPowerDamage: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  untapUpToAndPumpAll: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  grantDeathReturnTappedUntilEndOfTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pumpHasteAndDelayedSacrifice: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileAndReturnAtNextEndStep: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  revealTopTakeTwoTypesToHandRestGraveyard: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  searchZonesForNamedCardToBattlefield: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  returnEnchantedCardToOwnerHand: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  switchPowerToughnessUntilEndOfTurn: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  unearthSelf: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  encoreSelf: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  mayCastFromHandWithoutPayingManaCost: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  lookTopCastFreeRestBottom: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  revealUntilNonlandCastFreeRestBottom: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  revealUntilCardTypeToBattlefieldDamageSelf: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  revealTopPutMatchingToHandRestBottom: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putCardFromGraveyardOnTopOfLibrary: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  exchangeControlOfTargets: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  animateArtifactIfNotCreature: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  giveAnotherCounterOfEachKind: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  discardHandDrawSame: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  preventCombatDamageToPlayersThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentSacrificesArtifactAndNonartifactCreature: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  destroyEachWithoutCounterRemoveCounters: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  flipCoinDamageOnLoss: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  gainLifePerDestroyedThisResolution: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  drawCardPerReturnedThisResolution: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  moveAllCountersFromOtherPermanentsToSelf: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  conditionalTargetKeywordGrant: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  targetCreatureDealsPowerDamageToOtherTarget: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  damageTargetEqualToBasePlusArtifactCount: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  putCounterThenOnAllControlledWithCounter: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  castTargetInstantFromGraveyardFreeExile: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  revealTopPermanentToBattlefieldOrMayBottom: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerMayScry: { base: 0.3, perUnit: 0.0, magnitude: () => 1 },
  velocityCounterOrSacrificeDraw: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetCreatureGainLifeEqualToToughness: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  targetCreatureCantBeBlockedByLowPower: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  lookOpponentTopExileOneFaceDownCastAnyMana: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryArtifactUpToXToBattlefield: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  createNamedArtifactManaToken: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  untapAllNonlandPermanentsYouControl: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  createDynamicArtifactCreatureToken: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  createTappedAttackingLegendaryTokenExileEndOfCombat: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  putCountersOnCreaturesAndOtherPlaneswalkers: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryUpToDifferentNamedArtifactsToBattlefield: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  counterSpellMatching: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  destroyTargetCreatureOrVehicle: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  gainControlPermanentUntapHasteUntilEndOfTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnAnyNumberNonlandNontokenYouControlAndDraw: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  shuffleAnyNumberFromYourGraveyardIntoLibrary: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  canAttackAsThoughNoDefenderThisTurn: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  tapAndLockAbilities: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  preventDamageFromChosenSourceThisTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  optionalSacrificeAndRewards: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pumpCreaturesWithoutCountersUntilEndOfTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  creaturesWithoutKeywordCantBlockThisTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  returnUpToOneOfEachTypeFromGraveyard: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  destroyXArtifactsAndCreateTokens: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  returnXCardsFromGraveyardAndExileSelf: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  movePlusOneCountersFromSelfToTarget: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  gainLifePerSpellCastThisTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  grantChoiceOfKeywordsUntilEndOfTurn: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  pumpChoiceUntilEndOfTurn: { base: 0.5, perUnit: 0.0, magnitude: () => 1 },
  dividedDamageToCombatCreatures: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  dividedDamageByGreatestPower: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  punisherDrawOrMillDamage: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerKeepsOneOfEachType: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  exileTopDamageTargetOrPlayThisTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  grantActivatedAbilityWhileControlled: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerDamagedBySourceCantCastNoncreature: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  returnTriggeringArtifactUnlessOpponentTakesDamage: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  putCreatureFromHandMatchingChargeCounters: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  putPlusOneCounterIfPutCounterThisTurn: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  drawIfControlGreatestArtifactManaValue: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnLesserManaValueArtifactFromGraveyard: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pumpTargetByArtifactCountPlusMinus: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  createEmblemOpponentsUntapAtMostTwo: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  createEmblemAnimateArtifactAtCombat: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  mayAttachSelfToTriggeringCreature: { base: 0.6, perUnit: 0.0, magnitude: () => 1 },
  sacrificeArtifactOrCreatureDrawManaValue: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnPermanentYouControlAndCounterSpell: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  sacrificeXCreaturesDestroyXCreatures: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  copyArtifactAndOrCreature: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  tapXArtifactsLookTopXTakeOne: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  exileTopCastIfLesserManaValueOrHand: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  dubiousChallengeSplit: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToEnchantedPermanentController: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  returnEnchantedCardToHand: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  dealUnboundedDamage: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  goadTargetPlayersCreatures: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  dealDamageEnhancedIfTriggeringPermanentSubtype: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  exileTopEqualToDamageAndCastUntilEndOfTurn: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  millCardsAndDrainIfSubtypeMilled: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  grantCastSubtypeFromGraveyardThisTurn: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  putCountersOnTriggeringCreatureAtNextEndStep: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerShufflesGraveyardCardsIntoLibrary: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  destroyAllCreaturesReturnOneAsColorSubtypeAndExileSelf: { base: 3.5, perUnit: 0.0, magnitude: () => 1 },
  reanimateTargetCreatureFromDefendingPlayerGraveyard: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentDiscardsGreatestMvLosesLife: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  drawAndEachOtherPlayerMayDrawDamageRandomOpponentPerDraw: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  randomPlayerExilesInstantOrSorceryCopyCastFree: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  triggeringPlayerDrawsGainsControlAndUntapsSelf: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  winIfCastFromHandAndCastSameNameBeforeElseTuckAndGainLife: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  preventAllDamageFromTargetPermanentUntilNextTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  counterTriggeringSpellOrAbility: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  returnTargetCreatureFromGraveyardAsColorSubtype: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  lookTopPutLandOrCreatureWithinSourceCounters: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  tapSelfUnlessSacrificeMatching: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  opponentExilesTopUntilNonlandCastFreeUntilEndOfTurn: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentExilesFromHand: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToOpponentOrOpponentsCreatureOrPlaneswalker: {
    base: 0.4,
    perUnit: 0.35,
    magnitude: (e) => e.amount,
  },
  revealTopAndCounterTriggeringSpellIfSameManaValue: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  dealDamageTargetMayPayToCopySpell: { base: 0.4, perUnit: 0.35, magnitude: (e) => e.amount },
  destroyAllYourMatchingOrAllIfKicked: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  payXXDistributeCountersAmongSubtype: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  millThenReturnCardOrSubtypeFromGraveyardOrDraw: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  exileTriggeringCardLinkedToSource: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  grantCastOneFromLinkedExileThisTurn: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  getExperienceCounters: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  returnTargetGraveyardCreatureByExperienceCounters: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  returnTargetGraveyardCardAndChosenOpponentReturnsOne: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  drawAndLoseLifeEqualToTargetPlayerGraveyardCardType: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerMillsXCreateTokensPerMilledCardType: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  returnTargetCreatureFromGraveyardLinkedToSource: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  exileTriggeringCardAndReturnSourceToOwnersHand: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  exileLinkedReanimatedCreature: { base: 0.0, perUnit: 0.0, magnitude: () => 1 },
  drawAndPutFromHandOnTopOfLibrary: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopOfTargetPlayersLibraryMayPutOnBottom: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  exileTargetPlayersLibraryAndShuffleHandIn: { base: 4.0, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerExilesCardFromGraveyard: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  destroyAllPermanentsTargetPlayerControls: { base: 4.0, perUnit: 0.0, magnitude: () => 1 },
  grantCastSorceriesAsThoughFlashUntilNextTurn: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  putFromHandOntoBattlefieldWithHasteAndDelayedLeave: { base: 2.8, perUnit: 0.0, magnitude: () => 1 },
  reanimateFromAnyGraveyardAndLoseLifeEqualToMv: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerReturnsCreatureFromGraveyardToBattlefield: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  livingDeathSwapGraveyardsAndBattlefield: { base: 3.2, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerMayPutCardFromHandOntoBattlefield: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerCreatesToken: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  putTargetsOnTopOfOwnersLibraries: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  exileTopAndPlayUntilEndOfNextTurn: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  exileNonlandAndOtherPlayersCreateTokenCopy: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  destroyAllExceptCommanders: { base: 3.2, perUnit: 0.0, magnitude: () => 1 },
  mayPutCardFromHandOnBottomThenDraw: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentGetsUpkeepDamageEmblem: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  dealDamageExileIfDiesThisTurn: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  putLoyaltyCounterOnEachMatchingPlaneswalker: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  createHastySacEndStepTokens: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  castTargetInstantOrSorceryFromGraveyardExileInstead: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  createEndStepDynamicZombieEmblem: { base: 4.0, perUnit: 0.0, magnitude: () => 1 },
  createSpellTargetStealEmblem: { base: 3.5, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryPutOntoBattlefieldHasteReturnToHandEndStep: { base: 3.5, perUnit: 0.0, magnitude: () => 1 },
  maySacrificeMatchingIfYouDoDestroyTarget: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  createMultipleTokenCopiesOfTargetArtifactOrGraveyardArtifact: {
    base: 3.8,
    perUnit: 0.0,
    magnitude: () => 1,
  },
  turnTargetIntoBaseCreatureLosingAbilities: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  putPermanentFromHandOrGraveyardOntoBattlefield: { base: 2.6, perUnit: 0.0, magnitude: () => 1 },
  swordBlinkAndRampBasicLand: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  exileTargetAndControllerGainsLifeEqualToPower: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerDrawsAndDiscardsEnhancedIfMainPhase: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  exileTargetAndOptionalSecondIfMainPhase: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  dealDamageEnhancedIfDelirium: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  animateLandWithCountersAndKeywordsPermanently: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  createLandsIndestructibleEmblemAndSearchSubtypesTapped: { base: 4.0, perUnit: 0.0, magnitude: () => 1 },
  createCombatDamageLifeFloorEmblem: { base: 3.5, perUnit: 0.0, magnitude: () => 1 },
  artifactBecomesCopyOfAnotherControlledUntilEot: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  drawEqualToGreatestPowerNonSubtype: { base: 2.8, perUnit: 0.0, magnitude: () => 1 },
  eachOtherPlayerSacrificesAndCreateTokensPerSacrificed: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  monarchUpkeepPutLandOrCreatureFromHand: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  banefireVariableDamage: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  nonSubtypeCreaturesGainIndestructibleUntilNextTurn: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  createTokenWithHasteAttacksIfAble: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  millAndMayReturnCreatureFromGraveyardToHand: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  exileEnchantmentOrTappedArtifactOrCreature: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  exchangeControlOfOwnPermanentAndOpponentSmallCreature: { base: 2.8, perUnit: 0.0, magnitude: () => 1 },
  putDepartedSourceIntoOwnerLibraryThirdFromTop: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  setSubtypeCreaturesBasePtAndAddSubtypeUntilEot: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  pumpOtherControlledCreaturesAndGrantKeywordUntilEot: { base: 2.6, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToPlayerOrPlaneswalkerAndControlledCreature: {
    base: 1.5,
    perUnit: 0.5,
    magnitude: (e) => e.enhancedAmount ?? e.amount,
  },
  preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate: {
    base: 1.4,
    perUnit: 0.3,
    magnitude: (e) => e.amount,
  },
  preventAllDamageByOpponentsCreaturesThisTurn: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  exileTargetAndCreateDelayedExileTokenCopy: { base: 2.8, perUnit: 0.0, magnitude: () => 1 },
  createTokenExileAtYourNextEndStep: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  putCardFromHandWithDelayedSacrifice: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  pumpAttackingCreaturesDynamicUntilEot: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  grantProtectionFromColorlessOrChosenColorUntilEot: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  grantCastTargetGraveyardCardThisTurn: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  setControlledCreaturesBasePtEqualToHandSizeUntilEot: { base: 2.6, perUnit: 0.0, magnitude: () => 1 },
  millThenOpponentReturnsNonlandFromYourGraveyardToHand: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopMayPutMatchingCreatureOntoBattlefield: { base: 2.8, perUnit: 0.0, magnitude: () => 1 },
  lookAtTopOfTargetOpponentsLibraryExileOne: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerLosesLifeAndRevealsHand: { base: 1.0, perUnit: 0.25, magnitude: (e) => e.amount },
  creaturesWithManaValueXCantAttackOrBlockThisTurn: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  redirectNextDamageFromSelfToTargetCreatureThisTurn: { base: 0.8, perUnit: 0.2, magnitude: (e) => e.amount },
  untapAndRemoveSelfFromCombat: { base: 0.8, perUnit: 0.0, magnitude: () => 1 },
  preventAllDamageByCreaturesThisTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  meleeAttackBonus: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  dethroneCounter: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  ingestExileTop: { base: 0.4, perUnit: 0.0, magnitude: () => 1 },
  fadingUpkeep: { base: -0.5, perUnit: 0.0, magnitude: () => 1 },
  preventCombatDamageByTargetCreature: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  targetCreatureCantAttackThisTurn: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  modularMoveCounters: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  bolster: { base: 1.2, perUnit: 0.6, magnitude: (e) => (e.kind === 'bolster' ? e.amount : 1) },
  support: { base: 1.0, perUnit: 0.6, magnitude: (e) => (e.kind === 'support' ? e.amount : 1) },
  biteDamage: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  pumpSelfPerBlockingCreature: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  dealDamageToEachCreatureAndPlaneswalker: {
    base: 2.4,
    perUnit: 0.4,
    magnitude: (e) => (e.kind === 'dealDamageToEachCreatureAndPlaneswalker' ? e.amount : 1),
  },
  dealDamageToEachCreatureAndPlayer: {
    base: 2.0,
    perUnit: 0.4,
    magnitude: (e) => (e.kind === 'dealDamageToEachCreatureAndPlayer' ? e.amount : 1),
  },
  searchLibrarySameManaValueAsSource: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  discardToSearchSameManaValue: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryAndGiveControlToOpponent: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibrarySameNameFromHandOrHellbent: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  eachOpponentLosesLifePerCreatureTheyControl: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  returnAllOtherNonlandPermanentsToHands: { base: 3.2, perUnit: 0.0, magnitude: () => 1 },
  counterSpellToLibraryTop: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  targetPlayerDiscardsHandDrawsSame: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  targetOpponentSacrificesAttackingCreature: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  ownerPutsTargetOnTopOrBottomOfLibrary: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  tapPermanentLockActivatedAbilitiesThisTurn: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  sacrificeLandThenSearchBasicLands: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  thresholdSearchBasicLands: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  eachPlayerMaySearchBasicLands: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  replaceNonbasicsWithBasicLands: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  temptingOfferSearchOrReanimate: { base: 2.6, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryAndCastFree: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  searchLibraryExileAndPlayUntilEot: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  searchLibrarySubtypeOrNamedToBattlefield: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  exileFromGraveyardAdvanced: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  returnGraveyardCreaturesBatch: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  reanimateWithRiders: { base: 2.8, perUnit: 0.0, magnitude: () => 1 },
  returnGraveyardCardWithPayoff: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  shuffleGraveyardCardsIntoLibrary: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  castTargetSpellFromGraveyardFree: { base: 2.6, perUnit: 0.0, magnitude: () => 1 },
  discardAndDrawCreateTokensPerNonland: { base: 2.4, perUnit: 0.0, magnitude: () => 1 },
  exileTopChooseOnePlayThisTurn: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  thresholdAddMana: { base: 1.6, perUnit: 0.0, magnitude: () => 1 },
  destroyAllBySubtype: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  targetOpponentExilesFromHand: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  dealDamageEachCreatureAndPlaneswalker: { base: 2.8, perUnit: 0.0, magnitude: () => 1 },
  dealDamageEqualToControlledCreatures: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  bounceTargetAndControllerLosesLife: { base: 2.2, perUnit: 0.0, magnitude: () => 1 },
  auraTapHostAndSecondary: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  auraHostTriggerAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  auraBreathOfFury: { base: 3.0, perUnit: 0.0, magnitude: () => 1 },
  auraShiftingShadow: { base: 2.0, perUnit: 0.0, magnitude: () => 1 },
  auraAddManaEqualToHostManaCost: { base: 2.5, perUnit: 0.0, magnitude: () => 1 },
  auraReturnSelfAndPutCountersOnHost: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  auraEnchantedPlayerAction: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  auraHostCombatOrUtilityAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  auraModalHostAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  auraGraveyardOrZoneReturnAction: { base: 1.0, perUnit: 0.0, magnitude: () => 1 },
  triggerOptionalSacrificeOrCostAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  triggerCompoundSelfAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  triggerEventRefAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto36aTriggerCombatAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto36aTriggerEventResponse: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto36aTriggerOptionalCostAndChoice: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto36aTriggerZoneAndCardFlow: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  tokenCreateCompound: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  tokenCopyCompound: { base: 1.8, perUnit: 0.0, magnitude: () => 1 },
  tokenKeywordCompound: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  grantTempTokenTriggerOrKeyword: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto36dAuraHostAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto36dStepTriggerAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto36dModalOrChoiceAction: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto37cClassicControlAndCombat: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto37cClassicDamageAndDiscard: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto37cClassicLandAndManaFlow: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto37cClassicZoneAndCardFlow: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto37aTriggerCombatAndDamage: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto37aTriggerZoneCardAndStack: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto37aTokenAndReplacement: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto37aActivatedAndChoice: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  pareto37dManaSpentAndStorm: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto37dClassicRemovalAndBounce: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto37dClassicControlAndTutor: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto37dClassicPermanentRules: { base: 1.4, perUnit: 0.0, magnitude: () => 1 },
  wave21CommanderAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  wave22CommanderAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  wave22LegacyAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto43bCommanderWave4Action: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto44cCommanderWave5Action: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto45cCommanderWave6Action: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto43aDgmLegacyAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto43cTriggerAttackAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto43cTriggerCastAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto43cTriggerEntersAndDies: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto43cTriggerInteractionAndState: { base: 1.1, perUnit: 0.0, magnitude: () => 1 },
  pareto44aRavnicaAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto44bVintageCubeAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto44dPauperSpellAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto44dTriggerEventAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto44dActivatedAbilityAction: { base: 1.2, perUnit: 0.0, magnitude: () => 1 },
  pareto45aRgdCloseAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
  pareto45bVintageCubeCloseAction: { base: 1.5, perUnit: 0.0, magnitude: () => 1 },
  pareto45dPauperGlobalAction: { base: 1.3, perUnit: 0.0, magnitude: () => 1 },
};

/**
 * The tunable half of `EFFECT_PRICING`, which is what `CardScoreWeights` holds
 * and what a caller may override. Derived rather than restated, so the two
 * cannot disagree.
 */
export const DEFAULT_EFFECT_VALUE: Readonly<Record<AnyEffectKind, EffectWeight>> = (() => {
  const table = {} as Record<AnyEffectKind, EffectWeight>;
  for (const kind of ALL_EFFECT_KINDS) {
    const { base, perUnit } = EFFECT_PRICING[kind];
    table[kind] = { base, perUnit };
  }
  return table;
})();

/**
 * The magnitude an effect is scaled by. Units differ per primitive and are
 * stated on each row of `EFFECT_PRICING`.
 */
export function effectMagnitude(
  effect: Effect,
  weights: CardScoreWeights,
  context?: DeckContext | undefined,
): number {
  const pricing: EffectPricingRow = EFFECT_PRICING[effect.kind];
  // The one assertion in this file. `EFFECT_PRICING` is keyed by the same
  // discriminant `effect` carries, so `pricing` is by construction the row for
  // `effect.kind` and its `magnitude` takes exactly this effect; TypeScript
  // cannot correlate the two across an index lookup. Each row's magnitude is
  // still checked against its own effect shape at the definition site.
  const of = pricing.magnitude as (e: Effect, w: CardScoreWeights, c: DeckContext | undefined) => number;
  return of(effect, weights, context);
}

/**
 * Ceiling on what one `statBonus` entry in an equip clause may be priced at,
 * before it joins the rest of the clause's value and the equip cost is
 * subtracted (`mtg-6zs8`).
 *
 * The DSL bounds a printed `statBonus` delta at +-99 (`LIMITS.statBonusDelta`,
 * `packages/dsl/src/validate/effects.ts`), and its own comment says why: that
 * range exists "to stop the generator printing 40 damage," a backstop against
 * a missing digit, not a balance number. +99/-3 sits legally inside it, so
 * nothing upstream of this evaluator refuses it, and this function is where a
 * play-relevant answer has to come from instead.
 *
 * What a stat modification is worth is bounded by what a body can do with it,
 * and this scorer already states, in this same file, the largest body it has
 * ever assigned a meaning to: `creatureStatBaselinePerMana` per mana, out to
 * `formatMedianRounds` — the last mana value CR 305.2a's one-land-a-turn cap
 * lets a typical game actually reach (`topEndReachability` discounts every
 * mana value past it for exactly this reason). A creature that size is priced
 * elsewhere in this file as the best fair body the format recognizes; a
 * modification that would make a host bigger than that is not describing a
 * better creature, it is describing one this scorer has no calibration for,
 * so it is clamped to the size of the one it does.
 *
 * Symmetric rather than one-sided: a modification that subtracts an equally
 * extreme amount (a "curse" weapon nobody would equip) is exactly as
 * uncalibrated in the other direction, and `Math.max(0, …)` where this is
 * used already floors the ability at zero once a modification stops paying
 * for its own cost, so a very negative ceiling would be inert past that floor
 * for every real card and would only matter for the pathological one this
 * exists to catch.
 */
function equipModificationCeiling(weights: CardScoreWeights): number {
  return weights.creatureStatBaselinePerMana * weights.formatMedianRounds;
}

/** The flat value of one parameterless static keyword grant. */
function staticKeywordGrantValue(keyword: GrantableKeyword, weights: CardScoreWeights): number {
  return isGrantableKeywordAbilityKind(keyword)
    ? weights.keywordAbilityValue[keyword].flat
    : weights.keywordBase[keyword];
}

/**
 * The body a static grant is expected to land on, in `statValue` units.
 *
 * The mean of the creatures the deck can put on the battlefield, because a
 * static that reaches "creatures you control" reaches whatever is out rather
 * than the one its controller would have picked. That is the whole difference
 * between this and `copiedBodyValue`'s maximum further down, and it is the same
 * argument in the other direction: a clause the player chooses under takes the
 * best on offer, and a clause that applies to a board takes the board.
 *
 * `statValue` rather than `bodyValue`, for the reason the printed arm passes
 * `stats` and not its own score: what protection keeps alive is the body, and
 * running the bodies back through `bodyValue` would price the keywords on them
 * a second time inside a number that is about the stats.
 *
 * Zero when the deck makes no creatures, which is a measurement rather than a
 * missing answer: a grant with nothing to grant to is worth nothing, the same
 * zero `formatSubtypeShare` returns for a creature type the format never
 * prints.
 */
function grantedBodyValue(context: DeckContext, weights: CardScoreWeights): number {
  const bodies = creatureBodies(context);
  if (bodies.length === 0) return 0;
  const total = bodies.reduce((sum, body) => sum + statValue(body.power, body.toughness, weights), 0);
  return total / bodies.length;
}

/**
 * What a static grant of protection is worth, per permanent it reaches.
 *
 * Protection's whole price is a share of the body it keeps alive, and the body
 * a static reaches is not this card's — which is why this arm read `flat`
 * alone, and why reading `flat` alone priced it at nothing: the shipped row's
 * flat term is 0, so a card granting protection to a board was worth exactly
 * zero for the grant (`mtg-6f2g`).
 *
 * A stated deck is what fixes it, because a stated deck has bodies in it. With
 * none stated the answer stays the number that shipped rather than becoming a
 * guess at what an unknown board is made of, which is the arm every score taken
 * before a deck exists is taken under (`color-pair.ts` ranks pairs first).
 */
function grantedProtectionValue(
  quality: ProtectionQuality,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  if (context === undefined) return weights.keywordAbilityValue.protection.flat;
  return protectionValue(quality, 0, grantedBodyValue(context, weights), weights, context.format);
}

/**
 * What a static grant of a landwalk is worth, per permanent it reaches.
 *
 * `conditionalEvasionValue` at zero power, which is what the flat row already
 * was: `landwalk.flat` is flying's base times `enabledWhileFactor`, and the
 * rate term it leaves out is the one that reads the body carrying the word — a
 * body a static grant does not have. So the measured arm is that same
 * expression with the census in the constant's place, exactly as the printed
 * word's is.
 *
 * Both spellings of the grant come here: the bundled `grantKeywordAbilities`
 * member and the Aura's own `grantLandwalk` clause, which priced it as
 * `keywordBase.flying * enabledWhileFactor` written out. One number, two
 * places, and now one derivation.
 */
function grantedLandwalkValue(
  landType: BasicLandType,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  const format = context?.format ?? null;
  if (format === null) return weights.keywordAbilityValue.landwalk.flat;
  return conditionalEvasionValue(0, formatLandwalkShare(format, landType), weights);
}

/**
 * What one static modification is worth per permanent it reaches.
 *
 * `context` is the deck the modification is being priced for, and the two
 * payload-bearing grants below are what read it: a granted landwalk is live
 * against the format's basic land types, and a granted protection is a share of
 * a body this card does not carry. Both are `undefined` for a caller with no
 * deck yet, and both keep the shipped constant there.
 */
function staticModificationValue(
  modification: StaticModification,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
  hostPower: number | null = null,
): number {
  switch (modification.kind) {
    case 'statBonus':
      return statValue(modification.power, modification.toughness, weights);
    case 'grantKeyword':
      // Only the flat half of a keyword's value. `keywordPowerScale` scales
      // against the body carrying the keyword, and the bodies a static reaches
      // are not on this card — which is also why the keyword-ability half reads
      // `flat` alone out of a `KeywordAbilityWeight` whose other two terms are
      // per-power and body-share. Two tables because the config already keeps
      // two (`keywordBase` prices the evergreen nine, `keywordAbilityValue`
      // prices the seven), and a granted name is priced the same as a printed one.
      return staticKeywordGrantValue(modification.keyword, weights);
    // The two payload-bearing members read the deck; the parameterless ones
    // are a name against a fixed weight and have nothing to read. A granted
    // `intimidate` is in that third group deliberately: what it gets past is
    // decided by the colors of the creature carrying it, and a static grant
    // lands on bodies whose colors this card does not know.
    case 'grantKeywordAbilities':
      return modification.grants.reduce(
        (total, grant) =>
          total +
          (grant.kind === 'landwalk'
            ? grantedLandwalkValue(grant.landType, weights, context)
            : grant.kind === 'protection'
              ? grantedProtectionValue(grant.quality, weights, context)
              : grant.kind === 'defender'
                ? 0
                : grant.kind === 'ward'
                  ? 0.4
                  : staticKeywordGrantValue(grant.keyword, weights)),
        0,
      );
    case 'definePt': {
      // A characteristic-defining P/T (CR 613.4a, e.g. Tarmogoyf) is a live
      // board/graveyard count this evaluator has no state to compute — the same
      // gap `computedAmountAssumption` already names for a damage spell that
      // reads "cards exiled this way", reused here rather than duplicated as a
      // second named guess for the same kind of unknowable quantity.
      const count = weights.computedAmountAssumption;
      return statValue(count + modification.powerOffset, count + modification.toughnessOffset, weights);
    }
    case 'statBonusPer': {
      // A rate times a board count. When the tally is one the deck decides —
      // how many permanents carry a counter this deck's cards place — the deck
      // is what answers it (`measuredTally`, `mtg-cosl`); a build-around whose
      // whole point is counting its own deck's counters priced identically in a
      // deck full of minters and a deck with none until it did.
      //
      // Otherwise the count is the same unknowable this evaluator already names
      // once: `computedAmountAssumption` is what `definePt` one case up spends
      // on a live count, and spending it here too keeps one named guess for one
      // kind of unknown rather than two that can drift apart. Priced through
      // `statValue` like every other body term, so an Earth Servant is scored
      // as the +0/+3 it is assumed to be rather than as the +0/+1 it prints.
      //
      // Zero would have been the silent regression when the count was a guess:
      // this modification is the whole of what such a card does, so pricing it
      // at nothing would score a four-mana 4/1-that-grows as a four-mana 4/1
      // and let the deck builder pass over every card in the family at once. A
      // measured zero is the opposite of that — it is the deck saying it places
      // none of these counters, which is `deck-context.ts`'s "a zero is a
      // measurement" and is the direction that makes the reading cut both ways.
      const count =
        (modification.each.kind === 'sourceCounters' ||
        modification.each.kind === 'sourceAttachments' ||
        modification.each.kind === 'controlledLandsAndGraveyardLands' ||
        modification.each.kind === 'playerPoisonCounters' ||
        modification.each.kind === 'hostManaValue'
          ? null
          : measuredTally(modification.each, context)) ?? weights.computedAmountAssumption;
      return statValue(modification.power * count, modification.toughness * count, weights);
    }
    case 'statBonusPerColor':
      return statValue(
        modification.power * weights.computedAmountAssumption,
        modification.toughness * weights.computedAmountAssumption,
        weights,
      );
    // Both doublers price at zero, and for the two halves of one reason: each
    // multiplies a quantity that is not on this card.
    //
    // `doubleDamage` is symmetric — Furnace of Rath doubles what the opponent
    // deals too — so whether it is worth anything depends on which deck deals
    // more damage, and `@mtg/deckbuild` builds the deck *from* these scores, so
    // a row that read the deck would be circular. That is `searchLibrary`'s
    // argument for its own flat rate, and here it goes all the way to zero,
    // because a symmetric effect can be worth a negative number and no rate is
    // right for a term whose sign is unknown.
    //
    // `doubleLifeGain` multiplies a life gain this card does not produce. It is
    // the rider whose whole value is the rest of the deck, which is the same
    // thing `exileGraveyard` says about the graveyard across the table — except
    // that this one is not even nonzero-by-default, because a deck with no life
    // gain in it gets literally nothing.
    //
    // Obstinate Baloth's discard replacement is likewise a rider whose value
    // depends on an opposing deck presenting the matching cause. This evaluator
    // cannot infer that metagame from the card alone, so it makes the same
    // conservative zero call while the creature body is priced normally.
    case 'doubleDamage':
    case 'doubleLifeGain':
    case 'doublePlusOnePlusOneCountersOnCreaturesYouControl':
    case 'addCountersOnControlledPermanents':
    case 'addCountersOnYou':
    case 'damageCannotReduceControllerLifeBelow':
    case 'discardedByOpponentEntersBattlefield':
    case 'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard':
    case 'otherCreaturesYouControlEnterWithCountersEqualToPower':
    case 'preventDamageToSelfAndRemoveCounters':
    case 'preventDamageToYouFromOpponentSources':
    case 'shuffleIntoLibraryInsteadOfGraveyard':
      return 0;
    // The combat class (`static-modification-class.ts`), reachable only on a
    // static ability's own scope — `STATIC_SCOPES` has no "opponent's
    // creatures" option, so unlike the Aura arm below (`auraModificationValue`,
    // which chooses its host and can name an opponent's), every one of these
    // six always lands on a creature this card's own controller keeps.
    case 'cantBeBlockedBySubtype': {
      // Evasion against one named creature type, and how much of a gain that is
      // depends entirely on how many of the type the opposing deck plays:
      // Juggernaut's "can't be blocked by Walls" is worth a great deal in a
      // format full of Walls and nothing at all in one with none. That is the
      // question `formatSubtypeShare` answers, and the share it answers with is
      // the share of the format's creatures this word takes out of the blocking
      // pool — which is the same quantity `formatIntimidateShare` hands the
      // intimidate row, read off a different census. So it is priced through
      // the one expression both of those rows use.
      //
      // Zero for a caller that stated no set, and that is the measurement
      // rather than a fallback: the whole value is a fact about the opposing
      // deck, and unlike landwalk there is no granted spelling of this clause
      // already paying a constant for the printed one to match.
      //
      // `hostPower` falls back the way `combatDenialValue`'s does. A scope
      // other than `self` lands the clause on bodies this card does not carry,
      // and the reference power is this file's number for one of them.
      const format = context?.format ?? null;
      if (format === null) return 0;
      return conditionalEvasionValue(
        hostPower ?? weights.combatDenialReferencePower,
        formatSubtypeShare(format, modification.subtype),
        weights,
      );
    }
    case 'cantBeBlockedByFilter':
    case 'cantBeBlockedExceptBySubtype':
    case 'cantBeBlockedByLowerPowerThanSource':
      return 0;
    case 'cantAttack':
      // The printed word for this clause is `defender`, and `combatDenialValue`
      // prices both so a wall cannot be worth one thing enchanted and another
      // thing printed. `hostPower` is what separates them from the row below:
      // the attack a creature loses is worth what that creature would have hit
      // for, and a self-scoped static is the one case where this evaluator
      // knows the body.
      return combatDenialValue(hostPower, weights);
    case 'cantBlock':
      // The Aura arm prices this as a gain: what taking the block away from an
      // opponent's creature is worth, off the same `singleCreatureAnswerValue`
      // anchor. A static with no opponent-facing scope can only place the
      // identical restriction on the caster's own creature, which is the same
      // loss with the sign flipped rather than a second number to calibrate.
      //
      // Flat where `cantAttack` is not, and the asymmetry is the claim rather
      // than an oversight: what a blocker is worth is its toughness far more
      // than its power, and `combatDenialReferencePower` measures neither. A
      // block-denial curve wants the body it keeps alive, which is the term
      // the survival-shaped keyword abilities read and this clause does not.
      return -weights.auraCombatDenialShare * singleCreatureAnswerValue(weights);
    case 'cantAttackOrBlock':
      return -2 * weights.auraCombatDenialShare * singleCreatureAnswerValue(weights);
    case 'cantBeBlocked':
      // Same clause, same anchor as the Aura arm's `cantBeBlocked` — the sign
      // does not flip here, because being unblockable is a gain for whoever's
      // creature carries it, caster or Aura target alike.
      return weights.keywordBase.flying;
    // `attacksEachCombatIfAble`, `mustBeBlockedIfAble` and
    // `blockOnlyCreaturesWithKeyword` price at zero for the `doubleDamage`/
    // `doubleLifeGain` reason two cases up, not a fresh one: each is a rider
    // whose sign this evaluator cannot resolve from the card alone.
    // `attacksEachCombatIfAble` only costs the controller a choice on turns
    // the board favors holding back, which is a fact about the game state at
    // the time, not the card. `mustBeBlockedIfAble` is a gain on a body big
    // enough to punish a forced block and dead weight on one that is not, and
    // the body itself is already priced by this card's own `statBonus` entry
    // — a flat rate here would double-count a swing this function has no way
    // to size independently. `blockOnlyCreaturesWithKeyword`'s sign is not
    // ambiguous — a narrower set of legal blocks is never a gain — but its
    // size depends on how common the named keyword is in the metagame the
    // deck faces, which is pool context `activationUses`'s docblock already
    // names this file as unable to read; zero rather than an unowned guess is
    // the same conservative call `doubleDamage` makes for a different unknown.
    // All three are unreachable from a generated set today for the same
    // containment reason as the two doublers, so a guess here would price no
    // card this checkout can produce.
    case 'attacksEachCombatIfAble':
    case 'mustBeBlockedIfAble':
    case 'canBlockAnyNumber':
    case 'canBlockAdditionalCreature':
    case 'cantBeBlockedExceptByMinBlockers':
    case 'cantAttackUnlessDefendingControls':
    case 'cantAttackDuringExtraTurns':
    case 'canAttackAsThoughNoDefender':
    case 'blockOnlyCreaturesWithKeyword':
    case 'addSubtype':
    case 'addChosenCreatureType':
    case 'addCardType':
    case 'hasActivatedAbilitiesOfLinkedExile':
    case 'cantHaveCounters':
    case 'preventDamagePutMinusOneCounters':
    case 'addChosenBasicLandType':
    case 'grantKeywordToCombatPartners':
    case 'removeKeywordAbility':
    case 'assignCombatDamageAsThoughUnblocked':
    case 'statBonusFromLinkedExile':
    case 'becomesArtifactCreature':
    case 'notACreature':
    case 'loseAndCantHaveKeyword':
    case 'cantAttackWithoutAnyOf':
    case 'cantAttackOrBlockAlone':
    case 'cantAttackUnlessDefendingPlayerControlsLandType':
    case 'statBonusPerSharedCreatureType':
    case 'cantBeBlockedByMoreThanOne':
    case 'preventCombatDamage':
    case 'cantTransform':
    case 'grantTriggeredAbility':
    case 'grantActivatedAbility':
    case 'grantAnyColorManaAbility':
    case 'grantManaAbility':
    case 'gainActivatedAbilitiesOfOtherCreaturesWithCounter':
    case 'addColorsAndCreatureType':
    case 'cantBlockSubtype':
    case 'cantBeBlockedByKeyword':
    case 'selfDamageCantBePrevented':
    case 'doubleDamageToOpponentsAndPreventHalfToYou':
    case 'preventCombatDamageToSelfAndExileTopLibrary':
    case 'hasActivatedAbilitiesOfExiledCreatureCards':
    case 'exileInsteadOfDying':
    case 'mayChooseNotToUntap':
    case 'gainsActivatedAbilitiesFromAllGraveyardCreatures':
    case 'landsWithCounterAreCreatures':
    case 'cantBeBlockedExceptByCount':
    case 'doesNotUntap':
    case 'reduceActivatedAbilityCost':
    case 'preventDamageToYouAndCreaturesYouControl':
    case 'opponentsCreaturesEnterTapped':
    case 'addDamageFromControlledSources':
    case 'cantBlockWithPowerAtMost':
    case 'grantSacrificeSourceDamageAbility':
    case 'nonbasicLandwalk':
    case 'cantBeBlockedBySubtypes':
    case 'becomesBasicLandType':
    case 'ifSelfWouldDiePutOnBottomOfLibrary':
    case 'creaturesYouControlEnterAsCopyOfSelf':
    case 'subtypeCombatDamageToPlayerMillsInstead':
    case 'doesNotUntapDuringUntapStep':
    case 'preventDamageToYouFromCreatures':
    case 'animateOtherNonAuraEnchantments':
    case 'cantBeBlockedExceptByAtLeast':
    case 'cantAttackUnlessReturnPermanent':
    case 'cantBeBlockedUnlessAllBlock':
    case 'cantBeBlockedByPowerLessThanLandCount':
    case 'cantAttackUnlessDefendingControlsEnchantmentOrEnchanted':
    case 'blocksEachCombatIfAble':
    case 'mustBeBlockedByAllSelfOrEnchanted':
    case 'protectionFromChosenColor':
    case 'addLifeGain':
    case 'creaturesDamagedBySelfExileIfDie':
    case 'preventNoncombatDamageToOtherControlledCreatures':
    case 'preventDamageFromBlockedCreatures':
    case 'redirectAllDamageFromControllerToSelf':
    case 'exileNoncastNontokenCreatures':
    case 'dynamicSelfStatBonus':
    case 'animateSelfDuringYourTurn':
    case 'preventAllDamageToSelfDuringYourTurn':
    case 'copyLinkedExileCreatureStatsAndTypesKeepingSubtype':
    case 'halveAllDamageRoundedDown':
    case 'preventDamageToControlledCreaturesFromControlledSources':
    case 'preventDamageFromSelfToRedCreatures':
    case 'damageToSelfBecomesPlusOneCounters':
    case 'selfCombatDamageToPlayerCountersAndMill':
    case 'eachLandGetsPlusTwoWhileCreature':
    case 'enchantedFlameKinBuff':
    case 'hellbentGobhobblerBuff':
    case 'characteristicAllColors':
      return 0;
    case 'statBonusOfChosenColor':
    case 'eachLegendaryCreatureGetsBonusPerOther':
      return (modification.power + modification.toughness) * 1.5;
    default:
      return assertNever(modification, 'staticModificationValue');
  }
}

/**
 * How many times a deck expects to pay an activation cost.
 *
 * The tap clause is a weight, because "once per turn instead of once per
 * available mana" is an assumption about how many turns the ability gets.
 * `sacrificeSelf` and `exileSelf` are not: either cost is paid on activation
 * (CR 602.2a) and moves the permanent that carries the ability, so the ability
 * happens once and there is no second time to have an opinion about. It caps the count rather than
 * replacing it, so a config that expects an activation never to be used still
 * gets nothing — `activationUseCount: 0` means no ability is worth anything,
 * and a structural fact about one cost does not override that.
 *
 * A tap clause alongside it changes nothing: a permanent about to be sacrificed
 * does not care whether it also tapped. That is why the sacrifice branch returns
 * before the tap factor is applied rather than capping the tapped product. Under
 * the old guessed `activationUseCount: 2.5` the two spellings agreed, because
 * 2.5 and 2.5 x 0.6 both exceeded the cap and both came out at 1; under the
 * measured 0.655 they do not, and capping the product would have priced
 * "{T}, Sacrifice this" at a quarter of "Sacrifice this". The stated rule was
 * always this one, and it now has to be written to hold.
 *
 * The cap no longer binds on the flagship, and that is a measurement rather than
 * a bug. `Math.min(1, 0.655)` is 0.655, so a one-shot and a non-tapping
 * repeatable ability price identically. The statistic that would separate them
 * is the share of arrivals that activate *at all* — a one-shot gets one use with
 * that probability, a repeatable one gets 0.655 uses spread over a smaller share
 * activating more than once — and the census counts activations and arrivals but
 * not arrivals-that-activated, so nothing here can tell them apart yet.
 *
 * The two typed sacrifice clauses cannot be weights at all. How many times a
 * deck can eat a Part or creature is a property of the deck the card is played
 * in, not of the card, so both are answered off a `DeckContext`. Handed no deck
 * the factor is 1, which is what this function returned before `mtg-ji87`;
 * handed one it is the chance the deck has drawn enough sources for the printed
 * cost by the turn a median game ends.
 *
 * The context-free 1 is a deliberate asymmetry with `staticSubtypeReachFactor`
 * and `enabledWhileFactor`, which each name a measured constant for the
 * no-deck case. There is no measured constant for this one yet, and inventing
 * an unmeasured one would move every context-free score in the repository —
 * which is to say every color-pair ranking, on every set, for a number nobody
 * counted. So the first pass keeps today's answer and the second pass, which is
 * the one that builds the deck, gets the real one.
 *
 * The supply factor multiplies rather than caps, which is the opposite of what
 * A source-leaving cost does one line up and for the opposite reason: a
 * one-shot's cost is a fact about the ability that bounds it at one use however cheap it
 * is, while a sacrifice-another cost is a fact about the deck that scales the
 * uses the deck was going to get. What the factor buys is not the level but the
 * difference — the same outlet in a deck that mints sixteen Parts and in a deck
 * that mints none, which a pooled average prices identically and which is the
 * whole question `mtg-ji87` asked.
 *
 * The overlap this note used to admit is gone (`mtg-vm54`). `activationUseCount`
 * was fitted over every activated ability that resolved, outlets that could
 * never pay included, so a share of this discount sat inside the weight and was
 * charged again here. It is now fitted over the plain paid abilities alone; the
 * census partitions the arm and that constant's own note carries the two
 * numbers. What is left unsettled is the factor's *level* rather than its
 * placement, and `mtg-n3tn` is where that sits: the measured outlet rate is a
 * fiftieth of the plain one, which is far below anything `subtypeSupply`
 * returns, and telling a too-generous supply model apart from a bot that will
 * not eat its own board needs a per-deck join the census cannot make.
 */
function activationUses(
  cost: ActivatedAbility['cost'],
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  const payable =
    sacrificeSupplyFactor(cost.sacrificeOther, context) *
    matchingSacrificeSupplyFactor(cost.sacrificeMatching, context);
  return activationRate(cost, weights) * payable;
}

/**
 * How often an activated ability is used before the deck is asked what it can
 * pay for, which is the whole of `activationUses` that a caller without a
 * `DeckContext` can have.
 *
 * Split out for `deck-context.ts`, which multiplies the tokens an ability mints
 * by how often the ability happens and is itself the walk that builds the
 * context the supply factors read. The self-eating clamp and the tap discount
 * are facts about the ability rather than about the deck, so they belong on
 * this side of the split; the two supply factors are facts about the deck and
 * stay on the other.
 */
export function activationRate(cost: ActivatedAbility['cost'], weights: CardScoreWeights): number {
  if (cost.sacrificeSelf || cost.exileSelf)
    return Math.min(weights.sacrificeSelfUseCap, weights.activationUseCount);
  return cost.tapSelf ? weights.activationUseCount * weights.activationTapFactor : weights.activationUseCount;
}

function matchingSacrificeSupplyFactor(
  sacrifice: SacrificeMatching | undefined,
  context: DeckContext | undefined,
): number {
  if (sacrifice === undefined || context === undefined) return 1;
  return matchingPermanentSupply(context, sacrifice.filter, sacrifice.count) ?? 1;
}

/**
 * How often a deck can pay a cost that eats a permanent it has to have made.
 *
 * `subtypeSupply` with the cost's own `count` as the `atLeast`, which is the
 * same question `controlsSubtype` asks and the same answer: the chance the deck
 * has drawn that many of the subtype by the median turn. Counted per
 * *permanent* (`mtg-x2gb`), which is what the cost eats — a card minting two
 * Parts pays a cost eating two Parts off one draw, and used to have to be drawn
 * twice to do it.
 *
 * No clause, or no deck, is 1: the ability is as payable as it ever was.
 */
function sacrificeSupplyFactor(
  sacrifice: SacrificeOther | undefined,
  context: DeckContext | undefined,
): number {
  if (sacrifice === undefined || context === undefined) return 1;
  return subtypeSupply(context, sacrifice.subtype, sacrifice.count);
}

/**
 * What paying a `sacrificeOther` cost costs, per use.
 *
 * The permanent eaten is charged for the body's stats and keywords the player
 * gives up, but not for `creaturePremium`. That premium belongs on the mint
 * side: it is this builder's flat credit for adding a creature to a Limited
 * board, after the creature arm has already priced the printed stats, and not
 * another unit of body value. Putting it on both sides made minting a 0/1 Part
 * earn the premium and spending that same Part repay it, so an outlet's effect
 * had to clear the body, its mana and a deck-construction prior before it could
 * be worth anything. The rejected alternative was to charge the premium only
 * when the eaten permanent "could have been kept." `DeckContext` knows a
 * subtype's sources and bodies, and `suppliedPermanents` can distinguish a printed
 * permanent from a token while it records them, but neither fact answers that
 * question: a token can attack, block and survive, while a cast creature can be
 * expendable, and whether either should be kept depends on the battlefield and
 * the deck's competing uses, which this evaluator does not model. Provenance
 * would therefore turn an unavailable gameplay judgment into a token-versus-
 * card proxy. Charging the shared body value and leaving the flat premium where
 * it was earned is the smaller defensible rule; a real 3/3 still costs more than a
 * 0/1 because `bodyValue` carries every stat and keyword it gives up.
 *
 * **The cheapest, not the average.** CR 701.17a lets the player choose which
 * permanent they control to sacrifice, and a player paying a cost pays it with
 * the least valuable thing that is legal — a deck holding eight 0/1 Parts and
 * one 4/4 Monster feeds the outlet a Part every time. The bead that asked for
 * this proposed the mean of the subtype's tokens; the mean is what a player who
 * sacrificed at random would pay, and it prices `The Gloom Pit`'s "Sacrifice a
 * Monster" off ninety-nine printed creatures whose average is nothing like the
 * one it would actually eat. Two consequences worth stating: this is the
 * *understating* direction for the cost, so it is the conservative side of a
 * change whose whole point is that outlets have been overpriced; and it ignores
 * which of those bodies has actually been drawn, which is a survival-and-draw
 * model this package has no data for and the same bound `subtypeSupply` states
 * about itself.
 *
 * **Drawn or not is already in the use count.** This is a charge per use, and
 * `activatedAbilityValue` multiplies it by `activationUses`, which carries
 * `sacrificeSupplyFactor`: the chance the deck has drawn enough of the subtype
 * by the turn a median game ends. So an eaten body the deck may not have drawn
 * is charged only in proportion to the uses that could pay for it, and adding
 * a second draw discount here would count that chance twice (mtg-lab issue 252).
 *
 * A deck that produces nothing of the subtype returns zero here and is charged
 * nothing — correctly, because `sacrificeSupplyFactor` has already priced the
 * whole ability at zero uses, and a cost nobody can pay is not a cost.
 */
function sacrificedValue(
  sacrifice: SacrificeOther | undefined,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  if (sacrifice === undefined || context === undefined) return 0;
  const bodies = context.subtypeBodies.get(sacrifice.subtype) ?? [];
  if (bodies.length === 0) return 0;
  const cheapest = Math.min(...bodies.map((body) => permanentBodyValue(body, weights, context)));
  return sacrifice.count * cheapest;
}

function matchingSacrificedValue(
  sacrifice: SacrificeMatching | undefined,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  if (sacrifice === undefined || context === undefined) return 0;
  const bodies = matchingPermanentBodies(context, sacrifice.filter);
  if (bodies === null || bodies.length === 0) return 0;
  const cheapest = Math.min(...bodies.map((body) => permanentBodyValue(body, weights, context)));
  return sacrifice.count * cheapest;
}

function activatedAbilityValue(
  ability: ActivatedAbility,
  effects: number,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  const expectedUses = activationUses(ability.cost, weights, context);
  const givesAwaySource = ability.effects.some(
    (effect) => effect.kind === 'targetPlayerGainsControlOfSelfPermanent',
  );
  const uses = givesAwaySource ? Math.min(1, expectedUses) : expectedUses;
  const sacrificed =
    sacrificedValue(ability.cost.sacrificeOther, weights, context) +
    matchingSacrificedValue(ability.cost.sacrificeMatching, weights, context);
  return Math.max(
    0,
    uses * (effects - weights.activationCostPerMana * manaValue(ability.cost.mana) - sacrificed),
  );
}

/**
 * How much of a static's reach a subtype narrowing leaves it.
 *
 * `staticSubtypeReachFactor` is the answer when nothing knows the deck: a flat
 * guess at what share of the creatures a scope reaches carry any one named
 * subtype. Handed a deck it is the share the deck actually has, which is the
 * quantity the weight was always standing in for — a Merfolk lord in a deck of
 * nine Merfolk reaches nine, and in a deck of none it reaches none, and the flat
 * weight says the same thing about both (`mtg-f0nf`).
 */
function subtypeReachFactor(
  subtype: string | null,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  if (subtype === null) return 1;
  return context === undefined ? weights.staticSubtypeReachFactor : subtypeShare(context, subtype);
}

/**
 * How much of the time a conditional static is on.
 *
 * `enabledWhileFactor` is the context-free answer and keeps its meaning: what
 * an unknown deck is assumed to turn on. With a deck in hand the condition is
 * not a guess — `controlsSubtype` counts permanents the deck can produce and
 * `anyCreatureHasCounter` asks for one counter some card in the deck places —
 * so the probability of having drawn what it names replaces the assumption.
 * Both directions matter: a Part-fed static in a deck printing eight Part
 * makers is on more than the weight assumes, and one whose subtype the deck
 * never prints is on never.
 *
 * A condition the deck does not supply keeps the assumption even with a deck in
 * hand: `conditionSupply` answers `null` for one, and an opponent's graveyard
 * is not a thing this list predicts either way.
 */
function enabledWhileFactorFor(
  condition: Condition | null,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  if (condition === null) return 1;
  if (context === undefined) return weights.enabledWhileFactor;
  return conditionSupply(context, condition) ?? weights.enabledWhileFactor;
}

/**
 * Value of one printed ability: what it does, times how many permanents it is
 * expected to do it to. Both halves are named weights (`config.ts`), because a
 * lord's worth is a function of the board rather than of the card.
 *
 * `context` is the deck the ability is being priced for, and it is optional
 * because most callers have no deck yet — the color-pair ranking runs before
 * one exists. Where it is given, the two board questions a static asks (its
 * subtype narrowing and its `enabledWhile` clause) are answered by the deck
 * instead of by a flat weight, and so is the one an activation asks: whether
 * the deck can produce the permanent its cost eats, and what that permanent was
 * worth.
 */
export function abilityValue(
  ability: Ability,
  weights: CardScoreWeights,
  context?: DeckContext | undefined,
  hostPower?: number | null,
): number {
  switch (ability.kind) {
    case 'static': {
      const scopeReach =
        ability.scope === 'landsYouControl' ||
        ability.scope === 'allLands' ||
        ability.scope === 'allCreatures' ||
        ability.scope === 'allPermanents' ||
        ability.scope === 'permanentsYouControl' ||
        ability.scope === 'otherPermanentsYouControl' ||
        ability.scope === 'creaturesOpponentsControl' ||
        ability.scope === 'pairedCreatures'
          ? 0
          : weights.staticScopeReach[ability.scope];
      const reach =
        scopeReach *
        subtypeReachFactor(ability.subtype, weights, context) *
        enabledWhileFactorFor(ability.enabledWhile ?? null, weights, context);
      // Only `self` reaches a body this evaluator can see. The other two
      // scopes name a board it does not count -- that is what
      // `staticScopeReach` is for -- so they hand the price a null host and get
      // the reference power, which is the number that shipped.
      return (
        reach *
        staticModificationValue(
          ability.modification,
          weights,
          context,
          ability.scope === 'self' ? (hostPower ?? null) : null,
        )
      );
    }
    case 'triggered': {
      // An intervening-if library-size gate >= 60 (e.g. Battle of Wits's 200)
      // is unreachable in 40-card Limited, so the trigger contributes nothing.
      if (ability.interveningIf?.kind === 'controllerLibraryAtLeast' && ability.interveningIf.atLeast >= 60) {
        return 0;
      }
      // The same effects a spell is scored on, times how often the condition
      // is expected to be met. A trigger is a spell you do not have to cast,
      // and the condition is what it costs instead.
      const effects = ability.effects.reduce((sum, effect) => sum + effectValue(effect, weights, context), 0);
      return weights.triggerFireCount[ability.condition] * effects;
    }
    case 'activated': {
      // An equip ability prints no effect — the attach clause replaces the
      // list (CR 702.6b) — so the sum below is zero for every weapon ever
      // printed, and a builder that stopped here would rate a Moonblade as
      // a blank two-mana artifact and leave it in the pool. What it is worth is
      // what being attached does, priced per host through the same
      // `staticModificationValue` a lord's line goes through: one creature at a
      // time (CR 301.5), for as long as both of them are there.
      if (isAttachingAbility(ability)) {
        // Summed over the clause's modifications, because one host gets all of
        // them at once: a weapon granting a bonus and a keyword is worth what
        // the creature holding it gains, which is both.
        //
        // Each `statBonus` entry is clamped to `equipModificationCeiling`
        // before it joins that sum (`mtg-6zs8`): nothing above bounded a
        // printed statBonus delta at anything tighter than the DSL's own
        // +-99 backstop, so a clause could carry a swing with no realistic
        // body behind it and this arm priced it exactly as printed. The clamp
        // is per entry rather than on the sum on purpose — `grantKeyword`
        // carries no magnitude to run away with (a fixed keyword against a
        // fixed, named weight, already bounded by construction) and
        // `checkEquipAbility` refuses `definePt` in an equip clause outright,
        // so `statBonus` is the one kind this clause can print that is
        // unbounded in the first place. Clamping the sum instead would have
        // let an oversized stat swing swallow a real keyword grant it sits
        // beside — deathtouch stops being worth anything once the stat term
        // alone already saturates the ceiling — which prices the clause for a
        // defect one of its two clauses has, not for what both of them do.
        const ceiling = equipModificationCeiling(weights);
        const modification = ability.attach.modifications.reduce((sum, entry) => {
          if (
            entry.kind === 'grantSacrificeDamageAbility' ||
            entry.kind === 'grantUpkeepDrawAbility' ||
            entry.kind === 'loseKeyword' ||
            entry.kind === 'preventAllNoncombatDamage' ||
            entry.kind === 'grantKeywordIfHostHasSubtype' ||
            entry.kind === 'doesNotUntap' ||
            entry.kind === 'grantTapDamageAbility' ||
            entry.kind === 'grantBecomesTargetOfSpellDamageAbility' ||
            entry.kind === 'setColorAndAddSubtype' ||
            entry.kind === 'statBonusPerSameNameAsLinkedExile' ||
            entry.kind === 'grantScryAbility' ||
            entry.kind === 'cantBeBlockedExceptBySubtype' ||
            entry.kind === 'equippedSubtypeStatBonus' ||
            entry.kind === 'grantTapDamageAbilities' ||
            entry.kind === 'asLongAsEquippedCreatureIsSubtype' ||
            entry.kind === 'cantBeBlockedBySubtypes' ||
            entry.kind === 'doubleEquippedCombatDamage' ||
            entry.kind === 'copyEquippedNonManaActivatedAbility' ||
            entry.kind === 'grantPowerTeamPumpAbility' ||
            entry.kind === 'allCreatureTypes' ||
            entry.kind === 'grantDefender' ||
            entry.kind === 'addCreatureType' ||
            entry.kind === 'yourTurnStatBonus' ||
            entry.kind === 'asLongAsEquippedHost' ||
            entry.kind === 'redirectControllerDamageToEquipped' ||
            entry.kind === 'statBonusPerSelfCounter' ||
            entry.kind === 'statBonusPerControlledColors' ||
            entry.kind === 'opponentsCantCastDuringYourTurnWhileAttached' ||
            entry.kind === 'statBonusPerEquipmentAttached' ||
            entry.kind === 'statBonusPerDynamicCount' ||
            entry.kind === 'mustBeBlockedByAll' ||
            entry.kind === 'cantBeBlockedByMoreThanOne' ||
            entry.kind === 'cantBeBlockedByPowerRange' ||
            entry.kind === 'addSubtypes' ||
            entry.kind === 'setBasePt' ||
            entry.kind === 'yourTurnOrOtherKeyword' ||
            entry.kind === 'conditionalOpponentGraveyardBonus' ||
            entry.kind === 'preventDamageAndPutPlusCounters' ||
            entry.kind === 'protectionOutsideCommanderIdentity' ||
            entry.kind === 'cantLoseAndOpponentsCantWin' ||
            entry.kind === 'playFromTopOfLibraryWhileAttached' ||
            entry.kind === 'equippedCreaturesYouControlBonus' ||
            entry.kind === 'otherEquipCostsLess' ||
            entry.kind === 'grantUnattachActivatedAbility' ||
            entry.kind === 'grantSacrificeEquipmentActivatedAbility' ||
            entry.kind === 'grantTapManaAnyColor' ||
            entry.kind === 'grantTapSacrificeThreeMana'
          ) {
            return sum;
          }
          if (entry.kind === 'preventDamageToEquipped') {
            return sum;
          }
          const value = staticModificationValue(entry, weights, context);
          const bounded = entry.kind === 'statBonus' ? Math.max(-ceiling, Math.min(ceiling, value)) : value;
          return sum + bounded;
        }, 0);
        // Only the equip cost, deliberately: what this Equipment cost to
        // *cast* is not this arm's to charge a second time. Every non-creature
        // card kind's own casting cost is already charged once, uniformly, by
        // the `switch` in `evaluateCard` — `spellManaPenaltyPerMana` per mana
        // of the printed cost — and CR 301.5 requires Equipment to be an
        // artifact, so that `artifact` case already runs for every Equipment
        // card before this component is even added to it. Charging it again
        // here, in a second unit, would be the exact failure this bead warns
        // against: two prices for one card's mana, disagreeing. What is
        // uniquely this ability's to charge is the mana spent to *equip*,
        // which nothing else on the card pays for, so that is what stays here.
        const cost = weights.activationCostPerMana * manaValue(ability.cost.mana);
        return Math.max(0, weights.equipHostCount * (modification - cost));
      }
      // The same effects a spell is scored on, times how often the deck expects
      // to pay for them, less what paying costs. A trigger's condition is what
      // it costs instead of mana; an activation's cost is printed, so it is
      // subtracted rather than assumed: the mana and any typed permanent
      // payment the activation consumes.
      const effects = ability.effects.reduce((sum, effect) => sum + effectValue(effect, weights, context), 0);
      // Floored at zero because nobody is forced to activate: an ability whose
      // cost is worth more than what it does is simply never used, so it is
      // worth nothing to the card rather than worth less than nothing. Without
      // the floor the arithmetic runs backwards — a cheap repeatable ability
      // scores below the same ability with a tap cost, because multiplying a
      // negative by more uses makes it worse.
      return activatedAbilityValue(ability, effects, weights, context);
    }
    case 'staticPlayerRule':
      // Its value depends on the opponent choosing the matching sequence this
      // turn, which this card-only evaluator cannot observe. The body and
      // flying are still priced; the conditional metagame rider is not guessed.
      return 0;
    case 'staticGameRule':
      // A live game-result permission has no honest value on a card examined
      // without a board. The body and flying are still priced above.
      return 0;
    case 'stateTriggered':
      // Board-state frequency is unknowable from a card examined in isolation.
      return 0;
    case 'staticBundle':
      // Its value depends on a live library characteristic and affected board.
      return 0;
    case 'staticActivationRule':
      // Naming and suppressing another source is matchup state this card-only
      // evaluator cannot price honestly.
      return 0;
    case 'exertOnAttack':
      return ability.effects.length === 0
        ? 0.2
        : 0.7 * ability.effects.reduce((s, e) => s + effectValue(e, weights, context), 0);
    default:
      return assertNever(ability, 'abilityValue');
  }
}

/**
 * What answering one creature with a removal spell comes out at.
 *
 * Read off the `destroyPermanent` row rather than restated, and unscoped, so it
 * is the price of the single-target destroy this scorer already prices
 * everywhere else. It is the anchor the Aura combat clauses are a share of: a
 * clause that stops a creature attacking and blocking has taken it off the
 * board in every way this file measures, and the number for that is already
 * here.
 */
function singleCreatureAnswerValue(weights: CardScoreWeights): number {
  const row = weights.effectValue.destroyPermanent;
  return row.base + row.perUnit;
}

/**
 * What "this creature cannot attack" costs the player who controls it, at a
 * given power.
 *
 * One function because it is one rules text with two spellings. CR 702.3b's
 * `defender` is the restriction printed on the card; a `cantAttack` static
 * scoped to the caster's own creature is the same restriction enchanted onto
 * it. They carried the same flat -1.3 and `mtg-eetd` is what was wrong with
 * that: a 0/6 wall paid the full price for an attack it could never profitably
 * make, and a 5/5 that gains defender paid the same price for the attack that
 * was its whole point. Fixing either alone would have put two prices on one
 * rules text, so neither is priced anywhere but here.
 *
 * Three numbers, and none of them is new.
 *
 *  - **The value at the reference power** is `keywordAbilityValue.defender.flat`,
 *    which is `-auraCombatDenialShare * singleCreatureAnswerValue` = -1.3 and
 *    is the price that shipped. The curve passes through it, so this is a
 *    rotation rather than a re-leveling: the median creature the builder plays
 *    is worth what it was worth, and the ends move.
 *  - **The floor at zero power** is `-keywordBase.vigilance`. `ZERO_AT_ZERO_POWER`'s
 *    docblock already ruled that a 0-power creature attacking is worth
 *    something rather than nothing, and it excluded `vigilance` from the
 *    zero-power keyword list for that exact reason, so vigilance's base is the
 *    one power-independent price this file carries for a combat step. It is a
 *    bound rather than a measurement, and it bounds from the safe side:
 *    vigilance's base is what the file pays for *keeping the block* while
 *    attacking, which cannot exceed what attacking is worth, so a floor set
 *    there understates the wall's loss instead of inventing it. That is the
 *    same direction `auraModificationValue` takes when it prices `cantBeBlocked`
 *    as flying. `mtg-jv0e` is the bead that would replace the argument with an
 *    attack census: attacks per creature arrival by power, over the same seeded
 *    sims `activation-census.ts` already reads.
 *  - **The rate** is whatever carries the floor to the reference value over
 *    `combatDenialReferencePower` points of power: `(-1.3 + 0.35) / 3` =
 *    -0.3167 per point. Derived rather than stated, so retuning either endpoint
 *    moves the line instead of leaving a stale slope behind it.
 *
 * A `null` power is an unknown host, not a zero-power one, and it reads the
 * reference power: an Equipment's clause and a static scoped to
 * `creaturesYouControl` land on a board this evaluator does not count, so the
 * only honest answer there is the creature the builder actually plays, which is
 * the number the curve is pinned through. That makes the unknown-host case
 * exactly the price that shipped.
 *
 * The magnitude is capped at `singleCreatureAnswerValue`, and the cap is this
 * file's own claim rather than a guard: `cantAttackOrBlock` is priced at both
 * halves of `auraCombatDenialShare`, which is that anchor exactly, on the
 * argument that a creature which can neither attack nor block "has been taken
 * off the board in every way this file measures". Losing one half cannot cost
 * more than losing both, so the line saturates where the whole answer sits,
 * at power 7.1. Nothing in the three balance pools prints a defender that
 * large; the generator can, which is why the cap is here rather than in a note.
 *
 * `cantAttackOrBlock` itself stays flat for the same reason it is capped: it is
 * already pinned to the whole anchor, so there is no room left for power to
 * move it.
 */
function combatDenialValue(power: number | null, weights: CardScoreWeights): number {
  const reference = weights.combatDenialReferencePower;
  const atReference = weights.keywordAbilityValue.defender.flat;
  const floor = -weights.keywordBase.vigilance;
  const perPower = (atReference - floor) / reference;
  return Math.max(-singleCreatureAnswerValue(weights), floor + perPower * (power ?? reference));
}

/**
 * What one clause of an Aura is worth **to the player who cast it**.
 *
 * That framing is the whole of this function. Every other modification in this
 * file is worth what it does to a permanent its own controller keeps, so value
 * and sign agree; an Aura chooses its host and half the printed ones choose an
 * opponent's, where the caster gains exactly what the host loses. So a `-2/-2`
 * clause is not worth -4 to the deck holding it, it is worth what taking 2/2
 * away from a blocker is worth, and `Math.abs` is what says so.
 *
 * The sign correction covers every clause that moves P/T, not `statBonus`
 * alone. `statBonusPer` is the same clause with a board count in front of it,
 * and its printed cards split the same way -- Armored Ascension helps its host,
 * Quag Sickness is a removal spell -- so scoring the second one at a negative
 * would have ranked a playable common below a blank card.
 *
 * The clamp is `equipModificationCeiling`'s, for its argument verbatim: the DSL
 * bounds a printed `statBonus` at +-99 as a missing-digit backstop, not as a
 * balance number, and a swing no body in this format can carry is not a better
 * card, it is one this scorer has no calibration for. Applying it after the
 * absolute value is what makes the two directions clamp at the same size.
 *
 * `cantBeBlocked` is priced as flying, which understates it - a flier is
 * blocked by fliers and reach, an unblockable creature by nothing - and
 * understating is the safe direction for an anchor that would otherwise be a
 * free-standing number. `grantLandwalk` is that same evasion behind a condition
 * on the defender's lands, and it goes through `grantedLandwalkValue` with the
 * bundled grant: what it used to say written out — flying's base times
 * `enabledWhileFactor` — is that function's own no-format arm, so the clause
 * reads the format's census when a caller states the set and keeps its number
 * when nobody does.
 */
function auraModificationValue(
  modification: AuraModification,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  if (isStaticAuraModification(modification)) {
    const value = staticModificationValue(modification, weights, context);
    if (modification.kind === 'grantKeyword') return value;
    return Math.min(equipModificationCeiling(weights), Math.abs(value));
  }
  switch (modification.kind) {
    case 'cantAttack':
    case 'cantAttackAuraControllerOrPlaneswalkers':
    case 'cantBlock':
    case 'cantActivateAbilities':
      return weights.auraCombatDenialShare * singleCreatureAnswerValue(weights);
    case 'addCreatureType':
      return 0;
    case 'hostSubtypeBonusOrNoCombat':
      return Math.min(
        equipModificationCeiling(weights),
        Math.abs(
          staticModificationValue(
            { kind: 'statBonus', power: modification.power, toughness: modification.toughness },
            weights,
            context,
          ),
        ),
      );
    case 'grantKeywordAbilities':
    case 'attacksEachCombatIfAble':
      return Math.abs(staticModificationValue(modification, weights, context));
    case 'cantBeBlocked':
    case 'cantBeBlockedExceptBySubtype':
    case 'cantBeBlockedByMoreThanOne':
    case 'cantBeBlockedWhileControlsSubtype':
    case 'protectionFromEachColorKeepingAuras':
    case 'mustBeBlockedByAll':
    case 'cantAttackOrBlockAlone':
      return weights.keywordBase.flying;
    case 'statBonusPerHostControllerGraveyard':
      return weights.keywordBase.flying;
    case 'becomesBasicLandType':
      return weights.keywordBase.flying;
    case 'becomesCreature':
    case 'setChosenBasicLandType':
    case 'setBasePt':
      return 0;
    case 'grantLandwalk':
      return grantedLandwalkValue(modification.landType, weights, context);
    case 'grantTriggeredAbility':
      // Aura value is measured from its caster's seat. A granted sacrifice
      // trigger is a liability for the host and therefore value for the Aura.
      // The context goes through with it: the same trigger printed on the
      // creature is priced against the deck and the format, and one granted by
      // an Aura is the same text arriving by another route.
      return Math.abs(abilityValue(modification.ability, weights, context));
    case 'grantActivatedAbility':
      return Math.abs(abilityValue(modification.ability, weights, context));
    case 'doesNotUntap':
      // Priced at the whole anchor rather than at `auraCombatDenialShare`'s
      // fraction of it, because it is strictly more than the two combat clauses
      // together: a creature held tapped cannot attack, cannot block and cannot
      // pay a tap cost either, and it is already tapped when the Aura lands
      // (`tapPermanent`'s one-shot rider is what this file prices as removal
      // under `heldTapFactor`, and this clause is that rider with no expiry).
      // Not `auraControlMultiple`'s two-creature swing, though: the body stays
      // on the board it was on and blocks nothing for you.
      return singleCreatureAnswerValue(weights);
    case 'blockOnlyCreaturesWithKeyword':
      return -weights.auraCombatDenialShare * singleCreatureAnswerValue(weights);
    case 'gainControl':
      return weights.auraControlMultiple * singleCreatureAnswerValue(weights);
    case 'addColorsAndCreatureType':
    case 'loseKeyword':
    case 'preventAllDamageByHost':
    case 'grantKeywordIfHostControllerAlone':
    case 'nontokenControlledCreaturesEnterAsCopyOfHost':
    case 'grantAnnihilator':
    case 'grantDefender':
      return 0;
    case 'everyBasicLandType':
      return 0.5;
    case 'definePt':
      return 0;
    case 'addSupertype':
      return 0;
    case 'setBaseCharacteristics':
      return singleCreatureAnswerValue(weights);
    case 'preventCombatDamage':
    case 'enchantedPlayerCreaturesStatBonus':
    case 'enchantedPlayerCreaturesAttackEachCombat':
      return singleCreatureAnswerValue(weights) * 0.5;
    case 'setCreatureCharacteristics':
      return singleCreatureAnswerValue(weights);
    case 'enchantedPlayerCreaturesLoseAbilitiesAndBasePt':
    case 'cantAttackOrBlockUnlessPay':
    case 'activatedAbilitiesCostMore':
    case 'preventAllCombatDamageToAndByHost':
    case 'becomesColorlessForest':
    case 'becomesDarksteelInsect':
      return singleCreatureAnswerValue(weights) * 0.8;
    case 'cantBeBlockedExceptByFlyingOrReach':
    case 'cantBlockCreaturesYouControl':
    case 'goaded':
    case 'hostEnchantmentConditional':
    case 'protectionFromChosenColorKeepingSelf':
    case 'statBonusPerHostColors':
    case 'statBonusPerAttachedToHost':
    case 'asLongAsHostIsCreature':
    case 'becomesBasicLandTypes':
    case 'enchantedCreaturesYouControlBonus':
    case 'hellbentStatBonus':
    case 'domainStatBonus':
    case 'redirectControllerDamageToHost':
    case 'loseAllAbilities':
    case 'assignCombatDamageByToughness':
    case 'assignCombatDamageAsThoughUnblocked':
    case 'conditionalUmbraOrPacifism':
    case 'protectionFromColors':
    case 'protectionFromCreatures':
    case 'conditionalHostBonusOrPenalty':
    case 'runemarkKeyword':
    case 'runePermanentGrant':
    case 'canBlockAnyNumber':
    case 'canBlockAdditional':
    case 'cantBeBlockedByFlying':
    case 'cantBeBlockedBySubtypes':
    case 'cantBeBlockedExceptByArtifactOrColor':
    case 'cantAttackUnlessPay':
    case 'preventAllDamageToHost':
    case 'redirectHostDamageToHostController':
    case 'allCreatureTypes':
    case 'becomesEnchantmentOnly':
    case 'setCreatureTypeOnly':
    case 'statBonusPerBoardCount':
    case 'grantOutlawManaAbility':
    case 'setColor':
    case 'cantBeTargetOfSpells':
    case 'asLongAsHostIsCreatureLoseFlying':
    case 'statBonusPerCreaturesAndAurasYouControl':
    case 'blocksEachCombatIfAble':
    case 'sacrificeWhenTargeted':
      return 0.5;
    default:
      return assertNever(modification, 'auraModificationValue');
  }
}

/**
 * An Aura's whole clause, summed over its modifications.
 *
 * Summed for the reason the equip arm sums: one host gets all of them at once,
 * so an Aura that shrinks a creature and stops it blocking is worth both to the
 * player who cast it.
 *
 * No host count multiplies it. An Equipment carries `equipHostCount` above 1
 * because CR 704.5m leaves it on the battlefield when its creature dies and the
 * deck picks it back up; an Aura goes to the graveyard with its host (CR
 * 704.5m again, from the other side), so its count is one by the rules rather
 * than by an assumption, and the difference between the two card kinds is
 * already carried by that weight being above 1 rather than by a second weight
 * here being below it.
 */
function auraValue(aura: Aura, weights: CardScoreWeights, context: DeckContext | undefined): number {
  return aura.modifications.reduce(
    (sum, modification) => sum + auraModificationValue(modification, weights, context),
    0,
  );
}

/**
 * How many times a deck can use one loyalty ability.
 *
 * A plus or a zero pays for itself, so the only bound on it is how long the
 * walker lives. A minus is bought out of loyalty the walker already has, and
 * what it has to spend here is its printed starting loyalty: this evaluator has
 * no turn model, so it does not get to assume the plus abilities were used
 * first to grow a budget the minus then spends. That assumption is what an
 * ultimate needs, and the consequence is stated rather than hidden - an
 * ultimate costing more than the walker starts with is priced at nothing. It is
 * the conservative direction, it is close to true in Limited, and a walker
 * whose ultimate is reachable off the printed loyalty is priced for it.
 */
function loyaltyAbilityUses(
  ability: LoyaltyAbility,
  startingLoyalty: number,
  weights: CardScoreWeights,
): number {
  if (isVariableLoyaltyCost(ability.loyaltyCost)) {
    const assumedPayment = Math.max(1, weights.computedAmountAssumption);
    return Math.min(weights.planeswalkerActivations, Math.floor(startingLoyalty / assumedPayment));
  }
  if (ability.loyaltyCost >= 0) return weights.planeswalkerActivations;
  return Math.min(weights.planeswalkerActivations, Math.floor(startingLoyalty / -ability.loyaltyCost));
}

/**
 * A planeswalker's printed abilities, priced as the one thing it does per turn.
 *
 * The correction is `Math.max` where every other card kind sums. CR 606.3 lets
 * a player activate one loyalty ability of a planeswalker per turn, so three
 * printed abilities are three things the walker does *instead of* each other,
 * and the sum prices a card for a turn it never has. Summed through
 * `activationUseCount` - a loyalty ability pays no mana, so nothing in the
 * activation arm subtracted anything from it - a four-mana walker came out
 * above every bomb in a 261-card set, which is how this was found.
 *
 * The best line rather than a blend, on `bestModeValue`'s argument for a modal
 * spell: the deck chooses knowing the board, so the ability it actually uses is
 * never worse than its best available one.
 */
function jaceArchitectProfileValue(
  profile: NonNullable<LoyaltyAbility['jaceArchitectProfile']>,
  weights: CardScoreWeights,
): number {
  switch (profile) {
    case 'attackDebuff':
      return 1.2;
    case 'piles':
      return weights.effectValue.drawCards.base + weights.effectValue.drawCards.perUnit * 1.5;
    case 'searchAndCast':
      return 6.0;
  }
}

function loyaltyAbilitiesValue(
  card: PlaneswalkerCard,
  weights: CardScoreWeights,
  context?: DeckContext | undefined,
): number {
  return card.abilities.reduce((best, ability) => {
    if (!isLoyaltyAbility(ability)) return best;
    const effects =
      ability.effects.reduce((sum, effect) => sum + effectValue(effect, weights, context), 0) +
      (ability.jaceArchitectProfile !== undefined
        ? jaceArchitectProfileValue(ability.jaceArchitectProfile, weights)
        : 0);
    return Math.max(best, loyaltyAbilityUses(ability, card.startingLoyalty, weights) * effects);
  }, 0);
}

/**
 * The discount an effect takes for naming a narrower space than its target kind
 * allows, whichever of the two fields narrows it (`TargetRestriction` and
 * `TargetFilter`, `packages/dsl/src/targets.ts`).
 *
 * One multiplier over the whole effect rather than over the magnitude alone,
 * because a narrowing is a condition on the cast and not on the size of what
 * happens: a destroy that finds no legal target does not destroy less, it does
 * nothing. So the row's `base` is discounted with its `perUnit` arm.
 *
 * Effects with no `target` field and targets narrowed by neither field both
 * return 1, which is every card in the four sets committed beside The Hidden
 * Kingdom. `restrictedTargetFactor` states how large the discount is and what
 * it was measured against.
 *
 * ## Once per target, not once per clause
 *
 * `filter` was read here from `mtg-xiis`, which measured the hole: "destroy
 * target attacking creature" priced at 3.000, exactly what "destroy target
 * creature" prices at, so a strictly weaker card was worth what the stronger
 * one is and no set tuned against this evaluator would ever print the
 * conditional version. `combat` is not the only member that was free - "exile
 * target planeswalker" is `targetPermanent` plus a `cardTypes` filter, and it
 * was priced as though it exiled any permanent at all.
 *
 * A target that carries both fields still takes the discount once. Stacking two
 * flat guesses multiplies the guessing rather than the evidence:
 * `restrictedTargetFactor` is one number for seven restriction kinds precisely
 * because how much space a bound removes is on the card rather than in this
 * file, and squaring it would price "exile target attacking or blocking
 * creature with power 3 or greater" at a quarter of unconditional exile, below
 * a vanilla two-drop, which nobody who has drafted the card would agree with.
 * The clause that fires first is the one this file can measure at all. What
 * this seam still cannot say is *which* narrowing is narrower; the day a set
 * prints enough of them to fit a table against, the table replaces the number
 * here rather than beside it.
 *
 * An empty filter object is not a narrowing. `validateCard` refuses one outright
 * ("a filter that states no constraint is 'no filter' written the long way"),
 * so a validated card cannot carry one, but `evaluateCard` takes a parsed card
 * and parsing is the weaker gate - so the empty case is read rather than
 * assumed away.
 *
 * ## The second member the flat weight prices wrong
 *
 * `colors` and `excludeColors` are the two `TargetFilter` fields
 * `colorFilterFactor` reads instead of the flat number, and `mtg-re3i`
 * measured why: Claimed by the Depths ("destroy target nonblack creature", the
 * printed Doom Blade) priced at 1.7 against Held in Stasis's 3.0 under the flat
 * 0.5, so the builder dropped the printed comparable for a strictly weaker card
 * in three of ten pair decks and one, WB, fell through the format's 40% floor
 * over 10,035 seeded games. `combat` and `maxPower` have no closed form - how
 * much of the board is attacking is a fact about the game state, not the card -
 * which is `restrictedTargetFactor`'s own argument for staying flat. A color
 * is not that: Magic prints five of them by construction, so "every color but
 * one" is four fifths of the pie whichever pool ships, the way `tolledSpellFactor`
 * reads a mana off the printed ladder rather than fitting one pool's numbers.
 * the flagship set's own creature census (208 creatures, 40 of them black)
 * lands at 19.2%, within two points of the 20% the five-color pie predicts.
 *
 * Only when a color field is the *sole* narrowing on the target: a restriction
 * or a second filter field is real evidence the flat weight still has nothing
 * better to read, and stacking a second factor on top would be the squaring
 * this file's own "once per target" rule refuses one paragraph up. No
 * committed card combines `excludeColors` with a second field, so that branch
 * has no card to be wrong about yet.
 *
 * ## What a supply of zero means here (`mtg-z751`)
 *
 * `counterSupply` can come back `0`, and `targetNarrowingFactor` passes it
 * through rather than floor it at `restrictedTargetFactor`. That is the rule
 * `deck-context.ts` states for every reading it produces — a zero is a
 * measurement, an absence is `null` — and it is worth reading beside
 * `conditionSupply`, which returns `null` where this function has no `null` to
 * return. The two agree: both answer a measured no with a hard zero, and both
 * leave the flat weight standing where the deck decides nothing. The
 * difference is only that this function never asks about the six restriction
 * kinds a deck does not decide, so its absence is expressed by the branch it
 * does not take rather than by a value it returns.
 */
function colorFilterFactor(filter: TargetFilter): number | undefined {
  if (filter.excludeColors !== undefined) {
    return (COLORS.length - filter.excludeColors.length) / COLORS.length;
  }
  if (filter.colors !== undefined) {
    return filter.colors.length / COLORS.length;
  }
  return undefined;
}

const SIDEBOARD_HATE_FACTOR = 0.35;

function isArtifactOrEnchantmentOnlyTarget(effect: Effect): boolean {
  if (effect.kind !== 'destroyPermanent' && effect.kind !== 'exileTarget') return false;
  if (effect.target.kind === 'targetArtifactOrEnchantment') return true;
  if (effect.target.kind === 'targetPermanent') {
    const types = effect.target.filter?.cardTypes;
    return (
      types !== undefined &&
      types.length > 0 &&
      types.every((type) => type === 'artifact' || type === 'enchantment')
    );
  }
  return false;
}

function isFlyingOnlyRemovalEffect(effect: Effect): boolean {
  return (
    hasTarget(effect) &&
    effect.target.kind === 'targetCreature' &&
    effect.target.restriction?.kind === 'withKeyword' &&
    effect.target.restriction.keyword === 'flying'
  );
}

function targetNarrowingFactor(
  effect: Effect,
  weights: CardScoreWeights,
  context?: DeckContext | undefined,
): number {
  if (!hasTarget(effect)) return 1;
  if (isArtifactOrEnchantmentOnlyTarget(effect)) return SIDEBOARD_HATE_FACTOR;
  const { restriction, filter } = effect.target;
  const filtered = filter !== undefined && !targetFilterIsEmpty(filter);
  if (restriction === undefined && !filtered) return 1;
  // The one restriction a deck answers for itself. Every other member names a
  // characteristic the deck does not put there — a power, a tapped state, a
  // printed keyword, and on a creature that is usually the opponent's — so the
  // flat weight stays the honest answer for them.
  if (context !== undefined && restriction?.kind === 'withCounter') {
    return counterSupply(context, restriction.counter);
  }
  // A color field narrowing the target alone has a closed-form answer the flat
  // weight does not: see `colorFilterFactor` above. "Alone" is derived from the
  // filter in hand rather than from a list of the other fields, because a list
  // of the other fields is a copy of `TargetFilter` that nothing keeps honest:
  // the day a seventh field lands, a card carrying it beside a color would take
  // the color's factor and the second narrowing would price at nothing.
  if (restriction === undefined && filter !== undefined) {
    const stated = Object.keys(filter).filter((field) => filter[field as keyof TargetFilter] !== undefined);
    if (stated.length === 1) {
      const factor = colorFilterFactor(filter);
      if (factor !== undefined) return factor;
    }
  }
  return weights.restrictedTargetFactor;
}

/**
 * The discount a spell takes for printing CR 118.8's toll clause, or 1.
 *
 * Read off `card.unless` and nothing else, which is all there is to read: the
 * clause is refused on anything that is not a spell, alongside `modes` and
 * `may`, and on a spell printing more than one effect (`@mtg/dsl`'s
 * `unless.ts`), so a card carrying one carries exactly one effect and the
 * factor has exactly one price to scale.
 *
 * The toll's own size is deliberately not read. `tolledSpellFactor` in
 * `config.ts` carries that argument, the store ladder it is derived from, and
 * why the seam that can weigh a price is the simulator rather than this one.
 */
function tolledSpellFactor(card: Card, weights: CardScoreWeights): number {
  return card.unless === undefined ? 1 : weights.tolledSpellFactor;
}

function effectValue(effect: Effect, weights: CardScoreWeights, context?: DeckContext | undefined): number {
  const value =
    (weights.effectValue[effect.kind].base +
      weights.effectValue[effect.kind].perUnit * effectMagnitude(effect, weights, context)) *
    targetNarrowingFactor(effect, weights, context);
  if (
    effect.kind === 'dealDamage' &&
    effect.target.kind === 'noTarget' &&
    effect.scope === undefined &&
    effect.players === undefined
  ) {
    return -Math.abs(value);
  }
  return value;
}

/**
 * What the clause a permanent replaces its own entry with is worth
 * (`mtg-pr8a`).
 *
 * Unread until this function existed, so a 2/2 for `{1}{G}` that arrived with
 * two `+1/+1` counters — a 4/4 for two mana — was the same number to
 * `buildDeck` as the 2/2, and so was the same 2/2 arriving tapped. The gap is
 * printed: the reduced M11 and M13 carry eleven nonland cards between them that
 * replace their own entry, and every one of them scored as if the clause were
 * flavor text.
 *
 * Read through `printedEntryReplacement` rather than off `card.entryReplacement`
 * so that widening the set of card kinds that may carry the clause stays an edit
 * to `Card` alone, which is the reason that function exists.
 *
 * Each arm is priced by arithmetic already in this file, and the two that are
 * priced at nothing say so here rather than by omission:
 *
 *  - `entersTapped` costs one turn of the denial `tapPermanent` prices, and is
 *    charged only on a permanent that had something to do with being untapped.
 *  - `entersWithCounters` is the body it actually has, at `statValue`.
 *  - `putCounterOnControlledPermanent` is the same counters on another body, so
 *    it is priced by the same per-counter arithmetic `EFFECT_PRICING.putCounters`
 *    uses, which is what keeps one rules text from having two prices.
 *  - `entersAsCharacteristicChoice` is `bestModeValue`'s idea on a body: you
 *    choose after seeing the board, so the price is the best mode's.
 *  - `entersAsCopyOfCreature` is the best body the deck can put on the
 *    battlefield, over the one the clone printed, and `copiedBodyValue` argues
 *    it (`mtg-8w1r`). It is the sixth site whose price moves with the deck
 *    around it, so it needs a `DeckContext`; handed none it is nothing, which
 *    is the same asymmetry the two typed sacrifice clauses take.
 *  - `choosePlayer` is priced at nothing and is a decision: in a two-player game
 *    the choice is the opponent, and the clause is a rider on other text that is
 *    priced where it is printed.
 */
function entryReplacementValue(
  card: Card,
  weights: CardScoreWeights,
  context: DeckContext | undefined,
): number {
  // A land scores zero whatever it prints, because which lands a deck plays is
  // `mana-base.ts`'s decision and a card score has no say in it. The sixteen
  // reference-set lands that enter tapped are that file's gap, filed as
  // `mtg-h6ut`, not this one's.
  if (isLand(card)) return 0;
  const replacement = printedEntryReplacement(card);
  if (replacement === undefined) return 0;
  const power = card.kind === 'creature' ? card.power : null;
  const toughness = card.kind === 'creature' ? card.toughness : null;
  switch (replacement.kind) {
    // `entersTappedDoesNotUntap` (Grimgrin) is priced as the arrival tap alone. The
    // standing hold on untapping is unmeasured and not charged here: the card pays
    // for it with its own sacrifice-untap, and a sweep should replace this estimate.
    case 'entersTappedDoesNotUntap':
    case 'entersTapped': {
      // Being tapped costs whatever being tapped is worth, which is the one tap
      // `EFFECT_PRICING.tapPermanent` charges for: no scope, because the clause
      // reaches this permanent only, and no `heldTapFactor`, because it untaps
      // on the next untap step like anything else.
      //
      // Charged only where there was something to lose. A creature loses a
      // block on the opponent's next turn — summoning sickness already took the
      // attack, so the tap takes the half it had left — and a permanent whose
      // ability costs `{T}` loses that activation. A vanilla artifact or a card
      // that never taps for anything is untouched by arriving tapped, and
      // charging it would be pricing a word rather than what the word does.
      const tap = EFFECT_PRICING.tapPermanent;
      return tapsForSomething(card) ? -(tap.base + tap.perUnit) : 0;
    }
    case 'entersWithCounters': {
      if (power === null || toughness === null) return 0;
      // `statValue` is linear in both stats, so what the counters are worth
      // does not depend on the body they land on and the printed body cancels.
      //
      // Not `EFFECT_PRICING.putCounters`'s shrink arm, and the difference is
      // whose creature it is. That row reads a `minusOneMinusOne` aimed at an
      // opponent, where taking toughness away is the whole point and is priced
      // as a positive; these counters land on this card, so a shrink is a
      // smaller body and `statValue` charging it as one is correct.
      const bonus = counterStatBonus(replacement.counter);
      const priced =
        typeof replacement.count === 'object' && replacement.count.kind === 'timesKicked'
          ? replacement.count.each
          : typeof replacement.count === 'object' &&
              (replacement.count.kind === 'lifeGainedThisTurn' ||
                replacement.count.kind === 'manaSpentToCast' ||
                replacement.count.kind === 'otherRedAndGreenCreaturesYouControl' ||
                replacement.count.kind === 'greatestControlledCreatures' ||
                replacement.count.kind === 'graveyardSubtypeCount' ||
                replacement.count.kind === 'delvedInstantOrSorceryCount' ||
                replacement.count.kind === 'nonbasicLandsOpponentsControl' ||
                replacement.count.kind === 'damageDealtToOpponentsThisTurn')
            ? 1
            : replacement.count;
      const count = assumed(priced, weights, context);
      return statValue(bonus.power * count, bonus.toughness * count, weights);
    }
    case 'putCounterOnControlledPermanent': {
      // The same counters on somebody else's body, so the same per-counter
      // arithmetic `EFFECT_PRICING.putCounters` charges, minus that row's base
      // and rate: those price a *spell* that places counters, and this clause is
      // not a spell. The stat half is dropped where the named permanent type has
      // no body to grow, which is `config.ts`'s own sentence about an artifact
      // or an enchantment having no body at all.
      const bonus = counterStatBonus(replacement.counter);
      const keywords = counterGrantedKeywords(replacement.counter);
      const stats =
        replacement.permanentType === 'creature' ? statValue(bonus.power, bonus.toughness, weights) : 0;
      const granted = keywords.reduce((total, keyword) => total + weights.keywordBase[keyword], 0);
      return replacement.count * (stats + granted);
    }
    case 'entersAsCharacteristicChoice': {
      // One mode is chosen as the permanent enters, after its controller has
      // seen the board, so it is worth the best of them for `bestModeValue`'s
      // reason. Each mode sets base power and toughness outright, so what the
      // clause is worth is the best mode's body over the printed one, plus the
      // keywords that mode adds priced where every other keyword is priced.
      const printed = statValue(power ?? 0, toughness ?? 0, weights);
      const best = Math.max(
        ...replacement.modes.map((mode) => {
          const body = statValue(mode.power, mode.toughness, weights);
          return (
            body +
            keywordValue(mode.addKeywords ?? [], mode.power, weights) +
            keywordAbilityValue(
              mode.addKeywordAbilities ?? [],
              mode.power,
              card.colors,
              body,
              weights,
              context,
            )
          );
        }),
      );
      return best - printed;
    }
    case 'entersAsCopyOfCreature':
      return copiedBodyValue(card, weights, context);
    case 'choosePlayer':
    case 'chooseColor':
    case 'chooseTwoColors':
    case 'chooseCardName':
    case 'chooseCreatureType':
    case 'revealOpponentHandChooseNonlandName':
    case 'chooseBasicLandType':
    case 'chooseCardType':
    case 'imprintExileGraveyardCreature':
    case 'discardLandOrPutIntoGraveyard':
    case 'createTibaltEmblem':
    case 'entersWithCountersEqualToGreatestOtherCreaturePower':
    case 'chooseParity':
    case 'chooseAColor':
    case 'exileAnyNumberFromGraveyard':
    case 'chooseAnotherCreatureYouControl':
    case 'removeAllCountersFromAllPermanentsAndEnterWithPlusOnePlusOne':
    case 'riot':
      return 0;
    case 'payLifeOrEntersTapped':
      return 0;
    // Only lands print these; lands return zero above.
    case 'entersTappedUnless':
    case 'entersTappedUnlessControlsLandSubtype':
    case 'entersTappedUnlessRevealFromHand':
    case 'entersTappedUnlessCondition':
    case 'entersTappedChooseColor':
    case 'chooseBasicLandTypeAndPayLifeOrEntersTapped':
    case 'entersTappedUnlessAndChooseBasicLandType':
    case 'chooseSubtypeFromList':
    case 'entersTappedAsCopyOfLand':
    case 'sacrificeTwoUntappedLandsOrGraveyard':
    case 'becomesDayIfNeither':
    case 'moltenSentryFlip':
    case 'eachPlayerChoosesWarOrPeace':
      return 0;
    default:
      return assertNever(replacement, 'entryReplacementValue');
  }
}

/**
 * What entering as a copy of a creature already on the battlefield is worth
 * (`mtg-8w1r`).
 *
 * The clause was priced at nothing, so both cards in the reduced M11 and M13
 * that print it scored as the 0/0 they are printed as: a card whose whole text
 * is that it arrives as the best thing anybody has in play was the worst card
 * in the pool.
 *
 * **The best, not the average**, and it is the mirror of the argument
 * `sacrificedValue` makes for taking the cheapest. The oracle text is "you may
 * have this creature enter as a copy of any creature on the battlefield", so
 * the player chooses, and a player choosing takes the best body on offer. The
 * `may` is read too: the delta floors at zero, because a clone whose deck holds
 * nothing better than its printed body simply enters as itself.
 *
 * **What is on offer is what the deck can supply.** `expectedBestDrawnBody`
 * ranks every body the deck puts on the battlefield, printed or minted, which
 * is the same walk `subtypeBodies` and the sacrifice costs already read. Priced
 * with `bodyValue`, unconverted, because this arm lands in the creature arm's
 * own currency next to `statSurplus` and `keywords`, and the printed body is
 * subtracted at the same `bodyValue` so that the three components the copy
 * replaces cancel and the mana the clone cost does not.
 *
 * **The best of what has been drawn, not of what is in the list.** A clone that
 * resolves onto an empty board is a 0/0 that dies, and one that resolves onto a
 * board holding the deck's fourth-best creature copies the fourth-best
 * creature. `expectedBestDrawnBody` takes the expectation over which of the
 * deck's creatures have been seen by the turn a median game ends, at the same
 * hypergeometric every other deck-conditioned price here uses, so a deck that
 * pads one giant with nine small creatures no longer prices the clone as the
 * giant (`mtg-v9zo`). It never pays more than the flat
 * maximum-times-`creatureSupply` it replaces, and collapses back to one
 * hypergeometric when every body on offer is worth the same, taken at the
 * number of sources that actually gain anything rather than at every creature
 * the deck holds.
 *
 * One bound this still does not model is the other half of `mtg-v9zo`: the
 * clause reads "any creature on the battlefield" and so reaches the opponent's
 * board, which nothing here counts and which points the other way. The clone's
 * own body is among the ones it ranks, because every field on a `DeckContext`
 * counts the card being priced; it never wins, since copying yourself is
 * copying the body the delta already subtracts.
 *
 * Handed no deck the answer is nothing rather than a flat weight, for
 * `activationUses`' reason: there is no measured constant for what an unknown
 * deck's best body is, and inventing one would move every context-free score in
 * the repository for a number nobody counted.
 */
function copiedBodyValue(card: Card, weights: CardScoreWeights, context: DeckContext | undefined): number {
  if (context === undefined || !isCreature(card)) return 0;
  const printed = bodyValue(
    card.power,
    card.toughness,
    card.colors,
    card.keywords,
    card.keywordAbilities ?? [],
    weights,
    context,
  );
  return expectedBestDrawnBody(context, (body) =>
    Math.max(
      0,
      bodyValue(
        body.power,
        body.toughness,
        body.colors,
        body.keywords,
        body.keywordAbilities,
        weights,
        context,
      ) - printed,
    ),
  );
}

/**
 * Whether arriving tapped takes anything away from this permanent.
 *
 * A creature always qualifies: a tapped creature cannot block, and blocking is
 * the half of a new creature's first turn that summoning sickness left it.
 * Anything else qualifies when it prints an ability that costs `{T}`, which is
 * the only other way this DSL lets a permanent spend being untapped.
 */
function tapsForSomething(card: Card): boolean {
  if (isCreature(card)) return true;
  return card.abilities.some((ability) => ability.kind === 'activated' && ability.cost.tapSelf === true);
}

function cardAbilitiesValue(card: Card, weights: CardScoreWeights, context: DeckContext | undefined): number {
  // What a self-scoped static lands on is this card, so a combat restriction
  // printed on a 0/6 and one printed on a 5/5 are not the same price
  // (`combatDenialValue`). Null for every other card kind rather than zero: a
  // Wall with no power is a body worth nothing in combat, an enchantment has no
  // body at all, and the second is an unknown host rather than a small one.
  const hostPower = card.kind === 'creature' ? card.power : null;
  const liability = -card.abilities.reduce((sum, ability) => {
    if (ability.kind !== 'triggered' || ability.condition !== 'beginningOfYourUpkeep') return sum;
    return sum + Math.min(0, abilityValue(ability, weights, context, hostPower));
  }, 0);

  return card.abilities.reduce((sum, ability) => {
    if (
      card.kind === 'creature' &&
      card.power === 0 &&
      card.toughness === 0 &&
      ability.kind === 'static' &&
      ability.scope === 'self' &&
      ability.modification.kind === 'definePt'
    ) {
      return sum;
    }
    if (ability.kind !== 'activated' || isAttachingAbility(ability)) {
      const value = abilityValue(ability, weights, context, hostPower);
      const factor =
        ability.kind === 'activated' && hasOffColorActivationCost(card, ability)
          ? OFF_COLOR_ACTIVATION_FACTOR
          : 1;
      return sum + value * factor;
    }
    const effects = ability.effects.reduce((effectSum, effect) => {
      if (effect.kind !== 'targetPlayerGainsControlOfSelfPermanent') {
        return effectSum + effectValue(effect, weights, context);
      }
      // Donation removes the source's expected controller liability here and
      // gives that liability to the opponent, so its board swing is twice the
      // downside. The ordinary activation path still prices whether the deck
      // can pay and what permanent the payment consumes.
      return effectSum + 2 * liability;
    }, 0);
    const factor = hasOffColorActivationCost(card, ability) ? OFF_COLOR_ACTIVATION_FACTOR : 1;
    return sum + activatedAbilityValue(ability, effects, weights, context) * factor;
  }, 0);
}

/** One mode's own effect list, priced the same way a fixed effect list is. */
function modeEffectsValue(
  effects: readonly Effect[],
  weights: CardScoreWeights,
  context?: DeckContext | undefined,
): number {
  return effects.reduce((sum, effect) => sum + effectValue(effect, weights, context), 0);
}

/**
 * A modal spell resolves exactly one of its modes (CR 700.2), never all of
 * them, so pricing it by the sum of every mode would price a card for effects
 * it can never stack in one cast. The caster chooses, and chooses knowing the
 * board, so the mode actually picked is never worse than the deck's best
 * available line — the best-mode value is the same upper bound the format's
 * top-end reachability discount elsewhere prices *down from*, not a guess at
 * which mode a game happens to need.
 */
function bestModeValue(modes: Modes, weights: CardScoreWeights, context?: DeckContext | undefined): number {
  return Math.max(...modes.map((mode) => modeEffectsValue(mode.effects, weights, context)));
}

/** True when an effect can be pointed at an opposing creature. */
function hitsCreatures(effect: Effect): boolean {
  if (!hasTarget(effect)) return false;
  return effect.target.kind === 'anyTarget' || effect.target.kind === 'targetCreature';
}

/**
 * True when an effect reaches a group of creatures rather than naming one.
 *
 * The sweeper's half of `hitsCreatures`, and it is a separate question for the
 * reason the scoped exile row below records: a sweeper names a *player* and no
 * creature at all (CR 115.1), so every test written against the target kind
 * reads it as touching nothing. Whether the player named is the opponent is not
 * asked, because the caster picks — `targetPlayer` on a one-sided wrath is a
 * removal spell aimed wherever the board rewards.
 */
function sweepsCreatures(effect: Effect): boolean {
  return 'scope' in effect && effect.scope === 'creaturesThatPlayerControls';
}

function isRemovalEffect(effect: Effect, weights: CardScoreWeights, sourcePower: number): boolean {
  // A fight answers a creature when the body it is printed on can kill one, and
  // that is the same question the damage arm below asks about a burn spell's
  // number: it clears `removalDamageFloor` or it does not. The vocabulary aims
  // it for us — `targetCreatureYouDontControl` is the only target a fight can
  // take — so there is no `hitsCreatures` call here, which is the one arm in
  // this function that does not need one.
  //
  // `sourcePower` is the printed power rather than a derived one, for the
  // reason every number in this evaluator is printed: this runs over a card in
  // a pool, and there is no board to derive anything from.
  if (effect.kind === 'fight') return sourcePower >= weights.removalDamageFloor;
  if (effect.kind === 'destroyPermanent') return sweepsCreatures(effect) || hitsCreatures(effect);
  // Exile is removal, and this row was missing rather than decided against: the
  // evaluator already prices `exileTarget` at `destroyPermanent`'s number
  // (`DEFAULT_EFFECT_VALUE` above), so a set whose white removal is written as
  // exile read back as a set with no white answers at all. Unscoped, it answers
  // the creature it names; scoped over a player's creatures, it answers the
  // group and names no creature, which is why that arm is asked separately.
  if (effect.kind === 'exileTarget') {
    return sweepsCreatures(effect) || hitsCreatures(effect);
  }
  // A held tap is an answer; an unheld one is not. `doesNotUntap` is the whole
  // difference between Claustrophobia and buying one attack, and the evaluator
  // already knew that about the *price* — `EFFECT_PRICING.tapPermanent`
  // multiplies the reach by `heldTapFactor`. What it did not know is that a
  // held tap is removal, which is a different question with a different
  // consumer: price feeds a pick order, this feeds `removalCount` and every
  // "does this deck hold answers" test built on it. So the eight blue cards
  // whose whole job is locking a creature down read as answering nothing, and
  // the color they belong to read as a color with no removal.
  //
  // Measured over the 400 seeds of `mtg-4wpx`, on an unchanged card pool: blue
  // reached 34 of 400 built decks with this arm absent and 67 with it present.
  // That gap is the whole residual after the three Auras landed, which is what
  // makes this the binding constraint rather than the pool.
  //
  // Gated on aim for the reason every arm above is: a held tap on a land is a
  // real effect and is not creature removal.
  if (effect.kind === 'tapPermanent') {
    return effect.doesNotUntap === true && (sweepsCreatures(effect) || hitsCreatures(effect));
  }
  if (effect.kind === 'dealDamage')
    return (
      (sweepsCreatures(effect) || hitsCreatures(effect)) &&
      amountOrAssume(effect.amount, weights.computedAmountAssumption) >= weights.removalDamageFloor
    );
  // A shrink is removal on the same terms the damage arm is removal:
  // conditional on toughness, so it counts once the toughness it takes away
  // reaches the same floor a burn spell has to reach (CR 704.5g state-based
  // death at toughness <= 0). This arm used to require `scope ===
  // 'creaturesThatPlayerControls'`, which read an unscoped shrink as answering
  // nothing on its own — but a single "target creature gets -4/-4" answers the
  // one creature it targets exactly as a single-target `destroyPermanent`
  // does, and reading it as a non-answer is what left ten flagship set black
  // cards scored as penalties and the whole color reading as unplayable.
  // `hitsCreatures`/`sweepsCreatures` are the same pair of questions the
  // `dealDamage` arm above asks for the same reason.
  if (effect.kind === 'putCounters') {
    const shrink = -counterStatBonus(effect.counter).toughness;
    return (
      (sweepsCreatures(effect) || hitsCreatures(effect)) &&
      shrink > 0 &&
      amountOrAssume(effect.count, weights.computedAmountAssumption) * shrink >= weights.removalDamageFloor
    );
  }
  // A negative `pumpUntilEndOfTurn` is the temporary half of the same shape:
  // it shrinks rather than destroys, and it is removal exactly when the
  // toughness it takes away clears the floor a burn spell has to clear. It had
  // no arm at all before this fix, so "target creature gets -2/-2" was priced
  // as a buff effect that happened to subtract, never counted as an answer.
  if (effect.kind === 'pumpUntilEndOfTurn') {
    const shrink = -amountOrAssume(effect.toughness, weights.computedAmountAssumption);
    return (sweepsCreatures(effect) || hitsCreatures(effect)) && shrink >= weights.removalDamageFloor;
  }
  // A tuck is removal for `exileTarget`'s reason stated one more time: the
  // permanent leaves the battlefield, `EFFECT_PRICING.putOnLibrary` already
  // prices it at `destroyPermanent`'s number, and a row priced as an answer
  // that this function reads as a non-answer is exactly the split that made a
  // set's exile-based removal read as no removal at all. Gated on aim like
  // every arm above: a tuck aimed at an artifact is a real effect and is not
  // creature removal. No `sweepsCreatures`: the effect carries no scope.
  if (effect.kind === 'putOnLibrary') return hitsCreatures(effect);
  return false;
}

/**
 * An Aura that answers a creature rather than arming one.
 *
 * Four shapes, and all of them are already this file's rules read onto a
 * clause that carries no effect. A clause that takes control of the creature
 * has answered it and then some, which is the claim `auraControlMultiple`
 * prices. A creature that can neither attack nor block is answered, which is
 * the same claim `auraCombatDenialShare` prices; one half alone is not, because
 * a creature that cannot attack still trades with an attacker and one that
 * cannot block still kills you. And a clause that takes toughness away is
 * removal once it takes away as much as a burn spell has to deal, which is
 * `removalDamageFloor` doing here exactly what it does for the gloom sweeper
 * above.
 *
 * It matters beyond the premium: the builder counts removal when it decides
 * whether a deck has answers, so a Limited deck holding four Pacifisms and
 * reading itself as having none is the failure this arm exists to stop.
 */
function isRemovalAura(aura: Aura, weights: CardScoreWeights): boolean {
  const carries = (kind: AuraModification['kind']): boolean =>
    aura.modifications.some((modification) => modification.kind === kind);
  // Taking the creature is the completest answer this vocabulary has: it does
  // not need a second clause beside it the way the combat halves do, because
  // the creature is gone from the board it was threatening in every sense the
  // builder measures. It reads as removal on its own for that reason.
  if (carries('gainControl')) return true;
  // Holding the creature tapped is the other clause that needs no second half:
  // it takes both combat halves and every tap cost at once, which is why
  // Claustrophobia is a removal spell in a Limited deck and half a Pacifism is
  // not.
  if (carries('doesNotUntap')) return true;
  if (carries('cantAttack') && carries('cantBlock')) return true;
  return aura.modifications.some((modification) => {
    if (modification.kind === 'statBonus') return -modification.toughness >= weights.removalDamageFloor;
    // A rate over the board is the same clause with a count in front of it, and
    // the count is the one this file already names for a quantity it cannot
    // compute. Quag Sickness is the printed card: read without the count it is
    // -1/-1, which clears no floor, and the deck holding four of them counted
    // zero answers.
    if (modification.kind === 'statBonusPer') {
      return -modification.toughness * weights.computedAmountAssumption >= weights.removalDamageFloor;
    }
    return false;
  });
}

/**
 * Removal test: unconditional destruction, or damage at or above the configured
 * floor, aimed somewhere a creature can be.
 *
 * Activated and triggered abilities both count; a static does not, because it
 * modifies its scope rather than answering a creature. An activation aims —
 * "{2}, {T}: Destroy target creature" is removal by every measure the
 * deck-builder uses, and a builder that scored it as a vanilla artifact would
 * leave a Limited deck with none.
 *
 * The trigger half arrived with `mtg-bc2.132.6`. Until it landed a trigger
 * could not choose a target at all, so `destroyPermanent` inside one had
 * nowhere to point and the test was about aiming rather than about the word.
 * Now "when this enters the battlefield, destroy target creature" is a card the
 * kernel runs, and it is the removal spell of Limited: counting it as a vanilla
 * body would build a deck that thinks it has no answers while holding four.
 * The trigger is unconditional in the only sense this test cares about — a
 * board where it fires is a board where it aims — so the timing difference
 * against an activation belongs in the weights, not here.
 */
export function isRemovalCard(card: Card, weights: CardScoreWeights): boolean {
  return removalPremiumFor(card, weights) > 0;
}

/**
 * The premium this card earns for answering a creature, discounted by what it
 * costs to reach the answer.
 *
 * Split out from `isRemovalCard` rather than folded into it because the two
 * questions have different right answers. A deck asks "do I hold an answer",
 * which is a boolean and which a tap ability satisfies; a pick order asks "how
 * much is this answer worth against the body I would take instead", which a tap
 * ability satisfies by half. `isRemovalCard` is defined in terms of this
 * function so the two can never disagree about what counts.
 *
 * The order of the arms is the order of how cheaply the answer is reached, and
 * the first match wins: a card whose spell effects answer a creature is not
 * demoted because it also carries an activated ability that does.
 */
export function removalPremiumFor(card: Card, weights: CardScoreWeights): number {
  // What a fight on this card would fight with; zero for every other card kind,
  // which is the right answer rather than a stand-in — a fight can only be
  // printed on a creature's own enters trigger.
  const sourcePower = card.kind === 'creature' ? card.power : 0;
  const spellRemoval = card.effects.filter((effect) => isRemovalEffect(effect, weights, sourcePower));
  if (spellRemoval.length > 0) {
    return spellRemoval.every(isFlyingOnlyRemovalEffect)
      ? weights.removalPremium * SIDEBOARD_HATE_FACTOR
      : weights.removalPremium;
  }
  if (isAuraCard(card) && isRemovalAura(card.aura, weights)) return weights.removalPremium;
  // A modal spell is removal if *any* mode is: the caster picks it precisely
  // when a board has a creature worth answering, the same reason a
  // conditional trigger below counts on the strength of its aim rather than
  // its certainty.
  if (
    (card.modes ?? []).some((mode) =>
      mode.effects.some((effect) => isRemovalEffect(effect, weights, sourcePower)),
    )
  ) {
    return weights.removalPremium;
  }
  const answering = card.abilities.filter(
    (ability) =>
      hasAbilityEffects(ability) &&
      !(ability.kind === 'activated' && hasOffColorActivationCost(card, ability)) &&
      ability.effects.some((effect) => isRemovalEffect(effect, weights, sourcePower)),
  );
  if (answering.length === 0) return 0;
  // A trigger answers on the turn the card is cast and pays nothing beyond the
  // card; an activation waits a turn, taps, and pays mana every time. So a card
  // that reaches removal both ways is priced at the cheaper reach.
  const triggered = answering.some((ability) => ability.kind !== 'activated');
  return triggered ? weights.removalPremium : weights.removalPremium * weights.removalPremiumActivatedScale;
}

/**
 * Format assumptions `DEFAULT_TOP_END_REACHABILITY` is derived from. Restated
 * here rather than imported: `config.ts` already imports `DEFAULT_EFFECT_VALUE`
 * from this file, so an import the other way would be a cycle. `evaluate.test.ts`
 * pins this table against a value computed from
 * `DEFAULT_DECK_BUILD_CONFIG.deckSize`/`landCount` and
 * `DEFAULT_MANA_BASE_CONFIG.openingHandSize`/`onThePlay` so a drift between
 * the two is a test failure rather than a silent disagreement.
 */
const TOP_END_DECK_SIZE = 40;
const TOP_END_LAND_COUNT = 17;
const TOP_END_OPENING_HAND = 7;
const TOP_END_ROUNDS_MEASURED = 7;

/**
 * How many mana values past `formatMedianRounds` `DEFAULT_TOP_END_REACHABILITY`
 * covers before its last entry is reused for anything further out. Eight is
 * already generous: at this land count the ninth entry and beyond round to
 * zero, so nothing is lost by clamping there.
 */
const TOP_END_OVERRUN_ENTRIES = 8;

/**
 * Default for `CardScoreWeights.topEndReachability`: the probability of
 * having drawn at least `formatMedianRounds + overrun` lands by the turn a
 * median game ends, on the play, indexed by `overrun - 1`.
 *
 * CR 305.2a limits a player to one land drop a turn absent another effect, so
 * a card whose mana value exceeds the number of turns a typical game lasts is
 * not expensive the way a five-drop is expensive — most games never reach the
 * turn it would be cast on. `evaluateCard`'s other mana-value terms
 * (`creatureStatBaselinePerMana`, `spellManaPenaltyPerMana`) are linear and
 * uncapped, which is the right shape for every mana value the curve actually
 * targets (`DEFAULT_TARGET_CURVE` tops out at MV 6+, inside
 * `formatMedianRounds`) and the wrong one past it: a flat penalty per point of
 * cost never asks how much of the game that cost demands. This table is that
 * question, asked only where the linear terms stop answering it.
 *
 * Reuses `hypergeometricAtLeast`, the same draw-probability machinery
 * `mana-base.ts`'s `castability` already prices colored sources with, over
 * this format's own numbers (40-card deck, 17 lands, 7-card opening hand, on
 * the play). It answers "how many lands has a player seen by the last turn a
 * median game reaches," not "how many they could have played" — the one-land-
 * a-turn cap makes the true number lower still — so this is a deliberately
 * generous upper bound on reachability, not a precise one.
 */
export const DEFAULT_TOP_END_REACHABILITY: readonly number[] = (() => {
  const draws = TOP_END_OPENING_HAND + Math.max(0, TOP_END_ROUNDS_MEASURED - 1); // on the play
  const table: number[] = [];
  for (let overrun = 1; overrun <= TOP_END_OVERRUN_ENTRIES; overrun++) {
    const landsNeeded = TOP_END_ROUNDS_MEASURED + overrun;
    table.push(hypergeometricAtLeast(landsNeeded, TOP_END_LAND_COUNT, draws, TOP_END_DECK_SIZE));
  }
  return table;
})();

/**
 * Reachability multiplier for a card's mana value: 1 at or below
 * `formatMedianRounds`, `topEndReachability` beyond it.
 */
function topEndReachability(cardMV: number, weights: CardScoreWeights): number {
  const overrun = cardMV - weights.formatMedianRounds;
  if (overrun <= 0) return 1;
  const index = Math.min(overrun - 1, weights.topEndReachability.length - 1);
  return weights.topEndReachability[index] ?? 1;
}

/**
 * How many creatures worth spending an answer on an opponent is expected to
 * present, by the turn a median game ends.
 *
 * The same kind of assumption `staticScopeReach` names in `config.ts` — board
 * width is not on the card — made once more for the other side of the board,
 * and derived rather than picked: an opposing 40-card Limited deck sees the
 * same `TOP_END_OPENING_HAND + TOP_END_ROUNDS_MEASURED - 1` cards this file
 * already counts, and the ten decks the balance gate builds hold 12 to 18
 * creatures each, so a fifteen-creature deck presents about five over that
 * span. It is an upper bound in the same direction `DEFAULT_TOP_END_REACHABILITY`
 * is: every creature presented is counted as worth an answer, and in a real
 * game several are not.
 */
const REMOVAL_TARGETS_PRESENTED = Math.round(
  (TOP_END_OPENING_HAND + TOP_END_ROUNDS_MEASURED - 1) * (15 / TOP_END_DECK_SIZE),
);

/** Answers past this many in one deck are all priced at the last entry. */
const REMOVAL_SATURATION_ENTRIES = 12;

/**
 * Default for `CardScoreWeights.removalSaturation`: what the nth answer in a
 * deck is worth as a fraction of what the first is, indexed by `n - 1`.
 *
 * The premium `removalPremiumFor` pays is flat, so a deck holding ten answers
 * scores ten premiums, and real Limited evaluation is not that shape: an answer
 * is only paid off by a creature worth answering, and a deck cannot answer more
 * creatures than the opponent presents. That is the whole model here — the nth
 * answer earns the premium in the games where it is *both* drawn and needed —
 * and it is built out of the instrument this file already prices lands with.
 * `expected(k)` is the number of answers a deck holding `k` of them expects to
 * spend, `E[min(drawn, presented)]`, summed over the tail probabilities of the
 * same hypergeometric `topEndReachability` uses; the nth entry is the marginal
 * that the nth copy adds, normalized so the first answer is worth exactly
 * `removalPremium` and this table changes nothing about what that weight means.
 *
 * The table is deliberately shallow. Both halves of the cap bind late: at
 * thirteen cards seen, a deck with six answers rarely draws more than two, so
 * the discount only becomes visible around the eighth answer. That is a finding
 * rather than a disappointment — measured on the three balance subjects, the
 * decks that hold enough answers for it to bite are the flagship's, which build
 * at nine to eleven each.
 *
 * What it does not model is the second reason a Limited deck stops wanting
 * answers: at some count it no longer holds a clock. That is a composition
 * question, `targetCurve` and the creature floor own it, and pricing it here
 * too would count it twice.
 */
export const DEFAULT_REMOVAL_SATURATION: readonly number[] = (() => {
  const draws = TOP_END_OPENING_HAND + Math.max(0, TOP_END_ROUNDS_MEASURED - 1); // on the play
  const expected = (answers: number): number => {
    let sum = 0;
    for (let spent = 1; spent <= REMOVAL_TARGETS_PRESENTED; spent += 1) {
      sum += hypergeometricAtLeast(spent, answers, draws, TOP_END_DECK_SIZE);
    }
    return sum;
  };
  const first = expected(1);
  const table: number[] = [];
  let previous = 0;
  for (let answers = 1; answers <= REMOVAL_SATURATION_ENTRIES; answers += 1) {
    const total = expected(answers);
    // Clamped against 1 and against the entry before it. The marginals are
    // provably non-increasing and the early ones sit on 1, so what this removes
    // is floating-point noise a few ulps wide, not a feature of the model: left
    // in, it lets an entry price an answer above the flat premium or above the
    // answer before it.
    const marginal = Math.min(1, (total - previous) / first);
    table.push(Math.min(marginal, table[table.length - 1] ?? 1));
    previous = total;
  }
  return table;
})();

/**
 * The saturation discount the `answers`-th answer in a deck earns: 1 for the
 * first, the last entry for anything past the table.
 *
 * Zero is not an input — a card that is not an answer never reaches this — and
 * a context always counts the card being priced, so the ordinal a candidate
 * gets is the deck's answer count with it in.
 */
function removalSaturation(answers: number, weights: CardScoreWeights): number {
  if (answers <= 1) return 1;
  const index = Math.min(answers - 1, weights.removalSaturation.length - 1);
  return weights.removalSaturation[index] ?? 1;
}

/**
 * The reachability discount `evaluateCard` applies to a card of this mana
 * value, exported so a caller pricing a card's effect on *other* cards in a
 * deck can discount it the same way this file discounts the card's own score.
 */
export function reachabilityOf(card: Card, weights: CardScoreWeights): number {
  return topEndReachability(cardManaValue(card), weights);
}

function pushIfNonZero(components: ScoreComponent[], name: string, value: number): void {
  if (value !== 0) components.push({ name, value });
}

/**
 * Scores one card. Lands score 0: the mana base is built separately.
 *
 * `context` is the deck this card is being scored *for*, and omitting it is the
 * shipped behavior verbatim: every price below is then a pure function of
 * (card, weights), which is what the color-pair ranking needs, because no deck
 * exists at the moment the colors are chosen. Passing one answers the three
 * board questions this file otherwise settles with a flat weight — a static's
 * subtype narrowing, its `enabledWhile` clause, and a `withCounter` target
 * restriction — from the deck's own contents. The function stays pure: it is
 * now a pure function of three arguments rather than of two.
 *
 * The last step discounts a card whose mana value exceeds
 * `weights.formatMedianRounds` by `topEndReachability`: everything above is
 * priced as printed, on the argument that a card the format's typical game
 * can actually reach should be judged by what it does, not by a guess about
 * how often it does it.
 */
/**
 * What a permanent's printed cost reduction is worth (CR 118.9).
 *
 * The clause saves `amount` generic mana on each qualifying spell cast while
 * the permanent is on the battlefield, so the price is what a mana of cost is
 * worth (`spellManaPenaltyPerMana`, the row that charges a spell for its own
 * cost, read here in the other direction) times how many qualifying spells get
 * cast. `triggerFireCount.youCastSpell` is that count and is measured against
 * exactly this denominator — casts over the life of a permanent that resolved.
 * A narrowed `cardType` keeps the share of them `costReductionCastShare`
 * measured; `null` reaches all of them.
 *
 * Nothing here is new: three rows `config.ts` already argues, multiplied.
 */
function costReductionValue(card: Card, weights: CardScoreWeights): number {
  const reduction = card.costReduction;
  if (reduction === null) return 0;
  const share =
    'sharesCardTypeWithLinkedExile' in reduction
      ? 0.5
      : 'cardTypes' in reduction
        ? Math.min(
            1,
            reduction.cardTypes.reduce((total, kind) => total + weights.costReductionCastShare[kind], 0),
          )
        : reduction.cardType === null
          ? 1
          : weights.costReductionCastShare[reduction.cardType];
  return weights.spellManaPenaltyPerMana * reduction.amount * weights.triggerFireCount.youCastSpell * share;
}

/**
 * What CR 601.2c's "you may" hands back when the answer is no.
 *
 * The clause asks a named player one yes/no as the spell resolves, before any
 * of its effects apply (`may.ts`), so what the card prints is an option rather
 * than a price: saying yes is worth the printed list, saying no is worth zero,
 * and whoever holds the option takes the branch better for them. `you` declines
 * a list that is a net loss; `opponent` declines one that is a net gain, which
 * is every beneficial card in the vocabulary.
 *
 * There is no weight here and nothing to tune. Zero is what happens when none
 * of the effects apply, and which answer comes back is a rule.
 *
 * `yes` is the effects *and* the removal premium, because the question is one
 * answer over the whole printed list: a Murder your opponent may decline
 * answers nothing, and the premium is priced for answering. The mana penalty
 * is deliberately outside it — casting is what was paid either way, and a
 * declined spell is a card and two mana gone.
 */
function mayDeclined(card: Card, yes: number): number {
  if (card.may === undefined) return 0;
  const taken = card.may === 'you' ? Math.max(0, yes) : Math.min(0, yes);
  return taken - yes;
}

/**
 * The body a survival-shaped keyword ability takes its share of on a permanent
 * that has neither stats nor loyalty.
 *
 * `indestructible`, `hexproof` and `shroud` are each priced as a share of what
 * an opponent has to spend to answer the permanent. A creature's is its
 * printed body and a walker's is its loyalty, both quantities the board hands
 * the evaluator outright. An artifact's and an enchantment's is its text,
 * because the text is the whole of what destroying it takes away, and until
 * this function existed the share was a share of nothing and all three words
 * priced at zero on both kinds.
 *
 * Every component but the mana penalty. That one is what was paid rather than
 * what is standing there: removal refunds no mana, so charging the keyword
 * against the cost would say an indestructible six-drop keeps less alive than
 * an indestructible two-drop printing the same text. `vanillaArtifactBaseline`
 * stays in, and it is the same claim in the other direction — an artifact that
 * does nothing has nothing worth being indestructible about.
 *
 * Clamped at zero, because a permanent whose text is a net liability is one
 * the opponent is happy to leave alone; a negative share would pay its
 * controller for printing the word.
 */
function permanentTextBody(components: readonly ScoreComponent[]): number {
  const text = components.reduce(
    (sum, component) => (component.name === 'manaPenalty' ? sum : sum + component.value),
    0,
  );
  return Math.max(0, text);
}

function nonbasicLandFixingValue(card: Extract<Card, { readonly kind: 'land' }>): number {
  if (isBasicLand(card)) return 0;
  const colored = new Set<Color>(card.producesMana.filter((c): c is Color => c !== 'C'));
  let anyColor = false;
  for (const ability of card.abilities) {
    if (ability.kind !== 'activated') continue;
    for (const effect of ability.effects) {
      if (effect.kind === 'addMana') {
        if (Array.isArray(effect.produces)) {
          for (const color of effect.produces) {
            if (color !== 'C') colored.add(color);
          }
        } else {
          anyColor = true;
        }
      } else if (effect.kind === 'activatedManaExtended') {
        anyColor = true;
      }
    }
  }
  const colorCount = anyColor ? COLORS.length : colored.size;
  let value =
    colorCount >= 5 ? 2.4 : colorCount >= 3 ? 2.0 : colorCount === 2 ? 1.4 : colorCount === 1 ? 0.3 : 0;
  if (card.entryReplacement?.kind === 'entersTapped' && value > 0) value = Math.max(0, value - 0.35);
  return value;
}

function nonManaAbilities(
  card: Extract<Card, { readonly kind: 'land' }>,
): Extract<Card, { readonly kind: 'land' }> {
  const filtered = card.abilities.filter(
    (ability) => !(ability.kind === 'activated' && ability.effects.every((e) => e.kind === 'addMana')),
  );
  return filtered.length === card.abilities.length ? card : { ...card, abilities: filtered };
}

export function evaluateCard(
  card: Card,
  weights: CardScoreWeights,
  context?: DeckContext | undefined,
  options?: EvaluateCardOptions | undefined,
): CardEvaluation {
  const manaValue = cardManaValue(card);
  const components: ScoreComponent[] = [];
  // Flat per card, then discounted by where this answer falls in the deck's
  // order of answers: the tenth is worth less than the first, and only a
  // context knows which one this is. With no context the discount is 1, which
  // is the shipped price, and is what the color-pair ranking still sorts on.
  const removalPremium =
    removalPremiumFor(card, weights) *
    (context === undefined ? 1 : removalSaturation(context.removalSources, weights));
  // Set below, once the printed list has a value for the `may` clause to be an
  // option over. Zero covers both a card with no clause and one whose chooser
  // said yes, which are the same thing to every reader of the number.
  let declined = 0;

  switch (card.kind) {
    case 'creature': {
      // A printed 0/0 with a characteristic-defining `definePt` static ability
      // (e.g. Crusader of Odric) has its P/T defined by that ability rather than
      // being a literal 0/0; use the assumed P/T so `statSurplus` and power-
      // scaled keywords do not charge a bogus 0/0 penalty.
      const definePt =
        card.power === 0 && card.toughness === 0
          ? card.abilities.find(
              (ability) =>
                ability.kind === 'static' &&
                ability.scope === 'self' &&
                ability.modification.kind === 'definePt',
            )
          : undefined;
      const effectivePower =
        definePt !== undefined && definePt.kind === 'static' && definePt.modification.kind === 'definePt'
          ? weights.computedAmountAssumption + definePt.modification.powerOffset
          : card.power;
      const effectiveToughness =
        definePt !== undefined && definePt.kind === 'static' && definePt.modification.kind === 'definePt'
          ? weights.computedAmountAssumption + definePt.modification.toughnessOffset
          : card.toughness;
      const stats = statValue(effectivePower, effectiveToughness, weights);
      const baseline = weights.creatureStatBaselinePerMana * manaValue;
      pushIfNonZero(components, 'statSurplus', stats - baseline);
      pushIfNonZero(components, 'keywords', keywordValue(card.keywords, effectivePower, weights));
      // The body the survival-shaped abilities keep alive is `stats`, not
      // `stats - baseline`: what an opponent has to get through is the printed
      // 5/5, and how fair a 5/5 was for its mana is a different question that
      // `statSurplus` one line up already answers.
      pushIfNonZero(
        components,
        'keywordAbilities',
        keywordAbilityValue(
          card.keywordAbilities ?? [],
          effectivePower,
          card.colors,
          stats,
          weights,
          context,
        ),
      );
      pushIfNonZero(components, 'creaturePremium', weights.creaturePremium);
      break;
    }
    case 'instant': {
      pushIfNonZero(components, 'manaPenalty', -weights.spellManaPenaltyPerMana * manaValue);
      // The one thing an instant has that the same text printed as a sorcery
      // does not: the choice of when. `config.ts` derives what that is worth
      // and says why it is flat rather than a function of the cost.
      pushIfNonZero(components, 'instantSpeed', weights.instantSpeedPremium);
      break;
    }
    case 'sorcery': {
      pushIfNonZero(components, 'manaPenalty', -weights.spellManaPenaltyPerMana * manaValue);
      break;
    }
    case 'enchantment': {
      pushIfNonZero(components, 'manaPenalty', -weights.spellManaPenaltyPerMana * manaValue);
      // The one card kind whose text can live outside `effects` and
      // `abilities`, which is why it needs a line of its own here rather than
      // falling through with the sorceries: an Aura's whole clause is
      // `card.aura`, and the two components below read neither.
      if (isAuraCard(card)) pushIfNonZero(components, 'aura', auraValue(card.aura, weights, context));
      break;
    }
    case 'artifact': {
      pushIfNonZero(components, 'vanillaArtifactBaseline', weights.vanillaArtifactBaseline);
      pushIfNonZero(components, 'manaPenalty', -weights.spellManaPenaltyPerMana * manaValue);
      break;
    }
    case 'planeswalker': {
      pushIfNonZero(components, 'manaPenalty', -weights.spellManaPenaltyPerMana * manaValue);
      // Loyalty priced as toughness, because that is what it is: the opponent
      // takes a walker off the board by attacking through it (CR 306.7), so
      // what it costs them is the same quantity a creature's toughness costs
      // them, at the same weight. It is not a second body - a walker blocks
      // nothing and deals no combat damage - so only the toughness half of
      // `statValue` is read, and the power half is absent rather than zero.
      const loyalty = weights.creatureToughnessWeight * card.startingLoyalty;
      pushIfNonZero(components, 'loyalty', loyalty);
      // A walker is the one noncreature permanent this file has a body for, so
      // it is the one that can price `indestructible`, `hexproof` and `shroud`
      // — the three of the seven `typeline.ts` lets off a creature. The share is taken of the
      // same loyalty the line above prices, for the same reason it prices it:
      // that is the quantity an opponent has to spend to answer the permanent.
      // Power is passed as zero because a walker has none, which is also why
      // the four creature-only kinds are refused on one before they reach here.
      pushIfNonZero(
        components,
        'keywordAbilities',
        keywordAbilityValue(card.keywordAbilities ?? [], 0, card.colors, loyalty, weights, context),
      );
      break;
    }
    case 'battle': {
      pushIfNonZero(components, 'manaPenalty', -weights.spellManaPenaltyPerMana * manaValue);
      pushIfNonZero(components, 'defense', weights.creatureToughnessWeight * card.defense);
      // What defeating it hands over: a free cast of the other side, which is
      // a whole second card and is priced by evaluating that card rather than
      // by a number of its own. `battleBackFaceFactor` is the discount for the
      // two ways that reward is worse than the card in hand, and `config.ts`
      // derives it from two rows already in the table. The back face carries
      // `manaCost: {}`, so it takes no mana penalty and no reachability
      // discount, which is what free means. Same `context`: the free cast
      // happens in this deck, so its removal is this deck's Nth answer too.
      // The recursion is one level deep by construction, because
      // `TransformBackFaceSchema` has no battle arm.
      const backFace = transformedBackFaceOf(card);
      if (backFace !== null) {
        pushIfNonZero(
          components,
          'backFace',
          evaluateCard(backFace, weights, context).score * weights.battleBackFaceFactor,
        );
      }
      break;
    }
    case 'land': {
      if (!isBasicLand(card)) {
        pushIfNonZero(components, 'manaFixing', nonbasicLandFixingValue(card));
        const utility = cardAbilitiesValue(nonManaAbilities(card), weights, context);
        pushIfNonZero(components, 'abilities', utility);
      }
      break;
    }
    default:
      return assertNever(card, 'evaluateCard');
  }

  if (!isLand(card)) {
    // The toll scales the printed effect and stops there. It cannot reach
    // `bestModeValue`, because `checkEffects` refuses the clause alongside
    // `modes`, and it does not reach `abilities` below, because the clause is
    // spell-only and a spell prints none. Multiplied here rather than inside
    // `effectValue` so the one card-level gate this file has stays at card
    // level, where a reader looking for what `card.unless` costs will find it.
    const effects =
      (card.modes !== undefined
        ? bestModeValue(card.modes, weights, context)
        : modeEffectsValue(card.effects, weights, context)) * tolledSpellFactor(card, weights);
    pushIfNonZero(components, 'effects', effects);
    const abilities = isPlaneswalker(card)
      ? loyaltyAbilitiesValue(card, weights, context)
      : cardAbilitiesValue(card, weights, context);
    pushIfNonZero(components, 'abilities', abilities);
    pushIfNonZero(components, 'entryReplacement', entryReplacementValue(card, weights, context));
    pushIfNonZero(components, 'removalPremium', removalPremium);
    declined = mayDeclined(card, effects + removalPremium);
    pushIfNonZero(components, 'mayDeclined', declined);
  }

  // Outside the `!isLand` gate above, because a land that cuts the cost of your
  // spells is a real shape and the DSL prints the clause on any card. Inside
  // the reachability discount below, because the two conditions are different
  // ones and both apply: `youCastSpell` counts casts over the life of a
  // permanent that resolved, and `topEndUnreachable` is about whether it ever
  // does. A seven-mana lord cuts nothing from a hand that never casts it.
  pushIfNonZero(components, 'costReduction', costReductionValue(card, weights));

  // The two permanents with neither a stat line nor loyalty, priced here
  // rather than in the switch above because the body they take a share of is
  // their own text and the text is what every line since the switch has been
  // computing. `typeline.ts` lets exactly four keyword abilities off a
  // creature, and one of them is `flash`, whose row is zero in all three
  // terms; so what this reaches is `indestructible`, `hexproof` and `shroud`,
  // on the one card kind pair that could not price them before. A land is left
  // out on purpose: this function scores every land at what its text is worth
  // and the mana base is chosen elsewhere, so pricing an indestructible land
  // here would move a number nothing reads.
  if (card.kind === 'artifact' || card.kind === 'enchantment') {
    pushIfNonZero(
      components,
      'keywordAbilities',
      keywordAbilityValue(
        card.keywordAbilities ?? [],
        0,
        card.colors,
        permanentTextBody(components),
        weights,
        context,
      ),
    );
  }

  const preReachScore = components.reduce((sum, component) => sum + component.value, 0);
  const reach = topEndReachability(manaValue, weights);
  pushIfNonZero(components, 'topEndUnreachable', preReachScore * (reach - 1));

  const score = components.reduce((sum, component) => sum + component.value, 0);
  const evaluation: CardEvaluation = {
    card,
    score,
    components,
    manaValue,
    bucket: curveBucket(manaValue),
    colors: cardColors(card),
    isCreature: isCreature(card),
    // Priced for answering, and answering is what the chooser declined: a
    // Murder your opponent may say no to is not one of this deck's answers,
    // so it must not be counted as one when the next removal spell asks how
    // saturated the deck already is.
    isRemoval: removalPremium > 0 && declined === 0,
  };
  return applyExternalRating(evaluation, options?.externalRatings);
}

/**
 * An evaluation that remembers where in the pool its card came from. The pool
 * position is the tie-break for equal scores, which is what makes every
 * downstream ordering a pure function of the pool.
 */
export interface PoolCard extends CardEvaluation {
  readonly poolIndex: number;
}

/** Scores a whole pool, tagging each card with its pool position. */
export function evaluatePool(
  pool: readonly Card[],
  weights: CardScoreWeights,
  options?: EvaluateCardOptions | undefined,
): readonly PoolCard[] {
  const normalized = normalizeExternalRatings(options?.externalRatings);
  return pool.map((card, poolIndex) => ({
    ...applyExternalRating(evaluateCard(card, weights), normalized),
    poolIndex,
  }));
}

/** Score descending, then pool position ascending: a total order over pool cards. */
export function comparePoolCards(a: PoolCard, b: PoolCard): number {
  return b.score - a.score || a.poolIndex - b.poolIndex;
}
