import { describe, expect, it } from 'vitest';
import { advanceToStep, powerOf, resolveTop, scenario, toughnessOf } from '@mtg/kernel';
import { creature } from './cards';
import { oidOf } from './helpers';

const KRAGMA = creature('Kragma Fixture', 2, 3, {
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfBecomesUntapped',
      printedSourceReference: 'thisCreature',
      effects: [{ kind: 'pumpUntilEndOfTurn', power: 2, toughness: 0, target: { kind: 'selfCreature' } }],
    },
  ],
});
const BYSTANDER = creature('Pump Bystander', 2, 2);

function untapStepResult(tapped: boolean) {
  const start = scenario({
    battlefield: [
      { card: KRAGMA, controller: 0, tapped },
      { card: BYSTANDER, controller: 0, tapped: true },
    ],
    active: 1,
    step: 'end',
  }).state;
  return { start, upkeep: advanceToStep({ state: start, events: [] }, 'upkeep') };
}

describe('Inspired untap pump (CR 603.2)', () => {
  it('gives only its own source +2/+0 once the untap trigger resolves', () => {
    const { start, upkeep } = untapStepResult(true);
    const kragma = oidOf(start, KRAGMA.name);
    expect(powerOf(upkeep.state, kragma)).toBe(2);
    const resolved = resolveTop({ state: upkeep.state, events: [] });
    expect([powerOf(resolved.state, kragma), toughnessOf(resolved.state, kragma)]).toEqual([4, 3]);
    expect(powerOf(resolved.state, oidOf(start, BYSTANDER.name))).toBe(2);
  });

  it('gives nothing when it was already untapped', () => {
    const { start, upkeep } = untapStepResult(false);
    expect(upkeep.state.stack).toHaveLength(0);
    expect(powerOf(upkeep.state, oidOf(start, KRAGMA.name))).toBe(2);
  });
});
