/**
 * The greedy bot answers a paid optional trigger only with an answer the kernel
 * offered. Declining is always legal; accepting a CR 603.3b trigger whose
 * payment its controller cannot make is not, and the kernel then enumerates the
 * decline alone. The policy used to accept on value regardless, so a valuable
 * trigger it could not pay for ended the game as an illegal action: 3 of 100
 * games per arm in #326's reduced-RTR comparison, every one this card.
 */
import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  creaturesControlledBy,
  moveObject,
  observeState,
  pendingDecision,
  reduce,
  scenario,
  settle,
  validateAction,
  type GameState,
} from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, decideGreedy } from '@mtg/sim';
import { describe, expect, it } from 'vitest';
import { creature, SWAMP } from './cards';

const VERMIN = parseCard({
  kind: 'creature',
  id: 'rtr-066-drainpipe-vermin-policy',
  name: 'Drainpipe Vermin',
  rarity: 'common',
  set: { code: 'RTR', collectorNumber: 66 },
  manaCost: { B: 1 },
  colors: ['B'],
  subtypes: ['Rat'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfDies',
      printedSourceReference: 'thisCreature',
      optional: true,
      optionalControllerPayment: { cost: { B: 1 } },
      effects: [{ kind: 'discardCards', count: 1, target: { kind: 'targetPlayer' } }],
    },
  ],
});
const HELD = creature('Vermin Policy Held Card', 3, 3);

function decide(state: GameState) {
  const decision = pendingDecision(state);
  if (decision === null) throw new Error('Vermin policy had no decision');
  return decideGreedy(
    {
      state: observeState(state, decision.player, 'test/optional-trigger-payment-policy.test.ts:decide'),
      player: decision.player,
      decision,
    },
    DEFAULT_GREEDY_CONFIG,
  );
}

/** Kill the Vermin and let the greedy bot aim and pass until the payment is asked. */
function untilAsked(withMana: boolean): GameState {
  const opened = scenario({
    battlefield: [
      { card: VERMIN, controller: 0 },
      ...(withMana ? [{ card: SWAMP, controller: 0 as const }] : []),
    ],
    hands: [[], [HELD]],
  }).state;
  const vermin = creaturesControlledBy(opened, 0).find((object) => object.card.name === VERMIN.name)?.oid;
  if (vermin === undefined) throw new Error('Vermin is not on the battlefield');
  let state = settle(moveObject(beginTrace(opened), vermin, 'graveyard')).state;
  for (let guard = 0; guard < 8; guard += 1) {
    const decision = pendingDecision(state);
    if (decision?.kind === 'optionalTrigger') return state;
    if (decision === null) throw new Error('Vermin game stopped before the payment');
    state = reduce(state, decide(state)).state;
  }
  throw new Error('Vermin never asked for payment');
}

describe('greedy answer to a paid optional trigger', () => {
  it('declines when the payment cannot be made, the only answer the kernel offers', () => {
    const state = untilAsked(false);
    const action = decide(state);
    expect(action).toMatchObject({ type: 'answerOptionalTrigger', accept: false });
    expect(validateAction(state, action)).toBeNull();
  });

  it('still pays and accepts when it can', () => {
    const state = untilAsked(true);
    const action = decide(state);
    expect(action).toMatchObject({ type: 'answerOptionalTrigger', accept: true });
    expect(validateAction(state, action)).toBeNull();
  });
});
