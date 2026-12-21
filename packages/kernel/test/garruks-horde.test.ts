import { describe, expect, it } from 'vitest';
import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import { legalActions, lookupObject, reduce, scenario, type GameState } from '@mtg/kernel';
import { creature, FOREST, instant, lands } from './cards';
import { apply } from './helpers';

const HORDE = parseCard({
  kind: 'creature',
  id: 'tst-garruks-horde',
  name: "Garruk's Horde",
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 34 },
  manaCost: { generic: 5, G: 2 },
  colors: ['G'],
  subtypes: ['Beast'],
  keywords: ['trample'],
  power: 7,
  toughness: 7,
  abilities: [
    { kind: 'staticPlayerRule', players: 'controller', rule: 'playWithTopLibraryRevealed' },
    { kind: 'staticPlayerRule', players: 'controller', rule: 'castCreatureSpellsFromTopOfLibrary' },
  ],
} as unknown as CardInput);

const TOP_BEAR = creature('Library Bear', 2, 2);
const SECOND_BEAR = creature('Second Library Bear', 3, 3);
const TOP_SPELL = instant('Library Spell', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }]);
const FILLER = creature('Library Filler', 1, 1);

function opening(options: {
  library: readonly Card[];
  horde?: boolean;
  forests?: number;
  active?: 0 | 1;
  opponentLibrary?: readonly Card[];
}): GameState {
  return scenario({
    active: options.active ?? 0,
    battlefield: [
      ...lands(FOREST, options.forests ?? 3).map((card) => ({ card, controller: 0 as const })),
      ...(options.horde === false ? [] : [{ card: HORDE, controller: 0 as const }]),
    ],
    libraries: [options.library, options.opponentLibrary ?? [FILLER]],
  }).state;
}

const casts = (state: GameState) =>
  legalActions(state)
    .filter((action) => action.type === 'castSpell')
    .map((action) => action.oid);

const nameOf = (state: GameState, oid: string) => lookupObject(state.objects, oid)?.card.name;

describe("Garruk's Horde", () => {
  it('offers the creature on top of its controller library and casts it for its mana cost', () => {
    const state = opening({ library: [TOP_BEAR, SECOND_BEAR] });
    const offered = casts(state);
    expect(offered.map((oid) => nameOf(state, oid))).toEqual(['Library Bear']);
    const cast = reduce(
      state,
      legalActions(state).find((action) => action.type === 'castSpell')!,
    );
    expect(cast.state.stack.map((entry) => nameOf(cast.state, entry.oid))).toEqual(['Library Bear']);
    expect(cast.state.players[0].library).toHaveLength(1);
    const tapped = cast.state.battlefield.filter((oid) => lookupObject(cast.state.objects, oid)?.tapped);
    expect(tapped).toHaveLength(1);
  });

  it('then offers the next top creature once the first has left the library', () => {
    const state = opening({ library: [TOP_BEAR, SECOND_BEAR] });
    const first = reduce(
      state,
      legalActions(state).find((action) => action.type === 'castSpell')!,
    );
    const resolved = apply(apply(first, { type: 'passPriority', player: 0 }), {
      type: 'passPriority',
      player: 1,
    });
    expect(casts(resolved.state).map((oid) => nameOf(resolved.state, oid))).toEqual(['Second Library Bear']);
  });

  it('does not offer a noncreature card on top, nor a creature below it', () => {
    const state = opening({ library: [TOP_SPELL, TOP_BEAR] });
    expect(casts(state)).toEqual([]);
  });

  it('offers nothing without the Horde on the battlefield', () => {
    expect(casts(opening({ library: [TOP_BEAR], horde: false }))).toEqual([]);
  });

  it('does not offer a creature the controller cannot pay for', () => {
    const expensive = creature('Library Giant', 5, 5, { cost: { generic: 4, G: 1 } });
    expect(casts(opening({ library: [expensive], forests: 3 }))).toEqual([]);
  });

  it("does not offer the top of the opponent's library", () => {
    const state = opening({ library: [TOP_SPELL], opponentLibrary: [TOP_BEAR] });
    expect(casts(state)).toEqual([]);
  });

  it('does not offer the creature when a creature spell could not be cast right now', () => {
    const state = opening({ library: [TOP_BEAR], active: 1 });
    const afterPass = apply({ state, events: [] }, { type: 'passPriority', player: 1 });
    expect(casts(afterPass.state)).toEqual([]);
  });
});
