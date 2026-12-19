import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  legalActions,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { finishCleanup } from '../src/turn';
import { lands, MOUNTAIN } from './cards';

const timeWarp = (target: object, name = 'Time Warp'): CardInput =>
  ({
    kind: 'sorcery',
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 21 },
    manaCost: { generic: 1 },
    colors: [],
    effects: [{ kind: 'takeExtraTurn', target }],
  }) as unknown as CardInput;

const castAll = (
  cards: CardInput[],
  pick: (a: ReturnType<typeof legalActions>[number]) => boolean,
): GameState => {
  let state = scenario({
    active: 0,
    battlefield: lands(MOUNTAIN, 4).map((c) => ({ card: c, controller: 0 as PlayerId })),
    hands: [cards.map((card) => parseCard(card)), []],
  }).state;
  for (let index = 0; index < cards.length; index += 1) {
    state = reduce(
      state,
      legalActions(state).find((a) => a.type === 'castSpell' && pick(a))!,
    ).state;
    state = reduceAll(state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
  }
  return state;
};

const turnOrder = (state: GameState, count: number): PlayerId[] => {
  const seats: PlayerId[] = [];
  let current = state;
  for (let index = 0; index < count; index += 1) {
    current = finishCleanup(beginTrace({ ...current, turn: { ...current.turn, step: 'cleanup' } })).state;
    seats.push(current.turn.active);
  }
  return seats;
};

describe('Time Warp and "take an extra turn after this one" (CR 500.7)', () => {
  it('prints both Oracle sentences', () => {
    expect(renderOracleText(parseCard(timeWarp({ kind: 'targetPlayer' })))).toContain(
      'Target player takes an extra turn after this one.',
    );
    expect(renderOracleText(parseCard(timeWarp({ kind: 'noTarget' }, 'Nexus Turn')))).toContain(
      'Take an extra turn after this one.',
    );
  });

  it("an untargeted extra turn is the caster's: seats 0, 0, then 1", () => {
    const state = castAll([timeWarp({ kind: 'noTarget' })], () => true);
    expect(turnOrder(state, 3)).toEqual([0, 1, 0]);
  });

  it('a targeted opponent plays the extra turn and then their own normal turn: the next turns go to seats 1, 1, 0', () => {
    const state = castAll(
      [timeWarp({ kind: 'targetPlayer' })],
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'player' && a.targets[0].player === 1,
    );
    expect(turnOrder(state, 3)).toEqual([1, 1, 0]);
  });

  it('two extra turns taken this turn are both played before the ordinary successor', () => {
    const state = castAll(
      [timeWarp({ kind: 'noTarget' }, 'First Warp'), timeWarp({ kind: 'noTarget' }, 'Second Warp')],
      () => true,
    );
    expect(turnOrder(state, 4)).toEqual([0, 0, 1, 0]);
  });
});
