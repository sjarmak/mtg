import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { legalActions, lookupObject, pendingDecision, reduce, scenario } from '@mtg/kernel';
import { CYCLOPS } from '../../dsl/test/cyclops-gladiator.test';
import { creature } from './cards';
import { oidOf } from './helpers';

const GLADIATOR = parseCard(CYCLOPS);

function attack(defender: ReturnType<typeof creature>) {
  const start = scenario({
    battlefield: [
      { card: GLADIATOR, controller: 0, summoningSick: false },
      { card: defender, controller: 1 },
    ],
    step: 'declareAttackers',
    active: 0,
  });
  const foe = oidOf(start.state, defender.name);
  const gladiator = oidOf(start.state, 'Cyclops Gladiator');
  const declare = legalActions(start.state).find(
    (a) => a.type === 'declareAttackers' && a.attackers.length === 1,
  );
  if (declare === undefined) throw new Error('no attack');
  let current = reduce(start.state, declare);
  for (let guard = 0; guard < 30; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null) break;
    if (current.state.turn.step !== 'declareAttackers' && current.state.stack.length === 0) break;
    const accept = decision.options.find(
      (a) => (a as { accept?: boolean }).accept !== false && a.type !== 'passPriority',
    );
    const next =
      decision.kind === 'priority'
        ? { type: 'passPriority' as const, player: decision.player }
        : (accept ?? decision.options[0]);
    if (next === undefined) break;
    current = reduce(current.state, next);
  }
  return { state: current.state, foe, gladiator };
}

describe('Cyclops Gladiator in play', () => {
  it('deals its power to the creature, then that creature deals its power back even though it died', () => {
    const { state, foe, gladiator } = attack(creature('Small Foe', 2, 2));
    expect(lookupObject(state.objects, foe)?.zone).not.toBe('battlefield');
    expect(lookupObject(state.objects, gladiator)?.damage).toBe(2);
  });

  it('has the surviving creature deal its own power, not the Gladiator power', () => {
    const { state, foe, gladiator } = attack(creature('Wall Foe', 1, 6));
    expect(lookupObject(state.objects, foe)?.damage).toBe(4);
    expect(lookupObject(state.objects, gladiator)?.damage).toBe(1);
  });
});
