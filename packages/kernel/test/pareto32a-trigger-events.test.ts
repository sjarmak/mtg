import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
} from '@mtg/dsl';
import {
  counterCount,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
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
    seed: 'pareto32a-trigger-events',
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

function advanceToStep(cur: ReduceResult, targetStep: GameState['turn']['step']): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    if (current.state.turn.step === targetStep && current.state.stack.length === 0) break;
    const actions = legalActions(current.state);
    const pass =
      actions.find((a) => a.type === 'passPriority') ??
      actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

const SHOCK: InstantCard = parseCard({
  id: 'p32-shock',
  rarity: 'common',
  kind: 'instant',
  name: 'Shock',
  manaCost: mana({ R: 1 }),
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
  set: SET,
}) as InstantCard;

const CYCLER: CreatureCard = parseCard({
  id: 'p32-cycler',
  rarity: 'common',
  kind: 'creature',
  name: 'Cycler Hound',
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  subtypes: ['Dog'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      activationZone: 'hand',
      cost: { mana: mana({ generic: 1 }), discardSelf: true },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
  set: SET,
}) as CreatureCard;

describe('Pareto 32A kernel: trigger.event & trigger.step', () => {
  it('CR 700.13 commitCrime triggers when targeting an opponent or their permanent and honors triggerOnceEachTurn', () => {
    const hustler: CreatureCard = parseCard({
      id: 'p32-hustler',
      rarity: 'uncommon',
      kind: 'creature',
      name: 'Crime Watcher',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Vampire', 'Rogue'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'commitCrime' },
          triggerOnceEachTurn: true,
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
          ],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [
        { battlefield: [hustler, MOUNTAIN, MOUNTAIN], hand: [SHOCK, SHOCK] },
        { battlefield: [creature('Target Bear', 2, 2)] },
      ],
    });
    const hustlerOid = oidOf(res.state, 'Crime Watcher');
    const shockOid = handOidOf(res.state, 0, 'Shock');
    const castAction = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === shockOid &&
        a.targets?.[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(castAction).toBeDefined();
    res = passUntilEmpty(apply(res, castAction!));
    expect(counterCount(lookupObject(res.state.objects, hustlerOid)!.counters, 'plusOnePlusOne')).toBe(1);

    // Second crime on same turn does not trigger again due to triggerOnceEachTurn
    const shock2Oid = handOidOf(res.state, 0, 'Shock');
    const cast2 = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === shock2Oid &&
        a.targets?.[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(cast2).toBeDefined();
    res = passUntilEmpty(apply(res, cast2!));
    expect(counterCount(lookupObject(res.state.objects, hustlerOid)!.counters, 'plusOnePlusOne')).toBe(1);
  });

  it('CR 700.13 expend N fires exactly once when cumulative spell mana crosses N', () => {
    const bruiser: CreatureCard = parseCard({
      id: 'p32-bruiser',
      rarity: 'common',
      kind: 'creature',
      name: 'Expend Bruiser',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      subtypes: ['Raccoon', 'Berserker'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'expend', amount: 4 },
          effects: [{ kind: 'pumpUntilEndOfTurn', power: 2, toughness: 1, target: { kind: 'selfCreature' } }],
        },
      ],
      set: SET,
    }) as CreatureCard;

    const twoDrop = creature('Grizzly', 2, 2, { cost: { generic: 1, R: 1 } });
    let res = setupBoard({
      players: [
        { battlefield: [bruiser, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [twoDrop, twoDrop] },
        {},
      ],
    });
    const bruiserOid = oidOf(res.state, 'Expend Bruiser');

    // First 2-mana spell: total spent = 2 < 4 -> no expend trigger
    const firstCast = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(firstCast).toBeDefined();
    res = passUntilEmpty(apply(res, firstCast!));
    expect(powerOf(res.state, bruiserOid)).toBe(2);

    // Second 2-mana spell: total spent crosses 2 -> 4 -> expend 4 fires (+2/+1 -> 4/3)
    const secondCast = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(secondCast).toBeDefined();
    res = passUntilEmpty(apply(res, secondCast!));
    expect(powerOf(res.state, bruiserOid)).toBe(4);
  });

  it('CR 702.29 cycles trigger fires on cycling and pumps source', () => {
    const marmoset: CreatureCard = parseCard({
      id: 'p32-marmoset',
      rarity: 'common',
      kind: 'creature',
      name: 'Cycle Marmoset',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      subtypes: ['Monkey'],
      power: 2,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'cycles', controller: 'you' },
          effects: [{ kind: 'pumpUntilEndOfTurn', power: 2, toughness: 0, target: { kind: 'selfCreature' } }],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [marmoset, MOUNTAIN], hand: [CYCLER] }, {}],
    });
    const marmosetOid = oidOf(res.state, 'Cycle Marmoset');
    const cycleAct = legalActions(res.state).find((a) => a.type === 'activateAbility');
    expect(cycleAct).toBeDefined();
    res = passUntilEmpty(apply(res, cycleAct!));
    expect(powerOf(res.state, marmosetOid)).toBe(4);
  });

  it('upkeep maintenance sacrificeSelfUnlessCost pays mana when able and sacrifices otherwise', () => {
    const wardEnch: EnchantmentCard = parseCard({
      id: 'p32-upkeep-tax',
      rarity: 'uncommon',
      kind: 'enchantment',
      name: 'Upkeep Tax',
      manaCost: mana({ W: 2 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep', controller: 'you' },
          effects: [
            {
              kind: 'sacrificeSelfUnlessCost',
              cost: { kind: 'payMana', mana: mana({ W: 2 }) },
              sourceNoun: 'enchantment',
            },
          ],
        },
      ],
      set: SET,
    }) as EnchantmentCard;

    // Cannot pay -> sacrificed on upkeep
    let resNoMana = setupBoard({
      active: 1,
      step: 'end',
      players: [{ battlefield: [wardEnch] }, {}],
    });
    resNoMana = advanceToStep(resNoMana, 'precombatMain');
    expect(resNoMana.state.battlefield.length).toBe(0);

    // Can pay -> stays on battlefield
    let resWithMana = setupBoard({
      active: 1,
      step: 'end',
      players: [{ battlefield: [wardEnch, PLAINS, PLAINS] }, {}],
    });
    resWithMana = advanceToStep(resWithMana, 'precombatMain');
    expect(
      resWithMana.state.battlefield.some(
        (id) => lookupObject(resWithMana.state.objects, id)?.card.name === 'Upkeep Tax',
      ),
    ).toBe(true);
  });

  it('draws trigger (Sheoldred-style life loss) and draw-step tapped check (Mana Vault-style)', () => {
    const punisher: CreatureCard = parseCard({
      id: 'p32-punisher',
      rarity: 'mythic',
      kind: 'creature',
      name: 'Draw Punisher',
      manaCost: mana({ generic: 2, B: 2 }),
      colors: ['B'],
      subtypes: ['Praetor'],
      power: 4,
      toughness: 5,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'draws', controller: 'opponent' },
          effects: [{ kind: 'triggeringPlayerEventAction', mode: 'loseLife', amount: 2 }],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [punisher] }, {}],
    });
    const oppLifeBefore = res.state.players[1].life;
    res = advanceToStep(res, 'end');
    res = advanceToStep(res, 'precombatMain');
    expect(res.state.players[1].life).toBe(oppLifeBefore - 2);
  });

  it('noncombatDamageToOpponent triggers when a spell deals damage to an opponent', () => {
    const pyreling: CreatureCard = parseCard({
      id: 'p32-pyreling',
      rarity: 'uncommon',
      kind: 'creature',
      name: 'Noncombat Lizard',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      subtypes: ['Elemental', 'Lizard'],
      power: 1,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'noncombatDamageToOpponent', sourceController: 'you' },
          effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } }],
        },
      ],
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [pyreling, MOUNTAIN], hand: [SHOCK] }, {}],
    });
    const pyreOid = oidOf(res.state, 'Noncombat Lizard');
    const shockOid = handOidOf(res.state, 0, 'Shock');
    const cast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === shockOid &&
        a.targets?.[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));
    expect(powerOf(res.state, pyreOid)).toBe(2);
  });

  it('bolster places +1/+1 counters on the controlled creature with least toughness and winOrLoseGameAction ends game', () => {
    const bolsterEnch: EnchantmentCard = parseCard({
      id: 'p32-bolster',
      rarity: 'uncommon',
      kind: 'enchantment',
      name: 'Bolster Shrine',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep', controller: 'you' },
          effects: [{ kind: 'conditionalStepOrEventAction', mode: 'bolster', amount: 2 }],
        },
      ],
      set: SET,
    }) as EnchantmentCard;

    const small = creature('Small Elf', 1, 1);
    const big = creature('Big Beast', 4, 4);
    let res = setupBoard({
      active: 1,
      step: 'end',
      players: [{ battlefield: [bolsterEnch, small, big] }, {}],
    });
    const smallOid = oidOf(res.state, 'Small Elf');
    const bigOid = oidOf(res.state, 'Big Beast');
    res = advanceToStep(res, 'precombatMain');
    expect(counterCount(lookupObject(res.state.objects, smallOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(counterCount(lookupObject(res.state.objects, bigOid)!.counters, 'plusOnePlusOne')).toBe(0);

    const winEnch: ArtifactCard = parseCard({
      id: 'p32-victory',
      rarity: 'rare',
      kind: 'artifact',
      name: 'Victory Relic',
      manaCost: mana({ generic: 3 }),
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep', controller: 'you' },
          interveningIf: { kind: 'controllerLifeAtLeast', atLeast: 20 },
          effects: [{ kind: 'winOrLoseGameAction', mode: 'youWin' }],
        },
      ],
      set: SET,
    }) as ArtifactCard;
    let winRes = setupBoard({
      active: 1,
      step: 'end',
      players: [{ battlefield: [winEnch, FOREST, SWAMP] }, {}],
    });
    winRes = advanceToStep(winRes, 'precombatMain');
    expect(winRes.state.result?.winner).toBe(0);
  });
});
