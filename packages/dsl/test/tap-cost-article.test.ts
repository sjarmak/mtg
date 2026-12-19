import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '../src';

const creature = (tapMatching: object) =>
  parseCard({
    kind: 'creature',
    id: 'tap-cost-probe',
    name: 'Tap Cost Probe',
    rarity: 'common',
    set: { code: 'REF', collectorNumber: 1 },
    colors: [],
    manaCost: { generic: 1 },
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapMatching },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });

describe('tap-untapped-permanents cost article', () => {
  it.each([
    [{ count: 1, filter: { cardTypes: ['creature'] } }, 'Tap an untapped creature you control: Draw a card.'],
    [{ count: 1, filter: { subtypes: ['Wizard'] } }, 'Tap an untapped Wizard you control: Draw a card.'],
    [{ count: 1, filter: { subtypes: ['Vampire'] } }, 'Tap an untapped Vampire you control: Draw a card.'],
    [
      { count: 2, filter: { cardTypes: ['creature'] } },
      'Tap two untapped creatures you control: Draw a card.',
    ],
    [{ count: 5, filter: { subtypes: ['Vampire'] } }, 'Tap five untapped Vampires you control: Draw a card.'],
  ])('renders %j', (tap, line) => {
    expect(renderOracleText(creature(tap))).toBe(line);
  });
});
