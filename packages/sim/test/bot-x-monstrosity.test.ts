import { describe, expect, it } from 'vitest';
import { mana, parseCard } from '@mtg/dsl';
import type { Ability } from '@mtg/dsl';
import { observeState, pendingDecision, scenario, validateAction, lookupObject } from '@mtg/kernel';
import type { Action, GameState } from '@mtg/kernel';
import { decideGreedy, DEFAULT_GREEDY_CONFIG } from '@mtg/sim';
import { MOUNTAIN } from './cards';

const X_MONSTROSITY: Ability = {
  kind: 'activated',
  cost: { mana: mana({ R: 1, hasX: true }), tapSelf: false, sacrificeSelf: false },
  effects: [{ kind: 'monstrosity', count: { kind: 'chosenX' } }],
} as Ability;

const HYDRA = parseCard({
  kind: 'creature',
  id: 'bot-x-hydra',
  name: 'Probe Hydra',
  rarity: 'rare',
  set: { code: 'BOT', collectorNumber: 40 },
  manaCost: mana({ generic: 1 }),
  colors: [],
  subtypes: ['Hydra'],
  keywords: [],
  abilities: [X_MONSTROSITY],
  power: 1,
  toughness: 1,
});

function decide(state: GameState): Action {
  const decision = pendingDecision(state, 512);
  if (decision === null) throw new Error('no decision pending');
  const action = decideGreedy(
    { state: observeState(state, 0, 'test/bot-x-monstrosity.test.ts'), player: 0, decision },
    DEFAULT_GREEDY_CONFIG,
  );
  expect(validateAction(state, action)).toBeNull();
  return action;
}

describe('the bot and Monstrosity X', () => {
  it('activates Monstrosity with a chosen X above zero when it has spare mana and nothing better to do', () => {
    const start = scenario({
      seed: 'sim/monstrosity-x',
      battlefield: [
        { card: HYDRA, controller: 0 },
        ...Array.from({ length: 4 }, () => ({ card: MOUNTAIN, controller: 0 as const })),
      ],
      hands: [[], []],
    });
    const action = decide(start.state);
    expect(action.type).toBe('activateAbility');
    if (action.type !== 'activateAbility') return;
    expect(lookupObject(start.state.objects, action.oid)?.card.name).toBe('Probe Hydra');
    expect(action.x).toBeGreaterThan(0);
    expect(action.x).toBeLessThanOrEqual(3);
  });
});
