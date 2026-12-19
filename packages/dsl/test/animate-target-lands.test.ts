import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

function walker(loyaltyCost: number, effects: readonly unknown[], name = 'Sage Animist') {
  return {
    kind: 'planeswalker',
    id: 'tst-animate-lands',
    name,
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 3, G: 1 },
    colors: ['G'],
    supertypes: ['legendary'],
    subtypes: ['Nissa'],
    startingLoyalty: 3,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost, effects }],
  };
}

const LANDS = { kind: 'targetPermanent', filter: { cardTypes: ['land'] }, count: 6 } as const;

describe('animateTargetLands', () => {
  it("prints Nissa, Sage Animist's -7 exactly", () => {
    const card = parseCard(
      walker(-7, [
        {
          kind: 'animateTargetLands',
          untap: true,
          duration: 'indefinitely',
          power: 6,
          toughness: 6,
          subtypes: ['Elemental'],
          keywords: [],
          target: LANDS,
        },
      ]),
    );
    expect(renderOracleText(card)).toContain(
      "−7: Untap up to six target lands. They become 6/6 Elemental creatures. They're still lands.",
    );
  });

  it("prints Koth of the Hammer's +1 exactly", () => {
    const card = parseCard(
      walker(
        1,
        [
          {
            kind: 'animateTargetLands',
            untap: true,
            duration: 'endOfTurn',
            power: 4,
            toughness: 4,
            colors: ['R'],
            subtypes: ['Elemental'],
            keywords: [],
            target: { kind: 'targetPermanent', filter: { subtypes: ['Mountain'] } },
          },
        ],
        'Koth of the Hammer',
      ),
    );
    expect(renderOracleText(card)).toContain(
      "+1: Untap target Mountain. It becomes a 4/4 red Elemental creature until end of turn. It's still a land.",
    );
  });

  it('refuses a target that is not guaranteed to be a land', () => {
    const card = walker(-7, [
      {
        kind: 'animateTargetLands',
        duration: 'indefinitely',
        power: 6,
        toughness: 6,
        subtypes: ['Elemental'],
        keywords: [],
        target: { kind: 'targetPermanent', count: 6 },
      },
    ]);
    expect(safeParseCard(card).ok).toBe(false);
  });
});

describe('landfall printed without its ability word', () => {
  it('prints the bare trigger and refuses the flag on another trigger', () => {
    const creature = (condition: string) => ({
      kind: 'creature',
      id: 'tst-landfall-bare',
      name: 'Landfall Probe',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 2, G: 1 },
      colors: ['G'],
      subtypes: ['Elf'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition,
          landfallWithoutAbilityWord: true,
          interveningIf: {
            kind: 'countComparison',
            count: {
              kind: 'filteredCount',
              zone: 'battlefield',
              whose: 'you',
              filter: { cardTypes: ['land'] },
            },
            comparison: 'GE',
            threshold: 7,
          },
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfPermanent' } },
          ],
        },
      ],
    });
    expect(renderOracleText(parseCard(creature('controlledLandEnters')))).toContain(
      'Whenever a land you control enters, if you control seven or more lands,',
    );
    expect(safeParseCard(creature('selfEnters')).ok).toBe(false);
  });
});
