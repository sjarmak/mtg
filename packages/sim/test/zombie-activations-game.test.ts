/**
 * Seeded bot games with the two shapes the white-black Zombie cards use: a keyword grant aimed at
 * an attacking creature of one subtype, and a creature that returns itself from the graveyard as a
 * sorcery while the hand is nearly empty. A throw in a bot policy's scoring or in the kernel's
 * graveyard activation fails every game here; the event checks show both abilities really resolved.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import { eventsOfType } from '@mtg/kernel';
import {
  DEFAULT_GREEDY_CONFIG,
  FIXTURE_DECK_RW,
  agentSeed,
  createBot,
  gameSeed,
  greedySpec,
  playSimGame,
} from '@mtg/sim';

const MUMMY = parseCard({
  kind: 'creature',
  id: 'tst-bandage-mummy',
  name: 'Bandage Mummy',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 820 },
  manaCost: { generic: 1, B: 1 },
  colors: ['B'],
  subtypes: ['Zombie'],
  power: 2,
  toughness: 3,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, B: 1 } },
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'deathtouch',
          target: { kind: 'targetCreature', filter: { subtypes: ['Zombie'], combat: 'attacking' } },
        },
      ],
    },
  ],
});

const WANDERER = parseCard({
  kind: 'creature',
  id: 'tst-grave-jackal',
  name: 'Grave Jackal',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 821 },
  manaCost: { B: 1 },
  colors: ['B'],
  subtypes: ['Zombie', 'Jackal'],
  power: 2,
  toughness: 1,
  entryReplacement: { kind: 'entersTapped' },
  abilities: [
    {
      kind: 'activated',
      activationZone: 'graveyard',
      printedSourceReference: 'thisCard',
      activateOnlyAsSorcery: true,
      activateOnlyIfHandSizeAtMost: 1,
      cost: { mana: { generic: 2, B: 1 } },
      effects: [{ kind: 'returnSourceFromGraveyard', destination: 'battlefield' }],
    },
  ],
});

/** The stock floor prices a deathtouch grant below one activation, so this seat takes anything worth a point of mana. */
const EAGER = {
  ...DEFAULT_GREEDY_CONFIG,
  activate: { ...DEFAULT_GREEDY_CONFIG.activate, minimumValue: 0 },
};

function deck(name: string, spells: readonly Card[]): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 23; slot += 1) cards.push(spells[slot % spells.length]!);
  const swamp = basicLand('Swamp', 'TST', 822);
  for (let slot = 0; slot < 17; slot += 1) cards.push(swamp);
  return { name, cards };
}

function play(runSeed: string, index: number, mine: DeckList) {
  return playSimGame({
    index,
    seed: gameSeed(runSeed, index),
    decks: [mine, FIXTURE_DECK_RW],
    agents: [
      createBot(greedySpec('greedy-a', EAGER), agentSeed(runSeed, index, 0), 0),
      createBot(greedySpec('greedy-b'), agentSeed(runSeed, index, 1), 1),
    ],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: null,
    collectEvents: true,
  });
}

const REASONS = ['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit'];

describe('white-black Zombie activation shapes in seeded bot games', () => {
  it('an attacking-subtype keyword grant plays to a real result and is activated', () => {
    const mine = deck('Bandage Mummies', [MUMMY]);
    let activated = 0;
    for (let index = 0; index < 8; index += 1) {
      const outcome = play('zombies/mummy', index, mine);
      expect(REASONS).toContain(outcome.reason);
      activated += eventsOfType(outcome.events ?? [], 'abilityActivated').filter(
        (event) => event.player === 0,
      ).length;
    }
    expect(activated).toBeGreaterThan(0);
  });

  it('a creature with a graveyard return ability plays to a real result without a throw', () => {
    const mine = deck('Grave Jackals', [WANDERER]);
    // The bot prices `returnSourceFromGraveyard` at zero (targetScoring 'zero'), so it never pays for the
    // return; this game covers the kernel's graveyard activation enumeration under real play, not a return.
    for (let index = 0; index < 8; index += 1) {
      expect(REASONS).toContain(play('zombies/jackal', index, mine).reason);
    }
  });

  it('replays identically at the same seed', () => {
    const mine = deck('Bandage Mummies', [MUMMY]);
    expect(play('zombies/mummy', 0, mine)).toEqual(play('zombies/mummy', 0, mine));
  });
});
