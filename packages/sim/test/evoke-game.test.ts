import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { basicLand, canonicalJson, mana, parseCard } from '@mtg/dsl';
import type { Action, DeckList, GameEvent, PlayerAgent } from '@mtg/kernel';
import { eventsOfType } from '@mtg/kernel';
import type { GameOutcome } from '@mtg/sim';
import { FIXTURE_DECK_RW, agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

const RUN_SEED = 'evoke/drifter';
const GAMES = 6;

function evoker(): Card {
  return parseCard({
    kind: 'creature',
    id: 'tst-evoke-body',
    name: 'Evoke Drifter',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 680 },
    manaCost: mana({ generic: 4, U: 1 }),
    colors: ['U'],
    power: 2,
    toughness: 2,
    keywordAbilities: [{ kind: 'evoke', cost: mana({ generic: 1, U: 1 }) }],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

function evokeDeck(): DeckList {
  const cards: Card[] = [];
  for (let slot = 0; slot < 23; slot += 1) cards.push(evoker());
  const island = basicLand('Island', 'TST', 681);
  for (let slot = 0; slot < 17; slot += 1) cards.push(island);
  return { name: 'Evoke Drifters', cards };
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
    decks: [evokeDeck(), FIXTURE_DECK_RW],
    agents: [agents[0], agents[1]],
    startingPlayer: index % 2 === 0 ? 0 : 1,
    log: null,
    collectEvents: true,
  });
}

const eventLog = (events: readonly GameEvent[] | null): string => canonicalJson(events ?? []);

describe('greedy bots with evoke creatures in the game loop', () => {
  const runs = Array.from({ length: GAMES }, (_ignored, index) => {
    const actions: Action[] = [];
    const agents: readonly [PlayerAgent, PlayerAgent] = [
      recording(createBot(greedySpec('greedy-evoke'), agentSeed(RUN_SEED, index, 0), 0), actions),
      recording(createBot(greedySpec('greedy-rw'), agentSeed(RUN_SEED, index, 1), 1), actions),
    ];
    return { index, actions, outcome: play(index, agents) };
  });

  it('cast creatures for their evoke cost and sacrifice them as they enter', () => {
    let sacrifices = 0;
    for (const { outcome } of runs) {
      const events = outcome.events ?? [];
      for (const event of events) {
        if (event.type !== 'abilityTriggered' || event.condition !== 'evoke') continue;
        expect(
          eventsOfType(events, 'permanentSacrificed').some((sacrificed) => sacrificed.oid === event.source),
        ).toBe(true);
        sacrifices += 1;
      }
    }
    expect(sacrifices).toBeGreaterThan(0);
  });

  it('record as serializable actions that replay to the same event stream', () => {
    for (const { index, actions, outcome } of runs) {
      const recorded = JSON.parse(JSON.stringify(actions)) as Action[];
      const replayed = play(index, [replaying('replay-0', 0, recorded), replaying('replay-1', 1, recorded)]);
      expect(eventLog(replayed.events), `game ${String(index)}`).toBe(eventLog(outcome.events));
    }
  });
});
