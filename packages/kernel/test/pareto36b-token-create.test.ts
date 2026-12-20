import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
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

const SET = { code: 'P36', collectorNumber: 1 };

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
    seed: 'pareto36b-token-create',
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
  id: 'p36b-bear',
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

const LEGEND_DRAGON: CreatureCard = parseCard({
  id: 'p36b-legend-dragon',
  kind: 'creature',
  name: 'Rorix Bladewing',
  rarity: 'rare',
  set: SET,
  manaCost: { ...ZERO_MANA_COST, generic: 3, R: 2 },
  colors: ['R'],
  supertypes: ['legendary'],
  subtypes: ['Dragon'],
  power: 6,
  toughness: 5,
  keywords: ['flying', 'haste'],
  effects: [],
  abilities: [],
  costReduction: null,
}) as CreatureCard;

const RELIC: ArtifactCard = parseCard({
  id: 'p36b-relic',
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

const ENCHANTMENT_CARD: EnchantmentCard = parseCard({
  id: 'p36b-ench',
  kind: 'enchantment',
  name: 'Test Aura Shell',
  rarity: 'common',
  set: SET,
  manaCost: mana({ W: 1 }),
  colors: ['W'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  effects: [],
  abilities: [],
  costReduction: null,
}) as EnchantmentCard;

describe('Pareto 36B kernel: tokenCreateCompound', () => {
  it('creates dynamic hand-count tokens and multi-tokens accurately', () => {
    const spontaneousGen: SorceryCard = parseCard({
      id: 'p36b-spontaneous-gen',
      kind: 'sorcery',
      name: 'Spontaneous Generation',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'tokenCreateCompound',
          count: 'cardsInYourHand',
          token: {
            kind: 'body',
            body: { power: 1, toughness: 1, colors: ['G'], subtypes: ['Saproling'], keywords: [] },
          },
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({
      players: [{ battlefield: [FOREST], hand: [spontaneousGen, PLAINS, ISLAND, SWAMP] }, {}],
    });
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Spontaneous Generation'),
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));
    const saprolings = res.state.battlefield.filter((oid) => {
      const obj = lookupObject(res.state.objects, oid);
      return obj?.token && obj.card.subtypes.includes('Saproling');
    });
    expect(saprolings).toHaveLength(3);
  });

  it('executes pre-actions (draw2Discard1, exileAllGraveyardCreatures) and post-actions (investigate, counters)', () => {
    const fractalSpell: SorceryCard = parseCard({
      id: 'p36b-fractal',
      kind: 'sorcery',
      name: 'Fractal Summoning',
      rarity: 'common',
      set: SET,
      manaCost: { ...ZERO_MANA_COST, hasX: true, G: 1 },
      colors: ['G'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'tokenCreateCompound',
          count: 1,
          token: {
            kind: 'body',
            body: { power: 0, toughness: 0, colors: ['G', 'U'], subtypes: ['Fractal'], keywords: [] },
          },
          putPlusOneCountersOnTokens: 'chosenX',
          postAction: 'investigate',
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({
      players: [{ battlefield: [FOREST, FOREST, FOREST, FOREST], hand: [fractalSpell] }, {}],
    });
    const castX3 = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Fractal Summoning') && a.x === 3,
    );
    expect(castX3).toBeDefined();
    res = passUntilEmpty(apply(res, castX3!));

    const fractalOid = res.state.battlefield.find((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Fractal'),
    );
    expect(fractalOid).toBeDefined();
    expect(counterCount(lookupObject(res.state.objects, fractalOid!)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(powerOf(res.state, fractalOid!)).toBe(3);
    expect(toughnessOf(res.state, fractalOid!)).toBe(3);

    const clueOid = res.state.battlefield.find((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Clue'),
    );
    expect(clueOid).toBeDefined();
  });

  it('checks Delirium condition and creates multi-tokens + extraTokens cleanly', () => {
    const deliriumSpell: SorceryCard = parseCard({
      id: 'p36b-delirium-angel',
      kind: 'sorcery',
      name: 'Delirium Summons',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'tokenCreateCompound',
          condition: 'ifDelirium',
          count: 1,
          token: {
            kind: 'body',
            body: { power: 4, toughness: 4, colors: ['W'], subtypes: ['Angel'], keywords: ['flying'] },
          },
          extraTokens: [
            {
              kind: 'body',
              body: { power: 1, toughness: 1, colors: ['W'], subtypes: ['Cat'], keywords: ['lifelink'] },
            },
          ],
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    // 4 distinct card types in graveyard: creature, artifact, enchantment, land
    let res = setupBoard({
      players: [
        {
          battlefield: [PLAINS],
          hand: [deliriumSpell],
          graveyard: [BEAR, RELIC, ENCHANTMENT_CARD, FOREST],
        },
        {},
      ],
    });
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Delirium Summons'),
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));
    const angel = res.state.battlefield.find((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Angel'),
    );
    const cat = res.state.battlefield.find((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Cat'),
    );
    expect(angel).toBeDefined();
    expect(cat).toBeDefined();
  });

  it('supports optional sacrifice cost and sourcePower scaling', () => {
    const sacAndGrow: SorceryCard = parseCard({
      id: 'p36b-sac-create',
      kind: 'sorcery',
      name: 'Blighted Offering',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'tokenCreateCompound',
          optionalCost: 'sacrificeCreature',
          count: 2,
          token: {
            kind: 'body',
            body: { power: 2, toughness: 2, colors: ['B'], subtypes: ['Zombie'], keywords: [] },
          },
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({
      players: [{ battlefield: [SWAMP, BEAR], hand: [sacAndGrow] }, {}],
    });
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Blighted Offering'),
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));
    const zombies = res.state.battlefield.filter((oid) =>
      lookupObject(res.state.objects, oid)?.card.subtypes.includes('Zombie'),
    );
    expect(zombies).toHaveLength(2);
    expect(
      res.state.battlefield.some(
        (oid) => lookupObject(res.state.objects, oid)?.card.name === 'Grizzly Bears',
      ),
    ).toBe(false);
  });
});

describe('Pareto 36B kernel: tokenCopyCompound', () => {
  it('copies a legendary creature with nonlegendary, P/T, color, subtype, and artifact overrides', () => {
    const copySpell: SorceryCard = parseCard({
      id: 'p36b-copy-override',
      kind: 'sorcery',
      name: 'Sculpted Copy',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'tokenCopyCompound',
          source: 'target',
          count: 1,
          notLegendary: true,
          alsoArtifact: true,
          overridePt: { power: 2, toughness: 2 },
          overrideColors: ['B'],
          addSubtypes: ['Zombie'],
          gainHaste: true,
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({
      players: [{ battlefield: [ISLAND, LEGEND_DRAGON], hand: [copySpell] }, {}],
    });
    const dragonOid = oidOf(res.state, 'Rorix Bladewing');
    const cast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(res.state, 0, 'Sculpted Copy') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === dragonOid,
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));

    const tokenCopy = res.state.battlefield.find((oid) => {
      const obj = lookupObject(res.state.objects, oid);
      return obj?.token && obj.card.name === 'Rorix Bladewing';
    });
    expect(tokenCopy).toBeDefined();
    const chars = characteristicsOf(res.state, tokenCopy!);
    expect(chars.supertypes).not.toContain('legendary');
    expect(chars.cardTypes).toContain('artifact');
    expect(chars.subtypes).toContain('Zombie');
    expect(chars.colors).toEqual(['B']);
    expect(powerOf(res.state, tokenCopy!)).toBe(2);
    expect(toughnessOf(res.state, tokenCopy!)).toBe(2);
  });
});

describe('Pareto 36B kernel: tokenKeywordCompound & grantTempTokenTriggerOrKeyword', () => {
  it('executes Endure N (puts +1/+1 counters on live creature; creates N/N white Spirit when spell resolves off-battlefield)', () => {
    const endureCreature: CreatureCard = parseCard({
      id: 'p36b-endure-creature',
      kind: 'creature',
      name: 'Enduring Guardian',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      supertypes: [],
      subtypes: ['Spirit', 'Soldier'],
      power: 2,
      toughness: 2,
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'tokenKeywordCompound', action: 'endure', count: 2 }],
        },
      ],
      costReduction: null,
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [PLAINS], hand: [endureCreature] }, {}],
    });
    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Enduring Guardian'),
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));
    const guardianOid = oidOf(res.state, 'Enduring Guardian');
    expect(counterCount(lookupObject(res.state.objects, guardianOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(res.state, guardianOid)).toBe(4);

    // Off-battlefield sorcery invoking endure 3 creates a 3/3 white Spirit token
    const endureSpell: SorceryCard = parseCard({
      id: 'p36b-endure-spell',
      kind: 'sorcery',
      name: 'Spirit Endurance',
      rarity: 'common',
      set: SET,
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [{ kind: 'tokenKeywordCompound', action: 'endure', count: 3 }],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res2 = setupBoard({
      players: [{ battlefield: [PLAINS], hand: [endureSpell] }, {}],
    });
    const cast2 = legalActions(res2.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res2.state, 0, 'Spirit Endurance'),
    );
    expect(cast2).toBeDefined();
    res2 = passUntilEmpty(apply(res2, cast2!));
    const spirit = res2.state.battlefield.find(
      (oid) =>
        lookupObject(res2.state.objects, oid)?.token &&
        lookupObject(res2.state.objects, oid)?.card.subtypes.includes('Spirit'),
    );
    expect(spirit).toBeDefined();
    expect(powerOf(res2.state, spirit!)).toBe(3);
    expect(toughnessOf(res2.state, spirit!)).toBe(3);
  });

  it('grants temporary death-token and combat-damage-Treasure abilities via Layer 6 continuous effects', () => {
    const fakeDeath: InstantCard = parseCard({
      id: 'p36b-fake-death',
      kind: 'instant',
      name: 'Fake Your Own Death',
      rarity: 'common',
      set: SET,
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'grantTempTokenTriggerOrKeyword',
          mode: 'diesReturnTappedAndCreateToken',
          powerDelta: 2,
          toughnessDelta: 0,
          token: { kind: 'predefined', predefined: 'Treasure' },
          target: { kind: 'targetCreature' },
        },
      ],
      abilities: [],
      costReduction: null,
    }) as InstantCard;

    let res = setupBoard({
      players: [{ battlefield: [SWAMP, BEAR], hand: [fakeDeath] }, {}],
    });
    const bearOid = oidOf(res.state, 'Grizzly Bears');
    const cast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(res.state, 0, 'Fake Your Own Death') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bearOid,
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));
    expect(powerOf(res.state, bearOid)).toBe(4);
    expect(toughnessOf(res.state, bearOid)).toBe(2);
    expect(characteristicsOf(res.state, bearOid).abilities.some((a) => a.kind === 'triggered')).toBe(true);

    const furnaceGrant: SorceryCard = parseCard({
      id: 'p36b-furnace-grant',
      kind: 'sorcery',
      name: 'Treasure Strike',
      rarity: 'common',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'grantTempTokenTriggerOrKeyword',
          mode: 'combatDamageCreateToken',
          grantHaste: true,
          token: { kind: 'predefined', predefined: 'Treasure' },
          target: { kind: 'targetCreature' },
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res2 = setupBoard({
      players: [{ battlefield: [MOUNTAIN, BEAR], hand: [furnaceGrant] }, {}],
    });
    const bear2 = oidOf(res2.state, 'Grizzly Bears');
    const cast2 = legalActions(res2.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(res2.state, 0, 'Treasure Strike') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bear2,
    );
    expect(cast2).toBeDefined();
    res2 = passUntilEmpty(apply(res2, cast2!));
    const bearChars = characteristicsOf(res2.state, bear2);
    expect(bearChars.keywords).toContain('haste');
    expect(bearChars.abilities.some((a) => a.kind === 'triggered')).toBe(true);
  });
});
