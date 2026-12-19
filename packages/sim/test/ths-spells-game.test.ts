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
import { augury } from '../../dsl/test/steam-augury.test';
import { rage } from '../../dsl/test/rage-of-purphoros.test';

const RUN_SEED = 'ths/spells';
const GAMES = 12;

function bear(): Card {
  const input: CardInput = {
    kind: 'creature',
    id: 'tst-spell-bear',
    name: 'Spell Bear',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 651 },
    manaCost: { generic: 1, R: 1 },
    colors: ['R'],
    power: 2,
    toughness: 2,
  };
  return parseCard(input);
}

function spellDeck(): DeckList {
  const cards: Card[] = [];
  const piles = parseCard(augury());
  const burn = parseCard(rage());
  const body = bear();
  for (let slot = 0; slot < 6; slot += 1) cards.push(piles);
  for (let slot = 0; slot < 6; slot += 1) cards.push(burn);
  for (let slot = 0; slot < 11; slot += 1) cards.push(body);
  const island = basicLand('Island', 'TST', 652);
  const mountain = basicLand('Mountain', 'TST', 653);
  for (let slot = 0; slot < 8; slot += 1) cards.push(island, mountain);
  return { name: 'Ths Spells', cards };
}

const DECKS: readonly [DeckList, DeckList] = [spellDeck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(randomSpec('random-spells'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: {
      runSeed: RUN_SEED,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['random-spells', 'greedy-rw'],
    },
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

const cast = (outcome: GameOutcome) =>
  (outcome.log?.turns ?? []).reduce((total, turn) => total + turn.user.instants_sorceries_cast, 0);

describe('Steam Augury and Rage of Purphoros in seeded games', () => {
  it('plays every game to a real result, with the spells cast', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      expect(outcome.turns).toBeGreaterThan(0);
    }
    expect(OUTCOMES.filter((outcome) => cast(outcome) > 0).length).toBeGreaterThan(0);
  });

  it('replays identically at the same seed', () => {
    for (let index = 0; index < GAMES; index += 3) expect(play(index)).toEqual(OUTCOMES[index]);
  });
});
