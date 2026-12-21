import { describe, expect, it } from 'vitest';
import type { TokenSpec } from '@mtg/dsl';
import type { Action, ReduceResult, Step } from '@mtg/kernel';
import { beginTrace, eventsOfType, lookupObject, moveObject, pendingDecision, scenario } from '@mtg/kernel';
import { instant, MOUNTAIN, sorcery } from './cards';
import { apply, handOidOf } from './helpers';

const GOBLIN: TokenSpec = {
  name: 'Goblin',
  power: 1,
  toughness: 1,
  colors: ['R'],
  subtypes: ['Goblin'],
  keywords: [],
  abilities: [],
};

const SACRIFICE_AT_END = sorcery(
  'Ember Raiders',
  [
    {
      kind: 'createToken',
      count: 2,
      token: GOBLIN,
      delayedDeparture: { when: 'nextEndStep', action: 'sacrifice' },
    },
  ],
  { generic: 1 },
);
const EXILE_AT_END_OF_COMBAT = instant(
  'Phantom Ranks',
  [
    {
      kind: 'createToken',
      count: 2,
      token: GOBLIN,
      delayedDeparture: { when: 'endOfCombat', action: 'exile' },
    },
  ],
  { generic: 1 },
);
const SACRIFICE_AT_END_INSTANT = instant(
  'Late Raiders',
  [
    {
      kind: 'createToken',
      count: 1,
      token: GOBLIN,
      delayedDeparture: { when: 'nextEndStep', action: 'sacrifice' },
    },
  ],
  { generic: 1 },
);
const PLAIN_TOKENS = sorcery('Plain Raiders', [{ kind: 'createToken', count: 1, token: GOBLIN }], {
  generic: 1,
});

function lands() {
  return Array.from({ length: 4 }, () => ({ card: MOUNTAIN, controller: 0 as const }));
}

function passUntilStackEmpty(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 12 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('expected priority');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function cast(from: ReduceResult, name: string): ReduceResult {
  const played = apply(from, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(from.state, 0, name),
    targets: [null],
  } as Action);
  return passUntilStackEmpty(played);
}

function goblins(state: ReduceResult['state']) {
  return state.battlefield.filter((oid) => lookupObject(state.objects, oid)?.card.name === 'Goblin');
}

function passToStep(from: ReduceResult, step: Step): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 40 && current.state.turn.step !== step; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error(`stopped at ${decision?.kind ?? 'nothing'}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

describe('tokens created with a delayed departure', () => {
  it('keeps both tokens through the turn, then sacrifices exactly those tokens when the end step begins', () => {
    const start = scenario({
      battlefield: lands(),
      hands: [[SACRIFICE_AT_END, PLAIN_TOKENS], []],
    });
    let current = cast(start, 'Plain Raiders');
    const bystander = goblins(current.state);
    expect(bystander).toHaveLength(1);
    current = cast(current, 'Ember Raiders');
    const all = goblins(current.state);
    expect(all).toHaveLength(3);
    const created = all.filter((oid) => !bystander.includes(oid));
    expect(created).toHaveLength(2);

    current = passToStep(current, 'postcombatMain');
    expect(goblins(current.state)).toHaveLength(3);

    current = passToStep(current, 'end');
    expect(current.state.stack).toHaveLength(1);
    current = passUntilStackEmpty(current);

    expect(goblins(current.state)).toEqual(bystander);
    const sacrificed = eventsOfType(current.events, 'permanentSacrificed').map((event) => event.oid);
    expect([...sacrificed].sort()).toEqual([...created].sort());
  });

  it('does nothing for a token that already left, and still removes its sibling', () => {
    const start = scenario({ battlefield: lands(), hands: [[SACRIFICE_AT_END], []] });
    let current = cast(start, 'Ember Raiders');
    const [first, second] = goblins(current.state);
    if (first === undefined || second === undefined) throw new Error('two tokens expected');
    const moved = moveObject(beginTrace(current.state), first, 'graveyard');
    current = { state: moved.state, events: [...current.events, ...moved.events] };
    current = passToStep(current, 'end');
    current = passUntilStackEmpty(current);
    const sacrificed = eventsOfType(current.events, 'permanentSacrificed').map((event) => event.oid);
    expect(sacrificed).toEqual([second]);
  });

  it('exiles rather than sacrifices at the beginning of the end of combat step', () => {
    const start = scenario({
      battlefield: lands(),
      hands: [[EXILE_AT_END_OF_COMBAT], []],
      step: 'declareAttackers',
    });
    let current = cast(start, 'Phantom Ranks');
    const created = goblins(current.state);
    expect(created).toHaveLength(2);
    current = passToStep(current, 'endCombat');
    expect(current.state.stack).toHaveLength(1);
    current = passUntilStackEmpty(current);
    expect(goblins(current.state)).toEqual([]);
    expect(eventsOfType(current.events, 'permanentSacrificed')).toEqual([]);
    const exiled = eventsOfType(current.events, 'zoneChanged')
      .filter((event) => event.from === 'battlefield' && event.to === 'exile')
      .map((event) => event.oid);
    expect([...exiled].sort()).toEqual([...created].sort());
  });

  it('waits for the following turn when created during the end step itself', () => {
    const start = scenario({ battlefield: lands(), hands: [[SACRIFICE_AT_END_INSTANT], []] });
    let current = passToStep(start, 'end');
    current = cast(current, 'Late Raiders');
    expect(goblins(current.state)).toHaveLength(1);
    const turn = current.state.turn.number;
    while (current.state.turn.number === turn) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'priority') throw new Error('expected priority');
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    expect(eventsOfType(current.events, 'permanentSacrificed')).toEqual([]);
    expect(goblins(current.state)).toHaveLength(1);
    current = passToStep(current, 'end');
    current = passUntilStackEmpty(current);
    expect(goblins(current.state)).toHaveLength(0);
    expect(eventsOfType(current.events, 'permanentSacrificed')).toHaveLength(1);
  });
});
