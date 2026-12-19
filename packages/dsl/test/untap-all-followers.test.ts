import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

const CREATURES = { scope: 'permanentsYouControl', scopeFilter: { cardTypes: ['creature'] } };

const spell = (name: string, effects: unknown[]): CardInput =>
  ({
    kind: 'instant',
    id: `${name.toLowerCase().replaceAll(' ', '-')}-probe`,
    name,
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, W: 1 },
    colors: ['W'],
    effects,
  }) as unknown as CardInput;

describe('scoped untap and its followers', () => {
  it('prints Flying Crane Technique: They gain flying and double strike until end of turn', () => {
    const card = parseCard(
      spell('Flying Crane Technique', [
        { kind: 'untapPermanent', target: { kind: 'noTarget' }, ...CREATURES },
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'flying',
          additionalKeywords: ['doubleStrike'],
          target: { kind: 'noTarget' },
          ...CREATURES,
        },
      ]),
    );
    expect(renderOracleText(card)).toBe(
      'Untap all creatures you control. They gain flying and double strike until end of turn.',
    );
  });

  it('keeps the subject when the grant names a different group than the untap', () => {
    const card = parseCard(
      spell('Different Groups', [
        { kind: 'untapPermanent', target: { kind: 'noTarget' }, ...CREATURES },
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'flying',
          target: { kind: 'noTarget' },
          scope: 'permanentsYouControl',
          scopeFilter: { cardTypes: ['creature'], keywords: ['reach'] },
        },
      ]),
    );
    expect(renderOracleText(card)).toContain('Creatures you control with reach gain flying');
  });

  it('prints Rally of Wings: Creatures you control with flying get +2/+2', () => {
    const card = parseCard(
      spell('Rally of Wings', [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 2,
          toughness: 2,
          target: { kind: 'noTarget' },
          scope: 'permanentsYouControl',
          scopeFilter: { cardTypes: ['creature'], keywords: ['flying'] },
        },
      ]),
    );
    expect(renderOracleText(card)).toBe('Creatures you control with flying get +2/+2 until end of turn.');
  });
});
