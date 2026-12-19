import {
  KeywordAbilitySchema,
  KeywordSchema,
  abilityLineReminder,
  parseCard,
  renderOracleText,
} from '@mtg/dsl';
import { describe, expect, it } from 'vitest';

const LIVING_WEAPON_REMINDER =
  '(When this Equipment enters, create a 0/0 black Phyrexian Germ creature token, then attach this to it.)';

const EQUIP = {
  kind: 'activated',
  cost: { mana: { generic: 5 } },
  attach: { modifications: [{ kind: 'statBonus', power: 4, toughness: 4 }] },
  effects: [],
};

function equipment(extra: Record<string, unknown>) {
  return parseCard({
    kind: 'artifact',
    id: 'living-weapon-fixture',
    name: 'Fixture Skull',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 5 },
    subtypes: ['Equipment'],
    abilities: [EQUIP],
    ...extra,
  } as never);
}

describe('Living weapon', () => {
  it('prints the keyword line with the Oracle reminder text', () => {
    const card = equipment({
      keywordAbilities: [{ kind: 'livingWeapon' }],
      printedKeywordReminders: ['livingWeapon'],
    });
    expect(renderOracleText(card).split('\n')[0]).toBe(`Living weapon ${LIVING_WEAPON_REMINDER}`);
  });

  it('carries the reminder word for word', () => {
    expect(abilityLineReminder('Living weapon')?.gloss).toBe(LIVING_WEAPON_REMINDER);
  });

  it('stays out of the model-visible flat keyword vocabulary', () => {
    expect(KeywordAbilitySchema.safeParse({ kind: 'livingWeapon' }).success).toBe(true);
    expect(KeywordSchema.safeParse('livingWeapon').success).toBe(false);
  });

  it('is legal only on an Equipment that can attach', () => {
    expect(() => equipment({ keywordAbilities: [{ kind: 'livingWeapon' }] })).not.toThrow();
    expect(() => equipment({ keywordAbilities: [{ kind: 'livingWeapon' }], abilities: [] })).toThrow();
    expect(() => equipment({ keywordAbilities: [{ kind: 'livingWeapon' }], subtypes: [] })).toThrow();
    expect(() =>
      parseCard({
        kind: 'creature',
        id: 'living-weapon-creature',
        name: 'Fixture Bear',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 2 },
        manaCost: { generic: 2 },
        colors: [],
        power: 2,
        toughness: 2,
        keywordAbilities: [{ kind: 'livingWeapon' }],
      } as never),
    ).toThrow();
  });
});

describe('attachSource', () => {
  const enters = (target: unknown) => ({
    kind: 'triggered',
    condition: 'selfEnters',
    effects: [{ kind: 'attachSource', target }],
  });

  it('prints as an attach clause on an entering Equipment', () => {
    const card = equipment({ abilities: [enters({ kind: 'targetCreatureYouControl' }), EQUIP] });
    expect(renderOracleText(card)).toContain('attach it to target creature you control');
  });

  it('is refused outside an Equipment', () => {
    expect(() =>
      parseCard({
        kind: 'creature',
        id: 'attach-source-creature',
        name: 'Fixture Wolf',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 3 },
        manaCost: { generic: 2 },
        colors: [],
        power: 2,
        toughness: 2,
        abilities: [enters({ kind: 'targetCreatureYouControl' })],
      } as never),
    ).toThrow();
  });
});
