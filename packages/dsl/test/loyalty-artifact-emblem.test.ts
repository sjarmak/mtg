import { CardEffectSchema, ModelEffectSchema, parseCard } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';

const effect = {
  kind: 'putThreeCountersAndAnimateArtifact',
  target: { kind: 'targetArtifactYouControl' },
} as const;
const emblem = { name: 'Dark Legacy', beginCombatArtifactAnimation: true } as const;

describe('fixed loyalty artifact emblem schema', () => {
  it('admits the fixed non-model effect and emblem without exposing either to model generation', () => {
    expect(CardEffectSchema.parse(effect)).toEqual(effect);
    expect(CardEffectSchema.parse({ kind: 'createEmblem', emblem })).toEqual({
      kind: 'createEmblem',
      emblem,
    });
    expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
    expect(ModelEffectSchema.safeParse({ kind: 'createEmblem', emblem }).success).toBe(false);
    expect(() =>
      parseCard({
        kind: 'sorcery',
        id: 'artifact-emblem-schema',
        name: 'Dark Legacy',
        rarity: 'rare',
        set: { code: 'TST', collectorNumber: 1 },
        manaCost: {},
        effects: [{ kind: 'createEmblem', emblem }],
      }),
    ).not.toThrow();
  });

  it('refuses configurable counts, targets, durations, effects, and mixed emblem grammars', () => {
    for (const changed of [
      { ...effect, count: 2 },
      { ...effect, power: 1 },
      { ...effect, duration: 'endOfTurn' },
      { ...effect, target: { kind: 'targetCreature' } },
      { ...effect, target: { kind: 'targetArtifactYouDontControl' } },
      { ...effect, target: { kind: 'targetArtifactYouControl', count: 2 } },
    ])
      expect(CardEffectSchema.safeParse(changed).success).toBe(false);
    for (const changed of [
      { ...emblem, beginCombatArtifactAnimation: false },
      { ...emblem, effects: [effect] },
      {
        ...emblem,
        grantsManaAbility: {
          filter: { cardTypes: ['land'], subtypes: ['Swamp'] },
          produces: ['B'],
          amount: 4,
        },
      },
    ])
      expect(CardEffectSchema.safeParse({ kind: 'createEmblem', emblem: changed }).success).toBe(false);
  });
});
