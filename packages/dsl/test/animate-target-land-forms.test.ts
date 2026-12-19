import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const base = { kind: 'animateTargetLands', keywords: [] } as const;

function walker(name: string, loyaltyCost: number, effects: readonly unknown[]) {
  return {
    kind: 'planeswalker',
    id: 'tst-animate-forms',
    name,
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 3, G: 1 },
    colors: ['G'],
    supertypes: ['legendary'],
    subtypes: ['Nissa'],
    startingLoyalty: 5,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost, effects }],
  };
}

const sorcery = (effects: readonly unknown[]) => ({
  kind: 'sorcery',
  id: 'tst-animate-spell',
  name: 'Probe Spell',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  effects,
});

const LAND_YOU_CONTROL = { kind: 'targetPermanentYouControl', filter: { cardTypes: ['land'] } } as const;

describe('animateTargetLands printed forms', () => {
  it.each([
    [
      walker('Nissa Probe', 1, [
        {
          ...base,
          untap: true,
          duration: 'untilYourNextTurn',
          power: 5,
          toughness: 5,
          subtypes: ['Elemental'],
          keywords: ['haste'],
          target: LAND_YOU_CONTROL,
        },
      ]),
      "+1: Untap target land you control. Until your next turn, it becomes a 5/5 Elemental creature with haste. It's still a land.",
    ],
    [
      walker('Nissa Probe', 1, [
        {
          ...base,
          duration: 'indefinitely',
          power: 4,
          toughness: 4,
          subtypes: ['Elemental'],
          keywords: ['trample'],
          target: LAND_YOU_CONTROL,
        },
      ]),
      "+1: Target land you control becomes a 4/4 Elemental creature with trample. It's still a land.",
    ],
    [
      sorcery([
        {
          ...base,
          duration: 'endOfTurn',
          power: 3,
          toughness: 3,
          subtypes: ['Elemental'],
          keywords: ['flying'],
          target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] } },
        },
      ]),
      "Target land becomes a 3/3 Elemental creature with flying until end of turn. It's still a land.",
    ],
    [
      sorcery([
        {
          ...base,
          duration: 'indefinitely',
          power: 4,
          toughness: 4,
          colors: ['B', 'G'],
          subtypes: ['Elemental', 'Horror'],
          target: { kind: 'targetPermanent', filter: { subtypes: ['Forest'] } },
        },
      ]),
      "Target Forest becomes a 4/4 black and green Elemental Horror creature. It's still a land.",
    ],
  ])('renders the Oracle sentence (%#)', (card, oracle) => {
    expect(renderOracleText(parseCard(card))).toBe(oracle);
  });

  it('still refuses a target not guaranteed to be a land', () => {
    const card = sorcery([
      {
        ...base,
        duration: 'indefinitely',
        power: 4,
        toughness: 4,
        subtypes: ['Elemental'],
        target: { kind: 'targetPermanentYouControl' },
      },
    ]);
    expect(safeParseCard(card).ok).toBe(false);
  });
});
