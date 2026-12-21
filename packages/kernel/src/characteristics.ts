/**
 * Derived characteristics and the application of one continuous effect to them.
 *
 * ## Attribution
 *
 * The rule that a modified characteristic is *never* written back onto the
 * object — every read recomputes from the printed card upward — is a *design*
 * ported from Argentum (MIT, <https://github.com/wingedsheep/argentum-engine>),
 * `docs/continuous-effect-dependency-system.md`, cross-checked against XMage
 * (MIT, <https://github.com/magefree/mage>),
 * `Mage/src/main/java/mage/abilities/effects/ContinuousEffects.java`. No code
 * was copied from either.
 *
 * This module is deliberately the *bottom* of the layer stack: it knows how to
 * apply a single effect to a single permanent and nothing about ordering. That
 * is what lets `dependency.ts` (CR 613.8) and `layers.ts` (the layer walk) both
 * use it without importing each other.
 */
import type {
  Ability,
  BasicLandType,
  Card,
  CardKind,
  CharacteristicPowerToughness,
  Color,
  Condition,
  FilteredCount,
  Keyword,
  KeywordAbility,
  TargetingRestriction,
  Supertype,
} from '@mtg/dsl';
import {
  assertNever,
  BASIC_LAND_TYPES,
  canonicalJson,
  cardManaValue,
  CREATURE_TYPES,
  HYBRID_MANA_COLORS,
  hybridPips,
  isAuraCard,
  isCastable,
  isCyclingFamilyAbility,
  isSoulbondAbility,
  phyrexianPips,
  printedCardTypes,
  twobridPips,
} from '@mtg/dsl';
import { pairedPartner } from './pair-link';
import { devotionFromMap } from './devotion';
import { lifeGainedThisTurn } from './life-history';
import { isRingBearer, ringBearerOf, ringTemptsCountOf } from './ring';
import type {
  AbilityChangeEffect,
  ColorChangeEffect,
  ContinuousEffect,
  CopyEffect,
  ObjectFilter,
  PtCount,
  PtAttachmentScaledModEffect,
  PtColorScaledModEffect,
  PtControllerGraveyardScaledModEffect,
  PtControllerHandScaledModEffect,
  PtDefiningEffect,
  PtModEffect,
  PtScaledModEffect,
  PtSetEffect,
  PtSharedCreatureTypeScaledModEffect,
  TextChangeEffect,
  TypeChangeEffect,
} from './continuous';
import { counterCount, hasAnyCounter, hasPlusOneCounter, targetObjectFilter } from './continuous';
import { opponentOf } from './ids';
import type { ObjectId, PlayerId } from './ids';
import { copiableCardOf } from './state';
import type { GameObject, GameState } from './state';
import { graveyardMembers } from './zone-members';
import { lookupObject } from './object-table';

export interface Characteristics {
  readonly name: string;
  readonly power: number;
  readonly toughness: number;
  readonly keywords: readonly Keyword[];
  readonly keywordAbilities: readonly KeywordAbility[];
  /** CR 101.2: keywords/keywordAbilities stripped regardless of timestamp ("can't have or gain"). */
  readonly prohibitedKeywords?: readonly Keyword[];
  readonly prohibitedKeywordAbilities?: readonly KeywordAbility['kind'][];
  /** All printed non-keyword abilities after copy and layer-6 removal. */
  readonly abilities: readonly Ability[];
  /** A layer-6 rule that prohibits activating every ability of this permanent. */
  readonly activatedAbilitiesProhibited: boolean;
  readonly nonManaActivatedAbilitiesProhibited: boolean;
  /** Non-keyword static rules that constrain the source of a target choice. */
  readonly targetingRestrictions: readonly TargetingRestriction[];
  readonly colors: readonly Color[];
  readonly cardTypes: readonly CardKind[];
  readonly subtypes: readonly string[];
  readonly supertypes: readonly Supertype[];
  /** Layer 2's output. `GameObject.controller` is the last value written down. */
  readonly controller: PlayerId;
  /** A copiable intrinsic CDA, evaluated in layer 7a rather than stored as stats. */
  readonly powerToughnessDefinition: CharacteristicPowerToughness | null;
  /** Copiable printed starting loyalty; absent from nonplaneswalkers. */
  readonly startingLoyalty: number | null;
  /** Copiable printed defense; absent from non-Battles. */
  readonly startingDefense: number | null;
  /** CR 702.89a: live layer-6 umbra armor ability on an Aura. */
  readonly umbraArmor: boolean;
  /** CR 702.16: live layer-6 protection from non-<Subtype> creatures (e.g. Spare from Evil). */
  readonly protectionFromNonSubtypeCreatures?: readonly string[];
  /** CR 305.7: a basic-land-type override replaced printed land abilities/mana. */
  readonly printedLandManaSuppressed: boolean;
}

export type CharacteristicMap = ReadonlyMap<ObjectId, Characteristics>;

/**
 * What one effect sees when it applies: the state (layer 1 needs the copy
 * source's printed card) and the characteristics computed so far (every filter
 * and every count is evaluated against these, not against printed values).
 */
export interface LayerContext {
  readonly state: GameState;
  readonly battlefield: readonly ObjectId[];
  readonly map: CharacteristicMap;
  readonly copiableCards?: ReadonlyMap<ObjectId, Card>;
}

function withAllCreatureTypes(subtypes: readonly string[]): readonly string[] {
  return subtypes.every((subtype) => CREATURE_TYPES.includes(subtype))
    ? CREATURE_TYPES
    : union(subtypes, CREATURE_TYPES);
}

/** Changeling is a type-layer CDA (CR 702.73a); it works outside play too. */
export function applyChangelingSubtypes(
  subtypes: readonly string[],
  abilities: readonly KeywordAbility[] | undefined,
): readonly string[] {
  if (!abilities?.some(({ kind }) => kind === 'changeling')) return subtypes;
  return withAllCreatureTypes(subtypes);
}

export function printedCardSubtypes(card: Card, includeChangeling = true): readonly string[] {
  const subtypes =
    card.kind === 'land' && card.basicLandType !== undefined
      ? [...card.subtypes, card.basicLandType]
      : card.subtypes;
  return includeChangeling ? applyChangelingSubtypes(subtypes, card.keywordAbilities) : subtypes;
}

/** Printed values for a card in any zone, assigned to its current controller. */
export function printedCardCharacteristics(
  card: Card,
  controller: PlayerId,
  includeChangeling = true,
): Characteristics {
  const isCreature = card.kind === 'creature';
  return {
    name: card.name,
    power: isCreature ? card.power : 0,
    toughness: isCreature ? card.toughness : 0,
    keywords: card.keywords,
    keywordAbilities: card.keywordAbilities ?? [],
    abilities:
      card.kind === 'creature' && card.levelUp !== undefined
        ? [
            ...card.abilities,
            {
              kind: 'activated',
              cost: { mana: card.levelUp.mana, tapSelf: false, sacrificeSelf: false },
              activateOnlyAsSorcery: true,
              effects: [
                { kind: 'putCounters', counter: 'level', count: 1, target: { kind: 'selfPermanent' } },
              ],
            },
          ]
        : card.abilities,
    activatedAbilitiesProhibited: false,
    nonManaActivatedAbilitiesProhibited: false,
    targetingRestrictions: card.targetingRestrictions ?? [],
    // CR 702.114a: Devoid is a characteristic-defining ability that makes the
    // object colorless in all zones (CR 604.3) while keeping its colored mana
    // cost. Layer-5 color-changing effects still apply on top (CR 613.3).
    colors: card.kind !== 'land' && card.devoid === true ? [] : card.colors,
    // Both types for an artifact creature, and the second one is a bug fix
    // rather than a widening (`mtg-6y4g`). `CreatureCardSchema` has carried an
    // `artifact` flag since artifact creatures started filling a generated
    // set's colorless slot, and `isArtifact` has always read it — but this
    // function reported `[card.kind]`, so a Manic Vandal could not name a
    // Juggernaut and every artifact filter in the layer system agreed with it.
    // CR 205.1a: a card's types are what its type line says, and "Artifact
    // Creature" says two.
    cardTypes: printedCardTypes(card),
    subtypes: printedCardSubtypes(card, includeChangeling),
    supertypes: card.supertypes,
    controller,
    powerToughnessDefinition:
      isCreature && card.characteristicPowerToughness !== undefined
        ? card.characteristicPowerToughness
        : null,
    startingLoyalty: card.kind === 'planeswalker' ? card.startingLoyalty : null,
    startingDefense: card.kind === 'battle' ? card.defense : null,
    umbraArmor: isAuraCard(card) && card.aura.umbraArmor === true,
    printedLandManaSuppressed: false,
  };
}

export function printedCharacteristics(object: GameObject, includeChangeling = true): Characteristics {
  const card = copiableCardOf(object);
  let printed = bestowCharacteristics(
    object,
    printedCardCharacteristics(card, object.controller, includeChangeling),
  );
  if (object.zone === 'battlefield' && object.mutatedCards !== undefined && object.mutatedCards.length > 0) {
    let keywords = printed.keywords;
    let keywordAbilities = printed.keywordAbilities;
    let abilities = printed.abilities;
    for (const under of object.mutatedCards) {
      const underPrinted = printedCardCharacteristics(under, object.controller, includeChangeling);
      keywords = union(keywords, underPrinted.keywords);
      keywordAbilities = [...keywordAbilities, ...underPrinted.keywordAbilities];
      abilities = [...abilities, ...underPrinted.abilities];
    }
    printed = { ...printed, keywords, keywordAbilities, abilities };
  }
  const creature = card.kind === 'planeswalker' ? card.offBattlefieldCreature : undefined;
  if (object.zone === 'battlefield' || creature === undefined) return printed;
  return {
    ...printed,
    power: creature.power,
    toughness: creature.toughness,
    cardTypes: union(printed.cardTypes, ['creature']),
    subtypes: union(printed.subtypes, creature.subtypes),
  };
}

/** CR 702.103b: Bestow's type change does not change what a copy receives. */
export function bestowCharacteristics(object: GameObject, current: Characteristics): Characteristics {
  if (object.bestowed !== true) return current;
  return {
    ...current,
    cardTypes: union(
      current.cardTypes.filter((type) => type !== 'creature'),
      ['enchantment'],
    ),
    subtypes: ['Aura'],
  };
}

export function isCreatureCharacteristics(current: Characteristics): boolean {
  return current.cardTypes.includes('creature');
}

function anyOf<T>(allowed: readonly T[] | null, present: readonly T[]): boolean {
  return allowed === null || allowed.some((value) => present.includes(value));
}

/**
 * The conjunctive read: every listed value must be present.
 *
 * `keywords` has always been checked this way inline; `allCardTypes` asks the
 * identical question of a second dimension, so the two share one helper rather
 * than one of them growing a second spelling of `every`.
 */
function allOf<T>(required: readonly T[] | null, present: readonly T[]): boolean {
  return required === null || required.every((value) => present.includes(value));
}

/** The mirror of `anyOf`: no listed value may be present. */
function noneOf<T>(refused: readonly T[] | null, present: readonly T[]): boolean {
  return refused === null || !refused.some((value) => present.includes(value));
}

/** Does an object with these derived characteristics and live token status match right now? */
export function matchesFilter(
  filter: ObjectFilter,
  oid: ObjectId,
  current: Characteristics,
  token: boolean,
): boolean {
  if (filter.includeOid === oid) return true;
  if (filter.oids !== null && !filter.oids.includes(oid)) return false;
  if (filter.excludeOids !== null && filter.excludeOids.includes(oid)) return false;
  if (!anyOf(filter.cardTypes, current.cardTypes)) return false;
  if (!allOf(filter.allCardTypes, current.cardTypes)) return false;
  if (!noneOf(filter.excludeCardTypes, current.cardTypes)) return false;
  if (!anyOf(filter.subtypes, current.subtypes)) return false;
  if (!noneOf(filter.excludeSubtypes ?? null, current.subtypes)) return false;
  if (!anyOf(filter.supertypes, current.supertypes)) return false;
  if (!noneOf(filter.excludeSupertypes ?? null, current.supertypes)) return false;
  if (!anyOf(filter.names, [current.name])) return false;
  if (!anyOf(filter.colors, current.colors)) return false;
  if (filter.multicolored === true && current.colors.length < 2) return false;
  if (!noneOf(filter.excludeColors, current.colors)) return false;
  if (!allOf(filter.keywords, current.keywords)) return false;
  if (
    !allOf(
      filter.keywordAbilities,
      current.keywordAbilities.map((ability) => ability.kind),
    )
  )
    return false;
  if (!noneOf(filter.excludeKeywords, current.keywords)) return false;
  if (filter.minPower !== undefined && current.power < filter.minPower) return false;
  if (filter.maxPower !== undefined && current.power > filter.maxPower) return false;
  if (filter.minToughness !== undefined && current.toughness < filter.minToughness) return false;
  if (filter.maxToughness !== undefined && current.toughness > filter.maxToughness) return false;
  if (
    filter.maxPowerOrToughness !== undefined &&
    current.power > filter.maxPowerOrToughness &&
    current.toughness > filter.maxPowerOrToughness
  ) {
    return false;
  }
  if (
    filter.minPowerOrToughness !== undefined &&
    current.power < filter.minPowerOrToughness &&
    current.toughness < filter.minPowerOrToughness
  ) {
    return false;
  }
  if (filter.token !== null && filter.token !== token) return false;
  if (filter.controller !== null && filter.controller !== current.controller) return false;
  return true;
}

/** Every permanent the filter currently matches, in battlefield order. */
export function selectMatching(
  state: GameState,
  battlefield: readonly ObjectId[],
  map: CharacteristicMap,
  filter: ObjectFilter,
): readonly ObjectId[] {
  return battlefield.filter((oid) => {
    const current = map.get(oid);
    const object = lookupObject(state.objects, oid);
    return current !== undefined && object !== undefined && matchesFilter(filter, oid, current, object.token);
  });
}

/**
 * Resolves `ObjectFilter.controllerIsSource` against live characteristics, so
 * `matchesFilter`/`selectMatching` only ever see a fixed `controller`.
 *
 * `null` means "matches nobody", returned instead of a filter when the
 * source itself is missing from the map — mirroring `conditionHolds`'s and
 * `affectedByEffect`'s own defensive-false convention. That is deliberately
 * different from falling through to `filter.controller`'s own `null` ("don't
 * care"): a lord whose source has left the battlefield should reach zero
 * permanents, not silently widen to every controller because the field it
 * would have written came back empty.
 */
function resolveFilter(
  context: LayerContext,
  filter: ObjectFilter,
  sourceOid: ObjectId,
): ObjectFilter | null {
  const controlled = resolveController(context, filter, sourceOid);
  if (controlled === null || controlled.pairedWithSource !== true) return controlled;
  const partner = pairedPartner(context.state.objects, sourceOid, (oid) => {
    const current = context.map.get(oid);
    return current === undefined
      ? undefined
      : { creature: current.cardTypes.includes('creature'), controller: current.controller };
  });
  if (partner === undefined) return null;
  const { pairedWithSource: _resolved, ...rest } = controlled;
  return { ...rest, oids: [sourceOid, partner] };
}

function resolveController(
  context: LayerContext,
  filter: ObjectFilter,
  sourceOid: ObjectId,
): ObjectFilter | null {
  if (!filter.controllerIsSource && filter.controllerIsOpponentOfSource !== true) return filter;
  const source = context.map.get(sourceOid);
  if (source === undefined) return null;
  if (filter.controllerIsOpponentOfSource === true) {
    return { ...filter, controller: opponentOf(source.controller), controllerIsSource: false };
  }
  return { ...filter, controller: source.controller, controllerIsSource: false };
}

function union<T>(base: readonly T[], added: readonly T[]): readonly T[] {
  if (added.length === 0) return base;
  const result = [...base];
  for (const value of added) if (!result.includes(value)) result.push(value);
  return result;
}

function without<T>(base: readonly T[], removed: readonly T[]): readonly T[] {
  return removed.length === 0 ? base : base.filter((value) => !removed.includes(value));
}

function applyCopy(current: Characteristics, effect: CopyEffect, context: LayerContext): Characteristics {
  const object = lookupObject(context.state.objects, effect.copyOf);
  const source =
    context.map.get(effect.copyOf) ??
    (object === undefined ? undefined : printedCharacteristics(object, false));
  if (source === undefined) return current;
  // CR 613.1a / 707.2 / 707.9: a copy takes copiable values plus any printed copy exceptions.
  const supertypes =
    effect.exceptAddSupertype !== undefined && !source.supertypes.includes(effect.exceptAddSupertype)
      ? [...source.supertypes, effect.exceptAddSupertype]
      : source.supertypes;
  const keywordAbilities =
    effect.exceptAddKeywordAbilities !== undefined && effect.exceptAddKeywordAbilities.length > 0
      ? [...source.keywordAbilities, ...effect.exceptAddKeywordAbilities]
      : source.keywordAbilities;
  const abilities =
    effect.exceptAddAbilities !== undefined && effect.exceptAddAbilities.length > 0
      ? [...source.abilities, ...effect.exceptAddAbilities]
      : source.abilities;
  return {
    ...source,
    name: effect.exceptName ?? source.name,
    supertypes,
    keywordAbilities,
    abilities,
    controller: current.controller,
    activatedAbilitiesProhibited: current.activatedAbilitiesProhibited,
    nonManaActivatedAbilitiesProhibited: current.nonManaActivatedAbilitiesProhibited,
  };
}

function applyTextChange(current: Characteristics, effect: TextChangeEffect): Characteristics {
  let next = current;
  if (effect.fromSubtype.length > 0) {
    if (next.subtypes.includes(effect.fromSubtype)) {
      next = {
        ...next,
        subtypes: next.subtypes.map((subtype) =>
          subtype === effect.fromSubtype ? effect.toSubtype : subtype,
        ),
      };
    }
    const isBasicTarget = (BASIC_LAND_TYPES as readonly string[]).includes(effect.toSubtype);
    if (
      isBasicTarget &&
      next.keywordAbilities.some((kw) => kw.kind === 'landwalk' && kw.landType === effect.fromSubtype)
    ) {
      next = {
        ...next,
        keywordAbilities: next.keywordAbilities.map((kw) =>
          kw.kind === 'landwalk' && kw.landType === effect.fromSubtype
            ? { ...kw, landType: effect.toSubtype as BasicLandType }
            : kw,
        ),
      };
    }
  }
  if (effect.fromColor !== undefined && effect.toColor !== undefined) {
    const fromColor = effect.fromColor;
    const toColor = effect.toColor;
    if (
      next.keywordAbilities.some(
        (kw) => kw.kind === 'protection' && kw.quality.kind === 'color' && kw.quality.color === fromColor,
      )
    ) {
      next = {
        ...next,
        keywordAbilities: next.keywordAbilities.map((kw) =>
          kw.kind === 'protection' && kw.quality.kind === 'color' && kw.quality.color === fromColor
            ? { ...kw, quality: { kind: 'color' as const, color: toColor } }
            : kw,
        ),
      };
    }
  }
  return next;
}

const NONBASIC_LAND_SUBTYPES = new Set([
  'Cave',
  'Desert',
  'Gate',
  'Lair',
  'Locus',
  'Mine',
  'Planet',
  'Power-Plant',
  'Sphere',
  'Tower',
  'Town',
  "Urza's",
]);

function isLandSubtype(subtype: string): boolean {
  return (BASIC_LAND_TYPES as readonly string[]).includes(subtype) || NONBASIC_LAND_SUBTYPES.has(subtype);
}

function applyTypeChange(current: Characteristics, effect: TypeChangeEffect): Characteristics {
  const cardTypes = union(without(current.cardTypes, effect.removeTypes), effect.addTypes);
  if (effect.replaceLandTypesWithBasic !== undefined) {
    // CR 305.7: setting a land's subtype to a basic land type without "in addition" replaces
    // all land subtypes with that basic land type and removes abilities from rules text.
    const keptNonLand = current.subtypes.filter((subtype) => !isLandSubtype(subtype));
    const merged = union(keptNonLand, [effect.replaceLandTypesWithBasic]);
    return {
      ...current,
      cardTypes,
      subtypes: effect.addAllCreatureTypes === true ? withAllCreatureTypes(merged) : merged,
      keywords: [],
      keywordAbilities: [],
      abilities: [],
      printedLandManaSuppressed: true,
    };
  }
  const base = effect.removeAllSubtypes
    ? []
    : effect.removeAllCreatureTypes === true ||
        (effect.removeTypes.includes('creature') && !cardTypes.includes('creature'))
      ? current.subtypes.filter((subtype) => !CREATURE_TYPES.includes(subtype))
      : current.subtypes;
  const merged = union(base, effect.addSubtypes);
  return {
    ...current,
    cardTypes,
    supertypes:
      effect.addSupertypes === undefined
        ? current.supertypes
        : union(current.supertypes, effect.addSupertypes),
    subtypes: effect.addAllCreatureTypes === true ? withAllCreatureTypes(merged) : merged,
  };
}

function applyColorChange(current: Characteristics, effect: ColorChangeEffect): Characteristics {
  return { ...current, colors: union(effect.setColors ?? current.colors, effect.addColors) };
}

/**
 * Whether two keyword abilities are the same grant, so a second copy can be
 * dropped rather than stacked.
 *
 * The payload is part of the identity and only for the two members that carry
 * one: Islandwalk and Forestwalk are different abilities, protection from red
 * and protection from Zombies are different abilities, and a second
 * indestructible is the same one twice. `hasKeywordAbility` asks only whether
 * *some* ability has a kind, so a duplicate changes no answer this kernel
 * gives; it is dropped because `keywordAbilitiesOf` is also what a renderer and
 * `combat.ts`'s landwalk walk read, and a list that grows a copy per layer walk
 * is a list nobody can compare.
 */
function sameKeywordAbility(left: KeywordAbility, right: KeywordAbility): boolean {
  switch (left.kind) {
    case 'landwalk':
      return right.kind === 'landwalk' && right.landType === left.landType;
    case 'renown':
      return right.kind === 'renown' && right.count === left.count;
    case 'annihilator':
      return right.kind === 'annihilator' && right.count === left.count;
    case 'dredge':
      return right.kind === 'dredge' && right.count === left.count;
    case 'tribute':
      return right.kind === 'tribute' && right.count === left.count;
    case 'afflict':
      return right.kind === 'afflict' && right.count === left.count;
    case 'morph':
      return right.kind === 'morph' && JSON.stringify(right.cost) === JSON.stringify(left.cost);
    case 'hexproofFrom':
      return right.kind === 'hexproofFrom' && right.color === left.color;
    case 'graft':
      return right.kind === 'graft' && right.count === left.count;
    case 'ward':
      return (
        right.kind === 'ward' &&
        right.payLife === left.payLife &&
        right.discardCards === left.discardCards &&
        JSON.stringify(right.sacrificePermanent) === JSON.stringify(left.sacrificePermanent) &&
        JSON.stringify(right.mana) === JSON.stringify(left.mana)
      );
    case 'protection': {
      if (right.kind !== 'protection' || right.quality.kind !== left.quality.kind) return false;
      if (right.quality.kind === 'color' && left.quality.kind === 'color') {
        return right.quality.color === left.quality.color;
      }
      if (right.quality.kind === 'subtype' && left.quality.kind === 'subtype') {
        return right.quality.subtype === left.quality.subtype;
      }
      if (right.quality.kind === 'chosenCreatureType' && left.quality.kind === 'chosenCreatureType') {
        return true;
      }
      if (right.quality.kind === 'multicolored' && left.quality.kind === 'multicolored') {
        return true;
      }
      if (right.quality.kind === 'monocolored' && left.quality.kind === 'monocolored') {
        return true;
      }
      if (right.quality.kind === 'colorless' && left.quality.kind === 'colorless') {
        return true;
      }
      return (
        right.quality.kind === 'cardType' &&
        left.quality.kind === 'cardType' &&
        right.quality.cardType === left.quality.cardType
      );
    }
    case 'defender':
    case 'hexproof':
    case 'indestructible':
    case 'doubleStrike':
    case 'shroud':
    case 'flash':
    case 'intimidate':
    case 'fear':
    case 'unleash':
    case 'infect':
    case 'wither':
    case 'changeling':
    case 'cascade':
    case 'artifactAffinity':
    case 'livingWeapon':
    case 'persist':
    case 'undying':
    case 'evolve':
    case 'haunt':
    case 'flanking':
    case 'shadow':
    case 'horsemanship':
    case 'skulk':
    case 'mentor':
    case 'training':
    case 'splitSecond':
    case 'forMirrodin':
    case 'jobSelect':
    case 'daybound':
    case 'nightbound':
    case 'ascend':
    case 'myriad':
      return right.kind === left.kind;
    case 'afterlife':
      return right.kind === 'afterlife' && right.count === left.count;
    case 'mobilize':
      return right.kind === 'mobilize' && right.count === left.count;
    case 'offspring':
      return right.kind === 'offspring' && canonicalJson(right.cost) === canonicalJson(left.cost);
    case 'squad':
      return right.kind === 'squad' && canonicalJson(right.cost) === canonicalJson(left.cost);
    case 'evoke':
      return right.kind === 'evoke' && canonicalJson(right.cost) === canonicalJson(left.cost);
    case 'echo':
      return right.kind === 'echo' && canonicalJson(right.cost) === canonicalJson(left.cost);
    case 'ninjutsu':
      return right.kind === 'ninjutsu' && canonicalJson(right.cost) === canonicalJson(left.cost);
    case 'vanishing':
      return right.kind === 'vanishing' && right.count === left.count;
    case 'suspend':
      return (
        right.kind === 'suspend' &&
        right.time === left.time &&
        canonicalJson(right.cost) === canonicalJson(left.cost)
      );
    case 'crew':
      return right.kind === 'crew' && right.power === left.power;
    case 'champion':
      return right.kind === 'champion' && right.filter === left.filter;
    case 'hideaway':
      return right.kind === 'hideaway' && right.count === left.count;
    case 'bushido':
      return right.kind === 'bushido' && right.count === left.count;
    case 'toxic':
      return right.kind === 'toxic' && right.count === left.count;
    case 'soulshift':
      return right.kind === 'soulshift' && right.count === left.count;
    case 'partner':
      return (
        right.kind === 'partner' && right.partnerWith === left.partnerWith && right.variant === left.variant
      );
    case 'cumulativeUpkeep':
      return right.kind === 'cumulativeUpkeep' && canonicalJson(right) === canonicalJson(left);
    case 'devour':
      return right.kind === 'devour' && right.count === left.count && right.quality === left.quality;
    case 'exploit':
      return right.kind === 'exploit';
    case 'foretell':
      return right.kind === 'foretell' && canonicalJson(right.cost) === canonicalJson(left.cost);
    case 'startYourEngines':
      return right.kind === 'startYourEngines';
    case 'decayed':
      return right.kind === 'decayed';
    case 'madness':
      return right.kind === 'madness' && canonicalJson(right.cost) === canonicalJson(left.cost);
    case 'disturb':
      return right.kind === 'disturb' && canonicalJson(right.cost) === canonicalJson(left.cost);
    case 'dash':
      return right.kind === 'dash' && canonicalJson(right.cost) === canonicalJson(left.cost);
    case 'mutate':
      return right.kind === 'mutate' && canonicalJson(right.cost) === canonicalJson(left.cost);
    case 'saddle':
      return right.kind === 'saddle' && right.power === left.power;
    default:
      return assertNever(left, 'sameKeywordAbility');
  }
}

function applyAbilityChange(current: Characteristics, effect: AbilityChangeEffect): Characteristics {
  // CR 613.1f: one effect that removes and grants does both, removal first.
  const prohibitedKeywords =
    effect.prohibitKeywords !== undefined && effect.prohibitKeywords.length > 0
      ? union(current.prohibitedKeywords ?? [], effect.prohibitKeywords)
      : current.prohibitedKeywords;
  const prohibitedKeywordAbilities =
    effect.prohibitKeywordAbilities !== undefined && effect.prohibitKeywordAbilities.length > 0
      ? union(current.prohibitedKeywordAbilities ?? [], effect.prohibitKeywordAbilities)
      : current.prohibitedKeywordAbilities;
  const base = effect.removeAll ? [] : without(current.keywords, effect.removeKeywords);
  const keywordAbilities = effect.removeAll
    ? []
    : current.keywordAbilities.filter(
        (ability) => !effect.removeKeywordAbilities.some((removed) => sameKeywordAbility(ability, removed)),
      );
  for (const granted of effect.addKeywordAbilities) {
    if (!keywordAbilities.some((ability) => sameKeywordAbility(ability, granted))) {
      keywordAbilities.push(granted);
    }
  }
  const finalKeywords =
    prohibitedKeywords !== undefined && prohibitedKeywords.length > 0
      ? without(union(base, effect.addKeywords), prohibitedKeywords)
      : union(base, effect.addKeywords);
  const finalKeywordAbilities =
    prohibitedKeywordAbilities !== undefined && prohibitedKeywordAbilities.length > 0
      ? keywordAbilities.filter((ability) => !prohibitedKeywordAbilities.includes(ability.kind))
      : keywordAbilities;
  return {
    ...current,
    keywords: finalKeywords,
    keywordAbilities: finalKeywordAbilities,
    ...(prohibitedKeywords !== undefined ? { prohibitedKeywords } : {}),
    ...(prohibitedKeywordAbilities !== undefined ? { prohibitedKeywordAbilities } : {}),
    abilities: [...(effect.removeAll ? [] : current.abilities), ...effect.addAbilities],
    activatedAbilitiesProhibited: current.activatedAbilitiesProhibited || effect.prohibitActivation,
    nonManaActivatedAbilitiesProhibited:
      current.nonManaActivatedAbilitiesProhibited || effect.prohibitNonManaActivation === true,
    targetingRestrictions: effect.removeAll ? [] : current.targetingRestrictions,
    powerToughnessDefinition: effect.removeAll ? null : current.powerToughnessDefinition,
    umbraArmor: (effect.removeAll ? false : current.umbraArmor) || effect.grantUmbraArmor === true,
    ...(effect.protectionFromNonSubtypeCreatures !== undefined ||
    current.protectionFromNonSubtypeCreatures !== undefined
      ? {
          protectionFromNonSubtypeCreatures: [
            ...(effect.removeAll ? [] : (current.protectionFromNonSubtypeCreatures ?? [])),
            ...(effect.protectionFromNonSubtypeCreatures ?? []),
          ],
        }
      : {}),
  };
}

function withCountedStats(
  current: Characteristics,
  axes: 'power' | 'toughness' | 'both',
  count: number,
): Characteristics {
  return {
    ...current,
    power: axes === 'toughness' ? current.power : count,
    toughness: axes === 'power' ? current.toughness : count,
  };
}

function applyCharacteristicPowerToughness(
  context: LayerContext,
  definition: CharacteristicPowerToughness,
  current: Characteristics,
  player: PlayerId,
  oid: ObjectId,
  onBattlefield: boolean,
): Characteristics {
  switch (definition.kind) {
    case 'countedStats': {
      const base = filteredCountValue(context, definition.count, player, oid) * (definition.multiplier ?? 1);
      return {
        ...current,
        power: definition.axes === 'toughness' ? current.power : base + (definition.powerOffset ?? 0),
        toughness: definition.axes === 'power' ? current.toughness : base + (definition.toughnessOffset ?? 0),
      };
    }
    case 'splitCountedStats':
      return {
        ...current,
        power: filteredCountValue(context, definition.power, player, oid),
        toughness: filteredCountValue(context, definition.toughness, player, oid),
      };
    case 'summedCountedStats': {
      const value =
        filteredCountValue(context, definition.counts[0], player, oid) +
        filteredCountValue(context, definition.counts[1], player, oid);
      return { ...current, power: value, toughness: value };
    }
    case 'sumOfCountedStats': {
      const total = definition.counts.reduce(
        (sum, count) => sum + filteredCountValue(context, count, player, oid),
        0,
      );
      return withCountedStats(current, definition.axes, total);
    }
    case 'domain': {
      const landTypes = new Set<string>();
      for (const candidate of context.battlefield) {
        const found = context.map.get(candidate);
        if (found === undefined || found.controller !== player || !found.cardTypes.includes('land')) continue;
        for (const basicType of BASIC_LAND_TYPES) {
          if (found.subtypes.includes(basicType)) landTypes.add(basicType);
        }
      }
      return withCountedStats(current, definition.axes, landTypes.size * (definition.multiplier ?? 1));
    }
    case 'devotion': {
      let value = 0;
      if (definition.zone === 'graveyard') {
        for (const cardOid of context.state.players[player].graveyard) {
          const obj = lookupObject(context.state.objects, cardOid);
          if (obj === undefined || !isCastable(obj.card)) continue;
          value += obj.card.manaCost[definition.color];
          for (const [pair, count] of hybridPips(obj.card.manaCost)) {
            if (HYBRID_MANA_COLORS[pair].includes(definition.color)) value += count;
          }
          for (const color of phyrexianPips(obj.card.manaCost)) {
            if (color === definition.color) value += 1;
          }
          for (const [color, count] of twobridPips(obj.card.manaCost)) {
            if (color === definition.color) value += count;
          }
        }
      } else {
        value = devotionFromMap(
          context.state,
          player,
          [definition.color],
          context.map,
          context.copiableCards,
        );
      }
      return withCountedStats(current, definition.axes, value);
    }
    case 'distinctLandNames': {
      const names = new Set<string>();
      for (const candidate of context.battlefield) {
        const found = context.map.get(candidate);
        if (found !== undefined && found.controller === player && found.cardTypes.includes('land')) {
          names.add(found.name);
        }
      }
      return withCountedStats(current, definition.axes, names.size);
    }
    case 'colorsAmongControlled': {
      const colors = new Set<Color>();
      for (const candidate of context.battlefield) {
        const found = context.map.get(candidate);
        if (found !== undefined && found.controller === player) {
          for (const color of found.colors) colors.add(color);
        }
      }
      return withCountedStats(current, definition.axes, colors.size);
    }
    case 'greatestManaValueControlled': {
      const filter = targetObjectFilter(definition.filter);
      let maxMv = 0;
      for (const candidate of selectMatching(context.state, context.battlefield, context.map, {
        ...filter,
        controller: player,
      })) {
        const obj = lookupObject(context.state.objects, candidate);
        const card = context.copiableCards?.get(candidate) ?? (obj ? copiableCardOf(obj) : undefined);
        if (card !== undefined) maxMv = Math.max(maxMv, cardManaValue(card));
      }
      return withCountedStats(current, definition.axes, maxMv);
    }
    case 'totalManaValueOfOtherControlledCreatures': {
      let total = 0;
      for (const candidate of context.battlefield) {
        if (candidate === oid) continue;
        const found = context.map.get(candidate);
        if (found === undefined || found.controller !== player || !isCreatureCharacteristics(found)) continue;
        const obj = lookupObject(context.state.objects, candidate);
        const card = context.copiableCards?.get(candidate) ?? (obj ? copiableCardOf(obj) : undefined);
        if (card !== undefined) total += cardManaValue(card);
      }
      return { ...current, power: total, toughness: total };
    }
    case 'graveyardCardTypes': {
      const whose =
        definition.whose === 'each' ? 'each' : definition.whose === 'opponent' ? opponentOf(player) : player;
      const count = graveyardCardTypeCount(context.state, whose);
      return {
        ...current,
        power: definition.axes === 'toughness' ? current.power : count + (definition.powerOffset ?? 0),
        toughness:
          definition.axes === 'power' ? current.toughness : count + (definition.toughnessOffset ?? 0),
      };
    }
    case 'maxOpponentHandSize': {
      const value = context.state.players[opponentOf(player)].hand.length;
      return { ...current, power: value, toughness: value };
    }
    case 'cardsDrawnThisTurn':
      return withCountedStats(current, definition.axes, context.state.turn.cardsDrawnThisTurn?.[player] ?? 0);
    case 'controlledPlusOneCounters': {
      let total = 0;
      for (const candidate of context.battlefield) {
        const found = context.map.get(candidate);
        if (found === undefined || found.controller !== player || !isCreatureCharacteristics(found)) continue;
        const obj = lookupObject(context.state.objects, candidate);
        if (obj !== undefined) total += counterCount(obj.counters, 'plusOnePlusOne');
      }
      return withCountedStats(current, definition.axes, total);
    }
    case 'playerSpeed':
      return withCountedStats(current, definition.axes, context.state.speed?.[player] ?? 0);
    case 'linkedExileTotalStats': {
      if (!onBattlefield) return { ...current, power: 0, toughness: 0 };
      const source = lookupObject(context.state.objects, oid);
      let power = 0;
      let toughness = 0;
      for (const ref of source?.linkedExile ?? []) {
        const exiled = lookupObject(context.state.objects, ref.oid);
        if (exiled?.zone === 'exile' && exiled.linkedExileId === ref.linkId) {
          const stats = printedCharacteristics(exiled);
          power += stats.power;
          toughness += stats.toughness;
        }
      }
      return { ...current, power, toughness };
    }
    case 'creaturesYouControl': {
      const value = context.battlefield.filter((candidate) => {
        const found = context.map.get(candidate);
        return found !== undefined && found.controller === player && isCreatureCharacteristics(found);
      }).length;
      return { ...current, power: value, toughness: value };
    }
    case 'controllerLifeTotal': {
      const value = context.state.players[player].life;
      return { ...current, power: value, toughness: value };
    }
    case 'controlledSubtype': {
      const value = context.battlefield.filter((candidate) => {
        const found = context.map.get(candidate);
        return (
          found !== undefined && found.controller === player && found.subtypes.includes(definition.subtype)
        );
      }).length;
      return { ...current, power: value, toughness: value };
    }
    case 'halfHighestOpponentLifeRoundedUp': {
      const oppLife = context.state.players[opponentOf(player)].life;
      const value = Math.ceil(Math.max(0, oppLife) / 2);
      return { ...current, power: value, toughness: value };
    }
    case 'twiceCreaturesYouControl': {
      let count = 0;
      for (const otherOid of context.battlefield) {
        const found = context.map.get(otherOid);
        if (found !== undefined && found.controller === player && found.cardTypes.includes('creature')) {
          count += 1;
        }
      }
      const value = count * 2;
      return { ...current, power: value, toughness: value };
    }
    case 'controlledSubtypePlusGraveyardSubtype': {
      let count = 0;
      for (const otherOid of context.battlefield) {
        const found = context.map.get(otherOid);
        if (
          found !== undefined &&
          found.controller === player &&
          found.subtypes.includes(definition.subtype)
        ) {
          count += 1;
        }
      }
      for (const gyOid of context.state.players[player].graveyard) {
        const gyObj = lookupObject(context.state.objects, gyOid);
        if (
          gyObj !== undefined &&
          !gyObj.token &&
          (gyObj.card.subtypes.includes(definition.subtype) ||
            gyObj.card.keywordAbilities?.some((k) => k.kind === 'changeling') === true)
        ) {
          count += 1;
        }
      }
      return { ...current, power: count, toughness: count };
    }
    default:
      return assertNever(definition, 'applyCharacteristicPowerToughness');
  }
}

/** Applies intrinsic P/T definitions against the characteristics after layer 6. */
export function applyIntrinsicPowerToughness(
  state: GameState,
  battlefield: readonly ObjectId[],
  map: CharacteristicMap,
  copiableCards?: ReadonlyMap<ObjectId, Card>,
): CharacteristicMap {
  let next: Map<ObjectId, Characteristics> | null = null;
  const context: LayerContext = { state, battlefield, map, ...(copiableCards ? { copiableCards } : {}) };
  for (const [oid, current] of map) {
    const object = lookupObject(state.objects, oid);
    const card = copiableCards?.get(oid) ?? (object === undefined ? undefined : copiableCardOf(object));
    if (
      card?.kind === 'artifact' &&
      card.power !== undefined &&
      card.toughness !== undefined &&
      current.cardTypes.includes('creature')
    ) {
      next ??= new Map(map);
      next.set(oid, { ...current, power: card.power, toughness: card.toughness });
    }
    const definition = current.powerToughnessDefinition;
    if (definition === null) continue;
    next ??= new Map(map);
    next.set(
      oid,
      applyCharacteristicPowerToughness(context, definition, current, current.controller, oid, true),
    );
  }
  return next ?? map;
}

/** Evaluates one CDA-bearing object outside the battlefield for its owner/controller. */
export function evaluateOffBattlefieldPowerToughness(
  state: GameState,
  object: GameObject,
  battlefield: CharacteristicMap,
): Characteristics {
  const printed = printedCharacteristics(object);
  const definition = printed.powerToughnessDefinition;
  if (definition === null) return printed;
  const player = object.zone === 'stack' ? object.controller : object.owner;
  return applyCharacteristicPowerToughness(
    { state, battlefield: state.battlefield, map: battlefield },
    definition,
    printed,
    player,
    object.oid,
    false,
  );
}

/**
 * The number of distinct card types among the printed cards in a graveyard
 * (or both) — CR 613.4a's own worked example, Tarmogoyf.
 *
 * A distinct-value count, not a tally: `graveyardMembers` can return several
 * ids of the same card type and they contribute one to `types.size`, the way
 * three instants in a graveyard are still "instant" once. `printedCharacteristics`
 * rather than a `CharacteristicMap` lookup, because a graveyard card has no
 * derived characteristics — `zone-filter.ts`'s own docblock says the same for
 * `selectPrinted` — so its type is exactly what is printed on it.
 */
export function graveyardCardTypeCount(state: GameState, whose: PlayerId | 'each'): number {
  const types = new Set<CardKind>();
  for (const oid of graveyardMembers(state, whose)) {
    const object = lookupObject(state.objects, oid);
    if (object === undefined) continue;
    for (const cardType of printedCharacteristics(object).cardTypes) types.add(cardType);
  }
  return types.size;
}

/** Count each matching object once, using only the characteristics available in its zone. */
export function filteredCountValue(
  context: LayerContext,
  count: FilteredCount,
  controller: PlayerId,
  source?: ObjectId,
  castingFromHand?: ObjectId,
): number {
  const seat = count.whose === 'opponent' ? opponentOf(controller) : controller;
  const filter = targetObjectFilter(count.filter);
  if (count.zone === 'battlefield') {
    let chosenColorFilter: readonly Color[] | null | undefined;
    if (count.filter.chosenColor === true) {
      const sourceObj = source === undefined ? undefined : lookupObject(context.state.objects, source);
      const chosen = sourceObj?.chosenColors?.[0];
      if (chosen === undefined) return 0;
      chosenColorFilter = [chosen];
    }
    const selected = selectMatching(context.state, context.battlefield, context.map, {
      ...filter,
      ...(chosenColorFilter !== undefined ? { colors: chosenColorFilter } : {}),
      controller: count.whose === 'each' ? null : seat,
      ...(count.filter.orSelf && source !== undefined ? { includeOid: source } : {}),
      excludeOids: count.excludeSource && source !== undefined ? [source] : null,
    });
    if (count.filter.tapped === true) {
      return selected.filter((oid) => lookupObject(context.state.objects, oid)?.tapped === true).length;
    }
    if (count.filter.untapped === true) {
      return selected.filter((oid) => lookupObject(context.state.objects, oid)?.tapped === false).length;
    }
    return selected.length;
  }
  const players = context.state.players;
  const members =
    count.zone === 'exile'
      ? context.state.exile
      : count.whose === 'each'
        ? [...players[0][count.zone], ...players[1][count.zone]]
        : players[seat][count.zone];
  const sourceName =
    count.filter.sameNameAsSource === true && source !== undefined
      ? (context.map.get(source)?.name ?? lookupObject(context.state.objects, source)?.card.name)
      : undefined;
  if (count.filter.sameNameAsSource === true && sourceName === undefined) return 0;
  return members.filter((oid) => {
    if (count.excludeSource === true && oid === source) return false;
    if (count.zone === 'hand' && oid === castingFromHand) return false;
    const object = lookupObject(context.state.objects, oid);
    if (object === undefined) return false;
    if (count.zone === 'exile') {
      if (object.token) return false;
      if (count.whose !== 'each' && object.owner !== seat) return false;
    }
    if (count.filter.hasCycling === true && !object.card.abilities.some(isCyclingFamilyAbility)) {
      return false;
    }
    const printed = printedCharacteristics(object);
    if (sourceName !== undefined && printed.name !== sourceName) return false;
    return matchesFilter(filter, oid, printed, object.token);
  }).length;
}

function ptCountValue(context: LayerContext, count: PtCount, sourceOid: ObjectId): number {
  switch (count.kind) {
    case 'filteredCount': {
      const controller = context.map.get(sourceOid)?.controller;
      return controller === undefined ? 0 : filteredCountValue(context, count, controller, sourceOid);
    }
    case 'battlefield': {
      const filter = resolveFilter(context, count.filter, sourceOid);
      return filter === null
        ? 0
        : selectMatching(context.state, context.battlefield, context.map, filter).length;
    }
    case 'battlefieldWithCounters': {
      // Two pieces against two sources, which is the whole reason this arm is
      // not a filter field: the characteristics decide which permanents the
      // count is over, and `state.objects` decides which of those are carrying
      // one of the named counters. Reading the second question off the
      // characteristic map would be circular — layer 7d derives P/T from the
      // counters — so it is asked where `conditionHolds`'s
      // `anyCreatureHasCounter` arm asks it.
      const filter = resolveFilter(context, count.filter, sourceOid);
      if (filter === null) return 0;
      const matching = selectMatching(context.state, context.battlefield, context.map, filter);
      return matching.filter((oid) => {
        const object = lookupObject(context.state.objects, oid);
        if (object === undefined) return false;
        // `some`, so a permanent carrying two of the named kinds counts once.
        return count.counters.some((kind) => counterCount(object.counters, kind) > 0);
      }).length;
    }
    case 'sourceCounters': {
      const object = lookupObject(context.state.objects, sourceOid);
      return object === undefined ? 0 : counterCount(object.counters, count.counter);
    }
    case 'sourceAttachments':
      return context.battlefield.filter((oid) => {
        if (lookupObject(context.state.objects, oid)?.attachedTo !== sourceOid) return false;
        const subs = context.map.get(oid)?.subtypes;
        if (subs === undefined) return false;
        return count.attachment === 'AuraOrEquipment'
          ? subs.includes('Aura') || subs.includes('Equipment')
          : subs.includes(count.attachment);
      }).length;
    case 'controlledLandsAndGraveyardLands': {
      const controller = context.map.get(sourceOid)?.controller;
      if (controller === undefined) return 0;
      const bfLands = context.battlefield.filter((oid) => {
        const c = context.map.get(oid);
        return c !== undefined && c.controller === controller && c.cardTypes.includes('land');
      }).length;
      const gyLands = context.state.players[controller].graveyard.filter((oid) => {
        const object = lookupObject(context.state.objects, oid);
        return object !== undefined && printedCharacteristics(object).cardTypes.includes('land');
      }).length;
      return bfLands + gyLands;
    }
    case 'playerPoisonCounters': {
      const controller = context.map.get(sourceOid)?.controller;
      if (controller === undefined) return 0;
      if (count.whose === 'you') return context.state.players[controller].poison ?? 0;
      if (count.whose === 'opponent') return context.state.players[opponentOf(controller)].poison ?? 0;
      return (context.state.players[0].poison ?? 0) + (context.state.players[1].poison ?? 0);
    }
    case 'graveyardCardTypes':
      return graveyardCardTypeCount(context.state, count.whose);
    case 'controllerGraveyardCreatures': {
      const controller = context.map.get(sourceOid)?.controller;
      if (controller === undefined) return 0;
      const wantedTypes = count.cardTypes ?? ['creature'];
      return context.state.players[controller].graveyard.filter((oid) => {
        const object = lookupObject(context.state.objects, oid);
        if (object === undefined) return false;
        const types = printedCharacteristics(object).cardTypes;
        return wantedTypes.some((type) => types.includes(type));
      }).length;
    }
    case 'linkedSourceCounters': {
      const linked = lookupObject(context.state.objects, count.sourceOid);
      if (
        linked === undefined ||
        linked.zone !== 'battlefield' ||
        (linked.incarnation ?? 0) !== count.sourceIncarnation
      ) {
        return 0;
      }
      return counterCount(linked.counters, count.counter);
    }
    case 'hostManaValue': {
      const hostOid = lookupObject(context.state.objects, sourceOid)?.attachedTo;
      if (hostOid === null || hostOid === undefined) return 0;
      const host = lookupObject(context.state.objects, hostOid);
      return host === undefined ? 0 : cardManaValue(copiableCardOf(host));
    }
    default:
      return assertNever(count, 'ptCountValue');
  }
}

function applyPtDefine(
  current: Characteristics,
  effect: PtDefiningEffect,
  context: LayerContext,
): Characteristics {
  const count = ptCountValue(context, effect.countOf, effect.sourceOid);
  return {
    ...current,
    power: count + effect.powerOffset,
    toughness: count + effect.toughnessOffset,
  };
}

function applyPtSet(current: Characteristics, effect: PtSetEffect): Characteristics {
  return {
    ...current,
    power: effect.preservePower === true ? current.power : effect.power,
    toughness: effect.toughness,
  };
}

function applyPtMod(current: Characteristics, effect: PtModEffect): Characteristics {
  return {
    ...current,
    power: current.power + effect.power,
    toughness: current.toughness + effect.toughness,
  };
}

/** Applies one effect to one permanent that it has already been matched to. */
function applyPtScaledMod(
  current: Characteristics,
  effect: PtScaledModEffect,
  context: LayerContext,
): Characteristics {
  const count = ptCountValue(context, effect.countOf, effect.sourceOid);
  return {
    ...current,
    power: current.power + effect.power * count,
    toughness: current.toughness + effect.toughness * count,
  };
}

function applyPtColorScaledMod(current: Characteristics, effect: PtColorScaledModEffect): Characteristics {
  const count = new Set(current.colors).size;
  return {
    ...current,
    power: current.power + effect.power * count,
    toughness: current.toughness + effect.toughness * count,
  };
}

function applyPtControllerHandScaledMod(
  current: Characteristics,
  effect: PtControllerHandScaledModEffect,
  context: LayerContext,
): Characteristics {
  const count = context.state.players[current.controller].hand.length;
  return {
    ...current,
    power: current.power + effect.power * count,
    toughness: current.toughness + effect.toughness * count,
  };
}

function applyPtSharedCreatureTypeScaledMod(
  current: Characteristics,
  effect: PtSharedCreatureTypeScaledModEffect,
  context: LayerContext,
  subjectOid?: ObjectId,
): Characteristics {
  const creatureSubtypes = new Set(current.subtypes.filter((subtype) => CREATURE_TYPES.includes(subtype)));
  if (creatureSubtypes.size === 0) return current;
  let sharedCount = 0;
  for (const oid of context.battlefield) {
    if (oid === subjectOid) continue;
    const other = context.map.get(oid);
    if (other === undefined || !isCreatureCharacteristics(other)) continue;
    if (other.subtypes.some((subtype) => creatureSubtypes.has(subtype))) sharedCount += 1;
  }
  return {
    ...current,
    power: current.power + effect.power * sharedCount,
    toughness: current.toughness + effect.toughness * sharedCount,
  };
}
function applyPtControllerGraveyardScaledMod(
  current: Characteristics,
  effect: PtControllerGraveyardScaledModEffect,
  context: LayerContext,
): Characteristics {
  const graveyard = context.state.players[current.controller].graveyard;
  let count = 0;
  for (const oid of graveyard) {
    const obj = lookupObject(context.state.objects, oid);
    if (obj !== undefined && printedCardTypes(obj.card).includes(effect.cardType)) count += 1;
  }
  return {
    ...current,
    power: current.power + effect.power * count,
    toughness: current.toughness + effect.toughness * count,
  };
}

function applyPtAttachmentScaledMod(
  current: Characteristics,
  effect: PtAttachmentScaledModEffect,
  context: LayerContext,
  subjectOid?: ObjectId,
): Characteristics {
  let count = 0;
  if (effect.basis === 'sourceCounter' && effect.counter !== undefined) {
    const src = lookupObject(context.state.objects, effect.sourceOid);
    count = src === undefined ? 0 : counterCount(src.counters, effect.counter);
  } else if (effect.basis === 'controlledColors') {
    const srcChar = context.map.get(effect.sourceOid);
    const ctrl = srcChar?.controller;
    if (ctrl !== undefined) {
      const colors = new Set<Color>();
      for (const oid of context.battlefield) {
        const c = context.map.get(oid);
        if (c !== undefined && c.controller === ctrl) {
          for (const col of c.colors) colors.add(col);
        }
      }
      count = colors.size;
    }
  } else if (effect.basis === 'attachedToHost' && subjectOid !== undefined) {
    for (const oid of context.battlefield) {
      const obj = lookupObject(context.state.objects, oid);
      if (obj?.attachedTo !== subjectOid) continue;
      const c = context.map.get(oid);
      if (c !== undefined && (c.subtypes.includes('Aura') || c.subtypes.includes('Equipment'))) {
        count += 1;
      }
    }
  } else if (effect.basis === 'domain') {
    const srcChar = context.map.get(effect.sourceOid);
    const ctrl = srcChar?.controller;
    if (ctrl !== undefined) {
      const landTypes = new Set<string>();
      for (const oid of context.battlefield) {
        const c = context.map.get(oid);
        if (c !== undefined && c.controller === ctrl && c.cardTypes.includes('land')) {
          for (const bt of BASIC_LAND_TYPES) {
            if (c.subtypes.includes(bt)) landTypes.add(bt);
          }
        }
      }
      count = landTypes.size;
    }
  } else if (effect.basis === 'hostColors') {
    count = new Set(current.colors).size;
  } else if (effect.basis === 'equipmentAttached' && subjectOid !== undefined) {
    for (const oid of context.battlefield) {
      const obj = lookupObject(context.state.objects, oid);
      if (obj?.attachedTo !== subjectOid) continue;
      if (context.map.get(oid)?.subtypes.includes('Equipment') === true) count += 1;
    }
  } else if (effect.basis === 'attachedAuras' && subjectOid !== undefined) {
    for (const oid of context.battlefield) {
      const obj = lookupObject(context.state.objects, oid);
      if (obj?.attachedTo !== subjectOid) continue;
      if (context.map.get(oid)?.subtypes.includes('Aura') === true) count += 1;
    }
  } else if (effect.basis === 'artifactsYouControl') {
    const ctrl = context.map.get(effect.sourceOid)?.controller;
    if (ctrl !== undefined) {
      for (const oid of context.battlefield) {
        const c = context.map.get(oid);
        if (c !== undefined && c.controller === ctrl && c.cardTypes.includes('artifact')) count += 1;
      }
    }
  } else if (effect.basis === 'equipmentYouControl') {
    const ctrl = context.map.get(effect.sourceOid)?.controller;
    if (ctrl !== undefined) {
      for (const oid of context.battlefield) {
        const c = context.map.get(oid);
        if (c !== undefined && c.controller === ctrl && c.subtypes.includes('Equipment')) count += 1;
      }
    }
  } else if (effect.basis === 'swampsYouControl') {
    const ctrl = context.map.get(effect.sourceOid)?.controller;
    if (ctrl !== undefined) {
      for (const oid of context.battlefield) {
        const c = context.map.get(oid);
        if (c !== undefined && c.controller === ctrl && c.subtypes.includes('Swamp')) count += 1;
      }
    }
  } else if (effect.basis === 'sharedCreatureType' && subjectOid !== undefined) {
    const ctrl = context.map.get(effect.sourceOid)?.controller;
    const hostSubs = new Set(current.subtypes);
    if (ctrl !== undefined && hostSubs.size > 0) {
      for (const oid of context.battlefield) {
        if (oid === subjectOid) continue;
        const c = context.map.get(oid);
        if (
          c !== undefined &&
          c.controller === ctrl &&
          c.cardTypes.includes('creature') &&
          c.subtypes.some((s) => hostSubs.has(s))
        ) {
          count += 1;
        }
      }
    }
  } else if (effect.basis === 'opponents') {
    count = 1;
  } else if (effect.basis === 'commanderMaxMv') {
    const ctrl = context.map.get(effect.sourceOid)?.controller;
    if (ctrl !== undefined) {
      const cmdOid = context.state.commander?.cards[ctrl];
      const obj = cmdOid !== undefined ? lookupObject(context.state.objects, cmdOid) : undefined;
      count = obj !== undefined ? cardManaValue(obj.card) : 0;
    }
  } else if (effect.basis === 'partySize') {
    const ctrl = context.map.get(effect.sourceOid)?.controller;
    if (ctrl !== undefined) {
      const roles = ['Cleric', 'Rogue', 'Warrior', 'Wizard'];
      const matched = new Set<string>();
      for (const oid of context.battlefield) {
        const c = context.map.get(oid);
        if (c === undefined || c.controller !== ctrl || !c.cardTypes.includes('creature')) continue;
        for (const r of roles) {
          if (c.subtypes.includes(r)) matched.add(r);
        }
      }
      count = matched.size;
    }
  } else if (effect.basis === 'yourHand') {
    const ctrl = context.map.get(effect.sourceOid)?.controller;
    if (ctrl !== undefined) count = context.state.players[ctrl].hand.length;
  } else if (effect.basis === 'yourGraveyard') {
    const ctrl = context.map.get(effect.sourceOid)?.controller;
    if (ctrl !== undefined) count = context.state.players[ctrl].graveyard.length;
  } else if (effect.basis === 'allGraveyardCreatures') {
    for (const p of [0, 1] as const) {
      for (const oid of context.state.players[p].graveyard) {
        const obj = lookupObject(context.state.objects, oid);
        if (obj !== undefined && printedCardTypes(obj.card).includes('creature')) count += 1;
      }
    }
  } else if (effect.basis === 'otherEnchantments') {
    for (const oid of context.battlefield) {
      if (oid === effect.sourceOid) continue;
      if (context.map.get(oid)?.cardTypes.includes('enchantment') === true) count += 1;
    }
  }
  return {
    ...current,
    power: current.power + effect.power * count + (effect.flatPower ?? 0),
    toughness: current.toughness + effect.toughness * count + (effect.flatToughness ?? 0),
  };
}

export function applyEffectTo(
  current: Characteristics,
  effect: ContinuousEffect,
  context: LayerContext,
  subjectOid?: ObjectId,
): Characteristics {
  switch (effect.kind) {
    case 'copy':
      return applyCopy(current, effect, context);
    case 'control':
      return { ...current, controller: effect.controller };
    case 'textChange':
      return applyTextChange(current, effect);
    case 'typeChange':
      return applyTypeChange(current, effect);
    case 'colorChange':
      return applyColorChange(current, effect);
    case 'abilityChange':
      return applyAbilityChange(current, effect);
    case 'ptDefine':
      return applyPtDefine(current, effect, context);
    case 'ptSet':
      return applyPtSet(current, effect);
    case 'ptMod':
      return applyPtMod(current, effect);
    case 'ptScaledMod':
      return applyPtScaledMod(current, effect, context);
    case 'ptColorScaledMod':
      return applyPtColorScaledMod(current, effect);
    case 'ptControllerHandScaledMod':
      return applyPtControllerHandScaledMod(current, effect, context);
    case 'ptSharedCreatureTypeScaledMod':
      return applyPtSharedCreatureTypeScaledMod(current, effect, context, subjectOid);
    case 'ptControllerGraveyardScaledMod':
      return applyPtControllerGraveyardScaledMod(current, effect, context);
    case 'ptAttachmentScaledMod':
      return applyPtAttachmentScaledMod(current, effect, context, subjectOid);
    case 'ptSwitch':
      return { ...current, power: current.toughness, toughness: current.power };
  }
}

/**
 * CR 611.2c: does this conditional continuous effect's predicate hold right
 * now?
 *
 * `controlsSubtype` is asked from the perspective of whoever controls the
 * effect's source, read live off `context.map` rather than a `PlayerId` baked
 * into the record — the same live lookup `resolveFilter` does for
 * `ObjectFilter.controllerIsSource` below, and for the same reason: a
 * control-change effect earlier in the same walk already moved the answer by
 * the time this runs. A source missing from the map — a defensive case only,
 * since a static's effect is always removed from `state.continuous` in the
 * same reduction that removes its source from the battlefield (`zones.ts`) —
 * answers "false" rather than throwing, matching `applyEffect`'s own
 * skip-not-throw convention for an unmatched permanent.
 *
 * `anyCreatureHasCounter` asks no perspective question at all — it is a
 * board-wide presence check (`condition.ts`'s `mtg-jp23` section) — and it
 * reads `context.state.objects` directly rather than `context.map`, for the
 * same reason `satisfiesTargetRestriction`'s `withCounter` arm
 * (`target-restrictions.ts`) reads `getObject` instead of the layer system:
 * a counter is stored on the object, and layer 7d derives power *from* it, so
 * asking the derived characteristics for the counter that produced them would
 * be circular. `context.map` still gates which battlefield objects count as
 * creatures, because card type is itself layer output (an effect earlier in
 * the walk may have turned a noncreature into one).
 *
 * Real `switch`/`assertNever` dispatch as of `mtg-jp23`: once `Condition`
 * gained a second member, `Condition['kind']` became a literal union and the standard
 * `switch`/`default`/`assertNever` idiom narrows for real. `condition.ts`
 * argues why a hand-maintained tripwire type is no longer the right
 * instrument for keeping this exhaustive.
 */
function liveBattlefieldSource(
  objects: GameState['objects'],
  sourceOid: ObjectId,
  sourceBattlefieldIncarnation?: number,
) {
  const source = lookupObject(objects, sourceOid);
  if (source === undefined || source.zone !== 'battlefield') return undefined;
  if (
    sourceBattlefieldIncarnation !== undefined &&
    (source.incarnation ?? 0) !== sourceBattlefieldIncarnation
  ) {
    return undefined;
  }
  return source;
}

export function conditionHolds(
  context: LayerContext,
  condition: Condition,
  sourceOid: ObjectId,
  controllerOverride?: PlayerId,
  sourceBattlefieldIncarnation?: number,
): boolean {
  switch (condition.kind) {
    case 'countComparison': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const count = filteredCountValue(context, condition.count, controller, sourceOid);
      const threshold = condition.threshold;
      switch (condition.comparison) {
        case 'GE':
          return count >= threshold;
        case 'GT':
          return count > threshold;
        case 'EQ':
          return count === threshold;
        case 'NE':
          return count !== threshold;
        case 'LT':
          return count < threshold;
        case 'LE':
          return count <= threshold;
        default:
          return assertNever(condition.comparison, 'countComparison');
      }
    }
    case 'controlsSubtype': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      if (controller === undefined) return false;
      let count = 0;
      for (const oid of context.battlefield) {
        if (condition.excludeSelf === true && oid === sourceOid) continue;
        const current = context.map.get(oid);
        if (current === undefined) continue;
        if (current.controller !== controller) continue;
        if (!current.subtypes.includes(condition.subtype)) continue;
        count += 1;
      }
      return count >= condition.atLeast;
    }
    case 'controlsAnotherNontokenSubtype': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      if (controller === undefined) return false;
      for (const oid of context.battlefield) {
        if (oid === sourceOid) continue;
        const current = context.map.get(oid);
        if (current === undefined || current.controller !== controller) continue;
        if (!current.subtypes.includes(condition.subtype)) continue;
        const object = lookupObject(context.state.objects, oid);
        if (object !== undefined && !object.token) return true;
      }
      return false;
    }
    case 'controlsCreatureWithCounters': {
      const controller = context.map.get(sourceOid)?.controller;
      for (const oid of context.battlefield) {
        const current = context.map.get(oid);
        if (current === undefined || current.controller !== controller) continue;
        if (!current.cardTypes.includes('creature')) continue;
        const object = lookupObject(context.state.objects, oid);
        if (object !== undefined && counterCount(object.counters, condition.counter) >= condition.atLeast)
          return true;
      }
      return false;
    }
    case 'anyCreatureHasCounter': {
      for (const oid of context.battlefield) {
        const current = context.map.get(oid);
        if (current === undefined) continue;
        if (!current.cardTypes.includes('creature')) continue;
        const object = lookupObject(context.state.objects, oid);
        if (object === undefined) continue;
        if (counterCount(object.counters, condition.counter) > 0) return true;
      }
      return false;
    }
    case 'controlsCreatureWithCounter': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return context.battlefield.some((oid) => {
        const current = context.map.get(oid);
        const object = lookupObject(context.state.objects, oid);
        return (
          current !== undefined &&
          object !== undefined &&
          current.controller === controller &&
          current.cardTypes.includes('creature') &&
          counterCount(object.counters, condition.counter) > 0
        );
      });
    }
    case 'selfIsMonstrous':
      return lookupObject(context.state.objects, sourceOid)?.monstrous === true;
    case 'selfIsRenowned': {
      const object = lookupObject(context.state.objects, sourceOid);
      if (
        sourceBattlefieldIncarnation !== undefined &&
        (object?.zone !== 'battlefield' || (object.incarnation ?? 0) !== sourceBattlefieldIncarnation)
      ) {
        // CR 608.2h + CR 702.112b: a renowned permanent cannot lose renowned status while on the
        // battlefield, so a trigger that passed its intervening-if still sees renowned via LKI
        // if the source left the battlefield before resolution.
        return true;
      }
      return object?.renowned === true;
    }
    case 'selfIsEquipped':
      return context.battlefield.some(
        (oid) =>
          lookupObject(context.state.objects, oid)?.attachedTo === sourceOid &&
          context.map.get(oid)?.subtypes.includes('Equipment') === true,
      );
    case 'devotionLessThan': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return (
        devotionFromMap(context.state, controller, condition.colors, context.map, context.copiableCards) <
        condition.lessThan
      );
    }
    case 'opponentGraveyardAtLeast': {
      // The one condition in this switch that reads no battlefield. A
      // graveyard has no derived characteristics for the layer walk to compute
      // (`zone-filter.ts` argues why), so the count comes straight off the zone
      // and needs the map only to learn whose seat is the opponent's — read
      // live, so a control-change effect moves the question with the permanent.
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      if (controller === undefined) return false;
      return graveyardMembers(context.state, opponentOf(controller)).length >= condition.atLeast;
    }
    case 'landEnteredThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        context.state.turn.playersWhoHadLandEnterThisTurn?.includes(controller) === true
      );
    }
    case 'castHistoricSpellThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        context.state.turn.playersWhoCastHistoricSpellThisTurn?.includes(controller) === true
      );
    }
    case 'selfBlockedByAtLeast': {
      const block = context.state.combat.blocks.find((entry) => entry.attacker === sourceOid);
      return (block?.blockers.length ?? 0) >= condition.count;
    }
    case 'sourceNotKicked': {
      const object = lookupObject(context.state.objects, sourceOid);
      return (object?.kicked ?? 0) === 0;
    }
    case 'sourceHasSubtype': {
      const current = context.map.get(sourceOid);
      return current?.subtypes.includes(condition.subtype) === true;
    }
    case 'controlledCreatureEnteredLastTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const entered = context.state.turn.creaturesEnteredLastTurnOids?.[controller] ?? [];
      return entered.some((oid) => oid !== sourceOid);
    }
    case 'duringYourTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && context.state.turn.active === controller;
    }
    case 'duringOtherPlayersTurns': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && context.state.turn.active !== controller;
    }
    case 'castFromGraveyard':
      return lookupObject(context.state.objects, sourceOid)?.castFromGraveyard === true;
    case 'controllerLifeAtLeastStartingPlus': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        context.state.players[controller].life >= context.state.config.startingLife + condition.delta
      );
    }
    case 'triggeringPermanentIsCreature':
    case 'targetHasCounter':
      return false;
    case 'selfAttacking':
      return context.state.combat.attacks.some((attack) => attack.oid === sourceOid);
    case 'lostLifeLastTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const last = context.state.turn.previousTurnLifeLost;
      if (last === undefined) return false;
      const target = condition.whose === 'you' ? controller : opponentOf(controller);
      return last[target] > 0;
    }
    case 'controllerCastSpellThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && context.state.turn.playersWhoCastSpellThisTurn.includes(controller);
    }
    case 'opponentOwnsCardInExile': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const opp = opponentOf(controller);
      return context.state.exile.some((oid) => lookupObject(context.state.objects, oid)?.owner === opp);
    }
    case 'controllerLifeBelowStarting': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined && context.state.players[controller].life < context.state.config.startingLife
      );
    }
    case 'controlsAllGreatestPowerCreatures': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const creatures = context.battlefield.filter((oid) => {
        const current = context.map.get(oid);
        return current !== undefined && current.cardTypes.includes('creature');
      });
      if (creatures.length === 0) return false;
      let maxPower = -Infinity;
      for (const oid of creatures) {
        const power = context.map.get(oid)?.power ?? 0;
        if (power > maxPower) maxPower = power;
      }
      return creatures.every((oid) => {
        const current = context.map.get(oid);
        return (current?.power ?? 0) < maxPower || current?.controller === controller;
      });
    }
    case 'didntActivateLoyaltyAbilityThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined && !(context.state.turn.loyaltyActivatedThisTurn ?? []).includes(controller)
      );
    }
    case 'defendingPlayerControlsNoneOfSubtypes': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const opp = opponentOf(controller);
      return !context.battlefield.some((oid) => {
        const current = context.map.get(oid);
        return (
          current !== undefined &&
          current.controller === opp &&
          condition.subtypes.some((subtype) => current.subtypes.includes(subtype))
        );
      });
    }
    case 'controllerLifeGainedThisTurnAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && lifeGainedThisTurn(context.state, controller) >= condition.atLeast;
    }
    case 'controllerLifeAtLeastStartingLife': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        context.state.players[controller].life >= context.state.config.startingLife
      );
    }
    case 'selfHasKeywordAbility': {
      const source = context.map.get(sourceOid);
      return (
        source !== undefined &&
        source.keywordAbilities.some((ability) => ability.kind === condition.keywordAbility)
      );
    }
    case 'controlsCreatureNamed': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return context.battlefield.some((oid) => {
        const entry = context.map.get(oid);
        const obj = lookupObject(context.state.objects, oid);
        return (
          entry !== undefined &&
          entry.controller === controller &&
          entry.cardTypes.includes('creature') &&
          obj?.card.name === condition.name
        );
      });
    }
    case 'controlsNoCreatureNamed': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return !context.battlefield.some((oid) => {
        const entry = context.map.get(oid);
        const obj = lookupObject(context.state.objects, oid);
        return (
          entry !== undefined &&
          entry.controller === controller &&
          entry.cardTypes.includes('creature') &&
          obj?.card.name === condition.name
        );
      });
    }
    case 'enchantedEquipmentAttachedToCreature': {
      const auraObj = lookupObject(context.state.objects, sourceOid);
      const equipOid = auraObj?.attachedTo;
      if (equipOid === undefined || equipOid === null) return false;
      const equipObj = lookupObject(context.state.objects, equipOid);
      if (equipObj === undefined || equipObj.zone !== 'battlefield') return false;
      const hostOid = equipObj.attachedTo;
      if (hostOid === undefined || hostOid === null) return false;
      const hostEntry = context.map.get(hostOid);
      return hostEntry !== undefined && hostEntry.cardTypes.includes('creature');
    }
    case 'opponentUndamagedThisTurn': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      return (
        controller !== undefined &&
        !context.state.turn.playersDealtDamageThisTurn.includes(opponentOf(controller))
      );
    }
    case 'isMonarch': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      return controller !== undefined && context.state.monarch === controller;
    }
    case 'opponentIsMonarch': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      return (
        controller !== undefined &&
        context.state.monarch !== undefined &&
        context.state.monarch !== controller
      );
    }
    case 'controllerAttackedThisTurn': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      return (
        controller !== undefined &&
        context.state.turn.playersWhoAttackedWithCreatureThisTurn.includes(controller)
      );
    }
    case 'creatureDiedThisTurn':
      return (context.state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (departure) => departure.creature && departure.died,
      );
    case 'controllerPermanentLeftThisTurn': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      return (
        controller !== undefined &&
        (context.state.turn.battlefieldDeparturesThisTurn ?? []).some(
          (departure) => departure.controller === controller,
        )
      );
    }
    case 'controllerLifeAtLeast': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      return controller !== undefined && context.state.players[controller].life >= condition.atLeast;
    }
    case 'controllerLifeBelow': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      return controller !== undefined && context.state.players[controller].life < condition.fewerThan;
    }
    case 'controllerLifeAtMost': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      return controller !== undefined && context.state.players[controller].life <= condition.atMost;
    }
    case 'opponentLifeAtMost': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      return (
        controller !== undefined && context.state.players[opponentOf(controller)].life <= condition.atMost
      );
    }
    case 'controllerLibraryAtLeast': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      return (
        controller !== undefined && context.state.players[controller].library.length >= condition.atLeast
      );
    }
    case 'controllerTopLibraryHasColor': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      if (controller === undefined) return false;
      const top = context.state.players[controller].library[0];
      return (
        top !== undefined &&
        lookupObject(context.state.objects, top)?.card.colors.includes(condition.color) === true
      );
    }
    case 'battlefieldCountBelow':
      return (
        selectMatching(context.state, context.battlefield, context.map, {
          ...targetObjectFilter(condition.filter),
          names: condition.filter.names ?? null,
          ...(condition.filter.orSelf ? { includeOid: sourceOid } : {}),
        }).length < condition.fewerThan
      );
    case 'controlsNoneOfSubtypes': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      if (controller === undefined) return false;
      return !context.battlefield.some((oid) => {
        const current = context.map.get(oid);
        return (
          current !== undefined &&
          current.controller === controller &&
          !(condition.another === true && oid === sourceOid) &&
          condition.subtypes.some((subtype) => current.subtypes.includes(subtype))
        );
      });
    }
    case 'selfNotPairedWithSoulbond': {
      const partner = pairedPartner(context.state.objects, sourceOid, (oid) => {
        const current = context.map.get(oid);
        return current === undefined
          ? undefined
          : { creature: current.cardTypes.includes('creature'), controller: current.controller };
      });
      const partnerNow = partner === undefined ? undefined : context.map.get(partner);
      return partnerNow === undefined || !partnerNow.abilities.some(isSoulbondAbility);
    }
    case 'selfCounterCountBelow': {
      const object = lookupObject(context.state.objects, sourceOid);
      return object !== undefined && counterCount(object.counters, condition.counter) < condition.fewerThan;
    }
    case 'selfCounterCountAtLeast': {
      const object = lookupObject(context.state.objects, sourceOid);
      return object !== undefined && counterCount(object.counters, condition.counter) >= condition.atLeast;
    }
    case 'sourceKicked':
      return (lookupObject(context.state.objects, sourceOid)?.kicked ?? 0) >= (condition.atLeast ?? 1);
    case 'controllerDidntLoseLifeThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller === undefined
        ? false
        : (context.state.turn.lifeLostThisTurn?.[controller] ?? 0) === 0;
    }
    case 'controllerDrewCardsThisTurnAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        (context.state.turn.cardsDrawnThisTurn?.[controller] ?? 0) >= condition.atLeast
      );
    }
    case 'opponentLostLifeThisTurnAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        (context.state.turn.lifeLostThisTurn?.[opponentOf(controller)] ?? 0) >= condition.atLeast
      );
    }
    case 'tributeNotPaid':
      return lookupObject(context.state.objects, sourceOid)?.tributePaid === false;
    case 'manaColorSpent':
      return (
        lookupObject(context.state.objects, sourceOid)?.manaColorsSpent?.includes(condition.color) === true
      );
    case 'selfUntapped': {
      const object = lookupObject(context.state.objects, sourceOid);
      return object !== undefined && !object.tapped;
    }
    case 'selfDidntAttackThisTurn': {
      const object = lookupObject(context.state.objects, sourceOid);
      const incarnation = sourceBattlefieldIncarnation ?? object?.incarnation ?? 0;
      return !(context.state.turn.attackedThisTurn ?? []).some(
        (entry) => entry.oid === sourceOid && entry.incarnation === incarnation,
      );
    }
    case 'selfNotEquipped': {
      return !context.state.battlefield.some((candidate) => {
        const attachment = lookupObject(context.state.objects, candidate);
        return (
          attachment?.zone === 'battlefield' &&
          attachment.attachedTo === sourceOid &&
          (context.map.get(candidate)?.subtypes.includes('Equipment') ??
            attachment.card.subtypes.includes('Equipment'))
        );
      });
    }
    case 'defendingPlayerIsPoisoned': {
      const source = context.map.get(sourceOid);
      const controller = controllerOverride ?? source?.controller;
      if (controller === undefined) return false;
      const targetDefender = context.state.combat?.attacks.find(
        (attack) => attack.oid === sourceOid,
      )?.defender;
      const defender = typeof targetDefender === 'number' ? targetDefender : opponentOf(controller);
      return (context.state.players[defender]?.poison ?? 0) > 0;
    }
    case 'enchantedCreatureUntapped': {
      const host = liveBattlefieldSource(
        context.state.objects,
        sourceOid,
        sourceBattlefieldIncarnation,
      )?.attachedTo;
      const object = host === undefined ? undefined : lookupObject(context.state.objects, host);
      const traits = host === undefined ? undefined : context.map.get(host);
      return (
        object !== undefined &&
        object.zone === 'battlefield' &&
        traits !== undefined &&
        traits.cardTypes.includes('creature') &&
        !object.tapped
      );
    }
    case 'enchantedCreaturePowerAtLeast': {
      const host = liveBattlefieldSource(
        context.state.objects,
        sourceOid,
        sourceBattlefieldIncarnation,
      )?.attachedTo;
      const traits = host === undefined ? undefined : context.map.get(host);
      return (
        traits !== undefined && traits.cardTypes.includes('creature') && traits.power >= condition.atLeast
      );
    }
    case 'selfIsEnchanted':
      return context.battlefield.some((candidate) => {
        const attached = lookupObject(context.state.objects, candidate);
        const traits = context.map.get(candidate);
        return attached?.attachedTo === sourceOid && traits?.subtypes.includes('Aura') === true;
      });
    case 'controlsOrGraveyardHasSubtype': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const onBoard = context.battlefield.some((candidate) => {
        const traits = context.map.get(candidate);
        return (
          traits !== undefined &&
          traits.controller === controller &&
          traits.subtypes.includes(condition.subtype)
        );
      });
      if (onBoard) return true;
      return context.state.players[controller].graveyard.some((gyOid) => {
        const obj = lookupObject(context.state.objects, gyOid);
        return obj?.card.subtypes.includes(condition.subtype) === true;
      });
    }
    case 'controllerGainedLifeThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        (context.state.turn.playersWhoGainedLifeThisTurn ?? []).includes(controller)
      );
    }
    case 'noCreatureDiedUnderYourControlThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return !(context.state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (d) => d.controller === controller && d.creature && d.died,
      );
    }
    case 'castNoncreatureSpellThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        (context.state.turn.playersWhoCastNoncreatureSpellThisTurn ?? []).includes(controller)
      );
    }
    case 'sourcePowerAtLeast': {
      const traits = context.map.get(sourceOid);
      return traits !== undefined && traits.power >= condition.atLeast;
    }
    case 'enchantedPermanentTapped': {
      const obj = lookupObject(context.state.objects, sourceOid);
      if (
        obj === undefined ||
        obj.zone !== 'battlefield' ||
        (sourceBattlefieldIncarnation !== undefined &&
          (obj.incarnation ?? 0) !== sourceBattlefieldIncarnation) ||
        obj.attachedTo === undefined
      ) {
        return false;
      }
      return lookupObject(context.state.objects, obj.attachedTo)?.tapped === true;
    }
    case 'opponentHadAnotherLandEnterThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const opp = opponentOf(controller);
      return (context.state.turn.landsEnteredThisTurnByPlayer?.[opp] ?? 0) >= 2;
    }
    case 'defendingPlayerControlsArtifact': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const opp = opponentOf(controller);
      return context.battlefield.some((oid) => {
        const traits = context.map.get(oid);
        return traits?.controller === opp && traits.cardTypes.includes('artifact');
      });
    }
    case 'opponentPoisoned': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && (context.state.players[opponentOf(controller)].poison ?? 0) > 0;
    }
    case 'opponentNotPoisoned': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && (context.state.players[opponentOf(controller)].poison ?? 0) === 0;
    }
    case 'selfPowerAtLeast': {
      const traits = context.map.get(sourceOid);
      return traits !== undefined && traits.power >= condition.atLeast;
    }
    case 'controlsAnyLandSubtype': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return context.battlefield.some((oid) => {
        const traits = context.map.get(oid);
        return (
          traits !== undefined &&
          traits.controller === controller &&
          condition.landTypes.some((landType) => traits.subtypes.includes(landType))
        );
      });
    }
    case 'controlsCreaturePowerAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return context.battlefield.some((oid) => {
        const traits = context.map.get(oid);
        return (
          traits !== undefined &&
          traits.controller === controller &&
          isCreatureCharacteristics(traits) &&
          traits.power >= condition.power
        );
      });
    }
    case 'handSizeEquals': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && context.state.players[controller].hand.length === condition.count;
    }
    case 'controlsLegendaryCreature': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return context.battlefield.some((oid) => {
        const traits = context.map.get(oid);
        return (
          traits !== undefined &&
          traits.controller === controller &&
          isCreatureCharacteristics(traits) &&
          traits.supertypes.includes('legendary')
        );
      });
    }
    case 'selfTapped': {
      const obj = lookupObject(context.state.objects, sourceOid);
      return obj?.zone === 'battlefield' && obj.tapped === true;
    }
    case 'controlsDifferentNamedLandsAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const names = new Set<string>();
      for (const oid of context.battlefield) {
        const traits = context.map.get(oid);
        if (traits !== undefined && traits.controller === controller && traits.cardTypes.includes('land')) {
          names.add(traits.name);
        }
      }
      return names.size >= condition.count;
    }
    case 'hasCitysBlessing': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const has = context.state.citysBlessing?.includes(controller) === true;
      return condition.negated === true ? !has : has;
    }
    case 'selfIsCreature': {
      const traits = context.map.get(sourceOid);
      return traits !== undefined && traits.cardTypes.includes('creature');
    }
    case 'defendingPlayerIsYou': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined || context.state.combat === null) return false;
      return context.state.turn.active !== controller;
    }
    case 'selfEnteredThisTurnOrControlsBasicLand': {
      const obj = lookupObject(context.state.objects, sourceOid);
      if (obj?.zone === 'battlefield' && obj.enteredTurn === context.state.turn.number) {
        return true;
      }
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      for (const oid of context.battlefield) {
        const traits = context.map.get(oid);
        if (
          traits !== undefined &&
          traits.controller === controller &&
          traits.cardTypes.includes('land') &&
          traits.supertypes.includes('basic')
        ) {
          return true;
        }
      }
      return false;
    }
    case 'selfDevouredCreature': {
      const obj = lookupObject(context.state.objects, sourceOid);
      return (obj?.devouredCount ?? 0) > 0;
    }
    case 'wasForetold': {
      const obj = lookupObject(context.state.objects, sourceOid);
      return obj?.wasForetold === true;
    }
    case 'castFromExile': {
      const obj = lookupObject(context.state.objects, sourceOid);
      return obj?.castFromExile === true;
    }
    case 'controlsCommander': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined || context.state.commander === undefined) return false;
      return context.state.commander.cards.some((cmdOid) => {
        const cmd = lookupObject(context.state.objects, cmdOid);
        return cmd?.zone === 'battlefield' && context.map.get(cmdOid)?.controller === controller;
      });
    }
    case 'controlSameNameLandsAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const counts = new Map<string, number>();
      for (const oid of context.battlefield) {
        const traits = context.map.get(oid);
        if (traits === undefined || traits.controller !== controller || !traits.cardTypes.includes('land')) {
          continue;
        }
        const next = (counts.get(traits.name) ?? 0) + 1;
        if (next >= condition.count) return true;
        counts.set(traits.name, next);
      }
      return false;
    }
    case 'descendedThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return context.state.descendedThisTurn?.includes(controller) === true;
    }
    case 'opponentDiscardedThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const opp = opponentOf(controller);
      return (context.state.turn.discardedThisTurn ?? []).some((entry) => entry.player === opp);
    }
    case 'sourceIsSaddled': {
      const obj = lookupObject(context.state.objects, sourceOid);
      return obj?.saddledThisTurn === true;
    }
    case 'beforeAttackersDeclared': {
      const step = context.state.turn.step;
      return step === 'upkeep' || step === 'draw' || step === 'precombatMain' || step === 'beginCombat';
    }
    case 'combatAfterBlockersDeclared': {
      const step = context.state.turn.step;
      return (
        context.state.combat !== null &&
        (step === 'declareBlockers' || step === 'combatDamage' || step === 'endCombat')
      );
    }
    case 'kickedWithBranch': {
      const obj = lookupObject(context.state.objects, sourceOid);
      if (obj === undefined) return false;
      if (condition.branch === 'twice') {
        return obj.kickerBranch === 'both' || (obj.kicked ?? 0) >= 2;
      }
      if (obj.kickerBranch === 'both') return true;
      if (condition.branch === 'first') {
        return obj.kickerBranch === 'first' || (obj.kickerBranch === undefined && (obj.kicked ?? 0) >= 1);
      }
      return obj.kickerBranch === 'second';
    }
    case 'noCreatureDiedThisTurn':
      return (
        !(context.state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.creature && d.died) &&
        (context.state.turn.creaturesPutIntoGraveyardThisTurn ?? []).length === 0
      );
    case 'noCreatureAttackedThisTurn':
      return context.state.turn.playersWhoAttackedWithCreatureThisTurn.length === 0;
    case 'sourceWasCast': {
      const obj = lookupObject(context.state.objects, sourceOid);
      return obj?.castFromHand === true || obj?.kicked !== undefined || obj?.manaColorsSpent !== undefined;
    }
    case 'castOrActivatedFromGraveyardThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return (
        (context.state.turn.spellsCastThisTurn?.[controller] ?? 0) > 0 &&
        context.state.players[controller].graveyard.length > 0
      );
    }
    case 'triggeringPlayerHandAtLeast': {
      const active = context.state.turn.active;
      return context.state.players[active].hand.length >= condition.atLeast;
    }
    case 'twoOrMorePlayersLost':
      return false;
    case 'selfNotAttackingOrBlocking': {
      const attacking = context.state.combat.attacks.some((a) => a.oid === sourceOid);
      const blocking = context.state.combat.blocks.some((b) => b.blockers.includes(sourceOid));
      return !attacking && !blocking;
    }
    case 'doesNotControlRingBearer': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && ringBearerOf(context.state, controller) === null;
    }
    case 'selfIsRingBearer':
      return isRingBearer(context.state, sourceOid);
    case 'ringTemptedAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && ringTemptsCountOf(context.state, controller) >= condition.count;
    }
    case 'playedLandThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        context.state.turn.active === controller &&
        context.state.turn.landsPlayed > 0
      );
    }
    case 'opponentHasPoisonCountersAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        (context.state.players[opponentOf(controller)].poison ?? 0) >= condition.atLeast
      );
    }
    case 'opponentControlsAtLeastMoreLandsThanYou': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const opp = opponentOf(controller);
      const mine = context.battlefield.filter((oid) => {
        const t = context.map.get(oid);
        return t !== undefined && t.controller === controller && t.cardTypes.includes('land');
      }).length;
      const theirs = context.battlefield.filter((oid) => {
        const t = context.map.get(oid);
        return t !== undefined && t.controller === opp && t.cardTypes.includes('land');
      }).length;
      return theirs - mine >= condition.difference;
    }
    case 'controlsCreatureToughnessAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return context.battlefield.some((oid) => {
        const t = context.map.get(oid);
        return (
          t !== undefined &&
          t.controller === controller &&
          isCreatureCharacteristics(t) &&
          t.toughness >= condition.toughness
        );
      });
    }
    case 'subtypeCreatureEnteredUnderYourControlThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const entered = context.state.turn.creaturesEnteredThisTurnOids?.[controller] ?? [];
      return entered.some((oid) => {
        const t = context.map.get(oid);
        if (t !== undefined) return condition.subtypes.some((s) => t.subtypes.includes(s));
        const obj = lookupObject(context.state.objects, oid);
        return obj !== undefined && condition.subtypes.some((s) => obj.card.subtypes.includes(s));
      });
    }
    case 'creaturesEnteredUnderYourControlThisTurnAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return (context.state.turn.creaturesEnteredThisTurn?.[controller] ?? 0) >= condition.count;
    }
    case 'cardTypesInYourGraveyardAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const types = new Set<CardKind>();
      for (const oid of context.state.players[controller].graveyard) {
        const obj = lookupObject(context.state.objects, oid);
        if (obj === undefined) continue;
        for (const t of printedCardTypes(obj.card)) types.add(t);
      }
      return types.size >= condition.count;
    }
    case 'createdTokenThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && context.state.turn.tokensCreatedThisTurn?.[controller] === true;
    }
    case 'chosenSiegeMode': {
      const obj = lookupObject(context.state.objects, sourceOid);
      return obj?.chosenSiegeMode === condition.mode;
    }
    case 'yourTurnAndOpponentLostLifeThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined || context.state.turn.active !== controller) return false;
      return context.state.turn.lifeLostThisTurn[opponentOf(controller)] >= 1;
    }
    case 'selfDealtDamageToOpponentThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const opp = opponentOf(controller);
      const inc = lookupObject(context.state.objects, sourceOid)?.incarnation ?? 0;
      return (context.state.turn.creaturesThatDamagedPlayerThisTurn?.[opp] ?? []).includes(
        `${String(sourceOid)}:${String(inc)}`,
      );
    }
    case 'triggeringCreatureEnteredThisTurn':
      return (context.state.turn.permanentsEnteredThisTurn ?? []).length > 0;
    case 'youCreatedTokenThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return (context.state.turn.playersWhoCreatedTokenThisTurn ?? []).includes(controller);
    }
    case 'triggeringPlayerHandAtMost': {
      const active = context.state.turn.active;
      return context.state.players[active].hand.length <= condition.atMost;
    }
    case 'selfHasCounter': {
      const obj = lookupObject(context.state.objects, sourceOid);
      return obj !== undefined && counterCount(obj.counters, condition.counter) > 0;
    }
    case 'hasMaxSpeed': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && (context.state.speed?.[controller] ?? 0) >= 4;
    }
    case 'castFromNonHand': {
      const obj = lookupObject(context.state.objects, sourceOid);
      return obj !== undefined && obj.castFromHand !== true;
    }
    case 'permanentPutIntoGraveyardFromBattlefieldThisTurn':
      return (context.state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.died);
    case 'controlsOtherEnchantmentsAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      let count = 0;
      for (const oid of context.state.battlefield) {
        if (oid === sourceOid) continue;
        const ch = context.map.get(oid);
        if (ch?.controller === controller && ch.cardTypes.includes('enchantment')) count += 1;
      }
      return count >= condition.count;
    }
    case 'notDealtCombatDamageSinceLastTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return !(context.state.turn.combatDamageCreaturesByPlayerThisTurn ?? []).some(
        (entry) => entry.recipient === controller,
      );
    }
    case 'delirium': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const types = new Set<string>();
      for (const oid of context.state.players[controller].graveyard) {
        const obj = lookupObject(context.state.objects, oid);
        if (obj === undefined) continue;
        for (const t of printedCardTypes(obj.card)) types.add(t);
      }
      return types.size >= 4;
    }
    case 'notTriggeringPlayersTurn': {
      const tc = context.state.stack[context.state.stack.length - 1]?.triggerContext;
      const tp =
        tc !== null && tc !== undefined && 'triggeringPlayer' in tc
          ? (tc.triggeringPlayer ?? context.state.turn.active)
          : context.state.turn.active;
      return context.state.turn.active !== tp;
    }
    case 'controlsNoUntappedLands': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return !context.state.battlefield.some((oid) => {
        const ch = context.map.get(oid);
        const obj = lookupObject(context.state.objects, oid);
        return ch?.controller === controller && ch.cardTypes.includes('land') && obj?.tapped !== true;
      });
    }
    case 'artifactEnteredUnderYourControlThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && context.state.turn.artifactEnteredThisTurn?.[controller] === true;
    }
    case 'cardLeftYourGraveyardThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && context.state.turn.cardLeftGraveyardThisTurn?.[controller] === true;
    }
    case 'triggeringSpellNoColoredManaSpent': {
      const spellEntry = [...context.state.stack].reverse().find((s) => s.ability === null);
      if (spellEntry === undefined) return false;
      const obj = lookupObject(context.state.objects, spellEntry.oid);
      return (obj?.manaColorsSpent?.length ?? 0) === 0;
    }
    case 'triggeringCreatureHadCounters': {
      const tc = context.state.stack[context.state.stack.length - 1]?.triggerContext;
      const trigOid =
        tc !== null && tc !== undefined && 'triggeringCreature' in tc ? tc.triggeringCreature : undefined;
      if (trigOid === undefined) return false;
      const obj = lookupObject(context.state.objects, trigOid);
      if (obj === undefined) return false;
      const bag = obj.zone === 'battlefield' ? obj.counters : obj.lastKnownCounters;
      if (bag === undefined) return false;
      if (condition.counter !== undefined) return (bag[condition.counter] ?? 0) > 0;
      return Object.values(bag).some((v) => (v ?? 0) > 0);
    }
    case 'anyGraveyardAtLeast':
      return (
        context.state.players[0].graveyard.length >= condition.atLeast ||
        context.state.players[1].graveyard.length >= condition.atLeast
      );
    case 'lessLifeThanOpponent': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined &&
        context.state.players[controller].life < context.state.players[opponentOf(controller)].life
      );
    }
    case 'fewerCreaturesThanOpponent': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const mine = context.battlefield.filter((oid) => {
        const traits = context.map.get(oid);
        return traits !== undefined && traits.controller === controller && isCreatureCharacteristics(traits);
      }).length;
      const opp = opponentOf(controller);
      const theirs = context.battlefield.filter((oid) => {
        const traits = context.map.get(oid);
        return traits !== undefined && traits.controller === opp && isCreatureCharacteristics(traits);
      }).length;
      return mine < theirs;
    }
    case 'controlsNamedPermanents': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      if (condition.atLeast !== undefined && condition.names.length === 1) {
        const targetName = condition.names[0]!;
        let count = 0;
        for (const oid of context.battlefield) {
          const traits = context.map.get(oid);
          if (
            traits !== undefined &&
            traits.controller === controller &&
            traits.name === targetName &&
            (condition.cardType === undefined || traits.cardTypes.includes(condition.cardType))
          ) {
            count += 1;
          }
        }
        return count >= condition.atLeast;
      }
      return condition.names.every((name) =>
        context.battlefield.some((oid) => {
          const traits = context.map.get(oid);
          return (
            traits !== undefined &&
            traits.controller === controller &&
            traits.name === name &&
            (condition.cardType === undefined || traits.cardTypes.includes(condition.cardType))
          );
        }),
      );
    }
    case 'controlsCreatureWithGreatestPower': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      let maxPower = -Infinity;
      let youControlMax = false;
      for (const traits of context.map.values()) {
        if (!traits.cardTypes.includes('creature')) continue;
        if (traits.power > maxPower) {
          maxPower = traits.power;
          youControlMax = traits.controller === controller;
        } else if (traits.power === maxPower && traits.controller === controller) {
          youControlMax = true;
        }
      }
      return maxPower > -Infinity && youControlMax;
    }
    case 'spellMastery': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const count = context.state.players[controller].graveyard.filter((oid) => {
        const card = lookupObject(context.state.objects, oid)?.card;
        return card !== undefined && (card.kind === 'instant' || card.kind === 'sorcery');
      }).length;
      return count >= 2;
    }
    case 'opponentControlsMoreLands': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const mine = context.battlefield.filter((oid) => {
        const traits = context.map.get(oid);
        return traits !== undefined && traits.controller === controller && traits.cardTypes.includes('land');
      }).length;
      const opp = opponentOf(controller);
      const theirs = context.battlefield.filter((oid) => {
        const traits = context.map.get(oid);
        return traits !== undefined && traits.controller === opp && traits.cardTypes.includes('land');
      }).length;
      return theirs > mine;
    }
    case 'controlsAnotherNamedPermanent': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return context.battlefield.some((oid) => {
        if (oid === sourceOid) return false;
        const traits = context.map.get(oid);
        return (
          traits !== undefined &&
          traits.controller === controller &&
          traits.name === condition.name &&
          (condition.cardType === undefined || traits.cardTypes.includes(condition.cardType))
        );
      });
    }
    case 'selfEnteredThisTurn': {
      const obj = lookupObject(context.state.objects, sourceOid);
      return obj !== undefined && obj.enteredTurn === context.state.turn.number;
    }
    case 'selfDealtDamageAtLeastThisTurn': {
      const obj = lookupObject(context.state.objects, sourceOid);
      if (obj === undefined) return false;
      const key = `${sourceOid}:${String(obj.incarnation ?? 0)}`;
      return (context.state.turn.sourceDamageDealtThisTurn?.[key] ?? 0) >= condition.atLeast;
    }
    case 'lastTurnSpellsAtLeastByOnePlayer':
      return condition.atLeast <= 2
        ? context.state.turn.previousTurnSpells === 'twoOrMoreByOnePlayer'
        : false;
    case 'sourceAndOthersAttackedThisCombat': {
      const obj = lookupObject(context.state.objects, sourceOid);
      if (obj === undefined) return false;
      const list = context.state.turn.attackedThisCombat ?? [];
      const selfAttacked = list.some(
        (entry) => entry.oid === sourceOid && entry.incarnation === (obj.incarnation ?? 0),
      );
      if (!selfAttacked) return false;
      const others = list.filter((entry) => entry.oid !== sourceOid).length;
      return others >= condition.atLeastOthers;
    }
    case 'castFromHand':
      return lookupObject(context.state.objects, sourceOid)?.castFromHand === true;
    case 'controlsAnotherSubtype': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return context.battlefield.some((oid) => {
        if (oid === sourceOid) return false;
        const traits = context.map.get(oid);
        if (traits === undefined || traits.controller !== controller) return false;
        if (condition.nontoken === true && lookupObject(context.state.objects, oid)?.token === true) {
          return false;
        }
        return traits.subtypes.includes(condition.subtype);
      });
    }
    case 'controlsAnotherSubtypeOrSubtype': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return context.battlefield.some((oid) => {
        const traits = context.map.get(oid);
        if (traits === undefined || traits.controller !== controller) return false;
        return (
          (oid !== sourceOid && traits.subtypes.includes(condition.anotherSubtype)) ||
          traits.subtypes.includes(condition.orSubtype)
        );
      });
    }
    case 'controllerGraveyardAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return (
        controller !== undefined && context.state.players[controller].graveyard.length >= condition.atLeast
      );
    }
    case 'controlsPlaneswalkerSubtype': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      for (const [oid, chars] of context.map) {
        if (
          chars.controller === controller &&
          chars.cardTypes.includes('planeswalker') &&
          chars.subtypes.includes(condition.subtype) &&
          lookupObject(context.state.objects, oid)?.zone === 'battlefield'
        ) {
          return true;
        }
      }
      return false;
    }
    case 'yourTurnBeforeAttackers': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const { active, step } = context.state.turn;
      return (
        active === controller &&
        (step === 'untap' ||
          step === 'upkeep' ||
          step === 'draw' ||
          step === 'precombatMain' ||
          step === 'beginCombat')
      );
    }
    case 'eachPlayerHasNoCardsInHand':
      return context.state.players[0].hand.length === 0 && context.state.players[1].hand.length === 0;
    case 'controlledCreaturesTotalPowerAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const total = context.battlefield.reduce((sum, oid) => {
        const traits = context.map.get(oid);
        return traits !== undefined && traits.controller === controller && isCreatureCharacteristics(traits)
          ? sum + (traits.power ?? 0)
          : sum;
      }, 0);
      return total >= condition.threshold;
    }
    case 'anyLibraryAtMost':
      return (
        context.state.players[0].library.length <= condition.threshold ||
        context.state.players[1].library.length <= condition.threshold
      );
    case 'opponentDealtDamageThisTurnAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const opp = opponentOf(controller);
      return (context.state.turn.damageDealtToPlayersThisTurn?.[opp] ?? 0) >= condition.threshold;
    }
    case 'attackedWithCreaturesThisTurnAtLeast': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      return (context.state.turn.attackersDeclaredCountThisTurn?.[controller] ?? 0) >= condition.threshold;
    }
    case 'sourceExiledCardsAtLeast': {
      const src = lookupObject(context.state.objects, sourceOid);
      return (src?.linkedExile?.length ?? 0) >= condition.threshold;
    }
    case 'wonLastClash':
      return context.state.turn.lastClashWon === true;
    case 'notYourTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && context.state.turn.active !== controller;
    }
    case 'moreLifeThanOpponent': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const opp = opponentOf(controller);
      return context.state.players[controller].life > context.state.players[opp].life;
    }
    case 'controllerLifeEquals': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      return controller !== undefined && context.state.players[controller].life === condition.amount;
    }
    case 'secondCreatureSpellThisTurn': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const castCount = context.state.stack.filter((e) => {
        if (e.controller !== controller || e.ability !== null) return false;
        const obj = lookupObject(context.state.objects, e.oid);
        return (
          obj !== undefined && printedCardCharacteristics(obj.card, controller).cardTypes.includes('creature')
        );
      }).length;
      return castCount === 2 || (context.state.turn.creatureSpellsCastThisTurn?.[controller] ?? 0) === 2;
    }
    case 'controlsMoreCreaturesThanSpellController': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const opp = opponentOf(controller);
      const mine = context.battlefield.filter((oid) => {
        const traits = context.map.get(oid);
        return traits !== undefined && traits.controller === controller && isCreatureCharacteristics(traits);
      }).length;
      const theirs = context.battlefield.filter((oid) => {
        const traits = context.map.get(oid);
        return traits !== undefined && traits.controller === opp && isCreatureCharacteristics(traits);
      }).length;
      return mine > theirs;
    }
    case 'topLibraryCardType': {
      const controller = controllerOverride ?? context.map.get(sourceOid)?.controller;
      if (controller === undefined) return false;
      const topOid = context.state.players[controller].library[0];
      if (topOid === undefined) return false;
      const topObj = lookupObject(context.state.objects, topOid);
      if (topObj === undefined) return false;
      return printedCardCharacteristics(topObj.card, controller).cardTypes.includes(condition.cardType);
    }
    default:
      return assertNever(condition, 'conditionHolds');
  }
}

/**
 * Every permanent one effect currently applies to: `affects` narrowed by
 * `enabledWhile`, so a disabled conditional effect behaves exactly like an
 * effect whose `affects` filter matches nobody.
 *
 * The one function `applyEffect`, `computeAll` (`layers.ts`) and `signatureOf`
 * (`dependency.ts`, CR 613.8) all call instead of `selectMatching` directly.
 * Before this existed, each of the three independently asked "what does
 * `effect.affects` match" and none of them knew about `enabledWhile`, which
 * would have left a disabled effect *applying* through `applyEffect` while
 * `computeAll`'s `applications` list — what `effectsApplyingTo` reports — and
 * the CR 613.8 dependency graph both still saw its unconditional filter. A
 * condition whose truth value another effect in the same layer flips is
 * exactly clause (b) of CR 613.8a ("would applying B change what A applies
 * to"), so folding the gate in here is what lets the dependency pass see it
 * as the dependency it is, rather than three call sites drifting out of
 * agreement about which permanents a card's own static currently reaches.
 */
export function affectedByEffect(context: LayerContext, effect: ContinuousEffect): readonly ObjectId[] {
  if (effect.activeDuringOtherTurns === true) {
    const source = context.map.get(effect.sourceOid);
    if (source === undefined || context.state.turn.active === source.controller) return [];
  }
  if (effect.requiresSourceControlledBy !== undefined) {
    const source = context.map.get(effect.sourceOid);
    if (source === undefined || source.controller !== effect.requiresSourceControlledBy) return [];
  }
  if (effect.duration === 'whileSourceRemainsTapped') {
    const srcObj = lookupObject(context.state.objects, effect.sourceOid);
    if (srcObj?.zone !== 'battlefield' || !srcObj.tapped) return [];
  }
  if (effect.enabledWhile !== null && !conditionHolds(context, effect.enabledWhile, effect.sourceOid)) {
    return [];
  }
  if (effect.attachmentGate !== undefined) {
    const srcObj = lookupObject(context.state.objects, effect.sourceOid);
    const srcChar = context.map.get(effect.sourceOid);
    if (effect.attachmentGate === 'controllerHellbent') {
      if (srcChar === undefined || context.state.players[srcChar.controller].hand.length !== 0) return [];
    } else {
      const hostOid = srcObj?.attachedTo;
      if (hostOid === undefined) return [];
      const hostChar = context.map.get(hostOid);
      if (hostChar === undefined) return [];
      if (effect.attachmentGate === 'hostLegendary' && !hostChar.supertypes.includes('legendary')) return [];
      if (effect.attachmentGate === 'hostIsEnchantment' && !hostChar.cardTypes.includes('enchantment')) {
        return [];
      }
      if (effect.attachmentGate === 'hostNotEnchantment' && hostChar.cardTypes.includes('enchantment')) {
        return [];
      }
      if (effect.attachmentGate === 'hostIsCreature' && !hostChar.cardTypes.includes('creature')) {
        return [];
      }
      if (effect.attachmentGate === 'hostTwoOrMoreEquipment') {
        let eqCount = 0;
        for (const oid of context.battlefield) {
          const obj = lookupObject(context.state.objects, oid);
          if (obj?.attachedTo === hostOid && context.map.get(oid)?.subtypes.includes('Equipment')) {
            eqCount += 1;
          }
        }
        if (eqCount < 2) return [];
      }
    }
  }
  const filter = resolveFilter(context, effect.affects, effect.sourceOid);
  if (filter === null) return [];
  const rawSelected = selectMatching(context.state, context.battlefield, context.map, filter);
  const selected =
    filter.enchantedOnly === true
      ? rawSelected.filter((oid) =>
          context.battlefield.some((cand) => {
            const o = lookupObject(context.state.objects, cand);
            return o?.attachedTo === oid && context.map.get(cand)?.subtypes.includes('Aura');
          }),
        )
      : rawSelected;
  const tapped =
    effect.requiresTapped === true
      ? selected.filter((oid) => lookupObject(context.state.objects, oid)?.tapped === true)
      : effect.requiresUntapped === true
        ? selected.filter((oid) => lookupObject(context.state.objects, oid)?.tapped !== true)
        : selected;
  const attacking =
    effect.requiresAttacking === true
      ? tapped.filter((oid) => context.state.combat.attacks.some((attack) => attack.oid === oid))
      : tapped;
  const plusOne =
    effect.requiresPlusOneCounter === true
      ? attacking.filter((oid) => {
          const counters = lookupObject(context.state.objects, oid)?.counters;
          return counters !== undefined && hasPlusOneCounter(counters);
        })
      : attacking;
  const anyCounter =
    effect.requiresAnyCounter === true
      ? plusOne.filter((oid) => {
          const counters = lookupObject(context.state.objects, oid)?.counters;
          return counters !== undefined && hasAnyCounter(counters);
        })
      : plusOne;
  return effect.requiresFaceDown === true
    ? anyCounter.filter((oid) => lookupObject(context.state.objects, oid)?.faceDown === true)
    : anyCounter;
}

/** Applies one effect to every permanent it currently matches. */
export function applyEffect(context: LayerContext, effect: ContinuousEffect): CharacteristicMap {
  const affected = affectedByEffect(context, effect);
  if (affected.length === 0) return context.map;
  const next = new Map(context.map);
  for (const oid of affected) {
    const current = next.get(oid);
    if (current === undefined) continue;
    next.set(oid, applyEffectTo(current, effect, context, oid));
  }
  return next;
}
