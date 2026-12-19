import { describe, expect, it } from 'vitest';
import { EffectSchema, ModelEffectSchema, parseCard, renderOracleText, safeParseCard } from '@mtg/dsl';

const spell = (effects: readonly object[]) => ({
  kind: 'sorcery',
  id: 'tst-empath-spell',
  name: 'Probe Spell',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  effects,
});

const creature = (overrides: Record<string, unknown>) => ({
  kind: 'creature',
  id: 'tst-empath-creature',
  name: 'Probe Bear',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 3, G: 1 },
  colors: ['G'],
  power: 2,
  toughness: 2,
  subtypes: ['Elf'],
  keywords: [],
  abilities: [],
  ...overrides,
});

describe('revealTopCardToHandIfMatching', () => {
  it('renders standalone and scry-chained sentences exactly', () => {
    expect(
      renderOracleText(
        parseCard(spell([{ kind: 'revealTopCardToHandIfMatching', filter: { cardTypes: ['creature'] } }])),
      ),
    ).toBe("Reveal the top card of your library. If it's a creature card, put it into your hand.");

    expect(
      renderOracleText(
        parseCard(spell([{ kind: 'revealTopCardToHandIfMatching', filter: { cardTypes: ['artifact'] } }])),
      ),
    ).toBe("Reveal the top card of your library. If it's an artifact card, put it into your hand.");

    expect(
      renderOracleText(
        parseCard(spell([{ kind: 'revealTopCardToHandIfMatching', filter: { subtypes: ['Elf'] } }])),
      ),
    ).toBe("Reveal the top card of your library. If it's an Elf card, put it into your hand.");

    expect(
      renderOracleText(
        parseCard(
          creature({
            abilities: [
              {
                kind: 'triggered',
                condition: 'selfEnters',
                printedSourceReference: 'thisCreature',
                effects: [
                  { kind: 'scry', count: 2, printedReminder: 'toScry' },
                  { kind: 'revealTopCardToHandIfMatching', filter: { cardTypes: ['creature'] } },
                ],
              },
            ],
          }),
        ),
      ),
    ).toBe(
      "When this creature enters, scry 2, then reveal the top card of your library. If it's a creature card, put it into your hand. (To scry 2, look at the top two cards of your library, then put any number of them on the bottom and the rest on top in any order.)",
    );

    expect(
      renderOracleText(
        parseCard(
          creature({
            abilities: [
              {
                kind: 'triggered',
                condition: 'selfEnters',
                printedSourceReference: 'thisCreature',
                effects: [
                  { kind: 'scry', count: 2 },
                  { kind: 'revealTopCardToHandIfMatching', filter: { cardTypes: ['creature'] } },
                ],
              },
            ],
          }),
        ),
      ),
    ).toBe(
      "When this creature enters, scry 2, then reveal the top card of your library. If it's a creature card, put it into your hand.",
    );

    expect(
      renderOracleText(
        parseCard(
          spell([
            { kind: 'scry', count: 1, printedReminder: 'toScry' },
            { kind: 'revealTopCardToHandIfMatching', filter: { cardTypes: ['land'] } },
          ]),
        ),
      ),
    ).toBe(
      "Scry 1, then reveal the top card of your library. If it's a land card, put it into your hand. (To scry 1, look at the top card of your library, then you may put that card on the bottom.)",
    );
  });

  it('refuses an empty filter and unknown fields', () => {
    expect(safeParseCard(spell([{ kind: 'revealTopCardToHandIfMatching', filter: {} }])).ok).toBe(false);
    expect(
      safeParseCard(
        spell([
          { kind: 'revealTopCardToHandIfMatching', filter: { cardTypes: ['creature'] }, optional: true },
        ]),
      ).ok,
    ).toBe(false);
    expect(
      safeParseCard(
        spell([{ kind: 'revealTopCardToHandIfMatching', filter: { cardTypes: ['creature'] }, count: 2 }]),
      ).ok,
    ).toBe(false);
    expect(
      safeParseCard(
        spell([
          {
            kind: 'revealTopCardToHandIfMatching',
            filter: { cardTypes: ['creature'] },
            target: { kind: 'targetPlayer' },
          },
        ]),
      ).ok,
    ).toBe(false);
  });

  it('stays out of the generator and model vocabularies', () => {
    const effect = { kind: 'revealTopCardToHandIfMatching', filter: { cardTypes: ['creature'] } };
    expect(EffectSchema.safeParse(effect).success).toBe(false);
    expect(ModelEffectSchema.safeParse(effect).success).toBe(false);
  });
});

describe('revealTopCardsToHandMatching with bottom rest', () => {
  it('renders subtype and multi-type bottom-ordered reveals exactly', () => {
    expect(
      renderOracleText(
        parseCard(
          creature({
            keywords: ['trample'],
            printedKeywordReminders: ['trample'],
            abilities: [
              {
                kind: 'triggered',
                condition: 'selfEnters',
                printedSourceReference: 'thisCreature',
                effects: [
                  {
                    kind: 'revealTopCardsToHandMatching',
                    count: 4,
                    filter: { subtypes: ['Elf'] },
                    rest: 'bottom',
                  },
                ],
              },
            ],
          }),
        ),
      ),
    ).toBe(
      "Trample (This creature can deal excess combat damage to the player or planeswalker it's attacking.)\nWhen this creature enters, reveal the top four cards of your library. Put all Elf cards revealed this way into your hand and the rest on the bottom of your library in any order.",
    );

    expect(
      renderOracleText(
        parseCard(
          creature({
            keywords: ['flying'],
            abilities: [
              {
                kind: 'triggered',
                condition: 'selfEnters',
                printedSourceReference: 'thisCreature',
                effects: [
                  {
                    kind: 'revealTopCardsToHandMatching',
                    count: 3,
                    filter: { subtypes: ['Island'] },
                    rest: 'bottom',
                  },
                ],
              },
            ],
          }),
        ),
      ),
    ).toBe(
      'Flying\nWhen this creature enters, reveal the top three cards of your library. Put all Island cards revealed this way into your hand and the rest on the bottom of your library in any order.',
    );

    expect(
      renderOracleText(
        parseCard(
          spell([
            {
              kind: 'revealTopCardsToHandMatching',
              count: 2,
              filter: { cardTypes: ['creature', 'land'] },
              rest: 'bottom',
            },
          ]),
        ),
      ),
    ).toBe(
      'Reveal the top two cards of your library. Put all creature and land cards revealed this way into your hand and the rest on the bottom of your library in any order.',
    );
  });

  it('refuses single-card bottom windows, invalid rest values, and empty filters', () => {
    for (const bad of [
      { kind: 'revealTopCardsToHandMatching', count: 1, filter: { subtypes: ['Elf'] }, rest: 'bottom' },
      { kind: 'revealTopCardsToHandMatching', count: 4, filter: {}, rest: 'bottom' },
      { kind: 'revealTopCardsToHandMatching', count: 7, filter: { subtypes: ['Elf'] }, rest: 'bottom' },
      { kind: 'revealTopCardsToHandMatching', count: 4, filter: { subtypes: ['Elf'] }, rest: 'graveyard' },
      { kind: 'revealTopCardsToHandMatching', count: 4, filter: { subtypes: ['Elf'] }, rest: 'randomBottom' },
    ]) {
      expect(safeParseCard(spell([bad])).ok).toBe(false);
    }
  });
});
