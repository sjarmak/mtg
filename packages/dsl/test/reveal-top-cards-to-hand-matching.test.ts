import { describe, expect, it } from 'vitest';
import { EffectSchema, ModelEffectSchema, parseCard, renderOracleText, safeParseCard } from '@mtg/dsl';

const spell = (effect: object) => ({
  kind: 'sorcery',
  id: 'tst-take-all',
  name: 'Probe Spell',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  effects: [effect],
});
const take = (count: number, filter: object) => ({ kind: 'revealTopCardsToHandMatching', count, filter });

describe('revealTopCardsToHandMatching', () => {
  it('prints the source sentence for the closed type filters', () => {
    expect(renderOracleText(parseCard(spell(take(4, { cardTypes: ['land'] }))))).toBe(
      'Reveal the top four cards of your library. Put all land cards revealed this way into your hand and the rest into your graveyard.',
    );
    expect(renderOracleText(parseCard(spell(take(3, { cardTypes: ['creature'] }))))).toBe(
      'Reveal the top three cards of your library. Put all creature cards revealed this way into your hand and the rest into your graveyard.',
    );
    expect(renderOracleText(parseCard(spell(take(1, { cardTypes: ['land'] }))))).toBe(
      'Reveal the top card of your library. Put all land cards revealed this way into your hand and the rest into your graveyard.',
    );
  });

  it('refuses an empty filter, a window outside one to six and unknown fields', () => {
    for (const bad of [take(3, {}), take(0, { cardTypes: ['land'] }), take(7, { cardTypes: ['land'] })])
      expect(safeParseCard(spell(bad)).ok).toBe(false);
    expect(safeParseCard(spell({ ...take(3, { cardTypes: ['land'] }), optional: true })).ok).toBe(false);
    expect(
      safeParseCard(spell({ ...take(3, { cardTypes: ['land'] }), target: { kind: 'targetPlayer' } })).ok,
    ).toBe(false);
  });

  it('stays out of the generator and model vocabularies', () => {
    const effect = take(3, { cardTypes: ['land'] });
    expect(EffectSchema.safeParse(effect).success).toBe(false);
    expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
  });
});
