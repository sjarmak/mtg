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
  Color,
  GrantableKeyword,
  Keyword,
  KeywordAbility,
} from '@mtg/dsl';
import {
  cardManaValue,
  COLORS,
  hasTransformBackFace,
  isGrantableKeywordAbilityKind,
  manaValue,
  printedCardTypes,
  scavengeAbility,
  ZERO_MANA_COST,
} from '@mtg/dsl';
import type { CharacteristicMap, Characteristics, LayerContext } from './characteristics';
import {
  applyChangelingSubtypes,
  bestowCharacteristics,
  affectedByEffect,
  applyEffect,
  applyIntrinsicPowerToughness,
  conditionHolds,
  evaluateOffBattlefieldPowerToughness,
  isCreatureCharacteristics,
  printedCardSubtypes,
  printedCharacteristics,
} from './characteristics';
import type { ContinuousEffect, Layer } from './continuous';
import { counterCount, counterKeywords, counterStatDelta, LAYER_ORDER, objectFilter } from './continuous';
import { isRingBearer, ringTierOf } from './ring';
import { orderLayer } from './dependency';
import type { ObjectId, PlayerId } from './ids';
import { copiableCardOf, lastKnownCopiableCardOf } from './state';
import type { GameObject, GameState } from './state';
import { derivedStaticEffectsForLayer, levelBandStaticEffect } from './abilities';
import { backgroundGrantEffects, classLevelEffects } from './families/pareto27c-eldrazi-class';
import { battlefieldCounts, lookupObject } from './object-table';
import { bearsTriggeredAbility, blocksLayerWalkSkip, hasRebuiltBattlefield } from './battlefield-summary';
import {
  lastLinkedCreatureForDuplicant,
  paintersServantAddedColors,
} from './families/wave21-kld-aer-helpers';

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
    const object = objectAt(state, oid);
    const granted = [...counterKeywords(object.counters), ...suspendHaste(object, current.controller)];
    const added = granted.filter((keyword) => !current.keywords.includes(keyword));
    if (added.length === 0) continue;
    next ??= new Map(map);
    next.set(oid, { ...current, keywords: [...current.keywords, ...added] });
  }
  return next ?? map;
}

function suspendHaste(object: GameObject, controller: PlayerId): readonly Keyword[] {
  return object.suspendHasteFor === controller || object.dashed === true ? ['haste'] : [];
}

function printedMap(state: GameState, includeChangeling: boolean): CharacteristicMap {
  return new Map(
    state.battlefield.map((oid) => [oid, printedCharacteristics(objectAt(state, oid), includeChangeling)]),
  );
}

function applyBestowTypes(state: GameState, map: CharacteristicMap): CharacteristicMap {
  let next: Map<ObjectId, Characteristics> | undefined;
  for (const [oid, current] of map) {
    const object = objectAt(state, oid);
    if (object.bestowed !== true) continue;
    next ??= new Map(map);
    next.set(oid, bestowCharacteristics(object, current));
  }
  return next ?? map;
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
  if (
    state.players[0].ringBearer !== undefined ||
    state.players[1].ringBearer !== undefined ||
    (state.suppressOpponentHexproofThisTurn?.length ?? 0) > 0 ||
    (state.shadowCounterWraithOids?.length ?? 0) > 0
  ) {
    return false;
  }
  for (const seat of [0, 1] as const) {
    if (
      state.players[seat].graveyard.some((gyOid) =>
        lookupObject(state.objects, gyOid)?.card.abilities.some(
          (ab) => ab.kind === 'staticPlayerRule' && ab.rule === 'graveyardWithMountainCreaturesHaveHaste',
        ),
      )
    ) {
      return false;
    }
  }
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
  if (layer !== '6' && layer !== '7b' && layer !== '7c') return [];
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
    if (layer !== '7c') {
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
    for (const [index, ability] of tier.abilities.entries()) {
      if (ability.kind !== 'static') continue;
      const effect = levelBandStaticEffect(
        ability,
        oid,
        object.battlefieldTimestamp,
        `level-static:${oid}:${String(index)}`,
      );
      if (effect !== null && effect.layer === layer) effects.push(effect);
    }
  }
  return effects;
}

function applyGrantedActivatedAbilitiesFromCounter(
  state: GameState,
  battlefield: readonly ObjectId[],
  map: CharacteristicMap,
  copiableCards: ReadonlyMap<ObjectId, Card>,
): CharacteristicMap {
  let next: Map<ObjectId, Characteristics> | undefined;
  for (const oid of battlefield) {
    const current = map.get(oid);
    if (current === undefined) continue;
    const grants = current.abilities.flatMap((ability) =>
      ability.kind === 'static' &&
      ability.scope === 'self' &&
      ability.modification.kind === 'gainActivatedAbilitiesOfOtherCreaturesWithCounter' &&
      ((ability.enabledWhile ?? null) === null ||
        conditionHolds({ state, battlefield, map, copiableCards }, ability.enabledWhile!, oid))
        ? [ability.modification.counter]
        : [],
    );
    if (grants.length === 0) continue;
    const gained = battlefield.flatMap((otherOid) => {
      if (otherOid === oid) return [];
      const otherChar = map.get(otherOid);
      if (otherChar === undefined || !otherChar.cardTypes.includes('creature')) return [];
      const otherObj = objectAt(state, otherOid);
      if (!grants.some((counter) => counterCount(otherObj.counters, counter) > 0)) return [];
      return otherChar.abilities.filter((ability) => ability.kind === 'activated');
    });
    if (gained.length === 0) continue;
    next ??= new Map(map);
    next.set(oid, { ...current, abilities: [...current.abilities, ...gained] });
  }
  return next ?? map;
}

function applyAnimatedNonAuraEnchantments(
  state: GameState,
  battlefield: readonly ObjectId[],
  map: CharacteristicMap,
  copiableCards: ReadonlyMap<ObjectId, Card>,
  layer: '4' | '7b',
): CharacteristicMap {
  const activeControllers = new Set<PlayerId>();
  const sourceOidsByController = new Map<PlayerId, Set<ObjectId>>();
  for (const oid of battlefield) {
    const current = map.get(oid);
    if (current === undefined) continue;
    const hasAnim = current.abilities.some(
      (ability) =>
        ability.kind === 'static' &&
        ability.modification.kind === 'animateOtherNonAuraEnchantments' &&
        ((ability.enabledWhile ?? null) === null ||
          conditionHolds({ state, battlefield, map, copiableCards }, ability.enabledWhile!, oid)),
    );
    if (!hasAnim) continue;
    activeControllers.add(current.controller);
    const set = sourceOidsByController.get(current.controller) ?? new Set<ObjectId>();
    set.add(oid);
    sourceOidsByController.set(current.controller, set);
  }
  if (activeControllers.size === 0) return map;
  let next: Map<ObjectId, Characteristics> | undefined;
  for (const oid of battlefield) {
    const current = map.get(oid);
    if (current === undefined || !activeControllers.has(current.controller)) continue;
    if (!current.cardTypes.includes('enchantment') || current.subtypes.includes('Aura')) continue;
    const sources = sourceOidsByController.get(current.controller)!;
    // "each other non-Aura enchantment you control": applies if at least one OTHER source grants it.
    if (sources.size === 1 && sources.has(oid)) continue;
    if (layer === '4') {
      if (current.cardTypes.includes('creature')) continue;
      next ??= new Map(map);
      next.set(oid, { ...current, cardTypes: [...current.cardTypes, 'creature'] });
    } else {
      const card = copiableCards.get(oid);
      const mv = card !== undefined && 'manaCost' in card ? manaValue(card.manaCost) : 0;
      next ??= new Map(map);
      next.set(oid, { ...current, power: mv, toughness: mv });
    }
  }
  return next ?? map;
}

function computeAll(state: GameState): LayerDerivation {
  const battlefield = state.battlefield;
  const skipWalk = canSkipLayerWalk(state);
  let map = printedMap(state, skipWalk);
  const copiableCards = new Map(
    battlefield.map((oid) => [oid, copiableCardOf(objectAt(state, oid))] as const),
  );
  const transformedOriginals = new Set(
    battlefield.filter((oid) => {
      const object = objectAt(state, oid);
      return (
        object.faceCard !== undefined &&
        object.copiableCard === undefined &&
        (hasTransformBackFace(object.card) ||
          (object.card.kind === 'battle' && object.card.backFace !== undefined))
      );
    }),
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
    if (layer === '4') map = applyBestowTypes(state, applyIntrinsicSubtypes(map));
    if (layer === '6') map = applyCounterKeywordLayer(state, map);
    if (layer === '7a') map = applyIntrinsicPowerToughness(state, battlefield, map, copiableCards);
    const registered = state.continuous.filter((effect) => effect.layer === layer);
    let sourceMap = map;
    if (layer === '6' && registered.length > 0) {
      for (const effect of orderLayer({ state, battlefield, map: sourceMap, copiableCards }, registered)) {
        sourceMap = applyEffect({ state, battlefield, map: sourceMap, copiableCards }, effect);
      }
    }
    const inLayer = [
      ...registered,
      ...levelEffects(state, sourceMap, copiableCards, layer),
      ...classLevelEffects(state, sourceMap, copiableCards, layer),
      ...backgroundGrantEffects(state, sourceMap, copiableCards, layer),
      ...derivedStaticEffectsForLayer(state, sourceMap, layer),
    ];
    if (inLayer.length > 0) {
      for (const effect of orderLayer({ state, battlefield, map, copiableCards }, inLayer)) {
        const context: LayerContext = { state, battlefield, map, copiableCards };
        const affected = affectedByEffect(context, effect);
        if (affected.length > 0) applications.push({ effect, affected });
        map = applyEffect(context, effect);
        if (effect.kind === 'copy') {
          const source = copySnapshotCard(
            copiableCards.get(effect.copyOf) ?? copiableCardOf(objectAt(state, effect.copyOf)),
            transformedOriginals.has(effect.copyOf),
          );
          for (const oid of affected) {
            copiableCards.set(oid, source);
            transformedOriginals.delete(oid);
          }
        }
      }
    }
    if (layer === '4') {
      map = applyAnimatedNonAuraEnchantments(state, battlefield, map, copiableCards, '4');
    }
    if (layer === '6') {
      map = applyGrantedActivatedAbilitiesFromCounter(state, battlefield, map, copiableCards);
    }
    if (layer === '7b') {
      map = applyAnimatedNonAuraEnchantments(state, battlefield, map, copiableCards, '7b');
    }
    map = applyWave19bLayer(state, battlefield, map, layer);
    map = applyWave21Layer(state, battlefield, map, layer);
  }
  return { map, copiableCards, applications };
}

function applyWave21Layer(
  state: GameState,
  battlefield: readonly ObjectId[],
  map: CharacteristicMap,
  layer: Layer,
): CharacteristicMap {
  if (layer !== '4' && layer !== '5' && layer !== '7b') return map;
  let next: Map<ObjectId, Characteristics> | null = null;
  const write = (oid: ObjectId, value: Characteristics): void => {
    next ??= new Map(map);
    next.set(oid, value);
  };
  const current = (oid: ObjectId): Characteristics | undefined => (next ?? map).get(oid);

  if (layer === '4' || layer === '7b') {
    for (const sourceOid of battlefield) {
      const source = map.get(sourceOid);
      if (
        source?.abilities.some((a) => a.kind === 'staticGameRule' && a.rule === 'duplicantImprintStats') !==
        true
      ) {
        continue;
      }
      const exiled = lastLinkedCreatureForDuplicant(state, objectAt(state, sourceOid));
      if (exiled === undefined || exiled.card.kind !== 'creature') continue;
      const self = current(sourceOid);
      if (self === undefined) continue;
      if (layer === '4') {
        write(sourceOid, {
          ...self,
          subtypes: [...new Set([...exiled.card.subtypes, 'Shapeshifter'])],
        });
      } else {
        const pt = evaluateOffBattlefieldPowerToughness(state, exiled, next ?? map);
        write(sourceOid, { ...self, power: pt.power, toughness: pt.toughness });
      }
    }
  }

  if (layer === '5') {
    const added: Color[] = [];
    for (const sourceOid of battlefield) {
      const source = map.get(sourceOid);
      if (
        source?.abilities.some(
          (a) => a.kind === 'staticGameRule' && a.rule === 'paintersServantChosenColor',
        ) !== true
      ) {
        continue;
      }
      const chosen = objectAt(state, sourceOid).chosenColors?.[0];
      if (chosen !== undefined && !added.includes(chosen)) added.push(chosen);
    }
    if (added.length > 0) {
      for (const oid of battlefield) {
        const traits = current(oid);
        if (traits === undefined) continue;
        const missing = added.filter((c) => !traits.colors.includes(c));
        if (missing.length > 0) {
          write(oid, { ...traits, colors: [...traits.colors, ...missing] });
        }
      }
    }
    for (const sourceOid of battlefield) {
      const traits = current(sourceOid);
      if (
        traits?.abilities.some(
          (a) => a.kind === 'static' && a.modification.kind === 'characteristicAllColors',
        ) === true
      ) {
        write(sourceOid, { ...traits, colors: ['W', 'U', 'B', 'R', 'G'] });
      }
    }
  }

  return next ?? map;
}

function applyWave19bLayer(
  state: GameState,
  battlefield: readonly ObjectId[],
  map: CharacteristicMap,
  layer: Layer,
): CharacteristicMap {
  if (layer !== '4' && layer !== '6' && layer !== '7b' && layer !== '7c') return map;
  let next: Map<ObjectId, Characteristics> | null = null;
  const write = (oid: ObjectId, value: Characteristics): void => {
    if (next === null) next = new Map(map);
    next.set(oid, value);
  };
  const current = (oid: ObjectId): Characteristics | undefined => (next ?? map).get(oid);

  // Detect global Bludgeon Brawl rule
  const hasBludgeonBrawl =
    (layer === '4' || layer === '6') &&
    battlefield.some((oid) => {
      const traits = map.get(oid);
      return traits?.abilities.some(
        (a) => a.kind === 'staticGameRule' && a.rule === 'noncreatureNonEquipmentArtifactsAreEquipment',
      );
    });
  const hasAllNonlandLegendary =
    layer === '4' &&
    battlefield.some((oid) => {
      const traits = map.get(oid);
      return traits?.abilities.some(
        (a) => a.kind === 'staticGameRule' && a.rule === 'allNonlandPermanentsAreLegendary',
      );
    });

  if (layer === '4') {
    if (hasBludgeonBrawl) {
      for (const oid of battlefield) {
        const traits = current(oid);
        if (
          traits === undefined ||
          !traits.cardTypes.includes('artifact') ||
          traits.cardTypes.includes('creature') ||
          traits.subtypes.includes('Equipment')
        ) {
          continue;
        }
        write(oid, { ...traits, subtypes: [...traits.subtypes, 'Equipment'] });
      }
    }
    const NONBASIC_LAND_TYPES = [
      'Cave',
      'Desert',
      'Gate',
      'Lair',
      'Locus',
      'Mine',
      'Power-Plant',
      'Sphere',
      'Tower',
      "Urza's",
    ] as const;
    for (const oid of battlefield) {
      const obj = objectAt(state, oid);
      const traits = current(oid);
      if (traits === undefined) continue;
      let updated = traits;
      // CR 701.52b Tier 1: Your Ring-bearer is legendary.
      if (isRingBearer(state, oid) && ringTierOf(state, updated.controller) >= 1) {
        if (!updated.supertypes.includes('legendary')) {
          updated = { ...updated, supertypes: [...updated.supertypes, 'legendary'] };
        }
      }
      // CR 205.4 / Leyline of Singularity: All nonland permanents are legendary.
      if (hasAllNonlandLegendary && !updated.cardTypes.includes('land')) {
        if (!updated.supertypes.includes('legendary')) {
          updated = { ...updated, supertypes: [...updated.supertypes, 'legendary'] };
        }
      }
      // CR 205.3i: Planar Nexus is every nonbasic land type.
      const card = copiableCardOf(obj);
      if (card.kind === 'land' && card.everyNonbasicLandType === true) {
        const missing = NONBASIC_LAND_TYPES.filter((t) => !updated.subtypes.includes(t));
        if (missing.length > 0) {
          updated = { ...updated, subtypes: [...updated.subtypes, ...missing] };
        }
      }
      // Minas Morgul: while it has a shadow counter, it's a Wraith in addition to its other types.
      if (
        (obj.counters.shadow ?? 0) > 0 &&
        state.shadowCounterWraithOids?.includes(oid) === true &&
        !updated.subtypes.includes('Wraith')
      ) {
        updated = { ...updated, subtypes: [...updated.subtypes, 'Wraith'] };
      }
      for (const ability of updated.abilities) {
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'kaitoAnimatedNinjaHexproofDuringYourTurn' &&
          state.turn.active === updated.controller &&
          counterCount(obj.counters, 'loyalty') >= 1
        ) {
          const nextTypes = updated.cardTypes.includes('creature')
            ? updated.cardTypes
            : [...updated.cardTypes, 'creature' as const];
          const nextSubtypes = updated.subtypes.includes('Ninja')
            ? updated.subtypes
            : [...updated.subtypes, 'Ninja'];
          updated = { ...updated, cardTypes: nextTypes, subtypes: nextSubtypes };
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          (ability.rule === 'hearthhullStationEightTier' ||
            ability.rule === 'explorationBroodshipStationEightTier') &&
          counterCount(obj.counters, 'charge') >= 8 &&
          !updated.cardTypes.includes('creature')
        ) {
          updated = { ...updated, cardTypes: [...updated.cardTypes, 'creature' as const] };
          continue;
        }
        if (ability.kind !== 'static') continue;
        if (
          ability.modification.kind === 'animateSelfDuringYourTurn' &&
          state.turn.active === updated.controller
        ) {
          const nextTypes = updated.cardTypes.includes('creature')
            ? updated.cardTypes
            : [...updated.cardTypes, 'creature' as const];
          const nextSubtypes = [...new Set([...updated.subtypes, ...ability.modification.subtypes])];
          updated = { ...updated, cardTypes: nextTypes, subtypes: nextSubtypes };
        } else if (ability.modification.kind === 'copyLinkedExileCreatureStatsAndTypesKeepingSubtype') {
          let lastExiledCreatureCard: Card | undefined;
          for (const ref of obj.linkedExile ?? []) {
            const exiled = lookupObject(state.objects, ref.oid);
            if (
              exiled?.zone === 'exile' &&
              exiled.linkedExileId === ref.linkId &&
              exiled.card.kind === 'creature'
            ) {
              lastExiledCreatureCard = exiled.card;
            }
          }
          if (lastExiledCreatureCard !== undefined) {
            updated = {
              ...updated,
              subtypes: [...new Set([...lastExiledCreatureCard.subtypes, ability.modification.subtype])],
            };
          }
        }
      }
      if (updated !== traits) write(oid, updated);
    }
  }

  if (layer === '7b') {
    for (const sourceOid of battlefield) {
      const source = map.get(sourceOid);
      if (source === undefined) continue;
      const sourceObj = objectAt(state, sourceOid);
      for (const ability of source.abilities) {
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'kaitoAnimatedNinjaHexproofDuringYourTurn' &&
          state.turn.active === source.controller &&
          counterCount(sourceObj.counters, 'loyalty') >= 1
        ) {
          const self = current(sourceOid);
          if (self !== undefined) {
            write(sourceOid, { ...self, power: 3, toughness: 4 });
          }
          continue;
        }
        if (ability.kind !== 'static') continue;
        if (
          ability.modification.kind === 'animateSelfDuringYourTurn' &&
          state.turn.active === source.controller
        ) {
          const self = current(sourceOid);
          if (self !== undefined) {
            write(sourceOid, {
              ...self,
              power: ability.modification.power,
              toughness: ability.modification.toughness,
            });
          }
        } else if (ability.modification.kind === 'copyLinkedExileCreatureStatsAndTypesKeepingSubtype') {
          let lastExiledCreatureCard: Extract<Card, { kind: 'creature' }> | undefined;
          for (const ref of sourceObj.linkedExile ?? []) {
            const exiled = lookupObject(state.objects, ref.oid);
            if (
              exiled?.zone === 'exile' &&
              exiled.linkedExileId === ref.linkId &&
              exiled.card.kind === 'creature'
            ) {
              lastExiledCreatureCard = exiled.card;
            }
          }
          if (lastExiledCreatureCard !== undefined) {
            const self = current(sourceOid);
            if (self !== undefined) {
              write(sourceOid, {
                ...self,
                power: lastExiledCreatureCard.power,
                toughness: lastExiledCreatureCard.toughness,
              });
            }
          }
        }
      }
    }
  }

  if (layer === '6') {
    // Indestructible counters (CR 122.1b) & Arcane Lighthouse / Detection Tower hexproof suppression
    for (const oid of battlefield) {
      const obj = objectAt(state, oid);
      const traits = current(oid);
      if (traits === undefined) continue;
      let updated = traits;
      if (
        (obj.counters.indestructible ?? 0) > 0 &&
        !updated.keywordAbilities.some((ka) => ka.kind === 'indestructible')
      ) {
        updated = {
          ...updated,
          keywordAbilities: [...updated.keywordAbilities, { kind: 'indestructible' }],
        };
      }
      if (
        (state.suppressOpponentHexproofThisTurn?.length ?? 0) > 0 &&
        updated.cardTypes.includes('creature')
      ) {
        const suppressed = state.suppressOpponentHexproofThisTurn!.filter(
          (entry) => entry.player !== updated.controller,
        );
        if (suppressed.length > 0) {
          const dropShroud = suppressed.some((entry) => entry.shroudToo);
          const filteredKA = updated.keywordAbilities.filter(
            (ka) =>
              ka.kind !== 'hexproof' && ka.kind !== 'hexproofFrom' && (!dropShroud || ka.kind !== 'shroud'),
          );
          if (filteredKA.length !== updated.keywordAbilities.length) {
            updated = {
              ...updated,
              keywordAbilities: filteredKA,
            };
          }
        }
      }
      if (updated !== traits) write(oid, updated);
    }
    for (const sourceOid of battlefield) {
      const source = map.get(sourceOid);
      if (source === undefined) continue;
      for (const ability of source.abilities) {
        if (
          ability.kind === 'static' &&
          ability.modification.kind === 'animateSelfDuringYourTurn' &&
          state.turn.active === source.controller
        ) {
          const self = current(sourceOid);
          if (self !== undefined) {
            let nextKeywords = self.keywords;
            let nextKA = self.keywordAbilities;
            for (const kw of ability.modification.keywords) {
              if (isGrantableKeywordAbilityKind(kw)) {
                if (!nextKA.some((k) => k.kind === kw)) nextKA = [...nextKA, { kind: kw }];
              } else if (!nextKeywords.includes(kw)) {
                nextKeywords = [...nextKeywords, kw];
              }
            }
            if (nextKeywords !== self.keywords || nextKA !== self.keywordAbilities) {
              write(sourceOid, { ...self, keywords: nextKeywords, keywordAbilities: nextKA });
            }
          }
        } else if (ability.kind === 'static' && ability.modification.kind === 'enchantedFlameKinBuff') {
          const enchanted = battlefield.some((cand) => {
            const cObj = objectAt(state, cand);
            const cTraits = map.get(cand);
            return cObj.attachedTo === sourceOid && cTraits?.subtypes.includes('Aura') === true;
          });
          if (enchanted) {
            const self = current(sourceOid);
            if (self !== undefined) {
              const nextKeywords = self.keywords.includes('trample')
                ? self.keywords
                : [...self.keywords, 'trample' as const];
              const firebreathing: ActivatedAbility = {
                kind: 'activated',
                cost: {
                  mana: { generic: 0, W: 0, U: 0, B: 0, R: 1, G: 0, hasX: false },
                  tapSelf: false,
                  sacrificeSelf: false,
                },
                effects: [
                  { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } },
                ],
              };
              write(sourceOid, {
                ...self,
                keywords: nextKeywords,
                abilities: [...self.abilities, firebreathing],
              });
            }
          }
        } else if (
          ability.kind === 'static' &&
          ability.modification.kind === 'hellbentGobhobblerBuff' &&
          state.players[source.controller].hand.length === 0
        ) {
          const self = current(sourceOid);
          if (self !== undefined) {
            const regen: ActivatedAbility = {
              kind: 'activated',
              cost: {
                mana: { generic: 0, W: 0, U: 0, B: 1, R: 0, G: 0, hasX: false },
                tapSelf: false,
                sacrificeSelf: false,
              },
              effects: [
                { kind: 'pareto45aRgdCloseAction', mode: 'regenerateSelf', target: { kind: 'noTarget' } },
              ],
            };
            write(sourceOid, {
              ...self,
              abilities: [...self.abilities, regen],
            });
          }
        } else if (ability.kind === 'staticPlayerRule' && ability.rule === 'treasuresYouControlAddTwoMana') {
          const twoManaAbility: ActivatedAbility = {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
            effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 2 }],
          };
          for (const oid of battlefield) {
            const target = current(oid);
            if (
              target !== undefined &&
              target.controller === source.controller &&
              target.subtypes.includes('Treasure')
            ) {
              write(oid, { ...target, abilities: [...target.abilities, twoManaAbility] });
            }
          }
        } else if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'creatureTokensYouControlHaveTapAddAnyColor'
        ) {
          const anyColorManaAbility: ActivatedAbility = {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
          };
          for (const oid of battlefield) {
            const target = current(oid);
            const obj = objectAt(state, oid);
            if (
              target !== undefined &&
              obj.token &&
              target.controller === source.controller &&
              target.cardTypes.includes('creature')
            ) {
              write(oid, { ...target, abilities: [...target.abilities, anyColorManaAbility] });
            }
          }
        }
      }
    }
    if (hasBludgeonBrawl) {
      for (const oid of battlefield) {
        const obj = objectAt(state, oid);
        const traits = current(oid);
        if (
          traits === undefined ||
          !traits.cardTypes.includes('artifact') ||
          traits.cardTypes.includes('creature')
        ) {
          continue;
        }
        const printedSubtypes = copiableCardOf(obj).subtypes;
        if (printedSubtypes.includes('Equipment')) continue;
        const card = copiableCardOf(obj);
        const mv = 'manaCost' in card ? manaValue(card.manaCost) : 0;
        const equip: ActivatedAbility = {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, generic: mv }, tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: { modifications: [{ kind: 'statBonus', power: mv, toughness: 0 }] },
        };
        write(oid, { ...traits, abilities: [...traits.abilities, equip] });
      }
    }
    for (const sourceOid of battlefield) {
      const source = map.get(sourceOid);
      if (source === undefined) continue;
      for (const ability of source.abilities) {
        if (ability.kind === 'static' && ability.modification.kind === 'protectionFromChosenColor') {
          const chosenColor = lookupObject(state.objects, sourceOid)?.chosenColors?.[0];
          if (chosenColor === undefined) continue;
          const self = current(sourceOid);
          if (self === undefined) continue;
          const already = self.keywordAbilities.some(
            (k) => k.kind === 'protection' && k.quality.kind === 'color' && k.quality.color === chosenColor,
          );
          if (!already) {
            write(sourceOid, {
              ...self,
              keywordAbilities: [
                ...self.keywordAbilities,
                { kind: 'protection', quality: { kind: 'color', color: chosenColor } },
              ],
            });
          }
          continue;
        }
        if (ability.kind !== 'static' || ability.modification.kind !== 'removeKeywordAbility') continue;
        const targetKw = ability.modification.keywordAbility;
        for (const oid of battlefield) {
          const traits = current(oid);
          if (traits === undefined || !traits.cardTypes.includes('creature')) continue;
          if (ability.scope === 'creaturesOpponentsControl' && traits.controller === source.controller) {
            continue;
          }
          if (ability.scope === 'creaturesYouControl' && traits.controller !== source.controller) {
            continue;
          }
          if (!traits.keywordAbilities.some((k) => k.kind === targetKw)) continue;
          write(oid, {
            ...traits,
            keywordAbilities: traits.keywordAbilities.filter((k) => k.kind !== targetKw),
          });
        }
      }
      for (const ability of source.abilities) {
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'skeletonsAndOtherZombiesGetPlusOneAndDeathtouch'
        ) {
          for (const oid of battlefield) {
            const traits = current(oid);
            if (
              traits === undefined ||
              traits.controller !== source.controller ||
              !traits.cardTypes.includes('creature')
            ) {
              continue;
            }
            if (
              !traits.subtypes.includes('Skeleton') &&
              !(oid !== sourceOid && traits.subtypes.includes('Zombie'))
            ) {
              continue;
            }
            if (!traits.keywords.includes('deathtouch')) {
              write(oid, { ...traits, keywords: [...traits.keywords, 'deathtouch'] });
            }
          }
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'commanderCreaturesYouControlGetPlusTwoAndHaste'
        ) {
          for (const oid of battlefield) {
            const traits = current(oid);
            if (
              traits === undefined ||
              traits.controller !== source.controller ||
              !traits.cardTypes.includes('creature') ||
              state.commander?.cards.includes(oid) !== true
            ) {
              continue;
            }
            if (!traits.keywords.includes('haste')) {
              write(oid, { ...traits, keywords: [...traits.keywords, 'haste'] });
            }
          }
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'allCreaturesDoubleStrikeAndAttackEachCombat'
        ) {
          for (const oid of battlefield) {
            const traits = current(oid);
            if (traits === undefined || !traits.cardTypes.includes('creature')) continue;
            if (!traits.keywordAbilities.some((k) => k.kind === 'doubleStrike')) {
              write(oid, {
                ...traits,
                keywordAbilities: [...traits.keywordAbilities, { kind: 'doubleStrike' }],
              });
            }
          }
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'selfIndestructibleIfControlTwoOtherMerfolk'
        ) {
          const otherMerfolkCount = battlefield.filter((oid) => {
            if (oid === sourceOid) return false;
            const traits = current(oid);
            return (
              traits !== undefined &&
              traits.controller === source.controller &&
              (traits.subtypes.includes('Merfolk') ||
                traits.keywordAbilities.some((k) => k.kind === 'changeling'))
            );
          }).length;
          if (otherMerfolkCount >= 2) {
            const selfTraits = current(sourceOid);
            if (
              selfTraits !== undefined &&
              !selfTraits.keywordAbilities.some((k) => k.kind === 'indestructible')
            ) {
              write(sourceOid, {
                ...selfTraits,
                keywordAbilities: [...selfTraits.keywordAbilities, { kind: 'indestructible' }],
              });
            }
          }
          continue;
        }
        if (ability.kind === 'staticPlayerRule' && ability.rule === 'otherMerfolkYouControlHaveWardOne') {
          for (const oid of battlefield) {
            if (oid === sourceOid) continue;
            const traits = current(oid);
            if (
              traits === undefined ||
              traits.controller !== source.controller ||
              (!traits.subtypes.includes('Merfolk') &&
                !traits.keywordAbilities.some((k) => k.kind === 'changeling'))
            ) {
              continue;
            }
            const hasWardOne = traits.keywordAbilities.some(
              (k) =>
                k.kind === 'ward' &&
                k.mana !== undefined &&
                k.mana.generic === 1 &&
                k.mana.W === 0 &&
                k.mana.U === 0 &&
                k.mana.B === 0 &&
                k.mana.R === 0 &&
                k.mana.G === 0,
            );
            if (!hasWardOne) {
              write(oid, {
                ...traits,
                keywordAbilities: [
                  ...traits.keywordAbilities,
                  {
                    kind: 'ward',
                    mana: { generic: 1, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
                  },
                ],
              });
            }
          }
          continue;
        }
        if (ability.kind === 'staticPlayerRule' && ability.rule === 'hearthhullStationEightTier') {
          if (counterCount(objectAt(state, sourceOid).counters, 'charge') >= 8) {
            const selfTraits = current(sourceOid);
            if (selfTraits !== undefined) {
              const nextKeywords = [...selfTraits.keywords];
              for (const kw of ['flying', 'vigilance', 'haste'] as const) {
                if (!nextKeywords.includes(kw)) nextKeywords.push(kw);
              }
              const landSacTrigger: Ability = {
                kind: 'triggered',
                condition: 'structured',
                event: {
                  kind: 'sacrifices',
                  subject: { controller: 'you', filter: { cardTypes: ['land'] } },
                },
                effects: [
                  {
                    kind: 'loseLife',
                    amount: 2,
                    target: { kind: 'noTarget' },
                    players: 'eachOpponent',
                  },
                ],
              };
              write(sourceOid, {
                ...selfTraits,
                keywords: nextKeywords,
                abilities: [...selfTraits.abilities, landSacTrigger],
              });
            }
          }
          continue;
        }
        if (ability.kind === 'staticPlayerRule' && ability.rule === 'explorationBroodshipStationEightTier') {
          if (counterCount(objectAt(state, sourceOid).counters, 'charge') >= 8) {
            const selfTraits = current(sourceOid);
            if (selfTraits !== undefined && !selfTraits.keywords.includes('flying')) {
              write(sourceOid, { ...selfTraits, keywords: [...selfTraits.keywords, 'flying'] });
            }
          }
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'controlledCreaturesWithDivinityCounterHaveIndestructible'
        ) {
          for (const oid of battlefield) {
            const traits = current(oid);
            if (
              traits === undefined ||
              traits.controller !== source.controller ||
              !traits.cardTypes.includes('creature')
            ) {
              continue;
            }
            const targetObj = objectAt(state, oid);
            if (counterCount(targetObj.counters, 'divinity') <= 0) continue;
            if (!traits.keywordAbilities.some((k) => k.kind === 'indestructible')) {
              write(oid, {
                ...traits,
                keywordAbilities: [...traits.keywordAbilities, { kind: 'indestructible' }],
              });
            }
          }
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'kaitoAnimatedNinjaHexproofDuringYourTurn'
        ) {
          const sourceObj = objectAt(state, sourceOid);
          if (state.turn.active === source.controller && counterCount(sourceObj.counters, 'loyalty') >= 1) {
            const traits = current(sourceOid);
            if (traits !== undefined && !traits.keywordAbilities.some((k) => k.kind === 'hexproof')) {
              write(sourceOid, {
                ...traits,
                keywordAbilities: [...traits.keywordAbilities, { kind: 'hexproof' as const }],
              });
            }
          }
          continue;
        }
        if (ability.kind === 'staticPlayerRule' && ability.rule === 'keenEyedCuratorFourExiledTypesBuff') {
          const sourceObj = objectAt(state, sourceOid);
          const types = new Set<string>();
          for (const ref of sourceObj.linkedExile ?? []) {
            const exiled = lookupObject(state.objects, ref.oid);
            if (exiled?.zone === 'exile' && exiled.linkedExileId === ref.linkId) {
              for (const t of printedCardTypes(exiled.card)) types.add(t);
            }
          }
          if (types.size >= 4) {
            const traits = current(sourceOid);
            if (traits !== undefined && !traits.keywords.includes('trample')) {
              write(sourceOid, { ...traits, keywords: [...traits.keywords, 'trample'] });
            }
          }
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'plusOneCounterCreaturesHaveLinkedExileActivatedAbilities'
        ) {
          const sourceObj = objectAt(state, sourceOid);
          const granted = (sourceObj.linkedExile ?? []).flatMap((ref) => {
            const exiled = lookupObject(state.objects, ref.oid);
            if (exiled?.zone !== 'exile' || exiled.linkedExileId !== ref.linkId) return [];
            if (exiled.card.kind !== 'creature') return [];
            return exiled.card.abilities.filter((a) => a.kind === 'activated');
          });
          if (granted.length > 0) {
            for (const oid of battlefield) {
              const traits = current(oid);
              if (
                traits === undefined ||
                traits.controller !== source.controller ||
                !traits.cardTypes.includes('creature')
              ) {
                continue;
              }
              const targetObj = objectAt(state, oid);
              if (counterCount(targetObj.counters, 'plusOnePlusOne') <= 0) continue;
              write(oid, { ...traits, abilities: [...traits.abilities, ...granted] });
            }
          }
          continue;
        }
        if (ability.kind !== 'staticPlayerRule' || ability.rule !== 'equipmentYouControlHaveEquipZero') {
          continue;
        }
        const artifactCount = battlefield.filter((oid) => {
          const t = current(oid);
          return t !== undefined && t.controller === source.controller && t.cardTypes.includes('artifact');
        }).length;
        if (artifactCount < 3) continue;
        for (const oid of battlefield) {
          const traits = current(oid);
          if (
            traits === undefined ||
            traits.controller !== source.controller ||
            !traits.subtypes.includes('Equipment')
          ) {
            continue;
          }
          const updatedAbilities = traits.abilities.map((a) =>
            a.kind === 'activated' && a.attach !== undefined
              ? { ...a, cost: { ...a.cost, mana: ZERO_MANA_COST } }
              : a,
          );
          write(oid, { ...traits, abilities: updatedAbilities });
        }
      }
    }
    // CR 113.6m / Anger: while in a player's graveyard and that player controls a Mountain, their creatures have haste.
    for (const seat of [0, 1] as const) {
      const hasGraveyardHaste = state.players[seat].graveyard.some((gyOid) => {
        const gyObj = lookupObject(state.objects, gyOid);
        return (
          gyObj !== undefined &&
          gyObj.card.abilities.some(
            (ab) => ab.kind === 'staticPlayerRule' && ab.rule === 'graveyardWithMountainCreaturesHaveHaste',
          )
        );
      });
      if (!hasGraveyardHaste) continue;
      const controlsMountain = battlefield.some((oid) => {
        const traits = current(oid);
        return traits !== undefined && traits.controller === seat && traits.subtypes.includes('Mountain');
      });
      if (!controlsMountain) continue;
      for (const oid of battlefield) {
        const traits = current(oid);
        if (traits === undefined || traits.controller !== seat || !traits.cardTypes.includes('creature')) {
          continue;
        }
        if (!traits.keywords.includes('haste')) {
          write(oid, { ...traits, keywords: [...traits.keywords, 'haste'] });
        }
      }
    }
  }

  if (layer === '7c') {
    for (const sourceOid of battlefield) {
      const source = map.get(sourceOid);
      if (source === undefined) continue;
      const sourceObj = objectAt(state, sourceOid);
      for (const ability of source.abilities) {
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'skeletonsAndOtherZombiesGetPlusOneAndDeathtouch'
        ) {
          for (const targetOid of battlefield) {
            const target = current(targetOid);
            if (
              target === undefined ||
              target.controller !== source.controller ||
              !target.cardTypes.includes('creature')
            ) {
              continue;
            }
            if (
              !target.subtypes.includes('Skeleton') &&
              !(targetOid !== sourceOid && target.subtypes.includes('Zombie'))
            ) {
              continue;
            }
            write(targetOid, { ...target, power: target.power + 1, toughness: target.toughness + 1 });
          }
          continue;
        }
        if (ability.kind === 'staticPlayerRule' && ability.rule === 'crownOfConvergenceTopCreatureBuff') {
          const topOid = state.players[source.controller].library[0];
          const topObj = topOid !== undefined ? lookupObject(state.objects, topOid) : undefined;
          if (topObj === undefined || !printedCardTypes(topObj.card).includes('creature')) continue;
          const topColors = 'colors' in topObj.card ? topObj.card.colors : [];
          if (topColors.length === 0) continue;
          for (const targetOid of battlefield) {
            const target = current(targetOid);
            if (target === undefined || target.controller !== source.controller) continue;
            if (!target.cardTypes.includes('creature')) continue;
            if (!target.colors.some((c) => topColors.includes(c))) continue;
            write(targetOid, { ...target, power: target.power + 1, toughness: target.toughness + 1 });
          }
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'commanderCreaturesYouControlGetPlusTwoAndHaste'
        ) {
          for (const targetOid of battlefield) {
            const target = current(targetOid);
            if (
              target === undefined ||
              target.controller !== source.controller ||
              !target.cardTypes.includes('creature') ||
              state.commander?.cards.includes(targetOid) !== true
            ) {
              continue;
            }
            write(targetOid, { ...target, power: target.power + 2, toughness: target.toughness + 2 });
          }
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          (ability.rule === 'warChoosersCreaturesGetPlusThreeZero' ||
            ability.rule === 'peaceChoosersCreaturesGetPlusZeroThree')
        ) {
          const choices = objectAt(state, sourceOid).warOrPeaceByPlayer;
          if (choices !== undefined) {
            const want = ability.rule === 'warChoosersCreaturesGetPlusThreeZero' ? 'war' : 'peace';
            const dp = want === 'war' ? 3 : 0;
            const dt = want === 'peace' ? 3 : 0;
            for (const targetOid of battlefield) {
              const target = current(targetOid);
              if (target === undefined || !target.cardTypes.includes('creature')) continue;
              if (choices[target.controller] !== want) continue;
              write(targetOid, { ...target, power: target.power + dp, toughness: target.toughness + dt });
            }
          }
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'creaturesYouControlGetPlusOneZeroPerAttackThisTurn'
        ) {
          const attackCounts = state.turn.creatureAttackCountsThisTurn;
          if (attackCounts !== undefined) {
            for (const targetOid of battlefield) {
              const target = current(targetOid);
              if (
                target === undefined ||
                target.controller !== source.controller ||
                !target.cardTypes.includes('creature')
              ) {
                continue;
              }
              const times = attackCounts[targetOid] ?? 0;
              if (times <= 0) continue;
              write(targetOid, { ...target, power: target.power + times });
            }
          }
          continue;
        }
        if (
          ability.kind === 'staticPlayerRule' &&
          ability.rule === 'creaturesYouControlPlusOnePerCommanderCast'
        ) {
          const casts = state.commander?.casts[source.controller] ?? 0;
          if (casts <= 0) continue;
          for (const targetOid of battlefield) {
            const target = current(targetOid);
            if (target === undefined || target.controller !== source.controller) continue;
            if (!target.cardTypes.includes('creature')) continue;
            write(targetOid, {
              ...target,
              power: target.power + casts,
              toughness: target.toughness + casts,
            });
          }
          continue;
        }
        if (ability.kind === 'staticPlayerRule' && ability.rule === 'keenEyedCuratorFourExiledTypesBuff') {
          const sourceObj = objectAt(state, sourceOid);
          const types = new Set<string>();
          for (const ref of sourceObj.linkedExile ?? []) {
            const exiled = lookupObject(state.objects, ref.oid);
            if (exiled?.zone === 'exile' && exiled.linkedExileId === ref.linkId) {
              for (const t of printedCardTypes(exiled.card)) types.add(t);
            }
          }
          if (types.size >= 4) {
            const target = current(sourceOid);
            if (target !== undefined) {
              write(sourceOid, { ...target, power: target.power + 4, toughness: target.toughness + 4 });
            }
          }
          continue;
        }
        if (ability.kind !== 'static') continue;
        if (ability.modification.kind === 'statBonusFromLinkedExile') {
          let addP = 0;
          let addT = 0;
          for (const ref of sourceObj.linkedExile ?? []) {
            const exiled = lookupObject(state.objects, ref.oid);
            if (
              exiled?.zone === 'exile' &&
              exiled.linkedExileId === ref.linkId &&
              exiled.card.kind === 'creature'
            ) {
              addP += exiled.card.power;
              addT += exiled.card.toughness;
            }
          }
          if (addP === 0 && addT === 0) continue;
          const self = current(sourceOid);
          if (self !== undefined) {
            write(sourceOid, { ...self, power: self.power + addP, toughness: self.toughness + addT });
          }
        }
        if (ability.modification.kind === 'statBonusOfChosenColor') {
          const chosenColor = sourceObj.chosenColors?.[0];
          if (chosenColor === undefined) continue;
          const dp = ability.modification.power;
          const dt = ability.modification.toughness;
          const allCreatures = ability.scope === 'allCreatures';
          for (const oid of battlefield) {
            const traits = current(oid);
            if (
              traits === undefined ||
              (!allCreatures && traits.controller !== source.controller) ||
              !traits.cardTypes.includes('creature') ||
              !traits.colors.includes(chosenColor)
            ) {
              continue;
            }
            write(oid, { ...traits, power: traits.power + dp, toughness: traits.toughness + dt });
          }
        }
        if (ability.modification.kind === 'dynamicSelfStatBonus') {
          const self = current(sourceOid);
          if (self !== undefined && self.cardTypes.includes('creature')) {
            const seat = state.players[source.controller];
            const delta =
              ability.modification.basis === 'minusControllerLife'
                ? -seat.life
                : ability.modification.basis === 'controlledColors'
                  ? (() => {
                      const seen = new Set<'W' | 'U' | 'B' | 'R' | 'G'>();
                      for (const oid of battlefield) {
                        const traits = current(oid);
                        if (traits === undefined || traits.controller !== source.controller) continue;
                        for (const c of traits.colors) seen.add(c);
                      }
                      return seen.size;
                    })()
                  : ability.modification.basis === 'minusFourPerCardInHand'
                    ? -4 * seat.hand.length
                    : ability.modification.basis === 'plusOnePerOtherFlyingCreature'
                      ? battlefield.filter((oid) => {
                          if (oid === sourceOid) return false;
                          const traits = current(oid);
                          return (
                            traits !== undefined &&
                            traits.cardTypes.includes('creature') &&
                            traits.keywords.includes('flying')
                          );
                        }).length
                      : seat.pool.G;
            if (delta !== 0) {
              write(sourceOid, {
                ...self,
                power: self.power + delta,
                toughness: self.toughness + delta,
              });
            }
          }
        }
        if (ability.modification.kind === 'eachLandGetsPlusTwoWhileCreature') {
          for (const oid of battlefield) {
            const traits = current(oid);
            if (
              traits !== undefined &&
              traits.cardTypes.includes('land') &&
              traits.cardTypes.includes('creature')
            ) {
              write(oid, { ...traits, power: traits.power + 2, toughness: traits.toughness + 2 });
            }
          }
        }
        if (ability.modification.kind === 'enchantedFlameKinBuff') {
          const enchanted = battlefield.some((cand) => {
            const cObj = objectAt(state, cand);
            const cTraits = map.get(cand);
            return cObj.attachedTo === sourceOid && cTraits?.subtypes.includes('Aura') === true;
          });
          if (enchanted) {
            const self = current(sourceOid);
            if (self !== undefined && self.cardTypes.includes('creature')) {
              write(sourceOid, { ...self, power: self.power + 2, toughness: self.toughness + 2 });
            }
          }
        }
        if (
          ability.modification.kind === 'hellbentGobhobblerBuff' &&
          state.players[source.controller].hand.length === 0
        ) {
          const self = current(sourceOid);
          if (self !== undefined && self.cardTypes.includes('creature')) {
            write(sourceOid, { ...self, power: self.power + 1 });
          }
        }
        if (ability.modification.kind === 'eachLegendaryCreatureGetsBonusPerOther') {
          const dp = ability.modification.power;
          const dt = ability.modification.toughness;
          const legendaryCreatures = battlefield.filter((oid) => {
            const traits = current(oid);
            return (
              traits !== undefined &&
              traits.controller === source.controller &&
              traits.cardTypes.includes('creature') &&
              traits.supertypes.includes('legendary')
            );
          });
          const others = Math.max(0, legendaryCreatures.length - 1);
          if (others > 0) {
            for (const oid of legendaryCreatures) {
              const traits = current(oid);
              if (traits === undefined) continue;
              write(oid, {
                ...traits,
                power: traits.power + dp * others,
                toughness: traits.toughness + dt * others,
              });
            }
          }
        }
      }
      // Bestow `statBonusPerCreaturesAndAurasYouControl` (Eidolon of Countless Battles):
      // modifies self while a creature and enchanted creature while an Aura.
      const sourceCard = sourceObj.copiableCard ?? sourceObj.faceCard ?? sourceObj.card;
      if (sourceCard.kind === 'creature' && sourceCard.bestow !== undefined) {
        const mod = sourceCard.bestow.modifications.find(
          (m) => m.kind === 'statBonusPerCreaturesAndAurasYouControl',
        );
        if (mod !== undefined && mod.kind === 'statBonusPerCreaturesAndAurasYouControl') {
          const count = battlefield.reduce((acc, oid) => {
            const t = current(oid);
            if (t === undefined || t.controller !== source.controller) return acc;
            let add = 0;
            if (t.cardTypes.includes('creature')) add += 1;
            if (t.subtypes.includes('Aura')) add += 1;
            return acc + add;
          }, 0);
          if (count > 0) {
            const recipientOid = sourceObj.attachedTo ?? sourceOid;
            const target = current(recipientOid);
            if (target !== undefined && target.cardTypes.includes('creature')) {
              write(recipientOid, {
                ...target,
                power: target.power + mod.power * count,
                toughness: target.toughness + mod.toughness * count,
              });
            }
          }
        }
      }
    }
  }

  return next ?? map;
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

function copySnapshotCard(card: Card, transformedOriginal: boolean): Card {
  return transformedOriginal && 'manaCost' in card ? { ...card, manaCost: ZERO_MANA_COST } : card;
}

export function copySnapshotOf(state: GameState, oid: ObjectId): Card {
  const object = objectAt(state, oid);
  const transformedOriginal =
    object.zone === 'battlefield' &&
    object.faceCard !== undefined &&
    object.copiableCard === undefined &&
    (hasTransformBackFace(object.card) ||
      (object.card.kind === 'battle' && object.card.backFace !== undefined)) &&
    !deriveLayers(state).applications.some(
      ({ effect, affected }) => effect.kind === 'copy' && affected.includes(oid),
    );
  return copySnapshotCard(copiableValuesOf(state, oid), transformedOriginal);
}

/**
 * The object's current characteristics.
 *
 * Continuous effects apply to permanents on the battlefield (CR 611.2c), so
 * anything in another zone reports its printed values. That is also what makes
 * a pumped creature that leaves the battlefield lose the pump.
 */
interface Wave20kBattlefieldGlobals {
  readonly prerogativeParity: 'odd' | 'even' | undefined;
  readonly maxCreatureManaValue: number | undefined;
}

const WAVE20K_GLOBALS_CACHE = new WeakMap<GameState, Wave20kBattlefieldGlobals>();
const CHARACTERISTICS_CACHE = new WeakMap<GameState, Map<ObjectId, Characteristics>>();

function wave20kBattlefieldGlobals(state: GameState): Wave20kBattlefieldGlobals {
  const cached = WAVE20K_GLOBALS_CACHE.get(state);
  if (cached !== undefined) return cached;
  let hasFavor = false;
  let prerogativeParity: 'odd' | 'even' | undefined;
  for (const bfOid of state.battlefield) {
    const bfObj = lookupObject(state.objects, bfOid);
    if (bfObj === undefined) continue;
    const bfCard = copiableCardOf(bfObj);
    for (const ab of bfCard.abilities) {
      if (ab.kind !== 'staticGameRule') continue;
      if (ab.rule === 'greatestManaValueCreaturesHaveProtectionFromEachColor') hasFavor = true;
      if (ab.rule === 'oddEvenParityHaste' && bfObj.chosenParity !== undefined) {
        prerogativeParity = bfObj.chosenParity;
      }
    }
  }
  let maxCreatureManaValue: number | undefined;
  if (hasFavor) {
    let maxMv = -1;
    for (const bfOid of state.battlefield) {
      const bfObj = lookupObject(state.objects, bfOid);
      if (bfObj === undefined) continue;
      const bfCard = copiableCardOf(bfObj);
      if (bfCard.kind === 'creature') {
        const mv = cardManaValue(bfCard);
        if (mv > maxMv) maxMv = mv;
      }
    }
    if (maxMv >= 0) maxCreatureManaValue = maxMv;
  }
  const computed: Wave20kBattlefieldGlobals = { prerogativeParity, maxCreatureManaValue };
  WAVE20K_GLOBALS_CACHE.set(state, computed);
  return computed;
}

function applyWave20kRulesToCharacteristics(
  state: GameState,
  object: GameObject,
  base: Characteristics,
): Characteristics {
  if (object.zone !== 'battlefield') return base;
  let result = base;
  // Makeshift Mannequin: while a creature carries its mannequin counter, targeting it triggers sacrifice.
  if (
    object.fragileWhenTargetedCounter !== undefined &&
    counterCount(object.counters, object.fragileWhenTargetedCounter) > 0
  ) {
    result = {
      ...result,
      abilities: [
        ...result.abilities,
        {
          kind: 'triggered',
          condition: 'selfBecomesTarget',
          effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfPermanent' } }],
        },
      ],
    };
  }
  // Aquitect's Will: while a land carries its flood counter, it is an additional basic land type.
  if (
    object.grantLandTypeWhileCounter !== undefined &&
    counterCount(object.counters, object.grantLandTypeWhileCounter.counter) > 0 &&
    !result.subtypes.includes(object.grantLandTypeWhileCounter.landType)
  ) {
    result = { ...result, subtypes: [...result.subtypes, object.grantLandTypeWhileCounter.landType] };
  }
  // Cairn Wanderer: gains keywords present on any creature card in any graveyard.
  const hasGyKeywords = result.abilities.some(
    (ab) => ab.kind === 'staticGameRule' && ab.rule === 'graveyardCreatureKeywordsOnSelf',
  );
  if (hasGyKeywords) {
    const gyOids = [...state.players[0].graveyard, ...state.players[1].graveyard];
    const addedKw = new Set<Keyword>(result.keywords);
    const addedKa: KeywordAbility[] = [...result.keywordAbilities];
    const hasKa = (k: KeywordAbility['kind']) => addedKa.some((a) => a.kind === k);
    for (const gyOid of gyOids) {
      const gyObj = lookupObject(state.objects, gyOid);
      if (gyObj?.card.kind !== 'creature') continue;
      for (const kw of gyObj.card.keywords) {
        if (
          kw === 'flying' ||
          kw === 'firstStrike' ||
          kw === 'deathtouch' ||
          kw === 'haste' ||
          kw === 'lifelink' ||
          kw === 'reach' ||
          kw === 'trample' ||
          kw === 'vigilance'
        ) {
          addedKw.add(kw);
        }
      }
      for (const ka of gyObj.card.keywordAbilities ?? []) {
        if (
          (ka.kind === 'fear' ||
            ka.kind === 'doubleStrike' ||
            ka.kind === 'shroud' ||
            ka.kind === 'landwalk' ||
            ka.kind === 'protection') &&
          !hasKa(ka.kind)
        ) {
          addedKa.push(ka);
        }
      }
    }
    if (addedKw.size !== result.keywords.length || addedKa.length !== result.keywordAbilities.length) {
      result = { ...result, keywords: [...addedKw], keywordAbilities: addedKa };
    }
  }
  // Check global battlefield game rules only when a creature is being read.
  if (isCreatureCharacteristics(result)) {
    const { prerogativeParity, maxCreatureManaValue } = wave20kBattlefieldGlobals(state);
    if (prerogativeParity !== undefined) {
      const mv = cardManaValue(copiableCardOf(object));
      const matches = prerogativeParity === 'even' ? mv % 2 === 0 : mv % 2 === 1;
      if (matches && !result.keywords.includes('haste')) {
        result = { ...result, keywords: [...result.keywords, 'haste'] };
      }
    }
    if (
      maxCreatureManaValue !== undefined &&
      cardManaValue(copiableCardOf(object)) === maxCreatureManaValue
    ) {
      const proAll: KeywordAbility[] = COLORS.map((color) => ({
        kind: 'protection' as const,
        quality: { kind: 'color' as const, color },
      }));
      result = { ...result, keywordAbilities: [...result.keywordAbilities, ...proAll] };
    }
  }
  return result;
}

export function characteristicsOf(state: GameState, oid: ObjectId): Characteristics {
  let byOid = CHARACTERISTICS_CACHE.get(state);
  const cached = byOid?.get(oid);
  if (cached !== undefined) return cached;
  const object = objectAt(state, oid);
  const card = copiableCardOf(object);
  const baseComputed =
    object.zone !== 'battlefield' && card.kind === 'creature'
      ? evaluateOffBattlefieldPowerToughness(state, object, derivedCharacteristics(state))
      : applyWave20kRulesToCharacteristics(
          state,
          object,
          canSkipLayerWalk(state) && card.characteristicPowerToughness === undefined
            ? withCounterContribution(object, printedCharacteristics(object))
            : (derivedCharacteristics(state).get(oid) ?? printedCharacteristics(object)),
        );
  const extraOffBattlefieldColors = object.zone !== 'battlefield' ? paintersServantAddedColors(state) : [];
  const missingOffBattlefieldColors =
    extraOffBattlefieldColors.length === 0
      ? []
      : extraOffBattlefieldColors.filter((c) => !baseComputed.colors.includes(c));
  const computed =
    missingOffBattlefieldColors.length === 0
      ? baseComputed
      : { ...baseComputed, colors: [...baseComputed.colors, ...missingOffBattlefieldColors] };
  if (byOid === undefined) {
    byOid = new Map();
    CHARACTERISTICS_CACHE.set(state, byOid);
  }
  byOid.set(oid, computed);
  return computed;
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
    object.zone !== 'battlefield' ||
    (canSkipLayerWalk(state) &&
      object.fragileWhenTargetedCounter === undefined &&
      object.mutatedCards === undefined)
      ? copiableCardOf(object).abilities
      : characteristicsOf(state, oid).abilities;
  if (object.zone === 'graveyard') {
    const card = copiableCardOf(object);
    return card.kind === 'creature' &&
      card.characteristicPowerToughness === undefined &&
      card.power >= 1 &&
      state.battlefield.some(
        (source) =>
          controllerOf(state, source) === object.owner &&
          abilitiesOf(state, source).some(
            (ability) =>
              ability.kind === 'staticGameRule' && ability.rule === 'graveyardCreatureCardsHaveScavenge',
          ),
      )
      ? [...printed, scavengeAbility(card.manaCost, card.power)]
      : printed;
  }
  const withLinkedAbilities = printed.some(
    (ability) =>
      ability.kind === 'static' && ability.modification.kind === 'hasActivatedAbilitiesOfLinkedExile',
  )
    ? [
        ...printed,
        ...(object.linkedExile ?? []).flatMap((reference): readonly Ability[] => {
          const linked = lookupObject(state.objects, reference.oid);
          if (linked?.zone !== 'exile' || linked.linkedExileId !== reference.linkId) return [];
          return linked.card.abilities.filter((ability) => ability.kind === 'activated');
        }),
      ]
    : printed;
  if (object.zone !== 'battlefield') return withLinkedAbilities;

  const grantedFromEmblems = state.emblems.flatMap((emblem): readonly Ability[] => {
    if ('grantsManaAbility' in emblem.spec) {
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
    }
    if ('grantsTapDamageAbility' in emblem.spec) {
      const grant = emblem.spec.grantsTapDamageAbility;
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
        printedSourceReference: 'thisLand',
        effects: [{ kind: 'dealDamage', amount: grant.amount, target: { kind: 'anyTarget' } }],
      };
      return [ability];
    }
    return [];
  });
  const hasNecroticOoze = printed.some(
    (ability) =>
      ability.kind === 'static' &&
      ability.modification.kind === 'gainsActivatedAbilitiesFromAllGraveyardCreatures',
  );
  const graveyardActivated: readonly Ability[] = hasNecroticOoze
    ? ([0, 1] as const).flatMap((seat) =>
        state.players[seat].graveyard.flatMap((gyOid) => {
          const gyObj = lookupObject(state.objects, gyOid);
          if (gyObj === undefined) return [];
          const gyCard = copiableCardOf(gyObj);
          if (gyCard.kind !== 'creature') return [];
          return gyCard.abilities.filter((ab): ab is ActivatedAbility => ab.kind === 'activated');
        }),
      )
    : [];

  const granted = [...grantedFromEmblems, ...graveyardActivated];
  return granted.length === 0 ? withLinkedAbilities : [...withLinkedAbilities, ...granted];
}

/** Whether a layer-6 effect prohibits activating this permanent's abilities. */
export function activatedAbilitiesProhibited(state: GameState, oid: ObjectId): boolean {
  return characteristicsOf(state, oid).activatedAbilitiesProhibited;
}

export function nonManaActivatedAbilitiesProhibited(state: GameState, oid: ObjectId): boolean {
  return characteristicsOf(state, oid).nonManaActivatedAbilitiesProhibited;
}

/** One current ability slot, using layers on the battlefield and LKI elsewhere. */
export function currentAbilityAt(state: GameState, oid: ObjectId, index: number): Ability | undefined {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) return undefined;
  return object.zone === 'battlefield' || object.zone === 'graveyard'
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
  if (
    kind === 'defender' &&
    (state.turn.lostKeywordsUntilEndOfTurn ?? []).some(
      (entry) =>
        entry.oid === oid &&
        entry.incarnation === (objectAt(state, oid).incarnation ?? 0) &&
        entry.keyword === 'defender',
    )
  ) {
    return false;
  }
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
  const added = [...counterKeywords(object.counters), ...suspendHaste(object, printed.controller)].filter(
    (keyword) => !printed.keywords.includes(keyword),
  );
  const addIndestructible =
    (object.counters.indestructible ?? 0) > 0 &&
    !printed.keywordAbilities.some((ka) => ka.kind === 'indestructible');
  if (delta.power === 0 && delta.toughness === 0 && added.length === 0 && !addIndestructible) return printed;
  return {
    ...printed,
    power: printed.power + delta.power,
    toughness: printed.toughness + delta.toughness,
    keywords: [...printed.keywords, ...added],
    ...(addIndestructible
      ? { keywordAbilities: [...printed.keywordAbilities, { kind: 'indestructible' as const }] }
      : {}),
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
  if (
    canSkipLayerWalk(state) &&
    card.characteristicPowerToughness === undefined &&
    (card.kind !== 'planeswalker' || card.offBattlefieldCreature === undefined)
  ) {
    return (card.kind === 'creature' ? card.power : 0) + counterDelta(state, oid).power;
  }
  return characteristicsOf(state, oid).power;
}

export function toughnessOf(state: GameState, oid: ObjectId): number {
  const card = copiableCardOf(objectAt(state, oid));
  if (
    canSkipLayerWalk(state) &&
    card.characteristicPowerToughness === undefined &&
    (card.kind !== 'planeswalker' || card.offBattlefieldCreature === undefined)
  ) {
    return (card.kind === 'creature' ? card.toughness : 0) + counterDelta(state, oid).toughness;
  }
  return characteristicsOf(state, oid).toughness;
}

export function hasKeyword(state: GameState, oid: ObjectId, keyword: Keyword): boolean {
  if (
    (state.turn.lostKeywordsUntilEndOfTurn ?? []).some(
      (entry) =>
        entry.oid === oid &&
        entry.incarnation === (objectAt(state, oid).incarnation ?? 0) &&
        entry.keyword === keyword,
    )
  ) {
    return false;
  }
  if (canSkipLayerWalk(state)) {
    const object = objectAt(state, oid);
    if (copiableCardOf(object).keywords.includes(keyword)) return true;
    // Layer 6 from a counter or suspend/dash haste. Without this the short circuit
    // would answer a different question from the walk it stands in for.
    return (
      object.zone === 'battlefield' &&
      (counterKeywords(object.counters).includes(keyword) ||
        (keyword === 'haste' && (object.dashed === true || object.suspendHasteFor === object.controller)))
    );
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
  const object = objectAt(state, oid);
  if (object.bestowed === true) return isCreatureCharacteristics(characteristicsOf(state, oid));
  const card = copiableCardOf(object);
  if (canSkipLayerWalk(state) && (card.kind !== 'planeswalker' || card.offBattlefieldCreature === undefined))
    return card.kind === 'creature';
  return isCreatureCharacteristics(characteristicsOf(state, oid));
}

/** Does the permanent currently have this card type (layer 4)? */
export function hasCardType(state: GameState, oid: ObjectId, kind: CardKind): boolean {
  const object = objectAt(state, oid);
  if (object.bestowed === true) return characteristicsOf(state, oid).cardTypes.includes(kind);
  const card = copiableCardOf(object);
  if (
    canSkipLayerWalk(state) &&
    (card.kind !== 'planeswalker' || card.offBattlefieldCreature === undefined)
  ) {
    // The short circuit has to answer the same question the walk does, and an
    // artifact creature is the one card that makes `card.kind` a worse answer
    // than `printedCharacteristics`: its type line reads "Artifact Creature"
    // and its discriminant reads `creature`. Both read `printedCardTypes`, so
    // this branch and the layer walk cannot disagree about a Juggernaut
    // (`mtg-6y4g`).
    return printedCardTypes(card).includes(kind);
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
  const object = objectAt(state, oid);
  if (object.bestowed === true) return characteristicsOf(state, oid).subtypes.includes(subtype);
  const card = copiableCardOf(object);
  if (
    canSkipLayerWalk(state) &&
    (card.kind !== 'planeswalker' || card.offBattlefieldCreature === undefined)
  ) {
    return printedCardSubtypes(card).includes(subtype);
  }
  return characteristicsOf(state, oid).subtypes.includes(subtype);
}

/**
 * Current colors of an object (CR 613.1e layer 5 on the battlefield; printed
 * values and CR 702.114a Devoid CDA in every zone).
 */
export function colorsOf(state: GameState, oid: ObjectId): readonly Color[] {
  const object = objectAt(state, oid);
  if (object.zone !== 'battlefield' || canSkipLayerWalk(state)) {
    const card = copiableCardOf(object);
    return card.kind !== 'land' && card.devoid === true ? [] : card.colors;
  }
  return characteristicsOf(state, oid).colors;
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
