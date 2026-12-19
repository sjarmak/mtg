/**
 * A seeded bot game for the rule Prophet of Kruphix adds: the controller's creatures and lands untap
 * during every other player's untap step. A throw in the turn loop or a bot policy fails every game,
 * and the event check shows the rule really untapped permanents on the opponent's turn.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import { eventsOfType } from '@mtg/kernel';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const SEER = parseCard({
  kind: 'creature',
  id: 'tst-night-seer',
  name: 'Night Seer',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 810 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Human'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'staticPlayerRule',
      players: 'controller',
      rule: 'untapCreaturesAndLandsDuringEachOtherPlayersUntapStep',
    },
  ],
});

const VANILLA = parseCard({
  kind: 'creature',
  id: 'tst-day-seer',
  name: 'Day Seer',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 812 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Human'],
  power: 2,
  toughness: 2,
});

function deck(creature: Card): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 23; slot += 1) cards.push(creature);
  const plains = basicLand('Plains', 'TST', 811);
  for (let slot = 0; slot < 17; slot += 1) cards.push(plains);
  return { name: 'Night Seers', cards };
}

function play(index: number, creature: Card = SEER) {
  const runSeed = 'untap-rule/seer';
  return playSimGame({
    index,
    seed: gameSeed(runSeed, index),
    decks: [deck(creature), FIXTURE_DECK_RW],
    agents: [
      createBot(greedySpec('greedy-a'), agentSeed(runSeed, index, 0), 0),
      createBot(greedySpec('greedy-b'), agentSeed(runSeed, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: null,
    collectEvents: true,
  });
}

describe("a creature that untaps its controller's board on every other turn, in seeded bot games", () => {
  it('untaps more permanents than the same deck without the rule, over the same eight seeds', () => {
    const untapsBy = (creature: Card): number => {
      let total = 0;
      for (let index = 0; index < 8; index += 1) {
        const outcome = play(index, creature);
        expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
          outcome.reason,
        );
        total += eventsOfType(outcome.events ?? [], 'permanentUntapped').length;
      }
      return total;
    };
    expect(untapsBy(SEER)).toBeGreaterThan(untapsBy(VANILLA));
  });

  it('replays identically at the same seed', () => {
    expect(play(0)).toEqual(play(0));
  });
});
