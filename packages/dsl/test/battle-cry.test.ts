import { describe, expect, it } from 'vitest';
import { battleCryAbility, isBattleCryAbility, parseCard, renderOracleText, validateCard } from '@mtg/dsl';

const card = parseCard({
  kind: 'creature',
  id: 'tst-battle-cry',
  name: 'Test Crier',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2, R: 1 },
  colors: ['R'],
  subtypes: ['Human'],
  power: 2,
  toughness: 2,
  abilities: [battleCryAbility()],
  printedKeywordReminders: ['battleCry'],
} as never);

describe('battle cry (CR 702.91)', () => {
  it('validates and prints the keyword with its reminder', () => {
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      'Battle cry (Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn.)',
    );
  });

  it('recognizes only the exact envelope', () => {
    const ability = battleCryAbility();
    expect(isBattleCryAbility(ability)).toBe(true);
    expect(isBattleCryAbility({ ...ability, optional: true })).toBe(false);
  });
});
