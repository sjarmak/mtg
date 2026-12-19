import { mana, type Card, type KeywordAbility } from '@mtg/dsl';
import { registerStatics } from './abilities';
import type { Action } from './actions';
import { registerCostModifiers } from './cost';
import type { ObjectId, PlayerId } from './ids';
import { characteristicsOf, controllerOf } from './layers';
import { canPay, executePayment, planPayment } from './mana';
import { staticPlayerRuleApplies } from './player-rules';
import { type GameState, type StackEntry } from './state';
import { registerStaticReplacements } from './static-replacements';
import { emit, putObject, withState, type Trace } from './trace';
import { sacrificePermanent } from './destruction';
import { getObject, moveObject, tryObject } from './zones';

export type MorphAbility = Extract<KeywordAbility, { kind: 'morph' }>;

/** CR 702.37a: generic {3} cost to cast a card with morph face down. */
export const MORPH_FACE_DOWN_COST = mana({ generic: 3 });

export function morphAbilityOf(card: Card): MorphAbility | undefined {
  const found = card.keywordAbilities?.find((ability) => ability.kind === 'morph');
  return found?.kind === 'morph' ? found : undefined;
}

export function castMorphError(state: GameState, player: PlayerId, oid: ObjectId): string | null {
  const object = tryObject(state, oid);
  if (object === undefined || object.zone !== 'hand' || object.owner !== player) {
    return 'card is not in your hand';
  }
  if (morphAbilityOf(object.card) === undefined) return 'this card has no morph';
  return canPay(state, player, MORPH_FACE_DOWN_COST) ? null : 'cannot pay {3} to cast face down';
}

export function turnFaceUpError(state: GameState, player: PlayerId, oid: ObjectId): string | null {
  const object = tryObject(state, oid);
  if (object === undefined || object.zone !== 'battlefield') return 'permanent is not on the battlefield';
  if (controllerOf(state, oid) !== player) return 'you do not control that permanent';
  if (object.faceDown !== true) return 'permanent is already face up';
  const ability = morphAbilityOf(object.card);
  if (ability === undefined) return 'this face-down permanent cannot be turned face up for a morph cost';
  if (ability.revealColor !== undefined) {
    const color = ability.revealColor;
    const hasMatch = state.players[player].hand.some((handOid) =>
      getObject(state, handOid).card.colors.includes(color),
    );
    return hasMatch ? null : `no ${color} card in hand to reveal for morph`;
  }
  if (ability.discardSubtype !== undefined) {
    const sub = ability.discardSubtype;
    const hasMatch = state.players[player].hand.some((handOid) =>
      getObject(state, handOid).card.subtypes.includes(sub),
    );
    return hasMatch ? null : `no ${sub} card in hand to discard for morph`;
  }
  if (ability.discardCards !== undefined) {
    return state.players[player].hand.length >= ability.discardCards
      ? null
      : 'not enough cards in hand to discard for morph';
  }
  if (ability.sacrificeSubtype !== undefined) {
    const { subtype, count } = ability.sacrificeSubtype;
    const matches = state.battlefield.filter(
      (cand) =>
        controllerOf(state, cand) === player && characteristicsOf(state, cand).subtypes.includes(subtype),
    );
    return matches.length >= count ? null : `not enough ${subtype} permanents to sacrifice for morph`;
  }
  if (ability.returnSubtypeToHand !== undefined) {
    const { subtype, count } = ability.returnSubtypeToHand;
    const matches = state.battlefield.filter(
      (cand) =>
        controllerOf(state, cand) === player && characteristicsOf(state, cand).subtypes.includes(subtype),
    );
    return matches.length >= count ? null : `not enough ${subtype} permanents to return for morph`;
  }
  return canPay(state, player, ability.cost) ? null : 'cannot pay the morph cost';
}

/** CR 702.37a / CR 708.4: cast a card with morph face down as a 2/2 creature for {3}. */
export function castMorph(trace: Trace, { player, oid }: Extract<Action, { type: 'castMorph' }>): Trace {
  const object = getObject(trace.state, oid);
  const ability = morphAbilityOf(object.card);
  if (ability === undefined) throw new Error('castMorph: card has no morph');
  const plan = planPayment(trace.state, player, MORPH_FACE_DOWN_COST);
  if (plan === null) throw new Error('castMorph: cannot pay {3}');
  const paid = executePayment(trace, player, MORPH_FACE_DOWN_COST, plan);
  const moved = moveObject(paid, oid, 'stack');
  const movedObject = getObject(moved.state, oid);
  const isDisguise = ability.disguise === true;
  const entry: StackEntry = {
    oid,
    ability: null,
    controller: player,
    targets: [],
    targetIncarnations: [],
    triggerContext: null,
    x: null,
    mode: null,
    sourceCharacteristics: null,
    faceDown: true,
  };
  const stackedState: GameState = {
    ...putObject(moved.state, {
      ...movedObject,
      controller: player,
      faceDown: true,
      ...(isDisguise ? { faceDownWard: true as const } : {}),
      castFromHand: true,
    }),
    stack: [...moved.state.stack, entry],
    turn: {
      ...moved.state.turn,
      playersWhoCastSpellThisTurn: moved.state.turn.playersWhoCastSpellThisTurn.includes(player)
        ? moved.state.turn.playersWhoCastSpellThisTurn
        : [...moved.state.turn.playersWhoCastSpellThisTurn, player],
    },
  };
  return emit(withState(moved, stackedState), {
    type: 'spellCast',
    player,
    oid,
    targets: [],
    chosenX: null,
  });
}

/** CR 116.2b / CR 702.37e: special action turning a face-down permanent face up immediately. */
export function turnFaceUp(trace: Trace, { player, oid }: Extract<Action, { type: 'turnFaceUp' }>): Trace {
  const object = getObject(trace.state, oid);
  if (object.faceDown !== true) throw new Error('turnFaceUp: permanent is not face down');
  const ability = morphAbilityOf(object.card);
  if (ability === undefined) throw new Error('turnFaceUp: permanent has no morph');
  let paid = trace;
  if (ability.revealColor !== undefined) {
    const color = ability.revealColor;
    const match = trace.state.players[player].hand.find((handOid) =>
      getObject(trace.state, handOid).card.colors.includes(color),
    );
    if (match === undefined) throw new Error('turnFaceUp: cannot reveal matching card in hand');
    paid = emit(trace, { type: 'handRevealed', player, oids: [match] });
  } else if (ability.discardSubtype !== undefined) {
    const sub = ability.discardSubtype;
    const match = trace.state.players[player].hand.find((handOid) =>
      getObject(trace.state, handOid).card.subtypes.includes(sub),
    );
    if (match === undefined) throw new Error('turnFaceUp: cannot discard matching card');
    paid = moveObject(trace, match, 'graveyard');
  } else if (ability.discardCards !== undefined) {
    const toDiscard = trace.state.players[player].hand.slice(0, ability.discardCards);
    if (toDiscard.length < ability.discardCards) throw new Error('turnFaceUp: not enough cards to discard');
    for (const cardOid of toDiscard) paid = moveObject(paid, cardOid, 'graveyard');
  } else if (ability.sacrificeSubtype !== undefined) {
    const { subtype, count } = ability.sacrificeSubtype;
    const matches = trace.state.battlefield
      .filter(
        (cand) =>
          controllerOf(trace.state, cand) === player &&
          characteristicsOf(trace.state, cand).subtypes.includes(subtype),
      )
      .slice(0, count);
    if (matches.length < count) throw new Error('turnFaceUp: not enough permanents to sacrifice');
    for (const permOid of matches) paid = sacrificePermanent(paid, permOid, player);
  } else if (ability.returnSubtypeToHand !== undefined) {
    const { subtype, count } = ability.returnSubtypeToHand;
    const matches = trace.state.battlefield
      .filter(
        (cand) =>
          controllerOf(trace.state, cand) === player &&
          characteristicsOf(trace.state, cand).subtypes.includes(subtype),
      )
      .slice(0, count);
    if (matches.length < count) throw new Error('turnFaceUp: not enough permanents to return');
    for (const permOid of matches) paid = moveObject(paid, permOid, 'hand');
  } else {
    const plan = planPayment(trace.state, player, ability.cost);
    if (plan === null) throw new Error('turnFaceUp: cannot pay the morph cost');
    paid = executePayment(trace, player, ability.cost, plan);
  }
  const current = getObject(paid.state, oid);
  const { faceDown: _revealed, faceDownWard: _revealedWard, ...rest } = current;
  let revealedState = putObject(paid.state, rest);
  revealedState = registerStaticReplacements(
    registerCostModifiers(registerStatics(revealedState, oid), oid),
    oid,
  );
  let nextTrace = withState(paid, revealedState);
  if (ability.asTurnedFaceUpCounters !== undefined) {
    const bonus = staticPlayerRuleApplies(nextTrace.state, player, 'extraPlusOneCounterOnCreatures') ? 1 : 0;
    const count = ability.asTurnedFaceUpCounters.count + bonus;
    const obj = getObject(nextTrace.state, oid);
    const updated = {
      ...obj,
      counters: {
        ...obj.counters,
        [ability.asTurnedFaceUpCounters.counter]:
          (obj.counters[ability.asTurnedFaceUpCounters.counter] ?? 0) + count,
      },
    };
    nextTrace = emit(withState(nextTrace, putObject(nextTrace.state, updated)), {
      type: 'countersPlaced',
      oid,
      counter: ability.asTurnedFaceUpCounters.counter,
      count,
      by: player,
    });
  }
  return emit(nextTrace, { type: 'turnedFaceUp', oid, controller: player });
}
