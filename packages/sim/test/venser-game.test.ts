import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const RUN_SEED = 'activate/venser';
const GAMES = 8;

function walker(): Card {
  const input: CardInput = {
    kind: 'planeswalker',
    id: 'tst-venser-probe',
    name: 'Venser Probe',
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 640 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    supertypes: ['legendary'],
    subtypes: ['Venser'],
    startingLoyalty: 3,
    abilities: [
      {
        kind: 'activated',
        loyaltyCost: 2,
        cost: { mana: {} },
        effects: [
          {
            kind: 'exileTarget',
            target: { kind: 'targetPermanentYouOwn' },
            returnAtNextEndStep: { under: 'controller' },
          },
        ],
      },
      {
        kind: 'activated',
        loyaltyCost: -1,
        cost: { mana: {} },
        effects: [{ kind: 'cantBeBlockedThisTurn', target: { kind: 'noTarget' }, allCreatures: true }],
      },
    ],
  };
  return parseCard(input);
}

function sprite(): Card {
  const input: CardInput = {
    kind: 'creature',
    id: 'tst-venser-sprite',
    name: 'Venser Sprite',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 642 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
    ],
  };
  return parseCard(input);
}

function venserDeck(): DeckList {
  const cards: Card[] = [];
  const probe = walker();
  for (let slot = 0; slot < 6; slot += 1) cards.push(probe);
  const body = sprite();
  for (let slot = 0; slot < 17; slot += 1) cards.push(body);
  const plains = basicLand('Plains', 'TST', 641);
  for (let slot = 0; slot < 17; slot += 1) cards.push(plains);
  return { name: 'Venser Activations', cards };
}

const DECKS: readonly [DeckList, DeckList] = [venserDeck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(greedySpec('greedy-venser'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    collectEvents: true,
    log: {
      runSeed: RUN_SEED,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['greedy-venser', 'greedy-rw'],
    },
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

describe('a Venser-style walker in a seeded game', () => {
  it('plays every game to a real result', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      expect(outcome.turns).toBeGreaterThan(0);
    }
  });

  it('activates the unblockable ability, and the opposing seat declares no block that turn', () => {
    let activations = 0;
    for (const outcome of OUTCOMES) {
      const events = outcome.events ?? [];
      events.forEach((event, at) => {
        if (event.type !== 'abilityActivated' || event.index !== 1) return;
        activations += 1;
        for (const later of events.slice(at + 1)) {
          if (later.type === 'turnBegan') break;
          if (later.type === 'blockersDeclared') expect(later.blocks).toEqual([]);
        }
      });
    }
    expect(activations).toBeGreaterThan(0);
  });

  it('activates the flicker on an enters-the-battlefield creature, which leaves and returns', () => {
    let flickers = 0;
    for (const outcome of OUTCOMES) {
      const events = outcome.events ?? [];
      events.forEach((event, at) => {
        if (event.type !== 'abilityActivated' || event.index !== 0) return;
        const target = event.targets[0];
        if (target?.kind !== 'permanent') return;
        const after = events.slice(at + 1);
        const left = after.findIndex(
          (candidate) =>
            candidate.type === 'zoneChanged' &&
            candidate.oid === target.oid &&
            candidate.from === 'battlefield' &&
            candidate.to === 'exile',
        );
        expect(left).toBeGreaterThanOrEqual(0);
        const back = after
          .slice(left + 1)
          .findIndex(
            (candidate) =>
              candidate.type === 'zoneChanged' &&
              candidate.oid === target.oid &&
              candidate.from === 'exile' &&
              candidate.to === 'battlefield',
          );
        expect(back).toBeGreaterThanOrEqual(0);
        flickers += 1;
      });
    }
    expect(flickers).toBeGreaterThan(0);
  });

  it('replays identically at the same seed', () => {
    expect(play(0)).toEqual(OUTCOMES[0]);
  });
});
