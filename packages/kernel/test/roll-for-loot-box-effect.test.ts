/** A printed loot box roll: the d20 picks one of three stated tokens, and a natural 1 pays popularity. */
import { describe, expect, it } from 'vitest';
import type { Card, TokenSpec } from '@mtg/dsl';
import { eventsOfType, pendingDecision, popularityOf, scenario, type ReduceResult } from '@mtg/kernel';
import { instant, MOUNTAIN } from './cards';
import { apply, handOidOf } from './helpers';

const box = (name: string): TokenSpec => ({ name, colors: [], subtypes: ['Crate'], keywords: [] });
const SPELL: Card = instant(
  'Test Crate Roll',
  [
    {
      kind: 'rollForLootBox',
      bonus: 2,
      bronze: box('Low Crate'),
      silver: box('Mid Crate'),
      gold: box('High Crate'),
    },
  ],
  { R: 1 },
);

function resolveRoll(seed: string): ReduceResult {
  let current = scenario({ seed, battlefield: [{ card: MOUNTAIN, controller: 0 }], hands: [[SPELL], []] });
  current = apply(current, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(current.state, 0, SPELL.name),
    targets: [null],
  });
  for (let guard = 0; guard < 6 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('roll probe lost priority');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function expectedToken(natural: number): string | null {
  if (natural === 1) return null;
  const total = natural + 2;
  if (total >= 20) return 'High Crate';
  if (total >= 10) return 'Mid Crate';
  return 'Low Crate';
}

describe('rollForLootBox as a printed effect', () => {
  it('creates exactly the token the total names, and a natural 1 creates none and pays 1 popularity', () => {
    const seen = new Set<string>();
    for (let index = 0; index < 400 && seen.size < 4; index += 1) {
      const result = resolveRoll(`crate-${index}`);
      const [roll] = eventsOfType(result.events, 'dieRolled');
      if (roll === undefined) throw new Error('the spell resolved without rolling');
      const tokens = eventsOfType(result.events, 'tokenCreated').map((event) => event.name);
      const want = expectedToken(roll.natural);
      expect({ natural: roll.natural, total: roll.total, tokens }).toEqual({
        natural: roll.natural,
        total: roll.natural + 2,
        tokens: want === null ? [] : [want],
      });
      expect(popularityOf(result.state.players[0])).toBe(want === null ? 1 : 0);
      seen.add(want ?? 'popularity');
    }
    expect([...seen].sort()).toEqual(['High Crate', 'Low Crate', 'Mid Crate', 'popularity']);
  });
});
