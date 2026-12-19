import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  hasKeyword,
  lookupObject,
  moveObject,
  pendingDecision,
  scenario,
  type ReduceResult,
} from '@mtg/kernel';
import { apply, handOidOf } from './helpers';

const base = { rarity: 'common', set: { code: 'TST', collectorNumber: 1 }, manaCost: {} };
const BODY = parseCard({
  ...base,
  kind: 'creature',
  id: 'flying-body',
  name: 'Flying Body',
  power: 2,
  toughness: 3,
});
const EFFECT = {
  kind: 'putCounters',
  counter: 'plusOnePlusOne',
  count: 1,
  target: { kind: 'noTarget' },
  scope: 'permanentsYouControl',
  scopeFilter: { cardTypes: ['creature'] },
  grantFlyingUntilYourNextTurn: true,
} as const;
const SPELL = parseCard({
  ...base,
  kind: 'sorcery',
  id: 'next-flight',
  name: 'Next Flight',
  effects: [EFFECT],
});

function advanceTurn(start: ReduceResult, seat: 0 | 1) {
  let current = start;
  for (let guard = 0; guard < 100; guard += 1) {
    if (current.state.turn.number > start.state.turn.number && current.state.turn.active === seat)
      return current;
    const decision = pendingDecision(current.state);
    const action = decision?.options.find(
      (option) =>
        option.type === 'passPriority' ||
        (option.type === 'declareAttackers' && option.attackers.length === 0) ||
        (option.type === 'declareBlockers' && option.blocks.length === 0),
    );
    if (action === undefined) throw new Error(`unexpected flying-proof decision ${decision?.kind}`);
    current = apply(current, action);
  }
  throw new Error('flying proof did not advance turn');
}

describe('the exact next-turn counter and flying cohort', () => {
  it('freezes recipients, survives source departure and cleanup, and ends before the next own turn', () => {
    for (const seat of [0, 1] as const) {
      const other = seat === 0 ? 1 : 0;
      let current = scenario({
        active: seat,
        hands: seat === 0 ? [[SPELL], []] : [[], [SPELL]],
        battlefield: [
          { card: BODY, controller: seat },
          { card: BODY, controller: seat },
          { card: BODY, controller: other },
        ],
      });
      const [first, second, opponent] = current.state.battlefield;
      current = apply(current, {
        type: 'castSpell',
        player: seat,
        oid: handOidOf(current.state, seat, SPELL.name),
        targets: [null],
      });
      current = apply(current, { type: 'passPriority', player: seat });
      current = apply(current, { type: 'passPriority', player: other });
      expect(hasKeyword(current.state, first!, 'flying')).toBe(true);
      expect(hasKeyword(current.state, second!, 'flying')).toBe(true);
      expect(hasKeyword(current.state, opponent!, 'flying')).toBe(false);
      expect(lookupObject(current.state.objects, first!)!.counters.plusOnePlusOne).toBe(1);
      current = moveObject(current, first!, 'exile');
      current = moveObject(current, first!, 'battlefield');
      expect(hasKeyword(current.state, first!, 'flying')).toBe(false);
      current = advanceTurn(current, other);
      expect(hasKeyword(current.state, second!, 'flying')).toBe(true);
      expect(hasKeyword(current.state, first!, 'flying')).toBe(false);
      current = advanceTurn(current, seat);
      expect(hasKeyword(current.state, second!, 'flying')).toBe(false);
      expect(lookupObject(current.state.objects, second!)!.counters.plusOnePlusOne).toBe(1);
    }
  });

  it('refuses changes outside the exact printed counter/flying shape', () => {
    for (const mutation of [
      { count: 2 },
      { counter: 'minusOneMinusOne' },
      { scope: 'allCreatures' },
      { scopeFilter: { cardTypes: ['artifact'] } },
      { keyword: 'haste' },
      { target: { kind: 'targetCreature' } },
      { timing: 'nextEndStep' },
      { recipientCondition: { kind: 'hasColor', color: 'W' } },
    ])
      expect(() => parseCard({ ...SPELL, effects: [{ ...EFFECT, ...mutation }] })).toThrow();
  });
});
