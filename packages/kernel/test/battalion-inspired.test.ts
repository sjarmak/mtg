import { describe, expect, it } from 'vitest';
import { advanceToStep, eventsOfType, reduce, scenario, type GameState } from '@mtg/kernel';
import { creature } from './cards';
import { oidOf } from './helpers';

const GAIN_THREE = [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }] as const;

const BATTALION = creature('Battalion Captain', 2, 2, {
  abilities: [{ kind: 'triggered', condition: 'selfAndTwoOthersAttack', effects: [...GAIN_THREE] }],
});
const SECOND = creature('Battalion Second', 1, 1);
const THIRD = creature('Battalion Third', 1, 1);
const FOURTH = creature('Battalion Fourth', 1, 1);

function attackWith(names: readonly string[], extra: readonly string[] = []) {
  const cards = [BATTALION, SECOND, THIRD, FOURTH];
  const start = scenario({
    battlefield: cards.map((card) => ({ card, controller: 0 as const })),
    active: 0,
    step: 'declareAttackers',
  }).state;
  return {
    start,
    declared: reduce(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [...names, ...extra].map((name) => ({ oid: oidOf(start, name), defender: 1 as const })),
    }),
  };
}

describe('Battalion', () => {
  it('does not trigger with only one other attacker', () => {
    const { declared } = attackWith([BATTALION.name, SECOND.name]);
    expect(eventsOfType(declared.events, 'abilityTriggered')).toEqual([]);
  });

  it('triggers once at exactly two other attackers and resolves for its controller', () => {
    const { start, declared } = attackWith([BATTALION.name, SECOND.name, THIRD.name]);
    expect(eventsOfType(declared.events, 'abilityTriggered')).toHaveLength(1);
    expect(declared.state.stack).toHaveLength(1);
    let current = declared;
    for (let guard = 0; guard < 6 && current.state.stack.length > 0; guard += 1) {
      const priority = current.state.turn.priority;
      if (priority === null) break;
      current = reduce(current.state, { type: 'passPriority', player: priority });
    }
    expect(current.state.stack).toHaveLength(0);
    expect(current.state.players[0].life).toBe(start.players[0].life + 3);
  });

  it('still triggers once with three other attackers ("at least two")', () => {
    const { declared } = attackWith([BATTALION.name, SECOND.name, THIRD.name, FOURTH.name]);
    expect(eventsOfType(declared.events, 'abilityTriggered')).toHaveLength(1);
  });

  it('does not trigger when the source is not attacking, however many others are', () => {
    const { declared } = attackWith([SECOND.name, THIRD.name, FOURTH.name]);
    expect(eventsOfType(declared.events, 'abilityTriggered')).toEqual([]);
  });
});

describe('Inspired', () => {
  const PAIN_SEER = creature('Inspired Seer', 2, 2, {
    abilities: [{ kind: 'triggered', condition: 'selfBecomesUntapped', effects: [...GAIN_THREE] }],
  });
  const BYSTANDER = creature('Inspired Bystander', 2, 2);

  function toNextUpkeep(state: GameState) {
    return advanceToStep({ state, events: [] }, 'upkeep');
  }

  it('triggers when its controller untap step untaps the tapped source', () => {
    const start = scenario({
      battlefield: [{ card: PAIN_SEER, controller: 0, tapped: true }],
      active: 1,
      step: 'end',
    }).state;
    const upkeep = toNextUpkeep(start);
    expect(upkeep.state.turn.active).toBe(0);
    expect(upkeep.state.stack).toHaveLength(1);
    expect(eventsOfType(upkeep.events, 'permanentUntapped')).toHaveLength(1);
  });

  it('does not trigger for an already untapped source', () => {
    const start = scenario({
      battlefield: [{ card: PAIN_SEER, controller: 0, tapped: false }],
      active: 1,
      step: 'end',
    }).state;
    expect(toNextUpkeep(start).state.stack).toHaveLength(0);
  });

  it('does not trigger when a different creature untaps', () => {
    const start = scenario({
      battlefield: [
        { card: PAIN_SEER, controller: 0 },
        { card: BYSTANDER, controller: 0, tapped: true },
      ],
      active: 1,
      step: 'end',
    }).state;
    const upkeep = toNextUpkeep(start);
    expect(eventsOfType(upkeep.events, 'permanentUntapped').map((event) => event.oid)).toEqual([
      oidOf(start, BYSTANDER.name),
    ]);
    expect(upkeep.state.stack).toHaveLength(0);
  });

  it('does not trigger for a tapped source whose controller is not the untapping player', () => {
    const start = scenario({
      battlefield: [{ card: PAIN_SEER, controller: 1, tapped: true }],
      active: 1,
      step: 'end',
    }).state;
    expect(toNextUpkeep(start).state.stack).toHaveLength(0);
  });
});
