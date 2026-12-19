import { FAMILY_KINDS } from './families';
import { EFFECT_KINDS, UNPRICED_EFFECT_KINDS } from './vocabulary';

const LISTED: ReadonlySet<string> = new Set<string>([...EFFECT_KINDS, ...UNPRICED_EFFECT_KINDS]);

/**
 * Every effect kind the engine can run. Appended to, never inserted into.
 *
 * The priced tuple, then the unpriced one, then every kind a family in
 * `./families` declares that those two do not already list. The first two keep
 * their positions, which fixture keys and prompts built from this list depend
 * on; a new family's kinds simply follow.
 *
 * Lives here rather than in `vocabulary.ts` because that module is a leaf and
 * the families import it, so it cannot import them back.
 */
export const ALL_EFFECT_KINDS = [
  ...EFFECT_KINDS,
  ...UNPRICED_EFFECT_KINDS,
  ...FAMILY_KINDS.filter((kind) => !LISTED.has(kind)),
] as const;
