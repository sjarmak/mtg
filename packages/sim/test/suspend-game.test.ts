import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, canonicalJson, mana, parseCard } from '@mtg/dsl';
import type { Action, DeckList, GameEvent, PlayerAgent } from '@mtg/kernel';
import { eventsOfType } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const RUN_SEED = 'suspend/bolt';
const GAMES = 6;

function suspender(): Card {
  return parseCard({
    kind: 'sorcery',
    id: 'tst-suspend-sorcery',
    name: 'Suspend Bolt',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 670 },
    manaCost: mana({ generic: 4, R: 1 }),
    colors: ['R'],
    effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    keywordAbilities: [{ kind: 'suspend', time: 2, cost: mana({ R: 1 }) }],
  });
}

function suspendDeck(): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 23; slot += 1) cards.push(suspender());
  const mountain = basicLand('Mountain', 'TST', 671);
  for (let slot = 0; slot < 17; slot += 1) cards.push(mountain);
  return { name: 'Suspend Bolts', cards };
}

function recording(agent: PlayerAgent, into: Action[]): PlayerAgent {
  return {
    name: agent.name,
    decide(view) {
      const action = agent.decide(view);
      into.push(action);
      return action;
    },
  };
}

function replaying(name: string, player: 0 | 1, script: readonly Action[]): PlayerAgent {
  const mine = script.filter((action) => action.player === player);
  let next = 0;
  return {
    name,
    decide(view) {
      const action = mine[next];
      next += 1;
      if (action === undefined) throw new Error(`recording exhausted for ${view.decision.kind}`);
      return action;
    },
  };
}

function play(index: number, agents: readonly [PlayerAgent, PlayerAgent]): GameOutcome {
  return playSimGame({
    index,
    seed: gameSeed(RUN_SEED, index),
    decks: [suspendDeck(), FIXTURE_DECK_RW],
    agents: [agents[0], agents[1]],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: null,
    collectEvents: true,
  });
}

function bots(index: number, sink: Action[]): readonly [PlayerAgent, PlayerAgent] {
  return [
    recording(createBot(greedySpec('greedy-suspend'), agentSeed(RUN_SEED, index, 0), 0), sink),
    recording(createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1), sink),
  ];
}

function eventLog(events: readonly GameEvent[] | null): string {
  return canonicalJson(events ?? []);
}

describe('greedy bots with suspend cards in the game loop', () => {
  const runs = Array.from({ length: GAMES }, (_ignored, index) => {
    const actions: Action[] = [];
    return { index, actions, outcome: play(index, bots(index, actions)) };
  });

  it('suspend a card and later cast it without paying', () => {
    let casts = 0;
    for (const { outcome, index } of runs) {
      const events = outcome.events ?? [];
      const suspended = eventsOfType(events, 'cardSuspended').filter((event) => event.player === 0);
      expect(suspended.length, `game ${String(index)}`).toBeGreaterThan(0);
      for (const event of suspended) {
        const removed = eventsOfType(events, 'timeCounterRemoved').filter((e) => e.oid === event.oid);
        expect(removed.map((e) => e.remaining).slice(0, event.time)).toEqual(
          Array.from({ length: event.time }, (_, at) => event.time - 1 - at),
        );
      }
      casts += events.filter(
        (event, at) =>
          event.type === 'spellCast' &&
          eventsOfType(events.slice(0, at), 'timeCounterRemoved').some(
            (removed) => removed.oid === event.oid && removed.remaining === 0,
          ),
      ).length;
    }
    expect(casts).toBeGreaterThan(0);
  });

  it('record as serializable actions that replay to the same event stream', () => {
    for (const { index, actions, outcome } of runs) {
      expect(actions.some((action) => action.type === 'suspendCard')).toBe(true);
      const recorded = JSON.parse(JSON.stringify(actions)) as Action[];
      const replayed = play(index, [replaying('replay-0', 0, recorded), replaying('replay-1', 1, recorded)]);
      expect(eventLog(replayed.events), `game ${String(index)}`).toBe(eventLog(outcome.events));
      expect(replayed.winner).toBe(outcome.winner);
    }
  });
});
