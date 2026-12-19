/** Pure identity and printed-card reads for spells on the stack. */
import { isCastable, type Card } from '@mtg/dsl';
import type { ObjectId } from './ids';
import type { GameState, StackEntry } from './state';
import { copiableCardOf, FACE_DOWN_CREATURE_CARD, FACE_DOWN_DISGUISED_CREATURE_CARD } from './state';
import { bestowAuraOf } from './bestow';
import { tryObject } from './zones';

/** The card represented by one spell stack entry, excluding lands and abilities. */
export function spellCard(state: GameState, entry: StackEntry): Card | null {
  if (entry.ability !== null) return null;
  if (entry.faceDown === true) {
    return tryObject(state, entry.oid)?.faceDownWard === true
      ? FACE_DOWN_DISGUISED_CREATURE_CARD
      : FACE_DOWN_CREATURE_CARD;
  }
  const object = tryObject(state, entry.oid);
  const card = entry.copiedSpell?.card ?? (object === undefined ? undefined : copiableCardOf(object));
  return card === undefined || !isCastable(card)
    ? null
    : object?.bestowed === true
      ? (bestowAuraOf(card) ?? card)
      : card;
}

/** The card represented by a spell oid, including copies with no GameObject. */
export function spellCardByOid(state: GameState, oid: ObjectId): Card | null {
  const entry = state.stack.find((candidate) => candidate.oid === oid);
  return entry === undefined ? null : spellCard(state, entry);
}
