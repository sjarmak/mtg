/**
 * Soulbond pairing (CR 702.95): who may be paired, the pairing itself, and the
 * state-based clean-up that ends a pair.
 *
 * The pair is two mirrored records, `GameObject.pair` on each creature, and a
 * reader never trusts one without checking it (`pair-link.ts`): a record whose
 * partner left, stopped being a creature or changed controller reads as
 * unpaired at once. The clean-up below is what makes that permanent. Without
 * it, a creature stolen until end of turn would be paired again the moment it
 * came back, and CR 702.95e says the pair ended when the other player gained
 * control.
 */
import type { ObjectId, PlayerId } from './ids';
import { controllerOf, isCreatureObject } from './layers';
import { lookupObject } from './object-table';
import { pairedPartner } from './pair-link';
import type { GameState, PendingSoulbondPair } from './state';
import type { Trace } from './trace';
import { emit, putObject, withState } from './trace';

/** The creature `oid` is currently paired with, or `undefined` while it is unpaired. */
export function partnerOf(state: GameState, oid: ObjectId): ObjectId | undefined {
  return pairedPartner(state.objects, oid, (other) =>
    lookupObject(state.objects, other)?.zone === 'battlefield'
      ? { creature: isCreatureObject(state, other), controller: controllerOf(state, other) }
      : undefined,
  );
}

/** Whether `oid` is a battlefield creature `player` controls that is paired with nothing. */
export function isUnpairedCreatureOf(state: GameState, oid: ObjectId, player: PlayerId): boolean {
  const object = lookupObject(state.objects, oid);
  return (
    object?.zone === 'battlefield' &&
    isCreatureObject(state, oid) &&
    controllerOf(state, oid) === player &&
    partnerOf(state, oid) === undefined
  );
}

/**
 * Every creature `source` could be paired with by a soulbond ability `player`
 * controls: the other unpaired creatures that player controls, in battlefield
 * order. Empty when the source itself cannot be paired (CR 702.95a's
 * intervening "both are unpaired").
 */
export function pairCandidates(state: GameState, source: ObjectId, player: PlayerId): readonly ObjectId[] {
  if (!isUnpairedCreatureOf(state, source, player)) return [];
  return state.battlefield.filter((oid) => oid !== source && isUnpairedCreatureOf(state, oid, player));
}

/**
 * The partners a stopped soulbond ability may still pair its source with.
 *
 * Re-read from the board each time it is asked rather than trusted from the
 * list frozen when resolution stopped, because CR 702.95c applies when the
 * ability resolves: a candidate that left, changed controller or got paired in
 * the meantime is simply not offered. Both the offer and the answer read this,
 * so a constructed action cannot pair what the decision would not have shown.
 */
export function currentSoulbondPartners(state: GameState, pending: PendingSoulbondPair): readonly ObjectId[] {
  if ((lookupObject(state.objects, pending.sourceOid)?.incarnation ?? 0) !== pending.sourceIncarnation) {
    return [];
  }
  const eligible = pairCandidates(state, pending.sourceOid, pending.player);
  return pending.partners
    .filter(
      (candidate) =>
        eligible.includes(candidate.oid) &&
        (lookupObject(state.objects, candidate.oid)?.incarnation ?? 0) === candidate.incarnation,
    )
    .map((candidate) => candidate.oid);
}

/** CR 702.95b: the two creatures become paired with each other, for `player`. */
export function pairCreatures(trace: Trace, source: ObjectId, partner: ObjectId, player: PlayerId): Trace {
  const first = lookupObject(trace.state.objects, source);
  const second = lookupObject(trace.state.objects, partner);
  if (first === undefined || second === undefined) {
    throw new Error(`pairCreatures: ${source} and ${partner} must both be known objects`);
  }
  const paired = withState(
    trace,
    putObject(putObject(trace.state, { ...first, pair: { with: partner, controller: player } }), {
      ...second,
      pair: { with: source, controller: player },
    }),
  );
  return emit(paired, { type: 'creaturesPaired', player, oid: source, partner });
}

/**
 * CR 702.95e's clean-up: a pair whose creatures left, stopped being creatures
 * or changed controller is erased from both records. Returns the same trace
 * when nothing was broken, so the state-based-action loop can tell.
 */
export function clearBrokenPairs(trace: Trace): Trace {
  let state = trace.state;
  for (const oid of trace.state.battlefield) {
    const object = lookupObject(state.objects, oid);
    if (object?.pair === undefined || partnerOf(state, oid) !== undefined) continue;
    const { pair: _ended, ...unpaired } = object;
    state = putObject(state, unpaired);
  }
  return state === trace.state ? trace : withState(trace, state);
}
