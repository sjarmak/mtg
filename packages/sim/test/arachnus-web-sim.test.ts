import { BASIC_LANDS, parseCard, type Card } from '@mtg/dsl';
import { aggregateFingerprint, greedySpec, runMatchSerial } from '@mtg/sim';
import { describe, expect, it } from 'vitest';

const ARACHNUS_WEB: Card = parseCard({
  kind: 'enchantment',
  id: 'sim-m12-arachnus-web',
  name: 'Arachnus Web',
  rarity: 'common',
  set: { code: 'M12', collectorNumber: 163 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    printedModificationsBeforeAbilities: true,
    modifications: [{ kind: 'cantAttack' }, { kind: 'cantBlock' }, { kind: 'cantActivateAbilities' }],
  },
  abilities: [
    {
      kind: 'triggered',
      condition: 'beginningOfEndStep',
      interveningIf: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
      effects: [{ kind: 'destroyPermanent', target: { kind: 'selfPermanent' } }],
      printedSourceReference: 'thisAura',
    },
  ],
} as never);

const GIANT_GROWTH: Card = parseCard({
  kind: 'instant',
  id: 'sim-m12-giant-growth',
  name: 'Giant Growth',
  rarity: 'common',
  set: { code: 'M12', collectorNumber: 173 },
  manaCost: { G: 1 },
  colors: ['G'],
  effects: [{ kind: 'pumpUntilEndOfTurn', power: 3, toughness: 3, target: { kind: 'targetCreature' } }],
} as never);

const CENTAUR_COURSER: Card = parseCard({
  kind: 'creature',
  id: 'sim-m12-centaur-courser',
  name: 'Centaur Courser',
  rarity: 'common',
  set: { code: 'M12', collectorNumber: 168 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  subtypes: ['Centaur', 'Warrior'],
  power: 3,
  toughness: 3,
} as never);

const RUNECLAW_BEAR: Card = parseCard({
  kind: 'creature',
  id: 'sim-m12-runeclaw-bear',
  name: 'Runeclaw Bear',
  rarity: 'common',
  set: { code: 'M12', collectorNumber: 193 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  subtypes: ['Bear'],
  power: 2,
  toughness: 2,
} as never);

const HILL_GIANT: Card = parseCard({
  kind: 'creature',
  id: 'sim-m12-hill-giant',
  name: 'Hill Giant',
  rarity: 'common',
  set: { code: 'M12', collectorNumber: 141 },
  manaCost: { generic: 3, G: 1 },
  colors: ['G'],
  subtypes: ['Giant'],
  power: 4,
  toughness: 4,
} as never);

function copies(card: Card, count: number): Card[] {
  return Array.from({ length: count }, () => card);
}

const FOREST = BASIC_LANDS[4]!;

const ARACHNUS_DECK = {
  name: 'Arachnus Web Test',
  cards: [
    ...copies(FOREST, 16),
    ...copies(ARACHNUS_WEB, 4),
    ...copies(GIANT_GROWTH, 4),
    ...copies(RUNECLAW_BEAR, 6),
    ...copies(CENTAUR_COURSER, 6),
    ...copies(HILL_GIANT, 4),
  ],
};

describe('seeded bot match with Arachnus Web (#461)', () => {
  it('completes cleanly and reproduces deterministically under the same seed', () => {
    const spec = {
      runSeed: 'arachnus-web-461',
      games: 4,
      decks: [ARACHNUS_DECK, ARACHNUS_DECK] as const,
      bots: [greedySpec('greedy-a'), greedySpec('greedy-b')] as const,
      collectLogs: true,
    };

    const first = runMatchSerial(spec);
    const second = runMatchSerial(spec);

    expect(first.outcomes).toHaveLength(4);
    expect(first.outcomes.every((outcome) => outcome.turns > 0)).toBe(true);
    expect(aggregateFingerprint(first.aggregate)).toBe(aggregateFingerprint(second.aggregate));
    expect(first.outcomes).toEqual(second.outcomes);
  });
});
