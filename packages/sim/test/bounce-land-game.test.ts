import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import { eventsOfType } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const RUN_SEED = 'bounce/selesnya';
const GAMES = 6;

function sanctuary(): Card {
  const input: CardInput = {
    kind: 'land',
    id: 'tst-bounce-sanctuary',
    name: 'Bounce Sanctuary',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 640 },
    colors: [],
    producesMana: [],
    entryReplacement: { kind: 'entersTapped' },
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: 0 }, tapSelf: true },
        effects: [{ kind: 'addMana', produces: ['G', 'W'], amount: 1, distribution: 'fixed' }],
      },
    ],
  };
  return parseCard(input);
}

function pairCreature(): Card {
  return parseCard({
    kind: 'creature',
    id: 'tst-pair-creature',
    name: 'Pair Creature',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 641 },
    manaCost: { G: 1, W: 1 },
    colors: ['G', 'W'],
    power: 2,
    toughness: 2,
  });
}

function bounceDeck(): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 23; slot += 1) cards.push(pairCreature());
  for (let slot = 0; slot < 17; slot += 1) cards.push(sanctuary());
  return { name: 'Bounce Lands', cards };
}

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: [bounceDeck(), FIXTURE_DECK_RW],
    agents: [
      createBot(greedySpec('greedy-bounce'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: null,
    collectEvents: true,
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

describe('a greedy bot with only bounce lands', () => {
  it('pays {G}{W} for its creatures by tapping one land for both pips', () => {
    for (const outcome of OUTCOMES) {
      const paid = eventsOfType(outcome.events ?? [], 'manaPaid').filter(
        (event) => event.player === 0 && event.cost.G === 1 && event.cost.W === 1,
      );
      expect(paid.length, `game ${String(outcome.index)}`).toBeGreaterThan(0);
    }
  });

  it('puts both pips from each tap into the pool at once', () => {
    for (const outcome of OUTCOMES) {
      const produced = eventsOfType(outcome.events ?? [], 'manaProduced').filter(
        (event) => event.player === 0,
      );
      const green = produced.filter((event) => event.color === 'G').length;
      const white = produced.filter((event) => event.color === 'W').length;
      expect(green, `game ${String(outcome.index)}`).toBe(white);
      expect(green).toBeGreaterThan(0);
    }
  });
});
