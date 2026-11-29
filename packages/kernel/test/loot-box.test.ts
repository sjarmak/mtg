/** The loot box roll: a d20 plus a bonus picks the box, and a natural 1 pays popularity. */
import {
  beginTrace,
  eventsOfType,
  lootBoxTier,
  nextBelow,
  popularityOf,
  rollForLootBox,
  scenario,
  type GameState,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';

/** A scenario whose generator's next d20 face is `natural`, found by trying seeds. */
function stateRolling(natural: number): GameState {
  for (let index = 0; index < 2000; index += 1) {
    const seed = `loot-${index}`;
    const { state } = scenario({ seed });
    if (nextBelow(state.rng, 20)[0] + 1 === natural) return state;
  }
  throw new Error(`no seed under 2000 rolls a ${natural}`);
}

describe('lootBoxTier', () => {
  it('splits totals at 10 and 20, on both sides of each edge', () => {
    expect(lootBoxTier(9, 0)).toBe('bronze');
    expect(lootBoxTier(8, 2)).toBe('silver');
    expect(lootBoxTier(19, 0)).toBe('silver');
    expect(lootBoxTier(17, 3)).toBe('gold');
    expect(lootBoxTier(2, 0)).toBe('bronze');
  });

  it('pays no box on a natural 1 whatever the bonus', () => {
    expect(lootBoxTier(1, 25)).toBeNull();
    expect(lootBoxTier(2, -5)).toBe('bronze');
  });
});

describe('rollForLootBox', () => {
  it('gives a natural 1 one popularity and no box, and a second one makes two', () => {
    const start = stateRolling(1);
    expect('popularity' in start.players[0]).toBe(false);
    const first = rollForLootBox(beginTrace(start), 0, 'o1', 25);
    expect(first.tier).toBeNull();
    expect(eventsOfType(first.trace.events, 'dieRolled')).toEqual([
      { type: 'dieRolled', player: 0, sourceOid: 'o1', sides: 20, natural: 1, total: 26 },
    ]);
    expect(popularityOf(first.trace.state.players[0])).toBe(1);
    expect('popularity' in first.trace.state.players[1]).toBe(false);

    const again = { ...first.trace.state, rng: stateRolling(1).rng };
    const second = rollForLootBox(beginTrace(again), 0, 'o1', 0);
    expect(eventsOfType(second.trace.events, 'popularityGained')).toEqual([
      { type: 'popularityGained', player: 0, amount: 1, total: 2 },
    ]);
  });

  it('adds the bonus to any other face and leaves popularity unwritten', () => {
    const start = stateRolling(8);
    const rolled = rollForLootBox(beginTrace(start), 1, 'o2', 2);
    expect(rolled.tier).toBe('silver');
    expect(eventsOfType(rolled.trace.events, 'popularityGained')).toEqual([]);
    expect('popularity' in rolled.trace.state.players[1]).toBe(false);
    expect(rolled.trace.state.rng).toEqual(nextBelow(start.rng, 20)[1]);
  });

  it('writes no popularity key into a game that never rolls', () => {
    const { state } = scenario({ seed: 'loot-untouched' });
    expect(JSON.stringify(state.players)).not.toContain('popularity');
  });
});
