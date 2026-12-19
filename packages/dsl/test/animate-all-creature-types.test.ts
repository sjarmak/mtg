import { describe, expect, it } from 'vitest';
import { ModelEffectSchema, parseCard, renderOracleText, safeParseCard } from '@mtg/dsl';

const animateMutavault = {
  kind: 'animateSourceUntilEndOfTurn',
  sourceLand: true,
  power: 2,
  toughness: 2,
  colors: [],
  subtypes: [],
  allCreatureTypes: true,
  keywords: [],
  target: { kind: 'selfPermanent' },
} as const;

const animateJuggernaut = {
  kind: 'animateSourceUntilEndOfTurn',
  power: 4,
  toughness: 4,
  colors: [],
  subtypes: ['Juggernaut'],
  keywords: [],
  target: { kind: 'selfPermanent' },
} as const;

describe('animateSourceUntilEndOfTurn colorless and all creature types', () => {
  it('renders Mutavault exactly and stays outside model output', () => {
    const card = parseCard({
      kind: 'land',
      id: 'm14-228',
      name: 'Mutavault',
      rarity: 'rare',
      set: { code: 'M14', collectorNumber: 228 },
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          printedSourceReference: 'thisLand',
          cost: { mana: { generic: 1 }, tapSelf: false },
          effects: [animateMutavault],
        },
      ],
    });

    expect(renderOracleText(card)).toBe(
      "{T}: Add {C}.\n{1}: This land becomes a 2/2 creature with all creature types until end of turn. It's still a land.",
    );
    expect(ModelEffectSchema.safeParse(animateMutavault).success).toBe(false);
  });

  it('renders keywords alongside all creature types and supports duration-first wording', () => {
    const card = parseCard({
      kind: 'land',
      id: 'tst-101',
      name: 'Shifting Haven',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 101 },
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          printedSourceReference: 'thisLand',
          cost: { mana: { generic: 3 }, tapSelf: false },
          effects: [
            {
              ...animateMutavault,
              power: 4,
              toughness: 3,
              keywords: ['vigilance'],
              printedDurationFirst: true,
            },
          ],
        },
      ],
    });

    expect(renderOracleText(card)).toBe(
      "{T}: Add {C}.\n{3}: Until end of turn, this land becomes a 4/3 creature with vigilance and all creature types. It's still a land.",
    );
  });

  it('renders colored all-creature-types animation and colorless artifact animation exactly', () => {
    const coloredLand = parseCard({
      kind: 'land',
      id: 'tst-102',
      name: 'Tidal Vault',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 102 },
      producesMana: ['U'],
      abilities: [
        {
          kind: 'activated',
          printedSourceReference: 'thisLand',
          cost: { mana: { generic: 1, U: 1 }, tapSelf: false },
          effects: [{ ...animateMutavault, colors: ['U'] }],
        },
      ],
    });
    const plow = parseCard({
      kind: 'artifact',
      id: 'gpt-153',
      name: 'Gruul War Plow',
      rarity: 'rare',
      set: { code: 'GPT', collectorNumber: 153 },
      manaCost: { generic: 4 },
      colors: [],
      subtypes: [],
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          modification: { kind: 'grantKeyword', keyword: 'trample' },
        },
        {
          kind: 'activated',
          printedSourceReference: 'thisArtifact',
          cost: { mana: { generic: 1, R: 1, G: 1 }, tapSelf: false },
          effects: [animateJuggernaut],
        },
      ],
    });

    expect(renderOracleText(coloredLand)).toBe(
      "{T}: Add {U}.\n{1}{U}: This land becomes a 2/2 blue creature with all creature types until end of turn. It's still a land.",
    );
    expect(renderOracleText(plow)).toBe(
      'Creatures you control have trample.\n{1}{R}{G}: This artifact becomes a 4/4 Juggernaut artifact creature until end of turn.',
    );
  });

  it('preserves existing colored manland rendering identically', () => {
    const conclave = parseCard({
      kind: 'land',
      id: 'tst-103',
      name: 'Faerie Conclave',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 103 },
      producesMana: ['U'],
      entryReplacement: { kind: 'entersTapped' },
      printedEntryReference: 'thisLand',
      abilities: [
        {
          kind: 'activated',
          printedSourceReference: 'thisLand',
          cost: { mana: { generic: 1, U: 1 }, tapSelf: false },
          effects: [
            {
              kind: 'animateSourceUntilEndOfTurn',
              sourceLand: true,
              power: 2,
              toughness: 1,
              colors: ['U'],
              subtypes: ['Faerie'],
              keywords: ['flying'],
              target: { kind: 'selfPermanent' },
            },
          ],
        },
      ],
    });

    expect(renderOracleText(conclave)).toBe(
      "This land enters tapped.\n{T}: Add {U}.\n{1}{U}: This land becomes a 2/1 blue Faerie creature with flying until end of turn. It's still a land.",
    );
  });

  it('refuses empty subtypes without allCreatureTypes and subtypes listed alongside allCreatureTypes', () => {
    const emptySubtypes = safeParseCard({
      kind: 'land',
      id: 'tst-104',
      name: 'Typeless Vault',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 104 },
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { generic: 1 }, tapSelf: false },
          effects: [
            {
              kind: 'animateSourceUntilEndOfTurn',
              sourceLand: true,
              power: 2,
              toughness: 2,
              colors: [],
              subtypes: [],
              keywords: [],
              target: { kind: 'selfPermanent' },
            },
          ],
        },
      ],
    });
    const redundantSubtypes = safeParseCard({
      kind: 'land',
      id: 'tst-105',
      name: 'Redundant Vault',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 105 },
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { generic: 1 }, tapSelf: false },
          effects: [{ ...animateMutavault, subtypes: ['Elf'] }],
        },
      ],
    });

    expect(emptySubtypes.ok).toBe(false);
    expect(redundantSubtypes.ok).toBe(false);
    if (emptySubtypes.ok || redundantSubtypes.ok) throw new Error('invalid subtype combination parsed');
    expect(emptySubtypes.violations.map((v) => v.code)).toContain('INVALID_SUBTYPE');
    expect(redundantSubtypes.violations.map((v) => v.code)).toContain('INVALID_SUBTYPE');
  });

  it('refuses changed oracle text and illegal card-type placement', () => {
    const wrongText = safeParseCard({
      kind: 'land',
      id: 'tst-106',
      name: 'Mutavault',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 106 },
      producesMana: ['C'],
      oracleText:
        "{T}: Add {C}.\n{1}: This land becomes a 2/2 colorless creature with all creature types until end of turn. It's still a land.",
      abilities: [
        {
          kind: 'activated',
          printedSourceReference: 'thisLand',
          cost: { mana: { generic: 1 }, tapSelf: false },
          effects: [animateMutavault],
        },
      ],
    });
    const mismatchedSource = safeParseCard({
      kind: 'artifact',
      id: 'tst-107',
      name: 'Wrong Source',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 107 },
      manaCost: { generic: 2 },
      colors: [],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { generic: 1 }, tapSelf: false },
          effects: [animateMutavault],
        },
      ],
    });

    expect(wrongText.ok).toBe(false);
    expect(mismatchedSource.ok).toBe(false);
    if (wrongText.ok || mismatchedSource.ok) throw new Error('invalid card unexpectedly parsed');
    expect(wrongText.violations.map((v) => v.code)).toContain('ORACLE_TEXT_MISMATCH');
    expect(mismatchedSource.violations.map((v) => v.code)).toContain('ABILITY_ILLEGAL_ON_CARD_TYPE');
  });
});
