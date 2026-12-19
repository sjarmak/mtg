import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { mustTranspile, spell } from './helpers';

describe('empty-library win Forge export', () => {
  it('exports the exact controller draw replacement and unconditional replacement action', () => {
    const card = parseCard({
      kind: 'enchantment',
      id: 'empty-library-rule',
      name: 'Empty Library Rule',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 100 },
      manaCost: { U: 3 },
      colors: ['U'],
      abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: 'winInsteadOfEmptyLibraryDraw' }],
    });
    const script = mustTranspile(card);
    expect(script).toContain(
      'R:Event$ Draw | ActiveZones$ Battlefield | ValidPlayer$ You | IsPresent$ Card.YouOwn | PresentZone$ Library | PresentCompare$ EQ0 | ReplaceWith$ Win | Description$ If you would draw a card while your library has no cards in it, you win the game instead.',
    );
    expect(script).toContain('SVar:Win:DB$ WinsGame | Defined$ You');
    expect(script).not.toContain('ConditionCheckSVar');
  });

  it('keeps the library-empty condition on the win after the preceding draw', () => {
    const script = mustTranspile(
      spell('Conditional Library Win', [
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
        { kind: 'winGame', onlyIfLibraryEmpty: true },
      ]),
    );
    expect(script).toMatch(/A:SP\$ Draw[^\n]*SubAbility\$ (\w+)/);
    expect(script).toContain(
      'DB$ WinsGame | Defined$ You | ConditionCheckSVar$ X | ConditionSVarCompare$ EQ0',
    );
    expect(script).toContain('SVar:X:Count$ValidLibrary Card.YouOwn');
    expect(script).toContain('Then if your library has no cards in it, you win the game.');
  });

  it('preserves fieldless winGame without adding a library condition', () => {
    const script = mustTranspile(spell('Unconditional Win', [{ kind: 'winGame' }]));
    expect(script).toContain('A:SP$ WinsGame | Defined$ You | SpellDescription$ You win the game.');
    expect(script).not.toContain('ConditionCheckSVar');
    expect(script).not.toContain('Count$ValidLibrary');
  });
});
