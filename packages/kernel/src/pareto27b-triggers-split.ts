/**
 * CR 709.5 Room split-enchantment special actions and helper queries for Pareto 27B.
 */
import { isSplitRoom, splitRoomFaceOf } from '@mtg/dsl';
import { registerStatics } from './abilities';
import type { Action } from './actions';
import { registerCostModifiers } from './cost';
import type { ObjectId, PlayerId } from './ids';
import { controllerOf } from './layers';
import { executePayment, planPayment } from './mana';
import { registerStaticReplacements } from './static-replacements';
import type { GameObject, GameState } from './state';
import type { Trace } from './trace';
import { emit, putObject, withState } from './trace';
import { getObject, tryObject } from './zones';

/** CR 709.5g: returns which Room door (0 or 1) owns `abilityIndex` on `object`'s active unlocked list. */
export function roomDoorForAbilityIndex(object: GameObject, abilityIndex: number): 0 | 1 | null {
  if (!isSplitRoom(object.card)) return null;
  const [leftUnlocked, rightUnlocked] = object.unlockedDoors ?? [false, false];
  const leftCount = leftUnlocked ? object.card.splitRoom.faces[0].abilities.length : 0;
  if (leftUnlocked && abilityIndex >= 0 && abilityIndex < leftCount) return 0;
  const rightCount = rightUnlocked ? object.card.splitRoom.faces[1].abilities.length : 0;
  if (rightUnlocked && abilityIndex >= leftCount && abilityIndex < leftCount + rightCount) return 1;
  return null;
}

/** CR 709.5e: legality check for unlocking a locked Room door as a sorcery special action. */
export function unlockDoorError(
  state: GameState,
  player: PlayerId,
  oid: ObjectId,
  door: 0 | 1,
): string | null {
  if (state.turn.awaiting !== null) return 'a decision is pending';
  if (state.turn.priority !== player) return 'you do not have priority';
  if (state.turn.active !== player) return 'you may unlock a door only during your turn';
  if (state.turn.step !== 'precombatMain' && state.turn.step !== 'postcombatMain') {
    return 'you may unlock a door only during a main phase';
  }
  if (state.stack.length > 0) return 'you may unlock a door only when the stack is empty';
  const object = tryObject(state, oid);
  if (object === undefined || object.zone !== 'battlefield') return 'that Room is not on the battlefield';
  if (controllerOf(state, oid) !== player) return 'you do not control that Room';
  if (!isSplitRoom(object.card)) return 'that permanent is not a Room';
  const unlocked = object.unlockedDoors ?? [false, false];
  if (unlocked[door]) return 'that door is already unlocked';
  const face = splitRoomFaceOf(object.card, door);
  if (face === null) return 'that Room has no such door';
  if (planPayment(state, player, face.manaCost) === null)
    return 'cannot pay the mana cost to unlock that door';
  return null;
}

/** Enumerates every legal CR 709.5e `unlockDoor` special action for `player`. */
export function roomDoorOptions(state: GameState, player: PlayerId): readonly Action[] {
  if (
    state.turn.awaiting !== null ||
    state.turn.priority !== player ||
    state.turn.active !== player ||
    (state.turn.step !== 'precombatMain' && state.turn.step !== 'postcombatMain') ||
    state.stack.length > 0
  ) {
    return [];
  }
  const options: Action[] = [];
  for (const oid of state.battlefield) {
    const object = getObject(state, oid);
    if (!isSplitRoom(object.card) || controllerOf(state, oid) !== player) continue;
    for (const door of [0, 1] as const) {
      if (unlockDoorError(state, player, oid, door) === null) {
        options.push({ type: 'unlockDoor', player, oid, door });
      }
    }
  }
  return options;
}

/** CR 709.5e: executes the special action to pay a locked door's mana cost and unlock it. */
export function unlockDoor(
  trace: Trace,
  { player, oid, door }: Extract<Action, { type: 'unlockDoor' }>,
): Trace {
  const object = getObject(trace.state, oid);
  if (!isSplitRoom(object.card)) throw new Error('unlockDoor: permanent is not a Room');
  const face = splitRoomFaceOf(object.card, door);
  if (face === null) throw new Error('unlockDoor: invalid Room door');
  const plan = planPayment(trace.state, player, face.manaCost);
  if (plan === null) throw new Error('unlockDoor: cannot pay the mana cost');
  const paid = executePayment(trace, player, face.manaCost, plan);
  const current = getObject(paid.state, oid);
  const [left, right] = current.unlockedDoors ?? [false, false];
  const nextDoors: readonly [boolean, boolean] = door === 0 ? [true, right] : [left, true];
  let updatedState = putObject(paid.state, { ...current, unlockedDoors: nextDoors });
  updatedState = registerStaticReplacements(
    registerCostModifiers(registerStatics(updatedState, oid), oid),
    oid,
  );
  return emit(withState(paid, updatedState), {
    type: 'doorUnlocked',
    oid,
    door,
    controller: player,
  });
}
