import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  legalActions,
  lookupObject,
  pendingDecision,
  placeCounters,
  playerOf,
  reduce,
  scenario,
  seatState,
  validateAction,
  type Action,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { FOREST, ISLAND, PLAINS, creature } from './cards';
import { oidOf } from './helpers';

function rule(name: string, kind: 'enchantment' | 'creature', ruleName: string): Card {
  const shared = {
    id: `tst-${name.toLowerCase().replace(/ /gu, '-')}`,
    name,
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 900 },
    manaCost: { generic: 2, G: 1 },
    colors: ['G'],
    abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: ruleName }],
  };
  return parseCard(
    (kind === 'creature'
      ? { ...shared, kind, power: 2, toughness: 2 }
      : { ...shared, kind }) as unknown as CardInput,
  );
}

const EXPLORATION = rule('Exploration Probe', 'enchantment', 'playAdditionalLand');
const EXPLORATION_TWO = rule('Second Exploration Probe', 'enchantment', 'playAdditionalLand');
const ORACLE = rule('Oracle Probe', 'creature', 'playLandsFromTopOfLibrary');

const KHALNI = parseCard({
  kind: 'enchantment',
  id: 'tst-khalni-probe',
  name: 'Khalni Probe',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 901 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'controlledLandEnters',
      optional: true,
      effects: [{ kind: 'putCounters', counter: 'quest', count: 1, target: { kind: 'selfPermanent' } }],
    },
    {
      kind: 'activated',
      cost: { mana: {}, sacrificeSelf: true, removeCounter: { counter: 'quest', count: 3 } },
      effects: [
        {
          kind: 'searchLibrary',
          filter: { cardTypes: ['land'], supertypes: ['basic'] },
          count: 2,
          reveal: false,
          destination: 'battlefieldTapped',
        },
      ],
    },
  ],
} as unknown as CardInput);

function plays(state: GameState, player: PlayerId) {
  return legalActions(state).filter((move) => move.type === 'playLand' && move.player === player);
}

function play(state: GameState, player: PlayerId, name: string): GameState {
  const oid = playerOf(state, player).hand.find((id) => lookupObject(state.objects, id)?.card.name === name);
  const move = plays(state, player).find(
    (candidate) => candidate.type === 'playLand' && candidate.oid === oid,
  );
  if (move === undefined) throw new Error(`${name} cannot be played`);
  return reduce(state, move).state;
}

describe.each([0, 1] as const)('additional land plays (seat %i)', (seat) => {
  const other: PlayerId = seat === 0 ? 1 : 0;
  const hand = (lands: Card[]) => (seat === 0 ? [lands, []] : [[], lands]) as [Card[], Card[]];

  it('allows exactly one more land play with one permission and none beyond', () => {
    const start = scenario({
      active: seat,
      battlefield: [{ card: EXPLORATION, controller: seat }],
      hands: hand([FOREST, ISLAND, PLAINS]),
    }).state;
    const first = play(start, seat, 'Forest');
    expect(plays(first, seat).length).toBeGreaterThan(0);
    const second = play(first, seat, 'Island');
    expect(plays(second, seat)).toEqual([]);
    const third = playerOf(second, seat).hand[0] ?? '';
    expect(validateAction(second, { type: 'playLand', player: seat, oid: third })).not.toBeNull();
  });

  it('stacks: two permissions allow a third land, and a permission you do not control allows nothing', () => {
    const two = scenario({
      active: seat,
      battlefield: [
        { card: EXPLORATION, controller: seat },
        { card: EXPLORATION_TWO, controller: seat },
      ],
      hands: hand([FOREST, ISLAND, PLAINS, FOREST]),
    }).state;
    const three = play(play(play(two, seat, 'Forest'), seat, 'Island'), seat, 'Plains');
    expect(plays(three, seat)).toEqual([]);

    const theirs = scenario({
      active: seat,
      battlefield: [{ card: EXPLORATION, controller: other }],
      hands: hand([FOREST, ISLAND]),
    }).state;
    expect(plays(play(theirs, seat, 'Forest'), seat)).toEqual([]);
  });

  it('stops at one land play once the permission leaves', () => {
    const start = scenario({
      active: seat,
      battlefield: [],
      hands: hand([FOREST, ISLAND]),
    }).state;
    expect(plays(play(start, seat, 'Forest'), seat)).toEqual([]);
  });
});

describe.each([0, 1] as const)('playing lands from the top of the library (seat %i)', (seat) => {
  const library = (cards: Card[]) => (seat === 0 ? [cards, []] : [[], cards]) as [Card[], Card[]];

  it('offers a land on top, plays it from the library, and exposes the next card', () => {
    const start = scenario({
      active: seat,
      battlefield: [{ card: ORACLE, controller: seat }],
      libraries: library([FOREST, ISLAND, creature('Next Bear', 2, 2)]),
    }).state;
    const top = playerOf(start, seat).library[0]!;
    const options = plays(start, seat);
    expect(options).toEqual([{ type: 'playLand', player: seat, oid: top }]);
    const after = reduce(start, options[0]!).state;
    expect(lookupObject(after.objects, top)?.zone).toBe('battlefield');
    expect(playerOf(after, seat).library[0]).not.toBe(top);
    expect(plays(after, seat)).toEqual([]);
  });

  it('offers nothing when the top card is not a land or the permission is not yours', () => {
    const bearOnTop = scenario({
      active: seat,
      battlefield: [{ card: ORACLE, controller: seat }],
      libraries: library([creature('Top Bear', 2, 2), FOREST]),
    }).state;
    expect(plays(bearOnTop, seat)).toEqual([]);
    const theirOracle = scenario({
      active: seat,
      battlefield: [{ card: ORACLE, controller: seat === 0 ? 1 : 0 }],
      libraries: library([FOREST, ISLAND]),
    }).state;
    expect(plays(theirOracle, seat)).toEqual([]);
    const second = playerOf(theirOracle, seat).library[1]!;
    expect(validateAction(theirOracle, { type: 'playLand', player: seat, oid: second })).not.toBeNull();
  });

  it('rejects a land that is not on top even with the permission', () => {
    const start = scenario({
      active: seat,
      battlefield: [{ card: ORACLE, controller: seat }],
      libraries: library([FOREST, ISLAND]),
    }).state;
    const second = playerOf(start, seat).library[1]!;
    expect(validateAction(start, { type: 'playLand', player: seat, oid: second })).not.toBeNull();
  });
});

describe.each([0, 1] as const)('legal actions on a seat-projected state (seat %i)', (seat) => {
  const library = (cards: Card[]) => (seat === 0 ? [cards, []] : [[], cards]) as [Card[], Card[]];

  it('enumerates land plays without reading the concealed library top', () => {
    const start = scenario({
      active: seat,
      hands: seat === 0 ? [[FOREST], []] : [[], [FOREST]],
      libraries: library([ISLAND, PLAINS]),
    }).state;
    const projected = seatState(start, seat, 'projection-probe');
    const top = playerOf(projected, seat).library[0]!;
    expect(lookupObject(projected.objects, top)).toBeUndefined();
    const moves = legalActions(projected).filter((move) => move.type === 'playLand');
    expect(moves).toHaveLength(1);
  });
});

function drive(start: GameState, seat: PlayerId): GameState {
  let current = start;
  for (let guard = 0; guard < 60; guard += 1) {
    const decision = pendingDecision(current);
    if (decision === null) break;
    let action: Action | undefined;
    if (decision.kind === 'priority') {
      if (current.stack.length === 0) break;
      action = { type: 'passPriority', player: decision.player };
    } else {
      action =
        decision.options.find((option) => 'accept' in option && option.accept === true) ??
        decision.options[0];
    }
    if (action === undefined) break;
    current = reduce(current, action).state;
  }
  void seat;
  return current;
}

function counters(state: GameState, name: string): number {
  return lookupObject(state.objects, oidOf(state, name))?.counters.quest ?? 0;
}

describe.each([0, 1] as const)('Khalni-style quest enchantment (seat %i)', (seat) => {
  const hand = (cards: Card[]) => (seat === 0 ? [cards, []] : [[], cards]) as [Card[], Card[]];

  it('puts a quest counter on itself when a land of its controller enters and the optional trigger is accepted', () => {
    const start = scenario({
      active: seat,
      battlefield: [{ card: KHALNI, controller: seat }],
      hands: hand([FOREST, ISLAND]),
    }).state;
    const one = drive(play(start, seat, 'Forest'), seat);
    expect(counters(one, 'Khalni Probe')).toBe(1);
  });

  it('refuses to be activated below three counters and fetches two basic lands tapped at three', () => {
    const start = scenario({
      active: seat,
      battlefield: [{ card: KHALNI, controller: seat }],
      hands: hand([FOREST]),
    }).state;
    const source = oidOf(start, 'Khalni Probe');
    const activation = () =>
      legalActions(start).filter((move) => move.type === 'activateAbility' && move.oid === source);
    expect(activation()).toEqual([]);

    const armed = placeCounters(beginTrace(start), source, 'quest', 3).state;
    const options = legalActions(armed).filter(
      (move) => move.type === 'activateAbility' && move.oid === source,
    );
    expect(options.length).toBeGreaterThan(0);
    const done = drive(reduce(armed, options[0]!).state, seat);
    expect(lookupObject(done.objects, source)?.zone).toBe('graveyard');
    const arrived = done.battlefield.filter((oid) => lookupObject(done.objects, oid)?.card.kind === 'land');
    expect(arrived).toHaveLength(2);
    for (const oid of arrived) expect(lookupObject(done.objects, oid)?.tapped).toBe(true);
  });
});
