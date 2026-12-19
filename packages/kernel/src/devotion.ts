import { HYBRID_MANA_COLORS, hybridPips, isCastable, phyrexianPips, twobridPips } from '@mtg/dsl';
import type { Card, Color } from '@mtg/dsl';
import type { ObjectId, PlayerId } from './ids';
import { lookupObject } from './object-table';
import { copiableCardOf } from './state';
import type { GameState } from './state';

/**
 * CR 700.5: devotion to one or two colors, evaluated against a supplied layer-2
 * controller map and layer-1 copiable card map so layer 4 can read it without
 * re-entering `deriveLayers`.
 */
export function devotionFromMap(
  state: GameState,
  controller: PlayerId,
  colors: readonly Color[],
  controllers: ReadonlyMap<ObjectId, { readonly controller: PlayerId }>,
  copiableCards?: ReadonlyMap<ObjectId, Card>,
): number {
  let devotion = 0;
  for (const oid of state.battlefield) {
    if (controllers.get(oid)?.controller !== controller) continue;
    const object = lookupObject(state.objects, oid);
    if (object === undefined) continue;
    const card = copiableCards?.get(oid) ?? copiableCardOf(object);
    if (!isCastable(card)) continue;
    for (const color of colors) {
      devotion += card.manaCost[color];
    }
    for (const [pair, count] of hybridPips(card.manaCost)) {
      if (colors.some((color) => HYBRID_MANA_COLORS[pair].includes(color))) devotion += count;
    }
    for (const color of phyrexianPips(card.manaCost)) {
      if (colors.includes(color)) devotion += 1;
    }
    for (const [color, count] of twobridPips(card.manaCost)) {
      if (colors.includes(color)) devotion += count;
    }
  }
  return devotion;
}
