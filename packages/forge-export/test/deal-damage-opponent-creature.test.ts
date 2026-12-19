import { describe, expect, it } from 'vitest';
import { mustTranspile, spell } from './helpers';

function lineFor(target: object): string {
  const line = mustTranspile(spell('Burn Probe', [{ kind: 'dealDamage', amount: 2, target } as never]))
    .split('\n')
    .find((text) => text.startsWith('A:'));
  if (line === undefined) throw new Error('no A: line');
  return line;
}

describe('dealDamage aimed at a creature an opponent controls', () => {
  it('writes DealDamage with the exact damaged-and-opposing selector', () => {
    const line = lineFor({
      kind: 'targetCreatureOpponentControls',
      filter: { wasDealtDamageThisTurn: true },
    });
    expect(line).toContain('SP$ DealDamage');
    expect(line).toContain('ValidTgts$ Creature.wasDealtDamageThisTurn+OppCtrl');
    expect(line).toContain('NumDmg$ 2');
  });

  it('writes the bare selector without a filter', () => {
    const line = lineFor({ kind: 'targetCreatureOpponentControls' });
    expect(line).toContain('ValidTgts$ Creature.OppCtrl');
    expect(line).not.toContain('wasDealtDamageThisTurn');
    expect(line).toContain('NumDmg$ 2');
  });
});
