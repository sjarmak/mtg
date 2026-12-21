/**
 * What a card costs to *use* is a color the deck has to make.
 *
 * `checkColorIdentity` derives `colors` from the printed cost, and it refuses a
 * noncreature artifact whose printed cost is not colorless. So a chest that
 * opens for {1}{G} is a card the DSL calls colorless, and before this both
 * `cardColors` and `measureDemand` believed it: the builder offered it to all
 * ten pairs and built no green for it. The deck that drew it owned a blank whose
 * whole text was one line it could not pay for.
 *
 * Equip is the shape a real generated set already prints — `out/XMP-equip`
 * carries five attach abilities — and it needs no arm of its own, because an
 * equip clause is an activated ability carrying `attach` (`AbilitySchema`).
 * That is asserted here rather than assumed.
 */
import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { Color } from '@mtg/dsl';
import {
  buildDeck,
  cardColors,
  castColors,
  deckColors,
  DEFAULT_SCORE_WEIGHTS,
  evaluateCard,
  evaluatePool,
  isPlayableIn,
  isRemovalCard,
  measureDemand,
  resolveConfig,
} from '@mtg/deckbuild';

const CONFIG = resolveConfig();

type ManaCostInput = Record<'generic' | Color, number>;

const NO_COST: ManaCostInput = { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0 };

/** An artifact whose printed cost is colorless and whose ability is not. */
function chest(cost: Partial<ManaCostInput>): Card {
  return parseCard({
    kind: 'artifact',
    id: 'ac-chest',
    name: 'Sealed Chest',
    rarity: 'common',
    set: { code: 'ACT', collectorNumber: 1 },
    manaCost: { generic: 2 },
    colors: [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { ...NO_COST, ...cost } },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ],
  } satisfies CardInput);
}

describe('a colored activation cost is part of a card colors', () => {
  it('reads the color off an artifact whose printed cost cannot carry it', () => {
    expect(cardColors(chest({ generic: 1, G: 1 }))).toEqual(['G']);
  });

  /**
   * The guard against widening the union with something looser than
   * `colorsFromCost`: generic mana is not a color and must not become one, or
   * every card in the set turns five-colored and the first assertion passes for
   * the wrong reason.
   */
  it('leaves a card whose activation is purely generic exactly as printed', () => {
    expect(cardColors(chest({ generic: 3 }))).toEqual([]);
  });

  /**
   * Equip needs no arm of its own. If this goes red while the chest cases stay
   * green, someone has narrowed the activated arm to exclude `attach`.
   */
  it('counts an equip cost, which is an activated ability carrying attach', () => {
    const sword = parseCard({
      kind: 'artifact',
      id: 'ac-sword',
      name: 'Borrowed Blade',
      rarity: 'uncommon',
      set: { code: 'ACT', collectorNumber: 2 },
      manaCost: { generic: 2 },
      colors: [],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...NO_COST, generic: 2, W: 1 } },
          attach: { modifications: [{ kind: 'statBonus', power: 2, toughness: 0 }] },
          effects: [],
        },
      ],
    } satisfies CardInput);
    expect(cardColors(sword)).toEqual(['W']);
  });
});

describe('the mana base counts the color an ability is paid in', () => {
  it('files the activation requirement at the turn both halves are affordable', () => {
    const demand = measureDemand(
      evaluatePool([chest({ generic: 1, G: 1 })], DEFAULT_SCORE_WEIGHTS),
      CONFIG.manaBase,
    );
    expect(demand.G.pipCount).toBe(1);
    // 2 to cast plus 2 to open. Filed at spell.manaValue alone this is 2, which
    // is the mutation this assertion exists to catch.
    expect(demand.G.earliest?.manaValue).toBe(4);
  });

  it('reports no demand for a color no cost on the card mentions', () => {
    const demand = measureDemand(
      evaluatePool([chest({ generic: 1, G: 1 })], DEFAULT_SCORE_WEIGHTS),
      CONFIG.manaBase,
    );
    expect(demand.R.pipCount).toBe(0);
    expect(demand.R.earliest).toBeUndefined();
  });
});

describe('castColors vs optional off-color activated abilities (R/G + {W} activation)', () => {
  function dissentingCaptain(id: string): Card {
    return parseCard({
      kind: 'creature',
      id,
      name: 'Dissenting Captain',
      rarity: 'mythic',
      set: { code: 'ACT', collectorNumber: 205 },
      supertypes: ['legendary'],
      subtypes: ['Human', 'Warrior'],
      manaCost: { generic: 3, R: 1, G: 1 },
      colors: ['R', 'G'],
      power: 3,
      toughness: 4,
      keywords: ['vigilance', 'haste'],
      keywordAbilities: [{ kind: 'flash' }, { kind: 'doubleStrike' }],
      abilities: [
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          modification: { kind: 'grantKeyword', keyword: 'haste' },
        },
        {
          kind: 'activated',
          cost: { mana: { ...NO_COST, W: 1 }, tapSelf: true },
          effects: [{ kind: 'untapPermanent', target: { kind: 'targetCreature' } }],
        },
      ],
    } satisfies CardInput);
  }

  function testedStriker(): Card {
    return parseCard({
      kind: 'planeswalker',
      id: 'act-144-walker',
      name: 'Tested Striker',
      rarity: 'mythic',
      set: { code: 'ACT', collectorNumber: 144 },
      supertypes: ['legendary'],
      subtypes: ['Warrior'],
      manaCost: { generic: 2, R: 1, G: 1 },
      colors: ['R', 'G'],
      startingLoyalty: 4,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: { ...NO_COST } },
          effects: [
            {
              kind: 'grantKeywordUntilEndOfTurn',
              keyword: 'doubleStrike',
              target: { kind: 'targetCreature' },
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: -2,
          cost: { mana: { ...NO_COST } },
          effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
        },
      ],
    } satisfies CardInput);
  }

  function pleaDecree(): Card {
    return parseCard({
      kind: 'sorcery',
      id: 'act-152-plea',
      name: 'Plea // Decree',
      rarity: 'uncommon',
      set: { code: 'ACT', collectorNumber: 152 },
      manaCost: { generic: 1, W: 1, G: 1 },
      colors: ['W', 'G'],
      splitSpell: {
        aftermath: true,
        faces: [
          {
            kind: 'sorcery',
            name: 'Plea',
            manaCost: { G: 1 },
            colors: ['G'],
            effects: [
              { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'targetCreature' } },
            ],
          },
          {
            kind: 'sorcery',
            name: 'Decree',
            manaCost: { generic: 1, W: 1 },
            colors: ['W'],
            effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
          },
        ],
      },
    } satisfies CardInput);
  }

  function splashFlyer(): Card {
    return parseCard({
      kind: 'creature',
      id: 'act-143-flyer',
      name: 'Splash Flyer',
      rarity: 'uncommon',
      set: { code: 'ACT', collectorNumber: 143 },
      manaCost: { U: 1, G: 1 },
      colors: ['U', 'G'],
      power: 1,
      toughness: 3,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...NO_COST, generic: 3, U: 1, G: 1 } },
          effects: [
            { kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } },
            { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
          ],
        },
      ],
    } satisfies CardInput);
  }

  function rgFiller(index: number, color: 'R' | 'G'): Card {
    const generic = [1, 2, 3, 5][index % 4] ?? 2;
    const cost = color === 'R' ? { generic, R: 1 } : { generic, G: 1 };
    return parseCard({
      kind: 'creature',
      id: `rg-filler-${color.toLowerCase()}-${String(index)}`,
      name: `RG Filler ${color} ${String(index)}`,
      rarity: 'common',
      set: { code: 'ACT', collectorNumber: 100 + index },
      manaCost: cost,
      colors: [color],
      power: 2 + (index % 3),
      toughness: 2 + (index % 3),
    } satisfies CardInput);
  }

  it('keeps castColors and cardColors on R/G for an R/G creature with {W} activation while preserving true off-color cast spells', () => {
    const captain = dissentingCaptain('act-205-captain-1');
    expect(castColors(captain)).toEqual(['R', 'G']);
    expect(cardColors(captain)).toEqual(['R', 'G']);
    expect(isPlayableIn(captain, ['R', 'G'])).toBe(true);
    expect(isPlayableIn(captain, ['W', 'R'])).toBe(false);
    expect(isPlayableIn(captain, ['W', 'G'])).toBe(false);

    const plea = pleaDecree();
    expect(castColors(plea)).toEqual(['W', 'G']);
    expect(isPlayableIn(plea, ['R', 'G'])).toBe(false);

    const flyer = splashFlyer();
    expect(castColors(flyer)).toEqual(['U', 'G']);
    expect(isPlayableIn(flyer, ['R', 'G'])).toBe(false);
  });

  it('does not credit off-color activated removal or inflate weak bodies with unpayable activations', () => {
    const offColorRemovalCreature = parseCard({
      kind: 'creature',
      id: 'off-color-removal',
      name: 'Off-Color Activated Removal',
      rarity: 'uncommon',
      set: { code: 'ACT', collectorNumber: 9 },
      manaCost: { generic: 1, R: 1 },
      colors: ['R'],
      power: 2,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...NO_COST, W: 2 }, tapSelf: true },
          effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
        },
      ],
    } satisfies CardInput);
    const vanillaBear = parseCard({
      kind: 'creature',
      id: 'vanilla-bear',
      name: 'Vanilla Bear',
      rarity: 'common',
      set: { code: 'ACT', collectorNumber: 10 },
      manaCost: { generic: 1, R: 1 },
      colors: ['R'],
      power: 2,
      toughness: 1,
    } satisfies CardInput);

    expect(cardColors(offColorRemovalCreature)).toEqual(['R']);
    expect(isRemovalCard(offColorRemovalCreature, DEFAULT_SCORE_WEIGHTS)).toBe(false);
    const evalRemoval = evaluateCard(offColorRemovalCreature, DEFAULT_SCORE_WEIGHTS);
    const evalVanilla = evaluateCard(vanillaBear, DEFAULT_SCORE_WEIGHTS);
    expect(evalRemoval.isRemoval).toBe(false);
    expect(evalRemoval.score - evalVanilla.score).toBeLessThan(0.25);
  });

  it('includes both R/G+{W} captain copies and the R/G planeswalker in RG while cutting off-color cast spells', () => {
    const captain1 = dissentingCaptain('act-205-captain-1');
    const captain2 = dissentingCaptain('act-205-captain-2');
    const walker = testedStriker();
    const plea = pleaDecree();
    const flyer = splashFlyer();

    const pool: Card[] = [
      plea,
      flyer,
      captain1,
      captain2,
      walker,
      ...Array.from({ length: 12 }, (_unused, i) => rgFiller(i, 'R')),
      ...Array.from({ length: 12 }, (_unused, i) => rgFiller(i + 20, 'G')),
    ];

    const built = buildDeck(pool);
    expect(built.colorPair).toEqual(['R', 'G']);
    const spellIds = built.spells.map((card) => card.id);
    expect(spellIds).toContain('act-205-captain-1');
    expect(spellIds).toContain('act-205-captain-2');
    expect(spellIds).toContain('act-144-walker');
    expect(spellIds).not.toContain('act-152-plea');
    expect(spellIds).not.toContain('act-143-flyer');

    expect(built.spells).toHaveLength(23);
    expect(built.lands).toHaveLength(17);
    expect(built.manaBase.landsByColor.W).toBe(0);
    expect(deckColors(built)).toEqual(['R', 'G']);
    expect(built.shortfalls.filter((shortfall) => shortfall.kind === 'colorSources')).toEqual([]);
  });
});
