import { describe, expect, it } from 'vitest';
import { CardSchema, validateCard, type Color } from '@mtg/dsl';
import { scenario } from '@mtg/kernel';
import { selectPrintedByCardFilter } from '../src/zone-filter';

const COLORS: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];

describe('printed colorlessness is independent of type and mana cost', () => {
  it('matches the empty color set across every color subset, type and cost, and composes with OR', () => {
    const records = Array.from({ length: 32 }, (_, mask) =>
      ['artifact', 'creature', 'land'].flatMap((kind) =>
        [{ generic: 3 }, { G: 1 }].map((manaCost, costIndex) => ({
          mask,
          kind,
          card: CardSchema.parse({
            kind,
            id: `color-${mask}-${kind}-${costIndex}`,
            name: `Color ${mask} ${kind} ${costIndex}`,
            rarity: 'common',
            set: { code: 'REF', collectorNumber: mask + 1 },
            colors: COLORS.filter((_, bit) => (mask & (1 << bit)) !== 0),
            ...(kind === 'land' ? { producesMana: ['G'] } : { manaCost }),
            ...(kind === 'creature' ? { power: 2, toughness: 3 } : {}),
          }),
        })),
      ),
    ).flat();
    const state = scenario({ libraries: [records.map((record) => record.card), []] }).state;
    const coloredGeneric = CardSchema.parse({ ...records[0]!.card, colors: ['G'] });
    expect(validateCard(coloredGeneric).some((v) => v.code === 'COLOR_IDENTITY_MISMATCH')).toBe(true);
    const coloredArtifact = CardSchema.parse({ ...coloredGeneric, manaCost: { G: 1 } });
    expect(validateCard(coloredArtifact)).toStrictEqual([]);
    const members = state.players[0].library;
    const wanted = (predicate: (record: (typeof records)[number]) => boolean) =>
      members.filter((_, index) => predicate(records[index]!));
    expect(selectPrintedByCardFilter(state, members, { colorless: true })).toEqual(
      wanted(({ mask }) => mask === 0),
    );
    expect(selectPrintedByCardFilter(state, members, { colorless: true, cardTypes: ['artifact'] })).toEqual(
      wanted(({ mask, kind }) => mask === 0 && kind === 'artifact'),
    );
    expect(
      selectPrintedByCardFilter(state, members, { anyOf: [{ colorless: true }, { colors: ['G'] }] }),
    ).toEqual(wanted(({ mask }) => mask === 0 || (mask & 16) !== 0));
    expect(selectPrintedByCardFilter(state, members, {})).toEqual(members);
    for (let query = 1; query < 32; query++) {
      const colors = COLORS.filter((_, bit) => (query & (1 << bit)) !== 0);
      expect(selectPrintedByCardFilter(state, members, { colors })).toEqual(
        wanted(({ mask }) => (mask & query) !== 0),
      );
    }
  });
});
