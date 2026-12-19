import { describe, expect, it } from 'vitest';
import { HYBRID_MANA_COLORS, HYBRID_MANA_PAIRS, parseCard, type Color } from '@mtg/dsl';
import {
  getObject,
  legalActions,
  reduce,
  scenario,
  stateFingerprint,
  validateAction,
  type Action,
  type GameState,
} from '@mtg/kernel';

const fundingLand = (color: Color | 'C') =>
  parseCard({
    kind: 'land',
    id: `fund-${color.toLowerCase()}`,
    name: 'Funding Land',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 2 },
    producesMana: [color],
  });

const manaMoves = (state: GameState, oid: string) =>
  legalActions(state).filter(
    (action): action is Extract<Action, { type: 'activateManaAbility' }> =>
      action.type === 'activateManaAbility' && action.oid === oid,
  );

describe('two-color filter land public mana actions', () => {
  it('preserves every pair, input color, ordered allocation and seat through replay', () => {
    for (const pair of HYBRID_MANA_PAIRS) {
      const colors = HYBRID_MANA_COLORS[pair];
      const card = parseCard({
        kind: 'land',
        id: `filter-${pair.replace('/', '').toLowerCase()}`,
        name: 'Filter Land',
        rarity: 'rare',
        set: { code: 'TST', collectorNumber: 1 },
        producesMana: ['C'],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: { hybrid: { [pair]: 1 } }, tapSelf: true },
            effects: [
              { kind: 'addMana', produces: colors, amount: 2, distribution: 'anyCombinationOfColors' },
            ],
          },
        ],
      });
      for (const seat of [0, 1] as const)
        for (const input of colors) {
          const start = scenario({
            active: seat,
            battlefield: [
              { card, controller: seat },
              { card: fundingLand(input), controller: seat },
            ],
          }).state;
          const oid = start.battlefield[0]!;
          const offers = manaMoves(start, oid);
          expect(offers.map((action) => action.color).sort()).toEqual(['C', ...colors].sort());
          for (const offer of offers) {
            expect(validateAction(start, offer)).toBeNull();
            expect(() => reduce(start, offer)).not.toThrow();
          }
          for (const first of colors)
            for (const last of colors) {
              const initial = offers.find((action) => action.color === first)!;
              for (const forged of [
                { ...initial, amount: 1 },
                { ...initial, amount: 2 },
                { ...initial, abilityIndex: 1 },
              ])
                expect(validateAction(start, forged)).not.toBeNull();
              const halfway = reduce(start, initial).state;
              expect(halfway.stack).toEqual([]);
              expect(manaMoves(halfway, oid).map((action) => action.color)).toEqual(colors);
              for (const offer of manaMoves(halfway, oid)) {
                expect(validateAction(halfway, offer)).toBeNull();
                expect(() => reduce(halfway, offer)).not.toThrow();
              }
              expect(
                legalActions(halfway).every(
                  (action) => action.type === 'activateManaAbility' || action.type === 'concede',
                ),
              ).toBe(true);
              for (const outside of ['W', 'U', 'B', 'R', 'G', 'C'] as const) {
                if (colors.includes(outside as Color)) continue;
                expect(validateAction(start, { ...initial, color: outside })).not.toBeNull();
                expect(
                  validateAction(halfway, { type: 'activateManaAbility', player: seat, oid, color: outside }),
                ).not.toBeNull();
              }
              const continuation = manaMoves(halfway, oid).find((action) => action.color === last)!;
              for (const forged of [
                { ...continuation, oid: start.battlefield[1]! },
                { ...continuation, player: (1 - seat) as 0 | 1 },
                { ...continuation, abilityIndex: 0 },
                { ...continuation, amount: 2 },
              ])
                expect(validateAction(halfway, forged)).not.toBeNull();
              const done = reduce(halfway, continuation).state;
              const expected = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
              expected[first]++;
              expected[last]++;
              expect(done.players[seat].pool).toEqual(expected);
              expect(done.pendingManaCombination).toBeUndefined();
              expect(done.stack).toEqual([]);
              expect(getObject(done, oid).tapped).toBe(true);
              expect(getObject(done, start.battlefield[1]!).tapped).toBe(true);
              const replayed = [initial, continuation].reduce(
                (state, action) => reduce(state, action).state,
                start,
              );
              expect(stateFingerprint(replayed)).toBe(stateFingerprint(done));
            }
        }
      for (const funding of [
        undefined,
        'C',
        ...(['W', 'U', 'B', 'R', 'G'] as const).filter((c) => !colors.includes(c)),
      ]) {
        const state = scenario({
          battlefield: [
            { card, controller: 0 },
            ...(funding === undefined
              ? []
              : [{ card: fundingLand(funding as Color | 'C'), controller: 0 as const }]),
          ],
        }).state;
        expect(manaMoves(state, state.battlefield[0]!).map((action) => action.color)).toEqual(['C']);
      }
    }
  }, 120_000);
});
