import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { DeckList, GameSetup } from '@mtg/kernel';
import { createGame, lookupObject } from '@mtg/kernel';
import { lands, MOUNTAIN } from './cards';

const commander = parseCard({
  id: 'test-mountain-chief-seat-guard',
  name: 'Mountain Chief',
  kind: 'creature',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { R: 1 },
  colors: ['R'],
  supertypes: ['legendary'],
  power: 7,
  toughness: 1,
});

function standardDeck(name: string): DeckList {
  return { name, cards: lands(MOUNTAIN, 40) };
}

function commanderDeck(name: string): DeckList {
  return { name, commander, cards: lands(MOUNTAIN, 99) };
}

function createUnsafe(setup: Record<string, unknown>) {
  return createGame(setup as unknown as GameSetup);
}

describe('createGame two-seat guard', () => {
  it.each([0, 1, 3, 4])('refuses %i standard decks with a clear error', (count) => {
    const decks = Array.from({ length: count }, (_, index) => standardDeck(`Seat ${String(index)}`));
    const expectedLabel = count === 1 ? '1 deck' : `${String(count)} decks`;
    expect(() => createUnsafe({ seed: 'seat-guard-standard', decks })).toThrow(
      `createGame: ${expectedLabel}: the kernel supports exactly two players`,
    );
  });

  it.each([0, 1, 3, 4])('refuses %i Commander decks instead of silently dealing two seats', (count) => {
    const decks = Array.from({ length: count }, (_, index) => commanderDeck(`Seat ${String(index)}`));
    const expectedLabel = count === 1 ? '1 deck' : `${String(count)} decks`;
    expect(() => createUnsafe({ seed: 'seat-guard-commander', decks })).toThrow(
      `createGame: ${expectedLabel}: the kernel supports exactly two players`,
    );
  });

  it('refuses a non-array decks list and missing seat entries', () => {
    expect(() => createUnsafe({ seed: 'seat-guard-non-array', decks: null })).toThrow(
      'createGame: a non-array deck list: the kernel supports exactly two players',
    );
    expect(() =>
      createUnsafe({ seed: 'seat-guard-missing-seat', decks: [standardDeck('North'), undefined] }),
    ).toThrow('createGame: both seats must provide a deck');
  });

  it('refuses seat-indexed options outside the two-player range', () => {
    const decks: readonly [DeckList, DeckList] = [standardDeck('North'), standardDeck('South')];
    expect(() => createUnsafe({ seed: 'seat-guard-starter', decks, startingPlayer: 2 })).toThrow(
      'createGame: startingPlayer 2: the kernel supports exactly two players',
    );
    expect(() => createUnsafe({ seed: 'seat-guard-starter-neg', decks, startingPlayer: -1 })).toThrow(
      'createGame: startingPlayer -1: the kernel supports exactly two players',
    );
    expect(() => createUnsafe({ seed: 'seat-guard-stops-1', decks, triggerOrderStops: [true] })).toThrow(
      'createGame: triggerOrderStops has 1 entry: the kernel supports exactly two players',
    );
    expect(() =>
      createUnsafe({ seed: 'seat-guard-stops-3', decks, triggerOrderStops: [true, false, true] }),
    ).toThrow('createGame: triggerOrderStops has 3 entries: the kernel supports exactly two players');
  });

  it('creates 2-deck standard and Commander games cleanly', () => {
    const standard = createGame({
      seed: 'seat-guard-valid-standard',
      decks: [standardDeck('North'), standardDeck('South')],
      startingPlayer: 1,
      triggerOrderStops: [true, false],
    });
    expect(standard.state.players).toHaveLength(2);
    expect(standard.state.config.startingPlayer).toBe(1);
    expect(standard.state.config.triggerOrderStops).toEqual([true, false]);
    expect(standard.state.players[0].life).toBe(20);
    expect(standard.state.players[1].life).toBe(20);

    const edh = createGame({
      seed: 'seat-guard-valid-commander',
      decks: [commanderDeck('North'), commanderDeck('South')],
    });
    expect(edh.state.players).toHaveLength(2);
    expect(edh.state.players[0].life).toBe(40);
    expect(edh.state.players[1].life).toBe(40);
    expect(edh.state.commander?.cards).toHaveLength(2);
    for (const oid of edh.state.commander!.cards) {
      expect(lookupObject(edh.state.objects, oid)?.zone).toBe('command');
    }
  });
});
