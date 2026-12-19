import { describe, expect, it } from 'vitest';
import { battleCryAbility, parseCard } from '@mtg/dsl';
import { legalActions, powerOf, reduce, reduceAll, scenario, type GameState } from '@mtg/kernel';
import { creature } from './cards';
import { oidOf } from './helpers';

const CRIER = parseCard({
  kind: 'creature',
  id: 'tst-crier',
  name: 'Crier',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { R: 1 },
  colors: ['R'],
  power: 2,
  toughness: 2,
  abilities: [battleCryAbility()],
} as never);

function attackWith(names: readonly string[]): GameState {
  const start = scenario({
    battlefield: [
      { card: CRIER, controller: 0, summoningSick: false },
      { card: creature('Ally', 2, 2), controller: 0, summoningSick: false },
      { card: creature('Idle', 2, 2), controller: 0, summoningSick: false },
      { card: creature('Foe', 3, 3), controller: 1, summoningSick: false },
    ],
    step: 'declareAttackers',
    active: 0,
  });
  const attackers = names.map((name) => oidOf(start.state, name));
  const declare = legalActions(start.state).find(
    (action) =>
      action.type === 'declareAttackers' &&
      action.attackers.length === attackers.length &&
      attackers.every((oid) => action.attackers.some((attack) => attack.oid === oid)),
  );
  if (declare === undefined) throw new Error('no matching attack declaration');
  const declared = reduce(start.state, declare);
  return reduceAll(declared.state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]).state;
}

describe('battle cry in play', () => {
  it('gives each other attacking creature +1/+0 and leaves the crier and non-attackers alone', () => {
    const state = attackWith(['Crier', 'Ally']);
    expect(powerOf(state, oidOf(state, 'Ally'))).toBe(3);
    expect(powerOf(state, oidOf(state, 'Crier'))).toBe(2);
    expect(powerOf(state, oidOf(state, 'Idle'))).toBe(2);
    expect(powerOf(state, oidOf(state, 'Foe'))).toBe(3);
  });

  it('pumps nothing when the crier attacks alone', () => {
    const state = attackWith(['Crier']);
    expect(powerOf(state, oidOf(state, 'Crier'))).toBe(2);
  });
});
