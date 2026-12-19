import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const ACT_ON_IMPULSE_ORACLE =
  'Exile the top three cards of your library. Until end of turn, you may play those cards. (If you cast a spell this way, you still pay its costs. You can play a land this way only if you have an available land play remaining.)';

function sorcery(effect: object): CardInput {
  return {
    kind: 'sorcery',
    id: 'm15-act-on-impulse',
    name: 'Act on Impulse',
    rarity: 'uncommon',
    set: { code: 'M15', collectorNumber: 126 },
    colors: ['R'],
    manaCost: { generic: 2, R: 1 },
    effects: [effect],
  } as unknown as CardInput;
}

function codes(input: CardInput): string[] {
  const result = safeParseCard(input);
  return result.ok ? [] : result.violations.map((found) => found.code);
}

describe('exiling the top cards with permission to play them', () => {
  it('prints Act on Impulse exactly', () => {
    const card = parseCard(sorcery({ kind: 'exileTopCardsMayPlay', count: 3, printedReminder: true }));
    expect(renderOracleText(card)).toBe(ACT_ON_IMPULSE_ORACLE);
  });

  it('prints the one-card cast form used during a resolution', () => {
    const card = parseCard(
      sorcery({ kind: 'exileTopCardsMayPlay', count: 1, permission: 'cast', duration: 'duringResolution' }),
    );
    expect(renderOracleText(card)).toBe('Exile the top card of your library. You may cast that card.');
  });

  it('refuses a during-resolution permission that plays or exiles more than one card', () => {
    expect(
      codes(sorcery({ kind: 'exileTopCardsMayPlay', count: 1, duration: 'duringResolution' })),
    ).not.toEqual([]);
    expect(
      codes(
        sorcery({ kind: 'exileTopCardsMayPlay', count: 2, permission: 'cast', duration: 'duringResolution' }),
      ),
    ).not.toEqual([]);
  });

  it('refuses the land reminder on a cast-only permission', () => {
    expect(
      codes(sorcery({ kind: 'exileTopCardsMayPlay', count: 3, permission: 'cast', printedReminder: true })),
    ).toContain('EFFECT_CONDITION_INVALID');
  });

  it('refuses the not-cast damage rider unless it directly follows a during-resolution cast', () => {
    const damage = {
      kind: 'dealDamage',
      amount: 2,
      target: { kind: 'noTarget' },
      players: 'eachOpponent',
      onlyIfExiledCardNotCast: true,
    };
    const cast = { kind: 'exileTopCardsMayPlay', count: 1, permission: 'cast', duration: 'duringResolution' };
    const withEffects = (effects: object[]): CardInput => ({ ...sorcery(cast), effects }) as CardInput;
    expect(codes(withEffects([damage]))).toContain('EFFECT_CONDITION_INVALID');
    expect(codes(withEffects([{ ...cast, duration: 'thisTurn' }, damage]))).toContain(
      'EFFECT_CONDITION_INVALID',
    );
    const card = parseCard(withEffects([cast, damage]));
    expect(renderOracleText(card)).toBe(
      "Exile the top card of your library. You may cast that card. If you don't, Act on Impulse deals 2 damage to each opponent.",
    );
  });
});
