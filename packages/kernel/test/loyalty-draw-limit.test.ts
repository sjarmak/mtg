import { parseCard, safeParseCard } from '@mtg/dsl';
import {
  beginTrace,
  drawCard,
  drawCards,
  getObject,
  moveObject,
  onlyObject,
  scenario,
  type Trace,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { beginTurn } from '../src/turn';
import { controlledBy, replacement, withContinuous, withReplacements } from './continuous-helpers';
import { FOREST } from './cards';
import { handOidOf, oidOf } from './helpers';

const rule = {
  kind: 'staticPlayerRule',
  players: 'eachOpponent',
  rule: 'cantDrawMoreThanOneCardEachTurn',
};
const source = parseCard({
  kind: 'planeswalker',
  id: 'loyalty-draw-limit',
  name: 'Loyalty Draw Limit',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 990 },
  manaCost: {},
  startingLoyalty: 5,
  abilities: [rule],
});
const sizes = (trace: Trace) => trace.state.players.map((player) => player.hand.length);
const library = Array.from({ length: 16 }, () => FOREST);

function board(controller: 0 | 1, inHand = false) {
  return beginTrace(
    scenario({
      battlefield: inHand ? [] : [{ card: source, controller }],
      hands: inHand ? (controller === 0 ? [[source], []] : [[], [source]]) : [[], []],
      libraries: [library, library],
    }).state,
  );
}

describe('loyalty draw limit reads successful draws live', () => {
  it('keeps the player scope exact', () => {
    for (const players of ['controller', 'eachPlayer'])
      expect(safeParseCard({ ...source, abilities: [{ ...rule, players }] }).ok).toBe(false);
  });

  it('counts draws before the source enters, for either controller and every bounded request', () => {
    for (const controller of [0, 1] as const)
      for (const player of [0, 1] as const)
        for (let prior = 0; prior <= 2; prior += 1)
          for (let count = 0; count <= 4; count += 1) {
            let trace = board(controller, true);
            const oid = handOidOf(trace.state, controller, source.name);
            trace = drawCards(trace, player, prior);
            trace = moveObject(trace, oid, 'battlefield');
            const before = sizes(trace);
            trace = drawCards(trace, player, count);
            const expected = controller === player ? count : Math.min(count, Math.max(0, 1 - prior));
            expect(sizes(trace)).toEqual(before.map((size, seat) => size + (seat === player ? expected : 0)));
          }
  });

  it('resets both seats on each real turn, not only the active seat', () => {
    let trace = board(0);
    trace = drawCards(drawCards(trace, 0, 2), 1, 2);
    expect(sizes(trace)).toEqual([2, 1]);
    for (const active of [0, 1, 0] as const) {
      trace = beginTurn(trace, active);
      const before = sizes(trace);
      trace = drawCards(drawCards(trace, 0, 2), 1, 2);
      expect(sizes(trace)).toEqual([before[0]! + 2, before[1]! + 1]);
    }
  });

  it('rechecks every expanded draw and does not spend replacements on prohibited draws', () => {
    for (const controller of [0, 1] as const) {
      const player = controller === 0 ? 1 : 0;
      const trace = board(controller);
      const expanded = drawCard(
        beginTrace(
          withReplacements(trace.state, [
            replacement({ kind: 'draw', player }, { kind: 'drawAdditional', extra: 2 }),
          ]),
        ),
        player,
      );
      expect(sizes(expanded)[player]).toBe(1);
      expect(expanded.events.filter((event) => event.type === 'cardDrawn')).toHaveLength(1);
      const skipped = drawCard(
        beginTrace(
          withReplacements(trace.state, [replacement({ kind: 'draw', player }, { kind: 'skipDraw' })]),
        ),
        player,
      );
      expect(sizes(skipped)[player]).toBe(0);
      expect(sizes(drawCard(beginTrace({ ...skipped.state, replacements: [] }), player))[player]).toBe(1);
      const guarded = beginTrace(
        withReplacements(expanded.state, [replacement({ kind: 'draw', player }, { kind: 'skipDraw' })]),
      );
      const refused = drawCards(guarded, player, 3);
      expect(refused.events).toEqual([]);
      expect(refused.state.replacements).toEqual(guarded.state.replacements);
    }
  });

  it('does not lose for a prohibited empty draw, but keeps ordinary empty-library behavior', () => {
    let trace = board(0);
    trace = drawCard(trace, 1);
    const emptied = {
      ...trace.state,
      players: [trace.state.players[0], { ...trace.state.players[1], library: [] }] as const,
    };
    const refused = drawCard(beginTrace(emptied), 1);
    expect(refused.state.players[1].attemptedDrawFromEmptyLibrary).toBe(false);
    expect(refused.events).toEqual([]);
    const allowed = drawCard(
      beginTrace({ ...emptied, turn: { ...emptied.turn, cardsDrawnThisTurn: [0, 0] } }),
      1,
    );
    expect(allowed.state.players[1].attemptedDrawFromEmptyLibrary).toBe(true);
    expect(allowed.events.some((event) => event.type === 'drawFromEmptyLibrary')).toBe(true);
  });

  it('reads removal and layer-derived controller changes immediately', () => {
    let trace = drawCards(drawCards(board(0), 0, 2), 1, 2);
    const oid = oidOf(trace.state, source.name);
    const stolen = withContinuous(trace.state, [controlledBy(onlyObject(oid), 1)]);
    trace = drawCards(drawCards(beginTrace(stolen), 0, 2), 1, 2);
    expect(sizes(trace)).toEqual([2, 3]);
    trace = moveObject(trace, oid, 'graveyard');
    expect(getObject(trace.state, oid).zone).toBe('graveyard');
    trace = drawCards(drawCards(trace, 0, 2), 1, 2);
    expect(sizes(trace)).toEqual([4, 5]);
  });
});
