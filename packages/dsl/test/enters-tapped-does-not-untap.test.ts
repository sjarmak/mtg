/** `entersTappedDoesNotUntap` (Grimgrin): printed text, legality, and the shared self-name renderings. */
import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const COUNTER = {
  kind: 'putCounters',
  counter: 'plusOnePlusOne',
  count: 1,
  target: { kind: 'selfCreature' },
};

function grimgrin(overrides: Record<string, unknown> = {}): CardInput {
  return {
    kind: 'creature',
    id: 'isd-grimgrin',
    name: 'Grimgrin, Corpse-Born',
    rarity: 'mythic',
    set: { code: 'ISD', collectorNumber: 1 },
    supertypes: ['legendary'],
    manaCost: { generic: 3, U: 1, B: 1 },
    colors: ['U', 'B'],
    subtypes: ['Zombie', 'Warrior'],
    keywords: [],
    keywordAbilities: [],
    power: 5,
    toughness: 5,
    printedEntryReference: 'cardNameBeforeComma',
    entryReplacement: { kind: 'entersTappedDoesNotUntap' },
    abilities: [
      {
        kind: 'activated',
        printedSourceReference: 'cardNameBeforeComma',
        cost: {
          mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
          tapSelf: false,
          sacrificeSelf: false,
          sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
        },
        effects: [{ kind: 'untapPermanent', target: { kind: 'selfCreature' } }, COUNTER],
      },
      {
        kind: 'triggered',
        condition: 'selfAttacks',
        printedSourceReference: 'cardNameBeforeComma',
        effects: [
          { kind: 'destroyPermanent', target: { kind: 'targetCreatureDefendingPlayerControls' } },
          COUNTER,
        ],
      },
    ],
    ...overrides,
  } as unknown as CardInput;
}

function violationsOf(input: CardInput): readonly string[] {
  const parsed = safeParseCard(input);
  return parsed.ok ? [] : parsed.violations.map((violation) => `${violation.code} ${violation.path}`);
}

describe('Grimgrin DSL', () => {
  it('renders the printed Oracle text exactly', () => {
    expect(renderOracleText(parseCard(grimgrin()))).toBe(
      [
        "Grimgrin enters tapped and doesn't untap during your untap step.",
        'Sacrifice another creature: Untap Grimgrin and put a +1/+1 counter on it.',
        'Whenever Grimgrin attacks, destroy target creature defending player controls, then put a +1/+1 counter on Grimgrin.',
      ].join('\n'),
    );
  });

  it('is legal on a creature and refused as a land entry', () => {
    expect(violationsOf(grimgrin())).toEqual([]);
    const land = {
      kind: 'land',
      id: 'tst-held-land',
      name: 'Held Land',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      producesMana: ['C'],
      subtypes: [],
      abilities: [],
      entryReplacement: { kind: 'entersTappedDoesNotUntap' },
    } as unknown as CardInput;
    expect(violationsOf(land)).not.toEqual([]);
  });

  it('does not rename the untap when the effects differ from the printed pair', () => {
    const changed = grimgrin({
      abilities: [
        {
          ...(grimgrin() as unknown as { abilities: Record<string, unknown>[] }).abilities[0],
          effects: [COUNTER, { kind: 'untapPermanent', target: { kind: 'selfCreature' } }],
        },
      ],
    });
    expect(renderOracleText(parseCard(changed))).not.toContain('Untap Grimgrin and put');
  });
});
