/**
 * Seeded bot games that cast the sultai-delve cards' new effect kinds through the real game loop:
 * an {X} activation that also exiles X graveyard cards for -X/-X, and a mill trigger whose payoff
 * fires on creature cards put into the controller's graveyard from the library.
 * A throw in a bot policy (the way chosen-color protection once did) fails every game here.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const FIEND = parseCard({
  kind: 'creature',
  id: 'tst-pit-demon',
  name: 'Pit Demon',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 640 },
  manaCost: { generic: 1, B: 1 },
  colors: ['B'],
  subtypes: ['Demon'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { hasX: true }, tapSelf: true, exileFromGraveyard: { count: 'chosenX' } },
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: { kind: 'chosenX', negative: true },
          toughness: { kind: 'chosenX', negative: true },
          target: { kind: 'targetCreature' },
        },
      ],
    },
  ],
});

const BROOD = parseCard({
  kind: 'creature',
  id: 'tst-brood-snake',
  name: 'Brood Snake, Tyrant',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 641 },
  manaCost: { generic: 1, B: 1 },
  colors: ['B'],
  supertypes: ['legendary'],
  subtypes: ['Snake'],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEntersOrAttacks',
      effects: [{ kind: 'millCards', count: 3, target: { kind: 'noTarget' } }],
    },
    {
      kind: 'triggered',
      condition: 'youCreatureCardsPutIntoGraveyardFromLibrary',
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Zombie',
            power: 2,
            toughness: 2,
            colors: ['B'],
            subtypes: ['Zombie'],
            keywords: [],
          },
        },
      ],
    },
  ],
});

function deck(name: string, spell: Card): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 23; slot += 1) cards.push(spell);
  const swamp = basicLand('Swamp', 'TST', 650);
  for (let slot = 0; slot < 17; slot += 1) cards.push(swamp);
  return { name, cards };
}

function play(runSeed: string, index: number, mine: DeckList) {
  return playSimGame({
    index,
    seed: gameSeed(runSeed, index),
    decks: [mine, FIXTURE_DECK_RW],
    agents: [
      createBot(greedySpec('greedy-a'), agentSeed(runSeed, index, 0), 0),
      createBot(greedySpec('greedy-b'), agentSeed(runSeed, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: {
      runSeed,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['greedy-a', 'greedy-b'],
    },
  });
}

describe('sultai-delve effect kinds in seeded bot games', () => {
  it.each([
    ['x-exile', 'graveyard-x/fiend', deck('Pit Demons', FIEND)],
    ['mill payoff', 'graveyard-x/brood', deck('Brood Snakes', BROOD)],
  ] as const)('plays %s games to a real result', (_label, runSeed, mine) => {
    for (let index = 0; index < 8; index += 1) {
      const outcome = play(runSeed, index, mine);
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      expect(outcome.turns).toBeGreaterThan(0);
    }
  });

  it('pays for the X activation in at least one seeded game', () => {
    const mine = deck('Pit Demons', FIEND);
    let paid = 0;
    for (let index = 0; index < 8; index += 1)
      paid += (play('graveyard-x/fiend', index, mine).log?.turns ?? []).reduce(
        (sum, turn) => sum + turn.user.abilities,
        0,
      );
    expect(paid).toBeGreaterThan(0);
  });

  it('replays an x-exile game identically at the same seed', () => {
    const mine = deck('Pit Demons', FIEND);
    expect(play('graveyard-x/fiend', 0, mine)).toEqual(play('graveyard-x/fiend', 0, mine));
  });
});
