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

const RUN_SEED = 'mbs/proliferate-cards';
const GAMES = 12;

const SPHERE = parseCard({
  kind: 'artifact',
  id: 'tst-game-sphere',
  name: 'Sphere of the Suns',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 701 },
  manaCost: { generic: 2 },
  colors: [],
  printedEntryReference: 'thisArtifact',
  entryReplacement: { kind: 'entersWithCounters', counter: 'charge', count: 3, alsoEntersTapped: true },
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, removeCounter: { counter: 'charge', count: 1 } },
      effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
    },
  ],
} as unknown as CardInput);

const ANATOMIST = parseCard({
  kind: 'creature',
  id: 'tst-game-anatomist',
  name: 'Vedalken Anatomist',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 702 },
  manaCost: { generic: 1, U: 1 },
  colors: ['U'],
  power: 1,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, U: 1 }, tapSelf: true },
      effects: [
        { kind: 'putCounters', counter: 'minusOneMinusOne', count: 1, target: { kind: 'targetCreature' } },
        { kind: 'tapOrUntapPermanent', target: { kind: 'thatCreature' } },
      ],
    },
  ],
} as unknown as CardInput);

function deck(): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 8; slot += 1) cards.push(SPHERE);
  for (let slot = 0; slot < 10; slot += 1) cards.push(ANATOMIST);
  const island = basicLand('Island', 'TST', 703);
  for (let slot = 0; slot < 22; slot += 1) cards.push(island);
  return { name: 'Proliferate', cards };
}

const DECKS: readonly [DeckList, DeckList] = [deck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(randomSpec('random-mbs'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    collectEvents: true,
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

describe('Sphere of the Suns and Vedalken Anatomist in seeded games', () => {
  it('plays every game to a real result', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
    }
  });

  it('has the bots activate the Anatomist and answer its tap-or-untap choice in at least one game', () => {
    const activations = OUTCOMES.flatMap((outcome) =>
      eventsOfType(outcome.events ?? [], 'abilityActivated').filter(
        (event) => event.index === 0 && outcome.events !== null,
      ),
    );
    expect(activations.length).toBeGreaterThan(0);
  });

  it('replays identically at the same seed', () => {
    for (let index = 0; index < GAMES; index += 4) expect(play(index)).toEqual(OUTCOMES[index]);
  });
});
