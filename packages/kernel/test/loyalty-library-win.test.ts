import { describe, expect, it } from 'vitest';
import { parseCard, safeParseCard } from '@mtg/dsl';
import { legalActions, pendingDecision, scenario, type ReduceResult } from '@mtg/kernel';
import { apply, handOidOf } from './helpers';
import { FOREST } from './cards';

const BASE = { rarity: 'rare', set: { code: 'TST', collectorNumber: 1 }, manaCost: {} };
const PROTECTOR = parseCard({
  ...BASE,
  kind: 'artifact',
  id: 'library-win-protector',
  name: 'Library Win Protector',
  abilities: [{ kind: 'staticGameRule', rule: 'controllerCantLoseAndOpponentsCantWin' }],
});

function spell(conditional: boolean, draws = 0) {
  return {
    ...BASE,
    kind: 'sorcery',
    id: 'library-win',
    name: 'Library Win',
    effects: [
      ...(draws === 0 ? [] : [{ kind: 'drawCards', count: draws, target: { kind: 'noTarget' } }]),
      { kind: 'winGame', ...(conditional ? { onlyIfLibraryEmpty: true } : {}) },
    ],
  };
}

function resolve(current: ReduceResult) {
  for (let guard = 0; guard < 6; guard += 1) {
    if (current.state.result !== null || current.state.stack.length === 0) return current;
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('expected priority');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('unresolved library win');
}

function cast(seat: 0 | 1, librarySize: number, conditional: boolean, draws = 0, protectedOpponent = false) {
  if (draws === 7) {
    const walker = parseCard({
      ...BASE,
      kind: 'planeswalker',
      id: 'library-win-walker',
      name: 'Library Win Walker',
      startingLoyalty: 8,
      abilities: [
        { kind: 'activated', cost: { mana: {} }, loyaltyCost: -8, effects: spell(conditional, 7).effects },
      ],
    });
    const library = Array.from({ length: librarySize }, () => FOREST);
    const start = scenario({
      active: seat,
      libraries: seat === 0 ? [library, [FOREST]] : [[FOREST], library],
      battlefield: [{ card: walker, controller: seat }],
    });
    const action = legalActions(start.state).find((candidate) => candidate.type === 'activateAbility');
    if (action === undefined) throw new Error('expected loyalty activation');
    return resolve(apply(start, action));
  }
  const card = parseCard(spell(conditional, draws));
  if (card.kind !== 'sorcery') throw new Error('expected sorcery');
  const other = seat === 0 ? 1 : 0;
  const library = Array.from({ length: librarySize }, () => FOREST);
  const start = scenario({
    active: seat,
    hands: seat === 0 ? [[card], []] : [[], [card]],
    libraries: seat === 0 ? [library, [FOREST]] : [[FOREST], library],
    battlefield: protectedOpponent ? [{ card: PROTECTOR, controller: other }] : [],
  });
  return resolve(
    apply(start, {
      type: 'castSpell',
      player: seat,
      oid: handOidOf(start.state, seat, card.name),
      targets: card.effects.map(() => null),
    }),
  );
}

describe('conditional empty-library win at effect resolution', () => {
  it('requires the exact optional literal and refuses other conditions', () => {
    expect(safeParseCard(spell(true)).ok).toBe(true);
    for (const bad of [false, 0, 1, 'true', null])
      expect(
        safeParseCard({ ...spell(false), effects: [{ kind: 'winGame', onlyIfLibraryEmpty: bad }] }).ok,
      ).toBe(false);
    expect(safeParseCard({ ...spell(false), effects: [{ kind: 'winGame', libraryAtMost: 1 }] }).ok).toBe(
      false,
    );
  });

  it('checks the controller library, preserves fieldless wins and respects win prevention', () => {
    for (const seat of [0, 1] as const) {
      expect(cast(seat, 0, true).state.result?.winner).toBe(seat);
      expect(cast(seat, 1, true).state.result).toBeNull();
      expect(cast(seat, 1, false).state.result?.winner).toBe(seat);
      expect(cast(seat, 0, true, 0, true).state.result).toBeNull();
    }
  });

  it('checks after seven draws, before state-based empty-library loss', () => {
    for (const seat of [0, 1] as const)
      for (const size of [0, 1, 6, 7, 8]) {
        const result = cast(seat, size, true, 7);
        expect(result.state.players[seat].hand.length).toBe(Math.min(size, 7));
        expect(result.state.result?.winner ?? null).toBe(size <= 7 ? seat : null);
      }
  });
});
