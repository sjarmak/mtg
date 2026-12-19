/**
 * The bot has to stop untapping forever.
 *
 * `{T}: Untap another target permanent.` costs nothing but the source's own tap,
 * and `activationValue` credits the untap at `tapValue + boardCreatureValue`
 * while charging the tap at `tapPaymentValueShare` of that scale. Two untappers
 * can therefore untap each other in the same main phase until the driver hits
 * its decision budget: the board alternates between the same two positions and
 * every activation reads as a gain. The per-step guard in
 * `policies/tap-untap.ts` bounds it, the way the free-equip guard bounds
 * `Equip {0}`.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { Action, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import {
  agentView,
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  settleAgentAction,
  validateAction,
} from '@mtg/kernel';
import { greedyBot } from '@mtg/sim';
import { createTapUntapGuard, isTapUntapOption } from '../src/policies/tap-untap';
import { FOREST } from './cards';

const UNTAPPER: Card = parseCard({
  kind: 'creature',
  id: 'tst-tidecaller-adept',
  name: 'Tidecaller Adept',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 820 },
  manaCost: { generic: 1, U: 1, G: 1 },
  colors: ['U', 'G'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 0 }, tapSelf: true },
      effects: [{ kind: 'untapPermanent', target: { kind: 'targetPermanent', excludeSource: true } }],
    },
  ],
});

function board(seed: string, untappers = 2): GameState {
  return scenario({
    seed,
    battlefield: [
      ...Array.from({ length: 4 }, () => ({ card: FOREST, controller: 0 as PlayerId })),
      ...Array.from({ length: untappers }, () => ({ card: UNTAPPER, controller: 0 as PlayerId })),
    ],
    hands: [[], []],
  }).state;
}

function named(state: GameState, name: string): ObjectId[] {
  return state.battlefield.filter((oid) => lookupObject(state.objects, oid)?.card.name === name);
}

function finishPrecombatMain(
  initial: GameState,
  seat0: ReturnType<typeof greedyBot>,
  seat1: ReturnType<typeof greedyBot> = greedyBot('g1'),
): { readonly state: GameState; readonly activations: number; readonly steps: number } {
  let state = initial;
  let activations = 0;
  let steps = 0;
  const bots = [seat0, seat1] as const;
  while (state.turn.step === 'precombatMain' && steps < 60) {
    const decision = pendingDecision(state, 512);
    if (decision === null) break;
    const at = state;
    const view = agentView(at, decision.player, decision, `bot-tap-untap:${String(steps)}`, (action) =>
      settleAgentAction(at, action),
    );
    const action = bots[decision.player].decide(view);
    expect(validateAction(state, action)).toBeNull();
    if (action.type === 'activateAbility') activations += 1;
    state = reduce(state, action).state;
    steps += 1;
  }
  return { state, activations, steps };
}

describe('bounded tap-to-untap bot behavior', () => {
  it('greedyBot does not loop two tap-untap creatures in one main phase', () => {
    const result = finishPrecombatMain(board('sim/tap-untap/greedy'), greedyBot('g0'));
    expect(result.state.turn.step).not.toBe('precombatMain');
    expect(result.activations).toBeLessThanOrEqual(4);
  });

  it('the guard refuses the same source untapping the same permanent twice in a step', () => {
    const start = board('sim/tap-untap/guard', 1);
    const [untapper] = named(start, 'Tidecaller Adept');
    expect(untapper).toBeDefined();
    const target = start.battlefield.find((oid) => oid !== untapper)!;
    const activate: Action = {
      type: 'activateAbility',
      player: 0,
      oid: untapper!,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: target }],
      sacrifices: [],
    };
    expect(isTapUntapOption(start, activate)).toBe(true);
    const guard = createTapUntapGuard();
    expect(guard.allows(start, activate)).toBe(true);
    guard.record(start, activate);
    expect(guard.allows(start, activate)).toBe(false);
  });
});
