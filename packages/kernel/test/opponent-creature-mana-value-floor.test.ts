import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, validateCard, type CardInput } from '@mtg/dsl';
import {
  eventsOfType,
  getObject,
  legalActions,
  onlyObject,
  reduce,
  reduceAll,
  scenario,
  type PlayerId,
} from '@mtg/kernel';
import { creature, lands } from './cards';
import { controlledBy, withContinuous } from './continuous-helpers';

const target = (extra: Record<string, unknown> = {}) => ({
  kind: 'targetCreatureOpponentControls',
  filter: { minManaValue: 3 },
  ...extra,
});

const spell = (t: unknown): CardInput =>
  ({
    kind: 'instant',
    id: 'tst-opponent-floor',
    name: 'Source',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, B: 1 },
    colors: ['B'],
    effects: [{ kind: 'destroyPermanent', target: t }],
  }) as unknown as CardInput;

const other = (seat: PlayerId): PlayerId => (seat === 0 ? 1 : 0);
const BLACK = parseCard({
  kind: 'land',
  id: 'tst-black-source',
  name: 'Swamp',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  supertypes: ['basic'],
  basicLandType: 'Swamp',
  producesMana: ['B'],
} as unknown as CardInput);

describe('a destroy aimed at a creature an opponent controls with a mana-value floor', () => {
  it('validates the single slot and renders the printed sentence', () => {
    const card = parseCard(spell(target()));
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      'Destroy target creature an opponent controls with mana value 3 or greater.',
    );
  });

  it.each([
    ['a plural count', target({ count: 2 })],
    ['a minimum', target({ count: 2, minimum: 1 })],
    ['any number', target({ anyNumber: true })],
    ['a floor with a cap', target({ filter: { minManaValue: 3, maxManaValue: 5 } })],
    ['an orSelf rider', target({ filter: { minManaValue: 3, orSelf: true } })],
    ['the same floor on you-control', { kind: 'targetCreatureYouControl', filter: { minManaValue: 3 } }],
    ['the same floor on a graveyard card', { kind: 'targetCardInAGraveyard', filter: { minManaValue: 3 } }],
  ])('keeps refusing %s', (_label, t) => {
    expect(safeParseCard(spell(t)).ok).toBe(false);
  });

  it.each([0, 1] as const)(
    'offers only opposing creatures at or above the floor and destroys the chosen one (seat %i)',
    (seat) => {
      const card = parseCard(spell(target()));
      const mk = (name: string, cost: number) => creature(name, 2, 2, { cost: { generic: cost } });
      const state = scenario({
        active: seat,
        battlefield: [
          ...lands(BLACK, 3).map((land) => ({ card: land, controller: seat })),
          { card: mk('Mine Four', 4), controller: seat },
          { card: mk('Theirs Two', 2), controller: other(seat) },
          { card: mk('Theirs Three', 3), controller: other(seat) },
          { card: mk('Theirs Four', 4), controller: other(seat) },
        ],
        hands: seat === 0 ? [[card], []] : [[], [card]],
      }).state;
      const find = (name: string) => state.battlefield.find((id) => getObject(state, id).card.name === name)!;
      const casts = legalActions(state).filter((a) => a.type === 'castSpell');
      const offered = casts.map((a) => (a.type === 'castSpell' ? a.targets[0] : null));
      expect(offered).toHaveLength(2);
      expect(offered).toEqual(
        expect.arrayContaining([
          { kind: 'permanent', oid: find('Theirs Three') },
          { kind: 'permanent', oid: find('Theirs Four') },
        ]),
      );
      const cast = casts.find(
        (a) =>
          a.type === 'castSpell' &&
          a.targets[0]?.kind === 'permanent' &&
          a.targets[0].oid === find('Theirs Three'),
      )!;
      const done = reduceAll(reduce(state, cast).state, [
        { type: 'passPriority', player: seat },
        { type: 'passPriority', player: other(seat) },
      ]);
      expect(getObject(done.state, find('Theirs Three')).zone).toBe('graveyard');
      for (const name of ['Theirs Two', 'Theirs Four', 'Mine Four'])
        expect(getObject(done.state, find(name)).zone).toBe('battlefield');
      expect(eventsOfType(done.events, 'permanentDestroyed')).toHaveLength(1);
    },
  );

  it.each([0, 1] as const)(
    'fizzles when the target changes controller before resolution (seat %i)',
    (seat) => {
      const card = parseCard(spell(target()));
      const state = scenario({
        active: seat,
        battlefield: [
          ...lands(BLACK, 3).map((land) => ({ card: land, controller: seat })),
          { card: creature('Theirs Four', 2, 2, { cost: { generic: 4 } }), controller: other(seat) },
        ],
        hands: seat === 0 ? [[card], []] : [[], [card]],
      }).state;
      const oid = state.battlefield.find((id) => getObject(state, id).card.name === 'Theirs Four')!;
      const cast = legalActions(state).find((a) => a.type === 'castSpell')!;
      const stolen = withContinuous(reduce(state, cast).state, [controlledBy(onlyObject(oid), seat)]);
      const done = reduceAll(stolen, [
        { type: 'passPriority', player: seat },
        { type: 'passPriority', player: other(seat) },
      ]);
      expect(getObject(done.state, oid).zone).toBe('battlefield');
      expect(eventsOfType(done.events, 'spellFizzled')).toHaveLength(1);
    },
  );

  it('property: every mana value 0..6 is offered exactly when it reaches the floor', () => {
    let checked = 0;
    for (const seat of [0, 1] as const)
      for (let floor = 1; floor <= 4; floor += 1)
        for (let value = 0; value <= 6; value += 1) {
          const card = parseCard(spell(target({ filter: { minManaValue: floor } })));
          const state = scenario({
            active: seat,
            battlefield: [
              ...lands(BLACK, 3).map((land) => ({ card: land, controller: seat })),
              { card: creature('Theirs', 2, 2, { cost: { generic: value } }), controller: other(seat) },
            ],
            hands: seat === 0 ? [[card], []] : [[], [card]],
          }).state;
          const offered = legalActions(state).filter((a) => a.type === 'castSpell');
          expect(offered.length, `${seat} ${floor} ${value}`).toBe(value >= floor ? 1 : 0);
          checked += 1;
        }
    expect(checked).toBe(56);
  });
});
