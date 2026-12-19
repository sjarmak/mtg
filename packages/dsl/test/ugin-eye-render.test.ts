import { describe, expect, it } from 'vitest';
import { renderAbility, renderEffect, renderEffectList, type Ability, type Effect } from '../src/index';

const render = (ability: unknown) =>
  renderAbility(ability as Ability, 'Ugin, Eye of the Storms', 'planeswalker');

const allColors = ['W', 'U', 'B', 'R', 'G'];
const exileColored = {
  kind: 'exileTarget',
  target: { kind: 'targetPermanent', count: 1, filter: { colors: allColors } },
};
const search = {
  kind: 'searchLibrary',
  filter: { excludeCardTypes: ['land'], colorless: true },
  destination: 'exile',
  anyNumber: true,
  castFoundWithoutManaUntilEndOfTurn: true,
};

describe('Ugin, Eye of the Storms render shapes', () => {
  it('prints the colorless-spell trigger and the colored-permanent exile exactly', () => {
    expect(
      render({
        kind: 'triggered',
        condition: 'youCastSpell',
        spellIsColorless: true,
        effects: [exileColored],
      }),
    ).toBe(
      "Whenever you cast a colorless spell, exile up to one target permanent that's one or more colors.",
    );
  });

  it('prints the ultimate search with any number, exile and the free-cast rider', () => {
    expect(
      render({
        kind: 'activated',
        loyaltyCost: -11,
        cost: { mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } },
        effects: [search],
      }),
    ).toContain(
      'Search your library for any number of colorless nonland cards, exile them, then shuffle. Until end of turn, you may cast those cards without paying their mana costs.',
    );
  });

  it('keeps other colored slots and other searches unchanged', () => {
    const twoColors = { ...exileColored, target: { ...exileColored.target, filter: { colors: ['W', 'U'] } } };
    expect(render({ kind: 'triggered', condition: 'youCastSpell', effects: [twoColors] })).toBe(
      'Whenever you cast a spell, exile up to one target white or blue permanent.',
    );
    expect(render({ kind: 'triggered', condition: 'youCastSpell', effects: [exileColored] })).toBe(
      "Whenever you cast a spell, exile up to one target permanent that's one or more colors.",
    );
    const plain = renderEffect(
      {
        ...search,
        anyNumber: undefined,
        castFoundWithoutManaUntilEndOfTurn: undefined,
        count: 2,
      } as unknown as Effect,
      'Ugin, Eye of the Storms',
    );
    expect(plain).toBe(
      'Search your library for up to two colorless nonland cards, exile them, then shuffle.',
    );
  });

  describe('a literal gain-life then one-card draw pair', () => {
    const gain = { kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } };
    const draw = (count: number) => ({ kind: 'drawCards', count, target: { kind: 'noTarget' } });
    const list = (effects: unknown[], kind: 'planeswalker' | 'creature' = 'planeswalker') =>
      renderEffectList(effects as Effect[], 'Ugin, Eye of the Storms', kind);

    it('prints one sentence when the pair is the whole list', () => {
      expect(list([gain, draw(1)])).toEqual(['You gain 3 life and draw a card.']);
    });

    it('prints the loyalty ability line of a planeswalker exactly', () => {
      const ability = {
        kind: 'activated',
        loyaltyCost: 2,
        cost: { mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } },
        effects: [gain, draw(1)],
      };
      expect(render(ability)).toContain('You gain 3 life and draw a card.');
      expect(render(ability)).not.toContain('life. Draw');
    });

    it('keeps two sentences off a planeswalker, where committed cards print them apart', () => {
      expect(list([gain, draw(1)], 'creature')).toEqual(['You gain 3 life.', 'Draw a card.']);
      expect(renderEffectList([gain, draw(1)] as Effect[], 'X')).toHaveLength(2);
    });

    it('keeps two sentences for a two-card draw, a longer list, or another order', () => {
      expect(list([gain, draw(2)])).toEqual(['You gain 3 life.', 'Draw two cards.']);
      expect(
        list([gain, draw(1), { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }]),
      ).toHaveLength(3);
      expect(list([draw(1), gain])).toHaveLength(2);
    });
  });
});
