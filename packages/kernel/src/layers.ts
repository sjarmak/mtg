/**
 * The CR 613 layer walk: derived characteristics for the whole battlefield.
 *
 * ## Attribution
 *
 * The architecture — recompute every permanent from printed values upward
 * through a fixed layer order, resolving intra-layer order by timestamp plus a
 * dependency pass, and never write a modified characteristic back onto the
 * object — is a *design* ported from Argentum (MIT,
 * <https://github.com/wingedsheep/argentum-engine>),
 * `docs/continuous-effect-dependency-system.md`. No code was copied.
 *
 * ## Why the whole battlefield at once
 *
 * The previous implementation derived one object's P/T from the effects naming
 * it. That shape cannot express CR 613.8: whether an effect applies to a
 * permanent can depend on what another effect did to a *different* permanent (a
 * characteristic-defining ability counting Zombies), and whether it applies at
 * all can depend on what another did to this one (that other effect made it a
 * Zombie). Dependency is a property of the board, so the board is the unit of
 * computation.
 *
 * That cost is paid once per state. `deriveLayers` memoizes on the `GameState`
 * object in a `WeakMap`, which is sound precisely because state is immutable:
 * one state object has exactly one answer forever, and a state nobody holds is
 * collected along with its entry. With no continuous effects — every turn of a
 * game that casts no pump — the pass is a map of printed values and nothing
 * else.
 *
 * ## What counters contribute, and where
 *
 * Counters live on the object rather than in `state.continuous`, so their two
 * layers read `GameObject.counters` instead of an effect list. Which layer each
 * half reaches is decided by `@mtg/dsl`'s `COUNTER_DECLARATIONS` and applied
 * here:
 *
 *  - the `statBonus` half is **layer 7d** (`applyCounterStatLayer`), in its
 *    proper place in `LAYER_ORDER`, after 7c and before the 7e switch, which is
 *    what makes "switch P/T then add a +1/+1 counter" come out at +1/+1 on the
 *    *switched* values;
 *  - the `grantKeyword` half is **layer 6** (`applyCounterKeywordLayer`), and
 *    it applies *first within that layer*, ahead of the layer-6 continuous
 *    effects. CR 613.1f orders a layer by timestamp and the kernel does not
 *    stamp counters, so the tie is broken toward the rule that matters: an
 *    "loses all abilities" effect must be able to take a keyword counter's
 *    grant away, and it cannot if the counter applies last.
 *
 * Neither function names a counter kind. Both walk the declarations, so a part
 * added to `counters.ts` reaches its layers with no edit here.
 */
import type {
  Ability,
  ActivatedAbility,
  Card,
  CardKind,
  GrantableKeyword,
  Keyword,
  KeywordAbility,
} from '@mtg/dsl';
import { isGrantableKeywordAbilityKind, printedCardTypes, ZERO_MANA_COST } from '@mtg/dsl';
import type { CharacteristicMap, Characteristics, LayerContext } from './characteristics';
import {
  applyChangelingSubtypes,
  affectedByEffect,
  applyEffect,
  applyIntrinsicPowerToughness,
  evaluateOffBattlefieldPowerToughness,
  isCreatureCharacteristics,
  printedCardSubtypes,
  printedCharacteristics,
} from './characteristics';
import type { ContinuousEffect, Layer } from './continuous';
import { counterCount, counterKeywords, counterStatDelta, LAYER_ORDER, objectFilter } from './continuous';
import { orderLayer } from './dependency';
import type { ObjectId, PlayerId } from './ids';
import { copiableCardOf, lastKnownCopiableCardOf } from './state';
import type { GameObject, GameState } from './state';
import { derivedStaticEffectsForLayer } from './abilities';
import { battlefieldCounts, lookupObject } from './object-table';
import { bearsTriggeredAbility, blocksLayerWalkSkip, hasRebuiltBattlefield } from './battlefield-summary';

/**
 * Deliberately not `zones.getObject`: the layer walk sits *below* zone
 * movement, and `zones.ts` has to be able to ask the pipeline in `replacement.ts`
 * — which asks this module who controls a permanent — what an entering
 * permanent's event became. Reading the object record directly keeps that a
 * one-directional dependency instead of a cycle.
 */
function objectAt(state: GameState, oid: ObjectId): GameObject {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) throw new Error(`unknown game object: ${oid}`);
  return object;
}

export { LAYER_ORDER };
export type { CharacteristicMap, Characteristics, LayerContext, Layer };
export {
  affectedByEffect,
  conditionHolds,
  filteredCountValue,
  isCreatureCharacteristics,
  matchesFilter,
  printedCharacteristics,
  selectMatching,
} from './characteristics';

/** One effect's turn in the walk: which permanents it actually caught. */
export interface EffectApplication {
  readonly effect: ContinuousEffect;
  readonly affected: readonly ObjectId[];
}

export interface LayerDerivation {
  readonly map: CharacteristicMap;
  /** Current layer-1 copiable card values for each battlefield object. */
  readonly copiableCards: ReadonlyMap<ObjectId, Card>;
  /** Every effect that applied to at least one permanent, in application order. */
  readonly applications: readonly EffectApplication[];
}

/** Layer 7d (CR 613.4d): P/T from counters, read off the objects themselves. */
function applyCounterStatLayer(state: GameState, map: CharacteristicMap): CharacteristicMap {
  let next: Map<ObjectId, Characteristics> | null = null;
  for (const [oid, current] of map) {
    const delta = counterStatDelta(objectAt(state, oid).counters);
    if (delta.power === 0 && delta.toughness === 0) continue;
    next ??= new Map(map);
    next.set(oid, {
      ...current,
      power: current.power + delta.power,
      toughness: current.toughness + delta.toughness,
    });
  }
  return next ?? map;
}

/** Layer 6 (CR 613.1f): keywords granted by counters, read off the objects. */
function applyCounterKeywordLayer(state: GameState, map: CharacteristicMap): CharacteristicMap {
  let next: Map<ObjectId, Characteristics> | null = null;
  for (const [oid, current] of map) {
    const granted = counterKeywords(objectAt(state, oid).counters);
    const added = granted.filter((keyword) => !current.keywords.includes(keyword));
    if (added.length === 0) continue;
    next ??= new Map(map);
    next.set(oid, { ...current, keywords: [...current.keywords, ...added] });
  }
  return next ?? map;
}

function printedMap(state: GameState, includeChangeling: boolean): CharacteristicMap {
  return new Map(
    state.battlefield.map((oid) => [oid, printedCharacteristics(objectAt(state, oid), includeChangeling)]),
  );
}

function applyIntrinsicSubtypes(map: CharacteristicMap): CharacteristicMap {
  let next: Map<ObjectId, Characteristics> | undefined;
  for (const [oid, current] of map) {
    const subtypes = applyChangelingSubtypes(current.subtypes, current.keywordAbilities);
    if (subtypes === current.subtypes) continue;
    next ??= new Map(map);
    next.set(oid, { ...current, subtypes });
  }
  return next ?? map;
}

/** Whether the full walk can be skipped without changing any characteristic. */
function computeCanSkipLayerWalk(state: GameState): boolean {
  if (state.continuous.length > 0) return false;
  // The table's count bounds the battlefield, so a zero needs no walk (#310).
  if (!hasRebuiltBattlefield(state) && battlefieldCounts(state.objects).skipBlockers === 0) return true;
  return !state.battlefield.some((oid) => blocksLayerWalkSkip(copiableCardOf(objectAt(state, oid))));
}

const SKIP_LAYER_WALK = new WeakMap<GameState, boolean>();

/**
 * The fast-path answer for one immutable state.
 *
 * Characteristics accessors call this repeatedly while enumerating one
 * decision. Caching prevents each read from walking the battlefield again;
 * immutability makes the answer stable for the lifetime of the state object.
 */
function canSkipLayerWalk(state: GameState): boolean {
  const cached = SKIP_LAYER_WALK.get(state);
  if (cached !== undefined) return cached;
  const computed = computeCanSkipLayerWalk(state);
  SKIP_LAYER_WALK.set(state, computed);
  return computed;
}

const TRIGGER_BEARING = new WeakMap<GameState, readonly ObjectId[]>();

/**
 * The battlefield permanents that could hold a triggered ability right now, in
 * battlefield order: every permanent, unless the walk can be skipped.
 *
 * A trigger scan names candidates off the battlefield for each event, and one
 * arrival names every permanent its controller has (`conditionsFrom`). When the
 * walk can be skipped no effect grants or removes an ability, so a permanent's
 * abilities are its copiable card's, and one without a triggered ability there
 * can match nothing. Leaving those out is what keeps a batch of board-scaled
 * tokens from costing the batch times the board (#307). When the walk cannot
 * be skipped an aura or anthem may be granting one, and the whole battlefield is
 * the honest answer.
 */
export function triggerBearingPermanents(state: GameState): readonly ObjectId[] {
  if (!canSkipLayerWalk(state)) return state.battlefield;
  const cached = TRIGGER_BEARING.get(state);
  if (cached !== undefined) return cached;
  const found =
    !hasRebuiltBattlefield(state) && battlefieldCounts(state.objects).triggerBearers === 0
      ? []
      : state.battlefield.filter((oid) => bearsTriggeredAbility(copiableCardOf(objectAt(state, oid))));
  TRIGGER_BEARING.set(state, found);
  return found;
}

function levelEffects(
  state: GameState,
  map: CharacteristicMap,
  cards: ReadonlyMap<ObjectId, Card>,
  layer: Layer,
): readonly ContinuousEffect[] {
  if (layer !== '6' && layer !== '7b') return [];
  const effects: ContinuousEffect[] = [];
  for (const [oid, current] of map) {
    const card = cards.get(oid);
    if (card?.kind !== 'creature' || card.levelUp === undefined) continue;
    if (
      !current.abilities.some(
        (ability) =>
          ability.kind === 'activated' &&
          ability.activateOnlyAsSorcery &&
          ability.effects.some((effect) => effect.kind === 'putCounters' && effect.counter === 'level'),
      )
    )
      continue;
    const object = objectAt(state, oid);
    if (object.battlefieldTimestamp === undefined) continue;
    const count = counterCount(object.counters, 'level');
    const [first, second] = card.levelUp.tiers;
    const tier = count >= second.minimum ? second : count >= first.minimum ? first : undefined;
    if (tier === undefined) continue;
    const base = {
      id: `level-tier:${oid}:${layer}`,
      timestamp: object.battlefieldTimestamp,
      sourceOid: oid,
      duration: 'whileOnBattlefield' as const,
      affects: objectFilter({ includeOid: oid, oids: [oid] }),
      enabledWhile: null,
    };
    effects.push(
      layer === '7b'
        ? { ...base, kind: 'ptSet', layer, power: tier.power, toughness: tier.toughness }
        : {
            ...base,
            kind: 'abilityChange',
            layer,
            addKeywords: tier.keywords,
            removeKeywords: [],
            addKeywordAbilities: tier.keywordAbilities ?? [],
            removeKeywordAbilities: [],
            addAbilities: tier.abilities,
            prohibitActivation: false,
            removeAll: false,
          },
    );
  }
  return effects;
}

function computeAll(state: GameState): LayerDerivation {
  const battlefield = state.battlefield;
  const skipWalk = canSkipLayerWalk(state);
  let map = printedMap(state, skipWalk);
  const copiableCards = new Map(
    battlefield.map((oid) => [oid, copiableCardOf(objectAt(state, oid))] as const),
  );
  if (skipWalk) {
    return {
      map: applyCounterStatLayer(state, applyCounterKeywordLayer(state, map)),
      copiableCards,
      applications: [],
    };
  }

  const applications: EffectApplication[] = [];
  for (const layer of LAYER_ORDER) {
    if (layer === '7d') {
      map = applyCounterStatLayer(state, map);
      continue;
    }
    if (layer === '4') map = applyIntrinsicSubtypes(map);
    if (layer === '6') map = applyCounterKeywordLayer(state, map);
    if (layer === '7a') map = applyIntrinsicPowerToughness(state, battlefield, map);
    const registered = state.continuous.filter((effect) => effect.layer === layer);
    let sourceMap = map;
    if (layer === '6' && registered.length > 0) {
      for (const effect of orderLayer({ state, battlefield, map: sourceMap }, registered)) {
        sourceMap = applyEffect({ state, battlefield, map: sourceMap }, effect);
      }
    }
    const inLayer = [
      ...registered,
      ...levelEffects(state, sourceMap, copiableCards, layer),
      ...derivedStaticEffectsForLayer(state, sourceMap, layer),
    ];
    if (inLayer.length === 0) continue;
    for (const effect of orderLayer({ state, battlefield, map }, inLayer)) {
      const context: LayerContext = { state, battlefield, map };
      const affected = affectedByEffect(context, effect);
      if (affected.length > 0) applications.push({ effect, affected });
      map = applyEffect(context, effect);
      if (effect.kind === 'copy') {
        const source = copiableCards.get(effect.copyOf) ?? copiableCardOf(objectAt(state, effect.copyOf));
        for (const oid of affected) copiableCards.set(oid, source);
      }
    }
  }
  return { map, copiableCards, applications };
}

const CACHE = new WeakMap<GameState, LayerDerivation>();

/** The full layer walk for a state, memoized on the state object. */
export function deriveLayers(state: GameState): LayerDerivation {
  const cached = CACHE.get(state);
  if (cached !== undefined) return cached;
  const computed = computeAll(state);
  CACHE.set(state, computed);
  return computed;
}

export function derivedCharacteristics(state: GameState): CharacteristicMap {
  return deriveLayers(state).map;
}

/**
 * The card values a copy effect sees right now (CR 707.2 and layer 1).
 *
 * A battlefield object can carry both a copy-as-entry snapshot and a newer
 * continuous copy effect. The layer walk is the single authority that composes
 * those values. Outside the battlefield the object is its physical card again,
 * as required for a new zone-change incarnation.
 */
export function copiableValuesOf(state: GameState, oid: ObjectId): Card {
  const object = objectAt(state, oid);
  if (object.zone !== 'battlefield') return object.card;
  return deriveLayers(state).copiableCards.get(oid) ?? copiableCardOf(object);
}

/**
 * The object's current characteristics.
 *
 * Continuous effects apply to permanents on the battlefield (CR 611.2c), so
 * anything in another zone reports its printed values. That is also what makes
 * a pumped creature that leaves the battlefield lose the pump.
 */
export function characteristicsOf(state: GameState, oid: ObjectId): Characteristics {
  const object = objectAt(state, oid);
  const card = copiableCardOf(object);
  if (object.zone !== 'battlefield' && card.kind === 'creature') {
    return evaluateOffBattlefieldPowerToughness(state, object, derivedCharacteristics(state));
  }
  if (canSkipLayerWalk(state) && card.characteristicPowerToughness === undefined) {
    return withCounterContribution(object, printedCharacteristics(object));
  }
  return derivedCharacteristics(state).get(oid) ?? printedCharacteristics(object);
}

/** Intrinsic keyword abilities after copy and ability-removal effects. */
export function keywordAbilitiesOf(state: GameState, oid: ObjectId): readonly KeywordAbility[] {
  return characteristicsOf(state, oid).keywordAbilities;
}

/** All current non-keyword abilities after copy and layer-6 removal. */
export function abilitiesOf(state: GameState, oid: ObjectId): readonly Ability[] {
  const object = objectAt(state, oid);
  // Off the battlefield no continuous effect applies (CR 611.2c) and the walk's
  // map holds only battlefield objects, so `characteristicsOf` reports the copiable
  // card's abilities. On it, a state that skips the walk has no effect that
  // touches abilities, and the counter contribution never does. Both answer the
  // same question the derivation would, without building a record per object.
  const printed =
    object.zone !== 'battlefield' || canSkipLayerWalk(state)
      ? copiableCardOf(object).abilities
      : characteristicsOf(state, oid).abilities;
  if (object.zone !== 'battlefield' || state.emblems.length === 0) return printed;

  const granted = state.emblems.flatMap((emblem): readonly Ability[] => {
    const grant = emblem.spec.grantsManaAbility;
    const [subtype] = grant.filter.subtypes;
    if (
      emblem.controller !== controllerOf(state, oid) ||
      !hasCardType(state, oid, 'land') ||
      !hasSubtype(state, oid, subtype)
    ) {
      return [];
    }
    const ability: ActivatedAbility = {
      kind: 'activated',
      cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'addMana', produces: grant.produces, amount: grant.amount }],
    };
    return [ability];
  });
  return granted.length === 0 ? printed : [...printed, ...granted];
}

/** Whether a layer-6 effect prohibits activating this permanent's abilities. */
export function activatedAbilitiesProhibited(state: GameState, oid: ObjectId): boolean {
  return characteristicsOf(state, oid).activatedAbilitiesProhibited;
}

/** One current ability slot, using layers on the battlefield and LKI elsewhere. */
export function currentAbilityAt(state: GameState, oid: ObjectId, index: number): Ability | undefined {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) return undefined;
  return object.zone === 'battlefield'
    ? abilitiesOf(state, oid)[index]
    : lastKnownCopiableCardOf(object).abilities[index];
}

/** The current slot narrowed to an activated ability. */
export function currentActivatedAbilityAt(
  state: GameState,
  oid: ObjectId,
  index: number,
): ActivatedAbility | undefined {
  const ability = currentAbilityAt(state, oid, index);
  return ability?.kind === 'activated' ? ability : undefined;
}

export function hasKeywordAbility(state: GameState, oid: ObjectId, kind: KeywordAbility['kind']): boolean {
  return keywordAbilitiesOf(state, oid).some((ability) => ability.kind === kind);
}

/**
 * Layers 6 and 7d for one object, off the battlefield-free path.
 *
 * The same two contributions `applyCounterKeywordLayer` and
 * `applyCounterStatLayer` make in the full walk, applied to a single
 * permanent. Counters apply only on the battlefield (CR 611.2c is about
 * continuous effects, but a counter goes away with the object under CR 400.7),
 * so anything elsewhere reports printed values.
 */
function withCounterContribution(object: GameObject, printed: Characteristics): Characteristics {
  if (object.zone !== 'battlefield') return printed;
  const delta = counterStatDelta(object.counters);
  const added = counterKeywords(object.counters).filter((keyword) => !printed.keywords.includes(keyword));
  if (delta.power === 0 && delta.toughness === 0 && added.length === 0) return printed;
  return {
    ...printed,
    power: printed.power + delta.power,
    toughness: printed.toughness + delta.toughness,
    keywords: [...printed.keywords, ...added],
  };
}

/**
 * The accessors below are the kernel's hot path — combat, state-based actions
 * and legality checks call them thousands of times per game — so each one
 * short-circuits when `state.continuous` is empty, which is every state in a
 * game that casts no continuous effect. The short circuit answers the *same*
 * question the layer walk would, from the printed card plus layer 7d, without
 * allocating a characteristics record or a battlefield map. Anything nontrivial
 * falls through to the real walk.
 */
/** Effects that currently apply to one object, in CR 613 application order. */
export function effectsApplyingTo(state: GameState, oid: ObjectId): readonly ContinuousEffect[] {
  return deriveLayers(state)
    .applications.filter((application) => application.affected.includes(oid))
    .map((application) => application.effect);
}

/** Counter contribution to P/T (layer 7d), zero off the battlefield. */
function counterDelta(
  state: GameState,
  oid: ObjectId,
): { readonly power: number; readonly toughness: number } {
  const object = objectAt(state, oid);
  if (object.zone !== 'battlefield') return ZERO_DELTA;
  return counterStatDelta(object.counters);
}

const ZERO_DELTA = { power: 0, toughness: 0 } as const;

export function powerOf(state: GameState, oid: ObjectId): number {
  const card = copiableCardOf(objectAt(state, oid));
  if (canSkipLayerWalk(state) && card.characteristicPowerToughness === undefined) {
    return (card.kind === 'creature' ? card.power : 0) + counterDelta(state, oid).power;
  }
  return characteristicsOf(state, oid).power;
}

export function toughnessOf(state: GameState, oid: ObjectId): number {
  const card = copiableCardOf(objectAt(state, oid));
  if (canSkipLayerWalk(state) && card.characteristicPowerToughness === undefined) {
    return (card.kind === 'creature' ? card.toughness : 0) + counterDelta(state, oid).toughness;
  }
  return characteristicsOf(state, oid).toughness;
}

export function hasKeyword(state: GameState, oid: ObjectId, keyword: Keyword): boolean {
  if (canSkipLayerWalk(state)) {
    const object = objectAt(state, oid);
    if (copiableCardOf(object).keywords.includes(keyword)) return true;
    // Layer 6 from a counter. Without this the short circuit would answer a
    // different question from the walk it stands in for, which is the one thing
    // a short circuit may never do.
    return object.zone === 'battlefield' && counterKeywords(object.counters).includes(keyword);
  }
  return characteristicsOf(state, oid).keywords.includes(keyword);
}

/**
 * Whether a permanent already has what a `grantKeyword` modification names.
 *
 * One reader for the one question a grant's *value* depends on — granting a
 * keyword to a permanent that has it is worth nothing (`@mtg/sim`'s
 * `modificationValueOn`) — written here because the modification names one
 * thing and the characteristics keep two lists, so every caller would otherwise
 * repeat the same split `effectForModification` already makes.
 */
export function hasGrantableKeyword(state: GameState, oid: ObjectId, keyword: GrantableKeyword): boolean {
  return isGrantableKeywordAbilityKind(keyword)
    ? hasKeywordAbility(state, oid, keyword)
    : hasKeyword(state, oid, keyword);
}

export function isCreatureObject(state: GameState, oid: ObjectId): boolean {
  if (canSkipLayerWalk(state)) return copiableCardOf(objectAt(state, oid)).kind === 'creature';
  return isCreatureCharacteristics(characteristicsOf(state, oid));
}

/** Does the permanent currently have this card type (layer 4)? */
export function hasCardType(state: GameState, oid: ObjectId, kind: CardKind): boolean {
  if (canSkipLayerWalk(state)) {
    // The short circuit has to answer the same question the walk does, and an
    // artifact creature is the one card that makes `card.kind` a worse answer
    // than `printedCharacteristics`: its type line reads "Artifact Creature"
    // and its discriminant reads `creature`. Both read `printedCardTypes`, so
    // this branch and the layer walk cannot disagree about a Juggernaut
    // (`mtg-6y4g`).
    return printedCardTypes(copiableCardOf(objectAt(state, oid))).includes(kind);
  }
  return characteristicsOf(state, oid).cardTypes.includes(kind);
}

/** Copiable printed starting loyalty, not the counters currently carried. */
export function startingLoyaltyOf(state: GameState, oid: ObjectId): number | null {
  if (canSkipLayerWalk(state)) {
    const card = copiableCardOf(objectAt(state, oid));
    return card.kind === 'planeswalker' ? card.startingLoyalty : null;
  }
  return characteristicsOf(state, oid).startingLoyalty;
}

/** Copiable printed defense, not the counters currently carried. */
export function startingDefenseOf(state: GameState, oid: ObjectId): number | null {
  if (canSkipLayerWalk(state)) {
    const card = copiableCardOf(objectAt(state, oid));
    return card.kind === 'battle' ? card.defense : null;
  }
  return characteristicsOf(state, oid).startingDefense;
}

/**
 * Does the permanent currently have this subtype (layers 3 and 4)?
 *
 * Read rather than printed, for the reason `hasCardType` is: a Key that a
 * text-changing effect turned into something else stops paying a cost that
 * names Keys, and an artifact a layer-4 effect made into one starts. The
 * short circuit uses the same starting subtypes as the walk, including those
 * supplied by Changeling; no counter contributes a subtype.
 */
export function hasSubtype(state: GameState, oid: ObjectId, subtype: string): boolean {
  if (canSkipLayerWalk(state)) {
    return printedCardSubtypes(copiableCardOf(objectAt(state, oid))).includes(subtype);
  }
  return characteristicsOf(state, oid).subtypes.includes(subtype);
}

/**
 * Who controls a permanent right now — layer 2's answer.
 *
 * Every control-sensitive read in the kernel goes through here rather than
 * `GameObject.controller`, so a control-change effect is one record in
 * `state.continuous` and not a sweep of the codebase.
 */
export function controllerOf(state: GameState, oid: ObjectId): PlayerId {
  if (canSkipLayerWalk(state)) return objectAt(state, oid).controller;
  return characteristicsOf(state, oid).controller;
}

/** Permanents a player controls right now, battlefield order. */
export function controlledBy(state: GameState, player: PlayerId): readonly ObjectId[] {
  return state.battlefield.filter((oid) => controllerOf(state, oid) === player);
}
