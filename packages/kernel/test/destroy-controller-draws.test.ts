import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { parseCard, validateCard, validateCards } from '@mtg/dsl';
import type { GameState, ObjectId } from '@mtg/kernel';
import { lookupObject, reduce, reduceAll, scenario, withObjects } from '@mtg/kernel';
import { creature, PLAINS, SWAMP } from './cards';
import { handOidOf, oidOf } from './helpers';

const PROBE: Card = parseCard({
  kind: 'sorcery',
  id: 'controller-draws-probe',
  name: 'Controller Draws',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 904 },
  manaCost: { B: 1 },
  colors: ['B'],
  effects: [
    { kind: 'destroyPermanent', target: { kind: 'targetCreature' } },
    { kind: 'drawCards', count: 2, target: { kind: 'thatCreaturesController' } },
  ],
} as unknown as CardInput);

type Seat = 0 | 1;
const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);

function board(caster: Seat, owner: Seat) {
  const built = scenario({
    active: caster,
    battlefield: [
      { card: creature('Probe Target', 2, 2), controller: owner },
      { card: SWAMP, controller: caster },
    ],
    hands: caster === 0 ? [[PROBE], []] : [[], [PROBE]],
    libraries: [
      [PLAINS, PLAINS, PLAINS, PLAINS],
      [PLAINS, PLAINS, PLAINS, PLAINS],
    ],
  }).state;
  return {
    state: { ...built, turn: { ...built.turn, priority: caster } },
    oid: oidOf(built, 'Probe Target'),
  };
}

const cast = (state: GameState, caster: Seat, oid: ObjectId) =>
  reduce(state, {
    type: 'castSpell',
    player: caster,
    oid: handOidOf(state, caster, PROBE.name),
    targets: [{ kind: 'permanent', oid }, null],
  });

const settle = (state: GameState, caster: Seat) =>
  reduceAll(state, [
    { type: 'passPriority', player: caster },
    { type: 'passPriority', player: other(caster) },
  ]);

const handSize = (state: GameState, seat: Seat) => state.players[seat].hand.length;

describe('destroy target creature, its controller draws two cards', () => {
  it('validates', () => {
    expect(validateCards([PROBE])).toEqual([]);
  });

  it.each([0, 1] as const)(
    'the destroyed creature controller, not the caster, draws (caster seat %i)',
    (caster) => {
      const { state, oid } = board(caster, other(caster));
      const before = [handSize(state, 0), handSize(state, 1)];
      const done = settle(cast(state, caster, oid).state, caster);
      expect(lookupObject(done.state.objects, oid)?.zone).toBe('graveyard');
      const victim = other(caster);
      expect(handSize(done.state, victim)).toBe(before[victim]! + 2);
      expect(handSize(done.state, caster)).toBe(before[caster]! - 1);
    },
  );

  it('draws for the caster when the caster destroys their own creature', () => {
    const { state, oid } = board(0, 0);
    const before = handSize(state, 0);
    const done = settle(cast(state, 0, oid).state, 0);
    expect(handSize(done.state, 0)).toBe(before - 1 + 2);
    expect(handSize(done.state, 1)).toBe(handSize(state, 1));
  });

  it('draws for the current controller, not the owner, when control changed after casting', () => {
    const { state, oid } = board(0, 1);
    const onStack = cast(state, 0, oid).state;
    const object = lookupObject(onStack.objects, oid);
    if (object === undefined) throw new Error('target disappeared');
    const stolen: GameState = {
      ...onStack,
      objects: withObjects(onStack.objects, { [oid]: { ...object, controller: 0 } }),
    };
    const before = [handSize(stolen, 0), handSize(stolen, 1)];
    const done = settle(stolen, 0);
    expect(handSize(done.state, 0)).toBe(before[0]! + 2);
    expect(handSize(done.state, 1)).toBe(before[1]);
  });

  it('draws nothing when the creature left and returned as a new object before resolution', () => {
    const { state, oid } = board(0, 1);
    const onStack = cast(state, 0, oid).state;
    const object = lookupObject(onStack.objects, oid);
    if (object === undefined) throw new Error('target disappeared');
    const returned: GameState = {
      ...onStack,
      objects: withObjects(onStack.objects, {
        [oid]: { ...object, incarnation: (object.incarnation ?? 0) + 1 },
      }),
    };
    const before = [handSize(returned, 0), handSize(returned, 1)];
    const done = settle(returned, 0);
    expect(lookupObject(done.state.objects, oid)?.zone).toBe('battlefield');
    expect([handSize(done.state, 0), handSize(done.state, 1)]).toEqual(before);
  });

  it('property: every draw count 1..4 and both seats moves exactly that many cards to the controller', () => {
    let checked = 0;
    for (const caster of [0, 1] as const)
      for (let count = 1; count <= 4; count += 1) {
        const card = parseCard({
          ...PROBE,
          id: `draw-${count}`,
          effects: [
            { kind: 'destroyPermanent', target: { kind: 'targetCreature' } },
            { kind: 'drawCards', count, target: { kind: 'thatCreaturesController' } },
          ],
        } as unknown as CardInput);
        const built = scenario({
          active: caster,
          battlefield: [
            { card: creature('Probe Target', 2, 2), controller: other(caster) },
            { card: SWAMP, controller: caster },
          ],
          hands: caster === 0 ? [[card], []] : [[], [card]],
          libraries: [
            [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
            [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
          ],
        }).state;
        const state = { ...built, turn: { ...built.turn, priority: caster } };
        const oid = oidOf(built, 'Probe Target');
        const casted = reduce(state, {
          type: 'castSpell',
          player: caster,
          oid: handOidOf(state, caster, card.name),
          targets: [{ kind: 'permanent', oid }, null],
        });
        const done = settle(casted.state, caster);
        expect(handSize(done.state, other(caster)), `${caster} ${count}`).toBe(
          handSize(state, other(caster)) + count,
        );
        checked += 1;
      }
    expect(checked).toBe(8);
  });
});

describe('thatCreaturesController as a draw target needs a single earlier creature choice', () => {
  const effects = (list: readonly unknown[]) =>
    parseCard({ ...PROBE, effects: list } as unknown as CardInput);
  const draw = { kind: 'drawCards', count: 2, target: { kind: 'thatCreaturesController' } };

  it('refuses a first-clause use', () => {
    expect(() => validateCard(effects([draw]))).toThrow(/thatCreaturesController|referent|ILLEGAL/);
  });

  it('refuses a non-creature chooser', () => {
    expect(() =>
      validateCard(
        effects([{ kind: 'destroyPermanent', target: { kind: 'targetArtifactOrEnchantment' } }, draw]),
      ),
    ).toThrow(/ILLEGAL/);
  });
});
