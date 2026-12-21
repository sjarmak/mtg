import {
  cardManaValue,
  isManaAbility,
  isStaticManaProduces,
  manaValue,
  ZERO_MANA_COST,
  type ActivatedAbility,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import type { Action } from './actions';
import { attachEquipmentByEffect } from './attach';
import { NO_COUNTERS } from './continuous';
import { abilityObjectId, objectId, type ObjectId, type PlayerId } from './ids';
import { abilitiesOf, controllerOf, hasKeyword, hasSubtype, isCreatureObject } from './layers';
import { availableMana, executePayment, planPayment } from './mana';
import { activateManaSource } from './mana-ability';
import { nextBelow } from './rng';
import { hasQuickEmblem } from './quick-emblems';
import { discardFromHand } from './scry';
import type {
  GameObject,
  GameState,
  ManaColor,
  PendingCardCopyCast,
  PendingFreeCast,
  StackEntry,
} from './state';
import { emit, putObject, withState, type Trace } from './trace';
import { withTurn } from './turn';
import { createCopiedToken, tryObject } from './zones';

type MomirActivation = Extract<Action, { type: 'activateMomir' }>;
type JhoiraActivation = Extract<Action, { type: 'activateJhoira' }>;
export type JhoiraSpellKind = 'instant' | 'sorcery';

export const MOMIR_AVATAR_NAME = 'Momir Vig, Simic Visionary Avatar';
export const JHOIRA_AVATAR_NAME = 'Jhoira of the Ghitu Avatar';
export const STONEHEWER_AVATAR_NAME = 'Stonehewer Giant Avatar';

export const momirAvatarId = (player: PlayerId): ObjectId => `avatar-${String(player)}`;
export const jhoiraAvatarId = (player: PlayerId): ObjectId => `avatar-jhoira-${String(player)}`;
export const stonehewerAvatarId = (player: PlayerId): ObjectId => `avatar-stonehewer-${String(player)}`;

export const JHOIRA_ACTIVATION_MANA = 3;
export const JHOIRA_OFFER_COUNT = 3;

const costFor = (x: number) => ({ ...ZERO_MANA_COST, generic: x });

interface TreasureSource {
  readonly oid: ObjectId;
  readonly color: ManaColor;
  readonly abilityIndex: number;
}

function isSimpleTreasureManaAbility(ability: ActivatedAbility): ManaColor | null {
  const { cost, effects } = ability;
  if (!cost.sacrificeSelf || manaValue(cost.mana) !== 0) return null;
  if (
    cost.payLife !== undefined ||
    cost.exileSelf === true ||
    cost.discardSelf === true ||
    cost.exileControlledInstantOrSorcerySpell === true ||
    cost.sacrificeOther !== undefined ||
    cost.sacrificeMatching !== undefined ||
    cost.sacrificeLandSubtypePair !== undefined ||
    cost.tapMatching !== undefined ||
    cost.discard !== undefined ||
    cost.discardFilter !== undefined ||
    cost.discardMatching !== undefined ||
    cost.exileFromGraveyard !== undefined ||
    cost.removeCounter !== undefined ||
    cost.removeCounterFromControlledCreature !== undefined ||
    cost.removeOneOrMoreCounters !== undefined ||
    cost.millSelf !== undefined ||
    cost.payEnergy !== undefined ||
    cost.discardHand === true ||
    cost.returnLandSubtypeToHand !== undefined ||
    cost.putCardFromHandOnTopOfLibrary === true ||
    cost.putCounterOnSelf !== undefined ||
    cost.exertSelf === true ||
    cost.untapSelf === true ||
    cost.snowMana !== undefined ||
    cost.exileCreatureFromGraveyardAndPayManaCost === true ||
    ability.activateOnlyOnceEachTurn === true ||
    ability.activationZone !== undefined ||
    ability.activateOnlyAsSorcery === true ||
    ability.activateOnlyWhileAttacking === true ||
    ability.instantOrSorceryCastThisTurn === true ||
    ability.activateOnlyIfHandSizeAtMost !== undefined ||
    ability.activateOnlyIf !== undefined ||
    ability.loyaltyCost !== undefined
  ) {
    return null;
  }
  const addMana = effects.find((effect) => effect.kind === 'addMana');
  if (addMana === undefined || !isStaticManaProduces(addMana.produces) || addMana.produces.length === 0) {
    return null;
  }
  return addMana.produces.includes('G') ? 'G' : addMana.produces[0]!;
}

function untappedTreasureSources(state: GameState, player: PlayerId): readonly TreasureSource[] {
  const sources: TreasureSource[] = [];
  for (const oid of state.battlefield) {
    const object = tryObject(state, oid);
    if (object === undefined || controllerOf(state, oid) !== player) continue;
    if (!hasSubtype(state, oid, 'Treasure')) continue;
    const sick = isCreatureObject(state, oid) && object.summoningSick && !hasKeyword(state, oid, 'haste');
    const abilities = abilitiesOf(state, oid);
    for (let abilityIndex = 0; abilityIndex < abilities.length; abilityIndex += 1) {
      const ability = abilities[abilityIndex];
      if (ability?.kind !== 'activated' || !isManaAbility(ability)) continue;
      if (ability.cost.tapSelf && (object.tapped || sick)) continue;
      const color = isSimpleTreasureManaAbility(ability);
      if (color === null) continue;
      sources.push({ oid, color, abilityIndex });
      break;
    }
  }
  return sources;
}

function planMomirGenericCost(
  state: GameState,
  player: PlayerId,
  x: number,
): { readonly treasures: readonly TreasureSource[] } | null {
  if (!Number.isSafeInteger(x) || x < 0) return null;
  if (planPayment(state, player, costFor(x)) !== null) return { treasures: [] };
  const treasures = untappedTreasureSources(state, player);
  const maxCrack = Math.min(x, treasures.length);
  for (let count = 1; count <= maxCrack; count += 1) {
    if (planPayment(state, player, costFor(x - count)) !== null) {
      return { treasures: treasures.slice(0, count) };
    }
  }
  return null;
}

function payMomirGenericCost(trace: Trace, player: PlayerId, x: number): Trace {
  const treasurePlan = planMomirGenericCost(trace.state, player, x)!;
  let current = trace;
  for (const source of treasurePlan.treasures) {
    current = activateManaSource(current, player, source.oid, source.color, source.abilityIndex);
  }
  const cost = costFor(x);
  const plan = planPayment(current.state, player, cost)!;
  return executePayment(current, player, cost, plan);
}

export function validateMomir(
  state: GameState,
  action: MomirActivation,
  sorcerySpeed: boolean,
): string | null {
  if (state.momir === undefined || !sorcerySpeed) return 'Momir can only be activated at sorcery speed';
  if (state.momir.lastActivationTurn === state.turn.number)
    return 'Momir has already been activated this turn';
  if (!state.players[action.player].hand.includes(action.discard)) return 'Discard a card from your hand';
  const treasures = untappedTreasureSources(state, action.player);
  if (
    !Number.isSafeInteger(action.x) ||
    action.x < 0 ||
    action.x > availableMana(state, action.player) + treasures.length ||
    planMomirGenericCost(state, action.player, action.x) === null
  )
    return 'Cannot pay the chosen X';
  return null;
}

export function momirOptions(
  state: GameState,
  player: PlayerId,
  sorcerySpeed: boolean,
): readonly MomirActivation[] {
  if (state.momir === undefined || !sorcerySpeed || state.momir.lastActivationTurn === state.turn.number)
    return [];
  const options: MomirActivation[] = [];
  const hand = state.players[player].hand;
  if (hand.length === 0) return options;
  const ceiling = availableMana(state, player) + untappedTreasureSources(state, player).length;
  for (let x = 0; x <= ceiling; x++) {
    if (planMomirGenericCost(state, player, x) === null) continue;
    for (const discard of hand) options.push({ type: 'activateMomir', player, x, discard });
  }
  return options;
}

export function activateMomir(trace: Trace, { player, x, discard }: MomirActivation): Trace {
  const paid = discardFromHand(payMomirGenericCost(trace, player, x), player, [discard], null);
  const { state } = paid;
  const oid = abilityObjectId(state.nextId);
  const source = momirAvatarId(player);
  const entry: StackEntry = {
    oid,
    controller: player,
    targets: [],
    ability: { sourceOid: source, index: 0 },
    momirX: x,
    mode: null,
    x,
    triggerContext: null,
    sourceCharacteristics: null,
  };
  return emit(
    withState(paid, {
      ...state,
      momir: { ...state.momir!, lastActivationTurn: state.turn.number },
      nextId: state.nextId + 1,
      stack: [...state.stack, entry],
    }),
    { type: 'abilityActivated', player, oid, source, index: 0, targets: [], chosenX: x },
  );
}

/** An empty bucket still costs the player mana, a card, and their activation for the turn. */
export function resolveMomir(trace: Trace, player: PlayerId, x: number): Trace {
  const pool = trace.state.momir!.pool;
  const bucket = pool.filter((card) => cardManaValue(card) === x);
  const momirToken = trace.state.momir!.stonehewerPool !== undefined;
  let current = trace;
  if (bucket.length > 0) {
    const [index, rng] = nextBelow(current.state.rng, bucket.length);
    current = createCopiedToken(
      withState(current, { ...current.state, rng }),
      player,
      bucket[index]!,
      momirToken,
    );
  }
  if (x >= 1 && hasQuickEmblem(current.state, 'cascade')) {
    const cascadeBucket = pool.filter((card) => cardManaValue(card) === x - 1);
    if (cascadeBucket.length > 0) {
      const [cascadeIndex, cascadeRng] = nextBelow(current.state.rng, cascadeBucket.length);
      current = createCopiedToken(
        withState(current, { ...current.state, rng: cascadeRng }),
        player,
        cascadeBucket[cascadeIndex]!,
        momirToken,
      );
    }
  }
  return current;
}

export function validateJhoira(
  state: GameState,
  action: JhoiraActivation,
  sorcerySpeed: boolean,
): string | null {
  const pool = state.momir?.jhoiraPool;
  if (pool === undefined || !sorcerySpeed) return 'Jhoira can only be activated at sorcery speed';
  if (state.momir!.jhoiraLastActivationTurn === state.turn.number)
    return 'Jhoira has already been activated this turn';
  if (action.kind !== 'instant' && action.kind !== 'sorcery') return 'Choose instant or sorcery for Jhoira';
  if (!pool.some((card) => card.kind === action.kind)) return `Jhoira pool has no ${action.kind} cards`;
  if (!state.players[action.player].hand.includes(action.discard)) return 'Discard a card from your hand';
  const treasures = untappedTreasureSources(state, action.player);
  if (
    availableMana(state, action.player) + treasures.length < JHOIRA_ACTIVATION_MANA ||
    planMomirGenericCost(state, action.player, JHOIRA_ACTIVATION_MANA) === null
  )
    return 'Cannot pay {3} for Jhoira';
  return null;
}

export function jhoiraOptions(
  state: GameState,
  player: PlayerId,
  sorcerySpeed: boolean,
): readonly JhoiraActivation[] {
  const pool = state.momir?.jhoiraPool;
  if (pool === undefined || !sorcerySpeed || state.momir!.jhoiraLastActivationTurn === state.turn.number) {
    return [];
  }
  const hand = state.players[player].hand;
  if (hand.length === 0) return [];
  const treasures = untappedTreasureSources(state, player);
  if (
    availableMana(state, player) + treasures.length < JHOIRA_ACTIVATION_MANA ||
    planMomirGenericCost(state, player, JHOIRA_ACTIVATION_MANA) === null
  ) {
    return [];
  }
  const kinds: JhoiraSpellKind[] = [];
  if (pool.some((card) => card.kind === 'instant')) kinds.push('instant');
  if (pool.some((card) => card.kind === 'sorcery')) kinds.push('sorcery');
  const options: JhoiraActivation[] = [];
  for (const kind of kinds) {
    for (const discard of hand) {
      options.push({ type: 'activateJhoira', player, kind, discard });
    }
  }
  return options;
}

export function activateJhoira(trace: Trace, { player, kind, discard }: JhoiraActivation): Trace {
  const paid = discardFromHand(
    payMomirGenericCost(trace, player, JHOIRA_ACTIVATION_MANA),
    player,
    [discard],
    null,
  );
  const { state } = paid;
  const oid = abilityObjectId(state.nextId);
  const source = jhoiraAvatarId(player);
  const abilityIndex = kind === 'instant' ? 0 : 1;
  const entry: StackEntry = {
    oid,
    controller: player,
    targets: [],
    ability: { sourceOid: source, index: abilityIndex },
    jhoiraKind: kind,
    mode: null,
    x: null,
    triggerContext: null,
    sourceCharacteristics: null,
  };
  return emit(
    withState(paid, {
      ...state,
      momir: { ...state.momir!, jhoiraLastActivationTurn: state.turn.number },
      nextId: state.nextId + 1,
      stack: [...state.stack, entry],
    }),
    { type: 'abilityActivated', player, oid, source, index: abilityIndex, targets: [], chosenX: null },
  );
}

/**
 * Resolves a Jhoira of the Ghitu Avatar activation: deterministically samples
 * up to 3 distinct cards of `kind` from `jhoiraPool` and pauses on an optional
 * `freeCast` decision so the player or bot may cast one without paying its mana cost.
 */
export function resolveJhoira(trace: Trace, player: PlayerId, kind: JhoiraSpellKind): Trace {
  const pool = trace.state.momir?.jhoiraPool ?? [];
  const remaining = pool.filter((card): card is InstantCard | SorceryCard => card.kind === kind);
  if (remaining.length === 0) return trace;

  let rng = trace.state.rng;
  let state = trace.state;
  const count = Math.min(JHOIRA_OFFER_COUNT, remaining.length);
  const offers: PendingCardCopyCast[] = [];
  for (let i = 0; i < count; i += 1) {
    const [index, nextRng] = nextBelow(rng, remaining.length);
    rng = nextRng;
    const card = remaining.splice(index, 1)[0]!;
    const oid = objectId(state.nextId);
    const offerObject: GameObject = {
      oid,
      card,
      owner: player,
      controller: player,
      zone: 'command',
      token: false,
      tapped: false,
      summoningSick: false,
      damage: 0,
      deathtouched: false,
      counters: NO_COUNTERS,
    };
    state = putObject({ ...state, nextId: state.nextId + 1 }, offerObject);
    offers.push({ oid, incarnation: 0, card });
  }

  const pendingFreeCast: PendingFreeCast = {
    player,
    oid: offers[0]!.oid,
    from: 'command',
    copyCandidates: offers,
    jhoira: { kind, offers },
    optional: true,
    sourceOid: jhoiraAvatarId(player),
    controller: player,
    remaining: [],
    x: null,
    objectToGraveyard: null,
    tally: { exiled: 0, exiledPermanents: 0, damage: 0, lifeLost: 0 },
    deferredTriggers: [],
  };

  return withState(trace, {
    ...withTurn({ ...state, rng }, { priority: null, awaiting: 'freeCast', awaitingPlayer: player }),
    pendingFreeCast,
  });
}

/**
 * Resolves a Stonehewer Giant Avatar trigger: finds a random Equipment from
 * `stonehewerPool` with mana value `<=` the entering creature's mana value,
 * creates a token copy under the creature's controller, and attaches it.
 */
export function resolveStonehewer(
  trace: Trace,
  controller: PlayerId,
  info: NonNullable<StackEntry['stonehewer']>,
): Trace {
  const pool = trace.state.momir?.stonehewerPool ?? [];
  const bucket = pool.filter((card) => cardManaValue(card) <= info.manaValue);
  if (bucket.length === 0) return trace;

  const [index, rng] = nextBelow(trace.state.rng, bucket.length);
  const chosen = bucket[index]!;
  const before = trace.events.length;
  const created = createCopiedToken(withState(trace, { ...trace.state, rng }), controller, chosen);
  const equipmentOid = created.events
    .slice(before)
    .flatMap((event) => (event.type === 'tokenCreated' ? [event.oid] : []))[0];
  if (equipmentOid === undefined) return created;

  const creature = tryObject(created.state, info.creatureOid);
  if (
    creature?.zone !== 'battlefield' ||
    (creature.incarnation ?? 0) !== info.creatureIncarnation ||
    !isCreatureObject(created.state, info.creatureOid)
  ) {
    return created;
  }
  return attachEquipmentByEffect(created, equipmentOid, info.creatureOid);
}
