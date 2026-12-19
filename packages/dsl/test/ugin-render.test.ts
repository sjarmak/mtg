import { describe, expect, it } from 'vitest';
import { CardEffectSchema } from '../src';
import { renderEffect, renderEffectList } from '../src/oracle';

const effect = (value: unknown) => CardEffectSchema.parse(value);
const gain = (amount: number) => effect({ kind: 'gainLife', amount, target: { kind: 'noTarget' } });
const draw = (count: number) => effect({ kind: 'drawCards', count, target: { kind: 'noTarget' } });
const putSeven = effect({ kind: 'chooseUpToSevenPermanentsFromHand' });

describe("Ugin, the Spirit Dragon's two fixed effects", () => {
  it('prints the colored-permanent exile and the hand drop', () => {
    expect(renderEffect(effect({ kind: 'exileColoredPermanentsManaValueChosenX' }), 'Ugin')).toBe(
      "Exile each permanent with mana value X or less that's one or more colors.",
    );
    expect(renderEffect(putSeven, 'Ugin')).toBe(
      'Put up to seven permanent cards from your hand onto the battlefield.',
    );
  });

  it('joins the ultimate into the one printed sentence', () => {
    expect(renderEffectList([gain(7), draw(7), putSeven], 'Ugin', 'planeswalker')).toEqual([
      'You gain 7 life, draw seven cards, then put up to seven permanent cards from your hand onto the battlefield.',
    ]);
    expect(renderEffectList([gain(3), draw(2), putSeven], 'Ugin', 'planeswalker')).toEqual([
      'You gain 3 life, draw two cards, then put up to seven permanent cards from your hand onto the battlefield.',
    ]);
  });

  it('leaves the same effects as separate sentences when the chain is not the whole ultimate', () => {
    expect(renderEffectList([gain(7), draw(7)], 'Ugin', 'planeswalker')).toEqual([
      'You gain 7 life.',
      'Draw seven cards.',
    ]);
    expect(renderEffectList([draw(7), putSeven], 'Ugin', 'planeswalker')).toEqual([
      'Draw seven cards.',
      'Put up to seven permanent cards from your hand onto the battlefield.',
    ]);
  });

  it('does not fold a different third effect into the sentence', () => {
    const scry = effect({ kind: 'scry', count: 2 });
    expect(renderEffectList([gain(7), draw(7), scry], 'Ugin', 'planeswalker')).toEqual([
      'You gain 7 life.',
      'Draw seven cards.',
      'Scry 2.',
    ]);
  });
});
