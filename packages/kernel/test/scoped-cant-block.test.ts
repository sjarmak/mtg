/** A one-turn block restriction over every creature the opponents control (#378). */
import type { Effect } from '@mtg/dsl';
import { beginTrace, canBlock, moveObject, pendingDecision, scenario } from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, lands, MOUNTAIN, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const RAIDER = creature('Test Hollow Raider', 2, 2);
const WALL = creature('Test Gate Warden', 1, 4);
const BRUTE = creature('Test Pit Brute', 3, 3);
const LATECOMER = creature('Test Latecomer', 2, 2);
const HOWL = sorcery(
  'Test Dread Howl',
  [
    {
      kind: 'cantBlockThisTurn',
      target: { kind: 'noTarget' },
      scope: 'permanentsOpponentsControl',
      scopeFilter: { cardTypes: ['creature'] },
    } as unknown as Effect,
  ],
  { generic: 1, R: 1 },
);

describe('cantBlockThisTurn over the opposing board', () => {
  it('stops each opposing creature present at resolution from blocking, and no other', () => {
    const start = scenario({
      battlefield: [
        { card: RAIDER, controller: 0 },
        { card: WALL, controller: 1 },
        { card: BRUTE, controller: 1 },
        ...lands(MOUNTAIN, 2).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[HOWL], [LATECOMER]],
    });
    const raider = oidOf(start.state, RAIDER.name);
    const wall = oidOf(start.state, WALL.name);
    const brute = oidOf(start.state, BRUTE.name);
    let current = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start.state, 0, HOWL.name),
      targets: [null],
    });
    for (let guard = 0; guard < 12 && current.state.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'priority') throw new Error('Howl resolution stalled');
      current = apply(current, { type: 'passPriority', player: decision.player });
    }

    expect(
      current.state.turnCombatRules
        .map((rule) => [rule.rule, 'subject' in rule ? rule.subject : undefined])
        .sort(),
    ).toStrictEqual(
      [
        ['cantBlockThisTurn', brute],
        ['cantBlockThisTurn', wall],
      ].sort(),
    );
    expect(canBlock(current.state, wall, raider)).toBe(false);
    expect(canBlock(current.state, brute, raider)).toBe(false);

    const late = handOidOf(current.state, 1, LATECOMER.name);
    const arrived = moveObject(beginTrace(current.state), late, 'battlefield');
    expect(canBlock(arrived.state, late, raider)).toBe(true);
  });
});
