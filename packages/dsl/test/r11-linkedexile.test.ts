import { describe, expect, it } from 'vitest';
import { ModelEffectSchema, parseCard, renderOracleText, safeParseCard, type CardInput } from '@mtg/dsl';

function brainMaggot(abilities?: CardInput['abilities']): CardInput {
  return {
    kind: 'creature',
    id: 'jou-62-brain-maggot',
    name: 'Brain Maggot',
    rarity: 'uncommon',
    set: { code: 'JOU', collectorNumber: 62 },
    manaCost: { generic: 1, B: 1 },
    colors: ['B'],
    enchantment: true,
    subtypes: ['Insect'],
    power: 1,
    toughness: 1,
    abilities: abilities ?? [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'chooseFromRevealedHand',
            target: { kind: 'targetOpponent' },
            filter: { excludeCardTypes: ['land'] },
            outcome: { kind: 'exileChosenUntilSourceLeaves' },
            printedJoinedChoose: true,
          },
        ],
      },
    ],
  } as CardInput;
}

function kitesailFreebooter(): CardInput {
  return {
    kind: 'creature',
    id: 'xln-110-kitesail-freebooter',
    name: 'Kitesail Freebooter',
    rarity: 'uncommon',
    set: { code: 'XLN', collectorNumber: 110 },
    manaCost: { generic: 1, B: 1 },
    colors: ['B'],
    subtypes: ['Human', 'Pirate'],
    power: 1,
    toughness: 2,
    keywords: ['flying'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'chooseFromRevealedHand',
            target: { kind: 'targetOpponent' },
            filter: { excludeCardTypes: ['creature', 'land'] },
            outcome: { kind: 'exileChosenUntilSourceLeaves' },
          },
        ],
      },
    ],
  } as CardInput;
}

function tidehollowSculler(abilities?: CardInput['abilities']): CardInput {
  return {
    kind: 'creature',
    id: 'ala-202-tidehollow-sculler',
    name: 'Tidehollow Sculler',
    rarity: 'uncommon',
    set: { code: 'ALA', collectorNumber: 202 },
    manaCost: { W: 1, B: 1 },
    colors: ['W', 'B'],
    artifact: true,
    subtypes: ['Zombie'],
    power: 2,
    toughness: 2,
    abilities: abilities ?? [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'chooseFromRevealedHand',
            target: { kind: 'targetOpponent' },
            filter: { excludeCardTypes: ['land'] },
            outcome: { kind: 'exileChosen' },
            linkToSource: true,
            printedJoinedChoose: true,
          },
        ],
      },
      {
        kind: 'triggered',
        condition: 'selfLeavesBattlefield',
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'moveSourceLinkedExile', destination: 'hand', printedReturn: true }],
      },
    ],
  } as CardInput;
}

function journeyToNowhere(): CardInput {
  return {
    kind: 'enchantment',
    id: 'zen-14-journey-to-nowhere',
    name: 'Journey to Nowhere',
    rarity: 'common',
    set: { code: 'ZEN', collectorNumber: 14 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisEnchantment',
        effects: [{ kind: 'exileTarget', target: { kind: 'targetCreature' }, linkToSource: true }],
      },
      {
        kind: 'triggered',
        condition: 'selfLeavesBattlefield',
        printedSourceReference: 'thisEnchantment',
        effects: [{ kind: 'moveSourceLinkedExile', destination: 'battlefieldUnderOwner' }],
      },
    ],
  } as CardInput;
}

function leoninRelicWarder(): CardInput {
  return {
    kind: 'creature',
    id: 'mbs-10-leonin-relic-warder',
    name: 'Leonin Relic-Warder',
    rarity: 'uncommon',
    set: { code: 'MBS', collectorNumber: 10 },
    manaCost: { W: 2 },
    colors: ['W'],
    subtypes: ['Cat', 'Cleric'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        optional: true,
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'exileTarget',
            target: { kind: 'targetArtifactOrEnchantment' },
            linkToSource: true,
          },
        ],
      },
      {
        kind: 'triggered',
        condition: 'selfLeavesBattlefield',
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'moveSourceLinkedExile', destination: 'battlefieldUnderOwner' }],
      },
    ],
  } as CardInput;
}

describe('linked exile and source-duration revealed-hand exile DSL', () => {
  it('renders Brain Maggot to its exact Oracle text', () => {
    expect(renderOracleText(parseCard(brainMaggot()))).toBe(
      'When this creature enters, target opponent reveals their hand and you choose a nonland card from it. Exile that card until this creature leaves the battlefield.',
    );
  });

  it('renders Kitesail Freebooter to its exact Oracle text', () => {
    expect(renderOracleText(parseCard(kitesailFreebooter()))).toBe(
      'Flying\n' +
        'When this creature enters, target opponent reveals their hand. You choose a noncreature, nonland card from it. Exile that card until this creature leaves the battlefield.',
    );
  });

  it('renders Tidehollow Sculler to its exact Oracle text', () => {
    expect(renderOracleText(parseCard(tidehollowSculler()))).toBe(
      'When this creature enters, target opponent reveals their hand and you choose a nonland card from it. Exile that card.\n' +
        "When this creature leaves the battlefield, return the exiled card to its owner's hand.",
    );
  });

  it('renders Journey to Nowhere to its exact Oracle text', () => {
    expect(renderOracleText(parseCard(journeyToNowhere()))).toBe(
      'When this enchantment enters, exile target creature.\n' +
        "When this enchantment leaves the battlefield, return the exiled card to the battlefield under its owner's control.",
    );
  });

  it('renders Leonin Relic-Warder to its exact Oracle text', () => {
    expect(renderOracleText(parseCard(leoninRelicWarder()))).toBe(
      'When this creature enters, you may exile target artifact or enchantment.\n' +
        "When this creature leaves the battlefield, return the exiled card to the battlefield under its owner's control.",
    );
  });

  it('keeps the new outcomes and riders outside ModelEffectSchema', () => {
    expect(
      ModelEffectSchema.safeParse({
        kind: 'chooseFromRevealedHand',
        target: { kind: 'targetOpponent' },
        filter: { excludeCardTypes: ['land'] },
        outcome: { kind: 'exileChosenUntilSourceLeaves' },
      }).success,
    ).toBe(false);
    expect(
      ModelEffectSchema.safeParse({
        kind: 'moveSourceLinkedExile',
        destination: 'hand',
        printedReturn: true,
      }).success,
    ).toBe(false);
  });

  it('refuses source-duration revealed-hand exile outside selfEnters triggers', () => {
    const onDies = safeParseCard(
      brainMaggot([
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [
            {
              kind: 'chooseFromRevealedHand',
              target: { kind: 'targetOpponent' },
              filter: { excludeCardTypes: ['land'] },
              outcome: { kind: 'exileChosenUntilSourceLeaves' },
            },
          ],
        },
      ]),
    );
    expect(onDies.ok).toBe(false);
    if (!onDies.ok) {
      expect(onDies.violations.map((entry) => entry.code)).toContain('SOURCE_LINKED_EXILE_INVALID');
    }

    const onActivation = safeParseCard(
      brainMaggot([
        {
          kind: 'activated',
          cost: { mana: { generic: 1 } },
          effects: [
            {
              kind: 'chooseFromRevealedHand',
              target: { kind: 'targetOpponent' },
              filter: { excludeCardTypes: ['land'] },
              outcome: { kind: 'exileChosenUntilSourceLeaves' },
            },
          ],
        },
      ]),
    );
    expect(onActivation.ok).toBe(false);
    if (!onActivation.ok) {
      expect(onActivation.violations.map((entry) => entry.code)).toContain('SOURCE_LINKED_EXILE_INVALID');
    }

    const onSpell = safeParseCard({
      kind: 'sorcery',
      id: 'tst-spell-maggot',
      name: 'Invalid Spell Maggot',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 1, B: 1 },
      colors: ['B'],
      effects: [
        {
          kind: 'chooseFromRevealedHand',
          target: { kind: 'targetOpponent' },
          filter: { excludeCardTypes: ['land'] },
          outcome: { kind: 'exileChosenUntilSourceLeaves' },
        },
      ],
    });
    expect(onSpell.ok).toBe(false);
    if (!onSpell.ok) {
      expect(onSpell.violations.map((entry) => entry.code)).toContain('SOURCE_LINKED_EXILE_INVALID');
    }
  });

  it('refuses combining linkToSource with exileChosenUntilSourceLeaves or unpaired links', () => {
    const combined = safeParseCard(
      brainMaggot([
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'chooseFromRevealedHand',
              target: { kind: 'targetOpponent' },
              filter: { excludeCardTypes: ['land'] },
              outcome: { kind: 'exileChosenUntilSourceLeaves' },
              linkToSource: true,
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'selfLeavesBattlefield',
          effects: [{ kind: 'moveSourceLinkedExile', destination: 'hand', printedReturn: true }],
        },
      ]),
    );
    expect(combined.ok).toBe(false);
    if (!combined.ok) {
      expect(combined.violations.map((entry) => entry.code)).toContain('SOURCE_LINKED_EXILE_INVALID');
    }

    const unpairedWriter = safeParseCard(tidehollowSculler([tidehollowSculler().abilities![0]!]));
    expect(unpairedWriter.ok).toBe(false);
    if (!unpairedWriter.ok) {
      expect(unpairedWriter.violations.map((entry) => entry.code)).toContain('SOURCE_LINKED_EXILE_INVALID');
    }

    const unpairedReader = safeParseCard(tidehollowSculler([tidehollowSculler().abilities![1]!]));
    expect(unpairedReader.ok).toBe(false);
    if (!unpairedReader.ok) {
      expect(unpairedReader.violations.map((entry) => entry.code)).toContain('SOURCE_LINKED_EXILE_INVALID');
    }
  });

  it('refuses invalid printedReturn, printedJoinedChoose, and target combinations', () => {
    const badReturnDest = safeParseCard({
      ...journeyToNowhere(),
      abilities: [
        journeyToNowhere().abilities![0]!,
        {
          kind: 'triggered',
          condition: 'selfLeavesBattlefield',
          effects: [
            {
              kind: 'moveSourceLinkedExile',
              destination: 'battlefieldUnderOwner',
              printedReturn: true,
            },
          ],
        },
      ],
    });
    expect(badReturnDest.ok).toBe(false);
    if (!badReturnDest.ok) {
      expect(badReturnDest.violations.map((entry) => entry.code)).toContain('SOURCE_LINKED_EXILE_INVALID');
    }

    const badReturnTrigger = safeParseCard(
      tidehollowSculler([
        tidehollowSculler().abilities![0]!,
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'moveSourceLinkedExile', destination: 'hand', printedReturn: true }],
        },
      ]),
    );
    expect(badReturnTrigger.ok).toBe(false);
    if (!badReturnTrigger.ok) {
      expect(badReturnTrigger.violations.map((entry) => entry.code)).toContain('SOURCE_LINKED_EXILE_INVALID');
    }

    const badTriggeringTarget = safeParseCard(
      brainMaggot([
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'chooseFromRevealedHand',
              target: { kind: 'triggeringPlayer' },
              filter: { excludeCardTypes: ['land'] },
              outcome: { kind: 'exileChosenUntilSourceLeaves' },
            },
          ],
        },
      ]),
    );
    expect(badTriggeringTarget.ok).toBe(false);
    if (!badTriggeringTarget.ok) {
      expect(badTriggeringTarget.violations.map((entry) => entry.code)).toContain(
        'SOURCE_LINKED_EXILE_INVALID',
      );
    }

    const badJoinedFlag = safeParseCard(
      brainMaggot([
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'chooseFromRevealedHand',
              target: { kind: 'targetOpponent' },
              filter: { cardTypes: ['instant', 'sorcery'] },
              outcome: { kind: 'mayCastWithoutPayingManaCost' },
              printedJoinedChoose: true,
            },
          ],
        },
      ]),
    );
    expect(badJoinedFlag.ok).toBe(false);
    if (!badJoinedFlag.ok) {
      expect(badJoinedFlag.violations.map((entry) => entry.code)).toContain('SOURCE_LINKED_EXILE_INVALID');
    }
  });
});
