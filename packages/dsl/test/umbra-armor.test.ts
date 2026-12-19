import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, validateCard } from '@mtg/dsl';

const hyenaUmbra = parseCard({
  kind: 'enchantment',
  id: 'roe-26-hyena-umbra',
  name: 'Hyena Umbra',
  rarity: 'common',
  set: { code: 'ROE', collectorNumber: 26 },
  manaCost: { W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [
      { kind: 'statBonus', power: 1, toughness: 1 },
      { kind: 'grantKeyword', keyword: 'firstStrike' },
    ],
    umbraArmor: true,
  },
  printedKeywordReminders: ['umbraArmor'],
} as never);

const bareUmbra = parseCard({
  kind: 'enchantment',
  id: 'tst-bare-umbra',
  name: 'Eland Umbra',
  rarity: 'common',
  set: { code: 'ROE', collectorNumber: 19 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [],
    umbraArmor: true,
  },
} as never);

describe('Umbra armor DSL modeling and Oracle rendering (CR 702.89)', () => {
  it('validates and renders exact reminded and bare Oracle text on an Aura', () => {
    expect(validateCard(hyenaUmbra)).toEqual([]);
    expect(renderOracleText(hyenaUmbra)).toBe(
      'Enchant creature\nEnchanted creature gets +1/+1 and has first strike.\nUmbra armor (If enchanted creature would be destroyed, instead remove all damage from it and destroy this Aura.)',
    );
    expect(validateCard(bareUmbra)).toEqual([]);
    expect(renderOracleText(bareUmbra)).toBe('Enchant creature\nUmbra armor');
  });

  it('refuses umbraArmor on non-Aura enchantments and non-enchantment cards', () => {
    const nonAuraEnchantment = safeParseCard({
      kind: 'enchantment',
      id: 'tst-non-aura',
      name: 'Pacifism',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { W: 1 },
      colors: ['W'],
      subtypes: [],
      aura: {
        enchant: 'creature',
        modifications: [],
        umbraArmor: true,
      },
    });
    expect(nonAuraEnchantment.ok).toBe(false);

    const creatureWithAura = safeParseCard({
      kind: 'creature',
      id: 'tst-creature-umbra',
      name: 'Runeclaw Bear',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      subtypes: ['Bear'],
      power: 2,
      toughness: 2,
      aura: {
        enchant: 'creature',
        modifications: [],
        umbraArmor: true,
      },
    });
    expect(creatureWithAura.ok).toBe(false);
  });
});
