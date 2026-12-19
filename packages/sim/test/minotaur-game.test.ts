import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, mana, parseCard } from '@mtg/dsl';
import type { DeckList, GameEvent } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const RUN_SEED = 'minotaur/ragemonger-kragma';
const GAMES = 12;

const BASE = { rarity: 'common', set: { code: 'TST', collectorNumber: 690 } };

const RAGEMONGER = parseCard({
  ...BASE,
  kind: 'creature',
  id: 'tst-ragemonger',
  name: 'Ragemonger',
  manaCost: mana({ generic: 1, B: 1, R: 1 }),
  colors: ['B', 'R'],
  subtypes: ['Minotaur', 'Shaman'],
  power: 2,
  toughness: 2,
  costReduction: { cardType: null, subtype: 'Minotaur', amount: 2, reducesColored: ['B', 'R'] },
});

const KRAGMA = parseCard({
  ...BASE,
  kind: 'creature',
  id: 'tst-kragma-butcher',
  name: 'Kragma Butcher',
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  subtypes: ['Minotaur', 'Warrior'],
  power: 2,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfBecomesUntapped',
      printedSourceReference: 'thisCreature',
      effects: [{ kind: 'pumpUntilEndOfTurn', power: 2, toughness: 0, target: { kind: 'selfCreature' } }],
    },
  ],
});

function minotaurDeck(): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 8; slot += 1) cards.push(RAGEMONGER, KRAGMA);
  for (let slot = 0; slot < 10; slot += 1) {
    cards.push(basicLand('Swamp', 'TST', 691), basicLand('Mountain', 'TST', 692));
  }
  return { name: 'Minotaurs', cards };
}

const DECKS: readonly [DeckList, DeckList] = [minotaurDeck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(greedySpec('greedy-minotaur'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    collectEvents: true,
    log: {
      runSeed: RUN_SEED,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['greedy-minotaur', 'greedy-rw'],
    },
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

const payments = (outcome: GameOutcome) =>
  (outcome.events ?? []).flatMap((event: GameEvent) =>
    event.type === 'manaPaid' && event.player === 0 ? [event.cost] : [],
  );

const triggers = (outcome: GameOutcome): number =>
  (outcome.log?.turns ?? []).reduce((total, turn) => total + turn.user.sim_triggers, 0);

describe('Ragemonger and Kragma Butcher in seeded games', () => {
  it('plays every game to a real result', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
    }
  });

  it('pays only the printed three mana or the colored-reduced price, never touching generic mana', () => {
    const all = OUTCOMES.flatMap(payments);
    expect(all.length).toBeGreaterThan(0);
    for (const cost of all) {
      expect(cost.generic).toBeGreaterThanOrEqual(1);
      const total = cost.generic + cost.W + cost.U + cost.B + cost.R + cost.G;
      expect(total).toBeGreaterThanOrEqual(1);
      expect(total).toBeLessThanOrEqual(3);
    }
  });

  it('casts a Minotaur for less than its printed price once Ragemonger is out', () => {
    const discounted = OUTCOMES.flatMap(payments).filter(
      (cost) => cost.B === 0 && cost.R === 0 && cost.generic >= 1 && cost.generic <= 2,
    );
    expect(discounted.length).toBeGreaterThan(0);
  });

  it('fires Kragma Butcher inspired trigger in some game', () => {
    expect(OUTCOMES.some((outcome) => triggers(outcome) > 0)).toBe(true);
  });

  it('replays identically at the same seed', () => {
    expect(play(0)).toEqual(OUTCOMES[0]);
  });
});
