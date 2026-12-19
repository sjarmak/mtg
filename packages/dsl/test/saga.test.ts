import { describe, expect, it } from 'vitest';
import {
  chapterLabel,
  isSagaCard,
  parseCard,
  parseRomanNumeral,
  renderOracleText,
  romanNumeral,
  safeParseCard,
  sagaFinalChapter,
  sagaReminderText,
  validateCard,
} from '@mtg/dsl';

const HISTORY_LIKE = {
  kind: 'enchantment' as const,
  id: 'tst-chronicle',
  name: 'Chronicle of Dawn',
  rarity: 'rare' as const,
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, W: 2 },
  colors: ['W'] as const,
  subtypes: ['Saga'],
  abilities: [
    {
      kind: 'triggered' as const,
      condition: 'structured' as const,
      event: { kind: 'chapter' as const, chapters: [1, 2] },
      effects: [
        {
          kind: 'createToken' as const,
          count: 1,
          token: {
            name: 'Knight',
            colors: ['W'] as const,
            subtypes: ['Knight'],
            power: 2,
            toughness: 2,
            keywords: ['vigilance'] as const,
          },
        },
      ],
    },
    {
      kind: 'triggered' as const,
      condition: 'structured' as const,
      event: { kind: 'chapter' as const, chapters: [3] },
      effects: [
        {
          kind: 'pumpUntilEndOfTurn' as const,
          power: 2,
          toughness: 1,
          target: { kind: 'noTarget' as const },
          scope: 'permanentsYouControl' as const,
          scopeFilter: { subtypes: ['Knight'] },
        },
      ],
    },
  ],
};

describe('Saga cards (CR 714)', () => {
  it('converts chapter roman numerals in both directions', () => {
    expect(romanNumeral(1)).toBe('I');
    expect(romanNumeral(3)).toBe('III');
    expect(romanNumeral(4)).toBe('IV');
    expect(romanNumeral(6)).toBe('VI');
    expect(parseRomanNumeral('I')).toBe(1);
    expect(parseRomanNumeral('IV')).toBe(4);
    expect(parseRomanNumeral('VI')).toBe(6);
    expect(parseRomanNumeral('IIII')).toBeUndefined();
    expect(parseRomanNumeral('XI')).toBeUndefined();
    expect(chapterLabel([1, 2])).toBe('I, II');
  });

  it('parses, validates and renders a Saga with grouped chapters', () => {
    const card = parseCard(HISTORY_LIKE);
    expect(isSagaCard(card)).toBe(true);
    expect(sagaFinalChapter(card.abilities)).toBe(3);
    expect(renderOracleText(card)).toBe(
      [
        sagaReminderText(3),
        'I, II — Create a 2/2 white Knight creature token with vigilance.',
        'III — Knights you control get +2/+1 until end of turn.',
      ].join('\n'),
    );
  });

  it('renders thisSaga printed source references on chapter damage effects', () => {
    const card = parseCard({
      kind: 'enchantment',
      id: 'tst-eruption',
      name: 'Fiery Chronicle',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 2, R: 1 },
      colors: ['R'],
      subtypes: ['Saga'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'chapter', chapters: [1] },
          printedSourceReference: 'thisSaga',
          effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'noTarget' }, players: 'eachOpponent' }],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'chapter', chapters: [2] },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    expect(renderOracleText(card)).toBe(
      [
        '(As this Saga enters and after your draw step, add a lore counter. Sacrifice after II.)',
        'I — This Saga deals 2 damage to each opponent.',
        'II — Draw a card.',
      ].join('\n'),
    );
  });

  it('supports Enchantment Creature — Saga cards', () => {
    const card = parseCard({
      kind: 'creature',
      enchantment: true,
      id: 'tst-summon',
      name: 'Summon: Spark',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: { generic: 2, R: 1 },
      colors: ['R'],
      subtypes: ['Saga', 'Elemental'],
      power: 3,
      toughness: 2,
      keywords: ['haste'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'chapter', chapters: [1, 2] },
          effects: [{ kind: 'addMana', produces: ['R'], amount: 1 }],
        },
      ],
    });
    expect(isSagaCard(card)).toBe(true);
    expect(sagaFinalChapter(card.abilities)).toBe(2);
    expect(renderOracleText(card)).toContain(sagaReminderText(2));
    expect(renderOracleText(card)).toContain('I, II — Add {R}.');
  });

  it('rejects malformed Sagas and chapter abilities on non-Sagas', () => {
    expect(
      validateCard({
        ...HISTORY_LIKE,
        subtypes: [],
      }),
    ).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'SAGA_INVALID', path: 'abilities' })]));

    expect(
      validateCard({
        ...HISTORY_LIKE,
        abilities: [],
      }),
    ).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'SAGA_INVALID', path: 'abilities' })]));

    expect(
      validateCard({
        ...HISTORY_LIKE,
        abilities: [
          {
            kind: 'triggered',
            condition: 'structured',
            event: { kind: 'chapter', chapters: [1] },
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          },
          {
            kind: 'triggered',
            condition: 'structured',
            event: { kind: 'chapter', chapters: [3] },
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          },
        ],
      }),
    ).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'SAGA_INVALID', path: 'abilities' })]));

    expect(
      safeParseCard({
        ...HISTORY_LIKE,
        abilities: [
          {
            kind: 'triggered',
            condition: 'structured',
            event: { kind: 'chapter', chapters: [2, 1] },
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          },
        ],
      }).ok,
    ).toBe(false);
  });
});
