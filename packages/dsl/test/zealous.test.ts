import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

const card = (): CardInput =>
  ({
    kind: 'creature',
    id: 'zealous-conscripts-probe',
    name: 'Zealous Conscripts',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 4, R: 1 },
    colors: ['R'],
    subtypes: ['Human', 'Warrior'],
    keywords: ['haste'],
    power: 3,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          { kind: 'gainControlUntilEndOfTurn', target: { kind: 'targetPermanent' } },
          { kind: 'untapPermanent', target: { kind: 'thatCreature' } },
          { kind: 'grantKeywordUntilEndOfTurn', target: { kind: 'thatCreature' }, keyword: 'haste' },
        ],
      },
    ],
  }) as unknown as CardInput;

describe('Zealous Conscripts', () => {
  it('accepts a permanent target for the temporary steal and its untap and haste riders', () => {
    const rendered = renderOracleText(parseCard(card()));
    expect(rendered).toContain('gain control of target permanent until end of turn.');
    expect(rendered).toContain('Untap that permanent.');
    expect(rendered).toContain('It gains haste until end of turn.');
  });
});
