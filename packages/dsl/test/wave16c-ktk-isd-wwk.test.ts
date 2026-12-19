import { describe, expect, it } from 'vitest';
import { mana, parseCard, renderOracleText, validateCard } from '@mtg/dsl';

describe('Wave 16C DSL schema, validation, and Oracle rendering', () => {
  it('validates and renders Abzan Charm distributed +1/+1 counters', () => {
    const abzanCharm = parseCard({
      kind: 'instant',
      id: 'ktk-175',
      name: 'Abzan Charm',
      rarity: 'uncommon',
      set: { code: 'KTK', collectorNumber: 175 },
      manaCost: mana({ W: 1, B: 1, G: 1 }),
      colors: ['W', 'B', 'G'],
      effects: [],
      modes: [
        {
          effects: [
            {
              kind: 'exileTarget',
              target: { kind: 'targetCreature', restriction: { kind: 'minPower', power: 3 } },
            },
          ],
        },
        {
          effects: [
            { kind: 'drawCards', count: 2, target: { kind: 'noTarget' } },
            { kind: 'loseLife', amount: 2, target: { kind: 'noTarget' }, printedJoinedAfterDraw: 'youLose' },
          ],
        },
        {
          effects: [
            {
              kind: 'putCounters',
              counter: 'plusOnePlusOne',
              count: 2,
              target: { kind: 'targetCreature', minimum: 1, count: 2 },
              division: { kind: 'asYouChoose' },
            },
          ],
        },
      ],
    });

    expect(renderOracleText(abzanCharm)).toBe(
      'Choose one —\n• Exile target creature with power 3 or greater.\n• You draw two cards and you lose 2 life.\n• Distribute two +1/+1 counters among one or two target creatures.',
    );
  });

  it('validates and renders Anafenza, the Foremost and gates creatureCardsToGraveyardAreExiled to eachOpponent', () => {
    const anafenza = parseCard({
      kind: 'creature',
      id: 'ktk-177',
      name: 'Anafenza, the Foremost',
      rarity: 'mythic',
      set: { code: 'KTK', collectorNumber: 177 },
      manaCost: mana({ W: 1, B: 1, G: 1 }),
      colors: ['W', 'B', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Soldier'],
      power: 4,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          printedSourceReference: 'cardNameBeforeComma',
          effects: [
            {
              kind: 'putCounters',
              counter: 'plusOnePlusOne',
              count: 1,
              target: {
                kind: 'targetCreatureYouControl',
                excludeSource: true,
                restriction: { kind: 'tapped' },
              },
            },
          ],
        },
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'creatureCardsToGraveyardAreExiled',
        },
      ],
    });

    expect(renderOracleText(anafenza)).toBe(
      "Whenever Anafenza attacks, put a +1/+1 counter on another target tapped creature you control.\nIf a nontoken creature an opponent owns would die or a creature card not on the battlefield would be put into an opponent's graveyard, exile that card instead.",
    );

    const badScope = validateCard({
      ...anafenza,
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'creatureCardsToGraveyardAreExiled' },
      ],
    });
    expect(badScope.some((v) => v.code === 'STATIC_PLAYER_RULE_SCOPE_INVALID')).toBe(true);
  });

  it('validates and renders Evil Twin and Jwari Shapeshifter and restricts sameNameAsSource to creature permanent abilities', () => {
    const evilTwin = parseCard({
      kind: 'creature',
      id: 'isd-212',
      name: 'Evil Twin',
      rarity: 'rare',
      set: { code: 'ISD', collectorNumber: 212 },
      manaCost: mana({ generic: 2, U: 1, B: 1 }),
      colors: ['U', 'B'],
      subtypes: ['Shapeshifter'],
      power: 0,
      toughness: 0,
      entryReplacement: {
        kind: 'entersAsCopyOfCreature',
        except: {
          addActivatedAbilities: [
            {
              kind: 'activated',
              cost: { mana: mana({ U: 1, B: 1 }), tapSelf: true },
              effects: [
                {
                  kind: 'destroyPermanent',
                  target: { kind: 'targetCreature', restriction: { kind: 'sameNameAsSource' } },
                },
              ],
            },
          ],
        },
      },
    });
    expect(renderOracleText(evilTwin)).toBe(
      'You may have this creature enter as a copy of any creature on the battlefield, except it has "{U}{B}, {T}: Destroy target creature with the same name as this creature."',
    );

    const jwari = parseCard({
      kind: 'creature',
      id: 'wwk-32',
      name: 'Jwari Shapeshifter',
      rarity: 'rare',
      set: { code: 'WWK', collectorNumber: 32 },
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      subtypes: ['Shapeshifter', 'Ally'],
      power: 0,
      toughness: 0,
      entryReplacement: {
        kind: 'entersAsCopyOfCreature',
        filter: { subtypes: ['Ally'] },
      },
    });
    expect(renderOracleText(jwari)).toBe(
      'You may have this creature enter as a copy of any Ally creature on the battlefield.',
    );

    const spellWithSameName = validateCard({
      kind: 'instant',
      id: 'bad-same-name-spell',
      name: 'Bad Same Name',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetCreature', restriction: { kind: 'sameNameAsSource' } },
        },
      ],
    });
    expect(spellWithSameName.some((v) => v.code === 'ILLEGAL_TARGET_RESTRICTION')).toBe(true);
  });

  it('validates and renders Agadeem Occultist and Smother', () => {
    const occultist = parseCard({
      kind: 'creature',
      id: 'wwk-48',
      name: 'Agadeem Occultist',
      rarity: 'rare',
      set: { code: 'WWK', collectorNumber: 48 },
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      subtypes: ['Human', 'Shaman', 'Ally'],
      power: 0,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true },
          effects: [
            {
              kind: 'returnFromGraveyard',
              control: 'you',
              target: { kind: 'targetCardInOpponentsGraveyard', filter: { cardTypes: ['creature'] } },
              ifManaValueAtMost: { kind: 'countMatching', whose: 'you', filter: { subtypes: ['Ally'] } },
            },
          ],
        },
      ],
    });
    expect(renderOracleText(occultist)).toBe(
      "{T}: Put target creature card from an opponent's graveyard onto the battlefield under your control if its mana value is less than or equal to the number of Allies you control.",
    );

    const badHandCap = validateCard({
      ...occultist,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true },
          effects: [
            {
              kind: 'returnFromGraveyard',
              destination: 'hand',
              target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
              ifManaValueAtMost: 2,
            },
          ],
        },
      ],
    });
    expect(badHandCap.some((v) => v.code === 'EFFECT_PARAM_OUT_OF_RANGE')).toBe(true);

    const smother = parseCard({
      kind: 'instant',
      id: 'wwk-68',
      name: 'Smother',
      rarity: 'uncommon',
      set: { code: 'WWK', collectorNumber: 68 },
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetCreature', filter: { maxManaValue: 3 } },
          noRegenerate: true,
        },
      ],
    });
    expect(renderOracleText(smother)).toBe(
      "Destroy target creature with mana value 3 or less. It can't be regenerated.",
    );

    const badNoRegen = validateCard({
      ...smother,
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetCreature', filter: { colors: ['G'] } },
          noRegenerate: true,
        },
      ],
    });
    expect(badNoRegen.some((v) => v.code === 'ILLEGAL_TARGET_FILTER')).toBe(true);
  });
});
