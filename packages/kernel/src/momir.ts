import { cardManaValue, ZERO_MANA_COST, type InstantCard, type SorceryCard } from '@mtg/dsl';
import type { Action } from './actions';
import { attachEquipmentByEffect } from './attach';
import { NO_COUNTERS } from './continuous';
import { abilityObjectId, objectId, type ObjectId, type PlayerId } from './ids';
import { isCreatureObject } from './layers';
import { availableMana, executePayment, planPayment } from './mana';
import { nextBelow } from './rng';
import { discardFromHand } from './scry';
import type { GameObject, GameState, PendingCardCopyCast, PendingFreeCast, StackEntry } from './state';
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
const JHOIRA_COST = costFor(JHOIRA_ACTIVATION_MANA);

export function validateMomir(
  state: GameState,
  action: MomirActivation,
  sorcerySpeed: boolean,
): string | null {
  if (state.momir === undefined || !sorcerySpeed) return 'Momir can only be activated at sorcery speed';
  if (state.momir.lastActivationTurn === state.turn.number)
    return 'Momir has already been activated this turn';
  if (!state.players[action.player].hand.includes(action.discard)) return 'Discard a card from your hand';
  if (
    !Number.isSafeInteger(action.x) ||
    action.x < 0 ||
    action.x > availableMana(state, action.player) ||
    planPayment(state, action.player, costFor(action.x)) === null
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
  const ceiling = availableMana(state, player);
  for (let x = 0; x <= ceiling; x++) {
    if (planPayment(state, player, costFor(x)) === null) continue;
    for (const discard of hand) options.push({ type: 'activateMomir', player, x, discard });
  }
  return options;
}

export function activateMomir(trace: Trace, { player, x, discard }: MomirActivation): Trace {
  const cost = costFor(x);
  const plan = planPayment(trace.state, player, cost)!;
  const paid = discardFromHand(executePayment(trace, player, cost, plan), player, [discard], null);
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
  const bucket = trace.state.momir!.pool.filter((card) => cardManaValue(card) === x);
  if (bucket.length === 0) return trace;
  const [index, rng] = nextBelow(trace.state.rng, bucket.length);
  const momirToken = trace.state.momir!.stonehewerPool !== undefined;
  return createCopiedToken(withState(trace, { ...trace.state, rng }), player, bucket[index]!, momirToken);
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
  if (!pool.some((card) => card.kind === action.kind))
    return `Jhoira pool has no ${action.kind} cards`;
  if (!state.players[action.player].hand.includes(action.discard)) return 'Discard a card from your hand';
  if (
    availableMana(state, action.player) < JHOIRA_ACTIVATION_MANA ||
    planPayment(state, action.player, JHOIRA_COST) === null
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
  if (
    pool === undefined ||
    !sorcerySpeed ||
    state.momir!.jhoiraLastActivationTurn === state.turn.number
  ) {
    return [];
  }
  const hand = state.players[player].hand;
  if (hand.length === 0) return [];
  if (
    availableMana(state, player) < JHOIRA_ACTIVATION_MANA ||
    planPayment(state, player, JHOIRA_COST) === null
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
  const plan = planPayment(trace.state, player, JHOIRA_COST)!;
  const paid = discardFromHand(executePayment(trace, player, JHOIRA_COST, plan), player, [discard], null);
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
  const remaining = pool.filter(
    (card): card is InstantCard | SorceryCard => card.kind === kind,
  );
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
