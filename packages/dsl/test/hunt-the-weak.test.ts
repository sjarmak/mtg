import { describe, expect, it } from 'vitest';
import type { CardInput } from '../src/index';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const HUNT_THE_WEAK_ORACLE =
  "Put a +1/+1 counter on target creature you control. Then that creature fights target creature you don't control. (Each deals damage equal to its power to the other.)";

function hunt(effects: readonly object[]): CardInput {
  return {
    kind: 'sorcery',
    id: 'm14-hunt-the-weak',
    name: 'Hunt the Weak',
    rarity: 'common',
    set: { code: 'M14', collectorNumber: 179 },
    colors: ['G'],
    manaCost: { generic: 3, G: 1 },
    effects,
  } as unknown as CardInput;
}

const COUNTER = {
  kind: 'putCounters',
  counter: 'plusOnePlusOne',
  count: 1,
  target: { kind: 'targetCreatureYouControl' },
};
const FIGHT = {
  kind: 'fight',
  fighter: { kind: 'thatCreature' },
  target: { kind: 'targetCreatureYouDontControl' },
};

function codes(input: CardInput): string[] {
  const result = safeParseCard(input);
  return result.ok ? [] : result.violations.map((found) => found.code);
}

describe('a fight whose fighter is the creature an earlier effect chose', () => {
  it('prints Hunt the Weak exactly', () => {
    expect(renderOracleText(parseCard(hunt([COUNTER, FIGHT])))).toBe(HUNT_THE_WEAK_ORACLE);
  });

  it('refuses a back-reference with no earlier creature slot to read', () => {
    expect(codes(hunt([FIGHT]))).toContain('ILLEGAL_REFERENT_TARGET');
  });

  it('refuses a back-reference that two earlier slots could each name', () => {
    expect(codes(hunt([COUNTER, COUNTER, FIGHT]))).toContain('ILLEGAL_REFERENT_TARGET');
  });
});
