import { describe, expect, it } from 'vitest';
import { CardEffectSchema, cardFilterPhrase, renderEffect } from '../src';

const reveal = (extra: object, filter: object = { colorless: true }) =>
  renderEffect(
    CardEffectSchema.parse({
      kind: 'selectFromTopLibrary',
      count: 5,
      filter,
      optional: true,
      reveal: true,
      destination: 'hand',
      rest: 'bottom',
      ...extra,
    }),
    'Probe',
  );

describe('colorless card filter and the printed Then in a top-of-library selection', () => {
  it('prints the colorless reveal with the explicit Then', () => {
    expect(reveal({ printedThenPut: true })).toBe(
      'Look at the top five cards of your library. You may reveal a colorless card from among them and put it into your hand. Then put the rest on the bottom of your library in any order.',
    );
  });

  it('keeps the plain Put wording without the flag, and the colorless word out of colored filters', () => {
    expect(reveal({})).toBe(
      'Look at the top five cards of your library. You may reveal a colorless card from among them and put it into your hand. Put the rest on the bottom of your library in any order.',
    );
    expect(reveal({}, { cardTypes: ['creature', 'land'] })).toContain('a creature or land card');
    expect(reveal({ printedThenPut: true }, { cardTypes: ['creature'] })).toContain('Then put the rest');
  });

  it('prints the colorless adjective in front of the type words', () => {
    expect(cardFilterPhrase({ colorless: true, cardTypes: ['artifact'] } as never)).toBe(
      'a colorless artifact card',
    );
    expect(cardFilterPhrase({ colors: ['G'] })).toBe('a green card');
  });
});

describe('historic card filter', () => {
  const reveal = (filter: object) =>
    renderEffect(
      CardEffectSchema.parse({
        kind: 'selectFromTopLibrary',
        count: 5,
        filter,
        optional: true,
        reveal: true,
        destination: 'hand',
        rest: 'bottom',
      }),
      'Probe',
    );

  it('prints the historic adjective in the singular and plural phrases', () => {
    expect(reveal({ historic: true })).toContain('You may reveal a historic card from among them');
    expect(cardFilterPhrase({ historic: true } as never)).toBe('a historic card');
    expect(cardFilterPhrase({ historic: true, cardTypes: ['creature'] } as never)).toBe(
      'a historic creature card',
    );
    expect(cardFilterPhrase({ cardTypes: ['creature'] })).toBe('a creature card');
  });

  it('prints the historic adjective in a plural search phrase', () => {
    const search = (filter: object) =>
      renderEffect(
        CardEffectSchema.parse({ kind: 'searchLibrary', filter, count: 2, destination: 'hand' }),
        'Probe',
      );
    expect(search({ historic: true })).toContain('up to two historic cards');
    expect(search({ cardTypes: ['creature'] })).toContain('up to two creature cards');
  });
});
