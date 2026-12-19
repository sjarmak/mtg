import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { hasKeyword, legalActions, pendingDecision, reduce, scenario, type ReduceResult } from '@mtg/kernel';
import { creature, lands, SWAMP } from './cards';
import { oidOf } from './helpers';

const LORD = parseCard({
  kind: 'creature',
  id: 'lord-of-the-accursed-kernel',
  name: 'Lord of the Accursed',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 2, B: 1 },
  colors: ['B'],
  subtypes: ['Zombie'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, B: 1 }, tapSelf: true },
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'menace',
          target: { kind: 'noTarget' },
          scope: 'allPermanents',
          scopeFilter: { subtypes: ['Zombie'] },
        },
      ],
    },
  ],
} as unknown as CardInput);

describe('Lord of the Accursed: All Zombies gain menace until end of turn', () => {
  it('reaches Zombies of both players, including itself, and no other creature', () => {
    const mine = creature('My Zombie', 1, 1, { subtypes: ['Zombie'] });
    const theirs = creature('Their Zombie', 1, 1, { subtypes: ['Zombie'] });
    const human = creature('Bystander Human', 1, 1, { subtypes: ['Human'] });
    const start = scenario({
      battlefield: [
        { card: LORD, controller: 0 },
        { card: mine, controller: 0 },
        { card: theirs, controller: 1 },
        { card: human, controller: 0 },
        ...lands(SWAMP, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    }).state;
    const lord = oidOf(start, LORD.name);
    const activate = legalActions(start).find((a) => a.type === 'activateAbility' && a.oid === lord);
    if (activate === undefined) throw new Error('no activation');
    let current: ReduceResult = reduce(start, activate);
    for (let guard = 0; guard < 4 && current.state.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'priority') break;
      current = reduce(current.state, { type: 'passPriority', player: decision.player });
    }
    const state = current.state;

    expect(hasKeyword(state, lord, 'menace')).toBe(true);
    expect(hasKeyword(state, oidOf(state, 'My Zombie'), 'menace')).toBe(true);
    expect(hasKeyword(state, oidOf(state, 'Their Zombie'), 'menace')).toBe(true);
    expect(hasKeyword(state, oidOf(state, 'Bystander Human'), 'menace')).toBe(false);
  });
});
