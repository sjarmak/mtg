import { parseCard, type CardInput } from '@mtg/dsl';
import { counterCount, lookupObject, pendingDecision, scenario, type ReduceResult } from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, instant } from './cards';
import { apply, handOidOf } from './helpers';

function bloodthirster(count: number) {
  return parseCard({
    kind: 'creature',
    id: `tst-bloodthirst-${String(count)}`,
    name: `Bloodthirster ${String(count)}`,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 40 + count },
    manaCost: { generic: 1 },
    colors: [],
    power: 2,
    toughness: 2,
    entryReplacement: {
      kind: 'entersWithCounters',
      counter: 'plusOnePlusOne',
      count,
      onlyIfOpponentDealtDamageThisTurn: true,
    },
  } as unknown as CardInput);
}

const BURN = instant('Spark', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }]);
const SEATS = [0, 1] as const;

function resolveAll(current: ReduceResult): ReduceResult {
  let result = current;
  for (let guard = 0; guard < 8 && result.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(result.state);
    if (decision?.kind !== 'priority') throw new Error('expected a response window');
    result = apply(result, { type: 'passPriority', player: decision.player });
  }
  return result;
}

function cast(
  current: ReduceResult,
  player: 0 | 1,
  name: string,
  targets: readonly { kind: 'player'; player: 0 | 1 }[] = [],
): ReduceResult {
  const land = current.state.battlefield.find(
    (oid) =>
      lookupObject(current.state.objects, oid)?.controller === player &&
      lookupObject(current.state.objects, oid)?.tapped === false,
  );
  if (land === undefined) throw new Error('no untapped land');
  const paid = apply(current, { type: 'activateManaAbility', player, oid: land, color: 'G' });
  return resolveAll(
    apply(paid, { type: 'castSpell', player, oid: handOidOf(paid.state, player, name), targets }),
  );
}

function setup(player: 0 | 1, creatureCard: ReturnType<typeof bloodthirster>) {
  return scenario({
    active: player,
    battlefield: [
      { card: FOREST, controller: player },
      { card: FOREST, controller: player },
    ],
    hands: player === 0 ? [[creatureCard, BURN], []] : [[], [creatureCard, BURN]],
  });
}

function countersOn(current: ReduceResult, player: 0 | 1, name: string): number {
  const oid = current.state.battlefield.find(
    (candidate) => lookupObject(current.state.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`${name} did not enter`);
  const object = lookupObject(current.state.objects, oid)!;
  expect(object.controller).toBe(player);
  return counterCount(object.counters, 'plusOnePlusOne');
}

describe('Bloodthirst (CR 702.54)', () => {
  it.each(SEATS.flatMap((player) => [1, 3, 6].map((count) => ({ player, count }))))(
    'enters with $count counters after its controller damaged the opponent (seat $player)',
    ({ player, count }) => {
      const card = bloodthirster(count);
      const opponent = player === 0 ? 1 : 0;
      const burned = cast(setup(player, card), player, BURN.name, [{ kind: 'player', player: opponent }]);
      expect(burned.state.players[opponent].life).toBe(18);
      expect(countersOn(cast(burned, player, card.name), player, card.name)).toBe(count);
    },
  );

  it.each(SEATS)('enters bare when no opponent was dealt damage (seat %i)', (player) => {
    const card = bloodthirster(3);
    expect(countersOn(cast(setup(player, card), player, card.name), player, card.name)).toBe(0);
  });

  it.each(SEATS)('ignores damage dealt to its own controller (seat %i)', (player) => {
    const card = bloodthirster(2);
    const burned = cast(setup(player, card), player, BURN.name, [{ kind: 'player', player }]);
    expect(burned.state.players[player].life).toBe(18);
    expect(countersOn(cast(burned, player, card.name), player, card.name)).toBe(0);
  });

  it.each(SEATS)('checks only as it enters, not afterward (seat %i)', (player) => {
    const card = bloodthirster(2);
    const opponent = player === 0 ? 1 : 0;
    const entered = cast(setup(player, card), player, card.name);
    const burned = cast(entered, player, BURN.name, [{ kind: 'player', player: opponent }]);
    expect(countersOn(burned, player, card.name)).toBe(0);
  });
});
