import { mana, parseCard, type Card } from '@mtg/dsl';
import {
  counterCount,
  legalActions,
  lookupObject,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P34', collectorNumber: 1 };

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
    seed: 'pareto34a-trigger-step',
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

function advanceThroughStep(cur: ReduceResult, targetStep: GameState['turn']['step']): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (current.state.turn.step === targetStep) {
      return passUntilEmpty(current);
    }
    const actions = legalActions(current.state);
    const decl = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    const pass = actions.find((a) => a.type === 'passPriority');
    const next = decl ?? pass;
    if (!next) break;
    current = apply(current, next);
  }
  return current;
}

describe('Pareto 34A kernel: trigger.step effect family', () => {
  it('stepConditionalAction: Ivory Crane Netsuke gains 4 life on upkeep when hand has 7+ cards', () => {
    const netsuke = parseCard({
      id: 'p34a-netsuke',
      kind: 'artifact',
      name: 'Ivory Crane Netsuke',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep', controller: 'you' },
          effects: [
            {
              kind: 'stepConditionalAction',
              predicate: { kind: 'handAtLeast', count: 7, who: 'you' },
              action: { kind: 'gainLife', amount: 4 },
              placement: 'interveningIf',
              sourceNoun: 'artifact',
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      active: 1,
      step: 'end',
      players: [
        {
          battlefield: [netsuke],
          hand: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
        },
        {},
      ],
    });
    const afterUpkeep = advanceThroughStep(start, 'upkeep');
    expect(afterUpkeep.state.players[0].life).toBe(24);
  });

  it('stepConditionalAction: Cosmos Elixir draws when life > starting and gains 2 life otherwise', () => {
    const elixir = parseCard({
      id: 'p34a-elixir',
      kind: 'artifact',
      name: 'Cosmos Elixir',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 4 }),
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'end', controller: 'you' },
          effects: [
            {
              kind: 'stepConditionalAction',
              predicate: { kind: 'lifeGreaterThanStarting' },
              action: { kind: 'draw', amount: 1 },
              fallbackAction: { kind: 'gainLife', amount: 2 },
              placement: 'inlineIf',
              sourceNoun: 'artifact',
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      active: 0,
      step: 'postcombatMain',
      players: [{ battlefield: [elixir] }, {}],
    });
    const afterEnd = advanceThroughStep(start, 'end');
    expect(afterEnd.state.players[0].life).toBe(22);
  });

  it('stepActivePlayerAction: Karma deals damage equal to Swamps active player controls on upkeep', () => {
    const karma = parseCard({
      id: 'p34a-karma',
      kind: 'enchantment',
      name: 'Karma',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep' },
          effects: [
            {
              kind: 'stepActivePlayerAction',
              mode: 'damageEqualToCount',
              countKind: 'swamps',
              recipient: 'activePlayer',
              sourceNoun: 'enchantment',
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      active: 0,
      step: 'end',
      players: [{ battlefield: [karma] }, { battlefield: [SWAMP, SWAMP, SWAMP] }],
    });
    const afterOppUpkeep = advanceThroughStep(start, 'upkeep');
    expect(afterOppUpkeep.state.players[1].life).toBe(17);
  });

  it('stepActivePlayerAction: Dreamborn Muse mills active player equal to hand size on upkeep', () => {
    const muse = parseCard({
      id: 'p34a-muse',
      kind: 'creature',
      name: 'Dreamborn Muse',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2, U: 2 }),
      colors: ['U'],
      subtypes: ['Spirit'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep' },
          effects: [{ kind: 'stepActivePlayerAction', mode: 'millEqualToHand' }],
        },
      ],
    });

    const start = setupBoard({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [muse] },
        { hand: [ISLAND, ISLAND, ISLAND], library: [FOREST, FOREST, FOREST, FOREST, FOREST] },
      ],
    });
    const afterOppUpkeep = advanceThroughStep(start, 'upkeep');
    expect(afterOppUpkeep.state.players[1].graveyard.length).toBe(3);
  });

  it('stepOptionalCostAction: Electrozoa taps itself on first main when controller has no energy', () => {
    const electrozoa = parseCard({
      id: 'p34a-electrozoa',
      kind: 'creature',
      name: 'Electrozoa',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      subtypes: ['Jellyfish'],
      power: 3,
      toughness: 1,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'firstMain', controller: 'you' },
          effects: [
            {
              kind: 'stepOptionalCostAction',
              costKind: 'payEnergy',
              amount: 1,
              ifDoKind: 'none',
              ifDontKind: 'tapSelf',
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      active: 1,
      step: 'end',
      players: [{ battlefield: [electrozoa] }, {}],
    });
    const afterMain = advanceThroughStep(start, 'precombatMain');
    const oid = oidOf(afterMain.state, 'Electrozoa');
    expect(lookupObject(afterMain.state.objects, oid)?.tapped).toBe(true);
  });

  it('stepBoardAndResourceAction: Virtue of Loyalty puts +1/+1 counters on controlled creatures and untaps them', () => {
    const virtue = parseCard({
      id: 'p34a-virtue',
      kind: 'enchantment',
      name: 'Virtue of Loyalty',
      rarity: 'mythic',
      set: SET,
      manaCost: mana({ generic: 3, W: 2 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'end', controller: 'you' },
          effects: [
            {
              kind: 'stepBoardAndResourceAction',
              mode: 'putCounterEachControlledCreatureAndUntap',
              counter: 'plusOnePlusOne',
            },
          ],
        },
      ],
    });
    const bear = creature('Grizzly Bears', 2, 2);

    const start = setupBoard({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [virtue, bear] }, {}],
    });
    const afterEnd = advanceThroughStep(start, 'end');
    const bearOid = oidOf(afterEnd.state, 'Grizzly Bears');
    const bearObj = lookupObject(afterEnd.state.objects, bearOid);
    expect(bearObj).toBeDefined();
    expect(counterCount(bearObj!.counters, 'plusOnePlusOne')).toBe(1);
    expect(bearObj!.tapped).toBe(false);
  });

  it('delayedStepTriggerAction: Final Fortune queues an extra turn and delayed end-step loss', () => {
    const finalFortune = parseCard({
      id: 'p34a-final-fortune',
      kind: 'instant',
      name: 'Final Fortune',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ R: 2 }),
      colors: ['R'],
      effects: [{ kind: 'delayedStepTriggerAction', mode: 'extraTurnThenLoseAtEndStep' }],
    });
    const start = setupBoard({
      active: 0,
      step: 'precombatMain',
      players: [{ hand: [finalFortune] }, {}],
    });
    const withMana: ReduceResult = {
      ...start,
      state: {
        ...start.state,
        players: [
          {
            ...start.state.players[0],
            pool: { ...start.state.players[0].pool, R: 2 },
          },
          start.state.players[1],
        ],
      },
    };
    const cardOid = handOidOf(withMana.state, 0, 'Final Fortune');
    const castAction = legalActions(withMana.state).find((a) => a.type === 'castSpell' && a.oid === cardOid);
    expect(castAction).toBeDefined();
    const afterCast = passUntilEmpty(apply(withMana, castAction!));
    expect(afterCast.state.extraTurnSequence?.queue[0]).toBe(0);
    expect(
      afterCast.state.delayedLoseGameRules?.some((r) => r.player === 0 && r.timing === 'yourNextEndStep'),
    ).toBe(true);
  });
});
