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

const RUN_SEED = 'land-quests/cards';
const GAMES = 16;

const EXPLORATION = parseCard({
  kind: 'enchantment',
  id: 'tst-game-exploration',
  name: 'Exploration',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 901 },
  manaCost: { R: 1, G: 1 },
  colors: ['R', 'G'],
  abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: 'playAdditionalLand' }],
} as unknown as CardInput);

const ORACLE = parseCard({
  kind: 'creature',
  id: 'tst-game-oracle',
  name: 'Oracle of Mul Daya',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 902 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  power: 2,
  toughness: 2,
  abilities: [
    { kind: 'staticPlayerRule', players: 'controller', rule: 'playAdditionalLand' },
    { kind: 'staticPlayerRule', players: 'controller', rule: 'playWithTopLibraryRevealed' },
    { kind: 'staticPlayerRule', players: 'controller', rule: 'playLandsFromTopOfLibrary' },
  ],
} as unknown as CardInput);

const KHALNI = parseCard({
  kind: 'enchantment',
  id: 'tst-game-khalni',
  name: 'Khalni Heart Expedition',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 903 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'controlledLandEnters',
      optional: true,
      effects: [{ kind: 'putCounters', counter: 'quest', count: 1, target: { kind: 'selfPermanent' } }],
    },
    {
      kind: 'activated',
      cost: { mana: {}, sacrificeSelf: true, removeCounter: { counter: 'quest', count: 3 } },
      effects: [
        {
          kind: 'searchLibrary',
          filter: { cardTypes: ['land'], supertypes: ['basic'] },
          count: 2,
          reveal: false,
          destination: 'battlefieldTapped',
        },
      ],
    },
  ],
} as unknown as CardInput);

function deck(): DeckList {
  const cards: Card[] = [];
  for (const card of [EXPLORATION, ORACLE, KHALNI]) for (let slot = 0; slot < 4; slot += 1) cards.push(card);
  const forest = basicLand('Forest', 'TST', 904);
  for (let slot = 0; slot < 28; slot += 1) cards.push(forest);
  return { name: 'Land tricks', cards };
}

const DECKS: readonly [DeckList, DeckList] = [deck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(randomSpec('random-land'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    collectEvents: true,
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

describe('Exploration, Oracle of Mul Daya and Khalni Heart Expedition in seeded games', () => {
  it('plays every game to a real result', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
    }
  });

  it('has the bot play two lands in a single turn in at least one game', () => {
    const doubled = OUTCOMES.some((outcome) => {
      let turn = -1;
      let played = 0;
      for (const event of outcome.events ?? []) {
        if (event.type === 'stepBegan' && event.turn !== turn) {
          turn = event.turn;
          played = 0;
        }
        if (event.type === 'landPlayed' && event.player === 0) {
          played += 1;
          if (played >= 2) return true;
        }
      }
      return false;
    });
    expect(doubled).toBe(true);
  });

  it('replays identically at the same seed', () => {
    for (let index = 0; index < GAMES; index += 4) expect(play(index)).toEqual(OUTCOMES[index]);
  });
});
