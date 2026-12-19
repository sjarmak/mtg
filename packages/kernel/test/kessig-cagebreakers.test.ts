import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { lookupObject, opponentOf, pendingDecision, scenario, type ReduceResult } from '@mtg/kernel';
import { CAGEBREAKERS } from '../../dsl/test/kessig-cagebreakers.test';
import { creature, MOUNTAIN } from './cards';
import { apply, oidOf } from './helpers';

const BREAKER = parseCard(CAGEBREAKERS);

function resolveStack(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 12 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('expected priority');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function attackWith(graveyard: readonly ReturnType<typeof creature>[]) {
  const start = scenario({
    battlefield: [
      { card: BREAKER, controller: 0, summoningSick: false },
      { card: MOUNTAIN, controller: 0 },
    ],
    graveyards: [[...graveyard, MOUNTAIN], []],
    active: 0,
    step: 'declareAttackers',
  });
  const breaker = oidOf(start.state, 'Kessig Cagebreakers');
  return resolveStack(
    apply(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: breaker, defender: opponentOf(0) }],
    }),
  );
}

const wolves = (done: ReduceResult) =>
  done.state.battlefield.filter((oid) => lookupObject(done.state.objects, oid)?.card.name === 'Wolf');

describe('Kessig Cagebreakers in play', () => {
  it('makes one tapped, attacking Wolf per creature card in its controller graveyard, not per other card', () => {
    const done = attackWith([creature('A', 1, 1), creature('B', 1, 1), creature('C', 1, 1)]);
    const found = wolves(done);
    expect(found).toHaveLength(3);
    for (const oid of found) {
      expect(lookupObject(done.state.objects, oid)?.tapped).toBe(true);
      expect(done.state.combat.attacks.find((attack) => attack.oid === oid)?.defender).toBe(opponentOf(0));
    }
    expect(done.state.combat.attacks).toHaveLength(4);
  });

  it('makes none when the graveyard holds no creature card', () => {
    const done = attackWith([]);
    expect(wolves(done)).toHaveLength(0);
    expect(done.state.combat.attacks).toHaveLength(1);
  });
});
