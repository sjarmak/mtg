import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '../src/index';

const creature = (modification: Record<string, unknown>) =>
  parseCard({
    kind: 'creature',
    id: 'tst-bait',
    name: 'Bait Probe',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, R: 1 },
    colors: ['R'],
    subtypes: ['Goblin'],
    power: 2,
    toughness: 2,
    abilities: [{ kind: 'static', scope: 'self', subtype: null, modification }],
  } as never);

describe('mustBeBlockedIfAble prints one of two exact sentences', () => {
  it('defaults to the Lure sentence', () => {
    expect(renderOracleText(creature({ kind: 'mustBeBlockedIfAble' }))).toBe(
      'All creatures able to block this creature do so.',
    );
  });

  it('prints "must be blocked if able" when the card says so', () => {
    expect(
      renderOracleText(creature({ kind: 'mustBeBlockedIfAble', printedSentence: 'mustBeBlocked' })),
    ).toBe('This creature must be blocked if able.');
  });
});
