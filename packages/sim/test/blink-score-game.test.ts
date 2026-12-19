/**
 * The bot's "you may" on Restoration Angel's blink: it takes the blink when returning the creature
 * gains value (an \"enters\" trigger to run again, damage to shed) and declines when it does not
 * (a vanilla body, or an untapped attacker that would lose this turn's attack to summoning sickness).
 * Each position is played through the real kernel with the greedy bot answering for both seats, so the
 * cast, the aim at the best creature, and the accept or decline are all the bot's own choices.
 */
import { describe, expect, it } from 'vitest';
import { basicLand, parseCard } from '@mtg/dsl';
import type { GameEvent, GameState } from '@mtg/kernel';
import { eventsOfType, lookupObject, observeState, pendingDecision, reduce, scenario } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, decideGreedy } from '@mtg/sim';

const config = DEFAULT_GREEDY_CONFIG;

const ANGEL = parseCard({
  kind: 'creature',
  id: 'tst-score-angel',
  name: 'Mender Angel',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 680 },
  manaCost: { generic: 3, W: 1 },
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

const HEALER = parseCard({
  kind: 'creature',
  id: 'tst-score-healer',
  name: 'Hearth Healer',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 681 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Human'],
  power: 2,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
    },
  ],
});

const BEAR = parseCard({
  kind: 'creature',
  id: 'tst-score-bear',
  name: 'Plain Bear',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 682 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Bear'],
  power: 2,
  toughness: 3,
});

const HASTY_HEALER = parseCard({
  kind: 'creature',
  id: 'tst-score-hasty-healer',
  name: 'Hasty Healer',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 683 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Human'],
  power: 2,
  toughness: 3,
  keywords: ['haste'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
    },
  ],
});

/** The Angel is in hand with four Plains; the one other creature is mine, in the stated condition. */
function board(
  creature: typeof HEALER,
  condition: { summoningSick: boolean; damage: number; tapped?: boolean },
) {
  return scenario({
    seed: `sim/blink-score/${creature.name}/${String(condition.damage)}/${String(condition.summoningSick)}`,
    hands: [[ANGEL], []],
    battlefield: [
      { card: creature, controller: 0, ...condition },
      ...Array.from({ length: 4 }, (_, index) => ({
        card: basicLand('Plains', 'TST', 690 + index),
        controller: 0 as const,
      })),
    ],
  }).state;
}

/** Plays from the position until the Angel's trigger has resolved or been declined. */
function playOut(start: GameState): { state: GameState; events: readonly GameEvent[] } {
  let state = start;
  const events: GameEvent[] = [];
  for (let step = 0; step < 80; step += 1) {
    const decision = pendingDecision(state, 512);
    if (decision === null) break;
    const cast = events.some((event) => event.type === 'spellCast');
    if (cast && state.stack.length === 0 && decision.kind === 'priority') break;
    const action = decideGreedy(
      {
        state: observeState(state, decision.player, 'test/blink-score-game.test.ts'),
        player: decision.player,
        decision,
      },
      config,
    );
    const stepped = reduce(state, action);
    state = stepped.state;
    events.push(...stepped.events);
  }
  return { state, events };
}

const blinked = (events: readonly GameEvent[], name: string, state: GameState): boolean =>
  eventsOfType(events, 'zoneChanged').some(
    (event) =>
      event.from === 'battlefield' &&
      event.to === 'exile' &&
      lookupObject(state.objects, event.oid)?.card.name === name,
  );

describe("the bot answering Restoration Angel's blink", () => {
  it('blinks a summoning-sick creature whose enters trigger runs again, shedding its damage', () => {
    const start = board(HEALER, { summoningSick: true, damage: 1 });
    const life = start.players[0].life;
    const { state, events } = playOut(start);
    expect(eventsOfType(events, 'spellCast').some((event) => event.player === 0)).toBe(true);
    expect(blinked(events, 'Hearth Healer', state)).toBe(true);
    expect(state.players[0].life).toBe(life + 2);
    const healer = [...state.battlefield].find(
      (oid) => lookupObject(state.objects, oid)?.card.name === 'Hearth Healer',
    );
    expect(healer === undefined ? undefined : lookupObject(state.objects, healer)?.damage).toBe(0);
  });

  it('declines when the blink would change nothing (a vanilla body with no damage)', () => {
    const { state, events } = playOut(board(BEAR, { summoningSick: true, damage: 0 }));
    expect(eventsOfType(events, 'spellCast').some((event) => event.player === 0)).toBe(true);
    expect(eventsOfType(events, 'triggerTargetsChosen')).toHaveLength(1);
    expect(eventsOfType(events, 'triggerDeclined')).toHaveLength(1);
    expect(blinked(events, 'Plain Bear', state)).toBe(false);
  });

  it('declines when it would cost an untapped creature its attack this turn, even with an enters trigger', () => {
    // 0.8 for the trigger against 2 power at 0.9 each: the attack still ahead is worth more.
    const { state, events } = playOut(board(HEALER, { summoningSick: false, damage: 0 }));
    expect(eventsOfType(events, 'triggerDeclined')).toHaveLength(1);
    expect(blinked(events, 'Hearth Healer', state)).toBe(false);
  });

  it('blinks an untapped creature with haste, since it can still attack on return', () => {
    const { state, events } = playOut(board(HASTY_HEALER, { summoningSick: false, damage: 0 }));
    expect(blinked(events, 'Hasty Healer', state)).toBe(true);
  });

  it('blinks a tapped creature, which comes back untapped to block', () => {
    const { state, events } = playOut(board(BEAR, { summoningSick: false, damage: 0, tapped: true }));
    expect(blinked(events, 'Plain Bear', state)).toBe(true);
  });
});
