import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { characteristicsOf, pendingDecision, scenario, type ReduceResult } from '@mtg/kernel';
import { creature } from './cards';
import { apply, oidOf } from './helpers';

const SPIDER = parseCard({
  kind: 'creature',
  id: 'tst-netcaster-spider',
  name: 'Netcaster Spider',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 35 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  subtypes: ['Spider'],
  keywords: ['reach'],
  power: 2,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfBlocksCreature',
      blockedCreatureKeyword: 'flying',
      printedSourceReference: 'thisCreature',
      effects: [{ kind: 'pumpUntilEndOfTurn', power: 2, toughness: 0, target: { kind: 'selfCreature' } }],
    },
  ],
} as unknown as CardInput);

const FLYER = creature('Spider Flyer', 1, 1, { keywords: ['flying'] });
const WALKER = creature('Spider Walker', 1, 1);

function resolveAll(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 30 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error(`paused at ${decision?.kind ?? 'none'}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function blockPower(attacker: typeof FLYER): number | undefined {
  const opened = scenario({
    active: 1,
    step: 'declareAttackers',
    battlefield: [
      { card: SPIDER, controller: 0, summoningSick: false },
      { card: attacker, controller: 1, summoningSick: false },
    ],
  });
  let current = apply(opened, {
    type: 'declareAttackers',
    player: 1,
    attackers: [{ oid: oidOf(opened.state, attacker.name), defender: 0 }],
  });
  for (let guard = 0; guard < 10 && pendingDecision(current.state)?.kind !== 'declareBlockers'; guard += 1) {
    current = apply(current, { type: 'passPriority', player: pendingDecision(current.state)!.player });
  }
  current = apply(current, {
    type: 'declareBlockers',
    player: 0,
    blocks: [
      { blocker: oidOf(current.state, 'Netcaster Spider'), attacker: oidOf(current.state, attacker.name) },
    ],
  });
  const resolved = resolveAll(current);
  return characteristicsOf(resolved.state, oidOf(resolved.state, 'Netcaster Spider')).power;
}

describe('Netcaster Spider', () => {
  it('gets +2/+0 when it blocks a creature with flying', () => {
    expect(blockPower(FLYER)).toBe(4);
  });
  it('does not get it when it blocks a creature without flying', () => {
    expect(blockPower(WALKER)).toBe(2);
  });
});
