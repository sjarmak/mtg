/** Kragma Warcaller: "Whenever a Minotaur you control attacks, it gets +2/+0 until end of turn." */
import { parseCard } from '@mtg/dsl';
import { characteristicsOf, pendingDecision, reduce, scenario, type ReduceResult } from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature } from './cards';
import { apply, oidOf } from './helpers';

const WARCALLER = parseCard({
  kind: 'creature',
  id: 'ths-kragma-warcaller-kernel',
  name: 'Kragma Warcaller',
  rarity: 'uncommon',
  set: { code: 'THS', collectorNumber: 1 },
  manaCost: { generic: 3, B: 1, R: 1 },
  colors: ['B', 'R'],
  subtypes: ['Minotaur', 'Warrior'],
  power: 2,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      attackingCreatureSubtype: 'Minotaur',
      effects: [
        { kind: 'pumpUntilEndOfTurn', power: 2, toughness: 0, target: { kind: 'triggeringCreature' } },
      ],
    },
  ],
});

const MINOTAUR = creature('Warcaller Minotaur', 2, 2, { subtypes: ['Minotaur'] });
const IDLE_MINOTAUR = creature('Warcaller Idle Minotaur', 2, 2, { subtypes: ['Minotaur'] });
const GOBLIN = creature('Warcaller Goblin', 2, 2, { subtypes: ['Goblin'] });

function resolveAll(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 30 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error(`paused at ${decision?.kind ?? 'none'}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

const powerOf = (result: ReduceResult, name: string): number | undefined =>
  characteristicsOf(result.state, oidOf(result.state, name)).power;

describe('Kragma Warcaller kernel execution', () => {
  it('pumps each attacking Minotaur you control and no other creature', () => {
    const opened = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: WARCALLER, controller: 0, summoningSick: false },
        { card: MINOTAUR, controller: 0, summoningSick: false },
        { card: IDLE_MINOTAUR, controller: 0, summoningSick: false },
        { card: GOBLIN, controller: 0, summoningSick: false },
      ],
    });
    const declared = reduce(opened.state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [WARCALLER, MINOTAUR, GOBLIN].map((card) => ({
        oid: oidOf(opened.state, card.name),
        defender: 1 as const,
      })),
    });

    expect(declared.events.filter((event) => event.type === 'abilityTriggered')).toHaveLength(2);
    const resolved = resolveAll(declared);
    expect(powerOf(resolved, 'Kragma Warcaller')).toBe(4);
    expect(powerOf(resolved, 'Warcaller Minotaur')).toBe(4);
    expect(powerOf(resolved, 'Warcaller Idle Minotaur')).toBe(2);
    expect(powerOf(resolved, 'Warcaller Goblin')).toBe(2);
    expect(characteristicsOf(resolved.state, oidOf(resolved.state, 'Warcaller Minotaur')).toughness).toBe(2);
  });

  it("ignores a Minotaur attacking under another player's control", () => {
    const opened = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: WARCALLER, controller: 1, summoningSick: false },
        { card: MINOTAUR, controller: 0, summoningSick: false },
      ],
    });
    const declared = reduce(opened.state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: oidOf(opened.state, MINOTAUR.name), defender: 1 }],
    });

    expect(declared.events.filter((event) => event.type === 'abilityTriggered')).toEqual([]);
  });
});
