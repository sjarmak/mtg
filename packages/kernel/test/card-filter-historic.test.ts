import { describe, expect, it } from 'vitest';
import { CardSchema } from '@mtg/dsl';
import { scenario } from '@mtg/kernel';
import { selectPrintedByCardFilter } from '../src/zone-filter';

describe('printed historic selection', () => {
  it('matches artifact OR legendary OR Saga once, across types and all overlaps', () => {
    const records = ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'land'].flatMap((kind) =>
      Array.from({ length: 8 }, (_, mask) => ({
        kind,
        legendary: (mask & 1) !== 0,
        saga: (mask & 2) !== 0,
        artifactCreature: kind === 'creature' && (mask & 4) !== 0,
        card: CardSchema.parse({
          kind,
          id: `historic-${kind}-${mask}`,
          name: `Historic ${kind} ${mask}`,
          rarity: 'common',
          set: { code: 'REF', collectorNumber: mask + 1 },
          colors: [],
          supertypes: (mask & 1) !== 0 ? ['legendary'] : [],
          subtypes: (mask & 2) !== 0 ? ['Saga'] : [],
          ...(kind === 'land' ? { producesMana: ['G'] } : { manaCost: { generic: 2 } }),
          ...(kind === 'creature' ? { power: 2, toughness: 3, artifact: (mask & 4) !== 0 } : {}),
        }),
      })),
    );
    const state = scenario({ libraries: [records.map(({ card }) => card), []] }).state;
    const members = state.players[0].library;
    const historic = (record: (typeof records)[number]) =>
      record.kind === 'artifact' || record.artifactCreature || record.legendary || record.saga;
    const wanted = (predicate: (record: (typeof records)[number]) => boolean) =>
      members.filter((_, index) => predicate(records[index]!));
    expect(selectPrintedByCardFilter(state, members, { historic: true })).toEqual(wanted(historic));
    expect(selectPrintedByCardFilter(state, members, { historic: true, cardTypes: ['land'] })).toEqual(
      wanted((record) => historic(record) && record.kind === 'land'),
    );
    expect(
      selectPrintedByCardFilter(state, members, {
        anyOf: [{ historic: true }, { cardTypes: ['instant'] }],
      }),
    ).toEqual(wanted((record) => historic(record) || record.kind === 'instant'));
    expect(selectPrintedByCardFilter(state, members, {})).toEqual(members);
  });
});
