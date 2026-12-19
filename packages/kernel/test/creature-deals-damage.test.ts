import { parseCard } from '@mtg/dsl';
import type { CardInput } from '@mtg/dsl';
import {
  counterCount,
  legalActions,
  lookupObject,
  playerOf,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature } from './cards';
import { apply, oidOf } from './helpers';

const BITE_WALKER = parseCard({
  kind: 'planeswalker',
  id: 'bite-garruk',
  name: 'Garruk Relentless',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 901 },
  manaCost: { generic: 3, G: 1 },
  colors: ['G'],
  supertypes: ['legendary'],
  subtypes: ['Garruk'],
  startingLoyalty: 3,
  printedLoyaltyUnbracketed: true,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {} },
      loyaltyCost: 0,
      effects: [
        {
          kind: 'dealDamage',
          amount: 3,
          target: { kind: 'targetCreature' },
          printedSourceReference: 'cardNameFirstWord',
        },
        {
          kind: 'dealDamage',
          amount: { kind: 'thatCreaturePower' },
          target: { kind: 'selfPermanent' },
          source: 'thatCreature',
          printedPronoun: 'him',
        },
      ],
    },
  ],
} as CardInput);

function resolve(current: ReduceResult): ReduceResult {
  return apply(apply(current, { type: 'passPriority', player: 0 }), { type: 'passPriority', player: 1 });
}

function bite(start: ReduceResult, victim: string): ReduceResult {
  const walker = oidOf(start.state, 'Garruk Relentless');
  const action = legalActions(start.state).find(
    (candidate) =>
      candidate.type === 'activateAbility' &&
      candidate.oid === walker &&
      candidate.targets[0]?.kind === 'permanent' &&
      candidate.targets[0].oid === victim,
  );
  if (action === undefined) throw new Error('the ability was not offered against that creature');
  return resolve(apply(start, action));
}

function loyalty(state: GameState, oid: string): number {
  return counterCount(lookupObject(state.objects, oid)!.counters, 'loyalty');
}

describe('that creature deals damage equal to its power (CR 120.3, 608.2h)', () => {
  it('takes loyalty off the walker equal to the creature power, not the 3 the walker dealt', () => {
    const start = scenario({
      battlefield: [
        { card: BITE_WALKER, controller: 0, loyalty: 5 },
        { card: creature('Wall', 2, 5), controller: 1 },
      ],
    });
    const done = bite(start, oidOf(start.state, 'Wall'));
    expect(loyalty(done.state, oidOf(start.state, 'Garruk Relentless'))).toBe(3);
    expect(lookupObject(done.state.objects, oidOf(start.state, 'Wall'))!.damage).toBe(3);
  });

  it('still deals its damage when the first damage is lethal to it, because state-based actions wait', () => {
    const start = scenario({
      battlefield: [
        { card: BITE_WALKER, controller: 0, loyalty: 5 },
        { card: creature('Bear', 3, 3), controller: 1 },
      ],
    });
    const walker = oidOf(start.state, 'Garruk Relentless');
    const done = bite(start, oidOf(start.state, 'Bear'));
    expect(done.state.battlefield).not.toContain(oidOf(start.state, 'Bear'));
    expect(loyalty(done.state, walker)).toBe(2);
  });

  it('makes the creature the damage source: its lifelink pays its controller', () => {
    const start = scenario({
      life: [20, 20],
      battlefield: [
        { card: BITE_WALKER, controller: 0, loyalty: 5 },
        { card: creature('Leech', 2, 5, { keywords: ['lifelink'] }), controller: 1 },
      ],
    });
    const done = bite(start, oidOf(start.state, 'Leech'));
    expect(playerOf(done.state, 1).life).toBe(22);
    expect(playerOf(done.state, 0).life).toBe(20);
  });

  it('kills the walker when the creature power equals its remaining loyalty', () => {
    const start = scenario({
      battlefield: [
        { card: BITE_WALKER, controller: 0, loyalty: 2 },
        { card: creature('Wall', 2, 5), controller: 1 },
      ],
    });
    const walker = oidOf(start.state, 'Garruk Relentless');
    const done = bite(start, oidOf(start.state, 'Wall'));
    expect(done.state.battlefield).not.toContain(walker);
  });
});
