import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { parseCard, validateCards } from '@mtg/dsl';
import type { GameState, ObjectId } from '@mtg/kernel';
import { lookupObject, reduce, reduceAll, scenario, targetChoicesFor, withObjects } from '@mtg/kernel';
import { artifact, creature, enchantment, PLAINS } from './cards';
import { handOidOf, oidOf } from './helpers';

const VALUE = { kind: 'thatPermanentManaValue' } as const;
const gain = { kind: 'gainLife', amount: VALUE, target: { kind: 'noTarget' } } as const;

const spell = (name: string, kind: 'instant' | 'sorcery', target: unknown): Card =>
  parseCard({
    kind,
    id: `${name.toLowerCase().replaceAll(' ', '-')}-probe`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 903 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    effects: [{ kind: 'destroyPermanent', target }, gain],
  } as unknown as CardInput);

const DIVINE = spell('Divine Offering', 'instant', {
  kind: 'targetPermanent',
  filter: { cardTypes: ['artifact'] },
});
const SERENE = spell('Serene Offering', 'instant', {
  kind: 'targetPermanent',
  filter: { cardTypes: ['enchantment'] },
});
const GRASP = spell('Terashis Grasp', 'sorcery', { kind: 'targetArtifactOrEnchantment' });

type Seat = 0 | 1;
const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);
const LIFE: readonly [number, number] = [10, 30];

function board(caster: Seat, spellCard: Card, owner: Seat, target: Card) {
  const built = scenario({
    active: caster,
    life: [...LIFE],
    battlefield: [
      { card: target, controller: owner },
      { card: creature('Bystander', 2, 2), controller: owner },
      { card: PLAINS, controller: caster },
      { card: PLAINS, controller: caster },
    ],
    hands: caster === 0 ? [[spellCard], []] : [[], [spellCard]],
  }).state;
  const oid = oidOf(built, target.name);
  return { state: { ...built, turn: { ...built.turn, priority: caster } }, oid };
}

const cast = (state: GameState, caster: Seat, spellCard: Card, oid: ObjectId) =>
  reduce(state, {
    type: 'castSpell',
    player: caster,
    oid: handOidOf(state, caster, spellCard.name),
    targets: [{ kind: 'permanent', oid }, null],
  });

const settle = (state: GameState, caster: Seat) =>
  reduceAll(state, [
    { type: 'passPriority', player: caster },
    { type: 'passPriority', player: other(caster) },
  ]);

describe('Divine Offering, Serene Offering and Terashi’s Grasp: the mana value of the destroyed permanent', () => {
  it('validates as cards', () => {
    expect(validateCards([DIVINE, SERENE, GRASP])).toEqual([]);
  });

  it('offers only the permanents its target names', () => {
    const rock = artifact('Probe Rock', { generic: 3 });
    const aura = enchantment('Probe Wall', { generic: 1, W: 1 });
    const built = scenario({
      active: 0,
      battlefield: [
        { card: rock, controller: 1 },
        { card: aura, controller: 1 },
        { card: creature('Bystander', 2, 2), controller: 1 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[DIVINE], []],
    }).state;
    const rockOid = oidOf(built, 'Probe Rock');
    const wallOid = oidOf(built, 'Probe Wall');
    const bystander = oidOf(built, 'Bystander');
    expect(targetChoicesFor(built, DIVINE, 0)[0]).toEqual([{ kind: 'permanent', oid: rockOid }]);
    expect(targetChoicesFor(built, SERENE, 0)[0]).toEqual([{ kind: 'permanent', oid: wallOid }]);
    const grasp = targetChoicesFor(built, GRASP, 0)[0];
    expect(grasp).toContainEqual({ kind: 'permanent', oid: rockOid });
    expect(grasp).toContainEqual({ kind: 'permanent', oid: wallOid });
    expect(grasp).not.toContainEqual({ kind: 'permanent', oid: bystander });
  });

  it.each([0, 1] as const)(
    'destroys the artifact and pays the caster its mana value (caster seat %i)',
    (caster) => {
      const { state, oid } = board(caster, DIVINE, other(caster), artifact('Probe Rock', { generic: 4 }));
      const done = settle(cast(state, caster, DIVINE, oid).state, caster);
      expect(lookupObject(done.state.objects, oid)?.zone).toBe('graveyard');
      expect(done.state.players[caster].life).toBe(LIFE[caster]! + 4);
      expect(done.state.players[other(caster)].life).toBe(LIFE[other(caster)]);
    },
  );

  it.each([0, 1] as const)(
    'destroys the enchantment and pays the caster its mana value (caster seat %i)',
    (caster) => {
      const { state, oid } = board(
        caster,
        SERENE,
        other(caster),
        enchantment('Probe Wall', { generic: 1, W: 2 }),
      );
      const done = settle(cast(state, caster, SERENE, oid).state, caster);
      expect(lookupObject(done.state.objects, oid)?.zone).toBe('graveyard');
      expect(done.state.players[caster].life).toBe(LIFE[caster]! + 3);
    },
  );

  it('pays the caster even when the caster destroys their own permanent', () => {
    const { state, oid } = board(0, DIVINE, 0, artifact('Probe Rock', { generic: 2 }));
    const done = settle(cast(state, 0, DIVINE, oid).state, 0);
    expect(done.state.players[0].life).toBe(LIFE[0]! + 2);
    expect(done.state.players[1].life).toBe(LIFE[1]);
  });

  it('Terashi’s Grasp pays for an artifact and for an enchantment alike', () => {
    for (const target of [
      artifact('Probe Rock', { generic: 5 }),
      enchantment('Probe Rock', { generic: 5 }),
    ]) {
      const { state, oid } = board(0, GRASP, 1, target);
      const done = settle(cast(state, 0, GRASP, oid).state, 0);
      expect(lookupObject(done.state.objects, oid)?.zone).toBe('graveyard');
      expect(done.state.players[0].life).toBe(LIFE[0]! + 5);
    }
  });

  it('pays nothing for a zero-mana-value permanent', () => {
    const { state, oid } = board(0, DIVINE, 1, artifact('Probe Rock', {}));
    const done = settle(cast(state, 0, DIVINE, oid).state, 0);
    expect(lookupObject(done.state.objects, oid)?.zone).toBe('graveyard');
    expect(done.state.players[0].life).toBe(LIFE[0]);
  });

  it('does nothing when the permanent has left and returned as a new object before resolution', () => {
    const { state, oid } = board(0, DIVINE, 1, artifact('Probe Rock', { generic: 4 }));
    const onStack = cast(state, 0, DIVINE, oid).state;
    const object = lookupObject(onStack.objects, oid);
    if (object === undefined) throw new Error('target disappeared');
    const returned: GameState = {
      ...onStack,
      objects: withObjects(onStack.objects, {
        [oid]: { ...object, incarnation: (object.incarnation ?? 0) + 1 },
      }),
    };
    const done = settle(returned, 0);
    expect(lookupObject(done.state.objects, oid)?.zone).toBe('battlefield');
    expect(done.state.players[0].life).toBe(LIFE[0]);
  });

  it('property: every mana value 0..9 from both seats pays exactly that value', () => {
    let checked = 0;
    for (const caster of [0, 1] as const)
      for (let value = 0; value <= 9; value += 1)
        for (const [spellCard, make] of [
          [DIVINE, artifact],
          [SERENE, enchantment],
          [GRASP, artifact],
          [GRASP, enchantment],
        ] as const) {
          const { state, oid } = board(
            caster,
            spellCard,
            other(caster),
            make('Probe Rock', { generic: value }),
          );
          const done = settle(cast(state, caster, spellCard, oid).state, caster);
          expect(done.state.players[caster].life, `${caster} ${value} ${spellCard.name}`).toBe(
            LIFE[caster]! + value,
          );
          expect(done.state.players[other(caster)].life).toBe(LIFE[other(caster)]);
          checked += 1;
        }
    expect(checked).toBe(80);
  });
});
