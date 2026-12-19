import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  createRegenerationShield,
  lookupObject,
  pendingDecision,
  playerOf,
  reduce,
  reduceAll,
  scenario,
} from '@mtg/kernel';
import { rage } from '../../dsl/test/rage-of-purphoros.test';
import { creature, MOUNTAIN } from './cards';
import { oidOf } from './helpers';

const RAGE = parseCard(rage());
const PLAIN_BURN = parseCard(rage({ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }) as never);

function run(card: typeof RAGE, toughness: number, shielded: boolean) {
  const opened = scenario({
    battlefield: [
      ...[1, 2, 3, 4, 5].map(() => ({ card: MOUNTAIN, controller: 0 as const })),
      { card: creature('Target Bear', toughness, toughness), controller: 1 },
    ],
    hands: [[card], []],
  });
  const bear = oidOf(opened.state, 'Target Bear');
  const state = shielded ? createRegenerationShield(beginTrace(opened.state), bear, 1).state : opened.state;
  const cast = reduce(state, {
    type: 'castSpell',
    player: 0,
    oid: playerOf(state, 0).hand[0] ?? '',
    targets: [{ kind: 'permanent', oid: bear }, null, null],
  });
  const after = reduceAll(cast.state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]);
  let settled = after;
  for (let guard = 0; guard < 4 && pendingDecision(settled.state)?.kind === 'scry'; guard += 1) {
    const answer = pendingDecision(settled.state)?.options[0];
    if (answer === undefined) throw new Error('no scry answer offered');
    settled = reduce(settled.state, answer);
  }
  return { state: settled.state, bear };
}

describe('Rage of Purphoros', () => {
  it('kills a regeneration-shielded creature that 4 damage destroys', () => {
    const { state, bear } = run(RAGE, 4, true);
    expect(lookupObject(state.objects, bear)?.zone).toBe('graveyard');
  });

  it('still lets a regeneration shield save the same creature when the rider is absent', () => {
    const { state, bear } = run(PLAIN_BURN, 4, true);
    expect(lookupObject(state.objects, bear)?.zone).toBe('battlefield');
  });

  it('leaves a creature that survives the damage on the battlefield', () => {
    const { state, bear } = run(RAGE, 5, false);
    expect(lookupObject(state.objects, bear)?.zone).toBe('battlefield');
    expect(lookupObject(state.objects, bear)?.damage).toBe(4);
  });
});
