import { describe, expect, it } from 'vitest';
import type { Card, CardInput, Color } from '@mtg/dsl';
import { BASIC_LANDS, isLand, parseCard } from '@mtg/dsl';
import {
  buildDeck,
  checkUnknownConfigKeys,
  deckColors,
  DEFAULT_SCORE_WEIGHTS,
  evaluateCard,
  externalRatingAdjustment,
  hasShortfall,
  resolveConfig,
  spellCount,
} from '@mtg/deckbuild';
import { makeMixedPool } from './helpers/pool';

function makeCreature(
  id: string,
  name: string,
  setCode: string,
  collectorNumber: number,
  manaCost: Extract<CardInput, { kind: 'creature' }>['manaCost'],
  colors: readonly Color[],
  power: number,
  toughness: number,
  extra: Partial<Extract<CardInput, { kind: 'creature' }>> = {},
): Card {
  return parseCard({
    kind: 'creature',
    id,
    name,
    rarity: 'common',
    set: { code: setCode, collectorNumber },
    manaCost,
    colors,
    power,
    toughness,
    ...extra,
  } as CardInput);
}

function makeM12PoolWithTrapsAndBombs(): {
  readonly pool: readonly Card[];
  readonly ratings: ReadonlyMap<string, number>;
} {
  const pool: Card[] = [
    // Unplayable traps (<= 1.0) including colorless 2-drop artifact Kraken's Eye (0.65)
    parseCard({
      kind: 'artifact',
      id: 'm12-krakens-eye',
      name: "Kraken's Eye",
      rarity: 'uncommon',
      set: { code: 'M12', collectorNumber: 211 },
      manaCost: { generic: 2 },
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'aPlayerCastsBlueSpell',
          optional: true,
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }),
    parseCard({
      kind: 'artifact',
      id: 'm12-angels-feather',
      name: "Angel's Feather",
      rarity: 'uncommon',
      set: { code: 'M12', collectorNumber: 206 },
      manaCost: { generic: 2 },
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'aPlayerCastsWhiteSpell',
          optional: true,
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }),
    parseCard({
      kind: 'instant',
      id: 'm12-angels-mercy',
      name: "Angel's Mercy",
      rarity: 'common',
      set: { code: 'M12', collectorNumber: 4 },
      manaCost: { generic: 2, W: 2 },
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 7, target: { kind: 'noTarget' } }],
    }),
    // Even an enchantment whose static looks positive to the base heuristic stays cut if rated <= 1.0
    parseCard({
      kind: 'enchantment',
      id: 'm12-personal-sanctuary',
      name: 'Personal Sanctuary',
      rarity: 'rare',
      set: { code: 'M12', collectorNumber: 30 },
      manaCost: { generic: 2, W: 1 },
      colors: ['W'],
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          modification: { kind: 'statBonus', power: 0, toughness: 1 },
        },
      ],
    }),

    // Red/Black M12 core with format bombs and solid playables
    makeCreature('m12-inferno-titan', 'Inferno Titan', 'M12', 146, { generic: 4, R: 2 }, ['R'], 6, 6, {
      rarity: 'mythic',
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { R: 1 } },
          effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } }],
        },
        {
          kind: 'triggered',
          condition: 'selfEntersOrAttacks',
          effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
        },
      ],
    }),
    parseCard({
      kind: 'instant',
      id: 'm12-doom-blade',
      name: 'Doom Blade',
      rarity: 'uncommon',
      set: { code: 'M12', collectorNumber: 95 },
      manaCost: { generic: 1, B: 1 },
      colors: ['B'],
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }),
    parseCard({
      kind: 'instant',
      id: 'm12-incinerate',
      name: 'Incinerate',
      rarity: 'common',
      set: { code: 'M12', collectorNumber: 145 },
      manaCost: { generic: 1, R: 1 },
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }),
    parseCard({
      kind: 'instant',
      id: 'm12-shock',
      name: 'Shock',
      rarity: 'common',
      set: { code: 'M12', collectorNumber: 154 },
      manaCost: { R: 1 },
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }),
    makeCreature('m12-blood-ogre', 'Blood Ogre', 'M12', 122, { generic: 2, R: 1 }, ['R'], 2, 2, {
      keywords: ['firstStrike'],
    }),
    makeCreature('m12-crimson-mage', 'Crimson Mage', 'M12', 129, { generic: 1, R: 1 }, ['R'], 2, 1),
    makeCreature('m12-goblin-piker-1', 'Goblin Piker', 'M12', 141, { generic: 1, R: 1 }, ['R'], 2, 1),
    makeCreature('m12-goblin-piker-2', 'Goblin Piker', 'M12', 141, { generic: 1, R: 1 }, ['R'], 2, 1),
    makeCreature('m12-fiery-hellhound', 'Fiery Hellhound', 'M12', 135, { generic: 1, R: 2 }, ['R'], 2, 2),
    makeCreature('m12-volcanic-dragon', 'Volcanic Dragon', 'M12', 160, { generic: 4, R: 2 }, ['R'], 4, 4, {
      rarity: 'uncommon',
      keywords: ['flying', 'haste'],
    }),
    makeCreature('m12-duskhunter-bat', 'Duskhunter Bat', 'M12', 96, { generic: 1, B: 1 }, ['B'], 1, 1, {
      keywords: ['flying'],
    }),
    makeCreature('m12-tormented-soul', 'Tormented Soul', 'M12', 111, { B: 1 }, ['B'], 1, 1),
    makeCreature('m12-goblin-arsonist-1', 'Goblin Arsonist', 'M12', 139, { R: 1 }, ['R'], 1, 1),
    makeCreature('m12-goblin-arsonist-2', 'Goblin Arsonist', 'M12', 139, { R: 1 }, ['R'], 1, 1),
    makeCreature('m12-warpath-ghoul-1', 'Warpath Ghoul', 'M12', 114, { generic: 2, B: 1 }, ['B'], 3, 2),
    makeCreature('m12-warpath-ghoul-2', 'Warpath Ghoul', 'M12', 114, { generic: 2, B: 1 }, ['B'], 3, 2),
    makeCreature('m12-bloodrage-vampire', 'Bloodrage Vampire', 'M12', 83, { generic: 2, B: 1 }, ['B'], 3, 1),
    makeCreature('m12-zombie-goliath', 'Zombie Goliath', 'M12', 116, { generic: 4, B: 1 }, ['B'], 4, 3),
    makeCreature('m12-chasm-drake', 'Fire Elemental', 'M12', 136, { generic: 3, R: 2 }, ['R'], 5, 4),
    makeCreature('m12-child-of-night', 'Child of Night', 'M12', 88, { generic: 1, B: 1 }, ['B'], 2, 1, {
      keywords: ['lifelink'],
    }),
    makeCreature('m12-drifting-shade', 'Drifting Shade', 'M12', 95, { generic: 3, B: 1 }, ['B'], 1, 1, {
      keywords: ['flying'],
    }),
    makeCreature('m12-devouring-swarm', 'Devouring Swarm', 'M12', 91, { generic: 1, B: 2 }, ['B'], 2, 1, {
      keywords: ['flying'],
    }),
    makeCreature('m12-gravedigger', 'Gravedigger', 'M12', 99, { generic: 3, B: 1 }, ['B'], 2, 2),
    makeCreature(
      'm12-gorehorn-minotaurs',
      'Gorehorn Minotaurs',
      'M12',
      142,
      { generic: 2, R: 2 },
      ['R'],
      3,
      3,
    ),
    makeCreature('m12-canyon-minotaur', 'Canyon Minotaur', 'M12', 124, { generic: 3, R: 1 }, ['R'], 3, 3),
    makeCreature('m12-onyx-mage', 'Onyx Mage', 'M12', 103, { generic: 1, B: 1 }, ['B'], 2, 1),
    makeCreature('m12-blood-seeker', 'Blood Seeker', 'M12', 82, { generic: 1, B: 1 }, ['B'], 1, 1),
    makeCreature('m12-runeclaw-bear', 'Runeclaw Bear', 'M12', 191, { generic: 1, G: 1 }, ['G'], 2, 2),
    makeCreature('m12-giant-spider', 'Giant Spider', 'M12', 176, { generic: 3, G: 1 }, ['G'], 2, 4, {
      keywords: ['reach'],
    }),
    makeCreature('m12-serra-angel', 'Serra Angel', 'M12', 33, { generic: 3, W: 2 }, ['W'], 4, 4, {
      rarity: 'uncommon',
      keywords: ['flying', 'vigilance'],
    }),
  ];

  const ratings = new Map<string, number>([
    ["kraken's eye", 0.65],
    ["angel's feather", 0.65],
    ["angel's mercy", 0.65],
    ['personal sanctuary', 0.85],
    ['inferno titan', 4.75],
    ['doom blade', 4.05],
    ['incinerate', 3.7],
    ['shock', 3.05],
    ['blood ogre', 2.85],
    ['crimson mage', 2.45],
    ['goblin piker', 2.25],
    ['fiery hellhound', 2.35],
    ['volcanic dragon', 3.75],
    ['duskhunter bat', 2.35],
    ['tormented soul', 1.85],
    ['goblin arsonist', 2.4],
    ['warpath ghoul', 2.55],
    ['bloodrage vampire', 2.45],
    ['zombie goliath', 2.25],
    ['fire elemental', 2.3],
    ['child of night', 2.45],
    ['drifting shade', 2.15],
    ['devouring swarm', 2.5],
    ['gravedigger', 3.1],
    ['gorehorn minotaurs', 2.95],
    ['canyon minotaur', 2.2],
    ['onyx mage', 2.65],
    ['blood seeker', 1.85],
    ['runeclaw bear', 2.35],
    ['giant spider', 2.37],
    ['serra angel', 3.37],
  ]);

  return { pool, ratings };
}

describe('externalRatings in @mtg/deckbuild', () => {
  it('stays 100% deterministic and identical when externalRatings is omitted', () => {
    const pool = makeMixedPool(42);
    const baseline = buildDeck(pool);
    const withNull = buildDeck(pool, { externalRatings: null });
    const withEmpty = buildDeck(pool, { externalRatings: {} });

    expect(withNull.deck.map((c) => c.id)).toEqual(baseline.deck.map((c) => c.id));
    expect(withNull.picks.map((p) => p.score)).toEqual(baseline.picks.map((p) => p.score));
    expect(withEmpty.deck.map((c) => c.id)).toEqual(baseline.deck.map((c) => c.id));
  });

  it('normalizes both Map and Record inputs through resolveConfig and checkUnknownConfigKeys', () => {
    const fromRecord = resolveConfig({
      externalRatings: { '  Inferno Titan ': 4.75, "Kraken's Eye": 0.65 },
    });
    const fromMap = resolveConfig({
      externalRatings: new Map([
        ['INFERNO TITAN', 4.75],
        ["kraken's eye", 0.65],
      ]),
    });

    expect(fromRecord.externalRatings?.get('inferno titan')).toBe(4.75);
    expect(fromMap.externalRatings?.get("kraken's eye")).toBe(0.65);
    expect(resolveConfig(fromRecord).externalRatings).toEqual(fromRecord.externalRatings);
    expect(() => checkUnknownConfigKeys({ externalRatings: { 'Inferno Titan': 4.75 } })).not.toThrow();
  });

  it('blends externalRating smoothly into evaluateCard components and ignores lands', () => {
    const { pool, ratings } = makeM12PoolWithTrapsAndBombs();
    const titan = pool.find((c) => c.name === 'Inferno Titan')!;
    const kraken = pool.find((c) => c.name === "Kraken's Eye")!;
    const mountain = BASIC_LANDS.find((c) => c.name === 'Mountain')!;

    const baseTitan = evaluateCard(titan, DEFAULT_SCORE_WEIGHTS);
    const ratedTitan = evaluateCard(titan, DEFAULT_SCORE_WEIGHTS, undefined, {
      externalRatings: ratings,
    });
    const titanComponent = ratedTitan.components.find((c) => c.name === 'externalRating');
    expect(titanComponent).toBeDefined();
    expect(titanComponent?.value).toBeCloseTo(externalRatingAdjustment(4.75), 10);
    expect(ratedTitan.score).toBeCloseTo(baseTitan.score + titanComponent!.value, 10);
    expect(ratedTitan.components.reduce((sum, c) => sum + c.value, 0)).toBeCloseTo(ratedTitan.score, 10);

    const ratedKraken = evaluateCard(kraken, DEFAULT_SCORE_WEIGHTS, undefined, {
      externalRatings: ratings,
    });
    const krakenComponent = ratedKraken.components.find((c) => c.name === 'externalRating');
    expect(krakenComponent?.value).toBeLessThan(-4);
    expect(ratedKraken.score).toBeLessThan(-6);

    const withZeroLand = new Map([...ratings.entries(), ['mountain', 0]]);
    const ratedMountain = evaluateCard(mountain, DEFAULT_SCORE_WEIGHTS, undefined, {
      externalRatings: withZeroLand,
    });
    expect(ratedMountain.score).toBe(0);
    expect(ratedMountain.components.find((c) => c.name === 'externalRating')).toBeUndefined();
  });

  it('matches split/two-face card names by full name or front face name', () => {
    const split = parseCard({
      kind: 'sorcery',
      id: 'akh-dusk-dawn',
      name: 'Dusk // Dawn',
      rarity: 'rare',
      set: { code: 'AKH', collectorNumber: 210 },
      manaCost: { generic: 2, W: 2 },
      colors: ['W'],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    });

    const byFront = evaluateCard(split, DEFAULT_SCORE_WEIGHTS, undefined, {
      externalRatings: { dusk: 3.6 },
    });
    expect(byFront.components.find((c) => c.name === 'externalRating')?.value).toBeCloseTo(
      externalRatingAdjustment(3.6),
      10,
    );
  });

  it('prioritizes M12 bombs and cuts <= 1.0 traps out of the starter 40 while preserving invariants', () => {
    const { pool, ratings } = makeM12PoolWithTrapsAndBombs();
    const result = buildDeck(pool, { externalRatings: ratings });
    const spellNames = result.spells.map((card) => card.name);

    expect(result.deck).toHaveLength(40);
    expect(result.lands).toHaveLength(17);
    expect(result.spells).toHaveLength(spellCount(result.config));
    expect(result.creatureCount).toBeGreaterThanOrEqual(result.config.minCreatures);
    expect(hasShortfall(result.shortfalls, 'spellSlots')).toBe(false);
    expect(hasShortfall(result.shortfalls, 'creatureFloor')).toBe(false);
    expect(hasShortfall(result.shortfalls, 'colorSources')).toBe(false);
    expect(result.colorPair).toEqual(['B', 'R']);

    expect(spellNames).toContain('Inferno Titan');
    expect(spellNames).toContain('Doom Blade');
    expect(spellNames).toContain('Incinerate');
    expect(spellNames).toContain('Shock');

    expect(spellNames).not.toContain("Kraken's Eye");
    expect(spellNames).not.toContain("Angel's Feather");
    expect(spellNames).not.toContain("Angel's Mercy");
    expect(spellNames).not.toContain('Personal Sanctuary');
  });

  it('cuts unplayable traps even when they sit at MV 1 with positive base heuristics', () => {
    const cheapTrap = parseCard({
      kind: 'enchantment',
      id: 'tst-trap-one',
      name: 'Narrow Sideboard Seal',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 901 },
      manaCost: { W: 1 },
      colors: ['W'],
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          modification: { kind: 'statBonus', power: 0, toughness: 1 },
        },
      ],
    });
    const whitePlayables = Array.from({ length: 14 }, (_unused, i) =>
      makeCreature(
        `tst-w-${i}`,
        `White Soldier ${i}`,
        'TST',
        10 + i,
        { generic: 1 + (i % 3), W: 1 },
        ['W'],
        2 + (i % 2),
        2 + (i % 2),
      ),
    );
    const bluePlayables = Array.from({ length: 12 }, (_unused, i) =>
      makeCreature(
        `tst-u-${i}`,
        `Blue Drake ${i}`,
        'TST',
        40 + i,
        { generic: 2 + (i % 3), U: 1 },
        ['U'],
        2 + (i % 3),
        2 + (i % 3),
        { keywords: ['flying'] },
      ),
    );

    const pool = [cheapTrap, ...whitePlayables, ...bluePlayables];
    const ratings = new Map<string, number>([['narrow sideboard seal', 0.65]]);
    const result = buildDeck(pool, { externalRatings: ratings });

    expect(result.deck).toHaveLength(40);
    expect(result.lands).toHaveLength(17);
    expect(result.spells).toHaveLength(spellCount(result.config));
    expect(result.creatureCount).toBeGreaterThanOrEqual(result.config.minCreatures);
    expect(hasShortfall(result.shortfalls, 'spellSlots')).toBe(false);
    expect(hasShortfall(result.shortfalls, 'creatureFloor')).toBe(false);
    expect(result.spells.map((c) => c.name)).not.toContain('Narrow Sideboard Seal');
  });

  it('still reaches 40 cards if an unplayable <= 1.0 card is strictly unavoidable', () => {
    const { pool, ratings } = makeM12PoolWithTrapsAndBombs();
    const tightPool = [
      pool.find((c) => c.name === "Kraken's Eye")!,
      ...pool.filter((c) => !isLand(c) && (c.colors.includes('R') || c.colors.includes('B'))).slice(0, 22),
    ];
    const result = buildDeck(tightPool, { externalRatings: ratings });
    expect(result.spells).toHaveLength(23);
    expect(result.deck).toHaveLength(40);
    expect(result.spells.map((c) => c.name)).toContain("Kraken's Eye");
  });

  it('handles KTK-style multicolor pools cleanly without breaking 2-color discipline', () => {
    const ktkPool: Card[] = [
      parseCard({
        kind: 'artifact',
        id: 'ktk-lens',
        name: 'Lens of Clarity',
        rarity: 'common',
        set: { code: 'KTK', collectorNumber: 223 },
        manaCost: { generic: 1 },
        colors: [],
        abilities: [
          {
            kind: 'triggered',
            condition: 'beginningOfYourUpkeep',
            effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
          },
        ],
      }),
      parseCard({
        kind: 'artifact',
        id: 'ktk-altar',
        name: 'Altar of the Brood',
        rarity: 'rare',
        set: { code: 'KTK', collectorNumber: 216 },
        manaCost: { generic: 1 },
        colors: [],
        abilities: [
          {
            kind: 'triggered',
            condition: 'anotherControlledPermanentEnters',
            effects: [{ kind: 'millCards', count: 1, target: { kind: 'targetOpponent' } }],
          },
        ],
      }),
      makeCreature('ktk-wingmate', 'Wingmate Roc', 'KTK', 31, { generic: 3, W: 2 }, ['W'], 3, 4, {
        rarity: 'mythic',
        keywords: ['flying'],
      }),
      ...Array.from({ length: 13 }, (_unused, i) =>
        makeCreature(
          `ktk-w-${i}`,
          `Mardu Recruit ${i}`,
          'KTK',
          100 + i,
          { generic: 1 + (i % 4), W: 1 },
          ['W'],
          2 + (i % 2),
          2 + (i % 2),
        ),
      ),
      ...Array.from({ length: 13 }, (_unused, i) =>
        makeCreature(
          `ktk-b-${i}`,
          `Abzan Raider ${i}`,
          'KTK',
          200 + i,
          { generic: 1 + (i % 4), B: 1 },
          ['B'],
          2 + (i % 2),
          2 + (i % 2),
        ),
      ),
      parseCard({
        kind: 'instant',
        id: 'ktk-murderous-cut',
        name: 'Murderous Cut',
        rarity: 'uncommon',
        set: { code: 'KTK', collectorNumber: 81 },
        manaCost: { generic: 4, B: 1 },
        colors: ['B'],
        effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      }),
      makeCreature(
        'ktk-knuckleblade',
        'Savage Knuckleblade',
        'KTK',
        197,
        { G: 1, U: 1, R: 1 },
        ['G', 'U', 'R'],
        4,
        4,
        { rarity: 'rare' },
      ),
    ];

    const ratings = new Map<string, number>([
      ['lens of clarity', 0.7],
      ['altar of the brood', 0.0],
      ['wingmate roc', 5.0],
      ['murderous cut', 3.94],
      ['savage knuckleblade', 3.95],
    ]);

    const result = buildDeck(ktkPool, { externalRatings: ratings });
    const names = result.spells.map((c) => c.name);

    expect(result.deck).toHaveLength(40);
    expect(result.lands).toHaveLength(17);
    expect(result.spells).toHaveLength(23);
    expect(result.creatureCount).toBeGreaterThanOrEqual(result.config.minCreatures);
    expect(hasShortfall(result.shortfalls, 'spellSlots')).toBe(false);
    expect(hasShortfall(result.shortfalls, 'creatureFloor')).toBe(false);
    expect(deckColors(result)).toEqual(['W', 'B']);
    expect(names).toContain('Wingmate Roc');
    expect(names).toContain('Murderous Cut');
    expect(names).not.toContain('Lens of Clarity');
    expect(names).not.toContain('Altar of the Brood');
    expect(names).not.toContain('Savage Knuckleblade');
  });
});
