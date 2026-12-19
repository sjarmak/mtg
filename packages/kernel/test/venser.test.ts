import { describe, expect, it } from 'vitest';
import {
  canBlock,
  legalActions,
  pendingDecision,
  lookupObject,
  reduce,
  scenario,
  withObjects,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, planeswalker } from './cards';
import { apply, oidOf } from './helpers';

const VENSER = planeswalker(
  'Venser Probe',
  3,
  [
    {
      kind: 'activated',
      cost: { mana: {} },
      loyaltyCost: 2,
      effects: [
        {
          kind: 'exileTarget',
          target: { kind: 'targetPermanentYouOwn' },
          returnAtNextEndStep: { under: 'controller' },
        },
      ],
    },
    {
      kind: 'activated',
      cost: { mana: {} },
      loyaltyCost: -1,
      effects: [{ kind: 'cantBeBlockedThisTurn', target: { kind: 'noTarget' }, allCreatures: true }],
    },
  ],
  { generic: 5 },
);

function activate(current: ReduceResult, index: number, target?: string): ReduceResult {
  const source = oidOf(current.state, VENSER.name);
  const action = legalActions(current.state).find(
    (option) =>
      option.type === 'activateAbility' &&
      option.oid === source &&
      option.abilityIndex === index &&
      (target === undefined ||
        option.targets.some((chosen) => chosen?.kind === 'permanent' && chosen.oid === target)),
  );
  if (action === undefined) throw new Error(`ability ${String(index)} was not offered`);
  return reduce(current.state, action);
}

function resolveTop(current: ReduceResult): ReduceResult {
  return apply(apply(current, { type: 'passPriority', player: 0 }), { type: 'passPriority', player: 1 });
}

function advanceTo(
  current: ReduceResult,
  wanted: GameState['turn']['step'],
  afterTurn = current.state.turn.number - 1,
): ReduceResult {
  let walked = current;
  for (let guard = 0; guard < 120; guard += 1) {
    if (walked.state.turn.step === wanted && walked.state.turn.number > afterTurn) return walked;
    const decision = pendingDecision(walked.state);
    if (decision === null) throw new Error(`the game ended before ${wanted}`);
    const option =
      decision.kind === 'priority'
        ? { type: 'passPriority' as const, player: decision.player }
        : (decision.options.find(
            (candidate) => candidate.type === 'declareAttackers' && candidate.attackers.length === 0,
          ) ?? decision.options[0]);
    if (option === undefined) throw new Error(`no ${decision.kind} option before ${wanted}`);
    walked = apply(walked, option);
  }
  throw new Error(`never reached ${wanted}`);
}

const passToEndStep = (current: ReduceResult) => advanceTo(current, 'end');

const zoneOf = (state: GameState, oid: string) => lookupObject(state.objects, oid)?.zone;

describe('Venser, the Sojourner', () => {
  it('-1 makes every creature unblockable this turn, for both players, and stops at end of turn', () => {
    const start = scenario({
      battlefield: [
        { card: VENSER, controller: 0 },
        { card: creature('Mine Raider', 2, 2), controller: 0 },
        { card: creature('Foe Raider', 2, 2), controller: 1 },
        { card: creature('Mine Guard', 1, 1), controller: 0 },
        { card: creature('Foe Guard', 1, 1), controller: 1 },
      ],
    });
    const guards = ['Mine Guard', 'Foe Guard'].map((name) => oidOf(start.state, name));
    const raiders = ['Mine Raider', 'Foe Raider'].map((name) => oidOf(start.state, name));
    for (const raider of raiders)
      for (const guard of guards)
        if (raider !== guard) expect(canBlock(start.state, guard, raider)).toBe(true);
    const done = resolveTop(activate(start, 1));
    expect(canBlock(done.state, guards[1]!, raiders[0]!)).toBe(false);
    expect(canBlock(done.state, guards[0]!, raiders[1]!)).toBe(false);
    expect(canBlock(done.state, guards[0]!, raiders[0]!)).toBe(false);
    const nextTurn = advanceTo(done, 'precombatMain', done.state.turn.number);
    expect(nextTurn.state.turnCombatRules).toEqual([]);
    expect(canBlock(nextTurn.state, guards[1]!, raiders[0]!)).toBe(true);
  });

  it('+2 exiles a permanent you own and returns it at the next end step, not before', () => {
    const start = scenario({
      battlefield: [
        { card: VENSER, controller: 0 },
        { card: creature('Mine Bear', 2, 2), controller: 0, damage: 1 },
        { card: creature('Foe Bear', 2, 2), controller: 1 },
      ],
    });
    const bear = oidOf(start.state, 'Mine Bear');
    const foe = oidOf(start.state, 'Foe Bear');
    const source = oidOf(start.state, VENSER.name);
    const offered = legalActions(start.state).filter(
      (option) => option.type === 'activateAbility' && option.oid === source && option.abilityIndex === 0,
    );
    const targeted = offered.flatMap((option) =>
      option.type === 'activateAbility'
        ? option.targets.flatMap((chosen) => (chosen?.kind === 'permanent' ? [chosen.oid] : []))
        : [],
    );
    expect(targeted).toContain(bear);
    expect(targeted).toContain(source);
    expect(targeted).not.toContain(foe);

    const exiled = resolveTop(activate(start, 0, bear));
    expect(zoneOf(exiled.state, bear)).toBe('exile');
    const atEnd = passToEndStep(exiled);
    expect(atEnd.state.turn.step).toBe('end');
    const returned = resolveTop(atEnd);
    const object = lookupObject(returned.state.objects, bear);
    expect(object?.zone).toBe('battlefield');
    expect(object?.tapped).toBe(false);
    expect(object?.damage).toBe(0);
  });

  it('+2 returns a permanent you own but an opponent controls under your control', () => {
    const start = scenario({
      battlefield: [
        { card: VENSER, controller: 0 },
        { card: creature('Stolen Bear', 2, 2), controller: 0 },
      ],
    });
    const bear = oidOf(start.state, 'Stolen Bear');
    const stolen: ReduceResult = {
      ...start,
      state: {
        ...start.state,
        objects: withObjects(start.state.objects, {
          [bear]: { ...lookupObject(start.state.objects, bear)!, controller: 1 },
        }),
      },
    };
    const exiled = resolveTop(activate(stolen, 0, bear));
    expect(zoneOf(exiled.state, bear)).toBe('exile');
    const returned = resolveTop(passToEndStep(exiled));
    const object = lookupObject(returned.state.objects, bear);
    expect(object?.zone).toBe('battlefield');
    expect(object?.controller).toBe(0);
  });
});
