import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const RUN_SEED = 'olivia/vampire-lord';
const GAMES = 12;

const OLIVIA = parseCard({
  kind: 'creature',
  id: 'tst-olivia',
  name: 'Olivia Voldaren',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 651 },
  colors: ['B', 'R'],
  manaCost: { generic: 2, B: 1, R: 1 },
  supertypes: ['legendary'],
  subtypes: ['Vampire'],
  power: 3,
  toughness: 3,
  keywords: ['flying'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, R: 1 } },
      effects: [
        { kind: 'dealDamage', amount: 1, target: { kind: 'targetCreature', excludeSource: true } },
        { kind: 'addSubtype', subtype: 'Vampire', target: { kind: 'thatCreature' } },
        { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
      ],
    },
    {
      kind: 'activated',
      cost: { mana: { generic: 3, B: 2 } },
      effects: [
        {
          kind: 'gainControl',
          duration: 'whileYouControlSource',
          target: { kind: 'targetCreature', filter: { subtypes: ['Vampire'] } },
        },
      ],
    },
  ],
});

function vampireDeck(): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 14; slot += 1) cards.push(OLIVIA);
  const swamp = basicLand('Swamp', 'TST', 652);
  const mountain = basicLand('Mountain', 'TST', 653);
  for (let slot = 0; slot < 10; slot += 1) cards.push(swamp);
  for (let slot = 0; slot < 12; slot += 1) cards.push(mountain);
  return { name: 'Vampire Lord', cards };
}

const DECKS: readonly [DeckList, DeckList] = [vampireDeck(), FIXTURE_DECK_RW];

function play(index: number): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: DECKS,
    agents: [
      createBot(greedySpec('greedy-lord'), agentSeed(RUN_SEED, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: {
      runSeed: RUN_SEED,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['greedy-lord', 'greedy-rw'],
    },
  });
}

const OUTCOMES: readonly GameOutcome[] = Array.from({ length: GAMES }, (_ignored, index) => play(index));

const activations = (outcome: GameOutcome): number =>
  (outcome.log?.turns ?? []).reduce((total, turn) => total + turn.user.abilities, 0);

const ACTIVATED = OUTCOMES.flatMap((outcome, index) => (activations(outcome) > 0 ? [index] : []));

describe('Olivia Voldaren in a seeded game', () => {
  it('plays every game to a real result', () => {
    for (const outcome of OUTCOMES) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      expect(outcome.turns).toBeGreaterThan(0);
    }
  });

  it('has a bot activate her abilities in some game', () => {
    expect(ACTIVATED.length).toBeGreaterThan(0);
  });

  it('replays identically at the same seed', () => {
    for (const index of [0, ...ACTIVATED]) expect(play(index)).toEqual(OUTCOMES[index]);
  });
});
