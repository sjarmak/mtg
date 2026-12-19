import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import {
  legalActions,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { artifact, creature, lands, SWAMP } from './cards';

const smith = (): CardInput =>
  ({
    kind: 'creature',
    id: 'tst-gem-smith',
    name: 'Gem Smith',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 31 },
    manaCost: { generic: 1 },
    colors: [],
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'casts', subject: { controller: 'you', filter: { cardTypes: ['artifact'] } } },
        optional: true,
        optionalControllerPayment: { cost: { generic: 1 } },
        effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
      },
    ],
  }) as unknown as CardInput;

function play(spell: 'artifact' | 'creature', answer: boolean | null, lots = 3): GameState {
  const start = scenario({
    active: 0,
    battlefield: [
      ...lands(SWAMP, lots).map((c) => ({ card: c, controller: 0 as PlayerId })),
      { card: parseCard(smith()), controller: 0 },
    ],
    hands: [[spell === 'artifact' ? artifact('Trinket') : creature('Bear', 2, 2)], []],
  }).state;
  let state = reduce(
    start,
    legalActions(start).find((a) => a.type === 'castSpell')!,
  ).state;
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(state);
    if (decision === null) break;
    if (decision.kind === 'optionalTrigger') {
      state = reduce(
        state,
        legalActions(state).find((a) => 'accept' in a && a.accept === (answer ?? false))!,
      ).state;
    } else if (decision.kind === 'priority') {
      state = reduceAll(state, [{ type: 'passPriority', player: decision.player }]).state;
      if (state.stack.length === 0) break;
    } else break;
  }
  return state;
}

describe('"Whenever you cast an artifact spell, you may pay {1}. If you do, you gain 3 life." (CR 603.4, 117.3)', () => {
  it('prints the paid optional trigger', () => {
    expect(renderOracleText(parseCard(smith()))).toBe(
      'Whenever you cast an artifact spell, you may pay {1}. If you do, you gain 3 life.',
    );
  });

  it('gains 3 life when paid and nothing when declined', () => {
    expect(play('artifact', true).players[0].life).toBe(23);
    expect(play('artifact', false).players[0].life).toBe(20);
  });

  it('does not trigger on a creature spell', () => {
    const state = play('creature', true);
    expect(state.players[0].life).toBe(20);
  });
});
