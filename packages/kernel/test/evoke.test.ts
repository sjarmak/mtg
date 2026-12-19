import { describe, expect, it } from 'vitest';
import type { Card, KeywordAbility } from '@mtg/dsl';
import { cardManaValue, mana } from '@mtg/dsl';
import {
  beginTrace,
  eventsOfType,
  legalActions,
  lookupObject,
  moveObject,
  pendingDecision,
  playerOf,
  reduce,
  scenario,
  settle,
  validateAction,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { creature, ISLAND } from './cards';
import { handOidOf } from './helpers';

const GAIN_TWO = {
  kind: 'triggered' as const,
  condition: 'selfEnters' as const,
  effects: [{ kind: 'gainLife' as const, amount: 2, target: { kind: 'noTarget' as const } }],
};

const evoke = (cost: Parameters<typeof mana>[0]): KeywordAbility => ({ kind: 'evoke', cost: mana(cost) });

const EVOKER = creature('Test Evoker', 3, 3, {
  cost: { generic: 3, U: 2 },
  keywordAbilities: [evoke({ generic: 1, U: 1 })],
  abilities: [GAIN_TWO],
});
const PLAIN = creature('Test Plain Body', 3, 3, { cost: { generic: 1, U: 1 }, abilities: [GAIN_TWO] });
const REVIVER = creature('Test Reviving Evoker', 2, 2, {
  cost: { generic: 2, U: 2 },
  keywordAbilities: [evoke({ U: 1 }), { kind: 'undying' }],
});

function lands(count: number) {
  return Array.from({ length: count }, () => ({ card: ISLAND, controller: 0 as const }));
}

function open(card: Card, islands: number) {
  const start = scenario({ battlefield: lands(islands), hands: [[card], []] }).state;
  return { start, oid: handOidOf(start, 0, card.name) };
}

function casts(state: GameState, oid: ObjectId): readonly Extract<Action, { type: 'castSpell' }>[] {
  return legalActions(state).filter(
    (action): action is Extract<Action, { type: 'castSpell' }> =>
      action.type === 'castSpell' && action.oid === oid,
  );
}

function resolveStack(state: GameState): GameState {
  let current = state;
  for (let guard = 0; current.stack.length > 0 && guard < 20; guard += 1) {
    const decision = pendingDecision(current);
    if (decision?.kind !== 'priority') throw new Error(`unexpected decision ${String(decision?.kind)}`);
    current = reduce(current, { type: 'passPriority', player: decision.player }).state;
  }
  return current;
}

const evokeCast = (state: GameState, oid: ObjectId) =>
  casts(state, oid).find((action) => action.castingCost === 'evoke')!;

describe('evoke (CR 702.74a): an alternative cost', () => {
  it('is offered beside the mana cost only when its cost is payable', () => {
    const cheap = open(EVOKER, 2);
    expect(casts(cheap.start, cheap.oid).map((action) => action.castingCost)).toEqual(['evoke']);
    const rich = open(EVOKER, 5);
    expect(casts(rich.start, rich.oid).map((action) => action.castingCost)).toEqual([undefined, 'evoke']);
    const poor = open(EVOKER, 1);
    expect(casts(poor.start, poor.oid)).toEqual([]);
  });

  it('is refused for a card with no evoke cost', () => {
    const { start, oid } = open(PLAIN, 2);
    const action = {
      type: 'castSpell' as const,
      player: 0 as const,
      oid,
      targets: [],
      castingCost: 'evoke' as const,
    };
    expect(validateAction(start, action)).not.toBeNull();
    expect(casts(start, oid).map((cast) => cast.castingCost)).not.toContain('evoke');
  });

  it('pays only the evoke cost, and the spell keeps its printed mana value', () => {
    const { start, oid } = open(EVOKER, 5);
    const cast = reduce(start, evokeCast(start, oid));
    const paid = eventsOfType(cast.events, 'manaPaid');
    expect(paid.map((event) => [event.cost.generic, event.cost.U])).toEqual([[1, 1]]);
    expect(cast.state.battlefield.filter((id) => lookupObject(cast.state.objects, id)?.tapped)).toHaveLength(
      2,
    );
    expect(cardManaValue(lookupObject(cast.state.objects, oid)!.card)).toBe(5);
  });
});

describe('evoke: the sacrifice trigger (CR 702.74a)', () => {
  it('enters, puts its own trigger beside the enters trigger, then both resolve', () => {
    const { start, oid } = open(EVOKER, 2);
    const cast = reduce(start, evokeCast(start, oid));
    const entered = resolveStackUntilTriggers(cast.state);
    expect(lookupObject(entered.objects, oid)?.zone).toBe('battlefield');
    expect(entered.stack).toHaveLength(2);
    const after = resolveStack(entered);
    expect(lookupObject(after.objects, oid)?.zone).toBe('graveyard');
    expect(playerOf(after, 0).life - playerOf(start, 0).life).toBe(2);
  });

  it('does not sacrifice a creature cast for its mana cost', () => {
    const { start, oid } = open(EVOKER, 5);
    const hard = casts(start, oid).find((action) => action.castingCost === undefined)!;
    const after = resolveStack(reduce(start, hard).state);
    expect(lookupObject(after.objects, oid)?.zone).toBe('battlefield');
    expect(lookupObject(after.objects, oid)?.evoked).toBeUndefined();
  });

  it('is tied to the object that was evoked: after it leaves and returns the trigger does nothing', () => {
    const { start, oid } = open(EVOKER, 2);
    const entered = resolveStackUntilTriggers(reduce(start, evokeCast(start, oid)).state);
    const bounced = settle(moveObject(beginTrace(entered), oid, 'hand')).state;
    expect(lookupObject(bounced.objects, oid)).toMatchObject({ zone: 'hand' });
    expect(lookupObject(bounced.objects, oid)?.evoked).toBeUndefined();
    const after = resolveStack(bounced);
    expect(lookupObject(after.objects, oid)?.zone).toBe('hand');
    expect(playerOf(after, 0).life - playerOf(start, 0).life).toBe(2);
  });

  it('does nothing to the same card after it was flickered back in under a new identity', () => {
    const { start, oid } = open(EVOKER, 2);
    const entered = resolveStackUntilTriggers(reduce(start, evokeCast(start, oid)).state);
    const out = settle(moveObject(beginTrace(entered), oid, 'hand'));
    const back = settle(moveObject(out, oid, 'battlefield')).state;
    expect(lookupObject(back.objects, oid)).toMatchObject({ zone: 'battlefield' });
    const after = resolveStack(back);
    expect(lookupObject(after.objects, oid)?.zone).toBe('battlefield');
  });

  it('lets a returning creature stay: undying brings it back un-evoked', () => {
    const { start, oid } = open(REVIVER, 1);
    const cast = reduce(start, evokeCast(start, oid));
    const after = resolveStack(cast.state);
    const returned = lookupObject(after.objects, oid)!;
    expect(returned.zone).toBe('battlefield');
    expect(returned.evoked).toBeUndefined();
  });
});

function resolveStackUntilTriggers(state: GameState): GameState {
  let current = state;
  for (let guard = 0; guard < 20; guard += 1) {
    const top = current.stack.at(-1);
    if (top !== undefined && lookupObject(current.objects, top.oid) === undefined) return current;
    const entered = current.battlefield.some((id) => lookupObject(current.objects, id)?.evoked === true);
    if (entered) return current;
    const decision = pendingDecision(current);
    if (decision?.kind !== 'priority') throw new Error(`unexpected decision ${String(decision?.kind)}`);
    current = reduce(current, { type: 'passPriority', player: decision.player }).state;
  }
  throw new Error('the evoked creature never entered');
}
