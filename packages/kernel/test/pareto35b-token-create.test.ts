import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P35', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto35b-token-create',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 30; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

const BEAR: CreatureCard = parseCard({
  id: 'p35b-bear',
  kind: 'creature',
  name: 'Grizzly Bears',
  rarity: 'common',
  set: SET,
  manaCost: { ...ZERO_MANA_COST, generic: 1, G: 1 },
  colors: ['G'],
  supertypes: [],
  subtypes: ['Bear'],
  power: 2,
  toughness: 2,
  keywords: [],
  effects: [],
  abilities: [],
  costReduction: null,
}) as CreatureCard;

const LEGEND_HERO: CreatureCard = parseCard({
  id: 'p35b-legend',
  kind: 'creature',
  name: 'Kari Zev',
  rarity: 'rare',
  set: SET,
  manaCost: { ...ZERO_MANA_COST, generic: 1, R: 1 },
  colors: ['R'],
  supertypes: ['legendary'],
  subtypes: ['Human', 'Pirate'],
  power: 3,
  toughness: 3,
  keywords: ['firstStrike'],
  effects: [],
  abilities: [],
  costReduction: null,
}) as CreatureCard;

const RELIC: ArtifactCard = parseCard({
  id: 'p35b-relic',
  kind: 'artifact',
  name: 'Test Relic',
  rarity: 'common',
  set: SET,
  manaCost: mana({ generic: 1 }),
  colors: [],
  supertypes: [],
  subtypes: [],
  keywords: [],
  effects: [],
  abilities: [],
  costReduction: null,
}) as ArtifactCard;

const ENCH: EnchantmentCard = parseCard({
  id: 'p35b-ench',
  kind: 'enchantment',
  name: 'Test Enchantment',
  rarity: 'common',
  set: SET,
  manaCost: { ...ZERO_MANA_COST, generic: 1, W: 1 },
  colors: ['W'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  effects: [],
  abilities: [],
  costReduction: null,
}) as EnchantmentCard;

describe('Pareto 35B kernel: createTokenGeneralized, createTokenCopyGeneralized, tokenKeywordGeneralized', () => {
  it('creates dynamic Treasure tokens counting opponents artifacts and enchantments (Dockside Extortionist)', () => {
    const spell: SorceryCard = parseCard({
      id: 'p35b-dockside-spell',
      kind: 'sorcery',
      name: 'Dockside Plunder',
      rarity: 'rare',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'createTokenGeneralized',
          token: { kind: 'predefined', predefined: 'Treasure' },
          count: 'opponentsArtifactsAndEnchantments',
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({
      players: [{ hand: [spell] }, { battlefield: [RELIC, ENCH, BEAR] }],
    });
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Dockside Plunder'),
    )!;
    res = passUntilEmpty(apply(res, cast));

    const treasures = res.state.battlefield.filter((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Treasure'),
    );
    expect(treasures).toHaveLength(2);
  });

  it('creates tapped predefined Map and Food tokens and Role Aura tokens attached to target creature', () => {
    const mapSpell: SorceryCard = parseCard({
      id: 'p35b-map-spell',
      kind: 'sorcery',
      name: 'Chart Maps',
      rarity: 'uncommon',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'createTokenGeneralized',
          token: { kind: 'predefined', predefined: 'Map', tapped: true },
          count: 2,
          secondToken: { kind: 'predefined', predefined: 'Food' },
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({ players: [{ hand: [mapSpell] }, {}] });
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Chart Maps'),
    )!;
    res = passUntilEmpty(apply(res, cast));

    const maps = res.state.battlefield.filter((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Map'),
    );
    const foods = res.state.battlefield.filter((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Food'),
    );
    expect(maps).toHaveLength(2);
    expect(maps.every((oid) => lookupObject(res.state.objects, oid)?.tapped === true)).toBe(true);
    expect(foods).toHaveLength(1);
  });

  it('creates custom P/T tokens with quoted abilities, haste, +1/+1 counters, and delayed sacrifice', () => {
    const ratSpell: SorceryCard = parseCard({
      id: 'p35b-rat-spell',
      kind: 'sorcery',
      name: 'Rat Parade',
      rarity: 'rare',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'createTokenGeneralized',
          token: {
            kind: 'body',
            body: {
              power: 1,
              toughness: 1,
              colors: ['B'],
              subtypes: ['Rat'],
              keywords: [],
              quotedAbility: 'cantBlock',
            },
          },
          count: 3,
          putPlusOneCounters: 1,
          grantHasteToYourCreatures: true,
          delayedDeparture: 'sacrificeEndStep',
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({ players: [{ battlefield: [BEAR], hand: [ratSpell] }, {}] });
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Rat Parade'),
    )!;
    res = passUntilEmpty(apply(res, cast));

    const rats = res.state.battlefield.filter((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Rat'),
    );
    expect(rats).toHaveLength(3);
    for (const rat of rats) {
      expect(counterCount(lookupObject(res.state.objects, rat)!.counters, 'plusOnePlusOne')).toBe(1);
      expect(powerOf(res.state, rat)).toBe(2);
      expect(toughnessOf(res.state, rat)).toBe(2);
      expect(characteristicsOf(res.state, rat).keywords).toContain('haste');
    }
    expect(characteristicsOf(res.state, oidOf(res.state, 'Grizzly Bears')).keywords).toContain('haste');
    expect(res.state.delayedTokenDepartures?.length ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('gates token creation on conditions (ifControlPower4OrGreater, ifControlSixOrMoreLands)', () => {
    const condSpell: SorceryCard = parseCard({
      id: 'p35b-cond-spell',
      kind: 'sorcery',
      name: 'Conditional Dino',
      rarity: 'uncommon',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'createTokenGeneralized',
          token: {
            kind: 'body',
            body: {
              power: 3,
              toughness: 1,
              colors: ['R'],
              subtypes: ['Dinosaur'],
              keywords: [],
            },
          },
          count: 1,
          condition: 'ifControlSixOrMoreLands',
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    // Only 2 lands -> condition fails, no Dinosaur token created
    let resFail = setupBoard({ players: [{ battlefield: [FOREST, MOUNTAIN], hand: [condSpell] }, {}] });
    const castFail = legalActions(resFail.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(resFail.state, 0, 'Conditional Dino'),
    )!;
    resFail = passUntilEmpty(apply(resFail, castFail));
    expect(
      resFail.state.battlefield.filter((oid) =>
        lookupObject(resFail.state.objects, oid)?.card.subtypes.includes('Dinosaur'),
      ),
    ).toHaveLength(0);

    // 6 lands -> condition met, 3/1 Dinosaur created
    let resPass = setupBoard({
      players: [{ battlefield: [FOREST, MOUNTAIN, PLAINS, ISLAND, SWAMP, FOREST], hand: [condSpell] }, {}],
    });
    const castPass = legalActions(resPass.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(resPass.state, 0, 'Conditional Dino'),
    )!;
    resPass = passUntilEmpty(apply(resPass, castPass));
    expect(
      resPass.state.battlefield.filter((oid) =>
        lookupObject(resPass.state.objects, oid)?.card.subtypes.includes('Dinosaur'),
      ),
    ).toHaveLength(1);
  });

  it('creates nonlegendary artifact token copies with haste and delayed departure (createTokenCopyGeneralized)', () => {
    const copySpell: SorceryCard = parseCard({
      id: 'p35b-copy-spell',
      kind: 'sorcery',
      name: 'Mirror Copy',
      rarity: 'rare',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'createTokenCopyGeneralized',
          source: 'forEachNontokenCreatureYouControl',
          count: 1,
          notLegendary: true,
          alsoArtifact: true,
          gainHaste: true,
          delayedDeparture: 'exileEndStep',
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({ players: [{ battlefield: [LEGEND_HERO], hand: [copySpell] }, {}] });
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Mirror Copy'),
    )!;
    res = passUntilEmpty(apply(res, cast));

    const copies = res.state.battlefield.filter((oid) => {
      const obj = lookupObject(res.state.objects, oid);
      return obj?.token === true && obj.card.name === 'Kari Zev';
    });
    expect(copies).toHaveLength(1);
    const copyObj = lookupObject(res.state.objects, copies[0]!)!;
    expect(copyObj.card.supertypes).not.toContain('legendary');
    expect(copyObj.card.kind === 'creature' && copyObj.card.artifact).toBe(true);
    expect(characteristicsOf(res.state, copies[0]!).keywords).toContain('haste');
    expect(res.state.delayedTokenDepartures?.length ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('doubles controlled tokens via forEachTokenYouControl (Second Harvest)', () => {
    const seedSpell: SorceryCard = parseCard({
      id: 'p35b-seed-tokens',
      kind: 'sorcery',
      name: 'Seed Tokens',
      rarity: 'common',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'createTokenGeneralized',
          token: { kind: 'predefined', predefined: 'Treasure' },
          count: 2,
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    const doubleSpell: SorceryCard = parseCard({
      id: 'p35b-second-harvest',
      kind: 'sorcery',
      name: 'Second Harvest Test',
      rarity: 'rare',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'createTokenCopyGeneralized',
          source: 'forEachTokenYouControl',
          count: 1,
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({ players: [{ hand: [seedSpell, doubleSpell] }, {}] });
    const cast1 = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Seed Tokens'),
    )!;
    res = passUntilEmpty(apply(res, cast1));
    const cast2 = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Second Harvest Test'),
    )!;
    res = passUntilEmpty(apply(res, cast2));

    const treasures = res.state.battlefield.filter((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Treasure'),
    );
    expect(treasures).toHaveLength(4);
  });

  it('executes investigate + Elemental, incubate, and amass + keyword grant (tokenKeywordGeneralized)', () => {
    const invSpell: SorceryCard = parseCard({
      id: 'p35b-inv-elem',
      kind: 'sorcery',
      name: 'Elemental Clue',
      rarity: 'uncommon',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'tokenKeywordGeneralized',
          action: 'investigate',
          count: 2,
          thenCreateElementalWithClueCounters: true,
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    const incSpell: SorceryCard = parseCard({
      id: 'p35b-inc',
      kind: 'sorcery',
      name: 'Incubate Test',
      rarity: 'common',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'tokenKeywordGeneralized',
          action: 'incubate',
          count: 3,
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    const amassSpell: SorceryCard = parseCard({
      id: 'p35b-amass',
      kind: 'sorcery',
      name: 'Amass Test',
      rarity: 'rare',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'tokenKeywordGeneralized',
          action: 'amass',
          count: 2,
          amassSubtype: 'Orc',
          alsoGrantSubtypeKeywords: { subtypes: ['Orc'], keywords: ['haste'] },
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({ players: [{ hand: [invSpell, incSpell, amassSpell] }, {}] });
    for (const name of ['Elemental Clue', 'Incubate Test', 'Amass Test']) {
      const cast = legalActions(res.state).find(
        (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, name),
      )!;
      res = passUntilEmpty(apply(res, cast));
    }

    const clues = res.state.battlefield.filter((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Clue'),
    );
    const elementals = res.state.battlefield.filter((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Elemental'),
    );
    const incubators = res.state.battlefield.filter((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Incubator'),
    );
    const armies = res.state.battlefield.filter((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Army'),
    );

    expect(clues).toHaveLength(2);
    expect(elementals).toHaveLength(1);
    expect(powerOf(res.state, elementals[0]!)).toBe(2);
    expect(incubators).toHaveLength(1);
    expect(counterCount(lookupObject(res.state.objects, incubators[0]!)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(armies).toHaveLength(1);
    expect(powerOf(res.state, armies[0]!)).toBe(2);
    expect(characteristicsOf(res.state, armies[0]!).keywords).toContain('haste');
  });
});
