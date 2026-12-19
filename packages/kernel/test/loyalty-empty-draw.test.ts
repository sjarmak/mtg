import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  checkStateBasedActions,
  drawCard,
  drawCards,
  eventsOfType,
  moveObject,
  onlyObject,
  pendingDecision,
  scenario,
} from '@mtg/kernel';
import { abilities, controlledBy, replacement, withReplacements } from './continuous-helpers';
import { FOREST } from './cards';
import { apply, handOidOf } from './helpers';

const BASE = { rarity: 'rare', set: { code: 'TST', collectorNumber: 1 }, manaCost: {} };
const WALKER = parseCard({
  ...BASE,
  kind: 'planeswalker',
  id: 'empty-draw-walker',
  name: 'Empty Draw Walker',
  startingLoyalty: 4,
  abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: 'winInsteadOfEmptyLibraryDraw' }],
});
const PROTECTOR = parseCard({
  ...BASE,
  kind: 'artifact',
  id: 'empty-draw-protector',
  name: 'Empty Draw Protector',
  abilities: [{ kind: 'staticGameRule', rule: 'controllerCantLoseAndOpponentsCantWin' }],
});
const LIMIT = parseCard({
  ...BASE,
  kind: 'enchantment',
  id: 'empty-draw-limit',
  name: 'Empty Draw Limit',
  abilities: [{ kind: 'staticPlayerRule', players: 'eachOpponent', rule: 'cantDrawMoreThanOneCardEachTurn' }],
});

describe('live empty-library draw replacement', () => {
  it('replaces only its controller empty draw, with no draw event or overdraw flag', () => {
    for (const seat of [0, 1] as const)
      for (const owner of [0, 1] as const)
        for (const size of [0, 1, 2]) {
          const library = Array.from({ length: size }, () => FOREST);
          const state = scenario({
            libraries: seat === 0 ? [library, []] : [[], library],
            battlefield: [{ card: WALKER, controller: owner }],
          }).state;
          const done = checkStateBasedActions(drawCard(beginTrace(state), seat));
          const replaced = size === 0 && owner === seat;
          expect(done.state.result?.winner ?? null).toBe(size > 0 ? null : replaced ? seat : 1 - seat);
          expect(eventsOfType(done.events, 'cardDrawn')).toHaveLength(size > 0 ? 1 : 0);
          expect(eventsOfType(done.events, 'drawFromEmptyLibrary')).toHaveLength(
            size === 0 && !replaced ? 1 : 0,
          );
          expect(done.state.players[seat].attemptedDrawFromEmptyLibrary).toBe(size === 0 && !replaced);
          expect(done.state.replacements).toEqual([]);
        }
  });

  it('consumes the draw even when another source prohibits winning', () => {
    for (const seat of [0, 1] as const) {
      const start = scenario({
        libraries: [[], []],
        battlefield: [
          { card: WALKER, controller: seat },
          { card: PROTECTOR, controller: seat === 0 ? 1 : 0 },
        ],
      });
      const done = checkStateBasedActions(drawCards(beginTrace(start.state), seat, 3));
      expect(done.state.result).toBeNull();
      expect(done.state.players[seat].attemptedDrawFromEmptyLibrary).toBe(false);
      expect(eventsOfType(done.events, 'drawFromEmptyLibrary')).toEqual([]);
      expect(eventsOfType(done.events, 'replacementApplied')).toHaveLength(3);
    }
  });

  it('uses live control, layer-six abilities and battlefield presence', () => {
    const start = scenario({ libraries: [[], []], battlefield: [{ card: WALKER, controller: 0 }] });
    const oid = start.state.battlefield[0]!;
    const removed = moveObject(beginTrace(start.state), oid, 'graveyard').state;
    const blanked = { ...start.state, continuous: [abilities(onlyObject(oid), { removeAll: true })] };
    const stolen = { ...start.state, continuous: [controlledBy(onlyObject(oid), 1)] };
    for (const state of [removed, blanked, stolen]) {
      expect(checkStateBasedActions(drawCard(beginTrace(state), 0)).state.result?.winner).toBe(1);
    }
    expect(drawCard(beginTrace(stolen), 1).state.result?.winner).toBe(1);
  });

  it('does not replace a prohibited draw and observes a library emptied by an expanded draw', () => {
    for (const seat of [0, 1] as const) {
      const library = [FOREST];
      const start = scenario({
        libraries: seat === 0 ? [library, []] : [[], library],
        battlefield: [
          { card: WALKER, controller: seat },
          { card: LIMIT, controller: seat === 0 ? 1 : 0 },
        ],
      });
      const limited = drawCards(beginTrace(start.state), seat, 2);
      expect(limited.state.result).toBeNull();
      expect(eventsOfType(limited.events, 'cardDrawn')).toHaveLength(1);
      expect(eventsOfType(limited.events, 'replacementApplied')).toEqual([]);
      const unlimited = moveObject(beginTrace(start.state), start.state.battlefield[1]!, 'graveyard').state;
      const expanded = withReplacements(unlimited, [
        replacement(
          { kind: 'draw', player: seat },
          { kind: 'drawAdditional', extra: 1 },
          { id: 'extra-draw', ts: 0 },
        ),
      ]);
      const done = drawCard(beginTrace(expanded), seat);
      expect(done.state.result?.winner).toBe(seat);
      expect(eventsOfType(done.events, 'cardDrawn')).toHaveLength(1);
      expect(eventsOfType(done.events, 'drawFromEmptyLibrary')).toEqual([]);
      expect(
        eventsOfType(done.events, 'replacementApplied').filter((event) => event.id === 'extra-draw'),
      ).toHaveLength(1);
      expect(drawCard(beginTrace(expanded), seat)).toEqual(done);
    }
  });

  it('honors a competing skip replacement without declaring a win', () => {
    const start = scenario({ libraries: [[], []], battlefield: [{ card: WALKER, controller: 0 }] });
    const state = withReplacements(start.state, [
      replacement({ kind: 'draw', player: 0 }, { kind: 'skipDraw' }, { id: 'skip', ts: -1 }),
    ]);
    const done = drawCard(beginTrace(state), 0);
    expect(done.state.result).toBeNull();
    expect(done.state.players[0].attemptedDrawFromEmptyLibrary).toBe(false);
    expect(eventsOfType(done.events, 'replacementApplied').map((event) => event.id)).toEqual(['skip']);
  });

  it('resets replacement IDs for each independent draw in a publicly cast draw spell', () => {
    const spell = parseCard({
      ...BASE,
      kind: 'sorcery',
      id: 'independent-draws',
      name: 'Independent Draws',
      effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
    });
    for (const seat of [0, 1] as const) {
      const library = Array.from({ length: 5 }, () => FOREST);
      const start = scenario({
        active: seat,
        hands: seat === 0 ? [[spell], []] : [[], [spell]],
        libraries: seat === 0 ? [library, []] : [[], library],
        battlefield: [{ card: WALKER, controller: seat }],
      });
      const state = withReplacements(start.state, [
        replacement(
          { kind: 'draw', player: seat },
          { kind: 'drawAdditional', extra: 1 },
          { id: 'extra-draw', ts: 0 },
        ),
      ]);
      let done = apply(
        { ...start, state },
        { type: 'castSpell', player: seat, oid: handOidOf(state, seat, spell.name), targets: [null] },
      );
      for (let guard = 0; guard < 4 && done.state.stack.length > 0; guard += 1) {
        const decision = pendingDecision(done.state);
        if (decision?.kind !== 'priority') throw new Error('expected priority');
        done = apply(done, { type: 'passPriority', player: decision.player });
      }
      expect(done.state.stack).toEqual([]);
      expect(done.state.result).toBeNull();
      expect(done.state.players[seat].hand).toHaveLength(4);
      expect(done.state.players[seat].library).toHaveLength(1);
      expect(eventsOfType(done.events, 'cardDrawn')).toHaveLength(4);
      expect(eventsOfType(done.events, 'replacementApplied').map((event) => event.id)).toEqual([
        'extra-draw',
        'extra-draw',
      ]);
    }
  });

  it('satisfies draw expansion and empty-library replacement properties over the bounded draw domain', () => {
    for (const seat of [0, 1] as const)
      for (let count = 1; count <= 6; count += 1)
        for (let extra = 0; extra <= 3; extra += 1)
          for (let size = 0; size <= count * (extra + 1) + 1; size += 1) {
            const wanted = count * (extra + 1);
            const library = Array.from({ length: size }, () => FOREST);
            const start = scenario({
              libraries: seat === 0 ? [library, []] : [[], library],
              battlefield: [{ card: WALKER, controller: seat }],
            });
            const state = withReplacements(start.state, [
              replacement(
                { kind: 'draw', player: seat },
                { kind: 'drawAdditional', extra },
                { id: 'property-extra', ts: 0 },
              ),
            ]);
            const done = drawCards(beginTrace(state), seat, count);
            expect(done.state.players[seat].hand.length).toBe(Math.min(size, wanted));
            expect(done.state.players[seat].library.length).toBe(Math.max(0, size - wanted));
            expect(done.state.result?.winner ?? null).toBe(size < wanted ? seat : null);
            expect(eventsOfType(done.events, 'drawFromEmptyLibrary')).toEqual([]);
          }
  });
});
