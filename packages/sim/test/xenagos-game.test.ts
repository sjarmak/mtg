import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const RUN_SEED = 'activate/xenagos';
const GAMES = 12;

function walker(): Card {
  const input: CardInput = {
    kind: 'planeswalker',
    id: 'tst-xenagos-probe',
    name: 'Xenagos Probe',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 650 },
    manaCost: { generic: 1 },
    colors: [],
    supertypes: ['legendary'],
    subtypes: ['Xenagos'],
    startingLoyalty: 4,
    abilities: [
      {
        kind: 'activated',
        loyaltyCost: 0,
        cost: { mana: {} },
        effects: [
          { kind: 'exileTopCardsPutOntoBattlefield', count: 3, filter: { cardTypes: ['creature', 'land'] } },
        ],
      },
      {
        kind: 'activated',
        loyaltyCost: 1,
        cost: { mana: {} },
        effects: [
          {
            kind: 'addMana',
            produces: ['R', 'G'],
            distribution: 'anyCombinationOfColors',
            amount: { kind: 'countMatching', filter: { cardTypes: ['creature'] } },
          },
        ],
      },
    ],
  };
  return parseCard(input);
}

function xenagosDeck(): DeckList {
  const cards: Card[] = [];
  const probe = walker();
  for (let slot = 0; slot < 6; slot += 1) cards.push(probe);
  const body = parseCard({
    kind: 'creature',
    id: 'tst-xenagos-body',
    name: 'Xenagos Body',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 652 },
    manaCost: { generic: 2 },
    power: 2,
    toughness: 2,
  } as CardInput);
  for (let slot = 0; slot < 14; slot += 1) cards.push(body);
  const plains = basicLand('Plains', 'TST', 651);
  for (let slot = 0; slot < 20; slot += 1) cards.push(plains);
  return { name: 'Xenagos Activations', cards };
}

const DECKS: readonly [DeckList, DeckList] = [xenagosDeck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(greedySpec('greedy-xenagos'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    collectEvents: true,
    log: {
      runSeed: RUN_SEED,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['greedy-xenagos', 'greedy-rw'],
    },
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

describe('a Xenagos-style walker in a seeded game', () => {
  it('plays every game to a real result', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      expect(outcome.turns).toBeGreaterThan(0);
    }
  });

  it('activates the exile ability and exiles cards from the library afterwards, in most games', () => {
    const exiling = OUTCOMES.filter((outcome) => {
      const events = outcome.events ?? [];
      const first = events.findIndex((event) => event.type === 'abilityActivated' && event.index === 0);
      return (
        first >= 0 &&
        events
          .slice(first + 1)
          .some((event) => event.type === 'zoneChanged' && event.from === 'library' && event.to === 'exile')
      );
    });
    expect(exiling.length).toBeGreaterThan(GAMES / 2);
  });

  it('activates the color-combination mana ability in at least one game', () => {
    const mana = OUTCOMES.filter((outcome) =>
      (outcome.events ?? []).some((event) => event.type === 'abilityActivated' && event.index === 1),
    );
    expect(mana.length).toBeGreaterThan(0);
  });

  it('puts an exiled card onto the battlefield in at least one game', () => {
    const moved = OUTCOMES.some((outcome) =>
      (outcome.events ?? []).some(
        (event) => event.type === 'zoneChanged' && event.from === 'exile' && event.to === 'battlefield',
      ),
    );
    expect(moved).toBe(true);
  });

  it('replays identically at the same seed', () => {
    expect(play(0)).toEqual(OUTCOMES[0]);
  });
});
