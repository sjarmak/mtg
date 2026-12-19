import type { TokenSpec } from '@mtg/dsl';
import { placeCounters } from './counters';
import type { ObjectId, PlayerId } from './ids';
import { hasSubtype } from './layers';
import type { Trace } from './trace';
import { createToken, millCards, tryObject } from './zones';

export function createTokenMillRepeat(
  trace: Trace,
  controller: PlayerId,
  sourceOid: ObjectId,
  sourceIncarnation: number | undefined,
  token: TokenSpec,
  subtype: string,
): Trace {
  const setCode = tryObject(trace.state, sourceOid)?.card.set.code;
  let current = trace;
  for (;;) {
    current = createToken(current, controller, token, setCode);
    const top = current.state.players[controller].library[0];
    if (top === undefined) return current;
    current = millCards(current, controller, 1);
    const milled = tryObject(current.state, top);
    if (
      milled === undefined ||
      milled.zone === 'library' ||
      milled.zone === 'hand' ||
      !hasSubtype(current.state, top, subtype)
    )
      return current;
    const source = tryObject(current.state, sourceOid);
    if (
      sourceIncarnation !== undefined &&
      source?.zone === 'battlefield' &&
      (source.incarnation ?? 0) === sourceIncarnation
    )
      current = placeCounters(current, sourceOid, 'loyalty', 1, controller);
  }
}
