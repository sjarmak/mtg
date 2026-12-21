/**
 * Deterministic oracle-text renderer: structured card -> printed English.
 *
 * The renderer is total over the pinned vocabulary and exhaustive by
 * construction (`assertNever` default), so adding an effect primitive without
 * a print rule is a compile error.
 */
import type {
  Ability,
  ActivatedAbility,
  ActivationCost,
  AttachingAbility,
  ExertOnAttackAbility,
  ExileFromGraveyardCost,
  LoyaltyCost,
  SacrificeOther,
  SacrificeMatching,
  StaticAbility,
  StaticGameRuleAbility,
  StaticPlayerRuleAbility,
  StaticBundleAbility,
  StateTriggeredAbility,
  StaticModificationOf,
  TriggeredAbility,
} from './abilities';
import {
  flurryRushRank,
  gloomRank,
  isAttachingAbility,
  isCounterTriggeringSpellOrAbilityAbility,
  isControlledCreatureCombatDamageCountersAbility,
  isCombatDamageRetaliationAbility,
  isJaceArchitectAttackDebuffAbility,
  isJaceArchitectPilesAbility,
  isJaceArchitectSearchAndCastAbility,
  isSourceLinkedMatchingPlayCompletionAbility,
  isSourceLinkedTopFiveExileAbility,
  isGuildFeudAbility,
  isDamageTargetAndCreaturesWithSameNameAbility,
  isBattleCryAbility,
  isExaltedAbility,
  isLinkedBiteBackAbility,
  isSoulbondEntersAbility,
  isSoulbondOtherEntersAbility,
  isEnchantedLandBecomesTappedMillAbility,
  isOptionalDrawThenDiscardAbility,
  isExtortAbility,
  isOptionalDiscardThenDrawAbility,
  isOptionalCreateTokenThenPutSelfCounterAbility,
  isOptionalDrainPairAbility,
  isRegenerationAbility,
  isSelfTransformAbility,
  isReturnAnotherCreatureOrSacrificeSelfAbility,
  isSacrificeSelfUnlessControllerPaysAbility,
  isControlledSubtypeAttacksPumpAbility,
  isControlledSubtypeAttacksTokenAbility,
  isEmbalmAbility,
  isEternalizeAbility,
  isScavengeAbility,
  isCyclingAbility,
  isLifeCyclingAbility,
  isCyclingFamilyAbility,
  typecyclingWordOf,
  subtypeCyclingWordOf,
  dualTypecyclingTypesOf,
  isTransmuteAbility,
  isUnearthAbility,
  isEncoreAbility,
  isVariableLoyaltyCost,
} from './abilities';
import type { AttachModification, CombatModification, LayeredStaticModification } from './abilities';
import type { StaticBundleModification } from './ability-shape';
import type { ReplacementStaticModification } from './static-modification-class';
import { isCombatStaticModification, isLayeredStaticModification } from './static-modification-class';
import type { Amount, ComputedAmount, CountFilter, FilteredCount, PumpAmount, RatePer } from './amount';
import type { Condition } from './condition';
import { isLiteralAmount, isRateAmount } from './amount';
import type {
  Aura,
  AuraModification,
  Card,
  CastingRestriction,
  EntryCharacteristicMode,
  KeywordAbility,
  ProtectionQuality,
  SpellAlternativeCost,
  TargetingRestriction,
} from './card';
import {
  adventureFaceOf,
  prepareSpellFaceOf,
  hasTransformBackFace,
  isArtifact,
  isAuraCard,
  isCastable,
  isLandCreature,
  isSpellCard,
  isSplitRoom,
  isStaticAuraModification,
  modalBackFaceOf,
  modalLandFaceOf,
  openingHandActionOf,
  PRINTED_KEYWORD_REMINDERS,
  printedCardTypes,
  printedEntryReplacement,
  printedPowerToughness,
  splitRoomFaceOf,
  splitSpellFaceOf,
  transformedBackFaceOf,
} from './card';
import type { CounterKind } from './counters';
import { counterName, counterPhrase, counterReminderText } from './counters';
import { describeCostReduction } from './cost-reduction';
import { canonicalJson } from './canonical-json';
import { isFamilyEffect, renderFamilyEffect } from './families';
import type {
  CardFilter,
  Effect,
  EmblemSpec,
  EmblemStaticAbility,
  EmblemTriggeredAbility,
  GraveyardArrivalGrant,
  SearchDestination,
  TokenSpec,
} from './effects';
import {
  emblemTriggerEffectsOf,
  hasTarget,
  isCreatureTokenSpec,
  isScopedGrantThenPump,
  isSingleTopCardReveal,
  isScopedPumpThenGrant,
  isStaticManaProduces,
  referentSourceIndex,
  tokenAbilities,
} from './effects';
import type { ConditionalModes, ModalBonus, ModeRange, Modes } from './modal';
import {
  isPredefinedArtifactToken,
  isStandardBloodToken,
  isStandardClueToken,
  isStandardFoodToken,
  isStandardGoldToken,
  isStandardPowerstoneToken,
  isStandardTreasureToken,
  tokenCard,
  tokenReferenceName,
} from './token';
import type {
  KeywordAbilityFilter,
  SpellFilter,
  TargetFilter,
  TargetSlotFilter,
  TargetSpec,
} from './targets';
import {
  cardTypeFilterFitsTargetKind,
  isGraveyardCardTargetKind,
  isMultipleTargetSpec,
  requiresDistinctTarget,
  targetCountOf,
  targetMinimumOf,
  targetFilterOf,
  targetFilterIsEmpty,
  targetRestrictionOf,
  targetsAnyNumber,
} from './targets';
import { formatManaCost, manaValue, type ManaCost } from './mana';
import { formatOverloadCost, spellEffectsFor } from './overload';
import { abilityLineReminder, hybridManaReminderText } from './reminder';
import { chapterLabel, isSagaCard, sagaFinalChapter, sagaReminderText } from './saga';
import type {
  CardKind,
  Color,
  EffectScope,
  GrantableKeyword,
  Keyword,
  ManaColor,
  PlayerScope,
  TargetCombatRole,
} from './vocabulary';
import {
  assertNever,
  BASIC_LAND_COLOR,
  BASIC_LAND_TYPES,
  COLOR_WORDS,
  COLORS,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  KEYWORD_PRINT_NAMES,
  PERMANENT_CARD_KINDS,
  PT_COUNT_PRINT_TEXT,
  isSpaceScope,
  sortKeywords,
  TRIGGER_PRINT_TEMPLATES,
} from './vocabulary';
import { withUnlessClause } from './unless';
import {
  articleForNumber,
  articleForWord,
  asClause,
  capitalize,
  englishPlural,
  formatDelta,
  formatDeltaBeside,
  formatPtDelta,
  joinWithAnd,
  joinWithOr,
  mayClause,
  numberWord,
  pluralize,
  withArticle,
} from './text-util';

function isTwoColorPairDistribution(effect: Extract<Effect, { kind: 'addMana' }>): boolean {
  if (!isStaticManaProduces(effect.produces)) return false;
  const [first, second] = effect.produces;
  return (
    effect.distribution === 'anyCombinationOfColors' &&
    effect.amount === 2 &&
    effect.produces.length === 2 &&
    first !== second &&
    first !== 'C' &&
    second !== 'C'
  );
}

/** The five colors offered at once, which Magic prints as "any color". */
function isAnyColor(produces: readonly ManaColor[]): boolean {
  const distinct = new Set<ManaColor>(produces);
  return distinct.size === COLORS.length && COLORS.every((color) => distinct.has(color));
}

export interface TypeLineParts {
  readonly supertypes: readonly string[];
  readonly types: readonly string[];
  readonly subtypes: readonly string[];
}

/** Structured type line: supertypes, card types (from the discriminant), subtypes. */
export function typeLineParts(card: Card): TypeLineParts {
  const supertypes = card.supertypes.map(capitalize);
  switch (card.kind) {
    case 'creature':
      return {
        supertypes,
        types: [...printedCardTypes(card).slice(1).map(capitalize), 'Creature'],
        subtypes: card.subtypes,
      };
    case 'instant':
      return {
        supertypes,
        types: card.kindred === true ? ['Kindred', 'Instant'] : ['Instant'],
        subtypes: card.subtypes,
      };
    case 'sorcery':
      return {
        supertypes,
        types: card.kindred === true ? ['Kindred', 'Sorcery'] : ['Sorcery'],
        subtypes: card.subtypes,
      };
    case 'artifact':
      return { supertypes, types: ['Artifact'], subtypes: card.subtypes };
    case 'land':
      return {
        supertypes,
        types: [
          ...(isArtifact(card) ? ['Artifact'] : []),
          ...(card.enchantment === true ? ['Enchantment'] : []),
          'Land',
        ],
        subtypes: card.basicLandType === undefined ? card.subtypes : [card.basicLandType],
      };
    case 'planeswalker':
      return { supertypes, types: ['Planeswalker'], subtypes: card.subtypes };
    case 'battle':
      return { supertypes, types: ['Battle'], subtypes: card.subtypes };
    case 'enchantment':
      return {
        supertypes,
        types: [
          ...(card.kindred === true ? ['Kindred'] : []),
          ...(isArtifact(card) ? ['Enchantment', 'Artifact'] : ['Enchantment']),
        ],
        subtypes: card.subtypes,
      };
    default:
      return assertNever(card, 'typeLineParts');
  }
}

/** Printed type line, e.g. `Artifact Creature — Golem` or `Basic Land — Mountain`. */
export function renderTypeLine(card: Card): string {
  const parts = typeLineParts(card);
  const left = [...parts.supertypes, ...parts.types].join(' ');
  return parts.subtypes.length > 0 ? `${left} — ${parts.subtypes.join(' ')}` : left;
}

/**
 * What an effect may refer back to, because an earlier effect on the same card
 * already said it.
 *
 * Magic writes a card the way a person speaks: "Exile all creatures target
 * opponent controls. **That player** reveals their hand. Exile all creature
 * cards **from it**." The DSL cannot say sameness — it has one target slot per
 * effect and a `distinct` flag for the opposite — so the repetition is real in
 * the structure and an artifact in the text, and this is where the text stops
 * repeating.
 *
 * Both flags are computed by `renderEffectList` over the effects printed before
 * this one, never guessed per effect.
 */
interface PriorMention {
  /** An earlier effect named the same person, and it can only be that person. */
  readonly samePlayerNamed: boolean;
  /** An earlier effect revealed that person's hand, so "it" has a referent. */
  readonly handShown: boolean;
}

const NOTHING_SAID: PriorMention = { samePlayerNamed: false, handShown: false };

/**
 * A `distinct` slot prints Magic's "another target …" template, which is the
 * printed form of the constraint the kernel enforces on the chosen tuple. The
 * two land together on purpose: text promising a second body while the engine
 * still allowed one is worse than a DSL that cannot say it at all.
 *
 * `back` is the other direction, and it is deliberately narrow: only a repeated
 * `targetOpponent` prints "that player", because that is the only slot whose
 * legal space has exactly one member in a two-player game, so sameness is a fact
 * rather than a hope. A repeated `targetPlayer` really can name two different
 * people and keeps saying "target player" both times.
 */
/**
 * The two halves of a restriction's printed form, because English puts them in
 * different places.
 *
 * A state is an adjective and sits in front of the noun ("target tapped
 * creature"); everything else is a clause and sits behind the whole noun phrase,
 * after any "you control" that is already there ("target creature you control
 * with power 3 or less"). Returning both halves rather than one string is what
 * lets one call site assemble either without knowing which it got.
 */
function restrictionPhrases(target: TargetSpec): { readonly before: string; readonly after: string } {
  const restriction = targetRestrictionOf(target);
  if (restriction === null) return { before: '', after: '' };
  switch (restriction.kind) {
    case 'tapped':
      return { before: 'tapped ', after: '' };
    case 'untapped':
      return { before: 'untapped ', after: '' };
    case 'maxPower':
      return { before: '', after: ` with power ${String(restriction.power)} or less` };
    case 'maxToughness':
      return { before: '', after: ` with toughness ${String(restriction.toughness)} or less` };
    case 'minToughness':
      return { before: '', after: ` with toughness ${String(restriction.toughness)} or greater` };
    case 'minPower':
      return { before: '', after: ` with power ${String(restriction.power)} or greater` };
    case 'withKeyword':
      return { before: '', after: ` with ${KEYWORD_PRINT_NAMES[restriction.keyword]}` };
    case 'withoutKeyword':
      return { before: '', after: ` without ${KEYWORD_PRINT_NAMES[restriction.keyword]}` };
    // "on it" rather than the bare counter phrase, because a counter is
    // something a permanent carries and English says so: "target creature with
    // a gloom counter" reads as a creature accompanied by one.
    case 'withCounter':
      return {
        before: '',
        after: ` ${restriction.printedThatHas === true ? 'that has' : 'with'} ${counterPhrase(restriction.counter, 1)} on it`,
      };
    case 'playerLostLifeThisTurn':
      return { before: '', after: ' who lost life this turn' };
    case 'sameNameAsSource':
      return { before: '', after: ' with the same name as this creature' };
    case 'toughnessLessThanSourcePower':
      return { before: '', after: " with toughness less than this creature's power" };
    case 'powerNotEqualToughness':
      return { before: '', after: " whose power and toughness aren't equal" };
    case 'controllerDealtCombatDamageBySubtypeAtLeast':
      return {
        before: '',
        after: ` controlled by a player who was dealt combat damage by ${numberWord(restriction.count)} or more ${englishPlural(restriction.subtype)} this turn`,
      };
    case 'greatestPowerAmongControlled':
      return { before: '', after: ' with the greatest power' };
    case 'blockingOrBlockedBySource':
      return { before: '', after: ' blocking or blocked by it' };
    case 'controlledByPlayerDealtCombatDamageBySubtypeThisTurn':
      return {
        before: '',
        after: ` controlled by a player who was dealt combat damage by ${numberWord(restriction.atLeast)} or more ${englishPlural(restriction.subtype)} this turn`,
      };
    case 'maxPowerSourcePower':
      return { before: '', after: " with power less than or equal to this creature's power" };
    case 'attackedOrBlockedThisTurn':
      return { before: '', after: ' if it attacked or blocked this turn' };
    case 'powerLessThanSourcePower':
      return { before: '', after: " with power less than this creature's power" };
    case 'maxPowerPlusToughness':
      return { before: '', after: ` with total power and toughness ${String(restriction.total)} or less` };
    case 'greatestPowerOnBattlefield':
      return { before: '', after: ' with the greatest power among creatures on the battlefield' };
    case 'blockingSource':
      return { before: '', after: ' blocking this creature' };
    case 'blockedBySource':
      return { before: '', after: ' this creature is blocking' };
    case 'attackingYouOrYourPlaneswalker':
      return { before: '', after: " that's attacking you or a planeswalker you control" };
    case 'noCounters':
      return { before: '', after: ' with no counters on it' };
    default:
      return assertNever(restriction, 'restrictionPhrases');
  }
}

/**
 * The filter's printed adjectives, in the order Magic prints them.
 *
 * Status first, then exclusions, then colors: "target attacking creature",
 * "target nonblack creature", "target black or red permanent". The exclusions
 * are comma-joined rather than "and"-joined, which is Ashes to Ashes' printed
 * wording for exactly this shape ("two target nonartifact, nonblack
 * creatures"), and each one is the `non` prefix Magic writes rather than a
 * clause behind the noun — English puts a negated characteristic in front.
 *
 * The card types are not here. On a battlefield slot they replace the *noun*
 * ("target artifact", not "target artifact permanent"), which is
 * `targetNounPhrase`'s decision, and on the stack they are an adjective in
 * front of "spell", which `renderEffect`'s counter arm assembles.
 *
 * A subtype is here *and* there, and `nounFromFilter` is which. It prints where
 * the slot's noun comes from (`TargetFilterSchema`'s docblock argues it from
 * the three printed cards that settle it): on `targetPermanent` the filter
 * already supplies the noun, so the subtype is the noun and this function must
 * not also say it — "untap target Forest", not "untap target Forest permanent".
 * Everywhere else the kind fixed the noun and a subtype can only qualify it, so
 * it prints here, last of the adjectives and therefore closest to the noun,
 * which is the order Magic writes: "target attacking blue Merfolk creature".
 */
function filterAdjectives(filter: TargetSlotFilter | null, nounFromFilter = false): string {
  if (filter === null) return '';
  const words: string[] = [];
  if (filter.tapped === true) words.push('tapped');
  if (filter.faceDown === true) words.push('face-down');
  if (filter.nontoken === true) words.push('nontoken');
  if (filter.colorless === true) words.push('colorless');
  if (filter.combat !== undefined) words.push(COMBAT_ROLE_WORDS[filter.combat]);
  const excluded = [
    ...(filter.excludeCardTypes ?? []).map((kind) => `non${kind}`),
    ...(filter.excludeSupertypes ?? []).map((word) => `non${word}`),
    ...(filter.excludeColors ?? []).map((color) => `non${COLOR_WORDS[color]}`),
    ...(filter.excludeSubtypes ?? []).map((subtype) => `non-${subtype}`),
  ];
  if (excluded.length > 0) words.push(excluded.join(', '));
  if (filter.monocolored === true) words.push('monocolored');
  if (filter.multicolored === true) words.push('multicolored');
  if (filter.colors !== undefined) words.push(joinWithOr(filter.colors.map((color) => COLOR_WORDS[color])));
  if (filter.supertypes !== undefined) words.push(joinWithOr([...filter.supertypes]));
  if (filter.historic === true) words.push('historic');
  if (!nounFromFilter && filter.subtypes !== undefined) words.push(joinWithOr([...filter.subtypes]));
  return words.length === 0 ? '' : `${words.join(' ')} `;
}

function statBoundClause(stat: string, min: number | undefined, max: number | undefined): string | undefined {
  const clauses = [
    min === undefined ? undefined : `${stat} ${min} or greater`,
    max === undefined ? undefined : `${stat} ${max} or less`,
  ].filter((clause) => clause !== undefined);
  return clauses.length === 0 ? undefined : clauses.join(' and ');
}

function statBoundClauses(filter: TargetSlotFilter | TargetFilter | null | undefined): string[] {
  return [
    statBoundClause('power', filter?.minPower, filter?.maxPower),
    statBoundClause('toughness', filter?.minToughness, filter?.maxToughness),
    filter?.maxPowerOrToughness === undefined
      ? undefined
      : `power or toughness ${filter.maxPowerOrToughness} or less`,
    filter?.minPowerOrToughness === undefined
      ? undefined
      : `power or toughness ${filter.minPowerOrToughness} or greater`,
  ].filter((clause) => clause !== undefined);
}

function statBoundPhrase(filter: TargetFilter | undefined): string {
  const clauses = statBoundClauses(filter);
  return clauses.length === 0 ? '' : ` with ${clauses.join(' and ')}`;
}

/** A mana-value bound is a trailing noun clause, never an adjective. */
function targetFilterBound(filter: TargetSlotFilter | null): string {
  const bounds = [
    filter?.manaValueEqualsChosenX === true
      ? 'mana value X'
      : filter?.exactManaValue !== undefined
        ? `mana value ${filter.exactManaValue}`
        : filter?.minManaValue !== undefined
          ? `mana value ${filter.minManaValue} or greater`
          : filter?.maxManaValue === undefined
            ? undefined
            : `mana value ${filter.maxManaValue} or less`,
    filter?.powerAtMostChosenX === true ? 'power X or less' : undefined,
    ...statBoundClauses(filter),
  ].filter((clause) => clause !== undefined);
  const manaValue = bounds.length === 0 ? '' : ` with ${bounds.join(' and ')}`;
  const damage =
    filter?.dealtDamageThisTurn === true
      ? ' that dealt damage this turn'
      : filter?.dealtDamageToYouThisTurn === true
        ? ' that dealt damage to you this turn'
        : filter?.wasDealtDamageThisTurn === true
          ? ' that was dealt damage this turn'
          : '';
  const counter = filter?.hasCounter !== undefined ? ` that has a ${filter.hasCounter} counter on it` : '';
  return `${manaValue}${damage}${counter}`;
}

/** Does this list name the complete, current permanent-card type family? */
function isPermanentCardTypeList(types: readonly CardKind[] | undefined): boolean {
  return (
    types !== undefined &&
    types.length === PERMANENT_CARD_KINDS.length &&
    PERMANENT_CARD_KINDS.every((kind) => types.includes(kind))
  );
}

/** CR 506.4's two statuses, and the one printed selector that names both. */
const COMBAT_ROLE_WORDS: Readonly<Record<TargetCombatRole, string>> = {
  attacking: 'attacking',
  blocking: 'blocking',
  blocked: 'blocked',
  attackingOrBlocking: 'attacking or blocking',
};

/**
 * "Artifact creature", and "artifact creatures" — one noun made of two words.
 *
 * A conjunctive card type takes no joining word at all, which is the whole
 * difference from `cardTypes`: that field is a list of alternatives and needs
 * "or" or "and" to say which reading it is, and this one is a single printed
 * noun that English writes by juxtaposition. Only the last word takes the
 * plural, because only the last word is the head.
 */
function conjunctiveCardTypeNoun(types: readonly string[], plural: boolean): string {
  const head = types[types.length - 1] ?? 'permanent';
  return [...types.slice(0, -1), plural ? englishPlural(head) : head].join(' ');
}

/** A stack spell's filter, printed as adjectives and types before the noun. */
function spellFilterWords(filter: SpellFilter | TargetFilter | null): string {
  if (filter !== null && 'subtypeOrCardType' in filter && filter.subtypeOrCardType === true) {
    const parts = [...(filter.cardTypes ?? []), ...(filter.subtypes ?? [])];
    const rest = filterAdjectives({ ...filter, subtypes: undefined });
    return `${rest}${joinWithOr(parts)} `;
  }
  if (filter !== null && 'supertypeOrCardType' in filter && filter.supertypeOrCardType === true) {
    const parts = [...(filter.cardTypes ?? []), ...(filter.supertypes ?? [])];
    const rest = filterAdjectives({ ...filter, supertypes: undefined });
    return `${rest}${joinWithOr(parts)} `;
  }
  const conjunction = filter?.allCardTypes;
  const types = filter?.cardTypes;
  const kinds =
    conjunction !== undefined
      ? `${conjunctiveCardTypeNoun(conjunction, false)} `
      : types === undefined
        ? ''
        : `${joinWithOr([...types])} `;
  return `${filterAdjectives(filter)}${kinds}`;
}

const TARGET_KEYWORD_ABILITY_NAMES: Readonly<Record<KeywordAbility['kind'], string>> = {
  defender: 'defender',
  landwalk: 'landwalk',
  hexproof: 'hexproof',
  indestructible: 'indestructible',
  protection: 'protection',
  doubleStrike: 'double strike',
  shroud: 'shroud',
  flash: 'flash',
  intimidate: 'intimidate',
  fear: 'fear',
  unleash: 'unleash',
  infect: 'infect',
  changeling: 'changeling',
  cascade: 'cascade',
  artifactAffinity: 'affinity for artifacts',
  livingWeapon: 'living weapon',
  persist: 'persist',
  undying: 'undying',
  suspend: 'suspend',
  evoke: 'evoke',
  renown: 'renown',
  evolve: 'evolve',
  annihilator: 'annihilator',
  dredge: 'dredge',
  tribute: 'tribute',
  haunt: 'haunt',
  afflict: 'afflict',
  crew: 'crew',
  morph: 'morph',
  graft: 'graft',
  hexproofFrom: 'hexproof from',
  wither: 'wither',
  echo: 'echo',
  vanishing: 'vanishing',
  ninjutsu: 'ninjutsu',
  ward: 'ward',
  champion: 'champion',
  hideaway: 'hideaway',
  bushido: 'bushido',
  toxic: 'toxic',
  soulshift: 'soulshift',
  flanking: 'flanking',
  shadow: 'shadow',
  horsemanship: 'horsemanship',
  skulk: 'skulk',
  mentor: 'mentor',
  training: 'training',
  splitSecond: 'split second',
  forMirrodin: 'For Mirrodin!',
  jobSelect: 'Job select',
  daybound: 'Daybound',
  nightbound: 'Nightbound',
  ascend: 'ascend',
  afterlife: 'afterlife',
  myriad: 'myriad',
  mobilize: 'mobilize',
  offspring: 'offspring',
  squad: 'squad',
  partner: 'partner',
  cumulativeUpkeep: 'cumulative upkeep',
  devour: 'devour',
  exploit: 'exploit',
  foretell: 'foretell',
  startYourEngines: 'Start your engines!',
  decayed: 'decayed',
  madness: 'madness',
  disturb: 'disturb',
  saddle: 'saddle',
  dash: 'dash',
  mutate: 'mutate',
};

function spellFilterBound(filter: SpellFilter | undefined): string {
  const xSuffix = filter?.hasXInManaCost === true ? ' with {X} in its mana cost' : '';
  const statSuffix = statBoundPhrase(filter);
  const castFromGy = filter?.castFromGraveyard === true ? ' cast from a graveyard' : '';
  const subjectSuffix =
    filter?.targetSubject === 'creature'
      ? ' that targets a creature'
      : filter?.targetSubject === 'creatureYouControl'
        ? ' that targets a creature you control'
        : filter?.targetSubject === 'enchantment'
          ? ' that targets an enchantment'
          : filter?.targetSubject === 'permanentYouControl'
            ? ' that targets a permanent you control'
            : filter?.targetSubject === 'youOrPermanentYouControl'
              ? ' that targets you or a permanent you control'
              : filter?.targetSubject === 'landYouControl'
                ? ' that targets a land you control'
                : '';
  const tail = `${xSuffix}${statSuffix}${castFromGy}${subjectSuffix}${
    filter?.wasKicked === true ? ' if it was kicked' : ''
  }${filter?.noManaSpent === true ? ' if no mana was spent to cast it' : ''}`;
  if (filter?.manaValueEqualsChosenX === true) return ` with mana value X${tail}`;
  if (filter?.manaValue !== undefined) return ` with mana value ${filter.manaValue}${tail}`;
  if (filter?.minManaValue !== undefined) return ` with mana value ${filter.minManaValue} or greater${tail}`;
  return filter?.maxManaValue === undefined ? tail : ` with mana value ${filter.maxManaValue} or less${tail}`;
}

function targetPhrase(target: TargetSpec, back = false): string {
  const count = targetCountOf(target);
  if (count !== null) return countedTargetPhrase(target, count);
  if (target.countDevotion !== undefined) {
    return target.kind === 'targetCreature' ? 'up to X target creatures' : 'up to X targets';
  }
  if (target.countChosenX === true) {
    const noun = permanentChoiceNoun(target.filter ?? {}, true);
    return `X target ${noun}${targetFilterBound(target.filter ?? null)}`;
  }
  if (target.filter?.orSelf && !back) {
    return `target permanent that is this permanent or another ${permanentChoiceNoun(target.filter, false)}${targetFilterBound(target.filter)}`;
  }
  const { before, after } = restrictionPhrases(target);
  let phrase = targetNounPhrase(target, back);
  // "that player" and "that creature" are back-references to a choice already
  // made and printed; the restriction was printed with it and saying it twice
  // would read as a second condition rather than the same one.
  if (!phrase.startsWith('target') && !phrase.startsWith('another target')) return phrase;
  // Street Spasm's source-attested English binds "without flying" to the
  // creature noun before the controller clause. Forge uses the same ordering
  // in its selector (`Creature.withoutFlying+YouDontCtrl`); leaving the generic
  // restriction suffix after the whole target phrase changes the printed card.
  const restriction = targetRestrictionOf(target);
  const sourceOrderedExclusion =
    target.kind === 'targetCreatureYouDontControl' && restriction?.kind === 'withoutKeyword';
  if (sourceOrderedExclusion) {
    phrase = phrase.replace(
      "creature you don't control",
      `creature without ${KEYWORD_PRINT_NAMES[restriction.keyword]} you don't control`,
    );
  }
  // The restriction's state adjective goes in front of the filter's, so a slot
  // carrying both prints "target tapped attacking creature": both are states,
  // and the one the older field owns keeps the position it has always printed
  // in rather than moving because a second field arrived.
  const filter = targetFilterOf(target);
  if (
    target.kind === 'targetPermanent' &&
    filter?.excludeCardTypes?.join(',') === 'creature' &&
    filter.cardTypes?.join(',') === 'artifact,enchantment'
  ) {
    phrase = phrase.replace('artifact or enchantment', 'artifact or noncreature enchantment');
  }
  const artifactCreature =
    target.kind === 'targetCreature' && (filter?.allCardTypes?.includes('artifact') ?? false)
      ? 'artifact '
      : '';
  const adjectives = `${before}${filterAdjectives(filter, cardTypeFilterFitsTargetKind(target.kind))}${artifactCreature}`;
  const bound = isGraveyardCardTargetKind(target.kind) ? '' : targetFilterBound(filter);
  const lead = phrase.replace(/^((?:another )?target )/, `$1${adjectives}`);
  const subtypeNoun =
    target.kind === 'targetCreature' &&
    filter?.subtypes !== undefined &&
    filter.combat === 'attacking' &&
    filter.colors === undefined;
  return `${subtypeNoun ? lead.replace(/ creature$/, '') : lead}${sourceOrderedExclusion ? '' : after}${bound}`;
}

/**
 * "Up to two target creatures", with room for the same adjectives a plain
 * slot carries.
 *
 * Counted creature slots print their creature noun and counted `anyTarget`
 * slots print bare “targets,” Magic's current all-target-types template.
 * `checkTargetCardinality` refuses every other plural kind. `distinct` is
 * refused on the same slot, so `targetNounPhrase`'s “another” branch has
 * nothing to contribute here and this does not call it.
 */
function countedTargetPhrase(target: TargetSpec, count: number): string {
  const minimum = targetMinimumOf(target);
  if (minimum > 0) {
    const choices = Array.from({ length: count - minimum + 1 }, (_, index) => numberWord(minimum + index));
    if (target.kind === 'targetCreature' || target.kind === 'targetCreatureYouControl') {
      const colors = targetFilterOf(target)?.colors;
      const { before: lead, after: tail } = restrictionPhrases(target);
      const rest = filterAdjectives({ ...targetFilterOf(target), colors: undefined });
      const colored =
        colors === undefined ? '' : `${colors.map((color) => COLOR_WORDS[color]).join(' and/or ')} `;
      const side = target.kind === 'targetCreatureYouControl' ? ' you control' : '';
      return `${joinWithOr(choices)} target ${lead}${rest}${colored}creatures${side}${tail}`;
    }
    return `${joinWithOr(choices)} targets`;
  }
  const { before, after } = restrictionPhrases(target);
  const slotFilter = targetFilterOf(target);
  const permanentSlot =
    target.kind === 'targetPermanent' ||
    target.kind === 'targetPermanentYouControl' ||
    target.kind === 'targetPermanentOpponentControls' ||
    target.kind === 'targetPermanentYouDontControl' ||
    target.kind === 'targetPermanentTriggeringPlayerControls';
  const permanentNounFromSubtype =
    permanentSlot && (slotFilter?.cardTypes?.length ?? 0) === 0 && slotFilter?.subtypes !== undefined;
  const adjectives = `${before}${filterAdjectives(slotFilter, permanentNounFromSubtype)}`;
  if (count === 1) {
    const phrase = targetNounPhrase(target, false);
    if (slotFilter?.colors !== undefined && isAnyColor(slotFilter.colors)) {
      const uncolored = `${before}${filterAdjectives({ ...slotFilter, colors: undefined }, permanentNounFromSubtype)}`;
      return `up to one ${phrase.replace(/^target /, `target ${uncolored}`)}${after} that's one or more colors`;
    }
    return `up to one ${phrase.replace(/^target /, `target ${adjectives}`)}${after}`;
  }
  if (target.kind === 'anyTarget') return `up to ${numberWord(count)} targets`;
  if (target.kind === 'targetCreatureOpponentControls') {
    return `up to ${numberWord(count)} target creatures your opponents control`;
  }
  if (target.kind === 'targetNonlandPermanentOpponentControls') {
    return `up to ${numberWord(count)} target nonland permanents your opponents control`;
  }
  if (target.kind === 'targetCardInYourGraveyard') {
    const types = slotFilter?.cardTypes ?? [];
    const noun = types.length === 0 ? 'cards' : `${joinWithOr([...types])} cards`;
    return `${(targetMinimumOf(target) ?? 0) === 0 ? 'up to ' : ''}${numberWord(count)} target ${noun} from your graveyard`;
  }
  if (target.kind === 'targetPermanent' || target.kind === 'targetPermanentYouControl') {
    const kinds = slotFilter?.cardTypes ?? [];
    const nouns = kinds.length > 0 ? kinds : (slotFilter?.subtypes ?? ['permanent']);
    const nounFromFilter = kinds.length === 0 && slotFilter?.subtypes !== undefined;
    const lead = `${before}${filterAdjectives(slotFilter, nounFromFilter)}`;
    const side = target.kind === 'targetPermanentYouControl' ? ' you control' : '';
    return `up to ${numberWord(count)} target ${lead}${joinWithOr(nouns.map(englishPlural))}${side}${after}`;
  }
  const side = target.kind === 'targetCreatureYouControl' ? ' you control' : '';
  return `up to ${numberWord(count)} target ${adjectives}creatures${side}${after}`;
}

function targetNounPhrase(target: TargetSpec, back: boolean): string {
  const another = requiresDistinctTarget(target) || target.excludeSource === true;
  if (back && !another && target.kind === 'targetOpponent') return 'that player';
  switch (target.kind) {
    case 'anyTarget':
      return another ? 'another target' : 'any target';
    case 'targetCreature':
      return another ? 'another target creature' : 'target creature';
    case 'targetPlayer':
      return another ? 'another target player' : 'target player';
    case 'targetOpponent':
      return another ? 'another target opponent' : 'target opponent';
    case 'targetCreatureYouControl':
      return another ? 'another target creature you control' : 'target creature you control';
    case 'noTarget':
      return 'you';
    case 'triggeringCreature':
      return 'that creature';
    case 'triggeringPlayer':
      return 'that player';
    case 'chosenPlayer':
      return 'the chosen player';
    // The ability's own source, spelled the way Prodigal Pyromancer and Fiery
    // Hellhound spell it rather than by the card's own name: `staticSubject`'s
    // `case 'self'` prints the literal `cardName` for a *static* ability's
    // scope, a different convention region for a different CR (612 vs 115.6a),
    // and this switch's own `triggeringCreature` two lines up is the nearer
    // precedent — one fixed phrase, chosen once, used everywhere the kind
    // appears rather than threaded through as a parameter.
    case 'selfCreature':
      return 'this creature';
    // The same source, printed the way a card that is not a creature has to
    // print it (`mtg-rji`). One fixed phrase for the same reason the case
    // above has one, and the alternative here is worse than a parameter: to
    // print "this artifact" on an artifact and "this enchantment" on an
    // enchantment, the card's kind would have to be threaded through
    // `renderEffect` and every caller of it, and the kind is deliberately
    // legal on all five permanent card types. "This permanent" is the noun
    // that is true of every one of them, which is the whole point of having
    // the kind at all rather than widening `selfCreature`.
    case 'selfPermanent':
      return 'this permanent';
    // The back-references (`mtg-nhyv.75`), each one a fixed phrase for the
    // reason the two source-body cases above are fixed phrases: the noun is a
    // property of the kind, decided once here, rather than a parameter every
    // caller of `renderEffect` would have to supply. Three of those callers do
    // not go through `renderEffectList` at all (`@mtg/forge-export`'s
    // `card-script.ts`, and the play surface's prompt and cast lines), so a
    // threaded noun would have degraded in exactly the places a player reads.
    //
    // `thatCreature` prints what `triggeringCreature` prints, and the identical
    // string is right: English has one phrase for "the creature already named",
    // and which mechanism retained it is not something the card says. `another`
    // is not consulted on any of the three, because `checkDistinctTargets`
    // refuses `distinct` on a kind with an empty `TARGET_SPACES` row — there is
    // no "another that creature".
    case 'thatCreature':
      return 'that creature';
    case 'thatPlayer':
      return 'that player';
    // The printed possessive, Chandra's Outrage's own wording. The apostrophe
    // is the printed one; nothing downstream reads this string as an
    // identifier.
    case 'thatCreaturesController':
      return "that creature's controller";
    case 'thatPlayerOrPlaneswalkerController':
      return "that player or that planeswalker's controller";
    case 'enchantedCreature':
      return 'enchanted creature';
    case 'enchantedPermanent':
      return 'enchanted permanent';
    case 'triggeringAttackersTarget':
      return 'the player or planeswalker that creature is attacking';
    case 'equippedCreature':
      return 'equipped creature';
    case 'targetCreatureDefendingPlayerControls':
      return another
        ? 'another target creature defending player controls'
        : 'target creature defending player controls';
    case 'targetArtifactOrEnchantment':
      // Disenchant's printed wording, and Naturalize's: one noun phrase for the
      // one selector, never "target artifact and/or enchantment", which is the
      // plural form and belongs to a card that takes more than one.
      return another ? 'another target artifact or enchantment' : 'target artifact or enchantment';
    case 'targetArtifactYouControl':
      return another ? 'another target artifact you control' : 'target artifact you control';
    case 'targetArtifactYouDontControl':
      return another ? "another target artifact you don't control" : "target artifact you don't control";
    case 'targetCreatureYouDontControl':
      // Foe-Razer Regent's printed wording, and Affectionate Indrik's. The
      // apostrophe is the printed one; nothing downstream reads this string as
      // an identifier.
      return another ? "another target creature you don't control" : "target creature you don't control";
    case 'targetCreatureOpponentControls':
      return another
        ? 'another target creature an opponent controls'
        : 'target creature an opponent controls';
    case 'targetNonlandPermanentOpponentControls':
      return another
        ? 'another target nonland permanent an opponent controls'
        : 'target nonland permanent an opponent controls';
    case 'targetNonlandPermanentYouDontControl':
      return another
        ? "another target nonland permanent you don't control"
        : "target nonland permanent you don't control";
    case 'targetPermanentYouNeitherOwnNorControl':
      return another
        ? 'another target permanent you neither own nor control'
        : 'target permanent you neither own nor control';
    case 'targetPermanentYouOwn':
      return another ? 'another target permanent you own' : 'target permanent you own';
    case 'targetPermanentOpponentControls':
    case 'targetPermanentYouControl':
    case 'targetPermanentYouDontControl':
    case 'targetPermanentTriggeringPlayerControls':
    case 'targetPermanent': {
      // The one kind whose noun the filter replaces. Magic prints "destroy
      // target artifact", never "destroy target artifact permanent", and prints
      // the bare noun only when nothing narrows it (Bramblecrush reads "destroy
      // target noncreature permanent", where the adjective is an exclusion and
      // the noun survives). `joinWithOr` is Magic's own list: "artifact or
      // land", "artifact, enchantment, or land".
      const filter = targetFilterOf(target);
      const conjunction = filter?.allCardTypes;
      const types = filter?.cardTypes;
      // A subtype stands where a card type would, and never beside one:
      // `checkFilterLists` refuses the pair, because CR 205.3 gives each
      // subtype to exactly one card type and a filter naming both would print
      // "target Forest land" for the objects "target Forest" already names.
      const subtypes = filter?.subtypes;
      const noun =
        filter?.subtypeOrCardType === true && subtypes !== undefined && types !== undefined
          ? joinWithOr([...subtypes, ...types])
          : subtypes !== undefined
            ? joinWithOr([...subtypes])
            : conjunction !== undefined
              ? conjunctiveCardTypeNoun(conjunction, false)
              : types === undefined
                ? 'permanent'
                : joinWithOr([...types]);
      return `${another ? 'another target ' : 'target '}${noun}${target.kind === 'targetPermanentOpponentControls' ? ' an opponent controls' : target.kind === 'targetPermanentTriggeringPlayerControls' ? ' that player controls' : target.kind === 'targetPermanentYouControl' ? ' you control' : target.kind === 'targetPermanentYouDontControl' ? " you don't control" : ''}`;
    }
    case 'targetPlayerOrPlaneswalker':
      // Lava Axe's current Oracle wording, and Chandra's Fury's. One noun
      // phrase for the one selector, the way `targetArtifactOrEnchantment`
      // above is one phrase for its own.
      return another ? 'another target player or planeswalker' : 'target player or planeswalker';
    case 'targetCardInYourGraveyard':
    case 'targetCardInAGraveyard':
    case 'targetCardInOpponentsGraveyard': {
      const filter = targetFilterOf(target);
      const conjunction = filter?.allCardTypes;
      const types = filter?.cardTypes;
      const subtypes = filter?.subtypes;
      const kind =
        subtypes !== undefined
          ? joinWithOr([...subtypes])
          : conjunction !== undefined
            ? conjunctiveCardTypeNoun(conjunction, false)
            : isPermanentCardTypeList(types)
              ? 'permanent'
              : types === undefined
                ? ''
                : joinWithOr([...types]);
      const zone =
        target.kind === 'targetCardInYourGraveyard'
          ? 'your graveyard'
          : target.kind === 'targetCardInOpponentsGraveyard'
            ? "an opponent's graveyard"
            : 'a graveyard';
      const bound = targetFilterBound(filter);
      const abilities = filter?.keywordAbilities;
      const keywords =
        abilities === undefined
          ? ''
          : ` with ${joinWithAnd(abilities.map((ability) => TARGET_KEYWORD_ABILITY_NAMES[ability]))}`;
      const noun = `${kind.length === 0 ? '' : `${kind} `}card${keywords}${bound} from ${zone}`;
      return `${another ? 'another target' : 'target'} ${noun}`;
    }
    case 'targetExiledCardYouOwn': {
      const filter = targetFilterOf(target);
      const abilities = filter?.keywordAbilities;
      const abilityNames = [
        ...(filter?.hasFlashback === true ? ['flashback'] : []),
        ...(abilities?.map((ability) => TARGET_KEYWORD_ABILITY_NAMES[ability]) ?? []),
      ];
      const keywords = abilityNames.length === 0 ? '' : ` with ${joinWithAnd(abilityNames)}`;
      return `${another ? 'another target' : 'target'} exiled card${keywords} you own`;
    }
    case 'targetExiledCardWithSource': {
      const filter = targetFilterOf(target);
      const abilities = filter?.keywordAbilities;
      const abilityNames = abilities?.map((ability) => TARGET_KEYWORD_ABILITY_NAMES[ability]) ?? [];
      const keywords = abilityNames.length === 0 ? '' : ` with ${joinWithAnd(abilityNames)}`;
      return `${another ? 'another target' : 'target'} exiled card${keywords}`;
    }
    default:
      return assertNever(target.kind, 'targetPhrase');
  }
}

/**
 * The whole object phrase a one-shot scope names, built around the player the
 * effect targets.
 *
 * A phrase rather than a noun, because a scope says where as well as which and
 * English puts the two in different places: "all creatures target opponent
 * controls" and "all creature cards from target opponent's hand" share no
 * template. Total over `EFFECT_SCOPES`, so a scope added without a printed
 * phrase is a compile error here — the same guarantee `KEYWORD_PRINT_NAMES`
 * gives one file over.
 */
const PROLIFERATE_REMINDER =
  '(Choose any number of permanents and/or players, then give each another counter of each kind already there.)';

const NONE_TAKEN_PHRASES = {
  drawCard: 'draw a card',
  gainFourLife: 'you gain 4 life',
  proliferate: 'proliferate',
} as const;

const EFFECT_SCOPE_PHRASES: Readonly<
  Record<EffectScope, (who: string, prior: PriorMention, filter: TargetFilter | undefined) => string>
> = {
  creaturesThatPlayerControls: (who) => `all creatures ${who} controls`,
  permanentsThatPlayerControls: (who, _prior, filter) =>
    `all ${scopeNoun(filter, true)} ${who} controls${statBoundPhrase(filter)}`,
  // "from it" once the hand has been revealed, which is Magic's own wording
  // after "reveals their hand" and is what the card this exists for says.
  creatureCardsInPlayerHand: (who, prior) =>
    prior.handShown ? 'all creature cards from it' : `all creature cards from ${who}'s hand`,
  // A graveyard is a public zone (CR 400.2), so there is no reveal step and
  // therefore no "from it" arm: the phrase never has an earlier sentence to
  // refer back to.
  creatureCardsInPlayerGraveyard: (who) => `all creature cards from ${who}'s graveyard`,
  // The three space scopes name nobody, so `who` goes unread and the group is
  // whatever the filter says: "all creatures", "all enchantments", "all nonland
  // permanents" are Day of Judgment, Back to Nature and Planar Cleansing word
  // for word.
  allPermanents: (_who, _prior, filter) => `all ${scopeNoun(filter, true)}${statBoundPhrase(filter)}`,
  // No determiner on the two sided scopes, and that is printed rather than
  // arbitrary: `SCOPES_LEGAL_ON` admits them only on the pump and on the
  // keyword grant, where the group is the sentence's *subject*, and Magic
  // writes a subject group bare —
  // "Creatures you control get +1/+1 until end of turn" (Glorious Charge),
  // "Creatures your opponents control get -1/-1 until end of turn" (Cower in
  // Fear). The one deviation left is Trumpet Blast, which prints "Attacking
  // creatures get +2/+0" against this table's "All attacking creatures get
  // +2/+0": `allPermanents` keeps its determiner because its other three cards
  // are object-position destroys that need it, and the sentence a subject group
  // with an adjective wants is a word shorter. One word on one card, and the
  // same deviation `creaturesThatPlayerControls` has printed since it landed.
  permanentsYouControl: (_who, _prior, filter) =>
    `${scopeNoun(withoutKeywordClause(filter), true)} you control${keywordClause(filter)}${statBoundPhrase(filter)}`,
  permanentsOpponentsControl: (_who, _prior, filter) =>
    `${scopeNoun(filter, true)} your opponents control${statBoundPhrase(filter)}`,
  creatureCardsInAllGraveyards: () => 'all creature cards from all graveyards',
  artifactAndEnchantmentCardsInAllGraveyards: () => 'all artifact and enchantment cards from all graveyards',
  targetAndPermanentsItsPlayerControls: (_who, _prior, filter) =>
    `the target and all ${scopeNoun(filter, true)} that player or that permanent's controller controls`,
  targetAndCreaturesSharingColor: (who) =>
    who === 'that creature'
      ? 'those creatures'
      : `${who} and each other creature that shares a color with it`,
  // Sever the Bloodline and Bile Blight: the name is read as the spell resolves.
  targetAndCreaturesSharingName: (who) =>
    `${who} and all other creatures with the same name as that creature`,
  // Maelstrom Pulse. Permanents of every type, because the card says so.
  targetAndPermanentsSharingName: (who) =>
    `${who} and all other permanents with the same name as that permanent`,
  yourGraveyardInstantOrSorcery: () => 'each instant and sorcery card in your graveyard',
  creaturesDefendingPlayerControls: () => 'all creatures defending player controls',
  attackingCreatures: () => 'all attacking creatures',
};

function subjectGroupPhrase(
  scope: EffectScope,
  who: string,
  prior: PriorMention,
  filter: TargetFilter | undefined,
  printedSubtypeCreatures?: boolean,
  printedYouDontControl?: boolean,
): string {
  if (
    printedSubtypeCreatures === true &&
    scope === 'permanentsYouControl' &&
    filter?.subtypes?.length === 1 &&
    (filter.cardTypes === undefined || (filter.cardTypes.length === 1 && filter.cardTypes[0] === 'creature'))
  ) {
    return `${filter.subtypes[0]} creatures you control${keywordClause(filter)}${statBoundPhrase(filter)}`;
  }
  if (printedYouDontControl === true && scope === 'permanentsOpponentsControl') {
    return `${scopeNoun(filter, true)} you don't control${statBoundPhrase(filter)}`;
  }
  const phrase = EFFECT_SCOPE_PHRASES[scope](who, prior, filter);
  return scope === 'allPermanents' && filter?.combat === 'attacking' ? phrase.replace(/^all /u, '') : phrase;
}

/**
 * The subject a player sweep prints.
 *
 * Singular, which is what lets the arm reading it conjugate the verb once and
 * not per member: "each player" names everybody and still takes "draws", the
 * way Temple Bell prints it, and "each opponent" takes "discards" the way
 * Liliana's Specter prints it. Total over `PLAYER_SCOPES` for the reason the
 * scope tables above are total over theirs.
 *
 * "Each opponent" is printed only where the effect carries the scope, never as
 * a loosening of `targetOpponent`. That substitution is the one failure this
 * renderer exists to prevent, and `renderEffect`'s `loseLife` arm says so at
 * length.
 */
const PLAYER_SCOPE_PHRASES: Readonly<Record<PlayerScope, string>> = {
  eachPlayer: 'Each player',
  eachOpponent: 'Each opponent',
};

/**
 * The noun a space scope's filter names, in the number the sentence needs.
 *
 * `permanent` when the filter names no card type, which is the noun Magic
 * reaches for when a sweep crosses types (Planar Cleansing's "all nonland
 * permanents"), and the card types themselves otherwise, because on a
 * battlefield group they replace the noun exactly as they do in
 * `targetNounPhrase`.
 *
 * Joined with "and" in both numbers, where a target's types are joined with
 * "or". That is the difference between choosing one object from a union and
 * hitting every object in it: Star of Extinction deals its damage "to each
 * creature and planeswalker", and no sweep prints "or".
 */
function scopeNoun(filter: TargetFilter | undefined, plural: boolean): string {
  const adjectives = filterAdjectives(filter ?? null);
  const clause = keywordClause(filter);
  const conjunction = filter?.allCardTypes;
  if (conjunction !== undefined) {
    return `${adjectives}${conjunctiveCardTypeNoun(conjunction, plural)}${clause}`;
  }
  const types = filter?.cardTypes ?? [];
  if (types.length === 0 && filter?.subtypes !== undefined) return permanentChoiceNoun(filter, plural);
  const nouns = types.length === 0 ? ['permanent'] : [...types];
  return `${adjectives}${joinWithAnd(plural ? nouns.map(englishPlural) : nouns)}${clause}`;
}

function joinWithAndOr(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  if (words.length === 2) return `${words[0]} and/or ${words[1]}`;
  return `${words.slice(0, -1).join(', ')}, and/or ${words.at(-1)}`;
}

/** The noun for choosing members of a filtered permanent set: alternatives stay "or" unless plural and/or. */
function permanentChoiceNoun(
  filter: TargetFilter | undefined,
  plural: boolean,
  conjunction: 'or' | 'and/or' = 'or',
): string {
  const nounFromSubtype = filter?.subtypes !== undefined;
  const adjectives = filterAdjectives(filter ?? null, nounFromSubtype);
  const clause = keywordClause(filter);
  const conj = filter?.allCardTypes;
  if (conj !== undefined) {
    return `${adjectives}${conjunctiveCardTypeNoun(conj, plural)}${clause}`;
  }
  const alternatives = filter?.subtypes ?? filter?.cardTypes;
  if (alternatives === undefined) return `${adjectives}${plural ? 'permanents' : 'permanent'}${clause}`;
  // Magic treats Equipment as a mass type: Turn to Slag says "all Equipment",
  // while ordinary subtypes such as Auras and creatures take their plural.
  const nouns = plural
    ? alternatives.map((word) => (word === 'Equipment' ? word : englishPlural(word)))
    : [...alternatives];
  return `${adjectives}${conjunction === 'and/or' ? joinWithAndOr(nouns) : joinWithOr(nouns)}${clause}`;
}

function returnGroupPhrase(target: TargetSpec, count: number, conjunction: 'or' | 'and/or' = 'or'): string {
  const minimum = targetMinimumOf(target);
  const choices = Array.from({ length: count - minimum + 1 }, (_, index) => numberWord(minimum + index));
  const quantity = minimum === 0 ? `up to ${numberWord(count)}` : joinWithOr(choices);
  const filter = targetFilterOf(target);
  const noun =
    target.kind === 'targetPermanent' || target.kind === 'targetPermanentYouControl'
      ? permanentChoiceNoun(filter ?? undefined, true, conjunction)
      : `${filterAdjectives(filter)}creatures`;
  const side =
    target.kind === 'targetPermanentYouControl' || target.kind === 'targetCreatureYouControl'
      ? ' you control'
      : target.kind === 'targetCreatureOpponentControls'
        ? ' your opponents control'
        : '';
  const { before, after } = restrictionPhrases(target);
  return `${quantity} target ${before}${noun}${side}${after}${targetFilterBound(filter)}`;
}

function returnGraveyardGroupPhrase(target: TargetSpec, count: number): string {
  const minimum = targetMinimumOf(target);
  const choices = Array.from({ length: count - minimum + 1 }, (_, index) => numberWord(minimum + index));
  const quantity = minimum === 0 ? `up to ${numberWord(count)}` : joinWithOr(choices);
  const filter = targetFilterOf(target);
  const conjunction = filter?.allCardTypes;
  const types = filter?.cardTypes;
  const subtypes = filter?.subtypes;
  const kind =
    subtypes !== undefined
      ? joinWithOr([...subtypes])
      : conjunction !== undefined
        ? conjunctiveCardTypeNoun(conjunction, false)
        : isPermanentCardTypeList(types)
          ? 'permanent'
          : types === undefined
            ? ''
            : joinWithOr([...types]);
  const adjectives = filterAdjectives(filter ? { ...filter, subtypes: undefined } : null);
  const bound = targetFilterBound(filter);
  return `${quantity} target ${adjectives}${kind === '' ? '' : `${kind} `}cards${bound} from your graveyard`;
}

/**
 * Live filter clauses printed behind the noun rather than in front of it.
 *
 * A keyword is the one narrowing in `TargetFilter` that English will not take
 * as an adjective, which is why it is not in `filterAdjectives` beside the
 * colors: Magic writes "each creature with flying" (Silklash Spider, M13 191)
 * and never "each flying creature". Behind the noun is also what puts it in the
 * right place on a sided scope — the templates append "you control" after this
 * whole phrase, so Thundermaw Hellkite's "each creature with flying your
 * opponents control" comes out in the printed order without the template
 * knowing the clause is there.
 *
 * "and" rather than "or", for the reason `ObjectFilter.keywords` is read with
 * `every`: a keyword list is a conjunction, so a group narrowed by two is the
 * creatures that have both.
 *
 * Only a `scopeFilter` reaches this. On a target slot the same narrowing is a
 * `withKeyword` restriction and `restrictionPhrases` prints it, which is the
 * validator's rule (`checkTargetFilter`) read back out as a rendering: one
 * printed sentence, one place that writes it.
 * `dealtDamageThisTurn` joins this path because its relative clause has the
 * same trailing position: "each creature that dealt damage this turn."
 */
function withoutKeywordClause(filter: TargetFilter | undefined): TargetFilter | undefined {
  if (filter === undefined) return undefined;
  const {
    keywords: _keywords,
    excludeKeywords: _excluded,
    dealtDamageThisTurn: _dealt,
    levelUp: _levelUp,
    ...rest
  } = filter;
  return rest;
}

function keywordClause(filter: (TargetFilter & KeywordAbilityFilter) | undefined): string {
  const keywords = filter?.keywords;
  const abilities = filter?.keywordAbilities;
  const excluded = filter?.excludeKeywords;
  const withNames = [
    ...(keywords ?? []).map((keyword) => KEYWORD_PRINT_NAMES[keyword]),
    ...(abilities ?? []).map((ability) => TARGET_KEYWORD_ABILITY_NAMES[ability]),
  ];
  const clauses = [
    ...(withNames.length === 0 ? [] : [`with ${joinWithAnd(withNames)}`]),
    ...(excluded === undefined
      ? []
      : [`without ${joinWithAnd(excluded.map((keyword) => KEYWORD_PRINT_NAMES[keyword]))}`]),
    ...(filter?.levelUp === true ? ['with level up'] : []),
    ...(filter?.plusOneCounter === true ? ['with a +1/+1 counter on it'] : []),
    ...(filter?.dealtDamageThisTurn === true ? ['that dealt damage this turn'] : []),
  ];
  return clauses.length === 0 ? '' : ` ${joinWithAnd(clauses)}`;
}

/**
 * The same three groups named one member at a time.
 *
 * A second table rather than a second arm of the first, because the two are
 * different grammatical numbers and Magic uses them in different sentences. An
 * effect that does one thing to a group takes the plural — "exile all creatures
 * target opponent controls" — and an effect that repeats a thing per member
 * takes the distributive singular: "put a -1/-1 counter on each creature target
 * opponent controls", never "on all creatures". Rendering the sweeper through
 * the plural phrase would print one counter for a whole board.
 *
 * Total over `EFFECT_SCOPES` for the reason the table above is, even though
 * `SCOPES_LEGAL_ON` admits far less than that on the two primitives that read
 * it: the renderer is total over what the schema can hold, and the validator is
 * what narrows it. That is also why the two sided scopes read grammatically
 * here and not in the plural table — the combinations where the determiner
 * would be missing are combinations the validator refuses.
 */
const EFFECT_SCOPE_EACH_PHRASES: Readonly<
  Record<EffectScope, (who: string, filter: TargetFilter | undefined) => string>
> = {
  creaturesThatPlayerControls: (who) => `each creature ${who} controls`,
  permanentsThatPlayerControls: (who, filter) =>
    `each ${scopeNoun(filter, false)} ${who} controls${statBoundPhrase(filter)}`,
  creatureCardsInPlayerHand: (who) => `each creature card in ${who}'s hand`,
  creatureCardsInPlayerGraveyard: (who) => `each creature card in ${who}'s graveyard`,
  // "each creature" and "each attacking creature" are Pyroclasm and Rain of
  // Blades; "each creature and planeswalker" is Star of Extinction, and it is
  // one "each" over a joined noun rather than two, which is why the join lives
  // inside `scopeNoun` rather than around this template.
  allPermanents: (_who, filter) => `each ${scopeNoun(filter, false)}${statBoundPhrase(filter)}`,
  permanentsYouControl: (_who, filter) =>
    `each ${scopeNoun(withoutKeywordClause(filter), false)} you control${keywordClause(filter)}${statBoundPhrase(filter)}`,
  permanentsOpponentsControl: (_who, filter) =>
    `each ${scopeNoun(filter, false)} your opponents control${statBoundPhrase(filter)}`,
  creatureCardsInAllGraveyards: () => 'each creature card in all graveyards',
  artifactAndEnchantmentCardsInAllGraveyards: () => 'each artifact and enchantment card in all graveyards',
  targetAndPermanentsItsPlayerControls: (_who, filter) =>
    `target player or planeswalker and each ${scopeNoun(filter, false)} that player or that planeswalker's controller controls`,
  targetAndCreaturesSharingColor: (who) =>
    who === 'that creature'
      ? 'those creatures'
      : `${who} and each other creature that shares a color with it`,
  // Sever the Bloodline and Bile Blight: the name is read as the spell resolves.
  targetAndCreaturesSharingName: (who) =>
    `${who} and each other creature with the same name as that creature`,
  targetAndPermanentsSharingName: (who) =>
    `${who} and each other permanent with the same name as that permanent`,
  yourGraveyardInstantOrSorcery: () => 'each instant and sorcery card in your graveyard',
  creaturesDefendingPlayerControls: () => 'each creature defending player controls',
  attackingCreatures: () => 'each attacking creature',
};

/**
 * What a `countMatching` filter names, in the noun a card prints: "Zombies",
 * "creatures", or nothing narrower than "permanents" when the filter carries
 * neither constraint.
 *
 * Subtypes win when both are present — Magic's own convention is to drop the
 * card-type word once a subtype is specific enough to carry it ("the number
 * of Zombies you control", never "the number of Zombie creatures you
 * control"), and every subtype this filter can name is specific in that
 * sense because `CountFilterSchema` has no field for anything broader than a
 * subtype and a card type.
 */
function countMatchingPhrase(filter: CountFilter): string {
  const subtypes = filter.subtypes ?? [];
  if (subtypes.length > 0) return joinWithAnd(subtypes.map(englishPlural));
  const cardTypes = filter.cardTypes ?? [];
  if (cardTypes.length > 0) return joinWithAnd(cardTypes.map(englishPlural));
  return 'permanents';
}

/**
 * The same filter in the singular, for the one frame that needs it.
 *
 * "For each" distributes over one thing at a time — a card prints "for each
 * Goblin you control", never "for each Goblins you control" — while
 * `computedPhrase`'s "the number of" frame one function up takes the plural.
 * Two frames, two spellings, and the pluralization is the only difference, so
 * this shares the precedence order (subtypes over card types) rather than
 * restating it.
 */
function countMatchingSingular(filter: CountFilter): string {
  const subtypes = filter.subtypes ?? [];
  if (subtypes.length > 0) return joinWithAnd([...subtypes]);
  const cardTypes = filter.cardTypes ?? [];
  if (cardTypes.length > 0) return joinWithAnd([...cardTypes]);
  return 'permanent';
}

/** The identity constraint trails the battlefield/controller phrase in Magic templating. */
function countMatchingNameClause(filter: CountFilter): string {
  return filter.names === undefined ? '' : ` named ${joinWithOr([...filter.names])}`;
}

/** Structured keyword-ability predicates trail the controller phrase in current Oracle. */
function countMatchingKeywordAbilityClause(filter: CountFilter): string {
  return filter.keywordAbilities === undefined ? '' : ' with defender';
}

/**
 * The counter half of `countWithCounter`: "with a horn counter on it".
 *
 * The names print in the order the card listed them, the way
 * `countMatchingPhrase` prints subtypes in the order the card listed them — a
 * card that says "fang, hide, horn, talon, or wing" chose that order, and
 * reordering it into declaration order would print a sentence nobody wrote.
 * "Or" and not "and", because a permanent qualifies by carrying any one of
 * them; the article comes from the joined phrase rather than the first name, so
 * a counter kind whose name starts with a vowel gets "an" the day one exists.
 *
 * `on it` against `on them` is the same singular/plural split
 * `countMatchingSingular` exists for, and it is the pronoun rather than the
 * noun that moves: Magic prints "with a +1/+1 counter on them", never
 * "counters".
 */
function counterClause(counters: readonly CounterKind[], plural: boolean): string {
  const names = withArticle(joinWithOr(counters.map(counterName)));
  return `with ${names} counter on ${plural ? 'them' : 'it'}`;
}

/** A one-shot or static rate's counted group, in the words a card prints. */
function permanentTallyPhrase(tally: RatePer['each'] | FilteredCount, cardName?: string): string {
  switch (tally.kind) {
    case 'filteredCount':
      return `${filteredCountNoun(tally, false, cardName)}${filteredCountLocation(tally)}`;
    case 'countMatching': {
      return countedPermanentsPhrase(tally, false);
    }
    case 'countWithCounter':
      return `${countMatchingSingular(tally.filter)} you control${countMatchingNameClause(tally.filter)}${countMatchingKeywordAbilityClause(tally.filter)} ${counterClause(tally.counters, false)}`;
    case 'landsWithSubtype':
      return tally.whose === 'each' ? `${tally.subtype} on the battlefield` : `${tally.subtype} you control`;
    default:
      return assertNever(tally, 'permanentTallyPhrase');
  }
}

function countedPermanentsPhrase(
  tally: Extract<ComputedAmount, { kind: 'countMatching' }>,
  plural: boolean,
): string {
  const other = tally.excludeSource === true ? 'other ' : '';
  const attacking = tally.combat === 'attacking';
  const noun = plural ? countMatchingPhrase(tally.filter) : countMatchingSingular(tally.filter);
  const domain = tally.whose !== 'each' ? ' you control' : attacking ? '' : ' on the battlefield';
  return `${other}${attacking ? 'attacking ' : ''}${noun}${domain}${countMatchingNameClause(tally.filter)}${countMatchingKeywordAbilityClause(tally.filter)}`;
}

/**
 * What each computed amount counts, in the words a card prints.
 *
 * Total over `ComputedAmount['kind']` via `assertNever`'s default arm, the
 * same totality `renderEffect` and `typeLineParts` use a few sections away —
 * so a computed shape added without a printed phrase is a compile error
 * rather than a card that renders its own discriminant. A `Record` sufficed
 * while every phrase was a fixed string; `cardsInGraveyard`'s phrase depends
 * on `'you'` vs `'each'` and `countMatching`'s depends on the filter the card
 * printed (CR 107.3h's "the number of Zombies you control" varies card to
 * card), so this reads its cases through a switch instead.
 */
function computedPhrase(amount: Exclude<PumpAmount, number | RatePer>, cardName?: string): string {
  switch (amount.kind) {
    case 'filteredCount':
      return `the number of ${filteredCountNoun(amount, true, cardName)}${filteredCountLocation(amount)}`;
    case 'exiledThisResolution':
      return 'the number of cards exiled this way';
    case 'permanentsExiledThisResolution':
      return 'the number of permanents exiled this way';
    case 'cardsShuffledFromGraveyardThisResolution':
      return 'the number of cards shuffled from your graveyard this way';
    case 'cardsInGraveyard':
      return amount.whose === 'each'
        ? 'the number of cards in all graveyards'
        : 'the number of cards in your graveyard';
    case 'countZoneCards': {
      if (amount.zone === 'hand') return 'the number of cards in your hand';
      const types = amount.cardTypes?.join(' and ');
      const zone = amount.whose === 'each' ? 'all graveyards' : 'your graveyard';
      return `the number of ${types === undefined ? '' : `${types} `}cards in ${zone}`;
    }
    case 'controllerLifeTotal':
      return 'your life total';
    case 'devotion':
      return `your devotion to ${COLOR_WORDS[amount.color]}`;
    case 'sourcePower':
      return 'its power';
    case 'sourceToughness':
      return "this creature's toughness";
    case 'timesKicked':
      return amount.multiplier === 2
        ? 'twice the number of times it was kicked'
        : 'the number of times it was kicked';
    case 'targetPower':
      return "that creature's power";
    case 'sourceCounterCount':
      return `the number of ${counterName(amount.counter)} counters on this ${amount.sourceNoun}`;
    case 'countMatching':
      return amount.roundedDownDivisor === 2
        ? `half the number of ${countedPermanentsPhrase(amount, true)}, rounded down`
        : `the number of ${countedPermanentsPhrase(amount, true)}`;
    case 'countWithCounter':
      return `the number of ${countMatchingPhrase(amount.filter)} you control${countMatchingNameClause(amount.filter)}${countMatchingKeywordAbilityClause(amount.filter)} ${counterClause(
        amount.counters,
        true,
      )}`;
    case 'countMatchingOpponent':
      // Plural "opponents" in a two-player engine, because it is the wording
      // Magic prints and the wording survives a table with more seats; the
      // kernel's `opponentOf` is what is singular, and that is its business.
      return `the number of ${countMatchingPhrase(amount.filter)} your opponents control${countMatchingNameClause(amount.filter)}${countMatchingKeywordAbilityClause(amount.filter)}`;
    case 'landsWithSubtype':
      return amount.whose === 'each'
        ? `the number of ${englishPlural(amount.subtype)} on the battlefield`
        : `the number of ${englishPlural(amount.subtype)} you control`;
    case 'chosenX':
      return 'the value chosen for X';
    case 'greatestPowerAmong':
      return `the greatest power among ${countMatchingPhrase(amount.among)} you control${countMatchingNameClause(amount.among)}${countMatchingKeywordAbilityClause(amount.among)}`;
    case 'damageDealtThisResolution':
      return 'the damage dealt this way';
    case 'lifeLostThisResolution':
      return 'the life lost this way';
    case 'thatCreatureToughness':
      return "that creature's toughness";
    case 'thatCreaturePower':
      return "that creature's power";
    case 'thatPermanentManaValue':
      return 'its mana value';
    case 'triggeringCreaturePower':
      return "that creature's power";
    case 'triggeringCreatureToughness':
      return "that creature's toughness";
    case 'triggeringDamageAmount':
      return 'that much';
    case 'triggeringPlayerHandSize':
      return 'the number of cards in their hand';
    case 'triggeringSpellChosenColorCount':
      return 'the number of chosen colors that spell is';
    case 'poisonCounters':
      return `the number of poison counters ${amount.whose === 'you' ? 'you have' : amount.whose === 'opponent' ? 'your opponents have' : 'players have'}`;
    case 'triggeringPlayerPoisonCounters':
      return 'the number of poison counters they have';
    case 'triggeringLifeLostAmount':
      return 'that many';
    case 'triggeringSpellManaValue':
      return "that spell's mana value";
    case 'creaturesDiedThisTurn':
      return `the number of creatures put into ${amount.whose === 'you' ? 'your' : 'all'} graveyard${amount.whose === 'you' ? '' : 's'} from the battlefield this turn`;
    case 'sumBattlefieldCounts':
      return 'the number of matching permanents';
    case 'paidSacrificePower':
      return "the sacrificed creature's power";
    case 'paidSacrificeToughness':
      return "the sacrificed creature's toughness";
    case 'paidDiscardManaValue':
      return "the discarded card's mana value";
    case 'paidRevealManaValue':
      return "the revealed card's mana value";
    case 'paidExilePower':
      return "the exiled card's power";
    case 'destroyedThisResolution':
      return 'the number of permanents destroyed this way';
    case 'sacrificedPermanentPowerThisResolution':
      return "that permanent's power";
    case 'sacrificedPermanentToughnessThisResolution':
      return "that creature's toughness";
    case 'halfTargetLibraryRoundedDown':
      return "half the targeted player's library, rounded down";
    case 'revealedCardManaValueThisResolution':
      return amount.printed === 'thatCard'
        ? "that card's mana value"
        : amount.printed === 'theCard'
          ? "the card's mana value"
          : 'its mana value';
    case 'milledCardManaValueThisResolution':
      return "the milled card's mana value";
    case 'triggeringCounterCount':
      return 'that many';
    case 'chosenXPlus':
      return `X plus ${String(amount.bonus)}`;
    case 'triggeringLifeLossAmount':
      return 'that much life';
    case 'paidTapCountMultiplied':
      return `${String(amount.factor)} times the number of creatures tapped this way`;
    case 'targetPlayersHandSize':
      return "the number of cards in target player's hand";
    case 'tappedCreaturesTargetPlayerControls':
      return 'each tapped creature target player controls';
    case 'targetOpponentHandSize':
      return "the number of cards in target opponent's hand";
    case 'targetPlayerGraveyardSize':
      return "the number of cards in that player's graveyard";
    case 'greatestManaValueControlled':
      return 'the greatest mana value among permanents you control';
    case 'targetManaValue':
      return 'its mana value';
    case 'targetColorCount':
      return 'the number of its colors';
    case 'controllerLifeGainedThisTurn':
      return 'the amount of life you gained this turn';
    case 'minusTargetControllerHandSize':
      return `${String(amount.base)} minus the number of cards in that creature's controller's hand`;
    case 'playerSpeed':
      return 'your speed';
    case 'manaSpentToCast':
      return 'the amount of mana spent to cast this spell';
    case 'colorsOfManaSpentToCast':
      return 'the number of colors of mana spent to cast this spell';
    case 'attackingCreatureCount':
      return 'the number of attacking creatures';
    case 'targetPlayerCardsInHand':
      return "the number of cards in that player's hand";
    case 'twiceChosenX':
      return 'twice X';
    case 'halfTargetLibraryRoundedUp':
      return 'half their library, rounded up';
    case 'thirdOfLifeRoundedUp':
      return 'a third of their life, rounded up';
    default:
      return assertNever(amount, 'computedPhrase');
  }
}

/**
 * Magic's two templates for a quantity, chosen by which one the card has.
 *
 * A numeral goes where a numeral goes. A computed amount does not: "deals 3
 * damage" becomes "deals damage equal to the number of cards exiled this way",
 * which moves the noun and drops the numeral rather than substituting into it.
 * That is why every arm of `renderEffect` that carries an amount has two
 * sentences in it rather than one sentence with a hole — a substitution would
 * print "deals the number of cards exiled this way damage".
 *
 * The one exception is a P/T bonus, where Magic has no "equal to" form and uses
 * the letter convention instead ("gets +X/+X until end of turn, where X is …").
 * `renderPump` below is that arm.
 */
function amountEqualTo(amount: ComputedAmount): string {
  return `equal to ${computedPhrase(amount)}`;
}

/** How a filtered count's card prints it, when it is not "equal to the number of …". */
function printedCount(
  amount: Amount,
  cardName?: string,
): { readonly form: 'forEach' | 'X'; readonly tally: string } | undefined {
  // A creature that dies "for each +1/+1 counter on this creature" has no other printed form.
  if (!isLiteralAmount(amount) && amount.kind === 'sourceCounterCount')
    return { form: 'forEach', tally: `${counterName(amount.counter)} counter on this ${amount.sourceNoun}` };
  if (
    !isLiteralAmount(amount) &&
    amount.kind === 'countZoneCards' &&
    amount.zone === 'hand' &&
    amount.whose === 'you' &&
    amount.printed === 'forEach'
  )
    return { form: 'forEach', tally: 'card in your hand' };
  if (!isLiteralAmount(amount) && amount.kind === 'creaturesDiedThisTurn' && amount.printed === 'forEach')
    return {
      form: 'forEach',
      tally:
        amount.whose === 'you'
          ? 'creature put into your graveyard from the battlefield this turn'
          : 'creature put into a graveyard from the battlefield this turn',
    };
  if (isLiteralAmount(amount) || amount.kind !== 'filteredCount' || amount.printed === undefined)
    return undefined;
  return {
    form: amount.printed,
    tally:
      amount.printed === 'forEach'
        ? permanentTallyPhrase(amount, cardName)
        : computedPhrase(amount, cardName),
  };
}

/**
 * "+X/+X until end of turn, where X is …" — the letter convention, which is the
 * only templating Magic offers for a computed P/T change.
 *
 * `power` and `toughness` are independent `Amount`s, so a pump effect can
 * name two distinct computed kinds — power counting the board, toughness
 * counting a resolution's exiles — now that `ComputedAmount` has more than
 * one member; `seen`/`letters` below is what assigns each distinct kind its
 * own letter rather than collapsing both onto `X`. It stayed written this
 * way, rather than assuming one letter, for exactly this day.
 *
 * A rate is the other templating, and it is a different sentence rather than a
 * different letter: Mutilate prints "All creatures get -1/-1 until end of turn
 * for each Swamp you control", where the numerals on the P/T line are the rate
 * itself and the count is named once, at the end, for the pair. Pushing that
 * through the letter convention would print "get +X/+X … where X is the number
 * of Swamps you control", which is a different card — it says one Swamp is
 * worth one point of power, not one point per Swamp on both halves. So the
 * rate arm returns before `seen` is ever touched.
 */
function renderPump(
  subject: string,
  power: PumpAmount,
  toughness: PumpAmount,
  singular = true,
  keyword?: GrantableKeyword,
  durationFirst = false,
  sourcePowerPhrase = 'its power',
  duration: 'untilEndOfTurn' | 'untilYourNextTurn' = 'untilEndOfTurn',
  additionalKeywords: readonly GrantableKeyword[] = [],
  keywordFirst = false,
  losesAllCreatureTypes = false,
  becomesColor?: Color,
  canBlockAnyNumberThisTurn = false,
): string {
  const colorClause = becomesColor === undefined ? '' : `, becomes ${COLOR_WORDS[becomesColor]},`;
  const rider =
    keyword === undefined
      ? losesAllCreatureTypes
        ? ` and ${singular ? 'loses' : 'lose'} all creature types`
        : ''
      : `${colorClause ? `${colorClause} and` : ' and'} ${singular ? 'gains' : 'gain'} ${joinWithAnd([keyword, ...additionalKeywords].map((word) => GRANTABLE_KEYWORD_PRINT_NAMES[word]))}${losesAllCreatureTypes ? ` and ${singular ? 'loses' : 'lose'} all creature types` : ''}`;
  const verb = singular ? 'gets' : 'get';
  if (isRateAmount(power) || isRateAmount(toughness)) {
    if (!isRateAmount(power) || !isRateAmount(toughness)) {
      throw new Error('a half-rate pump reached renderPump; checkPumpParams should have refused it first');
    }
    if (canonicalJson(power.each) !== canonicalJson(toughness.each)) {
      throw new Error(
        'a pump charged against two different tallies reached renderPump; checkPumpParams should have refused it first',
      );
    }
    if (power.printed === 'X') {
      const pSym = power.rate === 0 ? '+0' : power.rate < 0 ? '-X' : '+X';
      const tSym = toughness.rate === 0 ? (power.rate < 0 ? '-0' : '+0') : toughness.rate < 0 ? '-X' : '+X';
      const mult = Math.abs(power.rate !== 0 ? power.rate : toughness.rate);
      const multPrefix = mult === 2 ? 'twice ' : mult > 2 ? `${String(mult)} times ` : '';
      const countPhrase =
        power.each.kind === 'filteredCount'
          ? computedPhrase(power.each)
          : `the number of ${englishPlural(permanentTallyPhrase(power.each))}`;
      return `${subject} ${verb} ${pSym}/${tSym}${rider} until end of turn, where X is ${multPrefix}${countPhrase}.`;
    }
    const change = `${subject} ${verb} ${formatPtDelta(power.rate, toughness.rate)}`;
    const tally = `for each ${permanentTallyPhrase(power.each)}`;
    return durationFirst
      ? `Until end of turn, ${lowercaseOpening(change)} ${tally}${rider}.`
      : `${change}${rider} until end of turn ${tally}.`;
  }
  if (
    !isLiteralAmount(power) &&
    power.kind === 'targetColorCount' &&
    !isLiteralAmount(toughness) &&
    toughness.kind === 'targetColorCount'
  ) {
    const pMult = power.multiplier ?? 1;
    const tMult = toughness.multiplier ?? 1;
    return `${subject} ${verb} ${formatPtDelta(pMult, tMult)}${rider} until end of turn for each of its colors.`;
  }
  if (durationFirst && isLiteralAmount(power) && isLiteralAmount(toughness)) {
    return `Until end of turn, ${lowercaseOpening(subject)} ${verb} ${formatPtDelta(power, toughness)}${rider}.`;
  }
  if (durationFirst) {
    throw new Error(
      'a duration-first pump without a rate reached renderPump; checkPumpPresentation should have refused it first',
    );
  }
  const letters = ['X', 'Y'] as const;
  const seen: Exclude<PumpAmount, number | RatePer>[] = [];
  const symbol = (amount: Exclude<PumpAmount, RatePer>, partner: Exclude<PumpAmount, RatePer>): string => {
    if (isLiteralAmount(amount)) {
      return isLiteralAmount(partner) ? formatDeltaBeside(amount, partner) : formatDelta(amount);
    }
    const already = seen.findIndex((entry) => {
      if (entry.kind !== amount.kind) return false;
      if (amount.kind === 'countZoneCards' || amount.kind === 'devotion')
        return computedPhrase(entry) === computedPhrase(amount);
      if (
        entry.kind === 'countMatching' &&
        amount.kind === 'countMatching' &&
        (entry.combat || amount.combat)
      )
        return canonicalJson(entry) === canonicalJson(amount);
      return true;
    });
    const index = already === -1 ? seen.push(amount) - 1 : already;
    return `${'negative' in amount ? '-' : '+'}${letters[index] ?? 'X'}`;
  };
  const deltas = `${symbol(power, toughness)}/${symbol(toughness, power)}`;
  const clause = seen
    .filter((entry) => entry.kind !== 'chosenX')
    .map(
      (entry, index) =>
        `${letters[index] ?? 'X'} is ${entry.kind === 'sourcePower' ? sourcePowerPhrase : computedPhrase(entry)}`,
    )
    .join(' and ');
  const where = clause.length === 0 ? '' : `, where ${clause}`;
  const until = duration === 'untilYourNextTurn' ? 'until your next turn' : 'until end of turn';
  const blockTail = canBlockAnyNumberThisTurn ? ' and can block any number of creatures this turn' : '';
  if (duration === 'untilYourNextTurn' && keyword !== undefined) {
    return `Until your next turn, ${lowercaseOpening(subject)} ${verb} ${deltas}${rider}${where}.`;
  }
  if (keywordFirst && keyword !== undefined) {
    const granted = joinWithAnd(
      [keyword, ...additionalKeywords].map((word) => GRANTABLE_KEYWORD_PRINT_NAMES[word]),
    );
    return `${subject} ${singular ? 'gains' : 'gain'} ${granted} and ${verb} ${deltas} ${until}${where}.`;
  }
  return `${subject} ${verb} ${deltas}${rider} ${until}${blockTail}${where}.`;
}

function colorPhrase(colors: readonly Color[]): string {
  if (colors.length === 0) return 'colorless';
  return joinWithAnd(colors.map((color) => COLOR_WORDS[color]));
}

/**
 * "That creature is a black Zombie in addition to its other colors and types."
 *
 * The trailing clause names only the dimensions the grant actually touches, the
 * way the printed cards do: Rise from the Grave adds a color and a subtype and
 * says "colors and types", and a grant that only recolors would print a
 * sentence about types it never changed. Empty grants never reach here —
 * `checkGraveyardArrivalParams` refuses a grant with neither list — so the
 * absent case is the absent field and nothing else.
 *
 * The colors are adjectives and the subtypes are the noun, which is English and
 * also Magic's own order on the card. One indefinite article covers the whole
 * phrase, taken from its first word.
 */
function grantSentence(grant: GraveyardArrivalGrant | undefined): string {
  if (grant === undefined) return '';
  const colors = grant.colors ?? [];
  const subtypes = grant.subtypes ?? [];
  const words = [...colors.map((color) => COLOR_WORDS[color]), ...subtypes];
  const phrase =
    subtypes.length === 0 ? joinWithAnd(words) : `${articleForWord(words[0] ?? '')} ${words.join(' ')}`;
  const dimensions = colors.length === 0 ? 'types' : subtypes.length === 0 ? 'colors' : 'colors and types';
  return ` That creature is ${phrase} in addition to its other ${dimensions}.`;
}

function keywordPhrase(keywords: readonly Keyword[]): string {
  return joinWithAnd(sortKeywords(keywords).map((keyword) => KEYWORD_PRINT_NAMES[keyword]));
}

export function characteristicPowerToughnessSentence(
  characteristic: NonNullable<Card['characteristicPowerToughness']>,
  subject: string,
): string {
  switch (characteristic.kind) {
    case 'creaturesYouControl':
      return `${subject} power and toughness are each equal to the number of creatures you control.`;
    case 'controllerLifeTotal':
      return `${subject} power and toughness are each equal to your life total.`;
    case 'controlledSubtype':
      return `${subject} power and toughness are each equal to the number of ${englishPlural(characteristic.subtype)} you control.`;
    case 'countedStats': {
      const basePhrase = computedPhrase(characteristic.count);
      const scaled = characteristic.multiplier === 2 ? `twice ${basePhrase}` : basePhrase;
      const pOff = characteristic.powerOffset ?? 0;
      const tOff = characteristic.toughnessOffset ?? 0;
      if (characteristic.axes === 'both' && pOff === 0 && tOff > 0) {
        return `${subject} power is equal to ${scaled} and its toughness is equal to that number plus ${tOff}.`;
      }
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      const offset = characteristic.axes === 'toughness' ? tOff : pOff;
      const expr = offset > 0 ? `${offset} plus ${scaled}` : scaled;
      return `${subject} ${stats} equal to ${expr}.`;
    }
    case 'splitCountedStats':
      return `${subject} power is equal to ${computedPhrase(characteristic.power)}.\n${subject} toughness is equal to ${computedPhrase(characteristic.toughness)}.`;
    case 'summedCountedStats':
      return `${subject} power and toughness are each equal to ${computedPhrase(characteristic.counts[0])} plus ${computedPhrase(characteristic.counts[1])}.`;
    case 'sumOfCountedStats': {
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      return `${subject} ${stats} equal to ${characteristic.counts.map((count) => computedPhrase(count)).join(' plus ')}.`;
    }
    case 'domain': {
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      const prefix = characteristic.multiplier === 2 ? 'twice ' : '';
      return `Domain — ${subject} ${stats} equal to ${prefix}the number of basic land types among lands you control.`;
    }
    case 'devotion': {
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      const colorWord = COLOR_WORDS[characteristic.color];
      if (characteristic.printedAbilityWord === 'Chroma') {
        const where =
          characteristic.zone === 'graveyard' ? 'cards in your graveyard' : 'permanents you control';
        return `Chroma — ${subject} ${stats} equal to the number of ${colorWord} mana symbols in the mana costs of ${where}.`;
      }
      return `${subject} ${stats} equal to your devotion to ${colorWord}.`;
    }
    case 'distinctLandNames': {
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      const prefix =
        characteristic.printedAbilityWord !== undefined ? `${characteristic.printedAbilityWord} — ` : '';
      return `${prefix}${subject} ${stats} equal to the number of differently named lands you control.`;
    }
    case 'colorsAmongControlled': {
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      const prefix =
        characteristic.printedAbilityWord !== undefined ? `${characteristic.printedAbilityWord} — ` : '';
      return `${prefix}${subject} ${stats} equal to the number of colors among permanents you control.`;
    }
    case 'greatestManaValueControlled': {
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      const prefix =
        characteristic.printedAbilityWord !== undefined ? `${characteristic.printedAbilityWord} — ` : '';
      const noun = permanentChoiceNoun(characteristic.filter, true);
      return `${prefix}${subject} ${stats} equal to the greatest mana value among ${noun} you control.`;
    }
    case 'totalManaValueOfOtherControlledCreatures':
      return `${subject} power and toughness are each equal to the total mana value of other creatures you control.`;
    case 'graveyardCardTypes': {
      const zone =
        characteristic.whose === 'each'
          ? 'all graveyards'
          : characteristic.whose === 'opponent'
            ? "your opponents' graveyards"
            : 'your graveyard';
      const pOff = characteristic.powerOffset ?? 0;
      const tOff = characteristic.toughnessOffset ?? 0;
      if (characteristic.axes === 'both' && pOff === 0 && tOff > 0) {
        return `${subject} power is equal to the number of card types among cards in ${zone} and its toughness is equal to that number plus ${tOff}.`;
      }
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      const offset = characteristic.axes === 'toughness' ? tOff : pOff;
      const prefix = offset > 0 ? `${offset} plus ` : '';
      return `${subject} ${stats} equal to ${prefix}the number of card types among cards in ${zone}.`;
    }
    case 'maxOpponentHandSize':
      return `${subject} power and toughness are each equal to the number of cards in the hand of the opponent with the most cards in hand.`;
    case 'cardsDrawnThisTurn': {
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      return `${subject} ${stats} equal to the number of cards you've drawn this turn.`;
    }
    case 'controlledPlusOneCounters': {
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      return `${subject} ${stats} equal to the number of +1/+1 counters on creatures you control.`;
    }
    case 'playerSpeed': {
      const stats =
        characteristic.axes === 'both' ? 'power and toughness are each' : `${characteristic.axes} is`;
      return `${subject} ${stats} equal to your speed.`;
    }
    case 'linkedExileTotalStats':
      return `${subject} power is equal to the total power of the exiled cards and its toughness is equal to their total toughness.`;
    case 'halfHighestOpponentLifeRoundedUp':
      return `${subject} power and toughness are each equal to half the highest life total among your opponents, rounded up.`;
    case 'twiceCreaturesYouControl':
      return `${subject} power and toughness are each equal to twice the number of creatures you control.`;
    case 'controlledSubtypePlusGraveyardSubtype':
      return `${subject} power and toughness are each equal to the number of ${englishPlural(characteristic.subtype)} you control plus the number of ${characteristic.subtype} cards in your graveyard.`;
    default:
      return assertNever(characteristic, 'characteristicPowerToughnessSentence');
  }
}

/**
 * What the token *has*, as the creating card prints it.
 *
 * Most token abilities are deliberately absent. Magic names those tokens and
 * leaves their text on the token card; inlining every part token's Fuse ability
 * drove several flagship set cards past the printed-text cap (`mtg-hmb`). A
 * hand-authored token may set `quoteAbilities` when the creating card itself
 * prints the quoted text, as Mitotic Slime does. Keywords remain the compact
 * "with flying" clause in the ordinary form.
 *
 * The name that replaces the dropped text is `tokenReferenceName`'s, which is
 * `tokenCard`'s: the pointer a creating card prints has to be the name on the
 * card it points at, and there is one function deciding what that card is.
 *
 * The returned clause closes the sentence it is appended to, punctuation
 * included.
 */
function keywordAbilityInlineLabel(ability: KeywordAbility): string {
  return keywordAbilityLines([ability]).join(', ').toLowerCase();
}

function tokenHavingClause(token: TokenSpec, plural: boolean, trailing = ''): string {
  const end = `${trailing}.`;
  const printedReminder =
    token.printedKeywordReminder === 'vigilance'
      ? ` (Attacking doesn't cause ${plural ? 'them' : 'it'} to tap.)`
      : token.printedKeywordReminder === 'hexproof'
        ? " (A creature with hexproof can't be the target of spells or abilities your opponents control.)"
        : token.printedKeywordReminder === 'defender'
          ? " (A creature with defender can't attack.)"
          : '';
  if (token.characteristicPowerToughness !== undefined) {
    const quoteAllRules = token.quoteAbilities === true;
    const quoted = [
      ...(quoteAllRules && token.keywords.length > 0 ? [keywordRowText(token.keywords)] : []),
      characteristicPowerToughnessSentence(token.characteristicPowerToughness, "This token's"),
      ...(quoteAllRules ? tokenAbilities(token).map((ability) => renderAbility(ability, 'this token')) : []),
    ].join(' ');
    const inlineKeywords =
      !quoteAllRules && token.keywords.length > 0 ? ` with ${keywordPhrase(token.keywords)}` : '';
    if (token.inlineQuotedAbilities === true)
      return `${inlineKeywords} with "${quoted}"${trailing === '' ? '' : end}${printedReminder}`;
    return `${inlineKeywords}${end} ${plural ? 'They have' : 'It has'} "${quoted}"${printedReminder}`;
  }
  if (token.quoteAbilities === true) {
    if (token.inlineQuotedAbilities === true) {
      const lead = token.keywords.length > 0 ? ` with ${keywordPhrase(token.keywords)} and` : ' with';
      const quoted =
        token.keywords.length > 0
          ? tokenAbilities(token)
              .map((ability) => renderAbility(ability, 'this token'))
              .join(' ')
          : renderTokenOracleText(token);
      return `${lead} "${quoted}"${trailing === '' ? '' : end}${printedReminder}`;
    }
    return `${end} ${plural ? 'They have' : 'It has'} "${renderTokenOracleText(token)}"${printedReminder}`;
  }
  const inlineAbilityNames = (token.keywordAbilities ?? []).map((ability) =>
    keywordAbilityInlineLabel(ability),
  );
  const inlineNames = [
    ...sortKeywords(token.keywords).map((k) => KEYWORD_PRINT_NAMES[k]),
    ...inlineAbilityNames,
  ];
  if (inlineNames.length === 0) return `${end}${printedReminder}`;
  return ` with ${joinWithAnd(inlineNames)}${end}${printedReminder}`;
}

/**
 * "named Trophy Horn", or nothing.
 *
 * Only a token whose text this card no longer prints needs the pointer: a
 * vanilla or keyword-only token is fully described by the phrase in front of it,
 * and "Create a 1/1 white Soldier creature token named Soldier" is noise. A
 * noncreature token is already named by its own clause, which is why this is
 * reached from the creature half alone.
 */
function tokenNameClause(token: TokenSpec): string {
  return tokenAbilities(token).length > 0 && token.quoteAbilities !== true
    ? ` named ${tokenReferenceName(token)}`
    : '';
}

function isPowerstoneToken(token: TokenSpec): boolean {
  const [ability, ...others] = token.abilities ?? [];
  const [effect, ...moreEffects] = ability?.kind === 'activated' ? ability.effects : [];
  return (
    token.name === 'Powerstone' &&
    token.subtypes.join() === 'Powerstone' &&
    token.keywords.length === 0 &&
    token.colors.length === 0 &&
    token.power === undefined &&
    token.quoteAbilities === undefined &&
    others.length === 0 &&
    moreEffects.length === 0 &&
    ability?.kind === 'activated' &&
    ability.cost.tapSelf === true &&
    ability.cost.sacrificeSelf !== true &&
    Object.keys(ability.cost).every(
      (key) => key === 'tapSelf' || key === 'mana' || key === 'sacrificeSelf',
    ) &&
    Object.values(ability.cost.mana).every((value) => value === 0 || value === false) &&
    effect?.kind === 'addMana' &&
    isStaticManaProduces(effect.produces) &&
    effect.produces.join() === 'C' &&
    effect.amount === 1 &&
    effect.spendRestriction === 'notForNonartifactSpells'
  );
}

/**
 * "Create a Trophy Horn token. It's an artifact." — the noncreature
 * half of the primitive.
 *
 * A token with no body is named rather than described: there is no `2/2 white
 * Soldier` phrase to build, so the name carries the identity and a second
 * sentence states the type, which is how Magic prints Treasure, Food and Clue.
 *
 * That second sentence is not in parentheses. It states a rule — what type the
 * token is, and which keywords it has — so it reads as one. The token's printed
 * abilities are not in it; `tokenHavingClause` says why, and the name in the
 * first sentence is the pointer to where they are printed.
 */
function renderNoncreatureTokenClause(count: Amount, token: TokenSpec): string {
  const single = isLiteralAmount(count) && count === 1;
  const noun = single ? 'token' : 'tokens';
  const tapped = token.entersTapped === true ? 'tapped ' : '';
  const sentence = isLiteralAmount(count)
    ? `Create ${single ? (tapped === '' ? articleForWord(token.name) : 'a') : numberWord(count)} ${tapped}${token.name} ${noun}.`
    : `Create a number of ${tapped}${token.name} ${noun} ${amountEqualTo(count)}.`;
  if (isPredefinedArtifactToken(token) || isPowerstoneToken(token)) return sentence;
  const subject = single ? "It's an artifact" : "They're artifacts";
  return `${sentence} ${subject}${tokenHavingClause(token, !single)}`;
}

function renderTokenClause(count: Amount, token: TokenSpec, cardName?: string): string {
  if (!isCreatureTokenSpec(token)) return renderNoncreatureTokenClause(count, token);
  const printed = printedCount(count, cardName);
  // "for each" creates one token per counted permanent, so it prints the singular.
  const plural = printed?.form !== 'forEach' && (!isLiteralAmount(count) || count !== 1);
  const body = [
    ...(token.entersTapped === true ? ['tapped'] : []),
    ...(token.creationPowerToughness !== undefined
      ? ['X/X']
      : token.characteristicPowerToughness === undefined
        ? [`${token.power}/${token.toughness}`]
        : []),
    colorPhrase(token.colors),
    ...token.subtypes,
    ...(token.enchantment === true ? ['enchantment'] : []),
    ...(token.artifact === true ? ['artifact'] : []),
    'creature',
    plural ? 'tokens' : 'token',
  ].join(' ');
  if (token.legendary === true) {
    return `Create ${token.name}, a legendary ${body}${tokenHavingClause(token, false)}`;
  }
  const named = `${body}${tokenNameClause(token)}`;
  if (printed?.form === 'X') {
    return `Create X ${named}${tokenHavingClause(token, true, `, where X is ${printed.tally}`)}`;
  }
  if (!isLiteralAmount(count) && printed === undefined) {
    if (count.kind === 'controllerLifeTotal') {
      return `Create X ${named}, where X is your life total${tokenHavingClause(token, true)}`;
    }
    if (count.kind === 'triggeringDamageAmount' || count.kind === 'triggeringCounterCount') {
      return `Create that many ${named}${tokenHavingClause(token, true)}`;
    }
    if (count.kind === 'chosenX') return `Create X ${named}${tokenHavingClause(token, true)}`;
    if (count.kind === 'paidSacrificeToughness') {
      return `Create X ${named}, where X is the sacrificed creature's toughness${tokenHavingClause(token, true)}`;
    }
    if (count.kind === 'countMatching' || count.kind === 'greatestPowerAmong') {
      return `Create X ${named}${tokenHavingClause(token, true, `, where X is ${computedPhrase(count)}`)}`;
    }
    return `Create a number of ${named} ${amountEqualTo(count)}${tokenHavingClause(token, true)}`;
  }
  const quantity = !plural
    ? token.entersTapped === true
      ? 'a'
      : token.creationPowerToughness !== undefined
        ? 'an'
        : token.characteristicPowerToughness === undefined
          ? articleForNumber(token.power)
          : articleForWord(body)
    : numberWord(count as number);
  const each = printed?.form === 'forEach' ? ` for each ${printed.tally}` : '';
  const tappedAttacking = token.entersTappedAndAttacking === true ? " that's tapped and attacking" : '';
  const greatestToughness =
    token.creationPowerToughness !== undefined &&
    token.creationPowerToughness.kind === 'greatestToughnessYouControl'
      ? ', where X is the greatest toughness among creatures you control'
      : '';
  return `Create ${quantity} ${named}${tokenHavingClause(token, plural, `${tappedAttacking}${each}${greatestToughness}`)}`;
}

/**
 * One printed sentence for a single effect. `cardName` fills CARDNAME slots.
 *
 * `prior` is what the effects printed before this one already established, and
 * it defaults to nothing: a caller rendering one effect on its own has no
 * earlier sentence to refer back to, which is the right answer for a token's
 * one-line ability and for every caller that predates the idea.
 */
/**
 * A `CardFilter`'s exclusions as the one adjective they print as.
 *
 * Returned as a list of at most one string rather than one word per excluded
 * type, because the two joins differ and the caller applies only one of them.
 * Every other list in a card-filter noun phrase joins with "or" — `selectPrinted`
 * matches any of its values, so "an artifact or creature card" is what the
 * filter means — but exclusions are refused *together*: Duress takes a card
 * that is neither a creature nor a land, and Magic writes that conjunction with
 * a comma ("a noncreature, nonland card"). Pre-joining here keeps
 * `cardFilterPhrase` and `searchPluralPhrase` reading one list of lists with one
 * rule, instead of each carrying a special case for this field.
 *
 * The words themselves are `filterAdjectives`' words for the same field on a
 * target filter, deliberately: Bramblecrush and Duress print the same English
 * about the same `CardKind` enum, and a second spelling here would be a second
 * chance for the two to drift.
 */
function excludedCardTypeWords(filter: CardFilter): readonly string[] {
  const excluded = (filter.excludeCardTypes ?? []).map((kind) => `non${kind}`);
  return excluded.length === 0 ? [] : [excluded.join(', ')];
}

function revealedCardPhrase(filter: CardFilter): string {
  if (Object.keys(filter).length === 1 && isPermanentCardTypeList(filter.cardTypes))
    return 'a permanent card';
  if (filter.anyOf !== undefined && Object.keys(filter).length === 1) {
    const words: string[] = [];
    let ok = true;
    for (const alternative of filter.anyOf) {
      const keys = Object.keys(alternative);
      const list = alternative.subtypes ?? alternative.cardTypes;
      if (keys.length !== 1 || list === undefined || list.length === 0) {
        ok = false;
        break;
      }
      words.push(...list);
    }
    if (ok && words.length > 0) {
      const noun = `${joinWithOr(words)} card`;
      return `${articleForWord(noun)} ${noun}`;
    }
  }
  return cardFilterPhrase(filter);
}

/**
 * What a `searchLibrary` filter names, as the noun a card prints: "a basic land
 * card", "a creature card", "a Zombie card", or "a card" when it names nothing.
 *
 * The lists concatenate in Magic's own order — supertype, color, subtype, card
 * type — because that is the order a type line reads once the color adjective
 * is put where a card prints it ("target legendary green creature card"), and
 * a search or graveyard clause quotes a type line. Within a list the words join
 * with "or" (an artifact or creature card), which is what the filter means:
 * `selectPrinted` matches *any* of a list's values, so an "and" would print a
 * promise the kernel does not keep.
 *
 * A color-only filter is the case that has no type word at all and still has to
 * read as English: Revive is "a green card", which falls out of the same
 * concatenation because `articleForWord` is asked about the finished noun
 * phrase rather than about a type.
 *
 * Exclusions sit where `filterAdjectives` puts them — after the supertype and
 * in front of the color — so the two filter renderers order their shared fields
 * the same way and "a noncreature, nonland card" comes out in printed order.
 * No card in this population states an exclusion beside a supertype or a color,
 * so that relative order is a consistency choice rather than a printed fact.
 *
 * This is `countMatchingPhrase`'s sibling and deliberately not a reuse of it.
 * That one drops the card-type word once a subtype is present, because it is
 * counting permanents on a battlefield and "the number of Zombie creatures" is
 * not how Magic says it; a search clause keeps both ("a Zombie creature card")
 * and always ends in "card", because what it is looking through is a library.
 *
 * Exported because a play surface has to print the same restriction this does
 * (`mtg-7mrf`): the lab's discard prompt told a player to choose one card and
 * never said the card had to be noncreature and nonland, so two of the four
 * revealed cards were grayed out for no stated reason. Threading this phrase is
 * the fix rather than assembling a second one there, for the reason the whole
 * file exists — a second spelling of a printed clause is a second chance for
 * the prompt and the card face to disagree.
 */
function filterBoundClause(filter: CardFilter): string {
  const manaValue =
    filter.manaValue !== undefined
      ? `mana value ${filter.manaValue}`
      : filter.minManaValue !== undefined
        ? `mana value ${filter.minManaValue} or greater`
        : filter.maxManaValue === undefined
          ? undefined
          : `mana value ${filter.maxManaValue} or less`;
  const power = filter.maxPower === undefined ? undefined : `power ${filter.maxPower} or less`;
  const clauses = [manaValue, power].filter((clause) => clause !== undefined);
  return clauses.length === 0 ? '' : ` with ${clauses.join(' and ')}`;
}

export function cardFilterPhrase(filter: CardFilter): string {
  if (filter.anyOf !== undefined) {
    return joinWithOr(filter.anyOf.map((alternative) => cardFilterPhrase(alternative)));
  }
  const lists: readonly (readonly string[])[] = [
    filter.supertypes ?? [],
    (filter.excludeSupertypes ?? []).map((word) => `non${word}`),
    excludedCardTypeWords(filter),
    filter.colorless === true ? ['colorless'] : (filter.colors ?? []).map((color) => COLOR_WORDS[color]),
    filter.historic === true ? ['historic'] : [],
    filter.subtypes ?? [],
    filter.cardTypes ?? [],
  ];
  const spoken = lists.filter((list) => list.length > 0).map((list) => joinWithOr([...list]));
  // A bound is a trailing clause, never an adjective, which is why it is
  // appended to the finished noun phrase instead of joining `lists`: Magic
  // prints "a creature card with mana value 3 or less" and never "a mana value
  // 3 or less creature card". It also has to survive the no-type case —
  // "a card with mana value 2 or less" is a printed clause, and returning the
  // bare `'a card'` early would have dropped the whole restriction.
  const bound = filterBoundClause(filter);
  const keywords =
    filter.keywords === undefined
      ? ''
      : ` with ${joinWithOr(filter.keywords.map((keyword) => GRANTABLE_KEYWORD_PRINT_NAMES[keyword]))}`;
  // A name is the other trailing clause, and it goes in front of the bound
  // because Magic prints the identity next to the noun it identifies: "a card
  // named Squadron Hawk", "a creature card named Ashnod's Altar with mana value
  // 3 or less". Like the bound it survives the no-type case, which is the case
  // that matters — a search by name almost never states a type as well, because
  // naming the card has already stated everything the type would.
  const named = filter.names === undefined ? '' : ` named ${joinWithOr([...filter.names])}`;
  if (spoken.length === 0) return `a card${named}${bound}${keywords}`;
  const noun = `${spoken.join(' ')} card`;
  return `${articleForWord(noun)} ${noun}${named}${bound}${keywords}`;
}

/**
 * The plural of a search's noun phrase, with the count in front of it.
 *
 * `cardFilterPhrase` is the singular and takes an article ("a basic land
 * card"); Magic's plural drops the article and takes a numeral instead ("two
 * basic land cards"), so this is a second assembly of the same lists rather
 * than a suffix on the first. Only the head word pluralizes — "basic land
 * cards", never "basics lands cards" — which is `conjunctiveCardTypeNoun`'s
 * rule at a different noun, and here the head is always `card` because a search
 * looks through a library.
 *
 * The `maxManaValue` bound stays a trailing clause for the reason
 * `cardFilterPhrase` states, and it survives the no-type case for the same
 * reason.
 */
function searchPluralPhrase(filter: CardFilter, quantity: string, useAnd: boolean | 'andOr' = false): string {
  const joinList = useAnd === 'andOr' ? joinWithAndOr : useAnd ? joinWithAnd : joinWithOr;
  const colorWords =
    filter.colorless === true ? ['colorless'] : (filter.colors ?? []).map((color) => COLOR_WORDS[color]);
  const excludedWords = excludedCardTypeWords(filter);
  const lists: readonly (readonly string[])[] = [
    filter.supertypes ?? [],
    ...(filter.colorless === true ? [colorWords, excludedWords] : [excludedWords, colorWords]),
    filter.historic === true ? ['historic'] : [],
    filter.subtypes ?? [],
    filter.cardTypes ?? [],
  ];
  const spoken = lists.filter((list) => list.length > 0).map((list) => joinList([...list]));
  const bound = filterBoundClause(filter);
  const named = filter.names === undefined ? '' : ` named ${joinWithOr([...filter.names])}`;
  const keywords =
    filter.keywords === undefined
      ? ''
      : ` with ${joinWithOr(filter.keywords.map((keyword) => GRANTABLE_KEYWORD_PRINT_NAMES[keyword]))}`;
  const noun = spoken.length === 0 ? 'cards' : `${spoken.join(' ')} cards`;
  return `${quantity} ${noun}${named}${bound}${keywords}`;
}

/** A printed-card filter phrased as the class of spells a timing rule permits. */
function spellFilterPhrase(filter: CardFilter): string {
  return searchPluralPhrase(filter, '').trimStart().replace('cards', 'spells');
}

/**
 * CR 701.19's template with its three optional clauses filled in.
 *
 * One function rather than a nested ternary in the arm, because the count is
 * not one substitution: it changes the noun phrase (singular with an article,
 * plural with a numeral), the pronoun that carries into the destination clause
 * ("put it" against "put them"), and — for a computed count — adds a
 * `where X is …` aside between the two. Magic prints all three together, and a
 * one-line arm that got two of them right was the failure worth avoiding.
 *
 * The reveal goes between the search and the move, in printed order, because
 * that is when the kernel performs it: the cards are revealed out of the
 * library and moved afterwards (`answerSearch`).
 *
 * **"Up to"**, on every count above one, and it is the honest wording rather
 * than a house style. The kernel offers the take-nothing answer at every one of
 * a multi-card search's questions, so a card printing "search your library for
 * two Forest cards" (Skyshroud Claim's template, which Magic does print) would
 * promise something the resolution does not enforce. Ranger's Path and M13's
 * mass-ramp sorcery both print "up to", and the line this renders for each is
 * their printed line word for word. The singular keeps its article: "search
 * your library for a card" is how every one-card searcher reads, and unlike a
 * search with a stated quality that unrestricted form is mandatory when the
 * library is nonempty (CR 701.19b).
 */
function renderSearch(effect: Extract<Effect, { kind: 'searchLibrary' }>): string {
  const filterQuotas = effect.filterQuotas;
  if (filterQuotas !== undefined) {
    const descendingInstantValues = filterQuotas.map((quota) =>
      quota.count === 1 &&
      quota.filter.cardTypes?.length === 1 &&
      quota.filter.cardTypes[0] === 'instant' &&
      Object.keys(quota.filter).every((field) => field === 'cardTypes' || field === 'manaValue')
        ? quota.filter.manaValue
        : undefined,
    );
    if (
      effect.destination === 'hand' &&
      effect.reveal === true &&
      descendingInstantValues.length === 3 &&
      descendingInstantValues[0] === 3 &&
      descendingInstantValues[1] === 2 &&
      descendingInstantValues[2] === 1
    ) {
      return 'Search your library for an instant card with mana value 3, reveal it, and put it into your hand. Then repeat this process for instant cards with mana values 2 and 1. Then shuffle.';
    }
    const subjects = filterQuotas.flatMap((quota) =>
      quota.count === 1
        ? [cardFilterPhrase(quota.filter)]
        : [searchPluralPhrase(quota.filter, numberWord(quota.count))],
    );
    const destination =
      typeof effect.destination === 'string' && effect.destination === 'hand'
        ? 'put them into your hand'
        : null;
    if (destination === null) {
      throw new Error('heterogeneous search oracle text currently requires one hand destination');
    }
    const lead = `Search your library for ${joinWithAnd(subjects)}`;
    return effect.reveal === true
      ? `${lead}. Reveal those cards, ${destination}, then shuffle.`
      : `${lead}, ${destination}, then shuffle.`;
  }
  const filter = effect.filter;
  if (filter === undefined) throw new Error('a homogeneous search needs a card filter');
  if (effect.maxManaValueFromChosenX === true && effect.destination === 'battlefield') {
    return `Search your library for ${cardFilterPhrase(filter)} with mana value X or less, put it onto the battlefield, then shuffle.`;
  }
  const count = effect.count ?? 1;
  const single = isLiteralAmount(count) && count === 1 && effect.anyNumber !== true;
  const subject = single
    ? cardFilterPhrase(filter)
    : searchPluralPhrase(
        filter,
        effect.anyNumber === true
          ? 'any number of'
          : `up to ${isLiteralAmount(count) ? numberWord(count) : 'X'}`,
        effect.printedAndOr === true ? 'andOr' : false,
      );
  const where =
    isLiteralAmount(count) || count.kind === 'chosenX' ? '' : `, where X is ${computedPhrase(count)}`;
  const pronoun = single ? 'it' : 'them';
  const moved = effect.printedThatCard === true ? (single ? 'that card' : 'those cards') : pronoun;
  const reveal =
    effect.reveal === true
      ? `, reveal ${typeof effect.destination === 'string' ? pronoun : 'those cards'}`
      : '';
  if (typeof effect.destination !== 'string' && effect.destination.kind === 'oneToHandRestToGraveyard') {
    return `Search your library for ${subject}${where} and reveal them. Put one into your hand and the other into your graveyard. Then shuffle.`;
  }
  if (effect.destination === 'libraryTop' && effect.printedRevealSplit === true) {
    return `Search your library for ${subject}${where} and reveal ${pronoun}. Shuffle and put ${single ? 'that card' : 'those cards'} on top.`;
  }
  if (effect.destination === 'libraryTop') {
    return `Search your library for ${subject}${where}${reveal}, then shuffle and put ${single ? 'that card' : 'those cards'} on top.`;
  }
  const destinationTail = (destination: SearchDestination) =>
    destination === 'hand'
      ? 'into your hand'
      : destination === 'battlefieldTapped'
        ? 'onto the battlefield tapped'
        : destination === 'battlefield'
          ? 'onto the battlefield'
          : destination === 'exile'
            ? 'into exile'
            : destination === 'graveyard'
              ? 'into your graveyard'
              : 'on top of your library';
  const destinationPhrase = (destination: SearchDestination, what: string) =>
    destination === 'exile' ? `exile ${what}` : `put ${what} ${destinationTail(destination)}`;
  if (
    effect.searcher !== undefined &&
    typeof effect.destination === 'string' &&
    effect.destination !== 'sourceLinkedExile'
  ) {
    const onto = destinationTail(effect.destination);
    const their = `search their library for ${subject}`;
    const yours = `search your library for ${subject}`;
    switch (effect.searcher) {
      case 'eachPlayer':
        return `Each player searches their library for ${subject}, puts it ${onto}, then shuffles.`;
      case 'thatPermanentsController':
        return `${effect.printedItsController === true ? 'Its controller' : 'That player'} may ${their}, put ${moved} ${onto}, then shuffle.`;
      case 'thatPermanentsControllerThenYou':
        return `That land's controller may ${their}, put it ${onto}, then shuffle. You may ${yours}, put it ${onto}, then shuffle.`;
      default:
        return assertNever(effect.searcher, 'renderSearch');
    }
  }
  if (
    effect.countIfSpellMastery !== undefined &&
    typeof effect.destination !== 'string' &&
    effect.destination.kind === 'oneAndRest'
  ) {
    const baseCount = isLiteralAmount(count) ? count : 1;
    const masteryCount = effect.countIfSpellMastery;
    const baseWord = numberWord(baseCount);
    const masteryWord = numberWord(masteryCount);
    const basePhrase = searchPluralPhrase(filter, `up to ${baseWord}`);
    const masteryPhrase = searchPluralPhrase(filter, `up to ${masteryWord}`);
    const { one, rest } = effect.destination;
    return (
      `Search your library for ${basePhrase}, reveal those cards, and ${destinationPhrase(one, 'one')} and the rest ${destinationTail(rest)}. Then shuffle.\n` +
      `Spell mastery — If there are two or more instant and/or sorcery cards in your graveyard, search your library for ${masteryPhrase} instead of ${baseWord}.`
    );
  }
  const move =
    effect.destination === 'sourceLinkedExile'
      ? `exile ${pronoun}`
      : typeof effect.destination === 'string'
        ? destinationPhrase(effect.destination, moved)
        : `${destinationPhrase(effect.destination.one, 'one')} and ${
            isLiteralAmount(count) && count === 2 ? 'the other' : 'the rest'
          } ${destinationTail(effect.destination.rest)}`;
  const search = `Search your library for ${subject}${where}${reveal}, ${move}, then shuffle.`;
  return effect.castFoundWithoutManaUntilEndOfTurn === true
    ? `${search} Until end of turn, you may cast those cards without paying their mana costs.`
    : search;
}

export function renderEffect(
  effect: Effect,
  cardName: string,
  prior: PriorMention = NOTHING_SAID,
  sourceKind?: CardKind,
  actualCardName: string = cardName,
): string {
  if (
    (effect.kind === 'gainLife' ||
      effect.kind === 'discardCards' ||
      effect.kind === 'createToken' ||
      effect.kind === 'pumpUntilEndOfTurn' ||
      effect.kind === 'untapPermanent') &&
    effect.onlyIf !== undefined
  ) {
    const { onlyIf, ...base } = effect;
    const lead =
      'abilityWord' in onlyIf && onlyIf.abilityWord !== undefined
        ? `${onlyIf.abilityWord} — `
        : 'printedThen' in onlyIf && onlyIf.printedThen === true
          ? 'Then '
          : '';
    return `${lead}${lead === 'Then ' ? 'if' : 'If'} ${conditionClause(onlyIf.condition)}, ${lowercaseOpening(renderEffect(base as Effect, cardName, prior, sourceKind))}`;
  }
  if (effect.kind === 'drawCards' && effect.onlyIf !== undefined) {
    const { onlyIf, ...base } = effect;
    const text = renderEffect(base as Effect, cardName, prior, sourceKind);
    return onlyIf.printedConditionFirst === true
      ? `If ${conditionClause(onlyIf.condition)}, ${lowercaseOpening(text)}`
      : `${text.slice(0, -1)} if ${conditionClause(onlyIf.condition)}.`;
  }
  if (effect.kind === 'loseLife' && effect.unless !== undefined) {
    const { unless, ...base } = effect;
    const text = renderEffect(base as Effect, cardName, prior, sourceKind);
    return `${text.slice(0, -1)} unless ${conditionClause(unless.condition)}.`;
  }
  if (effect.kind === 'dealDamage' && effect.onlyIfExiledCardNotCast === true) {
    const { onlyIfExiledCardNotCast: _rider, ...base } = effect;
    const text = renderEffect(base as Effect, cardName, prior, sourceKind);
    const named = text.startsWith(cardName.split(',')[0] ?? cardName);
    return `If you don't, ${named ? text : lowercaseOpening(text)}`;
  }
  if (
    (effect.kind === 'dealDamage' ||
      effect.kind === 'gainLife' ||
      effect.kind === 'pumpUntilEndOfTurn' ||
      effect.kind === 'putCounters' ||
      effect.kind === 'drawCards' ||
      effect.kind === 'createToken' ||
      effect.kind === 'destroyPermanent') &&
    effect.insteadIf !== undefined
  ) {
    const { insteadIf, ...base } = effect;
    const first = renderEffect(base as Effect, cardName, prior, sourceKind);
    const lead = insteadIf.abilityWord === undefined ? '' : `${insteadIf.abilityWord} — `;
    const compose = (result: string): string => {
      const body = result.replace(/\.$/, '');
      const condition = conditionClause(insteadIf.condition);
      const sep = insteadIf.printedSameParagraph === true ? ' ' : '\n';
      if (insteadIf.printedConditionFirst === true) {
        const lowered = body.replace(/^(That|You|Put|Draw|Create)\b/, (word) => word.toLowerCase());
        return `${first}${sep}${lead}If ${condition}, ${lowered} instead.`;
      }
      return `${first}${sep}${lead}${body} instead if ${condition}.`;
    };
    if ('ifManaValueAtMost' in insteadIf) {
      return compose(
        `Destroy that creature if it has mana value ${String(insteadIf.ifManaValueAtMost)} or less`,
      );
    }
    if ('power' in insteadIf && effect.kind === 'pumpUntilEndOfTurn') {
      return compose(renderPump('That creature', insteadIf.power, insteadIf.toughness, true, effect.keyword));
    }
    if ('count' in insteadIf) {
      if (effect.kind === 'putCounters') {
        return compose(
          `Put ${isLiteralAmount(insteadIf.count) ? counterPhrase(effect.counter, insteadIf.count) : `a number of ${counterName(effect.counter)} counters`} on that creature`,
        );
      }
      if (effect.kind === 'drawCards' && isLiteralAmount(insteadIf.count)) {
        return compose(
          `${effect.target.kind === 'noTarget' ? 'Draw' : 'That player draws'} ${numberWord(insteadIf.count)} cards`,
        );
      }
      if (effect.kind === 'createToken' && isLiteralAmount(insteadIf.count)) {
        return compose(`Create ${numberWord(insteadIf.count)} of those tokens`);
      }
      return first;
    }
    if (!('amount' in insteadIf)) return first;
    if (effect.kind === 'dealDamage') {
      const source = damageSourcePhrase(effect, cardName, sourceKind);
      const amount = insteadIf.amount;
      const amountText = isLiteralAmount(amount)
        ? `${String(amount)} damage`
        : amount.kind === 'chosenXPlus'
          ? `X plus ${String(amount.bonus)} damage`
          : `damage ${amountEqualTo(amount)}`;
      if (insteadIf.preventable === false) {
        const condition = conditionClause(insteadIf.condition);
        return `${first}\n${lead}If ${condition}, instead ${source} deals ${amountText} to that permanent or player and the damage can't be prevented.`;
      }
      if (insteadIf.condition.kind === 'targetHasCounter') {
        const condition = conditionClause(insteadIf.condition);
        return `${first} If ${condition}, ${source} deals ${amountText} to it instead.`;
      }
      return compose(`${source} deals ${amountText}`);
    }
    if (effect.kind !== 'gainLife') return first;
    const life = isLiteralAmount(insteadIf.amount)
      ? `${String(insteadIf.amount)} life`
      : `life ${amountEqualTo(insteadIf.amount)}`;
    const gainer = effect.target.kind === 'noTarget' ? 'You gain' : 'That player gains';
    return compose(`${gainer} ${life}`);
  }
  const who = (target: TargetSpec): string =>
    target.kind === 'selfPermanent' && cardName.startsWith('this ')
      ? cardName
      : target.kind === 'targetCreatureYouControl' &&
          target.filter?.allCardTypes?.length === 2 &&
          target.filter.allCardTypes.includes('artifact') &&
          target.filter.allCardTypes.includes('creature') &&
          target.count === undefined &&
          target.anyNumber !== true
        ? 'target artifact creature you control'
        : target.kind === 'selfPermanent' && sourceKind === 'enchantment'
          ? effect.kind === 'putCounters' && effect.counter === 'lore'
            ? 'this enchantment'
            : 'this Aura'
          : target.kind === 'selfPermanent' &&
              sourceKind === 'planeswalker' &&
              effect.kind === 'putCounters' &&
              effect.counter === 'loyalty' &&
              effect.scope === undefined
            ? cardName
            : target.kind === 'selfPermanent' && sourceKind === 'creature' && effect.kind === 'returnToHand'
              ? 'this creature'
              : target.kind === 'selfPermanent' &&
                  sourceKind === undefined &&
                  effect.kind === 'destroyPermanent'
                ? cardName
                : targetPhrase(target, prior.samePlayerNamed);
  if (isFamilyEffect(effect))
    return renderFamilyEffect(effect, {
      cardName,
      sourceKind,
      who,
      cardFilterPhrase,
      conditionPhrase: (condition) => conditionClause(condition),
    });
  switch (effect.kind) {
    // "deals 3 damage to X" and "deals damage to X equal to N" are two
    // sentences, not one with a hole: the numeral's slot disappears when the
    // quantity is computed. Every amount-bearing arm below is written twice for
    // that reason, and the second wording is Magic's.
    // `scope` changes only the noun phrase after "to", and it takes the
    // distributive singular: damage is dealt to each member (CR 120.3), so
    // Magic prints "deals 3 damage to each creature target opponent controls"
    // and never "to all creatures".
    case 'dealDamage': {
      if (!isLiteralAmount(effect.amount) && effect.amount.kind === 'targetPlayersHandSize') {
        const subject = cardName.includes(',') ? cardName.slice(0, cardName.indexOf(',')) : cardName;
        return `${subject} deals damage equal to the number of cards in target player's hand to that player.`;
      }
      if (effect.source === 'thatCreature') {
        return `That creature deals damage equal to its power to ${effect.printedPronoun ?? who(effect.target)}.`;
      }
      if (effect.eachScopedPermanentDealsToItsController === true) {
        const subject =
          effect.scope === undefined
            ? 'Each permanent'
            : capitalize(EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter));
        return isLiteralAmount(effect.amount)
          ? `${subject} deals ${String(effect.amount)} damage to its controller.`
          : `${subject} deals damage to its controller ${amountEqualTo(effect.amount)}.`;
      }
      if (
        effect.sourceIsTriggeringCreature === true &&
        !isLiteralAmount(effect.amount) &&
        effect.amount.kind === 'triggeringCreaturePower'
      ) {
        return `It deals damage equal to its power to ${who(effect.target)}.`;
      }
      const damageSource = damageSourcePhrase(effect, cardName, sourceKind);
      const withLinkedDeathReplacement = (text: string): string =>
        effect.exileDamagedCreatureIfItWouldDieThisTurn === true
          ? `${text} If a creature dealt damage this way would die this turn, exile it instead.`
          : effect.exileTargetCreatureIfItWouldDieThisTurn === true
            ? `${text} If that creature would die this turn, exile it instead.`
            : text;
      if (effect.division !== undefined) {
        const recipients =
          effect.division.kind === 'each'
            ? `to each of ${who(effect.target)}`
            : effect.division.kind === 'evenlyRoundedDown'
              ? 'divided evenly, rounded down, among any number of targets'
              : `divided as you choose among ${
                  targetsAnyNumber(effect.target) && effect.target.kind === 'targetCreatureOpponentControls'
                    ? 'any number of target creatures your opponents control'
                    : targetsAnyNumber(effect.target) && effect.target.kind === 'targetCreature'
                      ? 'any number of target creatures'
                      : who(effect.target)
                }`;
        const amount = isLiteralAmount(effect.amount) ? String(effect.amount) : 'X';
        const retaliation =
          effect.eachTargetDealsPowerToSource === true
            ? ` Each of those creatures deals damage equal to its power to ${damageSource}.`
            : '';
        const cantBlock =
          effect.cantBlockThisTurn === true ? " Creatures dealt damage this way can't block this turn." : '';
        return `${withLinkedDeathReplacement(`${damageSource} deals ${amount} damage ${recipients}.`)}${retaliation}${cantBlock}`;
      }
      const primaryPermanentRecipient =
        effect.scope === undefined
          ? undefined
          : (effect.excludeSource === true
              ? EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter).replace(
                  /^each /u,
                  'each other ',
                )
              : effect.excludeSubtypes !== undefined && effect.excludeSubtypes.length > 0
                ? EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter).replace(
                    /^each /u,
                    `each ${effect.excludeSubtypes.map((s) => `non-${s}`).join(', ')} `,
                  )
                : EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter)
            ).replace(
              effect.printedSubtypeCreatures === true && effect.scopeFilter?.subtypes?.length === 1
                ? new RegExp(`^each (other )?${effect.scopeFilter.subtypes[0]!}`, 'u')
                : /$^/u,
              `each $1${effect.scopeFilter?.subtypes?.[0] ?? ''} creature`,
            );
      const additionalPermanentRecipient =
        effect.scope === undefined || effect.additionalScopeFilter === undefined
          ? undefined
          : EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.additionalScopeFilter);
      const permanentRecipient =
        primaryPermanentRecipient === undefined
          ? undefined
          : additionalPermanentRecipient === undefined
            ? primaryPermanentRecipient
            : `${primaryPermanentRecipient} and ${additionalPermanentRecipient}`;
      const playerRecipient =
        effect.players === undefined ? undefined : PLAYER_SCOPE_PHRASES[effect.players].toLowerCase();
      const recipient =
        permanentRecipient === undefined
          ? (playerRecipient ??
            (effect.opponentPlayerOrPlaneswalkerOnly === true
              ? 'target opponent or planeswalker'
              : who(effect.target)))
          : playerRecipient === undefined
            ? permanentRecipient
            : `${permanentRecipient} and ${playerRecipient}`;
      if (!isLiteralAmount(effect.amount) && effect.amount.kind === 'chosenX') {
        const damage = `${damageSource} deals X damage to ${recipient}.`;
        return withLinkedDeathReplacement(
          effect.preventable === false ? `${damage} The damage can't be prevented.` : damage,
        );
      }
      if (effect.scopeAmount !== undefined && primaryPermanentRecipient !== undefined) {
        const group = `each ${scopeNoun(effect.scopeFilter, false)} that player or that planeswalker's controller controls`;
        const first = isLiteralAmount(effect.amount) ? String(effect.amount) : 'X';
        const second = isLiteralAmount(effect.scopeAmount) ? String(effect.scopeAmount) : 'X';
        const damage = `${damageSource} deals ${first} damage to ${who(effect.target)} and ${second} damage to ${group}.`;
        return withLinkedDeathReplacement(
          effect.tapScopeGroup === true ? `${damage} Tap those creatures.` : damage,
        );
      }
      const damage = isLiteralAmount(effect.amount)
        ? `${damageSource} deals ${effect.amount} damage to ${recipient}.`
        : effect.amount.kind === 'paidRevealManaValue'
          ? `${damageSource} deals X damage to ${recipient}, where X is ${computedPhrase(effect.amount)}.`
          : effect.amount.kind === 'paidSacrificePower' ||
              effect.amount.kind === 'sourcePower' ||
              effect.amount.kind === 'sourceToughness'
            ? `${damageSource} deals damage ${amountEqualTo(effect.amount)} to ${recipient}.`
            : `${damageSource} deals damage to ${recipient} ${amountEqualTo(effect.amount)}.`;
      const withPrevention =
        effect.preventable === false ? `${damage} The damage can't be prevented.` : damage;
      const withOnlyIf =
        effect.onlyIf === undefined
          ? withPrevention
          : `${effect.onlyIf.abilityWord ? `${effect.onlyIf.abilityWord} — ` : ''}If ${conditionClause(effect.onlyIf.condition)}, ${
              effect.onlyIf.printedAlso === true
                ? withPrevention.replace(' deals ', ' also deals ')
                : withPrevention
            }`;
      const base = withLinkedDeathReplacement(
        effect.tapScopeGroup === true ? `${withOnlyIf} Tap those creatures.` : withOnlyIf,
      );
      if (effect.onlyIfDiscardedColor !== undefined) {
        return `Discard a card. If a ${COLOR_WORDS[effect.onlyIfDiscardedColor]} card is discarded this way, ${base}`;
      }
      return base;
    }
    // The plural group phrase, not the distributive one: destruction is a
    // single action taken on a set (CR 701.7b destroys them simultaneously),
    // and Magic's wording follows — "Destroy all creatures target player
    // controls", never "each creature".
    case 'destroyPermanent': {
      if (effect.controllerLibraryFollowup === 'revealUntilLandToGraveyard') {
        return `Destroy ${who(effect.target)}. Its controller reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard.`;
      }
      if (effect.controllerLibraryFollowup === 'revealUntilCreatureToBattlefield') {
        return `Destroy ${who(effect.target)}.${effect.noRegenerate === true ? " It can't be regenerated." : ''} Its controller reveals cards from the top of their library until they reveal a creature card. The player puts that card onto the battlefield, then shuffles all other cards revealed this way into their library.`;
      }
      const controllerDamage =
        effect.dealDamageToController === undefined
          ? ''
          : ` ${cardName} deals ${String(effect.dealDamageToController)} damage to that ${
              effect.target.kind === 'targetPermanent' &&
              effect.target.filter?.subtypes !== undefined &&
              effect.target.filter.cardTypes === undefined
                ? 'land'
                : 'permanent'
            }'s controller.`;
      if (effect.scope === undefined) {
        const noRegen =
          effect.noRegenerate === true
            ? effect.printedThatCreatureCantBeRegenerated === true
              ? " That creature can't be regenerated."
              : " It can't be regenerated."
            : '';
        return `Destroy ${who(effect.target)}${effect.ifManaValueAtMost === undefined ? '' : ` if it has mana value ${String(effect.ifManaValueAtMost)} or less`}.${noRegen}${controllerDamage}`;
      }
      if (
        effect.printedYouDontControl === true &&
        effect.scope === 'permanentsOpponentsControl' &&
        effect.scopeFilter?.cardTypes?.length === 2 &&
        effect.scopeFilter.cardTypes[0] === 'creature' &&
        effect.scopeFilter.cardTypes[1] === 'planeswalker'
      ) {
        return `Destroy all creatures you don't control and all planeswalkers you don't control.${effect.noRegenerate === true ? " They can't be regenerated." : ''}${controllerDamage}`;
      }
      const baseDestroyGroup =
        effect.printedYouDontControl === true
          ? subjectGroupPhrase(
              effect.scope,
              who(effect.target),
              prior,
              effect.scopeFilter,
              undefined,
              effect.printedYouDontControl,
            )
          : EFFECT_SCOPE_PHRASES[effect.scope](who(effect.target), prior, effect.scopeFilter);
      const destroyGroup =
        effect.excludeSubtypes !== undefined && effect.excludeSubtypes.length > 0
          ? baseDestroyGroup.replace(
              /^all /u,
              `all ${effect.excludeSubtypes.map((subtype) => `non-${subtype}`).join(', ')} `,
            )
          : baseDestroyGroup;
      return `Destroy ${destroyGroup}${
        effect.excludeSource === true
          ? ` other than ${sourceKind === 'artifact' && cardName !== undefined ? 'this Equipment' : selfPermanentPhrase(cardName, sourceKind)}`
          : ''
      }.${effect.noRegenerate === true ? " They can't be regenerated." : ''}${controllerDamage}`;
    }
    case 'destroyAttachedPermanents':
      return `Destroy all ${permanentChoiceNoun(effect.filter, true)} attached to ${who(effect.target)}.`;
    // Two sentences from one primitive, and Magic prints them differently
    // enough that a shared template would be wrong: the scoped form has no
    // "target creature" in it at all, because the creatures are not targets.
    case 'exileTarget': {
      if (effect.scope === undefined) {
        if (effect.creatureBattlefieldOrGraveyard === true) {
          return 'Exile up to three other target creatures from the battlefield and/or creature cards from graveyards.';
        }
        if (effect.sameNameCohort !== undefined) {
          return `Exile ${who(effect.target)} not named ${effect.sameNameCohort.excludedName} and all other permanents with the same name as that permanent.`;
        }
        if (effect.returnWhenSourceLeaves === true) {
          const reminder =
            effect.printedReturnReminder === true
              ? " (That creature returns under its owner's control.)"
              : '';
          const exileUntil = `Exile ${who(effect.target)} until ${cardName} leaves the battlefield.${reminder}`;
          return effect.mayCastWhileExiledWithAnyMana === true
            ? `${exileUntil} You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell.`
            : exileUntil;
        }
        const exile = `Exile ${who(effect.target)}.`;
        if (effect.ifExiledCardType !== undefined) {
          const { creatureGainLife, noncreatureSelfPump } = effect.ifExiledCardType;
          const sign = (n: number) => (n >= 0 ? `+${String(n)}` : String(n));
          return `${exile} If a creature card is exiled this way, you gain ${String(creatureGainLife)} life. If a noncreature card is exiled this way, ${cardName} gets ${sign(noncreatureSelfPump.power)}/${sign(noncreatureSelfPump.toughness)} until end of turn.`;
        }
        if (effect.returnAtNextEndStep === undefined) return exile;
        if (effect.returnAtNextEndStep.under === 'controller') {
          return `${exile} Return it to the battlefield under your control at the beginning of the next end step.`;
        }
        return 'tapped' in effect.returnAtNextEndStep && effect.returnAtNextEndStep.tapped
          ? `${exile} At the beginning of the next end step, return it to the battlefield tapped under its owner's control.`
          : `${exile} Return it to the battlefield under its owner's control at the beginning of the next end step.`;
      }
      if (effect.returnEachAtNextEndStep === true) {
        return `Exile ${EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter)}. Return those cards to the battlefield under their owner's control at the beginning of the next end step.`;
      }
      if (effect.printedEach === true) {
        return `Exile ${EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter)}.`;
      }
      const group = EFFECT_SCOPE_PHRASES[effect.scope](who(effect.target), prior, effect.scopeFilter);
      return `Exile ${isSpaceScope(effect.scope) && effect.scope !== 'allPermanents' ? `all ${group}` : group}.`;
    }
    // Plural again, and for the reason destroy is: one continuous effect over a
    // group, so the subject of "get" is the group. "All creatures target player
    // controls get +3/+3 until end of turn" is the sentence, and `renderPump`
    // needs no arm of its own to print it — only a different subject.
    case 'pumpUntilEndOfTurn': {
      const sourcePower = [effect.power, effect.toughness].some(
        (amount) => !isLiteralAmount(amount) && amount.kind === 'sourcePower',
      );
      const self = effect.target.kind === 'selfPermanent' || effect.target.kind === 'selfCreature';
      // A counted target slot is plural and distributive: Oracle prints "Up to two target
      // creatures each get +2/+2", with the `each` after the whole noun phrase.
      const plural =
        effect.scope === undefined &&
        isMultipleTargetSpec(effect.target) &&
        (targetsAnyNumber(effect.target) || (targetCountOf(effect.target) ?? 1) > 1);
      return renderPump(
        capitalize(
          effect.scope === undefined
            ? self && (sourcePower || cardName === 'this token')
              ? cardName
              : `${targetsAnyNumber(effect.target) ? 'any number of target creatures' : who(effect.target)}${plural ? ' each' : ''}`
            : effect.printedSubject === 'thoseCreatures'
              ? 'those creatures'
              : effect.printedEach === true &&
                  effect.scope === 'permanentsYouControl' &&
                  effect.scopeFilter?.cardTypes?.length === 1 &&
                  effect.scopeFilter.cardTypes[0] === 'creature'
                ? `${effect.excludeSource === true ? 'each other ' : 'each '}creature you control`
                : `${effect.excludeSource === true ? 'other ' : ''}${subjectGroupPhrase(effect.scope, who(effect.target), prior, effect.scopeFilter, effect.printedSubtypeCreatures, effect.printedYouDontControl)}`,
        ),
        effect.power,
        effect.toughness,
        (effect.scope === undefined && !plural) || effect.printedEach === true,
        effect.keyword,
        effect.printedDurationFirst === true,
        self ? 'its power' : `${cardName}'s power`,
        effect.duration === 'untilYourNextTurn' ? 'untilYourNextTurn' : 'untilEndOfTurn',
        effect.additionalKeywords,
        effect.printedKeywordFirst === true,
        effect.losesAllCreatureTypes === true,
        effect.becomesColor,
        effect.canBlockAnyNumberThisTurn === true,
      );
    }
    case 'drawCards': {
      if (!isLiteralAmount(effect.count) && effect.count.kind === 'tappedCreaturesTargetPlayerControls') {
        return 'Draw a card for each tapped creature target player controls.';
      }
      const printed = printedCount(effect.count);
      const additionalWord = effect.printedAdditional === true ? 'additional ' : '';
      const cards = printed
        ? printed.form === 'forEach'
          ? `a card for each ${printed.tally}`
          : `X cards, where X is ${printed.tally}`
        : isLiteralAmount(effect.count)
          ? effect.count === 1
            ? `${additionalWord ? 'an additional ' : 'a '}card`
            : `${numberWord(effect.count)} ${additionalWord}cards`
          : effect.count.kind === 'countMatching' && effect.count.combat === 'attacking'
            ? `a card for each ${permanentTallyPhrase(effect.count)}`
            : effect.printedForEach === true && effect.count.kind === 'filteredCount'
              ? `a card for each ${permanentTallyPhrase(effect.count)}`
              : `${effect.printedEqualTo === true ? '' : 'a number of '}cards ${amountEqualTo(effect.count)}`;
      // `players` replaces the subject outright rather than qualifying it: the
      // draw is no longer aimed at anybody, so the `target` the schema still
      // carries prints nothing. `checkPlayerSweep` is what keeps that from
      // being a silent drop — a sweep alongside a real target is refused before
      // it reaches here, so the only target this arm ever discards is
      // `noTarget`.
      if (effect.players !== undefined) return `${PLAYER_SCOPE_PHRASES[effect.players]} draws ${cards}.`;
      if (targetsAnyNumber(effect.target)) {
        return `Any number of target players each draw ${cards}.`;
      }
      return effect.target.kind === 'noTarget'
        ? `${effect.printedYou === true ? 'You draw' : 'Draw'} ${cards}.`
        : `${capitalize(who(effect.target))} draws ${cards}.`;
    }
    case 'gainLife': {
      const life =
        effect.amountFrom === 'thatPlayersHandSize'
          ? "life equal to the number of cards in that player's hand"
          : effect.amountFrom === 'twiceControlledArtifacts'
            ? 'X life, where X is twice the number of artifacts you control'
            : effect.amountFrom === 'attackingCreatureCount'
              ? 'life equal to the number of attacking creatures'
              : isLiteralAmount(effect.amount)
                ? `${effect.amount} life`
                : effect.amount.kind === 'triggeringDamageAmount'
                  ? 'that much life'
                  : effect.amount.kind === 'twiceChosenX'
                    ? 'twice X life'
                    : isRateAmount(effect.amount)
                      ? `${effect.amount.rate} life for each ${permanentTallyPhrase(effect.amount.each)}`
                      : printedCount(effect.amount)?.form === 'forEach'
                        ? `1 life for each ${printedCount(effect.amount)!.tally}`
                        : effect.amount.kind === 'countMatching' && effect.amount.combat === 'attacking'
                          ? `1 life for each ${permanentTallyPhrase(effect.amount)}`
                          : `life ${amountEqualTo(effect.amount)}`;
      if (targetsAnyNumber(effect.target)) {
        return `Any number of target players each gain ${life}.`;
      }
      if (effect.onlyIfCounterRemovedThisResolution === true) {
        return effect.target.kind === 'noTarget'
          ? `If you do, you gain ${life}.`
          : `If you do, ${who(effect.target)} gains ${life}.`;
      }
      if (effect.onlyIfTargetHadSubtype !== undefined) {
        return effect.target.kind === 'noTarget'
          ? `If that creature was ${withArticle(effect.onlyIfTargetHadSubtype)}, you gain ${life}.`
          : `If that creature was ${withArticle(effect.onlyIfTargetHadSubtype)}, ${who(effect.target)} gains ${life}.`;
      }
      return effect.target.kind === 'noTarget'
        ? `You gain ${life}.`
        : `${capitalize(who(effect.target))} gains ${life}.`;
    }
    // The filter is an adjective in front of "spell" rather than a replacement
    // for it, which is the one place a `TargetFilter` prints differently from
    // the battlefield side: "counter target creature spell" keeps the noun
    // because the object is a spell that happens to be a creature spell, while
    // "destroy target artifact" drops it because the object is the artifact.
    case 'counterSpell': {
      const sentence =
        effect.maxManaValueFromCount !== undefined
          ? `Counter target spell with mana value X or less, where X is ${computedPhrase(effect.maxManaValueFromCount)}.`
          : `Counter target ${spellFilterWords(effect.spellFilter ?? null)}spell${spellFilterBound(effect.spellFilter)}${
              'spellSelection' in effect && effect.spellSelection === 'targetSpellYouDontControl'
                ? " you don't control"
                : ''
            }${effect.spellFilter?.targetsYou === true ? ' that targets you' : ''}${effect.onlyIfControllerPoisoned === true ? ' if its controller is poisoned' : ''}.`;
      const counter =
        effect.unlessCost === undefined
          ? sentence
          : 'kind' in effect.unlessCost
            ? `${sentence.slice(0, -1)} unless its controller pays {X}.`
            : withUnlessClause(sentence, { payer: 'targetController', cost: effect.unlessCost });
      const withDestination =
        effect.destination === 'exile'
          ? `${counter} If that spell is countered this way, exile it instead of putting it into its owner's graveyard.${
              effect.castExiledWithoutPayingManaCost === true
                ? ' You may cast that card without paying its mana cost for as long as it remains exiled.'
                : ''
            }`
          : effect.destination === 'ownerHand'
            ? `${counter} If that spell is countered this way, put it into its owner's hand instead of into that player's graveyard.`
            : counter;
      const withCopy =
        effect.mayCopyCounteredIfCondition === undefined
          ? withDestination
          : `${withDestination}\n${effect.mayCopyCounteredIfCondition.abilityWord ? `${effect.mayCopyCounteredIfCondition.abilityWord} — ` : ''}If ${conditionClause(effect.mayCopyCounteredIfCondition.condition)}, you may copy the spell countered this way. You may choose new targets for the copy.`;
      const withUnconditional =
        effect.unconditionalIf === undefined
          ? withCopy
          : `${withCopy}\n${effect.unconditionalIf.abilityWord ? `${effect.unconditionalIf.abilityWord} — ` : ''}If ${conditionClause(effect.unconditionalIf.condition)}, counter that spell instead.`;
      if (effect.dealXDamageToController === true) {
        return `${withUnconditional} ${cardName} deals X damage to that spell's controller.`;
      }
      if (effect.controllerMills !== undefined) {
        const cards =
          effect.controllerMills === 1
            ? 'a card'
            : `${numberWord(effect.controllerMills)} ${pluralize('card', effect.controllerMills)}`;
        return `${withUnconditional} Its controller mills ${cards}.`;
      }
      if (effect.controllerLosesLife !== undefined) {
        return `${withUnconditional} Its controller loses ${String(effect.controllerLosesLife)} life.`;
      }
      if (effect.controllerDiscards !== undefined) {
        const cards =
          effect.controllerDiscards === 1
            ? 'a card'
            : `${numberWord(effect.controllerDiscards)} ${pluralize('card', effect.controllerDiscards)}`;
        return `${withUnconditional} That player discards ${cards}.`;
      }
      if (effect.createTreasuresEqualToManaValue === true) {
        const reminder =
          effect.printedTreasureReminder === true
            ? ' (They\'re artifacts with "{T}, Sacrifice this token: Add one mana of any color.")'
            : '';
        return `${withUnconditional} Create X Treasure tokens, where X is that spell's mana value.${reminder}`;
      }
      return effect.dealDamageToControllerEqualToSpellPower === true
        ? `${withUnconditional} ${cardName} deals damage equal to that spell's power to its controller.`
        : withUnconditional;
    }
    case 'changeSpellTargets':
      return `You may choose new targets for target ${spellFilterWords(effect.spellFilter ?? null)}spell${spellFilterBound(effect.spellFilter)}.`;
    case 'changeTargetToSelf':
      return `Change a target of target spell or ability to ${selfPermanentPhrase(cardName, sourceKind)}.`;
    case 'extraLandPlayThisTurn': {
      const count = effect.count ?? 1;
      return count === 1
        ? 'You may play an additional land this turn.'
        : `You may play ${numberWord(count)} additional lands this turn.`;
    }
    case 'copySpell': {
      const target = `${spellFilterWords(effect.spellFilter ?? null)}spell${effect.spellSelection === 'targetSpellYouControl' ? ' you control' : ''}${spellFilterBound(effect.spellFilter)}`;
      if (effect.spellSelection === 'controllerCopies') {
        return `The controller of target ${target} copies it. That player may choose new targets for the copy.`;
      }
      if (effect.insteadIfCopies !== undefined) {
        return `Copy target ${target}. If ${conditionClause(effect.insteadIfCopies.condition)}, copy that spell twice instead. You may choose new targets for the copies.`;
      }
      return effect.copies === 2
        ? `Copy target ${target} twice. You may choose new targets for the copies.`
        : `Copy target ${target}. You may choose new targets for the copy.`;
    }
    case 'copyNextInstantOrSorceryThisTurn': {
      const base =
        effect.additionalTime === true
          ? 'when you next cast an instant or sorcery spell this turn, copy that spell an additional time. You may choose new targets for the copy.'
          : 'When you next cast an instant or sorcery spell this turn, copy that spell. You may choose new targets for the copy.';
      if (effect.onlyIf === undefined) return capitalize(base);
      const prefix = effect.onlyIf.abilityWord ? `${effect.onlyIf.abilityWord} — ` : '';
      return `${prefix}If ${conditionClause(effect.onlyIf.condition)}, ${base}`;
    }
    // CR 701.16a's action, in Magic's own words. "Their" rather than "his or
    // her": the current templating, and the only pronoun that works when the
    // subject is "target opponent".
    case 'revealHand':
      return `${capitalize(who(effect.target))} reveals their hand.`;
    case 'revealRandomCardFromHand':
      return `${capitalize(who(effect.target))} reveals a card at random from their hand.`;
    case 'playRandomHandCardWithoutPayingManaCost':
      return `${capitalize(who(effect.target))} reveals a card at random from their hand. If it's a land card, the player puts it onto the battlefield. Otherwise, the player casts it without paying its mana cost if able.`;
    case 'scry': {
      const base =
        effect.ifPriorTargetManaValueAtMost === undefined
          ? `Scry ${String(effect.count)}.`
          : `If its mana value was ${String(effect.ifPriorTargetManaValueAtMost)} or less, scry ${String(effect.count)}.`;
      if (effect.onlyIf === undefined) return base;
      if (effect.onlyIf.abilityWord !== undefined) {
        return `${effect.onlyIf.abilityWord} — If ${conditionClause(effect.onlyIf.condition)}, ${lowercaseOpening(base)}`;
      }
      return `${conditionPhrase(effect.onlyIf.condition)} scry ${String(effect.count)}.`;
    }
    case 'surveil':
      return `Surveil ${String(effect.count)}.`;
    case 'explore':
      return 'It explores.';
    case 'proliferate':
      return effect.times === 2
        ? 'Proliferate twice.'
        : effect.times !== undefined
          ? `Proliferate ${numberWord(effect.times)} times.`
          : 'Proliferate.';
    case 'investigate':
      return effect.count === 1
        ? 'Investigate.'
        : `Investigate ${effect.count === 2 ? 'twice' : `${numberWord(effect.count)} times`}.`;
    case 'populate':
      return 'Populate.';
    case 'createTokenCopyOfSelf':
      return "Create a token that's a copy of this creature.";
    case 'reorderTopLibrary':
      return 'mayShuffle' in effect && effect.mayShuffle === true
        ? 'Look at the top three cards of your library, then put them back in any order. You may shuffle.'
        : `Look at the top ${effect.count === 3 ? 'three' : effect.count === 4 ? 'four' : 'five'} cards of your library, then put them back in any order.`;
    case 'selectFromTopLibrary': {
      if (effect.destination === 'top' && effect.target?.kind === 'targetPlayer') {
        const window = effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`;
        return `Look at the top ${window} of target player's library. Put one back and the rest into that player's graveyard.`;
      }
      if (!effect.optional && !effect.reveal) {
        const window = effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`;
        if (effect.revealAll === true && effect.rest === 'graveyard') {
          return `Reveal the top ${window} of your library. Put ${revealedCardPhrase(effect.filter)} from among ${effect.count === 1 ? 'it' : 'them'} into your hand and the rest into your graveyard.`;
        }
        if (effect.take === 2)
          return `Look at the top ${window} of your library. Put two of them into your hand and ${effect.rest === 'graveyard' ? `${effect.count === 3 ? 'the other' : 'the rest'} into your graveyard` : 'the rest on the bottom of your library in any order'}.`;
        if (effect.printedThenPut === true)
          return `Look at the top ${window} of your library, then put one of them into your hand and the rest into your graveyard.`;
        return effect.count === 1
          ? `Look at the top ${window} of your library. Put it into your hand.`
          : effect.rest === 'bottom' && effect.count === 2
            ? `Look at the top ${window} of your library. Put one of them into your hand and the other on the bottom of your library.`
            : effect.rest === 'graveyard'
              ? `Look at the top ${window} of your library. Put one of them into your hand and the rest into your graveyard.`
              : `Look at the top ${window} of your library. Put one of them into your hand and the rest on the bottom of your library in ${effect.rest === 'randomBottom' ? 'a random' : 'any'} order.`;
      }
      const sentence =
        effect.rest === 'graveyard' && effect.revealAll === true
          ? `Reveal the top ${effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`} of your library. You may put ${revealedCardPhrase(effect.filter)} from among ${effect.count === 1 ? 'it' : 'them'} into your hand. Put the rest into your graveyard.`
          : `Look at the top ${effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`} of your library. You may reveal ${revealedCardPhrase(effect.filter)} from among ${effect.count === 1 ? 'it' : 'them'} and put ${effect.printedThatCard === true ? 'that card' : 'it'} into your hand. ${effect.printedThenPut === true ? 'Then put' : 'Put'} the rest on the bottom of your library in ${effect.rest === 'randomBottom' ? 'a random' : 'any'} order.`;
      const fallback =
        effect.ifNoneTaken === undefined
          ? ''
          : ` If you didn't put a card into your hand this way, ${NONE_TAKEN_PHRASES[effect.ifNoneTaken]}.`;
      const reminder = effect.printedHistoricReminder
        ? ' (Artifacts, legendaries, and Sagas are historic.)'
        : effect.printedProliferateReminder
          ? ` ${PROLIFERATE_REMINDER}`
          : '';
      return `${sentence}${fallback}${reminder}`;
    }
    case 'separateTopLibraryIntoPiles':
      if (effect.separator === 'you')
        return `Reveal the top ${numberWord(effect.count)} cards of your library and separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard.`;
      return `Reveal the top ${numberWord(effect.count)} cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard.`;
    case 'createToken': {
      const sentence = renderTokenClause(effect.count, effect.token, actualCardName);
      const ended = sentence.endsWith('.');
      const clause = ended ? sentence.slice(0, -1) : sentence;
      const departure = effect.delayedDeparture;
      const grant = effect.grantKeywordUntilEndOfTurn;
      const plural = !(isLiteralAmount(effect.count) && effect.count === 1);
      const perCounted = printedCount(effect.count)?.form === 'forEach';
      const attacking =
        effect.entersAttacking !== true
          ? ''
          : plural && !perCounted
            ? ' that are tapped and attacking'
            : " that's tapped and attacking";
      const grantSentence =
        grant === undefined
          ? ''
          : ` ${plural ? 'They gain' : 'It gains'} ${GRANTABLE_KEYWORD_PRINT_NAMES[grant]} until end of turn.`;
      if (perCounted && attacking !== '' && departure === undefined && grant === undefined) {
        const split = clause.indexOf(' for each ');
        return `${clause.slice(0, split)}${attacking}${clause.slice(split)}${ended ? '.' : ''}`;
      }
      if (departure === undefined) return `${clause}${attacking}${ended ? '.' : ''}${grantSentence}`;
      const single = isLiteralAmount(effect.count) && effect.count === 1;
      const verb = departure.action === 'sacrifice' ? 'Sacrifice' : 'Exile';
      const what = single ? 'that token' : 'those tokens';
      const when =
        departure.when === 'nextEndStep' ? 'at the beginning of the next end step' : 'at end of combat';
      return `${clause}${attacking}.${grantSentence} ${verb} ${what} ${when}.`;
    }
    // Two sentences when the rider is on, and the second one is the whole
    // reason the rider exists: a tap that lasts until the next untap step buys
    // one attack, and the sentence that says it does not untap is what every
    // playable tapper Magic prints says out loud. Magic's own wording, and it
    // changes grammatical number with the scope, so it is two templates rather
    // than one with a plural suffix -- Frost Breath says "Those creatures don't
    // untap during their controller's next untap step", Dungeon Geists says
    // "That creature doesn't untap ... during its controller's".
    //
    // The unscoped hand-authored arm may name a permanent (Frost Titan), in
    // which case Magic refers back with "It" rather than narrowing the object
    // to a creature in the second sentence. Scoped taps still name creatures.
    case 'tapPermanent': {
      const rawTap =
        effect.scope === undefined
          ? `Tap ${who(effect.target)}.`
          : `Tap ${EFFECT_SCOPE_PHRASES[effect.scope](who(effect.target), prior, effect.scopeFilter)}.`;
      const tap =
        effect.onlyIf === undefined
          ? rawTap
          : `${effect.onlyIf.abilityWord === undefined ? '' : `${effect.onlyIf.abilityWord} — `}If ${conditionClause(effect.onlyIf.condition)}, ${lowercaseOpening(rawTap)}`;
      if (effect.insteadIfGainControl !== undefined) {
        return `${tap} Gain control of that creature instead if ${conditionClause(effect.insteadIfGainControl, cardName)}.`;
      }
      if (effect.doesNotUntap !== true) return tap;
      if (effect.stasisDuration === 'whileYouControlSource') {
        const source = sourceKind === undefined ? cardName : `this ${sourceKind}`;
        if (effect.scope === undefined && targetCountOf(effect.target) !== null) {
          return `${tap} Those creatures don't untap during their controllers' untap steps for as long as you control ${source}.`;
        }
        return effect.scope === undefined
          ? effect.target.kind === 'targetPermanent'
            ? `${tap} It doesn't untap during its controller's untap step for as long as you control ${source}.`
            : `${tap} That creature doesn't untap during its controller's untap step for as long as you control ${source}.`
          : `${tap} Those creatures don't untap during their controllers' untap steps for as long as you control ${source}.`;
      }
      // A counted slot ("up to two target creatures") is unscoped by
      // construction — `checkTargetCardinality` refuses `count` on anything but a
      // plain `targetCreature` slot, and a scope replaces the slot with a
      // player reference — so this branch only has to beat the singular
      // "That creature" case to the return, and it reads "their" rather than
      // "their controller's" because the two chosen creatures may answer to
      // two different controllers, and this vocabulary has no printed card
      // asking the two to untap on two different steps.
      if (effect.scope === undefined && targetCountOf(effect.target) !== null) {
        if (effect.doesNotUntapOnlyIf !== undefined) {
          const { condition, abilityWord } = effect.doesNotUntapOnlyIf;
          const lead = abilityWord === undefined ? '' : `${abilityWord} — `;
          return `${tap}\n${lead}If ${conditionClause(condition)}, those creatures don't untap during their controllers' next untap steps.`;
        }
        return `${tap} They don't untap during their next untap step.`;
      }
      return effect.scope === undefined
        ? effect.target.kind === 'targetPermanent'
          ? `${tap} It doesn't untap during its controller's next untap step.`
          : `${tap} That creature doesn't untap during its controller's next untap step.`
        : `${tap} Those creatures don't untap during ${effect.printedStasisController === 'thatPlayer' ? "that player's" : "their controller's"} next untap step.`;
    }
    case 'returnToHand': {
      if (effect.count !== undefined && effect.target.kind === 'noTarget') {
        return `Return ${numberWord(effect.count)} lands you control to their owner's hand.`;
      }
      if (effect.scope !== undefined) {
        const filter = effect.scopeFilter;
        const side =
          effect.scope === 'permanentsYouControl'
            ? ' you control'
            : effect.scope === 'permanentsOpponentsControl'
              ? ' your opponents control'
              : effect.scope === 'targetAndPermanentsItsPlayerControls'
                ? ` ${who(effect.target)} controls`
                : '';
        const singular = effect.excludeSource || effect.withoutPlusOneCounter || filter?.dealtDamageThisTurn;
        const noun =
          filter?.subtypes === undefined
            ? scopeNoun(filter, !singular)
            : permanentChoiceNoun(filter, !singular);
        const bound = targetFilterBound(
          filter?.dealtDamageThisTurn ? { ...filter, dealtDamageThisTurn: undefined } : (filter ?? null),
        );
        const group = `${effect.excludeSource ? 'other ' : ''}${noun}${side}${bound}${effect.withoutPlusOneCounter ? ' without a +1/+1 counter on it' : ''}`;
        const hands =
          effect.scope === 'permanentsYouControl' ||
          effect.scope === 'targetAndPermanentsItsPlayerControls' ||
          filter?.combat !== undefined
            ? "their owner's hand"
            : "their owners' hands";
        const except =
          effect.excludeSubtypes === undefined
            ? ''
            : ` except for ${joinWithAnd(effect.excludeSubtypes.map(englishPlural))}`;
        return singular
          ? `Return each ${group} to its owner's hand${except}.`
          : `Return all ${group} to ${hands}${except}.`;
      }
      const count = targetCountOf(effect.target);
      if (count !== null && count > 1) {
        if (effect.target.kind === 'targetCardInYourGraveyard') {
          return `Return ${returnGraveyardGroupPhrase(effect.target, count)} to your hand.`;
        }
        return `Return ${returnGroupPhrase(effect.target, count)} to their owners' hands.`;
      }
      if (effect.includeControlledAttachedAuras === true) {
        return `Return ${who(effect.target)} and all Auras you control attached to it to their owner's hand.`;
      }
      return effect.target.kind === 'targetCardInYourGraveyard'
        ? `Return ${who(effect.target)} to your hand.`
        : `Return ${who(effect.target)} to its owner's hand.`;
    }
    case 'millCards': {
      if (
        !isLiteralAmount(effect.count) &&
        effect.count.kind === 'cardsShuffledFromGraveyardThisResolution'
      ) {
        return `${capitalize(who(effect.target))} mills that many cards.`;
      }
      if (!isLiteralAmount(effect.count) && effect.count.kind === 'halfTargetLibraryRoundedDown') {
        return `${capitalize(who(effect.target))} mills half their library, rounded down.`;
      }
      if (!isLiteralAmount(effect.count) && effect.count.kind === 'halfTargetLibraryRoundedUp') {
        return `${capitalize(who(effect.target))} mills half their library, rounded up.`;
      }
      const cards = isLiteralAmount(effect.count)
        ? effect.count === 1
          ? 'a card'
          : `${numberWord(effect.count)} ${pluralize('card', effect.count)}`
        : effect.count.kind === 'chosenX'
          ? 'X cards'
          : effect.printedVariable === 'X'
            ? `X cards, where X is ${computedPhrase(effect.count)}`
            : printedCount(effect.count)?.form === 'forEach'
              ? `a card for each ${printedCount(effect.count)!.tally}`
              : `a number of cards ${amountEqualTo(effect.count)}`;
      const sentence =
        effect.players !== undefined
          ? `${PLAYER_SCOPE_PHRASES[effect.players]} mills ${cards}.`
          : effect.target.kind === 'noTarget'
            ? `${effect.printedImperative === true ? 'Mill' : 'You mill'} ${cards}.`
            : `${capitalize(who(effect.target))} mills ${cards}.`;
      if (effect.doubleIf !== undefined) {
        return `${sentence} If ${conditionClause(effect.doubleIf.condition)}, that player mills twice that many cards instead.`;
      }
      return effect.printedOneCardReminder === true
        ? `${sentence} (They put the top card of their library into their graveyard.)`
        : sentence;
    }
    case 'putCounters': {
      if (effect.division?.kind === 'asYouChoose' && isLiteralAmount(effect.count)) {
        const recipients =
          effect.target.anyNumber === true && effect.target.kind === 'targetCreatureYouControl'
            ? 'any number of target creatures you control'
            : who(effect.target);
        return `Distribute ${counterPhrase(effect.counter, effect.count)} among ${recipients}.`;
      }
      // The reminder is generated from the counter's declaration rather than
      // written per kind, so a part added to `counters.ts` tomorrow prints what
      // it does without touching this switch.
      //
      // `scope` changes only the noun phrase after "on": scoped, the counters
      // go on each member of a group and the group is read off the player this
      // effect targets or off a region of the board, so the distributive
      // singular is what the clause needs. Magic prints "on each artifact
      // creature you control" (Steel Overseer, M11 214), never "on all".
      const recipient =
        effect.scope === undefined
          ? (effect.timing === 'nextEndStep' && effect.target.kind === 'selfPermanent') ||
            effect.printedSubject === 'it'
            ? 'it'
            : effect.printedSubject === 'cardName'
              ? cardName
              : (targetCountOf(effect.target) ?? 1) > 1 || targetsAnyNumber(effect.target)
                ? `each of ${who(effect.target)}`
                : who(effect.target)
          : (effect.printedYouDontControl === true && effect.scope === 'permanentsOpponentsControl'
              ? `each ${permanentChoiceNoun(effect.scopeFilter ?? {}, false)} you don't control`
              : EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter)
            )
              .replace(/^each /u, effect.excludeSource === true ? 'each other ' : 'each ')
              .replace(
                effect.printedSubtypeCreatures === true && effect.scopeFilter?.subtypes?.length === 1
                  ? new RegExp(`^each (other )?${effect.scopeFilter.subtypes[0]!}`, 'u')
                  : /$^/u,
                `each $1${effect.scopeFilter?.subtypes?.[0] ?? ''} creature`,
              ) +
            (effect.withCounter === undefined ? '' : ` with ${counterPhrase(effect.withCounter, 1)} on it`);
      const timing = effect.timing === 'nextEndStep' ? ' at the beginning of the next end step' : '';
      const self = effect.target.kind === 'selfPermanent' || effect.target.kind === 'selfCreature';
      const sentence =
        !isLiteralAmount(effect.count) && effect.count.kind === 'triggeringCreaturePower'
          ? `Put X ${counterName(effect.counter)} counters on ${recipient}, where X is that creature's power${timing}.`
          : !isLiteralAmount(effect.count) && effect.count.kind === 'sourcePower'
            ? `Put X ${counterName(effect.counter)} counters on ${self ? cardName : recipient}, where X is ${self ? 'its power' : `${cardName}'s power`}${timing}.`
            : isLiteralAmount(effect.count)
              ? `Put ${counterPhrase(effect.counter, effect.count)} on ${recipient}${timing}.`
              : `Put a number of ${counterName(effect.counter)} counters on ${recipient} ${amountEqualTo(effect.count)}${timing}.`;
      const condition =
        effect.recipientCondition === undefined
          ? ''
          : ` if it's ${COLOR_WORDS[effect.recipientCondition.color]}`;
      const conditioned =
        effect.onlyIfPaidSacrificeHadSubtype === undefined
          ? `${sentence.slice(0, -1)}${condition}.`
          : `If the sacrificed creature was ${articleForWord(effect.onlyIfPaidSacrificeHadSubtype)} ${effect.onlyIfPaidSacrificeHadSubtype}, ${lowercaseOpening(`${sentence.slice(0, -1)}${condition}.`)}`;
      const withSubtypeOverride =
        effect.insteadIfRecipientHasSubtype === undefined
          ? conditioned
          : `${conditioned} If ${effect.target.kind === 'equippedCreature' ? 'equipped creature' : 'that creature'} is ${articleForWord(effect.insteadIfRecipientHasSubtype.subtype)} ${effect.insteadIfRecipientHasSubtype.subtype}, put ${counterPhrase(effect.counter, effect.insteadIfRecipientHasSubtype.count)} on it instead.`;
      const withKeyword =
        effect.keyword !== undefined
          ? `${withSubtypeOverride} Those creatures gain ${KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.`
          : effect.grantFlyingUntilYourNextTurn === true
            ? `${withSubtypeOverride} Those creatures gain flying until your next turn.`
            : withSubtypeOverride;
      const reminder = counterReminderText(effect.counter);
      return reminder === null ? withKeyword : `${withKeyword} ${reminder}`;
    }
    case 'removeAllCounters': {
      const what = effect.counter === undefined ? 'counters' : `${counterName(effect.counter)} counters`;
      const target = effect.printedPronoun === 'it' ? 'it' : who(effect.target);
      return `Remove all ${what} from ${target}.`;
    }
    case 'returnSourceAuraToOwnerHand':
      return "Return this card to its owner's hand.";
    case 'attachSource':
      return `Attach it to ${who(effect.target)}.`;
    case 'monstrosity':
      return `Monstrosity ${isLiteralAmount(effect.count) ? String(effect.count) : 'X'}.`;
    case 'doubleSourceCounters':
      return `Double the number of ${counterName(effect.counter)} counters on ${cardName}.`;
    // "under their owner's control" is printed rather than left to the default,
    // and the default is why: an effect that puts a card onto the battlefield
    // gives it to the spell's controller unless the card says otherwise (Rise
    // from the Grave), and this one gives each card back to whoever owned it.
    // A card that behaved one way and printed the other is the failure this
    // whole vocabulary exists to prevent.
    //
    // The hand arm keeps "their owner's" and drops "under ... control", because
    // a hand has no controller to name — the possessive is the whole of where
    // the card goes.
    case 'returnFromGraveyard': {
      if (effect.withSacrificedAtNextUpkeep === true) {
        const chosen = who(effect.target).replace(
          / from (your|a|an opponent's) graveyard$/u,
          ' in $1 graveyard',
        );
        return `Choose ${chosen}. Return that card and the sacrificed card to the battlefield under your control at the beginning of your next upkeep.`;
      }
      if (effect.fromBattlefieldThisTurn === true) {
        return 'Return to the battlefield all permanent cards in your graveyard that were put there from the battlefield this turn.';
      }
      if (effect.scope === 'artifactAndEnchantmentCardsInAllGraveyards') {
        return "Return all artifact and enchantment cards from all graveyards to the battlefield under their owners' control. (Auras with nothing to enchant remain in graveyards.)";
      }
      if (effect.scope === 'yourGraveyardInstantOrSorcery' && effect.destination === 'hand') {
        return 'Return all instant and sorcery cards from your graveyard to your hand.';
      }
      if (effect.scope === undefined) {
        const card = who(effect.target);
        if (effect.destination === 'libraryTop') {
          return `Put ${card} on top of your library.`;
        }
        if (effect.destination === 'hand') {
          return effect.target.kind === 'targetCardInYourGraveyard'
            ? `Return ${card} to your hand.`
            : `Return ${card} to its owner's hand.`;
        }
        const mvCap =
          effect.ifManaValueAtMost === undefined
            ? ''
            : ` if its mana value is less than or equal to ${
                isLiteralAmount(effect.ifManaValueAtMost)
                  ? String(effect.ifManaValueAtMost)
                  : computedPhrase(effect.ifManaValueAtMost)
              }`;
        const encore = [
          ...(effect.grantHaste === true ? [' It gains haste.'] : []),
          ...(effect.exileAtNextEndStep === true ? [' Exile it at the beginning of the next end step.'] : []),
          ...(effect.exileIfLeavesBattlefield === true
            ? [' If that creature would leave the battlefield, exile it instead of putting it anywhere else.']
            : []),
        ].join('');
        const entersWith =
          effect.entersWithCountersIf === undefined
            ? ''
            : `\n${
                effect.entersWithCountersIf.abilityWord === undefined
                  ? ''
                  : `${effect.entersWithCountersIf.abilityWord} — `
              }If ${conditionClause(effect.entersWithCountersIf.condition)}, that creature enters with ${
                effect.entersWithCountersIf.count === 1
                  ? 'an additional'
                  : `${numberWord(effect.entersWithCountersIf.count)} additional`
              } ${counterName(effect.entersWithCountersIf.counter)} ${pluralize('counter', effect.entersWithCountersIf.count)} on it.`;
        if (effect.control === 'you') {
          const base = `Put ${card} onto the battlefield under your control${mvCap}.${grantSentence(effect.alsoBecomes)}${encore}${entersWith}`;
          if (effect.entryCountersIfCondition === undefined) return base;
          const ec = effect.entryCountersIfCondition;
          const prefix = ec.abilityWord ? `${ec.abilityWord} — ` : '';
          const counters =
            ec.count === 1
              ? `an additional ${counterName(ec.counter)} counter`
              : `${numberWord(ec.count)} additional ${counterName(ec.counter)} counters`;
          return `${base}\n${prefix}If ${conditionClause(ec.condition)}, that creature enters with ${counters} on it.`;
        }
        if (effect.target.kind === 'targetCardInYourGraveyard') {
          return `Return ${card} to the battlefield${mvCap}.${grantSentence(effect.alsoBecomes)}${encore}${entersWith}`;
        }
        return `Return ${card} to the battlefield under its owner's control${mvCap}.${grantSentence(effect.alsoBecomes)}${encore}${entersWith}`;
      }
      if (effect.players !== undefined) {
        return `${PLAYER_SCOPE_PHRASES[effect.players]} returns all creature cards from their graveyard to their hand.`;
      }
      const cards = EFFECT_SCOPE_PHRASES[effect.scope](who(effect.target), prior, undefined);
      return effect.destination === 'hand'
        ? `Return ${cards} to their owner's hand.`
        : effect.control === 'you'
          ? `Put ${cards} onto the battlefield under your control.`
          : `Return ${cards} to the battlefield under their owner's control.`;
    }
    // "It" is a literal rather than the card's name, and that is safe only
    // because the validator refuses `fight` anywhere the pronoun would have no
    // antecedent: it is legal on a triggered ability and nowhere else, and
    // `renderTriggeredAbility` has just printed "When Foe-Razer Regent enters
    // the battlefield," in front of it. `mayClause` carries the matching arm,
    // because "you may it fights" is the sentence this reads as otherwise.
    case 'fight': {
      if (effect.printedExplicitDamage === true)
        return `This creature deals damage equal to its power to ${who(effect.target)}. That creature deals damage equal to its power to this creature.`;
      if (effect.fighter?.kind === 'thatCreature')
        return `Then that creature fights ${who(effect.target)}. (Each deals damage equal to its power to the other.)`;
      if (effect.fighter?.kind === 'triggeringCreature') return `That creature fights ${who(effect.target)}.`;
      if (effect.fighter === undefined) {
        const subject = effect.printedSourceReference === 'thisCreature' ? 'This creature' : 'It';
        const sentence = `${subject} fights ${who(effect.target)}.`;
        return effect.printedReminder === true
          ? `${sentence} (Each deals damage equal to its power to the other.)`
          : sentence;
      }
      return effect.printedNoReminder === true
        ? `${capitalize(who(effect.fighter))} fights ${who(effect.target)}.`
        : `${capitalize(who(effect.fighter))} fights ${who(effect.target)}. (Each deals damage equal to its power to the other.)`;
    }
    case 'petrifyCreature':
      return `Put a petrification counter on ${who(effect.target)}. It gains defender and becomes a colorless artifact in addition to its other types. Its activated abilities can't be activated. (A creature with defender can't attack.)`;
    // Magic's three "Add" lines, and the card's own shape picks which one.
    //
    // A choice of colors prints as a choice — "Add {W} or {U}", which is what
    // every dual land and every Birds of Paradise has printed — and the
    // validator has already pinned that shape to one mana, so the quantity
    // never has to fight the conjunction for the same slot. A quantity of one
    // color prints as repeated symbols, because "Add {C}{C}" is how Sol Ring
    // says two and "Add 2 colorless mana" is not a line Magic prints. A
    // counted amount takes the "Add an amount of {B} equal to …" frame, which
    // is Nykthos's own templating and the only one Magic offers for a
    // production quantity read off the board.
    case 'addMana': {
      if (!isStaticManaProduces(effect.produces)) {
        if (effect.produces.kind === 'landCouldProduce') {
          const unit = effect.produces.includeColorless ? 'type' : 'color';
          const land =
            effect.produces.controller === 'you' ? 'a land you control' : 'a land an opponent controls';
          return `Add one mana of any ${unit} that ${land} could produce.`;
        }
        if (effect.produces.kind === 'colorsAmongControlled') {
          const f = effect.produces.filter;
          const adj = filterAdjectives(f, false);
          const nouns =
            f.cardTypes !== undefined
              ? f.cardTypes.map((kind) => englishPlural(kind)).join(' and ')
              : 'permanents';
          return `Add one mana of any color among ${adj}${nouns} you control.`;
        }
        if (effect.produces.kind === 'chosenColor') {
          const amountWord = isLiteralAmount(effect.amount) ? numberWord(effect.amount) : 'X';
          const suffix =
            effect.spendRestriction === 'landAbilities'
              ? ' Spend this mana only to activate abilities of land sources.'
              : '';
          if (effect.produces.fixed !== undefined) {
            return `Add {${effect.produces.fixed}} or ${amountWord} mana of the chosen color.${suffix}`;
          }
          return `Add ${amountWord} mana of the chosen color.${suffix}`;
        }
        if (effect.produces.kind === 'exiledCardsColors') {
          return effect.produces.singular === true
            ? "Add one mana of any of the exiled card's colors."
            : "Add one mana of any of the exiled cards' colors.";
        }
        if (effect.produces.kind === 'graveyardColors') {
          return effect.produces.legendaryCreatureOnly === true
            ? 'Add one mana of any color among legendary creature cards in your graveyard.'
            : 'Add one mana of any color among cards in your graveyard.';
        }
        if (effect.spentRider?.kind === 'scryIfCommanderSharesCreatureType') {
          const reminder = effect.spentRider.printedReminder
            ? ' (Look at the top card of your library. You may put that card on the bottom.)'
            : '';
          return `Add one mana of any color in your commander's color identity. When that mana is spent to cast a creature spell that shares a creature type with your commander, scry ${effect.spentRider.count}.${reminder}`;
        }
        return "Add one mana of any color in your commander's color identity.";
      }
      if (effect.spendRestriction === 'notForNonartifactSpells') {
        return "Add {C}. This mana can't be spent to cast a nonartifact spell.";
      }
      if (effect.spendRestriction === 'creatureSpellOfChosenType') {
        return 'Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type.';
      }
      if (effect.spendRestriction === 'flashbackSpellsFromGraveyard') {
        const amountWord = isLiteralAmount(effect.amount) ? numberWord(effect.amount) : 'X';
        return `Add ${amountWord} mana in any combination of colors. Spend this mana only to cast spells with flashback from a graveyard.`;
      }
      if (effect.spendRestriction === 'onlyForInstantOrSorcerySpells') {
        const syms = effect.produces
          .map((color) => `{${color}}`)
          .join('')
          .repeat(Number(effect.amount));
        return Number(effect.amount) === 1
          ? `Add ${syms}. Spend this mana only to cast an instant or sorcery spell.`
          : `Add ${syms}. Spend this mana only to cast instant or sorcery spells.`;
      }
      if (effect.spendRestriction === 'onlyForKickedSpells') {
        const syms = effect.produces
          .map((color) => `{${color}}`)
          .join('')
          .repeat(Number(effect.amount));
        return `Add ${syms}. Spend this mana only to cast kicked spells.`;
      }
      if (
        typeof effect.spendRestriction === 'object' &&
        effect.spendRestriction.kind === 'onlyForSubtypeSpellsOrAbilities'
      ) {
        const { subtype, subtypes, spellsOnly } = effect.spendRestriction;
        const amountWord = isLiteralAmount(effect.amount) ? numberWord(effect.amount) : 'X';
        const palette =
          effect.distribution === 'anyCombinationOfColors'
            ? `${amountWord} mana in any combination of colors`
            : isAnyColor(effect.produces) && effect.amount === 1
              ? 'one mana of any color'
              : effect.produces.length > 1 && effect.amount === 1
                ? joinWithOr(effect.produces.map((color) => `{${color}}`))
                : effect.produces
                    .map((color) => `{${color}}`)
                    .join('')
                    .repeat(Number(effect.amount));
        if (subtypes !== undefined && subtypes.length > 0) {
          const list = joinWithOr(subtypes);
          const art = articleForWord(subtypes[0]!);
          return spellsOnly === true
            ? `Add ${palette}. Spend this mana only to cast ${art} ${list} spell.`
            : `Add ${palette}. Spend this mana only to cast ${art} ${list} spell or activate an ability of ${art} ${list} source.`;
        }
        if (spellsOnly === true) {
          return `Add ${palette}. Spend this mana only to cast ${articleForWord(subtype)} ${subtype} spell.`;
        }
        return `Add ${palette}. Spend this mana only to cast ${subtype} spells or activate abilities of ${englishPlural(subtype)}.`;
      }
      if (
        typeof effect.spendRestriction === 'object' &&
        effect.spendRestriction.kind === 'onlyForSubtypeCreatureSpell'
      ) {
        const { subtype } = effect.spendRestriction;
        const palette =
          isAnyColor(effect.produces) && effect.amount === 1
            ? 'one mana of any color'
            : effect.produces
                .map((color) => `{${color}}`)
                .join('')
                .repeat(Number(effect.amount));
        return `Add ${palette}. Spend this mana only to cast ${articleForWord(subtype)} ${subtype} creature spell.`;
      }
      if (effect.distribution === 'anyCombinationOfColors' && !isLiteralAmount(effect.amount)) {
        const palette =
          effect.produces.length === 2
            ? effect.produces.map((color) => `{${color}}`).join(' and/or ')
            : 'colors';
        return `Add X mana in any combination of ${palette}, where X is ${computedPhrase(effect.amount)}.`;
      }
      const symbols = effect.produces.map((color) => `{${color}}`);
      if (effect.onlyIf !== undefined) {
        const prefix = effect.onlyIf.abilityWord ? `${effect.onlyIf.abilityWord} — ` : '';
        const mana = symbols.join('').repeat(Number(effect.amount));
        return `${prefix}If ${conditionClause(effect.onlyIf.condition)}, add ${mana}.`;
      }
      if (effect.spendRestriction === 'devoidSpells') {
        return 'Add one mana of any color. Spend this mana only to cast a spell with devoid.';
      }
      if (effect.spendRestriction === 'planeswalkerSpells') {
        return 'Add one mana of any color. Spend this mana only to cast planeswalker spells.';
      }
      if (effect.spendRestriction === 'chosenSubtypeSpellsOrAbilities') {
        return 'Add one mana of any color. Spend this mana only to cast a spell of the chosen type or activate an ability of a source of the chosen type.';
      }
      if (effect.spendRestriction === 'legendarySpells') {
        if (effect.distribution === 'anyCombinationOfColors' && isLiteralAmount(effect.amount)) {
          return `Add ${numberWord(effect.amount)} mana in any combination of colors. Spend this mana only to cast legendary spells.`;
        }
        if (isAnyColor(effect.produces) && effect.amount === 1) {
          return 'Add one mana of any color. Spend this mana only to cast a legendary spell.';
        }
        const syms = effect.produces
          .map((color) => `{${color}}`)
          .join('')
          .repeat(Number(effect.amount));
        return `Add ${syms}. Spend this mana only to cast legendary spells.`;
      }
      if (effect.spendRestriction === 'colorlessSpells') {
        const syms = effect.produces
          .map((color) => `{${color}}`)
          .join('')
          .repeat(Number(effect.amount));
        return `Add ${syms}. Spend this mana only to cast colorless spells.`;
      }
      if (effect.spendRestriction === 'multicoloredSpells') {
        return 'Add one mana of any color. Spend this mana only to cast a multicolored spell.';
      }
      if (effect.spendRestriction === 'artifactSpells') {
        const syms = effect.produces
          .map((color) => `{${color}}`)
          .join('')
          .repeat(Number(effect.amount));
        return `Add ${syms}. Spend this mana only to cast artifact spells.`;
      }
      if (effect.spendRestriction === 'activateAbilities') {
        const syms = effect.produces
          .map((color) => `{${color}}`)
          .join('')
          .repeat(Number(effect.amount));
        return `Add ${syms}. Spend this mana only to activate abilities.`;
      }
      if (effect.spendRestriction === 'spellsFromGraveyard') {
        const palette = isAnyColor(effect.produces)
          ? effect.amount === 1
            ? 'one mana of any color'
            : `${numberWord(Number(effect.amount))} mana of any one color`
          : effect.produces
              .map((color) => `{${color}}`)
              .join('')
              .repeat(Number(effect.amount));
        return `Add ${palette}. Spend this mana only to cast spells from your graveyard.`;
      }
      if (effect.spendRestriction === 'noncreatureSpells') {
        const palette =
          effect.produces.length === 2 && effect.amount === 1
            ? `{${effect.produces[0]!}} or {${effect.produces[1]!}}`
            : effect.produces
                .map((color) => `{${color}}`)
                .join('')
                .repeat(Number(effect.amount));
        return `Add ${palette}. Spend this mana only to cast a noncreature spell.`;
      }
      if (effect.spendRestriction === 'creatureSpellsOrAbilities') {
        const amt = Number(effect.amount);
        const sym = `{${effect.produces[0]!}}`;
        const amountPhrase = amt >= 4 ? `${numberWord(amt)} ${sym}` : sym.repeat(amt);
        return `Add ${amountPhrase}. Spend this mana only to cast creature spells or activate abilities of creatures.`;
      }
      if (effect.spendRestriction === 'creatureSpellsOrAbilitiesOfChosenType') {
        return 'Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type or activate an ability of a creature source of the chosen type.';
      }
      if (effect.spentRider !== undefined) {
        if (effect.spentRider.kind === 'instantOrSorceryCantBeCountered') {
          return `Add ${symbols.join('').repeat(Number(effect.amount))}. If that mana is spent on an instant or sorcery spell, that spell can't be countered.`;
        }
        if (effect.spentRider.kind === 'copySpellMatching') {
          const colorWord = COLOR_WORDS[effect.spentRider.color];
          const types = effect.spentRider.cardTypes.join(' or ');
          return `Add ${symbols.join('').repeat(Number(effect.amount))}. When that mana is spent to cast ${articleForWord(colorWord)} ${colorWord} ${types} spell, copy that spell and you may choose new targets for the copy.`;
        }
        const reminder = effect.spentRider.printedReminder
          ? ' (That creature can attack and {T} as soon as it comes under your control.)'
          : '';
        return `Add ${symbols.join('').repeat(Number(effect.amount))}. If that mana is spent on a creature spell, it gains haste until end of turn.${reminder}`;
      }
      if (effect.distribution === 'fixed') return `Add ${symbols.join('')}.`;
      if (isTwoColorPairDistribution(effect)) {
        const [first, second] = symbols;
        return `Add ${first}${first}, ${first}${second}, or ${second}${second}.`;
      }
      if (!isLiteralAmount(effect.amount)) {
        const perUnit =
          effect.amount.kind === 'countMatching' && effect.amount.printed === 'forEach'
            ? { form: 'forEach' as const, tally: countedPermanentsPhrase(effect.amount, false) }
            : printedCount(effect.amount);
        if (perUnit?.form === 'X' && isAnyColor(effect.produces))
          return `Add X mana of any one color, where X is ${perUnit.tally}.`;
        if (
          isAnyColor(effect.produces) &&
          effect.amount.kind === 'countMatching' &&
          effect.amount.printed !== 'forEach'
        )
          return `Add X mana of any one color, where X is ${computedPhrase(effect.amount)}.`;
        if (symbols.length === 1 && perUnit?.form === 'forEach')
          return `Add ${symbols[0]} for each ${perUnit.tally}.`;
        return `Add an amount of ${symbols.join(' or ')} ${amountEqualTo(effect.amount)}.`;
      }
      // "Any color" is the five colors offered at once, and Magic prints that
      // choice as a sentence rather than a disjunction of pips — including the
      // one shape that carries a quantity, "Add three mana of any one color".
      if (isAnyColor(effect.produces)) {
        return effect.amount === 1
          ? 'Add one mana of any color.'
          : `Add ${numberWord(effect.amount)} mana of any one color.`;
      }
      if (symbols.length > 1) return `Add ${symbols.join(' or ')}.`;
      return `Add ${symbols.join('').repeat(effect.amount)}.`;
    }
    case 'putThreeCountersAndAnimateArtifact':
      return ARTIFACT_ANIMATION_SENTENCE;
    case 'untapArtifactOrCreatureAndCounterIfArtifactCreature':
      return "Untap target artifact or creature. If it's an artifact creature, put a +1/+1 counter on it.";
    case 'createEmblem':
      return `You get ${renderEmblemWith(effect.emblem)}`;
    case 'giveEmblem':
      return `${capitalize(who(effect.target))} gets ${renderEmblemWith(effect.emblem)}`;
    case 'shuffleLibrary':
      return 'Shuffle your library.';
    case 'exileTopWithLinkedSpirit':
      return 'Exile the top card of your library face down and look at it. Create a 2/2 colorless Spirit creature token. When that token leaves the battlefield, put the exiled card into your hand.';
    // "Reveal", not "look at": the difference is who sees, and this primitive
    // shows both seats (`kernel/src/visibility.ts` passes the event through
    // unredacted). A card that only its controller may see is a different
    // effect and would print "Look at".
    case 'revealTopCards':
      return `Reveal the top ${numberWord(effect.count)} ${pluralize('card', effect.count)} of your library.`;
    case 'revealTopCardMayCastSharingType':
      return "Reveal the top card of your library. If it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost. If you don't cast it, put it on the bottom of your library.";
    case 'revealTopCardToHand':
      return 'Reveal the top card of your library and put that card into your hand.';
    case 'revealTopCardLandToBattlefieldOrHand':
      return "Reveal the top card of your library. If it's a land card, put it onto the battlefield. Otherwise, put that card into your hand.";
    case 'moveCounter':
      return effect.destination === 'selfCreature'
        ? `Move ${counterPhrase(effect.counter, 1)} from ${who(effect.target)} onto ${cardName}.`
        : `Move ${counterPhrase(effect.counter, 1)} from ${who(effect.target)} onto another target creature with the same controller.`;
    case 'moveAura':
      return 'Attach target Aura attached to a permanent to another permanent with the same controller.';
    case 'exileTopLibrary': {
      const cards = effect.count === 1 ? 'the top card' : `the top ${numberWord(effect.count)} cards`;
      if (effect.target.kind === 'noTarget') return `Exile ${cards} of your library.`;
      if (effect.printedDirectExile === true || effect.printedImperative === true) {
        return `Exile ${cards} of ${who(effect.target)}'s library.`;
      }
      return `${capitalize(who(effect.target))} exiles ${cards} of their library.`;
    }
    case 'exileTopCardsPutOntoBattlefield':
      return `Exile the top ${effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`} of your library. You may put any number of ${(effect.filter.cardTypes ?? []).join(' and/or ')} cards from among them onto the battlefield.`;
    case 'exileTopCardsMayPlay': {
      const cards = effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`;
      const those = effect.count === 1 ? 'that card' : 'those cards';
      const verb = effect.permission === 'cast' ? 'cast' : 'play';
      const exile = `Exile the top ${cards} of your library.`;
      if (effect.printedImpulsePhrasing !== undefined) {
        switch (effect.printedImpulsePhrasing) {
          case 'mayPlayThatCardThisTurn':
            return `${exile} You may ${verb} that card this turn.`;
          case 'mayPlayThoseCardsThisTurn':
            return `${exile} You may ${verb} those cards this turn.`;
          case 'mayPlayThemThisTurn':
            return `${exile} You may ${verb} them this turn.`;
          case 'mayPlayItUntilEndOfNextTurn':
            return `${exile} You may ${verb} it until the end of your next turn.`;
          case 'mayPlayThatCardUntilEndOfNextTurn':
            return `${exile} You may ${verb} that card until the end of your next turn.`;
          case 'mayPlayCardsExiledThisWayUntilEndOfNextTurn':
            return `${exile} You may ${verb} cards exiled this way until the end of your next turn.`;
          case 'mayPlayThemUntilEndOfNextTurn':
            return `${exile} You may ${verb} them until the end of your next turn.`;
          case 'untilEndOfNextTurnMayPlayThatCard':
            return `${exile} Until the end of your next turn, you may ${verb} that card.`;
          case 'untilEndOfNextTurnMayPlayThoseCards':
            return `${exile} Until the end of your next turn, you may ${verb} those cards.`;
          case 'mayPlayItUntilNextEndStep':
            return `${exile} You may ${verb} it until your next end step.`;
          case 'mayPlayThatCardUntilNextEndStep':
            return `${exile} You may ${verb} that card until your next end step.`;
          case 'mayPlayThoseCardsUntilNextEndStep':
            return `${exile} You may ${verb} those cards until your next end step.`;
          case 'untilNextEndStepMayPlayIt':
            return `${exile} Until your next end step, you may ${verb} it.`;
          case 'untilNextEndStepMayPlayThatCard':
            return `${exile} Until your next end step, you may ${verb} that card.`;
          case 'untilNextEndStepMayPlayThoseCards':
            return `${exile} Until your next end step, you may ${verb} those cards.`;
          case 'mayPlayThemThisTurnWithoutPaying':
            return `${exile} You may ${verb} them this turn without paying their mana costs.`;
          case 'shortPlayReminder':
            return `${exile} You may ${verb} that card this turn. (You still pay its costs. You can play a land this way only if you have an available land play remaining.)`;
          case 'revealAsExileReminder':
            return `${exile} Until end of turn, you may ${verb} that card. (Reveal the card as you exile it.)`;
          case 'untilNextTurnCastIfInstantOrSorcery':
            return `${exile} Until your next turn, you may cast it if it's an instant or sorcery spell.`;
          case 'ifGoblinOrArtifactMayPlayItThisTurn':
            return `${exile} If that card is a Goblin or an artifact card, you may ${verb} it this turn.`;
          case 'mayPlayThatCardWhileExiled':
            return `${exile} You may ${verb} that card for as long as it remains exiled.`;
        }
      }
      if (effect.withoutPayingManaCost === true) {
        const what =
          effect.filter?.excludeCardTypes?.includes('creature') === true
            ? 'noncreature spells from among those cards'
            : `spells from among ${those}`;
        return `${exile} Until end of turn, you may ${verb} ${what} without paying their mana costs.`;
      }
      if (effect.printedIfNonlandThisTurn === true)
        return `${exile} If it's a nonland card, you may ${verb} ${those} this turn.`;
      if (effect.duration === 'duringResolution') return `${exile} You may ${verb} ${those}.`;
      if (effect.duration === 'untilEndOfYourNextTurn') {
        return `${exile} Until the end of your next turn, you may ${verb} ${those}.`;
      }
      if (effect.duration === 'untilYourNextEndStep') {
        return `${exile} Until your next end step, you may ${verb} ${those}.`;
      }
      if (effect.duration === 'whileExiled') {
        return `${exile} You may ${verb} ${those} for as long as it remains exiled.`;
      }
      if (effect.printedMayPlayThisTurn === true && effect.count === 1) {
        return `${exile} You may ${verb} it this turn.`;
      }
      const reminder =
        effect.printedReminder === true
          ? ' (If you cast a spell this way, you still pay its costs. You can play a land this way only if you have an available land play remaining.)'
          : '';
      return `${exile} Until end of turn, you may ${verb} ${those}.${reminder}`;
    }
    case 'revealTopCardsToHandMatching': {
      const rest =
        effect.rest === 'bottom' ? 'on the bottom of your library in any order' : 'into your graveyard';
      return `Reveal the top ${effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`} of your library. Put ${searchPluralPhrase(effect.filter, 'all', true)} revealed this way into your hand and the rest ${rest}.`;
    }
    case 'revealTopCardToHandIfMatching':
      return `Reveal the top card of your library. If it's ${cardFilterPhrase(effect.filter)}, put it into your hand.`;
    case 'revealUntilCreatureCards':
      return `${
        !isLiteralAmount(effect.count) && effect.count.kind === 'permanentsExiledThisResolution'
          ? 'Then reveal cards from the top of your library until you reveal that many creature cards.'
          : isLiteralAmount(effect.count)
            ? `Reveal cards from the top of your library until you reveal ${numberWord(effect.count)} creature ${pluralize('card', effect.count)}.`
            : `Reveal cards from the top of your library until you reveal a number of creature cards ${amountEqualTo(effect.count)}.`
      } Put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library.`;
    // "Its owner's library", for `returnToHand`'s reason one arm up: CR 701.19a
    // sends a card to the library it came from, not to the caster's, and a card
    // that behaved one way and printed the other is exactly what this
    // vocabulary exists to prevent.
    case 'putOnLibrary': {
      if (effect.shuffle === true) {
        return `Choose ${who(effect.target)}. Its owner shuffles it into their library.`;
      }
      if (effect.scope === 'allPermanents' && effect.position === 'bottom') {
        const subject = effect.scopeFilter?.cardTypes?.includes('creature') ? 'creatures' : 'permanents';
        return `Put all ${subject} on the bottom of their owners' libraries.`;
      }
      const subject =
        effect.target.kind === 'selfPermanent'
          ? selfPermanentPhrase(cardName, sourceKind)
          : targetsAnyNumber(effect.target) && effect.target.kind === 'targetCardInYourGraveyard'
            ? `any number of ${who(effect.target).replace(/ card\b/u, ' cards')}`
            : who(effect.target);
      const owner = effect.target.kind === 'targetCardInYourGraveyard' ? 'your' : "its owner's";
      if (effect.position === 'secondFromTop') {
        return `Put ${subject} into ${owner} library second from the top.`;
      }
      if (effect.position === 'thirdFromTop') {
        return `Put ${subject} into ${owner} library third from the top.`;
      }
      return `Put ${subject} on ${effect.position === 'top' ? 'top' : 'the bottom'} of ${owner} library.`;
    }
    case 'putSourceAndTargetOnOwnersLibrariesThenShuffle':
      return `Put ${selfPermanentPhrase(cardName, sourceKind)} and ${who(effect.target)} on top of their owners' libraries, then those players shuffle their libraries.`;
    // Three sentences from one primitive, because Magic prints all three and
    // none is a substitution into the others: "Exile target player's graveyard"
    // has a possessive where "Exile all graveyards" has a quantifier.
    // CR 701.22's own template. The shuffle is the sentence rather than a rider
    // on it, which is why nothing here prints "then shuffle" the way
    // `renderSearch` does: the cards never sat in an ordered library to be
    // shuffled afterwards.
    case 'shuffleGraveyardIntoLibrary':
      return effect.includeSelf === true
        ? `Shuffle ${effect.printedSourceReference === 'thisArtifact' ? 'this artifact' : 'this permanent'} and your graveyard into their owner's library.`
        : effect.printedAllCardsFromYourGraveyard === true
          ? 'Shuffle all cards from your graveyard into your library.'
          : "Shuffle your graveyard into its owner's library.";
    case 'shuffleTargetCardsFromGraveyardIntoLibrary':
      return `Target player shuffles up to ${numberWord(effect.upTo)} target ${pluralize('card', effect.upTo)} from their graveyard into their library.`;
    case 'exileColoredPermanentsManaValueChosenX':
      return "Exile each permanent with mana value X or less that's one or more colors.";
    case 'chooseUpToSevenPermanentsFromHand':
      return 'Put up to seven permanent cards from your hand onto the battlefield.';
    case 'exileGraveyard':
      return hasTarget(effect)
        ? "Exile target player's graveyard."
        : effect.whose === 'you'
          ? 'Exile your graveyard.'
          : effect.whose === 'opponent'
            ? "Exile target opponent's graveyard."
            : 'Exile all graveyards.';
    // CR 701.19's own template, shuffle clause and all. The shuffle is printed
    // rather than left implicit because the kernel performs it whether or not
    // the search found anything (CR 701.19c), and an unprinted shuffle is a
    // library reordering the player was never told about.
    case 'searchLibrary': {
      if (effect.insteadIfCount !== undefined && effect.destination === 'hand' && effect.reveal !== true) {
        const alt = numberWord(effect.insteadIfCount.count);
        return `Search your library for a card and put that card into your hand. If ${conditionClause(effect.insteadIfCount.condition)}, instead search your library for ${alt} cards and put those cards into your hand. Then shuffle.`;
      }
      return renderSearch(effect);
    }
    case 'moveSourceLinkedExile':
      return effect.destination === 'hand'
        ? effect.plural === true
          ? "Return the exiled cards to their owners' hands."
          : effect.printedReturn === true
            ? "Return the exiled card to its owner's hand."
            : "Put the exiled card into its owner's hand."
        : effect.plural === true
          ? "Return the exiled cards to the battlefield under their owner's control."
          : "Return the exiled card to the battlefield under its owner's control.";
    case 'exileNonbasicGraveyardAndMatchingLibrary':
      return "Exile all cards from target player's graveyard other than basic land cards. For each card exiled this way, search that player's library for all cards with the same name as that card and exile them. Then that player shuffles.";
    case 'eachPlayerNamesCardThenRevealsTop':
      return "Each player chooses a card name. Then each player reveals the top card of their library. If the card a player revealed has the name they chose, that player puts it into their hand. If it doesn't, that player puts it on the bottom of their library.";
    case 'searchLibraryThenOwnerNamesCard':
      return "Search that player's library for a card, then that player chooses a card name. If you searched for a creature card that doesn't have that name, you may put it onto the battlefield under your control. Then that player shuffles.";
    case 'nameNonlandCardAndExileMatchingOpponentZones':
      return effect.cardType === 'creature'
        ? "Choose a creature card name. Search target opponent's graveyard, hand, and library for any number of cards with that name and exile them. Then that player shuffles."
        : "Choose a nonland card name. Search target opponent's graveyard, hand, and library for any number of cards with that name and exile them. Then that player shuffles.";
    // "A creature card" and not "target creature card", which is the one place
    // this vocabulary's wording departs from the printed cards it was built for.
    // The kernel asks a mid-resolution question here rather than choosing a
    // target (`vocabulary.ts` argues why at the kind), so "target" would print
    // an interaction — making the choice illegal in response — that the effect
    // does not offer. `putOnLibrary`'s rule two arms up is the same rule: a card
    // that behaved one way and printed the other is what this file exists to
    // prevent.
    //
    // "Your hand" and "your control" for `whose: 'you'`, "its owner's" for the
    // other two. That is not a stylistic split: a card in a graveyard is always
    // in its owner's graveyard, so `'you'` makes the owner and the controller
    // the same seat and the shorter wording is exact. Reaching another
    // graveyard, the card goes back to *its* owner, because `moveObject`
    // carries a card's owner onto the battlefield with it and the DSL has no
    // word for a control change — the same sentence `returnFromGraveyard` in
    // `kernel/src/effects.ts` prints and the reason Rise from the Grave is not
    // this effect.
    case 'chooseFromGraveyard': {
      const cards = cardFilterPhrase(effect.filter);
      const zone =
        effect.whose === 'you'
          ? 'your graveyard'
          : effect.whose === 'opponent'
            ? "an opponent's graveyard"
            : 'a graveyard';
      if (effect.destination === 'exile') return `Exile ${cards} from ${zone}.`;
      if (effect.destination === 'hand') {
        return effect.whose === 'you'
          ? `Return ${cards} from ${zone} to your hand.`
          : `Return ${cards} from ${zone} to its owner's hand.`;
      }
      // `control` decides the second half of this sentence and `whose` decides
      // it only when `control` is absent, which is the ordering CR 110.2 asks
      // for: the effect says who controls the permanent, and the graveyard it
      // came out of says so only by default. An explicit `'owner'` prints the
      // owner's clause even out of your own graveyard, where the two seats
      // happen to coincide, because a face that read the seat off the board
      // would say something different on a board where they do not.
      const control = effect.control ?? (effect.whose === 'you' ? 'you' : 'owner');
      const under = control === 'you' ? 'under your control' : "under its owner's control";
      return `Return ${cards} from ${zone} to the battlefield ${under}.${grantSentence(effect.alsoBecomes)}`;
    }
    case 'sacrificeCreatureForReflexiveDestroy':
      return 'You may sacrifice a creature. When you do, destroy target creature or planeswalker.';
    case 'chooseFromBattlefield': {
      const returned = permanentChoiceNoun(effect.filter, false);
      return `Return ${effect.excludeSource === true ? 'another' : articleForWord(returned)} ${returned} you control to its owner's hand.${
        effect.surveilIfAnotherDesertReturned === true
          ? ' If another Desert was returned this way, surveil 1.'
          : ''
      }`;
    }
    case 'blinkPermanent': {
      const count = targetCountOf(effect.target);
      if (count !== null && count > 1) {
        const under = effect.returnController === 'owner' ? "their owners' control" : 'your control';
        return `Exile ${returnGroupPhrase(effect.target, count, 'and/or')}, then return those cards to the battlefield under ${under}.`;
      }
      const self = effect.target.kind === 'selfPermanent' || effect.target.kind === 'selfCreature';
      const under = effect.returnController === 'owner' ? "its owner's control" : 'your control';
      const counter = effect.withPlusOneCounter === true ? ' with a +1/+1 counter on it' : '';
      return `Exile ${who(effect.target)}, then return ${self ? 'it' : 'that card'} to the battlefield under ${under}${counter}.`;
    }
    case 'pairCreatures':
      return effect.target.kind === 'triggeringCreature'
        ? 'You may pair that creature with this creature.'
        : 'You may pair this creature with another unpaired creature you control.';
    case 'chooseFromHand': {
      const base = effect.cardKind === 'basicLand' ? 'basic land' : effect.cardKind;
      const noun = effect.color === undefined ? base : `${COLOR_WORDS[effect.color]} ${base}`;
      return `You may put ${articleForWord(noun)} ${noun} card from your hand onto the battlefield${effect.entersTapped ? ' tapped' : ''}.`;
    }
    case 'returnSourceFromGraveyard':
      if (effect.destination === 'battlefieldFaceDown') {
        return 'Return it to the battlefield face down under your control.';
      }
      return effect.destination === 'hand'
        ? `Return ${cardName} from your graveyard to your hand.`
        : `Return ${cardName} from your graveyard to the battlefield${effect.destination === 'battlefieldTapped' ? ' tapped' : ''}.`;
    case 'returnDepartedSourceToOwnerHand':
      return `Return ${cardName} to its owner's hand.`;
    case 'putDepartedSourceOnTopOfOwnerLibrary':
      return effect.bottom === true
        ? "Put it on the bottom of its owner's library."
        : "Put it on top of its owner's library.";
    case 'shuffleSourceIntoOwnerLibrary':
      return effect.fromBattlefield === true
        ? `${capitalize(cardName)}'s owner shuffles it into their library.`
        : "Shuffle it into its owner's library.";
    case 'returnSourceAuraAttached':
      return `Return this card from its owner's graveyard to the battlefield attached to ${who(effect.target)}.`;
    // CR 701.8's own template. "Cards" is spelled with a number word for one
    // and a numeral for none of them, which is Magic's rule for a count inside
    // rules text, and `pluralize` is what keeps "discards a card" from printing
    // as "discards one cards".
    //
    // `players` replaces the subject outright, `drawCards`' rule at the third
    // primitive to carry the field: Liliana's Specter's "Each opponent
    // discards a card" aims at nobody, so the `noTarget` slot beside the sweep
    // prints nothing. The verb does not move — `PLAYER_SCOPE_PHRASES` is
    // singular precisely so it does not have to.
    case 'discardCards': {
      if (effect.countFrom === 'paidSacrificePower') {
        const subject =
          effect.players === undefined
            ? capitalize(who(effect.target))
            : PLAYER_SCOPE_PHRASES[effect.players];
        return `${subject} discards a number of cards equal to the sacrificed creature's power.`;
      }
      const suffix = effect.random === true ? ' at random' : '';
      const count = effect.countFrom === 'chosenX' ? 'X' : effect.count;
      const kickedSuffix = effect.countFrom === 'timesKicked' ? ' for each time it was kicked' : '';
      if (effect.players === undefined && effect.target.kind === 'noTarget') {
        const lead = effect.printedImperative === true ? 'Discard' : 'You discard';
        const unless =
          effect.unlessDiscardCardType !== undefined
            ? ` unless you discard ${articleForWord(effect.unlessDiscardCardType)} ${effect.unlessDiscardCardType} card`
            : effect.unlessCondition !== undefined
              ? ` unless ${conditionClause(effect.unlessCondition)}`
              : '';
        if (count === 'all') return `${lead} your hand.`;
        return count === 1
          ? `${lead} a card${suffix}${unless}.`
          : `${lead} ${typeof count === 'number' ? numberWord(count) : count} cards${suffix}${unless}.`;
      }
      const subject =
        effect.players === undefined ? capitalize(who(effect.target)) : PLAYER_SCOPE_PHRASES[effect.players];
      const unless =
        effect.unlessDiscardCardType !== undefined
          ? ` unless they discard ${articleForWord(effect.unlessDiscardCardType)} ${effect.unlessDiscardCardType} card`
          : '';
      if (count === 'all') return `${subject} discards their hand.`;
      return count === 1
        ? `${subject} discards a card${suffix}${kickedSuffix}${unless}.`
        : `${subject} discards ${typeof count === 'number' ? numberWord(count) : count} cards${suffix}${kickedSuffix}${unless}.`;
    }
    // Three sentences, and Coercion prints all three: the reveal, the choice,
    // and the discard. They are one effect and not three, because anything
    // printed between the reveal and the choice could change the hand that was
    // shown (`chooseDiscardEffect`), so the primitive that shows the cards is
    // the primitive that takes them.
    //
    // "You choose" rather than "its controller chooses": the chooser is this
    // effect's own controller, which is who "you" means in rules text on a card
    // (CR 109.5), and the alternative wording would be a lie on a card whose
    // controller is not its owner.
    //
    // The noun phrase comes from the search builders rather than from two
    // literals here, which is what lets Duress print "a noncreature, nonland
    // card from it" without this arm learning how a filter reads. An absent
    // filter is the case that had to stay byte-identical: `cardFilterPhrase({})`
    // is "a card" and `searchPluralPhrase({}, 'two')` is "two cards", which is
    // exactly what the two literals said, so Coercion's line has not moved.
    case 'chooseDiscard': {
      const noun =
        effect.count === 1
          ? cardFilterPhrase(effect.filter ?? {})
          : searchPluralPhrase(effect.filter ?? {}, numberWord(effect.count));
      const discarded = effect.count === 1 ? 'that card' : 'those cards';
      return `${capitalize(who(effect.target))} reveals their hand. You choose ${noun} from it. That player discards ${discarded}.`;
    }
    // `gainLife`'s sentence with the other verb, and the `noTarget` slot means
    // the same thing it means there: the controller.
    //
    // A `targetOpponent` life loss prints "Target opponent", never "Each
    // opponent". This kernel seats two players so the two phrases pick out the
    // same player, and they are still different cards: CR 115.1 makes one of
    // them choosable, so hexproof answers it and "each opponent" it does not.
    // Printing the phrase the kernel does not perform is the one failure this
    // renderer exists to prevent, and this comment used to close by saying a
    // set that wanted the untargeted line wanted a target kind that did not
    // exist yet. It got the shape wrong as well as the tense: what arrived was
    // a scope rather than a target kind, because the line chooses nobody.
    //
    // `players` is that scope, and it is read here rather than paraphrased:
    // `PLAYER_SCOPE_PHRASES` holds one whole subject per member, so a third
    // member prints its own sentence instead of inheriting this one's. It
    // replaces the subject outright for `drawCards`' reason at the same field:
    // the loss is aimed at nobody, so the `noTarget` slot beside it prints
    // nothing, and `checkPlayerSweep` is what keeps that from being a silent
    // drop.
    case 'loseLife': {
      if (effect.amountFrom === 'triggeringPlayerLifeHalfRoundedUp') {
        return `${capitalize(who(effect.target))} loses half their life, rounded up.`;
      }
      if (effect.amountFrom === 'twiceControlledArtifacts') {
        return `${capitalize(who(effect.target))} loses X life, where X is twice the number of artifacts you control.`;
      }
      if (!isLiteralAmount(effect.amount) && effect.amount.kind === 'thirdOfLifeRoundedUp') {
        const subject =
          effect.players === undefined
            ? capitalize(who(effect.target))
            : PLAYER_SCOPE_PHRASES[effect.players];
        return `${subject} loses a third of their life, rounded up.`;
      }
      const life = isLiteralAmount(effect.amount)
        ? `${effect.amount} life`
        : effect.amount.kind === 'triggeringDamageAmount'
          ? 'that much life'
          : printedCount(effect.amount)?.form === 'forEach'
            ? `1 life for each ${printedCount(effect.amount)!.tally}`
            : `life ${amountEqualTo(effect.amount)}`;
      if (effect.players !== undefined) return `${PLAYER_SCOPE_PHRASES[effect.players]} loses ${life}.`;
      return effect.target.kind === 'noTarget'
        ? `You lose ${life}.`
        : `${capitalize(who(effect.target))} loses ${life}.`;
    }
    // CR 118.5's own line. "Becomes" rather than "is set to": the printed
    // wording on every card that does this, and the one that says the change
    // is a life gain or loss of the difference rather than an assignment —
    // which is exactly what `setLife` does in the kernel, so the sentence and
    // the behavior say the same thing.
    case 'setLife':
      if (effect.startingLife === true) {
        return `${effect.players === undefined ? 'Your' : `${PLAYER_SCOPE_PHRASES[effect.players]}'s`} life total becomes equal to ${effect.players === undefined ? 'your' : 'their'} starting life total.`;
      }
      if (
        effect.players === undefined &&
        !isLiteralAmount(effect.amount) &&
        effect.amount.kind === 'countMatching'
      )
        return `Count ${computedPhrase(effect.amount)}. Your life total becomes that number.`;
      return `${
        effect.players === undefined
          ? 'Your life total'
          : `${PLAYER_SCOPE_PHRASES[effect.players]}'s life total`
      } becomes ${
        isLiteralAmount(effect.amount)
          ? `${effect.amount}.`
          : effect.amount.kind === 'sourceCounterCount'
            ? `${computedPhrase(effect.amount)}.`
            : `a number ${amountEqualTo(effect.amount)}.`
      }`;
    case 'givePoisonCounters': {
      const counters = effect.count === 1 ? 'a poison counter' : `${effect.count} poison counters`;
      return effect.target.kind === 'noTarget'
        ? `You get ${counters}.`
        : `${capitalize(who(effect.target))} gets ${counters}.`;
    }
    case 'takeExtraTurn':
      return effect.target.kind === 'noTarget'
        ? 'Take an extra turn after this one.'
        : `${capitalize(who(effect.target))} takes an extra turn after this one.`;
    case 'additionalCombatPhase':
      return 'After this phase, there is an additional combat phase.';
    case 'grantFlashbackUntilEndOfTurn': {
      if (effect.scope === 'yourGraveyardInstantOrSorcery') {
        return 'Each instant and sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost.';
      }
      if (effect.printedCastThisTurn === true) {
        return `You may cast ${who(effect.target)} this turn. If that spell would be put into your graveyard, exile it instead.`;
      }
      const reminder =
        effect.printedReminder === true
          ? ' (You may cast that card from your graveyard for its flashback cost. Then exile it.)'
          : '';
      const targetText = who(effect.target).replace(' from your graveyard', ' in your graveyard');
      return `${capitalize(targetText)} gains flashback until end of turn. The flashback cost is equal to its mana cost.${reminder}`;
    }
    case 'transformSelf': {
      if (effect.unattachFirst === true) {
        const unattachSubject =
          effect.printedSourceReference === 'cardNameFirstWord' ? cardName.split(/[\s,]/u)[0]! : cardName;
        return `Unattach ${unattachSubject}, then transform it.`;
      }
      const subject =
        effect.printedSourceReference === 'cardName'
          ? cardName
          : effect.printedSourceReference === 'cardNameBeforeComma'
            ? cardName.split(',')[0]!
            : effect.printedSourceReference === 'cardNameFirstWord'
              ? cardName.split(/[\s,]/u)[0]!
              : effect.printedSourceReference === 'thisArtifact'
                ? 'this artifact'
                : effect.printedSourceReference === 'thisEquipment'
                  ? 'this Equipment'
                  : effect.printedSourceReference === 'thisEnchantment'
                    ? 'this enchantment'
                    : effect.printedSourceReference === 'thisLand'
                      ? 'this land'
                      : 'this creature';
      const action =
        effect.untapFirst === true
          ? `untap ${subject}, then transform it.`
          : effect.untapAfter === true
            ? `transform ${subject}, then untap it.`
            : effect.tapFirst === true
              ? `tap ${subject}, then transform it.`
              : `transform ${subject}.`;
      if (effect.onlyIf !== undefined) {
        return `Then if ${conditionClause(effect.onlyIf.condition)}, ${action}`;
      }
      return effect.ifCreatureCardDiscardedThisWay === true
        ? `If a creature card is discarded this way, ${action}`
        : capitalize(action);
    }
    case 'revealTopCardMayPlayOrExile':
      return "Reveal the top card of your library. You may play that card without paying its mana cost. If you don't, exile it.";
    case 'revealTopCardBranchByType': {
      const tokenSentence = renderTokenClause(1, effect.creatureToken);
      const tokenClause = `${tokenSentence.charAt(0).toLowerCase()}${tokenSentence.slice(1)}`;
      return `Reveal the top card of your library. If it's a creature card, ${tokenClause} If it's a land card, put that card onto the battlefield under your control. If it's a noncreature, nonland card, you gain ${String(effect.otherGainLife)} life.`;
    }
    case 'eachPlayerDiscardsHandDrawsGreatest':
      return 'Each player discards their hand, then draws cards equal to the greatest number of cards a player discarded this way.';
    case 'chooseCardInHandDiscardRest':
      return `${capitalize(who(effect.target))} chooses a card in their hand and discards the rest.`;
    case 'setCreatureCharacteristicsUntilEndOfTurn': {
      const subj = who(effect.target);
      if (effect.power === undefined || effect.toughness === undefined) {
        return `${capitalize(subj)} loses all abilities until end of turn.`;
      }
      const colors =
        effect.colors === undefined ? '' : `${effect.colors.map((c) => COLOR_WORDS[c]).join(' and ')} `;
      const subtypes = effect.subtypes === undefined ? '' : `${effect.subtypes.join(' ')} `;
      const loses = effect.loseAllAbilities === true ? 'loses all abilities and ' : '';
      const gains =
        effect.grantKeywords === undefined || effect.grantKeywords.length === 0
          ? ''
          : ` and gains ${joinWithAnd(effect.grantKeywords.map((kw) => KEYWORD_PRINT_NAMES[kw]))}`;
      return `Until end of turn, ${subj} ${loses}becomes ${articleForWord(`${colors}${subtypes}`.trim())} ${colors}${subtypes}with base power and toughness ${effect.power}/${effect.toughness}${gains}.`;
    }
    case 'sacrificeSelfAtEndOfCombat':
      return 'Sacrifice it at end of combat.';
    case 'skipNextCombatPhase':
      return `${capitalize(who(effect.target))} skips their next combat phase.`;
    case 'endTheTurn':
      return effect.onlyIf === undefined
        ? 'End the turn.'
        : `If ${conditionClause(effect.onlyIf.condition)}, end the turn.`;
    case 'drawCardsWhenCreatureDealsCombatDamageThisTurn':
      return `Choose ${who(effect.target)}. Whenever that creature deals combat damage to a player or planeswalker this turn, draw that many cards.`;
    case 'controlPlayerNextTurn':
      return `You control ${who(effect.target)} during that player's next turn.`;
    case 'searchZonesForCardAndAttach': {
      const zonePhrase = effect.zones.length === 2 ? 'graveyard and/or library' : effect.zones[0]!;
      const named =
        effect.filter.names !== undefined && effect.filter.names.length > 0
          ? `a card named ${joinWithOr(effect.filter.names)}`
          : 'a card';
      const shuffle = effect.zones.includes('library')
        ? ' If you search your library this way, shuffle.'
        : '';
      return `Search your ${zonePhrase} for ${named} and put it onto the battlefield attached to ${who(effect.target)}.${shuffle}`;
    }
    case 'searchLibraryForCopiesOfControlledCreatures':
      return 'For each creature you control, you may search your library for a creature card with the same name as that creature. Put those cards onto the battlefield, then shuffle.';
    case 'scrambleControl':
      return `For each ${permanentChoiceNoun(effect.filter, false)}, choose a player at random. Then each player gains control of each permanent for which they were chosen.${effect.untap === true ? ' Untap those permanents.' : ''}`;
    case 'putSourceCardOnTopOfLibrary':
      return 'Then put this card on top of your library.';
    case 'transformMatching':
      return `Transform all ${joinWithAnd(effect.filter.subtypes.map(englishPlural))}.`;
    case 'preventCombatDamageExceptBySubtypes':
      return `Prevent all combat damage that would be dealt this turn by creatures other than ${joinWithAnd(effect.excludedSubtypes.map(englishPlural))}.`;
    case 'dealDamageToTargetAndControlledCreature': {
      const first = isLiteralAmount(effect.amount) ? String(effect.amount) : 'X';
      const second = isLiteralAmount(effect.creatureAmount) ? String(effect.creatureAmount) : 'X';
      const recipient =
        effect.opponentPlayerOrPlaneswalkerOnly === true
          ? 'target opponent or planeswalker'
          : who(effect.target);
      return `It deals ${first} damage to ${recipient} and ${second} damage to up to one target creature that player or that planeswalker's controller controls.`;
    }
    case 'searchLibraryExileThenOpponentMayReturnOrDraw':
      return `Search your library for a card, exile it, then shuffle. Any opponent may have you put that card into your hand. If no player does, you draw ${numberWord(effect.drawCount)} cards.`;
    case 'lookAtTopPutMatchingToBattlefield':
      return `Look at the top ${numberWord(effect.count)} cards of your library. You may put one of those cards onto the battlefield if it has the same name as a permanent. Put the rest on the bottom of your library in any order.`;
    case 'lookAtTopRevealToHandRestBottom': {
      const noun = cardFilterPhrase(effect.filter);
      const takeText = effect.take === 'any' ? `any number of ${noun}s` : `${articleForWord(noun)} ${noun}`;
      const moved = effect.take === 'any' ? 'the revealed cards' : 'it';
      return `Look at the top ${numberWord(effect.count)} cards of your library. You may reveal ${takeText} from among them and put ${moved} into your hand. Put the rest on the bottom of your library in any order.`;
    }
    case 'returnAllFromYourGraveyardToHand':
      return 'Return all cards from your graveyard to your hand.';
    case 'grantNoMaximumHandSizeForRestOfGame':
      return 'You have no maximum hand size for the rest of the game.';
    case 'lookAtTopMayCastFree': {
      const types = effect.filter.cardTypes ? joinWithOr([...effect.filter.cardTypes]) : 'card';
      return `you may look at the top card of your library. You may cast it without paying its mana cost if it's ${articleForWord(types)} ${types} spell.`;
    }
    case 'becomeCopyOfTargetExceptSelfAbility':
      return 'you may have this creature become a copy of another target creature, except it has this ability.';
    case 'animateTargetArtifact':
      return `Target artifact becomes an artifact creature with base power and toughness ${String(effect.power)}/${String(effect.toughness)}.`;
    case 'createTokenCopyOfTriggeringObject':
      return effect.mayPay === undefined
        ? "Create a token that's a copy of that artifact."
        : `you may pay ${formatManaCost(effect.mayPay)}. If you do, create a token that's a copy of that artifact.`;
    case 'imprintEachPlayerTopCards':
      return `each player exiles the top ${numberWord(effect.count)} cards of their library.`;
    case 'exileTriggeringSpellMayCastOtherLinked':
      return 'that player exiles it. If the player does, they may cast a spell from among other cards exiled with this artifact without paying its mana cost.';
    case 'attachTargetEquipmentToTargetCreature':
      return 'Attach target Equipment you control to target creature you control.';
    case 'setPlayerLifeTotal':
      return `${capitalize(who(effect.target))}'s life total becomes ${
        isLiteralAmount(effect.amount) ? `${effect.amount}.` : `a number ${amountEqualTo(effect.amount)}.`
      }`;
    case 'loseGame':
      return effect.target.kind === 'noTarget'
        ? 'You lose the game.'
        : `${capitalize(who(effect.target))} loses the game.`;
    case 'separateIntoPilesSacrifice':
      return `Separate all permanents ${who(effect.target)} controls into two piles. That player sacrifices all permanents in the pile of their choice.`;
    case 'sacrificeSelfIfEnchantedCreatureHasCounters':
      return `${effect.printedThen === true ? 'Then if' : 'If'} it has ${numberWord(effect.atLeast)} or more ${counterName(effect.counter)} counters on it, sacrifice this Aura.`;
    case 'keepPermanentOfEachTypeThenSacrificeRest':
      return 'Each opponent chooses a permanent they control of each permanent type and sacrifices the rest.';
    case 'castSorceriesAsThoughFlashUntilYourNextTurn':
      return 'Until your next turn, you may cast sorcery spells as though they had flash.';
    case 'winGame':
      return effect.onlyIfLibraryEmpty === true
        ? 'Then if your library has no cards in it, you win the game.'
        : 'You win the game.';
    // Fog's line, unchanged. No count and no recipient, because the effect has
    // neither: it prevents all of it, for everyone, for the turn.
    case 'preventCombatDamage':
      if (effect.fromExcludeColors !== undefined && effect.fromExcludeColors.length > 0) {
        const excluded = effect.fromExcludeColors.map((c) => `non${COLOR_WORDS[c]}`).join(', ');
        return `Prevent all combat damage that would be dealt by ${excluded} creatures this turn.`;
      }
      return 'Prevent all combat damage that would be dealt this turn.';
    case 'preventCombatDamageToYou':
      return 'Prevent all combat damage that would be dealt to you this turn.';
    case 'transformCreatureUntilEndOfTurn': {
      const subject =
        effect.scope === 'creaturesThatPlayerControls'
          ? `each creature ${who(effect.target)} controls`
          : who(effect.target);
      const colorText =
        effect.colors.length === 0 ? 'colorless' : joinWithAnd(effect.colors.map((c) => COLOR_WORDS[c]));
      return `Until end of turn, ${subject} loses all abilities and becomes ${articleForWord(colorText)} ${colorText} ${effect.subtypes.join(' ')} with base power and toughness ${effect.power}/${effect.toughness}.`;
    }
    case 'detainPermanent': {
      const plural = targetCountOf(effect.target) !== null && (effect.target.count ?? 0) > 1;
      const detained = `Detain ${who(effect.target)}.`;
      return plural
        ? `${detained} (Until your next turn, those ${effect.target.kind === 'targetCreatureOpponentControls' ? 'creatures' : 'permanents'} can't attack or block and their activated abilities can't be activated.)`
        : `${detained} (Until your next turn, that ${effect.target.kind === 'targetCreatureOpponentControls' ? 'creature' : 'permanent'} can't attack or block and its activated abilities can't be activated.)`;
    }
    case 'chooseBlockersThisCombat':
      return 'You choose which creatures block this combat and how those creatures block.';
    // Dawn Charm's first mode, aimed rather than blanket: one named creature,
    // every source of damage rather than only combat. Printed the way Dawn
    // Charm, Indestructible Aura and Shielded Passage print it, and the way
    // the blanket kind below already does (mtg-lab #218).
    case 'preventAllDamageToTarget':
      return `Prevent all damage that would be dealt to ${effect.printedPronoun ?? (effect.target.kind === 'thatCreature' ? 'it' : who(effect.target))} this turn.`;
    case 'preventAllDamageToYouAndCreaturesYouControl':
      return effect.allCreaturesOnly === true
        ? 'Prevent all damage that would be dealt to creatures this turn.'
        : 'Prevent all damage that would be dealt to you and creatures you control this turn.';
    case 'preventNextDamage':
      return `Prevent the next ${effect.amount} damage that would be dealt to ${
        effect.scope !== undefined
          ? EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter)
          : effect.target.kind === 'noTarget'
            ? 'you'
            : who(effect.target)
      } this turn.`;
    case 'redirectNextDamageFromChosenSource':
      return `The next ${String(effect.amount)} damage that a source of your choice would deal to you and/or permanents you control this turn is dealt to ${who(effect.target)} instead.`;
    case 'preventNextDamageToYouAndRetaliate': {
      const amount =
        isLiteralAmount(effect.amount) || effect.amount.kind !== 'chosenX'
          ? isLiteralAmount(effect.amount)
            ? String(effect.amount)
            : `an amount ${amountEqualTo(effect.amount)}`
          : 'X';
      if (effect.target.kind === 'noTarget') {
        return `Prevent the next ${amount} damage that would be dealt to you this turn.`;
      }
      return `Prevent the next ${amount} damage that would be dealt to you this turn. If damage is prevented this way, ${cardName} deals that much damage to ${who(effect.target)}.`;
    }
    case 'cantCastSpellsThisTurn':
      return "Your opponents can't cast spells this turn.";
    case 'rollForLootBox': {
      const box = (token: { readonly name: string }) => `${articleForWord(token.name)} ${token.name} token`;
      const roll = effect.bonus === undefined ? 'Roll a d20.' : `Roll a d20 and add ${effect.bonus}.`;
      return `${roll} On a natural 1, you get 1 popularity. Otherwise, on 9 or less, create ${box(effect.bronze)}; on 10–19, create ${box(effect.silver)}; on 20 or more, create ${box(effect.gold)}.`;
    }
    case 'protectSpellsAndCreaturesFromSpellColorsThisTurn': {
      const colors = joinWithOr(effect.colors.map((color) => COLOR_WORDS[color]));
      return `Spells you control can't be countered by ${colors} spells this turn, and creatures you control can't be the targets of ${colors} spells this turn.`;
    }
    case 'flipCoin': {
      const branch = (effects: readonly Effect[] | undefined): string | null => {
        if (effects === undefined) return null;
        return joinWithAnd(
          renderEffectList(effects, cardName).map((sentence) => {
            const clause = asClause(sentence, cardName);
            return clause.endsWith('.') ? clause.slice(0, -1) : clause;
          }),
        );
      };
      const win = branch(effect.winEffects);
      const loss = branch(effect.loseEffects);
      return [
        'Flip a coin.',
        ...(win === null ? [] : [`If you win the flip, ${win}.`]),
        ...(loss === null ? [] : [`If you lose the flip, ${loss}.`]),
      ].join(' ');
    }
    // One verb and one target, and no rider anywhere: the hold this cannot
    // clear belongs to the untap step rather than to this sentence, so the
    // printed line says nothing about it. `who` carries the filter, which is
    // what turns the widest space into Voltaic Key's "target artifact".
    case 'untapPermanent':
      if (effect.printedSubject === 'them') return 'Untap them.';
      if (effect.scope === 'targetAndCreaturesSharingColor') {
        return `Untap ${EFFECT_SCOPE_PHRASES[effect.scope](who(effect.target), prior, undefined)}.`;
      }
      if (effect.scope !== undefined) {
        const phrase = EFFECT_SCOPE_PHRASES[effect.scope](who(effect.target), prior, effect.scopeFilter);
        if (effect.scope === 'allPermanents' && effect.excludeSource !== true) {
          return `Untap ${phrase}.`;
        }
        return `Untap all ${effect.excludeSource === true ? 'other ' : ''}${phrase}.`;
      }
      return `Untap ${effect.printedSubject === 'it' ? 'it' : who(effect.target)}.`;
    case 'tapOrUntapPermanent':
      return `You may tap or untap ${who(effect.target)}.`;
    case 'untapPermanents':
      return `Untap up to ${numberWord(effect.upTo)} ${permanentChoiceNoun(effect.filter, true)}${effect.youControl === true ? ' you control' : ''}.`;
    case 'skipNextUntap':
      if (effect.target.kind === 'selfCreature') {
        return "This creature doesn't untap during your next untap step.";
      }
      if ('count' in effect.target && effect.target.count !== undefined && effect.target.count > 1) {
        return "Those permanents don't untap during their controllers' next untap steps.";
      }
      return `${capitalize(who(effect.target))} doesn't untap during its controller's next untap step.`;
    case 'gainControlUntilEndOfTurn':
      if (effect.scope !== undefined) {
        return `Gain control of ${EFFECT_SCOPE_PHRASES[effect.scope](who(effect.target), prior, effect.scopeFilter)} until end of turn.`;
      }
      return `Gain control of ${who(effect.target)} until end of turn.`;
    case 'gainControl':
      if (effect.maxPowerEqualsControlledCreatures === true) {
        return `Gain control of ${who(effect.target)} with power less than or equal to the number of creatures you control.`;
      }
      return effect.duration === 'whileYouControlSource'
        ? `Gain control of ${effect.target.kind === 'targetCreature' && effect.target.filter?.subtypes !== undefined ? who(effect.target).replace(/ creature$/u, '') : who(effect.target)} for as long as you control ${sourceKind === undefined ? cardName : `this ${sourceKind}`}.`
        : effect.duration === 'whileSourceRemains'
          ? `Gain control of ${who(effect.target)} for as long as ${cardName} remains on the battlefield.`
          : `Gain control of ${who(effect.target)}.`;
    case 'exchangeControl':
      return effect.exchangeSource === true
        ? `Exchange control of ${selfPermanentPhrase(cardName, sourceKind)} and ${who(effect.target)}.`
        : 'Exchange control of two target creatures.';
    case 'addSubtype': {
      const subtype = withArticle(effect.subtype);
      return effect.target.kind === 'thatCreature'
        ? `It becomes ${subtype} in addition to its other types.`
        : `${capitalize(who(effect.target))} becomes ${subtype} in addition to its other types.`;
    }
    case 'targetPlayerGainsControlOfSelfPermanent':
      return sourceKind === 'land' && effect.target.kind === 'triggeringPlayer'
        ? `That creature's controller gains control of ${selfPermanentPhrase(cardName, sourceKind)}.`
        : `${capitalize(who(effect.target))} gains control of ${selfPermanentPhrase(cardName, sourceKind)}.`;
    // The printed order is the subject's, not the verb's, which is why this is
    // the `capitalize(who(...))` form rather than the imperative one above it:
    // Magic says "Target creature gains flying until end of turn", never
    // "Grant flying to target creature". `KEYWORD_PRINT_NAMES` is what makes
    // `firstStrike` print as two words.
    //
    // Scoped, the subject is the group and the verb loses its `s`: "Creatures
    // you control gain trample until end of turn" is Overwhelming Stampede's
    // second clause word for word, and Cleaver Riot's whole line. That is the
    // only thing the two forms disagree about — the same one-word difference
    // `renderPump` takes a `singular` flag for — so this is one template with
    // two subjects rather than two templates.
    case 'grantKeywordUntilEndOfTurn': {
      const scopedSubject =
        effect.scope === undefined
          ? ''
          : `${effect.excludeSource === true ? 'other ' : ''}${subjectGroupPhrase(
              effect.scope,
              who(effect.target),
              prior,
              effect.scopeFilter,
              effect.printedSubtypeCreatures,
            )}`;
      const subject =
        effect.scope === undefined
          ? effect.printedSubject === 'it'
            ? 'it'
            : effect.target.kind === 'selfPermanent' && cardName === 'this Vehicle'
              ? 'this Vehicle'
              : who(effect.target)
          : scopedSubject;
      const keywords = [effect.keyword, ...(effect.additionalKeywords ?? [])].map(
        (keyword) => GRANTABLE_KEYWORD_PRINT_NAMES[keyword],
      );
      const granted = joinWithAnd(keywords);
      if (effect.scope === undefined && effect.target.countDevotion !== undefined) {
        return `${capitalize(subject)} each gain ${granted} until end of turn, where X is your devotion to ${COLOR_WORDS[effect.target.countDevotion]}.`;
      }
      const pluralTarget =
        effect.scope === undefined &&
        (targetsAnyNumber(effect.target) || (targetCountOf(effect.target) ?? 1) > 1);
      const gains = effect.scope === undefined && !pluralTarget ? 'gains' : 'gain';
      if (effect.removeKeywordAbility !== undefined) {
        return `Until end of turn, ${subject} loses ${effect.removeKeywordAbility} and ${gains} ${granted}.`;
      }
      if (effect.duration === 'untilYourNextTurn') {
        return `Until your next turn, ${subject} ${gains} ${granted}.`;
      }
      if (effect.duration === 'whileYouControlSource') {
        const source = sourceKind === undefined ? cardName : `this ${sourceKind}`;
        return `${capitalize(subject)} ${gains} ${granted} for as long as you control ${source}.`;
      }
      const base = `${capitalize(subject)} ${gains} ${granted} until end of turn.`;
      if (effect.onlyIfSubtype !== undefined) {
        return `If it's ${withArticle(effect.onlyIfSubtype)}, it ${gains} ${granted} until end of turn.`;
      }
      if (effect.onlyIf === undefined) return base;
      const prefix = effect.onlyIf.abilityWord ? `${effect.onlyIf.abilityWord} — ` : '';
      const also = effect.onlyIf.printedAlso === true ? ' also' : '';
      if (effect.onlyIf.printedThoseCreatures === true) {
        return `${prefix}If ${conditionClause(effect.onlyIf.condition)}, those creatures${also} ${gains} ${granted} until end of turn.`;
      }
      if (effect.onlyIf.abilityWord !== undefined) {
        return `${effect.onlyIf.abilityWord} — ${capitalize(subject)}${also} ${gains} ${granted} until end of turn if ${conditionClause(effect.onlyIf.condition)}.`;
      }
      return `If ${conditionClause(effect.onlyIf.condition)}, ${subject}${also} ${gains} ${granted} until end of turn.`;
    }
    case 'grantProtectionFromChosenColorUntilEndOfTurn': {
      if (effect.protectScope !== undefined) {
        const subtypes = effect.protectScopeFilter?.subtypes;
        const noun = subtypes?.[0] ? `${englishPlural(subtypes[0])} you control` : 'creatures you control';
        return `Choose a color. If you do, ${noun} gain protection from the chosen color until end of turn.`;
      }
      const grant = (subject: string, verb: string): string =>
        `${subject} ${verb} protection from the color of your choice until end of turn.`;
      if (effect.target.kind === 'noTarget') return grant('You', 'gain');
      const first = grant(effect.printedSubject === 'it' ? 'It' : capitalize(who(effect.target)), 'gains');
      return effect.fatefulHour === true
        ? `${first}\nFateful hour — If you have 5 or less life, instead ${grant('you and each permanent you control', 'gain')}`
        : first;
    }
    case 'grantChosenKeywordUntilEndOfTurn': {
      const subject = effect.printedSubject === 'it' ? 'It' : capitalize(who(effect.target));
      const choices = effect.keywords.map((keyword) => GRANTABLE_KEYWORD_PRINT_NAMES[keyword]);
      return `${subject} gains your choice of ${joinWithOr(choices)} until end of turn.`;
    }
    case 'regeneratePermanent': {
      const regenerated =
        effect.scope === undefined
          ? `Regenerate ${who(effect.target)}.`
          : effect.printedAll === true
            ? `Regenerate all ${subjectGroupPhrase(effect.scope, who(effect.target), prior, effect.scopeFilter, effect.printedSubtypeCreatures)}.`
            : `Regenerate ${EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter)}.`;
      const gated =
        effect.onlyIfTargetToughnessAtLeast !== undefined
          ? `Then if that creature's toughness is ${String(effect.onlyIfTargetToughnessAtLeast)} or greater, regenerate it.`
          : regenerated;
      return effect.printedReminder === true
        ? `${gated} (The next time that creature would be destroyed this turn, instead tap it, remove it from combat, and heal all damage on it.)`
        : gated;
    }
    // The subject's order again, and "this turn" rather than "until end of
    // turn": both phrases name the same duration and Magic picks between them
    // by what the sentence is about. A characteristic a creature *gains* is
    // held until the end of the turn; a combat rule it is *under* applies this
    // turn. Goblin Tunneler and Alluring Siren both print the second.
    case 'cantBeRegeneratedThisTurn':
      return "It can't be regenerated this turn.";
    case 'cantBeBlockedThisTurn': {
      const byQualifier =
        effect.by === 'tokens'
          ? ' by creature tokens'
          : effect.byMaxPower !== undefined
            ? ` by creatures with power ${String(effect.byMaxPower)} or less`
            : '';
      if (effect.allCreatures === true) {
        return `Creatures can't be blocked${byQualifier} this turn.`;
      }
      const subject =
        effect.scope === undefined
          ? capitalize(who(effect.target))
          : capitalize(EFFECT_SCOPE_PHRASES[effect.scope](who(effect.target), prior, effect.scopeFilter));
      return `${subject} can't be blocked${byQualifier} this turn.`;
    }
    case 'cantBlockThisTurn': {
      const subject =
        effect.scope === undefined
          ? capitalize(who(effect.target))
          : capitalize(EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter));
      const base = `${subject} can't ${effect.alsoCantAttack === true ? 'attack or block' : 'block'} this turn.`;
      if (effect.onlyIf === undefined) return base;
      const prefix = effect.onlyIf.abilityWord === undefined ? '' : `${effect.onlyIf.abilityWord} — `;
      return `${prefix}If ${conditionClause(effect.onlyIf.condition)}, ${base[0]!.toLowerCase()}${base.slice(1)}`;
    }
    case 'blocksThisTurnIfAble': {
      const subject =
        effect.scope === undefined
          ? capitalize(who(effect.target))
          : capitalize(EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter));
      return `${subject} blocks this turn if able.`;
    }
    case 'blocksSourceThisTurnIfAble':
      return `${capitalize(who(effect.target))} blocks this creature this turn if able.`;
    case 'canBlockAdditionalCreatureThisTurn':
      return `${capitalize(who(effect.target))} can block an additional creature this turn.`;
    case 'mustBeBlockedThisTurnIfAble': {
      const subject =
        effect.scope === undefined
          ? effect.target.kind === 'thatCreature'
            ? 'It'
            : capitalize(who(effect.target))
          : capitalize(EFFECT_SCOPE_EACH_PHRASES[effect.scope](who(effect.target), effect.scopeFilter));
      return `${subject} must be blocked this turn if able.`;
    }
    case 'watchCreatureDiesThisTurn': {
      if (effect.delayedEffect.kind === 'returnToOwnersHand') {
        return `Until end of turn, ${who(effect.target)} gains "When this creature dies, return it to its owner's hand."`;
      }
      const consequence =
        effect.delayedEffect.kind === 'gainLife'
          ? `you gain ${String(effect.delayedEffect.amount)} life`
          : effect.delayedEffect.kind === 'dealDamageToController'
            ? `${cardName} deals ${String(effect.delayedEffect.amount)} damage to the creature's controller`
            : effect.delayedEffect.kind === 'exileControllerGraveyard'
              ? "exile its controller's graveyard"
              : `its controller gets ${effect.delayedEffect.count === 1 ? 'a poison counter' : `${numberWord(effect.delayedEffect.count)} poison counters`}`;
      if (effect.target.kind === 'thatCreature') {
        return `When that creature dies this turn, ${consequence}.`;
      }
      const chosen =
        effect.printedOpponentControls === true
          ? who(effect.target).replace(" you don't control", ' an opponent controls')
          : who(effect.target);
      return `Choose ${chosen}. When that creature dies this turn, ${consequence}.`;
    }
    case 'cantBlockSourceThisTurn':
      return `${capitalize(who(effect.target))} can't block this creature this turn.`;
    case 'attacksYouThisTurnIfAble':
      return `${capitalize(
        effect.printedOpponentControls === true
          ? who(effect.target).replace(" you don't control", ' an opponent controls')
          : who(effect.target),
      )} attacks you this turn if able.`;
    case 'setColorsUntilEndOfTurn':
      return `${capitalize(who(effect.target))} becomes ${colorPhrase(effect.colors)} until end of turn.`;
    case 'attacksThisTurnIfAble':
      return `${capitalize(who(effect.target))} attacks this turn if able.`;
    case 'creatureAttacksSourceNextTurnIfAble':
      return `${capitalize(who(effect.target))} attacks ${
        sourceKind === 'planeswalker' ? (cardName.split(',')[0] ?? cardName) : cardName
      } during its controller's next turn if able.`;
    case 'creaturesAttackSourceNextTurnIfAble':
      return `During ${who(effect.target)}'s next turn, creatures that player controls attack ${
        sourceKind === 'planeswalker' ? (cardName.split(',')[0] ?? cardName) : cardName
      } if able.`;
    case 'canAttackThisTurnAsThoughNoDefender':
      return `${capitalize(who(effect.target))} can attack this turn as though it didn't have defender.`;
    case 'exileTargetsCreateTokenPerController': {
      const tokenText = renderTokenClause(1, effect.token).replace(/^Create /u, '');
      return `Exile X target creatures. For each creature exiled this way, its controller creates ${tokenText}`;
    }
    case 'counterSpellCreateToken': {
      const tokenText = renderTokenClause(1, effect.token).replace(/^Create /u, '');
      const filterText = spellFilterPhrase(effect.spellFilter).replace(/spells$/u, 'spell');
      return `Counter target ${filterText}. Its controller creates ${tokenText}`;
    }
    case 'createTokenEachOpponent': {
      const tokenText = renderTokenClause(effect.count, effect.token).replace(/^Create /u, '');
      return `Each opponent creates ${tokenText}`;
    }
    case 'shuffleHandsAndGraveyardsIntoLibraries':
      return 'Each player shuffles their hand and graveyard into their library.';
    case 'exileThisSpell':
      return `Exile ${cardName}.`;
    // The imperative form, `untapPermanent`'s shape rather than the subject-
    // first one above it: Magic prints "Sacrifice this creature", never "This
    // creature is sacrificed". `who` renders the noun off the target kind, so
    // the same arm prints Arc Runner's line and an artifact's.
    //
    // Sacrifice, not destroy: the verb is the whole reason this effect kind
    // exists rather than reusing `destroyPermanent` aimed at the source. CR
    // 701.17 is a different action from CR 701.7, and `@mtg/kernel`'s
    // `sacrificePermanent` is the sibling of `destroyPermanent` that says so.
    case 'sacrificeSelf':
      return `Sacrifice ${effect.target.kind === 'selfPermanent' && sourceKind !== 'enchantment' ? cardName : who(effect.target)}.`;
    // The subject-first form `drawCards` uses, not the imperative form the arm
    // above it does. The omitted fields retain the original edict's canonical
    // "a creature"; Destructive Force states all three widenings and prints
    // "Each player sacrifices five lands" from the same shape.
    case 'sacrificePermanent': {
      if (effect.greatestPower === true) {
        const subject =
          effect.players === undefined
            ? capitalize(who(effect.target))
            : PLAYER_SCOPE_PHRASES[effect.players];
        return `${subject} sacrifices a creature with the greatest power among creatures that player controls.`;
      }
      const count = effect.count ?? 1;
      const filter = effect.filter ?? { cardTypes: ['creature'] as const };
      // Token status (CR 111.1) prints "nontoken" before the noun and "token" after it, and the
      // noun stays singular before it: "a creature token", "two creature tokens".
      const tokenStatus = effect.filter?.tokenStatus;
      const baseNoun =
        tokenStatus === 'token'
          ? `${permanentChoiceNoun(filter, false)} ${count === 1 ? 'token' : 'tokens'}`
          : tokenStatus === 'nontoken'
            ? `nontoken ${permanentChoiceNoun(filter, count !== 1)}`
            : permanentChoiceNoun(filter, count !== 1);
      const object =
        count === 1
          ? effect.excludeSource === true
            ? `another ${baseNoun}`
            : `${articleForWord(baseNoun)} ${baseNoun}`
          : `${numberWord(count)} ${effect.excludeSource === true ? 'other ' : ''}${baseNoun}`;
      if (effect.target.kind === 'noTarget' && effect.players === undefined) {
        const fallback =
          effect.ifNoneSacrificed?.sacrificeSelf === true
            ? ` If you can't, sacrifice this ${sourceKind ?? 'permanent'}.`
            : '';
        return `Sacrifice ${object}.${fallback}`;
      }
      const subject =
        effect.players === undefined ? capitalize(who(effect.target)) : PLAYER_SCOPE_PHRASES[effect.players];
      const choice =
        effect.printedOfTheirChoice === true ||
        effect.players !== undefined ||
        effect.target.kind === 'thatPlayerOrPlaneswalkerController' ||
        effect.target.kind === 'triggeringPlayer' ||
        count > 1
          ? ' of their choice'
          : '';
      return `${subject} sacrifices ${object}${choice}.`;
    }
    // Diminish, word for word, and the wording is load-bearing: "has base power
    // and toughness 1/1" is how Magic prints a layer-7b set, and "gets -4/-4"
    // is how it prints the 7c delta that produces the same board on an empty
    // one. A reader who cannot tell the two apart from the card face cannot
    // tell them apart on the stack either, so the arm prints the first and
    // never the second.
    //
    // The subject-first form, `cantBeBlockedThisTurn`'s rather than
    // `untapPermanent`'s, for the reason the keyword grant states: this is a
    // fact about the creature, not an instruction to a player.
    case 'setBasePtUntilEndOfTurn':
      return `${capitalize(who(effect.target))} has base power and toughness ${effect.power}/${effect.toughness} until end of turn.`;
    case 'animateLandWhileSourceOnBattlefield': {
      const body = [colorPhrase(effect.colors), ...effect.subtypes, 'creature'].join(' ');
      return `${capitalize(who(effect.target))} becomes a ${effect.power}/${effect.toughness} ${body} for as long as ${cardName} remains on the battlefield. It's still a land.`;
    }
    case 'animateSourceUntilEndOfTurn': {
      const type =
        effect.becomesArtifact === true || effect.artifact === true
          ? 'artifact creature'
          : effect.sourceLand === true || effect.sourcePlaneswalker === true
            ? 'creature'
            : 'artifact creature';
      const body = [
        ...((effect.sourcePlaneswalker === true && effect.stopsBeingPlaneswalker !== true) ||
        effect.colors.length === 0
          ? []
          : [colorPhrase(effect.colors)]),
        ...effect.subtypes,
        type,
      ].join(' ');
      const sortedKeywords = sortKeywords(effect.keywords).map((keyword) => KEYWORD_PRINT_NAMES[keyword]);
      const hasteIndex =
        effect.stopsBeingPlaneswalker === true && effect.indestructible === true
          ? sortedKeywords.indexOf('haste')
          : -1;
      const keywordPart =
        hasteIndex >= 0
          ? [...sortedKeywords.slice(0, hasteIndex), 'indestructible', ...sortedKeywords.slice(hasteIndex)]
          : [
              ...sortedKeywords,
              ...(effect.keywordAbilities ?? []).map((ability) => TARGET_KEYWORD_ABILITY_NAMES[ability]),
              ...(effect.indestructible === true ? ['indestructible'] : []),
            ];
      const granted = [
        ...keywordPart,
        ...(hasteIndex >= 0
          ? (effect.keywordAbilities ?? []).map((ability) => TARGET_KEYWORD_ABILITY_NAMES[ability])
          : []),
        ...(effect.allCreatureTypes === true ? ['all creature types'] : []),
        ...(effect.grantedTriggeredAbility !== undefined
          ? [
              `"${renderTriggeredAbility(effect.grantedTriggeredAbility, 'this creature', 'creature').replace(/ on this creature\.$/u, ' on it.')}"`,
            ]
          : []),
        ...(effect.grantedActivatedAbility !== undefined
          ? [`"${renderActivatedAbility(effect.grantedActivatedAbility, 'this creature', 'creature')}"`]
          : []),
      ];
      const keywords = granted.length === 0 ? '' : ` with ${joinWithAnd(granted)}`;
      const named =
        effect.sourcePlaneswalker === true && sourceKind === 'planeswalker'
          ? cardName.includes(',')
            ? cardName.split(',')[0]!
            : cardName.includes(' of ')
              ? cardName.split(' ')[0]!
              : cardName
          : cardName;
      const subject = effect.printedDurationFirst === true ? named : capitalize(named);
      const legendary = effect.legendary === true ? 'legendary ' : '';
      const change = `${subject} becomes a ${legendary}${effect.power}/${effect.toughness} ${body}${keywords}`;
      const period = change.endsWith('."') ? '' : '.';
      if (effect.losesEquipment === true) {
        return effect.printedDurationFirst === true
          ? `Until end of turn, ${subject} becomes a ${effect.power}/${effect.toughness} ${body}${keywords} that's no longer an Equipment.`
          : `${change} that's no longer an Equipment until end of turn.`;
      }
      const timed =
        effect.printedDurationFirst === true
          ? `Until end of turn, ${change}${period}`
          : `${change} until end of turn.`;
      if (effect.sourcePlaneswalker === true && effect.stopsBeingPlaneswalker !== true)
        return `${timed.replace(/\.$/u, '')} that's still a planeswalker.`;
      if (effect.stopsBeingPlaneswalker === true) {
        return effect.printedNoLoyaltyLossReminder === true
          ? `${timed} (He doesn't lose loyalty while he's not a planeswalker.)`
          : timed;
      }
      const stillLand = effect.sourceLand === true ? `${timed} It's still a land.` : timed;
      if (effect.cantBeBlockedThisTurn === true) {
        return effect.printedInlineUnblockable === true
          ? `${stillLand.replace(/\.$/u, '')} and can't be blocked this turn.`
          : `${stillLand} It can't be blocked this turn.`;
      }
      return stillLand;
    }
    case 'animateTargetLands': {
      const plural = (targetCountOf(effect.target) ?? 1) > 1;
      const body = [
        ...(effect.colors === undefined ? [] : [colorPhrase(effect.colors)]),
        ...effect.subtypes,
        plural ? 'creatures' : 'creature',
      ].join(' ');
      const granted = sortKeywords(effect.keywords).map((keyword) => KEYWORD_PRINT_NAMES[keyword]);
      const keywords = granted.length === 0 ? '' : ` with ${joinWithAnd(granted)}`;
      const untap = effect.untap === true ? `Untap ${who(effect.target)}. ` : '';
      const lasts = effect.duration === 'endOfTurn' ? ' until end of turn' : '';
      const opening = effect.duration === 'untilYourNextTurn' ? 'Until your next turn, ' : '';
      const stats = effect.powerToughnessFrom !== undefined ? 'X/X' : `${effect.power}/${effect.toughness}`;
      const article = plural ? '' : effect.powerToughnessFrom !== undefined ? 'an ' : 'a ';
      const whereX =
        effect.powerToughnessFrom !== undefined
          ? `, where X is the number of ${filteredCountNoun(effect.powerToughnessFrom, true)}${filteredCountLocation(effect.powerToughnessFrom)}`
          : '';
      const still = plural ? "They're still lands." : "It's still a land.";
      const subject =
        effect.untap === true
          ? plural
            ? 'they become'
            : 'it becomes'
          : `${who(effect.target)} ${plural ? 'become' : 'becomes'}`;
      const clause = `${opening}${subject} ${article}${stats} ${body}${keywords}${lasts}${whereX}. ${still}`;
      return `${untap}${capitalize(clause)}`;
    }
    case 'createTokenMillRepeat': {
      const source =
        sourceKind === 'planeswalker'
          ? (cardName.split(',')[0] ?? cardName)
          : selfPermanentPhrase(cardName, sourceKind);
      return `${renderTokenClause(1, effect.token).replace(/\.$/u, '')}, then mill a card. If ${articleForWord(effect.subtype)} ${effect.subtype} card was milled this way, put a loyalty counter on ${source} and repeat this process.`;
    }
    case 'exileSelfUnlessSacrificeAnotherCreature':
      return 'Exile it unless you sacrifice another creature.';
    case 'opponentMayTakeDamageToSacrificeSelf':
      return `Any opponent may have it deal ${String(effect.amount)} damage to them. If a player does, sacrifice this creature.`;
    case 'sacrificeRandomPermanentRepeatIfNonland':
      return 'Target opponent chooses a permanent they control at random and sacrifices it. If a nonland permanent is sacrificed this way, repeat this process.';
    case 'sacrificeSelfUnlessPayManaPerOtherCreature':
      return `Sacrifice this creature unless you pay {${String(effect.genericPerCreature)}} for each other creature you control.`;
    case 'exileXPerPlayerPermanentsOrHand':
      return `Each player exiles X permanents they control and/or cards from their hand, where X is the number of ${counterName(effect.counter)} counters on this enchantment.`;
    case 'attachAurasToSelf':
      return `You may attach to it any number of Auras on the battlefield and you may put onto the battlefield attached to it any number of Aura cards that could enchant it from your graveyard and/or hand.`;
    case 'castSpellsAsThoughFlashThisTurn':
      return 'You may cast spells this turn as though they had flash.';
    case 'putCardFromHandOnBottomOfLibrary':
      return 'Put a card from your hand on the bottom of your library.';
    case 'forEachCreatureSacrificeUnlessPayLife':
      return 'For each creature, its controller sacrifices it unless they pay X life.';
    case 'exileTopPermanentRepeat':
      return "Exile the top card of your library. If it's a permanent card, you may put it onto the battlefield. If you do, repeat this process.";
    case 'orderedTypeSacrifice':
      return 'Choose an order for artifacts, creatures, and lands. Each player sacrifices one permanent of their choice of the first type, sacrifices two of their choice of the second type, then sacrifices three of their choice of the third type.';
    case 'exileOpponentLibraryUntilNonlandMayCastFree':
      return 'Target opponent exiles cards from the top of their library until they exile a nonland card. Until end of turn, you may cast that card without paying its mana cost.';
    case 'preventAllCombatDamageToAndBySourceThisTurn':
      return 'Prevent all combat damage that would be dealt to and dealt by this creature this turn.';
    case 'preventAllCombatDamageByOtherCreaturesThisTurn':
      return 'Prevent all combat damage that would be dealt by creatures other than target creature this turn.';
    case 'allCreaturesAbleToBlockTargetDoSoThisTurn':
      return 'All creatures able to block it this turn do so.';
    case 'preventNextDamageToYouAndPermanentsAndRetaliate':
      return `Prevent the next ${String(effect.amount)} damage that would be dealt to you and/or permanents you control this turn. If damage is prevented this way, ${cardName} deals that much damage to ${targetPhrase(effect.target)}.`;
    case 'copyEnchantedCreatureOntoOtherNontokenControlledCreatures':
      return 'Each other nontoken creature you control becomes a copy of that creature.';
    case 'switchPowerAndToughnessUntilEndOfTurn':
      return `Switch ${effect.target.kind === 'selfCreature' ? 'its' : `${targetPhrase(effect.target)}'s`} power and toughness until end of turn.`;
    case 'becomeCopyUntilEndOfTurn':
      return `Have ${selfPermanentPhrase(cardName, sourceKind)} become a copy of ${targetPhrase(effect.target)} until end of turn.${effect.loseThisAbility === true ? ' (If it does, it loses this ability for the rest of the turn.)' : ''}`;
    case 'attachAuraToCreature':
      return 'Attach target Aura you control to target creature.';
    case 'sacrificeAllMatching': {
      const subject = effect.players === 'eachPlayer' ? 'Each player sacrifices' : 'Sacrifice';
      const base = `${subject} all ${effect.excludeSource === true ? 'other ' : ''}${scopeNoun(effect.filter, true)} ${effect.players === 'eachPlayer' ? 'they' : 'you'} control`;
      const discard = effect.alsoDiscardHand === true ? ' and discard your hand' : '';
      const token =
        effect.tokenPerSacrificed !== undefined
          ? `, then create that many ${renderTokenClause(2, effect.tokenPerSacrificed).replace(/^Create two /u, '')}`
          : '.';
      return `${base}${discard}${token}`;
    }
    case 'returnTriggeringCardToBattlefieldUnderYourControl':
      return 'Put that card onto the battlefield under your control.';
    case 'tapAnyNumberOfCreaturesGainLifePer':
      return `You may tap any number of untapped creatures you control. You gain ${String(effect.lifePer)} life for each creature tapped this way.`;
    case 'exileTopMayCastFree':
      return `Exile the top ${numberWord(effect.count)} cards of your library. You may cast any number of spells from among cards exiled this way without paying their mana costs.`;
    case 'castFromOutsideGame':
      return `Cast any number of ${cardFilterPhrase(effect.filter)} spells from among cards you own outside the game without paying their mana costs.`;
    case 'lookAtTopLibrary':
      return `Look at the top card of ${targetPhrase(effect.target)}'s library.`;
    case 'revealTopCardManaValuePayoff': {
      const lead =
        effect.destination === 'hand'
          ? 'Reveal the top card of your library and put it into your hand.'
          : 'Reveal the top card of your library.';
      const tail =
        effect.payoff === 'opponentsLoseLife'
          ? "Each opponent loses life equal to that card's mana value."
          : `${cardName.split(' ')[0] ?? cardName} deals damage to himself equal to that card's mana value.`;
      return `${lead} ${tail}`;
    }
    case 'revealUntilNonlandDealDamageAndPutInHand':
      return `Choose any target. Reveal cards from the top of your library until you reveal a nonland card. ${cardName} deals damage equal to that card's mana value to that permanent or player. Put the nonland card into your hand and the rest on the bottom of your library in any order.`;
    case 'returnCardAtRandomFromGraveyard':
      return `Return ${cardFilterPhrase(effect.filter)} at random from your graveyard to your hand.`;
    case 'searchLibraryOpponentSplitsToGraveyardAndHand':
      return `Search your library for up to ${numberWord(effect.upTo)} ${cardFilterPhrase(effect.filter).replace(/^a /u, '')}${effect.differentNames === true ? 's with different names' : 's'} and reveal them. An opponent chooses ${numberWord(effect.opponentChooses)} of those cards. Put the chosen cards into your graveyard and the rest into your hand. Then shuffle.`;
    case 'shuffleCardFromHandIntoLibrary':
      return 'Shuffle a card from your hand into your library.';
    case 'targetOpponentRevealsHandChooseToLibrary':
      return 'Target opponent reveals their hand. You choose a card from it. That player shuffles that card into their library.';
    case 'equalizeLifeToLowest':
      return "Each player's life total becomes the lowest life total among all players.";
    case 'exileXCardsFromGraveyardDrain':
      return "Exile X target cards from target player's graveyard. For each card exiled this way, that player loses 1 life and you gain 1 life.";
    case 'removeKeywordUntilEndOfTurn':
      return `${capitalize(targetPhrase(effect.target))} loses ${KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.`;
    case 'eachControlledSubtypeDealsPowerDamage':
      return `Each ${effect.subtype} creature you control deals damage equal to its power to ${targetPhrase(effect.target)}.`;
    case 'damageCantBePreventedThisTurn':
      return "Damage can't be prevented this turn.";
    case 'grantOpponentHexproofUntilEndOfTurn':
      return `${capitalize(who(effect.target))} can't be the target of spells or abilities your opponents control this turn.`;
    case 'loseKeywordUntilEndOfTurn':
      return `${capitalize(who(effect.target))} loses ${effect.keyword === 'defender' ? 'defender' : KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.`;
    case 'chooseCardTypeEachPlayerSacrifices':
      return 'Choose a card type. If you do, each player sacrifices a permanent of their choice of that type.';
    case 'doubleTargetControllerLifeTotal':
      return "Double its controller's life total.";
    case 'putSelfAndBlockedCreaturesOnOwnersLibrariesThenShuffle':
      return "Put this creature and each creature it's blocking on top of their owners' libraries, then those players shuffle.";
    case 'sacrificeSelfUnlessReturnLand':
      return "Sacrifice this creature unless you return a land you control to its owner's hand.";
    case 'sacrificeSelfUnlessSacrificeLand':
      return 'Sacrifice it unless you sacrifice a land.';
    case 'revealAndChooseDiscard':
      return `${capitalize(who(effect.target))} reveals a number of cards from their hand equal to ${typeof effect.count === 'number' ? String(effect.count) : computedPhrase(effect.count)}. You choose one of them. That player discards that card.`;
    case 'revealAllMatchingAndDiscard':
      return `${capitalize(who(effect.target))} reveals their hand and discards all ${cardFilterPhrase(effect.filter).replace(/^a |^an /u, '')}s.`;
    case 'defendingPlayerRevealsTopIfLandToHand':
      return "Defending player reveals the top card of their library. If it's a land card, that player puts it into their hand.";
    case 'untapAllAttackingCreatures':
      return 'Untap all attacking creatures.';
    case 'putBlazeCounterOnLand':
      return 'Put a blaze counter on target land without a blaze counter on it. For as long as that land has a blaze counter on it, it has "At the beginning of your upkeep, this land deals 1 damage to you."';
    case 'putMatchingCardFromHandOntoBattlefield':
      return `You may put ${cardFilterPhrase(effect.filter)} from your hand onto the battlefield.`;
    case 'lookAtTopCardsMayPutCreatureOntoBattlefield':
      return `Look at the top ${numberWord(effect.count)} cards of your library. You may put a creature card from among them onto the battlefield. Put the rest on the bottom of your library in any order.`;
    case 'lookAtTopCardMayPutLandTapped':
      return "Look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped.";
    case 'controlTargetPlayerNextTurn':
      return `You control ${who(effect.target)} during that player's next turn.`;
    case 'castMatchingFromGraveyardWithoutPayingManaCost': {
      const noun = cardFilterPhrase(effect.filter)
        .replace(/^a |^an /u, '')
        .replace(/\binstant or sorcery\b/u, 'instant and/or sorcery');
      return `Cast any number of ${noun}s from your graveyard without paying their mana costs.`;
    }
    case 'skipNextTurn':
      return 'Skip your next turn.';
    case 'loseHalfLifeRoundedUp':
      return `${capitalize(who(effect.target))} loses half their life, rounded up.${effect.gainLifeIfKicked === true ? ' If this spell was kicked, you gain life equal to the life lost this way.' : ''}`;
    case 'destroyCreatureAndCreateTokenWithItsStats': {
      const colorText = effect.tokenColors.map((c) => COLOR_WORDS[c]).join(' and ');
      const subtypeText = effect.tokenSubtypes.join(' ');
      return `Destroy ${who(effect.target)}. If that creature dies this way, create ${articleForWord(colorText)} ${colorText} ${subtypeText} creature token. Its power is equal to that creature's power and its toughness is equal to that creature's toughness.`;
    }
    case 'copyTriggeringSpell':
      return 'You may copy that spell. You may choose new targets for the copy.';
    case 'doubleDamageFromYourSourcesThisTurn':
      return 'If any source you control would deal damage to a permanent or player this turn, it deals double that damage to that permanent or player instead.';
    case 'putCountersOnCreaturesEnteredThisTurn': {
      const colorWord =
        effect.colors !== undefined && effect.colors.length > 0
          ? `${effect.colors.map((c) => COLOR_WORDS[c]).join(' and ')} `
          : '';
      return `Put ${counterPhrase(effect.counter, effect.count)} on each ${colorWord}creature that entered this turn.`;
    }
    case 'exileAnyNumberOfTargetSpells':
      return 'Exile any number of target spells.';
    default:
      return assertNever(effect, 'renderEffect');
  }
}

/** The source-reference noun used when a permanent ability names its source. */
function selfPermanentPhrase(cardName: string, sourceKind: CardKind | undefined): string {
  if (sourceKind === undefined || sourceKind === 'instant' || sourceKind === 'sorcery') return cardName;
  return `this ${sourceKind}`;
}

/** The subject of a damage instruction, shared with triggered-ability pronoun folding. */
function damageSourcePhrase(
  effect: Extract<Effect, { readonly kind: 'dealDamage' }>,
  cardName: string,
  sourceKind: CardKind | undefined,
): string {
  if (
    effect.target.kind === 'noTarget' &&
    effect.scope === undefined &&
    effect.players === undefined &&
    sourceKind !== undefined
  ) {
    return selfPermanentPhrase(cardName, sourceKind);
  }
  if (effect.printedSourceReference === 'cardNameFirstWord') return cardName.split(' ')[0] ?? cardName;
  return sourceKind === 'planeswalker' && cardName.includes(',')
    ? (cardName.split(',')[0] ?? cardName)
    : cardName;
}

/**
 * Who a static ability is about, and whether that subject takes a singular
 * verb. Magic prints "Other Merfolk creatures you control get +1/+1" and
 * "Skywatch Sentinel gets +1/+1", so the number is part of the subject rather
 * than of the modification.
 */
interface StaticSubject {
  readonly phrase: string;
  readonly singular: boolean;
}

function staticSubject(ability: StaticAbility, cardName: string): StaticSubject {
  const colorQualifier = filterAdjectives(ability.filter ?? null);
  const attackingQualifier = ability.filter?.attacking === true ? 'attacking ' : '';
  const subtypeQualifier = ability.subtype === null ? '' : `${ability.subtype} `;
  const qualifier = `${attackingQualifier}${colorQualifier}${subtypeQualifier}`;
  const conjunction = ability.filter?.allCardTypes;
  const creatureNoun =
    conjunction !== undefined
      ? ability.filter?.token === true
        ? `${conjunctiveCardTypeNoun(conjunction, false)} tokens`
        : conjunctiveCardTypeNoun(conjunction, true)
      : ability.filter?.token === true
        ? 'creature tokens'
        : 'creatures';
  const { keywordAbilities, ...plainFilter } = ability.filter ?? {};
  const keywords = keywordClause(plainFilter);
  const controlledKeywords = keywordClause({ keywordAbilities });
  switch (ability.scope) {
    case 'self':
      return {
        phrase:
          ability.printedSubjectReference === 'thisCreature'
            ? 'this creature'
            : ability.printedSubjectReference === 'thisArtifact'
              ? 'this artifact'
              : ability.printedSubjectReference === 'thisVehicle'
                ? 'this Vehicle'
                : ability.printedSubjectReference === 'cardNameBeforeComma'
                  ? cardName.slice(0, Math.max(0, cardName.indexOf(','))) || cardName
                  : ability.printedSubjectReference === 'cardNameFirstWord'
                    ? (cardName.split(' ')[0] ?? cardName)
                    : cardName,
        singular: true,
      };
    case 'creaturesYouControl':
      if (ability.filter?.faceDown === true) {
        return { phrase: 'face-down creatures you control', singular: false };
      }
      if (ability.filter?.anyCounter === true) {
        return { phrase: 'each creature you control with a counter on it', singular: true };
      }
      if (ability.filter?.plusOneCounter === true) {
        return ability.modification.kind === 'cantBeBlocked'
          ? { phrase: 'creatures you control with +1/+1 counters on them', singular: false }
          : { phrase: 'each creature you control with a +1/+1 counter on it', singular: true };
      }
      if (ability.subtypeChosen === true) {
        return { phrase: 'creatures you control of the chosen type', singular: false };
      }
      if (ability.subtype !== null && ability.filter?.excludeSubtypes?.length) {
        const excluded = ability.filter.excludeSubtypes.map((subtype) => `non-${subtype}`).join(' ');
        return { phrase: `${excluded} ${englishPlural(ability.subtype)} you control`, singular: false };
      }
      if (ability.printedSubtypePlural === true && ability.subtype !== null)
        return { phrase: `${englishPlural(ability.subtype)} you control`, singular: false };
      return {
        phrase: `${qualifier}${creatureNoun}${keywords} you control${controlledKeywords}`,
        singular: false,
      };
    case 'otherCreaturesYouControl':
      if (ability.filter?.plusOneCounter === true) {
        return { phrase: 'each other creature you control with a +1/+1 counter on it', singular: true };
      }
      if (ability.subtypeChosen === true) {
        return { phrase: 'other creatures you control of the chosen type', singular: false };
      }
      if (
        (ability.subtype === null && ability.filter?.subtypes?.length) ||
        (ability.filter?.subtypes !== undefined && ability.filter.subtypes.length >= 2)
      ) {
        return {
          phrase: `each other creature you control that's ${joinWithOr(ability.filter.subtypes.map(withArticle))}`,
          singular: true,
        };
      }
      return {
        phrase: `${ability.filter?.orSelf ? `${cardName} and ` : ''}other ${qualifier}${creatureNoun}${keywords} you control${controlledKeywords}`,
        singular: false,
      };
    case 'permanentsYouControl':
      if (
        ability.subtype !== null &&
        ability.filter?.cardTypes?.length === 1 &&
        ability.filter.cardTypes[0] === 'creature' &&
        ability.modification.kind === 'statBonus'
      ) {
        return { phrase: `each ${ability.subtype} you control`, singular: true };
      }
      if (ability.filter?.subtypes !== undefined && ability.filter.cardTypes === undefined) {
        return {
          phrase: `${joinWithAnd(ability.filter.subtypes.map(englishPlural))} you control`,
          singular: false,
        };
      }
      if (ability.subtype !== null && ability.filter === undefined) {
        return {
          phrase: `${englishPlural(ability.subtype)} you control`,
          singular: false,
        };
      }
      return {
        phrase: `${qualifier}${joinWithAnd((ability.filter?.cardTypes ?? ['permanent']).map(englishPlural))}${keywords} you control`,
        singular: false,
      };
    case 'otherPermanentsYouControl':
      if (ability.filter?.subtypes !== undefined) {
        return {
          phrase: `other ${joinWithAnd(ability.filter.subtypes.map(englishPlural))} you control`,
          singular: false,
        };
      }
      if (ability.subtype !== null && ability.filter === undefined) {
        return {
          phrase: `other ${englishPlural(ability.subtype)} you control`,
          singular: false,
        };
      }
      return {
        phrase: `other ${qualifier}${joinWithAnd((ability.filter?.cardTypes ?? ['permanent']).map(englishPlural))}${keywords} you control`,
        singular: false,
      };
    case 'creaturesOpponentsControl':
      return {
        phrase: `${qualifier}${creatureNoun}${keywords} your opponents control`,
        singular: false,
      };
    case 'allLands':
      return { phrase: 'all lands', singular: false };
    case 'landsYouControl':
      return { phrase: 'lands you control', singular: false };
    case 'allCreatures':
      return {
        phrase:
          ability.subtypeChosen === true
            ? 'creatures of the chosen type'
            : ability.filter?.token === true
              ? 'creature tokens'
              : ability.subtype !== null
                ? ability.printedSubtypePlural === true
                  ? `all ${englishPlural(ability.subtype)}`
                  : `all ${ability.subtype} creatures`
                : 'creatures',
        singular: false,
      };
    case 'allPermanents':
      return {
        phrase: ability.subtype === null ? 'all permanents' : `all ${englishPlural(ability.subtype)}`,
        singular: false,
      };
    case 'pairedCreatures':
      // Magic prints the pair two ways: "both creatures have lifelink" for a
      // keyword and "each of those creatures gets +1/+1" for everything else.
      // `renderStaticAbility` picks between them, so this is only the default.
      return { phrase: 'both creatures', singular: false };
    default:
      return assertNever(ability.scope, 'staticSubject');
  }
}

/**
 * One modification as its verb and optional object, with no subject and no full
 * stop: `gets +2/+0`, `has flying`, `can't be blocked`.
 *
 * P/T uses *get* and keywords use *have*, which are Magic's two verbs for a
 * modification, and the subject decides the number. Split out from the sentence
 * so a clause carrying more than one modification can say the subject once —
 * Magic prints "Equipped creature gets +99/-3 and has deathtouch", not the same
 * sentence twice.
 */
interface ModificationPhrase {
  readonly verb: string;
  readonly object?: string;
}

/**
 * `modificationPhrase`'s domain: every modification kind Magic prints as
 * "{subject} {verb} {object}" or a complete verb phrase. `definePt` (CR 613.4a) is not one of these —
 * its sentence has no verb shared between the power half and the toughness
 * half ("Tarmogoyf's power is equal to… and its toughness is equal to…"), so
 * `renderStaticAbility` prints it through `definePtSentence` instead and
 * never reaches this type. `checkEquipAbility` (`validate/abilities.ts`)
 * refuses a `definePt` in an equip clause, which is what lets
 * `renderEquipAbility` narrow to this type below rather than widen
 * `modificationPhrase` to a sentence shape it cannot print.
 */
type VerbObjectModification = Exclude<
  LayeredStaticModification,
  | { kind: 'definePt' }
  | { kind: 'addSubtype' }
  | { kind: 'becomesArtifactCreature' }
  | { kind: 'notACreature' }
  | { kind: 'addChosenCreatureType' }
  | { kind: 'statBonusPerSharedCreatureType' }
  | { kind: 'gainActivatedAbilitiesOfOtherCreaturesWithCounter' }
  | { kind: 'addChosenBasicLandType' }
  | { kind: 'grantKeywordToCombatPartners' }
>;

/** The shared-verb members an Equip clause may print, including its combat rule. */
type EquipClauseModification =
  | VerbObjectModification
  | Extract<
      AttachModification,
      {
        kind:
          | 'cantBlock'
          | 'cantBeBlocked'
          | 'cantBeBlockedByFilter'
          | 'canBlockAdditionalCreature'
          | 'canAttackAsThoughNoDefender'
          | 'grantSacrificeDamageAbility'
          | 'grantSacrificeSourceDamageAbility'
          | 'grantUpkeepDrawAbility'
          | 'loseKeyword'
          | 'preventAllNoncombatDamage'
          | 'attacksEachCombatIfAble'
          | 'grantKeywordIfHostHasSubtype'
          | 'doesNotUntap'
          | 'grantTapDamageAbility'
          | 'grantBecomesTargetOfSpellDamageAbility'
          | 'setColorAndAddSubtype'
          | 'statBonusPerSameNameAsLinkedExile'
          | 'grantScryAbility'
          | 'cantBeBlockedExceptBySubtype'
          | 'nonbasicLandwalk'
          | 'cantBeBlockedBySubtypes'
          | 'grantTapDamageAbilities'
          | 'preventDamageToEquipped'
          | 'asLongAsEquippedCreatureIsSubtype'
          | 'doubleEquippedCombatDamage'
          | 'copyEquippedNonManaActivatedAbility'
          | 'grantPowerTeamPumpAbility'
          | 'allCreatureTypes'
          | 'grantDefender'
          | 'addCreatureType'
          | 'yourTurnStatBonus'
          | 'asLongAsEquippedHost'
          | 'redirectControllerDamageToEquipped'
          | 'statBonusPerSelfCounter'
          | 'statBonusPerControlledColors'
          | 'opponentsCantCastDuringYourTurnWhileAttached'
          | 'statBonusPerEquipmentAttached'
          | 'statBonusPerDynamicCount'
          | 'mustBeBlockedByAll'
          | 'cantBeBlockedByMoreThanOne'
          | 'cantBeBlockedByPowerRange'
          | 'addSubtypes'
          | 'setBasePt'
          | 'yourTurnOrOtherKeyword'
          | 'conditionalOpponentGraveyardBonus'
          | 'preventDamageAndPutPlusCounters'
          | 'protectionOutsideCommanderIdentity'
          | 'cantLoseAndOpponentsCantWin'
          | 'playFromTopOfLibraryWhileAttached'
          | 'equippedCreaturesYouControlBonus'
          | 'otherEquipCostsLess'
          | 'grantUnattachActivatedAbility'
          | 'grantSacrificeEquipmentActivatedAbility'
          | 'grantTapManaAnyColor'
          | 'grantTapSacrificeThreeMana';
      }
    >;
type PrintableBundleModification = EquipClauseModification | StaticBundleModification;

/**
 * `ability.attach.modifications` as `VerbObjectModification`s, for the one
 * caller (`renderEquipAbility`) that has no narrower type to read: throws
 * rather than silently dropping a modification, because reaching this with a
 * `definePt` in the list is a validation gap (`checkEquipAbility` should
 * already have refused the card), not a shape this renderer is meant to
 * absorb.
 */
function verbObjectModifications(
  modifications: readonly (AttachModification | StaticBundleModification)[],
): readonly PrintableBundleModification[] {
  return modifications.flatMap((modification) => {
    if (modification.kind === 'equippedSubtypeStatBonus' || modification.kind === 'grantTapDamageAbilities') {
      return [];
    }
    if (modification.kind !== 'definePt') return [modification];
    throw new Error(
      'a characteristic-defining P/T (CR 613.4a) reached renderEquipAbility; checkEquipAbility should have refused it first',
    );
  });
}

function modificationPhrase(
  subject: StaticSubject,
  modification: PrintableBundleModification,
): ModificationPhrase {
  switch (modification.kind) {
    case 'statBonus':
      return {
        verb: subject.singular ? 'gets' : 'get',
        object: formatPtDelta(modification.power, modification.toughness),
      };
    case 'grantKeyword':
      return {
        verb: subject.singular ? 'has' : 'have',
        // `GRANTABLE_KEYWORD_PRINT_NAMES` rather than `KEYWORD_PRINT_NAMES`,
        // because a printed static may grant a keyword *ability* as well as an
        // evergreen keyword ("Other Knight creatures you control get +1/+1 and
        // have indestructible"). The wider table is the nine plus those, and
        // both halves print in the same lowercase mid-sentence form, so the
        // clause below neither knows nor cares which half it drew from.
        object: GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword],
      };
    case 'loseAndCantHaveKeyword': {
      const name = GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword];
      return {
        verb: subject.singular ? 'loses' : 'lose',
        object: `${name} and can't have or gain ${name}`,
      };
    }
    case 'grantKeywordAbilities': {
      const objects: string[] = [];
      for (const grant of modification.grants) {
        if (grant.kind === 'keyword') {
          objects.push(GRANTABLE_KEYWORD_PRINT_NAMES[grant.keyword]);
          continue;
        }
        if (grant.kind === 'landwalk') {
          objects.push(`${grant.landType.toLowerCase()}walk`);
          continue;
        }
        if (grant.kind === 'defender') {
          objects.push('defender');
          continue;
        }
        if (grant.kind === 'ward') {
          objects.push(`ward ${formatManaCost(grant.mana)}`);
          continue;
        }
        const quality = protectionQualityPhrase(grant.quality);
        const previous = objects[objects.length - 1];
        if (previous?.startsWith('protection from ')) {
          objects[objects.length - 1] = `${previous} and from ${quality}`;
        } else {
          objects.push(`protection from ${quality}`);
        }
      }
      return {
        verb: subject.singular ? 'has' : 'have',
        object: joinWithAnd(objects),
      };
    }
    case 'grantTriggeredAbility':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: isExaltedAbility(modification.ability)
          ? 'exalted'
          : `"${renderAbility(modification.ability, 'this permanent')}"`,
      };
    case 'grantActivatedAbility':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: `"${renderAbility(modification.ability, 'this creature', 'creature')}"`,
      };
    case 'grantAnyColorManaAbility':
      return {
        verb: 'have',
        object: '"{T}: Add one mana of any color."',
      };
    case 'grantManaAbility':
      return {
        verb: subject.singular ? 'has' : 'have',
        object:
          modification.produces.length === 1
            ? `"{T}: Add ${'{G}'.repeat(modification.amount ?? 1)}."`
            : '"{T}: Add one mana of any color."',
      };
    case 'statBonusPer':
      // The rate, then the thing it is charged per. Magic prints the whole
      // clause in the same "gets +0/+1 …" frame `statBonus` uses above, which
      // is why this is a verb-object modification rather than a sentence of
      // its own the way `definePt` is.
      return {
        verb: subject.singular ? 'gets' : 'get',
        object: `${formatPtDelta(modification.power, modification.toughness)} for each ${
          modification.each.kind === 'sourceCounters'
            ? `${counterName(modification.each.counter)} counter on this ${modification.each.sourceNoun}`
            : modification.each.kind === 'sourceAttachments'
              ? `${
                  modification.each.attachment === 'AuraOrEquipment'
                    ? 'Aura and Equipment'
                    : modification.each.attachment
                } attached to ${subject.singular ? 'it' : 'this creature'}`
              : modification.each.kind === 'controlledLandsAndGraveyardLands'
                ? 'land you control and each land card in your graveyard'
                : modification.each.kind === 'playerPoisonCounters'
                  ? modification.each.whose === 'opponent'
                    ? 'poison counter your opponents have'
                    : modification.each.whose === 'you'
                      ? 'poison counter you have'
                      : 'poison counter players have'
                  : modification.each.kind === 'hostManaValue'
                    ? 'its mana value'
                    : 'zone' in modification.each && modification.each.zone === 'controllerGraveyard'
                      ? modification.each.filter.cardTypes?.includes('instant')
                        ? 'instant and sorcery card in your graveyard'
                        : 'creature card in your graveyard'
                      : permanentTallyPhrase(modification.each)
        }`,
      };
    case 'statBonusPerColor':
      return {
        verb: subject.singular ? 'gets' : 'get',
        object: `${formatPtDelta(modification.power, modification.toughness)} for each of ${subject.singular ? 'its' : 'their'} colors`,
      };
    case 'cantBlock':
      return { verb: "can't block" };
    case 'cantBeBlocked':
      return { verb: "can't be blocked" };
    case 'canBlockAdditionalCreature': {
      if (modification.perEquipment === true) {
        return {
          verb: 'can block an additional creature each combat for each Equipment attached to this creature',
        };
      }
      const amount =
        modification.count === undefined
          ? 'an additional creature'
          : `an additional ${numberWord(modification.count)} creatures`;
      return { verb: `can block ${amount} each combat` };
    }
    case 'addCardType':
      return {
        verb: subject.singular ? 'is' : 'are',
        object: `${articleForWord(modification.cardType)} ${modification.cardType} in addition to ${subject.singular ? 'its' : 'their'} other types`,
      };
    case 'hasActivatedAbilitiesOfLinkedExile':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: 'all activated abilities of all cards exiled with it',
      };
    case 'cantBeBlockedByFilter':
      return {
        verb: "can't",
        object: `be blocked by ${permanentChoiceNoun({ ...modification.blocker, cardTypes: ['creature'] }, true)}`,
      };
    case 'canAttackAsThoughNoDefender':
      return { verb: "can attack as though it didn't have defender" };
    case 'grantSacrificeDamageAbility':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: `"Sacrifice this creature: This creature deals ${String(modification.amount)} damage to any target."`,
      };
    case 'grantSacrificeSourceDamageAbility':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: `"{T}, Sacrifice this Equipment: This Equipment deals ${String(modification.amount)} damage to any target."`,
      };
    case 'nonbasicLandwalk':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: 'nonbasic landwalk',
      };
    case 'cantBeBlockedBySubtypes':
      return {
        verb: "can't be blocked by",
        object: joinWithOr(modification.subtypes.map((s) => pluralize(s, 2))),
      };
    case 'grantUpkeepDrawAbility':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: '"At the beginning of your upkeep, draw a card."',
      };
    case 'loseKeyword':
      return { verb: subject.singular ? 'loses' : 'lose', object: modification.keyword };
    case 'preventAllNoncombatDamage':
      return {
        verb: 'prevents',
        object: `all noncombat damage that would be dealt to ${subject.phrase}`,
      };
    case 'addColorsAndCreatureType': {
      const colors = joinWithAnd(modification.colors.map((color) => COLOR_WORDS[color]));
      return {
        verb: subject.singular ? 'is' : 'are',
        object: `${articleForWord(colors)} ${colors} ${modification.subtype} in addition to ${subject.singular ? 'its' : 'their'} other colors and types`,
      };
    }
    case 'hasActivatedAbilitiesOfExiledCreatureCards':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: 'all activated abilities of all creature cards exiled with it',
      };
    case 'attacksEachCombatIfAble':
      return { verb: subject.singular ? 'attacks each combat if able' : 'attack each combat if able' };
    case 'grantKeywordIfHostHasSubtype': {
      const subtypes = modification.subtypes
        .map((subtype) => `${articleForWord(subtype)} ${subtype}`)
        .join(' or ');
      return {
        verb: subject.singular ? 'has' : 'have',
        object: `${GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword]} as long as ${subject.phrase} is ${subtypes}`,
      };
    }
    case 'doesNotUntap':
      return { verb: "doesn't untap during its controller's untap step" };
    case 'grantBecomesTargetOfSpellDamageAbility':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: `"Whenever this creature becomes the target of a spell, this creature deals ${String(modification.amount)} damage to any target."`,
      };
    case 'setColorAndAddSubtype':
      return {
        verb: subject.singular ? 'is' : 'are',
        object: `a ${COLOR_WORDS[modification.color]} ${modification.subtype}`,
      };
    case 'statBonusPerSameNameAsLinkedExile':
      return {
        verb: subject.singular ? 'gets' : 'get',
        object: `${formatPtDelta(modification.power, modification.toughness)} for each ${modification.cardType} on the battlefield with the same name as the exiled card`,
      };
    case 'mayChooseNotToUntap':
      return { verb: 'may choose not to untap during your untap step' };
    case 'gainsActivatedAbilitiesFromAllGraveyardCreatures':
      return { verb: 'has all activated abilities of all creature cards in all graveyards' };
    case 'landsWithCounterAreCreatures':
      return {
        verb: 'animates lands with counters',
        object: `${String(modification.power)}/${String(modification.toughness)} ${COLOR_WORDS[modification.color]} ${modification.subtype}`,
      };
    case 'removeKeywordAbility':
      return {
        verb: subject.singular ? 'loses' : 'lose',
        object: modification.keywordAbility,
      };
    case 'statBonusFromLinkedExile':
      return {
        verb: 'gets',
        object: "+X/+Y, where X is the exiled creature card's power and Y is its toughness",
      };
    case 'statBonusOfChosenColor':
      return {
        verb: subject.singular ? 'gets' : 'get',
        object: formatPtDelta(modification.power, modification.toughness),
      };
    case 'dynamicSelfStatBonus':
      return {
        verb: 'gets',
        object:
          modification.basis === 'minusControllerLife'
            ? '-X/-X, where X is your life total'
            : modification.basis === 'controlledColors'
              ? '+1/+1 for each color among permanents you control'
              : modification.basis === 'minusFourPerCardInHand'
                ? '-4/-4 for each card in your hand'
                : modification.basis === 'plusOnePerOtherFlyingCreature'
                  ? '+1/+1 for each other creature on the battlefield with flying'
                  : '+1/+1 for each unspent green mana you have',
      };
    case 'eachLandGetsPlusTwoWhileCreature':
      return {
        verb: 'gets',
        object: "+2/+2 as long as it's a creature",
      };
    case 'enchantedFlameKinBuff':
      return {
        verb: 'gets',
        object: '+2/+2, has trample, and has "{R}: This creature gets +1/+0 until end of turn."',
      };
    case 'hellbentGobhobblerBuff':
      return {
        verb: 'gets',
        object: '+1/+0 and has "{B}: Regenerate this creature."',
      };
    case 'characteristicAllColors':
      return {
        verb: 'is',
        object: 'all colors',
      };
    case 'animateSelfDuringYourTurn':
      return {
        verb: 'is',
        object: `a ${String(modification.power)}/${String(modification.toughness)} ${modification.subtypes.join(' ')} creature with ${joinWithAnd(modification.keywords.map((kw) => GRANTABLE_KEYWORD_PRINT_NAMES[kw]))}${modification.stillPlaneswalker === true ? " that's still a planeswalker" : ''}`,
      };
    case 'copyLinkedExileCreatureStatsAndTypesKeepingSubtype':
      return {
        verb: 'has',
        object: `the power, toughness, and creature types of the last creature card exiled with it while still ${articleForWord(modification.subtype)} ${modification.subtype}`,
      };
    case 'eachLegendaryCreatureGetsBonusPerOther':
      return {
        verb: 'gets',
        object: `${formatPtDelta(modification.power, modification.toughness)} for each other legendary creature you control`,
      };
    case 'protectionFromChosenColor':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: 'protection from the chosen color',
      };
    case 'grantScryAbility':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: `"${formatManaCost(modification.manaCost)}, {T}: Scry ${String(modification.count)}."`,
      };
    case 'cantBeBlockedExceptBySubtype':
      return {
        verb: "can't",
        object: `be blocked except by ${englishPlural(modification.subtype)}`,
      };
    case 'grantTapDamageAbilities': {
      const rendered = modification.abilities.map((ab, idx) => {
        const targetText =
          ab.targetSubtype === undefined ? 'any target' : `target ${ab.targetSubtype} creature`;
        const period = idx === modification.abilities.length - 1 ? '.' : '';
        return `"{T}: This creature deals ${String(ab.amount)} damage to ${targetText}${period}"`;
      });
      return {
        verb: subject.singular ? 'has' : 'have',
        object: rendered.join(' and '),
      };
    }
    case 'grantTapDamageAbility': {
      const targetText =
        modification.target === 'targetPlayerOrPlaneswalker' ? 'target player or planeswalker' : 'any target';
      const bonus =
        modification.subtypeBonus === undefined
          ? ''
          : ` If this creature is a ${modification.subtypeBonus.subtype}, it deals ${String(modification.subtypeBonus.amount)} damage instead.`;
      return {
        verb: subject.singular ? 'has' : 'have',
        object: `"{T}: This creature deals ${String(modification.amount)} damage to ${targetText}.${bonus}"`,
      };
    }
    case 'preventDamageToEquipped':
      return {
        verb: `prevents ${String(modification.amount)} damage`,
      };
    case 'asLongAsEquippedCreatureIsSubtype':
    case 'doubleEquippedCombatDamage':
      return { verb: '' };
    case 'animateOtherNonAuraEnchantments':
      return {
        verb: 'is',
        object:
          'a creature in addition to its other types and has base power and base toughness each equal to its mana value',
      };
    case 'copyEquippedNonManaActivatedAbility':
      return {
        verb: 'copies',
        object: 'non-mana activated abilities',
      };
    case 'grantPowerTeamPumpAbility':
      return {
        verb: subject.singular ? 'has' : 'have',
        object: `${modification.grantDefender === true ? 'defender and ' : ''}"${formatManaCost(modification.manaCost)}, {T}: Other creatures you control gain ${KEYWORD_PRINT_NAMES[modification.keyword]} and get +X/+X until end of turn, where X is this creature's power."`,
      };
    case 'allCreatureTypes':
      return { verb: subject.singular ? 'is' : 'are', object: 'every creature type' };
    case 'grantDefender':
      return { verb: subject.singular ? 'has' : 'have', object: 'defender' };
    case 'addCreatureType':
      return {
        verb: subject.singular ? 'is' : 'are',
        object: `${withArticle(modification.subtype)} in addition to its other types`,
      };
    case 'yourTurnStatBonus':
      return {
        verb: subject.singular ? 'gets' : 'get',
        object: `${formatPtDelta(modification.power, modification.toughness)} during your turn`,
      };
    case 'asLongAsEquippedHost': {
      const condText =
        modification.condition === 'legendary'
          ? 'legendary'
          : modification.condition === 'untapped'
            ? 'untapped'
            : modification.condition === 'tapped'
              ? 'tapped'
              : 'equipped by two or more Equipment';
      const inner =
        modification.modification.kind === 'statBonus'
          ? `gets ${formatPtDelta(modification.modification.power, modification.modification.toughness)}`
          : `has ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.modification.keyword]}`;
      return { verb: `${inner} as long as it is ${condText}` };
    }
    case 'redirectControllerDamageToEquipped':
      return { verb: 'absorbs all damage that would be dealt to you' };
    case 'statBonusPerSelfCounter':
      return {
        verb: subject.singular ? 'gets' : 'get',
        object: `${formatPtDelta(modification.power, modification.toughness)} for each ${counterName(modification.counter)} counter on this Equipment`,
      };
    case 'statBonusPerControlledColors':
      return {
        verb: subject.singular ? 'gets' : 'get',
        object: `${formatPtDelta(modification.power, modification.toughness)} for each color among permanents you control`,
      };
    case 'opponentsCantCastDuringYourTurnWhileAttached':
      return { verb: 'prevents opponents from casting spells during your turn' };
    case 'statBonusPerEquipmentAttached':
      return {
        verb: subject.singular ? 'gets' : 'get',
        object: `${formatPtDelta(modification.power, modification.toughness)} for each Equipment attached to it`,
      };
    case 'statBonusPerDynamicCount': {
      const label: Readonly<Record<typeof modification.countKind, string>> = {
        artifactsYouControl: 'artifact you control',
        equipmentYouControl: 'Equipment you control',
        swampsYouControl: 'Swamp you control',
        basicLandTypesYouControl: 'basic land type among lands you control',
        sharedCreatureType: 'other creature you control that shares a creature type with it',
        opponents: 'opponent you have',
        commanderMaxMv: 'greatest mana value among your commanders',
        partySize: 'creature in your party',
      };
      return {
        verb: subject.singular ? 'gets' : 'get',
        object: `${formatPtDelta(modification.power, modification.toughness)} for each ${label[modification.countKind]}`,
      };
    }
    case 'mustBeBlockedByAll':
      return { verb: 'must be blocked by all creatures able to block it' };
    case 'cantBeBlockedByMoreThanOne':
      return { verb: "can't be blocked by more than one creature" };
    case 'cantBeBlockedByPowerRange':
      return {
        verb:
          modification.maxPower !== undefined
            ? `can't be blocked by creatures with power ${String(modification.maxPower)} or less`
            : `can't be blocked by creatures with power ${String(modification.minPower ?? 1)} or greater`,
      };
    case 'addSubtypes':
      return { verb: `is a ${modification.subtypes.join(' ')} in addition to its other types` };
    case 'setBasePt':
      return {
        verb: `has base power and toughness ${String(modification.power)}/${String(modification.toughness)}`,
      };
    case 'yourTurnOrOtherKeyword':
      return {
        verb: `has ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.yourTurnKeyword]} during your turn and ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.otherTurnKeyword]} otherwise`,
      };
    case 'conditionalOpponentGraveyardBonus':
      return {
        verb: `gets ${formatPtDelta(modification.basePower, modification.baseToughness)} or ${formatPtDelta(modification.bonusPower, modification.bonusToughness)}`,
      };
    case 'preventDamageAndPutPlusCounters':
      return { verb: 'prevents damage dealt to it and gets that many +1/+1 counters' };
    case 'protectionOutsideCommanderIdentity':
      return { verb: "has protection from each color not in your commander's color identity" };
    case 'cantLoseAndOpponentsCantWin':
      return { verb: 'has "You can\'t lose the game and your opponents can\'t win the game."' };
    case 'playFromTopOfLibraryWhileAttached':
      return { verb: 'lets you play lands and cast spells from the top of your library' };
    case 'equippedCreaturesYouControlBonus':
      return {
        verb: `gives equipped creatures you control ${formatPtDelta(modification.power, modification.toughness)}`,
      };
    case 'otherEquipCostsLess':
      return { verb: `reduces other equip costs by {${String(modification.generic)}}` };
    case 'grantUnattachActivatedAbility':
      return { verb: 'has an unattach activated ability' };
    case 'grantSacrificeEquipmentActivatedAbility':
      return { verb: 'has a sacrifice-Equipment activated ability' };
    case 'grantTapManaAnyColor':
      return { verb: 'has "{T}: Add one mana of any color."' };
    case 'grantTapSacrificeThreeMana':
      return { verb: 'has "{T}, Sacrifice this creature: Add three mana of any one color."' };
    default:
      return assertNever(modification, 'modificationPhrase');
  }
}

/**
 * The sentence one subject and its modifications print.
 *
 * Written over a subject rather than over a static ability because an equip
 * clause carries the same modifications about a different subject, and two
 * copies of this would be two chances for "gets +2/+0" and "has flying" to come
 * out differently on a weapon than on a lord.
 *
 * Adjacent modifications sharing a verb share it in print: two granted keywords
 * read "has deathtouch and trample" rather than "has deathtouch and has
 * trample", which is how Magic templates a keyword pair. A longer run uses the
 * ordinary serial-list helper, as Sword of Vengeance's four keywords do.
 * Different verbs are joined by the same "and" with the verb repeated, which
 * is how Magic templates "gets +1/+1 and has flying".
 */
function modificationClause(
  subject: StaticSubject,
  modifications: readonly PrintableBundleModification[],
): string {
  const groups: { verb: string; objects: string[] }[] = [];
  for (const modification of modifications) {
    const phrase = modificationPhrase(subject, modification);
    const open = groups[groups.length - 1];
    if (open !== undefined && open.verb === phrase.verb) {
      if (phrase.object !== undefined) open.objects.push(phrase.object);
    } else {
      groups.push({ verb: phrase.verb, objects: phrase.object === undefined ? [] : [phrase.object] });
    }
  }
  const said = groups
    .map((group) => (group.objects.length === 0 ? group.verb : `${group.verb} ${joinWithAnd(group.objects)}`))
    .join(' and ');
  return `${capitalize(subject.phrase)} ${said}${modifications.some((modification) => modification.kind === 'grantSacrificeDamageAbility' || modification.kind === 'grantUpkeepDrawAbility' || modification.kind === 'grantScryAbility' || modification.kind === 'grantTapDamageAbilities' || modification.kind === 'grantTapDamageAbility' || modification.kind === 'grantPowerTeamPumpAbility') || said.endsWith('."') ? '' : '.'}`;
}

/**
 * `offset` folded onto a printed CDA clause: zero prints nothing ("plus 0" is
 * not a line Magic prints), a positive offset reads "plus N", a negative one
 * "minus N" — the same two words `formatDelta` uses elsewhere on this page,
 * spelled out because they sit inside a sentence here rather than beside a
 * `/`.
 */
function ptCountOffsetClause(offset: number): string {
  if (offset === 0) return '';
  return offset > 0 ? ` plus ${offset}` : ` minus ${Math.abs(offset)}`;
}

/**
 * A characteristic-defining P/T's own sentence (CR 613.4a) — Tarmogoyf's
 * "Tarmogoyf's power is equal to the number of card types among cards in all
 * graveyards and its toughness is equal to that number plus 1." Two clauses,
 * one per stat, each with its own possessive subject and its own "is equal
 * to", joined by "and" — not `modificationClause`'s shared-verb template,
 * which has nowhere to put a second subject.
 *
 * Legal only on a `self`-scoped static ability (`ability-shape.ts`'s
 * `DefinePtModificationSchema` docblock), so `cardName` is always the right
 * possessive subject for the power clause; the toughness clause says "its"
 * rather than repeating the name, matching how Magic's own CDAs print the
 * second half.
 */
function definePtSentence(cardName: string, modification: StaticModificationOf<'definePt'>): string {
  const count = PT_COUNT_PRINT_TEXT[modification.countOf];
  const power = `${cardName}'s power is equal to ${count}${ptCountOffsetClause(modification.powerOffset)}`;
  const toughness = `its toughness is equal to that number${ptCountOffsetClause(modification.toughnessOffset)}`;
  return `${power} and ${toughness}.`;
}

/**
 * The `doesNotUntap` clause's whole sentence, word for word off the printed
 * cards it comes from.
 *
 * Exported for the reason the paragraph below is: `@mtg/forge-export` writes
 * this sentence into the `R:` line the clause compiles to, and it writes it
 * alone rather than writing the Aura's whole paragraph the way an `S:` line
 * does — every shipped Forge Aura that carries this replacement gives it a
 * `Description$` naming only this rule (Immobilizing Ink and Sinking Feeling
 * both put it beside an `S:` line with a paragraph of its own). One constant, so
 * the printed card and the Forge card cannot disagree about the wording.
 */
export const ENCHANTED_DOES_NOT_UNTAP =
  "Enchanted creature doesn't untap during its controller's untap step.";

/** The untap sentence for the host noun selected by an Aura's enchant clause. */
type AuraHostNoun =
  'creature' | 'permanent' | 'land' | 'nonland permanent' | 'artifact' | 'Equipment' | 'Mountain' | 'player';

function enchantedDoesNotUntap(host: AuraHostNoun): string {
  return `Enchanted ${host} doesn't untap during its controller's untap step.`;
}

function auraHostNoun(enchant: Aura['enchant']): AuraHostNoun {
  switch (enchant) {
    case 'creature':
      return 'creature';
    case 'artifactOrCreature':
    case 'permanent':
    case 'creatureOrLand':
      return 'permanent';
    case 'creatureOrVehicle':
      return 'creature';
    case 'land':
    case 'mountainYouControl':
    case 'landYouControl':
    case 'basicLandYouControl':
    case 'nonbasicLand':
    case 'forest':
    case 'plains':
    case 'island':
    case 'swamp':
    case 'forestOrPlains':
      return 'land';
    case 'nonlandPermanent':
    case 'creatureOrEnchantment':
    case 'creatureOrPlaneswalker':
    case 'artifactOrCreatureYouControl':
    case 'artifactCreatureOrPlaneswalker':
      return 'permanent';
    case 'artifact':
    case 'artifactYouControl':
      return 'artifact';
    case 'enchantment':
      return 'permanent';
    case 'planeswalker':
      return 'permanent';
    case 'equipment':
      return 'Equipment';
    case 'mountain':
      return 'Mountain';
    case 'tappedCreature':
    case 'creatureYouControl':
    case 'creatureYouDontControl':
    case 'modifiedCreature':
    case 'artifactCreature':
      return 'creature';
    case 'player':
    case 'opponent':
      return 'player';
    default:
      return assertNever(enchant, 'auraHostNoun');
  }
}

const ENCHANT_LINES: Readonly<Record<Aura['enchant'], string>> = {
  creature: 'Enchant creature',
  artifactOrCreature: 'Enchant artifact or creature',
  land: 'Enchant land',
  nonlandPermanent: 'Enchant nonland permanent',
  permanent: 'Enchant permanent',
  artifact: 'Enchant artifact',
  equipment: 'Enchant Equipment',
  mountain: 'Enchant Mountain',
  artifactYouControl: 'Enchant artifact you control',
  creatureOrLand: 'Enchant creature or land',
  creatureOrVehicle: 'Enchant creature or Vehicle',
  tappedCreature: 'Enchant tapped creature',
  creatureYouControl: 'Enchant creature you control',
  mountainYouControl: 'Enchant Mountain you control',
  player: 'Enchant player',
  creatureYouDontControl: "Enchant creature you don't control",
  forest: 'Enchant Forest',
  plains: 'Enchant Plains',
  island: 'Enchant Island',
  swamp: 'Enchant Swamp',
  enchantment: 'Enchant enchantment',
  planeswalker: 'Enchant planeswalker',
  opponent: 'Enchant opponent',
  landYouControl: 'Enchant land you control',
  basicLandYouControl: 'Enchant basic land you control',
  nonbasicLand: 'Enchant nonbasic land',
  creatureOrEnchantment: 'Enchant creature or enchantment',
  creatureOrPlaneswalker: 'Enchant creature or planeswalker',
  artifactOrCreatureYouControl: 'Enchant artifact or creature you control',
  artifactCreatureOrPlaneswalker: 'Enchant artifact, creature, or planeswalker',
  modifiedCreature: 'Enchant modified creature',
  artifactCreature: 'Enchant artifact creature',
  forestOrPlains: 'Enchant Forest or Plains',
};

function auraHostKind(host: AuraHostNoun): CardKind | undefined {
  return host === 'permanent' || host === 'nonland permanent' || host === 'player'
    ? undefined
    : host === 'Equipment'
      ? 'artifact'
      : host === 'Mountain'
        ? 'land'
        : host;
}

const INDESTRUCTIBLE_PERMANENT_REMINDER =
  '(Effects that say "destroy" don\'t destroy that permanent. A creature with indestructible can\'t be destroyed by damage.)';

/**
 * The exact M11/M13 creature-Aura paragraph, in printed modification order.
 *
 * Exported because `@mtg/forge-export` writes this same sentence into every
 * `S:` line an Aura compiles to, and a second derivation of it there would be a
 * second chance for the Forge card and the printed card to disagree about what
 * the Aura does — the rule `transpileAbility` already follows for every other
 * ability's `Description$`.
 *
 * `gainControl` is the one modification that does not fit the shared-verb
 * template, and the reason is grammatical rather than special: every other
 * clause predicates something of the enchanted creature, so they all share the
 * subject the template hoists out front, and this one predicates something of
 * *you*. Magic prints it as its own sentence and prints it first — Corrupted
 * Conscience is "You control enchanted creature. Enchanted creature has
 * infect." — so that is the order here, and a control-only Aura emits the one
 * sentence rather than the template's empty "Enchanted creature ." husk.
 *
 * `doesNotUntap` is the second exception and for the same grammatical reason
 * pointed the other way: it shares the subject but not the shape, because the
 * verb carries a step clause after it and the template joins objects with "or".
 * Folding it in would print "Enchanted creature can't attack or doesn't untap
 * during its controller's untap step.", which is not a sentence Magic writes.
 * Every printing keeps it as its own line — Bitter Chill, Claustrophobia and
 * Tractor Beam all do — so it comes out as its own sentence, after the shared
 * one and before the reminders.
 */
export function renderAuraModificationClause(
  modifications: readonly AuraModification[],
  host: AuraHostNoun = 'creature',
  printedKeywordReminder: boolean | 'alternate' = false,
  cantCrewVehicles = false,
): string {
  const subject: StaticSubject = { phrase: `enchanted ${host}`, singular: true };
  const vow = modifications.some(
    (modification) => modification.kind === 'cantAttackAuraControllerOrPlaneswalkers',
  );
  const reminders: string[] = [];
  const phrases: { readonly verb: string; readonly object: string }[] = [];
  let control = false;
  let held = false;
  let activationLocked = false;
  let manaAbilitiesExempt = false;
  const granted: string[] = [];
  const conditional: string[] = [];
  const keywordGrant =
    printedKeywordReminder &&
    host === 'creature' &&
    modifications.filter(({ kind }) => kind === 'grantKeyword').length === 1 &&
    modifications.every(
      ({ kind }) =>
        kind === 'statBonus' ||
        kind === 'grantKeyword' ||
        kind === 'gainControl' ||
        kind === 'grantTriggeredAbility',
    );
  for (const modification of modifications) {
    if (isStaticAuraModification(modification)) {
      const phrase = modificationPhrase(subject, modification);
      if (phrase.object === undefined) {
        throw new Error(`Aura modification ${modification.kind} rendered without an object`);
      }
      if (
        printedKeywordReminder &&
        host === 'permanent' &&
        modification.kind === 'grantKeyword' &&
        modification.keyword === 'indestructible'
      ) {
        reminders.push(INDESTRUCTIBLE_PERMANENT_REMINDER);
      } else if (vow && modification.kind === 'grantKeyword' && modification.keyword === 'menace') {
        reminders.push("(It can't be blocked except by two or more creatures.)");
      } else if (keywordGrant && modification.kind === 'grantKeyword') {
        const glosses = TEMPORARY_KEYWORD_GLOSSES[modification.keyword];
        const gloss = printedKeywordReminder === 'alternate' ? glosses?.alternate : glosses?.standard;
        if (gloss !== undefined) reminders.push(`(${gloss})`);
      }
      phrases.push({ verb: phrase.verb, object: phrase.object });
      continue;
    }
    switch (modification.kind) {
      case 'cantAttack':
        phrases.push({ verb: "can't", object: 'attack' });
        break;
      case 'cantAttackAuraControllerOrPlaneswalkers':
        phrases.push({ verb: "can't", object: 'attack you or planeswalkers you control' });
        break;
      case 'cantBlock':
        phrases.push({ verb: "can't", object: 'block' });
        break;
      case 'cantBeBlocked':
        phrases.push({ verb: "can't", object: 'be blocked' });
        break;
      case 'grantLandwalk':
        reminders.push(
          `(It can't be blocked as long as defending player controls ${withArticle(modification.landType)}.)`,
        );
        phrases.push({ verb: 'has', object: `${modification.landType.toLowerCase()}walk` });
        break;
      case 'gainControl':
        control = true;
        break;
      case 'doesNotUntap':
        held = true;
        break;
      case 'cantActivateAbilities':
        activationLocked = true;
        manaAbilitiesExempt = modification.exceptManaAbilities === true;
        break;
      case 'attacksEachCombatIfAble':
        phrases.push({ verb: 'attacks', object: 'each combat if able' });
        break;
      case 'hostSubtypeBonusOrNoCombat':
        conditional.push(
          `Enchanted ${host} gets ${formatPtDelta(modification.power, modification.toughness)} as long as it's ${withArticle(modification.subtype)}. Otherwise, it can't attack or block.`,
        );
        break;
      case 'addCreatureType':
        phrases.push({
          verb: 'is',
          object: `${withArticle(modification.subtype)} in addition to its other types`,
        });
        break;
      case 'addSupertype':
        phrases.push({
          verb: 'is',
          object: modification.supertype,
        });
        break;
      case 'setBaseCharacteristics': {
        const kwText = keywordAbilityLines(modification.addKeywordAbilities)
          .map((line) => line.toLowerCase())
          .join(', ');
        const colorsText = modification.addColors.map((c) => COLOR_WORDS[c]).join(' and ');
        const typesText = modification.addSubtypes.join(' ');
        const desc = [colorsText, typesText].filter(Boolean).join(' ');
        const parts = [
          `has base power and toughness ${String(modification.power)}/${String(modification.toughness)}`,
          ...(kwText ? [`has ${kwText}`] : []),
          ...(modification.loseAllAbilities === true ? ['loses all other abilities'] : []),
          ...(desc
            ? [
                `is ${withArticle(desc)} in addition to its other ${
                  modification.addColors.length > 0 ? 'colors and types' : 'types'
                }`,
              ]
            : []),
        ];
        conditional.push(`Enchanted ${host} ${joinWithAnd(parts)}.`);
        break;
      }
      case 'cantBeBlockedExceptBySubtype':
        phrases.push({
          verb: "can't",
          object: `be blocked except by ${englishPlural(modification.subtype)}`,
        });
        break;
      case 'becomesCreature':
        if (modification.onlyIfVehicle === true) {
          break;
        }
        if (modification.subtypes !== undefined) {
          const colorText =
            modification.colors !== undefined && modification.colors.length > 0
              ? `${colorPhrase(modification.colors)} `
              : '';
          const subtypeText = modification.subtypes.join(' ');
          const kwList = [
            ...(modification.keywords ?? []).map((kw) => KEYWORD_PRINT_NAMES[kw]),
            ...(modification.keywordAbilities ?? []),
          ];
          const kwText = kwList.length > 0 ? ` with ${joinWithAnd(kwList)}` : '';
          phrases.push({
            verb: 'is',
            object: `a ${modification.power}/${modification.toughness} ${colorText}${subtypeText} creature${kwText}`,
          });
          reminders.push(`It's still a ${host}.`);
        } else {
          phrases.push({
            verb: 'is',
            object: `a creature with base power and toughness ${modification.power}/${modification.toughness} in addition to its other types`,
          });
        }
        break;
      case 'protectionFromEachColorKeepingAuras':
        phrases.push({ verb: 'has', object: 'protection from each color' });
        reminders.push(
          "This effect doesn't remove Auras.",
          "(It can't be blocked, targeted, or dealt damage by anything that's white, blue, black, red, or green.)",
        );
        break;
      case 'mustBeBlockedByAll':
        granted.push(`All creatures able to block enchanted ${host} do so.`);
        break;
      case 'setChosenBasicLandType':
        phrases.push({ verb: 'is', object: 'the chosen type' });
        break;
      case 'becomesBasicLandType': {
        phrases.push({
          verb: 'is',
          object: `${articleForWord(modification.landType)} ${modification.landType}`,
        });
        break;
      }
      case 'everyBasicLandType':
        phrases.push({
          verb: 'is',
          object: 'every basic land type in addition to its other types',
        });
        break;
      case 'cantBeBlockedByMoreThanOne':
        phrases.push({ verb: "can't", object: 'be blocked by more than one creature' });
        break;
      case 'cantBeBlockedWhileControlsSubtype':
        granted.push(
          `Enchanted ${host} can't be blocked as long as you control ${withArticle(modification.subtype)}.`,
        );
        break;
      case 'statBonusPerHostControllerGraveyard': {
        const sign = modification.power < 0 ? '-' : '+';
        phrases.push({
          verb: 'gets',
          object: `${sign}X/${sign}X, where X is the number of ${modification.cardType} cards in its controller's graveyard`,
        });
        break;
      }
      case 'blockOnlyCreaturesWithKeyword':
        phrases.push({
          verb: 'can',
          object: `block only creatures with ${KEYWORD_PRINT_NAMES[modification.keyword]}`,
        });
        break;
      case 'cantAttackOrBlockAlone':
        phrases.push({
          verb: "can't",
          object: modification.only === 'attack' ? 'attack alone' : 'attack or block alone',
        });
        break;
      case 'grantKeywordAbilities': {
        const phrase = modificationPhrase(subject, modification);
        if (phrase.object === undefined) {
          throw new Error(`Aura modification ${modification.kind} rendered without an object`);
        }
        phrases.push({ verb: phrase.verb, object: phrase.object });
        break;
      }
      case 'grantTriggeredAbility': {
        const quoted = `"${renderAbility(modification.ability, `this ${host}`, auraHostKind(host))}"`;
        if (phrases.length > 0 && !phrases.every((phrase) => phrase.verb === "can't"))
          phrases.push({ verb: 'has', object: quoted });
        else granted.push(`Enchanted ${host} has ${quoted}`);
        break;
      }
      case 'setCreatureCharacteristics': {
        const sub = modification.subtypes.join(' ');
        phrases.push({
          verb: 'is',
          object: `${withArticle(sub)} with base power and toughness ${String(modification.power)}/${String(modification.toughness)}`,
        });
        phrases.push({ verb: 'loses', object: 'all abilities' });
        break;
      }
      case 'grantActivatedAbility':
        if (printedKeywordReminder && modification.ability.regenerateSelf === true) {
          reminders.push(
            '(The next time the creature would be destroyed this turn, instead tap it, remove it from combat, and heal all damage on it.)',
          );
        }
        phrases.push({
          verb: 'has',
          object: `"${renderAbility(modification.ability, `this ${host}`, auraHostKind(host))}"`,
        });
        break;
      case 'addColorsAndCreatureType': {
        const colors = joinWithAnd(modification.colors.map((color) => COLOR_WORDS[color]));
        phrases.push({
          verb: 'is',
          object: `${articleForWord(colors)} ${colors} ${modification.subtype} in addition to its other colors and types`,
        });
        break;
      }
      case 'loseKeyword':
        phrases.push({ verb: 'loses', object: KEYWORD_PRINT_NAMES[modification.keyword] });
        break;
      case 'preventAllDamageByHost':
        granted.push(`Prevent all damage that would be dealt by enchanted ${host}.`);
        break;
      case 'grantKeywordIfHostControllerAlone':
        granted.push(
          `Enchanted ${host} has ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword]} as long as its controller controls no other creatures.`,
        );
        break;
      case 'nontokenControlledCreaturesEnterAsCopyOfHost':
        granted.push(`Nontoken creatures you control enter as a copy of enchanted ${host}.`);
        break;
      case 'grantAnnihilator':
        phrases.push({ verb: 'has', object: `annihilator ${String(modification.count)}` });
        break;
      case 'grantDefender':
        phrases.push({ verb: 'has', object: 'defender' });
        break;
      case 'setBasePt':
        phrases.push({
          verb: 'has',
          object: `base power and toughness ${String(modification.power)}/${String(modification.toughness)}`,
        });
        break;
      case 'definePt':
        phrases.push({
          verb: 'has',
          object: 'base power and toughness defined by card types in graveyards',
        });
        break;
      case 'preventCombatDamage':
        granted.push(
          modification.onlyDealtTo === true
            ? `Prevent all combat damage that would be dealt to enchanted ${host}.`
            : `Prevent all combat damage that would be dealt to and dealt by enchanted ${host}.`,
        );
        break;
      case 'enchantedPlayerCreaturesStatBonus':
        granted.push(
          `Creatures enchanted player controls get ${formatPtDelta(modification.power, modification.toughness)}.`,
        );
        break;
      case 'enchantedPlayerCreaturesAttackEachCombat':
        granted.push('Creatures enchanted player controls attack each combat if able.');
        break;
      case 'enchantedPlayerCreaturesLoseAbilitiesAndBasePt':
        granted.push(
          `${modification.nonlegendaryOnly === true ? 'Nonlegendary creatures' : 'Creatures'} enchanted player controls ${modification.loseCreatureTypes === true ? `have base power and toughness ${modification.power}/${modification.toughness} and lose all creature types` : `lose all abilities and have base power and toughness ${modification.power}/${modification.toughness}`}.`,
        );
        break;
      case 'cantAttackOrBlockUnlessPay':
        granted.push(
          `Enchanted ${host} can't attack or block unless its controller pays {${String(modification.generic)}}.`,
        );
        break;
      case 'activatedAbilitiesCostMore':
        granted.push(
          `Activated abilities of enchanted ${host} cost {${String(modification.generic)}} more to activate.`,
        );
        break;
      case 'cantBeBlockedExceptByFlyingOrReach':
        granted.push(`Enchanted ${host} can't be blocked except by creatures with flying or reach.`);
        break;
      case 'cantBlockCreaturesYouControl':
        granted.push(`Enchanted ${host} can't block creatures you control.`);
        break;
      case 'goaded':
        phrases.push({ verb: 'is', object: 'goaded' });
        break;
      case 'preventAllCombatDamageToAndByHost':
        granted.push(`Prevent all combat damage that would be dealt to and dealt by enchanted ${host}.`);
        break;
      case 'hostEnchantmentConditional':
        granted.push(
          modification.ifEnchantment === 'doubleStrike'
            ? "Enchanted creature has double strike as long as it's an enchantment. Otherwise, prevent all damage that would be dealt by enchanted creature."
            : "Enchanted creature gets +2/+2 as long as it's an enchantment. Otherwise, it gets -2/-2.",
        );
        break;
      case 'protectionFromChosenColorKeepingSelf':
        granted.push(
          `Enchanted ${host} has protection from the chosen color. This effect doesn't remove this Aura.`,
        );
        break;
      case 'statBonusPerHostColors':
        granted.push(
          `Enchanted ${host} gets ${formatPtDelta(modification.power, modification.toughness)} for each of its colors.`,
        );
        break;
      case 'statBonusPerAttachedToHost':
        granted.push(
          `Enchanted ${host} gets ${formatPtDelta(modification.power, modification.toughness)} for each Aura and Equipment attached to it.`,
        );
        break;
      case 'asLongAsHostIsCreature': {
        const kwPart =
          modification.keyword === undefined
            ? ''
            : ` and has ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword]}`;
        granted.push(
          `As long as enchanted ${host} is a creature, it gets ${formatPtDelta(modification.power, modification.toughness)}${kwPart}.`,
        );
        break;
      }
      case 'becomesColorlessForest':
        granted.push(`Enchanted ${host} is a colorless Forest land.`);
        break;
      case 'becomesBasicLandTypes':
        granted.push(`Enchanted ${host} is ${withArticle(joinWithAnd(modification.landTypes))}.`);
        break;
      case 'becomesDarksteelInsect':
        granted.push(
          `Enchanted ${host} is an Insect artifact creature with base power and toughness 0/1 and has indestructible, and it loses all other abilities, card types, and creature types.`,
        );
        break;
      case 'enchantedCreaturesYouControlBonus': {
        const extra =
          modification.keyword !== undefined
            ? ` and have ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword]}`
            : modification.cantBeBlockedExceptByDefender === true
              ? " and can't be blocked except by creatures with defender"
              : '';
        granted.push(
          `Creatures you control that are enchanted get ${formatPtDelta(modification.power, modification.toughness)}${extra}.${modification.returnToHandIfWouldDie === true ? "\nIf a creature you control that's enchanted would die, return it to its owner's hand instead." : ''}`,
        );
        break;
      }
      case 'hellbentStatBonus':
        granted.push(
          `Hellbent — Enchanted ${host} gets an additional ${formatPtDelta(modification.power, modification.toughness)} as long as you have no cards in hand.`,
        );
        break;
      case 'domainStatBonus':
        granted.push(
          `Domain — Enchanted ${host} gets ${formatPtDelta(modification.power, modification.toughness)} for each basic land type among lands you control.`,
        );
        break;
      case 'redirectControllerDamageToHost':
        granted.push(`All damage that would be dealt to you is dealt to enchanted ${host} instead.`);
        break;
      case 'loseAllAbilities':
        phrases.push({ verb: 'loses', object: 'all abilities' });
        break;
      case 'assignCombatDamageByToughness':
        granted.push(`Enchanted ${host} assigns combat damage equal to its toughness rather than its power.`);
        break;
      case 'assignCombatDamageAsThoughUnblocked':
        granted.push(
          `Enchanted ${host}'s controller may have it assign its combat damage as though it weren't blocked.`,
        );
        break;
      case 'conditionalUmbraOrPacifism':
        granted.push(
          `As long as another player controls enchanted ${host}, it can't attack or block. Otherwise, this Aura has umbra armor.`,
        );
        break;
      case 'protectionFromColors': {
        const list = modification.colors.map((c) => COLOR_WORDS[c]).join(' and from ');
        const suffix = modification.doesntRemoveSelf === true ? " This effect doesn't remove this Aura." : '';
        granted.push(`Enchanted ${host} has protection from ${list}.${suffix}`);
        break;
      }
      case 'protectionFromCreatures':
        granted.push(`Enchanted ${host} has protection from creatures.`);
        break;
      case 'conditionalHostBonusOrPenalty':
        granted.push(`Enchanted ${host} has conditional bonus (${modification.condition}).`);
        break;
      case 'runemarkKeyword':
        granted.push(
          `As long as you control a ${modification.colors.map((c) => COLOR_WORDS[c]).join(' or ')} permanent, enchanted ${host} has ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword]}.`,
        );
        break;
      case 'runePermanentGrant':
        granted.push(
          `As long as enchanted permanent is a creature, it has ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword]}.`,
        );
        break;
      case 'canBlockAnyNumber':
        granted.push(`Enchanted ${host} can block any number of creatures.`);
        break;
      case 'canBlockAdditional':
        granted.push(
          `Enchanted ${host} can block ${modification.count === 1 ? 'an additional creature' : `${String(modification.count)} additional creatures`} each combat.`,
        );
        break;
      case 'cantBeBlockedByFlying':
        granted.push(`Enchanted ${host} can't be blocked by creatures with flying.`);
        break;
      case 'cantBeBlockedBySubtypes':
        granted.push(`Enchanted ${host} can't be blocked by ${modification.subtypes.join(' or ')}s.`);
        break;
      case 'cantBeBlockedExceptByArtifactOrColor':
        granted.push(
          `Enchanted ${host} can't be blocked except by artifact creatures and/or ${COLOR_WORDS[modification.color]} creatures.`,
        );
        break;
      case 'cantAttackUnlessPay':
        granted.push(
          `Enchanted ${host} can't attack unless its controller pays {${String(modification.generic)}}.`,
        );
        break;
      case 'preventAllDamageToHost':
        granted.push(`Prevent all damage that would be dealt to enchanted ${host}.`);
        break;
      case 'redirectHostDamageToHostController':
        granted.push(
          `All damage that would be dealt to enchanted ${host} is dealt to its controller instead.`,
        );
        break;
      case 'allCreatureTypes':
        phrases.push({ verb: 'is', object: 'every creature type' });
        break;
      case 'becomesEnchantmentOnly':
        granted.push(`Enchanted ${host} is an enchantment and loses all other card types.`);
        break;
      case 'setCreatureTypeOnly':
        granted.push(
          `Enchanted ${host} is a ${modification.color === undefined ? '' : `${COLOR_WORDS[modification.color]} `}${modification.subtype}.`,
        );
        break;
      case 'statBonusPerBoardCount':
        granted.push(
          `Enchanted ${host} gets ${formatPtDelta(modification.power, modification.toughness)} for each (${modification.countKind}).`,
        );
        break;
      case 'grantOutlawManaAbility':
        granted.push(
          'Enchanted land has "{T}: Add two mana of any one color. Spend this mana only to cast outlaw spells or activate abilities of outlaw sources."',
        );
        break;
      case 'setColor':
        phrases.push({ verb: 'is', object: COLOR_WORDS[modification.color] });
        break;
      case 'cantBeTargetOfSpells':
        granted.push(`Enchanted ${host} can't be the target of spells.`);
        break;
      case 'asLongAsHostIsCreatureLoseFlying':
        granted.push(
          `As long as enchanted permanent is a creature, it gets ${formatPtDelta(modification.power, modification.toughness)} and loses flying.`,
        );
        break;
      case 'statBonusPerCreaturesAndAurasYouControl': {
        const pt = formatPtDelta(modification.power, modification.toughness);
        granted.push(
          `This creature and enchanted ${host} each get ${pt} for each creature you control and ${pt} for each Aura you control.`,
        );
        break;
      }
      case 'blocksEachCombatIfAble':
        phrases.push({ verb: 'blocks', object: 'each combat if able' });
        break;
      case 'sacrificeWhenTargeted':
        phrases.push({
          verb: 'has',
          object: '"When this creature becomes the target of a spell or ability, sacrifice it."',
        });
        break;
      default:
        return assertNever(modification, 'renderAuraModificationClause');
    }
  }
  if (cantCrewVehicles) phrases.push({ verb: "can't", object: 'crew Vehicles' });
  const groups: { verb: string; objects: string[] }[] = [];
  for (const phrase of phrases) {
    const open = groups[groups.length - 1];
    if (open !== undefined && open.verb === phrase.verb) open.objects.push(phrase.object);
    else groups.push({ verb: phrase.verb, objects: [phrase.object] });
  }
  const sentences: string[] = [];
  if (control) sentences.push(`You control ${subject.phrase}.`);
  if (groups.length === 0 && held && activationLocked) {
    sentences.push(
      `Enchanted ${host} doesn't untap during its controller's untap step and its activated abilities can't be activated${manaAbilitiesExempt ? " unless they're mana abilities" : ''}.`,
    );
    held = false;
    activationLocked = false;
  } else if (groups.length > 0) {
    const clauses = groups.map(
      (group) =>
        `${group.verb} ${group.verb === 'has' ? joinWithAnd(group.objects) : joinWithOr(group.objects)}`,
    );
    const clause = `Enchanted ${host} ${vow || clauses.length > 2 ? joinWithAnd(clauses) : clauses.join(' and ')}${activationLocked ? `, and its activated abilities can't be activated${manaAbilitiesExempt ? " unless they're mana abilities" : ''}` : ''}`;
    sentences.push(`${clause}${clause.endsWith('."') ? '' : '.'}`);
  } else if (activationLocked) {
    sentences.push(
      `Enchanted ${host}'s activated abilities can't be activated${manaAbilitiesExempt ? " unless they're mana abilities" : ''}.`,
    );
  }
  if (held) sentences.push(enchantedDoesNotUntap(host));
  const body = [...sentences, ...conditional, ...granted, ...reminders];
  if (control && printedKeywordReminder && body.length > 1) return `${body[0]}\n${body.slice(1).join(' ')}`;
  if (
    granted.length > 0 &&
    sentences.length > 0 &&
    phrases.length > 0 &&
    phrases.every((phrase) => phrase.verb === "can't")
  ) {
    return `${[...sentences, ...conditional].join(' ')}\n${[...granted, ...reminders].join(' ')}`;
  }
  return body.join(' ');
}

/**
 * CR 611.2c's "as long as" clause, in front of the sentence it governs.
 *
 * Magic prints the condition and never leaves it implied, and the reason is
 * that the card is the only place a player can read it: a conditional static
 * whose text says "Creatures you control get +1/+1." describes a strictly
 * better card than the one the kernel runs, which is the divergence this
 * vocabulary exists to prevent, pointing the wrong way. The clause is missing
 * from nothing else — `@mtg/forge-export` writes
 * `ConditionPresent$`/`ConditionCompare$` for the same field, and
 * `conditionHolds` enforces it every layer walk.
 *
 * Real `kind` switch as of `mtg-jp23`, mirroring `conditionHolds`
 * (`packages/kernel/src/characteristics.ts`), `combatConditionHolds`
 * (`packages/kernel/src/combat.ts`), `checkStaticCondition`
 * (`packages/dsl/src/validate/abilities.ts`) and `conditionParams`
 * (`packages/forge-export/src/ability-script.ts`): `condition.ts` argues why
 * every call site is real `switch`/`assertNever` dispatch now that
 * `ConditionSchema` has multiple members, rather than the direct field access
 * a single-member union could not be exhaustively checked against.
 *
 * `controlsSubtype`'s floor of one prints the article Magic prints ("as long
 * as you control a Merfolk"); every higher floor prints the "or more" the field
 * means, because `atLeast` is a floor and "as long as you control three
 * Merfolk" reads as an exact count. `anyCreatureHasCounter` has no floor to
 * print — it is presence, not a threshold (`condition.ts`'s `mtg-jp23`
 * section) — so it always prints the singular counter phrase: "as long as any
 * creature has a gloom counter", never "creatures" or a count.
 */
function filteredCountNoun(count: FilteredCount, plural: boolean, cardName?: string): string {
  if (count.zone === 'battlefield') {
    const filter = count.filter;
    const subtypedType =
      filter.cardTypes !== undefined && filter.subtypes !== undefined
        ? `${filterAdjectives(filter, true)}${joinWithOr([...filter.subtypes])} ${joinWithOr(filter.cardTypes.map((type) => (plural ? englishPlural(type) : type)))}${keywordClause(filter)}`
        : undefined;
    const noun = `${subtypedType ?? permanentChoiceNoun(filter, plural)}${targetFilterBound(filter)}`;
    const untapped = filter.untapped === true ? 'untapped ' : '';
    const chosenColor = filter.chosenColor === true ? ' of the chosen color' : '';
    if (count.filter.orSelf)
      return plural
        ? `permanents that are this permanent or other ${untapped}${noun}${chosenColor}`
        : `permanent that is this permanent or another ${untapped}${noun}${chosenColor}`;
    return `${count.excludeSource ? 'other ' : ''}${untapped}${noun}${chosenColor}`;
  }
  const types = count.filter.cardTypes ?? [];
  const sameName =
    count.filter.sameNameAsSource === true && cardName !== undefined ? ` named ${cardName}` : '';
  const other = count.excludeSource === true ? 'other ' : '';
  return `${other}${filterAdjectives(count.filter)}${types.length === 0 ? '' : `${types.length > 1 ? types.join(' and/or ') : types[0]} `}${plural ? 'cards' : 'card'}${sameName}${keywordClause(count.filter)}`;
}

function filteredCountLocation(count: FilteredCount): string {
  if (count.zone === 'battlefield') {
    return count.whose === 'you'
      ? ' you control'
      : count.whose === 'opponent'
        ? ' your opponents control'
        : ' on the battlefield';
  }
  if (count.zone === 'exile') {
    return count.whose === 'each'
      ? ' in exile'
      : count.whose === 'opponent'
        ? ' your opponents own in exile'
        : ' you own in exile';
  }
  const zone = count.zone === 'hand' ? 'hand' : 'graveyard';
  return count.whose === 'each'
    ? ` in all ${zone}s`
    : count.whose === 'opponent'
      ? ` in an opponent's ${zone}`
      : ` in your ${zone}`;
}

export function countComparisonClause(condition: Extract<Condition, { kind: 'countComparison' }>): string {
  const { count, threshold, comparison } = condition;
  const floor = comparison === 'GT' ? threshold + 1 : threshold;
  const absent =
    ((comparison === 'EQ' || comparison === 'LE') && threshold === 0) ||
    (comparison === 'LT' && threshold === 1);
  const single = (comparison === 'GE' || comparison === 'GT') && floor === 1;
  const noun = filteredCountNoun(count, !single);
  const quantifier = absent
    ? 'no'
    : {
        GE: `${numberWord(floor)} or more`,
        GT: `${numberWord(floor)} or more`,
        EQ: `exactly ${numberWord(threshold)}`,
        NE: `a number other than ${numberWord(threshold)} of`,
        LT: `fewer than ${numberWord(threshold)}`,
        LE: `${numberWord(threshold)} or fewer`,
      }[comparison];
  const phrase = single
    ? noun.startsWith('other ')
      ? `another ${noun.slice(6)}`
      : withArticle(noun)
    : `${quantifier} ${noun}`;
  if (count.zone === 'battlefield' && count.whose === 'you' && !count.filter.orSelf)
    return `you control ${phrase}`;
  if (count.zone === 'hand' && count.whose === 'you') return `you have ${phrase} in hand`;
  return `there ${single ? 'is' : 'are'} ${phrase}${filteredCountLocation(count)}`;
}

function conditionClause(condition: Condition, cardName?: string): string {
  switch (condition.kind) {
    case 'countComparison':
      return countComparisonClause(condition);
    case 'controlsSubtype': {
      const noun =
        condition.atLeast === 1
          ? withArticle(condition.excludeSelf === true ? `other ${condition.subtype}` : condition.subtype)
          : `${condition.excludeSelf === true ? 'at least ' : ''}${numberWord(condition.atLeast)} ${condition.excludeSelf === true ? 'other' : 'or more'} ${englishPlural(condition.subtype)}`;
      return `you control ${noun}`;
    }
    case 'anyCreatureHasCounter':
      return `any creature has ${counterPhrase(condition.counter, 1)}`;
    case 'controlsCreatureWithCounters':
      return `you control a creature with ${
        condition.atLeast === 1
          ? counterPhrase(condition.counter, 1)
          : `${numberWord(condition.atLeast)} or more ${counterName(condition.counter)} counters`
      } on it`;
    case 'controlsCreatureWithCounter':
      return `you control a creature with ${counterPhrase(condition.counter, 1)} on it`;
    case 'devotionLessThan': {
      const colors = condition.colors.map((color) => COLOR_WORDS[color]).join(' and ');
      return `your devotion to ${colors} is less than ${numberWord(condition.lessThan)}`;
    }
    case 'selfIsMonstrous':
      return 'this creature is monstrous';
    case 'selfIsRenowned':
      return 'this creature is renowned';
    case 'selfIsEquipped':
      return `${condition.subject === 'cardName' && cardName !== undefined ? cardName : 'this creature'} is equipped`;
    case 'selfIsEnchanted':
      return 'this creature is enchanted';
    case 'triggeringPermanentIsCreature':
      return "it's a creature";
    case 'targetHasCounter':
      return `that creature has ${withArticle(counterName(condition.counter))} counter on it`;
    case 'controlsOrGraveyardHasSubtype':
      return `you control ${withArticle(condition.subtype)} or there is ${withArticle(condition.subtype)} card in your graveyard`;
    case 'controllerGainedLifeThisTurn':
      return 'you gained life this turn';
    case 'noCreatureDiedUnderYourControlThisTurn':
      return 'a creature died under your control this turn';
    case 'castNoncreatureSpellThisTurn':
      return "you've cast a noncreature spell this turn";
    case 'opponentPoisoned':
      return 'an opponent is poisoned';
    case 'opponentNotPoisoned':
      return 'defending player is poisoned';
    case 'selfPowerAtLeast':
      return `this creature's power is ${condition.atLeast} or greater`;
    case 'controlsAnyLandSubtype':
      return `you control ${withArticle(condition.landTypes[0]!)} or ${withArticle(condition.landTypes[1]!)}`;
    case 'controlsCreaturePowerAtLeast':
      return `you control a creature with power ${condition.power} or greater`;
    case 'handSizeEquals':
      return condition.count === 0
        ? 'you have no cards in hand'
        : `you have exactly ${numberWord(condition.count)} cards in hand`;
    case 'controlsLegendaryCreature':
      return 'you control a legendary creature';
    case 'selfTapped':
      return 'this land is tapped';
    case 'controlsDifferentNamedLandsAtLeast':
      return `you control ${numberWord(condition.count)} or more lands with different names`;
    case 'hasCitysBlessing':
      return condition.negated === true
        ? "you don't have the city's blessing"
        : "you have the city's blessing";
    case 'selfIsCreature':
      return 'this permanent is a creature';
    case 'defendingPlayerIsYou':
      return "you're the defending player";
    case 'selfEnteredThisTurnOrControlsBasicLand':
      return 'this land entered this turn or if you control a basic land';
    case 'selfDevouredCreature':
      return 'it devoured a creature';
    case 'wasForetold':
      return 'this spell was foretold';
    case 'castFromExile':
      return 'this spell was cast from exile';
    case 'controlsCommander':
      return 'you control a commander';
    case 'controlSameNameLandsAtLeast':
      return `you control ${numberWord(condition.count)} or more lands with the same name`;
    case 'descendedThisTurn':
      return 'you descended this turn';
    case 'opponentDiscardedThisTurn':
      return 'an opponent discarded a card this turn';
    case 'sourceIsSaddled':
      return 'this creature is saddled';
    case 'beforeAttackersDeclared':
      return 'before attackers are declared';
    case 'combatAfterBlockersDeclared':
      return 'during combat after blockers are declared';
    case 'kickedWithBranch':
      if (condition.branch === 'twice') return 'it was kicked twice';
      return condition.costText !== undefined
        ? `it was kicked with its ${condition.costText} kicker`
        : 'it was kicked';
    case 'noCreatureDiedThisTurn':
      return 'no creatures died this turn';
    case 'noCreatureAttackedThisTurn':
      return 'no creatures attacked this turn';
    case 'sourceWasCast':
      return `you cast ${condition.pronoun ?? 'it'}`;
    case 'castOrActivatedFromGraveyardThisTurn':
      return "you've cast a spell from a graveyard or activated an ability of a card in a graveyard this turn";
    case 'triggeringPlayerHandAtLeast':
      return `that player has ${numberWord(condition.atLeast)} or more cards in hand`;
    case 'twoOrMorePlayersLost':
      return 'two or more players have lost the game';
    case 'selfNotAttackingOrBlocking':
      return "it's not attacking or blocking";
    case 'doesNotControlRingBearer':
      return "you don't control a Ring-bearer";
    case 'selfIsRingBearer':
      return 'this creature is your Ring-bearer';
    case 'ringTemptedAtLeast':
      return `the Ring has tempted you ${numberWord(condition.count)} or more times this game`;
    case 'playedLandThisTurn':
      return 'you played a land this turn';
    case 'opponentHasPoisonCountersAtLeast':
      return `an opponent has ${numberWord(condition.atLeast)} or more poison counters`;
    case 'opponentControlsAtLeastMoreLandsThanYou':
      return `an opponent controls at least ${numberWord(condition.difference)} more lands than you`;
    case 'controlsCreatureToughnessAtLeast':
      return `you control a creature with toughness ${String(condition.toughness)} or greater`;
    case 'subtypeCreatureEnteredUnderYourControlThisTurn':
      return `${articleForWord(condition.subtypes[0]!)} ${joinWithOr(condition.subtypes)} entered the battlefield under your control this turn`;
    case 'creaturesEnteredUnderYourControlThisTurnAtLeast':
      return `${numberWord(condition.count)} or more creatures entered the battlefield under your control this turn`;
    case 'cardTypesInYourGraveyardAtLeast':
      return `there are ${numberWord(condition.count)} or more card types among cards in your graveyard`;
    case 'createdTokenThisTurn':
      return 'you created a token this turn';
    case 'chosenSiegeMode':
      return `${condition.mode} was chosen`;
    case 'yourTurnAndOpponentLostLifeThisTurn':
      return "it's your turn and an opponent lost life this turn";
    case 'selfDealtDamageToOpponentThisTurn':
      return 'this creature dealt damage to an opponent this turn';
    case 'triggeringCreatureEnteredThisTurn':
      return 'that creature entered this turn';
    case 'youCreatedTokenThisTurn':
      return 'you created a token this turn';
    case 'triggeringPlayerHandAtMost':
      return `that player has ${numberWord(condition.atMost)} or fewer cards in hand`;
    case 'selfHasCounter': {
      const noun =
        condition.sourceNoun === 'artifact'
          ? 'this artifact'
          : condition.sourceNoun === 'enchantment'
            ? 'this enchantment'
            : 'this creature';
      return `${noun} has ${withArticle(counterName(condition.counter))} counter on it`;
    }
    case 'hasMaxSpeed':
      return 'you have max speed';
    case 'castFromNonHand':
      return 'this spell was cast from anywhere other than your hand';
    case 'permanentPutIntoGraveyardFromBattlefieldThisTurn':
      return 'a permanent was put into a graveyard from the battlefield this turn';
    case 'controlsOtherEnchantmentsAtLeast':
      return `you control at least ${numberWord(condition.count)} other enchantments`;
    case 'notDealtCombatDamageSinceLastTurn':
      return "you haven't been dealt combat damage since your last turn";
    case 'delirium':
      return 'there are four or more card types among cards in your graveyard';
    case 'notTriggeringPlayersTurn':
      return "it's not their turn";
    case 'controlsNoUntappedLands':
      return 'you control no untapped lands';
    case 'artifactEnteredUnderYourControlThisTurn':
      return 'an artifact entered the battlefield under your control this turn';
    case 'cardLeftYourGraveyardThisTurn':
      return 'a card left your graveyard this turn';
    case 'triggeringSpellNoColoredManaSpent':
      return 'no colored mana was spent to cast it';
    case 'triggeringCreatureHadCounters':
      return condition.counter !== undefined
        ? `it had ${withArticle(counterName(condition.counter))} counter on it`
        : 'it had counters on it';
    case 'anyGraveyardAtLeast':
      return `a graveyard has ${numberWord(condition.atLeast)} or more cards in it`;
    case 'lessLifeThanOpponent':
      return 'you have less life than an opponent';
    case 'fewerCreaturesThanOpponent':
      return 'you control fewer creatures than an opponent';
    case 'controlsNamedPermanents': {
      const noun = condition.cardType === undefined ? 'permanents' : englishPlural(condition.cardType);
      if (condition.atLeast !== undefined && condition.names.length === 1) {
        return `you control ${numberWord(condition.atLeast)} or more ${noun} named ${condition.names[0]}`;
      }
      return `you control ${noun} named ${joinWithAnd(condition.names)}`;
    }
    // "in their graveyard" rather than "in his or her graveyard": the singular
    // they is what current Oracle wording uses, and "an opponent" is the
    // printed subject even at two players, where it names one person.
    case 'opponentGraveyardAtLeast':
      return `an opponent has ${numberWord(condition.atLeast)} or more cards in their graveyard`;
    case 'opponentUndamagedThisTurn':
      return "an opponent hasn't been dealt damage this turn";
    case 'isMonarch':
      return "you're the monarch";
    case 'opponentIsMonarch':
      return 'an opponent is the monarch';
    case 'sourceKicked':
      return condition.atLeast === undefined || condition.atLeast === 1
        ? 'it was kicked'
        : `it was kicked ${numberWord(condition.atLeast)} or more times`;
    case 'sourceNotKicked':
      return "this creature wasn't kicked";
    case 'sourceHasSubtype':
      return `this creature is a ${condition.subtype}`;
    case 'castHistoricSpellThisTurn':
      return "you've cast a historic spell this turn";
    case 'selfBlockedByAtLeast':
      return `${numberWord(condition.count)} or more creatures are blocking it`;
    case 'tributeNotPaid':
      return "tribute wasn't paid";
    case 'manaColorSpent':
      return `{${condition.color}} was spent to cast ${condition.subject === 'it' ? 'it' : 'this spell'}`;
    case 'controlsAnotherNontokenSubtype':
      return `you control another nontoken ${condition.subtype}`;
    case 'controllerAttackedThisTurn':
      return 'you attacked this turn';
    case 'creatureDiedThisTurn':
      return 'a creature died this turn';
    case 'controllerPermanentLeftThisTurn':
      return 'a permanent left the battlefield under your control this turn';
    case 'controllerLifeAtLeast':
      return `you have ${String(condition.atLeast)} or more life`;
    case 'controllerLifeBelow':
      return `your life total is less than ${String(condition.fewerThan)}`;
    case 'controllerLifeAtMost':
      return `you have ${String(condition.atMost)} or less life`;
    case 'opponentLifeAtMost':
      return `an opponent has ${String(condition.atMost)} or less life`;
    case 'controllerLibraryAtLeast':
      return `you have ${String(condition.atLeast)} or more cards in your library`;
    case 'controllerTopLibraryHasColor':
      return `the top card of your library is ${COLOR_WORDS[condition.color]}`;
    case 'battlefieldCountBelow':
      return `there are fewer than ${numberWord(condition.fewerThan)} ${battlefieldThresholdNoun(condition.filter)} on the battlefield`;
    case 'controlsNoneOfSubtypes':
      return `you control no ${condition.another === true ? 'other ' : ''}${joinWithOr(condition.subtypes.map((subtype) => englishPlural(subtype)))}`;
    case 'selfNotPairedWithSoulbond':
      return "it's not paired with a creature with soulbond";
    case 'selfCounterCountBelow':
      return `this permanent has fewer than ${numberWord(condition.fewerThan)} ${counterName(condition.counter)} counters on it`;
    case 'selfCounterCountAtLeast':
      return `this permanent has ${numberWord(condition.atLeast)} or more ${counterName(condition.counter)} counters on it`;
    case 'landEnteredThisTurn':
      return 'you had a land enter the battlefield under your control this turn';
    case 'controlledCreatureEnteredLastTurn':
      return 'you had another creature enter the battlefield under your control last turn';
    case 'duringYourTurn':
      return "it's your turn";
    case 'duringOtherPlayersTurns':
      return "it's not your turn";
    case 'castFromGraveyard':
      return 'this spell was cast from a graveyard';
    case 'controllerLifeAtLeastStartingPlus':
      return `you have at least ${String(condition.delta)} life more than your starting life total`;
    case 'selfAttacking':
      return 'this creature is attacking';
    case 'enchantedCreaturePowerAtLeast':
      return `enchanted creature's power is ${String(condition.atLeast)} or greater`;
    case 'enchantedCreatureUntapped':
      return 'enchanted creature is untapped';
    case 'selfUntapped':
      return `this ${condition.sourceNoun} is untapped`;
    case 'selfDidntAttackThisTurn':
      return "this creature didn't attack this turn";
    case 'selfNotEquipped':
      return "it's equipped";
    case 'defendingPlayerIsPoisoned':
      return 'defending player is poisoned';
    case 'lostLifeLastTurn':
      return condition.whose === 'you' ? 'you lost life last turn' : 'an opponent lost life last turn';
    case 'controllerCastSpellThisTurn':
      return "you've cast another spell this turn";
    case 'opponentOwnsCardInExile':
      return 'an opponent owns a card in exile';
    case 'controllerLifeBelowStarting':
      return 'your life total is less than your starting life total';
    case 'controlsAllGreatestPowerCreatures':
      return 'you control each creature on the battlefield with the greatest power';
    case 'didntActivateLoyaltyAbilityThisTurn':
      return "you didn't activate a loyalty ability of a planeswalker this turn";
    case 'defendingPlayerControlsNoneOfSubtypes':
      return `defending player controls no ${joinWithOr(condition.subtypes.map((subtype) => englishPlural(subtype)))}`;
    case 'controlsCreatureWithGreatestPower':
      return 'you control the creature with the greatest power or tied for the greatest power';
    case 'sourcePowerAtLeast':
      return `this creature's power is ${String(condition.atLeast)} or greater`;
    case 'enchantedPermanentTapped':
      return 'enchanted permanent is tapped';
    case 'opponentHadAnotherLandEnterThisTurn':
      return 'that player had another land enter the battlefield under their control this turn';
    case 'defendingPlayerControlsArtifact':
      return 'defending player controls an artifact';
    case 'notYourTurn':
      return "it's not your turn";
    case 'moreLifeThanOpponent':
      return 'you have more life than an opponent';
    case 'controllerLifeEquals':
      return `you have exactly ${String(condition.amount)} life`;
    case 'secondCreatureSpellThisTurn':
      return "it's the second creature spell you cast this turn";
    case 'controlsMoreCreaturesThanSpellController':
      return "you control more creatures than that spell's controller";
    case 'topLibraryCardType':
      return `the top card of your library is ${withArticle(condition.cardType)} card`;
    case 'controllerLifeGainedThisTurnAtLeast':
      return `you gained ${String(condition.atLeast)} or more life this turn`;
    case 'controllerLifeAtLeastStartingLife':
      return 'your life total is greater than or equal to your starting life total';
    case 'selfHasKeywordAbility':
      return `this creature has ${condition.keywordAbility}`;
    case 'controlsCreatureNamed':
      return `you control a creature named ${condition.name}`;
    case 'controlsNoCreatureNamed':
      return `you control no creature named ${condition.name}`;
    case 'enchantedEquipmentAttachedToCreature':
      return 'enchanted Equipment is attached to a creature';
    case 'controllerDidntLoseLifeThisTurn':
      return "you didn't lose life this turn";
    case 'controllerDrewCardsThisTurnAtLeast':
      return `you drew ${numberWord(condition.atLeast)} or more cards this turn`;
    case 'opponentLostLifeThisTurnAtLeast':
      return `an opponent lost ${String(condition.atLeast)} or more life this turn`;
    case 'spellMastery':
      return 'there are two or more instant and/or sorcery cards in your graveyard';
    case 'opponentControlsMoreLands':
      return 'an opponent controls more lands than you';
    case 'controlsAnotherNamedPermanent':
      return `you control another ${condition.cardType ?? 'permanent'} named ${condition.name}`;
    case 'selfEnteredThisTurn':
      return `${cardName !== undefined && cardName.includes(',') ? cardName.split(',')[0]! : 'this creature'} entered this turn`;
    case 'selfDealtDamageAtLeastThisTurn':
      return `${cardName !== undefined && cardName.includes(',') ? cardName.split(',')[0]! : 'this creature'} has dealt ${String(condition.atLeast)} or more damage this turn`;
    case 'lastTurnSpellsAtLeastByOnePlayer':
      return `a player cast ${numberWord(condition.atLeast)} or more spells last turn`;
    case 'sourceAndOthersAttackedThisCombat':
      return `${cardName !== undefined && cardName.includes(',') ? cardName.split(',')[0]! : 'this creature'} and at least ${numberWord(condition.atLeastOthers)} other creatures attacked this combat`;
    case 'castFromHand':
      return 'you cast it from your hand';
    case 'controlsAnotherSubtype':
      return `you control another ${condition.nontoken === true ? 'nontoken ' : ''}${condition.subtype}`;
    case 'controlsAnotherSubtypeOrSubtype':
      return `you control another ${condition.anotherSubtype} or ${withArticle(condition.orSubtype)}`;
    case 'controllerGraveyardAtLeast':
      return `you have ${numberWord(condition.atLeast)} or more cards in your graveyard`;
    case 'controlsPlaneswalkerSubtype':
      return `you control ${withArticle(condition.subtype)} planeswalker`;
    case 'yourTurnBeforeAttackers':
      return 'it is your turn, before attackers are declared';
    case 'eachPlayerHasNoCardsInHand':
      return 'each player has no cards in hand';
    case 'controlledCreaturesTotalPowerAtLeast':
      return `creatures you control have total power ${String(condition.threshold)} or greater`;
    case 'anyLibraryAtMost':
      return `a library has ${numberWord(condition.threshold)} or fewer cards in it`;
    case 'opponentDealtDamageThisTurnAtLeast':
      return `an opponent was dealt ${String(condition.threshold)} or more damage this turn`;
    case 'attackedWithCreaturesThisTurnAtLeast':
      return `you attacked with ${numberWord(condition.threshold)} or more creatures this turn`;
    case 'sourceExiledCardsAtLeast':
      return `${numberWord(condition.threshold)} or more cards have been exiled with this permanent`;
    case 'wonLastClash':
      return 'you won the clash';
    default:
      return assertNever(condition, 'conditionPhrase');
  }
}

function conditionPhrase(condition: Condition, cardName?: string): string {
  if (condition.kind === 'duringYourTurn') return 'During your turn,';
  return `As long as ${conditionClause(condition, cardName)},`;
}

function battlefieldThresholdNoun(
  filter: Extract<Condition, { kind: 'battlefieldCountBelow' }>['filter'],
): string {
  const noun =
    filter.allCardTypes === undefined
      ? `${filterAdjectives(filter, true)}${countMatchingPhrase(filter)}${keywordClause(filter)}`
      : permanentChoiceNoun(filter, true);
  return filter.orSelf ? `permanents that are this permanent or other ${noun}` : noun;
}

/**
 * A CR 614 replacement printed as a static ability, in the "If … would …, …
 * instead" template Magic reserves for one.
 *
 * Its own sentence for `definePtSentence`'s reason and one further one. The
 * grammatical reason is the same: `modificationClause` hoists one subject out
 * front and predicates a shared verb of it, and neither of these sentences has
 * a subject the static's scope supplies — the subject of Furnace of Rath's is
 * "a source", which is not the enchantment and not a permanent the scope could
 * name. The further reason is that a replacement effect names the event twice,
 * once in the condition and once in the result, and a two-slot verb/object
 * phrase has one place to put a thing.
 *
 * The wordings are the printed ones. Furnace of Rath says "to that permanent or
 * player" because the redirect half of a damage replacement can move the
 * recipient and this one does not; Rhox Faithmender says "that much life"
 * rather than "that much", because "twice that much" alone is what a damage
 * doubler says and the two lines are not interchangeable in print.
 */
function replacementSentence(
  modification: ReplacementStaticModification,
  sourceReference: string,
  cardName?: string,
): string {
  switch (modification.kind) {
    case 'doubleDamage': {
      const filter = modification.sourceFilter;
      if (filter === undefined) {
        if (modification.sourceController === 'you') {
          return 'If a source you control would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.';
        }
        return 'If a source would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.';
      }
      const colors = joinWithOr(filter.colors.map((color) => COLOR_WORDS[color]));
      const cardTypes = joinWithOr([...filter.cardTypes]);
      return `If ${articleForWord(`${colors} ${cardTypes}`)} ${colors} ${cardTypes} spell you control would deal damage, it deals double that damage instead.`;
    }
    case 'doubleLifeGain':
      return 'If you would gain life, you gain twice that much life instead.';
    case 'doublePlusOnePlusOneCountersOnCreaturesYouControl':
      return 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on it instead.';
    case 'addCountersOnControlledPermanents': {
      const types = joinWithOr([...modification.cardTypes]);
      const extra = numberWord(modification.extra);
      return `If one or more counters would be put on ${withArticle(types)} you control, that many plus ${extra} of each of those kinds of counters are put on that permanent instead.`;
    }
    case 'addCountersOnYou': {
      const extra = numberWord(modification.extra);
      return `If you would get one or more counters, you get that many plus ${extra} of each of those kinds of counters instead.`;
    }
    case 'damageCannotReduceControllerLifeBelow':
      return `As long as you have ${String(modification.minimum)} or more life, damage that would reduce your life total to less than ${String(modification.minimum)} reduces it to ${String(modification.minimum)} instead.`;
    case 'discardedByOpponentEntersBattlefield':
      return `If a spell or ability an opponent controls causes you to discard ${sourceReference}, put it onto the battlefield instead of putting it into your graveyard.`;
    case 'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard':
      return `As long as ${sourceReference} is in your graveyard, each ${modification.subtype} creature you control enters with an additional +1/+1 counter on it.`;
    case 'otherCreaturesYouControlEnterWithCountersEqualToPower':
      return `Each other creature you control enters with a number of additional ${counterName(modification.counter)} counters on it equal to ${sourceReference}'s power and as ${withArticle(modification.subtype)} in addition to its other types.`;
    case 'preventDamageToSelfAndRemoveCounters':
      return modification.removeOne === true
        ? `If ${sourceReference} would be dealt damage, prevent that damage and remove ${articleForWord(counterName(modification.counter))} ${counterName(modification.counter)} counter from it.`
        : `If damage would be dealt to ${sourceReference}, prevent that damage and remove that many ${counterName(modification.counter)} counters from it.`;
    case 'preventDamageToYouFromOpponentSources':
      return `If a source an opponent controls would deal damage to you, prevent ${String(modification.amount)} of that damage.`;
    case 'shuffleIntoLibraryInsteadOfGraveyard':
      return `If ${sourceReference} would be put into a graveyard from anywhere, reveal ${sourceReference} and shuffle it into its owner's library instead.`;
    case 'cantHaveCounters':
      return `${capitalize(sourceReference)} can't have counters put on it.`;
    case 'preventDamagePutMinusOneCounters':
      return `If damage would be dealt to ${sourceReference}, prevent that damage. Put a -1/-1 counter on ${sourceReference} for each 1 damage prevented this way.`;
    case 'selfDamageCantBePrevented':
      return `Damage that would be dealt by ${sourceReference} can't be prevented.`;
    case 'doubleDamageToOpponentsAndPreventHalfToYou':
      return 'If a source would deal damage to an opponent or a permanent an opponent controls, that source deals double that damage to that player or permanent instead.\nIf a source would deal damage to you or a permanent you control, prevent half that damage, rounded up.';
    case 'preventCombatDamageToSelfAndExileTopLibrary':
      return `If combat damage would be dealt to ${sourceReference}, prevent that damage and exile that many cards from the top of your library.`;
    case 'exileInsteadOfDying':
      if (modification.fromAnywhere === true) {
        return `If ${sourceReference} would be put into a graveyard from anywhere, exile it instead.`;
      }
      if (modification.withCounters !== undefined) {
        const name = counterName(modification.withCounters.counter);
        const countWord = numberWord(modification.withCounters.count);
        const plural = modification.withCounters.count === 1 ? 'counter' : 'counters';
        return `If ${sourceReference} would die, instead exile it with ${countWord} ${name} ${plural} on it.`;
      }
      return `If ${sourceReference} would die, exile it instead.`;
    case 'preventDamageToYouAndCreaturesYouControl':
      return `If a source would deal damage to you or a creature you control, prevent ${String(modification.amount)} of that damage.`;
    case 'opponentsCreaturesEnterTapped':
      return 'Creatures your opponents control enter tapped.';
    case 'addDamageFromControlledSources': {
      if (modification.amount !== undefined) {
        const colorWord = modification.color === undefined ? '' : `${COLOR_WORDS[modification.color]} `;
        const other = modification.excludeSelf === true ? 'another ' : 'a ';
        return `If ${other}${colorWord}source you control would deal damage to a permanent or player, it deals that much damage plus ${String(modification.amount)} to that permanent or player instead.`;
      }
      const colors = joinWithOr((modification.colors ?? []).map((color) => COLOR_WORDS[color]));
      const parts: string[] = [];
      if (modification.instantOrSorcerySpells === true) {
        parts.push(`${articleForWord(colors)} ${colors} instant or sorcery spell you control`);
      }
      if (modification.planeswalkers === true) {
        parts.push(`${articleForWord(colors)} ${colors} planeswalker you control`);
      }
      return `If ${joinWithOr(parts)} would deal damage to a permanent or player, it deals that much damage plus ${String(modification.bonus ?? 0)} to that permanent or player instead.`;
    }
    case 'ifSelfWouldDiePutOnBottomOfLibrary':
      return `If ${sourceReference} would die, put it on the bottom of its owner's library instead.`;
    case 'becomesBasicLandType':
      return `${capitalize(sourceReference)} is ${articleForWord(modification.landType)} ${modification.landType}.`;
    case 'grantSacrificeSourceDamageAbility':
      return `${capitalize(sourceReference)} has "{T}, Sacrifice ${sourceReference}: ${sourceReference} deals ${String(modification.amount)} damage to any target."`;
    case 'creaturesYouControlEnterAsCopyOfSelf':
      return `Creatures you control enter as a copy of ${sourceReference}.`;
    case 'subtypeCombatDamageToPlayerMillsInstead':
      return `If ${withArticle(modification.subtype)} you control would deal combat damage to a player, instead that player mills that many cards.`;
    case 'preventDamageToYouFromCreatures':
      return `If a creature would deal damage to you, prevent ${String(modification.amount)} of that damage.`;
    case 'addLifeGain':
      return `If you would gain life, you gain that much life plus ${String(modification.amount)} instead.`;
    case 'creaturesDamagedBySelfExileIfDie':
      return `If a creature dealt damage by ${sourceReference} this turn would die, exile it instead.`;
    case 'preventNoncombatDamageToOtherControlledCreatures':
      return 'Prevent all noncombat damage that would be dealt to other creatures you control.';
    case 'preventDamageFromBlockedCreatures':
      return `Prevent all damage that would be dealt to ${sourceReference} by creatures it's blocking.`;
    case 'redirectAllDamageFromControllerToSelf':
      return `All damage that would be dealt to you is dealt to ${sourceReference} instead.`;
    case 'exileNoncastNontokenCreatures':
      return "If a nontoken creature would enter and it wasn't cast, exile it instead.";
    case 'preventAllDamageToSelfDuringYourTurn':
      return `Prevent all damage that would be dealt to ${sourceReference} during your turn.`;
    case 'halveAllDamageRoundedDown':
      return 'If a source would deal damage to a permanent or player, it deals half that damage, rounded down, to that permanent or player instead.';
    case 'preventDamageToControlledCreaturesFromControlledSources':
      return 'Prevent all damage that would be dealt to creatures you control by sources you control.';
    case 'preventDamageFromSelfToRedCreatures':
      return `Prevent all damage that ${sourceReference} would deal to red creatures.`;
    case 'damageToSelfBecomesPlusOneCounters':
      return `If damage would be dealt to ${sourceReference}, put that many +1/+1 counters on it instead.`;
    case 'selfCombatDamageToPlayerCountersAndMill': {
      const shortName =
        cardName !== undefined && cardName.includes(',')
          ? cardName.split(',')[0]!
          : (cardName ?? sourceReference);
      return `If ${shortName} would deal combat damage to a player, instead put that many +1/+1 counters on ${shortName} and that player mills that many cards.`;
    }
    default:
      return assertNever(modification, 'replacementSentence');
  }
}

/**
 * CR 508/509's combat modifications, each its own full sentence rather
 * than through `modificationClause`'s shared-verb template.
 *
 * `cantAttack`/`cantBlock`/`cantBeBlocked`/`blockOnlyCreaturesWithKeyword`/
 * `cantBeBlockedBySubtype` read a modal verb ("can't", "can … only"), and
 * English modals do not conjugate for number, so the same wording is correct
 * whether `subject` is `self` or a whole team — unlike `modificationPhrase`'s
 * `gets`/`get` and `has`/`have`, there is no `subject.singular` branch to take
 * here.
 * `attacksEachCombatIfAble` is the one exception: "attacks" is an ordinary
 * present-tense verb, not a modal, so it does conjugate and does read
 * `subject.singular`.
 *
 * `mustBeBlockedIfAble` is not phrased as "{subject} must be blocked if
 * able" — Magic's own printed template for this restriction (Lure: "All
 * creatures able to block enchanted creature do so.") names the *blocker* as
 * its grammatical subject rather than the creature carrying the ability, so
 * `subject.phrase` appears as the object of "block" instead of out front.
 * That is also why this one modification cannot join
 * `modificationClause`'s shared-subject template even in principle: the
 * template hoists one subject and predicates a verb of it, and this
 * sentence's subject is "all creatures", not the static's own scope.
 */
function combatModificationSentence(
  subject: StaticSubject,
  modification: CombatModification,
  self: boolean,
): string {
  switch (modification.kind) {
    case 'cantAttack':
      return `${capitalize(subject.phrase)} can't attack.`;
    case 'cantBlock':
      return `${capitalize(subject.phrase)} can't block.`;
    case 'cantBeBlocked':
      return `${capitalize(subject.phrase)} can't be blocked.`;
    case 'attacksEachCombatIfAble':
      return `${capitalize(subject.phrase)} ${subject.singular ? 'attacks' : 'attack'} each combat if able.`;
    case 'mustBeBlockedIfAble':
      return modification.printedSentence === 'mustBeBlocked'
        ? `${capitalize(subject.phrase)} must be blocked if able.`
        : `All creatures able to block ${subject.phrase} do so.`;
    case 'canBlockAnyNumber':
      return `${capitalize(subject.phrase)} can block any number of creatures.`;
    case 'assignCombatDamageAsThoughUnblocked':
      return `You may have ${subject.phrase} assign its combat damage as though it weren't blocked.`;
    case 'canBlockAdditionalCreature': {
      const amount =
        modification.count === undefined
          ? 'an additional creature'
          : `an additional ${numberWord(modification.count)} creatures`;
      const suffix =
        modification.perEquipment === true ? ' for each Equipment attached to this creature' : '';
      return self
        ? `${capitalize(subject.phrase)} can block ${amount} each combat${suffix}.`
        : `Each ${subject.phrase.replace(/^creatures /u, 'creature ')} can block ${amount} each combat${suffix}.`;
    }
    case 'canAttackAsThoughNoDefender':
      return `${capitalize(subject.phrase)} can attack as though it didn't have defender.`;
    case 'blockOnlyCreaturesWithKeyword':
      return `${capitalize(subject.phrase)} can block only creatures with ${
        KEYWORD_PRINT_NAMES[modification.keyword]
      }.`;
    case 'cantBeBlockedBySubtype':
      // The subtype is *pluralized*, which is Magic's own template: Juggernaut
      // prints "can't be blocked by Walls", never "by Wall" and never "by Wall
      // creatures". `englishPlural` is the function that already does this to a
      // subtype the card chose rather than one this package wrote — the same
      // table a `sacrificeOther` cost reads, so `Wall` and `Wolf` are one
      // decision rather than two. It is the whole rule: no article, no
      // "creatures", no singular branch, because the modal verb does not
      // conjugate for number any more than the four arms above it do.
      return `${capitalize(subject.phrase)} can't be blocked by ${englishPlural(modification.subtype)}.`;
    case 'cantBeBlockedExceptByMinBlockers':
      return `${capitalize(subject.phrase)} can't be blocked except by ${numberWord(modification.minBlockers)} or more creatures.`;
    case 'cantAttackUnlessDefendingControls':
      return `${capitalize(subject.phrase)} can't attack unless defending player controls ${withArticle(modification.subtype)}.`;
    case 'cantAttackUnlessReturnPermanent':
      return `${capitalize(subject.phrase)} can't attack unless you return ${articleForWord(modification.cardType)} ${modification.cardType} you control to its owner's hand.${
        modification.printedReminder === true ? ' (This cost is paid as attackers are declared.)' : ''
      }`;
    case 'cantBeBlockedUnlessAllBlock':
      return `${capitalize(subject.phrase)} can't be blocked unless all creatures defending player controls block it.${
        modification.printedReminder === true
          ? " (If any creature that player controls doesn't block this creature, it can't be blocked.)"
          : ''
      }`;
    case 'cantBeBlockedByPowerLessThanLandCount': {
      const landPlural = modification.landType === 'Plains' ? 'Plains' : `${modification.landType}s`;
      return `Creatures with power less than the number of ${landPlural} you control can't block ${subject.phrase}.`;
    }
    case 'cantAttackUnlessDefendingControlsEnchantmentOrEnchanted':
      return `${capitalize(subject.phrase)} can't attack unless defending player controls an enchantment or an enchanted permanent.`;
    case 'blocksEachCombatIfAble':
      return `${capitalize(subject.phrase)} blocks each combat if able.`;
    case 'mustBeBlockedByAllSelfOrEnchanted':
      return 'All creatures able to block this creature or enchanted creature do so.';
    case 'cantAttackDuringExtraTurns':
      return `${capitalize(subject.phrase)} can't attack during extra turns.`;
    case 'cantBeBlockedExceptBySubtype':
      return `${capitalize(subject.phrase)} can't be blocked except by ${englishPlural(modification.subtype)}.`;
    case 'cantBeBlockedByFilter':
      if (modification.asBlocker === true) {
        return `${capitalize(subject.phrase)} can't block ${permanentChoiceNoun(
          modification.blocker.allCardTypes !== undefined
            ? modification.blocker
            : { ...modification.blocker, cardTypes: ['creature'] },
          true,
        )}.`;
      }
      if (modification.printedExceptBy === true) {
        if (
          modification.blocker.excludeKeywords !== undefined &&
          modification.blocker.excludeColors === undefined
        ) {
          const allowed = modification.blocker.excludeKeywords.map((keyword) => KEYWORD_PRINT_NAMES[keyword]);
          return `${capitalize(subject.phrase)} can't be blocked except by creatures with ${joinWithOr(allowed)}.`;
        }
        const allowed = (modification.blocker.excludeColors ?? []).map((color) => COLOR_WORDS[color]);
        return `${capitalize(subject.phrase)} can't be blocked except by ${joinWithOr(allowed)} creatures.`;
      }
      if (modification.blocker.maxPower !== undefined) {
        return `${capitalize(subject.phrase)} can't be blocked by creatures with power ${modification.blocker.maxPower} or less.`;
      }
      if (modification.blocker.minPower !== undefined) {
        return `${capitalize(subject.phrase)} can't be blocked by creatures with power ${modification.blocker.minPower} or greater.`;
      }
      if (modification.blocker.maxToughness !== undefined) {
        return `${capitalize(subject.phrase)} can't be blocked by creatures with toughness ${modification.blocker.maxToughness} or less.`;
      }
      if (modification.blocker.minToughness !== undefined) {
        return `${capitalize(subject.phrase)} can't be blocked by creatures with toughness ${modification.blocker.minToughness} or greater.`;
      }
      return `${capitalize(subject.phrase)} can't be blocked by ${permanentChoiceNoun(
        modification.blocker.allCardTypes !== undefined
          ? modification.blocker
          : { ...modification.blocker, cardTypes: ['creature'] },
        true,
      )}.`;
    case 'cantBeBlockedExceptByAtLeast':
      return `${capitalize(subject.phrase)} can't be blocked except by ${numberWord(modification.count)} or more creatures.`;
    case 'cantBeBlockedByLowerPowerThanSource':
      return `Creatures with power less than this creature's power can't block ${self ? 'it' : subject.phrase}.`;
    case 'cantBeBlockedByMoreThanOne':
      return `${capitalize(subject.phrase)} can't be blocked by more than one creature.`;
    case 'cantAttackWithoutAnyOf': {
      const admissions = modification.anyOf.map((admission) => {
        switch (admission.kind) {
          case 'keyword':
            return KEYWORD_PRINT_NAMES[admission.keyword];
          case 'landwalk':
            return `${admission.landType.toLowerCase()}walk`;
          default:
            return assertNever(admission, 'combatModificationSentence admission');
        }
      });
      return `${capitalize(subject.phrase)} without ${joinWithOr(admissions)} can't attack.`;
    }
    case 'cantAttackOrBlock':
      return `${capitalize(subject.phrase)} can't attack or block.`;
    case 'cantAttackOrBlockAlone':
      return modification.only === 'attack'
        ? `${capitalize(subject.phrase)} can't attack alone.`
        : `${capitalize(subject.phrase)} can't attack or block alone.`;
    case 'cantAttackUnlessDefendingPlayerControlsLandType':
      return `${capitalize(subject.phrase)} can't attack unless defending player controls ${articleForWord(modification.landType)} ${modification.landType}.`;
    case 'cantBlockSubtype':
      return `${capitalize(subject.phrase)} can't block ${englishPlural(modification.subtype)}.`;
    case 'cantBeBlockedByKeyword':
      return `Creatures with ${KEYWORD_PRINT_NAMES[modification.keyword]} can't block ${subject.phrase}.`;
    case 'cantBeBlockedExceptByCount':
      return `${capitalize(subject.phrase)} can't be blocked except by ${numberWord(modification.count)} or more creatures.`;
    case 'doesNotUntap':
      return `${capitalize(subject.phrase)} doesn't untap during your untap step.`;
    case 'reduceActivatedAbilityCost':
      if (modification.boastOnly === true && modification.perControlledSubtype !== undefined) {
        return `Boast abilities you activate cost {${String(modification.amount)}} less to activate for each ${modification.perControlledSubtype} you control.`;
      }
      return `Activated abilities of ${subject.phrase} cost {${String(modification.amount)}} less to activate.${modification.minMana === 1 ? " This effect can't reduce the mana in that cost to less than one mana." : ''}`;
    case 'cantBlockWithPowerAtMost':
      return `${capitalize(subject.phrase)} can't block creatures with power ${String(modification.maxPower)} ${modification.atLeast === true ? 'or greater' : 'or less'}.`;
    case 'nonbasicLandwalk':
      return `${capitalize(subject.phrase)} ${subject.singular ? 'has' : 'have'} nonbasic landwalk.`;
    case 'cantBeBlockedBySubtypes':
      return `${capitalize(subject.phrase)} can't be blocked by ${joinWithOr(modification.subtypes.map((s) => pluralize(s, 2)))}.`;
    case 'doesNotUntapDuringUntapStep':
      return `${subject.phrase === 'this creature' || subject.phrase === 'this artifact' ? capitalize(subject.phrase) : 'This artifact'} doesn't untap during your untap step.`;
    default:
      return assertNever(modification, 'combatModificationSentence');
  }
}

/** CR 615's live prevention sentence, phrased from the containing static scope. */
function damagePreventionSentence(ability: StaticAbility, subject: StaticSubject): string {
  const permanent = ability.scope === 'self' ? 'this creature' : subject.phrase;
  if (ability.modification.kind === 'preventCombatDamage' && ability.modification.onlyFromBlockers === true) {
    return `Prevent all combat damage that would be dealt to ${permanent} by creatures blocking it.`;
  }
  const dealt =
    ability.modification.kind === 'preventCombatDamage' && ability.modification.onlyDealtTo === true
      ? 'dealt to'
      : 'dealt to and dealt by';
  return `Prevent all combat damage that would be ${dealt} ${permanent}.`;
}

function landwalkReminderTexts(
  subject: StaticSubject,
  modification: StaticAbility['modification'],
): readonly string[] {
  return modification.kind === 'grantKeywordAbilities'
    ? modification.grants.flatMap((grant) =>
        grant.kind === 'landwalk'
          ? [
              `(${subject.singular ? 'It' : 'They'} can't be blocked as long as defending player controls ${withArticle(grant.landType)}.)`,
            ]
          : [],
      )
    : [];
}

/**
 * CR 702.95's printed static: "As long as this creature is paired with another
 * creature, both creatures have lifelink." The source is named by
 * `printedSubjectReference` (`this creature`) or by the card's own name.
 */
function renderPairedStaticAbility(ability: StaticAbility, cardName: string): string {
  const modification = ability.modification;
  if (!isLayeredStaticModification(modification)) {
    throw new Error('a paired static carries a layered modification');
  }
  const keywordGrant = modification.kind === 'grantKeyword' || modification.kind === 'grantKeywordAbilities';
  const subject: StaticSubject = keywordGrant
    ? { phrase: 'both creatures', singular: false }
    : { phrase: 'each of those creatures', singular: true };
  const source = ability.printedSubjectReference === 'thisCreature' ? 'this creature' : cardName;
  if (
    modification.kind !== 'statBonus' &&
    modification.kind !== 'grantKeyword' &&
    modification.kind !== 'grantKeywordAbilities' &&
    modification.kind !== 'grantTriggeredAbility' &&
    modification.kind !== 'grantActivatedAbility'
  ) {
    throw new Error(
      `a paired static cannot carry ${modification.kind}; checkStaticScope should have refused it`,
    );
  }
  // A granted ability's text carries its own period inside the quotes and Oracle prints no
  // second one after them, so a grant is spelled here rather than through `modificationClause`.
  const closed =
    modification.kind === 'grantTriggeredAbility' || modification.kind === 'grantActivatedAbility'
      ? `Each of those creatures has "${renderAbility(modification.ability, 'this creature', 'creature')}"`
      : modificationClause(subject, [modification]);
  const reminder =
    ability.printedReminder === true && modification.kind === 'grantKeyword'
      ? PLURAL_TEMPORARY_KEYWORD_GLOSSES[modification.keyword]
      : undefined;
  const clause = `As long as ${source} is paired with another creature, ${closed[0]?.toLowerCase() ?? ''}${closed.slice(1)}`;
  return reminder === undefined ? clause : `${clause} (${reminder})`;
}

function renderStaticAbility(ability: StaticAbility, cardName: string): string {
  const modification = ability.modification;
  if (ability.scope === 'pairedCreatures') return renderPairedStaticAbility(ability, cardName);
  const subject = staticSubject(ability, cardName);
  const selfLead =
    ability.scope === 'self' && ability.printedSubjectReference !== undefined
      ? capitalize(subject.phrase)
      : cardName;
  if (
    modification.kind === 'grantManaAbility' &&
    ability.scope !== 'self' &&
    (ability.enabledWhile ?? null) === null
  ) {
    const mana =
      modification.produces.length === 1
        ? `{${modification.produces[0]!}}`.repeat(modification.amount ?? 1)
        : 'one mana of any color';
    const verb = ability.filter?.anyCounter === true ? 'has' : 'have';
    return `${capitalize(subject.phrase)} ${verb} "{T}: Add ${mana}."`;
  }
  if (ability.scope === 'self' && modification.kind === 'animateSelfDuringYourTurn') {
    const kws = joinWithAnd(modification.keywords.map((kw) => GRANTABLE_KEYWORD_PRINT_NAMES[kw]));
    return `During your turn, ${cardName} is a ${String(modification.power)}/${String(modification.toughness)} ${modification.subtypes.join(' ')} creature with ${kws}${modification.stillPlaneswalker === true ? " that's still a planeswalker" : ''}.`;
  }
  if (ability.scope === 'self' && modification.kind === 'preventAllDamageToSelfDuringYourTurn') {
    return `Prevent all damage that would be dealt to ${cardName} during your turn.`;
  }
  if (
    ability.scope === 'self' &&
    modification.kind === 'copyLinkedExileCreatureStatsAndTypesKeepingSubtype'
  ) {
    return `As long as a card exiled with this creature is a creature card, this creature has the power, toughness, and creature types of the last creature card exiled with it. It's still a ${modification.subtype}.`;
  }
  if (modification.kind === 'eachLandGetsPlusTwoWhileCreature') {
    return "Each land gets +2/+2 as long as it's a creature.";
  }
  if (ability.scope === 'self' && modification.kind === 'enchantedFlameKinBuff') {
    return 'As long as this creature is enchanted, it gets +2/+2, has trample, and has "{R}: This creature gets +1/+0 until end of turn."';
  }
  if (ability.scope === 'self' && modification.kind === 'hellbentGobhobblerBuff') {
    return 'Hellbent — As long as you have no cards in hand, this creature gets +1/+0 and has "{B}: Regenerate this creature." (The next time it would be destroyed this turn, instead tap it, remove it from combat, and heal all damage on it.)';
  }
  if (ability.scope === 'self' && modification.kind === 'characteristicAllColors') {
    return `${cardName} is all colors.`;
  }
  const sentence = isLayeredStaticModification(modification)
    ? modification.kind === 'statBonus' &&
      ability.scope === 'permanentsYouControl' &&
      ability.subtype !== null &&
      ability.filter?.cardTypes?.length === 1 &&
      ability.filter.cardTypes[0] === 'creature'
      ? `${capitalize(subject.phrase)} gets ${formatPtDelta(modification.power, modification.toughness)} as long as it's a creature.`
      : modification.kind === 'definePt'
        ? definePtSentence(cardName, modification)
        : modification.kind === 'becomesArtifactCreature'
          ? `${capitalize(subject.phrase)} is a ${modification.power}/${modification.toughness} ${modification.subtype} artifact creature${modification.keywords !== undefined && modification.keywords.length > 0 ? ` with ${joinWithAnd(modification.keywords.map((kw) => KEYWORD_PRINT_NAMES[kw]))}` : ''}.`
          : modification.kind === 'notACreature'
            ? `${capitalize(subject.phrase)} isn't a creature.`
            : modification.kind === 'addChosenCreatureType'
              ? modification.allZones === true
                ? "Creatures you control are the chosen type in addition to their other types. The same is true for creature spells you control and creature cards you own that aren't on the battlefield."
                : ability.scope === 'creaturesYouControl'
                  ? 'Each creature you control is the chosen type in addition to its other types.'
                  : `${capitalize(subject.phrase)} is the chosen type in addition to its other types.`
              : modification.kind === 'statBonusPerSharedCreatureType'
                ? `${capitalize(subject.phrase)} gets ${modification.power >= 0 ? '+' : ''}${String(modification.power)}/${modification.toughness >= 0 ? '+' : ''}${String(modification.toughness)} for each other creature on the battlefield that shares at least one creature type with it.`
                : modification.kind === 'gainActivatedAbilitiesOfOtherCreaturesWithCounter'
                  ? `${capitalize(subject.phrase)} has all activated abilities of each other creature with ${counterPhrase(modification.counter, 1)} on it.`
                  : modification.kind === 'addChosenBasicLandType'
                    ? `${capitalize(subject.phrase)} are the chosen type in addition to their other types.`
                    : modification.kind === 'grantKeywordToCombatPartners'
                      ? `Creatures blocking or blocked by this creature have ${KEYWORD_PRINT_NAMES[modification.keyword]}.`
                      : modification.kind === 'removeKeywordAbility'
                        ? `${capitalize(subject.phrase)} lose ${modification.keywordAbility}.`
                        : modification.kind === 'statBonusFromLinkedExile'
                          ? `${capitalize(subject.phrase)} gets +X/+Y, where X is the exiled creature card's power and Y is its toughness.`
                          : modification.kind === 'statBonusOfChosenColor'
                            ? `${capitalize(subject.phrase)} of the chosen color get ${formatPtDelta(modification.power, modification.toughness)}.`
                            : modification.kind === 'eachLegendaryCreatureGetsBonusPerOther'
                              ? `Each legendary creature you control gets ${formatPtDelta(modification.power, modification.toughness)} for each other legendary creature you control.`
                              : modification.kind === 'addSubtype'
                                ? `${capitalize(staticSubject(ability, cardName).phrase)} are ${englishPlural(modification.subtype)} in addition to their other types.`
                                : modification.kind === 'grantAnyColorManaAbility'
                                  ? 'Lands you control have "{T}: Add one mana of any color."'
                                  : modificationClause(subject, [modification])
    : isCombatStaticModification(modification)
      ? combatModificationSentence(
          ability.scope === 'self' &&
            (modification.kind === 'cantBlock' || modification.kind === 'mustBeBlockedIfAble')
            ? { phrase: 'this creature', singular: true }
            : subject,
          modification,
          ability.scope === 'self',
        )
      : modification.kind === 'preventCombatDamage'
        ? damagePreventionSentence(ability, subject)
        : modification.kind === 'cantTransform'
          ? `${capitalize(subject.phrase)} can't transform.`
          : replacementSentence(
              modification,
              ability.printedSourceReference === 'thisCard'
                ? 'this card'
                : ability.scope === 'self'
                  ? subject.phrase
                  : cardName,
              cardName,
            );
  const keywordReminder =
    ability.printedReminder === undefined
      ? undefined
      : ability.printedReminder === 'aCreature' &&
          modification.kind === 'grantKeyword' &&
          modification.keyword === 'menace'
        ? "A creature with menace can't be blocked except by two or more creatures."
        : ability.printedReminder !== true
          ? undefined
          : modification.kind === 'grantTriggeredAbility' && isExaltedAbility(modification.ability)
            ? 'If a creature has multiple instances of exalted, each triggers separately.'
            : !subject.singular && modification.kind === 'grantKeyword'
              ? PLURAL_STATIC_KEYWORD_GLOSSES[modification.keyword]
              : subject.singular && modification.kind === 'grantKeyword' && modification.keyword === 'menace'
                ? "It can't be blocked except by two or more creatures."
                : subject.singular &&
                    modification.kind === 'grantKeyword' &&
                    modification.keyword === 'intimidate'
                  ? "It can't be blocked except by artifact creatures and/or creatures that share a color with it."
                  : subject.singular &&
                      modification.kind === 'grantKeyword' &&
                      modification.keyword === 'doubleStrike'
                    ? 'It deals both first-strike and regular combat damage.'
                    : undefined;
  const landwalkReminders = landwalkReminderTexts(subject, modification);
  const withLandwalkReminders = (rendered: string): string =>
    landwalkReminders.length === 0 ? rendered : `${rendered} ${landwalkReminders.join(' ')}`;
  if (ability.activeDuring === 'turnsOtherThanYours') {
    const lowered = `${sentence[0]?.toLowerCase() ?? ''}${sentence.slice(1)}`;
    return withLandwalkReminders(`During turns other than yours, ${lowered}`);
  }
  const condition = ability.enabledWhile ?? null;
  if (condition === null)
    return keywordReminder === undefined
      ? withLandwalkReminders(sentence)
      : `${sentence} (${keywordReminder})`;
  if (condition.kind === 'hasMaxSpeed') {
    const base =
      keywordReminder === undefined ? withLandwalkReminders(sentence) : `${sentence} (${keywordReminder})`;
    return `Max speed \u2014 ${base}`;
  }
  if (
    ability.scope === 'self' &&
    ability.subtype === null &&
    ability.filter === undefined &&
    modification.kind === 'grantKeyword' &&
    condition.kind === 'selfNotAttackingOrBlocking'
  ) {
    return withLandwalkReminders(
      `${selfLead} has ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword]} unless it's attacking or blocking.`,
    );
  }
  if (
    ability.scope === 'self' &&
    ability.subtype === null &&
    ability.filter === undefined &&
    modification.kind === 'cantAttackOrBlock' &&
    condition.kind === 'selfNotEquipped'
  ) {
    return withLandwalkReminders(`${selfLead} can't attack or block unless it's equipped.`);
  }
  if (
    ability.scope === 'self' &&
    ability.subtype === null &&
    ability.filter === undefined &&
    modification.kind === 'cantAttackOrBlock' &&
    condition.kind === 'countComparison' &&
    condition.comparison === 'LT' &&
    condition.threshold > 0 &&
    condition.count.zone === 'battlefield' &&
    condition.count.whose === 'you' &&
    !condition.count.excludeSource &&
    condition.count.filter.cardTypes?.length === 1 &&
    condition.count.filter.cardTypes[0] === 'land' &&
    Object.keys(condition.count.filter).length === 1
  ) {
    const permission = countComparisonClause({ ...condition, comparison: 'GE' });
    return withLandwalkReminders(`${selfLead} can't attack or block unless ${permission}.`);
  }
  // Bloodcrazed Goblin's source-proven grammar states the permission as an
  // exception to the restriction. The data still records the condition under
  // which `cantAttack` is active; this structural pairing is only how Magic
  // prints that predicate, not a card-name exception.
  if (
    condition.kind === 'opponentNotPoisoned' &&
    modification.kind === 'cantAttack' &&
    ability.scope === 'self'
  ) {
    return withLandwalkReminders(`${selfLead} can't attack unless defending player is poisoned.`);
  }
  if (
    condition.kind === 'opponentUndamagedThisTurn' &&
    modification.kind === 'cantAttack' &&
    ability.scope === 'self'
  ) {
    return withLandwalkReminders(
      `${selfLead} can't attack unless an opponent has been dealt damage this turn.`,
    );
  }
  if (
    condition.kind === 'battlefieldCountBelow' &&
    modification.kind === 'cantAttack' &&
    ability.scope === 'self'
  ) {
    return withLandwalkReminders(
      `${selfLead} can't attack unless there are ${numberWord(condition.fewerThan)} or more ${battlefieldThresholdNoun(condition.filter)} on the battlefield.`,
    );
  }
  if (
    condition.kind === 'controlsNoneOfSubtypes' &&
    (modification.kind === 'cantAttack' ||
      (modification.kind === 'cantBlock' && condition.another === true)) &&
    ability.scope === 'self'
  ) {
    const alternatives = condition.subtypes.map((subtype) =>
      condition.another === true ? `another ${subtype}` : withArticle(subtype),
    );
    const verb = modification.kind === 'cantAttack' ? 'attack' : 'block';
    return withLandwalkReminders(`${selfLead} can't ${verb} unless you control ${joinWithOr(alternatives)}.`);
  }
  if (
    condition.kind === 'selfNotPairedWithSoulbond' &&
    modification.kind === 'cantAttackOrBlock' &&
    ability.scope === 'self'
  ) {
    return withLandwalkReminders(
      `${selfLead} can't attack or block unless it's paired with a creature with soulbond.`,
    );
  }
  if (
    condition.kind === 'selfCounterCountBelow' &&
    modification.kind === 'cantAttackOrBlock' &&
    ability.scope === 'self'
  ) {
    return withLandwalkReminders(
      `${selfLead} can't attack or block unless it has ${numberWord(condition.fewerThan)} or more ${counterName(condition.counter)} counters on it.`,
    );
  }
  if (
    condition.kind === 'selfCounterCountAtLeast' &&
    modification.kind === 'grantKeyword' &&
    ability.scope === 'self'
  ) {
    if (condition.atLeast === 1) {
      return withLandwalkReminders(
        `This creature has ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword]} as long as it has ${withArticle(counterName(condition.counter))} counter on it.`,
      );
    }
    return withLandwalkReminders(
      `${selfLead} has ${GRANTABLE_KEYWORD_PRINT_NAMES[modification.keyword]} as long as it has ${numberWord(condition.atLeast)} or more ${counterName(condition.counter)} counters on it.`,
    );
  }
  if (
    (condition.kind === 'controlsCreatureWithCounters' || condition.kind === 'opponentGraveyardAtLeast') &&
    modification.kind === 'statBonus' &&
    ability.scope === 'self'
  ) {
    return withLandwalkReminders(`${sentence.slice(0, -1)} as long as ${conditionClause(condition)}.`);
  }
  if (
    condition.kind === 'opponentLifeAtMost' &&
    (modification.kind === 'statBonus' || modification.kind === 'grantKeyword') &&
    ability.scope === 'self'
  ) {
    const rendered = `${sentence.slice(0, -1)} as long as ${conditionClause(condition)}.`;
    return keywordReminder === undefined
      ? withLandwalkReminders(rendered)
      : `${rendered} (${keywordReminder})`;
  }
  // Self-scoped keyword conditions put their short board predicate after the
  // grant in current Oracle: Armory Guard reads "has vigilance as long as",
  // while lord-style conditions still lead with "As long as" below.
  if (
    condition.kind === 'controlsSubtype' &&
    condition.atLeast === 1 &&
    (modification.kind === 'grantKeyword' || modification.kind === 'canAttackAsThoughNoDefender') &&
    ability.scope === 'self'
  ) {
    return withLandwalkReminders(`${sentence.slice(0, -1)} as long as ${conditionClause(condition)}.`);
  }
  if (
    ability.printedAbilityWord !== undefined &&
    ability.scope === 'self' &&
    ability.subtype === null &&
    ability.filter === undefined &&
    condition.kind === 'countComparison' &&
    condition.comparison === 'EQ' &&
    condition.threshold === 0 &&
    condition.count.zone === 'hand' &&
    condition.count.whose === 'you' &&
    Object.keys(condition.count.filter).length === 0
  ) {
    return withLandwalkReminders(
      `${ability.printedAbilityWord} — ${sentence.slice(0, -1)} as long as ${conditionClause(condition)}.`,
    );
  }
  // CR 701.31 / CR 702.112b: Oracle names the creature once in the condition and then says "it".
  if (
    (condition.kind === 'selfIsMonstrous' ||
      condition.kind === 'selfIsRenowned' ||
      condition.kind === 'selfIsEquipped') &&
    ability.scope === 'self' &&
    ability.printedSubjectReference === 'thisCreature' &&
    sentence.startsWith('This creature')
  ) {
    const rendered = `${conditionPhrase(condition, cardName)} it${sentence.slice('This creature'.length)}`;
    return keywordReminder === undefined ? rendered : `${rendered} (${keywordReminder})`;
  }
  if (modification.kind === 'becomesArtifactCreature' && ability.scope === 'self') {
    if (condition.kind === 'duringOtherPlayersTurns') {
      return `During turns other than yours, ${asClause(sentence, cardName)}`;
    }
    const word = ability.printedAbilityWord === undefined ? '' : `${ability.printedAbilityWord} — `;
    return `${word}${sentence.slice(0, -1)} as long as ${conditionClause(condition)}.`;
  }
  if (modification.kind === 'notACreature' && ability.scope === 'self') {
    const opener = ability.printedSubjectReference === 'cardNameBeforeComma' ? subject.phrase : cardName;
    const reminder =
      condition.kind === 'devotionLessThan' && condition.printedReminder === true
        ? ` (Each ${condition.colors.map((color) => `{${color}}`).join(' and ')} in the mana costs of permanents you control counts toward your devotion to ${condition.colors.map((color) => COLOR_WORDS[color]).join(' and ')}.)`
        : '';
    return `${conditionPhrase(condition)} ${asClause(sentence, opener)}${reminder}`;
  }
  // A subtype is a proper noun and keeps its capital wherever the sentence sits.
  // Magic prints "As long as you control three or more Monsters, Monster
  // creatures you control get +1/+1", never "monster creatures" — the same rule
  // `asClause` already keeps for the card's own name, and for the same reason:
  // the lowercase exists to undo `capitalize`, and a word that was capitalized
  // before `capitalize` ran was never the thing being undone. `staticSubject` is
  // the one place a subtype reaches the front of the sentence, so the test is
  // whether the sentence actually opens with it: "All creatures able to block
  // Monster creatures you control do so." opens with "All" and is lowercased,
  // which is right, and so does the `otherCreaturesYouControl` scope's "Other".
  const opener =
    ability.subtype !== null && sentence.startsWith(ability.subtype) ? ability.subtype : cardName;
  const abilityWordPrefix =
    ability.printedAbilityWord === undefined ? '' : `${ability.printedAbilityWord} — `;
  return withLandwalkReminders(
    `${abilityWordPrefix}${conditionPhrase(condition, cardName)} ${asClause(sentence, opener)}`,
  );
}

/** Printed English for a live static rule whose affected subject is a player. */
function renderStaticPlayerRule(
  ability: StaticPlayerRuleAbility,
  sourceKind?: CardKind,
  cardName?: string,
): string {
  switch (ability.rule) {
    case 'cantAttackWithCreaturesIfCastSpellThisTurn':
      return "Each opponent who cast a spell this turn can't attack with creatures.";
    case 'cantCastSpellsIfAttackedWithCreatureThisTurn':
      return "Each opponent who attacked with a creature this turn can't cast spells.";
    case 'hasHexproof':
      return "You have hexproof. (You can't be the target of spells or abilities your opponents control.)";
    case 'castSpellsAsThoughFlash':
      return `${
        ability.spellFilter === undefined
          ? 'You may cast spells as though they had flash.'
          : `You may cast ${spellFilterPhrase(ability.spellFilter)} as though they had flash.`
      }${
        ability.flashTimingReminder === true ? ' (You may cast them any time you could cast an instant.)' : ''
      }`;
    case 'castSpellsFromHandWithoutPayingManaCost':
      return 'You may cast spells from your hand without paying their mana costs.';
    case 'cardsToGraveyardAreExiled':
      return "If a card would be put into an opponent's graveyard from anywhere, exile it instead.";
    case 'creatureCardsToGraveyardAreExiled':
      return "If a nontoken creature an opponent owns would die or a creature card not on the battlefield would be put into an opponent's graveyard, exile that card instead.";
    case 'cardsOrTokensToGraveyardAreExiled':
      return 'If a card or token would be put into a graveyard from anywhere, exile it instead.';
    case 'instantOrSorceryCardsToGraveyardAreExiled':
      return 'If an instant or sorcery card would be put into a graveyard from anywhere, exile it instead.';
    case 'noMaximumHandSize':
      return 'You have no maximum hand size.';
    case 'playWithTopLibraryRevealed':
      return ability.players === 'eachPlayer'
        ? 'Players play with the top card of their libraries revealed.'
        : 'Play with the top card of your library revealed.';
    case 'playWithHandRevealed':
      return 'Your opponents play with their hands revealed.';
    case 'nonartifactSpellsHaveImprovise':
      return "Nonartifact spells you cast have improvise. (Your artifacts can help cast those spells. Each artifact you tap after you're done activating mana abilities pays for {1}.)";
    case 'creaturesEnterTapped':
      return 'Creatures your opponents control enter tapped.';
    case 'playLandsFromGraveyard':
      return 'You may play lands from your graveyard.';
    case 'artifactOrCreatureEtbTriggersAdditionalTime':
      return 'If an artifact or creature entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.';
    case 'spellsCostMoreOnOpponentsTurn':
      return "Each spell costs {3} more to cast except during its controller's turn.";
    case 'creaturesPowerThreeOrMoreDontUntap':
      return "Creatures with power 3 or greater don't untap during their controllers' untap steps.";
    case 'allCreaturesDontUntap':
      return "Creatures don't untap during their controllers' untap steps.";
    case 'creaturesPowerGreaterThanHandCantAttack':
      return "Creatures with power greater than the number of cards in your hand can't attack.";
    case 'untapAtMostTwoPermanentsWhileUntapped':
      return "As long as this artifact is untapped, players can't untap more than two permanents during their untap steps.";
    case 'exileToAvoidLosingSetStartingLife':
      return 'If you would lose the game, instead exile this creature and your life total becomes equal to your starting life total.';
    case 'unspentManaBecomesColorless':
      return 'If you would lose unspent mana, that mana becomes colorless instead.';
    case 'unspentGreenManaDoesntEmpty':
      return "You don't lose unspent green mana as steps and phases end.";
    case 'midnightOilMaxHandSize':
      return 'Your maximum hand size is equal to the number of hour counters on this enchantment.';
    case 'chosenTypeOtherControlledEntersPlusCounter':
      return 'Each other creature you control of the chosen type enters with an additional +1/+1 counter on it.';
    case 'preventAllDamageToAttackingCreaturesYouControl':
      return 'Prevent all damage that would be dealt to attacking creatures you control.';
    case 'revealFirstDrawEachTurnLandDrawsNonlandDamages': {
      const actor =
        cardName !== undefined && cardName.includes(',')
          ? cardName.split(',')[0]!
          : (cardName ?? 'this creature');
      return `Reveal the first card you draw on each of your turns. Whenever you reveal a land card this way, draw a card. Whenever you reveal a nonland card this way, ${actor} deals 3 damage to any target.`;
    }
    case 'instantSorceryCostsLessPerCreatureTarget':
      return 'Each instant and sorcery spell you cast costs {1} less to cast for each creature it targets.';
    case 'castCreatureSpellsFromTopOfLibrary':
      return ability.printedOmitReminder === true
        ? 'You may cast creature spells from the top of your library.'
        : "You may cast creature spells from the top of your library. (Do this only any time you could cast that creature spell. You still pay the spell's costs.)";
    case 'playAdditionalLand':
      return ability.players === 'eachPlayer'
        ? 'Each player may play an additional land on each of their turns.'
        : 'You may play an additional land on each of your turns.';
    case 'cantCastOrActivateArtifactCreatureEnchantmentOnOpponentsTurn':
      return "During your turn, your opponents can't cast spells or activate abilities of artifacts, creatures, or enchantments.";
    case 'cantCastSpellsDuringYourTurn':
      return "Your opponents can't cast spells during your turn.";
    case 'preventAllDamageDuringYourTurn':
      return 'During your turn, prevent all damage that would be dealt to you.';
    case 'playLandsFromTopOfLibrary':
      return 'You may play lands from the top of your library.';
    case 'playLandsAndCastSpellsFromLinkedExile': {
      const noun =
        sourceKind === 'creature'
          ? 'this creature'
          : sourceKind === 'artifact'
            ? 'this artifact'
            : sourceKind === 'enchantment'
              ? 'this enchantment'
              : 'this permanent';
      return `You may play lands and cast spells from among cards exiled with ${noun}.`;
    }
    case 'opponentsCantCastSameNameAsLinkedExile':
      return "Your opponents can't cast spells with the same name as the exiled card.";
    case 'untapCreaturesAndLandsDuringEachOtherPlayersUntapStep':
      return "Untap all creatures and lands you control during each other player's untap step.";
    case 'untapArtifactsDuringEachOtherPlayersUntapStep':
      return "Untap all artifacts you control during each other player's untap step.";
    case 'cantGetPoisonCounters':
      return "You can't get poison counters.";
    case 'creaturesYouControlCantHaveMinusOneMinusOneCounters':
      return "Creatures you control can't have -1/-1 counters put on them.";
    case 'cantLoseForZeroOrLessLife':
      return "You don't lose the game for having 0 or less life.";
    case 'damageToYouAsThoughInfectWhenLifeZeroOrLess':
      return 'As long as you have 0 or less life, all damage is dealt to you as though its source had infect. (Damage is dealt to you in the form of poison counters.)';
    case 'creaturesOpponentsControlEnterTapped':
      return 'Creatures your opponents control enter tapped.';
    case 'artifactsCreaturesAndLandsOpponentsControlEnterTapped':
      return 'Artifacts, creatures, and lands your opponents control enter tapped.';
    case 'onceEachTurnFreeCastUpToSourceTimeCounters':
      return 'Once each turn, you may pay {0} rather than pay the mana cost for a spell you cast with mana value X or less, where X is the number of time counters on this enchantment.';
    case 'onceEachTurnFreeCastFromExile':
      return 'Once each turn, you may pay {0} rather than pay the mana cost for a spell you cast from exile.';
    case 'onceEachTurnPayLifeInsteadOfManaCost':
      return 'Once during each of your turns, you may cast a spell from your hand by paying life equal to its mana value rather than paying its mana cost.';
    case 'triggeredAbilitiesTriggerAdditionalTime':
      return 'If a triggered ability of a permanent you control triggers, that ability triggers an additional time.';
    case 'playersCantActivatePlaneswalkerLoyaltyAbilities':
      return "Players can't activate planeswalkers' loyalty abilities.";
    case 'playersHaveNoMaximumHandSize':
      return 'Players have no maximum hand size.';
    case 'creaturesYouControlUntapEachOtherUntapStep':
      return ability.enabledWhile === undefined
        ? "Untap each creature you control during each other player's untap step."
        : `As long as ${conditionPhrase(ability.enabledWhile)}, untap all creatures you control during each other player's untap step.`;
    case 'nonlandPermanentsAndSpellsAreEnchantments':
      return 'Nonland permanents you control and permanent spells you control are enchantments in addition to their other types.';
    case 'noncombatDamageToOpponentPlusTwo':
      return 'If a source you control would deal noncombat damage to an opponent, it deals that much damage plus 2 instead.';
    case 'creaturesYouControlBasePtEqualCreatureCount':
      return 'Creatures you control have base power and toughness each equal to the number of creatures you control.';
    case 'creatureSpellsYouControlHaveConvoke':
      return 'Creature spells you cast have convoke.';
    case 'attackControllerOrPlaneswalkersTaxedPhyrexianWhite':
      return "Creatures can't attack you or planeswalkers you control unless their controller pays {W/P} for each of those creatures.";
    case 'cantCastSpellsWithNameAsLinkedExile':
      return "Players can't cast spells with the same name as the exiled card.";
    case 'equipmentYouControlHaveEquipZero':
      return 'Metalcraft — Equipment you control have equip {0} as long as you control three or more artifacts.';
    case 'castSpellsOnlyAsSorcery':
      return 'Each opponent can cast spells only any time they could cast a sorcery.';
    case 'cantDrawMoreThanOneCardEachTurn':
      return ability.players === 'eachPlayer'
        ? "Each player can't draw more than one card each turn."
        : "Each opponent can't draw more than one card each turn.";
    case 'cantPlayLands':
      return "You can't play lands.";
    case 'cantCastMoreThanOneSpellEachTurn':
      return "Each player can't cast more than one spell each turn.";
    case 'winInsteadOfEmptyLibraryDraw':
      return 'If you would draw a card while your library has no cards in it, you win the game instead.';
    case 'doubleCreatedTokens':
      return 'If one or more tokens would be created under your control, twice that many of those tokens are created instead.';
    case 'opponentsCantCastSpellsOfChosenColor':
      return "Your opponents can't cast spells of the chosen color.";
    case 'lookAtTopCardOfLibraryAnyTime':
      return 'You may look at the top card of your library any time.';
    case 'replaceDrawWithTutor':
      return 'If you would draw a card, you may instead search your library for a card, put that card into your hand, then shuffle.';
    case 'attackControllerOrPlaneswalkersTaxedByControlledEnchantments':
      return "Creatures can't attack you or planeswalkers you control unless their controller pays {X} for each of those creatures, where X is the number of enchantments you control.";
    case 'spellsCostMoreToCast': {
      if (ability.costIncrease === undefined) {
        throw new Error('spellsCostMoreToCast requires costIncrease');
      }
      const subject = ability.spellFilter === undefined ? 'spells' : spellFilterPhrase(ability.spellFilter);
      const caster =
        ability.players === 'eachOpponent'
          ? ' your opponents cast'
          : ability.players === 'controller'
            ? ' you cast'
            : '';
      return `${capitalize(subject)}${caster} cost {${String(ability.costIncrease)}} more to cast.`;
    }
    case 'spellsCantBeCountered': {
      const subject = ability.spellFilter === undefined ? 'spells' : spellFilterPhrase(ability.spellFilter);
      return ability.players === 'eachPlayer'
        ? `${capitalize(subject)} can't be countered.`
        : `${capitalize(subject)} you control can't be countered.`;
    }
    case 'artifactsAndCreaturesEnterTapped':
      return 'Artifacts and creatures your opponents control enter tapped.';
    case 'opponentsSpellsAndAbilitiesCantCauseSacrifice':
      return "Spells and abilities your opponents control can't cause you to sacrifice permanents.";
    case 'creatureCardsCantEnterFromGraveyardsOrLibraries':
      return "Creature cards in graveyards and libraries can't enter the battlefield.";
    case 'cantCastSpellsFromGraveyardsOrLibraries':
      return "Players can't cast spells from graveyards or libraries.";
    case 'nonHumanWerewolvesCantTransform':
      return "Non-Human Werewolves you control can't transform.";
    case 'attackControllerOrPlaneswalkersTaxedByOne':
      return "Creatures can't attack you or planeswalkers you control unless their controller pays {1} for each of those creatures.";
    case 'lookAtTopOfLibrary':
      return 'You may look at the top card of your library any time.';
    case 'castInstantOrSorcerySpellsFromTopOfLibrary':
      return 'You may cast instant and sorcery spells from the top of your library.';
    case 'planeswalkersYouControlHaveHexproof':
      return 'Planeswalkers you control have hexproof.';
    case 'controllerCantLose':
      return "You can't lose the game.";
    case 'castSpellsWithWubrgAlternativeCost':
      return 'You may pay {W}{U}{B}{R}{G} rather than pay the mana cost for spells you cast.';
    case 'activatePlaneswalkerLoyaltyAbilitiesTwiceEachTurn':
      return 'You may activate the loyalty abilities of planeswalkers you control twice each turn rather than only once.';
    case 'spellsCostMorePerOtherSpellCastThisTurn':
      return 'Each spell a player casts costs {1} more to cast for each other spell that player has cast this turn.';
    case 'multiManaLandsProduceColorless':
      return 'If a land is tapped for two or more mana, it produces {C} instead of any other type and amount.';
    case 'doubleControlledSubtypeEntryTriggers': {
      const sub = ability.triggerSubtype ?? 'creature';
      return `If ${withArticle(sub)} you control entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.`;
    }
    case 'playOneOfEachPermanentTypeFromGraveyardEachTurn':
      return 'During each of your turns, you may play a land and cast a permanent spell of each permanent type from your graveyard.';
    case 'chosenNameSpellsCantBeCast':
      return "Spells with the chosen name can't be cast.";
    case 'mayPayZeroForFilteredSpells': {
      const subject = ability.spellFilter === undefined ? 'spells' : spellFilterPhrase(ability.spellFilter);
      return `You may pay {0} rather than pay the mana cost for ${subject} you cast.`;
    }
    case 'doubleExtraDraws':
      return 'If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead.';
    case 'opponentsCantCastChosenName':
      return "Your opponents can't cast spells with the chosen name.";
    case 'attackControllerOrPlaneswalkersTaxed': {
      const base =
        ability.playersOnly === true
          ? `Creatures can't attack you unless their controller pays {${String(ability.taxMana ?? 1)}} for each creature they control that's attacking you.`
          : `Creatures can't attack you or planeswalkers you control unless their controller pays {${String(ability.taxMana ?? 1)}} for each of those creatures.`;
      return ability.enabledWhile === undefined
        ? base
        : `${conditionPhrase(ability.enabledWhile)} ${lowercaseOpening(base)}`;
    }
    case 'blockTaxed': {
      const base = `Creatures can't block unless their controller pays {${String(ability.taxMana ?? 1)}} for each of those creatures.`;
      return ability.enabledWhile === undefined
        ? base
        : `${conditionPhrase(ability.enabledWhile)} ${lowercaseOpening(base)}`;
    }
    case 'lookAtTopLibraryAndOpponentsFaceDown':
      return "You may look at the top card of your library and at face-down creatures you don't control any time.";
    case 'extraPlusOneCounterOnCreatures':
      return 'If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.';
    case 'untapPlusOneCreaturesDuringEachOtherPlayersUntapStep':
      return "Untap each creature you control with a +1/+1 counter on it during each other player's untap step.";
    case 'exileSelfAndTakeExtraTurnInsteadOfGraveyard':
      return 'If this artifact would be put into a graveyard from the battlefield, instead exile it and take an extra turn after this one.';
    case 'creaturesEnteringDontCauseTriggers':
      return "Creatures entering don't cause abilities to trigger.";
    case 'cantCastOrActivateFromGraveyards':
      return "Players can't cast spells from graveyards or activate abilities of cards in graveyards.";
    case 'assignCombatDamageEqualToToughness':
      return 'Each creature you control assigns combat damage equal to its toughness rather than its power.';
    case 'mustAttackWithAtLeastOneCreature':
      return 'Each opponent must attack you or a planeswalker you control with at least one creature each combat if able.';
    case 'opponentsSpellsTargetingSubtypeCostMore': {
      const subtype = ability.subtype ?? 'creature';
      return `Spells your opponents cast that target ${withArticle(subtype)} you control cost {${String(ability.costIncrease ?? 1)}} more to cast.`;
    }
    case 'opponentsAbilitiesTargetingSubtypeCostMore': {
      const subtype = ability.subtype ?? 'creature';
      return `Abilities your opponents activate that target ${withArticle(subtype)} you control cost {${String(ability.costIncrease ?? 1)}} more to activate.`;
    }
    case 'opponentsSpellsTargetingKeywordCostMore': {
      const kw = ability.keyword !== undefined ? KEYWORD_PRINT_NAMES[ability.keyword] : 'flying';
      return `Creatures you control with ${kw} have "Spells your opponents cast that target this creature cost {${String(ability.costIncrease ?? 1)}} more to cast."`;
    }
    case 'castOneCreatureOfSubtypeFromGraveyardEachTurn': {
      const subtype = ability.subtype ?? 'Zombie';
      return `Once during each of your turns, you may cast ${withArticle(subtype)} creature spell from your graveyard.`;
    }
    case 'creaturesYouControlPlusOnePerCommanderCast':
      return "Creatures you control get +1/+1 for each time you've cast your commander from the command zone this game.";
    case 'opponentsSearchTopFourCardsOnly':
      return 'If an opponent would search a library, that player searches the top four cards of that library instead.';
    case 'preventAllDamageFromChosenNameToYouAndYourPermanents':
      return 'Prevent all damage that would be dealt to you and permanents you control by sources with the chosen name.';
    case 'castCyclingSpellsFromGraveyard':
      return 'You may cast spells that have a cycling ability from your graveyard.';
    case 'exileNonCycledCyclingCardsGoingToGraveyard':
      return "If a card that has a cycling ability would be put into your graveyard from anywhere and it wasn't cycled, exile it instead.";
    case 'otherCreaturesYouControlEnterWithCountersEqualToSourceCounters':
      return 'Each other creature you control enters with an additional X +1/+1 counters on it, where X is the number of +1/+1 counters on this creature.';
    case 'opponentArtifactsEnterTapped':
      return 'Artifacts your opponents control enter tapped.';
    case 'preventOneDamageFromOpponentSourcesToYou':
      return 'If a source an opponent controls would deal damage to you, prevent 1 of that damage.';
    case 'preventOneDamageToControlledPlaneswalkers':
      return 'If a source would deal damage to a planeswalker you control, prevent 1 of that damage.';
    case 'graveyardCreatureAbilitiesCostOneLess':
      return 'Activated abilities of creature cards in your graveyard cost {1} less to activate.';
    case 'spendManaOfAnyTypeForCreatureSpells':
      return 'You can spend mana of any type to cast creature spells.';
    case 'cyclingCostsZeroWithSevenInHand':
      return 'As long as you have seven or more cards in hand, you may pay {0} rather than pay cycling costs.';
    case 'playersCantGetCounters':
      return "Players can't get counters.";
    case 'permanentsCantHaveCountersPutOnThem':
      return "Counters can't be put on artifacts, creatures, enchantments, or lands.";
    case 'minusOneCountersOnYourCreaturesMinusOne':
      return 'If one or more -1/-1 counters would be put on a creature you control, that many -1/-1 counters minus one are put on it instead.';
    case 'noncombatDamageToOpponentCreaturesAsMinusOneCounters':
      return 'If a source you control would deal noncombat damage to a creature an opponent controls, put that many -1/-1 counters on that creature instead.';
    case 'flyingCreaturesCantAttackYou':
      return "Creatures with flying can't attack you or planeswalkers you control.";
    case 'worship':
      return 'If you control a creature, damage that would reduce your life total to less than 1 reduces it to 1 instead.';
    case 'islandsDontUntap':
      return "Islands don't untap during their controllers' untap steps.";
    case 'lifeTotalCantChange':
      return "Your life total can't change. (You can't gain or lose life. You can't pay any amount of life except 0.)";
    case 'cantSearchLibraries':
      return "Players can't search libraries. Any player may pay {2} for that player to ignore this effect until end of turn.";
    case 'instantAndSorcerySpellsHaveRebound':
      return 'Instant and sorcery spells you control have rebound. (Exile the spell as it resolves if you cast it from your hand. At the beginning of your next upkeep, you may cast that card from exile without paying its mana cost.)';
    case 'opponentsCantCauseYouToSacrifice':
      return "Spells and abilities your opponents control can't cause you to sacrifice permanents.";
    case 'opponentsCantActivateCreatureAbilities':
      return "Activated abilities of creatures your opponents control can't be activated.";
    case 'maxSpeedDrawTwoInstead':
      return 'Max speed \u2014 If you would draw a card, draw two cards instead.';
    case 'maxSpeedSpellsCostOneLess':
      return 'Max speed \u2014 Spells you cast cost {1} less to cast.';
    case 'maxSpeedSourceDamagePlusOneToOpponents':
      return 'Max speed \u2014 If a source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus 1 instead.';
    case 'noncreatureDamagePlusTwoToCreatureBattleOrOpponent':
      return 'If a noncreature source you control would deal damage to a creature, battle, or opponent, it deals that much damage plus 2 instead.';
    case 'noncreatureSpellsCostSpeedLess':
      return 'Noncreature spells you cast cost {X} less to cast, where X is your speed.';
    case 'otherCreaturesYouControlGetSpeedPower':
      return 'Other creatures you control get +X/+0, where X is your speed.';
    case 'nonHumanAssignCombatDamageAsUnblocked':
      return "For each non-Human creature you control, you may have that creature assign its combat damage as though it weren't blocked.";
    case 'noncreatureSpellsHaveConvoke':
      return "Noncreature spells you cast have convoke. (Your creatures can help cast those spells. Each creature you tap while casting a noncreature spell pays for {1} or one mana of that creature's color.)";
    case 'selfIsAlsoLandOnBattlefield':
      return "As long as this creature is on the battlefield, it's a land in addition to its other types.";
    case 'otherTransformedPermanentsTrampleWardTwo':
      return 'Other transformed permanents you control have trample and ward {2}.';
    case 'creatureTokensGetPlusOneZeroAndLifelink':
      return 'Creature tokens you control get +1/+0 and have lifelink.';
    case 'flashbackCostsYouPayTwoLess':
      return 'Flashback costs you pay cost {2} less.';
    case 'dashCostsYouPayTwoLess':
      return 'Dash costs you pay cost {2} less (as long as this creature is on the battlefield).';
    case 'flashbackCostsOpponentsPayTwoMore':
      return 'Flashback costs your opponents pay cost {2} more.';
    case 'cantAttackOrBlockUnlessMaxSpeed': {
      const shortName = (cardName ?? 'This creature').split(',')[0] ?? cardName ?? 'This creature';
      return `${shortName} can't attack or block unless you have max speed.`;
    }
    case 'maxSpeedTsaganDeathtouchAndOthersFirstStrike': {
      const shortName = (cardName ?? 'This creature').split(',')[0] ?? cardName ?? 'This creature';
      return `Max speed \u2014 ${shortName} has deathtouch and other creatures you control have first strike.`;
    }
    case 'epharaLifelinkIndestructibleIfThreeOtherEnchantments': {
      const shortName = (cardName ?? 'This creature').split(',')[0] ?? cardName ?? 'This creature';
      return `${shortName} has lifelink and indestructible as long as you control at least three other enchantments.`;
    }
    case 'lazotepConvertEnterCopyGraveyard':
      return "You may have this creature enter as a copy of any creature card in a graveyard, except it's a 4/4 black Zombie in addition to its other colors and types.";
    case 'selfCanOnlyAttackAlone':
      return 'This creature can only attack alone.';
    case 'noncreatureSpellsCostTwoLess':
      return 'Noncreature spells you cast cost {2} less to cast.';
    case 'creatureSpellsPower4OrMoreCostTwoLess':
      return 'Creature spells you cast with power 4 or greater cost {2} less to cast.';
    case 'playAnyNumberOfLands':
      return 'You may play any number of lands on each of your turns.';
    case 'preventCombatDamageToAttackingArtifactCreatures':
      return 'Prevent all combat damage that would be dealt to attacking artifact creatures you control.';
    case 'replaceCreatureTokensWithAngels':
      return 'If one or more creature tokens would be created under your control, that many 4/4 white Angel creature tokens with flying and vigilance are created instead.';
    case 'skeletonsAndOtherZombiesGetPlusOneAndDeathtouch':
      return 'Skeletons you control and other Zombies you control get +1/+1 and have deathtouch. (Any amount of damage they deal to a creature is enough to destroy it.)';
    case 'nontokenCreaturesYouControlHaveRiot':
      return 'Nontoken creatures you control have riot. (They enter with your choice of a +1/+1 counter or haste.)';
    case 'preventAllButOneDamageToOtherDinosaurs':
      return 'If a source would deal damage to another Dinosaur you control, prevent all but 1 of that damage.';
    case 'controlledCreatureDamageTriggersAdditionalTime':
      return 'If a creature you control being dealt damage causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.';
    case 'creaturesYouControlCanBoastTwice':
      return 'Creatures you control can boast twice during each of your turns rather than once.';
    case 'treasuresYouControlAddTwoMana':
      return 'Treasures you control have "{T}, Sacrifice this artifact: Add two mana of any one color."';
    case 'combatDamageByCreaturesYouControlCantBePrevented':
      return "Combat damage that would be dealt by creatures you control can't be prevented.";
    case 'oddManaValueSourcesYouControlDoubleDamage':
      return 'If a source you control with an odd mana value would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.';
    case 'youAndCreaturesYouControlHaveProtectionFromChosenCardType':
      return 'You and creatures you control have protection from the chosen card type.';
    case 'eminenceOtherDragonSpellsCostOneLess':
      return `Eminence \u2014 As long as ${cardName ?? 'this creature'} is in the command zone or on the battlefield, other Dragon spells you cast cost {1} less to cast.`;
    case 'chosenTypeCreatureSpellsCostOneLess':
      return 'Creature spells you cast of the chosen type cost {1} less to cast.';
    case 'opponentsSpellsTargetingYouOrControlledPermanentCostTwoMore':
      return 'Spells your opponents cast that target you or a permanent you control cost {2} more to cast.';
    case 'instantSorceryAndDragonSpellsCantBeCountered':
      return "Instant, sorcery, and Dragon spells you control can't be countered.";
    case 'elementalPermanentSpellsFromHandGainEvokeFour':
      return "Elemental permanent spells you cast from your hand gain evoke {4} as you cast them. (If you cast a spell for its evoke cost, it's sacrificed when it enters.)";
    case 'castChosenTypeCreatureSpellsFromTopOfLibrary':
      return 'You may cast creature spells of the chosen type from the top of your library.';
    case 'creatureTokensYouControlHaveTapAddAnyColor':
      return 'Creature tokens you control have "{T}: Add one mana of any color."';
    case 'permanentEtbTriggersAdditionalTime':
      return 'If a permanent entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.';
    case 'chosenNameSpellsYouCastCostTwoLess':
      return 'Spells with the chosen name you cast cost {2} less to cast.';
    case 'creaturesCantAttackYou':
      return "Creatures can't attack you.";
    case 'nonmanaActivatedAbilitiesCostTwoMore':
      return "Activated abilities cost {2} more to activate unless they're mana abilities.";
    case 'doubleEffectCountersOnControlledPermanents':
      return 'If an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead.';
    case 'creatureSpellsMayPayExtraManaForCounters':
      return 'As an additional cost to cast creature spells, you may pay any amount of mana. If you do, that creature enters with that many additional +1/+1 counters on it.';
    case 'crownOfConvergenceTopCreatureBuff':
      return 'As long as the top card of your library is a creature card, creatures you control that share a color with that card get +1/+1.';
    case 'opponentsCantCastSameNameAsCardExiledWithSource': {
      const shortName =
        cardName !== undefined && cardName.includes(',')
          ? cardName.split(',')[0]!
          : (cardName ?? 'this creature');
      return `Your opponents can't cast spells with the same name as a card exiled with ${shortName}.`;
    }
    case 'onceEachTurnMayPayZeroForColorlessSpellFromHand':
      return 'Once each turn, you may pay {0} rather than pay the mana cost for a colorless spell you cast from your hand.';
    case 'castArtifactAndColorlessSpellsFromTopOfLibrary':
      return 'You may cast artifact spells and colorless spells from the top of your library.';
    case 'castColorlessSpellsAsThoughFlash':
      return 'You may cast colorless spells as though they had flash.';
    case 'colorlessSpellsYouCastCostTwoLess':
      return 'Colorless spells you cast cost {2} less to cast.';
    case 'commanderCreaturesYouControlGetPlusTwoAndHaste':
      return 'Commander creatures you control get +2/+2 and have haste.';
    case 'lookAtAndPlayCardsExiledWithSource': {
      const noun =
        sourceKind === 'creature'
          ? 'this creature'
          : sourceKind === 'artifact'
            ? 'this artifact'
            : sourceKind === 'enchantment'
              ? 'this enchantment'
              : 'this permanent';
      return `You may look at cards exiled with ${noun}, and you may play lands and cast spells from among those cards.`;
    }
    case 'controlledCreaturesWithDivinityCounterHaveIndestructible':
      return 'Each creature you control with a divinity counter on it has indestructible.';
    case 'activateSelfLoyaltyAsInstantTurnEntered':
      return `As long as ${cardName} entered this turn, you may activate her loyalty abilities any time you could cast an instant.`;
    case 'kaitoAnimatedNinjaHexproofDuringYourTurn': {
      const name = cardName ?? 'Kaito';
      const short = name.includes(',') ? name.slice(0, name.indexOf(',')) : name;
      return `During your turn, as long as ${short} has one or more loyalty counters on him, he's a 3/4 Ninja creature and has hexproof.`;
    }
    case 'opponentsCantCauseDiscardOrSacrifice':
      return "Spells and abilities your opponents control can't cause you to discard cards or sacrifice permanents.";
    case 'serraParagonGraveyardPlay':
      return 'Once during each of your turns, you may play a land from your graveyard or cast a permanent spell with mana value 3 or less from your graveyard. If you do, it gains "When this permanent is put into a graveyard from the battlefield, exile it and you gain 2 life."';
    case 'spellsNotFromHandCostOneLess':
      return 'Spells you cast from anywhere other than your hand cost {1} less to cast.';
    case 'legendRuleDoesntApplyToControlledCreatures':
      return 'The "legend rule" doesn\'t apply to creatures you control.';
    case 'artifactActivatedAbilitiesCostOneLessMinOne':
      return "Activated abilities of artifacts you control cost {1} less to activate. This effect can't reduce the mana in that cost to less than one mana.";
    case 'oneOrFewerHandDrawPlusOne':
      return 'As long as you have one or fewer cards in hand, if you would draw one or more cards, you draw that many cards plus one instead.';
    case 'nonlandGraveyardCardsHaveEscapeThree':
      return "Each nonland card in your graveyard has escape. The escape cost is equal to the card's mana cost plus exile three other cards from your graveyard. (You may cast cards from your graveyard for their escape cost.)";
    case 'spendManaAnyColorForCreatureAbilities':
      return 'You may spend mana as though it were mana of any color to activate abilities of creatures you control.';
    case 'plusOneCounterCreaturesHaveLinkedExileActivatedAbilities':
      return `Creatures you control with +1/+1 counters on them have all activated abilities of all creature cards exiled with ${cardName}.`;
    case 'keenEyedCuratorFourExiledTypesBuff':
      return 'As long as there are four or more card types among cards exiled with this creature, it gets +4/+4 and has trample.';
    case 'nonlandPermanentsInGraveyardHaveRetraceDuringYourTurn':
      return 'During your turn, nonland permanent cards in your graveyard have retrace. (You may cast permanent cards from your graveyard by discarding a land card in addition to paying their other costs.)';
    case 'nonmanaActivatedAbilitiesYouActivateCostTwoLessMinOne':
      return "Abilities you activate that aren't mana abilities cost {2} less to activate. This effect can't reduce the mana in that cost to less than one mana.";
    case 'superiorSpiderManMindSwap':
      return `Mind Swap \u2014 You may have ${cardName} enter as a copy of any creature card in a graveyard, except his name is ${cardName} and he's a 4/4 Spider Human Hero in addition to his other types. When you do, exile that card.`;
    case 'castPermanentMvTwoOrLessFromGraveyardOncePerTurn':
      return 'Once during each of your turns, you may cast a permanent spell with mana value 2 or less from your graveyard.';
    case 'naduControlledCreaturesTargetedTrigger':
      return 'Creatures you control have "Whenever this creature becomes the target of a spell or ability, reveal the top card of your library. If it\'s a land card, put it onto the battlefield. Otherwise, put it into your hand. This ability triggers only twice each turn."';
    case 'graveyardWithMountainCreaturesHaveHaste':
      return 'As long as this card is in your graveyard and you control a Mountain, creatures you control have haste.';
    case 'warChoosersCreaturesGetPlusThreeZero':
      return 'Creatures controlled by players who chose war get +3/+0.';
    case 'peaceChoosersCreaturesGetPlusZeroThree':
      return 'Creatures controlled by players who chose peace get +0/+3.';
    case 'allCreaturesDoubleStrikeAndAttackEachCombat':
      return 'All creatures have double strike and attack each combat if able.';
    case 'playersCantCastSpellsDuringCombat':
      return "Players can't cast spells during combat.";
    case 'blackCreaturesCantBlock':
      return "Black creatures can't block.";
    case 'opponentsCantSearchLibraries':
      return "Your opponents can't search libraries.";
    case 'opponentsSkipExtraTurns':
      return 'If an opponent would begin an extra turn, that player skips that turn instead.';
    case 'landsYouControlEnterUntapped':
      return 'Lands you control enter untapped.';
    case 'duringYourTurnPlayLinkedExiledIfSacrificedNontokenThisTurn':
      return "During your turn, as long as you've sacrificed a nontoken permanent this turn, you may play cards exiled with this creature.";
    case 'creaturesYouControlGetPlusOneZeroPerAttackThisTurn':
      return 'Each creature you control gets +1/+0 for each time it has attacked this turn.';
    case 'covenCastCreatureSpellsFromTopOfLibrary':
      return 'Coven — As long as you control three or more creatures with different powers, you may cast creature spells from the top of your library.';
    case 'merfolkAndDruidGraveyardCardsHaveRetrace':
      return 'Merfolk and Druid cards in your graveyard have retrace. (You may cast cards with retrace from your graveyard by discarding a land card in addition to paying their other costs.)';
    case 'castMerfolkSpellsFromTopOfLibrary':
      return 'You may cast Merfolk spells from the top of your library.';
    case 'eachOtherWizardCreatureYouControlEntersWithPlusOneCounter':
      return 'Each other Wizard creature you control enters with an additional +1/+1 counter on it.';
    case 'selfIndestructibleIfControlTwoOtherMerfolk': {
      const shortName =
        cardName !== undefined && cardName.includes(',')
          ? cardName.split(',')[0]!
          : cardName !== undefined && cardName.includes(' ')
            ? cardName.split(' ')[0]!
            : (cardName ?? 'this creature');
      return `${shortName} has indestructible as long as you control at least two other Merfolk.`;
    }
    case 'otherMerfolkYouControlHaveWardOne':
      return 'Other Merfolk you control have ward {1}. (Whenever another Merfolk you control becomes the target of a spell or ability an opponent controls, counter it unless that player pays {1}.)';
    case 'exploreDoubled':
      return 'If a creature you control would explore, instead it explores, then it explores again.';
    case 'hearthhullStationEightTier':
      return '8+ | Flying, vigilance, haste\nWhenever you sacrifice a land, each opponent loses 2 life.';
    case 'stationThreeExtraLandDrop':
      return '3+ | You may play an additional land on each of your turns.';
    case 'explorationBroodshipStationEightTier':
      return '8+ | Flying\nOnce during each of your turns, you may cast a permanent spell from your graveyard by sacrificing a land in addition to paying its other costs.';
    default:
      return assertNever(ability.rule, 'renderStaticPlayerRule');
  }
}

function renderEmblemWith(emblem: EmblemSpec): string {
  if ('castInstantAndSorceryFromGraveyardExile' in emblem)
    return 'an emblem with "You may cast instant and sorcery spells from your graveyard. If a spell cast this way would be put into your graveyard, exile it instead."';
  if ('cantLoseWhileControlsPlaneswalkerSubtype' in emblem)
    return `an emblem with "As long as you control ${articleForWord(emblem.cantLoseWhileControlsPlaneswalkerSubtype)} ${emblem.cantLoseWhileControlsPlaneswalkerSubtype} planeswalker, you can't lose the game and your opponents can't win the game."`;
  if ('beginCombatArtifactAnimation' in emblem)
    return `an emblem with "At the beginning of combat on your turn, ${lowercaseOpening(ARTIFACT_ANIMATION_SENTENCE)}"`;
  if ('abilities' in emblem)
    return `an emblem with ${emblem.abilities.map((ability) => `"${renderEmblemStatic(ability)}"`).join(' and ')}`;
  if ('triggers' in emblem)
    return `an emblem with ${emblem.triggers
      .map((trigger, index) => {
        const rendered = renderEmblemTrigger(trigger);
        return `"${emblem.triggers.length > 1 && index < emblem.triggers.length - 1 ? rendered.replace(/\.$/u, '') : rendered}"`;
      })
      .join(' and ')}`;
  if ('noMaximumHandSize' in emblem)
    return 'an emblem with "You have no maximum hand size" and "Whenever a card is put into your graveyard from anywhere, you may return it to your hand."';
  if ('grantsTapDamageAbility' in emblem) {
    const grant = emblem.grantsTapDamageAbility;
    const subtype = grant.filter.subtypes[0];
    return `an emblem with "${englishPlural(subtype)} you control have '{T}: This land deals ${String(grant.amount)} damage to any target.'"`;
  }
  const grant = emblem.grantsManaAbility;
  const subtype = grant.filter.subtypes[0];
  const color = grant.produces[0];
  return `an emblem with "${englishPlural(subtype)} you control have '{T}: Add ${`{${color}}`.repeat(grant.amount)}.'"`;
}

function renderEmblemTrigger(trigger: EmblemTriggeredAbility): string {
  return renderTriggeredAbility(
    {
      kind: 'triggered',
      condition: 'structured',
      event: trigger.event,
      ...(trigger.optional === true ? { optional: true as const } : {}),
      effects: emblemTriggerEffectsOf(trigger),
    } as TriggeredAbility,
    'this emblem',
  );
}

function renderEmblemStatic(ability: EmblemStaticAbility): string {
  const { modifications, ...subject } = ability;
  return modificationClause(
    staticSubject({ ...subject, modification: modifications[0]! }, ''),
    verbObjectModifications(modifications),
  );
}

/** A single printed clause whose fixed modifications resolve in separate layers. */
function renderStaticBundleAbility(ability: StaticBundleAbility): string {
  const subtype = ability.subtype === undefined ? '' : `${ability.subtype} `;
  const isSelf = ability.scope === 'self';
  const phrase = isSelf
    ? 'this creature'
    : ability.includeSelf === true
      ? `this creature and other ${subtype}creatures you control`
      : `other ${subtype}creatures you control`;
  const sentence = modificationClause(
    { phrase, singular: isSelf },
    verbObjectModifications(ability.modifications),
  );
  return `${conditionPhrase(ability.enabledWhile)} ${isSelf ? asClause(sentence, phrase).replace(/^this creature\b/u, 'it') : asClause(sentence, phrase)}`;
}

/** Printed English for a live rule over game results. */
function renderStaticGameRule(ability: StaticGameRuleAbility, cardName = 'this permanent'): string {
  switch (ability.rule) {
    case 'controllerCantLoseAndOpponentsCantWin':
      return "You can't lose the game and your opponents can't win the game.";
    case 'controllerCantWinAndOpponentsCantLose':
      return "You can't win the game and your opponents can't lose the game.";
    case 'playersCantGainLife':
      return ability.printedAsReplacement === true
        ? 'If a player would gain life, that player gains no life instead.'
        : "Players can't gain life.";
    case 'opponentsCantGainLife':
      return "Your opponents can't gain life.";
    case 'damageCantBePrevented':
      return "Damage can't be prevented.";
    case 'cardsInGraveyardsCantBeTargets':
      return "Cards in graveyards can't be the targets of spells or abilities.";
    case 'graveyardCreatureCardsHaveScavenge':
      return "Each creature card in your graveyard has scavenge. The scavenge cost is equal to its mana cost. (Exile a creature card from your graveyard and pay its mana cost: Put a number of +1/+1 counters equal to that card's power on target creature. Scavenge only as a sorcery.)";
    case 'aurasOnControlledPermanentsHaveUmbraArmor':
      return 'Auras attached to permanents you control have umbra armor. (If an enchanted permanent you control would be destroyed, instead remove all damage from it and destroy an Aura attached to it.)';
    case 'creaturesEnteringDontTrigger':
      return "Creatures entering don't cause abilities to trigger.";
    case 'playersCantPayLifeOrSacrificeCreaturesForCosts':
      return "Players can't pay life or sacrifice creatures to cast spells or activate abilities.";
    case 'opponentLifeGainBecomesLifeLoss':
      return 'If an opponent would gain life, that player loses that much life instead.';
    case 'opponentsHexproofCreaturesCanBeTargeted':
      return "Creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof.";
    case 'mayLookAtLinkedExiledCards':
      return 'You may look at cards exiled with this creature.';
    case 'skipExtraTurns':
      return 'If a player would begin an extra turn, that player skips that turn instead.';
    case 'assignCombatDamageByToughness':
      return 'Each creature assigns combat damage equal to its toughness rather than its power.';
    case 'noncreatureSpellsMv4OrMoreCantBeCast':
      return "Noncreature spells with mana value 4 or greater can't be cast.";
    case 'noncreatureSpellsWithXCantBeCast':
      return "Noncreature spells with {X} in their mana costs can't be cast.";
    case 'activateCreatureAbilitiesAsThoughHaste':
      return 'You may activate abilities of creatures you control as though those creatures had haste.';
    case 'greatestManaValueCreaturesHaveProtectionFromEachColor':
      return 'Each creature with the greatest mana value has protection from each color.';
    case 'counteredSpellsExiledAndPlayableFree':
      return 'If a spell or ability you control would counter a spell, instead exile that spell and you may play that card without paying its mana cost.';
    case 'preventDamageToOtherControlledCreaturesPutCounters':
      return 'If damage would be dealt to another creature you control, prevent that damage. Put a +1/+1 counter on that creature for each 1 damage prevented this way.';
    case 'preventSpellDamageToOpponentCreateElementalTokens':
      return 'If a spell you control would deal damage to an opponent, prevent that damage. Create a 3/1 red Elemental Shaman creature token with haste for each 1 damage prevented this way.';
    case 'preventNoncombatDamageToYouAndGainLife':
      return 'If noncombat damage would be dealt to you, prevent that damage. You gain life equal to the damage prevented this way.';
    case 'skipYourDrawStep':
      return 'Skip your draw step.';
    case 'controllerMaxOneSpellPerTurn':
      return "You can't cast more than one spell each turn.";
    case 'playCardsExiledWithSource':
      return 'You may look at the cards exiled with this enchantment, and you may play lands and cast spells from among those cards.';
    case 'oddEvenParityHaste':
      return 'Each creature with mana value of the chosen quality has haste.';
    case 'oddEvenParityEnterTapped':
      return 'Each creature without mana value of the chosen quality enters tapped.';
    case 'graveyardCreatureKeywordsOnSelf':
      return 'As long as a creature card with flying is in a graveyard, this creature has flying. The same is true for fear, first strike, double strike, deathtouch, haste, landwalk, lifelink, protection, reach, trample, shroud, and vigilance.';
    case 'preventCombatDamageToAttackingCreaturesYouControl':
      return 'Prevent all combat damage that would be dealt to attacking creatures you control.';
    case 'creaturesAssignCombatDamageByToughness':
      return 'Each creature assigns combat damage equal to its toughness rather than its power.';
    case 'playersCantDrawCards':
      return "Players can't draw cards.";
    case 'creaturesEnteringDontCauseTriggers':
      return "Creatures entering don't cause abilities to trigger.";
    case 'noncreatureNonEquipmentArtifactsAreEquipment':
      return 'Each noncreature, non-Equipment artifact is an Equipment with equip {X} and "Equipped creature gets +X/+0," where X is that artifact\'s mana value.';
    case 'opponentsMaxHandSizeReducedBySeven':
      return "Each opponent's maximum hand size is reduced by seven.";
    case 'castSpellsExiledWithSource':
      return `You may cast spells from among cards exiled with ${cardName.includes(',') ? cardName.split(',')[0]! : cardName}.`;
    case 'redInstantSorcerySpellsHaveLifelink':
      return 'Red instant and sorcery spells you control have lifelink.';
    case 'exileNontokenCreaturesEnteringWithoutBeingCast':
      return "If a nontoken creature would enter and it wasn't cast, exile it instead.";
    case 'allNonlandPermanentsAreLegendary':
      return 'All nonland permanents are legendary.';
    case 'briberyCountersCantAttackOrBlock':
      return "Creatures with bribery counters on them can't attack or block.";
    case 'paintersServantChosenColor':
      return "All cards that aren't on the battlefield, spells, and permanents are the chosen color in addition to their other colors.";
    case 'duplicantImprintStats':
      return "As long as a card exiled with this creature is a creature card, this creature has the power, toughness, and creature types of the last creature card exiled with it. It's still a Shapeshifter.";
    case 'trinisphereMinimumCostThree':
      return 'As long as this artifact is untapped, each spell that would cost less than three mana to cast costs three mana to cast. (Additional mana in the cost may be paid with any color of mana or colorless mana. For example, a spell that would cost {1}{B} to cast costs {2}{B} to cast instead.)';
    case 'spellOrAbilityLifegainBecomesLifeLoss':
      return 'If a spell or ability would cause its controller to gain life, that player loses that much life instead.';
    case 'opponentAllCreaturesAttackIfOneAttacks':
      return 'If a creature an opponent controls attacks, all creatures that opponent controls attack if able.';
    case 'hellbentDoubleDamageDealtByControlledSources':
      return 'Hellbent — As long as you have no cards in hand, if a source you control would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.';
    case 'whiteAndBlueSpellsYouCastCostOneLess':
      return 'White spells you cast cost {1} less to cast.\nBlue spells you cast cost {1} less to cast.';
    default:
      return assertNever(ability.rule, 'renderStaticGameRule');
  }
}

/**
 * The once-only reward a card earns: "if this has no charge counters, put one
 * on it and create a noncreature token". The charge counter is only the
 * once-guard, so the face prints "The first time …, create a … token.", which
 * says the same thing in half the box. No "Achievement —" ability word: on a
 * three-ability card it pushed the last line under the P/T badge at the floor
 * step. Returns the token, or null for any other shape.
 */
function achievementToken(ability: TriggeredAbility): TokenSpec | null {
  const [guard, reward] = ability.effects;
  if (
    ability.effects.length !== 2 ||
    ability.optional === true ||
    ability.triggeringPlayerHandAtMost !== undefined ||
    canonicalJson(ability.interveningIf) !==
      '{"counter":"charge","fewerThan":1,"kind":"selfCounterCountBelow"}' ||
    canonicalJson(guard) !==
      '{"count":1,"counter":"charge","kind":"putCounters","target":{"kind":"selfPermanent"}}' ||
    reward?.kind !== 'createToken' ||
    reward.count !== 1 ||
    isCreatureTokenSpec(reward.token)
  ) {
    return null;
  }
  return reward.token;
}

/**
 * The trigger's condition clause, then what it does, on one line.
 *
 * The effect sentences are the same ones a spell prints, which is the point of
 * building an ability over the effect union rather than beside it — but the
 * first of them follows a comma, so `asClause` lowercases it unless it opens
 * with the card's name. The hand-authored player sweep follows Magic's
 * source-pronoun construction after its trigger has named the source; ordinary
 * generated damage retains the historical card-name rendering.
 *
 * An optional trigger (CR 603.3b) puts "you may" in front of that clause and
 * prints nothing else differently — the permission is one word, not a second
 * template. It is always the *first* clause because `checkAbilities` refuses an
 * optional trigger with a second effect: the kernel asks once for the whole
 * ability, and a "may" that reached one of two printed sentences would describe
 * a card that behaves the other way.
 */
function nonCreatureFilter(cardTypes: readonly string[] | undefined): boolean {
  return cardTypes !== undefined && cardTypes.length > 0 && !cardTypes.includes('creature');
}

function structuredTriggerPhrase(
  event: NonNullable<TriggeredAbility['event']>,
  singleTransform = false,
): string {
  if (event.kind === 'phase') {
    if (event.step === 'endCombat') return 'At end of combat,';
    const step = {
      upkeep: 'upkeep',
      draw: 'draw step',
      firstMain: 'first main phase',
      eachMain: 'main phase',
      beginCombat: 'combat',
      postcombatMain: 'postcombat main phase',
      end: 'end step',
    }[event.step];
    if (event.step === 'eachMain') {
      const who = { you: 'each of your', opponent: "each opponent's", any: 'each' }[
        event.controller ?? 'any'
      ];
      return `At the beginning of ${who} main phases,`;
    }
    if (event.step === 'beginCombat') {
      const turn = { you: 'your turn', opponent: "each opponent's turn", any: 'each turn' }[
        event.controller ?? 'any'
      ];
      return `At the beginning of combat on ${turn},`;
    }
    if (event.step === 'postcombatMain') {
      const who = { you: 'each of your', opponent: "each opponent's", any: 'each' }[
        event.controller ?? 'any'
      ];
      return `At the beginning of ${who} postcombat main phases,`;
    }
    const whose = { you: 'your', opponent: "each opponent's", any: event.step === 'upkeep' ? 'each' : 'the' }[
      event.controller ?? 'any'
    ];
    if (event.ifExiledWithCounter !== undefined) {
      const name = counterName(event.ifExiledWithCounter);
      return `At the beginning of ${whose} ${step}, if this card is exiled with ${articleForWord(name)} ${name} counter on it,`;
    }
    return `At the beginning of ${whose} ${step},`;
  }
  if (event.kind === 'attackersDeclared') {
    const base =
      event.controller === 'you'
        ? 'you attack'
        : event.controller === 'opponent'
          ? 'an opponent attacks'
          : 'a player attacks';
    const kw = event.keyword !== undefined ? ` with ${KEYWORD_PRINT_NAMES[event.keyword]}` : '';
    const sub =
      event.subtypes !== undefined && event.subtypes.length > 0
        ? ` with one or more ${joinWithOr(event.subtypes.map(englishPlural))}`
        : '';
    const leg = event.legendaryOnly === true ? ' legendary' : '';
    const totalPow =
      event.totalPowerAtLeast !== undefined
        ? ` while creatures you control have total power ${String(event.totalPowerAtLeast)} or greater`
        : '';
    if (event.exactlyCount !== undefined) {
      return `Whenever ${base} with exactly ${numberWord(event.exactlyCount)} creatures,`;
    }
    if (event.minAttackers !== undefined) {
      return `${singleTransform ? 'When' : 'Whenever'} ${base} with ${numberWord(event.minAttackers)} or more${leg} creatures${kw},`;
    }
    if (event.legendaryOnly === true) {
      return `Whenever ${base} with one or more legendary creatures,`;
    }
    if (event.attacksAPlayer === true) {
      return `Whenever ${base} a player,`;
    }
    return `Whenever ${base}${sub}${kw}${totalPow},`;
  }
  if (event.kind === 'draws') {
    if (event.exceptFirstInDrawStep === true) {
      const who = { you: 'you draw', opponent: 'an opponent draws', any: 'a player draws' }[
        event.controller ?? 'any'
      ];
      const prefix = event.orSelfEnters === true ? 'When this creature enters and whenever ' : 'Whenever ';
      return `${prefix}${who} a card except the first one they draw in each of their draw steps,`;
    }
    if (event.nthCardEachTurn !== undefined) {
      const ord =
        event.nthCardEachTurn === 2
          ? 'second'
          : event.nthCardEachTurn === 3
            ? 'third'
            : `${String(event.nthCardEachTurn)}th`;
      const actor = {
        you: 'you draw your',
        opponent: 'an opponent draws their',
        any: 'a player draws their',
      }[event.controller ?? 'any'];
      return `Whenever ${actor} ${ord} card each turn,`;
    }
    return `Whenever ${{ you: 'you draw', opponent: 'an opponent draws', any: 'a player draws' }[event.controller ?? 'any']} a card,`;
  }
  if (event.kind === 'gainsLife') {
    const first = event.firstTimeEachTurn === true ? ' for the first time each turn' : '';
    return `Whenever ${{ you: 'you gain', opponent: 'an opponent gains', any: 'a player gains' }[event.controller ?? 'any']} life${first},`;
  }
  if (event.kind === 'losesLife') {
    return `Whenever ${{ you: 'you lose', opponent: 'an opponent loses', any: 'a player loses' }[event.controller ?? 'any']} life,`;
  }
  if (event.kind === 'activatesNonManaAbility') {
    const actor = { you: 'you activate', opponent: 'an opponent activates', any: 'a player activates' }[
      event.controller ?? 'any'
    ];
    if (event.sourceCardTypes !== undefined && event.sourceCardTypes.length > 0) {
      const types = joinWithOr(event.sourceCardTypes);
      const nonMana =
        event.printedIfClause === true ? ", if it isn't a mana ability," : " that isn't a mana ability,";
      return `Whenever ${actor} an ability of ${withArticle(types)}${nonMana}`;
    }
    return `Whenever ${actor} an ability that isn't a mana ability,`;
  }
  if (event.kind === 'discards') {
    const actor = { you: 'you', opponent: 'an opponent', any: 'a player' }[event.controller ?? 'any'];
    const verb =
      event.printedCycleOrDiscard === true
        ? event.controller === 'you'
          ? 'cycle or discard'
          : 'cycles or discards'
        : event.controller === 'you'
          ? 'discard'
          : 'discards';
    const cardNoun =
      event.oneOrMore === true
        ? event.cardFilter === 'land'
          ? 'one or more land cards'
          : event.cardFilter === 'artifact'
            ? 'one or more artifact cards'
            : event.cardFilter === 'creature'
              ? 'one or more creature cards'
              : 'one or more cards'
        : event.cardFilter === 'creature'
          ? 'a creature card'
          : event.cardFilter === 'land'
            ? 'a land card'
            : event.cardFilter === 'artifact'
              ? 'an artifact card'
              : event.cardFilter === 'noncreatureNonland'
                ? 'a noncreature, nonland card'
                : event.other === true
                  ? 'another card'
                  : 'a card';
    return `Whenever ${actor} ${verb} ${cardNoun},`;
  }
  if (event.kind === 'attacksAndIsntBlocked') {
    return "Whenever {name} attacks and isn't blocked,";
  }
  if (event.kind === 'activatesEmbalmOrEternalize') {
    const actor = { you: 'you activate', opponent: 'an opponent activates', any: 'a player activates' }[
      event.controller ?? 'any'
    ];
    return `Whenever ${actor} an eternalize or embalm ability,`;
  }
  if (event.kind === 'scry') {
    const verb =
      event.mode === 'surveil'
        ? event.controller === 'you'
          ? 'you surveil'
          : 'an opponent surveils'
        : event.mode === 'scryOrSurveil'
          ? event.controller === 'you'
            ? 'you scry or surveil'
            : 'an opponent scries or surveils'
          : event.controller === 'you'
            ? 'you scry'
            : 'an opponent scries';
    const first = event.firstTimeEachTurn === true ? ' for the first time each turn' : '';
    return `Whenever ${verb}${first},`;
  }
  if (event.kind === 'damageReceived') {
    if (event.perSource === true) {
      return `Whenever a source deals ${event.combatOnly ? 'combat ' : ''}damage to {name},`;
    }
    return `Whenever {name} is dealt ${event.combatOnly ? 'combat ' : ''}damage,`;
  }
  if (event.kind === 'damageDealt') {
    if (event.combatCreatureController !== undefined) {
      const who = event.combatCreatureController === 'you' ? 'you control' : 'an opponent controls';
      return `Whenever a creature ${who} deals combat damage,`;
    }
    if (event.source !== undefined) {
      const types = joinWithOr(event.source.spellTypes);
      const ctrl =
        event.source.controller === 'you'
          ? ' you control'
          : event.source.controller === 'opponent'
            ? ' an opponent controls'
            : '';
      return `Whenever ${withArticle(`${types} spell${ctrl}`)} deals damage,`;
    }
    return `Whenever {name} deals ${event.combatOnly ? 'combat ' : ''}damage,`;
  }
  if (event.kind === 'hauntedCreatureDies') {
    return event.orSelfEnters === true
      ? 'When {name} enters or the creature it haunts dies,'
      : 'When the creature this card haunts dies,';
  }
  if (event.kind === 'countersPlaced') {
    const cName =
      event.anyCounter === true || event.counter === undefined ? '' : `${counterName(event.counter)} `;
    if (event.printedPassive === true && event.placer === undefined && event.subject.self === true) {
      return `Whenever one or more ${cName}counters are put on {name},`;
    }
    if (event.printedPassive === true && event.placer === undefined && event.subject.controller === 'you') {
      const subj = event.subject.other === true ? 'another creature you control' : 'a creature you control';
      return `Whenever one or more ${cName}counters are put on ${subj},`;
    }
    const whoPlaces =
      event.placer === 'you' ? 'you put' : event.placer === 'opponent' ? 'an opponent puts' : 'a player puts';
    const recipient =
      event.subject.self === true
        ? '{name}'
        : event.subject.other === true && event.subject.filter.colorless === true
          ? 'another colorless creature'
          : 'a creature';
    return `Whenever ${whoPlaces} one or more ${cName}counters on ${recipient},`;
  }
  if (event.kind === 'crewsVehicle') {
    return 'Whenever {name} crews a Vehicle,';
  }
  if (event.kind === 'enchantedPlayerUpkeep') {
    return "At the beginning of enchanted player's upkeep,";
  }
  if (event.kind === 'combatDamageToEnchantedPlayer') {
    return 'Whenever a creature deals combat damage to enchanted player,';
  }
  if (event.kind === 'enchantedCreatureDealsDamageToOpponent') {
    return 'Whenever enchanted creature deals damage to an opponent,';
  }
  if (event.kind === 'creatureCardPutIntoOpponentGraveyardFromAnywhere') {
    return "Whenever a creature card is put into an opponent's graveyard from anywhere,";
  }
  if (event.kind === 'enchantedLandTappedForMana') {
    return 'Whenever enchanted land is tapped for mana,';
  }
  if (event.kind === 'activatesSelfOutlast') {
    return "Whenever you activate {name}'s outlast ability,";
  }
  if (event.kind === 'becomesMonarch') {
    if (event.controller === 'you') return 'Whenever you become the monarch,';
    if (event.controller === 'opponent') return 'Whenever an opponent becomes the monarch,';
    return 'Whenever a player becomes the monarch,';
  }
  if (event.kind === 'dayBecomesNightOrNightBecomesDay') {
    return 'Whenever day becomes night or night becomes day,';
  }
  if (event.kind === 'facedDilemma') {
    return 'Whenever you face a dilemma,';
  }
  if (event.kind === 'controlledChosenTypeEntersOrAttacks') {
    return 'Whenever a creature you control of the chosen type enters or attacks,';
  }
  if (event.kind === 'ringTemptsYou') {
    if (event.choseOtherThanSelf === true) {
      return 'Whenever the Ring tempts you, if you chose a creature other than {name} as your Ring-bearer,';
    }
    if (event.fromGraveyard === true) {
      return 'When the Ring tempts you,';
    }
    return 'Whenever the Ring tempts you,';
  }
  if (event.kind === 'chooseRingBearer') {
    return 'Whenever you choose a creature as your Ring-bearer,';
  }
  if (event.kind === 'selfHasNoCounters') {
    return `When {name} has no ${counterName(event.counter)} counters on it,`;
  }
  if (event.kind === 'selfHasCountersAtLeast') {
    return `When there are ${numberWord(event.count)} or more ${counterName(event.counter)} counters on {name},`;
  }
  if (event.kind === 'cardsExiledFromGraveyard') {
    const owner = event.controller === 'you' ? 'your' : "an opponent's";
    return `Whenever one or more cards are put into exile from ${owner} graveyard,`;
  }
  if (event.kind === 'equippedCreatureAttacks') {
    return 'Whenever equipped creature attacks,';
  }
  if (event.kind === 'equippedCreatureBlocksOrBecomesBlockedBySubtype') {
    return event.subtype === undefined
      ? 'Whenever equipped creature blocks or becomes blocked by one or more creatures,'
      : `Whenever equipped creature blocks or becomes blocked by ${withArticle(event.subtype)},`;
  }
  if (event.kind === 'creatureCardPutIntoOpponentGraveyardFromLibrary') {
    return "Whenever a creature card is put into an opponent's graveyard from their library,";
  }
  if (event.kind === 'permanentPutIntoGraveyard') {
    if (event.orSubtypes !== undefined && event.orSubtypes.length > 0) {
      const list = joinWithOr(event.orSubtypes);
      const ctrl =
        event.controller === 'you'
          ? ' you control'
          : event.controller === 'opponent'
            ? ' an opponent controls'
            : '';
      return `Whenever ${articleForWord(event.orSubtypes[0]!)} ${list}${ctrl} is put into a graveyard from the battlefield,`;
    }
    const owner =
      event.owner === 'you'
        ? 'you own'
        : event.owner === 'opponent'
          ? 'an opponent owns'
          : 'owned by another player';
    return `Whenever a permanent ${owner} is put into a graveyard from the battlefield,`;
  }
  if (event.kind === 'cardLeavesGraveyard') {
    const whoGy = event.whose === 'you' ? 'your graveyard' : "an opponent's graveyard";
    const noun =
      event.filter.cardTypes !== undefined && event.filter.cardTypes.length >= 1
        ? `${event.filter.cardTypes.join(' or ')} card`
        : 'card';
    return `Whenever ${articleForWord(noun)} ${noun} leaves ${whoGy},`;
  }
  if (event.kind === 'chapter') return `${chapterLabel(event.chapters)} —`;
  if (event.kind === 'getsEnergy') {
    const actor = { you: 'you get', opponent: 'an opponent gets', any: 'a player gets' }[
      event.controller ?? 'you'
    ];
    const rem = event.printedReminder === true ? ' (energy counters)' : '';
    return `Whenever ${actor} one or more {E}${rem},`;
  }
  if (event.kind === 'countersSpell') {
    const ctrl =
      event.controller === 'you'
        ? ' you control'
        : event.controller === 'opponent'
          ? ' an opponent controls'
          : '';
    return `Whenever a spell or ability${ctrl} counters a spell,`;
  }
  if (event.kind === 'losesLifeFirstTimeEachTurn') {
    const actor = { you: 'you lose', opponent: 'an opponent loses', any: 'a player loses' }[
      event.controller ?? 'you'
    ];
    return `Whenever ${actor} life for the first time each turn,`;
  }
  if (event.kind === 'youClash') {
    return event.wonOnly === true ? 'Whenever you clash and win,' : 'Whenever you clash,';
  }
  if (event.kind === 'selfChampions') {
    const noun = event.subtype !== undefined ? withArticle(event.subtype) : 'a permanent';
    return `When ${noun} is championed with {name},`;
  }
  if (event.kind === 'blocksAtLeast') {
    return `Whenever {name} blocks ${numberWord(event.count)} or more creatures,`;
  }
  if (event.kind === 'creatureDealsDamageToYou') {
    return 'Whenever a creature deals damage to you,';
  }
  if (event.kind === 'castsSpellWithManaValueEqualToSourceCounters') {
    return `Whenever you cast a spell with mana value equal to the number of ${counterName(event.counter)} counters on {name},`;
  }
  if (event.kind === 'playerDiscards') {
    const who =
      event.controller === 'you'
        ? 'you discard'
        : event.controller === 'opponent'
          ? 'an opponent discards'
          : 'a player discards';
    return `Whenever ${who} a card,`;
  }
  if (event.kind === 'selfPutIntoGraveyardFromAnywhere') {
    return 'When {name} is put into a graveyard from anywhere,';
  }
  if (event.kind === 'selfBlocksOrBecomesBlockedByEquippedCreature') {
    return 'Whenever {name} blocks or becomes blocked by an equipped creature,';
  }
  if (event.kind === 'whiteInstantOrSorceryCausesLifeGain') {
    return 'Whenever a white instant or sorcery spell causes you to gain life,';
  }
  if (event.kind === 'opponentSearchesLibrary') {
    return 'Whenever an opponent searches their library,';
  }
  if (event.kind === 'auraBecomesAttachedToSelf') {
    return 'Whenever an Aura becomes attached to {name},';
  }
  if (event.kind === 'selfExploits') {
    return 'When {name} exploits a creature,';
  }
  if (event.kind === 'creatureYouControlExploits') {
    const mod =
      event.nontoken === true
        ? 'nontoken '
        : event.excludeSubtype !== undefined
          ? `non-${event.excludeSubtype} `
          : '';
    return `Whenever a creature you control exploits a ${mod}creature,`;
  }
  if (event.kind === 'commanderAttacks') {
    return 'Whenever a commander you control attacks,';
  }
  if (event.kind === 'selfEntersAndYouCast') {
    return `When {name} enters and whenever you cast a spell with mana value ${String(event.minManaValue)} or greater,`;
  }
  if (event.kind === 'enchantedPlayerPermanentEnters') {
    return `Whenever a ${event.cardType} enchanted player controls enters,`;
  }
  if (event.kind === 'enchantedPlayerIsAttacked') {
    return event.oneOrMorePhrasing === true
      ? 'Whenever a player attacks enchanted player with one or more creatures,'
      : 'Whenever enchanted player is attacked,';
  }
  if (event.kind === 'creatureAttacksEnchantedPlayer') {
    return 'Whenever a creature attacks enchanted player,';
  }
  if (event.kind === 'enchantedPlayerCastsSpell') {
    return event.nonFirstOrCopy === true
      ? 'Whenever enchanted player casts a spell other than the first spell they cast each turn or copies a spell,'
      : 'Whenever enchanted player casts a spell,';
  }
  if (event.kind === 'enchantedPlayerLosesGame') {
    return 'When enchanted player loses the game,';
  }
  if (event.kind === 'enchantedPlayerDrawsCard') {
    return `Whenever enchanted ${event.opponentWord === true ? 'opponent' : 'player'} draws a card,`;
  }
  if (event.kind === 'enchantedPlayerNontokenCreatureDies') {
    return 'Whenever a nontoken creature enchanted player controls dies,';
  }
  if (event.kind === 'enchantedPlayerStep') {
    return `At the beginning of enchanted player's ${event.step} step,`;
  }
  if (event.kind === 'enchantedCreatureDealsCombatDamageToPlayer') {
    return 'Whenever enchanted creature deals combat damage to a player,';
  }
  if (event.kind === 'selfBecomesUnattached') {
    return 'Whenever this Equipment becomes unattached from a permanent,';
  }
  if (event.kind === 'controlledCreatureEntersForAttach') {
    const prefix =
      event.legendaryOnly === true
        ? 'a legendary creature'
        : event.exactPt !== undefined
          ? `a ${String(event.exactPt[0])}/${String(event.exactPt[1])} creature`
          : 'a creature';
    return `Whenever ${prefix} you control enters,`;
  }
  if (event.kind === 'selfOrOtherEquipmentEnters') {
    return 'Whenever {name} or another Equipment you control enters,';
  }
  if (event.kind === 'equippedCreatureAndAnotherAttack') {
    return 'Whenever equipped creature and at least one other creature attack,';
  }
  if (event.kind === 'equippedCreatureDealsCombatDamage') {
    return 'Whenever equipped creature deals combat damage,';
  }
  if (event.kind === 'selfEntersOrYourUpkeep') {
    if (event.sourceNoun === 'creature') {
      return 'When this creature enters and at the beginning of your upkeep,';
    }
    if (event.sourceNoun === 'aura') {
      return 'When this Aura enters and at the beginning of your upkeep,';
    }
    return 'When {name} enters and at the beginning of your upkeep,';
  }
  if (event.kind === 'enchantedControlledCreatureBecomesBlocked') {
    return "Whenever a creature you control that's enchanted becomes blocked,";
  }
  if (event.kind === 'selfDoorUnlocked') {
    return 'When you unlock this door,';
  }
  if (event.kind === 'creatureFights') {
    const who =
      event.controller === 'you'
        ? 'a creature you control'
        : event.controller === 'opponent'
          ? 'a creature an opponent controls'
          : 'a creature';
    return `Whenever ${who} fights,`;
  }
  if (event.kind === 'opponentCreaturesAttackYouUnblocked') {
    return "Whenever one or more creatures an opponent controls attack you and aren't blocked,";
  }
  if (event.kind === 'enchantedOrModifiedCreatureYouControlDies') {
    return 'Whenever enchanted creature or another modified creature you control dies,';
  }
  if (event.kind === 'creatureEntersForGraveyardAuraAttach') {
    if (event.controlledSubtype !== undefined) {
      return `When a ${event.controlledSubtype} you control enters,`;
    }
    return `When a creature with mana value ${String(event.minManaValue ?? 6)} or greater enters,`;
  }
  if (event.kind === 'youCastFirstOutlawSpellEachTurn') {
    return 'Whenever you cast your first outlaw spell each turn,';
  }
  if (event.kind === 'selfOrEquippedCreatureEvent') {
    const verb =
      event.event === 'attacks'
        ? 'attacks'
        : event.event === 'dealsCombatDamageToPlayer'
          ? 'deals combat damage to a player'
          : 'becomes blocked';
    return `Whenever this creature or equipped creature ${verb},`;
  }
  if (event.kind === 'enchantedCreatureDealsDamage') {
    const kindWord = event.combatOnly === true ? 'combat damage' : 'damage';
    const to = event.toCreature === true ? ' to a creature' : event.toPlayer === true ? ' to a player' : '';
    return `Whenever enchanted creature deals ${kindWord}${to},`;
  }
  if (event.kind === 'enchantedCreatureIsDealtDamage') {
    return 'Whenever enchanted creature is dealt damage,';
  }
  if (event.kind === 'enchantedCreatureBecomesTapped') {
    return 'Whenever enchanted creature becomes tapped,';
  }
  if (event.kind === 'enchantedCreatureAttacks') {
    return 'Whenever enchanted creature attacks,';
  }
  if (event.kind === 'enchantedCreatureBlocksOrBecomesBlocked') {
    return event.blockedOnly === true
      ? 'Whenever enchanted creature becomes blocked,'
      : 'Whenever enchanted creature blocks or becomes blocked,';
  }
  if (event.kind === 'enchantedHostControllerStep') {
    return `At the beginning of the ${event.step === 'upkeep' ? 'upkeep' : 'end step'} of enchanted permanent's controller,`;
  }
  if (event.kind === 'equippedCreatureDealsCombatDamageToPlayerOrBattle') {
    return 'Whenever equipped creature deals combat damage to a player or battle,';
  }
  if (event.kind === 'equippedCreatureBlocksCreature') {
    return event.orBecomesBlocked === true
      ? 'Whenever equipped creature blocks or becomes blocked by a creature,'
      : 'Whenever equipped creature blocks a creature,';
  }
  if (event.kind === 'equippedCreatureBecomesTapped') {
    return 'Whenever equipped creature becomes tapped,';
  }
  if (event.kind === 'selfBecomesAttachedToCreature') {
    return 'Whenever this Equipment becomes attached to a creature,';
  }
  if (event.kind === 'controlledCreatureWithMinMvEntersForAttach') {
    return `Whenever a creature you control with mana value ${String(event.minManaValue)} or greater enters,`;
  }
  if (event.kind === 'commitCrime') {
    const actor =
      event.controller === 'opponent'
        ? 'an opponent commits'
        : event.controller === 'you' || event.controller === undefined
          ? 'you commit'
          : 'a player commits';
    return event.duringYourTurn === true
      ? `Whenever ${actor} a crime during your turn,`
      : `Whenever ${actor} a crime,`;
  }
  if (event.kind === 'expend') {
    return `Whenever you expend ${String(event.amount)},`;
  }
  if (event.kind === 'cycles') {
    const actor = { you: 'you cycle', opponent: 'an opponent cycles', any: 'a player cycles' }[
      event.controller ?? 'any'
    ];
    return `Whenever ${actor} ${event.other === true ? 'another card' : 'a card'},`;
  }
  if (event.kind === 'noncombatDamageToOpponent') {
    if (event.sourceController === 'you') {
      return 'Whenever a source you control deals noncombat damage to an opponent,';
    }
    return event.oneOrMore === true
      ? 'Whenever one or more opponents are dealt noncombat damage,'
      : 'Whenever an opponent is dealt noncombat damage,';
  }
  if (event.kind === 'playerDealtDamage') {
    if (event.minSingleSourceDamage !== undefined) {
      const who = event.controller === 'you' ? "you're" : 'an opponent is';
      return `Whenever ${who} dealt ${String(event.minSingleSourceDamage)} or more damage by a single source,`;
    }
    return event.controller === 'you'
      ? "Whenever you're dealt damage,"
      : 'Whenever an opponent is dealt damage,';
  }
  if (event.kind === 'permanentTransformed') {
    const side = event.controller === 'you' ? ' you control' : '';
    return event.orEntersTransformed === true
      ? `Whenever a permanent${side} transforms or a permanent${side} enters transformed,`
      : `Whenever a permanent${side} transforms,`;
  }
  if (event.kind === 'permanentReturnedToHand') {
    const hand = event.toWhose === 'you' ? 'your hand' : "an opponent's hand";
    return `Whenever a permanent is returned to ${hand},`;
  }
  if (event.kind === 'cardsPutIntoGraveyardFromLibrary') {
    const gy = event.whose === 'opponent' ? "an opponent's graveyard" : 'your graveyard';
    const src = event.fromAnywhere === true ? 'from anywhere' : 'from your library';
    const typeWord = event.cardType !== undefined ? `${event.cardType} ` : '';
    const subj =
      event.oneOrMore === true ? `one or more ${typeWord}cards are` : `${withArticle(`${typeWord}card`)} is`;
    return `Whenever ${subj} put into ${gy} ${src},`;
  }
  if (event.kind === 'playerPlaysLand') {
    const actor = { you: 'you play', opponent: 'an opponent plays', any: 'a player plays' }[
      event.controller ?? 'any'
    ];
    return `Whenever ${actor} a land,`;
  }
  if (event.kind === 'playerShufflesLibrary') {
    const actor = { you: 'you', opponent: 'an opponent', any: 'a player' }[event.controller ?? 'any'];
    return `Whenever a spell or ability causes ${actor} to shuffle their library,`;
  }
  if (event.kind === 'cardsExiledFromLibraryOrGraveyard') {
    return 'Whenever one or more cards are put into exile from your library and/or your graveyard,';
  }
  if (event.kind === 'selfEvolved') {
    return 'Whenever {name} evolves,';
  }
  if (event.kind === 'playerActivatesBoast') {
    return 'Whenever you activate a boast ability,';
  }
  if (event.kind === 'gainsOrLosesLifeDuringYourTurn') {
    return 'Whenever you gain or lose life during your turn,';
  }
  if (event.kind === 'creatureExploresLand') {
    const side = event.controller === 'you' ? ' you control' : '';
    return `Whenever a creature${side} explores a land card,`;
  }
  if (event.kind === 'commanderEntersOrAttacks') {
    return 'Whenever a commander you control enters or attacks,';
  }
  if (event.kind === 'youTapOpponentCreature') {
    return 'Whenever you tap an untapped creature an opponent controls,';
  }
  if (event.kind === 'sagaFinalChapterResolves') {
    return 'Whenever the final chapter ability of a Saga you control resolves,';
  }
  if (event.kind === 'selfBlocksOrBecomesBlockedBy') {
    const verb =
      event.mode === 'blocks'
        ? 'blocks'
        : event.mode === 'becomesBlockedBy'
          ? 'becomes blocked by'
          : 'blocks or becomes blocked by';
    const filter = event.filter ?? {};
    const noun = permanentChoiceNoun({ cardTypes: ['creature'], ...filter }, event.oneOrMore === true);
    const targetPhrase = event.oneOrMore === true ? `one or more ${noun}` : withArticle(noun);
    return `Whenever {name} ${verb} ${targetPhrase},`;
  }
  if (event.kind === 'creatureDealsCombatDamageToCreature') {
    const { controller, filter, other, self, nontoken } = event.subject;
    if (self) return 'Whenever {name} deals combat damage to a creature,';
    const side = { you: ' you control', opponent: ' an opponent controls', any: '' }[controller ?? 'any'];
    const noun = `${nontoken ? 'nontoken ' : ''}${permanentChoiceNoun(filter, false)}${side}${targetFilterBound(filter)}`;
    const subj = other ? `another ${noun}` : withArticle(noun);
    return `Whenever ${filter.orSelf ? `{name} or ${subj}` : subj} deals combat damage to a creature,`;
  }
  if (event.kind === 'cardPutIntoGraveyardFromAnywhere') {
    const noun = event.cardType === undefined ? 'a card' : `${withArticle(event.cardType)} card`;
    const gy =
      event.whose === 'you'
        ? 'your graveyard'
        : event.whose === 'opponent'
          ? "an opponent's graveyard"
          : 'a graveyard';
    return `Whenever ${noun} is put into ${gy} from anywhere,`;
  }
  if (event.kind === 'linkedReanimatedCreatureDies') {
    return `When the creature put onto the battlefield with this ${event.sourceNoun ?? 'enchantment'} dies,`;
  }
  const { controller, filter, other, self, nontoken, token, withCounter, anyCounter } = event.subject;
  if (event.kind === 'dies' && event.subject.damagedBySourceThisTurn === true) {
    return 'Whenever a creature dealt damage by {name} this turn dies,';
  }
  if (event.kind === 'dies' && event.orExiledFromBattlefield === true && event.subject.self === true) {
    return 'When {name} dies or is put into exile from the battlefield,';
  }
  if (event.kind === 'casts') {
    if (event.firstNoncreatureOfTurn === true) {
      return 'Whenever the first noncreature spell of a turn is cast,';
    }
    if (event.firstDuringOpponentsTurn === true) {
      return "Whenever you cast your first spell during each opponent's turn,";
    }
    if (event.spiritOrArcane === true) {
      const caster = { you: 'you cast', opponent: 'an opponent casts', any: 'a player casts' }[
        controller ?? 'you'
      ];
      return `Whenever ${caster} a Spirit or Arcane spell,`;
    }
    if (event.nthSpellEachTurn !== undefined) {
      const ord =
        event.nthSpellEachTurn === 2
          ? 'second'
          : event.nthSpellEachTurn === 3
            ? 'third'
            : `${String(event.nthSpellEachTurn)}th`;
      const caster = {
        you: 'you cast your',
        opponent: 'an opponent casts their',
        any: 'a player casts their',
      }[controller ?? 'any'];
      return `Whenever ${caster} ${ord} spell each turn,`;
    }
    if (event.nthSpellThisTurn !== undefined) {
      const ordinal =
        event.nthSpellThisTurn === 2
          ? 'second'
          : event.nthSpellThisTurn === 3
            ? 'third'
            : `${String(event.nthSpellThisTurn)}th`;
      return `Whenever ${controller === 'opponent' ? 'an opponent casts their' : 'you cast your'} ${ordinal} spell in a turn,`;
    }
    const caster =
      event.orCopies === true
        ? {
            you: 'you cast or copy',
            opponent: 'an opponent casts or copies',
            any: 'a player casts or copies',
          }[controller ?? 'any']
        : { you: 'you cast', opponent: 'an opponent casts', any: 'a player casts' }[controller ?? 'any'];
    if (event.chosenColor === true) {
      return `Whenever ${caster} a spell of the chosen color,`;
    }
    if (event.orPlayLand === true) {
      return 'Whenever you play a land or cast a spell,';
    }
    if (event.instantSorceryOrSubtype !== undefined) {
      return `Whenever ${caster} an instant, sorcery, or ${event.instantSorceryOrSubtype} spell,`;
    }
    if (event.noncreatureOrSubtype !== undefined) {
      return `Whenever ${caster} a noncreature or ${event.noncreatureOrSubtype} spell,`;
    }
    const fromHand =
      event.fromHand === true ? (controller === 'you' ? ' from your hand' : ' from their hand') : '';
    const fromLib =
      event.fromLibrary === true ? (controller === 'you' ? ' from your library' : ' from their library') : '';
    const fromOther = event.fromOtherThanHand === true ? ' from anywhere other than your hand' : '';
    const fromGy = event.fromGraveyard === true ? ' from your graveyard' : '';
    const fromExile = event.fromExile === true ? ' from exile' : '';
    const chosenSuffix = event.subject.chosenCreatureType === true ? ' of the chosen type' : '';
    const multiPrefix =
      event.multicolored === true ? 'multicolored ' : event.colorless === true ? 'colorless ' : '';
    const firstPrefix = event.firstOfTurn === true ? 'your first ' : '';
    const noun = `${multiPrefix}${spellFilterWords(filter)}spell${keywordClause({ keywordAbilities: filter.keywordAbilities })}${targetFilterBound(filter)}${chosenSuffix}`;
    const targetSuffix =
      event.targetingOnlySelf === true
        ? ' that targets only {name}'
        : event.targetingSelf === true
          ? ' that targets {name}'
          : event.targetingControlledCreature === true
            ? ' that targets a creature you control'
            : '';
    const during =
      event.duringOpponentsTurn === true
        ? " during an opponent's turn"
        : event.duringYourTurn === true
          ? ' during your turn'
          : '';
    const noMana = event.noManaSpent === true ? ', if no mana was spent to cast it' : '';
    const artNoun = firstPrefix ? `${firstPrefix}${noun}` : other ? `another ${noun}` : withArticle(noun);
    return `Whenever ${caster} ${artNoun}${targetSuffix}${fromHand}${fromLib}${fromOther}${fromGy}${fromExile}${during}${noMana},`;
  }
  if (event.kind === 'becomesTarget') {
    const firstTurn = event.firstTimeEachTurn === true ? ' for the first time each turn' : '';
    if (event.byController !== undefined) {
      const side = { you: ' you control', opponent: ' an opponent controls', any: '' }[
        event.subject.controller ?? 'any'
      ];
      const counterSuffix =
        withCounter !== undefined
          ? ` with ${withArticle(counterName(withCounter))} counter on it`
          : anyCounter === true
            ? ' with a counter on it'
            : '';
      const noun = `${permanentChoiceNoun(event.subject.filter, false)}${side}${counterSuffix}`;
      const by = event.byController === 'you' ? 'you control' : 'an opponent controls';
      return `Whenever ${withArticle(noun)} becomes the target of a spell or ability ${by}${firstTurn},`;
    }
    if (event.kind === 'becomesTarget' && event.youOrPermanent === true) {
      return 'Whenever you or a permanent you control becomes the target of a spell or ability an opponent controls,';
    }
    const noun = self
      ? '{name}'
      : `${withArticle(permanentChoiceNoun(filter, false))}${controller === 'you' ? ' you control' : controller === 'opponent' ? ' an opponent controls' : ''}`;
    const source = event.fromSpellOnly === true ? 'a spell' : 'a spell or ability';
    const byOpp = event.byOpponent === true ? ' an opponent controls' : '';
    const action =
      event.orSelfAttacks === true ? 'attacks or becomes the target of' : 'becomes the target of';
    return `${self && !firstTurn ? 'When' : 'Whenever'} ${noun} ${action} ${source}${byOpp}${firstTurn},`;
  }
  if (event.kind === 'tapsForMana') {
    if (event.sameNameAsLinkedExile === true) {
      return 'Whenever a land with the same name as the exiled card is tapped for mana,';
    }
    if (event.basicOnly === true && event.chosenColorMana === true) {
      return 'Whenever a basic land is tapped for mana of the chosen color,';
    }
    const tapper = { you: 'you tap', opponent: 'an opponent taps', any: 'a player taps' }[
      controller ?? 'any'
    ];
    const noun = self ? '{name}' : withArticle(permanentChoiceNoun(filter, false));
    if (event.colorlessMana === true) {
      return `Whenever ${tapper} ${noun} for {C},`;
    }
    return `Whenever ${tapper} ${noun} for mana,`;
  }
  if (event.kind === 'sacrifices') {
    const actor = { you: 'you sacrifice', opponent: 'an opponent sacrifices', any: 'a player sacrifices' }[
      controller ?? 'any'
    ];
    const noun = `${nontoken ? 'nontoken ' : ''}${permanentChoiceNoun(filter, false)}${targetFilterBound(filter)}`;
    return `Whenever ${actor} ${other ? `another ${noun}` : withArticle(noun)},`;
  }
  const verb =
    event.kind === 'combatDamageToPlayer'
      ? `${event.orSelfEnters === true ? 'enters or ' : ''}deals ${event.includesNoncombat === true ? '' : 'combat '}damage to ${
          event.recipient === 'opponent'
            ? event.printedOneOfYourOpponents === true
              ? 'one of your opponents'
              : 'an opponent'
            : event.recipient === 'you'
              ? 'you'
              : event.orPlaneswalker === true
                ? 'a player or planeswalker'
                : 'a player'
        }`
      : {
          enters: 'enters',
          dies: nonCreatureFilter(filter.cardTypes) ? 'is put into a graveyard from the battlefield' : 'dies',
          leaves: 'leaves the battlefield',
          attacks:
            event.alone === true
              ? 'attacks alone'
              : event.orSelfDies === true
                ? 'attacks or dies'
                : 'attacks',
          blocks: 'blocks',
          attacksOrBlocks: 'attacks or blocks',
          becomesBlocked: 'becomes blocked',
          taps: 'becomes tapped',
          untaps: 'becomes untapped',
          explores: 'explores',
          turnedFaceUp: 'is turned face up',
        }[event.kind];
  if (self) {
    if (event.kind === 'turnedFaceUp') {
      return event.orSelfEnters === true
        ? 'When {name} enters or is turned face up,'
        : 'When {name} is turned face up,';
    }
    if (event.kind === 'enters' && event.orSelfLeaves === true) {
      return 'When {name} enters or leaves the battlefield,';
    }
    return event.subject.orEnchanted === true
      ? `Whenever {name} or enchanted creature ${verb},`
      : `Whenever {name} ${verb},`;
  }
  const side = { you: ' you control', opponent: ' an opponent controls', any: '' }[controller ?? 'any'];
  const oneOrMore = event.subject.oneOrMore === true;
  const orSub =
    event.subject.orSubtypes !== undefined && event.subject.orSubtypes.length > 0
      ? ` or ${event.subject.orSubtypes.join(' or ')}`
      : '';
  const tokenWord = token === true ? ' token' : '';
  const counterSuffix =
    withCounter !== undefined
      ? ` with ${withArticle(counterName(withCounter))} counter on it`
      : anyCounter === true
        ? ' with a counter on it'
        : '';
  const chosenSuffix = event.subject.chosenCreatureType === true ? ' of the chosen type' : '';
  const noun = `${nontoken ? 'nontoken ' : ''}${permanentChoiceNoun(filter, oneOrMore)}${orSub}${tokenWord}${side}${chosenSuffix}${targetFilterBound(filter)}${counterSuffix}`;
  if (oneOrMore) {
    const pluralVerb =
      verb === 'attacks'
        ? 'attack'
        : verb === 'dies'
          ? 'die'
          : verb.startsWith('deals combat damage')
            ? verb.replace('deals combat damage', 'deal combat damage')
            : verb;
    return `Whenever one or more ${other ? 'other ' : ''}${noun} ${pluralVerb},`;
  }
  const subject = other ? `another ${noun}` : withArticle(noun);
  return `Whenever ${filter.orSelf ? `{name} or ${subject}` : subject} ${verb},`;
}

function renderTriggeredAbility(ability: TriggeredAbility, cardName: string, sourceKind?: CardKind): string {
  // CR 714.2: a chapter ability prints its roman numerals, a dash and the
  // effect's own sentences, with no trigger clause to lowercase them under.
  if (ability.event?.kind === 'chapter') {
    const sourceName =
      ability.printedSourceReference === 'thisSaga'
        ? 'This Saga'
        : ability.printedSourceReference === 'thisCreature'
          ? 'This creature'
          : cardName;
    return `${chapterLabel(ability.event.chapters)} — ${renderEffectList(ability.effects, sourceName, sourceKind).join(' ')}`;
  }
  if (
    isSelfTransformAbility(ability) &&
    ability.lastTurnSpells === undefined &&
    ability.condition === 'beginningOfYourUpkeep' &&
    ability.optional === true &&
    ability.optionalControllerPayment === undefined &&
    ability.effects.length === 0
  ) {
    return 'At the beginning of your upkeep, you may transform this creature.';
  }
  if (
    isSelfTransformAbility(ability) &&
    ability.lastTurnSpells === undefined &&
    ability.condition === 'beginningOfYourUpkeep' &&
    ability.optional === true &&
    ability.optionalControllerPayment !== undefined &&
    ability.effects.length === 0
  ) {
    return `At the beginning of your upkeep, you may pay ${formatManaCost(ability.optionalControllerPayment.cost)}. If you do, transform this creature.`;
  }
  if (isSelfTransformAbility(ability) && ability.lastTurnSpells !== undefined) {
    const spells =
      ability.lastTurnSpells === 'none'
        ? 'no spells were cast last turn'
        : 'a player cast two or more spells last turn';
    return `At the beginning of each upkeep, if ${spells}, transform this creature.`;
  }
  if (isGuildFeudAbility(ability)) {
    return 'At the beginning of your upkeep, target opponent reveals the top three cards of their library, may put a creature card from among them onto the battlefield, then puts the rest into their graveyard. You do the same with the top three cards of your library. If two creatures are put onto the battlefield this way, those creatures fight each other.';
  }
  if (isSourceLinkedTopFiveExileAbility(ability)) {
    return 'When this enchantment enters, exile the top five cards of your library.';
  }
  if (isSourceLinkedMatchingPlayCompletionAbility(ability)) {
    return "Whenever you play a card with the same name as one of the exiled cards, you may put one of those cards with that name into its owner's hand. Then if there are no cards exiled with this enchantment, sacrifice it. If you do, take an extra turn after this one.";
  }
  if (ability.putCounterThenWinAtThreshold !== undefined) {
    const { counter, atLeast } = ability.putCounterThenWinAtThreshold;
    return `At the beginning of your upkeep, put ${withArticle(counterName(counter))} counter on this creature. Then if this creature has ${numberWord(atLeast)} or more ${counterName(counter)} counters on it, you win the game.`;
  }
  if (ability.controllerDamageRemovesSourceCounter !== undefined) {
    return `Whenever a source deals damage to you, remove ${withArticle(counterName(ability.controllerDamageRemovesSourceCounter.counter))} counter from this creature.`;
  }
  if (ability.opponentCreatureDiesReturnAtNextEndStep !== undefined) {
    return "Whenever a creature you don't control dies, return it to the battlefield under your control with an additional +1/+1 counter on it at the beginning of the next end step. That creature is a black Zombie in addition to its other colors and types.";
  }
  if (ability.returnOwnedCreatureUnlessOpponentPaysLife !== undefined) {
    return `Whenever another creature you own dies, return it to your hand unless target opponent pays ${String(ability.returnOwnedCreatureUnlessOpponentPaysLife.payLife)} life.`;
  }
  if (isExaltedAbility(ability)) return 'Exalted';
  if (isBattleCryAbility(ability)) return 'Battle cry';
  if (isSoulbondEntersAbility(ability)) return 'Soulbond';
  // The ability word, when the ability is the exact envelope that earns it.
  // `flurryRushRank` returns the printed number rather than a boolean, so the
  // line and the reminder are both derived from one recognizer and cannot
  // disagree about which rank the card has.
  const flurryRush = flurryRushRank(ability);
  if (flurryRush !== null) return `Flurry rush ${flurryRush}`;
  const gloom = gloomRank(ability);
  if (gloom !== null) return `Gloom ${gloom}`;
  if (ability.enchantedControllerDrawStepAdditionalDraw === true) {
    return "At the beginning of the draw step of enchanted creature's controller, that player draws an additional card.";
  }
  if (ability.effects.length === 1) {
    const solo = ability.effects[0]!;
    if (
      solo.kind === 'pareto45dPauperGlobalAction' &&
      (solo.mode === 'flagbearerRedirect' ||
        solo.mode === 'blitzKeyword' ||
        solo.mode === 'provokeTrigger' ||
        solo.mode === 'warpKeyword' ||
        solo.mode === 'escapeCounters' ||
        solo.mode === 'entersPrepared' ||
        solo.mode === 'firebending' ||
        solo.mode === 'enlist' ||
        solo.mode === 'phasing' ||
        solo.mode === 'emerge' ||
        solo.mode === 'doctorsCompanion' ||
        solo.mode === 'bestowXHydra' ||
        solo.mode === 'voidEndStepCounter' ||
        solo.mode === 'voidEndStepFood' ||
        solo.mode === 'voidEndStepAttach' ||
        solo.mode === 'spectaclePrefix' ||
        solo.mode === 'sneakPrefix' ||
        solo.mode === 'freerunningPrefix' ||
        solo.mode === 'plotPrefix' ||
        solo.mode === 'spacecraftThresholdKeywords' ||
        solo.mode === 'spacecraftThresholdTeamPump' ||
        solo.mode === 'spacecraftThresholdChargeMana')
    ) {
      return renderEffect(solo, cardName);
    }
  }
  const conditionTemplate =
    ability.event !== undefined
      ? structuredTriggerPhrase(
          ability.event,
          ability.effects.length === 1 && ability.effects[0]?.kind === 'transformSelf',
        )
      : ability.condition === 'structured'
        ? ''
        : ability.condition === 'aPlayerTapsLandForMana' && ability.tappedLandIsNonbasic === true
          ? 'Whenever a player taps a nonbasic land for mana,'
          : ability.condition === 'youTapLandForMana' && ability.tappedLandSubtype !== undefined
            ? `Whenever you tap ${withArticle(ability.tappedLandSubtype)} for mana,`
            : ability.condition === 'beginningOfEndStep' && ability.interveningIf?.kind === 'notYourTurn'
              ? 'At the beginning of each end step,'
              : ability.condition === 'controlledLandEnters' && ability.landfallWithoutAbilityWord === true
                ? 'Whenever a land you control enters,'
                : ability.condition === 'enchantedPermanentLeavesBattlefield' && ability.ifHistoric === true
                  ? 'When enchanted permanent leaves the battlefield, if it was historic,'
                  : TRIGGER_PRINT_TEMPLATES[ability.condition];
  const bloodthirstGrant = ability.castCreatureSpellGainsBloodthirst;
  const printedCondition = isSacrificeSelfUnlessControllerPaysAbility(ability)
    ? 'When this land enters,'
    : isReturnAnotherCreatureOrSacrificeSelfAbility(ability)
      ? 'When this creature enters,'
      : ability.condition === 'selfBlocksCreature' && ability.blockedCreatureKeyword === 'flying'
        ? 'Whenever {name} blocks a creature with flying,'
        : ability.condition === 'creatureAttacksYouOrPlaneswalkerYouControl' &&
            ability.attackerExcludeKeyword !== undefined
          ? `Whenever a creature without ${KEYWORD_PRINT_NAMES[ability.attackerExcludeKeyword]} attacks you or a planeswalker you control,`
          : ability.condition === 'opponentDealtDamageBySpellOrPlaneswalkerYouControl' &&
              ability.damageSourceColors !== undefined
            ? `Whenever an opponent is dealt damage by ${withArticle(joinWithOr(ability.damageSourceColors.map((c) => COLOR_WORDS[c])))} instant or sorcery spell you control or by ${withArticle(joinWithOr(ability.damageSourceColors.map((c) => COLOR_WORDS[c])))} planeswalker you control,`
            : isControlledSubtypeAttacksTokenAbility(ability) ||
                isControlledSubtypeAttacksPumpAbility(ability)
              ? `Whenever ${withArticle(ability.attackingCreatureSubtype)} you control attacks,`
              : ability.enchantedControllerDrawStepAdditionalDraw === true
                ? "At the beginning of the draw step of enchanted creature's controller,"
                : ability.condition === 'beginningOfEachPlayersUpkeep' &&
                    ability.sacrificeEnchantedPermanentUnlessControllerPaysManaValue === true
                  ? "At the beginning of the upkeep of enchanted permanent's controller,"
                  : ability.condition === 'beginningOfEachPlayersUpkeep' &&
                      ability.triggeringPlayerIsEnchantedCreatureController === true
                    ? "At the beginning of the upkeep of enchanted creature's controller,"
                    : ability.condition === 'beginningOfEachPlayersUpkeep' &&
                        ability.printedEachUpkeep === true
                      ? 'At the beginning of each upkeep,'
                      : ability.condition === 'beginningOfEachPlayersUpkeep' &&
                          ability.triggeringPlayerIsOpponent === true
                        ? "At the beginning of each opponent's upkeep,"
                        : ability.condition === 'beginningOfEachPlayersUpkeep' &&
                            ability.triggeringPlayerIsChosenPlayer === true
                          ? "At the beginning of the chosen player's upkeep,"
                          : ability.condition === 'controlledLandSubtypeEnters' &&
                              ability.landSubtype !== undefined
                            ? conditionTemplate.replace('a {subtype}', withArticle(ability.landSubtype))
                            : ability.condition === 'youCastSpell' &&
                                ability.castFromGraveyardByAnyPlayer === true
                              ? 'Whenever a player casts a spell from a graveyard,'
                              : ability.condition === 'youCastSpell' && ability.castFromGraveyard === true
                                ? 'Whenever you cast a spell from your graveyard,'
                                : ability.condition === 'youCastSpell' &&
                                    ability.castOfChosenCreatureType === true
                                  ? 'Whenever you cast a spell of the chosen type,'
                                  : ability.condition === 'youCastSpell' &&
                                      ability.castSpellSubtype !== undefined
                                    ? `Whenever you cast ${withArticle(ability.castSpellSubtype)} spell,`
                                    : ability.condition === 'opponentDealtDamageByControlledSource' &&
                                        ability.damageSourceFilter !== undefined
                                      ? (() => {
                                          const colors = joinWithOr(
                                            ability.damageSourceFilter.colors.map(
                                              (color) => COLOR_WORDS[color],
                                            ),
                                          );
                                          const parts: string[] = [];
                                          if (ability.damageSourceFilter.instantOrSorcerySpells === true) {
                                            parts.push(
                                              `by ${articleForWord(colors)} ${colors} instant or sorcery spell you control`,
                                            );
                                          }
                                          if (ability.damageSourceFilter.planeswalkers === true) {
                                            parts.push(
                                              `by ${articleForWord(colors)} ${colors} planeswalker you control`,
                                            );
                                          }
                                          return `Whenever an opponent is dealt damage ${joinWithOr(parts)},`;
                                        })()
                                      : ability.condition === 'youCastSpell' &&
                                          ability.spellSharesChosenColors === true
                                        ? "Whenever you cast a spell, if it's at least one of the chosen colors,"
                                        : ability.condition === 'youCastSpell' &&
                                            ability.spellIsHistoric === true
                                          ? 'Whenever you cast a historic spell,'
                                          : ability.condition === 'youCastSpell' &&
                                              ability.spellWasKicked === true
                                            ? 'Whenever you cast a spell, if that spell was kicked,'
                                            : ability.condition === 'youCastSpell' &&
                                                ability.spellIsMulticolored === true
                                              ? 'Whenever you cast a multicolored spell,'
                                              : ability.condition === 'youCastSpell' &&
                                                  ability.spellColors !== undefined
                                                ? `Whenever you cast a spell that's ${joinWithOr(ability.spellColors.map((color) => COLOR_WORDS[color]))},`
                                                : ability.condition === 'selfDealsCombatDamageToPlayer' &&
                                                    ability.includesNoncombatDamage === true
                                                  ? ability.triggeringPlayerIsOpponent === true
                                                    ? 'Whenever {name} deals damage to an opponent,'
                                                    : 'Whenever {name} deals damage to a player,'
                                                  : ability.condition === 'selfEnters' &&
                                                      (ability.printedSourceReference === 'thisCreature' ||
                                                        ability.printedSourceReference ===
                                                          'cardNameBeforeCommaEnters' ||
                                                        ability.printedSourceReference ===
                                                          'thisEnchantment' ||
                                                        ability.printedSourceReference === 'thisAura' ||
                                                        ability.printedSourceReference === 'thisArtifact' ||
                                                        ability.printedSourceReference === 'thisVehicle' ||
                                                        ability.printedSourceReference === 'thisEquipment' ||
                                                        ability.printedSourceReference === 'thisSiege' ||
                                                        ability.printedSourceReference === 'thisLand' ||
                                                        ability.printedSourceReference === 'thisPermanent' ||
                                                        ability.printedSourceReference ===
                                                          'cardNameWithoutAlchemyPrefix' ||
                                                        ability.effects[0]?.kind ===
                                                          'animateLandWhileSourceOnBattlefield')
                                                    ? 'When {name} enters,'
                                                    : ability.condition === 'youCastSpell' &&
                                                        ability.spellIsColorless === true
                                                      ? 'Whenever you cast a colorless spell,'
                                                      : bloodthirstGrant === undefined
                                                        ? conditionTemplate
                                                        : `Whenever you cast ${withArticle(bloodthirstGrant.subtype)} creature spell,`;
  const sourceReference =
    ability.printedSourceReference === 'thisCreature'
      ? 'this creature'
      : ability.printedSourceReference === 'thisArtifact'
        ? 'this artifact'
        : ability.printedSourceReference === 'thisVehicle'
          ? 'this Vehicle'
          : ability.printedSourceReference === 'thisEquipment'
            ? 'this Equipment'
            : ability.printedSourceReference === 'thisEnchantment'
              ? 'this enchantment'
              : ability.printedSourceReference === 'thisAura'
                ? 'this Aura'
                : ability.printedSourceReference === 'thisSiege'
                  ? 'this Siege'
                  : ability.printedSourceReference === 'thisLand'
                    ? 'this land'
                    : ability.printedSourceReference === 'thisPermanent'
                      ? 'this permanent'
                      : ability.printedSourceReference === 'cardNameBeforeComma' ||
                          ability.printedSourceReference === 'cardNameBeforeCommaEnters'
                        ? cardName.slice(0, Math.max(0, cardName.indexOf(','))) || cardName
                        : ability.printedSourceReference === 'cardNameWithoutAlchemyPrefix'
                          ? cardName.replace(/^A-/u, '')
                          : ability.printedSourceReference === 'cardNameFirstWord'
                            ? (cardName.split(' ')[0] ?? cardName)
                            : ability.event?.kind === 'selfEntersOrYourUpkeep' && sourceKind === 'enchantment'
                              ? 'this Aura'
                              : cardName;
  const transformFaceName =
    ability.condition === 'selfTransformsInto' || ability.condition === 'selfEntersOrTransformsInto'
      ? (ability.transformsIntoName ?? cardName)
      : (ability.transformsIntoName ?? '{transformName}');
  const rawEventCondition =
    ability.condition === 'subtypeCreatureDealsDamageToYou' && ability.creatureSubtype !== undefined
      ? `Whenever ${withArticle(ability.creatureSubtype)} deals damage to you,`
      : ability.condition === 'selfAttacks' &&
          ability.printedSourceReference === 'cardNameBeforeComma' &&
          sourceReference.includes(' and ')
        ? `Whenever ${sourceReference} attack,`
        : printedCondition
            .replace('{name}', sourceReference)
            .replace('{subtype}', ability.creatureSubtype ?? '{subtype}')
            .replace('{transformName}', transformFaceName);
  const eventCondition =
    ability.printedWhen === true ? rawEventCondition.replace(/^Whenever /u, 'When ') : rawEventCondition;
  const conditionWithZone =
    ability.triggerZone === 'commandOrBattlefield'
      ? `${eventCondition} if ${sourceReference} is in the command zone or on the battlefield,`
      : eventCondition;
  const joined = (text: string): string =>
    ability.alsoWhenYouCastColorSpell !== undefined
      ? `${text.replace(/,$/u, '')} and whenever you cast a ${COLOR_WORDS[ability.alsoWhenYouCastColorSpell]} spell,`
      : ability.printedEntersOrPutIntoGraveyard === true
        ? `${text.replace(/,$/u, '')} or is put into a graveyard from the battlefield,`
        : ability.printedAlsoWhenSelfDies === true
          ? `${text.replace(/,$/u, '')} and when ${sourceKind === undefined ? sourceReference : `this ${sourceKind}`} dies,`
          : text;
  const condition = joined(
    ability.triggeringPlayerHandAtMost !== undefined
      ? `${conditionWithZone} if that player has ${numberWord(ability.triggeringPlayerHandAtMost)} or fewer cards in hand,`
      : ability.interveningIf === undefined
        ? conditionWithZone
        : ability.interveningIf.kind === 'selfCounterCountBelow' && ability.interveningIf.fewerThan === 1
          ? `${conditionWithZone} if ${sourceReference} has no ${counterName(ability.interveningIf.counter)} counters on it,`
          : ability.interveningIf.kind === 'selfIsRenowned' && ability.condition === 'selfAttacks'
            ? `${conditionWithZone} if it's renowned,`
            : ability.interveningIf.kind === 'hasMaxSpeed'
              ? `Max speed \u2014 ${conditionWithZone}`
              : ability.interveningIf.kind === 'duringYourTurn' &&
                  ability.triggerZone === 'graveyard' &&
                  ability.effects.some(
                    (e) => e.kind === 'wave22LegacyAction' && e.mode === 'grantSelfCastFromGraveyardThisTurn',
                  )
                ? `${conditionWithZone} if this card is in your graveyard and it's your turn,`
                : ability.interveningIf.kind === 'duringYourTurn' && conditionWithZone.endsWith(',')
                  ? `${conditionWithZone.slice(0, -1)} during your turn,`
                  : `${conditionWithZone} if ${conditionClause(ability.interveningIf, cardName)},`,
  );
  if (
    ability.effects.length === 1 &&
    ability.effects[0]?.kind === 'pareto42CreatureAndTriggerAction' &&
    ability.effects[0].mode === 'tamiyoThirdDrawTransform'
  ) {
    const [sentence = ''] = renderEffectList(ability.effects, cardName, sourceKind);
    return `When you draw your third card in a turn, ${lowercaseOpening(sentence)}`;
  }
  const achievement = achievementToken(ability);
  if (achievement !== null && eventCondition.startsWith('Whenever ')) {
    return `The first time ${eventCondition.slice('Whenever '.length)} create ${articleForWord(achievement.name)} ${achievement.name} token.`;
  }
  if (
    ability.printedAdditionalMana === true &&
    ability.effects.length === 1 &&
    ability.effects[0]?.kind === 'addMana' &&
    Array.isArray(ability.effects[0].produces) &&
    ability.effects[0].produces.length === 1
  ) {
    return `${condition} add an additional {${ability.effects[0].produces[0]!}}.`;
  }
  if (ability.spellSharesChosenColors === true) {
    return `${condition} you gain 1 life for each of the chosen colors it is.`;
  }
  if (bloodthirstGrant !== undefined)
    return `${condition} it gains bloodthirst ${String(bloodthirstGrant.count)}.`;
  if (ability.opponentMaySacrificeCreatureThenTapAndCounterSelf === true) {
    return 'At the beginning of each combat, any opponent may sacrifice a creature of their choice. If a player does, tap this creature and put a +1/+1 counter on it.';
  }
  const sourcePowerPump = ability.effects[0];
  if (
    ability.condition === 'selfAttacks' &&
    ability.effects.length === 1 &&
    sourcePowerPump?.kind === 'pumpUntilEndOfTurn' &&
    !isLiteralAmount(sourcePowerPump.power) &&
    sourcePowerPump.power.kind === 'triggeringCreaturePower' &&
    !isLiteralAmount(sourcePowerPump.toughness) &&
    sourcePowerPump.toughness.kind === 'triggeringCreaturePower' &&
    sourcePowerPump.scope === 'permanentsYouControl' &&
    canonicalJson(sourcePowerPump.scopeFilter) === '{"cardTypes":["creature"]}' &&
    sourcePowerPump.excludeReferent === true &&
    sourcePowerPump.target.kind === 'noTarget'
  ) {
    return `${condition} each other creature you control gets +X/+X until end of turn, where X is this creature's power.`;
  }
  const extraDraw = ability.effects[0];
  if (
    ability.condition === 'beginningOfEachPlayersDrawStep' &&
    ability.effects.length === 1 &&
    extraDraw?.kind === 'drawCards' &&
    extraDraw.count === 1 &&
    extraDraw.target.kind === 'triggeringPlayer'
  ) {
    return `${condition} that player draws an additional card.`;
  }
  const tapHost = ability.effects[0];
  if (
    ability.interveningIf?.kind === 'enchantedCreatureUntapped' &&
    ability.effects.length === 1 &&
    tapHost?.kind === 'tapPermanent' &&
    tapHost.target.kind === 'enchantedCreature' &&
    tapHost.scope === undefined &&
    tapHost.doesNotUntap !== true
  ) {
    return `${condition} tap it.`;
  }
  // Hot Soup's "destroy it" and Avarice Amulet's "this Equipment": printed
  // pronoun and noun that no generic effect phrase can know on its own.
  const equippedEffect = ability.effects[0];
  if (
    ability.effects.length === 1 &&
    ability.condition === 'subtypeCreatureDealsDamageToYou' &&
    equippedEffect?.kind === 'destroyPermanent' &&
    equippedEffect.target.kind === 'triggeringCreature' &&
    equippedEffect.scope === undefined
  ) {
    return `${condition} destroy it.`;
  }
  if (
    ability.effects.length === 1 &&
    ability.condition === 'equippedCreatureIsDealtDamage' &&
    equippedEffect?.kind === 'destroyPermanent' &&
    equippedEffect.target.kind === 'equippedCreature' &&
    equippedEffect.scope === undefined
  ) {
    return `${condition} destroy it.`;
  }
  if (
    ability.condition === 'equippedCreatureDies' &&
    ability.equippedCreatureSubtype !== undefined &&
    ability.effects.length > 0
  ) {
    const body = renderEffectList(ability.effects, cardName, sourceKind).join(' ');
    return `${condition} if it was ${withArticle(ability.equippedCreatureSubtype)}, ${lowercaseOpening(body)}`;
  }
  if (
    ability.effects.length === 1 &&
    ability.condition === 'equippedCreatureDies' &&
    equippedEffect?.kind === 'targetPlayerGainsControlOfSelfPermanent' &&
    equippedEffect.target.kind === 'targetOpponent'
  ) {
    return `${condition} target opponent gains control of this Equipment.`;
  }
  if (isControlledSubtypeAttacksPumpAbility(ability)) {
    const pump = ability.effects[0];
    const signed = (n: number): string => (n < 0 ? `-${-n}` : `+${n}`);
    return `${condition} it gets ${signed(pump.power)}/${signed(pump.toughness)} until end of turn.`;
  }
  const biteTarget = ability.effects[0];
  if (isLinkedBiteBackAbility(ability) && biteTarget?.kind === 'dealDamage') {
    return `${condition} you may have it deal damage equal to its power to ${targetPhrase(biteTarget.target)}. If you do, that creature deals damage equal to its power to this creature.`;
  }
  const wave17eFirstEffect = ability.effects[0];
  if (
    ability.optional === true &&
    ability.condition === 'structured' &&
    ability.event?.kind === 'casts' &&
    ability.event.duringOpponentsTurn === true &&
    ability.effects.length === 1 &&
    wave17eFirstEffect?.kind === 'pumpUntilEndOfTurn' &&
    isLiteralAmount(wave17eFirstEffect.power) &&
    isLiteralAmount(wave17eFirstEffect.toughness)
  ) {
    const signed = (n: number): string => (n < 0 ? `-${-n}` : `+${n}`);
    return `${condition} you may have ${targetPhrase(wave17eFirstEffect.target)} get ${signed(wave17eFirstEffect.power)}/${signed(wave17eFirstEffect.toughness)} until end of turn.`;
  }
  if (isOptionalDrawThenDiscardAbility(ability)) {
    return `${condition} you may draw a card. If you do, discard a card.`;
  }
  if (isOptionalDiscardThenDrawAbility(ability)) {
    return `${condition} you may discard a card. If you do, draw a card.`;
  }
  if (isExtortAbility(ability)) {
    return 'Extort (Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain that much life.)';
  }
  if (
    ability.condition === 'structured' &&
    ability.event?.kind === 'tapsForMana' &&
    ability.event.basicOnly === true &&
    ability.event.chosenColorMana === true &&
    ability.effects.length === 1 &&
    wave17eFirstEffect?.kind === 'addManaOfChosenColor'
  ) {
    return `${condition} its controller adds an additional one mana of that color.`;
  }
  if (
    ability.condition === 'structured' &&
    ability.event?.kind === 'tapsForMana' &&
    ability.effects.length === 1 &&
    wave17eFirstEffect?.kind === 'addMana' &&
    isStaticManaProduces(wave17eFirstEffect.produces) &&
    isLiteralAmount(wave17eFirstEffect.amount)
  ) {
    const symbols = wave17eFirstEffect.produces
      .map((color) => `{${color}}`)
      .join('')
      .repeat(Number(wave17eFirstEffect.amount));
    return `${condition} add an additional ${symbols}.`;
  }
  if (ability.optionalControllerPayment !== undefined && ability.effects[0]?.kind === 'discardCards') {
    const effect = ability.effects[0];
    if (effect.target.kind !== 'targetPlayer')
      throw new Error('paid optional trigger lost its discard payload');
    return `${condition} you may pay ${formatManaCost(ability.optionalControllerPayment.cost)}. If you do, target player discards a card.`;
  }
  const deathGrowth = ability.effects[0];
  if (
    ability.condition === 'controlledCreatureDies' &&
    ability.effects.length === 1 &&
    deathGrowth?.kind === 'putCounters' &&
    deathGrowth.counter === 'plusOnePlusOne' &&
    !isLiteralAmount(deathGrowth.count) &&
    deathGrowth.count.kind === 'triggeringCreaturePower' &&
    deathGrowth.target.kind === 'targetCreatureYouControl'
  ) {
    return `${condition} put X +1/+1 counters on target creature you control, where X is the power of the creature that died.`;
  }
  const returnAura = ability.effects[0];
  if (
    ability.condition === 'enchantedCreatureDies' &&
    ability.targetChooser === 'triggeringPlayer' &&
    ability.effects.length === 1 &&
    returnAura?.kind === 'returnSourceAuraAttached'
  ) {
    return `${condition} its controller chooses target creature one of their opponents controls. Return this card from its owner's graveyard to the battlefield attached to that creature.`;
  }
  if (isCounterTriggeringSpellOrAbilityAbility(ability)) {
    const clause = ability.counterTriggeringSpellOrAbilityUnless;
    if (clause.spellsOnly === true && clause.discardCards !== undefined) {
      const noun = clause.discardCards === 1 ? 'a card' : `${numberWord(clause.discardCards)} cards`;
      return `Whenever this creature becomes the target of a spell an opponent controls, counter that spell unless its controller discards ${noun}.`;
    }
    return `${condition} counter that spell or ability unless its controller pays ${formatManaCost(clause.cost)}.`;
  }
  if (ability.maySacrificeSelf === true) {
    const body = ability.effects.map((e) => renderEffect(e, cardName, NOTHING_SAID, sourceKind)).join(' ');
    const lowered = body.length > 0 ? `${body[0]!.toLowerCase()}${body.slice(1)}` : body;
    return `${condition} you may sacrifice it. If you do, ${lowered}`;
  }
  if (isSacrificeSelfUnlessControllerPaysAbility(ability)) {
    return `${condition} sacrifice it unless you pay ${formatManaCost(ability.sacrificeSelfUnlessControllerPays.cost)}.`;
  }
  if (ability.sacrificeEnchantedPermanentUnlessControllerPaysManaValue === true) {
    return `${condition} that player sacrifices it unless they pay {X}, where X is its mana value.`;
  }
  if (isEnchantedLandBecomesTappedMillAbility(ability)) {
    return `${condition} its controller mills three cards.`;
  }
  if (isControlledCreatureCombatDamageCountersAbility(ability)) {
    return `${condition} put that many +1/+1 counters on it.`;
  }
  if (isReturnAnotherCreatureOrSacrificeSelfAbility(ability)) {
    return `${condition} sacrifice it unless you return another creature you control to its owner's hand.`;
  }
  const attackEffect = ability.effects[0];
  if (
    ability.event?.kind === 'crewsVehicle' &&
    ability.effects.length === 1 &&
    attackEffect?.kind === 'pumpUntilEndOfTurn' &&
    attackEffect.target.kind === 'triggeringCreature' &&
    isLiteralAmount(attackEffect.power) &&
    isLiteralAmount(attackEffect.toughness)
  ) {
    return `${condition} that Vehicle gets ${formatPtDelta(attackEffect.power, attackEffect.toughness)} until end of turn.`;
  }
  if (
    ability.condition === 'creatureAttacksYouOrPlaneswalkerYouControl' &&
    ability.effects.length === 1 &&
    attackEffect?.kind === 'putCounters' &&
    attackEffect.count === 1 &&
    attackEffect.target.kind === 'selfCreature'
  ) {
    return `${condition} put ${counterPhrase(attackEffect.counter, 1)} on ${sourceReference}.`;
  }
  if (
    ability.condition === 'creatureAttacksYouOrPlaneswalkerYouControl' &&
    ability.effects.length === 1 &&
    attackEffect?.kind === 'loseLife' &&
    attackEffect.amount === 1 &&
    attackEffect.target.kind === 'triggeringPlayer'
  ) {
    return `${condition} that creature's controller loses 1 life.`;
  }
  if (
    ability.condition === 'selfAttacksAlone' &&
    ability.effects.length === 1 &&
    attackEffect?.kind === 'sacrificePermanent' &&
    attackEffect.target.kind === 'triggeringPlayer' &&
    (attackEffect.count ?? 1) === 1 &&
    attackEffect.players === undefined &&
    attackEffect.filter?.cardTypes?.length === 1 &&
    attackEffect.filter.cardTypes[0] === 'creature' &&
    Object.keys(attackEffect.filter).length === 1
  ) {
    return `${condition} defending player sacrifices a creature of their choice.`;
  }
  const damageEffect = ability.effects[0];
  if (
    ability.condition === 'selfTransformsInto' &&
    ability.effects.length === 1 &&
    damageEffect?.kind === 'dealDamageToTargetAndControlledCreature'
  ) {
    const first = isLiteralAmount(damageEffect.amount) ? String(damageEffect.amount) : 'X';
    const second = isLiteralAmount(damageEffect.creatureAmount) ? String(damageEffect.creatureAmount) : 'X';
    const recipient =
      damageEffect.opponentPlayerOrPlaneswalkerOnly === true
        ? 'target opponent or planeswalker'
        : 'target player or planeswalker';
    return `${condition} it deals ${first} damage to ${recipient} and ${second} damage to up to one target creature that player or that planeswalker's controller controls.`;
  }
  if (
    ability.event?.kind === 'damageReceived' &&
    !ability.optional &&
    ability.effects.length === 1 &&
    damageEffect?.kind === 'dealDamage' &&
    typeof damageEffect.amount !== 'number' &&
    damageEffect.amount.kind === 'triggeringDamageAmount' &&
    Object.keys(damageEffect).every((key) =>
      ['kind', 'amount', 'target', 'opponentPlayerOrPlaneswalkerOnly'].includes(key),
    ) &&
    Object.keys(damageEffect.target).length === 1 &&
    ['anyTarget', 'noTarget', 'targetPlayerOrPlaneswalker'].includes(damageEffect.target.kind)
  ) {
    const target =
      damageEffect.target.kind === 'noTarget'
        ? 'you'
        : damageEffect.target.kind === 'anyTarget'
          ? 'any target'
          : damageEffect.opponentPlayerOrPlaneswalkerOnly
            ? 'target opponent or planeswalker'
            : 'target player or planeswalker';
    return `${condition} it deals that much damage to ${target}.`;
  }
  if (
    ability.condition === 'selfIsDealtDamage' &&
    ability.effects.length === 1 &&
    damageEffect?.kind === 'dealDamage' &&
    typeof damageEffect.amount !== 'number' &&
    damageEffect.amount.kind === 'triggeringDamageAmount' &&
    damageEffect.target.kind === 'chosenPlayer'
  ) {
    return `${condition} it deals that much damage to the chosen player.`;
  }
  const millEffect = ability.effects[0];
  if (
    (ability.condition === 'selfDealsCombatDamageToPlayer' ||
      (ability.event?.kind === 'damageReceived' && ability.event.perSource === true)) &&
    ability.effects.length === 1 &&
    millEffect?.kind === 'millCards' &&
    typeof millEffect.count !== 'number' &&
    millEffect.count.kind === 'triggeringDamageAmount' &&
    millEffect.target.kind === 'triggeringPlayer'
  ) {
    const subject = ability.event?.kind === 'damageReceived' ? "that source's controller" : 'that player';
    return `${condition} ${subject} mills that many cards.`;
  }
  const selfEventDamagePronoun =
    (((ability.condition === 'selfEnters' || ability.condition === 'selfDies') &&
      ability.printedSourceReference === 'thisCreature') ||
      (ability.condition === 'selfSacrificed' && ability.printedSourceReference === 'thisAura')) &&
    (ability.interveningIf === undefined ||
      ability.interveningIf.kind === 'sourceKicked' ||
      ability.interveningIf.kind === 'manaColorSpent') &&
    ability.effects.length === 1 &&
    damageEffect?.kind === 'dealDamage' &&
    ['anyTarget', 'targetCreature', 'targetCreatureOpponentControls'].includes(damageEffect.target.kind) &&
    damageEffect.scope === undefined &&
    damageEffect.players === undefined &&
    damageEffect.division === undefined;
  const effectSourceName =
    ability.effects[0]?.kind === 'flipCoin' || selfEventDamagePronoun
      ? 'it'
      : ability.triggerZone === 'graveyard'
        ? 'this card'
        : sourceReference;
  if (isOptionalCreateTokenThenPutSelfCounterAbility(ability)) {
    const [first, second] = renderEffectList(ability.effects, effectSourceName, sourceKind);
    return `${condition} ${mayClause(first!, effectSourceName)} If you do, ${asClause(second!, effectSourceName)}`;
  }
  if (isOptionalDrainPairAbility(ability)) {
    const [first, second] = renderEffectList(ability.effects, effectSourceName, sourceKind);
    const paid =
      ability.optionalControllerPayment === undefined
        ? ''
        : `you may pay ${formatManaCost(ability.optionalControllerPayment.cost)}. If you do, `;
    if (second === undefined) {
      return `${condition} ${paid}${asClause(first!, effectSourceName)}`;
    }
    return `${condition} ${paid}${asClause(first!, effectSourceName).replace(/\.$/u, '')} and ${asClause(second, effectSourceName)}`;
  }
  // CR 700.2 on a trigger (mtg-lab #145): the condition, then the bullet
  // block a modal spell prints, each mode rendered as its own effect list.
  if (ability.modes !== undefined) {
    const modePhrase =
      ability.chooseOneNotYetChosen === true
        ? "choose one that hasn't been chosen"
        : ability.modeRange === undefined
          ? 'choose one'
          : ability.modeRange.min === 0
            ? `choose up to ${numberWord(ability.modeRange.max)}`
            : ability.modeRange.min === 2
              ? 'choose two'
              : ability.modeRange.max === 2
                ? 'choose one or both'
                : 'choose one or more';
    const heading = `${condition} ${modePhrase} —`;
    return [
      heading,
      ...ability.modes.map(
        (mode) =>
          `• ${mode.flavorWord !== undefined ? `${mode.flavorWord} — ` : ''}${renderEffectList(mode.effects, effectSourceName, sourceKind).join(' ')}`,
      ),
    ].join('\n');
  }
  const [first, ...unlinkedRest] = renderEffectList(ability.effects, effectSourceName, sourceKind, cardName);
  // Current Oracle carries the opponent named by the intervening-if clause
  // forward with singular "they". Other triggering-player templates still
  // use "that player" because their event clause, not this predicate, is the
  // antecedent.
  const firstWithRetainedPlayerPronoun =
    ability.triggeringPlayerIsOpponent === true && ability.triggeringPlayerHandAtMost !== undefined
      ? first?.replace(/^That player loses\b/u, 'They lose')
      : ability.event?.kind === 'blocks' && ability.event.subject.self !== true
        ? first?.replace(/^That player\b/u, "That creature's controller")
        : ability.event?.kind === 'damageReceived' && ability.event.perSource === true
          ? first?.replace(/^That player\b/u, "That source's controller")
          : first;
  const openingEffect = ability.effects[0];
  const attackCountSelfPump =
    ability.condition === 'selfAttacks' &&
    openingEffect?.kind === 'pumpUntilEndOfTurn' &&
    openingEffect.target.kind === 'selfCreature' &&
    [openingEffect.power, openingEffect.toughness].some((amount) => {
      if (isLiteralAmount(amount)) return false;
      const tally = isRateAmount(amount) ? amount.each : amount;
      return tally.kind === 'countMatching' && tally.combat === 'attacking';
    });
  const attackLiteralSelfPump =
    (ability.condition === 'selfAttacks' || ability.condition === 'selfBecomesUntapped') &&
    ability.printedSourceReference === 'thisCreature' &&
    ability.interveningIf === undefined &&
    ability.effects.length === 1 &&
    openingEffect?.kind === 'pumpUntilEndOfTurn' &&
    openingEffect.target.kind === 'selfCreature' &&
    openingEffect.keyword === undefined &&
    isLiteralAmount(openingEffect.power) &&
    isLiteralAmount(openingEffect.toughness);
  const firstWithSourcePronoun =
    attackCountSelfPump || attackLiteralSelfPump
      ? firstWithRetainedPlayerPronoun?.replace(/^This creature gets\b/u, 'It gets')
      : ability.condition === 'selfEnters' &&
          ability.interveningIf?.kind === 'tributeNotPaid' &&
          (openingEffect?.kind === 'pumpUntilEndOfTurn' ||
            openingEffect?.kind === 'grantKeywordUntilEndOfTurn') &&
          openingEffect.target.kind === 'selfCreature'
        ? firstWithRetainedPlayerPronoun?.replace(/^This creature (gets|gains)\b/u, 'It $1')
        : ability.condition === 'selfDies' &&
            ability.printedSourceReference === 'thisCreature' &&
            openingEffect?.kind === 'returnDepartedSourceToOwnerHand'
          ? firstWithRetainedPlayerPronoun?.replace(/^Return this creature\b/u, 'Return it')
          : ability.condition === 'selfPutIntoGraveyardFromBattlefield' &&
              ability.printedSourceReference === 'thisArtifact' &&
              openingEffect?.kind === 'returnDepartedSourceToOwnerHand'
            ? firstWithRetainedPlayerPronoun?.replace(/^Return this artifact\b/u, 'Return it')
            : ability.condition === 'selfBecomesTarget' &&
                ability.printedSourceReference === 'thisCreature' &&
                openingEffect?.kind === 'sacrificeSelf' &&
                openingEffect.target.kind === 'selfCreature'
              ? 'Sacrifice it.'
              : openingEffect !== undefined &&
                  hasTarget(openingEffect) &&
                  openingEffect.target.kind === 'selfPermanent' &&
                  ability.printedSourceReference !== undefined
                ? firstWithRetainedPlayerPronoun?.replace(
                    new RegExp(`^Return ${sourceReference.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\b`, 'u'),
                    'Return it',
                  )
                : ability.printedSourceReference === 'cardNameBeforeComma' &&
                    openingEffect !== undefined &&
                    hasTarget(openingEffect) &&
                    openingEffect.target.kind === 'selfCreature'
                  ? firstWithRetainedPlayerPronoun?.replace(/\b[Tt]his creature\b/gu, sourceReference)
                  : firstWithRetainedPlayerPronoun;
  const firstEffectTarget =
    openingEffect !== undefined && hasTarget(openingEffect) ? openingEffect.target.kind : null;
  const rest = unlinkedRest.map((sentence, index) => {
    const effect = ability.effects[index + 1];
    const repeatsSelfCreature =
      firstEffectTarget === 'selfCreature' &&
      effect !== undefined &&
      hasTarget(effect) &&
      effect.target.kind === 'selfCreature';
    return repeatsSelfCreature
      ? sentence.replace(/^This creature\b/u, 'It').replace(/\bthis creature\b/gu, 'it')
      : sentence;
  });
  const clause =
    ability.optional === true && ability.optionalControllerPayment === undefined ? mayClause : asClause;
  const firstEffect = ability.effects[0];
  const repeatedSource =
    firstEffect?.kind === 'dealDamage'
      ? `${damageSourcePhrase(firstEffect, effectSourceName, sourceKind)} `
      : undefined;
  const firstWithPronoun =
    firstWithSourcePronoun !== undefined &&
    (printedCondition.includes('{name}') || ability.condition === 'selfIsCycled') &&
    firstEffect?.kind === 'dealDamage' &&
    (ability.condition === 'selfIsCycled' ||
      ability.printedLandEntryStyle === 'sourcePronoun' ||
      firstEffect.players !== undefined ||
      firstEffect.target.kind === 'noTarget' ||
      firstEffect.division !== undefined) &&
    repeatedSource !== undefined
      ? `It ${firstWithSourcePronoun.slice(repeatedSource.length)}`
      : firstWithSourcePronoun;
  const opening = firstWithPronoun === undefined ? '' : clause(firstWithPronoun, effectSourceName);
  const reminder = [
    ...(ability.printedLandEntryStyle !== 'reminder'
      ? []
      : firstEffect?.kind === 'scry'
        ? ['(Look at the top card of your library. You may put that card on the bottom.)']
        : ['(Look at the top card of your library. You may put it into your graveyard.)']),
    ...(ability.printedHistoricReminder === true
      ? ['(Artifacts, legendaries, and Sagas are historic.)']
      : []),
  ];
  if (ability.printedKeyword === 'fabricate') {
    const counters = ability.effects[0];
    const token = ability.declinedEffects?.[0];
    if (
      counters?.kind !== 'putCounters' ||
      token?.kind !== 'createToken' ||
      typeof counters.count !== 'number'
    ) {
      throw new Error('fabricate lost its counter or token payload');
    }
    const n = counters.count;
    const counterText = n === 1 ? 'a +1/+1 counter' : `${numberWord(n)} +1/+1 counters`;
    const tokenText =
      n === 1
        ? 'a 1/1 colorless Servo artifact creature token'
        : `${numberWord(n)} 1/1 colorless Servo artifact creature tokens`;
    return `Fabricate ${String(n)} (When this creature enters, put ${counterText} on it or create ${tokenText}.)`;
  }
  const [declinedFirst, ...declinedRest] =
    ability.declinedEffects === undefined
      ? []
      : renderEffectList(ability.declinedEffects, effectSourceName, sourceKind);
  const declined =
    declinedFirst === undefined
      ? []
      : [`If you don't, ${asClause(declinedFirst, effectSourceName)}`, ...declinedRest];
  const spoken =
    ability.declinedEffects === undefined ? opening : opening.replace(/ on this creature\.$/u, ' on it.');
  const paid =
    ability.optionalControllerPayment !== undefined
      ? ability.optionalControllerPayment.payLife !== undefined
        ? `you may pay ${String(ability.optionalControllerPayment.payLife)} life. If you do, `
        : `you may pay ${formatManaCost(ability.optionalControllerPayment.cost)}. If you do, `
      : ability.optionalControllerDiscard !== undefined
        ? 'you may discard a card. If you do, '
        : ability.optionalSacrificeSelf === true
          ? `you may sacrifice ${effectSourceName}. If you do, `
          : '';
  const onceEachTurn =
    ability.triggerOnceEachTurn === true ? ['This ability triggers only once each turn.'] : [];
  return [`${condition} ${paid}${spoken}`, ...rest, ...declined, ...onceEachTurn, ...reminder].join(' ');
}

/** Printed English for a CR 603.8 condition that reads current battlefield state. */
function renderStateTriggeredAbility(
  ability: StateTriggeredAbility,
  cardName: string,
  sourceKind?: CardKind,
): string {
  const condition = ability.condition;
  const [first, ...rest] = renderEffectList(ability.effects, cardName, sourceKind);
  const opening = first === undefined ? '' : asClause(first, cardName);
  if (condition.kind === 'selfLoyaltyAtMost') {
    const shortName = cardName.split(' ')[0] ?? cardName;
    const action =
      ability.effects.length === 1 && ability.effects[0]?.kind === 'transformSelf'
        ? 'transform him.'
        : opening;
    return [
      `When ${shortName} has ${numberWord(condition.count)} or fewer loyalty counters on him, ${action}`,
      ...rest,
    ].join(' ');
  }
  if (condition.kind === 'selfCountersAtLeast') {
    const noun =
      sourceKind === 'artifact'
        ? 'this artifact'
        : sourceKind === 'enchantment'
          ? 'this enchantment'
          : sourceKind === 'creature'
            ? 'this creature'
            : 'this permanent';
    return [
      `When ${noun} has ${numberWord(condition.count)} or more ${counterName(condition.counter)} counters on it, ${opening}`,
      ...rest,
    ].join(' ');
  }
  if (condition.kind === 'controllerIsNotOwner') {
    return [`When a player other than this creature's owner controls it, ${opening}`, ...rest].join(' ');
  }
  return [
    `When you control no permanents with ${counterName(condition.counter)} counters on them, ${opening}`,
    ...rest,
  ].join(' ');
}

/**
 * The printed cost of an activated ability, up to but not including the colon.
 *
 * Magic prints the mana symbols first and every other cost after them, in
 * comma-separated order: `{1}{R}, {T}, Sacrifice Bomb Bag`. A free ability
 * prints only `{T}`, because `{0}, {T}` is not something a card says —
 * `formatManaCost` renders an empty cost as `{0}`, which is right at the top of
 * a card and wrong in the middle of a cost line. A cost that is none of the
 * three cannot be printed at all, so it falls back to `{0}`; `checkAbilities`
 * refuses that card as `ABILITY_COST_INVALID` before it can reach a face, since
 * a free repeatable ability is not a card.
 *
 * The sacrifice names the card rather than saying "this artifact", so the
 * caller's name slot fills it: a printed card reads "Sacrifice Bomb Bag" and
 * the Forge transpiler, which renders with `CARDNAME`, gets the spelling
 * `res/cardsfolder` uses.
 *
 * `sacrificeOther` is its own clause after that one, never a wider spelling of
 * it: they are two payments, and a chest that ate a Key and itself prints both.
 * A cost that prints no clause here is a cost the card charges and its own text
 * does not name, which is the one failure a renderer over a checked vocabulary
 * is here to make impossible.
 *
 * `discard` prints last, which is where Magic puts it on every card that has
 * both ("{1}, Sacrifice a creature, Discard a card"). The clause names no card,
 * because CR 701.8a lets the paying player choose any of theirs and the cost
 * has no filter field to print (`ability-shape.ts`).
 *
 * The mana clause is printed when the cost has an `{X}` even though its mana
 * value is zero, because `manaValue` counts X as nothing (CR 202.3b, X is 0
 * everywhere but the stack) and Silklash Spider's `{X}{G}{G}` would otherwise
 * lose the one symbol that says what the player announces. `formatManaCost`
 * puts the `{X}` first, which is where a card prints it.
 */
function activationCostText(
  cost: ActivationCost,
  cardName: string,
  activationZone?: 'graveyard' | 'hand',
): string {
  const parts: string[] = [];
  if (manaValue(cost.mana) > 0 || cost.mana.hasX || cost.snowMana !== undefined) {
    const manaStr = manaValue(cost.mana) > 0 || cost.mana.hasX ? activationManaCostText(cost) : '';
    const snowStr = cost.snowMana !== undefined ? '{S}'.repeat(cost.snowMana) : '';
    parts.push(`${manaStr}${snowStr}`);
  }
  if (cost.tapSelf) parts.push('{T}');
  if (cost.untapSelf === true) parts.push('{Q}');
  if (cost.payLife !== undefined) parts.push(`Pay ${String(cost.payLife)} life`);
  if (cost.payEnergy !== undefined) {
    parts.push(
      `Pay ${cost.payEnergy <= 5 ? '{E}'.repeat(cost.payEnergy) : `${numberWord(cost.payEnergy)} {E}`}`,
    );
  }
  if (cost.tapMatching !== undefined) parts.push(tapMatchingText(cost.tapMatching));
  if (cost.tapXMatching !== undefined) {
    parts.push(`Tap X untapped ${scopeNoun(cost.tapXMatching.filter, true)} you control`);
  }
  if (cost.sacrificeXMatching !== undefined) {
    const other = cost.sacrificeXMatching.excludeSource === true ? 'other ' : '';
    parts.push(`Sacrifice X ${other}${scopeNoun(cost.sacrificeXMatching.filter, true)}`);
  }
  if (cost.removeCounter !== undefined) {
    parts.push(
      `Remove ${counterPhrase(cost.removeCounter.counter, cost.removeCounter.count)} from ${cardName}${cost.sacrificeSelf ? ' and sacrifice it' : ''}`,
    );
  }
  if (cost.removeAllCounters !== undefined) {
    parts.push(`Remove all ${counterName(cost.removeAllCounters)} counters from ${cardName}`);
  }
  if (cost.removeAnyNumberCounters !== undefined) {
    parts.push(`Remove any number of ${counterName(cost.removeAnyNumberCounters)} counters from ${cardName}`);
  }
  if (cost.removeCounterFromControlledCreature !== undefined) {
    const where =
      cost.removeCounterFromControlledCreature.fromAmong === true
        ? 'from among creatures you control'
        : cost.removeCounterFromControlledCreature.excludeSource === true
          ? 'from another creature you control'
          : 'from a creature you control';
    parts.push(
      `Remove ${counterPhrase(cost.removeCounterFromControlledCreature.counter, cost.removeCounterFromControlledCreature.count)} ${where}`,
    );
  }
  if (cost.removeOneOrMoreCounters !== undefined) {
    const where =
      cost.removeOneOrMoreCounters.from === 'self' ? `from ${cardName}` : 'from among creatures you control';
    parts.push(
      cost.removeOneOrMoreCounters.printedAsX === true
        ? `Remove X ${counterName(cost.removeOneOrMoreCounters.counter)} counters ${where}`
        : `Remove one or more ${counterPhrase(cost.removeOneOrMoreCounters.counter, 2).replace(/^two /u, '')} ${where}`,
    );
  }
  if (cost.discardHand === true) parts.push('Discard your hand');
  if (cost.returnLandSubtypeToHand !== undefined) {
    parts.push(`Return ${withArticle(cost.returnLandSubtypeToHand)} you control to its owner's hand`);
  }
  if (cost.putCounterOnSelf !== undefined) {
    parts.push(
      `Put ${counterPhrase(cost.putCounterOnSelf.counter, cost.putCounterOnSelf.count)} on ${cardName}`,
    );
  }
  if (cost.removeXCountersFromControlledCreatures !== undefined) {
    parts.push('Remove X +1/+1 counters from among creatures you control');
  }
  if (cost.returnControlledPermanentsToHand !== undefined) {
    const count =
      cost.returnControlledPermanentsToHand.count === 1
        ? cost.returnControlledPermanentsToHand.tappedOnly === true
          ? 'a tapped'
          : articleForWord(cost.returnControlledPermanentsToHand.cardType)
        : `${numberWord(cost.returnControlledPermanentsToHand.count)}${cost.returnControlledPermanentsToHand.tappedOnly === true ? ' tapped' : ''}`;
    const noun =
      cost.returnControlledPermanentsToHand.count === 1
        ? cost.returnControlledPermanentsToHand.cardType
        : englishPlural(cost.returnControlledPermanentsToHand.cardType);
    parts.push(`Return ${count} ${noun} you control to its owner's hand`);
  }
  if (cost.payLifeEqualCommanderColors === true) {
    parts.push("Pay life equal to the number of colors in your commanders' color identity");
  }
  if (cost.sacrificeAllLands === true) {
    parts.push('Sacrifice all lands you control');
  }
  if (cost.sacrificeSelfAndMatching !== undefined) {
    const sub = sacrificeMatchingText(cost.sacrificeSelfAndMatching).replace(/^Sacrifice /u, '');
    parts.push(`Sacrifice ${cardName} and ${sub}`);
  }
  if (cost.sacrificeSelf && cost.removeCounter === undefined) parts.push(`Sacrifice ${cardName}`);
  if (cost.discardSelf) parts.push('Discard this card');
  if (cost.exileSelf) {
    parts.push(activationZone === 'graveyard' ? 'Exile this card from your graveyard' : `Exile ${cardName}`);
  }
  if (cost.returnSelfToOwnerHand === true) {
    parts.push(`Return ${cardName} to its owner's hand`);
  }
  if (cost.putCardFromHandOnTopOfLibrary === true) {
    parts.push('Put a card from your hand on top of your library');
  }
  if (cost.exileControlledInstantOrSorcerySpell === true) {
    parts.push('Exile an instant or sorcery spell you control');
  }
  if (cost.exileFromGraveyard !== undefined) {
    parts.push(exileFromGraveyardCostText(cost.exileFromGraveyard));
  }
  if (cost.sacrificeOther !== undefined) parts.push(sacrificeOtherText(cost.sacrificeOther));
  if (cost.sacrificeMatching !== undefined) parts.push(sacrificeMatchingText(cost.sacrificeMatching));
  if (cost.sacrificeLandSubtypePair !== undefined) {
    parts.push(
      `Sacrifice ${withArticle(cost.sacrificeLandSubtypePair[0])} and ${withArticle(cost.sacrificeLandSubtypePair[1])}`,
    );
  }
  if (cost.discard !== undefined) {
    parts.push(
      `${discardCostText(cost.discard, cost.discardFilter)}${cost.discardRandom === true ? ' at random' : ''}`,
    );
  }
  if (cost.discardMatching !== undefined) parts.push('Discard two nonland cards with the same name');
  if (cost.discardCardWithManaValueX === true) parts.push('Discard a card with mana value X');
  if (cost.discardX === true) parts.push('Discard X cards');
  if (cost.millSelf !== undefined) {
    parts.push(cost.millSelf === 1 ? 'Mill a card' : `Mill ${numberWord(cost.millSelf)} cards`);
  }
  if (cost.exileCreatureFromGraveyardAndPayManaCost === true) {
    parts.push('Exile a creature card from your graveyard and pay its mana cost');
  }
  if (cost.exertSelf === true) {
    parts.push(`Exert ${cardName}`);
  }
  return parts.length === 0 ? activationManaCostText(cost) : parts.join(', ');
}

/** Printed mana clause for an activation, preserving an audited source order when present. */
function activationManaCostText(cost: ActivationCost): string {
  if (cost.printedManaPips === undefined) return formatManaCost(cost.mana);
  const x = cost.mana.hasX ? ['{X}'] : [];
  const generic = cost.mana.generic > 0 ? [`{${String(cost.mana.generic)}}`] : [];
  const fixed = cost.printedManaPips.map((pip) => `{${pip}}`);
  return [...x, ...generic, ...fixed].join('');
}

/**
 * `Sacrifice a Key`, `Sacrifice two Keys`.
 *
 * One is an article and not a numeral, which is how Magic prints every "Sacrifice
 * a Goblin" ever printed; two and up are the spelled number and the plural, the
 * same pair `renderEffect` prints for a count of cards.
 */
function sacrificeOtherText(sacrifice: SacrificeOther): string {
  const count = sacrifice.count === 1 ? articleForWord(sacrifice.subtype) : numberWord(sacrifice.count);
  return `Sacrifice ${count} ${pluralize(sacrifice.subtype, sacrifice.count)}`;
}

/** `Sacrifice a creature`, or the plural form for a wider payment. */
function sacrificeMatchingText(
  sacrifice: SacrificeMatching & { readonly excludeSource?: true | undefined },
): string {
  const filter = sacrifice.filter;
  const subtypeOnly =
    filter?.subtypes !== undefined &&
    Object.entries(filter).every(([field, value]) => field === 'subtypes' || value === undefined);
  const baseNoun = subtypeOnly
    ? permanentChoiceNoun(filter, sacrifice.count !== 1)
    : scopeNoun(filter, sacrifice.count !== 1);
  const altNoun =
    sacrifice.alternateFilter === undefined
      ? undefined
      : sacrifice.alternateFilter.subtypes !== undefined &&
          Object.entries(sacrifice.alternateFilter).every(
            ([field, value]) => field === 'subtypes' || value === undefined,
          )
        ? permanentChoiceNoun(sacrifice.alternateFilter, sacrifice.count !== 1)
        : scopeNoun(sacrifice.alternateFilter, sacrifice.count !== 1);
  const combinedBase = altNoun === undefined ? baseNoun : `${baseNoun} or ${altNoun}`;
  const noun = sacrifice.nontoken === true ? `nontoken ${combinedBase}` : combinedBase;
  if (sacrifice.excludeSource === true) {
    const count = sacrifice.count === 1 ? 'another' : `${numberWord(sacrifice.count)} other`;
    return `Sacrifice ${count} ${noun}`;
  }
  const count = sacrifice.count === 1 ? articleForWord(noun) : numberWord(sacrifice.count);
  return `Sacrifice ${count} ${noun}${sacrifice.named === undefined ? '' : ` named ${sacrifice.named}`}`;
}

/** `Tap five untapped Vampires you control`. */
function tapMatchingText(tap: NonNullable<ActivationCost['tapMatching']>): string {
  const noun = permanentChoiceNoun(tap.filter, tap.count !== 1);
  if (tap.excludeSource === true) {
    const count = tap.count === 1 ? 'another' : `${numberWord(tap.count)} other`;
    return `Tap ${count} untapped ${noun} you control`;
  }
  const count = tap.count === 1 ? articleForWord(`untapped ${noun}`) : numberWord(tap.count);
  return `Tap ${count} untapped ${noun} you control`;
}

/**
 * `Discard a card`, `Discard two cards`.
 *
 * `sacrificeOtherText`'s pair one function up, over the one noun a discard cost
 * can name. The article for one rather than the numeral is the same rule, and
 * it is the rule `renderEffect`'s own `discardCards` arm follows, so the cost
 * clause and the effect sentence spell the same quantity the same way.
 */
function discardCostText(count: number, filter: CardFilter | undefined): string {
  if (filter === undefined) return count === 1 ? 'Discard a card' : `Discard ${numberWord(count)} cards`;
  if (count === 1) return `Discard ${cardFilterPhrase(filter)}`;
  return `Discard ${searchPluralPhrase(filter, numberWord(count))}`;
}

function exileFromGraveyardCostText(exile: ExileFromGraveyardCost): string {
  const filter = exile.filter;
  if (exile.count === 'chosenX') {
    return filter === undefined
      ? 'Exile X cards from your graveyard'
      : `Exile ${searchPluralPhrase(filter, 'X')} from your graveyard`;
  }
  const other = exile.excludeSource === true;
  const noun =
    filter === undefined
      ? exile.count === 1
        ? other
          ? 'another card'
          : 'a card'
        : `${numberWord(exile.count)}${other ? ' other' : ''} cards`
      : exile.count === 1
        ? other
          ? cardFilterPhrase(filter).replace(/^an? /u, 'another ')
          : cardFilterPhrase(filter)
        : searchPluralPhrase(filter, `${numberWord(exile.count)}${other ? ' other' : ''}`);
  return `Exile ${noun} from your graveyard`;
}

/**
 * The cost, a colon, then what it does.
 *
 * The effect sentences are the same ones a spell prints. Unlike a trigger's,
 * they are not lowercased: a colon ends the cost clause, and Magic starts a new
 * sentence after it ("{T}: Draw a card."), where a trigger's comma continues
 * one ("When Merfolk Sentry enters the battlefield, you gain 2 life.").
 */
function renderActivatedAbility(
  ability: ActivatedAbility,
  cardName: string,
  sourceKind?: CardKind,
  cardSubtypes: readonly string[] = [],
): string {
  if (isCyclingAbility(ability)) {
    const cost = activationManaCostText(ability.cost);
    const reminder =
      ability.omitKeywordReminder === true ? '' : ` (${cost}, Discard this card: Draw a card.)`;
    return `Cycling ${cost}${reminder}`;
  }
  if (isLifeCyclingAbility(ability)) {
    const life = ability.cost.payLife!;
    const reminder =
      ability.omitKeywordReminder === true
        ? ''
        : ` (Pay ${String(life)} life, Discard this card: Draw a card.)`;
    return `Cycling\u2014Pay ${String(life)} life.${reminder}`;
  }
  const typecycling = typecyclingWordOf(ability) ?? subtypeCyclingWordOf(ability);
  if (typecycling !== undefined) {
    const cost = activationManaCostText(ability.cost);
    const reminder =
      ability.omitKeywordReminder === true
        ? ''
        : ` (${cost}, Discard this card: ${renderEffect(ability.effects[0]!, cardName)})`;
    return `${typecycling} ${cost}${reminder}`;
  }
  const dualTypecycling = dualTypecyclingTypesOf(ability);
  if (dualTypecycling !== undefined) {
    const [first, second] = dualTypecycling;
    const cost = activationManaCostText(ability.cost);
    const reminder =
      ability.omitKeywordReminder === true
        ? ''
        : ` (${cost}, Discard this card: Search your library for ${articleForWord(first)} ${first} or ${second} card, reveal it, put it into your hand, then shuffle.)`;
    return `${first}cycling ${cost}, ${second.toLowerCase()}cycling ${cost}${reminder}`;
  }
  if (isTransmuteAbility(ability)) {
    const cost = activationManaCostText(ability.cost);
    const reminder =
      ability.omitKeywordReminder === true
        ? ''
        : ` (${cost}, Discard this card: Search your library for a card with the same mana value as this card, reveal it, put it into your hand, then shuffle. Transmute only as a sorcery.)`;
    return `Transmute ${cost}${reminder}`;
  }
  if (isUnearthAbility(ability)) {
    const cost = activationManaCostText(ability.cost);
    const reminder =
      ability.omitKeywordReminder === true
        ? ''
        : ` (${cost}: Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step or if it would leave the battlefield. Unearth only as a sorcery.)`;
    return `Unearth ${cost}${reminder}`;
  }
  if (isEncoreAbility(ability)) {
    const cost = activationManaCostText(ability.cost);
    const reminder =
      ability.omitKeywordReminder === true
        ? ''
        : ` (${cost}, Exile this card from your graveyard: For each opponent, create a token copy that attacks that opponent this turn if able. They gain haste. Sacrifice them at the beginning of the next end step. Activate only as a sorcery.)`;
    return `Encore ${cost}${reminder}`;
  }
  if (ability.stationAbility === true) {
    return "Station (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery. It's an artifact creature at 8+.)";
  }
  if (isAttachingAbility(ability)) return renderEquipAbility(ability, cardName);
  if (
    ability.effects.length === 1 &&
    ability.effects[0]?.kind === 'pareto45dPauperGlobalAction' &&
    (ability.effects[0].mode === 'craftTransform' || ability.effects[0].mode === 'stationCharge')
  ) {
    return renderEffect(ability.effects[0], cardName);
  }
  const sourceReference =
    ability.printedSourceReference === 'thisCard'
      ? 'this card'
      : ability.printedSourceReference === 'thisCreature'
        ? 'this creature'
        : ability.printedSourceReference === 'thisArtifact'
          ? 'this artifact'
          : ability.printedSourceReference === 'thisVehicle'
            ? 'this Vehicle'
            : ability.printedSourceReference === 'thisEquipment'
              ? 'this Equipment'
              : ability.printedSourceReference === 'thisEnchantment'
                ? 'this enchantment'
                : ability.printedSourceReference === 'thisAura'
                  ? 'this Aura'
                  : ability.printedSourceReference === 'thisLand'
                    ? 'this land'
                    : ability.printedSourceReference === 'cardNameBeforeComma'
                      ? cardName.slice(0, Math.max(0, cardName.indexOf(','))) || cardName
                      : cardName;
  if (isDamageTargetAndCreaturesWithSameNameAbility(ability)) {
    return `${activationCostText(ability.cost, sourceReference, ability.activationZone)}: ${capitalize(sourceReference)} deals 1 damage to target creature and each other creature with the same name as that creature.`;
  }
  if (isSelfTransformAbility(ability)) {
    const cost = activationCostText(ability.cost, sourceReference, ability.activationZone);
    const [draw] = ability.effects;
    if (
      ability.effects.length === 1 &&
      draw?.kind === 'drawCards' &&
      draw.target.kind === 'noTarget' &&
      draw.players === undefined &&
      isLiteralAmount(draw.count)
    ) {
      const cards = draw.count === 1 ? 'a card' : `${numberWord(draw.count)} cards`;
      return withActivationRestrictions(
        `${cost}: Draw ${cards}, then transform this creature.`,
        ability,
        sourceReference,
      );
    }
    return ability.effects.length === 0 && ability.kind === 'activated'
      ? withActivationRestrictions(`${cost}: Transform this creature.`, ability, sourceReference)
      : `${cost}: Transform this creature.`;
  }
  if (isRegenerationAbility(ability)) {
    const reminder =
      ability.printedRegenerationReminder === true
        ? ' (The next time this creature would be destroyed this turn, instead tap it, remove it from combat, and heal all damage on it.)'
        : '';
    const regenTarget =
      ability.printedSourceReference === 'cardNameBeforeComma' ||
      ability.printedRegenerationReference === 'cardNameBeforeComma'
        ? sourceReference
        : ability.printedRegenerationReference === 'thisCreature'
          ? 'this creature'
          : ability.printedSourceReference === 'thisCreature' && ability.cost.removeCounter !== undefined
            ? 'it'
            : 'this creature';
    return withActivationRestrictions(
      `${activationCostText(ability.cost, sourceReference, ability.activationZone)}: Regenerate ${regenTarget}.${reminder}`,
      ability,
      sourceReference,
    );
  }
  if (isScavengeAbility(ability)) {
    const cost = activationManaCostText(ability.cost);
    return `Scavenge ${cost} (${cost}, Exile this card from your graveyard: Put a number of +1/+1 counters equal to this card's power on target creature. Scavenge only as a sorcery.)`;
  }
  if (isEmbalmAbility(ability)) {
    const cost = activationManaCostText(ability.cost);
    const subtypes = cardSubtypes.filter((s) => s !== 'Zombie');
    const subtypeList = subtypes.length === 0 ? 'Zombie' : `Zombie ${subtypes.join(' ')}`;
    const reminder =
      ability.printedKeywordReminder === true
        ? ` (${cost}, Exile this card from your graveyard: Create a token that's a copy of it, except it's a white ${subtypeList} with no mana cost. Embalm only as a sorcery.)`
        : '';
    return `Embalm ${cost}${reminder}`;
  }
  if (isEternalizeAbility(ability)) {
    const cost = activationManaCostText(ability.cost);
    const subtypes = cardSubtypes.filter((s) => s !== 'Zombie');
    const subtypeList = subtypes.length === 0 ? 'Zombie' : `Zombie ${subtypes.join(' ')}`;
    if (ability.cost.discard !== undefined) {
      const discardPhrase = discardCostText(ability.cost.discard, ability.cost.discardFilter);
      const reminder =
        ability.printedKeywordReminder === true
          ? ` (${cost}, ${discardPhrase}, Exile this card from your graveyard: Create a token that's a copy of it, except it's a 4/4 black ${subtypeList} with no mana cost. Eternalize only as a sorcery.)`
          : '';
      return `Eternalize—${cost}, ${discardPhrase}.${reminder}`;
    }
    const reminder =
      ability.printedKeywordReminder === true
        ? ` (${cost}, Exile this card from your graveyard: Create a token that's a copy of it, except it's a 4/4 black ${subtypeList} with no mana cost. Eternalize only as a sorcery.)`
        : '';
    return `Eternalize ${cost}${reminder}`;
  }
  const paidPowerDamage = ability.effects[0];
  if (
    ability.effects.length === 1 &&
    paidPowerDamage?.kind === 'dealDamage' &&
    typeof paidPowerDamage.amount === 'object' &&
    paidPowerDamage.amount.kind === 'paidSacrificePower' &&
    paidPowerDamage.target.kind === 'targetPlayerOrPlaneswalker' &&
    ability.cost.sacrificeSelf
  ) {
    return withActivationRestrictions(
      `${activationManaCostText(ability.cost)}, Sacrifice this creature: It deals damage equal to its power to target player or planeswalker.`,
      ability,
      sourceReference,
    );
  }
  const renderedBody = capitalize(renderActivatedBody(ability, sourceReference, sourceKind));
  const bodyWithUnless =
    ability.counterTargetSpellUnless === undefined
      ? renderedBody
      : withUnlessClause(renderedBody, {
          payer: 'targetController',
          cost: ability.counterTargetSpellUnless.cost,
        });
  let body = bodyWithUnless;
  if (ability.costReduction !== undefined) {
    const reduction = ability.costReduction;
    const tail =
      reduction.forEach !== undefined
        ? `for each ${filteredCountNoun(reduction.forEach, false)}${filteredCountLocation(reduction.forEach)}`
        : reduction.ifTargetsColorlessCreature === true
          ? 'if it targets a colorless creature'
          : reduction.ifTargetsTwoCreaturesYouControl === true
            ? 'if it targets two creatures you control'
            : `if ${conditionClause(reduction.condition!)}`;
    const clause = `This ability costs {${String(reduction.amount)}} less to activate ${tail}.`;
    const reminderStart = body.lastIndexOf(' (');
    body =
      reminderStart > 0 && body.endsWith(')')
        ? `${body.slice(0, reminderStart)} ${clause}${body.slice(reminderStart)}`
        : `${body} ${clause}`;
  }
  if (ability.loyaltyCost !== undefined) return `[${loyaltyCostText(ability.loyaltyCost)}]: ${body}`;
  const reminder =
    ability.cost.exileControlledInstantOrSorcerySpell === true ? " (That spell won't resolve.)" : '';
  const timingReminder =
    ability.activateOnlyAsInstantReminder === 'withMill'
      ? ' (Activate only as an instant. To mill a card, put the top card of your library into your graveyard.)'
      : ability.activateOnlyAsInstantReminder === true
        ? ' (Activate only as an instant.)'
        : '';
  const phyrexianGloss =
    ability.printedPhyrexianReminder === true ? hybridManaReminderText(ability.cost.mana) : null;
  let phyrexianReminder = '';
  if (phyrexianGloss !== null) {
    const open = reminder === '' && timingReminder === '' ? body.lastIndexOf(' (') : -1;
    if (open > 0 && body.endsWith(')')) {
      body = `${body.slice(0, open)} (${phyrexianGloss.slice(1, -1)} ${body.slice(open + 2)}`;
    } else {
      phyrexianReminder = ` ${phyrexianGloss}`;
    }
  }
  const exertReminder =
    ability.printedExertReminder === true
      ? sourceKind === 'land'
        ? " (An exerted permanent won't untap during your next untap step.)"
        : " (An exerted creature won't untap during your next untap step.)"
      : '';
  const boastPrefix = ability.boast === true ? 'Boast — ' : '';
  const boastReminder =
    ability.boast === true && ability.printedBoastReminder === true
      ? ' (Activate only if this creature attacked this turn and only once each turn.)'
      : '';
  if (ability.forecast !== undefined) {
    const costPrefix = activationCostText(ability.cost, sourceReference, ability.activationZone);
    const revealNoun = ability.forecast === 'creature' ? 'this creature' : 'this card';
    const costWithReveal =
      costPrefix === '{0}'
        ? `Reveal ${revealNoun} from your hand`
        : `${costPrefix}, Reveal ${revealNoun} from your hand`;
    return `Forecast — ${costWithReveal}: ${body} (Activate only during your upkeep and only once each turn.)`;
  }
  const waterbendReminder =
    ability.waterbend !== undefined && ability.printedWaterbendReminder === true
      ? ' (While paying a waterbend cost, you can tap your artifacts and creatures to help. Each one pays for {1}.)'
      : '';
  const stationPrefix =
    ability.stationMinCharge !== undefined ? `${String(ability.stationMinCharge)}+ | ` : '';
  const costText =
    ability.waterbend !== undefined
      ? `Waterbend {${String(ability.waterbend)}}`
      : `${stationPrefix}${boastPrefix}${activationCostText(ability.cost, sourceReference, ability.activationZone)}`;
  const printed = `${costText}: ${body}${reminder}${timingReminder}${exertReminder}${boastReminder}${waterbendReminder}`;
  return `${withActivationRestrictions(printed, ability, sourceReference)}${phyrexianReminder}`;
}

/** Appends the independent CR 602 activation restrictions in printed order. */
function withActivationRestrictions(
  printed: string,
  ability: ActivatedAbility,
  sourceReference: string,
): string {
  let restricted = printed;
  if (ability.activateOnlyWhileAttacking === true) {
    restricted = `${restricted} Activate only if ${sourceReference} is attacking.`;
  }
  if (ability.activateOnlyDuringYourTurn === true) {
    restricted = `${restricted} Activate only during your turn.`;
  }
  if (ability.activateOnlyDuringEndOfCombat === true) {
    restricted = `${restricted} Activate only during the end of combat step.`;
  }
  if (ability.activateOnlyOnceEachTurn === true) {
    restricted = `${restricted} Activate only once each turn.`;
  }
  if (ability.onlyOpponentsMayActivate === true) {
    restricted = `${restricted} Only your opponents may activate this ability.`;
  }
  if (ability.activateMaxTimesPerTurn !== undefined) {
    const times =
      ability.activateMaxTimesPerTurn === 2
        ? 'twice'
        : `${numberWord(ability.activateMaxTimesPerTurn)} times`;
    restricted = `${restricted} Activate no more than ${times} each turn.`;
  }
  if (ability.anyPlayerMayActivate === true) {
    restricted = `${restricted} Any player may activate this ability.`;
  }
  const castClause = "you've cast an instant or sorcery spell this turn";
  const isMaxSpeedActivation = ability.activateOnlyIf?.kind === 'hasMaxSpeed';
  const condition =
    ability.activateOnlyIfControlNoCreatures === true
      ? 'you control no creatures'
      : ability.activateOnlyIfCondition !== undefined
        ? conditionClause(ability.activateOnlyIfCondition, sourceReference)
        : ability.activateOnlyIf !== undefined && !isMaxSpeedActivation
          ? conditionClause(ability.activateOnlyIf, sourceReference)
          : ability.activateOnlyIfHandSizeAtMost !== undefined
            ? ability.activateOnlyIfHandSizeAtMost === 0
              ? 'you have no cards in hand'
              : `you have ${numberWord(ability.activateOnlyIfHandSizeAtMost)} or fewer cards in hand`
            : ability.activateOnlyIfPowerAtLeast !== undefined
              ? `this creature's power is ${ability.activateOnlyIfPowerAtLeast} or greater`
              : ability.instantOrSorceryCastThisTurn === true
                ? castClause
                : undefined;
  const maxSpeedPrefix = isMaxSpeedActivation ? 'Max speed \u2014 ' : '';
  if (ability.activateOnlyAsSorcery === true) {
    return condition === undefined
      ? `${maxSpeedPrefix}${restricted} Activate only as a sorcery.`
      : `${maxSpeedPrefix}${restricted} Activate only as a sorcery and only if ${condition}.`;
  }
  return condition === undefined
    ? `${maxSpeedPrefix}${restricted}`
    : `${maxSpeedPrefix}${restricted} Activate only if ${condition}.`;
}

/** One plain literal counter placed on the ability's own source creature, no riders. */
function isSelfCounterPlacement(
  effect: Effect | undefined,
): effect is Extract<Effect, { readonly kind: 'putCounters' }> & { readonly count: number } {
  return (
    effect?.kind === 'putCounters' &&
    effect.target.kind === 'selfCreature' &&
    isLiteralAmount(effect.count) &&
    effect.scope === undefined &&
    effect.timing === undefined &&
    effect.keyword === undefined &&
    effect.recipientCondition === undefined &&
    effect.onlyIfPaidSacrificeHadSubtype === undefined &&
    effect.insteadIf === undefined &&
    effect.excludeSource === undefined &&
    effect.grantFlyingUntilYourNextTurn === undefined
  );
}

/** The effect sentence after an activated ability's cost or loyalty badge. */
function renderActivatedBody(ability: ActivatedAbility, cardName: string, sourceKind?: CardKind): string {
  // Grimgrin: the untap and the counter share one sentence and name the source by
  // the part of its name before the comma, with "it" for the second mention.
  if (
    ability.printedSourceReference === 'cardNameBeforeComma' &&
    ability.effects.length === 2 &&
    ability.effects[0]?.kind === 'untapPermanent' &&
    ability.effects[0].target.kind === 'selfCreature' &&
    ability.effects[0].scope === undefined &&
    ability.effects[0].printedSubject === undefined &&
    isSelfCounterPlacement(ability.effects[1])
  ) {
    const name = cardName.slice(0, Math.max(0, cardName.indexOf(','))) || cardName;
    return `Untap ${name} and put ${counterPhrase(ability.effects[1].counter, ability.effects[1].count)} on it.`;
  }
  if (isJaceArchitectAttackDebuffAbility(ability)) {
    return 'Until your next turn, whenever a creature an opponent controls attacks, it gets -1/-0 until end of turn.';
  }
  if (isJaceArchitectPilesAbility(ability)) {
    return 'Reveal the top three cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other on the bottom of your library in any order.';
  }
  if (isJaceArchitectSearchAndCastAbility(ability)) {
    return "For each player, search that player's library for a nonland card and exile it, then that player shuffles. You may cast those cards without paying their mana costs.";
  }
  if (isCombatDamageRetaliationAbility(ability)) {
    const sourceName = cardName.split(' ')[0] ?? cardName;
    return `Until your next turn, whenever a creature deals combat damage to ${sourceName}, destroy that creature.`;
  }
  if (ability.modes !== undefined) {
    return (
      renderInlineSignedPumpChoice(ability.modes) ?? renderModesBlock(ability.modes, cardName).join('\n')
    );
  }
  const selfDamage = ability.effects[0];
  if (
    ability.effects.length === 1 &&
    selfDamage?.kind === 'dealDamage' &&
    typeof selfDamage.amount === 'object' &&
    selfDamage.amount.kind === 'paidSacrificePower' &&
    selfDamage.target.kind === 'targetPlayerOrPlaneswalker' &&
    ability.cost.sacrificeSelf
  ) {
    return 'It deals damage equal to its power to target player or planeswalker.';
  }
  if (
    ability.effects.length === 1 &&
    selfDamage?.kind === 'dealDamage' &&
    selfDamage.amount === 1 &&
    selfDamage.target.kind === 'selfPermanent'
  ) {
    return `${cardName} deals 1 damage to itself.`;
  }
  if (selfDamage?.kind === 'addMana' && ability.effects[1]?.kind === 'dealDamage') {
    return renderEffectList(ability.effects, cardName, sourceKind).map(capitalize).join(' ');
  }
  const rendered = renderEffectList(ability.effects, cardName, sourceKind).join(' ');
  if (ability.printedSourceReference === 'cardNameBeforeComma') {
    const shortName = cardName.slice(0, Math.max(0, cardName.indexOf(','))) || cardName;
    return rendered.replace(/\b[Tt]his creature\b/gu, shortName);
  }
  return rendered;
}

/**
 * The non-bulleted signed choice printed by Liliana's reusable effect shape.
 *
 * This is recognized from structure rather than card identity: two one-effect
 * modes, the same creature target and tally, and inverse unit rates. Other
 * activated modes keep the ordinary CR 700.2 bullet rendering.
 */
function renderInlineSignedPumpChoice(modes: Modes): string | null {
  if (modes.length !== 2) return null;
  const positive = modes[0]?.effects;
  const negative = modes[1]?.effects;
  if (positive?.length !== 1 || negative?.length !== 1) return null;
  const grow = positive[0];
  const shrink = negative[0];
  if (
    grow?.kind !== 'pumpUntilEndOfTurn' ||
    shrink?.kind !== 'pumpUntilEndOfTurn' ||
    grow.scope !== undefined ||
    shrink.scope !== undefined ||
    grow.keyword !== undefined ||
    shrink.keyword !== undefined ||
    !isRateAmount(grow.power) ||
    !isRateAmount(grow.toughness) ||
    !isRateAmount(shrink.power) ||
    !isRateAmount(shrink.toughness) ||
    grow.power.rate !== 1 ||
    grow.toughness.rate !== 1 ||
    shrink.power.rate !== -1 ||
    shrink.toughness.rate !== -1 ||
    canonicalJson(grow.power.each) !== canonicalJson(grow.toughness.each) ||
    canonicalJson(grow.power.each) !== canonicalJson(shrink.power.each) ||
    canonicalJson(grow.power.each) !== canonicalJson(shrink.toughness.each) ||
    canonicalJson(grow.target) !== canonicalJson(shrink.target)
  ) {
    return null;
  }
  return `${capitalize(targetPhrase(grow.target))} gets +X/+X or -X/-X until end of turn, where X is ${computedPhrase(grow.power.each)}.`;
}

/**
 * A loyalty cost as it is printed on the badge: `+1`, `0`, `−2`.
 *
 * The minus is U+2212, not a hyphen, because that is the glyph Magic prints and
 * because a hyphen in a proportional face is short enough next to a `+` that a
 * player reading a board at a glance sees the wrong sign. Zero prints bare: a
 * signed zero is not a cost anybody has ever printed.
 *
 * This is the one place the sign is decided. `renderActivatedAbility` wraps it
 * in brackets for the flat oracle string and `oracleRows` hands it to a face
 * that draws a badge instead, and both read the same glyph from here.
 */
export function loyaltyCostText(loyaltyCost: LoyaltyCost): string {
  if (isVariableLoyaltyCost(loyaltyCost)) return '−X';
  if (loyaltyCost > 0) return `+${String(loyaltyCost)}`;
  if (loyaltyCost < 0) return `−${String(-loyaltyCost)}`;
  return '0';
}

/** The static clause an Equip ability grants, or the empty string for bare Equip. */
export function renderEquipModificationClause(
  modifications: readonly AttachModification[],
  reminderStyle?: AttachingAbility['attach']['printedKeywordReminder'],
  cardName?: string,
): string {
  if (modifications.length === 0) return '';
  const standalone: string[] = [];
  const subtypeBonuses: Extract<AttachModification, { kind: 'equippedSubtypeStatBonus' }>[] = [];
  const tapDamageGrants: Extract<AttachModification, { kind: 'grantTapDamageAbilities' }>[] = [];
  const regular: AttachModification[] = [];
  for (const mod of modifications) {
    if (mod.kind === 'equippedSubtypeStatBonus') {
      subtypeBonuses.push(mod);
    } else if (mod.kind === 'grantTapDamageAbilities') {
      tapDamageGrants.push(mod);
    } else if (mod.kind === 'asLongAsEquippedCreatureIsSubtype') {
      const inner =
        mod.modification.kind === 'statBonus'
          ? `gets ${mod.printedAdditional === true ? 'an additional ' : ''}${formatPtDelta(mod.modification.power, mod.modification.toughness)}`
          : `has ${GRANTABLE_KEYWORD_PRINT_NAMES[mod.modification.keyword]}`;
      standalone.push(`As long as equipped creature is ${withArticle(mod.subtype)}, it ${inner}.`);
    } else if (mod.kind === 'doubleEquippedCombatDamage') {
      standalone.push(
        'If equipped creature would deal combat damage, it deals double that damage instead.\nIf another creature would deal combat damage to equipped creature, it deals double that damage to equipped creature instead.',
      );
    } else if (mod.kind === 'grantSacrificeDamageAbility' && mod.tapAndSacrificeEquipment === true) {
      const name = cardName ?? 'this Equipment';
      standalone.push(
        `Equipped creature has "{T}, Sacrifice ${name}: ${name} deals ${String(mod.amount)} damage to any target."`,
      );
    } else {
      regular.push(mod);
    }
  }
  const equipped: StaticSubject = { phrase: 'equipped creature', singular: true };
  const lines: string[] = [];
  const yourTurnMods = regular.filter(
    (m): m is Extract<AttachModification, { kind: 'grantKeyword' }> =>
      m.kind === 'grantKeyword' && m.activeDuring === 'yourTurn',
  );
  const alwaysMods = regular.filter((m) => !(m.kind === 'grantKeyword' && m.activeDuring === 'yourTurn'));
  const preventMods = alwaysMods.filter(
    (m): m is Extract<AttachModification, { kind: 'preventDamageToEquipped' }> =>
      m.kind === 'preventDamageToEquipped',
  );
  const regularMods = alwaysMods.filter((m) => m.kind !== 'preventDamageToEquipped');
  const clauses: string[] = [];
  if (regularMods.length > 0) {
    clauses.push(modificationClause(equipped, verbObjectModifications(regularMods)));
  }
  for (const pm of preventMods) {
    clauses.push(
      pm.amount === 'creaturesYouControl'
        ? 'If a source would deal damage to equipped creature, prevent X of that damage, where X is the number of creatures you control.'
        : `If a source would deal damage to equipped creature, prevent ${String(pm.amount)} of that damage.`,
    );
  }
  if (yourTurnMods.length > 0) {
    const clause = modificationClause(equipped, verbObjectModifications(yourTurnMods));
    clauses.push(`During your turn, ${clause.charAt(0).toLowerCase()}${clause.slice(1)}`);
  }
  if (clauses.length > 0) {
    const sentence = clauses.join('\n');
    if (
      reminderStyle !== undefined &&
      !regular.some(({ kind }) => kind !== 'statBonus' && kind !== 'grantKeyword')
    ) {
      const grants = regular.filter((modification) => modification.kind === 'grantKeyword');
      const keyword = grants[0]?.keyword;
      const gloss =
        grants.length === 1 && keyword !== undefined
          ? TEMPORARY_KEYWORD_GLOSSES[keyword]?.[reminderStyle]
          : reminderStyle === 'standard' &&
              grants.length === 2 &&
              keyword === 'deathtouch' &&
              grants[1]?.keyword === 'lifelink'
            ? 'Any amount of damage it deals to a creature is enough to destroy it. Damage dealt by this creature also causes you to gain that much life.'
            : undefined;
      lines.push(gloss === undefined ? sentence : `${sentence} (${gloss})`);
    } else {
      lines.push(sentence);
    }
  }
  for (const grant of tapDamageGrants) {
    const clauses = grant.abilities.map((entry, idx) => {
      const targetText =
        entry.targetSubtype === undefined ? 'any target' : `target ${entry.targetSubtype} creature`;
      const period = idx === grant.abilities.length - 1 ? '.' : '';
      return `"{T}: This creature deals ${String(entry.amount)} damage to ${targetText}${period}"`;
    });
    lines.push(`Equipped creature has ${clauses.join(' and ')}`);
  }
  for (const bonus of subtypeBonuses) {
    lines.push(
      `As long as equipped creature is ${withArticle(bonus.subtype)}, it gets an additional ${formatPtDelta(bonus.power, bonus.toughness)}.`,
    );
  }
  lines.push(...standalone);
  return lines.join('\n');
}

function renderEquipLine(ability: AttachingAbility, cardName: string): string {
  const isReconfigure = ability.attach.reconfigure === true;
  const keyword = isReconfigure ? 'Reconfigure' : 'Equip';
  const altCost = ability.attach.equipCostAlternative;
  if (altCost !== undefined) {
    if (altCost.kind === 'discardCard') return `${keyword}—Discard a card.`;
    if (altCost.kind === 'payManaOrDiscardCard') {
      return `${keyword}—Pay ${formatManaCost(altCost.mana)} or discard a card.`;
    }
    if (altCost.kind === 'payLife') {
      return `${keyword}—Pay ${String(altCost.life)} life.${ability.attach.activateOnlyOnceEachTurn === true ? ' Activate only once each turn.' : ''}`;
    }
    if (altCost.kind === 'sacrificeCreature') return `${keyword}—Sacrifice a creature.`;
    if (altCost.kind === 'sacrificeAnotherNonland') {
      return `${keyword}—Sacrifice another nonland permanent.${ability.attach.activateOnlyOnceEachTurn === true ? ' Activate only once each turn.' : ''}`;
    }
    if (altCost.kind === 'payEnergy') return `${keyword}—Pay ${'{E}'.repeat(altCost.energy)}.`;
    if (altCost.kind === 'payManaOrEnergy') {
      return `${keyword}—Pay ${formatManaCost(altCost.mana)} or ${'{E}'.repeat(altCost.energy)}.`;
    }
    if (altCost.kind === 'payManaOrMana') {
      return `${keyword} ${formatManaCost(altCost.mana)} or ${formatManaCost(altCost.alternateMana)}`;
    }
    return `${keyword}—Remove a ${counterName(altCost.counter)} counter from this Equipment.`;
  }
  const cost = activationCostText(ability.cost, cardName);
  const alt = ability.attach.alternateEquip;
  const cmdPrefix =
    ability.attach.equipCommander === undefined
      ? ''
      : `Equip commander ${formatManaCost(ability.attach.equipCommander)}\n`;
  const altPrefix =
    alt === undefined ? '' : `Equip ${filterAdjectives(alt.filter)}creature ${formatManaCost(alt.cost)}\n`;
  const line =
    ability.cost.sacrificeMatching !== undefined
      ? `${cmdPrefix}${altPrefix}${keyword}—${cost}.`
      : `${cmdPrefix}${altPrefix}${keyword} ${cost}`;
  if (ability.printedPhyrexianReminder === true) {
    const gloss = hybridManaReminderText(ability.cost.mana);
    if (gloss !== null) return `${line} ${gloss}`;
  }
  return ability.attach.printedReminder === true && /^(?:\{(?:\d+|[WUBRGC])\})+$/.test(cost)
    ? isReconfigure
      ? `${line} (${cost}: Attach to target creature you control; or unattach from a creature. Reconfigure only as a sorcery. While attached, this isn't a creature.)`
      : `${line} (${cost}: Attach to target creature you control. Equip only as a sorcery.)`
    : line;
}

function renderEquipAbility(ability: AttachingAbility, cardName: string): string {
  const line = renderEquipLine(ability, cardName);
  const granted = renderEquipModificationClause(
    ability.attach.modifications,
    ability.attach.printedKeywordReminder,
    cardName,
  );
  if (granted.length === 0) return line;
  return `${granted}\n${line}`;
}

function renderExertOnAttackAbility(
  ability: ExertOnAttackAbility,
  cardName: string,
  sourceKind?: CardKind,
): string {
  const lead =
    ability.onlyIfNotExertedThisTurn === true
      ? "If this creature hasn't been exerted this turn, you may exert it as it attacks."
      : 'You may exert this creature as it attacks.';
  const reminder =
    ability.printedReminder === 'short'
      ? " (It won't untap during your next untap step.)"
      : ability.printedReminder === 'standard'
        ? " (An exerted creature won't untap during your next untap step.)"
        : ability.printedReminder === 'withMenace'
          ? " (An exerted creature won't untap during your next untap step. A creature with menace can't be blocked except by two or more creatures.)"
          : '';
  if (ability.effects.length === 0) return `${lead}${reminder}`;
  const sentences = renderEffectList(ability.effects, cardName, sourceKind);
  let body: string;
  if (
    ability.effects.length === 2 &&
    ability.effects[0]?.kind === 'untapPermanent' &&
    ability.effects[1]?.kind === 'additionalCombatPhase'
  ) {
    body = `${lowercaseOpening(sentences[0]!.slice(0, -1))} and ${lowercaseOpening(sentences[1]!)}`;
  } else {
    const [first = '', ...rest] = sentences;
    const normalizedFirst = first
      .replace(/^This creature /u, 'It ')
      .replace(new RegExp(`^${cardName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')} `, 'u'), 'It ');
    const opening =
      ability.optionalTrigger === 'you'
        ? mayClause(normalizedFirst, cardName)
        : asClause(normalizedFirst, cardName);
    body = [opening, ...rest].join(' ');
  }
  return `${lead} When you do, ${body}${reminder}`;
}

/** One printed line for one CR 113 ability. `cardName` fills CARDNAME slots. */
export function renderAbility(
  ability: Ability,
  cardName: string,
  sourceKind?: CardKind,
  cardSubtypes: readonly string[] = [],
): string {
  switch (ability.kind) {
    case 'static':
      return renderStaticAbility(ability, cardName);
    case 'triggered': {
      const sentence = renderTriggeredAbility(ability, cardName, sourceKind);
      return ability.printedAbilityWord === undefined
        ? sentence
        : `${ability.printedAbilityWord} — ${sentence}`;
    }
    case 'activated': {
      const sentence = renderActivatedAbility(ability, cardName, sourceKind, cardSubtypes);
      return ability.printedAbilityWord === undefined
        ? sentence
        : `${ability.printedAbilityWord} — ${sentence}`;
    }
    case 'staticPlayerRule':
      return renderStaticPlayerRule(ability, sourceKind, cardName);
    case 'staticGameRule':
      return renderStaticGameRule(ability, cardName);
    case 'stateTriggered':
      return renderStateTriggeredAbility(ability, cardName, sourceKind);
    case 'staticBundle':
      return renderStaticBundleAbility(ability);
    case 'staticActivationRule':
      return ability.rule === 'chosenNameAbilitiesCantActivate'
        ? "Activated abilities of sources with the chosen name can't be activated."
        : ability.rule === 'artifactAbilitiesCantActivate'
          ? "Activated abilities of artifacts can't be activated."
          : "Activated abilities of sources with the chosen name can't be activated unless they're mana abilities.";
    case 'exertOnAttack':
      return renderExertOnAttackAbility(ability, cardName, sourceKind);
    default:
      return assertNever(ability, 'renderAbility');
  }
}

/**
 * One printed row of the text box: what it costs, if anything, and what it says.
 *
 * A planeswalker's face does not print `[+1]: …` as a run of text; it prints a
 * badge in its own column and the ability beside it, and a card may carry a row
 * with no badge at all (a static or triggered ability sharing the box). So the
 * cost has to survive as a separate field all the way to a renderer, and the
 * one place that knows how an ability decomposes is the renderer that composes
 * it. A view layer that re-derived the split by matching `/^\[([+−]?\d+)\]: /`
 * against the flat string would be parsing this module's output back into this
 * module's input, and would go wrong the first time an effect sentence started
 * with a bracket.
 *
 * `loyaltyCost` is already printed text (`+1`, `0`, `−2`) rather than a number,
 * because the sign glyph is a typographic decision (`loyaltyCostText`) and two
 * renderers making it separately is two chances to print a hyphen.
 */
export interface OracleRow {
  /** The badge's text, or `null` for a row that prints no badge. */
  readonly loyaltyCost: string | null;
  /** The row's printed English, with no cost prefix and no trailing newline. */
  readonly text: string;
}

/**
 * Full rules text of a card, decomposed into its printed rows.
 *
 * Keywords occupy a row, in canonical vocabulary order, first word capitalized;
 * each ability follows in card order; effects close as one paragraph. An ability
 * that prints on two lines (Equipment: the granted static, then `Equip {2}`)
 * arrives as two rows, because the row is the unit a text box lays out and the
 * fact that one record produced both is not a fact the box gets to see.
 *
 * `renderOracleText` is this function joined with newlines, which is the whole
 * relationship between them: the string is a projection of the rows and never
 * the other way around.
 */
export function oracleRows(card: Card): readonly OracleRow[] {
  if (isSpellCard(card) && card.splitSpell !== undefined) {
    const fuse = card.splitSpell.fuse === true ? [plainRow(FUSE_ORACLE_LINE)] : [];
    return [
      ...oracleRows(splitSpellFaceOf(card, 0)!),
      ...fuse,
      plainRow('//'),
      ...(card.splitSpell.aftermath === true ? [plainRow(AFTERMATH_ORACLE_LINE)] : []),
      ...oracleRows(splitSpellFaceOf(card, 1)!),
      ...fuse,
    ];
  }
  if (isSplitRoom(card)) {
    return [
      ...oracleRows(splitRoomFaceOf(card, 0)!),
      plainRow('//'),
      ...oracleRows(splitRoomFaceOf(card, 1)!),
    ];
  }
  return abilityRows(card).flatMap(splitRow);
}

/**
 * The card's own entry clause, as printed rows.
 *
 * One function for every card kind that carries `entryReplacement`, because
 * the land branch and the nonland branch print the same sentence and a second
 * copy of it is a second chance for the two to disagree about a word. The
 * conditional member is land-only in the schema (`card.ts` says why), so it
 * simply never matches on anything else.
 */
function bloodthirstLine(count: number): string {
  return `Bloodthirst ${String(count)} (If an opponent was dealt damage this turn, this creature enters with ${counterPhrase('plusOnePlusOne', count)} on it.)`;
}

function bloodthirstRows(card: Card): readonly OracleRow[] {
  const replacement = printedEntryReplacement(card);
  if (replacement?.kind !== 'entersWithCounters' || replacement.onlyIfOpponentDealtDamageThisTurn !== true) {
    return [];
  }
  if (typeof replacement.count === 'number') {
    return [plainRow(bloodthirstLine(replacement.count))];
  }
  if (replacement.count.kind === 'damageDealtToOpponentsThisTurn') {
    return [
      plainRow(
        'Bloodthirst X (This creature enters with X +1/+1 counters on it, where X is the damage dealt to your opponents this turn.)',
      ),
    ];
  }
  return [];
}

function entryReplacementRows(card: Card): readonly OracleRow[] {
  const replacement = printedEntryReplacement(card);
  if (replacement === undefined) return [];
  const sourceReference =
    card.kind === 'land' && card.printedEntryReference === 'thisLand'
      ? 'This land'
      : card.kind === 'enchantment' && card.printedEntryReference === 'thisEnchantment'
        ? 'This enchantment'
        : card.kind === 'artifact' && card.printedEntryReference === 'thisArtifact'
          ? 'This artifact'
          : card.kind === 'creature' && card.printedEntryReference === 'thisCreature'
            ? 'This creature'
            : card.kind === 'creature' && card.printedEntryReference === 'cardNameBeforeComma'
              ? card.name.slice(0, Math.max(0, card.name.indexOf(','))) || card.name
              : card.name;
  const loweredReference =
    sourceReference === card.name ||
    (card.kind === 'creature' && card.printedEntryReference === 'cardNameBeforeComma')
      ? sourceReference
      : sourceReference.toLowerCase();
  if (replacement.kind === 'entersTapped') {
    return [plainRow(`${sourceReference} enters tapped.`)];
  }
  if (replacement.kind === 'entersTappedDoesNotUntap') {
    return [plainRow(`${sourceReference} enters tapped and doesn't untap during your untap step.`)];
  }
  if (replacement.kind === 'entersTappedUnless') {
    return [
      plainRow(`${sourceReference} enters tapped unless ${countComparisonClause(replacement.condition)}.`),
    ];
  }
  if (replacement.kind === 'payLifeOrEntersTapped') {
    return [
      plainRow(
        `As ${loweredReference} enters, you may pay ${String(replacement.life)} life. If you don't, it enters tapped.`,
      ),
    ];
  }
  if (replacement.kind === 'entersTappedUnlessRevealFromHand') {
    const targetPhrase =
      replacement.secondSubtype === undefined
        ? withArticle(replacement.subtype)
        : `${withArticle(replacement.subtype)} or ${replacement.secondSubtype}`;
    if (replacement.orControlsSubtype === true) {
      const rows = [
        plainRow(
          `As ${loweredReference} enters, you may reveal ${targetPhrase} card from your hand. ${sourceReference} enters tapped unless you revealed ${targetPhrase} card this way or you control ${targetPhrase}.`,
        ),
      ];
      if (replacement.chooseColor === true) {
        rows.push(plainRow(`As ${loweredReference} enters, choose a color.`));
      }
      return rows;
    }
    return [
      plainRow(
        `As ${loweredReference} enters, you may reveal ${targetPhrase} card from your hand. If you don't, ${loweredReference} enters tapped.`,
      ),
    ];
  }
  if (replacement.kind === 'chooseBasicLandTypeAndPayLifeOrEntersTapped') {
    return [
      plainRow(
        `As ${loweredReference} enters, choose a basic land type. Then you may pay ${String(replacement.payLife)} life. If you don't, it enters tapped.`,
      ),
    ];
  }
  if (replacement.kind === 'entersTappedUnlessAndChooseBasicLandType') {
    return [
      plainRow(
        `${sourceReference} enters tapped unless you control ${numberWord(replacement.maxOtherLands)} or fewer other lands.`,
      ),
      plainRow(`As ${loweredReference} enters, choose a basic land type.`),
    ];
  }
  if (replacement.kind === 'chooseSubtypeFromList') {
    return [plainRow(`As ${loweredReference} enters, choose ${joinWithOr(replacement.subtypes)}.`)];
  }
  if (replacement.kind === 'entersTappedAsCopyOfLand') {
    const src =
      replacement.fromZone === 'graveyard' ? 'any land card in a graveyard' : 'any land on the battlefield';
    const extra =
      replacement.addSubtype !== undefined
        ? `, except it's ${withArticle(replacement.addSubtype)} in addition to its other types`
        : '';
    return [plainRow(`You may have ${loweredReference} enter tapped as a copy of ${src}${extra}.`)];
  }
  if (replacement.kind === 'entersTappedChooseColor') {
    const chooseClause =
      replacement.exceptColor === undefined
        ? 'choose a color.'
        : `choose a color other than ${COLOR_WORDS[replacement.exceptColor]}.`;
    if (replacement.printedAsItEnters === true) {
      return [plainRow(`${sourceReference} enters tapped. As it enters, ${chooseClause}`)];
    }
    return [
      plainRow(`${sourceReference} enters tapped.`),
      plainRow(`As ${loweredReference} enters, ${chooseClause}`),
    ];
  }
  if (replacement.kind === 'entersTappedUnlessCondition') {
    const cond = replacement.condition;
    const clause =
      cond.kind === 'opponentsAtLeast'
        ? `you have ${numberWord(cond.count)} or more opponents`
        : cond.kind === 'controlsPlaneswalker'
          ? 'you control a planeswalker'
          : cond.kind === 'anyPlayerLifeAtMost'
            ? `a player has ${cond.life} or less life`
            : cond.kind === 'opponentsControlLandsAtLeast'
              ? `your opponents control ${numberWord(cond.count)} or more lands`
              : cond.kind === 'controlsBasicLand'
                ? 'you control a basic land'
                : cond.kind === 'controlsLegendaryCreature'
                  ? 'you control a legendary creature'
                  : cond.kind === 'controlsBasicLandSubtypeAtLeast'
                    ? `you control ${numberWord(cond.count)} or more ${cond.excludeSource === true ? 'other ' : ''}${cond.landType === 'Plains' ? 'Plains' : `${cond.landType}s`}`
                    : cond.kind === 'turnNumberAtMost'
                      ? "it's your first, second, or third turn of the game"
                      : cond.kind === 'controlsColorPermanent'
                        ? `you control a ${joinWithOr(cond.colors.map((c) => COLOR_WORDS[c]))} permanent`
                        : cond.secondSubtype !== undefined
                          ? `you control ${withArticle(cond.subtype)} or ${cond.secondSubtype}`
                          : `you control ${withArticle(cond.subtype)}`;
    return [plainRow(`${sourceReference} enters tapped unless ${clause}.`)];
  }
  if (replacement.kind === 'entersWithCounters') {
    if (
      'printedFading' in replacement &&
      replacement.printedFading !== undefined &&
      typeof replacement.count === 'number'
    ) {
      const rem =
        replacement.printedFading === 'none'
          ? ''
          : ` (This ${replacement.printedFading} enters with ${numberWord(replacement.count)} fade counters on it. At the beginning of your upkeep, remove a fade counter from it. If you can't, sacrifice it.)`;
      return [plainRow(`Fading ${String(replacement.count)}${rem}`)];
    }
    if (replacement.onlyIfOpponentDealtDamageThisTurn === true) return [];
    if (typeof replacement.count !== 'number') {
      if (replacement.count.kind === 'delvedInstantOrSorceryCount') {
        return [
          plainRow(
            `${sourceReference} enters with a +1/+1 counter on it for each instant and sorcery card exiled with it.`,
          ),
        ];
      }
      if (replacement.count.kind === 'nonbasicLandsOpponentsControl') {
        const prefix =
          replacement.onlyIfKicked === true ? 'If this creature was kicked, it' : sourceReference;
        return [
          plainRow(
            `${prefix} enters with ${counterPhrase(replacement.counter, 1)} on it for each nonbasic land your opponents control.`,
          ),
        ];
      }
      if (replacement.count.kind === 'countZoneCards') {
        const types = replacement.count.cardTypes.join(' or ');
        const zone = replacement.count.whose === 'each' ? 'all graveyards' : 'your graveyard';
        return [
          plainRow(
            `${sourceReference} enters with ${counterPhrase(replacement.counter, 1)} on it for each ${types} card in ${zone}.`,
          ),
        ];
      }
      if (replacement.count.kind === 'otherSubtypeControlledAndInGraveyard') {
        const subtype = replacement.count.subtype;
        return [
          plainRow(
            `${sourceReference} enters with ${counterPhrase(replacement.counter, 1)} on it for each other ${subtype} you control and each ${subtype} card in your graveyard.`,
          ),
        ];
      }
      if (replacement.count.kind === 'opponentsLifeLostThisTurn') {
        return [
          plainRow(
            `This creature enters with X ${counterName(replacement.counter)} counters on it, where X is the total life lost by your opponents this turn.`,
          ),
        ];
      }
      if (replacement.count.kind === 'creaturesDiedThisTurn') {
        const self =
          card.kind === 'creature' && card.printedEntryReference === 'thisCreature'
            ? 'This creature'
            : sourceReference;
        return [
          plainRow(
            replacement.count.printedEqualTo === true
              ? `${self} enters with a number of ${counterName(replacement.counter)} counters on it equal to the number of creatures that died this turn.`
              : `${self} enters with ${counterPhrase(replacement.counter, 1)} on it for each creature that died this turn.`,
          ),
        ];
      }
      if (replacement.count.kind === 'colorsOfManaSpentToCast') {
        if (replacement.count.printedSunburst === 'none') {
          return [plainRow('Sunburst')];
        }
        if (replacement.count.printedSunburst === 'creature') {
          return [
            plainRow(
              'Sunburst (This creature enters with a +1/+1 counter on it for each color of mana spent to cast it.)',
            ),
          ];
        }
        return [
          plainRow(
            'Sunburst (This permanent enters with a charge counter on it for each color of mana spent to cast it.)',
          ),
        ];
      }
      if (replacement.count.kind === 'lifeGainedThisTurn') {
        return [
          plainRow(
            `${sourceReference} enters with X ${counterName(replacement.counter)} counters on it, where X is the amount of life you've gained this turn.`,
          ),
        ];
      }
      if (replacement.count.kind === 'manaSpentToCast') {
        return [
          plainRow(
            `${sourceReference} enters with a number of ${counterName(replacement.counter)} counters on it equal to the amount of mana spent to cast it.`,
          ),
        ];
      }
      if (replacement.count.kind === 'otherRedAndGreenCreaturesYouControl') {
        return [
          plainRow(
            `${sourceReference} enters with ${counterPhrase(replacement.counter, 1)} on it for each other red creature you control and ${counterPhrase(replacement.counter, 1)} on it for each other green creature you control.`,
          ),
        ];
      }
      if (replacement.count.kind === 'greatestControlledCreatures') {
        return [
          plainRow(
            `${sourceReference} enters with a number of ${counterName(replacement.counter)} counters on it equal to the greatest number of creatures a player controls.`,
          ),
        ];
      }
      if (replacement.count.kind === 'controllerLifeTotal') {
        return [
          plainRow(
            `${sourceReference} enters with X ${counterName(replacement.counter)} counters on it, where X is your life total.`,
          ),
        ];
      }
      if (replacement.count.kind === 'graveyardSubtypeCount') {
        return [
          plainRow(
            `${sourceReference} enters with ${counterPhrase(replacement.counter, 1)} on it for each ${replacement.count.subtype} card in your graveyard.`,
          ),
        ];
      }
      if (replacement.count.kind === 'timesKicked') {
        const each = replacement.count.each;
        const self =
          card.kind === 'creature' && card.printedEntryReference === 'thisCreature'
            ? 'this creature'
            : sourceReference === card.name
              ? card.name
              : sourceReference.toLowerCase();
        return [
          plainRow(
            ('kicker' in card ? card.kicker : undefined)?.multi === true
              ? `${capitalize(self)} enters with ${counterPhrase(replacement.counter, each)} on it for each time it was kicked.`
              : `If ${self} was kicked, it enters with ${counterPhrase(replacement.counter, each)} on it.`,
          ),
        ];
      }
      return [
        plainRow(`${sourceReference} enters with X ${counterName(replacement.counter)} counters on it.`),
      ];
    }
    if (replacement.onlyIfPermanentLeftThisTurn === true) {
      return [
        plainRow(
          `${replacement.printedAbilityWord === undefined ? '' : `${replacement.printedAbilityWord} — `}${sourceReference} enters with ${counterPhrase(replacement.counter, replacement.count)} on it if a permanent left the battlefield under your control this turn.`,
        ),
      ];
    }
    if (replacement.onlyIfControllerAttackedThisTurn === true) {
      return [
        plainRow(
          `${replacement.printedAbilityWord === undefined ? '' : `${replacement.printedAbilityWord} — `}${sourceReference} enters with ${counterPhrase(replacement.counter, replacement.count)} on it if you attacked this turn.`,
        ),
      ];
    }
    if (replacement.onlyIfCreatureDiedThisTurn === true) {
      return [
        plainRow(
          `${replacement.printedAbilityWord === undefined ? '' : `${replacement.printedAbilityWord} — `}${sourceReference} enters with ${counterPhrase(replacement.counter, replacement.count)} on it if a creature died this turn.`,
        ),
      ];
    }
    if (replacement.printedStunReminder === true) {
      return [
        plainRow(
          `${sourceReference} enters ${replacement.alsoEntersTapped === true ? 'tapped ' : ''}with ${counterPhrase(replacement.counter, replacement.count)} on it. (If a permanent with a stun counter would become untapped, remove one from it instead.)`,
        ),
      ];
    }
    return [
      plainRow(
        `${sourceReference} enters ${replacement.alsoEntersTapped === true ? 'tapped and ' : ''}with ${counterPhrase(replacement.counter, replacement.count)} on it.`,
      ),
    ];
  }
  if (replacement.kind === 'sacrificeTwoUntappedLandsOrGraveyard') {
    return [
      plainRow(
        `If ${loweredReference} would enter, sacrifice two untapped lands instead. If you do, put ${loweredReference} onto the battlefield. If you don't, put it into its owner's graveyard.`,
      ),
    ];
  }
  if (replacement.kind === 'entersAsCopyOfCreature') {
    const filterAdjective =
      replacement.filter === undefined ? '' : filterAdjectives(replacement.filter, false);
    const controllerPhrase =
      replacement.controller === 'you'
        ? ' you control'
        : replacement.controller === 'opponent'
          ? ' an opponent controls'
          : ' on the battlefield';
    const kindPhrase =
      replacement.enchantmentOnly === true
        ? 'enchantment'
        : replacement.artifactOnly === true
          ? 'artifact'
          : replacement.artifactOrCreature === true
            ? 'artifact or creature'
            : 'creature';
    const selfNoun =
      replacement.enchantmentOnly === true
        ? 'this enchantment'
        : replacement.artifactOnly === true
          ? 'this artifact'
          : 'this creature';
    const copyClause =
      replacement.anyNonlandPermanent === true
        ? 'You may have this creature enter as a copy of any nonland permanent on the battlefield'
        : `You may have ${selfNoun} enter as a copy of ${replacement.controller === undefined ? 'any' : 'a'} ${filterAdjective}${kindPhrase}${controllerPhrase}`;
    const { except } = replacement;
    if (replacement.embalmCopyException === true) {
      return [
        plainRow(
          `${copyClause}, except if this creature was embalmed, the token has no mana cost, it's white, and it's a Zombie in addition to its other types.`,
        ),
      ];
    }
    if (except === undefined) return [plainRow(`${copyClause}.`)];
    const artifactClause =
      except.addArtifactType === true ? ["it's an artifact in addition to its other types"] : [];
    const subtypeClause =
      except.addSubtypes === undefined
        ? []
        : [
            `it's ${articleForWord(except.addSubtypes[0]!)} ${except.printedSpaceJoinedSubtypes === true ? except.addSubtypes.join(' ') : joinWithAnd(except.addSubtypes)} in addition to its other types`,
          ];
    const grantedAbilities = [
      ...(except.addTriggeredAbilities ?? []).map(
        (ability) => `"${renderTriggeredAbility(ability, card.name, card.kind)}"`,
      ),
      ...(except.addActivatedAbilities ?? []).map(
        (ability) => `"${renderActivatedAbility(ability, card.name, card.kind)}"`,
      ),
    ];
    const abilityClause = grantedAbilities.length === 0 ? [] : [`it has ${joinWithAnd(grantedAbilities)}`];
    const clauses = joinWithAnd([...artifactClause, ...subtypeClause, ...abilityClause]);
    return [plainRow(`${copyClause}, except ${clauses}${abilityClause.length === 0 ? '.' : ''}`)];
  }
  if (replacement.kind === 'putCounterOnControlledPermanent') {
    return [
      plainRow(
        `As ${loweredReference} enters, put ${counterPhrase(replacement.counter, replacement.count)} on ${articleForWord(replacement.permanentType)} ${replacement.permanentType} you control.`,
      ),
    ];
  }
  if (replacement.kind === 'entersAsCharacteristicChoice') {
    const modeText = (mode: EntryCharacteristicMode): string => {
      const addedTypes = mode.addSubtypes === undefined ? '' : `${mode.addSubtypes.join(' ')} `;
      const artifact = isArtifact(card) ? 'artifact ' : '';
      const keywords =
        mode.addKeywords === undefined && mode.addKeywordAbilities === undefined
          ? ''
          : ` with ${joinWithAnd([
              ...(mode.addKeywords ?? []).map((keyword) => KEYWORD_PRINT_NAMES[keyword].toLowerCase()),
              ...(mode.addKeywordAbilities ?? []).flatMap((ability) =>
                keywordAbilityLines([ability]).map((line) => line.toLowerCase()),
              ),
            ])}`;
      const retainedTypes = mode.addSubtypes === undefined ? '' : ' in addition to its other types';
      return `a ${String(mode.power)}/${String(mode.toughness)} ${addedTypes}${artifact}creature${keywords}${retainedTypes}`;
    };
    const choices = joinWithOr(replacement.modes.map(modeText));
    const defenderReminder = replacement.modes.some((mode) =>
      mode.addKeywordAbilities?.some((ability) => ability.kind === 'defender'),
    )
      ? " (A creature with defender can't attack.)"
      : '';
    return [plainRow(`As this creature enters, it becomes your choice of ${choices}.${defenderReminder}`)];
  }
  if (replacement.kind === 'choosePlayer') {
    return [
      plainRow(
        `As ${loweredReference} enters, ${replacement.opponentOnly === true ? 'choose an opponent' : 'choose a player'}.`,
      ),
    ];
  }
  if (replacement.kind === 'chooseColor') {
    return [plainRow(`As ${loweredReference} enters, choose a color.`)];
  }
  if (replacement.kind === 'chooseTwoColors') {
    return [plainRow('As this artifact enters, choose two colors.')];
  }
  if (replacement.kind === 'revealOpponentHandChooseNonlandName') {
    const shortName = card.name.includes(',') ? card.name.split(',')[0]! : loweredReference;
    return [
      plainRow(
        `As ${shortName} enters, each opponent reveals their hand. You choose the name of a nonland card revealed this way.`,
      ),
    ];
  }
  if (replacement.kind === 'chooseAnotherCreatureYouControl') {
    return [plainRow(`As ${loweredReference} enters, choose another creature you control.`)];
  }
  if (replacement.kind === 'removeAllCountersFromAllPermanentsAndEnterWithPlusOnePlusOne') {
    return [
      plainRow(
        `As ${loweredReference} enters, remove all counters from all permanents. ${sourceReference} enters with a +1/+1 counter on it for each counter removed this way.`,
      ),
    ];
  }
  if (replacement.kind === 'riot') {
    return [
      plainRow(
        replacement.printedReminder === true
          ? 'Riot (This creature enters with your choice of a +1/+1 counter or haste.)'
          : 'Riot',
      ),
    ];
  }
  if (replacement.kind === 'chooseAColor') {
    return [plainRow(`As ${loweredReference} enters, choose a color.`)];
  }
  if (replacement.kind === 'chooseCreatureType') {
    return [plainRow(`As ${loweredReference} enters, choose a creature type.`)];
  }
  if (replacement.kind === 'chooseBasicLandType') {
    return [plainRow(`As ${loweredReference} enters, choose a basic land type.`)];
  }
  if (replacement.kind === 'chooseCardType') {
    return [plainRow(`As ${loweredReference} enters, choose a card type.`)];
  }
  if (replacement.kind === 'imprintExileGraveyardCreature') {
    const ref =
      card.kind === 'artifact' && card.subtypes.includes('Vehicle') ? 'this Vehicle' : loweredReference;
    return [plainRow(`Imprint \u2014 As ${ref} enters, exile a creature card from a graveyard.`)];
  }
  if (replacement.kind === 'discardLandOrPutIntoGraveyard') {
    return [
      plainRow(
        `If ${loweredReference} would enter, you may discard a land card instead. If you do, put ${loweredReference} onto the battlefield. If you don't, put it into its owner's graveyard.`,
      ),
    ];
  }
  if (replacement.kind === 'createTibaltEmblem') {
    const shortName = card.name.split(',')[0] ?? card.name;
    return [
      plainRow(
        `As ${shortName} enters, you get an emblem with "You may play cards exiled with ${card.name}, and you may spend mana as though it were mana of any color to cast those spells."`,
      ),
    ];
  }
  if (replacement.kind === 'entersWithCountersEqualToGreatestOtherCreaturePower') {
    return [
      plainRow(
        `${sourceReference} enters with X ${counterPhrase(replacement.counter, 2).replace(/^two /u, '')} on it, where X is the greatest power among other creatures you control.`,
      ),
    ];
  }
  if (replacement.kind === 'chooseParity') {
    return [plainRow(`As ${loweredReference} enters, choose odd or even. (Zero is even.)`)];
  }
  if (replacement.kind === 'becomesDayIfNeither') {
    return [plainRow(`If it's neither day nor night, it becomes day as ${loweredReference} enters.`)];
  }
  if (replacement.kind === 'eachPlayerChoosesWarOrPeace') {
    return [plainRow(`As ${loweredReference} enters, each player chooses war or peace.`)];
  }
  if (replacement.kind === 'exileAnyNumberFromGraveyard') {
    const noun =
      replacement.filter.cardTypes?.length === 1 ? `${replacement.filter.cardTypes[0]} cards` : 'cards';
    return [plainRow(`As ${loweredReference} enters, exile any number of ${noun} from your graveyard.`)];
  }
  if (replacement.kind === 'moltenSentryFlip') {
    return [
      plainRow(
        'As this creature enters, flip a coin. If the coin comes up heads, this creature enters as a 5/2 creature with haste. If it comes up tails, this creature enters as a 2/5 creature with defender.',
      ),
    ];
  }
  if (replacement.kind === 'chooseCardName') {
    if ('lookAtOpponentHand' in replacement && replacement.lookAtOpponentHand === true) {
      return [plainRow("As this artifact enters, look at an opponent's hand, then choose any card name.")];
    }
    const noncreature = 'noncreature' in replacement && replacement.noncreature === true;
    const nonland =
      ('nonlandOnly' in replacement && replacement.nonlandOnly === true) ||
      ('nonland' in replacement && replacement.nonland === true);
    const qualifier =
      noncreature && nonland
        ? 'noncreature, nonland '
        : noncreature
          ? 'noncreature '
          : nonland
            ? 'nonland '
            : '';
    const subject =
      card.kind === 'artifact'
        ? 'this artifact'
        : card.kind === 'enchantment'
          ? 'this enchantment'
          : 'this creature';
    return [plainRow(`As ${subject} enters, choose a ${qualifier}card name.`)];
  }
  const types = replacement.landTypes.map((type) => `${articleForWord(type)} ${type}`);
  return [plainRow(`${sourceReference} enters tapped unless you control ${types.join(' or ')}.`)];
}

/** A deck-building permission is printed text, but never an in-game ability. */
function deckConstructionRows(card: Card): readonly OracleRow[] {
  const rule = card.deckConstruction;
  if (rule === undefined) return [];
  if (rule.kind === 'canBeYourCommander') return [plainRow(`${card.name} can be your commander.`)];
  if (rule.kind === 'upToCopies')
    return [plainRow(`A deck can have up to ${numberWord(rule.count)} cards named ${card.name}.`)];
  return [plainRow(`A deck can have any number of cards named ${card.name}.`)];
}

/** A pregame permission prints before every rule the permanent has in play. */
function openingHandActionRows(card: Card): readonly OracleRow[] {
  const action = openingHandActionOf(card);
  if (action === undefined) return [];
  switch (action.kind) {
    case 'beginOnBattlefield':
      return [
        plainRow(
          `If ${action.printedSourceReference === 'thisCard' ? 'this card' : card.name} is in your opening hand, you may begin the game with it on the battlefield.`,
        ),
      ];
    case 'revealForOpeningEffect': {
      const { effect } = action;
      const tail =
        effect.kind === 'counterFirstOpponentSpellUnlessPays'
          ? `when each opponent casts their first spell of the game, counter that spell unless that player pays {${effect.generic}}.`
          : effect.kind === 'firstUpkeepEachOpponentMills'
            ? `at the beginning of the first upkeep, each opponent mills ${numberWord(effect.count)} cards.`
            : effect.kind === 'firstUpkeepEachOpponentLosesLifeGainTotal'
              ? `at the beginning of the first upkeep, each opponent loses ${effect.amount} life, then you gain life equal to the life lost this way.`
              : effect.kind === 'firstUpkeepCreateToken'
                ? `at the beginning of the first upkeep, create a ${effect.power}/${effect.toughness} ${effect.colors.map((c) => COLOR_WORDS[c]).join(' ')} ${effect.subtypes.join(' ')} creature token${effect.keywords.length > 0 ? ` with ${effect.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(', ')}` : ''}.`
                : `at the beginning of your first main phase of the game, add ${effect.produces.map((c) => `{${c}}`).join('')}.`;
      return [plainRow(`You may reveal this card from your opening hand. If you do, ${tail}`)];
    }
    case 'nonStartingPlayerBeginOnBattlefieldWithCounter':
      return [
        plainRow(
          `If this card is in your opening hand and you're not the starting player, you may begin the game with ${card.name} on the battlefield with ${counterPhrase(action.counter, 1)} on it. If you do, exile a card from your hand.`,
        ),
      ];
  }
}

/** A casting rule lives above the spell's own instructions in its text box. */
const ORDINALS = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
  'thirteenth',
  'fourteenth',
  'fifteenth',
  'sixteenth',
  'seventeenth',
  'eighteenth',
  'nineteenth',
  'twentieth',
] as const;

function joinedAlternatives(words: readonly string[]): string {
  if (words.length === 1) return words[0] ?? '';
  if (words.length === 2) return `${words[0] ?? ''} or ${words[1] ?? ''}`;
  return `${words.slice(0, -1).join(', ')}, or ${words.at(-1) ?? ''}`;
}

/** Exact printed sentence for a card-level turn-history restriction. */
export function renderCastingRestriction(rule: CastingRestriction, subject: string): string {
  switch (rule.kind) {
    case 'prohibitedPlayerTurns':
      return `You can't cast ${subject} during your ${joinedAlternatives(rule.turns.map((turn) => ORDINALS[turn - 1] ?? `${String(turn)}th`))} turns of the game.`;
    case 'onlyIfControlsLegendaryCreatureOrPlaneswalker':
      return rule.printedReminder === true
        ? '(You may cast a legendary sorcery only if you control a legendary creature or planeswalker.)'
        : 'Cast this spell only if you control a legendary creature or planeswalker.';
    case 'onlyIf':
      return rule.condition.kind === 'beforeAttackersDeclared'
        ? 'Cast this spell only before attackers are declared.'
        : rule.condition.kind === 'combatAfterBlockersDeclared'
          ? 'Cast this spell only during combat after blockers are declared.'
          : `Cast this spell only if ${conditionClause(rule.condition)}.`;
  }
}

/** The current legendary-name template used by Rakdos's atomic casting bundle. */
export function renderOpponentLifeLossCastingRestriction(subject: string): string {
  const printedSubject = subject.split(',')[0] ?? subject;
  return `You can't cast ${printedSubject} unless an opponent lost life this turn.`;
}

function castingRuleRows(card: Card): readonly OracleRow[] {
  const rows: OracleRow[] = [];
  if (card.kind === 'creature' && card.opponentsLifeLostThisTurnCasting === true) {
    rows.push(plainRow(renderOpponentLifeLossCastingRestriction(card.name)));
  }
  if (isCastable(card) && card.castingRestriction !== undefined) {
    rows.push(plainRow(renderCastingRestriction(card.castingRestriction, card.name)));
  }
  if (isCastable(card) && card.conditionalFlash !== undefined) {
    const cf = card.conditionalFlash;
    const lead = cf.abilityWord === undefined ? '' : `${cf.abilityWord} — `;
    const reminder =
      cf.printedFlashReminder === true ? ' (You may cast it any time you could cast an instant.)' : '';
    rows.push(
      plainRow(
        `${lead}If ${conditionClause(cf.condition)}, you may cast this spell as though it had flash.${reminder}`,
      ),
    );
  }
  if (isCastable(card) && card.flashWithAdditionalCost !== undefined) {
    const fc = card.flashWithAdditionalCost;
    const reminder =
      fc.printedFlashReminder === true ? ' (You may cast it any time you could cast an instant.)' : '';
    rows.push(
      plainRow(
        `You may cast this spell as though it had flash if you pay ${formatManaCost(fc.mana)} more to cast it.${reminder}`,
      ),
    );
  }
  if (isCastable(card) && card.selfCostReduction !== undefined) {
    const self = card.selfCostReduction;
    if (self.undaunted === true) {
      const rem =
        self.printedReminder === true ? ' (This spell costs {1} less to cast for each opponent.)' : '';
      rows.push(plainRow(`Undaunted${rem}`));
    } else if (self.devotion !== undefined) {
      const word = COLOR_WORDS[self.devotion];
      const rem =
        self.printedReminder === true
          ? ` (Each {${self.devotion}} in the mana costs of permanents you control counts toward your devotion to ${word}.)`
          : '';
      rows.push(plainRow(`This spell costs {X} less to cast, where X is your devotion to ${word}.${rem}`));
    } else if (self.greatestControlledCreaturePower === true) {
      rows.push(
        plainRow(
          'This spell costs {X} less to cast, where X is the greatest power among creatures you control.',
        ),
      );
    } else if (self.affinityLabel !== undefined && self.forEach !== undefined) {
      const rem =
        self.printedReminder === true
          ? ` (This spell costs {${String(self.amount)}} less to cast for each ${filteredCountNoun(self.forEach, false)}${filteredCountLocation(self.forEach)}.)`
          : '';
      rows.push(plainRow(`Affinity for ${self.affinityLabel}${rem}`));
    } else {
      const costSymbol = self.colored !== undefined ? `{${self.colored}}` : `{${String(self.amount)}}`;
      const tail =
        self.forEach !== undefined
          ? `for each ${filteredCountNoun(self.forEach, false)}${filteredCountLocation(self.forEach)}`
          : self.forEachDiscardedThisTurn === true
            ? "for each card you've cycled or discarded this turn"
            : self.forEachCardTypeInYourGraveyard === true
              ? 'for each card type among cards in your graveyard'
              : self.forEachAttackingCreature === true
                ? 'for each attacking creature you control'
                : self.forEachAttackingCreatureAny === true
                  ? 'for each attacking creature'
                  : self.forEachCreatureYouAttackedWithThisTurn === true
                    ? 'for each creature you attacked with this turn'
                    : self.forEachLifeGainedThisTurn === true
                      ? 'for each 1 life you gained this turn'
                      : self.forEachBasicLandType === true
                        ? 'for each basic land type among lands you control'
                        : self.ifTargetsControlledSubtype !== undefined
                          ? `if it targets ${articleForWord(self.ifTargetsControlledSubtype)} ${self.ifTargetsControlledSubtype} you control`
                          : self.ifTargetsTapped !== undefined
                            ? `if it targets a tapped ${self.ifTargetsTapped}`
                            : self.targetsSpellOrAbilityTargetingControlledCreatureMinPower !== undefined
                              ? `if it targets a spell or ability that targets a creature you control with power ${String(self.targetsSpellOrAbilityTargetingControlledCreatureMinPower)} or greater`
                              : `if ${conditionClause(self.condition!)}`;
      rows.push(
        plainRow(
          `${self.abilityWord === undefined ? '' : `${self.abilityWord} — `}This spell costs ${costSymbol} less to cast ${tail}.`,
        ),
      );
    }
  }
  if (card.cannotBeCountered === true) rows.push(plainRow("This spell can't be countered."));
  if (card.cannotBeCounteredIf !== undefined) {
    const cbc = card.cannotBeCounteredIf;
    const prefix = cbc.abilityWord ? `${cbc.abilityWord} — ` : '';
    rows.push(plainRow(`${prefix}If ${conditionClause(cbc.condition)}, this spell can't be countered.`));
  }
  if (isSpellCard(card) && card.targetCostIncrease !== undefined) {
    const increase = card.targetCostIncrease;
    const amount =
      'genericPerTargetBeyondFirst' in increase
        ? `{${String(increase.genericPerTargetBeyondFirst)}}`
        : striveCostText(increase.manaPerTargetBeyondFirst, increase.printedColorOrder);
    const lead = 'printedAbilityWord' in increase ? `${increase.printedAbilityWord} — ` : '';
    rows.push(plainRow(`${lead}This spell costs ${amount} more to cast for each target beyond the first.`));
  }
  return rows;
}

/** A strive surcharge as printed: generic first, then each colored pip in the printed order. */
function striveCostText(cost: ManaCost, order: readonly Color[] | undefined): string {
  if (order === undefined) return formatManaCost(cost);
  const pips = order.flatMap((color) => Array.from({ length: cost[color] }, () => `{${color}}`));
  return `${cost.generic > 0 ? `{${String(cost.generic)}}` : ''}${pips.join('')}`;
}

function kickerRows(card: Card): readonly OracleRow[] {
  if (!isCastable(card) || card.kicker === undefined) return [];
  const { cost, secondCost, sacrificeMatching, multi, xCantBeZero, printedReminder } = card.kicker;
  if (xCantBeZero === true) {
    return [
      plainRow(
        printedReminder === true
          ? "Kicker {X}. X can't be 0. (You may pay an additional {X} as you cast this spell.)"
          : "Kicker {X}. X can't be 0.",
      ),
    ];
  }
  const label = multi === true ? 'Multikicker' : 'Kicker';
  if (secondCost !== undefined) {
    const firstText = formatManaCost(cost);
    const secondText = formatManaCost(secondCost);
    const reminder = `You may pay an additional ${firstText} and/or ${secondText} as you cast this spell.`;
    return [
      plainRow(
        printedReminder === true
          ? `${label} ${firstText} and/or ${secondText} (${reminder})`
          : `${label} ${firstText} and/or ${secondText}`,
      ),
    ];
  }
  if (sacrificeMatching !== undefined) {
    const sacText = sacrificeMatchingText(sacrificeMatching);
    const sacLower = sacText.charAt(0).toLowerCase() + sacText.slice(1);
    const reminder = `You may ${sacLower} in addition to any other costs as you cast this spell.`;
    return [
      plainRow(printedReminder === true ? `${label}—${sacText}. (${reminder})` : `${label}—${sacText}.`),
    ];
  }
  const text = formatManaCost(cost);
  const reminder =
    multi === true
      ? `You may pay an additional ${text} any number of times as you cast this spell.`
      : `You may pay an additional ${text} as you cast this spell.`;
  return [plainRow(printedReminder === true ? `${label} ${text} (${reminder})` : `${label} ${text}`)];
}

/** A spell's paid non-mana clause, above the instruction it purchases. */
function buybackRows(card: Card): readonly OracleRow[] {
  if (!isCastable(card) || card.buyback === undefined) return [];
  const { mana, payLife, sacrificeMatching, discard, printedReminder } = card.buyback;
  const nonManaParts: string[] = [];
  const reminderVerbs: string[] = [];
  if (payLife !== undefined) {
    nonManaParts.push(`Pay ${String(payLife)} life`);
    reminderVerbs.push(`pay ${String(payLife)} life`);
  }
  if (sacrificeMatching !== undefined) {
    const text = sacrificeMatchingText(sacrificeMatching);
    nonManaParts.push(capitalize(text));
    reminderVerbs.push(
      text
        .toLowerCase()
        .replace(/^sacrifice /u, 'sacrifice ')
        .replace(/\b([A-Z][a-z]+)\b/gu, (m) => m),
    );
  }
  if (discard !== undefined) {
    const phrase = discard === 1 ? 'a card' : `${numberWord(discard)} cards`;
    nonManaParts.push(`Discard ${phrase}`);
    reminderVerbs.push(`discard ${phrase}`);
  }
  if (mana !== undefined && nonManaParts.length === 0) {
    const cost = formatManaCost(mana);
    const reminder =
      printedReminder === true
        ? ` (You may pay an additional ${cost} as you cast this spell. If you do, put this card into your hand as it resolves.)`
        : '';
    return [plainRow(`Buyback ${cost}${reminder}`)];
  }
  const parts = [...(mana !== undefined ? [formatManaCost(mana)] : []), ...nonManaParts];
  const verbPhrase =
    mana !== undefined
      ? `pay ${formatManaCost(mana)} and ${reminderVerbs.join(' and ')}`
      : sacrificeMatching !== undefined
        ? sacrificeMatchingText(sacrificeMatching)
            .replace(/^Sacrifice /u, 'sacrifice ')
            .replace(/^sacrifice /u, 'sacrifice ')
        : reminderVerbs.join(' and ');
  const reminder =
    printedReminder === true
      ? ` (You may ${verbPhrase} in addition to any other costs as you cast this spell. If you do, put this card into your hand as it resolves.)`
      : '';
  return [plainRow(`Buyback\u2014${parts.join(', ')}.${reminder}`)];
}

function flashbackRows(card: Card): readonly OracleRow[] {
  if ((card.kind !== 'instant' && card.kind !== 'sorcery') || card.flashback === undefined) return [];
  const reminder =
    card.printedFlashbackReminder === 'standard'
      ? ' (You may cast this card from your graveyard for its flashback cost. Then exile it.)'
      : card.printedFlashbackReminder === 'additionalCosts'
        ? ' (You may cast this card from your graveyard for its flashback cost and any additional costs. Then exile it.)'
        : '';
  const extra = card.flashbackCost;
  if (extra === undefined) {
    return [plainRow(`Flashback ${formatManaCost(card.flashback)}${reminder}`)];
  }
  if (extra.commanderDiscount === true) {
    return [
      plainRow(
        `Flashback ${formatManaCost(card.flashback)}. This spell costs {X} less to cast this way, where X is the greatest mana value of a commander you own on the battlefield or in the command zone.${reminder}`,
      ),
    ];
  }
  const parts: string[] = [];
  if (manaValue(card.flashback) > 0 || card.flashback.hasX) {
    parts.push(formatManaCost(card.flashback));
  }
  if (extra.payLife !== undefined) parts.push(`Pay ${String(extra.payLife)} life`);
  if (extra.sacrificeMatching !== undefined) {
    parts.push(capitalize(sacrificeMatchingText(extra.sacrificeMatching)));
  }
  if (extra.tapMatching !== undefined) {
    const countWord =
      extra.tapMatching.count === 1
        ? articleForWord(scopeNoun(extra.tapMatching.filter, false))
        : numberWord(extra.tapMatching.count);
    parts.push(
      `Tap ${countWord} untapped ${scopeNoun(extra.tapMatching.filter, extra.tapMatching.count !== 1)} you control`,
    );
  }
  if (extra.discard !== undefined) {
    parts.push(extra.discard === 1 ? 'Discard a card' : `Discard ${numberWord(extra.discard)} cards`);
  }
  if (extra.discardChosenX === true) {
    parts.push('Discard X cards');
  }
  if (extra.sacrificeSubtypeChosenX !== undefined) {
    parts.push(`Sacrifice X ${englishPlural(extra.sacrificeSubtypeChosenX)}`);
  }
  if (extra.exileGraveyardChosenX !== undefined) {
    const colorWord =
      extra.exileGraveyardChosenX.color === undefined
        ? ''
        : `${COLOR_WORDS[extra.exileGraveyardChosenX.color]} `;
    parts.push(`Exile X ${colorWord}cards from your graveyard`);
    if (extra.exileGraveyardChosenX.printedSelfExcludeReminder === true) {
      return [
        plainRow(
          `Flashback\u2014${parts.join(', ')}. (You may cast this card from your graveyard for its flashback cost, then exile it. You can't exile ${card.name} to pay for its own flashback cost.)`,
        ),
      ];
    }
  }
  if (extra.removeLoyaltyCountersChosenX === true) {
    parts.push('Remove X loyalty counters from among planeswalkers you control');
    return [
      plainRow(
        `Flashback\u2014${parts.join(', ')}. If you cast this spell this way, X can't be 0.${reminder}`,
      ),
    ];
  }
  return [plainRow(`Flashback\u2014${parts.join(', ')}.${reminder}`)];
}

function escapeRows(card: Card): readonly OracleRow[] {
  if (!isCastable(card) || card.escape === undefined) return [];
  const { mana, exileCount, exileControlledLand, exileFourCardTypes, printedReminder } = card.escape;
  const parts = [formatManaCost(mana)];
  if (exileControlledLand === true) parts.push('Exile a land you control');
  if (exileFourCardTypes === true) {
    parts.push('Exile any number of other cards from your graveyard with four or more card types among them');
  } else {
    const countPhrase = exileCount === 1 ? 'another card' : `${numberWord(exileCount)} other cards`;
    parts.push(`Exile ${countPhrase} from your graveyard`);
  }
  const reminder =
    printedReminder === true ? ' (You may cast this card from your graveyard for its escape cost.)' : '';
  return [plainRow(`Escape\u2014${parts.join(', ')}.${reminder}`)];
}

function additionalCostRows(card: Card): readonly OracleRow[] {
  if (!isCastable(card) || card.additionalCost === undefined) return [];
  if ('optionalSacrificeAnyNumberForManaReduction' in card.additionalCost) {
    const { filter, reductionPerSacrificed } = card.additionalCost.optionalSacrificeAnyNumberForManaReduction;
    const plural = scopeNoun(filter, true);
    const singular = scopeNoun(filter, false);
    return [
      plainRow(
        `As an additional cost to cast this spell, you may sacrifice any number of ${plural}. This spell costs {${String(reductionPerSacrificed)}} less to cast for each ${singular} sacrificed this way.`,
      ),
    ];
  }
  if ('optionalExileFromGraveyardForManaReduction' in card.additionalCost) {
    const { filter, reductionPerExiled } = card.additionalCost.optionalExileFromGraveyardForManaReduction;
    const baseNoun = scopeNoun(filter, true);
    const plural = (baseNoun.endsWith('s') ? baseNoun : `${baseNoun}s`)
      .replace(/cardss$/u, 'cards')
      .replace(/creatures$/u, 'creature cards');
    return [
      plainRow(
        `As an additional cost to cast this spell, you may exile any number of ${plural} from your graveyard. This spell costs {${String(reductionPerExiled)}} less to cast for each card exiled this way.`,
      ),
    ];
  }
  if ('optionalRevealFromHand' in card.additionalCost) {
    return [
      plainRow(
        `As an additional cost to cast this spell, you may reveal ${cardFilterPhrase(card.additionalCost.optionalRevealFromHand)} from your hand.`,
      ),
    ];
  }
  const payment =
    'sacrificeMatching' in card.additionalCost
      ? sacrificeMatchingText(card.additionalCost.sacrificeMatching)
      : 'discardMatching' in card.additionalCost
        ? `Discard ${cardFilterPhrase(card.additionalCost.discardMatching)}`
        : 'sacrificeXMatching' in card.additionalCost
          ? `sacrifice X ${scopeNoun(card.additionalCost.sacrificeXMatching, true)}`
          : 'returnMatchingToHand' in card.additionalCost
            ? `return ${numberWord(card.additionalCost.returnMatchingToHand.count)} ${scopeNoun(card.additionalCost.returnMatchingToHand.filter, card.additionalCost.returnMatchingToHand.count !== 1)} you control to its owner's hand`
            : 'tapMatching' in card.additionalCost
              ? card.additionalCost.tapMatching.count === 1
                ? `tap an untapped ${scopeNoun(card.additionalCost.tapMatching.filter, false)} you control`
                : `tap ${numberWord(card.additionalCost.tapMatching.count)} untapped ${scopeNoun(card.additionalCost.tapMatching.filter, true)} you control`
              : 'revealMatching' in card.additionalCost
                ? `Reveal ${cardFilterPhrase(card.additionalCost.revealMatching)} from your hand`
                : 'revealMatchingOrPay' in card.additionalCost
                  ? `Reveal ${cardFilterPhrase(card.additionalCost.revealMatchingOrPay.filter)} from your hand or pay ${formatManaCost(card.additionalCost.revealMatchingOrPay.mana)}`
                  : 'revealMatchingOrPayMana' in card.additionalCost
                    ? `Reveal ${cardFilterPhrase(card.additionalCost.revealMatchingOrPayMana.filter)} from your hand or pay ${formatManaCost(card.additionalCost.revealMatchingOrPayMana.mana)}`
                    : 'returnPermanentToHand' in card.additionalCost
                      ? `Return ${cardFilterPhrase(card.additionalCost.returnPermanentToHand.filter)} you control to its owner's hand`
                      : 'exileCardsFromGraveyard' in card.additionalCost
                        ? 'Exile X cards from your graveyard'
                        : 'payXLife' in card.additionalCost
                          ? 'Pay X life'
                          : 'exileFromGraveyard' in card.additionalCost
                            ? exileFromGraveyardCostText(card.additionalCost.exileFromGraveyard)
                            : 'discardOrPayLife' in card.additionalCost
                              ? `discard ${card.additionalCost.discardOrPayLife.discard === 1 ? 'a card' : `${numberWord(card.additionalCost.discardOrPayLife.discard)} cards`} or pay ${String(card.additionalCost.discardOrPayLife.life)} life`
                              : 'sacrificeCreatureOrDiscard' in card.additionalCost
                                ? 'sacrifice a creature or discard a card'
                                : 'Discard a card';
  return [plainRow(`As an additional cost to cast this spell, ${asClause(payment, card.name)}.`)];
}

function alternativeCostConditionText(
  condition: Extract<SpellAlternativeCost, { kind: 'conditionalMana' }>['condition'],
): string {
  switch (condition.kind) {
    case 'opponentCreaturesEnteredThisTurnAtLeast':
      return condition.count === 1
        ? 'If an opponent had a creature enter the battlefield under their control this turn'
        : `If an opponent had ${numberWord(condition.count)} or more creatures enter the battlefield under their control this turn`;
    case 'attackingCreaturesAtLeast':
      return `If ${numberWord(condition.count)} or more creatures are attacking`;
    case 'attackingCreaturesExactly':
      return condition.count === 1
        ? 'If exactly one creature is attacking'
        : `If exactly ${numberWord(condition.count)} creatures are attacking`;
    case 'opponentDrewCardsThisTurnAtLeast':
      return condition.count === 1
        ? 'If an opponent drew a card this turn'
        : `If an opponent drew ${numberWord(condition.count)} or more cards this turn`;
    case 'opponentCastSpellsThisTurnAtLeast':
      return condition.count === 1
        ? 'If an opponent cast a spell this turn'
        : `If an opponent cast ${numberWord(condition.count)} or more spells this turn`;
    case 'opponentSearchedLibraryThisTurn':
      return 'If an opponent searched their library this turn';
    case 'opponentGainedLifeThisTurn':
      return 'If an opponent gained life this turn';
    case 'opponentCardsPutIntoGraveyardThisTurnAtLeast':
      return condition.count === 1
        ? 'If an opponent had a card put into their graveyard from anywhere this turn'
        : `If an opponent had ${numberWord(condition.count)} or more cards put into their graveyard from anywhere this turn`;
    case 'dealtDamageByCreaturesThisTurnAtLeast':
      return condition.count === 1
        ? "If you've been dealt damage by a creature this turn"
        : `If you've been dealt damage by ${numberWord(condition.count)} or more creatures this turn`;
    case 'opponentLandsEnteredThisTurnAtLeast':
      return condition.count === 1
        ? 'If an opponent had a land enter the battlefield under their control this turn'
        : `If an opponent had ${numberWord(condition.count)} or more lands enter the battlefield under their control this turn`;
    case 'opponentArtifactsEnteredThisTurnAtLeast':
      return condition.count === 1
        ? 'If an opponent had an artifact enter the battlefield under their control this turn'
        : `If an opponent had ${numberWord(condition.count)} or more artifacts enter the battlefield under their control this turn`;
    case 'noncreaturePermanentDestroyedByOpponentThisTurn':
      return 'If a noncreature permanent under your control was destroyed this turn by a spell or ability an opponent controlled';
    case 'creatureSpellCounteredByOpponentThisTurn':
      return 'If a creature spell you cast this turn was countered by a spell or ability an opponent controlled';
    case 'opponentControlsSubtypeAndYouControlSubtype':
      return `If an opponent controls ${withArticle(condition.opponentSubtype)} and you control ${withArticle(condition.yourSubtype)}`;
    case 'attackingCreatureMatches': {
      const colorPart =
        condition.colors !== undefined && condition.colors.length > 0
          ? `${colorPhrase(condition.colors)} `
          : '';
      const kwPart =
        condition.keywords !== undefined && condition.keywords.length > 0
          ? ` with ${joinWithAnd(condition.keywords.map((kw) => KEYWORD_PRINT_NAMES[kw]))}`
          : '';
      return `If a ${colorPart}creature${kwPart} is attacking`;
    }
    case 'opponentCreatureOfColorEnteredThisTurn':
      return `If an opponent had a ${COLOR_WORDS[condition.color]} creature enter the battlefield under their control this turn`;
    case 'opponentCastSpellOfColorThisTurn':
      return `If an opponent cast a ${COLOR_WORDS[condition.color]} spell this turn`;
    case 'youDiscardedCardThisTurn':
      return "As long as you've discarded a card this turn";
    case 'always':
      return '';
    case 'controlsCommander':
      return 'If you control a commander';
    case 'firstSpellCastThisGame':
      return "If this spell is the first spell you've cast this game";
    case 'yourTurn':
      return "If it's your turn";
    case 'controlsBasicLandType':
      return `If you control ${articleForWord(condition.subtype)} ${condition.subtype}`;
    case 'youCastSpellOfColorThisTurn':
      return `If you've cast another ${COLOR_WORDS[condition.color]} spell this turn`;
    case 'opponentCastMatchingSpellThisTurn': {
      const colorWord = condition.color === undefined ? '' : `${COLOR_WORDS[condition.color]} `;
      const typesWord = joinWithOr(condition.cardTypes);
      const phrase = `${colorWord}${typesWord}`;
      return `If an opponent cast ${articleForWord(phrase)} ${phrase} spell this turn`;
    }
    default:
      return assertNever(condition, 'alternativeCostConditionText');
  }
}

/** The exact Oracle sentence for the supported CR 118.9 alternatives. */
export function renderAlternativeCost(cost: SpellAlternativeCost): string {
  if (cost.kind === 'conditionalMana') {
    if (cost.condition.kind === 'always') {
      return `You may pay ${formatManaCost(cost.mana)} rather than pay this spell's mana cost.`;
    }
    if (cost.withoutPayingManaCost === true) {
      const spellRef = cost.printedItInsteadOfThisSpell === true ? 'it' : 'this spell';
      return `${alternativeCostConditionText(cost.condition)}, you may cast ${spellRef} without paying its mana cost.`;
    }
    if (cost.condition.kind === 'youDiscardedCardThisTurn') {
      return `${alternativeCostConditionText(cost.condition)}, you may pay ${formatManaCost(cost.mana)} to cast this spell.`;
    }
    return `${alternativeCostConditionText(cost.condition)}, you may pay ${formatManaCost(cost.mana)} rather than pay this spell's mana cost.`;
  }
  if (cost.kind === 'payLife') {
    const cond = cost.condition === undefined ? '' : `${alternativeCostConditionText(cost.condition)}, `;
    const lead = cond.length > 0 ? `${cond}you may ` : 'You may ';
    return `${lead}pay ${String(cost.payLife)} life rather than pay this spell's mana cost.`;
  }
  if (cost.kind === 'exileFromHand') {
    const prefix = cost.notYourTurn === true ? "If it's not your turn, you may " : 'You may ';
    const life = cost.payLife !== undefined ? `pay ${String(cost.payLife)} life and ` : '';
    const mv = cost.manaValueEqualsX === true ? ' with mana value X' : '';
    const count = cost.count ?? 1;
    const cardPhrase =
      count === 1
        ? `a ${COLOR_WORDS[cost.color]} card`
        : `${numberWord(count)} ${COLOR_WORDS[cost.color]} cards`;
    return `${prefix}${life}exile ${cardPhrase}${mv} from your hand rather than pay this spell's mana cost.`;
  }
  if (cost.kind === 'returnPermanentToHand') {
    const noun = scopeNoun(cost.filter, cost.count !== 1);
    const qty = cost.count === 1 ? articleForWord(noun) : numberWord(cost.count);
    const owner = cost.count === 1 ? "its owner's hand" : "their owners' hands";
    const manaLead = cost.mana !== undefined ? `pay ${formatManaCost(cost.mana)} and ` : '';
    return `You may ${manaLead}return ${qty} ${noun} you control to ${owner} rather than pay this spell's mana cost.`;
  }
  if (cost.kind === 'manaAndTapMatching') {
    const tap = tapMatchingText(cost.tapMatching);
    const tapClause = `${tap[0]?.toLowerCase() ?? ''}${tap.slice(1)}`;
    const hasMana =
      cost.mana.generic > 0 ||
      cost.mana.W > 0 ||
      cost.mana.U > 0 ||
      cost.mana.B > 0 ||
      cost.mana.R > 0 ||
      cost.mana.G > 0 ||
      (cost.mana.C ?? 0) > 0;
    const cond = cost.condition === undefined ? '' : `${alternativeCostConditionText(cost.condition)}, `;
    const lead = cond.length > 0 ? `${cond}you may ` : 'You may ';
    const manaPart = hasMana ? `pay ${formatManaCost(cost.mana)} and ` : '';
    return `${lead}${manaPart}${tapClause} rather than pay this spell's mana cost.`;
  }
  const sacrifice = sacrificeMatchingText(cost.sacrificeMatching);
  const clause = `${sacrifice[0]?.toLowerCase() ?? ''}${sacrifice.slice(1)}`;
  const cond = cost.condition === undefined ? '' : `${alternativeCostConditionText(cost.condition)}, `;
  const lead = cond.length > 0 ? `${cond}you may ` : 'You may ';
  return cost.payLife !== undefined
    ? `${lead}pay ${cost.payLife} life and ${clause} rather than pay this spell's mana cost.`
    : `${lead}${clause} rather than pay this spell's mana cost.`;
}

/** A castable card's alternative payment, above its keywords and abilities. */
function alternativeCostRows(card: Card): readonly OracleRow[] {
  if (!isCastable(card) || card.alternativeCost === undefined) return [];
  return [plainRow(renderAlternativeCost(card.alternativeCost))];
}

function targetingRestrictionText(card: Card, restriction: TargetingRestriction): string {
  const subject = card.kind === 'creature' ? 'This creature' : 'This permanent';
  switch (restriction.kind) {
    case 'sourceLacksColor': {
      const color = COLOR_WORDS[restriction.color];
      return `${subject} can't be the target of non${color} spells or abilities from non${color} sources.`;
    }
    case 'sourceMatchesColorsAndOpponentController': {
      const colors = joinWithOr(restriction.colors.map((color) => COLOR_WORDS[color]));
      return `${subject} can't be the target of ${colors} spells your opponents control.`;
    }
    case 'opponentsAbilities':
      return `${subject} can't be the target of abilities your opponents control.`;
    default:
      return assertNever(restriction, 'targetingRestrictionText');
  }
}

function targetingRestrictionRows(card: Card): readonly OracleRow[] {
  return (card.targetingRestrictions ?? []).map((restriction) =>
    plainRow(targetingRestrictionText(card, restriction)),
  );
}

/** Rows before multi-line abilities are split; see `oracleRows`. */
function abilityRows(card: Card): readonly OracleRow[] {
  if (card.kind === 'land') {
    const rows: OracleRow[] = [];
    rows.push(...openingHandActionRows(card));
    rows.push(...castingRuleRows(card));
    // A land's text box starts with its keyword abilities, the way Darksteel
    // Citadel prints "Indestructible" above its mana ability. This branch used
    // to return before `keywordAbilityLines` was ever reached, which was
    // invisible while `checkKeywords` refused a keyword ability on any
    // noncreature; `mtg-rji` let one onto a land, and a dropped line here would
    // have been a card whose printed face disagreed with the kernel running it.
    if (card.printedEntryBeforeKeywords === true) rows.push(...entryReplacementRows(card));
    const landKeywordAbilities = card.keywordAbilities ?? [];
    const landTrailingKeywords = landKeywordAbilities.filter(
      (ability) => ability.kind === 'dredge' && ability.printedLast === true,
    );
    const landLeadingKeywords = landKeywordAbilities.filter(
      (ability) => !(ability.kind === 'dredge' && ability.printedLast === true),
    );
    if (card.keywords.length > 0) rows.push(printedKeywordRow(card, keywordRowText(card.keywords)));
    rows.push(...keywordAbilityLines(landLeadingKeywords).map((line) => printedKeywordRow(card, line)));
    rows.push(...targetingRestrictionRows(card));
    const manaPips = card.producesMana.map((color) => `{${color}}`);
    const manaChoices =
      card.printedManaCommaList === true && manaPips.length === 3
        ? joinWithOr(manaPips)
        : manaPips.join(' or ');
    const manaRow =
      card.producesMana.length === 0
        ? null
        : plainRow(
            isAnyColor(card.producesMana) ? '{T}: Add one mana of any color.' : `{T}: Add ${manaChoices}.`,
          );
    if (card.printedManaAbilityFirst === true && manaRow !== null) rows.push(manaRow);
    if (card.eachLandIsAlsoBasicLandType !== undefined) {
      rows.push(
        plainRow(
          `Each land is ${articleForWord(card.eachLandIsAlsoBasicLandType)} ${card.eachLandIsAlsoBasicLandType} in addition to its other land types.`,
        ),
      );
    }
    if (card.everyNonbasicLandType === true) {
      rows.push(plainRow('This land is every nonbasic land type.'));
    }
    if (card.gatesEnterUntapped === true) {
      rows.push(plainRow('Gates you control enter untapped.'));
    }
    if (card.printedEntryBeforeKeywords !== true) rows.push(...entryReplacementRows(card));
    if (card.chosenBasicLandTypeMode !== undefined) {
      rows.push(
        plainRow(
          card.chosenBasicLandTypeMode === 'inAddition'
            ? 'This land is the chosen type in addition to its other types.'
            : 'This land is the chosen type.',
        ),
      );
    }
    if (card.manaAbilitiesCostLife !== undefined) {
      rows.push(
        plainRow(
          `Mana abilities of this land cost an additional ${String(card.manaAbilitiesCostLife)} life to activate.`,
        ),
      );
    }
    if (isSagaCard(card)) {
      if (card.sagaChapters !== undefined) {
        const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'] as const;
        const maxChapter = Math.max(...card.sagaChapters.flatMap((chapter) => chapter.chapters));
        if (card.printedSagaReminder === true) {
          rows.push(
            plainRow(
              `(As this Saga enters and after your draw step, add a lore counter. Sacrifice after ${ROMAN[maxChapter] ?? String(maxChapter)}.)`,
            ),
          );
        }
        for (const chapter of card.sagaChapters) {
          const numerals = chapter.chapters.map((n) => ROMAN[n] ?? String(n)).join(', ');
          const body = renderEffectList(chapter.effects, 'this Saga', 'enchantment').join(' ');
          rows.push(plainRow(`${numerals} \u2014 ${body}`));
        }
      } else {
        const finalChapter = sagaFinalChapter(card.abilities);
        if (finalChapter !== null) rows.push(plainRow(sagaReminderText(finalChapter, false)));
      }
    }
    for (const ability of card.abilities) {
      if (isExaltedAbility(ability)) rows.push(printedKeywordRow(card, 'Exalted'));
      else if (ability.kind !== 'activated') rows.push(abilityRow(ability, card.name, card.kind));
    }
    if (card.printedManaAbilityFirst !== true && manaRow !== null) rows.push(manaRow);
    const activated = card.abilities.filter((ability) => ability.kind === 'activated');
    for (const ability of [
      ...activated.filter((ability) => !isCyclingFamilyAbility(ability)),
      ...activated.filter(isCyclingFamilyAbility),
    ]) {
      const row = abilityRow(ability, card.name, card.kind);
      const choice = ability.kind === 'activated' ? ability.effects[0] : undefined;
      const colors =
        choice?.kind === 'addMana' && isStaticManaProduces(choice.produces) ? choice.produces : [];
      rows.push(
        card.printedManaCommaList === true && colors.length === 3 && !isAnyColor(colors)
          ? {
              ...row,
              text: row.text.replace(
                `Add ${colors.map((color) => `{${color}}`).join(' or ')}.`,
                `Add ${joinWithOr(colors.map((color) => `{${color}}`))}.`,
              ),
            }
          : row,
      );
    }
    rows.push(...deckConstructionRows(card));
    rows.push(...keywordAbilityLines(landTrailingKeywords).map((line) => printedKeywordRow(card, line)));
    return rows;
  }
  const rows: OracleRow[] = [];
  if (card.kind === 'battle' && card.printedSiegeReminder === true) {
    rows.push(
      plainRow(
        "(As a Siege enters, choose an opponent to protect it. You and others can attack it. When it's defeated, exile it, then cast it transformed.)",
      ),
    );
  }
  if (card.kind !== 'battle' && card.printedHybridManaReminderRow === true) {
    const gloss = hybridManaReminderText(card.manaCost);
    if (gloss !== null) rows.push(plainRow(gloss));
  }
  if (isLandCreature(card)) {
    const manaPips = BASIC_LAND_TYPES.filter((landType) => card.subtypes.includes(landType)).map(
      (landType) => `{${BASIC_LAND_COLOR[landType]}}`,
    );
    if (manaPips.length > 0) {
      rows.push(
        plainRow(
          `(This land isn't a spell, it's affected by summoning sickness, and it has "{T}: Add ${manaPips.join(' or ')}.")`,
        ),
      );
    }
  }
  if (card.kind === 'creature' && card.companion !== undefined) {
    const text =
      card.companion.rule === 'atLeastTwentyExtraCards'
        ? 'Companion \u2014 Your starting deck contains at least twenty cards more than the minimum deck size.'
        : card.companion.rule === 'oddManaValuesAndLandsOnly'
          ? 'Companion \u2014 Your starting deck contains only cards with odd mana values and land cards.'
          : card.companion.rule === 'eachPermanentHasActivatedAbility'
            ? 'Companion \u2014 Each permanent card in your starting deck has an activated ability.'
            : card.companion.rule === 'singletonNonlands'
              ? 'Companion \u2014 Each nonland card in your starting deck has a different name.'
              : card.companion.rule === 'permanentsManaValueTwoOrLess'
                ? 'Companion \u2014 Each permanent card in your starting deck has mana value 2 or less.'
                : 'Companion \u2014 No card in your starting deck has more than one of the same mana symbol in its mana cost.';
    const rem =
      card.companion.printedReminder === true
        ? ' (If this card is your chosen companion, you may put it into your hand from outside the game for {3} as a sorcery.)'
        : '';
    rows.push(plainRow(`${text}${rem}`));
  }
  if (card.kind === 'creature' && card.emerge !== undefined) {
    const manaText = formatManaCost(card.emerge.cost);
    const fromNoun = card.emerge.from === 'artifact' ? 'an artifact' : 'a creature';
    const rem =
      card.emerge.printedReminder === true
        ? ` (You may cast this spell by sacrificing ${fromNoun} and paying the emerge cost reduced by that ${card.emerge.from}'s mana value.)`
        : '';
    rows.push(
      plainRow(
        card.emerge.from === 'artifact'
          ? `Emerge from artifact ${manaText}${rem}`
          : `Emerge ${manaText}${rem}`,
      ),
    );
  }
  if (card.kind === 'creature' && card.impending !== undefined) {
    const manaText = formatManaCost(card.impending.cost);
    const countWord = numberWord(card.impending.counters);
    const rem =
      card.impending.printedReminder === true
        ? ` (If you cast this spell for its impending cost, it enters with ${countWord} time counters and isn't a creature until the last is removed. At the beginning of your end step, remove a time counter from it.)`
        : '';
    rows.push(plainRow(`Impending ${String(card.impending.counters)}\u2014${manaText}${rem}`));
  }
  if (card.kind === 'creature' && card.firebending !== undefined) {
    const pips = '{R}'.repeat(card.firebending.amount);
    const rem =
      card.firebending.printedReminder === true
        ? ` (Whenever this creature attacks, add ${pips}. This mana lasts until end of combat.)`
        : '';
    rows.push(plainRow(`Firebending ${String(card.firebending.amount)}${rem}`));
  }
  if (card.kind === 'creature' && card.entersPrepared === true) {
    rows.push(plainRow('This creature enters prepared.'));
  }
  if (card.kind === 'creature' && card.cantSpendManaToCast === true) {
    rows.push(plainRow("You can't spend mana to cast this spell."));
  }
  if (card.kind === 'enchantment' && card.flashUnlessCleanupSacrifice === true) {
    rows.push(
      plainRow(
        "You may cast this spell as though it had flash. If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step.",
      ),
    );
  }
  if (card.kind === 'creature' && card.spendOnlyCreatureMana === true)
    rows.push(plainRow('Spend only mana produced by creatures to cast this spell.'));
  if (card.devoid === true) rows.push(plainRow('Devoid (This card has no color.)'));
  if (card.kind !== 'battle' && card.xSpendColor !== undefined)
    rows.push(plainRow(`Spend only ${COLOR_WORDS[card.xSpendColor]} mana on X.`));
  if (
    card.kind === 'creature' &&
    card.cantSpendManaToCast === true &&
    card.convoke === true &&
    card.delve === true
  ) {
    rows.push(
      plainRow(
        "Convoke, delve (Each creature you tap while casting this spell pays for {1} or one mana of that creature's color. Each card you exile from your graveyard pays for {1}.)",
      ),
    );
  } else {
    if (card.convoke === true) rows.push(printedKeywordRow(card, 'Convoke'));
    if (card.delve === true) rows.push(printedKeywordRow(card, 'Delve'));
  }
  if (card.improvise === true) rows.push(printedKeywordRow(card, 'Improvise'));
  if (card.bargain === true) {
    rows.push(
      plainRow('Bargain (You may sacrifice an artifact, enchantment, or token as you cast this spell.)'),
    );
  }
  rows.push(...buybackRows(card));
  rows.push(...openingHandActionRows(card));
  rows.push(...castingRuleRows(card));
  rows.push(...alternativeCostRows(card));
  rows.push(...additionalCostRows(card));
  rows.push(...bloodthirstRows(card));
  const bestowFlash =
    card.kind === 'creature' &&
    card.bestow !== undefined &&
    card.keywordAbilities?.some((ability) => ability.kind === 'flash') === true;
  if (bestowFlash) rows.push(printedKeywordRow(card, 'Flash'));
  if (card.kind === 'creature' && card.bestow !== undefined) {
    const manaText = formatManaCost(card.bestow.manaCost);
    if (card.bestow.collectEvidence !== undefined) {
      const rem =
        card.bestow.printedCollectEvidenceReminder === true
          ? ` (To pay this bestow cost, pay ${manaText} and exile cards with total mana value ${String(card.bestow.collectEvidence)} or greater from your graveyard.)`
          : '';
      rows.push(
        plainRow(`Bestow\u2014${manaText}, Collect evidence ${String(card.bestow.collectEvidence)}.${rem}`),
      );
    } else if (card.bestow.printedOmitReminder === true) {
      rows.push(plainRow(`Bestow ${manaText}`));
    } else {
      rows.push(
        plainRow(
          `Bestow ${manaText} (If you cast this card for its bestow cost, it's an Aura spell with enchant creature. It becomes a creature again if it's not attached.)`,
        ),
      );
    }
  }
  rows.push(...kickerRows(card));
  const keywordAbilities = card.keywordAbilities ?? [];
  const flashBeforeEnchant =
    isAuraCard(card) &&
    !bestowFlash &&
    card.keywordLineGroups === undefined &&
    keywordAbilities.some((ability) => ability.kind === 'flash');
  if (flashBeforeEnchant) {
    rows.push(
      ...keywordAbilityLines(keywordAbilities.filter((ability) => ability.kind === 'flash')).map((line) =>
        printedKeywordRow(card, line),
      ),
    );
  }
  if (card.kind === 'enchantment' && card.sagaChapters !== undefined) {
    const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'] as const;
    const maxChapter = Math.max(...card.sagaChapters.flatMap((chapter) => chapter.chapters));
    if (card.printedSagaReminder === true) {
      rows.push(
        plainRow(
          `(As this Saga enters and after your draw step, add a lore counter. Sacrifice after ${ROMAN[maxChapter] ?? String(maxChapter)}.)`,
        ),
      );
    }
    for (const chapter of card.sagaChapters) {
      const numerals = chapter.chapters.map((n) => ROMAN[n] ?? String(n)).join(', ');
      const body = renderEffectList(chapter.effects, 'this Saga', 'enchantment').join(' ');
      rows.push(plainRow(`${numerals} — ${body}`));
    }
  }
  if (card.kind === 'enchantment' && card.classLevels !== undefined) {
    if (card.printedClassReminder === true) {
      rows.push(plainRow('(Gain the next level as a sorcery to add its ability.)'));
    }
    for (const tier of card.classLevels) {
      if (tier.level > 1 && tier.cost !== undefined) {
        rows.push(plainRow(`${formatManaCost(tier.cost)}: Level ${String(tier.level)}`));
      }
      if (tier.onBecomeLevelPrintedText !== undefined) {
        rows.push(plainRow(tier.onBecomeLevelPrintedText));
      } else if (tier.onBecomeLevel !== undefined && tier.onBecomeLevel.length > 0) {
        const body = renderEffectList(tier.onBecomeLevel, 'this Class', 'enchantment').join(' ');
        const lowered = body.length > 0 ? `${body[0]!.toLowerCase()}${body.slice(1)}` : body;
        rows.push(plainRow(`When this Class becomes level ${String(tier.level)}, ${lowered}`));
      }
      for (const ability of tier.abilities) {
        rows.push(abilityRow(ability, 'this Class', 'enchantment'));
      }
      for (const rule of tier.classRules ?? []) {
        rows.push(plainRow(rule.printedText));
      }
    }
  }
  if (card.kind === 'enchantment' && card.backgroundGrant !== undefined) {
    for (const line of card.backgroundGrant.printedText.split('\n')) {
      rows.push(plainRow(line));
    }
  }
  if (card.kind === 'enchantment' && card.chooseKhansOrDragons === true) {
    rows.push(plainRow('As this enchantment enters, choose Khans or Dragons.'));
  }
  if (
    (card.kind === 'enchantment' || card.kind === 'creature') &&
    card.nonbasicLandsAreBasicLandType !== undefined
  ) {
    rows.push(plainRow(`Nonbasic lands are ${englishPlural(card.nonbasicLandsAreBasicLandType)}.`));
  }
  if (isAuraCard(card)) {
    const enchantLine = ENCHANT_LINES[card.aura.enchant];
    rows.push(plainRow(enchantLine));
  }
  if (isSagaCard(card)) {
    const finalChapter = sagaFinalChapter(card.abilities);
    if (finalChapter !== null)
      rows.push(plainRow(sagaReminderText(finalChapter, hasTransformBackFace(card))));
  }
  const isSpellHauntKeyword = (ability: KeywordAbility): boolean =>
    (card.kind === 'instant' || card.kind === 'sorcery') && ability.kind === 'haunt';
  const isTrailingKeyword = (ability: KeywordAbility): boolean =>
    (ability.kind === 'cascade' ||
      ability.kind === 'persist' ||
      ability.kind === 'undying' ||
      ability.kind === 'suspend' ||
      ability.kind === 'evoke' ||
      ability.kind === 'renown' ||
      ability.kind === 'evolve' ||
      ability.kind === 'annihilator' ||
      ability.kind === 'dredge' ||
      ability.kind === 'tribute' ||
      ability.kind === 'haunt' ||
      ability.kind === 'afflict' ||
      ability.kind === 'crew' ||
      ability.kind === 'wither' ||
      ability.kind === 'echo' ||
      ability.kind === 'vanishing' ||
      ability.kind === 'ninjutsu' ||
      ability.kind === 'ward' ||
      ability.kind === 'bushido' ||
      ability.kind === 'toxic' ||
      ability.kind === 'soulshift' ||
      ability.kind === 'flanking' ||
      ability.kind === 'shadow' ||
      ability.kind === 'horsemanship' ||
      ability.kind === 'skulk' ||
      ability.kind === 'mentor' ||
      ability.kind === 'training' ||
      ability.kind === 'splitSecond' ||
      ability.kind === 'daybound' ||
      ability.kind === 'nightbound' ||
      ability.kind === 'ascend' ||
      ability.kind === 'afterlife' ||
      ability.kind === 'myriad' ||
      ability.kind === 'mobilize' ||
      ability.kind === 'offspring' ||
      ability.kind === 'squad' ||
      ability.kind === 'partner' ||
      ability.kind === 'cumulativeUpkeep' ||
      ability.kind === 'devour' ||
      ability.kind === 'exploit' ||
      ability.kind === 'foretell' ||
      ability.kind === 'startYourEngines' ||
      ability.kind === 'decayed' ||
      ability.kind === 'madness' ||
      ability.kind === 'disturb' ||
      ability.kind === 'saddle' ||
      ability.kind === 'dash' ||
      ability.kind === 'morph') &&
    ability.printedLast === true &&
    !isSpellHauntKeyword(ability);
  const spellHauntKeywords = keywordAbilities.filter(isSpellHauntKeyword);
  const trailingKeywords =
    card.keywordLineGroups === undefined
      ? keywordAbilities.filter(isTrailingKeyword)
      : keywordAbilities.filter(
          (ability) =>
            (ability.kind === 'daybound' ||
              ability.kind === 'nightbound' ||
              ability.kind === 'partner' ||
              ability.kind === 'cumulativeUpkeep' ||
              ability.kind === 'devour' ||
              ability.kind === 'exploit' ||
              ability.kind === 'foretell' ||
              ability.kind === 'startYourEngines' ||
              ability.kind === 'decayed' ||
              ability.kind === 'madness' ||
              ability.kind === 'disturb' ||
              ability.kind === 'saddle') &&
            ability.printedLast === true &&
            !card.keywordLineGroups!.some((group) =>
              group.some((item) => typeof item !== 'string' && item.kind === ability.kind),
            ),
        );
  if (card.keywordLineGroups !== undefined) {
    const groups = bestowFlash
      ? card.keywordLineGroups
          .map((group) => group.filter((item) => typeof item === 'string' || item.kind !== 'flash'))
          .filter((group) => group.length > 0)
      : card.keywordLineGroups;
    rows.push(...groups.map((group) => printedKeywordRow(card, keywordLineGroupText(group))));
    const ungroupedEngines = keywordAbilities.filter(
      (ability) =>
        ability.kind === 'startYourEngines' &&
        ability.printedLast !== true &&
        !groups.some((group) =>
          group.some((item) => typeof item !== 'string' && item.kind === 'startYourEngines'),
        ),
    );
    if (ungroupedEngines.length > 0) {
      rows.push(...keywordAbilityLines(ungroupedEngines).map((line) => printedKeywordRow(card, line)));
    }
  } else {
    const flashAbilities = keywordAbilities.filter((ability) => ability.kind === 'flash');
    const defenderAbilities = keywordAbilities.filter((ability) => ability.kind === 'defender');
    const otherKeywordAbilities = keywordAbilities.filter(
      (ability) =>
        ability.kind !== 'flash' &&
        ability.kind !== 'defender' &&
        !isTrailingKeyword(ability) &&
        !isSpellHauntKeyword(ability),
    );
    if (!bestowFlash && !flashBeforeEnchant)
      rows.push(...keywordAbilityLines(flashAbilities).map((line) => printedKeywordRow(card, line)));
    rows.push(...keywordAbilityLines(defenderAbilities).map((line) => printedKeywordRow(card, line)));
    if (card.keywords.length > 0) rows.push(printedKeywordRow(card, keywordRowText(card.keywords)));
    rows.push(...keywordAbilityLines(otherKeywordAbilities).map((line) => printedKeywordRow(card, line)));
    if (otherKeywordAbilities.some((a) => a.kind === 'crew' && a.alternativeLoyaltyRemoval === true)) {
      rows.push(
        plainRow(
          `You may remove a loyalty counter from a planeswalker you control rather than pay ${card.name}'s crew cost.`,
        ),
      );
    }
  }
  rows.push(...targetingRestrictionRows(card));
  // A nonland permanent's entry clause prints where a land's does, under the
  // keyword lines and above everything the permanent does once it is there:
  // "Coldsteel Heart enters tapped." is a fact about the arrival, and the
  // mana ability underneath it is what the arrival was paid for.
  rows.push(...entryReplacementRows(card));
  if (card.kind === 'planeswalker' && card.entersWithLoyaltyEqualToLands === true) {
    rows.push(
      plainRow(
        `${card.name.split(',')[0] ?? card.name} enters with a number of loyalty counters on him equal to the number of lands you control.`,
      ),
    );
  }
  if (card.kind === 'planeswalker' && card.offBattlefieldCreature !== undefined) {
    const { power, toughness, subtypes } = card.offBattlefieldCreature;
    rows.push(
      plainRow(
        `As long as ${card.name.split(',')[0] ?? card.name} isn't on the battlefield, it's ${/^(?:8\d?|11|18)$/.test(String(power)) ? 'an' : 'a'} ${String(power)}/${String(toughness)} ${subtypes.join(' ')} creature in addition to its other types.`,
      ),
    );
  }
  if (card.kind === 'creature' && card.characteristicPowerToughness !== undefined) {
    rows.push(
      plainRow(characteristicPowerToughnessSentence(card.characteristicPowerToughness, `${card.name}'s`)),
    );
  }
  if (card.kind === 'creature' && card.redirectControllerAndOtherPermanentsDamageToSelf === true) {
    rows.push(
      plainRow(
        'All damage that would be dealt to you and other permanents you control is dealt to this creature instead.',
      ),
    );
  }
  if (card.kind === 'creature' && card.replaceGraveyardFromAnywhereWithRevealAndShuffle === true) {
    rows.push(
      plainRow(
        `If ${card.name} would be put into a graveyard from anywhere, reveal ${card.name} and shuffle it into its owner's library instead.`,
      ),
    );
  }
  const trailingAuraAbilities: Ability[] = [];
  const trailingEquipRows: OracleRow[] = [];
  const trailingZoneAbilityRows: OracleRow[] = [];
  const trailingGraveyardKeywordRows: OracleRow[] = [];
  const isLinkedExileCostReduction =
    card.costReduction !== null &&
    card.costReduction !== undefined &&
    'sharesCardTypeWithLinkedExile' in card.costReduction &&
    card.costReduction.sharesCardTypeWithLinkedExile === true;
  if (
    card.kind === 'artifact' &&
    card.costReduction !== null &&
    card.costReduction !== undefined &&
    !isLinkedExileCostReduction
  ) {
    rows.push(plainRow(describeCostReduction(card.costReduction)));
  }
  const mergedStatics = mergedStaticRuns(card.abilities, card.name);
  for (const ability of card.abilities) {
    if (
      ability.kind === 'triggered' &&
      ability.condition === 'beginningOfYourUpkeep' &&
      ability.effects.length === 1 &&
      ability.effects[0]?.kind === 'fadingUpkeep' &&
      'entryReplacement' in card &&
      card.entryReplacement?.kind === 'entersWithCounters' &&
      card.entryReplacement.printedFading !== undefined
    ) {
      continue;
    }
    const prior = card.abilities[card.abilities.indexOf(ability) - 1];
    if (
      prior?.kind === 'triggered' &&
      (prior.printedAlsoWhenSelfDies === true || prior.printedEntersOrPutIntoGraveyard === true)
    )
      continue;
    if (mergedStatics.has(ability)) {
      const merged = mergedStatics.get(ability);
      if (merged !== undefined) rows.push(plainRow(merged));
      continue;
    }
    if (isUnearthAbility(ability) || isEncoreAbility(ability)) {
      trailingGraveyardKeywordRows.push(abilityRow(ability, card.name, card.kind));
      continue;
    }
    if (
      isCyclingFamilyAbility(ability) ||
      isEmbalmAbility(ability) ||
      isEternalizeAbility(ability) ||
      (ability.kind === 'triggered' && ability.condition === 'selfIsCycled') ||
      ((card.kind === 'instant' || card.kind === 'sorcery') &&
        ((ability.kind === 'activated' && ability.activationZone !== undefined) ||
          (ability.kind === 'triggered' &&
            (ability.triggerZone === 'graveyard' || ability.event?.kind === 'hauntedCreatureDies'))))
    ) {
      trailingZoneAbilityRows.push(abilityRow(ability, card.name, card.kind, card.subtypes));
      continue;
    }
    if (
      card.kind === 'enchantment' &&
      card.flashUnlessCleanupSacrifice === true &&
      ability.kind === 'triggered' &&
      ability.effects[0]?.kind === 'wave22LegacyAction'
    ) {
      if (ability.effects[0].mode === 'necromancyEnterAnimate') {
        rows.push(
          plainRow(
            `When this enchantment enters, if it's on the battlefield, it becomes an Aura with "enchant creature put onto the battlefield with ${card.name}." Put target creature card from a graveyard onto the battlefield under your control and attach this enchantment to it. When this enchantment leaves the battlefield, that creature's controller sacrifices it.`,
          ),
        );
        continue;
      }
      if (ability.effects[0].mode === 'necromancyLeavesSacrificeAttached') {
        continue;
      }
    }
    if (
      card.kind === 'creature' &&
      card.redirectControllerAndOtherPermanentsDamageToSelf === true &&
      ability.kind === 'static' &&
      ability.scope === 'self' &&
      ability.modification.kind === 'preventCombatDamage'
    ) {
      continue;
    }
    if (ability.kind === 'activated' && isAttachingAbility(ability)) {
      const granted = renderEquipModificationClause(
        ability.attach.modifications,
        ability.attach.printedKeywordReminder,
      );
      if (granted.length > 0) rows.push(plainRow(granted));
      trailingEquipRows.push(plainRow(renderEquipLine(ability, card.name)));
      continue;
    }
    if (
      isAuraCard(card) &&
      (card.aura.printedModificationsBeforeAbilities === true ||
        ability.kind === 'activated' ||
        (ability.kind === 'triggered' &&
          (ability.condition === 'enchantedCreatureBecomesTarget' ||
            ability.condition === 'enchantedCreatureDies' ||
            ability.condition === 'enchantedLandBecomesTapped' ||
            ability.condition === 'enchantedPermanentBecomesTapped' ||
            ability.condition === 'selfPutIntoGraveyardFromBattlefield')))
    ) {
      trailingAuraAbilities.push(ability);
    } else if (isExaltedAbility(ability)) rows.push(printedKeywordRow(card, 'Exalted'));
    else if (isBattleCryAbility(ability)) rows.push(printedKeywordRow(card, 'Battle cry'));
    else if (isSoulbondEntersAbility(ability)) rows.push(printedKeywordRow(card, 'Soulbond'));
    // CR 702.95a: the second soulbond ability is part of the same keyword line.
    else if (isSoulbondOtherEntersAbility(ability)) continue;
    else rows.push(abilityRow(ability, card.name, card.kind, card.subtypes));
  }
  // `!== undefined` alongside `!== null`: `CostReductionSchema.nullable().default(null)`
  // promises a parsed `Card` never actually carries `undefined` here, but
  // `withRenderedOracleText` is by design called on a pre-parse literal — it
  // supplies the printed line `parseCard` insists on rendering rather than
  // reading, so its caller has not run zod's defaulting yet. A literal that
  // omits the key is stating no reduction, the same as one that spells it
  // `null`.
  if (
    (card.kind !== 'artifact' || isLinkedExileCostReduction) &&
    card.costReduction !== null &&
    card.costReduction !== undefined
  ) {
    rows.push(plainRow(describeCostReduction(card.costReduction)));
  }
  if (card.kind === 'creature' && card.opponentsLifeLostThisTurnCasting === true) {
    rows.push(
      plainRow(
        'Creature spells you cast cost {1} less to cast for each 1 life your opponents have lost this turn.',
      ),
    );
  }
  if (card.kind === 'creature' && card.bestow !== undefined) {
    rows.push(plainRow(renderAuraModificationClause(card.bestow.modifications, 'creature')));
    if (card.bestow.castFromGraveyard === true) {
      rows.push(plainRow('You may cast this card from your graveyard using its bestow ability.'));
    }
  }
  if (isAuraCard(card) && card.aura.asEntersChooseBasicLandType === true) {
    rows.push(plainRow('As this Aura enters, choose a basic land type.'));
  }
  if (
    isAuraCard(card) &&
    card.aura.modifications.some((m) => m.kind === 'becomesCreature' && m.onlyIfVehicle === true)
  ) {
    rows.push(
      plainRow(
        "As long as enchanted permanent is a Vehicle, it's a creature in addition to its other types.",
      ),
    );
  }
  if (isAuraCard(card) && card.aura.modifications.length > 0) {
    const renderedClause = renderAuraModificationClause(
      card.aura.modifications,
      auraHostNoun(card.aura.enchant),
      card.aura.printedKeywordReminder,
      card.aura.cantCrewVehicles === true,
    );
    if (renderedClause !== '') rows.push(plainRow(renderedClause));
  }
  if (isAuraCard(card) && card.aura.enchantedControllerHandSizeBonus === true) {
    rows.push(plainRow("Enchanted creature gets +1/+1 for each card in its controller's hand."));
  }
  if (isAuraCard(card) && card.aura.untapsDuringEachOtherPlayersUntapStep === true) {
    const host = auraHostNoun(card.aura.enchant);
    rows.push(plainRow(`Enchanted ${host} has "Untap this ${host} during each other player's untap step."`));
  }
  if (isAuraCard(card) && card.aura.doubleDamageToEnchantedPlayer === true) {
    rows.push(
      plainRow(
        'If a source would deal damage to enchanted player, it deals double that damage to that player instead.',
      ),
    );
  }
  if (isAuraCard(card) && card.aura.enchantedPlayerOneSpellPerTurn === true) {
    rows.push(plainRow("Enchanted player can't cast more than one spell each turn."));
  }
  for (const ability of trailingAuraAbilities) rows.push(abilityRow(ability, card.name, card.kind));
  if (isAuraCard(card) && card.aura.umbraArmor === true) rows.push(printedKeywordRow(card, 'Umbra armor'));
  rows.push(...trailingEquipRows);
  if (card.kind === 'creature' && card.grantReplicate !== undefined) {
    const reminder =
      card.grantReplicate.printedReminder === true
        ? ' (When you cast it, copy it for each time you paid its replicate cost. You may choose new targets for the copies.)'
        : '';
    rows.push(
      plainRow(
        `Each instant and sorcery spell you cast has replicate. The replicate cost is equal to its mana cost.${reminder}`,
      ),
    );
  }
  if (card.kind === 'creature' && card.untapsDuringEachOtherPlayersUntapStep === true) {
    rows.push(plainRow("Untap this creature during each other player's untap step."));
  }
  if (card.kind === 'creature' && card.grantSpellCascade !== undefined) {
    const cascadePhrase =
      card.grantSpellCascade.count === 2
        ? 'Cascade, cascade.'
        : Array.from({ length: card.grantSpellCascade.count }, () => 'Cascade').join(', ');
    const reminder =
      card.grantSpellCascade.printedReminder === true
        ? ' (When you cast one, exile cards from the top of your library until you exile a nonland card that costs less. You may cast it without paying its mana cost. Put the exiled cards on the bottom in a random order. Then do it again.)'
        : '';
    rows.push(
      plainRow(
        `Colorless spells you cast from your hand with mana value ${String(card.grantSpellCascade.minManaValue)} or greater have "${cascadePhrase}"${reminder}`,
      ),
    );
  }
  if (card.kind === 'creature' && card.grantConvoke !== undefined) {
    const reminder =
      card.grantConvoke.printedReminder === true
        ? " (Your creatures can help cast those spells. Each creature you tap while casting an artifact spell pays for {1} or one mana of that creature's color.)"
        : '';
    rows.push(plainRow(`Artifact spells you cast have convoke.${reminder}`));
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.replicate !== undefined) {
    const reminder =
      card.printedReplicateReminder === 'targets'
        ? ' (When you cast this spell, copy it for each time you paid its replicate cost. You may choose new targets for the copies.)'
        : card.printedReplicateReminder === 'noTargets'
          ? ' (When you cast this spell, copy it for each time you paid its replicate cost.)'
          : '';
    rows.push(plainRow(`Replicate ${formatManaCost(card.replicate)}${reminder}`));
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.escalate !== undefined) {
    const esc = card.escalate;
    const costText =
      esc.mana !== undefined
        ? `Escalate ${formatManaCost(esc.mana)}`
        : esc.discardCards !== undefined
          ? `Escalate\u2014Discard ${esc.discardCards === 1 ? 'a card' : `${numberWord(esc.discardCards)} cards`}.`
          : esc.tapControlledCreatures !== undefined
            ? `Escalate\u2014Tap ${esc.tapControlledCreatures === 1 ? 'an untapped creature' : `${numberWord(esc.tapControlledCreatures)} untapped creatures`} you control.`
            : 'Escalate';
    const rem = esc.printedReminder === true ? ' (Pay this cost for each mode chosen beyond the first.)' : '';
    rows.push(plainRow(`${costText}${rem}`));
  }
  if (card.modes !== undefined) {
    const modalBonus = card.kind === 'instant' || card.kind === 'sorcery' ? card.modalBonus : undefined;
    const conditionalModes =
      card.kind === 'instant' || card.kind === 'sorcery' ? card.conditionalModes : undefined;
    const spree = card.kind === 'instant' || card.kind === 'sorcery' ? card.spree : undefined;
    rows.push(
      ...renderModesBlock(card.modes, card.name, card.modeRange, modalBonus, conditionalModes, spree).map(
        plainRow,
      ),
    );
  } else {
    rows.push(...renderSpellParagraphs(card).map(plainRow));
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.entwine !== undefined) {
    const ent = card.entwine;
    const costText =
      ent.cost !== undefined
        ? `Entwine ${formatManaCost(ent.cost)}`
        : ent.sacrificeLands !== undefined
          ? `Entwine\u2014Sacrifice ${ent.sacrificeLands === 1 ? 'a land' : `${numberWord(ent.sacrificeLands)} lands`}.`
          : 'Entwine';
    const rem =
      ent.printedAllReminder === true
        ? ' (Choose all of them if you pay the entwine cost.)'
        : ent.printedReminder === true
          ? ' (Choose both if you pay the entwine cost.)'
          : '';
    rows.push(plainRow(`${costText}${rem}`));
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.overload !== undefined) {
    rows.push(
      plainRow(
        `Overload ${formatOverloadCost(card.overload)}${card.printedOverloadReminder === true ? ' (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")' : ''}`,
      ),
    );
  }
  const spellCyclingRows =
    card.kind === 'instant' || card.kind === 'sorcery'
      ? trailingZoneAbilityRows.filter((row) =>
          /^((?:[A-Z][a-z ]*c|C)ycling(?: |\u2014)|Transmute )/u.test(row.text),
        )
      : [];
  const remainingTrailingZoneRows =
    spellCyclingRows.length > 0
      ? trailingZoneAbilityRows.filter((row) => !spellCyclingRows.includes(row))
      : trailingZoneAbilityRows;
  rows.push(...spellCyclingRows);
  rows.push(...flashbackRows(card));
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.retrace === true) {
    rows.push(
      plainRow(
        `Retrace${card.printedRetraceReminder === true ? ' (You may cast this card from your graveyard by discarding a land card in addition to paying its other costs.)' : ''}`,
      ),
    );
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.jumpStart === true) {
    rows.push(
      plainRow(
        `Jump-start${card.printedJumpStartReminder === true ? ' (You may cast this card from your graveyard by discarding a card in addition to paying its other costs. Then exile this card.)' : ''}`,
      ),
    );
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.miracle !== undefined) {
    rows.push(plainRow(`Miracle ${formatManaCost(card.miracle)}`));
  }
  if (card.kind === 'creature' && card.miracle !== undefined) {
    const rem =
      card.printedMiracleReminder === true
        ? " (You may cast this card for its miracle cost when you draw it if it's the first card you drew this turn.)"
        : '';
    rows.push(plainRow(`Miracle ${formatManaCost(card.miracle)}${rem}`));
  }
  if (card.kind === 'creature' && card.plot !== undefined) {
    const costText = formatManaCost(card.plot.cost);
    const rem =
      card.plot.printedReminder === true
        ? ` (You may pay ${costText} and exile this card from your hand. Cast it as a sorcery on a later turn without paying its mana cost. Plot only as a sorcery.)`
        : '';
    rows.push(plainRow(`Plot ${costText}${rem}`));
  }
  if (card.kind === 'creature' && card.warp !== undefined) {
    const costText = formatManaCost(card.warp.cost);
    const rem =
      card.warp.printedReminder === true
        ? ' (You may cast this card from your hand for its warp cost. Exile this creature at the beginning of the next end step, then you may cast it from exile on a later turn.)'
        : '';
    rows.push(plainRow(`Warp ${costText}${rem}`));
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.rebound === true) {
    rows.push(printedKeywordRow(card, 'Rebound'));
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.cipher === true) {
    rows.push(printedKeywordRow(card, 'Cipher'));
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.splice !== undefined) {
    const reminder =
      card.splice.printedReminder === true
        ? ` (As you cast ${articleForWord(card.splice.subtype)} ${card.splice.subtype} spell, you may reveal this card from your hand and pay its splice cost. If you do, add this card's effects to that spell.)`
        : '';
    rows.push(plainRow(`Splice onto ${card.splice.subtype} ${formatManaCost(card.splice.cost)}${reminder}`));
  }
  if (isCastable(card) && card.castFromGraveyard !== undefined) {
    const zones =
      card.castFromGraveyard.alsoFromExile === true ? 'your graveyard or from exile' : 'your graveyard';
    const altCostText =
      card.castFromGraveyard.altManaCost !== undefined
        ? card.castFromGraveyard.sacrificeCreatures !== undefined
          ? `You may cast this ${card.kind === 'creature' ? 'creature' : 'card'} from ${zones} by paying ${formatManaCost(card.castFromGraveyard.altManaCost)} and sacrificing ${card.castFromGraveyard.sacrificeCreatures === 1 ? 'a creature' : `${numberWord(card.castFromGraveyard.sacrificeCreatures)} creatures`} rather than paying its mana cost.`
          : `You may cast this ${card.kind === 'creature' ? 'creature' : 'card'} from ${zones} by paying ${formatManaCost(card.castFromGraveyard.altManaCost)} rather than paying its mana cost.`
        : card.castFromGraveyard.condition === undefined
          ? `You may cast this card from ${zones}.`
          : card.castFromGraveyard.condition.kind === 'hasMaxSpeed'
            ? `Max speed \u2014 You may cast this card from ${zones}.`
            : `You may cast this card from ${zones} as long as ${conditionClause(card.castFromGraveyard.condition)}.`;
    rows.push(plainRow(altCostText));
  }
  if (spellHauntKeywords.length > 0) {
    rows.push(...keywordAbilityLines(spellHauntKeywords).map((line) => printedKeywordRow(card, line)));
  }
  rows.push(...remainingTrailingZoneRows);
  rows.push(...trailingGraveyardKeywordRows);
  rows.push(...escapeRows(card));
  const beforeCommanderKeywords = trailingKeywords.filter(
    (ability) => ability.kind === 'partner' && ability.printedBeforeCommander === true,
  );
  const afterCommanderKeywords = trailingKeywords.filter(
    (ability) => !(ability.kind === 'partner' && ability.printedBeforeCommander === true),
  );
  rows.push(...keywordAbilityLines(beforeCommanderKeywords).map((line) => printedKeywordRow(card, line)));
  rows.push(...deckConstructionRows(card));
  rows.push(...keywordAbilityLines(afterCommanderKeywords).map((line) => printedKeywordRow(card, line)));
  if (card.kind === 'creature' && card.levelUp !== undefined) {
    const {
      mana,
      tiers: [first, second],
    } = card.levelUp;
    const cost = formatManaCost(mana);
    return [
      plainRow(`Level up ${cost} (${cost}: Put a level counter on this. Level up only as a sorcery.)`),
      ...rows,
      ...levelTierRows(card.name, first, `${first.minimum}-${second.minimum - 1}`),
      ...levelTierRows(card.name, second, `${second.minimum}+`),
    ];
  }
  if (card.kind === 'enchantment' && card.printedRoomReminder === true) {
    rows.push(plainRow(ROOM_ORACLE_REMINDER));
  }
  if ((card.kind === 'creature' || card.kind === 'artifact') && card.printedMeldPartner !== undefined) {
    rows.push(plainRow(`(Melds with ${card.printedMeldPartner}.)`));
  }
  return rows;
}

function levelTierRows(
  name: string,
  tier: NonNullable<Extract<Card, { kind: 'creature' }>['levelUp']>['tiers'][number],
  range: string,
): readonly OracleRow[] {
  const keywords =
    tier.keywordLineGroups !== undefined
      ? tier.keywordLineGroups.map(keywordLineGroupText)
      : [
          ...(tier.keywords.length > 0 ? [keywordRowText(tier.keywords)] : []),
          ...keywordAbilityLines(tier.keywordAbilities ?? []),
        ];
  return [
    plainRow(`LEVEL ${range}`),
    plainRow(`${tier.power}/${tier.toughness}`),
    ...keywords.map((line) => printedKeywordRow(tier, line)),
    ...tier.abilities.map((ability) => abilityRow(ability, name, 'creature')),
  ];
}

function plainRow(text: string): OracleRow {
  return { loyaltyCost: null, text };
}

/**
 * One ability as a row. A loyalty ability keeps its cost in the badge column;
 * everything else prints its cost inside its own sentence, where Magic puts it.
 */
function abilityRow(
  ability: Ability,
  cardName: string,
  sourceKind: CardKind,
  cardSubtypes: readonly string[] = [],
): OracleRow {
  // The guards are `renderActivatedAbility`'s, in its order: an Equipment and a
  // regenerator print their own templates whatever else they carry, and neither
  // is reachable on a planeswalker. Ordering them the same way here is what
  // keeps `renderOracleText` a projection rather than a second renderer.
  if (
    ability.kind === 'activated' &&
    !isAttachingAbility(ability) &&
    !isRegenerationAbility(ability) &&
    ability.loyaltyCost !== undefined
  ) {
    return {
      loyaltyCost: loyaltyCostText(ability.loyaltyCost),
      text: renderActivatedBody(ability, cardName, sourceKind),
    };
  }
  return plainRow(renderAbility(ability, cardName, sourceKind, cardSubtypes));
}

function mergedStaticRuns(
  abilities: readonly Ability[],
  cardName: string,
): ReadonlyMap<Ability, string | undefined> {
  const merged = new Map<Ability, string | undefined>();
  const subjectKey = (ability: StaticAbility) =>
    canonicalJson({
      ...ability,
      modification: null,
      printedStaticRunLength: null,
      printedConditionalStaticRun: null,
      printedReminder: null,
    });
  const plainGrant = (ability: StaticAbility) =>
    ability.modification.kind === 'grantKeyword' ||
    ability.modification.kind === 'grantKeywordAbilities' ||
    ability.modification.kind === 'grantManaAbility';
  for (let index = 0; index < abilities.length; index += 1) {
    const head = abilities[index];
    if (
      head?.kind !== 'static' ||
      head.printedStaticRunLength === undefined ||
      (head.modification.kind !== 'statBonus' &&
        !(head.modification.kind === 'grantKeyword' && head.printedConditionalStaticRun === true)) ||
      ((head.scope === 'self' || (head.enabledWhile ?? null) !== null) &&
        head.printedConditionalStaticRun !== true) ||
      head.activeDuring !== undefined
    )
      continue;
    const run: StaticAbility[] = [head];
    for (let next = index + 1; next < index + head.printedStaticRunLength; next += 1) {
      const candidate = abilities[next];
      if (
        candidate?.kind !== 'static' ||
        candidate.printedStaticRunLength !== undefined ||
        subjectKey(candidate) !== subjectKey(head) ||
        !plainGrant(candidate)
      )
        break;
      run.push(candidate);
    }
    if (run.length !== head.printedStaticRunLength) continue;
    const subject = staticSubject(head, cardName);
    const clause = modificationClause(
      subject,
      verbObjectModifications(run.map((member) => member.modification as StaticBundleModification)),
    );
    const condition = head.enabledWhile ?? null;
    const conditionalClause =
      condition === null
        ? clause
        : condition.kind === 'hasMaxSpeed'
          ? `Max speed \u2014 ${clause}`
          : (condition.kind === 'selfIsMonstrous' ||
                condition.kind === 'selfIsRenowned' ||
                condition.kind === 'selfIsEquipped') &&
              head.scope === 'self' &&
              head.printedSubjectReference === 'thisCreature' &&
              clause.startsWith('This creature')
            ? `${conditionPhrase(condition, cardName)} it${clause.slice('This creature'.length)}`
            : `${conditionPhrase(condition, cardName)} ${asClause(clause, head.subtype !== null && clause.startsWith(head.subtype) ? head.subtype : subject.phrase)}`;
    const landwalkRunReminders = run.flatMap((member) => [
      ...landwalkReminderTexts(subject, member.modification),
    ]);
    const singularKeywordGlosses: string[] = [];
    for (const member of run) {
      if (member.printedReminder === true && member.modification.kind === 'grantKeyword') {
        if (subject.singular) {
          if (member.modification.keyword === 'intimidate') {
            singularKeywordGlosses.push(
              "It can't be blocked except by artifact creatures and/or creatures that share a color with it.",
            );
          } else if (member.modification.keyword === 'menace') {
            singularKeywordGlosses.push("It can't be blocked except by two or more creatures.");
          } else if (member.modification.keyword === 'doubleStrike') {
            singularKeywordGlosses.push('It deals both first-strike and regular combat damage.');
          } else if (member.modification.keyword === 'firstStrike') {
            singularKeywordGlosses.push('It deals combat damage before creatures without first strike.');
          } else if (member.modification.keyword === 'lifelink') {
            singularKeywordGlosses.push('Damage dealt by it also causes you to gain that much life.');
          }
        } else {
          const pluralGloss = PLURAL_STATIC_KEYWORD_GLOSSES[member.modification.keyword];
          if (pluralGloss !== undefined) singularKeywordGlosses.push(pluralGloss);
        }
      }
    }
    const runReminders = [
      ...landwalkRunReminders,
      ...(singularKeywordGlosses.length > 0 ? [`(${singularKeywordGlosses.join(' ')})`] : []),
    ];
    const sentence = [conditionalClause, ...runReminders].join(' ');
    run.forEach((member, position) => merged.set(member, position === 0 ? sentence : undefined));
    index += run.length - 1;
  }
  return merged;
}

/** Split multiline abilities into rows; a bare Equip ability remains one row. */
function splitRow(row: OracleRow): readonly OracleRow[] {
  const [first, ...rest] = row.text.split('\n');
  if (first === undefined) return [row];
  return [{ loyaltyCost: row.loyaltyCost, text: first }, ...rest.map(plainRow)];
}

/** The printed form of one row: the badge text back inside the flat string. */
function rowLine(row: OracleRow, unbracketed = false): string {
  if (row.loyaltyCost === null) return row.text;
  return unbracketed ? `${row.loyaltyCost}: ${row.text}` : `[${row.loyaltyCost}]: ${row.text}`;
}

/**
 * Full rules text of a card. Keywords print on their own line, in canonical
 * vocabulary order, first word capitalized; each ability follows on its own
 * line, in card order; effects close as one paragraph.
 *
 * This is `oracleRows` flattened, and it stays byte-identical to what it printed
 * before the rows existed: `parseCard` compares a card's stored `oracleText`
 * against this function, so every committed set fixture is an assertion that the
 * decomposition round-trips.
 */
export function renderOracleText(card: Card): string {
  const unbracketed = card.kind === 'planeswalker' && card.printedLoyaltyUnbracketed === true;
  const front = oracleRows(card)
    .map((row) => rowLine(row, unbracketed))
    .join('\n');
  const land = modalLandFaceOf(card);
  if (land !== null) return [front, renderOracleText(land)].filter(Boolean).join('\n//\n');
  const modalBack = modalBackFaceOf(card);
  if (modalBack !== null) return [front, renderOracleText(modalBack)].filter(Boolean).join('\n//\n');
  const transformed =
    hasTransformBackFace(card) || (card.kind === 'battle' && card.backFace !== undefined)
      ? transformedBackFaceOf(card)
      : null;
  if (transformed !== null) {
    const backText = renderOracleText(transformed);
    const withPrefix =
      hasTransformBackFace(card) &&
      card.backFace.kind === 'land' &&
      card.backFace.printedTransformsFrom === true
        ? [`(Transforms from ${card.name}.)`, backText].filter(Boolean).join('\n')
        : backText;
    return [front, withPrefix].filter(Boolean).join('\n//\n');
  }
  const face = adventureFaceOf(card);
  if (face !== null && 'adventure' in card) {
    const reminder =
      card.adventure?.adventureVariant === 'omen'
        ? card.adventure.printedOmenReminder === 'alsoShuffle'
          ? ' (Also shuffle this card.)'
          : card.adventure.printedOmenReminder === 'shuffle'
            ? " (Then shuffle this card into its owner's library.)"
            : ''
        : card.adventure?.adventureVariant === 'prepare'
          ? ''
          : card.adventure?.printedAdventureReminder === true
            ? ` ${adventureReminderFor(card.kind)}`
            : '';
    return [front, renderOracleText(face) + reminder].filter(Boolean).join('\n//\n');
  }
  const prepareFace = prepareSpellFaceOf(card);
  if (prepareFace !== null) {
    return [front, renderOracleText(prepareFace)].filter(Boolean).join('\n//\n');
  }
  return front;
}

export const CREATURE_ADVENTURE_REMINDER =
  '(Then exile this card. You may cast the creature later from exile.)';
export const AFTERMATH_ORACLE_LINE = 'Aftermath (Cast this spell only from your graveyard. Then exile it.)';
export const FUSE_ORACLE_LINE = 'Fuse (You may cast one or both halves of this card from your hand.)';
export const ROOM_ORACLE_REMINDER =
  '(You may cast either half. That door unlocks on the battlefield. As a sorcery, you may pay the mana cost of a locked door to unlock it.)';

/** Printed CR 715 reminder text for the Adventure half of a card of `kind`. */
export function adventureReminderFor(kind: Card['kind']): string {
  if (kind === 'land') return '(Then exile this card. You may play the land later from exile.)';
  if (kind === 'artifact') return '(Then exile this card. You may cast the artifact later from exile.)';
  if (kind === 'enchantment') return '(Then exile this card. You may cast the enchantment later from exile.)';
  return CREATURE_ADVENTURE_REMINDER;
}

/**
 * A spell's printed paragraph, with whichever of its two resolution clauses it
 * carries wrapped around the sentence they modify.
 *
 * Both clauses are the card's, not an effect's (`may.ts`, `unless.ts`), so both
 * are printed here rather than inside `renderEffect` — an effect does not know
 * whether the card around it asked a question before running it. They land on
 * the *first* sentence for opposite reasons that happen to agree: a `may` gates
 * the whole list and English puts the offer in front of it, and an `unless` is
 * legal only on a spell printing one effect, so its first sentence is its only
 * one.
 *
 * `card.may` went unprinted between `mtg-bc2.152.4` and `mtg-3zjg`. The field
 * changed how the kernel resolved the spell and changed nothing about its text,
 * so a card that stopped and asked a player a question printed a line promising
 * it would not — and `parseCard` compares `oracleText` against this function,
 * which means the omission was enforced rather than merely missed.
 */
function renderSpellParagraphs(card: Card): readonly string[] {
  const sentences = renderEffectList(
    isSpellCard(card) ? spellEffectsFor(card, null, 'ordinary') : card.effects,
    card.name,
  );
  const kickedSentences =
    isSpellCard(card) && card.kickedEffects !== undefined
      ? renderEffectList(card.kickedEffects, card.name).map(
          (sentence) => `If this spell was kicked, ${lowercaseOpening(sentence)}`,
        )
      : [];
  const insteadSentences =
    isSpellCard(card) && card.kickedInstead !== undefined
      ? card.kickedInstead.map((effect, index) => {
          const base = card.effects[index];
          if (
            effect.kind === 'dealDamage' &&
            base?.kind === 'dealDamage' &&
            typeof effect.amount === 'number' &&
            canonicalJson(effect.target) === canonicalJson(base.target)
          ) {
            return `If this spell was kicked, it deals ${String(effect.amount)} damage instead.`;
          }
          const [sentence = ''] = renderEffectList([effect], card.name);
          return `If this spell was kicked, ${lowercaseOpening(sentence.replace(/\.$/, ''))} instead.`;
        })
      : [];
  const [first, ...restPlain] = sentences;
  const rest = [...restPlain, ...kickedSentences, ...insteadSentences];
  if (first === undefined) return [];
  const radiant = (isSpellCard(card) ? spellEffectsFor(card, null, 'ordinary') : card.effects).some(
    (effect) => 'scope' in effect && effect.scope === 'targetAndCreaturesSharingColor',
  );
  const clause = card.unless;
  const opening = clause === undefined ? first : withUnlessClause(first, clause);
  const offered = card.may === undefined ? opening : capitalize(mayClause(opening, card.name));
  const rendered = [radiant ? `Radiance — ${offered}` : offered, ...rest];
  const breaks =
    card.kind === 'instant' || card.kind === 'sorcery'
      ? new Set(card.printedEffectParagraphBreaks ?? [])
      : new Set<number>();
  const joins =
    card.kind === 'instant' || card.kind === 'sorcery'
      ? new Set(card.printedEffectAndJoins ?? [])
      : new Set<number>();
  const paragraphs: string[] = [];
  let paragraph: string[] = [];
  for (const [index, printed] of rendered.entries()) {
    const previous = paragraph.at(-1);
    const joined = joins.has(index) && !breaks.has(index) && previous?.endsWith('.') === true;
    const sentence = joined ? `and ${joinedClause(previous, printed)}` : printed;
    if (joined) paragraph[paragraph.length - 1] = previous.slice(0, -1);
    if (breaks.has(index) && paragraph.length > 0) {
      paragraphs.push(paragraph.join(' '));
      paragraph = [];
    }
    paragraph.push(sentence);
  }
  if (paragraph.length > 0) paragraphs.push(paragraph.join(' '));
  return paragraphs;
}

const TEMPORARY_KEYWORD_GLOSSES: Partial<
  Record<
    Extract<Effect, { kind: 'grantKeywordUntilEndOfTurn' }>['keyword'],
    Partial<Record<'standard' | 'alternate' | 'expanded' | 'noMatterWhen', string>>
  >
> = {
  flying: { standard: "It can't be blocked except by creatures with flying or reach." },
  vigilance: { standard: "Attacking doesn't cause it to tap." },
  haste: {
    standard: 'It can attack and {T} this turn.',
    alternate: 'It can attack this turn.',
    expanded: 'It can attack and {T} as soon as it comes under your control.',
    noMatterWhen: 'It can attack and {T} no matter when it came under your control.',
  },
  trample: { standard: "It can deal excess combat damage to the player or planeswalker it's attacking." },
  deathtouch: {
    standard: 'Any amount of damage it deals to a creature is enough to destroy it.',
    alternate: 'Any amount of damage it deals to a creature is enough to destroy that creature.',
  },
  lifelink: {
    standard: 'Damage dealt by the creature also causes its controller to gain that much life.',
    alternate: 'Damage dealt by a creature with lifelink also causes its controller to gain that much life.',
  },
  menace: { standard: "It can't be blocked except by two or more creatures." },
  reach: {
    standard: 'It can block creatures with flying.',
    alternate: 'A creature with reach can block creatures with flying.',
  },
  firstStrike: {
    standard: 'It deals combat damage before creatures without first strike.',
    alternate: 'A creature with first strike deals combat damage before creatures without first strike.',
  },
  doubleStrike: { standard: 'It deals both first-strike and regular combat damage.' },
  infect: {
    standard:
      'It deals damage to creatures in the form of -1/-1 counters and to players in the form of poison counters.',
    alternate:
      'A creature with infect deals damage to creatures in the form of -1/-1 counters and to players in the form of poison counters.',
  },
  hexproof: {
    standard: "It can't be the target of spells or abilities your opponents control.",
    alternate: "A creature with hexproof can't be the target of spells or abilities your opponents control.",
  },
  shroud: { standard: "It can't be the target of spells or abilities." },
  indestructible: {
    standard: 'Damage and effects that say "destroy" don\'t destroy it.',
    expanded:
      'Damage and effects that say "destroy" don\'t destroy it. If its toughness is 0 or less, it still dies.',
  },
  intimidate: {
    standard: "It can't be blocked except by artifact creatures and/or creatures that share a color with it.",
    alternate:
      "A creature with intimidate can't be blocked except by artifact creatures and/or creatures that share a color with it.",
  },
  undying: {
    standard:
      "When it dies, if it had no +1/+1 counters on it, return it to the battlefield under its owner's control with a +1/+1 counter on it.",
  },
  fear: {
    standard: "It can't be blocked except by artifact creatures and/or black creatures.",
  },
  shadow: {
    standard: 'It can block or be blocked by only creatures with shadow.',
  },
  horsemanship: {
    standard: "It can't be blocked except by creatures with horsemanship.",
  },
};

const PLURAL_STATIC_KEYWORD_GLOSSES: Partial<Record<keyof typeof GRANTABLE_KEYWORD_PRINT_NAMES, string>> = {
  trample:
    "A creature with trample can deal excess combat damage to the player or planeswalker it's attacking.",
  doubleStrike: 'They deal both first-strike and regular combat damage.',
  menace: "They can't be blocked except by two or more creatures.",
  firstStrike: 'They deal combat damage before creatures without first strike.',
  haste: 'They can attack and {T} as soon as they come under your control.',
  indestructible: 'Damage and effects that say "destroy" don\'t destroy them.',
  undying:
    "When a creature with undying dies, if it had no +1/+1 counters on it, return it to the battlefield under its owner's control with a +1/+1 counter on it.",
};

const PLURAL_TEMPORARY_KEYWORD_GLOSSES: Partial<Record<keyof typeof GRANTABLE_KEYWORD_PRINT_NAMES, string>> =
  {
    firstStrike: 'They deal combat damage before creatures without first strike.',
    haste: 'They can attack and {T} even if they just came under your control.',
    hexproof: "They can't be the targets of spells or abilities your opponents control.",
    indestructible: 'Damage and effects that say "destroy" don\'t destroy them.',
    menace: "They can't be blocked except by two or more creatures.",
    reach: 'They can block creatures with flying.',
    shroud: "They can't be the targets of spells or abilities.",
    trample:
      "Each of those creatures can deal excess combat damage to the player or planeswalker it's attacking.",
  };

export function printedEffectReminder(effect: Effect): string | undefined {
  const amounts =
    effect.kind === 'pumpUntilEndOfTurn'
      ? [effect.power, effect.toughness]
      : effect.kind === 'createToken'
        ? [effect.count]
        : effect.kind === 'gainLife' || effect.kind === 'dealDamage' || effect.kind === 'addMana'
          ? [effect.amount]
          : [];
  const devotion = amounts.find(
    (amount) => typeof amount === 'object' && amount.kind === 'devotion' && amount.printedReminder === true,
  );
  if (typeof devotion === 'object' && devotion.kind === 'devotion') {
    return `(Each {${devotion.color}} in the mana costs of permanents you control counts toward your devotion to ${COLOR_WORDS[devotion.color]}.)`;
  }
  switch (effect.kind) {
    case 'monstrosity':
      return `(If this creature isn't monstrous, put ${isLiteralAmount(effect.count) ? counterPhrase('plusOnePlusOne', effect.count) : 'X +1/+1 counters'} on it and it becomes monstrous.)`;
    case 'scry':
      if (effect.printedReminder === undefined) return undefined;
      if (effect.printedReminder === 'toScry')
        return effect.count === 1
          ? '(To scry 1, look at the top card of your library, then you may put that card on the bottom.)'
          : `(To scry ${String(effect.count)}, look at the top ${numberWord(effect.count)} cards of your library, then put any number of them on the bottom and the rest on top in any order.)`;
      if (effect.count === 1)
        return `(Look at the top card of your library. You may put ${effect.printedReminder === 'it' ? 'it' : 'that card'} on the bottom.)`;
      if (effect.count === 2)
        return '(Look at the top two cards of your library, then put any number of them on the bottom and the rest on top in any order.)';
      return undefined;
    case 'surveil':
      if (effect.count === 1 && effect.printedReminder !== undefined) {
        const card = effect.printedReminder === 'thatCard' ? 'that card' : 'it';
        return `(Look at the top card of your library. You may put ${card} into your graveyard.)`;
      }
      if ((effect.count === 2 || effect.count === 3 || effect.count === 4) && effect.printedReminder === true)
        return `(Look at the top ${numberWord(effect.count)} cards of your library, then put any number of them into your graveyard and the rest on top of your library in any order.)`;
      return undefined;
    case 'explore':
      return effect.printedReminder === true
        ? "(Reveal the top card of your library. Put that card into your hand if it's a land. Otherwise, put a +1/+1 counter on this creature, then put the card back or put it into your graveyard.)"
        : undefined;
    case 'proliferate':
      return effect.printedReminder === true ? PROLIFERATE_REMINDER : undefined;
    case 'transformMatching':
      return effect.printedReminderAtParagraphEnd === true
        ? '(Only double-faced cards can be transformed.)'
        : undefined;
    case 'millCards': {
      if (
        effect.printedReminder !== true ||
        effect.printedOneCardReminder === true ||
        (effect.target.kind !== 'targetPlayer' && effect.target.kind !== 'targetOpponent') ||
        !isLiteralAmount(effect.count) ||
        effect.count < 1 ||
        effect.count > 7
      )
        return undefined;
      const quantity = effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`;
      return `(They put the top ${quantity} of their library into their graveyard.)`;
    }
    case 'investigate':
      if (effect.printedReminder !== true) return undefined;
      return effect.count === 1
        ? '(Create a Clue token. It\'s an artifact with "{2}, Sacrifice this token: Draw a card.")'
        : '(To investigate, create a Clue token. It\'s an artifact with "{2}, Sacrifice this token: Draw a card.")';
    case 'createToken': {
      if (effect.printedReminder !== true) return undefined;
      const { token } = effect;
      if (isLiteralAmount(effect.count) && effect.count >= 1) {
        const subject = effect.count === 1 ? "It's an artifact" : "They're artifacts";
        if (isStandardTreasureToken(token))
          return `(${subject} with "{T}, Sacrifice this token: Add one mana of any color.")`;
        if (isStandardGoldToken(token))
          return `(${subject} with "Sacrifice this token: Add one mana of any color.")`;
        if (isStandardFoodToken(token))
          return `(${subject} with "{2}, {T}, Sacrifice this token: You gain 3 life.")`;
        if (isStandardClueToken(token)) return `(${subject} with "{2}, Sacrifice this token: Draw a card.")`;
        if (isStandardBloodToken(token))
          return `(${subject} with "{1}, {T}, Discard a card, Sacrifice this token: Draw a card.")`;
        if (isStandardPowerstoneToken(token) || isPowerstoneToken(token))
          return `(${subject} with "{T}: Add {C}. This mana can't be spent to cast a nonartifact spell.")`;
      }
      if (effect.count !== 1) return undefined;
      const keyword = token.keywords[0];
      if (
        !isCreatureTokenSpec(token) ||
        token.keywords.length !== 1 ||
        token.printedKeywordReminder !== undefined ||
        token.quoteAbilities === true ||
        tokenAbilities(token).length !== 0 ||
        (keyword !== 'trample' && keyword !== 'menace' && keyword !== 'flying' && keyword !== 'haste')
      )
        return undefined;
      const gloss = TEMPORARY_KEYWORD_GLOSSES[keyword]?.[keyword === 'haste' ? 'expanded' : 'standard'];
      return gloss === undefined ? undefined : `(${gloss})`;
    }
    case 'animateSourceUntilEndOfTurn': {
      if (effect.printedReminder !== true) return undefined;
      if (effect.sourceLand === true && effect.keywords.length === 1) {
        const keyword = effect.keywords[0];
        if (keyword === 'firstStrike' || keyword === 'trample') {
          const gloss = TEMPORARY_KEYWORD_GLOSSES[keyword]?.standard;
          return gloss === undefined ? undefined : `(${gloss})`;
        }
      }
      if (
        effect.sourceLand !== true &&
        effect.keywords.length === 0 &&
        effect.keywordAbilities?.length === 1
      ) {
        const ability = effect.keywordAbilities[0]!;
        const gloss = TEMPORARY_KEYWORD_GLOSSES[ability]?.standard;
        return gloss === undefined ? undefined : `(${gloss})`;
      }
      return undefined;
    }
    case 'pumpUntilEndOfTurn': {
      if (
        effect.keyword === undefined ||
        effect.additionalKeywords !== undefined ||
        effect.scope !== undefined ||
        effect.printedReminder === undefined
      )
        return undefined;
      const gloss = TEMPORARY_KEYWORD_GLOSSES[effect.keyword]?.[effect.printedReminder];
      return gloss === undefined ? undefined : `(${gloss})`;
    }
    case 'grantProtectionFromChosenColorUntilEndOfTurn':
      return effect.printedReminder === true
        ? "(It can't be blocked, targeted, dealt damage, enchanted, or equipped by anything of that color.)"
        : effect.printedReminder === 'player'
          ? "(You can't be targeted, dealt damage, or enchanted by anything of the chosen color.)"
          : undefined;
    case 'grantKeywordUntilEndOfTurn': {
      if (effect.removeKeywordAbility !== undefined) return undefined;
      if (effect.scope === undefined && effect.target.countDevotion !== undefined) {
        const parts: string[] = [];
        if (effect.printedReminder !== undefined) {
          const gloss = TEMPORARY_KEYWORD_GLOSSES[effect.keyword]?.[effect.printedReminder];
          if (gloss !== undefined) parts.push(gloss);
        }
        if (effect.target.printedDevotionReminder === true) {
          const color = effect.target.countDevotion;
          parts.push(
            `Each {${color}} in the mana costs of permanents you control counts toward your devotion to ${COLOR_WORDS[color]}.`,
          );
        }
        return parts.length === 0 ? undefined : `(${parts.join(' ')})`;
      }
      if (effect.printedReminder === undefined || effect.additionalKeywords !== undefined) return undefined;
      const subtypeLifelink =
        effect.printedReminder === 'standard' &&
        effect.scope === 'permanentsYouControl' &&
        effect.printedSubtypeCreatures === true &&
        effect.keyword === 'lifelink' &&
        effect.scopeFilter?.subtypes?.length === 1
          ? `Damage dealt by those ${englishPlural(effect.scopeFilter.subtypes[0]!)} also causes their controller to gain that much life.`
          : undefined;
      const gloss =
        subtypeLifelink ??
        (effect.scope === undefined
          ? TEMPORARY_KEYWORD_GLOSSES[effect.keyword]?.[effect.printedReminder]
          : effect.printedReminder === 'standard' &&
              effect.scope === 'permanentsYouControl' &&
              effect.scopeFilter?.cardTypes?.length === 1 &&
              effect.scopeFilter.cardTypes[0] === 'creature'
            ? PLURAL_TEMPORARY_KEYWORD_GLOSSES[effect.keyword]
            : undefined);
      return gloss === undefined ? undefined : `(${gloss})`;
    }
    default:
      return undefined;
  }
}

/**
 * A run of effects printed as one paragraph, each knowing what the ones before
 * it already said.
 *
 * The back-references live here rather than inside `renderEffect` because they
 * are a property of the *list*: whether "that player" has a referent depends on
 * what the previous sentence named, which one effect cannot know about itself.
 * Every caller that prints more than one effect goes through this, so a card and
 * a triggered ability read the same way.
 */
/**
 * How an instruction reads the one creature an earlier edict made a player
 * sacrifice, in the shapes `renderEffectList` joins or rephrases for it.
 */
function sacrificedReader(effect: Effect): 'thatPlayerGains' | 'youGain' | 'youDrawPower' | null {
  if (
    effect.kind === 'gainLife' &&
    !isLiteralAmount(effect.amount) &&
    effect.amount.kind === 'sacrificedPermanentToughnessThisResolution'
  ) {
    return effect.target.kind === 'thatPlayer'
      ? 'thatPlayerGains'
      : effect.target.kind === 'noTarget'
        ? 'youGain'
        : null;
  }
  if (
    effect.kind === 'drawCards' &&
    effect.target.kind === 'noTarget' &&
    effect.players === undefined &&
    !isLiteralAmount(effect.count) &&
    effect.count.kind === 'sacrificedPermanentPowerThisResolution'
  ) {
    return 'youDrawPower';
  }
  return null;
}

export function renderEffectList(
  effects: readonly Effect[],
  cardName: string,
  sourceKind?: CardKind,
  actualCardName: string = cardName,
): readonly string[] {
  const named = new Set<string>();
  const handsShown = new Set<string>();
  const sentences: string[] = [];
  const trailingReminders: string[] = [];
  for (let index = 0; index < effects.length; index += 1) {
    const effect = effects[index];
    if (effect === undefined) continue;
    const key = hasTarget(effect) ? canonicalJson(effect.target) : '';
    const prior: PriorMention = {
      samePlayerNamed: key.length > 0 && named.has(key),
      handShown: key.length > 0 && handsShown.has(key),
    };
    let sentence = renderEffect(effect, cardName, prior, sourceKind, actualCardName);
    const referentIndex = referentSourceIndex(effects, index);
    const previous = effects[index - 1];
    if (
      effect.kind === 'createToken' &&
      effect.target?.kind === 'thatCreaturesController' &&
      previous?.kind === 'sacrificePermanent' &&
      previous.target.kind === 'targetCreature' &&
      sentences.length > 0
    ) {
      sentences[sentences.length - 1] =
        `Target creature's controller sacrifices it, then that player ${lowercaseOpening(sentence.replace(/^Its controller /u, '')).replace(/^create /u, 'creates ')}`;
      continue;
    }
    if (
      effect.kind === 'grantKeywordUntilEndOfTurn' &&
      effect.scope !== undefined &&
      previous?.kind === 'untapPermanent' &&
      previous.scope === effect.scope &&
      canonicalJson(previous.scopeFilter ?? null) === canonicalJson(effect.scopeFilter ?? null)
    ) {
      const subject = capitalize(
        EFFECT_SCOPE_PHRASES[effect.scope](targetPhrase(effect.target), prior, effect.scopeFilter),
      );
      if (sentence.startsWith(subject)) sentence = `They${sentence.slice(subject.length)}`;
    }
    if (
      effect.kind === 'addSubtype' &&
      effect.target.kind === 'thatCreature' &&
      previous?.kind === 'dealDamage' &&
      sentence.startsWith('It becomes ')
    ) {
      sentence = `That creature becomes ${sentence.slice('It becomes '.length)}`;
    }
    if (
      effect.kind === 'putCounters' &&
      effect.target.kind === 'selfCreature' &&
      previous?.kind === 'addSubtype' &&
      effects[index - 2]?.kind === 'dealDamage' &&
      sentence.endsWith(' on this creature.')
    ) {
      sentence = `${sentence.slice(0, -'this creature.'.length)}${cardName}.`;
    }
    const stolen = referentIndex === null ? undefined : effects[referentIndex];
    if (
      effect.kind === 'cantBeRegeneratedThisTurn' &&
      effect.onlyIfDealtDamage === true &&
      stolen?.kind === 'dealDamage'
    ) {
      sentence = "A creature dealt damage this way can't be regenerated this turn.";
    }
    if (
      effect.kind === 'untapPermanent' &&
      effect.scope === 'allPermanents' &&
      previous?.kind === 'gainControlUntilEndOfTurn' &&
      previous.scope === 'allPermanents'
    ) {
      sentence = 'Untap them.';
    }
    if (
      effect.kind === 'untapPermanent' &&
      effect.target.kind === 'thatCreature' &&
      stolen?.kind === 'gainControlUntilEndOfTurn' &&
      stolen.target.kind === 'targetPermanent'
    ) {
      sentence = 'Untap that permanent.';
    }
    if (
      effect.kind === 'grantKeywordUntilEndOfTurn' &&
      effect.target.kind === 'thatCreature' &&
      stolen?.kind === 'gainControlUntilEndOfTurn' &&
      stolen.target.kind === 'targetPermanent'
    ) {
      sentence = `It gains ${effect.keyword} until end of turn.`;
    }
    if (effect.kind === 'createToken' && effect.target !== undefined && sentence.startsWith('Create ')) {
      const recipient = effect.target.kind === 'targetOpponent' ? 'Target opponent' : 'Its controller';
      sentence = `${recipient} creates ${sentence.slice('Create '.length)}`;
    }
    if (
      effect.kind === 'searchLibrary' &&
      effect.searcher === 'thatPermanentsController' &&
      previous?.kind === 'exileTarget'
    ) {
      sentence = sentence.replace(/^That player may /u, 'Its controller may ');
    }
    if (
      effect.kind === 'createToken' &&
      previous?.kind === 'searchLibrary' &&
      previous.searcher === 'thatPermanentsController'
    ) {
      sentence = `You ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`;
    }
    if (
      effect.kind === 'pumpUntilEndOfTurn' &&
      effect.scope === 'creaturesThatPlayerControls' &&
      effect.excludeReferent === true &&
      effect.target.kind === 'thatCreaturesController' &&
      referentIndex !== null &&
      effects[referentIndex]?.kind === 'destroyPermanent'
    ) {
      sentence = renderPump(
        'Each other creature that player controls',
        effect.power,
        effect.toughness,
        true,
        effect.keyword,
      );
    }
    if (
      effect.kind === 'gainLife' &&
      effect.target.kind === 'thatCreaturesController' &&
      !isLiteralAmount(effect.amount) &&
      effect.amount.kind === 'thatCreatureToughness'
    ) {
      sentence = 'Its controller gains life equal to its toughness.';
    }
    if (
      effect.kind === 'gainLife' &&
      !isLiteralAmount(effect.amount) &&
      effect.amount.kind === 'thatCreaturePower' &&
      (effect.target.kind === 'thatCreaturesController' || effect.target.kind === 'noTarget')
    ) {
      sentence =
        effect.target.kind === 'thatCreaturesController'
          ? 'Its controller gains life equal to its power.'
          : 'You gain life equal to its power.';
    }
    if (
      effect.kind === 'millCards' &&
      effect.target.kind === 'thatCreaturesController' &&
      !isLiteralAmount(effect.count) &&
      effect.count.kind === 'thatCreaturePower'
    ) {
      sentence = "Its controller mills cards equal to that creature's power.";
    }
    if (
      effect.kind === 'gainLife' &&
      !isLiteralAmount(effect.amount) &&
      effect.amount.kind === 'thatPermanentManaValue' &&
      effect.target.kind === 'noTarget'
    ) {
      sentence = 'You gain life equal to its mana value.';
    }
    if (
      effect.kind === 'pumpUntilEndOfTurn' &&
      effect.target.kind === 'thatCreature' &&
      effect.keyword === 'haste' &&
      referentIndex !== null &&
      effects[referentIndex]?.kind === 'gainControlUntilEndOfTurn' &&
      previous?.kind === 'untapPermanent' &&
      previous.target.kind === 'thatCreature'
    ) {
      // Traitorous Instinct's final clause retains the one creature the first
      // effect chose. Its duration leads the sentence and "it" refers through
      // the intervening untap, while the reusable pump renderer still owns the
      // P/T and keyword grammar.
      const retainedPump = renderPump('it', effect.power, effect.toughness, true, effect.keyword);
      sentence = `Until end of turn, ${retainedPump.replace(' until end of turn.', '.')}`;
    }
    if (key.length > 0) {
      named.add(key);
      if (effect.kind === 'revealHand') handsShown.add(key);
    }

    // Incite's grammar is a relationship between two independently reusable
    // effects: the second retains the creature the first targeted, and Magic
    // joins the two predicates under one subject. Keep the compounding here,
    // where sibling effects and their referents are visible, rather than in
    // either primitive or behind a card-name exception.
    const next = effects[index + 1];
    const afterNext = effects[index + 2];
    if (
      effect.kind === 'dealDamage' &&
      next?.kind === 'gainLife' &&
      effect.scope === undefined &&
      effect.players === undefined &&
      effect.division === undefined &&
      effect.target.kind === 'triggeringPlayer' &&
      !isLiteralAmount(effect.amount) &&
      effect.amount.kind === 'triggeringPlayerHandSize' &&
      next.target.kind === 'noTarget' &&
      !isRateAmount(next.amount) &&
      printedCount(next.amount)?.form === 'forEach'
    ) {
      const following = renderEffect(next, cardName, prior, sourceKind);
      sentence = `${sentence.slice(0, -1)} and ${lowercaseOpening(following)}`;
      index += 1;
    }
    if (
      effect.kind === 'dealDamage' &&
      next?.kind === 'gainLife' &&
      effect.scope === undefined &&
      effect.players === undefined &&
      effect.division === undefined &&
      (effect.target.kind === 'targetCreature' || effect.target.kind === 'anyTarget') &&
      next.target.kind === 'noTarget' &&
      (printedCount(effect.amount)?.form === 'X' ||
        (!isLiteralAmount(effect.amount) && effect.amount.kind === 'chosenX')) &&
      canonicalJson(effect.amount) === canonicalJson(next.amount)
    ) {
      const where = printedCount(effect.amount);
      sentence = `${damageSourcePhrase(effect, cardName, sourceKind)} deals X damage to ${targetPhrase(effect.target)} and you gain X life${where === undefined ? '' : `, where X is ${where.tally}`}.`;
      index += 1;
    }
    if (
      effect.kind === 'dealDamage' &&
      next?.kind === 'dealDamage' &&
      sentence.endsWith('.') &&
      isLiteralAmount(effect.amount) &&
      isLiteralAmount(next.amount) &&
      effect.scope === undefined &&
      effect.players === undefined &&
      effect.division === undefined &&
      (effect.target.kind === 'anyTarget' || effect.target.kind === 'targetCreature') &&
      next.target.kind === 'noTarget' &&
      next.scope === undefined &&
      next.players === undefined &&
      next.division === undefined &&
      canonicalJson({ ...next, amount: 0 }) ===
        canonicalJson({ kind: 'dealDamage', amount: 0, target: { kind: 'noTarget' } })
    ) {
      // "deals 2 damage to any target and 3 damage to you": the recoil rides in the same sentence.
      sentence = `${sentence.slice(0, -1)} and ${String(next.amount)} damage to you.`;
      index += 1;
    }
    if (
      effect.kind === 'millCards' &&
      effect.target.kind === 'noTarget' &&
      isLiteralAmount(effect.count) &&
      effect.count > 1 &&
      next?.kind === 'pumpUntilEndOfTurn' &&
      next.target.kind === 'targetCreature' &&
      next.scope === undefined &&
      next.keyword === undefined &&
      isRateAmount(next.power) &&
      isRateAmount(next.toughness)
    ) {
      const pumped = renderPump('that creature', next.power, next.toughness, true);
      sentence = `Choose ${targetPhrase(next.target)}. Mill ${numberWord(effect.count)} cards, then ${pumped}`;
      index += 1;
    }
    if (
      effect.kind === 'untapPermanent' &&
      effect.scope === undefined &&
      effect.target.kind === 'targetPermanent' &&
      effect.target.distinct !== true &&
      next?.kind === 'untapPermanent' &&
      next.scope === undefined &&
      next.target.kind === 'targetPermanent' &&
      next.target.distinct === true &&
      canonicalJson({ ...next.target, distinct: undefined }) === canonicalJson(effect.target)
    ) {
      sentence = `Untap two target ${permanentChoiceNoun(effect.target.filter, true)}.`;
      index += 1;
    }
    // Favored Hoplite's one sentence: the counter and the shield share a subject.
    if (
      effect.kind === 'putCounters' &&
      effect.target.kind === 'selfCreature' &&
      next?.kind === 'preventAllDamageToTarget' &&
      next.target.kind === 'selfCreature' &&
      sentence.endsWith('.')
    ) {
      sentence = `${sentence.slice(0, -1)} and prevent all damage that would be dealt to it this turn.`;
      index += 1;
    }
    let reminderEffect: Effect = effect;
    if (effect.kind === 'grantKeywordUntilEndOfTurn' && effect.printedJoinedBeforePump !== undefined) {
      const pump = renderEffect(next!, cardName, prior, sourceKind).match(
        /^(.+?) get (.+?) until end of turn(.*)$/u,
      );
      if (pump === null || !isScopedGrantThenPump(effect, next))
        throw new Error(
          'a joined grant reached the renderer without its scoped pump; the validator should have refused it',
        );
      sentence =
        effect.printedJoinedBeforePump === 'durationAtEnd'
          ? `${pump[1]!} gain ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} and get ${pump[2]!} until end of turn${pump[3]!}`
          : `Until end of turn, ${lowercaseOpening(pump[1]!)} gain ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} and get ${pump[2]!}${pump[3]!}`;
      index += 1;
    }
    if (
      effect.kind === 'dealDamage' &&
      effect.opponentPlayerOrPlaneswalkerOnly === true &&
      isLiteralAmount(effect.amount) &&
      next?.kind === 'dealDamage' &&
      next.onlyControlledByPriorTargetPlayer === true &&
      isLiteralAmount(next.amount)
    ) {
      sentence = `It deals ${String(effect.amount)} damage to target opponent or planeswalker and ${String(next.amount)} damage to up to one target creature that player or that planeswalker's controller controls.`;
      index += 1;
    }
    if (
      effect.kind === 'putCounters' &&
      next?.kind === 'putCounters' &&
      next.printedJoinedWithPrevious === true &&
      sentence.startsWith('Put ') &&
      sentence.endsWith('.')
    ) {
      const nextSentence = renderEffect(next, cardName, prior, sourceKind);
      if (nextSentence.startsWith('Put ') && nextSentence.endsWith('.')) {
        sentence = `${sentence.slice(0, -1)} and ${nextSentence.slice('Put '.length)}`;
        index += 1;
      }
    }
    if (
      next?.kind === 'putCounters' &&
      next.printedThenJoinedWithPrevious === true &&
      sentence.endsWith('.')
    ) {
      const nextSentence = renderEffect(next, cardName, prior, sourceKind);
      sentence = `${sentence.slice(0, -1)}, then ${lowercaseOpening(nextSentence)}`;
      index += 1;
    }
    if (
      effect.kind === 'createToken' &&
      next?.kind === 'createToken' &&
      next.printedJoinedWithPrevious === true &&
      sentence.startsWith('Create ') &&
      sentence.endsWith('.')
    ) {
      const clauses = [sentence.slice('Create '.length, -1)];
      let end = index + 1;
      while (end < effects.length) {
        const candidate = effects[end];
        if (candidate?.kind !== 'createToken' || candidate.printedJoinedWithPrevious !== true) break;
        const rendered = renderEffect(candidate, cardName, prior, sourceKind);
        if (!rendered.startsWith('Create ') || !rendered.endsWith('.')) break;
        clauses.push(rendered.slice('Create '.length, -1));
        end += 1;
      }
      if (clauses.length >= 2) {
        sentence = `Create ${joinWithAnd(clauses)}.`;
        index = end - 1;
      }
    }
    if (
      effect.kind === 'untapPermanent' &&
      next?.kind === 'untapPermanent' &&
      next.printedJoinedWithPreviousUntap === true &&
      effect.scope === undefined &&
      next.scope === undefined &&
      sentence.endsWith('.')
    ) {
      const nextSentence = renderEffect(next, cardName, prior, sourceKind).replace(/^Untap /u, '');
      sentence = `${sentence.slice(0, -1)} and ${nextSentence}`;
      index += 1;
    }
    if (
      effect.kind === 'pumpUntilEndOfTurn' &&
      next?.kind === 'pumpUntilEndOfTurn' &&
      next.printedJoinedWithPreviousPump === true &&
      effect.scope === undefined &&
      next.scope === undefined &&
      effect.printedDurationFirst === true &&
      next.printedDurationFirst === undefined &&
      effect.duration === undefined &&
      next.duration === undefined &&
      sentence.startsWith('Until end of turn, ')
    ) {
      const nextSentence = renderEffect(next, cardName, prior, sourceKind).replace(
        / until end of turn\.$/u,
        '.',
      );
      sentence = `${sentence.slice(0, -1)} and ${lowercaseOpening(nextSentence)}`;
      index += 1;
    }
    if (
      effect.kind === 'pumpUntilEndOfTurn' &&
      next?.kind === 'pumpUntilEndOfTurn' &&
      next.printedJoinedWithPreviousPump === true &&
      effect.scope !== undefined &&
      next.scope !== undefined &&
      effect.printedDurationFirst === undefined &&
      next.printedDurationFirst === undefined &&
      effect.duration === undefined &&
      next.duration === undefined &&
      sentence.endsWith(' until end of turn.')
    ) {
      const nextSentence = renderEffect(next, cardName, prior, sourceKind);
      sentence = `${sentence.slice(0, -' until end of turn.'.length)} and ${lowercaseOpening(nextSentence)}`;
      index += 1;
    }
    if (
      effect.kind === 'pumpUntilEndOfTurn' &&
      next?.kind === 'grantKeywordUntilEndOfTurn' &&
      next.printedJoinedWithPump === true &&
      isScopedPumpThenGrant(effect, next)
    ) {
      sentence = renderEffect({ ...effect, keyword: next.keyword as Keyword }, cardName, prior, sourceKind);
      reminderEffect = next;
      index += 1;
    }
    if (
      effect.kind === 'drawCards' &&
      effect.target.kind === 'noTarget' &&
      effect.players === undefined &&
      isLiteralAmount(effect.count) &&
      next?.kind === 'loseLife' &&
      next.printedJoinedAfterDraw !== undefined &&
      next.target.kind === 'noTarget' &&
      next.players === undefined &&
      isLiteralAmount(next.amount)
    ) {
      const cards = effect.count === 1 ? 'a card' : `${numberWord(effect.count)} cards`;
      const lose = next.printedJoinedAfterDraw === 'youLose' ? 'you lose' : 'lose';
      sentence = `You draw ${cards} and ${lose} ${String(next.amount)} life.`;
      index += 1;
    }
    if (
      effect.kind === 'gainLife' &&
      effect.target.kind === 'noTarget' &&
      !isLiteralAmount(effect.amount) &&
      effect.amount.kind === 'chosenX' &&
      next?.kind === 'drawCards' &&
      next.players === undefined &&
      next.target.kind === 'noTarget' &&
      !isLiteralAmount(next.count) &&
      next.count.kind === 'chosenX'
    ) {
      // The same announced X governs both quantities, so Magic prints the
      // symbol once in each coordinated object rather than expanding either
      // computed amount into an "equal to" clause.
      sentence = 'You gain X life and draw X cards.';
      index += 1;
    }
    if (
      effect.kind === 'gainLife' &&
      effect.target.kind === 'noTarget' &&
      isLiteralAmount(effect.amount) &&
      sourceKind === 'planeswalker' &&
      next?.kind === 'drawCards' &&
      next.players === undefined &&
      next.target.kind === 'noTarget' &&
      isLiteralAmount(next.count) &&
      (next.count === 1 || next.printedJoinedAfterGain === true) &&
      afterNext === undefined
    ) {
      sentence = `You gain ${String(effect.amount)} life and draw ${next.count === 1 ? 'a card' : `${numberWord(next.count)} cards`}.`;
      index += 1;
    }
    if (
      effect.kind === 'gainLife' &&
      effect.target.kind === 'noTarget' &&
      isLiteralAmount(effect.amount) &&
      next?.kind === 'drawCards' &&
      next.players === undefined &&
      next.target.kind === 'noTarget' &&
      isLiteralAmount(next.count) &&
      afterNext?.kind === 'chooseUpToSevenPermanentsFromHand'
    ) {
      sentence = `You gain ${String(effect.amount)} life, draw ${numberWord(next.count)} cards, then ${lowercaseOpening(renderEffect(afterNext, cardName, prior, sourceKind))}`;
      index += 2;
    }
    if (
      effect.kind === 'exileTarget' &&
      sentence.endsWith('.') &&
      next?.kind === 'revealUntilCreatureCards' &&
      !isLiteralAmount(next.count) &&
      next.count.kind === 'permanentsExiledThisResolution'
    ) {
      sentence = `${sentence.slice(0, -1)}, ${lowercaseOpening(renderEffect(next, cardName, prior, sourceKind))}`;
      index += 1;
    }
    if (
      effect.kind === 'scry' &&
      (effect.printedReminder === undefined || effect.printedReminder === 'toScry') &&
      isSingleTopCardReveal(next)
    ) {
      sentence = `Scry ${String(effect.count)}, then reveal the top card of your library.`;
      const scryReminder = printedEffectReminder(effect);
      if (scryReminder !== undefined) {
        trailingReminders.push(scryReminder);
        reminderEffect = { kind: 'explore' };
      }
      index += 1;
    }
    if (
      effect.kind === 'scry' &&
      effect.printedReminder === undefined &&
      next?.kind === 'drawCards' &&
      next.printedThenWithPrevious === true &&
      next.target.kind === 'noTarget' &&
      next.players === undefined &&
      isLiteralAmount(next.count)
    ) {
      const drawn = next.count === 1 ? 'a card' : `${numberWord(next.count)} cards`;
      sentence = `Scry ${String(effect.count)}, then draw ${drawn}.`;
      index += 1;
    }
    if (
      effect.kind === 'returnToHand' &&
      next?.kind === 'discardCards' &&
      next.printedThenWithPrevious === true &&
      next.target.kind === 'noTarget' &&
      next.players === undefined &&
      next.onlyIf === undefined &&
      next.unlessDiscardCardType === undefined
    ) {
      const suffix = next.random === true ? ' at random' : '';
      const discard =
        next.count === 'all'
          ? 'discard your hand'
          : next.count === 1
            ? `discard a card${suffix}`
            : `discard ${numberWord(next.count)} cards${suffix}`;
      sentence = `${sentence.slice(0, -1)}, then ${discard}.`;
      index += 1;
    }
    if (
      effect.kind === 'drawCards' &&
      sentence.endsWith('.') &&
      next?.kind === 'getEnergy' &&
      next.printedJoinedWithPrevious === true
    ) {
      sentence = `${sentence.slice(0, -1)} and ${lowercaseOpening(renderEffect(next, cardName, prior, sourceKind))}`;
      index += 1;
    }
    if (
      effect.kind === 'drawCards' &&
      effect.target.kind === 'noTarget' &&
      effect.players === undefined &&
      isLiteralAmount(effect.count) &&
      next?.kind === 'discardCards' &&
      next.target.kind === 'noTarget' &&
      next.players === undefined &&
      next.onlyIf === undefined &&
      next.unlessDiscardCardType === undefined
    ) {
      const suffix = next.random === true ? ' at random' : '';
      const discard =
        next.count === 'all'
          ? 'discard your hand'
          : next.count === 1
            ? `discard a card${suffix}`
            : `discard ${numberWord(next.count)} cards${suffix}`;
      sentence = `${sentence.slice(0, -1)}, then ${discard}.`;
      index += 1;
      sentences.push(sentence);
      continue;
    }
    if (
      effect.kind === 'drawCards' &&
      effect.players === undefined &&
      isLiteralAmount(effect.count) &&
      next?.kind === 'discardCards' &&
      next.players === undefined &&
      next.onlyIf === undefined &&
      next.unlessDiscardCardType !== undefined &&
      ((effect.target.kind === 'noTarget' && next.target.kind === 'noTarget') ||
        (effect.target.kind === 'targetPlayer' && next.target.kind === 'thatPlayer'))
    ) {
      const renderedDiscard =
        next.target.kind === 'noTarget'
          ? renderEffect({ ...next, printedImperative: true }, cardName, prior, sourceKind)
          : renderEffect(next, cardName, prior, sourceKind);
      sentence = `${sentence} Then ${lowercaseOpening(renderedDiscard)}`;
      index += 1;
    }
    if (
      effect.kind === 'drawCards' &&
      effect.players !== undefined &&
      isLiteralAmount(effect.count) &&
      next?.kind === 'discardCards' &&
      next.players === effect.players &&
      next.countFrom === undefined &&
      next.onlyIf === undefined &&
      next.count !== 'all'
    ) {
      const drawn = renderEffect(effect, cardName, prior, sourceKind);
      const discarded = renderEffect(next, cardName, prior, sourceKind);
      const verbStart = discarded.indexOf(' discards ');
      sentence = `${drawn.slice(0, -1)}, then${discarded.slice(verbStart)}`;
      index += 1;
    }
    if (
      effect.kind === 'discardCards' &&
      effect.players !== undefined &&
      effect.count === 'all' &&
      effect.onlyIf === undefined &&
      next?.kind === 'drawCards' &&
      next.players === effect.players &&
      isLiteralAmount(next.count)
    ) {
      const discarded = renderEffect(effect, cardName, prior, sourceKind);
      const drawn = renderEffect(next, cardName, prior, sourceKind);
      const verbStart = drawn.indexOf(' draws ');
      sentence = `${discarded.slice(0, -1)}, then${drawn.slice(verbStart)}`;
      index += 1;
    }
    if (
      effect.kind === 'dealDamage' &&
      effect.players === 'eachOpponent' &&
      next?.kind === 'discardCards' &&
      next.players === 'eachOpponent' &&
      next.random === true &&
      next.count !== 'all'
    ) {
      sentence = `${sentence} Those players each discard ${numberWord(next.count)} cards at random.`;
      index += 1;
    }
    if (
      effect.kind === 'destroyPermanent' &&
      effect.target.kind === 'targetCreature' &&
      next?.kind === 'discardCards' &&
      next.target.kind === 'thatCreaturesController' &&
      next.players === undefined
    ) {
      const discard =
        next.count === 'all'
          ? 'discards their hand'
          : next.count === 1
            ? 'discards a card'
            : `discards ${numberWord(next.count)} cards`;
      sentence = `${sentence} Its controller ${discard}.`;
      index += 1;
    }
    if (
      effect.kind === 'destroyPermanent' &&
      effect.target.kind === 'targetCreature' &&
      next?.kind === 'drawCards' &&
      next.target.kind === 'thatCreaturesController' &&
      next.players === undefined &&
      isLiteralAmount(next.count)
    ) {
      sentence = `${sentence} Its controller draws ${next.count === 1 ? 'a card' : `${numberWord(next.count)} cards`}.`;
      index += 1;
    }
    if (
      effect.kind === 'destroyPermanent' &&
      effect.target.kind === 'targetCreature' &&
      next?.kind === 'loseLife' &&
      next.target.kind === 'thatCreaturesController' &&
      next.players === undefined
    ) {
      const life = isLiteralAmount(next.amount)
        ? `${next.amount} life`
        : `life ${amountEqualTo(next.amount)}`;
      sentence = `${sentence} Its controller loses ${life}.`;
      index += 1;
    }
    if (
      effect.kind === 'putOnLibrary' &&
      effect.target.kind === 'targetCreature' &&
      next?.kind === 'gainLife' &&
      next.target.kind === 'thatCreaturesController' &&
      isLiteralAmount(next.amount)
    ) {
      sentence = `${sentence} Its controller gains ${next.amount} life.`;
      index += 1;
    }
    if (
      effect.kind === 'exileTarget' &&
      isGraveyardCardTargetKind(effect.target.kind) &&
      next?.kind === 'exileTarget' &&
      isGraveyardCardTargetKind(next.target.kind)
    ) {
      const following = renderEffect(next, cardName, prior, sourceKind);
      sentence = `${sentence.slice(0, -1)} and ${following.slice('Exile '.length)}`;
      index += 1;
    }
    if (
      effect.kind === 'returnToHand' &&
      effect.scope === undefined &&
      targetCountOf(effect.target) === null &&
      effect.target.kind !== 'targetCardInYourGraveyard' &&
      next?.kind === 'returnToHand' &&
      next.scope === undefined &&
      targetCountOf(next.target) === null &&
      next.target.kind !== 'targetCardInYourGraveyard'
    ) {
      sentence = `Return ${targetPhrase(effect.target)} and ${targetPhrase(next.target)} to their owners' hands.`;
      index += 1;
    }
    if (
      effect.kind === 'discardCards' &&
      effect.count === 7 &&
      effect.target.kind === 'thatPlayerOrPlaneswalkerController' &&
      next?.kind === 'sacrificePermanent' &&
      next.count === 7 &&
      next.target.kind === 'thatPlayerOrPlaneswalkerController' &&
      next.filter !== undefined &&
      targetFilterIsEmpty(next.filter) &&
      next.players === undefined &&
      next.excludeSource !== true
    ) {
      sentence = `${sentence.slice(0, -1)}, then sacrifices seven permanents of their choice.`;
      index += 1;
    }
    // Grimgrin's attack trigger: one sentence, the counter joined by "then".
    if (
      effect.kind === 'destroyPermanent' &&
      effect.target.kind === 'targetCreatureDefendingPlayerControls' &&
      effect.scope === undefined &&
      isSelfCounterPlacement(next)
    ) {
      sentence = `${sentence.slice(0, -1)}, then put ${counterPhrase(next.counter, next.count)} on ${cardName}.`;
      index += 1;
    }
    // Xathrid Demon: your own sacrifice of another creature, the opponents'
    // loss read off it, and the consequence of having nothing to sacrifice.
    if (
      effect.kind === 'sacrificePermanent' &&
      effect.ifNoneSacrificed !== undefined &&
      effect.excludeSource === true &&
      effect.target.kind === 'noTarget' &&
      effect.players === undefined &&
      (effect.count ?? 1) === 1 &&
      effect.filter?.cardTypes?.length === 1 &&
      effect.filter.cardTypes[0] === 'creature' &&
      next?.kind === 'loseLife' &&
      next.players === 'eachOpponent' &&
      next.target.kind === 'noTarget' &&
      !isLiteralAmount(next.amount) &&
      next.amount.kind === 'sacrificedPermanentPowerThisResolution'
    ) {
      const consequences = [
        ...(effect.ifNoneSacrificed.tapSource === true ? [`tap ${cardName}`] : []),
        ...(effect.ifNoneSacrificed.loseLife === undefined
          ? []
          : [`you lose ${String(effect.ifNoneSacrificed.loseLife)} life`]),
      ].join(' and ');
      sentence = `Sacrifice a creature other than ${cardName}, then each opponent loses life equal to the sacrificed creature's power. If you can't sacrifice a creature, ${consequences}.`;
      index += 1;
    }
    // An edict whose next instruction reads the creature it took (Tribute to
    // Hunger, Devour Flesh, Twisted Justice). Oracle prints "of their choice"
    // on exactly these, and the followers say "that creature" rather than the
    // generic "that permanent".
    if (
      effect.kind === 'sacrificePermanent' &&
      (effect.target.kind === 'targetPlayer' || effect.target.kind === 'targetOpponent') &&
      effect.players === undefined &&
      (effect.count ?? 1) === 1 &&
      effect.excludeSource !== true &&
      next !== undefined &&
      sacrificedReader(next) !== null
    ) {
      sentence = `${sentence.slice(0, -1)} of their choice.`;
      const reader = sacrificedReader(next);
      if (reader === 'thatPlayerGains') {
        sentence = `${sentence.slice(0, -1)}, then gains life equal to that creature's toughness.`;
        index += 1;
      } else if (reader === 'youDrawPower') {
        sentence = `${sentence} You draw cards equal to that creature's power.`;
        index += 1;
      }
    }
    if (
      effect.kind === 'sacrificePermanent' &&
      effect.target.kind === 'noTarget' &&
      effect.players === undefined &&
      (effect.count ?? 1) === 1 &&
      effect.filter?.cardTypes?.length === 1 &&
      effect.filter.cardTypes[0] === 'creature' &&
      next?.kind === 'gainLife' &&
      next.target.kind === 'noTarget' &&
      !isLiteralAmount(next.amount) &&
      next.amount.kind === 'sacrificedPermanentPowerThisResolution' &&
      afterNext?.kind === 'drawCards' &&
      afterNext.target.kind === 'noTarget' &&
      !isLiteralAmount(afterNext.count) &&
      afterNext.count.kind === 'sacrificedPermanentPowerThisResolution'
    ) {
      sentences.push(sentence);
      sentences.push("You gain X life and draw X cards, where X is that creature's power.");
      index += 2;
      continue;
    }
    if (
      effect.kind === 'shuffleHandsAndGraveyardsIntoLibraries' &&
      next?.kind === 'drawCards' &&
      next.players === 'eachPlayer' &&
      next.target.kind === 'noTarget' &&
      isLiteralAmount(next.count) &&
      next.count === 7
    ) {
      // Time Reversal's two actions share one subject and Magic joins them with
      // "then". This is shape-driven rather than name-driven: the atomic reset
      // followed by the hand-authored seven-card player sweep has one exact
      // printed form whichever card carries it.
      sentence = 'Each player shuffles their hand and graveyard into their library, then draws seven cards.';
      index += 1;
    }
    if (
      effect.kind === 'discardCards' &&
      effect.printedThenDraw === true &&
      effect.players === 'eachPlayer' &&
      effect.count === 'all' &&
      next?.kind === 'drawCards' &&
      next.players === 'eachPlayer' &&
      next.target.kind === 'noTarget' &&
      isLiteralAmount(next.count)
    ) {
      sentence = `${sentence.slice(0, -1)}, then draws ${next.count === 1 ? 'a card' : `${numberWord(next.count)} cards`}.`;
      index += 1;
    }
    if (
      ((effect.kind === 'loseLife' &&
        (effect.players === 'eachOpponent' ||
          (next?.kind === 'gainLife' && next.printedJoinedWithPrevious === true))) ||
        (effect.kind === 'createToken' &&
          next?.kind === 'gainLife' &&
          next.printedJoinedWithPrevious === true) ||
        (effect.kind === 'dealDamage' &&
          effect.scope === undefined &&
          (effect.players === 'eachOpponent' ||
            (next?.kind === 'gainLife' && next.printedJoinedWithPrevious === true)))) &&
      (!('amount' in effect) || !('amountFrom' in effect) || effect.amountFrom === undefined) &&
      (!('amount' in effect) || isLiteralAmount(effect.amount)) &&
      next?.kind === 'gainLife' &&
      next.target.kind === 'noTarget' &&
      next.amountFrom === undefined &&
      isLiteralAmount(next.amount)
    ) {
      // The drain: a fixed opponent sweep followed by your own fixed gain is
      // one printed sentence, "Each opponent loses 1 life and you gain 1 life."
      // Only literal amounts join. A computed gain such as Blood Tithe's "life
      // equal to the life lost this way" keeps its own sentence, as printed.
      sentence = `${sentence.slice(0, -1)} and you gain ${next.amount} life.`;
      index += 1;
    }
    if (
      effect.kind === 'loseLife' &&
      effect.amountFrom === 'twiceControlledArtifacts' &&
      next?.kind === 'gainLife' &&
      next.target.kind === 'noTarget' &&
      next.amountFrom === 'twiceControlledArtifacts'
    ) {
      sentence = sentence.replace(
        ', where X is twice the number of artifacts you control.',
        ' and you gain X life, where X is twice the number of artifacts you control.',
      );
      index += 1;
    }
    if (
      effect.kind === 'setColorsUntilEndOfTurn' &&
      next?.kind === 'attacksThisTurnIfAble' &&
      next.target.kind === 'thatCreature'
    ) {
      sentence = `${sentence.slice(0, -1)} and attacks this turn if able.`;
      named.add(canonicalJson(next.target));
      index += 1;
    }
    const sameCreature =
      next !== undefined &&
      hasTarget(next) &&
      next.target.kind === 'thatCreature' &&
      referentSourceIndex(effects, index + 1) === index;
    if (effect.kind === 'pumpUntilEndOfTurn' && sameCreature) {
      let compounded = sentence;
      if (
        next.kind === 'grantKeywordUntilEndOfTurn' &&
        next.additionalKeywords === undefined &&
        next.removeKeywordAbility === undefined
      ) {
        const afterNext = effects[index + 2];
        const secondKeyword =
          afterNext !== undefined &&
          afterNext.kind === 'grantKeywordUntilEndOfTurn' &&
          afterNext.additionalKeywords === undefined &&
          afterNext.removeKeywordAbility === undefined &&
          afterNext.target.kind === 'thatCreature' &&
          referentSourceIndex(effects, index + 2) === index
            ? afterNext
            : undefined;
        if (secondKeyword !== undefined) {
          compounded = sentence.replace(
            ' until end of turn',
            ` and gains ${GRANTABLE_KEYWORD_PRINT_NAMES[next.keyword]} and ${GRANTABLE_KEYWORD_PRINT_NAMES[secondKeyword.keyword]} until end of turn`,
          );
          index += 1;
        } else {
          compounded = sentence.replace(
            ' until end of turn',
            ` and gains ${GRANTABLE_KEYWORD_PRINT_NAMES[next.keyword]} until end of turn`,
          );
        }
      } else if (
        next.kind === 'grantKeywordUntilEndOfTurn' &&
        next.additionalKeywords !== undefined &&
        next.removeKeywordAbility === undefined
      ) {
        const subjectAndPump = sentence.replace(' until end of turn.', '');
        const keywords = [next.keyword, ...next.additionalKeywords].map(
          (keyword) => GRANTABLE_KEYWORD_PRINT_NAMES[keyword],
        );
        compounded = `Until end of turn, ${lowercaseOpening(subjectAndPump)} and gains ${joinWithAnd(
          keywords,
        )}.`;
      } else if (next.kind === 'attacksThisTurnIfAble') {
        compounded = sentence.replace(
          ' until end of turn',
          ' until end of turn and attacks this turn if able',
        );
      } else if (next.kind === 'cantBeBlockedThisTurn') {
        compounded = sentence.replace(
          ' until end of turn',
          " until end of turn and can't be blocked this turn",
        );
      } else if (next.kind === 'mustBeBlockedThisTurnIfAble' && next.printedJoinedWithPrevious === true) {
        compounded = sentence.replace(
          ' until end of turn',
          ' until end of turn and must be blocked this turn if able',
        );
      }
      if (compounded !== sentence) {
        if (next.kind === 'grantKeywordUntilEndOfTurn' && next.keyword === 'intimidate') {
          compounded = `${compounded} (It can't be blocked except by artifact creatures and/or creatures that share a color with it.)`;
        } else if (next.kind === 'grantKeywordUntilEndOfTurn') {
          const reminder = printedEffectReminder(next);
          if (reminder !== undefined) compounded = `${compounded} ${reminder}`;
        }
        sentence = compounded;
        index += 1;
      }
    }
    if (
      effect.kind === 'grantKeywordUntilEndOfTurn' &&
      sameCreature &&
      next.kind === 'mustBeBlockedThisTurnIfAble' &&
      next.printedJoinedWithPrevious === true &&
      sentence.includes(' until end of turn')
    ) {
      sentence = sentence.replace(
        ' until end of turn',
        ' until end of turn and must be blocked this turn if able',
      );
      index += 1;
    }
    if (
      effect.kind === 'grantKeywordUntilEndOfTurn' &&
      effect.scope !== undefined &&
      next?.kind === 'cantBeBlockedThisTurn' &&
      next.scope === effect.scope &&
      canonicalJson(next.scopeFilter ?? null) === canonicalJson(effect.scopeFilter ?? null) &&
      sentence.includes(' until end of turn')
    ) {
      const byQualifier =
        next.by === 'tokens'
          ? ' by creature tokens'
          : next.byMaxPower !== undefined
            ? ` by creatures with power ${String(next.byMaxPower)} or less`
            : '';
      sentence = sentence.replace(
        ' until end of turn',
        ` until end of turn and can't be blocked${byQualifier} this turn`,
      );
      index += 1;
    }
    if (
      effect.kind === 'pumpUntilEndOfTurn' &&
      effect.scope !== undefined &&
      next?.kind === 'mustBeBlockedThisTurnIfAble' &&
      next.scope === effect.scope &&
      next.printedJoinedWithPrevious === true &&
      sentence.includes(' until end of turn')
    ) {
      sentence = sentence.replace(
        ' until end of turn',
        ' until end of turn and must be blocked this turn if able',
      );
      index += 1;
    }
    if (
      effect.kind === 'destroyPermanent' &&
      effect.scope === undefined &&
      effect.noRegenerate !== true &&
      next?.kind === 'loseLife' &&
      next.target.kind === 'noTarget' &&
      next.players === undefined &&
      !isLiteralAmount(next.amount) &&
      next.amount.kind === 'thatCreatureToughness' &&
      sentence.endsWith('.')
    ) {
      sentence = `${sentence.slice(0, -1)} and you lose life equal to its toughness.`;
      index += 1;
    }
    if (
      next?.kind === 'populate' &&
      (effect.kind === 'createToken' || effect.kind === 'exileTarget' || effect.kind === 'destroyPermanent')
    ) {
      // RTR prints these three setup actions and Populate as one ordered
      // sentence. The relationship belongs to the effect list: both effects
      // stay independently reusable, while their authored adjacency carries
      // the printed "then" and the same execution order the kernel observes.
      sentence = `${sentence.slice(0, -1)}, then populate.`;
      index += 1;
    }
    if (effect.kind === 'explore' && next?.kind === 'explore') {
      sentence = 'It explores, then it explores again.';
      const pairReminder = printedEffectReminder(effect);
      if (pairReminder !== undefined) {
        sentence = `${sentence} ${pairReminder.slice(0, -1)} Then repeat this process.)`;
      }
      reminderEffect = { kind: 'explore' };
      index += 1;
    }
    if (
      effect.kind === 'wave22CommanderAction' &&
      effect.mode === 'targetPlayerCreateTokens' &&
      next?.kind === 'wave22CommanderAction' &&
      next.mode === 'pumpCreaturePerReferencedPlayerSubtype'
    ) {
      const following = renderEffect(next, cardName, prior, sourceKind);
      sentence = `${sentence.slice(0, -1)}, then ${lowercaseOpening(following)}`;
      index += 1;
    }
    if (effect.kind === 'scry' && next?.kind === 'revealTopCardToHandIfMatching') {
      const following = renderEffect(next, cardName, prior, sourceKind);
      sentence = `${sentence.slice(0, -1)}, then ${lowercaseOpening(following)}`;
      index += 1;
    }
    if (
      sourceKind === 'planeswalker' &&
      effect.kind === 'dealDamage' &&
      next?.kind === 'gainLife' &&
      next.printedJoinedWithPrevious !== true &&
      typeof effect.amount === 'number' &&
      next.amount === effect.amount
    ) {
      const following = renderEffect(next, cardName, prior, sourceKind);
      sentence = `${sentence.slice(0, -1)} and ${lowercaseOpening(following)}`;
      index += 1;
    }
    if (next?.kind === 'proliferate' && next.printedThen === true) {
      sentence = `${sentence.slice(0, -1)}, then proliferate.`;
      reminderEffect = next;
      index += 1;
    }
    const reminder = printedEffectReminder(reminderEffect);
    const defer =
      (reminderEffect.kind === 'grantKeywordUntilEndOfTurn' &&
        reminderEffect.printedReminderAtParagraphEnd === true) ||
      (reminderEffect.kind === 'transformMatching' &&
        reminderEffect.printedReminderAtParagraphEnd === true) ||
      (reminderEffect.kind === 'scry' && reminderEffect.printedReminder === 'toScry');
    if (defer && reminder !== undefined) trailingReminders.push(reminder);
    sentences.push(reminder === undefined || defer ? sentence : `${sentence} ${reminder}`);
  }
  const last = sentences.at(-1);
  if (last !== undefined && trailingReminders.length > 0) {
    sentences[sentences.length - 1] = `${last} ${trailingReminders.join(' ')}`;
  }
  return sentences;
}

function renderModalBonusHeader(bonus: ModalBonus, modeCount: number): string {
  let cond: string;
  switch (bonus.condition.kind) {
    case 'controlCommander':
      cond = 'you control a commander as you cast this spell';
      break;
    case 'controlSubtype':
      cond = `you control ${withArticle(bonus.condition.subtype)} as you cast this spell`;
      break;
    case 'controlArtifactAndEnchantment':
      cond = 'you control an artifact and an enchantment as you cast this spell';
      break;
    case 'kicked':
      cond = 'this spell was kicked';
      break;
    case 'descendedThisTurn':
      cond = 'you descended this turn';
      break;
    case 'opponentGraveyardAtLeast':
      cond = `an opponent has ${numberWord(bonus.condition.count)} or more cards in their graveyard`;
      break;
  }
  const choicePhrase = bonus.unlockedMax === 'anyNumber' ? 'any number' : modeCount === 2 ? 'both' : 'two';
  const mayPrefix = bonus.optional ? 'you may ' : '';
  const rem =
    bonus.condition.kind === 'descendedThisTurn' && bonus.condition.printedReminder === true
      ? ' (You descended if a permanent card was put into your graveyard from anywhere.)'
      : '';
  return `Choose one. If ${cond}, ${mayPrefix}choose ${choicePhrase} instead.${rem}`;
}

/** CR 700.2's choice instruction, then one bulleted line per printed mode. */
function renderModesBlock(
  modes: Modes,
  cardName: string,
  range?: ModeRange,
  modalBonus?: ModalBonus,
  conditionalModes?: ConditionalModes,
  spree?: { readonly printedReminder?: true | undefined },
): readonly string[] {
  if (spree !== undefined) {
    const heading = spree.printedReminder === true ? 'Spree (Choose one or more additional costs.)' : 'Spree';
    return [
      heading,
      ...modes.map(
        (mode) =>
          `+ ${mode.spreeCost !== undefined ? formatManaCost(mode.spreeCost) : '{0}'} — ${renderEffectList(mode.effects, cardName).join(' ')}`,
      ),
    ];
  }
  let heading: string;
  if (modalBonus !== undefined) {
    heading = renderModalBonusHeader(modalBonus, modes.length);
  } else if (conditionalModes !== undefined) {
    const condText: Record<ConditionalModes['condition'], string> = {
      controlCommander: 'you control a commander as you cast this spell',
      kicked: 'this spell was kicked',
      controlWizard: 'you control a Wizard as you cast this spell',
      controlArtifactAndEnchantment: 'you control an artifact and an enchantment as you cast this spell',
      descendedThisTurn: 'you descended this turn',
      opponentGraveyardAtLeastEight: 'an opponent has eight or more cards in their graveyard',
      additionalCostPaid: "this spell's additional cost was paid",
    };
    const mayPrefix = conditionalModes.optional === true ? 'you may ' : '';
    const pickWord =
      conditionalModes.max === modes.length && modes.length === 2
        ? 'both'
        : conditionalModes.min === 1 && conditionalModes.max === modes.length
          ? 'any number'
          : numberWord(conditionalModes.max);
    const rem =
      conditionalModes.printedReminder === true && conditionalModes.condition === 'descendedThisTurn'
        ? ' (You descended if a permanent card was put into your graveyard from anywhere.)'
        : '';
    heading = `Choose one. If ${condText[conditionalModes.condition]}, ${mayPrefix}choose ${pickWord} instead.${rem}`;
  } else if (range?.allowRepeat === true) {
    heading = `Choose ${numberWord(range.min)}. You may choose the same mode more than once.`;
  } else {
    const count =
      range === undefined
        ? 'one'
        : range.min === 0
          ? `up to ${numberWord(range.max)}`
          : range.min === 2
            ? 'two'
            : range.max === 2
              ? 'one or both'
              : 'one or more';
    heading = `Choose ${count} —`;
  }
  return [
    heading,
    ...modes.map(
      (mode) =>
        `• ${mode.flavorWord !== undefined ? `${mode.flavorWord} — ` : ''}${renderEffectList(mode.effects, cardName).join(' ')}`,
    ),
  ];
}

/** Keyword line uses comma separation (`Flying, vigilance`), not "and". */
function keywordPhraseLine(keywords: readonly Keyword[]): string {
  return sortKeywords(keywords)
    .map((keyword) => KEYWORD_PRINT_NAMES[keyword])
    .join(', ');
}

/**
 * The exact row `abilityRows` prints for a card's flat keywords — the one
 * `renderOracleText` and a card face both draw, and the string
 * `@mtg/card-geometry`'s `remindedBlocks` matches against to find that row
 * among a card's other printed lines.
 *
 * Exported (rather than kept as the private `keywordPhraseLine` above wrapped
 * in a private `capitalize`) so that matching can happen by *content* instead
 * of by position. `abilityRows` pushes an `Enchant creature` row ahead of the
 * keyword row on an Aura (`isAuraCard`), so "the keyword row is `rows[0]`"
 * was only ever true for a card with nothing printed first — a fact about
 * every fixture at the time, not a fact about the schema. mtg-67vm is a card
 * face that trusted the position anyway.
 */
export function keywordRowText(keywords: readonly Keyword[]): string {
  return capitalize(keywordPhraseLine(keywords));
}

function printedKeywordRow(
  card: Pick<Card, 'printedKeywordReminders' | 'printedProtectionColorReminder'> &
    Partial<Pick<Card, 'keywordAbilities' | 'kind'>> & { readonly noManaCost?: true | undefined },
  line: string,
): OracleRow {
  const flagged = card.keywordAbilities?.some(
    (ability) =>
      (ability.kind === 'suspend' &&
        ability.printedReminder === true &&
        line === `Suspend ${String(ability.time)}\u2014${formatManaCost(ability.cost)}`) ||
      (ability.kind === 'evoke' &&
        ability.printedReminder === true &&
        line === `Evoke ${formatManaCost(ability.cost)}`) ||
      (ability.kind === 'renown' &&
        ability.printedReminder === true &&
        line === `Renown ${String(ability.count)}`) ||
      (ability.kind === 'annihilator' &&
        ability.printedReminder === true &&
        line === `Annihilator ${String(ability.count)}`) ||
      (ability.kind === 'dredge' &&
        ability.printedReminder === true &&
        line === `Dredge ${String(ability.count)}`) ||
      (ability.kind === 'tribute' &&
        ability.printedReminder === true &&
        line === `Tribute ${String(ability.count)}`) ||
      (ability.kind === 'evolve' && ability.printedReminder === true && line === 'Evolve') ||
      (ability.kind === 'haunt' && ability.printedReminder === true && line === 'Haunt') ||
      (ability.kind === 'afflict' &&
        ability.printedReminder === true &&
        line === `Afflict ${String(ability.count)}`) ||
      (ability.kind === 'crew' &&
        ability.printedReminder === true &&
        line === `Crew ${String(ability.power)}`) ||
      (ability.kind === 'wither' && ability.printedReminder === true && line === 'Wither') ||
      (ability.kind === 'echo' &&
        ability.printedReminder === true &&
        line === `Echo ${formatManaCost(ability.cost)}`) ||
      (ability.kind === 'vanishing' &&
        ability.printedReminder === true &&
        line === `Vanishing ${String(ability.count)}`) ||
      (ability.kind === 'ninjutsu' &&
        ability.printedReminder === true &&
        line === `Ninjutsu ${formatManaCost(ability.cost)}`) ||
      (ability.kind === 'morph' &&
        ability.megamorph === true &&
        ability.printedReminder === true &&
        line === `Megamorph ${formatManaCost(ability.cost)}`) ||
      (ability.kind === 'morph' &&
        ability.disguise === true &&
        ability.printedReminder === true &&
        line === `Disguise ${formatManaCost(ability.cost)}`) ||
      (ability.kind === 'ascend' && ability.printedReminder === true && line === 'Ascend') ||
      (ability.kind === 'bushido' &&
        ability.printedReminder === true &&
        line === `Bushido ${String(ability.count)}`) ||
      (ability.kind === 'toxic' &&
        ability.printedReminder === true &&
        ability.printedReminderExtended !== true &&
        line === `Toxic ${String(ability.count)}`) ||
      (ability.kind === 'soulshift' &&
        ability.printedReminder === true &&
        line === `Soulshift ${String(ability.count)}`) ||
      (ability.kind === 'flanking' && ability.printedReminder === true && line === 'Flanking') ||
      (ability.kind === 'shadow' && ability.printedReminder === true && line === 'Shadow') ||
      (ability.kind === 'horsemanship' && ability.printedReminder === true && line === 'Horsemanship') ||
      (ability.kind === 'skulk' && ability.printedReminder === true && line === 'Skulk') ||
      (ability.kind === 'mentor' && ability.printedReminder === true && line === 'Mentor') ||
      (ability.kind === 'training' && ability.printedReminder === true && line === 'Training') ||
      (ability.kind === 'splitSecond' && ability.printedReminder === true && line === 'Split second') ||
      (ability.kind === 'forMirrodin' && ability.printedReminder === true && line === 'For Mirrodin!') ||
      (ability.kind === 'jobSelect' && ability.printedReminder === true && line === 'Job select') ||
      (ability.kind === 'daybound' && ability.printedReminder === true && line === 'Daybound') ||
      (ability.kind === 'nightbound' && ability.printedReminder === true && line === 'Nightbound') ||
      (ability.kind === 'afterlife' &&
        ability.printedReminder === true &&
        line === `Afterlife ${String(ability.count)}`) ||
      (ability.kind === 'myriad' && ability.printedReminder === true && line === 'Myriad') ||
      (ability.kind === 'mobilize' &&
        ability.printedReminder === true &&
        line === `Mobilize ${String(ability.count)}`) ||
      (ability.kind === 'offspring' &&
        ability.printedReminder === true &&
        line === `Offspring ${formatManaCost(ability.cost)}`) ||
      (ability.kind === 'squad' &&
        ability.printedReminder === true &&
        line === `Squad ${formatManaCost(ability.cost)}`) ||
      (ability.kind === 'partner' &&
        ability.printedReminder === true &&
        ability.printedPartnerShortName === undefined &&
        ability.printedReminderThey !== true &&
        line === formatPartnerLine(ability)) ||
      (ability.kind === 'cumulativeUpkeep' &&
        ability.printedReminder === true &&
        ability.printedReminderExplicitCost !== true &&
        line === formatCumulativeUpkeepLine(ability)) ||
      (ability.kind === 'devour' &&
        ability.printedReminder === true &&
        ability.printedReminderSelfCreature !== true &&
        line === formatDevourLine(ability)) ||
      (ability.kind === 'exploit' && ability.printedReminder === true && line === 'Exploit') ||
      (ability.kind === 'foretell' &&
        ability.printedReminder === true &&
        line === formatForetellLine(ability)) ||
      (ability.kind === 'startYourEngines' &&
        ability.printedReminder === true &&
        line === 'Start your engines!') ||
      (ability.kind === 'decayed' && ability.printedReminder === true && line === 'Decayed') ||
      (ability.kind === 'madness' &&
        ability.printedReminder === true &&
        line === formatMadnessLine(ability)) ||
      (ability.kind === 'disturb' &&
        ability.printedReminder === true &&
        line === formatDisturbLine(ability)) ||
      (ability.kind === 'saddle' &&
        ability.printedReminder === true &&
        line === `Saddle ${String(ability.power)}`) ||
      (ability.kind === 'dash' &&
        ability.printedReminder === true &&
        line === `Dash ${formatManaCost(ability.cost)}`),
  );
  const partnerSpecial = card.keywordAbilities?.find(
    (ability) =>
      ability.kind === 'partner' &&
      ability.printedReminder === true &&
      (ability.printedPartnerShortName !== undefined || ability.printedReminderThey === true) &&
      line === formatPartnerLine(ability),
  );
  if (partnerSpecial !== undefined && partnerSpecial.kind === 'partner') {
    if (partnerSpecial.partnerWith !== undefined && partnerSpecial.printedPartnerShortName !== undefined) {
      return plainRow(
        `${line} (When this creature enters, target player may put ${partnerSpecial.printedPartnerShortName} into their hand from their library, then shuffle.)`,
      );
    }
    if (partnerSpecial.printedReminderThey === true) {
      return plainRow(`${line} (You can have two commanders if they both have partner.)`);
    }
  }
  const cumUpkeepExplicit = card.keywordAbilities?.find(
    (ability) =>
      ability.kind === 'cumulativeUpkeep' &&
      ability.printedReminder === true &&
      ability.printedReminderExplicitCost === true &&
      ability.cost !== undefined &&
      line === formatCumulativeUpkeepLine(ability),
  );
  if (
    cumUpkeepExplicit !== undefined &&
    cumUpkeepExplicit.kind === 'cumulativeUpkeep' &&
    cumUpkeepExplicit.cost !== undefined
  ) {
    return plainRow(
      `${line} (At the beginning of your upkeep, put an age counter on this permanent, then sacrifice it unless you pay ${formatManaCost(cumUpkeepExplicit.cost)} for each age counter on it.)`,
    );
  }
  const devourSelfCreature = card.keywordAbilities?.find(
    (ability) =>
      ability.kind === 'devour' &&
      ability.printedReminder === true &&
      ability.printedReminderSelfCreature === true &&
      line === formatDevourLine(ability),
  );
  if (devourSelfCreature !== undefined && devourSelfCreature.kind === 'devour') {
    const rem = abilityLineReminder(line, card.kind);
    if (rem !== null) {
      return plainRow(`${line} ${rem.gloss.replace('It enters with', 'This creature enters with')}`);
    }
  }
  const toxicExtended = card.keywordAbilities?.find(
    (ability) =>
      ability.kind === 'toxic' &&
      ability.printedReminder === true &&
      ability.printedReminderExtended === true &&
      line === `Toxic ${String(ability.count)}`,
  );
  if (toxicExtended !== undefined && toxicExtended.kind === 'toxic') {
    const counters =
      toxicExtended.count === 1 ? 'a poison counter' : `${numberWord(toxicExtended.count)} poison counters`;
    return plainRow(
      `${line} (Players dealt combat damage by this creature also get ${counters}. A player with ten or more poison counters loses the game.)`,
    );
  }
  const wardWithReminder = card.keywordAbilities?.find((ability) => {
    if (ability.kind !== 'ward' || ability.printedReminder !== true) return false;
    const wardLine = formatWardLine(ability);
    return line === wardLine || line.endsWith(`, ${lowercaseOpening(wardLine)}`);
  });
  if (wardWithReminder !== undefined && wardWithReminder.kind === 'ward') {
    const wardLine = formatWardLine(wardWithReminder);
    const reminded = abilityLineReminder(
      wardLine,
      wardWithReminder.printedReminderNoun === 'permanent' ? 'battle' : card.kind,
    );
    if (reminded !== null) return plainRow(`${line} ${reminded.gloss}`);
  }
  if (flagged === true) {
    const reminded = abilityLineReminder(line, card.kind, card.noManaCost === true);
    if (reminded !== null) return plainRow(`${line} ${reminded.gloss}`);
  }
  const protectedColors = /^Protection from (.+)$/u.exec(line)?.[1]?.split(' and from ');
  if (
    card.printedProtectionColorReminder === true &&
    protectedColors?.every((quality) => COLORS.some((color) => COLOR_WORDS[color] === quality)) === true
  ) {
    return plainRow(
      `${line} (This creature can't be blocked, targeted, dealt damage, or enchanted by anything ${joinWithOr(protectedColors)}.)`,
    );
  }
  const reminder = card.printedKeywordReminders
    ?.map((style) => [style, PRINTED_KEYWORD_REMINDERS[style]] as const)
    .find(
      ([style, [label]]) =>
        label === line || (style === 'intimidateShared' && line.toLowerCase().includes('intimidate')),
    )?.[1];
  return plainRow(reminder === undefined ? line : `${line} (${reminder[1]})`);
}

function protectionQualityPhrase(quality: ProtectionQuality): string {
  switch (quality.kind) {
    case 'color':
      return COLOR_WORDS[quality.color];
    case 'subtype':
      return pluralize(quality.subtype, 2);
    case 'cardType':
      return englishPlural(quality.cardType);
    case 'chosenCreatureType':
      return 'creatures of the chosen type';
    case 'coloredSpells':
      return 'spells that are one or more colors';
    case 'multicolored':
      return 'multicolored';
    case 'monocolored':
      return 'monocolored';
    case 'colorless':
      return 'colorless';
    case 'everything':
      return 'everything';
    default:
      return assertNever(quality, 'protectionQualityPhrase');
  }
}

/** Renders one CR 702.21a Ward keyword ability line without reminder text. */
export function formatWardLine(ability: Extract<KeywordAbility, { readonly kind: 'ward' }>): string {
  if (
    ability.mana !== undefined &&
    ability.payLife === undefined &&
    ability.discardCards === undefined &&
    ability.sacrificePermanent === undefined
  ) {
    return `Ward ${formatManaCost(ability.mana)}`;
  }
  const parts: string[] = [];
  if (ability.mana !== undefined) parts.push(formatManaCost(ability.mana));
  if (ability.payLife !== undefined) parts.push(`Pay ${String(ability.payLife)} life`);
  if (ability.discardCards !== undefined) {
    parts.push(
      ability.discardCards === 1 ? 'Discard a card' : `Discard ${numberWord(ability.discardCards)} cards`,
    );
  }
  if (ability.sacrificePermanent !== undefined) {
    const { kind, count } = ability.sacrificePermanent;
    const noun =
      kind === 'food'
        ? count === 1
          ? 'a Food'
          : `${numberWord(count)} Foods`
        : kind === 'nonlandPermanent'
          ? count === 1
            ? 'a nonland permanent'
            : `${numberWord(count)} nonland permanents`
          : kind === 'creature'
            ? count === 1
              ? 'a creature'
              : `${numberWord(count)} creatures`
            : count === 1
              ? 'a permanent'
              : `${numberWord(count)} permanents`;
    parts.push(`Sacrifice ${noun}`);
  }
  return `Ward\u2014${parts.join(', ')}.`;
}

/** Renders one CR 702.124 Partner keyword ability line without reminder text. */
export function formatPartnerLine(ability: Extract<KeywordAbility, { readonly kind: 'partner' }>): string {
  if (ability.partnerWith !== undefined) return `Partner with ${ability.partnerWith}`;
  if (ability.variant !== undefined) return `Partner\u2014${ability.variant}`;
  return 'Partner';
}

/** Renders one CR 702.24a Cumulative upkeep keyword ability line without reminder text. */
export function formatCumulativeUpkeepLine(
  ability: Extract<KeywordAbility, { readonly kind: 'cumulativeUpkeep' }>,
): string {
  if (ability.cost !== undefined) return `Cumulative upkeep ${formatManaCost(ability.cost)}`;
  if (ability.eitherMana !== undefined) {
    return `Cumulative upkeep ${formatManaCost(ability.eitherMana[0])} or ${formatManaCost(ability.eitherMana[1])}`;
  }
  if (ability.payLife !== undefined) return `Cumulative upkeep\u2014Pay ${String(ability.payLife)} life.`;
  if (ability.sacrificeCreature === true) return 'Cumulative upkeep\u2014Sacrifice a creature.';
  if (ability.putMinusCounterOnSelf === true) {
    return 'Cumulative upkeep\u2014Put a -1/-1 counter on this creature.';
  }
  if (ability.addMana !== undefined) return `Cumulative upkeep\u2014Add ${formatManaCost(ability.addMana)}.`;
  if (ability.drawCard === true) return 'Cumulative upkeep\u2014Draw a card.';
  if (ability.opponentGainsLife !== undefined) {
    return `Cumulative upkeep\u2014An opponent gains ${String(ability.opponentGainsLife)} life.`;
  }
  if (ability.putPlusCounterOnOpponentCreature === true) {
    return 'Cumulative upkeep\u2014Put a +1/+1 counter on a creature an opponent controls.';
  }
  return 'Cumulative upkeep {1}';
}

/** Renders one CR 702.82a Devour keyword ability line without reminder text. */
export function formatDevourLine(ability: Extract<KeywordAbility, { readonly kind: 'devour' }>): string {
  if (ability.count === 'X') return 'Devour X, where X is the number of creatures devoured this way';
  return ability.quality !== undefined
    ? `Devour ${ability.quality} ${String(ability.count)}`
    : `Devour ${String(ability.count)}`;
}

/** Renders one CR 702.143a Foretell keyword ability line without reminder text. */
export function formatForetellLine(ability: Extract<KeywordAbility, { readonly kind: 'foretell' }>): string {
  return ability.explicitZeroCost === true ? 'Foretell {0}' : `Foretell ${formatManaCost(ability.cost)}`;
}

/** Renders one CR 702.35a Madness keyword ability line without reminder text. */
export function formatMadnessLine(ability: Extract<KeywordAbility, { readonly kind: 'madness' }>): string {
  return ability.explicitZeroCost === true ? 'Madness {0}' : `Madness ${formatManaCost(ability.cost)}`;
}

/** Renders one CR 702.146a Disturb keyword ability line without reminder text. */
export function formatDisturbLine(ability: Extract<KeywordAbility, { readonly kind: 'disturb' }>): string {
  return `Disturb ${formatManaCost(ability.cost)}`;
}

/** One rules line per intrinsic keyword family, with Protection qualities grouped. */
function keywordAbilityLines(abilities: readonly KeywordAbility[]): readonly string[] {
  const lines: string[] = [];
  const protection: ProtectionQuality[] = [];
  for (const ability of abilities) {
    switch (ability.kind) {
      case 'defender':
        lines.push('Defender');
        break;
      case 'landwalk':
        lines.push(`${ability.landType}walk`);
        break;
      case 'hexproof':
        lines.push('Hexproof');
        break;
      case 'indestructible':
        lines.push('Indestructible');
        break;
      case 'protection':
        protection.push(ability.quality);
        break;
      case 'doubleStrike':
        lines.push('Double strike');
        break;
      case 'shroud':
        lines.push('Shroud');
        break;
      case 'flash':
        lines.push('Flash');
        break;
      case 'intimidate':
        lines.push('Intimidate');
        break;
      case 'fear':
        lines.push('Fear');
        break;
      case 'unleash':
        lines.push('Unleash');
        break;
      case 'infect':
        lines.push('Infect');
        break;
      case 'changeling':
        lines.push('Changeling');
        break;
      case 'cascade': {
        const earlier = lines.findIndex((line) => line === 'Cascade' || line.startsWith('Cascade, '));
        if (earlier === -1) lines.push('Cascade');
        else lines[earlier] = `${lines[earlier]!}, cascade`;
        break;
      }
      case 'artifactAffinity':
        lines.push('Affinity for artifacts');
        break;
      case 'livingWeapon':
        lines.push('Living weapon');
        break;
      case 'persist':
        lines.push('Persist');
        break;
      case 'undying':
        lines.push('Undying');
        break;
      case 'suspend':
        lines.push(`Suspend ${String(ability.time)}\u2014${formatManaCost(ability.cost)}`);
        break;
      case 'evoke':
        lines.push(
          ability.exileColor === undefined
            ? `Evoke ${formatManaCost(ability.cost)}`
            : `Evoke\u2014Exile a ${COLOR_WORDS[ability.exileColor]} card from your hand.`,
        );
        break;
      case 'renown':
        lines.push(`Renown ${String(ability.count)}`);
        break;
      case 'evolve':
        lines.push('Evolve');
        break;
      case 'annihilator':
        lines.push(`Annihilator ${String(ability.count)}`);
        break;
      case 'dredge':
        lines.push(`Dredge ${String(ability.count)}`);
        break;
      case 'tribute':
        lines.push(`Tribute ${String(ability.count)}`);
        break;
      case 'haunt':
        lines.push('Haunt');
        break;
      case 'afflict':
        lines.push(`Afflict ${String(ability.count)}`);
        break;
      case 'crew':
        lines.push(`Crew ${String(ability.power)}`);
        break;
      case 'morph':
        if (ability.megamorph === true) {
          lines.push(`Megamorph ${formatManaCost(ability.cost)}`);
        } else if (ability.disguise === true) {
          lines.push(`Disguise ${formatManaCost(ability.cost)}`);
          if (ability.asTurnedFaceUpCounters !== undefined) {
            lines.push(
              `As this creature is turned face up, put ${counterPhrase(ability.asTurnedFaceUpCounters.counter, ability.asTurnedFaceUpCounters.count)} on it.`,
            );
          }
        } else {
          if (ability.revealColor !== undefined) {
            lines.push(`Morph—Reveal a ${COLOR_WORDS[ability.revealColor]} card in your hand.`);
          } else if (ability.discardSubtype !== undefined) {
            lines.push(`Morph—Discard ${withArticle(ability.discardSubtype)} card.`);
          } else if (ability.discardCards !== undefined) {
            lines.push(
              ability.discardCards === 1
                ? 'Morph—Discard a card.'
                : `Morph—Discard ${numberWord(ability.discardCards)} cards.`,
            );
          } else if (ability.sacrificeSubtype !== undefined) {
            const { subtype, count } = ability.sacrificeSubtype;
            lines.push(
              count === 1
                ? `Morph—Sacrifice ${withArticle(subtype)}.`
                : `Morph—Sacrifice ${numberWord(count)} ${englishPlural(subtype)}.`,
            );
          } else if (ability.returnSubtypeToHand !== undefined) {
            const { subtype, count } = ability.returnSubtypeToHand;
            lines.push(
              count === 1
                ? `Morph—Return ${withArticle(subtype)} you control to its owner's hand.`
                : `Morph—Return ${numberWord(count)} ${englishPlural(subtype)} you control to their owner's hand.`,
            );
          } else {
            lines.push(`Morph ${formatManaCost(ability.cost)}`);
          }
          if (ability.asTurnedFaceUpCounters !== undefined) {
            lines.push(
              `As this creature is turned face up, put ${counterPhrase(ability.asTurnedFaceUpCounters.counter, ability.asTurnedFaceUpCounters.count)} on it.`,
            );
          }
        }
        break;
      case 'graft':
        lines.push(`Graft ${String(ability.count)}`);
        break;
      case 'hexproofFrom': {
        const colorName = ability.color === 'eachColor' ? 'each color' : COLOR_WORDS[ability.color];
        lines.push(
          ability.printedReminder === true && ability.color !== 'eachColor'
            ? `Hexproof from ${colorName} (This creature can't be the target of ${colorName} spells or abilities your opponents control.)`
            : `Hexproof from ${colorName}`,
        );
        break;
      }
      case 'wither':
        lines.push('Wither');
        break;
      case 'echo':
        lines.push(`Echo ${formatManaCost(ability.cost)}`);
        break;
      case 'vanishing':
        lines.push(`Vanishing ${String(ability.count)}`);
        break;
      case 'ninjutsu':
        if (ability.printedAsActivatedAbility === true) {
          lines.push(
            `${formatManaCost(ability.cost)}, Return an unblocked attacking ${ability.subtype ?? 'creature'} you control to its owner's hand: Put this card from your hand onto the battlefield tapped and attacking.`,
          );
        } else {
          lines.push(`Ninjutsu ${formatManaCost(ability.cost)}`);
        }
        break;
      case 'ward':
        lines.push(formatWardLine(ability));
        break;
      case 'champion': {
        const label = `Champion ${withArticle(ability.filter)}`;
        if (ability.printedReminder === true) {
          const self = ability.printedCreatureSelf === true ? 'this creature' : 'this';
          lines.push(
            `${label} (When ${self} enters, sacrifice it unless you exile another ${ability.filter} you control. When ${self} leaves the battlefield, that card returns to the battlefield.)`,
          );
        } else {
          lines.push(label);
        }
        break;
      }
      case 'hideaway': {
        const label = `Hideaway ${String(ability.count)}`;
        if (ability.printedReminder === true) {
          lines.push(
            `${label} (When this land enters, look at the top ${numberWord(ability.count)} cards of your library, exile one face down, then put the rest on the bottom in a random order.)`,
          );
        } else {
          lines.push(label);
        }
        break;
      }
      case 'bushido':
        lines.push(`Bushido ${String(ability.count)}`);
        break;
      case 'toxic':
        lines.push(`Toxic ${String(ability.count)}`);
        break;
      case 'soulshift':
        lines.push(`Soulshift ${String(ability.count)}`);
        break;
      case 'flanking':
        lines.push('Flanking');
        break;
      case 'shadow':
        lines.push('Shadow');
        break;
      case 'horsemanship':
        lines.push('Horsemanship');
        break;
      case 'skulk':
        lines.push('Skulk');
        break;
      case 'mentor':
        lines.push('Mentor');
        break;
      case 'training':
        lines.push('Training');
        break;
      case 'splitSecond':
        lines.push('Split second');
        break;
      case 'forMirrodin':
        lines.push('For Mirrodin!');
        break;
      case 'jobSelect':
        lines.push('Job select');
        break;
      case 'daybound':
        lines.push('Daybound');
        break;
      case 'nightbound':
        lines.push('Nightbound');
        break;
      case 'ascend':
        lines.push('Ascend');
        break;
      case 'afterlife':
        lines.push(`Afterlife ${String(ability.count)}`);
        break;
      case 'myriad':
        lines.push('Myriad');
        break;
      case 'mobilize':
        lines.push(`Mobilize ${String(ability.count)}`);
        break;
      case 'offspring':
        lines.push(`Offspring ${formatManaCost(ability.cost)}`);
        break;
      case 'squad':
        lines.push(`Squad ${formatManaCost(ability.cost)}`);
        break;
      case 'partner':
        lines.push(formatPartnerLine(ability));
        break;
      case 'cumulativeUpkeep':
        lines.push(formatCumulativeUpkeepLine(ability));
        break;
      case 'devour':
        lines.push(formatDevourLine(ability));
        break;
      case 'exploit':
        lines.push('Exploit');
        break;
      case 'foretell':
        lines.push(formatForetellLine(ability));
        break;
      case 'startYourEngines':
        lines.push('Start your engines!');
        break;
      case 'decayed':
        lines.push('Decayed');
        break;
      case 'madness':
        lines.push(formatMadnessLine(ability));
        break;
      case 'disturb':
        lines.push(formatDisturbLine(ability));
        break;
      case 'saddle':
        lines.push(`Saddle ${String(ability.power)}`);
        break;
      case 'dash':
        lines.push(`Dash ${formatManaCost(ability.cost)}`);
        break;
      case 'mutate':
        lines.push(
          `Mutate ${formatManaCost(ability.cost)}${
            ability.printedReminder === true
              ? ' (If you cast this spell for its mutate cost, put it over or under target non-Human creature you own. They mutate into the creature on top plus all abilities from under it.)'
              : ''
          }`,
        );
        break;
      default:
        assertNever(ability, 'keywordAbilityLines');
    }
  }
  if (protection.length > 0) {
    lines.push(`Protection from ${protection.map(protectionQualityPhrase).join(' and from ')}`);
  }
  return lines;
}

const ARTIFACT_ANIMATION_SENTENCE =
  "Put three +1/+1 counters on target artifact you control. If it's not a creature, it becomes a 0/0 Robot artifact creature.";

function joinedClause(previous: string, printed: string): string {
  const subject = /^(.+?) deals /u.exec(previous)?.[1];
  return subject !== undefined && printed.startsWith(`${subject} deals `)
    ? printed.slice(`${subject} deals `.length)
    : lowercaseOpening(printed);
}

function lowercaseOpening(value: string): string {
  return `${value.charAt(0).toLowerCase()}${value.slice(1)}`;
}

/** One source-authored line group, without changing the rules vocabulary it lays out. */
export function keywordLineGroupText(
  group: Readonly<NonNullable<Card['keywordLineGroups']>[number]>,
): string {
  const parts = group.map((item) => {
    if (typeof item === 'string') return KEYWORD_PRINT_NAMES[item];
    const [line] = keywordAbilityLines([item]);
    if (line === undefined) throw new Error(`keyword line group cannot render ${JSON.stringify(item)}`);
    return lowercaseOpening(line);
  });
  return capitalize(parts.join(', '));
}

/** Whole printed card as text: the human-readable rendering used in reports. */
export function renderCard(card: Card): string {
  const costLine = isCastable(card) ? `${card.name} ${formatManaCost(card.manaCost)}` : card.name;
  const lines = [costLine, renderTypeLine(card)];
  const text = renderOracleText(card);
  if (text.length > 0) lines.push(text);
  if (card.kind === 'creature') {
    lines.push(printedPowerToughness(card));
  }
  return lines.join('\n');
}

/**
 * A token's own printed rules text, as one line.
 *
 * Ordinary token text comes from the same card renderer as any other
 * permanent. A token CDA uses Magic's self-reference “This creature” rather
 * than the token name that an ordinary card prints; its creator separately
 * quotes “This token” through `tokenHavingClause`. `renderOracleText`
 * separates a keyword line from an ability line with a newline, which a quoted
 * clause inside another card's sentence cannot carry, so the lines are joined
 * with a space here.
 */
export function renderTokenOracleText(token: TokenSpec): string {
  if (token.characteristicPowerToughness !== undefined) {
    const abilitySubject = token.quoteAbilities === true ? 'this token' : tokenReferenceName(token);
    return [
      ...(token.keywords.length > 0 ? [keywordRowText(token.keywords)] : []),
      characteristicPowerToughnessSentence(token.characteristicPowerToughness, "This creature's"),
      ...tokenAbilities(token).map((ability) => renderAbility(ability, abilitySubject)),
    ].join(' ');
  }
  if (token.quoteAbilities === true || isPredefinedArtifactToken(token)) {
    const lines = [
      ...(token.keywords.length > 0 ? [keywordRowText(token.keywords)] : []),
      ...tokenAbilities(token).map((ability) => renderAbility(ability, 'this token')),
    ];
    return lines.join(' ');
  }
  return renderOracleText(tokenCard(token)).split('\n').join(' ');
}

/** Returns a copy of the card with `oracleText` set to the rendered text. */
export function withRenderedOracleText<T extends Card>(card: T): T {
  return { ...card, oracleText: renderOracleText(card) };
}
