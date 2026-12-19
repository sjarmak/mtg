import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

describe("dies, return it to its owner's hand", () => {
  it("validates on selfDies and prints Mortus Strider's sentence", () => {
    const card = parseCard({
      kind: 'creature',
      id: 'mortus-strider-probe',
      name: 'Mortus Strider',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 1, U: 1 },
      colors: ['U'],
      subtypes: ['Skeleton'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDies',
          printedSourceReference: 'thisCreature',
          effects: [{ kind: 'returnDepartedSourceToOwnerHand' }],
        },
      ],
    } as unknown as CardInput);
    expect(renderOracleText(card)).toContain("When this creature dies, return it to its owner's hand.");
  });
});
