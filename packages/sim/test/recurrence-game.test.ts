import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const RUN_SEED = 'recurrence/persist';
const GAMES = 8;

function recurring(kind: 'persist' | 'undying'): Card {
  return parseCard({
    kind: 'creature',
    id: `tst-${kind}-body`,
    name: `Test ${kind} body`,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: kind === 'persist' ? 650 : 651 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    power: 2,
    toughness: 2,
    keywordAbilities: [{ kind }],
  });
}

function deckOf(kind: 'persist' | 'undying'): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 23; slot += 1) cards.push(recurring(kind));
  const plains = basicLand('Plains', 'TST', 652);
  for (let slot = 0; slot < 17; slot += 1) cards.push(plains);
  return { name: `Recurring ${kind}`, cards };
}

function play(kind: 'persist' | 'undying', index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: [deckOf(kind), FIXTURE_DECK_RW],
    agents: [
      createBot(greedySpec('greedy-recurring'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: null,
    collectEvents: true,
  });
}

describe.each(['persist', 'undying'] as const)('a bot playing %s creatures in the game loop', (kind) => {
  const outcomes = Array.from({ length: GAMES }, (_ignored, index) => play(kind, index));

  it('triggers it and returns the card to the battlefield after it dies', () => {
    let returned = 0;
    for (const outcome of outcomes) {
      const events = outcome.events ?? [];
      events.forEach((event, at) => {
        if (event.type !== 'abilityTriggered' || event.condition !== kind) return;
        const back = events
          .slice(at)
          .some((later) => later.type === 'permanentEntered' && later.oid === event.source);
        if (back) returned += 1;
      });
    }
    expect(returned).toBeGreaterThan(0);
  });

  it('finishes every game without an unanswered decision', () => {
    for (const outcome of outcomes) {
      expect(outcome.decisions, `game ${String(outcome.index)}`).toBeGreaterThan(0);
      expect(outcome.reason, `game ${String(outcome.index)}`).not.toBe('error');
    }
  });
});
