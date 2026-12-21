import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const RUN_SEED = 'damaged-by/dies';
const GAMES = 12;

function vampire(): Card {
  const input: CardInput = {
    kind: 'creature',
    id: 'tst-seeded-sengir',
    name: 'Seeded Vampire',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 640 },
    manaCost: { generic: 1, B: 1 },
    colors: ['B'],
    subtypes: ['Vampire'],
    power: 3,
    toughness: 5,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'dies',
          subject: { damagedBySourceThisTurn: true, filter: { cardTypes: ['creature'] } },
        },
        printedSourceReference: 'thisCreature',
        effects: [
          { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
        ],
      },
    ],
  };
  return parseCard(input);
}

function deck(): DeckList {
  const cards: Card[] = [];
  const card = vampire();
  for (let slot = 0; slot < 23; slot += 1) cards.push(card);
  const swamp = basicLand('Swamp', 'TST', 641);
  for (let slot = 0; slot < 17; slot += 1) cards.push(swamp);
  return { name: 'Damaged By Dies', cards };
}

const DECKS: readonly [DeckList, DeckList] = [deck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  const seed = gameSeed(RUN_SEED, index);
  return playSimGame({
    index,
    seed,
    decks: DECKS,
    agents: [
      createBot(greedySpec('greedy-vampire'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    collectEvents: true,
    log: {
      runSeed: RUN_SEED,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['greedy-vampire', 'greedy-rw'],
    },
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

describe('a damaged-by-this-source dies trigger in a seeded game', () => {
  it('plays every game to a real result', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
    }
  });

  it('fires for a damaged creature dying and puts a counter on the source', () => {
    const fires = OUTCOMES.flatMap((outcome) =>
      (outcome.events ?? []).filter(
        (event) => event.type === 'abilityTriggered' && event.condition === 'structured',
      ),
    );
    const counters = OUTCOMES.flatMap((outcome) =>
      (outcome.events ?? []).filter((event) => event.type === 'countersChanged'),
    );
    expect(fires.length).toBeGreaterThan(0);
    expect(counters.length).toBeGreaterThan(0);
  });

  it('replays identically at the same seed', () => {
    expect(play(0)).toEqual(OUTCOMES[0]);
  });
});
