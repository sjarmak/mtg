import { describe, expect, it } from 'vitest';
import { type EffectInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';
import { creature, mustTranspile, spell } from './helpers';

const selection = {
  kind: 'selectFromTopLibrary',
  count: 5,
  filter: { colorless: true },
  optional: true,
  reveal: true,
  destination: 'hand',
  rest: 'bottom',
  printedThenPut: true,
} as const;

describe('source-attested colorless library selection export', () => {
  it('exports the exact five-card optional colorless protocol', () => {
    expect(mustTranspile(spell('Colorless Selection', [selection]))).toContain(
      'A:SP$ Dig | DigNum$ 5 | ChangeNum$ 1 | Optional$ True | ForceRevealToController$ True | ChangeValid$ Card.Colorless',
    );
  });

  it.each([
    { count: 4 },
    { filter: { colors: ['U'] } },
    { filter: { colorless: true, cardTypes: ['artifact'] } },
    { printedThenPut: undefined },
  ])('refuses a non-attested selection variant %j', (change) => {
    const effect = Object.fromEntries(
      Object.entries({ ...selection, ...change }).filter(([, value]) => value !== undefined),
    ) as EffectInput;
    const result = transpileCard(spell('Other Selection', [effect]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.rejections.map((reason) => reason.code)).toContain('UNMAPPED_EFFECT_KIND');
  });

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
  ] as const)('never drops the colorless predicate from a revealed-hand selector', (profile) => {
    const result = transpileCard(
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
                  colorless: true,
                },
              },
            ],
          },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.rejections.map((reason) => reason.code)).toContain('UNMAPPED_EFFECT_KIND');
  });
});
