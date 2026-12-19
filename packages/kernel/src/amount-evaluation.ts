import type { Color, CounterKind } from '@mtg/dsl';
import { counterCount } from './continuous';
import { devotionFromMap } from './devotion';
import type { ObjectId, PlayerId } from './ids';
import { deriveLayers, powerOf } from './layers';
import { lookupObject } from './object-table';
import type { GameState, SourceCharacteristics } from './state';

/** CR 700.5: count mana symbols, not permanent colors or mana spent to cast them. */
export function devotionAmount(state: GameState, controller: PlayerId, color: Color): number {
  return devotionForColors(state, controller, [color]);
}

/** CR 700.5: single- or two-color devotion over the derived battlefield. */
export function devotionForColors(state: GameState, controller: PlayerId, colors: readonly Color[]): number {
  const layers = deriveLayers(state);
  return devotionFromMap(state, controller, colors, layers.map, layers.copiableCards);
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

/**
 * CR 608.2h and CR 603.10a: the source's counters as it stands, or as it stood when it left the
 * battlefield. A source that is on the battlefield as the same permanent answers live; one that left,
 * or came back as a new object (CR 400.7), answers from the counters it carried on departure, and a
 * departure that carried none answers 0.
 */
export function sourceCounterAmount(
  state: GameState,
  sourceOid: ObjectId,
  sourceIncarnation: number | undefined,
  counter: CounterKind,
  departure?: SourceCharacteristics,
): number {
  const source = lookupObject(state.objects, sourceOid);
  if (
    source?.zone === 'battlefield' &&
    sourceIncarnation !== undefined &&
    (source.incarnation ?? 0) === sourceIncarnation
  )
    return counterCount(source.counters, counter);
  return departure?.counters === undefined ? 0 : counterCount(departure.counters, counter);
}
