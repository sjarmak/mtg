import type { ForgeEffectShape } from './effect-fields';

export const FORGE_DERIVED_FIELDS: Readonly<Record<string, ForgeEffectShape>> = {
  counterSpell: { '': 'spellSelection' },
};
