import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '@mtg/dsl';

const AURA = {
  kind: 'enchantment',
  id: 'test-eternal-thirst',
  name: 'Eternal Thirst',
  set: { code: 'TST', collectorNumber: 1 },
  rarity: 'common',
  manaCost: { generic: 1, B: 1 },
  colors: ['B'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    printedKeywordReminder: 'alternate',
    modifications: [
      { kind: 'grantKeyword', keyword: 'lifelink' },
      {
        kind: 'grantTriggeredAbility',
        ability: {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'dies',
            subject: { controller: 'opponent', filter: { cardTypes: ['creature'] } },
          },
          effects: [
            { kind: 'putCounters', count: 1, counter: 'plusOnePlusOne', target: { kind: 'selfCreature' } },
          ],
        },
      },
    ],
  },
} as const;

describe('an Aura that grants a keyword and a quoted ability', () => {
  it('prints one sentence joined with "and" and the named-creature lifelink reminder', () => {
    expect(renderOracleText(parseCard(AURA))).toBe(
      'Enchant creature\n' +
        'Enchanted creature has lifelink and "Whenever a creature an opponent controls dies, put a +1/+1 counter on this creature." (Damage dealt by a creature with lifelink also causes its controller to gain that much life.)',
    );
  });

  it('prints the shared reminder when the plain flag is used', () => {
    const plain = { ...AURA, aura: { ...AURA.aura, printedKeywordReminder: true } };
    expect(renderOracleText(parseCard(plain))).toContain(
      '(Damage dealt by the creature also causes its controller to gain that much life.)',
    );
  });
});

describe('a Bestow grant of two keywords', () => {
  it('joins them with "and", never "or"', () => {
    const card = parseCard({
      kind: 'creature',
      id: 'test-bestow-two',
      name: 'Twin Archon',
      set: { code: 'TST', collectorNumber: 2 },
      rarity: 'common',
      manaCost: { generic: 3, W: 1 },
      colors: ['W'],
      enchantment: true,
      subtypes: ['Archon'],
      power: 2,
      toughness: 2,
      keywords: ['flying', 'firstStrike'],
      bestow: {
        manaCost: { generic: 5, W: 2 },
        modifications: [
          { kind: 'statBonus', power: 2, toughness: 2 },
          { kind: 'grantKeyword', keyword: 'flying' },
          { kind: 'grantKeyword', keyword: 'firstStrike' },
        ],
      },
    });
    expect(renderOracleText(card).split('\n').at(-1)).toBe(
      'Enchanted creature gets +2/+2 and has flying and first strike.',
    );
  });
});
