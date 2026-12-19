/**
 * The bot has to stop animating itself forever.
 *
 * Haunted Plate Mail's `{0}: Until end of turn, this permanent becomes a 4/4
 * Spirit artifact creature that's no longer an Equipment. Activate only if you
 * control no creatures.` costs nothing and `animateSourceUntilEndOfTurn` scores
 * positive every time `activationValue` reads it, while the copy it puts on the
 * stack has not resolved yet: an unbounded bot stacked activations until the
 * driver hit its decision budget. The guard in `policies/activate.ts` declines
 * a self-animation once the source is a creature or one of its own copies is
 * already on the stack.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { GameState, ObjectId, PlayerId } from '@mtg/kernel';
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
import { FOREST } from './cards';

const PLATE_MAIL: Card = parseCard({
  kind: 'artifact',
  id: 'tst-plate-mail',
  name: 'Haunted Plate Mail',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 830 },
  manaCost: { generic: 4 },
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: false, sacrificeSelf: false },
      activateOnlyIfControlNoCreatures: true,
      effects: [
        {
          kind: 'animateSourceUntilEndOfTurn',
          power: 4,
          toughness: 4,
          colors: [],
          subtypes: ['Spirit'],
          keywords: [],
          losesEquipment: true,
          printedDurationFirst: true,
          target: { kind: 'selfPermanent' },
        },
      ],
    },
    {
      kind: 'activated',
      cost: { mana: { generic: 4 } },
      attach: { modifications: [{ kind: 'statBonus', power: 4, toughness: 4 }] },
      effects: [],
    },
  ],
} as never);

function board(seed: string): GameState {
  return scenario({
    seed,
    battlefield: [
      ...Array.from({ length: 4 }, () => ({ card: FOREST, controller: 0 as PlayerId })),
      { card: PLATE_MAIL, controller: 0 as PlayerId },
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
    const view = agentView(at, decision.player, decision, `bot-animate:${String(steps)}`, (action) =>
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

describe('bounded self-animation bot behavior', () => {
  it('greedyBot animates Haunted Plate Mail once and does not stack copies of the {0} ability', () => {
    const start = board('sim/animate-guard/greedy');
    expect(named(start, 'Haunted Plate Mail')).toHaveLength(1);
    const result = finishPrecombatMain(start, greedyBot('g0'));
    expect(result.state.turn.step).not.toBe('precombatMain');
    expect(result.activations).toBeLessThanOrEqual(1);
  });
});
