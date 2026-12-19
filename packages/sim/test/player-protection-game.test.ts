/**
 * Seeded bot games that cast the two shapes chosen-color protection gained for Seht's Tiger and
 * Faith's Shield: a grant to the controller alone (target `noTarget`), and a chosen-permanent grant
 * with the Fateful hour sweep. A throw in a bot policy's target scoring (as 10c's missing arm was)
 * fails every game here, and the event checks show the grants really resolved.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import { eventsOfType } from '@mtg/kernel';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const TIGER = parseCard({
  kind: 'creature',
  id: 'tst-ward-cat',
  name: 'Ward Cat',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 660 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Cat'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'grantProtectionFromChosenColorUntilEndOfTurn', target: { kind: 'noTarget' } }],
    },
  ],
});

const SHIELD = parseCard({
  kind: 'instant',
  id: 'tst-ward-prayer',
  name: 'Ward Prayer',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 661 },
  manaCost: { W: 1 },
  colors: ['W'],
  effects: [
    {
      kind: 'grantProtectionFromChosenColorUntilEndOfTurn',
      target: { kind: 'targetPermanentYouControl' },
      fatefulHour: true,
    },
  ],
});

function deck(name: string, spell: Card): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 12; slot += 1) cards.push(spell);
  const plains = basicLand('Plains', 'TST', 662);
  for (let slot = 0; slot < 17; slot += 1) cards.push(plains);
  const filler = parseCard({
    kind: 'creature',
    id: 'tst-ward-filler',
    name: 'Ward Filler',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 663 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    power: 2,
    toughness: 2,
  });
  for (let slot = 0; slot < 11; slot += 1) cards.push(filler);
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
    log: null,
    collectEvents: true,
  });
}

describe('chosen-color protection shapes in seeded bot games', () => {
  it('a creature whose enter trigger protects its controller resolves it in real games', () => {
    const mine = deck('Ward Cats', TIGER);
    let granted = 0;
    for (let index = 0; index < 8; index += 1) {
      const outcome = play('player-protection/cat', index, mine);
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      granted += eventsOfType(outcome.events ?? [], 'playerProtectionGranted').length;
    }
    expect(granted).toBeGreaterThan(0);
  });

  it('a chosen-permanent protection instant with Fateful hour is scored and cast without a throw', () => {
    const mine = deck('Ward Prayers', SHIELD);
    let granted = 0;
    for (let index = 0; index < 8; index += 1) {
      const outcome = play('player-protection/prayer', index, mine);
      granted += eventsOfType(outcome.events ?? [], 'protectionGranted').length;
      expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
        outcome.reason,
      );
      expect(outcome.turns).toBeGreaterThan(0);
    }
    expect(granted).toBeGreaterThan(0);
  });

  it('replays a player-protection game identically at the same seed', () => {
    const mine = deck('Ward Cats', TIGER);
    expect(play('player-protection/cat', 0, mine)).toEqual(play('player-protection/cat', 0, mine));
  });
});
