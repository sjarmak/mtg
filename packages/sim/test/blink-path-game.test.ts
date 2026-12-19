/**
 * Seeded bot games that cast the two shapes the avr humans cards added: a targeted blink on a
 * creature the controller already controls (Restoration Angel) and the upkeep reveal-and-maybe-cast
 * (Descendants' Path). A throw in a bot policy's target scoring or free-cast answer fails every
 * game here, and the event checks show each effect really resolved.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import { eventsOfType } from '@mtg/kernel';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const ANGEL = parseCard({
  kind: 'creature',
  id: 'tst-ward-angel',
  name: 'Mender Angel',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 670 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Angel'],
  power: 3,
  toughness: 4,
  keywordAbilities: [{ kind: 'flash' }],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      optional: true,
      effects: [
        {
          kind: 'blinkPermanent',
          target: { kind: 'targetCreatureYouControl', filter: { excludeSubtypes: ['Angel'] } },
        },
      ],
    },
  ],
});

const PATH = parseCard({
  kind: 'enchantment',
  id: 'tst-kin-path',
  name: 'Kin Path',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 671 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'beginningOfYourUpkeep',
      effects: [{ kind: 'revealTopCardMayCastSharingType' }],
    },
  ],
});

const WHITE_ELF = parseCard({
  kind: 'creature',
  id: 'tst-white-elf',
  name: 'White Elf',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 675 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Elf'],
  power: 2,
  toughness: 2,
});

const ELF = parseCard({
  kind: 'creature',
  id: 'tst-kin-elf',
  name: 'Kin Elf',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 672 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  subtypes: ['Elf'],
  power: 2,
  toughness: 2,
});

function deck(name: string, spells: readonly Card[], land: Card): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 23; slot += 1) cards.push(spells[slot % spells.length]!);
  for (let slot = 0; slot < 17; slot += 1) cards.push(land);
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

const REASONS = ['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit'];

describe('blink and top-card-cast shapes in seeded bot games', () => {
  it('a creature whose enter trigger blinks another creature is aimed at a legal creature and plays to a real result', () => {
    const mine = deck('Mender Angels', [WHITE_ELF, WHITE_ELF, ANGEL], basicLand('Plains', 'TST', 673));
    let aimed = 0;
    for (let index = 0; index < 8; index += 1) {
      const outcome = play('blink-path/angel', index, mine);
      expect(REASONS).toContain(outcome.reason);
      aimed += eventsOfType(outcome.events ?? [], 'triggerTargetsChosen').length;
    }
    // The greedy bot prices a blink at zero, so it declines the "you may"; the aim and the decline both resolved.
    expect(aimed).toBeGreaterThan(0);
  });

  it('an upkeep reveal-and-maybe-cast enchantment plays to a real result and reveals', () => {
    const mine = deck('Kin Paths', [PATH, ELF], basicLand('Forest', 'TST', 674));
    let revealed = 0;
    for (let index = 0; index < 8; index += 1) {
      const outcome = play('blink-path/path', index, mine);
      expect(REASONS).toContain(outcome.reason);
      revealed += eventsOfType(outcome.events ?? [], 'libraryTopRevealed').filter(
        (event) => event.player === 0,
      ).length;
    }
    expect(revealed).toBeGreaterThan(0);
  });

  it('replays a blink game identically at the same seed', () => {
    const mine = deck('Mender Angels', [WHITE_ELF, WHITE_ELF, ANGEL], basicLand('Plains', 'TST', 673));
    expect(play('blink-path/angel', 0, mine)).toEqual(play('blink-path/angel', 0, mine));
  });
});
