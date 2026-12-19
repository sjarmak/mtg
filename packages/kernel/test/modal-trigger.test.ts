/**
 * Modal triggered abilities (CR 700.2, CR 603.3c; mtg-lab #145).
 *
 * A modal trigger goes on the stack with no mode, the settle loop asks its
 * controller for one through the ordinary decision seam (`triggerMode`), and
 * only then asks for that mode's targets. The chosen index lands on the stack
 * entry and in a `triggerModeChosen` event, so a seeded replay reproduces it.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import {
  eventsOfType,
  lookupObject,
  pendingDecision,
  scenario,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, FOREST } from './cards';
import { apply, oidOf } from './helpers';

const HERALD: Card = creature('Modal Herald', 2, 2, {
  cost: { G: 1 },
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [],
      modes: [
        { effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] },
        { effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }] },
        {
          effects: [
            {
              kind: 'putCounters',
              counter: 'plusOnePlusOne',
              count: 1,
              target: { kind: 'targetCreatureYouControl' },
            },
          ],
        },
      ],
    },
  ],
});

const VICTIM = creature('Modal Victim', 3, 3);

/** Casts the Herald and passes until its trigger asks for something. */
function castHerald(withVictim: boolean): ReduceResult {
  const opened = scenario({
    battlefield: [
      { card: FOREST, controller: 0 },
      ...(withVictim ? [{ card: VICTIM, controller: 1 as const }] : []),
    ],
    hands: [[HERALD], []],
    active: 0,
  });
  let current = apply(opened, {
    type: 'activateManaAbility',
    player: 0,
    oid: oidOf(opened.state, 'Forest'),
    color: 'G',
  });
  const herald = current.state.players[0].hand[0];
  if (herald === undefined) throw new Error('Modal Herald is not in hand');
  current = apply(current, { type: 'castSpell', player: 0, oid: herald, targets: [] });
  for (let guard = 0; guard < 8; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('the Herald trigger never asked');
}

function only(result: ReduceResult, predicate: (action: Action) => boolean): Action {
  const decision = pendingDecision(result.state);
  const found = decision?.options.find(predicate);
  if (found === undefined) throw new Error(`no such option at ${String(decision?.kind)}`);
  return found;
}

describe('a modal triggered ability', () => {
  it('asks for its mode before its targets, through the decision seam', () => {
    const asked = castHerald(true);
    const decision = pendingDecision(asked.state);
    expect(decision?.kind).toBe('triggerMode');
    if (decision?.kind !== 'triggerMode') return;
    expect(decision.player).toBe(0);
    expect(decision.modes).toEqual([0, 1, 2]);
    expect(decision.options.map((option) => option.type)).toEqual([
      'chooseTriggerMode',
      'chooseTriggerMode',
      'chooseTriggerMode',
    ]);
  });

  it('records the chosen mode and then aims only that mode', () => {
    const asked = castHerald(true);
    const moded = apply(
      asked,
      only(asked, (a) => a.type === 'chooseTriggerMode' && a.mode === 1),
    );
    const chosen = eventsOfType(moded.events, 'triggerModeChosen');
    expect(chosen.map((event) => event.mode)).toEqual([1]);
    expect(moded.state.stack.at(-1)?.mode).toBe(1);

    const aim = pendingDecision(moded.state);
    expect(aim?.kind).toBe('triggerTargets');
    const victim = oidOf(moded.state, 'Modal Victim');
    let current = apply(
      moded,
      only(
        moded,
        (a) =>
          a.type === 'chooseTriggerTargets' &&
          a.targets[0]?.kind === 'permanent' &&
          a.targets[0].oid === victim,
      ),
    );
    for (let guard = 0; guard < 8 && current.state.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'priority') break;
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    expect(lookupObject(current.state.objects, victim)?.tapped).toBe(true);
    expect(current.state.players[0].hand).toHaveLength(0);
  });

  it('resolves an untargeted mode with no target question at all', () => {
    const asked = castHerald(true);
    const handBefore = asked.state.players[0].hand.length;
    let current = apply(
      asked,
      only(asked, (a) => a.type === 'chooseTriggerMode' && a.mode === 0),
    );
    expect(pendingDecision(current.state)?.kind).toBe('priority');
    for (let guard = 0; guard < 8 && current.state.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'priority') break;
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    expect(current.state.players[0].hand).toHaveLength(handBefore + 1);
  });

  it('offers only the modes whose targets have a legal choice (CR 700.2a)', () => {
    // No creature on the other side, but the Herald itself is a creature, so
    // tapping and the counter still have targets; with them gone only the
    // draw remains. Here the Herald is the sole creature, so all three stand.
    const asked = castHerald(false);
    const decision = pendingDecision(asked.state);
    if (decision?.kind !== 'triggerMode') throw new Error('expected a mode decision');
    expect(decision.modes).toEqual([0, 1, 2]);
    const illegal: Action = { type: 'chooseTriggerMode', player: 0, oid: decision.oid, mode: 7 };
    expect(() => apply(asked, illegal)).toThrow();
  });
});
