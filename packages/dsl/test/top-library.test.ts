import { describe, expect, it } from 'vitest';
import { CardEffectSchema, parseCard, renderEffect, validateCard } from '@mtg/dsl';

describe('bounded top-library decisions', () => {
  it.each(['top', 'bottom'] as const)(
    'validates and prints %s placement from either graveyard',
    (position) => {
      for (const kind of ['targetCardInYourGraveyard', 'targetCardInAGraveyard'] as const) {
        const effect = { kind: 'putOnLibrary', position, target: { kind } } as const;
        const card = parseCard({
          kind: 'instant',
          id: 'library-return',
          name: 'Library Return',
          set: { code: 'TST', collectorNumber: 1 },
          rarity: 'common',
          manaCost: { G: 1 },
          colors: ['G'],
          effects: [effect],
        });
        expect(validateCard(card)).toEqual([]);
        expect(renderEffect(effect, card.name)).toBe(
          `Put target card from ${kind === 'targetCardInYourGraveyard' ? 'your' : 'a'} graveyard on ${position === 'top' ? 'top' : 'the bottom'} of ${kind === 'targetCardInYourGraveyard' ? 'your' : "its owner's"} library.`,
        );
      }
    },
  );

  it('admits the three hand-authored capabilities without widening the model vocabulary', () => {
    const effects = [
      { kind: 'reorderTopLibrary', count: 5 },
      {
        kind: 'selectFromTopLibrary',
        count: 3,
        filter: { cardTypes: ['instant', 'sorcery'] },
        optional: true,
        reveal: true,
        destination: 'hand',
        rest: 'bottom',
      },
      { kind: 'separateTopLibraryIntoPiles', count: 5 },
    ] as const;

    for (const effect of effects) expect(CardEffectSchema.safeParse(effect).success).toBe(true);
  });

  it('prints exact Index wording', () => {
    expect(renderEffect({ kind: 'reorderTopLibrary', count: 5 }, 'Index')).toBe(
      'Look at the top five cards of your library, then put them back in any order.',
    );
  });
});
