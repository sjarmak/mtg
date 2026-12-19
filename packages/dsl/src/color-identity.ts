/**
 * Commander color identity (CR 903.4), computed once from a card's printed
 * faces, mana costs, basic land types, and non-reminder rules text.
 *
 * Shared between Commander deck construction (`@mtg/kernel/setup.ts`) and
 * runtime commander-identity mana resolution (`@mtg/kernel/mana.ts`) so the
 * two can never disagree on what colors a commander confers.
 */
import type { Card } from './card';
import {
  adventureFaceOf,
  hasTransformBackFace,
  isCastable,
  isLandCreature,
  modalBackFaceOf,
  modalLandFaceOf,
  splitRoomFaceOf,
  splitSpellFaceOf,
  transformedBackFaceOf,
} from './card';
import { colorsFromCost } from './mana';
import { renderOracleText } from './oracle';
import type { Color } from './vocabulary';
import { BASIC_LAND_COLOR, BASIC_LAND_TYPES, sortColors } from './vocabulary';

/** Canonical WUBRG-sorted color identity of `card` (CR 903.4). Empty for colorless cards. */
export function cardColorIdentity(card: Card): readonly Color[] {
  const colors = new Set<Color>();
  const faces = [
    card,
    adventureFaceOf(card),
    modalLandFaceOf(card),
    modalBackFaceOf(card),
    splitSpellFaceOf(card, 0),
    splitSpellFaceOf(card, 1),
    splitRoomFaceOf(card, 0),
    splitRoomFaceOf(card, 1),
    card.kind === 'battle' || hasTransformBackFace(card) ? transformedBackFaceOf(card) : null,
  ];
  for (const face of faces) {
    if (face === null) continue;
    for (const color of face.colors) colors.add(color);
    if (isCastable(face)) for (const color of colorsFromCost(face.manaCost)) colors.add(color);
    if (face.kind === 'land' || isLandCreature(face)) {
      if (face.kind === 'land' && face.basicLandType !== undefined) {
        colors.add(BASIC_LAND_COLOR[face.basicLandType]);
      }
      for (const landType of BASIC_LAND_TYPES) {
        if (face.subtypes.includes(landType)) colors.add(BASIC_LAND_COLOR[landType]);
      }
    }
    const rules = renderOracleText(face).replace(/\([^)]*\)/g, '');
    for (const [token] of rules.matchAll(/\{[^{}]+\}/g)) {
      for (const part of token.slice(1, -1).split('/')) {
        if (part === 'W' || part === 'U' || part === 'B' || part === 'R' || part === 'G') {
          colors.add(part);
        }
      }
    }
  }
  return sortColors([...colors]);
}
