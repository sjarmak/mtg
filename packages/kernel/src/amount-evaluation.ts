import { HYBRID_MANA_COLORS, hybridPips } from '@mtg/dsl';
import type { Color } from '@mtg/dsl';
import type { ObjectId, PlayerId } from './ids';
import { copiableValuesOf, derivedCharacteristics, powerOf } from './layers';
import { lookupObject } from './object-table';
import type { GameState } from './state';

/** CR 700.5: count mana symbols, not permanent colors or mana spent to cast them. */
export function devotionAmount(state: GameState, controller: PlayerId, color: Color): number {
  const characteristics = derivedCharacteristics(state);
  let devotion = 0;
  for (const oid of state.battlefield) {
    if (characteristics.get(oid)?.controller !== controller) continue;
    const card = copiableValuesOf(state, oid);
    if (card.kind === 'land') continue;
    devotion += card.manaCost[color];
    for (const [pair, count] of hybridPips(card.manaCost)) {
      if (HYBRID_MANA_COLORS[pair].includes(color)) devotion += count;
    }
  }
  return devotion;
}

/** CR 608.2h: a returned card is not the source of its earlier ability. */
export function sourcePowerAmount(
  state: GameState,
  sourceOid: ObjectId,
  sourceIncarnation: number,
  departurePower?: number,
): number {
  const source = lookupObject(state.objects, sourceOid);
  if (source?.zone === 'battlefield' && (source.incarnation ?? 0) === sourceIncarnation)
    return powerOf(state, sourceOid);
  if (departurePower === undefined) throw new Error('source-power amount resolved without departure power');
  return departurePower;
}
