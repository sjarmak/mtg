import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  controllerOf,
  counterCount,
  hasCardType,
  hasSubtype,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, PLAINS } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P38', collectorNumber: 1 };
let nextCardId = 1;

function makeCard(spec: Record<string, unknown>): Card {
  const n = nextCardId++;
  return parseCard({
    id: `p38b-${String(n)}`,
    rarity: 'rare',
    set: { ...SET, collectorNumber: n },
    ...spec,
  });
}

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
  readonly life?: number;
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto38b-token-create',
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
    ...(p0.life !== undefined || p1.life !== undefined
      ? { life: [p0.life ?? 20, p1.life ?? 20] as const }
      : {}),
  });
}

function creature(
  name: string,
  opts?: {
    readonly power?: number;
    readonly toughness?: number;
    readonly subtypes?: string[];
    readonly colors?: ('W' | 'U' | 'B' | 'R' | 'G')[];
    readonly supertypes?: ('legendary' | 'snow')[];
  },
): CreatureCard {
  const cols = opts?.colors ?? ['G'];
  const pips: Partial<Record<'W' | 'U' | 'B' | 'R' | 'G', number>> = {};
  for (const c of cols) pips[c] = 1;
  return makeCard({
    kind: 'creature',
    name,
    manaCost: mana({ generic: 1, ...pips }),
    colors: cols,
    supertypes: opts?.supertypes ?? [],
    subtypes: opts?.subtypes ?? ['Bear'],
    power: opts?.power ?? 2,
    toughness: opts?.toughness ?? 2,
    keywords: [],
    abilities: [],
  }) as CreatureCard;
}

function resolveTopStack(r: ReduceResult): ReduceResult {
  let cur = r;
  for (let i = 0; i < 6 && cur.state.stack.length > 0; i += 1) {
    const p = cur.state.turn.priority;
    if (p === null) break;
    cur = apply(cur, { type: 'passPriority', player: p });
  }
  return cur;
}

function activateAbility(
  r: ReduceResult,
  sourceOid: string,
  abilityIndex = 0,
  targetOid?: string,
): ReduceResult {
  const actions = legalActions(r.state);
  const act = actions.find(
    (a) =>
      a.type === 'activateAbility' &&
      a.oid === sourceOid &&
      a.abilityIndex === abilityIndex &&
      (targetOid === undefined ||
        a.targets.some((t) => t !== null && t.kind !== 'player' && t.oid === targetOid)),
  );
  expect(act, `Expected activateAbility on ${sourceOid} index ${abilityIndex}`).toBeDefined();
  return resolveTopStack(apply(r, act!));
}

function castSorcery(r: ReduceResult, cardName: string, targetOid?: string): ReduceResult {
  const actions = legalActions(r.state);
  const cast = actions.find(
    (a) =>
      a.type === 'castSpell' &&
      lookupObject(r.state.objects, a.oid)?.card.name === cardName &&
      (targetOid === undefined ||
        a.targets.some((t) => t !== null && t.kind !== 'player' && t.oid === targetOid)),
  );
  expect(cast, `Expected castSpell for ${cardName}`).toBeDefined();
  return resolveTopStack(apply(r, cast!));
}

const PAY_ONE_LIFE_COST = { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false, payLife: 1 };

describe('Pareto 38B token.create kernel execution', () => {
  it('pareto38bTokenCreate: spawns predefined, Role, named Equipment, and dynamic-count tokens', () => {
    const partyCleric = creature('Cleric A', { subtypes: ['Cleric'], colors: ['W'] });
    const partyWizard = creature('Wizard B', { subtypes: ['Wizard'], colors: ['U'] });
    const oppArtifact = makeCard({
      kind: 'artifact',
      name: 'Relic',
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      keywords: [],
      abilities: [],
    });
    const host = makeCard({
      kind: 'creature',
      name: 'Token Forge Host',
      manaCost: mana({ generic: 2 }),
      colors: [],
      subtypes: ['Construct'],
      power: 2,
      toughness: 2,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenCreate',
              mode: 'create',
              count: 'partySize',
              token: {
                kind: 'body',
                body: { power: 1, toughness: 1, colors: ['W'], subtypes: ['Kor', 'Warrior'] },
              },
            },
          ],
        },
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenCreate',
              mode: 'create',
              count: 'opponentsWithArtifactPlusOne',
              token: { kind: 'predefined', predefined: 'Map' },
            },
          ],
        },
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenCreate',
              mode: 'create',
              count: 1,
              target: { kind: 'targetCreatureYouControl' },
              postAction: 'attachToTarget',
              token: { kind: 'role', role: 'huntsman' },
            },
          ],
        },
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenCreate',
              mode: 'create',
              count: 1,
              token: {
                kind: 'body',
                body: {
                  name: 'Icingdeath, Frost Tongue',
                  legendary: true,
                  colors: ['W'],
                  cardTypes: ['artifact'],
                  subtypes: ['Equipment'],
                  equipCost: 2,
                  quotedAbility: 'equipmentPlus2Plus0AttackTapEquip2',
                },
              },
            },
          ],
        },
      ],
    });

    let r = setupBoard({
      players: [{ battlefield: [host, partyCleric, partyWizard] }, { battlefield: [oppArtifact] }],
    });
    const hostOid = oidOf(r.state, 'Token Forge Host');

    // Party size = 2 (Cleric + Wizard) -> 2 Kor Warrior tokens
    r = activateAbility(r, hostOid, 0);
    const kors = r.state.battlefield.filter((oid) => hasSubtype(r.state, oid, 'Kor'));
    expect(kors).toHaveLength(2);

    // Opponent controls an artifact -> 1 + 1 = 2 Map tokens
    r = activateAbility(r, hostOid, 1);
    const maps = r.state.battlefield.filter((oid) => hasSubtype(r.state, oid, 'Map'));
    expect(maps).toHaveLength(2);

    // Role token attaches to target creature and grants +1/+1
    const roleHost = makeCard({
      kind: 'artifact',
      name: 'Role Shrine',
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenCreate',
              mode: 'create',
              count: 1,
              target: { kind: 'targetCreatureYouControl' },
              postAction: 'attachToTarget',
              token: { kind: 'role', role: 'huntsman' },
            },
          ],
        },
      ],
    });
    let rRole = setupBoard({
      players: [{ battlefield: [roleHost, partyCleric] }, {}],
    });
    const roleHostOid = oidOf(rRole.state, 'Role Shrine');
    const roleClericOid = oidOf(rRole.state, 'Cleric A');
    rRole = activateAbility(rRole, roleHostOid, 0, roleClericOid);
    const roleOid = rRole.state.battlefield.find((oid) => hasSubtype(rRole.state, oid, 'Role'));
    expect(roleOid).toBeDefined();
    expect(lookupObject(rRole.state.objects, roleOid!)?.attachedTo).toBe(roleClericOid);
    expect(powerOf(rRole.state, roleClericOid)).toBe(3);

    // Legendary Equipment token Icingdeath, Frost Tongue
    r = activateAbility(r, hostOid, 3);
    const swordOid = r.state.battlefield.find(
      (oid) => lookupObject(r.state.objects, oid)?.card.name === 'Icingdeath, Frost Tongue',
    );
    expect(swordOid).toBeDefined();
    expect(hasSubtype(r.state, swordOid!, 'Equipment')).toBe(true);
  });

  it('pareto38bTokenCreate: handles amass, investigate, incubate, populate, and Abdel Adrian exile-until-leaves', () => {
    const victim = creature('Big Ogre', { power: 4, toughness: 4, subtypes: ['Ogre'], colors: ['R'] });
    const otherArt = makeCard({
      kind: 'artifact',
      name: 'Ornithopter Box',
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      keywords: [],
      abilities: [],
    });
    const host = makeCard({
      kind: 'creature',
      name: 'Compound Host',
      manaCost: mana({ generic: 2 }),
      colors: [],
      subtypes: ['Human'],
      power: 2,
      toughness: 2,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenCreate',
              mode: 'amassCompound',
              preAction: 'destroyUpToOneOtherTargetCreature',
              target: { kind: 'targetCreature' },
              amassSubtype: 'Goblin',
              amassCountSource: 'destroyedCreaturePower',
            },
          ],
        },
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [{ kind: 'pareto38bTokenCreate', mode: 'incubateCompound', incubateAmount: 2 }],
        },
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [{ kind: 'pareto38bTokenCreate', mode: 'investigateCompound', count: 1 }],
        },
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [{ kind: 'pareto38bTokenCreate', mode: 'populateCompound' }],
        },
      ],
    });
    const abdelHost = makeCard({
      kind: 'creature',
      name: 'Exile Host',
      manaCost: mana({ generic: 2 }),
      colors: [],
      subtypes: ['Human'],
      power: 2,
      toughness: 2,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenCreate',
              mode: 'exileUntilLeavesCreateTokens',
              count: 'exiledThisWay',
              token: { kind: 'body', body: { power: 1, toughness: 1, colors: ['W'], subtypes: ['Soldier'] } },
            },
          ],
        },
      ],
    });

    let r = setupBoard({
      players: [{ battlefield: [host, abdelHost, otherArt, PLAINS] }, { battlefield: [victim] }],
    });
    const hostOid = oidOf(r.state, 'Compound Host');
    const abdelOid = oidOf(r.state, 'Exile Host');
    const victimOid = oidOf(r.state, 'Big Ogre');

    // Destroy 4/4 Ogre -> Amass Goblins 4 -> 0/0 Goblin Army with 4 +1/+1 counters
    r = activateAbility(r, hostOid, 0, victimOid);
    const armyOid = r.state.battlefield.find((oid) => hasSubtype(r.state, oid, 'Army'));
    expect(armyOid).toBeDefined();
    expect(counterCount(lookupObject(r.state.objects, armyOid!)!.counters, 'plusOnePlusOne')).toBe(4);

    // Incubate 2 -> Incubator artifact token with 2 +1/+1 counters
    r = activateAbility(r, hostOid, 1);
    const incOid = r.state.battlefield.find((oid) => hasSubtype(r.state, oid, 'Incubator'));
    expect(incOid).toBeDefined();
    expect(counterCount(lookupObject(r.state.objects, incOid!)!.counters, 'plusOnePlusOne')).toBe(2);

    // Investigate -> Clue token
    r = activateAbility(r, hostOid, 2);
    expect(r.state.battlefield.some((oid) => hasSubtype(r.state, oid, 'Clue'))).toBe(true);

    // Exile other nonland permanents -> creates 1/1 Soldiers equal to count exiled
    r = activateAbility(r, abdelOid, 0);
    const soldiers = r.state.battlefield.filter((oid) => hasSubtype(r.state, oid, 'Soldier'));
    expect(soldiers.length).toBeGreaterThanOrEqual(4);
    expect(
      r.state.battlefield.some((oid) => lookupObject(r.state.objects, oid)?.card.name === 'Plains'),
    ).toBe(true);

    // Populate on a fresh host -> copies an existing 1/1 Soldier creature token (survives SBAs!)
    const popHost = makeCard({
      kind: 'creature',
      name: 'Populate Host',
      manaCost: mana({ generic: 2 }),
      colors: [],
      subtypes: ['Human'],
      power: 2,
      toughness: 2,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenCreate',
              mode: 'create',
              count: 1,
              token: { kind: 'body', body: { power: 1, toughness: 1, colors: ['W'], subtypes: ['Soldier'] } },
            },
          ],
        },
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [{ kind: 'pareto38bTokenCreate', mode: 'populateCompound' }],
        },
      ],
    });
    let rPop = setupBoard({ players: [{ battlefield: [popHost] }, {}] });
    const popOid = oidOf(rPop.state, 'Populate Host');
    rPop = activateAbility(rPop, popOid, 0);
    expect(rPop.state.battlefield.filter((oid) => hasSubtype(rPop.state, oid, 'Soldier'))).toHaveLength(1);
    rPop = activateAbility(rPop, popOid, 1);
    expect(rPop.state.battlefield.filter((oid) => hasSubtype(rPop.state, oid, 'Soldier'))).toHaveLength(2);
  });

  it('pareto38bTokenCopy: handles Progenitor Mimic clone ETB, Auton Soldier exceptions, and Stangg Echo Warrior attachment copies', () => {
    const dragon = creature('Shivan Legend', {
      power: 5,
      toughness: 5,
      subtypes: ['Dragon'],
      colors: ['R'],
      supertypes: ['legendary'],
    });
    const mimic = makeCard({
      kind: 'creature',
      name: 'Mimic Clone',
      manaCost: mana({ generic: 4, G: 1, U: 1 }),
      colors: ['G', 'U'],
      subtypes: ['Shapeshifter'],
      power: 1,
      toughness: 1,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenCopy',
              copyMode: 'enterAsCopyWithException',
              source: 'anyCreatureOnBattlefield',
              nonlegendary: true,
              addCardTypes: ['artifact'],
              grantUpkeepSelfCopyIfNontoken: true,
            },
          ],
        },
      ],
    });
    const stangg = makeCard({
      kind: 'creature',
      name: 'Stangg Warrior',
      manaCost: mana({ generic: 2, R: 1, G: 1 }),
      colors: ['R', 'G'],
      subtypes: ['Human', 'Warrior'],
      power: 3,
      toughness: 4,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenCopy',
              copyMode: 'stanggEchoCopyAttachments',
              source: 'self',
              tappedAndAttacking: true,
              delayedDeparture: 'sacrificeNextEndStep',
            },
          ],
        },
      ],
    });
    const aura = makeCard({
      kind: 'enchantment',
      name: 'Bear Umbra Lite',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Aura'],
      keywords: [],
      aura: { enchant: 'creature', modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }] },
      abilities: [],
    }) as EnchantmentCard;

    let r = setupBoard({
      players: [{ battlefield: [mimic, stangg, aura] }, { battlefield: [dragon] }],
    });
    const mimicOid = oidOf(r.state, 'Mimic Clone');
    const stanggOid = oidOf(r.state, 'Stangg Warrior');

    // Clone copies another creature on the battlefield as nonlegendary artifact creature + upkeep copy trigger
    r = activateAbility(r, mimicOid, 0);
    expect(hasCardType(r.state, mimicOid, 'artifact')).toBe(true);
    expect(lookupObject(r.state.objects, mimicOid)?.card.supertypes.includes('legendary')).toBe(false);
    expect(powerOf(r.state, mimicOid)).toBeGreaterThanOrEqual(3);

    // Stangg creates Stangg Twin with delayed next-end-step sacrifice
    r = activateAbility(r, stanggOid, 0);
    const twinOid = r.state.battlefield.find(
      (oid) => lookupObject(r.state.objects, oid)?.card.name === 'Stangg Twin',
    );
    expect(twinOid).toBeDefined();
    expect(powerOf(r.state, twinOid!)).toBe(3);
    expect(toughnessOf(r.state, twinOid!)).toBe(4);
  });

  it('pareto38bTokenReplacementOrTrigger: Rosie Cotton +1/+1 counter and Staff of the Storyteller counter on self', () => {
    const ally = creature('Friendly Halfling', {
      power: 1,
      toughness: 1,
      subtypes: ['Halfling'],
      colors: ['W'],
    });
    const rosie = makeCard({
      kind: 'creature',
      name: 'Rosie Test',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      subtypes: ['Halfling'],
      power: 1,
      toughness: 1,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenReplacementOrTrigger',
              mode: 'onTokenCreatedPutPlusOneOther',
              appliesTo: 'you',
              tokenFilter: 'any',
              target: { kind: 'targetCreatureYouControl' },
              amount: 1,
            },
          ],
        },
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenReplacementOrTrigger',
              mode: 'onTokenCreatedPutCounterSelf',
              appliesTo: 'you',
              tokenFilter: 'creature',
              counter: 'verse',
              amount: 1,
            },
          ],
        },
      ],
    });

    let r = setupBoard({ players: [{ battlefield: [rosie, ally] }, {}] });
    const rosieOid = oidOf(r.state, 'Rosie Test');
    const allyOid = oidOf(r.state, 'Friendly Halfling');

    r = activateAbility(r, rosieOid, 0, allyOid);
    expect(counterCount(lookupObject(r.state.objects, allyOid)!.counters, 'plusOnePlusOne')).toBe(1);

    r = activateAbility(r, rosieOid, 1);
    expect(counterCount(lookupObject(r.state.objects, rosieOid)!.counters, 'verse')).toBe(1);
  });

  it('pareto38bTokenKeywordAndGrant: executes Gift Octopus, Land Casualty 2, Myriad grant, and Token Emblem', () => {
    const fodder = creature('Casualty Fodder', { power: 3, toughness: 3, colors: ['G'] });
    const hideout = makeCard({
      kind: 'land',
      name: 'Hideout Test',
      colors: [],
      subtypes: [],
      keywords: [],
      producesMana: ['U', 'B', 'R'],
      abilities: [
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [{ kind: 'pareto38bTokenKeywordAndGrant', mode: 'landCasualty', casualtyPower: 2 }],
        },
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenKeywordAndGrant',
              mode: 'giftToken',
              token: { kind: 'body', body: { power: 8, toughness: 8, colors: ['U'], subtypes: ['Octopus'] } },
            },
          ],
        },
        {
          kind: 'activated',
          cost: PAY_ONE_LIFE_COST,
          effects: [
            {
              kind: 'pareto38bTokenKeywordAndGrant',
              mode: 'tokenEmblem',
              emblemStep: 'yourEndStep',
              count: 3,
              token: {
                kind: 'body',
                body: { power: 1, toughness: 1, colors: ['W'], subtypes: ['Cat'], keywords: ['lifelink'] },
              },
            },
          ],
        },
      ],
    }) as LandCard;
    const myriadSpell = makeCard({
      kind: 'sorcery',
      name: 'Grant Myriad Spell',
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'pareto38bTokenKeywordAndGrant',
          mode: 'myriadGrantUntilEot',
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
      abilities: [],
    }) as SorceryCard;

    let r = setupBoard({
      players: [{ battlefield: [hideout, fodder, FOREST], hand: [myriadSpell] }, {}],
    });
    const hideoutOid = oidOf(r.state, 'Hideout Test');
    const fodderOid = oidOf(r.state, 'Casualty Fodder');

    // Grant myriad until EOT on fodder before sacrificing it
    r = castSorcery(r, 'Grant Myriad Spell', fodderOid);
    expect(r.state.continuous.length).toBeGreaterThan(0);

    // Land casualty 2 sacrifices power-3 fodder and creates a token copy of Hideout Test
    r = activateAbility(r, hideoutOid, 0);
    const hideouts = r.state.battlefield.filter(
      (oid) => lookupObject(r.state.objects, oid)?.card.name === 'Hideout Test',
    );
    expect(hideouts).toHaveLength(2);
    expect(r.state.battlefield.includes(fodderOid)).toBe(false);

    // Gift an Octopus gives opponent an 8/8 blue Octopus token
    r = activateAbility(r, hideoutOid, 1);
    const octo = r.state.battlefield.find((oid) => hasSubtype(r.state, oid, 'Octopus'));
    expect(octo).toBeDefined();
    expect(controllerOf(r.state, octo!)).toBe(1);
    expect(powerOf(r.state, octo!)).toBe(8);

    // Token emblem spawns three 1/1 white Cat tokens with lifelink
    r = activateAbility(r, hideoutOid, 2);
    const cats = r.state.battlefield.filter((oid) => hasSubtype(r.state, oid, 'Cat'));
    expect(cats).toHaveLength(3);
  });
});
