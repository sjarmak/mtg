import { describe, expect, it } from 'vitest';
import { basicLand, mana, parseCard, type Card } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const MOUNTAIN = basicLand('Mountain', 'TST', 1);
const FOREST = basicLand('Forest', 'TST', 2);

const BATTALION_SCOUT: Card = parseCard({
  id: 'w15a-sim-scout',
  name: 'Battalion Scout',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 10 },
  colors: ['R'],
  kind: 'creature',
  subtypes: ['Goblin', 'Soldier'],
  manaCost: mana({ R: 1 }),
  power: 1,
  toughness: 1,
  keywords: ['haste'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAndTwoOthersAttack',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'firstStrike',
          additionalKeywords: ['trample'],
          scope: 'permanentsYouControl',
          scopeFilter: { cardTypes: ['creature'] },
          target: { kind: 'noTarget' },
        },
        {
          kind: 'cantBeBlockedThisTurn',
          by: 'tokens',
          scope: 'permanentsYouControl',
          scopeFilter: { cardTypes: ['creature'] },
          target: { kind: 'noTarget' },
        },
      ],
    },
  ],
});

const EVOLVING_OOZE: Card = parseCard({
  id: 'w15a-sim-ooze',
  name: 'Evolving Ooze',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 11 },
  colors: ['G'],
  kind: 'creature',
  subtypes: ['Human', 'Ooze'],
  manaCost: mana({ G: 1 }),
  power: 1,
  toughness: 1,
  keywordAbilities: [{ kind: 'evolve', printedReminder: true }],
  abilities: [
    {
      kind: 'activated',
      cost: {
        mana: mana(),
        tapSelf: false,
        sacrificeSelf: false,
        removeCounter: { counter: 'plusOnePlusOne', count: 2 },
      },
      regenerateSelf: true,
      printedSourceReference: 'thisCreature',
      printedRegenerationReminder: true,
      effects: [],
    },
  ],
});

const BLOODRUSH_BEAST: Card = parseCard({
  id: 'w15a-sim-beast',
  name: 'Bloodrush Beast',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 12 },
  colors: ['R', 'G'],
  kind: 'creature',
  subtypes: ['Beast'],
  manaCost: mana({ generic: 2, R: 1, G: 1 }),
  power: 4,
  toughness: 4,
  keywords: ['trample'],
  abilities: [
    {
      kind: 'activated',
      activationZone: 'hand',
      printedAbilityWord: 'Bloodrush',
      cost: {
        mana: mana({ R: 1, G: 1 }),
        tapSelf: false,
        sacrificeSelf: false,
        discardSelf: true,
      },
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 4,
          toughness: 4,
          keyword: 'trample',
          target: { kind: 'targetCreature', filter: { combat: 'attacking' } },
        },
      ],
    },
  ],
});

const BLOODRUSH_CAT: Card = parseCard({
  id: 'w15a-sim-cat',
  name: 'Bloodrush Cat',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 13 },
  colors: ['R'],
  kind: 'creature',
  subtypes: ['Cat'],
  manaCost: mana({ generic: 3, R: 1 }),
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'activated',
      activationZone: 'hand',
      printedAbilityWord: 'Bloodrush',
      cost: {
        mana: mana({ R: 1 }),
        tapSelf: false,
        sacrificeSelf: false,
        discardSelf: true,
      },
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 3,
          toughness: 3,
          target: { kind: 'targetCreature', filter: { combat: 'attacking' } },
        },
      ],
    },
  ],
});

const ATTACKING_CHANT: Card = parseCard({
  id: 'w15a-sim-chant',
  name: 'Attacking Chant',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 14 },
  colors: ['R', 'G'],
  kind: 'enchantment',
  manaCost: mana({ generic: 2, R: 1, G: 1 }),
  abilities: [
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: null,
      filter: { attacking: true },
      printedStaticRunLength: 2,
      modification: { kind: 'statBonus', power: 1, toughness: 0 },
    },
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: null,
      filter: { attacking: true },
      modification: { kind: 'grantKeyword', keyword: 'menace' },
    },
  ],
});

const GRUUL_DECK: DeckList = {
  name: 'Wave 15A Gruul Probe',
  cards: [
    ...Array.from({ length: 4 }, () => BATTALION_SCOUT),
    ...Array.from({ length: 4 }, () => EVOLVING_OOZE),
    ...Array.from({ length: 4 }, () => BLOODRUSH_BEAST),
    ...Array.from({ length: 4 }, () => BLOODRUSH_CAT),
    ...Array.from({ length: 4 }, () => ATTACKING_CHANT),
    ...Array.from({ length: 10 }, () => MOUNTAIN),
    ...Array.from({ length: 10 }, () => FOREST),
  ],
};

describe('Wave 15A sim bot gameplay sweep', () => {
  it('completes seeded greedyBot games with Bloodrush, Battalion, Evolve, and Attacking Anthem without throwing', () => {
    const spec = greedySpec();
    const runSeed = 'wave15a/gruul';
    for (let i = 0; i < 6; i += 1) {
      const seed = gameSeed(runSeed, i);
      const result = playSimGame({
        index: i,
        startingPlayer: (i % 2) as 0 | 1,
        decks: [GRUUL_DECK, FIXTURE_DECK_RW],
        agents: [
          createBot(spec, agentSeed(runSeed, i, 0), 0),
          createBot(spec, agentSeed(runSeed, i, 1), 1),
        ],
        seed,
      });
      expect(['lifeZero', 'deckOut', 'turnLimit', 'effect']).toContain(result.reason);
    }
  }, 30_000);
});
