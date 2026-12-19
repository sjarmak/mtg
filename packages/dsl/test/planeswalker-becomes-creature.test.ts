import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const BECOMES = {
  kind: 'animateSourceUntilEndOfTurn',
  sourcePlaneswalker: true,
  printedDurationFirst: true,
  power: 5,
  toughness: 5,
  colors: ['W'],
  subtypes: ['Human', 'Soldier', 'Ally'],
  keywords: [],
  indestructible: true,
  target: { kind: 'selfPermanent' },
} as const;

const JURA_BECOMES = {
  kind: 'animateSourceUntilEndOfTurn',
  sourcePlaneswalker: true,
  printedDurationFirst: true,
  power: 6,
  toughness: 6,
  colors: ['W'],
  subtypes: ['Human', 'Soldier'],
  keywords: [],
  target: { kind: 'selfPermanent' },
} as const;

function walker(name: string, colors: readonly string[], effects: readonly unknown[]) {
  return {
    kind: 'planeswalker',
    id: 'tst-becomes',
    name,
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 4, W: 2 },
    colors,
    supertypes: ['legendary'],
    subtypes: ['Gideon'],
    startingLoyalty: 4,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost: 0, effects }],
  };
}

describe('planeswalker animation', () => {
  it('renders the Oracle line for Gideon, Ally of Zendikar and for Gideon Jura with its prevention', () => {
    expect(renderOracleText(parseCard(walker('Gideon, Probe', ['W'], [BECOMES])))).toBe(
      "0: Until end of turn, Gideon becomes a 5/5 Human Soldier Ally creature with indestructible that's still a planeswalker.",
    );
    const jura = [
      JURA_BECOMES,
      { kind: 'preventAllDamageToTarget', printedPronoun: 'him', target: { kind: 'selfPermanent' } },
    ];
    expect(renderOracleText(parseCard(walker('Gideon Probe', ['W'], jura)))).toBe(
      "0: Until end of turn, Gideon Probe becomes a 6/6 Human Soldier creature that's still a planeswalker. Prevent all damage that would be dealt to him this turn.",
    );
  });

  it('refuses an animation whose colors differ from the planeswalker, since the face keeps its own', () => {
    expect(safeParseCard(walker('Gideon, Probe', ['R'], [BECOMES])).ok).toBe(false);
  });
});
