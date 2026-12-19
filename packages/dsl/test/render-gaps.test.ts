import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '../src';

const SET = { code: 'TST', collectorNumber: 1 };

describe('indefinite articles before vowels', () => {
  const upkeep = (filter: object, excludeSource?: true) =>
    parseCard({
      kind: 'creature',
      id: 'tst-chimera',
      name: 'Probe Chimera',
      rarity: 'rare',
      set: SET,
      colors: ['U'],
      manaCost: { U: 1 },
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [{ kind: 'chooseFromBattlefield', filter, destination: 'hand', excludeSource }],
        },
      ],
    });

  it('prints an before enchantment and artifact and a before creature', () => {
    expect(renderOracleText(upkeep({ cardTypes: ['enchantment'] }))).toBe(
      "At the beginning of your upkeep, return an enchantment you control to its owner's hand.",
    );
    expect(renderOracleText(upkeep({ cardTypes: ['artifact'] }))).toBe(
      "At the beginning of your upkeep, return an artifact you control to its owner's hand.",
    );
    expect(renderOracleText(upkeep({ cardTypes: ['creature'] }))).toBe(
      "At the beginning of your upkeep, return a creature you control to its owner's hand.",
    );
    expect(renderOracleText(upkeep({ cardTypes: ['enchantment'] }, true))).toBe(
      "At the beginning of your upkeep, return another enchantment you control to its owner's hand.",
    );
  });

  it('prints an before Island in a landwalk reminder and a subtype trigger', () => {
    const aura = parseCard({
      kind: 'enchantment',
      id: 'tst-aura',
      name: 'Probe Aura',
      rarity: 'common',
      set: SET,
      colors: ['U'],
      manaCost: { U: 1 },
      subtypes: ['Aura'],
      aura: { enchant: 'creature', modifications: [{ kind: 'grantLandwalk', landType: 'Island' }] },
    });
    expect(renderOracleText(aura)).toBe(
      "Enchant creature\nEnchanted creature has islandwalk. (It can't be blocked as long as defending player controls an Island.)",
    );
  });
});

describe('each player draws, then discards', () => {
  const inquiry = (effects: object[]) =>
    parseCard({
      kind: 'sorcery',
      id: 'tst-inquiry',
      name: 'Burning Inquiry',
      rarity: 'common',
      set: SET,
      colors: ['R'],
      manaCost: { R: 1 },
      effects,
    });
  const draw = (count: number, players = 'eachPlayer') => ({
    kind: 'drawCards',
    count,
    target: { kind: 'noTarget' },
    players,
  });
  const discard = (extra: object, players = 'eachPlayer') => ({
    kind: 'discardCards',
    target: { kind: 'noTarget' },
    players,
    ...extra,
  });

  it('joins a sweep draw and a sweep discard of the same players', () => {
    expect(renderOracleText(inquiry([draw(3), discard({ count: 3, random: true })]))).toBe(
      'Each player draws three cards, then discards three cards at random.',
    );
    expect(renderOracleText(inquiry([draw(1), discard({ count: 1 })]))).toBe(
      'Each player draws a card, then discards a card.',
    );
  });

  it('keeps two sentences when the players differ', () => {
    expect(renderOracleText(inquiry([draw(2), discard({ count: 2 }, 'eachOpponent')]))).toBe(
      'Each player draws two cards. Each opponent discards two cards.',
    );
  });
});

describe('color protection reminder', () => {
  const stag = (extra: object) =>
    parseCard({
      kind: 'creature',
      id: 'tst-stag',
      name: 'Great Sable Stag',
      rarity: 'rare',
      set: SET,
      colors: ['G'],
      manaCost: { generic: 1, G: 2 },
      power: 3,
      toughness: 3,
      keywordAbilities: [
        { kind: 'protection', quality: { kind: 'color', color: 'U' } },
        { kind: 'protection', quality: { kind: 'color', color: 'B' } },
      ],
      ...extra,
    });

  it('glosses every named color only when requested', () => {
    expect(renderOracleText(stag({}))).toBe('Protection from blue and from black');
    expect(renderOracleText(stag({ printedProtectionColorReminder: true }))).toBe(
      "Protection from blue and from black (This creature can't be blocked, targeted, dealt damage, or enchanted by anything blue or black.)",
    );
  });

  it('glosses a single color', () => {
    const knight = stag({
      keywordAbilities: [{ kind: 'protection', quality: { kind: 'color', color: 'W' } }],
      printedProtectionColorReminder: true,
    });
    expect(renderOracleText(knight)).toBe(
      "Protection from white (This creature can't be blocked, targeted, dealt damage, or enchanted by anything white.)",
    );
  });

  it('leaves a subtype protection bare', () => {
    const humans = stag({
      keywordAbilities: [{ kind: 'protection', quality: { kind: 'subtype', subtype: 'Human' } }],
      printedProtectionColorReminder: true,
    });
    expect(renderOracleText(humans)).toBe('Protection from Humans');
  });
});
