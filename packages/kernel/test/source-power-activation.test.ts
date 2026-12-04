import { validateCard, type AbilityInput } from '@mtg/dsl';
import { beginTrace, pendingDecision, powerOf, scenario, type ReduceResult } from '@mtg/kernel';
import { expect, it } from 'vitest';
import { moveObject } from '../src/zones';
import { creature, instant, MOUNTAIN } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const damage = {
  kind: 'dealDamage',
  amount: { kind: 'sourcePower' },
  target: { kind: 'anyTarget' },
} as const;
const activation = {
  kind: 'activated',
  cost: { mana: {}, tapSelf: true },
  effects: [damage],
} satisfies AbilityInput;

function resolveTop(start: ReduceResult): ReduceResult {
  let current = start;
  for (let i = 0; i < 2; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('expected priority to pass');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

it.each(['present', 'departed', 'returned', 'departed twice'] as const)(
  'reads resolution power from the original source, %s',
  (position) => {
    const card = creature('Power Witness', 2, 4, { abilities: [activation] });
    const pump = instant('Sudden Strength', [
      { kind: 'pumpUntilEndOfTurn', power: 5, toughness: 0, target: { kind: 'targetCreature' } },
    ]);
    const bounce = instant('Sudden Retreat', [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }]);
    const start = scenario({
      battlefield: [
        { card, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[pump, bounce], []],
    });
    const oid = oidOf(start.state, card.name);
    const activated = apply(start, {
      type: 'activateAbility',
      player: 0,
      oid,
      abilityIndex: 0,
      targets: [{ kind: 'player', player: 1 }],
      sacrifices: [],
    });
    const cast = (current: ReduceResult, name: string): ReduceResult =>
      resolveTop(
        apply(current, {
          type: 'castSpell',
          player: 0,
          oid: handOidOf(current.state, 0, name),
          targets: [{ kind: 'permanent', oid }],
        }),
      );
    let current = cast(activated, pump.name);
    expect(powerOf(current.state, oid)).toBe(7);
    if (position !== 'present') current = cast(current, bounce.name);
    if (position === 'returned' || position === 'departed twice') {
      let trace = moveObject(beginTrace(current.state), oid, 'battlefield');
      expect(powerOf(trace.state, oid)).toBe(2);
      if (position === 'departed twice') trace = moveObject(trace, oid, 'graveyard');
      current = { state: trace.state, events: [...current.events, ...trace.events] };
    }
    const resolved = resolveTop(current);
    expect(resolved.state.stack).toHaveLength(0);
    expect(resolved.state.players[1].life).toBe(13);
  },
);

it.each([
  { ...activation, cost: { ...activation.cost, sacrificeSelf: true } },
  { ...activation, activationZone: 'graveyard' },
  { ...activation, effects: [damage, damage] },
  { kind: 'triggered', condition: 'selfEnters', effects: [damage] },
])('rejects a source-power read outside the closed activation shape (%j)', (ability) => {
  const card = creature('Power Witness', 2, 4);
  expect(validateCard({ ...card, abilities: [ability] })).toContainEqual(
    expect.objectContaining({ message: expect.stringContaining('source power requires') }),
  );
});
