import { describe, expect, it } from 'vitest';
import type { Card, KeywordAbility } from '@mtg/dsl';
import { mana, parseCard } from '@mtg/dsl';
import {
  characteristicsOf,
  eventsOfType,
  legalActions,
  lookupObject,
  pendingDecision,
  playerOf,
  scenario,
  validateAction,
  withObjects,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, FOREST, MOUNTAIN } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const suspend = (time: number, cost: Parameters<typeof mana>[0]): KeywordAbility => ({
  kind: 'suspend',
  time,
  cost: mana(cost),
});

const BOLT: Card = parseCard({
  kind: 'sorcery',
  id: 'tst-suspend-bolt',
  name: 'Test Suspend Bolt',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 660 },
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
  keywordAbilities: [suspend(1, { R: 1 })],
});

const SOWER = creature('Test Suspend Sower', 2, 2, {
  cost: { generic: 1, G: 1 },
  keywordAbilities: [suspend(2, { G: 1 })],
});

function open(card: Card, land: Card, extra: { step?: 'beginCombat' } = {}) {
  const start = scenario({
    battlefield: [{ card: land, controller: 0 }],
    hands: [[card], []],
    ...extra,
  });
  return { start, oid: handOidOf(start.state, 0, card.name) };
}

function walk(start: ReduceResult, stop: (state: GameState) => boolean): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 400; guard += 1) {
    if (stop(current.state)) return current;
    const decision = pendingDecision(current.state);
    if (decision === null) throw new Error('game ended');
    const option =
      decision.kind === 'priority'
        ? { type: 'passPriority' as const, player: decision.player }
        : decision.options[0];
    if (option === undefined) throw new Error(`no ${decision.kind} option`);
    current = apply(current, option);
  }
  throw new Error('never reached the stop');
}

const asksFreeCast = (state: GameState) => pendingDecision(state)?.kind === 'freeCast';
const suspendAction = (player: 0 | 1, oid: ObjectId) => ({ type: 'suspendCard' as const, player, oid });

describe('suspend: exiling from hand (CR 702.62a, 116.2f)', () => {
  it('is a special action: the card is exiled with N time counters, the cost is paid, nothing uses the stack', () => {
    const { start, oid } = open(BOLT, MOUNTAIN);
    expect(legalActions(start.state)).toContainEqual(suspendAction(0, oid));
    const after = apply(start, suspendAction(0, oid));
    const exiled = lookupObject(after.state.objects, oid)!;
    expect(exiled.zone).toBe('exile');
    expect(exiled.timeCounters).toBe(1);
    expect(after.state.stack).toHaveLength(0);
    expect(lookupObject(after.state.objects, oidOf(start.state, 'Mountain'))?.tapped).toBe(true);
    expect(pendingDecision(after.state)).toMatchObject({ kind: 'priority', player: 0 });
    expect(eventsOfType(after.events, 'cardSuspended')).toEqual([
      { type: 'cardSuspended', player: 0, oid, time: 1 },
    ]);
  });

  it('is refused when the suspend cost cannot be paid', () => {
    const start = scenario({ hands: [[BOLT], []] });
    const oid = handOidOf(start.state, 0, BOLT.name);
    expect(legalActions(start.state)).not.toContainEqual(suspendAction(0, oid));
    expect(validateAction(start.state, suspendAction(0, oid))).not.toBeNull();
  });

  it('is refused when the card could not begin to be cast: a sorcery outside a main phase', () => {
    const { start, oid } = open(BOLT, MOUNTAIN, { step: 'beginCombat' });
    expect(legalActions(start.state)).not.toContainEqual(suspendAction(0, oid));
    expect(validateAction(start.state, suspendAction(0, oid))).not.toBeNull();
  });

  it('is refused for the player who does not hold priority', () => {
    const start = scenario({
      battlefield: [{ card: MOUNTAIN, controller: 1 }],
      hands: [[], [BOLT]],
    });
    const oid = handOidOf(start.state, 1, BOLT.name);
    expect(validateAction(start.state, suspendAction(1, oid))).not.toBeNull();
  });
});

describe('suspend: counting down and casting (CR 702.62a)', () => {
  it('removes a counter only at its owner upkeep and then offers a cast without paying', () => {
    const { start, oid } = open(BOLT, MOUNTAIN);
    const suspended = apply(start, suspendAction(0, oid));
    const asked = walk(suspended, asksFreeCast);
    expect(asked.state.turn).toMatchObject({ active: 0, step: 'upkeep' });
    const removed = eventsOfType(asked.events, 'timeCounterRemoved');
    expect(removed).toEqual([{ type: 'timeCounterRemoved', player: 0, oid, remaining: 0 }]);
    const decision = pendingDecision(asked.state);
    expect(decision).toMatchObject({ kind: 'freeCast', player: 0, optional: true });
    const casts = decision?.options.filter((option) => option.type === 'castSpell') ?? [];
    expect(casts.length).toBeGreaterThan(0);
    expect(casts.every((option) => option.type === 'castSpell' && option.castingCost === 'withoutMana')).toBe(
      true,
    );
    expect(decision?.options.some((option) => option.type === 'declineFreeCast')).toBe(true);
  });

  it('casts the spell for no mana and resolves it', () => {
    const { start, oid } = open(BOLT, MOUNTAIN);
    const asked = walk(apply(start, suspendAction(0, oid)), asksFreeCast);
    const poolBefore = playerOf(asked.state, 0).pool;
    const cast = pendingDecision(asked.state)!.options.find(
      (option) =>
        option.type === 'castSpell' &&
        option.targets.some((target) => target?.kind === 'player' && target.player === 1),
    )!;
    const resolved = walk(apply(asked, cast), (state) => state.stack.length === 0 && !asksFreeCast(state));
    expect(playerOf(resolved.state, 0).pool).toEqual(poolBefore);
    expect(playerOf(resolved.state, 1).life).toBe(playerOf(start.state, 1).life - 3);
    expect(lookupObject(resolved.state.objects, oid)?.zone).toBe('graveyard');
  });

  it('takes one upkeep per counter: two counters wait for the second upkeep', () => {
    const { start, oid } = open(SOWER, FOREST);
    const suspended = apply(start, suspendAction(0, oid));
    expect(lookupObject(suspended.state.objects, oid)?.timeCounters).toBe(2);
    const first = walk(suspended, (state) => lookupObject(state.objects, oid)?.timeCounters === 1);
    expect(first.state.turn.step).toBe('upkeep');
    expect(first.state.turn.active).toBe(0);
    expect(asksFreeCast(first.state)).toBe(false);
    const second = walk(first, asksFreeCast);
    expect(eventsOfType(second.events, 'timeCounterRemoved').map((event) => event.remaining)).toEqual([1, 0]);
  });

  it('leaves the card exiled and no longer suspended when the player declines', () => {
    const { start, oid } = open(BOLT, MOUNTAIN);
    const asked = walk(apply(start, suspendAction(0, oid)), asksFreeCast);
    const declined = apply(asked, { type: 'declineFreeCast', player: 0, oid });
    const card = lookupObject(declined.state.objects, oid)!;
    expect(card.zone).toBe('exile');
    expect(card.timeCounters).toBeUndefined();
    const nextUpkeep = walk(
      declined,
      (state) => state.turn.number >= asked.state.turn.number + 2 && state.turn.step === 'draw',
    );
    expect(eventsOfType(nextUpkeep.events, 'timeCounterRemoved')).toHaveLength(1);
  });
});

describe('suspend: haste for a creature cast this way (CR 702.62a)', () => {
  function suspendedSower() {
    const { start, oid } = open(SOWER, FOREST);
    const asked = walk(apply(start, suspendAction(0, oid)), asksFreeCast);
    const asked2 = asksFreeCast(asked.state) ? asked : walk(asked, asksFreeCast);
    const cast = pendingDecision(asked2.state)!.options.find((option) => option.type === 'castSpell')!;
    const resolved = walk(apply(asked2, cast), (state) => state.stack.length === 0 && !asksFreeCast(state));
    return { state: resolved.state, oid };
  }

  it('has haste on the battlefield although it is summoning sick', () => {
    const { state, oid } = suspendedSower();
    expect(lookupObject(state.objects, oid)).toMatchObject({ zone: 'battlefield', summoningSick: true });
    expect(characteristicsOf(state, oid).keywords).toContain('haste');
  });

  it('loses haste when another player controls it', () => {
    const { state, oid } = suspendedSower();
    const stolen = {
      ...state,
      objects: withObjects(state.objects, {
        [oid]: { ...lookupObject(state.objects, oid)!, controller: 1 as const },
      }),
    };
    expect(characteristicsOf(stolen, oid).keywords).not.toContain('haste');
  });

  it('is not granted to the same creature cast from hand', () => {
    const start = scenario({ battlefield: [{ card: SOWER, controller: 0, summoningSick: true }] });
    expect(characteristicsOf(start.state, oidOf(start.state, SOWER.name)).keywords).not.toContain('haste');
  });
});
