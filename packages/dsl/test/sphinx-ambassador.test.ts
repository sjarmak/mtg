import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const SPHINX_AMBASSADOR_ORACLE =
  "Flying\nWhenever this creature deals combat damage to a player, search that player's library for a card, then that player chooses a card name. If you searched for a creature card that doesn't have that name, you may put it onto the battlefield under your control. Then that player shuffles.";

const SEARCH_THEN_NAME = { kind: 'searchLibraryThenOwnerNamesCard', target: { kind: 'triggeringPlayer' } };

function ambassador(condition = 'selfDealsCombatDamageToPlayer'): CardInput {
  return {
    kind: 'creature',
    id: 'm10-sphinx-ambassador',
    name: 'Sphinx Ambassador',
    rarity: 'mythic',
    set: { code: 'M10', collectorNumber: 73 },
    colors: ['U'],
    manaCost: { generic: 5, U: 2 },
    subtypes: ['Sphinx'],
    keywords: ['flying'],
    power: 5,
    toughness: 5,
    abilities: [
      {
        kind: 'triggered',
        condition,
        printedSourceReference: 'thisCreature',
        effects: [SEARCH_THEN_NAME],
      },
    ],
  } as unknown as CardInput;
}

function codes(input: CardInput): string[] {
  const result = safeParseCard(input);
  return result.ok ? [] : result.violations.map((found) => found.code);
}

describe('a library search followed by the searched player naming a card', () => {
  it('prints Sphinx Ambassador exactly', () => {
    const result = safeParseCard(ambassador());
    if (!result.ok) throw new Error(JSON.stringify(result.violations));
    expect(renderOracleText(parseCard(ambassador()))).toBe(SPHINX_AMBASSADOR_ORACLE);
  });

  it('is legal only on the combat-damage-to-a-player trigger', () => {
    expect(codes(ambassador('selfAttacks'))).toContain('ABILITY_ILLEGAL_ON_CARD_TYPE');
  });
});
