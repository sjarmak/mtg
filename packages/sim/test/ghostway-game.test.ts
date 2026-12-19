import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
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
import { ghostway } from '../../dsl/test/ghostway.test';

const RUN_SEED = 'ghostway/blink';
const GAMES = 12;

function bear(): Card {
  const input: CardInput = {
    kind: 'creature',
    id: 'tst-ghost-bear',
    name: 'Ghost Bear',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 641 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    power: 2,
    toughness: 2,
  };
  return parseCard(input);
}

function blinkDeck(): DeckList {
  const cards: Card[] = [];
  const spell = parseCard(ghostway());
  const body = bear();
  for (let slot = 0; slot < 8; slot += 1) cards.push(spell);
  for (let slot = 0; slot < 15; slot += 1) cards.push(body);
  const plains = basicLand('Plains', 'TST', 642);
  for (let slot = 0; slot < 17; slot += 1) cards.push(plains);
  return { name: 'Ghostway Blink', cards };
}

const DECKS: readonly [DeckList, DeckList] = [blinkDeck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  const seed = gameSeed(RUN_SEED, index);
  return playSimGame({
    index,
    seed,
    decks: DECKS,
    agents: [
      createBot(randomSpec('random-blink'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: {
      runSeed: RUN_SEED,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['random-blink', 'greedy-rw'],
    },
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

const sum = (
  outcome: GameOutcome,
  pick: (turn: NonNullable<GameOutcome['log']>['turns'][number]) => number,
) => (outcome.log?.turns ?? []).reduce((total, turn) => total + pick(turn), 0);

const BLINKED = OUTCOMES.flatMap((outcome, index) =>
  sum(outcome, (turn) => turn.user.instants_sorceries_cast) > 0 &&
  sum(outcome, (turn) => turn.user.sim_triggers) > 0
    ? [index]
    : [],
);

describe('Ghostway in a seeded game', () => {
  it('plays every game to a real result', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      expect(outcome.turns).toBeGreaterThan(0);
    }
  });

  it('is cast by the bot and its delayed returns fire as triggers in some game', () => {
    expect(BLINKED.length).toBeGreaterThan(0);
  });

  it('replays identically at the same seed', () => {
    for (const index of [0, ...BLINKED]) expect(play(index)).toEqual(OUTCOMES[index]);
  });
});
