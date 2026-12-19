import { COLORS, manaValue, type Card, type ManaCost } from '@mtg/dsl';
import type { ConvokePayment } from './actions';
import type { ObjectId, PlayerId } from './ids';
import { characteristicsOf, controllerOf, isCreatureObject } from './layers';
import { availableMana, canPay, producibleColors } from './mana';
import type { GameState } from './state';
import { playerOf } from './trace';
import { tryObject } from './zones';

/** CR 702.51: summoning sickness applies to {T}, not to tapping for Convoke. */
function eligible(state: GameState, player: PlayerId, oid: ObjectId): boolean {
  const object = tryObject(state, oid);
  return (
    object?.zone === 'battlefield' &&
    !object.tapped &&
    controllerOf(state, oid) === player &&
    isCreatureObject(state, oid)
  );
}

/** The residual cost after the player assigns each distinct creature to a pip. */
export function costAfterConvoke(
  state: GameState,
  player: PlayerId,
  cost: ManaCost,
  payments: readonly ConvokePayment[],
): ManaCost | null {
  const seen = new Set<ObjectId>();
  const remaining = { ...cost };
  for (const { oid, pip } of payments) {
    if (seen.has(oid) || !eligible(state, player, oid)) return null;
    if (pip !== 'generic' && !characteristicsOf(state, oid).colors.includes(pip)) return null;
    if (!(remaining[pip] > 0)) return null;
    seen.add(oid);
    remaining[pip] -= 1;
  }
  return remaining;
}

/** Enumerate distinct payment choices up to the action budget, in board order. */
export function convokePayments(
  state: GameState,
  player: PlayerId,
  cost: ManaCost,
  cap: number,
  card: Card,
  genericReserve = 0,
) {
  const bodies = state.battlefield
    .filter((oid) => eligible(state, player, oid))
    .map((oid) => ({ oid, colors: characteristicsOf(state, oid).colors }));
  const mana = availableMana(state, player);
  const pool = playerOf(state, player).pool;
  const colors = new Set([...producibleColors(state, player), ...COLORS.filter((color) => pool[color] > 0)]);
  const items: (readonly ConvokePayment[])[] = [];
  let budget = Math.max(256, cap * 16);
  let complete = true;
  const search = (start: number, remaining: ManaCost, paid: readonly ConvokePayment[]): void => {
    if (items.length >= cap || budget-- <= 0) {
      complete = false;
      return;
    }
    if (manaValue(remaining) > mana + genericReserve + bodies.length - start) return;
    for (const color of COLORS) {
      if (colors.has(color)) continue;
      if (remaining[color] > bodies.slice(start).filter((body) => body.colors.includes(color)).length) return;
    }
    const payable =
      genericReserve > 0
        ? { ...remaining, generic: Math.max(0, remaining.generic - genericReserve) }
        : remaining;
    if (
      canPay(
        state,
        player,
        payable,
        paid.map(({ oid }) => oid),
        card,
      )
    )
      items.push(paid);
    for (let index = start; index < bodies.length && complete; index++) {
      const body = bodies[index]!;
      for (const pip of [...body.colors, 'generic'] as const) {
        if (remaining[pip] <= 0) continue;
        search(index + 1, { ...remaining, [pip]: remaining[pip] - 1 }, [...paid, { oid: body.oid, pip }]);
        if (!complete) break;
      }
    }
  };
  search(0, cost, []);
  return { items, complete };
}
