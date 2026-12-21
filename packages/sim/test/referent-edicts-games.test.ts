/**
 * One seeded bot game per primitive the referent-edicts stack added, played through
 * `playSimGame` rather than a scenario.
 *
 * A scenario hands the reducer a scripted list of actions; the game loop gives a
 * bot `legalActions` under a decision budget over a shuffled library. A new trigger
 * condition, entry replacement, effect field or resolution rider that stranded a
 * decision, made `settle` loop, or left the bot with an action it could not answer
 * passes every kernel unit test and fails here. Each deck is 23 copies of one
 * cheapened stand-in for the real card (so the bot casts it early) plus 17 lands of
 * its colors, against the shared red-white fixture deck.
 */
import { describe, expect, it } from 'vitest';
import type { AbilityInput, Card, CardInput } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const GAMES = 6;
const COUNTER = {
  kind: 'putCounters',
  counter: 'plusOnePlusOne',
  count: 1,
  target: { kind: 'selfCreature' },
};
const NO_MANA = { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false };

interface Subject {
  readonly name: string;
  readonly land: 'Swamp' | 'Mountain' | 'Forest';
  readonly input: CardInput;
}

function creature(name: string, extra: Record<string, unknown>, colors: string[], cost: object): CardInput {
  return {
    kind: 'creature',
    id: `tst-${name.toLowerCase().replace(/[^a-z]+/gu, '-')}`,
    name,
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 700 },
    manaCost: cost,
    colors,
    subtypes: ['Zombie'],
    keywords: [],
    keywordAbilities: [],
    power: 3,
    toughness: 3,
    ...extra,
  } as unknown as CardInput;
}

const SUBJECTS: readonly Subject[] = [
  {
    // sacrificePermanent.ifNoneSacrificed + a loss read off the sacrificed creature.
    name: 'xathrid',
    land: 'Swamp',
    input: creature(
      'Test Xathrid',
      {
        abilities: [
          {
            kind: 'triggered',
            condition: 'beginningOfYourUpkeep',
            printedSourceReference: 'thisCreature',
            effects: [
              {
                kind: 'sacrificePermanent',
                target: { kind: 'noTarget' },
                excludeSource: true,
                filter: { cardTypes: ['creature'] },
                ifNoneSacrificed: { tapSource: true, loseLife: 2 },
              },
              {
                kind: 'loseLife',
                amount: { kind: 'sacrificedPermanentPowerThisResolution' },
                players: 'eachOpponent',
                target: { kind: 'noTarget' },
              },
            ],
          } as AbilityInput,
        ],
      },
      ['B'],
      { generic: 1, B: 1 },
    ),
  },
  {
    // The paired block trigger and an amount read off the retained creature.
    name: 'slagwurm',
    land: 'Forest',
    input: creature(
      'Test Slagwurm',
      {
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfBlocksOrIsBlockedByCreature',
            printedSourceReference: 'thisCreature',
            effects: [
              { kind: 'destroyPermanent', target: { kind: 'triggeringCreature' } },
              {
                kind: 'gainLife',
                amount: { kind: 'triggeringCreatureToughness' },
                target: { kind: 'noTarget' },
              },
            ],
          } as AbilityInput,
        ],
      },
      ['G'],
      { generic: 1, G: 1 },
    ),
  },
  {
    // The entering creature as the damage source (controlledCreatureEnters retains it).
    name: 'surge',
    land: 'Mountain',
    input: creature(
      'Test Surge',
      {
        kind: 'creature',
        abilities: [
          {
            kind: 'triggered',
            condition: 'controlledCreatureEnters',
            effects: [
              {
                kind: 'dealDamage',
                amount: { kind: 'triggeringCreaturePower' },
                target: { kind: 'targetPlayer' },
                sourceIsTriggeringCreature: true,
              },
            ],
          } as AbilityInput,
        ],
      },
      ['R'],
      { generic: 1, R: 1 },
    ),
  },
  {
    // A subtype rider read off the creature paid for the activation.
    name: 'aristocrat',
    land: 'Swamp',
    input: creature(
      'Test Aristocrat',
      {
        abilities: [
          {
            kind: 'activated',
            printedSourceReference: 'thisCreature',
            cost: {
              mana: NO_MANA,
              tapSelf: false,
              sacrificeSelf: false,
              sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } },
            },
            effects: [
              {
                kind: 'grantKeywordUntilEndOfTurn',
                keyword: 'indestructible',
                target: { kind: 'selfCreature' },
              },
              { ...COUNTER, onlyIfPaidSacrificeHadSubtype: 'Zombie' },
            ],
          } as AbilityInput,
        ],
      },
      ['B'],
      { generic: 1, B: 1 },
    ),
  },
  {
    // A creature that enters tapped and never untaps, with a sacrifice that frees it.
    name: 'grimgrin',
    land: 'Swamp',
    input: creature(
      'Test Grimgrin',
      {
        printedEntryReference: 'cardNameBeforeComma',
        entryReplacement: { kind: 'entersTappedDoesNotUntap' },
        abilities: [
          {
            kind: 'activated',
            cost: {
              mana: NO_MANA,
              tapSelf: false,
              sacrificeSelf: false,
              sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
            },
            effects: [{ kind: 'untapPermanent', target: { kind: 'selfCreature' } }, COUNTER],
          } as AbilityInput,
          {
            kind: 'triggered',
            condition: 'selfAttacks',
            effects: [
              { kind: 'destroyPermanent', target: { kind: 'targetCreatureDefendingPlayerControls' } },
              COUNTER,
            ],
          } as AbilityInput,
        ],
      },
      ['B'],
      { generic: 1, B: 1 },
    ),
  },
  {
    // An entry count read off the board and graveyard, and a prevention that removes one counter.
    name: 'unbreathing-horde',
    land: 'Swamp',
    input: creature(
      'Test Horde',
      {
        power: 0,
        toughness: 0,
        entryReplacement: {
          kind: 'entersWithCounters',
          counter: 'plusOnePlusOne',
          count: { kind: 'otherSubtypeControlledAndInGraveyard', subtype: 'Zombie' },
        },
        abilities: [
          {
            kind: 'static',
            scope: 'self',
            subtype: null,
            modification: {
              kind: 'preventDamageToSelfAndRemoveCounters',
              counter: 'plusOnePlusOne',
              removeOne: true,
            },
          } as AbilityInput,
        ],
      },
      ['B'],
      { generic: 1, B: 1 },
    ),
  },
];

function deck(subject: Subject): DeckList {
  const card: Card = parseCard(subject.input);
  const land = basicLand(subject.land, 'TST', 701);
  return {
    name: `Referent ${subject.name}`,
    cards: [...Array.from({ length: 23 }, () => card), ...Array.from({ length: 17 }, () => land)],
  };
}

function play(subject: Subject, index: number): GameOutcome {
  const runSeed = `referent/${subject.name}`;
  return playSimGame({
    index,
    seed: gameSeed(runSeed, index),
    decks: [deck(subject), FIXTURE_DECK_RW],
    agents: [
      createBot(greedySpec('greedy-subject'), agentSeed(runSeed, index, 0), 0),
      createBot(greedySpec('greedy-rw'), agentSeed(runSeed, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: {
      runSeed,
      expansion: 'TST',
      eventType: 'Sim',
      gameTime: '2026-01-01T00:00:00.000Z',
      botNames: ['greedy-subject', 'greedy-rw'],
    },
  });
}

describe.each(SUBJECTS)('$name in a seeded bot game', (subject) => {
  const outcomes = Array.from({ length: GAMES }, (_ignored, index) => play(subject, index));

  it('plays every game to a real result', () => {
    for (const outcome of outcomes) {
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      expect(outcome.turns).toBeGreaterThan(0);
    }
  });

  it('replays identically at the same seed', () => {
    expect(play(subject, 0)).toEqual(outcomes[0]);
  });
});
