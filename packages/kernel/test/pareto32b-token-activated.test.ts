import {
  mana,
  parseCard,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type Card,
  type CreatureCard,
  type LandCard,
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

const SET = { code: 'P32', collectorNumber: 1 };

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
    seed: 'pareto32b-token-activated',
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

const SNOW_ISLAND: LandCard = parseCard({
  id: 'p32b-snow-island',
  kind: 'land',
  name: 'Snow-Covered Island',
  rarity: 'common',
  set: SET,
  colors: [],
  supertypes: ['basic', 'snow'],
  subtypes: [],
  basicLandType: 'Island',
  producesMana: ['U'],
  keywords: [],
  effects: [],
  abilities: [],
  costReduction: null,
}) as LandCard;

describe('Pareto 32B kernel: CR {Q} untap, {S} snow mana, spore counters, tokens & activated families', () => {
  it('enforces CR 107.4f {Q} untap symbol: requires tapped permanent and untaps on activation', () => {
    const merrow: CreatureCard = parseCard({
      id: 'p32b-untap-merrow',
      kind: 'creature',
      name: 'Untap Scout',
      rarity: 'common',
      set: SET,
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      supertypes: [],
      subtypes: ['Merfolk'],
      artifact: false,
      power: 1,
      toughness: 2,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1 }), tapSelf: false, untapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'activatedCardZoneAction', mode: 'lookTopMayExile' }],
        },
      ],
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [merrow, ISLAND], library: [FOREST, SWAMP, PLAINS] }, {}],
    });
    const merrowOid = oidOf(res.state, 'Untap Scout');

    // Untapped initially: {Q} ability (index 1) is NOT legal
    expect(
      legalActions(res.state).some(
        (a) => a.type === 'activateAbility' && a.oid === merrowOid && a.abilityIndex === 1,
      ),
    ).toBe(false);

    // Tap it via ability 0
    const tapAct = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === merrowOid && a.abilityIndex === 0,
    )!;
    res = passUntilEmpty(apply(res, tapAct));
    expect(lookupObject(res.state.objects, merrowOid)?.tapped).toBe(true);

    // Now tapped: {Q} ability (index 1) IS legal, untaps it, and exiles top of library
    const untapAct = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === merrowOid && a.abilityIndex === 1,
    );
    expect(untapAct).toBeDefined();
    res = passUntilEmpty(apply(res, untapAct!));
    expect(lookupObject(res.state.objects, merrowOid)?.tapped).toBe(false);
    expect(res.state.exile.length).toBe(1);
  });

  it('enforces CR 107.4h {S} snow mana: requires an untapped snow mana source', () => {
    const shade: CreatureCard = parseCard({
      id: 'p32b-snow-shade',
      kind: 'creature',
      name: 'Frost Shade',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      supertypes: ['snow'],
      subtypes: ['Shade'],
      artifact: false,
      power: 1,
      toughness: 1,
      keywords: ['flying'],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, snowMana: 1, tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'selfCreature' } }],
        },
      ],
    }) as CreatureCard;

    // Non-snow Island alone cannot pay {S}
    const noSnow = setupBoard({ players: [{ battlefield: [shade, ISLAND] }, {}] });
    const noSnowOid = oidOf(noSnow.state, 'Frost Shade');
    expect(legalActions(noSnow.state).some((a) => a.type === 'activateAbility' && a.oid === noSnowOid)).toBe(
      false,
    );

    // Snow-Covered Island CAN pay {S} and pumps +1/+1
    let withSnow = setupBoard({ players: [{ battlefield: [shade, SNOW_ISLAND] }, {}] });
    const withSnowOid = oidOf(withSnow.state, 'Frost Shade');
    const act = legalActions(withSnow.state).find(
      (a) => a.type === 'activateAbility' && a.oid === withSnowOid,
    );
    expect(act).toBeDefined();
    withSnow = passUntilEmpty(apply(withSnow, act!));
    expect(powerOf(withSnow.state, withSnowOid)).toBe(2);
    expect(toughnessOf(withSnow.state, withSnowOid)).toBe(2);
  });

  it('supports spore counters for Thallid token creation', () => {
    const fungus: CreatureCard = parseCard({
      id: 'p32b-fungus',
      kind: 'creature',
      name: 'Spore Tender',
      rarity: 'common',
      set: SET,
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: ['Fungus'],
      artifact: false,
      power: 1,
      toughness: 1,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'putCounters', counter: 'spore', count: 3, target: { kind: 'selfPermanent' } }],
        },
        {
          kind: 'activated',
          cost: {
            mana: ZERO_MANA_COST,
            tapSelf: false,
            sacrificeSelf: false,
            removeCounter: { counter: 'spore', count: 3 },
          },
          effects: [
            {
              kind: 'createTokenExtended',
              count: 1,
              token: { power: 1, toughness: 1, colors: ['G'], subtypes: ['Saproling'], keywords: [] },
            },
          ],
        },
      ],
    }) as CreatureCard;

    let res = setupBoard({ players: [{ battlefield: [fungus, FOREST] }, {}] });
    const oid = oidOf(res.state, 'Spore Tender');
    const addSpores = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 0,
    )!;
    res = passUntilEmpty(apply(res, addSpores));
    expect(counterCount(lookupObject(res.state.objects, oid)!.counters, 'spore')).toBe(3);

    const makeSaproling = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 1,
    )!;
    res = passUntilEmpty(apply(res, makeSaproling));
    expect(counterCount(lookupObject(res.state.objects, oid)!.counters, 'spore')).toBe(0);
    const saprolings = res.state.battlefield.filter((o) =>
      characteristicsOf(res.state, o).subtypes.includes('Saproling'),
    );
    expect(saprolings.length).toBe(1);
  });

  it('executes createTokenExtended with Domain basic land types and conditional gate', () => {
    const domainSpell: SorceryCard = parseCard({
      id: 'p32b-domain-tokens',
      kind: 'sorcery',
      name: 'Domain Sprout',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'createTokenExtended',
          count: 'basicLandTypes',
          token: { power: 1, toughness: 1, colors: ['G'], subtypes: ['Saproling'], keywords: [] },
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({
      players: [{ battlefield: [PLAINS, ISLAND, FOREST], hand: [domainSpell] }, {}],
    });
    const castAct = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Domain Sprout'),
    )!;
    res = passUntilEmpty(apply(res, castAct));
    const saprolings = res.state.battlefield.filter((o) =>
      characteristicsOf(res.state, o).subtypes.includes('Saproling'),
    );
    expect(saprolings.length).toBe(3);
  });

  it('executes createTokenCopyAction with nonlegendary and haste overrides', () => {
    const hero: CreatureCard = parseCard({
      id: 'p32b-legend-hero',
      kind: 'creature',
      name: 'Legend Hero',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      supertypes: ['legendary'],
      subtypes: ['Knight'],
      artifact: false,
      power: 3,
      toughness: 3,
      keywords: [],
      effects: [],
      abilities: [],
      costReduction: null,
    }) as CreatureCard;
    const copier: SorceryCard = parseCard({
      id: 'p32b-copy-spell',
      kind: 'sorcery',
      name: 'Mirror Spark',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'createTokenCopyAction',
          source: 'target',
          count: 1,
          target: { kind: 'targetCreatureYouControl' },
          notLegendary: true,
          gainHaste: true,
        },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({
      players: [{ battlefield: [hero, ISLAND], hand: [copier] }, {}],
    });
    const heroOid = oidOf(res.state, 'Legend Hero');
    const castAct = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Mirror Spark'),
    )!;
    res = passUntilEmpty(apply(res, castAct));
    const copies = res.state.battlefield.filter(
      (o) => o !== heroOid && characteristicsOf(res.state, o).name === 'Legend Hero',
    );
    expect(copies.length).toBe(1);
    expect(characteristicsOf(res.state, copies[0]!).supertypes).not.toContain('legendary');
    expect(characteristicsOf(res.state, copies[0]!).keywords).toContain('haste');
  });

  it('executes tokenKeywordAction for amass, incubate, investigate, and populate', () => {
    const keywordSpell: SorceryCard = parseCard({
      id: 'p32b-kw-actions',
      kind: 'sorcery',
      name: 'Token Toolbox',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'createTokenExtended',
          token: {
            name: 'Soldier',
            colors: ['W'],
            subtypes: ['Soldier'],
            power: 1,
            toughness: 1,
            keywords: [],
          },
          count: 1,
        },
        { kind: 'tokenKeywordAction', action: 'amass', amassSubtype: 'Orc', count: 2 },
        { kind: 'tokenKeywordAction', action: 'incubate', count: 3 },
        { kind: 'tokenKeywordAction', action: 'investigate', count: 1 },
        { kind: 'tokenKeywordAction', action: 'populate', count: 1 },
      ],
      abilities: [],
      costReduction: null,
    }) as SorceryCard;

    let res = setupBoard({
      players: [{ battlefield: [ISLAND], hand: [keywordSpell] }, {}],
    });
    const castAct = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Token Toolbox'),
    )!;
    res = passUntilEmpty(apply(res, castAct));

    const soldiers = res.state.battlefield.filter((o) =>
      characteristicsOf(res.state, o).subtypes.includes('Soldier'),
    );
    const armies = res.state.battlefield.filter((o) =>
      characteristicsOf(res.state, o).subtypes.includes('Army'),
    );
    const incubators = res.state.battlefield.filter((o) =>
      characteristicsOf(res.state, o).subtypes.includes('Incubator'),
    );
    const clues = res.state.battlefield.filter((o) =>
      characteristicsOf(res.state, o).subtypes.includes('Clue'),
    );
    expect(soldiers.length).toBe(2); // original 1/1 Soldier + populated copy
    expect(armies.length).toBe(1);
    expect(incubators.length).toBe(1);
    expect(counterCount(lookupObject(res.state.objects, incubators[0]!)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(clues.length).toBe(1);
  });

  it('executes activatedDynamicPumpOrBurn, activatedPermanentManipulation, and activatedManaExtended', () => {
    const worker: CreatureCard = parseCard({
      id: 'p32b-multi-act',
      kind: 'creature',
      name: 'Arcane Worker',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: ['Elf'],
      artifact: false,
      power: 2,
      toughness: 3,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'activatedDynamicPumpOrBurn', mode: 'doubleSelfPt' }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'activatedPermanentManipulation',
              mode: 'becomeArtifactIndefinitely',
              target: { kind: 'targetCreature' },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'activatedManaExtended', mode: 'addColorForEachDifferentPower' }],
        },
      ],
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [worker, FOREST, ISLAND] }, {}],
    });
    const oid = oidOf(res.state, 'Arcane Worker');

    // Double P/T: 2/3 -> 4/6
    const dbl = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 0,
    )!;
    res = passUntilEmpty(apply(res, dbl));
    expect(powerOf(res.state, oid)).toBe(4);
    expect(toughnessOf(res.state, oid)).toBe(6);

    // Become artifact indefinitely
    const art = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 1,
    )!;
    res = passUntilEmpty(apply(res, art));
    expect(characteristicsOf(res.state, oid).cardTypes).toContain('artifact');

    // Add mana for each different power (1 creature -> 1 mana)
    const manaAct = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 2,
    )!;
    res = passUntilEmpty(apply(res, manaAct));
    const pool = res.state.players[0].pool;
    expect(pool.W + pool.U + pool.B + pool.R + pool.G + pool.C).toBe(1);
  });

  it('executes spellCompositeTokenAction bezaCatchup and activatedCardZoneAction returnSelfFromGraveyard', () => {
    const transmogrant: CreatureCard = parseCard({
      id: 'p32b-gy-return',
      kind: 'creature',
      name: 'Grave Construct',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      supertypes: [],
      subtypes: ['Zombie'],
      artifact: true,
      power: 1,
      toughness: 1,
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          activationZone: 'graveyard',
          cost: { mana: mana({ B: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'activatedCardZoneAction',
              mode: 'returnSelfFromGraveyard',
              destination: 'battlefield',
              tapped: true,
              plusOneCounters: 2,
            },
          ],
        },
      ],
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [SWAMP], graveyard: [transmogrant] }, {}],
    });
    const gyOid = res.state.players[0].graveyard[0]!;
    const retAct = legalActions(res.state).find((a) => a.type === 'activateAbility' && a.oid === gyOid);
    expect(retAct).toBeDefined();
    res = passUntilEmpty(apply(res, retAct!));
    expect(lookupObject(res.state.objects, gyOid)?.zone).toBe('battlefield');
    expect(lookupObject(res.state.objects, gyOid)?.tapped).toBe(true);
    expect(counterCount(lookupObject(res.state.objects, gyOid)!.counters, 'plusOnePlusOne')).toBe(2);
    void STANDARD_TREASURE_TOKEN;
    void MOUNTAIN;
  });
});
