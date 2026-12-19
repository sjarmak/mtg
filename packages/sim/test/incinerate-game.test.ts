import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import {
  FIXTURE_DECK_RW,
  agentSeed,
  createBot,
  gameSeed,
  greedySpec,
  playSimGame,
  randomSpec,
} from '@mtg/sim';
import { incinerate } from '../../dsl/test/incinerate.test';

const RUN_SEED = 'incinerate/regeneration';
const GAMES = 12;

function burnDeck(): DeckList {
  const cards: Card[] = [];
  const burn = parseCard(incinerate());
  for (let slot = 0; slot < 14; slot += 1) cards.push(burn);
  const mountain = basicLand('Mountain', 'TST', 681);
  for (let slot = 0; slot < 26; slot += 1) cards.push(mountain);
  return { name: 'Burn', cards };
}

const DECKS: readonly [DeckList, DeckList] = [burnDeck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(randomSpec('random-burn'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: {
      runSeed: RUN_SEED,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['random-burn', 'greedy-rw'],
    },
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

const cast = (outcome: GameOutcome) =>
  (outcome.log?.turns ?? []).reduce((total, turn) => total + turn.user.instants_sorceries_cast, 0);

describe('Incinerate in seeded games', () => {
  it('plays every game to a real result, with the spell cast', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
    }
    expect(OUTCOMES.filter((outcome) => cast(outcome) > 0).length).toBeGreaterThan(0);
  });

  it('replays identically at the same seed', () => {
    for (let index = 0; index < GAMES; index += 4) expect(play(index)).toEqual(OUTCOMES[index]);
  });
});
