import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';
import { CYCLOPS } from '../../dsl/test/cyclops-gladiator.test';

const RUN_SEED = 'cyclops/bite-back';
const GAMES = 12;

function cyclopsDeck(): DeckList {
  const cards: Card[] = [];
  const gladiator = parseCard(CYCLOPS);
  for (let slot = 0; slot < 16; slot += 1) cards.push(gladiator);
  const mountain = basicLand('Mountain', 'TST', 661);
  for (let slot = 0; slot < 20; slot += 1) cards.push(mountain);
  return { name: 'Cyclops Gladiators', cards };
}

const DECKS: readonly [DeckList, DeckList] = [cyclopsDeck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(greedySpec('greedy-cyclops'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: {
      runSeed: RUN_SEED,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['greedy-cyclops', 'greedy-rw'],
    },
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

const triggers = (outcome: GameOutcome): number =>
  (outcome.log?.turns ?? []).reduce((total, turn) => total + turn.user.sim_triggers, 0);

const BITTEN = OUTCOMES.flatMap((outcome, index) => (triggers(outcome) > 0 ? [index] : []));

describe('Cyclops Gladiator in a seeded game', () => {
  it('plays every game to a real result', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      expect(outcome.turns).toBeGreaterThan(0);
    }
  });

  it('attacks and fires its bite-back trigger in some game', () => {
    expect(BITTEN.length).toBeGreaterThan(0);
  });

  it('replays identically at the same seed', () => {
    for (const index of [0, ...BITTEN]) expect(play(index)).toEqual(OUTCOMES[index]);
  });
});
