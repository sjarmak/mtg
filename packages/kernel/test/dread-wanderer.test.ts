import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import {
  legalActions,
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  type Action,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, lands, SWAMP } from './cards';

const WANDERER = parseCard({
  kind: 'creature',
  id: 'dread-wanderer-kernel',
  name: 'Dread Wanderer',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { B: 1 },
  colors: ['B'],
  subtypes: ['Zombie', 'Knight'],
  power: 2,
  toughness: 1,
  abilities: [
    {
      kind: 'activated',
      activationZone: 'graveyard',
      cost: { mana: { generic: 2, B: 1 } },
      effects: [{ kind: 'returnSourceFromGraveyard', destination: 'battlefield' }],
      printedSourceReference: 'thisCard',
      activateOnlyAsSorcery: true,
      activateOnlyIfHandSizeAtMost: 1,
    },
  ],
} as unknown as CardInput);

function open(handSize: number, step: 'precombatMain' | 'upkeep' = 'precombatMain'): GameState {
  return scenario({
    step,
    battlefield: lands(SWAMP, 3).map((card) => ({ card, controller: 0 as const })),
    hands: [Array.from({ length: handSize }, (_, i) => creature(`Held ${String(i)}`, 1, 1)), []],
    graveyards: [[WANDERER], []],
  }).state;
}

const activations = (state: GameState): readonly Action[] =>
  legalActions(state).filter((action) => action.type === 'activateAbility');

describe('Dread Wanderer: Activate only as a sorcery and only if you have one or fewer cards in hand', () => {
  it.each([
    [0, true],
    [1, true],
    [2, false],
    [3, false],
  ])('with %s cards in hand the activation is offered: %s', (handSize, offered) => {
    expect(activations(open(handSize)).length > 0).toBe(offered);
  });

  it('is not offered outside a main phase even with an empty hand', () => {
    expect(activations(open(0, 'upkeep'))).toHaveLength(0);
  });

  it('returns the card to the battlefield untapped', () => {
    const start = open(1);
    const action = activations(start)[0];
    if (action?.type !== 'activateAbility') throw new Error('no activation');
    let current: ReduceResult = reduce(start, action);
    for (let guard = 0; guard < 4 && current.state.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'priority') break;
      current = reduce(current.state, { type: 'passPriority', player: decision.player });
    }
    expect(lookupObject(current.state.objects, action.oid)).toMatchObject({
      zone: 'battlefield',
      controller: 0,
      tapped: false,
    });
  });
});
