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
const destroy = { kind: 'destroyPermanent', target: { kind: 'targetCreature' } };
const draw = (count: number) => ({
  kind: 'drawCards',
  count,
  target: { kind: 'thatCreaturesController' },
});

describe('the destroyed creature controller draws', () => {
  it.each([
    [2, 'Destroy target creature. Its controller draws two cards.'],
    [1, 'Destroy target creature. Its controller draws a card.'],
    [3, 'Destroy target creature. Its controller draws three cards.'],
  ])('renders %i', (count, text) => {
    expect(renderOracleText(sorcery([destroy, draw(count)]))).toBe(text);
  });
});
