import { describe, expect, it } from 'vitest';
import { isCastable, parseCard } from '@mtg/dsl';
import { beginTrace, effectiveManaCost, eventsOfType, legalActions, moveObject, scenario } from '@mtg/kernel';
import { apply, handOidOf, oidOf } from './helpers';
import { lands, MOUNTAIN } from './cards';
import { controlledBy, onlyObject, withContinuous } from './continuous-helpers';

const BASE = { rarity: 'common', set: { code: 'TST', collectorNumber: 1 } };
function reducer() {
  return parseCard({
    ...BASE,
    kind: 'planeswalker',
    id: 'colorless-cost-walker',
    name: 'Colorless Cost Walker',
    manaCost: { generic: 6 },
    subtypes: ['Test'],
    startingLoyalty: 4,
    costReduction: { amount: 2, cardType: null, colorless: true },
    abilities: [
      {
        kind: 'activated',
        loyaltyCost: 1,
        cost: { mana: {} },
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

describe('the exact colorless spell cost reduction', () => {
  it('follows control changes and expires on source departure without reducing colored spells', () => {
    for (const original of [0, 1] as const) {
      const next = original === 0 ? 1 : 0;
      const source = reducer();
      const start = scenario({ battlefield: [{ card: source, controller: original }] });
      const oid = oidOf(start.state, source.name);
      const transferred = withContinuous(start.state, [controlledBy(onlyObject(oid), next)]);
      for (const colored of [false, true]) {
        const spell = parseCard({
          ...BASE,
          kind: 'creature',
          id: 'transfer-subject',
          name: 'Transfer Subject',
          power: 1,
          toughness: 1,
          colors: colored ? ['R'] : [],
          manaCost: { generic: 5, ...(colored ? { R: 1 } : {}) },
        });
        if (!isCastable(spell)) throw new Error('uncastable fixture');
        expect(effectiveManaCost(start.state, original, spell).generic).toBe(colored ? 5 : 3);
        expect(effectiveManaCost(transferred, original, spell).generic).toBe(5);
        expect(effectiveManaCost(transferred, next, spell).generic).toBe(colored ? 5 : 3);
        const departed = moveObject(beginTrace(transferred), oid, 'graveyard');
        expect(effectiveManaCost(departed.state, next, spell).generic).toBe(5);
      }
    }
  });

  it('uses actual spell color for artifact and nonartifact casts, floors generic and leaves pips intact', () => {
    for (const seat of [0, 1] as const)
      for (const artifact of [false, true])
        for (const colored of [false, true])
          for (const generic of [1, 2, 3, 5]) {
            const card = parseCard({
              ...BASE,
              kind: 'creature',
              id: 'cost-subject',
              name: 'Cost Subject',
              power: 1,
              toughness: 2,
              artifact,
              colors: colored ? ['R'] : [],
              manaCost: { generic, ...(colored ? { R: 1 } : {}) },
            });
            if (!isCastable(card)) throw new Error('cost subject is not castable');
            const expected = colored ? generic : Math.max(0, generic - 2);
            const start = scenario({
              active: seat,
              hands: seat === 0 ? [[card], []] : [[], [card]],
              battlefield: [
                { card: reducer(), controller: seat },
                ...lands(MOUNTAIN, expected + (colored ? 1 : 0)).map((land) => ({
                  card: land,
                  controller: seat,
                })),
              ],
            });
            const cost = effectiveManaCost(start.state, seat, card);
            expect(cost.generic).toBe(expected);
            expect(cost.R).toBe(colored ? 1 : 0);
            const cast = legalActions(start.state).find(
              (action) =>
                action.type === 'castSpell' && action.oid === handOidOf(start.state, seat, card.name),
            );
            expect(cast).toBeDefined();
            const done = apply(start, cast!);
            expect(eventsOfType(done.events, 'spellCast')).toHaveLength(1);
            expect(done.state.players[seat].pool).toEqual(start.state.players[seat].pool);
          }
  });
});
