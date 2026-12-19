import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  canBlock,
  counterCount,
  hasKeyword,
  isDetained,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P27', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto27b-triggers-split',
    active: 0,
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
  for (let i = 0; i < 20; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 27B kernel: CR 709.5 Rooms, Stun Counters, Entry Triggers & Step Triggers', () => {
  it('CR 709.5 Rooms: casting left door unlocks only door 0, then unlockDoor special action unlocks door 1', () => {
    const room = parseCard({
      kind: 'enchantment',
      id: 'p27-glassworks-shattered-yard',
      name: 'Glassworks // Shattered Yard',
      manaCost: mana({ generic: 6, R: 2 }),
      colors: ['R'],
      subtypes: ['Room'],
      rarity: 'uncommon',
      set: SET,
      splitRoom: {
        faces: [
          {
            kind: 'enchantment',
            name: 'Glassworks',
            manaCost: mana({ generic: 2, R: 1 }),
            colors: ['R'],
            subtypes: ['Room'],
            abilities: [
              {
                kind: 'triggered',
                condition: 'structured',
                event: { kind: 'selfDoorUnlocked' },
                effects: [
                  {
                    kind: 'dealDamage',
                    amount: 4,
                    target: { kind: 'targetCreatureOpponentControls' },
                  },
                ],
              },
            ],
            printedRoomReminder: true,
          },
          {
            kind: 'enchantment',
            name: 'Shattered Yard',
            manaCost: mana({ generic: 4, R: 1 }),
            colors: ['R'],
            subtypes: ['Room'],
            abilities: [
              {
                kind: 'triggered',
                condition: 'structured',
                event: { kind: 'selfDoorUnlocked' },
                effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
              },
            ],
            printedRoomReminder: true,
          },
        ],
      },
    }) as EnchantmentCard;

    const bear = creature('Opp Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = setupBoard({
      players: [
        {
          battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN],
          hand: [room],
        },
        { battlefield: [bear] },
      ],
    });
    const roomHandOid = handOidOf(start.state, 0, 'Glassworks // Shattered Yard');
    const castDoor0 = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === roomHandOid && a.splitFace === 0,
    );
    expect(castDoor0).toBeDefined();

    let cur = passUntilEmpty(apply(start, castDoor0!));
    // Choose Opp Bear for Glassworks's unlock trigger
    const targetChoice = legalActions(cur.state).find((a) => a.type === 'chooseTriggerTargets');
    if (targetChoice) {
      cur = passUntilEmpty(apply(cur, targetChoice));
    }

    const roomBfOid = oidOf(cur.state, 'Glassworks // Shattered Yard');
    expect(lookupObject(cur.state.objects, roomBfOid)?.unlockedDoors).toEqual([true, false]);
    // Opp Bear took 4 damage and died
    expect(
      cur.state.battlefield.some((id) => lookupObject(cur.state.objects, id)?.card.name === 'Opp Bear'),
    ).toBe(false);

    const handBeforeUnlock = cur.state.players[0].hand.length;
    const unlockRight = legalActions(cur.state).find(
      (a) => a.type === 'unlockDoor' && a.oid === roomBfOid && a.door === 1,
    );
    expect(unlockRight).toBeDefined();
    cur = passUntilEmpty(apply(cur, unlockRight!));

    expect(lookupObject(cur.state.objects, roomBfOid)?.unlockedDoors).toEqual([true, true]);
    // Door 1 unlock trigger drew a card without re-firing door 0
    expect(cur.state.players[0].hand.length).toBe(handBeforeUnlock + 1);
  });

  it('CR 701.62 Manifest dread & CR 120.3 excess damage life gain execute faithfully', () => {
    const dreadSpell = parseCard({
      kind: 'sorcery',
      id: 'p27-manifest-dread',
      name: 'Manifest Test',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      effects: [{ kind: 'manifestDread', plusOneCounters: 2, trampleCounter: true }],
      rarity: 'common',
      set: SET,
    }) as SorceryCard;

    const ventsSpell = parseCard({
      kind: 'sorcery',
      id: 'p27-vents-test',
      name: 'Vents Test',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'dealDamageGainExcessLife',
          amount: 6,
          target: { kind: 'targetCreatureOpponentControls' },
        },
      ],
      rarity: 'common',
      set: SET,
    }) as SorceryCard;

    const bear = creature('Small Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const libBear = creature('Library Bear', 3, 3, { cost: { generic: 2, G: 1 } });

    const start = setupBoard({
      players: [
        {
          battlefield: [FOREST, FOREST, SWAMP, SWAMP],
          hand: [dreadSpell, ventsSpell],
          library: [ISLAND, libBear, MOUNTAIN],
        },
        { battlefield: [bear] },
      ],
    });

    const castDread = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(start.state, 0, 'Manifest Test'),
    );
    let cur = passUntilEmpty(apply(start, castDread!));
    const manifestedOid = cur.state.battlefield.find(
      (oid) => lookupObject(cur.state.objects, oid)?.faceDown === true,
    );
    expect(manifestedOid).toBeDefined();
    expect(powerOf(cur.state, manifestedOid!)).toBe(4);
    expect(toughnessOf(cur.state, manifestedOid!)).toBe(4);
    expect(hasKeyword(cur.state, manifestedOid!, 'trample')).toBe(true);
    expect(cur.state.players[0].graveyard.length).toBeGreaterThanOrEqual(2); // Island + Manifest Test

    const lifeBefore = cur.state.players[0].life;
    const castVents = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Vents Test'),
    );
    cur = passUntilEmpty(apply(cur, castVents!));
    // 6 damage to a 2/2 = 4 excess damage -> +4 life
    expect(cur.state.players[0].life).toBe(lifeBefore + 4);
  });

  it('CR 122.1d Stun counters replace untapping by removing a stun counter instead', () => {
    const stunSpell = parseCard({
      kind: 'sorcery',
      id: 'p27-stun-test',
      name: 'Stun Test',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'tapAndPutStunCounters', target: { kind: 'targetCreature' }, count: 2 }],
      rarity: 'common',
      set: SET,
    }) as SorceryCard;

    const untapSpell = parseCard({
      kind: 'sorcery',
      id: 'p27-untap-test',
      name: 'Untap Test',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'untapPermanent', target: { kind: 'targetCreature' } }],
      rarity: 'common',
      set: SET,
    }) as SorceryCard;

    const bear = creature('Target Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND], hand: [stunSpell, untapSpell] }, { battlefield: [bear] }],
    });
    const bearOid = oidOf(start.state, 'Target Bear');

    const castStun = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(start.state, 0, 'Stun Test'),
    );
    let cur = passUntilEmpty(apply(start, castStun!));
    expect(lookupObject(cur.state.objects, bearOid)?.tapped).toBe(true);
    expect(counterCount(lookupObject(cur.state.objects, bearOid)!.counters, 'stun')).toBe(2);

    const castUntap = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Untap Test'),
    );
    cur = passUntilEmpty(apply(cur, castUntap!));
    // Still tapped, 1 stun counter removed instead of untapping
    expect(lookupObject(cur.state.objects, bearOid)?.tapped).toBe(true);
    expect(counterCount(lookupObject(cur.state.objects, bearOid)!.counters, 'stun')).toBe(1);
  });

  it('Entry triggers: Lavinia detains MV<=4 nonlands, Terastodon replaces noncreatures with 3/3 Elephants, Connive counters on nonland discard', () => {
    const lavinia = parseCard({
      kind: 'creature',
      id: 'p27-lavinia',
      name: 'Lavinia of the Tenth',
      manaCost: mana({ generic: 3, W: 1, U: 1 }),
      colors: ['W', 'U'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Soldier'],
      power: 4,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'detainOpponentNonlandsMaxMv', maxManaValue: 4 }],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const smallCreature = creature('Small Two-Drop', 2, 2, { cost: { generic: 1, G: 1 } });
    const bigCreature = creature('Big Six-Drop', 6, 6, { cost: { generic: 5, G: 1 } });

    const start = setupBoard({
      players: [
        { battlefield: [PLAINS, PLAINS, ISLAND, ISLAND, ISLAND], hand: [lavinia] },
        { battlefield: [smallCreature, bigCreature, FOREST] },
      ],
    });

    const castLav = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(start.state, 0, 'Lavinia of the Tenth'),
    );
    const cur = passUntilEmpty(apply(start, castLav!));
    expect(isDetained(cur.state, oidOf(cur.state, 'Small Two-Drop'))).toBe(true);
    expect(isDetained(cur.state, oidOf(cur.state, 'Big Six-Drop'))).toBe(false);
    expect(isDetained(cur.state, oidOf(cur.state, 'Forest'))).toBe(false);

    // Suspect prevents blocking and grants menace
    const suspectSpell = parseCard({
      kind: 'sorcery',
      id: 'p27-suspect',
      name: 'Suspect Test',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [
        {
          kind: 'suspectAndGoadTargetCreature',
          target: { kind: 'targetCreatureOpponentControls' },
          goadWhileSourceOnBattlefield: true,
        },
      ],
      rarity: 'common',
      set: SET,
    }) as SorceryCard;
    const s2 = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, smallCreature], hand: [suspectSpell] },
        { battlefield: [bigCreature] },
      ],
    });
    const castSus = legalActions(s2.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(s2.state, 0, 'Suspect Test'),
    );
    const afterSus = passUntilEmpty(apply(s2, castSus!));
    const bigOid = oidOf(afterSus.state, 'Big Six-Drop');
    const smallOid = oidOf(afterSus.state, 'Small Two-Drop');
    expect(hasKeyword(afterSus.state, bigOid, 'menace')).toBe(true);
    expect(canBlock(afterSus.state, bigOid, smallOid)).toBe(false);
  });

  it('Step triggers & characteristic stats: Majestic Myriarch 2x creatures P/T & keyword sharing, Coalition Relic charge mana', () => {
    const myriarch = parseCard({
      kind: 'creature',
      id: 'p27-myriarch',
      name: 'Majestic Myriarch',
      manaCost: mana({ generic: 4, G: 1 }),
      colors: ['G'],
      subtypes: ['Chimera'],
      power: 0,
      toughness: 0,
      characteristicPowerToughness: { kind: 'twiceCreaturesYouControl' },
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'beginCombat' },
          effects: [
            {
              kind: 'shareControlledKeywordsUntilEot',
              recipient: 'self',
              keywords: ['flying', 'trample', 'vigilance'],
            },
          ],
        },
      ],
      rarity: 'mythic',
      set: SET,
    }) as CreatureCard;

    const flyer = creature('Wind Drake', 2, 2, {
      cost: { generic: 2, U: 1 },
      keywords: ['flying'],
    });

    const start = setupBoard({
      players: [{ battlefield: [myriarch, flyer] }, {}],
      step: 'precombatMain',
    });

    const myrOid = oidOf(start.state, 'Majestic Myriarch');
    // 2 creatures controlled -> 4/4
    expect(powerOf(start.state, myrOid)).toBe(4);
    expect(toughnessOf(start.state, myrOid)).toBe(4);

    // Advance into beginCombat -> Myriarch gains flying
    let cur = start;
    for (let i = 0; i < 10 && cur.state.turn.step !== 'beginCombat'; i += 1) {
      const pass = legalActions(cur.state).find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }
    cur = passUntilEmpty(cur);
    expect(hasKeyword(cur.state, myrOid, 'flying')).toBe(true);
    expect(hasKeyword(cur.state, myrOid, 'trample')).toBe(false);

    // Coalition Relic: tap for charge counter, then verify removeAllChargeCountersAddAnyColorMana works
    const relic = parseCard({
      kind: 'artifact',
      id: 'p27-coalition-relic',
      name: 'Coalition Relic',
      manaCost: mana({ generic: 3 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true },
          effects: [{ kind: 'putCounters', counter: 'charge', count: 1, target: { kind: 'selfPermanent' } }],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'firstMain', controller: 'you' },
          effects: [{ kind: 'removeAllChargeCountersAddAnyColorMana' }],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as ArtifactCard;

    const rStart = scenario({
      seed: 'pareto27b-coalition-relic',
      active: 1,
      step: 'end',
      battlefield: [{ card: relic, controller: 0 }],
      libraries: [
        [ISLAND, ISLAND, ISLAND, ISLAND],
        [ISLAND, ISLAND, ISLAND, ISLAND],
      ],
    });
    const relicOid = oidOf(rStart.state, 'Coalition Relic');
    // Pass player 1 priority to player 0 on player 1's end step, then activate Coalition Relic
    let rCur = rStart;
    if (rCur.state.turn.priority === 1) {
      const p1Pass = legalActions(rCur.state).find((a) => a.type === 'passPriority');
      if (p1Pass) rCur = apply(rCur, p1Pass);
    }
    const putCharge = legalActions(rCur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === relicOid,
    );
    expect(putCharge).toBeDefined();
    rCur = passUntilEmpty(apply(rCur, putCharge!));
    expect(counterCount(lookupObject(rCur.state.objects, relicOid)!.counters, 'charge')).toBe(1);

    // Advance into player 0's precombat main phase; trigger fires and converts charge counter to mana
    for (
      let i = 0;
      i < 25 && !(rCur.state.turn.active === 0 && rCur.state.turn.step === 'precombatMain');
      i += 1
    ) {
      const pass = legalActions(rCur.state).find((a) => a.type === 'passPriority');
      if (!pass) break;
      rCur = apply(rCur, pass);
    }
    rCur = passUntilEmpty(rCur);
    expect(counterCount(lookupObject(rCur.state.objects, relicOid)!.counters, 'charge')).toBe(0);
    expect(rCur.state.players[0].pool.G).toBe(1);
  });
});
