import { describe, expect, it } from 'vitest';
import { CardEffectSchema, renderEffect } from '@mtg/dsl';

const selection = (extra: object = {}) =>
  CardEffectSchema.parse({
    kind: 'selectFromTopLibrary',
    count: 4,
    filter: { cardTypes: ['land'] },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
    ...extra,
  });

const head =
  'Look at the top four cards of your library. You may reveal a land card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.';
const reminder =
  '(Choose any number of permanents and/or players, then give each another counter of each kind already there.)';

describe('optional land selection with a proliferate fallback', () => {
  it('prints the fallback after the selection and the reminder only when the flag is set', () => {
    const fallback = `${head} If you didn't put a card into your hand this way, proliferate.`;
    expect(renderEffect(selection({ ifNoneTaken: 'proliferate' }), 'Probe')).toBe(fallback);
    expect(
      renderEffect(selection({ ifNoneTaken: 'proliferate', printedProliferateReminder: true }), 'Probe'),
    ).toBe(`${fallback} ${reminder}`);
  });

  it('leaves the plain selection and the existing fallbacks unchanged', () => {
    expect(renderEffect(selection(), 'Probe')).toBe(head);
    expect(renderEffect(selection({ ifNoneTaken: 'drawCard' }), 'Probe')).toBe(
      `${head} If you didn't put a card into your hand this way, draw a card.`,
    );
    expect(renderEffect(selection({ ifNoneTaken: 'gainFourLife' }), 'Probe')).toBe(
      `${head} If you didn't put a card into your hand this way, you gain 4 life.`,
    );
  });
});
