import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  validateAction,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, ISLAND, lands, SWAMP } from './cards';
import { apply, oidOf } from './helpers';

const RETURNED_PHALANX = parseCard({
  kind: 'creature',
  id: 'ths-returned-phalanx',
  name: 'Returned Phalanx',
  rarity: 'common',
  set: { code: 'THS', collectorNumber: 100 },
  manaCost: { generic: 1, B: 1 },
  colors: ['B'],
  subtypes: ['Zombie', 'Soldier'],
  keywordAbilities: [{ kind: 'defender' }],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, U: 1 }, tapSelf: false },
      effects: [{ kind: 'canAttackThisTurnAsThoughNoDefender', target: { kind: 'selfCreature' } }],
    },
  ],
});

const SHIPWRECK_SINGER = parseCard({
  kind: 'creature',
  id: 'ths-shipwreck-singer',
  name: 'Shipwreck Singer',
  rarity: 'uncommon',
  set: { code: 'THS', collectorNumber: 71 },
  manaCost: { U: 1, B: 1 },
  colors: ['U', 'B'],
  subtypes: ['Siren'],
  keywords: ['flying'],
  power: 1,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, U: 1 }, tapSelf: false },
      effects: [{ kind: 'attacksThisTurnIfAble', target: { kind: 'targetCreatureOpponentControls' } }],
    },
    {
      kind: 'activated',
      cost: { mana: { generic: 1, B: 1 }, tapSelf: true },
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: -1,
          toughness: -1,
          target: { kind: 'noTarget' },
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'], combat: 'attacking' },
        },
      ],
    },
  ],
});

const GUARD = creature('Wall Guard', 2, 2, { cost: { generic: 1 } });
const RAIDER = creature('Lone Raider', 2, 2, { cost: { generic: 1 } });
const BYSTANDER = creature('Idle Bystander', 2, 2, { cost: { generic: 1 } });

function settleStack(current: ReduceResult): ReduceResult {
  let walked = current;
  for (let guard = 0; guard < 8; guard += 1) {
    if (walked.state.stack.length === 0) return walked;
    const decision = pendingDecision(walked.state);
    if (decision?.kind !== 'priority') throw new Error('stack stalled');
    walked = apply(walked, { type: 'passPriority', player: decision.player });
  }
  throw new Error('stack did not resolve');
}

function advanceTo(current: ReduceResult, wanted: GameState['turn']['step']): ReduceResult {
  let walked = current;
  for (let guard = 0; guard < 80; guard += 1) {
    if (walked.state.turn.step === wanted) return walked;
    const decision = pendingDecision(walked.state);
    if (decision === null) throw new Error(`ended before ${wanted}`);
    const option =
      decision.kind === 'priority'
        ? { type: 'passPriority' as const, player: decision.player }
        : decision.options[0];
    if (option === undefined) throw new Error(`no ${decision.kind} option before ${wanted}`);
    walked = apply(walked, option);
  }
  throw new Error(`never reached ${wanted}`);
}

function mayAttackWith(state: GameState, oid: ObjectId): boolean {
  return legalActions(state).some(
    (action) => action.type === 'declareAttackers' && action.attackers.some((attack) => attack.oid === oid),
  );
}

function activate(
  current: ReduceResult,
  player: 0 | 1,
  oid: ObjectId,
  abilityIndex: number,
  targets: ReturnType<typeof legalTargets>,
): ReduceResult {
  return apply(current, { type: 'activateAbility', player, oid, abilityIndex, targets, sacrifices: [] });
}

function legalTargets(oid: ObjectId | null) {
  return oid === null ? [null] : [{ kind: 'permanent' as const, oid }];
}

describe('Returned Phalanx: attack this turn as though it didn\u2019t have defender', () => {
  it('cannot attack with defender until the ability resolves, and only for that turn', () => {
    const opened = scenario({
      turn: 2,
      battlefield: [
        { card: RETURNED_PHALANX, controller: 0 },
        ...lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const phalanx = oidOf(opened.state, 'Returned Phalanx');
    expect(mayAttackWith(advanceTo(opened, 'declareAttackers').state, phalanx)).toBe(false);

    const resolved = settleStack(activate(opened, 0, phalanx, 0, legalTargets(null)));
    expect(mayAttackWith(advanceTo(resolved, 'declareAttackers').state, phalanx)).toBe(true);

    const next = advanceTo(advanceTo(resolved, 'declareAttackers'), 'precombatMain');
    expect(next.state.turnCombatRules).toEqual([]);
  });

  it('gives the permission only to the creature whose ability resolved', () => {
    const opened = scenario({
      turn: 2,
      battlefield: [
        { card: RETURNED_PHALANX, controller: 0 },
        { card: { ...RETURNED_PHALANX, id: 'ths-returned-phalanx-2' }, controller: 0 },
        ...lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const [first, second] = opened.state.battlefield.filter(
      (oid) => lookupObject(opened.state.objects, oid)?.card.name === 'Returned Phalanx',
    );
    const resolved = settleStack(activate(opened, 0, first!, 0, legalTargets(null)));
    const combat = advanceTo(resolved, 'declareAttackers').state;
    expect(mayAttackWith(combat, first!)).toBe(true);
    expect(mayAttackWith(combat, second!)).toBe(false);
  });
});

describe('Shipwreck Singer', () => {
  it('forces an opponent creature to attack that turn, and only that creature', () => {
    const opened = scenario({
      turn: 2,
      active: 1,
      battlefield: [
        { card: SHIPWRECK_SINGER, controller: 0 },
        { card: GUARD, controller: 1 },
        { card: BYSTANDER, controller: 1 },
        ...lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const singer = oidOf(opened.state, 'Shipwreck Singer');
    const guard = oidOf(opened.state, 'Wall Guard');
    const afterPass = apply(opened, { type: 'passPriority', player: 1 });
    const resolved = settleStack(activate(afterPass, 0, singer, 0, legalTargets(guard)));
    const combat = advanceTo(resolved, 'declareAttackers');
    expect(validateAction(combat.state, { type: 'declareAttackers', player: 1, attackers: [] })).toBe(
      `${guard} attacks this turn if able and must attack`,
    );
    expect(mayAttackWith(combat.state, guard)).toBe(true);
  });

  it('shrinks only the attacking creatures by 1/1 until end of turn', () => {
    const opened = scenario({
      turn: 2,
      battlefield: [
        { card: SHIPWRECK_SINGER, controller: 0 },
        { card: RAIDER, controller: 0 },
        { card: BYSTANDER, controller: 0 },
        ...lands(SWAMP, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const singer = oidOf(opened.state, 'Shipwreck Singer');
    const raider = oidOf(opened.state, 'Lone Raider');
    const bystander = oidOf(opened.state, 'Idle Bystander');
    let combat = advanceTo(opened, 'declareAttackers');
    const declare = legalActions(combat.state).find(
      (action) =>
        action.type === 'declareAttackers' &&
        action.attackers.length === 1 &&
        action.attackers[0]?.oid === raider,
    );
    expect(declare).toBeDefined();
    combat = apply(combat, declare!);
    const resolved = settleStack(activate(combat, 0, singer, 1, [null]));
    expect(powerOf(resolved.state, raider)).toBe(1);
    expect(toughnessOf(resolved.state, raider)).toBe(1);
    expect(powerOf(resolved.state, bystander)).toBe(2);
    expect(toughnessOf(resolved.state, singer)).toBe(2);
  });
});
