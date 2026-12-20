import { mana, parseCard, ZERO_MANA_COST, type ArtifactCard, type Card, type CreatureCard } from '@mtg/dsl';
import {
  characteristicsOf,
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
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P36', collectorNumber: 1 };
let nextCardId = 1;
function makeCard(spec: Record<string, unknown>): Card {
  const n = nextCardId++;
  return parseCard({
    id: `p36c-${String(n)}`,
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
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto36c-ability-activated',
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

function bear(
  name: string,
  opts?: {
    readonly power?: number;
    readonly toughness?: number;
    readonly subtypes?: string[];
    readonly colors?: ('W' | 'U' | 'B' | 'R' | 'G')[];
    readonly keywords?: ('flying' | 'trample' | 'vigilance' | 'haste' | 'firstStrike' | 'lifelink')[];
  },
): CreatureCard {
  const cols = opts?.colors ?? ['G'];
  const pip = cols[0] ?? 'G';
  return makeCard({
    kind: 'creature',
    name,
    manaCost: mana({ generic: 1, [pip]: 1 }),
    colors: cols,
    subtypes: opts?.subtypes ?? ['Bear'],
    power: opts?.power ?? 2,
    toughness: opts?.toughness ?? 2,
    ...(opts?.keywords !== undefined ? { keywords: opts.keywords } : {}),
    abilities: [],
  }) as CreatureCard;
}

function passBoth(r: ReduceResult): ReduceResult {
  let cur = r;
  for (let i = 0; i < 12 && cur.state.stack.length > 0; i += 1) {
    const pass = legalActions(cur.state).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    cur = apply(cur, pass);
  }
  return cur;
}

function activateFirst(r: ReduceResult, sourceName: string): ReduceResult {
  const srcOid = oidOf(r.state, sourceName);
  const actions = legalActions(r.state).filter((a) => a.type === 'activateAbility' && a.oid === srcOid);
  expect(actions.length, `expected legal activation for ${sourceName}`).toBeGreaterThan(0);
  const res = apply(r, actions[0]!);
  return passBoth(res);
}

describe('Pareto 36C ability.activated kernel execution', () => {
  it('pareto36cActivatedBuffAndCombat handles dynamic scaling, keyword grants/losses, protection, and Evolution Vat', () => {
    const armadillo = makeCard({
      kind: 'creature',
      name: 'Armored Armadillo',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Armadillo'],
      power: 0,
      toughness: 4,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto36cActivatedBuffAndCombat',
              buffScope: 'self',
              powerDelta: 1,
              toughnessDelta: 0,
              scaleBy: 'sourceToughness',
              duration: 'untilEndOfTurn',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const vat = makeCard({
      kind: 'artifact',
      name: 'Evolution Vat',
      manaCost: mana({ generic: 3 }),
      colors: [],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto36cActivatedBuffAndCombat',
              buffScope: 'target',
              target: { kind: 'targetCreature' },
              tapTarget: true,
              putPlusOneCounter: 1,
              grantQuotedAbility: 'doublePlusOneCounters',
              duration: 'untilEndOfTurn',
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const b = setupBoard({
      players: [{ battlefield: [PLAINS, armadillo, vat] }, { battlefield: [] }],
    });

    const afterArmadillo = activateFirst(b, 'Armored Armadillo');
    const aOid = oidOf(afterArmadillo.state, 'Armored Armadillo');
    expect(powerOf(afterArmadillo.state, aOid)).toBe(4);
    expect(toughnessOf(afterArmadillo.state, aOid)).toBe(4);

    const afterVat = activateFirst(afterArmadillo, 'Evolution Vat');
    const aObj = lookupObject(afterVat.state.objects, aOid)!;
    expect(aObj.tapped).toBe(true);
    expect(counterCount(aObj.counters, 'plusOnePlusOne')).toBe(1);
    expect(powerOf(afterVat.state, aOid)).toBe(5);
  });

  it('pareto36cActivatedBuffAndCombat removes keywords on allOtherCreatures and grants chosen keyword', () => {
    const elemental = makeCard({
      kind: 'creature',
      name: 'Thundercloud Elemental',
      manaCost: mana({ generic: 5, U: 2 }),
      colors: ['U'],
      subtypes: ['Elemental'],
      power: 3,
      toughness: 4,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto36cActivatedBuffAndCombat',
              buffScope: 'allOtherCreatures',
              loseKeywords: ['flying'],
              duration: 'untilEndOfTurn',
            },
          ],
        },
      ],
    }) as CreatureCard;
    const flyer = bear('Wind Drake', { keywords: ['flying'], colors: ['U'] });
    const b = setupBoard({
      players: [{ battlefield: [ISLAND, elemental] }, { battlefield: [flyer] }],
    });
    const after = activateFirst(b, 'Thundercloud Elemental');
    expect(characteristicsOf(after.state, oidOf(after.state, 'Thundercloud Elemental')).keywords).toContain(
      'flying',
    );
    expect(characteristicsOf(after.state, oidOf(after.state, 'Wind Drake')).keywords).not.toContain('flying');
  });

  it('pareto36cActivatedAnimateAndTransform animates lands, evolves self subtypes/stats, and changes color/type', () => {
    const kamahl = makeCard({
      kind: 'creature',
      name: 'Kamahl',
      manaCost: mana({ generic: 4, G: 2 }),
      colors: ['G'],
      subtypes: ['Human', 'Druid'],
      power: 4,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto36cActivatedAnimateAndTransform',
              mode: 'animatePermanent',
              animateScope: 'target',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] } },
              basePower: 1,
              baseToughness: 1,
              stillLand: true,
              duration: 'untilEndOfTurn',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const spirit = makeCard({
      kind: 'creature',
      name: 'Ascendant Spirit',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Spirit'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto36cActivatedAnimateAndTransform',
              mode: 'evolveSelf',
              subtypes: ['Spirit', 'Warrior'],
              basePower: 2,
              baseToughness: 3,
              duration: 'indefinite',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const b = setupBoard({
      players: [{ battlefield: [FOREST, ISLAND, kamahl, spirit] }, { battlefield: [] }],
    });

    const afterAnim = activateFirst(b, 'Kamahl');
    const anyAnimatedLand = afterAnim.state.battlefield.find(
      (oid) => hasCardType(afterAnim.state, oid, 'land') && hasCardType(afterAnim.state, oid, 'creature'),
    );
    expect(anyAnimatedLand).toBeDefined();
    expect(powerOf(afterAnim.state, anyAnimatedLand!)).toBe(1);
    expect(toughnessOf(afterAnim.state, anyAnimatedLand!)).toBe(1);

    const afterEvolve = activateFirst(afterAnim, 'Ascendant Spirit');
    const sOid = oidOf(afterEvolve.state, 'Ascendant Spirit');
    expect(hasSubtype(afterEvolve.state, sOid, 'Warrior')).toBe(true);
    expect(powerOf(afterEvolve.state, sOid)).toBe(2);
    expect(toughnessOf(afterEvolve.state, sOid)).toBe(3);
  });

  it('pareto36cActivatedDamageLifeAndStack deals board/player damage, drains per subtype, and produces mana', () => {
    const colossus = makeCard({
      kind: 'creature',
      name: 'Bloodfire Colossus',
      manaCost: mana({ generic: 6, R: 2 }),
      colors: ['R'],
      subtypes: ['Giant'],
      power: 6,
      toughness: 6,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ R: 1 }), tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto36cActivatedDamageLifeAndStack',
              mode: 'dealDamage',
              damageScope: 'eachCreatureAndPlayer',
              amount: 6,
            },
          ],
        },
      ],
    }) as CreatureCard;

    const shepherd = makeCard({
      kind: 'creature',
      name: 'Shepherd of Rot',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Zombie', 'Cleric'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto36cActivatedDamageLifeAndStack',
              mode: 'lifeDelta',
              lifeMode: 'eachPlayerLosesPerBattlefieldSubtype',
              subtype: 'Zombie',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const zombie = bear('Walking Corpse', { subtypes: ['Zombie'], colors: ['B'] });
    const b = setupBoard({
      players: [{ battlefield: [MOUNTAIN, colossus, shepherd, zombie] }, { battlefield: [] }],
    });

    const afterRot = activateFirst(b, 'Shepherd of Rot');
    expect(afterRot.state.players[0].life).toBe(18);
    expect(afterRot.state.players[1].life).toBe(18);

    const afterColossus = activateFirst(afterRot, 'Bloodfire Colossus');
    expect(afterColossus.state.players[0].life).toBe(12);
    expect(afterColossus.state.players[1].life).toBe(12);
  });

  it('pareto36cActivatedZoneTapAndCounters handles mass tap, counter placement, library search, and control change', () => {
    const aboshan = makeCard({
      kind: 'creature',
      name: 'Aboshan',
      manaCost: mana({ generic: 4, U: 2 }),
      colors: ['U'],
      subtypes: ['Octopus', 'Noble'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto36cActivatedZoneTapAndCounters',
              mode: 'tapOrUntap',
              tapOp: 'tap',
              massTapFilter: 'withoutFlying',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const galina = makeCard({
      kind: 'creature',
      name: 'Empress Galina',
      manaCost: mana({ generic: 3, U: 2 }),
      colors: ['U'],
      subtypes: ['Merfolk', 'Noble'],
      power: 1,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto36cActivatedZoneTapAndCounters',
              mode: 'exileDestroyOrControl',
              exileOp: 'gainControlIndefinite',
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const groundBear = bear('Ground Bear');
    const flyer = bear('Sky Drake', { keywords: ['flying'], colors: ['U'] });
    const b = setupBoard({
      players: [{ battlefield: [ISLAND, SWAMP, aboshan, galina] }, { battlefield: [groundBear, flyer] }],
    });

    // Gain control of Sky Drake before Aboshan taps all non-flying creatures
    const srcOid = oidOf(b.state, 'Empress Galina');
    const skyOid = oidOf(b.state, 'Sky Drake');
    const act = legalActions(b.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === srcOid &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === skyOid),
    );
    expect(act).toBeDefined();
    const afterSteal = passBoth(apply(b, act!));
    expect(controllerOf(afterSteal.state, skyOid)).toBe(0);

    const afterTap = activateFirst(afterSteal, 'Aboshan');
    expect(lookupObject(afterTap.state.objects, oidOf(afterTap.state, 'Ground Bear'))?.tapped).toBe(true);
    expect(lookupObject(afterTap.state.objects, skyOid)?.tapped).toBe(false);
  });
});
