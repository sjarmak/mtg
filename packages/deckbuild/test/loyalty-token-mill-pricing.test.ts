import { describe, expect, it } from 'vitest';
import type { Effect, TokenSpec } from '@mtg/dsl';
import { isModelEffectKind, isPricedEffectKind, ModelEffectSchema, parseCard } from '@mtg/dsl';
import { DEFAULT_SCORE_WEIGHTS, evaluateCard } from '@mtg/deckbuild';

const token = {
  name: 'Insect',
  power: 1,
  toughness: 1,
  colors: ['B', 'G'],
  subtypes: ['Insect'],
  keywords: [],
} satisfies TokenSpec;
const repeat = { kind: 'createTokenMillRepeat', token, subtype: 'Insect' } as const;
const reflexive = { kind: 'sacrificeCreatureForReflexiveDestroy' } as const;

function abilityPrice(effect: Effect, loyaltyCost: number, weights = DEFAULT_SCORE_WEIGHTS): number {
  const card = parseCard({
    kind: 'planeswalker',
    id: 'tst-loyalty',
    name: 'Test Walker',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, B: 1, G: 1 },
    colors: ['B', 'G'],
    startingLoyalty: 3,
    abilities: [{ kind: 'activated', loyaltyCost, cost: { mana: {} }, effects: [effect] }],
  });
  return evaluateCard(card, weights).components.find(({ name }) => name === 'abilities')?.value ?? 0;
}

describe('hand-authored token-and-sacrifice loyalty pricing', () => {
  it('values the first token as an ordinary token, without assuming an Insect is milled', () => {
    for (const power of [1, 2, 4]) {
      for (const toughness of [1, 3, 5]) {
        const body = { ...token, power, toughness };
        const ordinary = abilityPrice({ kind: 'createToken', count: 1, token: body }, 1);
        expect(ordinary).toBeGreaterThan(0);
        expect(abilityPrice({ ...repeat, token: body }, 1)).toBeCloseTo(ordinary);
      }
    }
  });

  it('prices the optional answer net of a reference 1/1 body, never below declining', () => {
    const destroy = { kind: 'destroyPermanent', target: { kind: 'targetCreature' } } as const;
    for (const creaturePowerWeight of [0.8, 1.15, 2.1]) {
      for (const perUnit of [0.1, 2.6, 3.7]) {
        const weights = {
          ...DEFAULT_SCORE_WEIGHTS,
          creaturePowerWeight,
          effectValue: { ...DEFAULT_SCORE_WEIGHTS.effectValue, destroyPermanent: { base: 0, perUnit } },
        };
        const answer = abilityPrice(destroy, -2, weights);
        const body = (creaturePowerWeight + 0.85) * (0.55 / 2);
        expect(abilityPrice(reflexive, -2, weights)).toBeCloseTo(Math.max(0, answer - body));
      }
    }
  });

  it('keeps both effects outside generator schemas and vocabularies', () => {
    for (const effect of [repeat, reflexive]) {
      expect(isModelEffectKind(effect.kind)).toBe(false);
      expect(isPricedEffectKind(effect.kind)).toBe(false);
      expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
    }
  });
});
