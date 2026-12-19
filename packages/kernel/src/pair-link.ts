/**
 * The soulbond pair as a pure reading of the object table (CR 702.95).
 *
 * Split from `pairing.ts` because the layer walk (`characteristics.ts`) has to
 * ask "who is this creature paired with right now" while it is still computing
 * characteristics, and `pairing.ts` reads the finished ones. This file imports
 * nothing but the table, so both can use it without a cycle.
 */
import type { ObjectId, PlayerId } from './ids';
import { lookupObject } from './object-table';
import type { ObjectTable } from './object-table';

/** What one pair rule needs to know about a creature, from whichever characteristics the caller holds. */
export interface PairFacts {
  readonly creature: boolean;
  readonly controller: PlayerId;
}

/**
 * The creature `oid` is paired with, or `undefined` while it is unpaired.
 *
 * A recorded pair that no longer holds is read as unpaired rather than trusted
 * (CR 702.95e): both must be battlefield objects that name each other, both
 * must still be creatures, and both must still be controlled by the player who
 * controlled them when they were paired. `sba.ts` then clears the stale record
 * so the creatures can be paired again, but a reader never sees a pair that
 * rule 702.95e has already ended.
 */
export function pairedPartner(
  objects: ObjectTable,
  oid: ObjectId,
  facts: (oid: ObjectId) => PairFacts | undefined,
): ObjectId | undefined {
  const object = lookupObject(objects, oid);
  const pair = object?.pair;
  if (object?.zone !== 'battlefield' || pair === undefined) return undefined;
  const partner = lookupObject(objects, pair.with);
  if (partner?.zone !== 'battlefield' || partner.pair?.with !== oid) return undefined;
  const mine = facts(oid);
  const theirs = facts(pair.with);
  if (mine === undefined || theirs === undefined) return undefined;
  if (!mine.creature || !theirs.creature) return undefined;
  if (mine.controller !== pair.controller || theirs.controller !== pair.controller) return undefined;
  if (partner.pair.controller !== pair.controller) return undefined;
  return pair.with;
}
