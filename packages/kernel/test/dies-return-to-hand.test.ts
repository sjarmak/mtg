import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  moveObject,
  pendingDecision,
  scenario,
  settle,
  lookupObject,
  type ReduceResult,
} from '@mtg/kernel';
import { apply, oidOf } from './helpers';

const STRIDER = parseCard({
  kind: 'creature',
  id: 'mortus-strider-kernel',
  name: 'Mortus Strider',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, U: 1 },
  colors: ['U'],
  subtypes: ['Skeleton'],
  power: 1,
  toughness: 1,
  abilities: [
    { kind: 'triggered', condition: 'selfDies', effects: [{ kind: 'returnDepartedSourceToOwnerHand' }] },
  ],
} as unknown as CardInput);

function pass(current: ReduceResult): ReduceResult {
  const decision = pendingDecision(current.state);
  if (decision?.kind !== 'priority') throw new Error('lost priority');
  return apply(current, { type: 'passPriority', player: decision.player });
}

describe('"When this creature dies, return it to its owner\'s hand" (CR 700.4)', () => {
  it('returns the creature after it dies, and not after it is exiled', () => {
    const opened = scenario({ battlefield: [{ card: STRIDER, controller: 0 }] });
    const oid = oidOf(opened.state, STRIDER.name);
    const dead = settle(moveObject(beginTrace(opened.state), oid, 'graveyard'));
    expect(dead.state.stack).toHaveLength(1);
    const resolved = pass(pass({ state: dead.state, events: dead.events }));
    expect(lookupObject(resolved.state.objects, oid)?.zone).toBe('hand');

    const exiled = settle(moveObject(beginTrace(opened.state), oid, 'exile'));
    expect(exiled.state.stack).toHaveLength(0);
  });
});
