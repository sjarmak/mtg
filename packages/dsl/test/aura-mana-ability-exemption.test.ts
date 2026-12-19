import { expect, it } from 'vitest';
import { parseCard, renderOracleText } from '@mtg/dsl';

const base = {
  kind: 'enchantment',
  id: 'test-fetters-render',
  name: 'Test Fetters',
  set: { code: 'TST', collectorNumber: 1 },
  rarity: 'common',
  manaCost: { generic: 3, W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
} as const;

function render(exceptManaAbilities: boolean) {
  return renderOracleText(
    parseCard({
      ...base,
      aura: {
        enchant: 'permanent',
        modifications: [
          { kind: 'cantAttack' },
          { kind: 'cantBlock' },
          { kind: 'cantActivateAbilities', ...(exceptManaAbilities && { exceptManaAbilities: true }) },
        ],
      },
    }),
  );
}

it('prints the mana-ability exception only when the Aura carries it', () => {
  expect(render(true)).toBe(
    "Enchant permanent\nEnchanted permanent can't attack or block, and its activated abilities can't be activated unless they're mana abilities.",
  );
  expect(render(false)).toBe(
    "Enchant permanent\nEnchanted permanent can't attack or block, and its activated abilities can't be activated.",
  );
});
