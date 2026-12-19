import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { CardInput } from '@mtg/dsl';
import { hasKeyword, scenario } from '@mtg/kernel';
import { artifact, creature } from './cards';
import { oidOf } from './helpers';

const THOPTER_ENGINEER = parseCard({
  kind: 'creature',
  id: 'ori-thopter-engineer',
  name: 'Thopter Engineer',
  rarity: 'uncommon',
  set: { code: 'ORI', collectorNumber: 165 },
  colors: ['R'],
  manaCost: { generic: 2, R: 1 },
  subtypes: ['Human', 'Artificer'],
  power: 1,
  toughness: 3,
  abilities: [
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: null,
      filter: { allCardTypes: ['artifact', 'creature'] },
      printedReminder: true,
      modification: { kind: 'grantKeyword', keyword: 'haste' },
    },
  ],
} as unknown as CardInput);

describe('Thopter Engineer', () => {
  const start = scenario({
    seed: 'artifact-creature-static/engineer',
    battlefield: [
      { card: THOPTER_ENGINEER, controller: 0 },
      { card: creature('Clockwork Beast', 2, 2, { artifact: true }), controller: 0 },
      { card: creature('Silvercoat Lion', 2, 2), controller: 0 },
      { card: artifact('Millstone'), controller: 0 },
      { card: creature('Enemy Golem', 3, 3, { artifact: true }), controller: 1 },
    ],
  });
  const has = (name: string): boolean => hasKeyword(start.state, oidOf(start.state, name), 'haste');

  it('gives haste to your artifact creatures', () => {
    expect(has('Clockwork Beast')).toBe(true);
  });

  it('gives nothing to a nonartifact creature, a noncreature artifact, or the Engineer itself', () => {
    expect(has('Silvercoat Lion')).toBe(false);
    expect(has('Millstone')).toBe(false);
    expect(has('Thopter Engineer')).toBe(false);
  });

  it("gives nothing to an opponent's artifact creature", () => {
    expect(has('Enemy Golem')).toBe(false);
  });
});
