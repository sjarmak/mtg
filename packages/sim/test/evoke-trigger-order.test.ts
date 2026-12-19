import { BASIC_LANDS, parseCard, type Card } from '@mtg/dsl';
import {
  eventsOfType,
  randomAgent,
  simpleAgent,
  validateAction,
  type Action,
  type PlayerAgent,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { playSimGame } from '../src/driver';
import { greedyBot } from '../src/greedy-bot';
import { randomBot } from '../src/random-bot';

const DRIFTER = parseCard({
  kind: 'creature',
  id: 'evoke-order-drifter',
  name: 'Order Drifter',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, U: 1 },
  colors: ['U'],
  subtypes: ['Elemental'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    },
  ],
  keywordAbilities: [{ kind: 'evoke', cost: { U: 1 } }],
} as never);

function island(): Card {
  const found = BASIC_LANDS.find((card) => card.name === 'Island');
  if (found === undefined) throw new Error('the DSL ships no Island');
  return found;
}

function evoker(inner: PlayerAgent, log: { orders: number; evokes: number }): PlayerAgent {
  return {
    name: inner.name,
    decide(view): Action {
      if (view.decision.kind === 'triggerOrder') log.orders += 1;
      if (view.decision.kind === 'priority') {
        const evoke = view.decision.options.find(
          (option) => option.type === 'castSpell' && option.castingCost === 'evoke',
        );
        if (evoke !== undefined) {
          log.evokes += 1;
          return evoke;
        }
      }
      const chosen = inner.decide(view);
      if (view.decision.kind === 'triggerOrder') {
        expect(validateAction(view.state, chosen)).toBeNull();
        expect(chosen.type).toBe('chooseTriggerNext');
      }
      return chosen;
    },
  };
}

describe('every bot answers the evoke trigger order in a seeded game', () => {
  const bots: readonly (readonly [string, (name: string) => PlayerAgent])[] = [
    ['greedy', (name) => greedyBot(name)],
    ['random', (name) => randomBot(name, 'evoke-order')],
    ['kernel random', (name) => randomAgent(name, 'evoke-order')],
    ['kernel simple', (name) => simpleAgent(name)],
  ];
  it.each(bots)('%s bot', (_label, make) => {
    const deck = { name: 'Evokers', cards: [...Array(22).fill(DRIFTER), ...Array(18).fill(island())] };
    const log = { orders: 0, evokes: 0 };
    const outcome = playSimGame({
      index: 0,
      seed: 'evoke-order-seeded',
      decks: [deck, deck],
      startingPlayer: 0,
      agents: [evoker(make('first'), log), make('second')],
      maximumTurns: 12,
      collectEvents: true,
      triggerOrderStops: [true, true],
    });
    expect(log.evokes).toBeGreaterThan(0);
    expect(log.orders).toBeGreaterThan(0);
    expect(outcome.reason).not.toBe('error');
    const events = outcome.events ?? [];
    expect(eventsOfType(events, 'abilityTriggered').some((event) => event.condition === 'evoke')).toBe(true);
    expect(eventsOfType(events, 'permanentSacrificed').length).toBeGreaterThan(0);
  });
});
