import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  eventsOfType,
  lookupObject,
  observeState,
  pendingDecision,
  reduce,
  scenario,
  validateAction,
} from '@mtg/kernel';
import { decideGreedy, DEFAULT_GREEDY_CONFIG, printedCardValue } from '@mtg/sim';
import { creature, PLAINS } from './cards';

const SAGA = parseCard({
  kind: 'enchantment',
  id: 'tst-sim-saga',
  name: 'Chronicle of Knights',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, W: 2 },
  colors: ['W'],
  subtypes: ['Saga'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'chapter', chapters: [1, 2] },
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Knight',
            colors: ['W'],
            subtypes: ['Knight'],
            power: 2,
            toughness: 2,
            keywords: ['vigilance'],
          },
        },
      ],
    },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'chapter', chapters: [3] },
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 2,
          toughness: 1,
          target: { kind: 'noTarget' },
          scope: 'permanentsYouControl',
          scopeFilter: { subtypes: ['Knight'] },
        },
      ],
    },
  ],
});

describe('sim bots playing Sagas', () => {
  it('scores Sagas above bare spell base value and casts them from hand', () => {
    expect(printedCardValue(DEFAULT_GREEDY_CONFIG.cast, SAGA)).toBeGreaterThan(
      DEFAULT_GREEDY_CONFIG.cast.spellBaseValue,
    );
    const start = scenario({
      hands: [[SAGA], []],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const decision = pendingDecision(start.state);
    if (decision === null) throw new Error('expected decision');
    const action = decideGreedy(
      {
        state: observeState(start.state, decision.player, 'test/saga.test.ts'),
        player: decision.player,
        decision,
      },
      DEFAULT_GREEDY_CONFIG,
    );
    expect(validateAction(start.state, action)).toBeNull();
    expect(action.type).toBe('castSpell');
  });

  it('plays a multi-turn Saga through all three chapters and sacrifices it', () => {
    const blocker = creature('Opponent Bear', 2, 2);
    let state = scenario({
      hands: [[SAGA], []],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: blocker, controller: 1 },
      ],
    }).state;
    const sagaOid = state.players[0].hand[0]!;
    let sagaSacrificed = false;
    let maxKnightsSeen = 0;

    for (let step = 0; step < 300 && state.result === null && state.turn.number <= 8; step += 1) {
      const decision = pendingDecision(state);
      if (decision === null) break;
      const action = decideGreedy(
        {
          state: observeState(state, decision.player, 'test/saga.test.ts'),
          player: decision.player,
          decision,
        },
        DEFAULT_GREEDY_CONFIG,
      );
      const next = reduce(state, action);
      state = next.state;
      const knights = state.battlefield.filter(
        (oid) => lookupObject(state.objects, oid)?.card.name === 'Knight',
      ).length;
      if (knights > maxKnightsSeen) maxKnightsSeen = knights;
      if (eventsOfType(next.events, 'permanentSacrificed').some((e) => e.oid === sagaOid)) {
        sagaSacrificed = true;
      }
      if (sagaSacrificed) break;
    }

    expect(maxKnightsSeen).toBeGreaterThanOrEqual(2);
    expect(sagaSacrificed).toBe(true);
    expect(lookupObject(state.objects, sagaOid)?.zone).toBe('graveyard');
  });
});
