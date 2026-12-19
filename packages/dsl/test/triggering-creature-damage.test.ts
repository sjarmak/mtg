/** `sourceIsTriggeringCreature` (Warstorm Surge): printed text and where it is legal. */
import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { TRIGGERING_CREATURE_CONDITIONS, parseCard, renderOracleText, safeParseCard } from '../src/index';

const DAMAGE = {
  kind: 'dealDamage',
  amount: { kind: 'triggeringCreaturePower' },
  target: { kind: 'anyTarget' },
  sourceIsTriggeringCreature: true,
};

function surge(condition = 'controlledCreatureEnters', effect: unknown = DAMAGE): CardInput {
  return {
    kind: 'enchantment',
    id: 'm12-warstorm-surge',
    name: 'Warstorm Surge',
    rarity: 'rare',
    set: { code: 'M12', collectorNumber: 1 },
    manaCost: { generic: 5, R: 1 },
    colors: ['R'],
    abilities: [{ kind: 'triggered', condition, effects: [effect] }],
  } as unknown as CardInput;
}

function violationsOf(input: CardInput): readonly string[] {
  const parsed = safeParseCard(input);
  return parsed.ok ? [] : parsed.violations.map((violation) => `${violation.code} ${violation.path}`);
}

describe('sourceIsTriggeringCreature', () => {
  it('renders the printed Oracle text exactly', () => {
    expect(renderOracleText(parseCard(surge()))).toBe(
      'Whenever a creature you control enters, it deals damage equal to its power to any target.',
    );
  });

  it('is legal where the entering creature is retained', () => {
    expect(TRIGGERING_CREATURE_CONDITIONS).toContain('controlledCreatureEnters');
    expect(violationsOf(surge())).toEqual([]);
  });

  it('is refused on a trigger that retains no creature, on a spell, and on an activation', () => {
    expect(violationsOf(surge('beginningOfYourUpkeep', { ...DAMAGE, amount: 3 }))).not.toEqual([]);
    const spell = {
      kind: 'sorcery',
      id: 'tst-triggering-damage-spell',
      name: 'Triggering Spell',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 2, R: 1 },
      colors: ['R'],
      effects: [{ ...DAMAGE, amount: 3 }],
    } as unknown as CardInput;
    expect(violationsOf(spell)).toContainEqual(expect.stringContaining('EFFECT_ILLEGAL_ON_CARD_TYPE'));
    const activated = {
      kind: 'enchantment',
      id: 'tst-triggering-damage-activation',
      name: 'Triggering Activation',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 2, R: 1 },
      colors: ['R'],
      abilities: [{ kind: 'activated', cost: { mana: { generic: 1 } }, effects: [{ ...DAMAGE, amount: 3 }] }],
    } as unknown as CardInput;
    expect(violationsOf(activated)).toContainEqual(expect.stringContaining('EFFECT_ILLEGAL_ON_CARD_TYPE'));
  });

  it('is refused beside a sweep or a division', () => {
    expect(violationsOf(surge('controlledCreatureEnters', { ...DAMAGE, players: 'eachOpponent' }))).not.toEqual(
      [],
    );
  });
});
