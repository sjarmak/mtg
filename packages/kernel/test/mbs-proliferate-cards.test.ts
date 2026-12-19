import { parseCard, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  placeCounters,
  legalActions,
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST, ISLAND } from './cards';
import { oidOf } from './helpers';

const SPHERE = parseCard({
  kind: 'artifact',
  id: 'tst-sphere-of-the-suns',
  name: 'Sphere of the Suns',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 501 },
  manaCost: { generic: 2 },
  colors: [],
  entryReplacement: { kind: 'entersWithCounters', counter: 'charge', count: 3, alsoEntersTapped: true },
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, removeCounter: { counter: 'charge', count: 1 } },
      effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
    },
  ],
} as unknown as CardInput);

const ANATOMIST = parseCard({
  kind: 'creature',
  id: 'tst-vedalken-anatomist',
  name: 'Vedalken Anatomist',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 502 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  subtypes: ['Vedalken', 'Wizard'],
  power: 1,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 2, U: 1 }, tapSelf: true },
      effects: [
        { kind: 'putCounters', counter: 'minusOneMinusOne', count: 1, target: { kind: 'targetCreature' } },
        { kind: 'tapOrUntapPermanent', target: { kind: 'thatCreature' } },
      ],
    },
  ],
} as unknown as CardInput);

const VICTIM = creature('Anatomist Victim', 3, 3);
const SEATS = [0, 1] as const;

function sphereState(player: PlayerId, tapped: boolean, counters: number): GameState {
  const start = scenario({
    active: player,
    battlefield: [{ card: SPHERE, controller: player, tapped }],
  }).state;
  const oid = oidOf(start, SPHERE.name);
  return counters === 0 ? start : placeCounters(beginTrace(start), oid, 'charge', counters).state;
}

function chargeOf(state: GameState, oid: ObjectId): number {
  return counterCount(lookupObject(state.objects, oid)!.counters, 'charge');
}

describe('Sphere of the Suns (enters tapped with three charge counters, tap and remove one for any color)', () => {
  it.each(SEATS)('enters tapped with three charge counters when cast (seat %i)', (player) => {
    const opened = scenario({
      active: player,
      battlefield: [FOREST, FOREST].map((card) => ({ card, controller: player })),
      hands: player === 0 ? [[SPHERE], []] : [[], [SPHERE]],
    });
    let current = opened.state;
    for (const oid of current.battlefield) {
      current = reduce(current, { type: 'activateManaAbility', player, oid, color: 'G' }).state;
    }
    const hand = current.players[player].hand[0]!;
    current = reduce(current, { type: 'castSpell', player, oid: hand, targets: [] }).state;
    for (let guard = 0; guard < 6 && current.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current);
      if (decision?.kind !== 'priority') break;
      current = reduce(current, { type: 'passPriority', player: decision.player }).state;
    }
    const entered = lookupObject(current.objects, hand)!;
    expect(entered.zone).toBe('battlefield');
    expect(entered.tapped).toBe(true);
    expect(chargeOf(current, hand)).toBe(3);
  });

  it.each(SEATS)('offers no mana while it is tapped (seat %i)', (player) => {
    const state = sphereState(player, true, 3);
    expect(legalActions(state).filter((move) => move.type === 'activateManaAbility')).toEqual([]);
  });

  it.each(SEATS)('taps and spends one counter for one mana of the chosen color (seat %i)', (player) => {
    const state = sphereState(player, false, 3);
    const oid = oidOf(state, SPHERE.name);
    const options = legalActions(state).filter(
      (move) => move.type === 'activateManaAbility' && move.oid === oid,
    );
    expect(options.map((move) => (move.type === 'activateManaAbility' ? move.color : null)).sort()).toEqual([
      'B',
      'G',
      'R',
      'U',
      'W',
    ]);
    const red = options.find((move) => move.type === 'activateManaAbility' && move.color === 'R')!;
    const done = reduce(state, red).state;
    expect(lookupObject(done.objects, oid)!.tapped).toBe(true);
    expect(chargeOf(done, oid)).toBe(2);
    expect(done.players[player].pool.R).toBe(1);
  });

  it.each(SEATS)('offers nothing once the last counter is gone (seat %i)', (player) => {
    const state = sphereState(player, false, 0);
    expect(legalActions(state).filter((move) => move.type === 'activateManaAbility')).toEqual([]);
  });
});

describe('Vedalken Anatomist (-1/-1 counter, then tap or untap that creature)', () => {
  function activate(player: PlayerId, victimTapped: boolean) {
    const other: PlayerId = player === 0 ? 1 : 0;
    const start = scenario({
      active: player,
      battlefield: [
        { card: ANATOMIST, controller: player },
        ...[ISLAND, ISLAND, ISLAND].map((card) => ({ card, controller: player })),
        { card: VICTIM, controller: other, tapped: victimTapped },
      ],
    }).state;
    let current = start;
    for (const oid of start.battlefield.filter(
      (id) => lookupObject(start.objects, id)!.card.kind === 'land',
    )) {
      current = reduce(current, { type: 'activateManaAbility', player, oid, color: 'U' }).state;
    }
    const source = oidOf(start, ANATOMIST.name);
    const victim = oidOf(start, VICTIM.name);
    const action = legalActions(current).find(
      (move) =>
        move.type === 'activateAbility' &&
        move.oid === source &&
        move.targets.some((target) => target?.kind === 'permanent' && target.oid === victim),
    );
    if (action === undefined) throw new Error('Anatomist activation missing');
    current = reduce(current, action).state;
    for (let guard = 0; guard < 4; guard += 1) {
      const decision = pendingDecision(current);
      if (decision?.kind !== 'priority') break;
      current = reduce(current, { type: 'passPriority', player: decision.player }).state;
    }
    return { state: current, victim, other };
  }

  it.each(SEATS.flatMap((player) => [false, true].map((tapped) => ({ player, tapped }))))(
    'puts the counter on the target, then asks only the controller what to do with it (seat $player, tapped $tapped)',
    ({ player, tapped }) => {
      const { state, victim } = activate(player, tapped);
      expect(counterCount(lookupObject(state.objects, victim)!.counters, 'minusOneMinusOne')).toBe(1);
      const decision = pendingDecision(state);
      if (decision?.kind !== 'tapOrUntap') throw new Error(`expected tapOrUntap, got ${decision?.kind}`);
      expect(decision.player).toBe(player);
      expect(decision.oid).toBe(victim);
    },
  );

  it.each([
    [false, 'tap', true],
    [false, 'untap', false],
    [true, 'untap', false],
    [true, 'decline', true],
  ] as const)('target tapped=%s, choice %s leaves tapped=%s', (tapped, choice, expected) => {
    const { state, victim } = activate(0, tapped);
    const done = reduce(state, { type: 'chooseTapOrUntap', player: 0, choice }).state;
    expect(lookupObject(done.objects, victim)!.tapped).toBe(expected);
  });

  it('applies the tap or untap to the creature that got the counter, not to the Anatomist', () => {
    const { state, victim } = activate(0, false);
    const anatomist = oidOf(state, ANATOMIST.name);
    const done = reduce(state, { type: 'chooseTapOrUntap', player: 0, choice: 'tap' }).state;
    expect(lookupObject(done.objects, victim)!.tapped).toBe(true);
    expect(lookupObject(done.objects, anatomist)!.tapped).toBe(true);
  });
});
