import { mana, parseCard, type Card, type CreatureCard } from '@mtg/dsl';
import {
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
import { FOREST, ISLAND, MOUNTAIN, PLAINS, creature } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P43', collectorNumber: 1 };

function handOidOf(state: GameState, player: 0 | 1, name: string): string {
  const oid = state.players[player].hand.find((id) => lookupObject(state.objects, id)?.card.name === name);
  if (oid === undefined) throw new Error(`no hand card named ${name} for player ${String(player)}`);
  return oid;
}

function setupBoard(spec: {
  readonly battlefield?: readonly { readonly card: Card; readonly controller: 0 | 1 }[];
  readonly hands?: readonly [readonly Card[], readonly Card[]];
  readonly libraries?: readonly [readonly Card[], readonly Card[]];
  readonly graveyards?: readonly [readonly Card[], readonly Card[]];
  readonly life?: readonly [number, number];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const res = scenario({
    seed: 'pareto43c-trigger-event',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [...(spec.battlefield ?? [])],
    hands: [[...(spec.hands?.[0] ?? [])], [...(spec.hands?.[1] ?? [])]],
    libraries: [
      [...(spec.libraries?.[0] ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(spec.libraries?.[1] ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
    graveyards: [[...(spec.graveyards?.[0] ?? [])], [...(spec.graveyards?.[1] ?? [])]],
  });
  if (spec.life !== undefined) {
    return {
      ...res,
      state: {
        ...res.state,
        players: [
          { ...res.state.players[0], life: spec.life[0] },
          { ...res.state.players[1], life: spec.life[1] },
        ],
      },
    };
  }
  return res;
}

function passUntilEmpty(cur: ReduceResult, preferTargetName?: string): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    const actions = legalActions(current.state);
    const acceptOpt = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept,
    );
    if (acceptOpt) {
      current = apply(current, acceptOpt);
      continue;
    }
    const trigTargets = actions.filter((a) => a.type === 'chooseTriggerTargets');
    if (trigTargets.length > 0) {
      const matched =
        preferTargetName !== undefined
          ? trigTargets.find((a) =>
              a.targets.some(
                (t) =>
                  t !== null &&
                  t.kind !== 'player' &&
                  lookupObject(current.state.objects, t.oid)?.card.name === preferTargetName,
              ),
            )
          : trigTargets[0];
      current = apply(current, matched ?? trigTargets[0]!);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 43C kernel execution: trigger.event families', () => {
  it('buffs triggering attacker on attack trigger', () => {
    const rageMother = parseCard({
      id: 'p43c-rage-mother',
      name: 'Rage Mother Test',
      kind: 'creature',
      set: SET,
      rarity: 'rare',
      manaCost: mana({ generic: 2, R: 1, G: 1 }),
      colors: ['R', 'G'],
      subtypes: ['Bear'],
      power: 5,
      toughness: 5,
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { controller: 'you', filter: { cardTypes: ['creature'] } } },
          effects: [
            {
              kind: 'pareto43cTriggerAttackAction',
              mode: 'triggeringAttackerBuff',
              powerDelta: 3,
              toughnessDelta: 3,
            },
          ],
        },
      ],
    }) as CreatureCard;

    const bear = creature('Grizzly Test', 2, 2);
    let res = setupBoard({
      step: 'declareAttackers',
      battlefield: [
        { card: rageMother, controller: 0 },
        { card: bear, controller: 0 },
      ],
    });
    const bearOid = oidOf(res.state, 'Grizzly Test');
    res = apply(res, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: bearOid, defender: 1 }],
    });
    res = passUntilEmpty(res);

    expect(powerOf(res.state, bearOid)).toBe(5);
    expect(toughnessOf(res.state, bearOid)).toBe(5);
  });

  it('gives opponent poison counters equal to combat damage dealt', () => {
    const poisonAttacker = parseCard({
      id: 'p43c-poison-attacker',
      name: 'Primal Sickness Test',
      kind: 'creature',
      set: SET,
      rarity: 'mythic',
      manaCost: mana({ generic: 5, G: 2 }),
      colors: ['G'],
      subtypes: ['Dinosaur'],
      power: 4,
      toughness: 4,
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'combatDamageToPlayer', subject: { self: true, filter: {} } },
          effects: [{ kind: 'pareto43cTriggerAttackAction', mode: 'combatDamagePoisonCounters' }],
        },
      ],
    }) as CreatureCard;

    let res = setupBoard({
      step: 'declareAttackers',
      battlefield: [{ card: poisonAttacker, controller: 0 }],
    });
    const attackerOid = oidOf(res.state, 'Primal Sickness Test');
    res = apply(res, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: attackerOid, defender: 1 }],
    });
    for (let i = 0; i < 40 && res.state.turn.step !== 'postcombatMain'; i += 1) {
      const actions = legalActions(res.state);
      const declBlock = actions.find((a) => a.type === 'declareBlockers');
      if (declBlock) {
        res = apply(res, { type: 'declareBlockers', player: 1, blocks: [] });
        continue;
      }
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      res = apply(res, pass);
    }

    expect(res.state.players[1].poison).toBe(4);
    expect(res.state.players[1].life).toBe(16);
  });

  it('triggers cast scaled counter and damage on creature spell cast', () => {
    const roarWatcher = parseCard({
      id: 'p43c-roar-watcher',
      name: 'Roar Watcher Test',
      kind: 'creature',
      set: SET,
      rarity: 'rare',
      manaCost: mana({ U: 1, R: 1, G: 1 }),
      colors: ['U', 'R', 'G'],
      subtypes: ['Human', 'Warrior'],
      power: 2,
      toughness: 2,
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'you', filter: { cardTypes: ['creature'] } } },
          effects: [
            {
              kind: 'pareto43cTriggerCastAction',
              mode: 'castCreatureMvThresholdCountersDamage',
              amount: 2,
              threshold: 2,
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const castBear = parseCard({
      id: 'p43c-cast-bear',
      name: 'Forest Cub',
      kind: 'creature',
      set: SET,
      rarity: 'common',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Bear'],
      power: 2,
      toughness: 2,
      keywords: [],
      abilities: [],
    }) as CreatureCard;

    let res = setupBoard({
      battlefield: [
        { card: roarWatcher, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[castBear], []],
    });
    const bearOid = handOidOf(res.state, 0, 'Forest Cub');
    const watcherOid = oidOf(res.state, 'Roar Watcher Test');
    res = apply(res, { type: 'castSpell', player: 0, oid: bearOid, targets: [] });
    res = passUntilEmpty(res);

    expect(counterCount(lookupObject(res.state.objects, watcherOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(res.state.players[1].life).toBe(18);
  });

  it('triggers enters greatest-power card draw', () => {
    const wildsSeer = parseCard({
      id: 'p43c-wilds-seer',
      name: 'Wilds Seer Test',
      kind: 'creature',
      set: SET,
      rarity: 'mythic',
      manaCost: mana({ generic: 1, G: 2 }),
      colors: ['G'],
      subtypes: ['Elf', 'Scout'],
      power: 2,
      toughness: 3,
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'enters', subject: { other: true, filter: { cardTypes: ['creature'] } } },
          effects: [{ kind: 'pareto43cTriggerEntersAndDies', mode: 'entersControllerDrawsIfGreatestPower' }],
        },
      ],
    }) as CreatureCard;

    const bigBeast = parseCard({
      id: 'p43c-big-beast',
      name: 'Giant Stag',
      kind: 'creature',
      set: SET,
      rarity: 'common',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Elk'],
      power: 5,
      toughness: 4,
      keywords: [],
      abilities: [],
    }) as CreatureCard;

    let res = setupBoard({
      battlefield: [
        { card: wildsSeer, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[bigBeast], []],
      libraries: [[PLAINS, ISLAND, FOREST], [ISLAND]],
    });
    const handBefore = res.state.players[0].hand.length;
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Giant Stag'),
      targets: [],
    });
    res = passUntilEmpty(res);

    // Cast 1 card from hand (-1), then drew 1 card from trigger (+1) -> same size
    expect(res.state.players[0].hand.length).toBe(handBefore);
  });

  it('triggers opponent life-loss counter and card draw cleanly', () => {
    const harrower = parseCard({
      id: 'p43c-harrower',
      name: 'Harrower Test',
      kind: 'creature',
      set: SET,
      rarity: 'mythic',
      manaCost: mana({ generic: 2, B: 1, R: 1 }),
      colors: ['B', 'R'],
      subtypes: ['Elder', 'Demon'],
      power: 4,
      toughness: 4,
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'losesLifeFirstTimeEachTurn', controller: 'opponent' },
          effects: [
            {
              kind: 'pareto43cTriggerInteractionAndState',
              mode: 'lifeLossCounterAndDraw',
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const pingSpell = parseCard({
      id: 'p43c-ping',
      name: 'Spark Bolt',
      kind: 'instant',
      set: SET,
      rarity: 'common',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      keywords: [],
      abilities: [],
      effects: [{ kind: 'loseLife', amount: 1, target: { kind: 'targetOpponent' } }],
    });

    let res = setupBoard({
      battlefield: [
        { card: harrower, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[pingSpell], []],
      libraries: [[PLAINS, ISLAND, FOREST], [ISLAND]],
    });
    const harrowerOid = oidOf(res.state, 'Harrower Test');
    const handBefore = res.state.players[0].hand.length;
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Spark Bolt'),
      targets: [{ kind: 'player', player: 1 }],
    });
    res = passUntilEmpty(res);
    expect(res.state.players[1].life).toBe(19);
    expect(counterCount(lookupObject(res.state.objects, harrowerOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(res.state.players[0].hand.length).toBe(handBefore);
  });
});
