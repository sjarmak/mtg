import { describe, expect, it } from 'vitest';
import { mana, parseCard, renderOracleText } from '@mtg/dsl';

const cycling = {
  kind: 'activated',
  activationZone: 'hand',
  cost: { mana: mana({ generic: 2 }), discardSelf: true },
  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
};
const land = (abilities: readonly object[]) =>
  parseCard({
    kind: 'land',
    id: 'tst-cycling-land',
    name: 'Cycling Land',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: [],
    producesMana: ['C'],
    abilities,
  });

describe('a land prints cycling after its other activated abilities', () => {
  it('keeps the card order of the other abilities and puts cycling last', () => {
    const draw = {
      kind: 'activated',
      cost: { mana: mana({ generic: 1 }), tapSelf: true },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    };
    const text = renderOracleText(land([cycling, draw]));
    expect(text).toBe(
      '{T}: Add {C}.\n{1}, {T}: Draw a card.\nCycling {2} ({2}, Discard this card: Draw a card.)',
    );
  });

  it('prints a lone cycling ability after the mana line as before', () => {
    expect(renderOracleText(land([cycling]))).toBe(
      '{T}: Add {C}.\nCycling {2} ({2}, Discard this card: Draw a card.)',
    );
  });
});
