/** Source-proven Forge selector used inside `Sac<count/filter>`. */
import type { SacrificeMatching } from '@mtg/dsl';
import { forgeFilteredTargets } from './vocabulary-map';

/**
 * "Another <type>" for the types whose `.Other` selector Forge 2.0.14 ships in
 * both positions this selector is written into: `Sac<1/Creature.Other/another
 * creature>` (118 scripts) and `Sac<1/Artifact.Other/another artifact>` (15),
 * and `tapXType<1/Creature.Other>` and `tapXType<1/Artifact.Other>` on the tap
 * side. Enchantment and Permanent ship only the sacrifice form, so they stay
 * out until a caller can say which position it writes.
 */
const OTHER_SELECTORS: Readonly<Record<string, string>> = {
  Creature: 'Creature.Other/another creature',
  Artifact: 'Artifact.Other/another artifact',
};

export function forgeSacrificeMatching(
  sacrifice: SacrificeMatching & { readonly excludeSource?: true | undefined },
): string | null {
  if (sacrifice.named !== undefined) return null;
  const members = forgeFilteredTargets('Permanent', sacrifice.filter, 'base');
  if (members?.length !== 1) return null;
  const member = members[0];
  if (member === undefined) return null;
  const selected = sacrifice.nontoken === true ? `${member}.!token/nontoken ${member}` : member;
  if (sacrifice.excludeSource !== true) return selected;
  return sacrifice.nontoken === true ? null : (OTHER_SELECTORS[member] ?? null);
}
