import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, mana, parseCard, STANDARD_FOOD_TOKEN, ZERO_MANA_COST, type Card } from '@mtg/dsl';
import { type DeckList } from '@mtg/kernel';
import { greedyBot, playSimGame } from '@mtg/sim';

const SET = { code: 'P23', collectorNumber: 1 } as const;

const PLAINS = BASIC_LANDS.find((c) => c.name === 'Plains')!;
const FOREST = BASIC_LANDS.find((c) => c.name === 'Forest')!;

const FOOD_GOOSE: Card = parseCard({
  id: 'p23-food-goose',
  name: 'Food Goose',
  kind: 'creature',
  manaCost: mana({ G: 1 }),
  colors: ['G'],
  rarity: 'rare',
  set: SET,
  subtypes: ['Bird'],
  power: 0,
  toughness: 2,
  keywords: ['flying'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'createToken', count: 1, token: STANDARD_FOOD_TOKEN }],
    },
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 1, G: 1 }), tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'createToken', count: 1, token: STANDARD_FOOD_TOKEN }],
    },
    {
      kind: 'activated',
      cost: {
        mana: ZERO_MANA_COST,
        tapSelf: true,
        sacrificeSelf: false,
        sacrificeMatching: { count: 1, filter: { subtypes: ['Food'] } },
      },
      effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
    },
  ],
});

const MONARCH_SENTINEL: Card = parseCard({
  id: 'p23-monarch-sentinel',
  name: 'Monarch Sentinel',
  kind: 'creature',
  manaCost: mana({ generic: 2, W: 1 }),
  colors: ['W'],
  rarity: 'uncommon',
  set: SET,
  subtypes: ['Human', 'Soldier'],
  power: 2,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'becomeMonarch' }],
    },
  ],
});

const RETREAT_ENCHANTMENT: Card = parseCard({
  id: 'p23-retreat',
  name: 'Landfall Retreat',
  kind: 'enchantment',
  manaCost: mana({ generic: 2, W: 1 }),
  colors: ['W'],
  rarity: 'rare',
  set: SET,
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      printedAbilityWord: 'Landfall',
      event: { kind: 'enters', subject: { controller: 'you', filter: { cardTypes: ['land'] } } },
      effects: [],
      modes: [
        {
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Cat Beast',
                subtypes: ['Cat', 'Beast'],
                power: 2,
                toughness: 2,
                colors: ['W'],
                keywords: [],
              },
            },
          ],
        },
        {
          effects: [
            {
              kind: 'putCountersAndGrantKeywordTeam',
              counter: 'plusOnePlusOne',
              count: 1,
              keyword: 'vigilance',
            },
          ],
        },
      ],
    },
  ],
});

function buildDeck(name: string): DeckList {
  return {
    name,
    cards: [
      ...Array.from({ length: 8 }, () => FOOD_GOOSE),
      ...Array.from({ length: 8 }, () => MONARCH_SENTINEL),
      ...Array.from({ length: 6 }, () => RETREAT_ENCHANTMENT),
      ...Array.from({ length: 9 }, () => PLAINS),
      ...Array.from({ length: 9 }, () => FOREST),
    ],
  };
}

describe('Pareto 23C sim: Food tokens, Monarch, and modal Landfall play full games cleanly', () => {
  it('completes a greedy-vs-greedy game exercising Food, Monarch transfers, and Landfall modes', () => {
    const outcome = playSimGame({
      index: 0,
      decks: [buildDeck('GW Food Monarch A'), buildDeck('GW Food Monarch B')],
      agents: [greedyBot('p23c-a'), greedyBot('p23c-b')],
      seed: 'pareto23c-sim-1',
      startingPlayer: 0,
      maximumTurns: 18,
    });
    expect(outcome.reason).toBeDefined();
    expect(outcome.turns).toBeGreaterThan(0);
  });
});
