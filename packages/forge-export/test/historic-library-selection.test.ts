import { describe, expect, it } from 'vitest';
import { transpileCard } from '@mtg/forge-export';
import type { EffectInput } from '@mtg/dsl';
import { creature, spell } from './helpers';

describe('historic predicates survive every exported selection boundary', () => {
  it.each([
    {
      target: { kind: 'targetOpponent' },
      filter: { cardTypes: ['instant', 'sorcery'] },
      outcome: { kind: 'mayCastWithoutPayingManaCost' },
    },
    {
      target: { kind: 'triggeringPlayer' },
      filter: { excludeCardTypes: ['land'] },
      outcome: { kind: 'exileAllCardsWithSameNameThenShuffle' },
    },
  ] as const)('refuses to erase Historic from the revealed-hand protocol %j', (profile) => {
    const card = (historic: boolean) =>
      creature('Restricted Hand Selection', {
        abilities: [
          {
            kind: 'triggered',
            condition:
              profile.target.kind === 'triggeringPlayer' ? 'selfDealsCombatDamageToPlayer' : 'selfEnters',
            effects: [
              {
                kind: 'chooseFromRevealedHand',
                ...profile,
                filter: {
                  ...(profile.filter.cardTypes === undefined
                    ? {}
                    : { cardTypes: [...profile.filter.cardTypes] }),
                  ...(profile.filter.excludeCardTypes === undefined
                    ? {}
                    : { excludeCardTypes: [...profile.filter.excludeCardTypes] }),
                  ...(historic ? { historic: true } : {}),
                },
              },
            ],
          },
        ],
      });
    expect(transpileCard(card(false)).ok).toBe(true);
    const result = transpileCard(card(true));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.rejections.map(({ code }) => code)).toContain('UNMAPPED_EFFECT_KIND');
  });

  it('does not export nearby valid but unattested historic Dig profiles', () => {
    const selection = {
      kind: 'selectFromTopLibrary',
      count: 5,
      filter: { historic: true },
      optional: true,
      reveal: true,
      destination: 'hand',
      rest: 'randomBottom',
    } as const;
    for (const patch of [
      {},
      { count: 4 },
      { rest: 'bottom' },
      { filter: {} },
      { filter: { historic: true, cardTypes: ['artifact'] } },
    ]) {
      const effect: EffectInput = { ...selection, ...patch } as EffectInput;
      const result = transpileCard(spell('Other Selection', [effect]));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.rejections.map(({ code }) => code)).toContain('UNMAPPED_EFFECT_KIND');
    }
  });
});
