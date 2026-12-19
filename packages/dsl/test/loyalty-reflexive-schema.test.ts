import { expect, it } from 'vitest';
import {
  CardEffectSchema,
  ModelEffectSchema,
  MODEL_EFFECT_KINDS,
  isModelEffectKind,
  isPricedEffectKind,
} from '@mtg/dsl';

it('keeps the closed reflexive sacrifice primitive hand-authored and field-free', () => {
  const effect = { kind: 'sacrificeCreatureForReflexiveDestroy' } as const;
  expect(CardEffectSchema.parse(effect)).toEqual(effect);
  expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
  expect(MODEL_EFFECT_KINDS).not.toContain(effect.kind);
  expect(isModelEffectKind(effect.kind)).toBe(false);
  expect(isPricedEffectKind(effect.kind)).toBe(false);
  for (const extra of [
    { target: { kind: 'targetCreature' } },
    { optional: false },
    { count: 2 },
    { effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] },
  ])
    expect(CardEffectSchema.safeParse({ ...effect, ...extra }).success).toBe(false);
});
