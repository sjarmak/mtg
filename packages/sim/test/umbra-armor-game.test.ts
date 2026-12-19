import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';
import { creature } from './cards';

const RUN_SEED = 'umbra-armor/roe-batch';
const GAMES = 8;

const HYENA_UMBRA: Card = parseCard({
  kind: 'enchantment',
  id: 'sim-hyena-umbra',
  name: 'Hyena Umbra',
  rarity: 'common',
  set: { code: 'ROE', collectorNumber: 26 },
  manaCost: { W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [
      { kind: 'statBonus', power: 1, toughness: 1 },
      { kind: 'grantKeyword', keyword: 'firstStrike' },
    ],
    umbraArmor: true,
  },
  printedKeywordReminders: ['umbraArmor'],
} as never);

const ELAND_UMBRA: Card = parseCard({
  kind: 'enchantment',
  id: 'sim-eland-umbra',
  name: 'Eland Umbra',
  rarity: 'common',
  set: { code: 'ROE', collectorNumber: 19 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [{ kind: 'statBonus', power: 0, toughness: 4 }],
    umbraArmor: true,
  },
  printedKeywordReminders: ['umbraArmor'],
} as never);

const LION = creature('Silvercoat Lion', 2, 2);
const BEAR = creature('Runeclaw Bear', 2, 2);
const PLAINS = basicLand('Plains', 'ROE', 229);

function umbraDeck(): DeckList {
  const cards: Card[] = [];
  for (let i = 0; i < 6; i += 1) cards.push(HYENA_UMBRA);
  for (let i = 0; i < 4; i += 1) cards.push(ELAND_UMBRA);
  for (let i = 0; i < 7; i += 1) cards.push(LION);
  for (let i = 0; i < 7; i += 1) cards.push(BEAR);
  for (let i = 0; i < 16; i += 1) cards.push(PLAINS);
  return { name: 'Umbra Aggro', cards };
}

const DECKS: readonly [DeckList, DeckList] = [umbraDeck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(greedySpec('greedy-umbra'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    collectEvents: true,
    log: {
      runSeed: RUN_SEED,
      expansion: 'ROE',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['greedy-umbra', 'greedy-rw'],
    },
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

describe('Umbra armor in seeded bot games', () => {
  it('completes every seeded game cleanly and triggers Umbra armor destruction replacement', () => {
    let umbraSaves = 0;
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      umbraSaves += (outcome.events ?? []).filter(
        (event) =>
          event.type === 'replacementApplied' && event.event === 'destroy' && event.id.startsWith('umbra:'),
      ).length;
    }
    expect(umbraSaves).toBeGreaterThan(0);
  });

  it('replays identically at the same seed', () => {
    for (let index = 0; index < GAMES; index += 2) {
      expect(play(index)).toEqual(OUTCOMES[index]);
    }
  });
});
