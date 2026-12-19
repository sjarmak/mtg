import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import { eventsOfType } from '@mtg/kernel';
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

const RUN_SEED = 'deck-finishers/cards';
const GAMES = 12;

const SPELL_MASTERY = {
  kind: 'countComparison',
  comparison: 'GE',
  threshold: 2,
  count: {
    kind: 'filteredCount',
    zone: 'graveyard',
    whose: 'you',
    filter: { cardTypes: ['instant', 'sorcery'] },
  },
};

const SEND = parseCard({
  kind: 'instant',
  id: 'tst-game-send',
  name: 'Send to Sleep',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 801 },
  manaCost: { generic: 1, U: 1 },
  colors: ['U'],
  effects: [
    {
      kind: 'tapPermanent',
      target: { kind: 'targetCreature', count: 2 },
      doesNotUntap: true,
      doesNotUntapOnlyIf: { condition: SPELL_MASTERY, abilityWord: 'Spell mastery' },
    },
  ],
} as unknown as CardInput);

const FANGREN = parseCard({
  kind: 'creature',
  id: 'tst-game-fangren',
  name: 'Fangren Marauder',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 802 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'dies', subject: { filter: { cardTypes: ['artifact'] } } },
      optional: true,
      effects: [{ kind: 'gainLife', amount: 5, target: { kind: 'noTarget' } }],
    },
  ],
} as unknown as CardInput);

const SPINE = parseCard({
  kind: 'artifact',
  id: 'tst-game-spine',
  name: 'Spine of Ish Sah',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 803 },
  manaCost: { generic: 2 },
  colors: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetPermanent' } }],
    },
    {
      kind: 'triggered',
      condition: 'selfPutIntoGraveyardFromBattlefield',
      effects: [{ kind: 'returnDepartedSourceToOwnerHand' }],
    },
  ],
} as unknown as CardInput);

const KRASIS = parseCard({
  kind: 'creature',
  id: 'tst-game-krasis',
  name: 'Bounding Krasis',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 804 },
  manaCost: { generic: 1, U: 2 },
  colors: ['U'],
  power: 3,
  toughness: 3,
  keywordAbilities: [{ kind: 'flash' }],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'tapOrUntapPermanent', target: { kind: 'targetCreature' } }],
    },
  ],
} as unknown as CardInput);

function deck(): DeckList {
  const cards: Card[] = [];
  for (const card of [SEND, FANGREN, SPINE, KRASIS]) for (let slot = 0; slot < 4; slot += 1) cards.push(card);
  const island = basicLand('Island', 'TST', 805);
  for (let slot = 0; slot < 24; slot += 1) cards.push(island);
  return { name: 'Deck finishers', cards };
}

const DECKS: readonly [DeckList, DeckList] = [deck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(randomSpec('random-finishers'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    collectEvents: true,
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

describe('Send to Sleep, Fangren Marauder, Spine of Ish Sah and Bounding Krasis in seeded games', () => {
  it('plays every game to a real result', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
    }
  });

  it('has the bots cast spells from the deck in at least one game', () => {
    const casts = OUTCOMES.flatMap((outcome) =>
      eventsOfType(outcome.events ?? [], 'spellCast').filter((event) => event.player === 0),
    );
    expect(casts.length).toBeGreaterThan(0);
  });

  it('replays identically at the same seed', () => {
    for (let index = 0; index < GAMES; index += 4) expect(play(index)).toEqual(OUTCOMES[index]);
  });
});

const FILLER = parseCard({
  kind: 'sorcery',
  id: 'tst-game-filler',
  name: 'Spent Sorcery',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 806 },
  manaCost: { U: 1 },
  colors: ['U'],
  effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
} as unknown as CardInput);

const BEAR = parseCard({
  kind: 'creature',
  id: 'tst-game-bear',
  name: 'Hold Bear',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 807 },
  manaCost: { generic: 1, U: 1 },
  colors: ['U'],
  power: 2,
  toughness: 2,
} as unknown as CardInput);

function masteryDeck(mastery: boolean): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < (mastery ? 8 : 1); slot += 1) cards.push(SEND);
  for (let slot = 0; slot < 16; slot += 1) cards.push(mastery ? FILLER : BEAR);
  const island = basicLand('Island', 'TST', 805);
  while (cards.length < 40) cards.push(island);
  return { name: mastery ? 'Spell mastery' : 'No mastery', cards };
}

function playMastery(mastery: boolean, index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(`${RUN_SEED}/mastery-${String(mastery)}`, index),
    decks: [masteryDeck(mastery), FIXTURE_DECK_RW],
    agents: [
      createBot(greedySpec('greedy-mastery'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    collectEvents: true,
  });
}

const MASTERY_GAMES = 40;

function heldUntaps(mastery: boolean): number {
  return Array.from({ length: MASTERY_GAMES }, (_ignored, index) => playMastery(mastery, index)).reduce(
    (sum, outcome) => sum + eventsOfType(outcome.events ?? [], 'untapSkipped').length,
    0,
  );
}

describe("Send to Sleep's Spell mastery hold in seeded games", () => {
  it('holds tapped creatures through an untap step in games where two instants or sorceries are in the graveyard', () => {
    expect(heldUntaps(true)).toBeGreaterThan(0);
  }, 120_000);

  it('never holds one in games that can never reach two instants or sorceries', () => {
    expect(heldUntaps(false)).toBe(0);
  }, 120_000);
});
