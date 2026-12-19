import { parseCard, type Card } from '@mtg/dsl';
import {
  legalActions,
  type Decision,
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  stateFingerprint,
  type Action,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, instant } from './cards';
import { oidOf } from './helpers';

const VICTIM = creature('Cleanup Victim', 2, 7, { cost: {} });
const DEALER = parseCard({
  kind: 'creature',
  id: 'cleanup-dealer',
  name: 'Cleanup Dealer',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 940 },
  manaCost: {},
  power: 3,
  toughness: 8,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'targetCreature' } }],
    },
  ],
});
const OBSERVER = parseCard({
  kind: 'creature',
  id: 'cleanup-observer',
  name: 'Cleanup Observer',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 941 },
  manaCost: {},
  power: 1,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'opponentDiscardsCard',
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    },
  ],
});
const REMOVAL = instant(
  'Cleanup Removal',
  [
    {
      kind: 'destroyPermanent',
      target: { kind: 'targetCreature', filter: { wasDealtDamageThisTurn: true } },
    },
  ],
  {},
);
const DRAW_TWO = instant(
  'Cleanup Draw Two',
  [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
  {},
);
const SPARE = instant('Cleanup Spare', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {});

function opening(seat: PlayerId, withObserver: boolean, hand: readonly Card[]): GameState {
  const other: PlayerId = seat === 0 ? 1 : 0;
  return scenario({
    seed: `cleanup-priority/${String(seat)}`,
    active: seat,
    turn: 2,
    maximumHandSize: 1,
    hands: seat === 0 ? [hand, []] : [[], hand],
    battlefield: [
      { card: VICTIM, controller: seat },
      { card: DEALER, controller: seat },
      ...(withObserver ? [{ card: OBSERVER, controller: other }] : []),
    ],
  }).state;
}

function step(state: GameState, action: Action): GameState {
  return reduce(state, action).state;
}

function damaged(state: GameState): GameState {
  const victim = oidOf(state, VICTIM.name);
  const wanted = legalActions(state).find(
    (action) =>
      action.type === 'activateAbility' &&
      action.targets?.some((t) => t?.kind === 'permanent' && t.oid === victim),
  );
  if (wanted === undefined) throw new Error('the dealer offered no activation');
  return passAll(step(state, wanted));
}

function passAll(from: GameState): GameState {
  let current = from;
  for (let guard = 0; guard < 6 && current.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current);
    if (decision?.kind !== 'priority') break;
    current = step(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function nextAnswer(decision: Decision): Action {
  if (decision.kind === 'priority') return { type: 'passPriority', player: decision.player };
  const [first] = decision.options;
  if (first === undefined) throw new Error(`no option for ${decision.kind}`);
  return first;
}

function toCleanupDiscard(from: GameState): GameState {
  let current = from;
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = pendingDecision(current);
    if (decision === null) throw new Error('the game ended');
    if (decision.kind === 'discard') return current;
    current = step(current, nextAnswer(decision));
  }
  throw new Error('no cleanup discard');
}

function discardSpare(state: GameState, seat: PlayerId): GameState {
  const spare = state.players[seat].hand.filter(
    (oid) => lookupObject(state.objects, oid)?.card.name === SPARE.name,
  );
  return step(state, { type: 'discard', player: seat, oids: spare });
}

function passBoth(state: GameState): GameState {
  const first = pendingDecision(state);
  if (first?.kind !== 'priority') throw new Error('no priority');
  const once = step(state, { type: 'passPriority', player: first.player });
  const second = pendingDecision(once);
  if (second?.kind !== 'priority') return once;
  return step(once, { type: 'passPriority', player: second.player });
}

const seats = [0, 1] as const;
const victimOf = (state: GameState): ObjectId => oidOf(state, VICTIM.name);

describe('cleanup priority (CR 514.3a)', () => {
  it.each(seats)('a discard trigger holds the turn in cleanup with the damage history (seat %i)', (seat) => {
    const start = toCleanupDiscard(damaged(opening(seat, true, [REMOVAL, SPARE])));
    const turn = start.turn.number;
    const victim = victimOf(start);
    expect(lookupObject(start.objects, victim)?.damage).toBe(1);

    const after = discardSpare(start, seat);
    expect(after.turn.number).toBe(turn);
    expect(after.turn.step).toBe('cleanup');
    expect(after.stack).toHaveLength(1);
    expect(lookupObject(after.objects, victim)?.damage).toBe(0);
    expect(after.turn.damagedThisTurn).toEqual([{ oid: victim, incarnation: 0 }]);
    const decision = pendingDecision(after);
    expect(decision?.kind === 'priority' && decision.player).toBe(seat);
    expect(legalActions(after).some((action) => action.type === 'castSpell')).toBe(true);
  });

  it.each(seats)(
    'the trigger resolves, a second cleanup follows, and the next turn forgets (seat %i)',
    (seat) => {
      const after = discardSpare(toCleanupDiscard(damaged(opening(seat, true, [REMOVAL, SPARE]))), seat);
      const turn = after.turn.number;
      const resolved = passBoth(after);
      expect(resolved.stack).toHaveLength(0);
      expect(resolved.turn.number).toBe(turn);
      expect(resolved.turn.step).toBe('cleanup');
      const next = passBoth(resolved);
      expect(next.turn.number).toBe(turn + 1);
      expect(next.turn.damagedThisTurn ?? []).toEqual([]);
    },
  );

  it.each(seats)('the recipient predicate is castable in cleanup and the cast resolves (seat %i)', (seat) => {
    const after = discardSpare(toCleanupDiscard(damaged(opening(seat, true, [REMOVAL, SPARE]))), seat);
    const victim = victimOf(after);
    const cast = legalActions(after).find(
      (action) =>
        action.type === 'castSpell' &&
        action.targets.some((t) => t?.kind === 'permanent' && t.oid === victim),
    );
    if (cast === undefined) throw new Error('removal was not offered');
    const resolved = passAll(step(after, cast));
    expect(lookupObject(resolved.objects, victim)?.zone).toBe('graveyard');
    expect(resolved.turn.number).toBe(after.turn.number);
  });

  it.each(seats)(
    'a second cleanup asks for a new discard when priority left too many cards (seat %i)',
    (seat) => {
      const start = toCleanupDiscard(damaged(opening(seat, true, [DRAW_TWO, SPARE, REMOVAL])));
      const hand = start.players[seat].hand;
      const keep = hand.filter((oid) => lookupObject(start.objects, oid)?.card.name === DRAW_TWO.name);
      const after = step(start, {
        type: 'discard',
        player: seat,
        oids: hand.filter((oid) => !keep.includes(oid)),
      });
      const cast = legalActions(after).find((action) => action.type === 'castSpell');
      if (cast === undefined) throw new Error('the draw spell was not offered');
      const drawn = passAll(step(after, cast));
      expect(drawn.players[seat].hand.length).toBeGreaterThan(1);
      expect(drawn.turn.number).toBe(after.turn.number);
      const again = passBoth(drawn);
      expect(again.turn.number).toBe(after.turn.number);
      expect(pendingDecision(again)?.kind).toBe('discard');
    },
  );

  it.each(seats)('the ordinary path is unchanged without a trigger (seat %i)', (seat) => {
    const start = toCleanupDiscard(damaged(opening(seat, false, [REMOVAL, SPARE])));
    const after = discardSpare(start, seat);
    expect(after.turn.number).toBe(start.turn.number + 1);
    expect(after.turn.damagedThisTurn ?? []).toEqual([]);
  });

  it.each(seats)('a hand that fits skips the discard and the turn ends directly (seat %i)', (seat) => {
    const start = damaged(opening(seat, true, [REMOVAL]));
    const turn = start.turn.number;
    let current = start;
    for (let guard = 0; guard < 40 && current.turn.number === turn; guard += 1) {
      const decision = pendingDecision(current);
      if (decision === null) throw new Error('the game ended');
      current = step(current, nextAnswer(decision));
    }
    expect(current.turn.number).toBe(turn + 1);
  });

  it('replays deterministically', () => {
    const run = () =>
      passBoth(discardSpare(toCleanupDiscard(damaged(opening(0, true, [REMOVAL, SPARE]))), 0));
    expect(stateFingerprint(run())).toBe(stateFingerprint(run()));
  });
});
