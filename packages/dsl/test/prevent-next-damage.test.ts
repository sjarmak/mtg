import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '@mtg/dsl';

const spell = (target: unknown, amount = 3) =>
  parseCard({
    kind: 'instant',
    id: 'tst-shield',
    name: 'Test Shield',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { W: 1 },
    colors: ['W'],
    effects: [{ kind: 'preventNextDamage', amount, target }],
  } as never);

describe('preventNextDamage', () => {
  it('prints the fixed-N shield for each recipient', () => {
    expect(renderOracleText(spell({ kind: 'noTarget' }))).toBe(
      'Prevent the next 3 damage that would be dealt to you this turn.',
    );
    expect(renderOracleText(spell({ kind: 'targetCreature' }, 2))).toBe(
      'Prevent the next 2 damage that would be dealt to target creature this turn.',
    );
    expect(renderOracleText(spell({ kind: 'anyTarget' }, 4))).toContain('Prevent the next 4 damage');
  });

  it('refuses a zero amount', () => {
    expect(() => spell({ kind: 'noTarget' }, 0)).toThrow();
  });
});
