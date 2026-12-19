import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '../src';

const sorcery = (effects: readonly unknown[]) =>
  parseCard({
    kind: 'sorcery',
    id: 'controller-draw-probe',
    name: 'Controller Draw Probe',
    rarity: 'common',
    set: { code: 'REF', collectorNumber: 1 },
    manaCost: { generic: 1, B: 1 },
    colors: ['B'],
    effects,
  });

describe('life gained equal to a prior permanent stays with its printed recipient', () => {
  const gain = (amount: object, target: object) => ({ kind: 'gainLife', amount, target });
  const exile = { kind: 'exileTarget', target: { kind: 'targetCreature' } };
  it('names the controller, you, or the chosen player', () => {
    const power = { kind: 'thatCreaturePower' };
    expect(renderOracleText(sorcery([exile, gain(power, { kind: 'thatCreaturesController' })]))).toBe(
      'Exile target creature. Its controller gains life equal to its power.',
    );
    expect(renderOracleText(sorcery([exile, gain(power, { kind: 'noTarget' })]))).toBe(
      'Exile target creature. You gain life equal to its power.',
    );
    expect(renderOracleText(sorcery([exile, gain(power, { kind: 'targetPlayer' })]))).toBe(
      "Exile target creature. Target player gains life equal to that creature's power.",
    );
  });
});
