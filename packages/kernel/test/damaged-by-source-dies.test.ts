import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { characteristicsOf, pendingDecision, scenario, type ReduceResult } from '@mtg/kernel';
import { creature } from './cards';
import { apply, oidOf } from './helpers';

const VAMPIRE = parseCard({
  kind: 'creature',
  id: 'tst-damaged-by-vampire',
  name: 'Dying Vampire',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 39 },
  manaCost: { generic: 3, B: 2 },
  colors: ['B'],
  subtypes: ['Vampire'],
  power: 4,
  toughness: 4,
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: {
        kind: 'dies',
        subject: { damagedBySourceThisTurn: true, filter: { cardTypes: ['creature'] } },
      },
      printedSourceReference: 'thisCreature',
      effects: [
        { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
      ],
    },
  ],
} as unknown as CardInput);

const VICTIM = creature('Damaged Victim', 2, 2);
const BYSTANDER = creature('Damaged Bystander', 2, 2);

function settle(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 40 && pendingDecision(current.state) !== null; guard += 1) {
    const decision = pendingDecision(current.state)!;
    if (decision.kind === 'declareBlockers') {
      current = apply(current, {
        type: 'declareBlockers',
        player: decision.player,
        blocks:
          decision.player === 1
            ? [{ blocker: oidOf(current.state, VICTIM.name), attacker: oidOf(current.state, VAMPIRE.name) }]
            : [],
      });
    } else if (decision.kind === 'priority') {
      if (current.state.turn.step === 'endCombat' && current.state.stack.length === 0) break;
      current = apply(current, { type: 'passPriority', player: decision.player });
    } else break;
  }
  return current;
}

describe('a trigger on a creature dealt damage by this creature this turn dying', () => {
  it('fires when the creature the source damaged in combat dies', () => {
    const opened = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: VAMPIRE, controller: 0, summoningSick: false },
        { card: VICTIM, controller: 1, summoningSick: false },
      ],
    });
    const declared = apply(opened, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: oidOf(opened.state, VAMPIRE.name), defender: 1 }],
    });
    const done = settle(declared).state;
    expect(characteristicsOf(done, oidOf(done, VAMPIRE.name)).power).toBe(5);
  });

  it('does not fire for a creature the source never damaged', () => {
    const opened = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: VAMPIRE, controller: 0, summoningSick: false },
        { card: BYSTANDER, controller: 1, summoningSick: false, damage: 2 },
      ],
    });
    const declared = apply(opened, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: oidOf(opened.state, VAMPIRE.name), defender: 1 }],
    });
    const done = settle(declared).state;
    expect(characteristicsOf(done, oidOf(done, VAMPIRE.name)).power).toBe(4);
  });
});
