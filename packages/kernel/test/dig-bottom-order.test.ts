import { describe, expect, it } from 'vitest';
import type { Action, GameState, PlayerId } from '@mtg/kernel';
import { pendingDecision, scenario, reduce, validateAction } from '@mtg/kernel';
import { creature, instant } from './cards';

const SOURCE = instant('Source', [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }]);
const LIBRARY = Array.from({ length: 8 }, (_, index) => creature(`Selection Card ${index}`, 1, 1));

function selection(size: number, player: PlayerId, mask: number): GameState {
  const initial = scenario({ hands: [[SOURCE], [SOURCE]], libraries: [LIBRARY, LIBRARY] }).state;
  const cards = initial.players[player].library.slice(0, size);
  return {
    ...initial,
    turn: { ...initial.turn, awaiting: 'topLibrarySelect', awaitingPlayer: player },
    pendingTopLibrary: {
      kind: 'select',
      player,
      chooser: player,
      controller: player,
      cards,
      eligible: cards.filter((_, index) => (mask & (1 << index)) !== 0),
      selectionRest: 'bottom',
      sourceOid: initial.players[player].hand[0]!,
      remaining: [],
      x: null,
      objectToGraveyard: null,
      tally: { exiled: 0, exiledPermanents: 0, damage: 0, lifeLost: 0 },
      deferredTriggers: [],
    },
  };
}

function factorial(n: number): number {
  return n < 2 ? 1 : n * factorial(n - 1);
}

describe('bounded Dig bottom ordering', () => {
  it('preserves recorded single-card indices and omits the pair-only payload', () => {
    const initial = selection(3, 0, 0b101);
    const [a, b, c] = initial.pendingTopLibrary!.cards;
    const ordered = [
      [a, [b, c]],
      [a, [c, b]],
      [c, [a, b]],
      [c, [b, a]],
      [null, [a, b, c]],
      [null, [a, c, b]],
      [null, [b, a, c]],
      [null, [b, c, a]],
      [null, [c, a, b]],
      [null, [c, b, a]],
    ];
    for (const rest of ['bottom', 'randomBottom', 'graveyard'] as const) {
      const state = { ...initial, pendingTopLibrary: { ...initial.pendingTopLibrary!, selectionRest: rest } };
      const decision = pendingDecision(state);
      if (decision?.kind !== 'topLibrarySelect') throw new Error('selection missing');
      expect(
        decision.options.map((action) => {
          if (action.type !== 'selectFromTopLibrary') throw new Error('wrong action');
          expect(Object.hasOwn(action, 'alsoChosen')).toBe(false);
          expect(validateAction(state, { ...action, alsoChosen: [b!] })).not.toBeNull();
          expect(validateAction(state, { ...action, alsoChosen: [] })).not.toBeNull();
          return [action.chosen, action.rest];
        }),
      ).toEqual(
        rest === 'bottom'
          ? ordered
          : [
              [a, [b, c]],
              [c, [a, b]],
              [null, [a, b, c]],
            ],
      );
    }
  });

  it('enumerates every selection and decline order for all bounded eligibility subsets', () => {
    for (const player of [0, 1] as const) {
      for (let size = 0; size <= 6; size += 1) {
        for (let mask = 0; mask < 2 ** size; mask += 1) {
          const state = selection(size, player, mask);
          const decision = pendingDecision(state);
          if (decision?.kind !== 'topLibrarySelect') throw new Error('selection missing');
          expect(decision.complete).toBe(true);
          const eligible = decision.eligible.length;
          expect(decision.options).toHaveLength(
            factorial(size) + eligible * factorial(Math.max(0, size - 1)),
          );
          expect(new Set(decision.options.map((action) => JSON.stringify(action))).size).toBe(
            decision.options.length,
          );
          for (const action of decision.options) {
            if (action.type !== 'selectFromTopLibrary') throw new Error('wrong action');
            expect(action.player).toBe(player);
            expect(action.rest.length).toBe(size - (action.chosen === null ? 0 : 1));
            expect(new Set([...action.rest, ...(action.chosen === null ? [] : [action.chosen])])).toEqual(
              new Set(decision.cards),
            );
            expect(action.chosen === null || decision.eligible.includes(action.chosen)).toBe(true);
          }
        }
      }
    }
  }, 30_000);

  it('executes every six-card take/decline order without disturbing the tail or other seat', () => {
    for (const player of [0, 1] as const) {
      const state = selection(6, player, 0b101010);
      const decision = pendingDecision(state);
      if (decision?.kind !== 'topLibrarySelect') throw new Error('selection missing');
      for (const action of decision.options) {
        if (action.type !== 'selectFromTopLibrary') throw new Error('wrong action');
        expect(validateAction(state, action)).toBeNull();
        const done = reduce(state, action);
        expect(done.state.players[player].library).toEqual([
          ...state.players[player].library.slice(6),
          ...action.rest,
        ]);
        expect(done.state.players[player].hand).toEqual([
          ...state.players[player].hand,
          ...(action.chosen === null ? [] : [action.chosen]),
        ]);
        expect(done.state.players[player === 0 ? 1 : 0]).toEqual(state.players[player === 0 ? 1 : 0]);
        expect(done.events.filter((event) => event.type === 'libraryCardsRevealed')).toEqual(
          action.chosen === null ? [] : [{ type: 'libraryCardsRevealed', player, oids: [action.chosen] }],
        );
      }
      const decline = decision.options.find(
        (action): action is Extract<Action, { type: 'selectFromTopLibrary' }> =>
          action.type === 'selectFromTopLibrary' && action.chosen === null,
      )!;
      expect(validateAction(state, { ...decline, rest: decline.rest.slice(1) })).not.toBeNull();
      expect(
        validateAction(state, { ...decline, rest: [...decline.rest.slice(1), decline.rest[1]!] }),
      ).not.toBeNull();
      expect(validateAction(state, { ...decline, chosen: state.players[player].library[6]! })).not.toBeNull();
    }
  });

  it('refuses an unbounded pending bottom window instead of declaring truncated choices complete', () => {
    expect(() => pendingDecision(selection(7, 0, 0))).toThrow('selection order exceeds its schema bound');
  });
});

describe('bounded random-bottom Dig choices', () => {
  it('offers only the eligible card or decline, never an ordering choice', () => {
    for (const player of [0, 1] as const)
      for (let size = 0; size <= 6; size += 1)
        for (let mask = 0; mask < 2 ** size; mask += 1) {
          const initial = selection(size, player, mask);
          const state = {
            ...initial,
            pendingTopLibrary: { ...initial.pendingTopLibrary!, selectionRest: 'randomBottom' as const },
          };
          const decision = pendingDecision(state);
          if (decision?.kind !== 'topLibrarySelect') throw new Error('selection missing');
          expect(decision.complete).toBe(true);
          expect(decision.options).toHaveLength(decision.eligible.length + 1);
          expect(decision.options.map((action) => action.type)).toEqual(
            Array.from({ length: decision.eligible.length + 1 }, () => 'selectFromTopLibrary'),
          );
          for (const action of decision.options) {
            if (action.type !== 'selectFromTopLibrary') throw new Error('wrong action');
            expect(action.rest).toEqual(decision.cards.filter((oid) => oid !== action.chosen));
            expect(validateAction(state, action)).toBeNull();
            if (action.rest.length > 1)
              expect(validateAction(state, { ...action, rest: [...action.rest].reverse() })).not.toBeNull();
          }
        }
  });
});
