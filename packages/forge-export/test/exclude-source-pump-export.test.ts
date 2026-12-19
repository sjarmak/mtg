import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';

function scriptOf(effect: object): string {
  const result = transpileCard(
    parseCard({
      kind: 'creature',
      id: 'tst-pump-giant',
      name: 'Pump Giant',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 5, W: 1 },
      colors: ['W'],
      power: 6,
      toughness: 6,
      subtypes: ['Giant'],
      abilities: [{ kind: 'triggered', condition: 'selfEnters', effects: [effect] }],
    } as unknown as CardInput),
  );
  if (!result.ok) throw new Error('transpile refused');
  return result.script.text;
}

const sweep = (extra: object = {}) => ({
  kind: 'pumpUntilEndOfTurn',
  power: 3,
  toughness: 3,
  target: { kind: 'noTarget' },
  scope: 'permanentsYouControl',
  scopeFilter: { cardTypes: ['creature'] },
  ...extra,
});

describe('PumpAll over the creatures you control', () => {
  it('writes the strictly-other selector when the source is excluded', () => {
    expect(scriptOf(sweep({ excludeSource: true }))).toContain(
      'DB$ PumpAll | ValidCards$ Creature.StrictlyOther+YouCtrl | NumAtt$ +3 | NumDef$ +3',
    );
  });

  it('keeps the inclusive selector for the including sweep', () => {
    const text = scriptOf(sweep());
    expect(text).toContain('ValidCards$ Creature.YouCtrl | NumAtt$ +3');
    expect(text).not.toContain('StrictlyOther');
  });
});
