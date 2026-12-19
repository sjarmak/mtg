import { describe, expect, it } from 'vitest';
import { CardEffectSchema, ModelEffectSchema, parseCard, renderOracleText } from '../src/index';

const effect = {
  kind: 'creatureAttacksSourceNextTurnIfAble',
  target: { kind: 'targetCreatureOpponentControls', count: 1 },
} as const;

function walker(name: string, effects: readonly unknown[]) {
  return parseCard({
    kind: 'planeswalker',
    id: 'tst-creature-lure-walker',
    name,
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2 },
    colors: [],
    supertypes: ['legendary'],
    subtypes: ['Probe'],
    startingLoyalty: 3,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost: 2, effects }],
  });
}

describe('creatureAttacksSourceNextTurnIfAble', () => {
  it('prints the Oracle line of a single-creature next-turn attack requirement', () => {
    expect(renderOracleText(walker('Probe, Battle-Forged', [effect]))).toBe(
      "+2: Up to one target creature an opponent controls attacks Probe during its controller's next turn if able.",
    );
  });

  it('is hand-authored and legal only inside the planeswalker’s own activated ability', () => {
    expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
    expect(CardEffectSchema.safeParse(effect).success).toBe(true);
    expect(() =>
      parseCard({
        kind: 'sorcery',
        id: 'tst-lure-sorcery',
        name: 'Lure Probe',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 2 },
        manaCost: { generic: 1 },
        colors: [],
        effects: [effect],
      }),
    ).toThrow();
  });
});
