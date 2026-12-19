import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { mana } from '@mtg/dsl';
import {
  eventsOfType,
  legalActions,
  lookupObject,
  pendingDecision,
  playerOf,
  reduce,
  scenario,
  validateAction,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { creature } from './cards';
import { handOidOf } from './helpers';

const GAIN_TWO = {
  kind: 'triggered' as const,
  condition: 'selfEnters' as const,
  effects: [{ kind: 'gainLife' as const, amount: 2, target: { kind: 'noTarget' as const } }],
};

const pitcher = (name: string, flash: boolean) =>
  creature(name, 3, 2, {
    cost: { generic: 3, W: 2 },
    keywordAbilities: [
      ...(flash ? [{ kind: 'flash' as const }] : []),
      { kind: 'evoke', cost: mana({}), exileColor: 'W' },
    ],
    abilities: [GAIN_TWO],
  });

const FLASHY = pitcher('Test Pitch Flash', true);
const SLOW = pitcher('Test Pitch Slow', false);
const WHITE_A = creature('Test White Fodder A', 1, 1, { cost: { W: 1 } });
const WHITE_B = creature('Test White Fodder B', 1, 1, { cost: { generic: 1, W: 1 } });
const BLUE = creature('Test Blue Fodder', 1, 1, { cost: { U: 1 } });

type Cast = Extract<Action, { type: 'castSpell' }>;

function open(hand: readonly Card[], extra: { step?: 'beginCombat' } = {}) {
  return scenario({ hands: [hand, []], ...extra }).state;
}

function evokeCasts(state: GameState, oid: ObjectId): readonly Cast[] {
  return legalActions(state).filter(
    (action): action is Cast =>
      action.type === 'castSpell' && action.oid === oid && action.castingCost === 'evoke',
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

describe('evoke by exiling a card from hand (CR 702.74a)', () => {
  it('offers one cast per card of the named color, and only that color', () => {
    const state = open([FLASHY, WHITE_A, WHITE_B, BLUE]);
    const oid = handOidOf(state, 0, FLASHY.name);
    const casts = evokeCasts(state, oid);
    const white = [WHITE_A, WHITE_B].map((card) => handOidOf(state, 0, card.name));
    expect(casts.map((cast) => cast.exiles)).toEqual(white.map((id) => [id]));
  });

  it('offers nothing when no other card of that color is in hand', () => {
    const state = open([FLASHY, BLUE]);
    expect(evokeCasts(state, handOidOf(state, 0, FLASHY.name))).toEqual([]);
    const alone = open([FLASHY]);
    expect(evokeCasts(alone, handOidOf(alone, 0, FLASHY.name))).toEqual([]);
  });

  it('exiles the chosen card face up, pays no mana, and sacrifices the creature on entry', () => {
    const state = open([FLASHY, WHITE_A, WHITE_B]);
    const oid = handOidOf(state, 0, FLASHY.name);
    const chosen = handOidOf(state, 0, WHITE_B.name);
    const cast = evokeCasts(state, oid).find((action) => action.exiles?.[0] === chosen)!;
    const stepped = reduce(state, cast);
    expect(lookupObject(stepped.state.objects, chosen)?.zone).toBe('exile');
    expect(lookupObject(stepped.state.objects, handOidOf(state, 0, WHITE_A.name))?.zone).toBe('hand');
    expect(eventsOfType(stepped.events, 'manaPaid').every((event) => event.cost.generic === 0)).toBe(true);
    const after = resolveStack(stepped.state);
    expect(lookupObject(after.objects, oid)?.zone).toBe('graveyard');
    expect(playerOf(after, 0).life - playerOf(state, 0).life).toBe(2);
  });

  it('refuses a missing, wrong-colored, doubled or stray exile choice', () => {
    const state = open([FLASHY, WHITE_A, WHITE_B, BLUE]);
    const oid = handOidOf(state, 0, FLASHY.name);
    const a = handOidOf(state, 0, WHITE_A.name);
    const b = handOidOf(state, 0, WHITE_B.name);
    const base: Cast = { type: 'castSpell', player: 0, oid, targets: [], castingCost: 'evoke' };
    expect(validateAction(state, { ...base, exiles: [a] })).toBeNull();
    for (const exiles of [undefined, [], [handOidOf(state, 0, BLUE.name)], [oid], [a, b], [a, a]]) {
      const action = exiles === undefined ? base : { ...base, exiles };
      expect(validateAction(state, action), JSON.stringify(exiles)).not.toBeNull();
    }
    const { castingCost: _omitted, ...plain } = base;
    expect(validateAction(state, { ...plain, exiles: [a] })).not.toBeNull();
  });

  it('keeps the sorcery-speed timing of a card without flash, and the instant timing of flash', () => {
    const slowInCombat = open([SLOW, WHITE_A], { step: 'beginCombat' });
    expect(evokeCasts(slowInCombat, handOidOf(slowInCombat, 0, SLOW.name))).toEqual([]);
    const flashInCombat = open([FLASHY, WHITE_A], { step: 'beginCombat' });
    expect(evokeCasts(flashInCombat, handOidOf(flashInCombat, 0, FLASHY.name))).toHaveLength(1);
  });

  it('records the choice in the action, so the same list replays the same game', () => {
    const state = open([FLASHY, WHITE_A, WHITE_B]);
    const oid = handOidOf(state, 0, FLASHY.name);
    const cast = evokeCasts(state, oid)[1]!;
    const recorded = JSON.parse(JSON.stringify(cast)) as Cast;
    expect(recorded.exiles).toEqual(cast.exiles);
    expect(validateAction(state, recorded)).toBeNull();
    expect(JSON.stringify(resolveStack(reduce(state, recorded).state))).toBe(
      JSON.stringify(resolveStack(reduce(state, cast).state)),
    );
  });
});
