import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { parseCard, validateCards } from '@mtg/dsl';
import type { GameState, ObjectId } from '@mtg/kernel';
import { lookupObject, reduce, reduceAll, scenario, targetChoicesFor, withObjects } from '@mtg/kernel';
import { creature, PLAINS } from './cards';
import { handOidOf, oidOf } from './helpers';

const SWORDS: Card = parseCard({
  kind: 'instant',
  id: 'swords-to-plowshares-probe',
  name: 'Swords to Plowshares',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 901 },
  manaCost: { W: 1 },
  colors: ['W'],
  effects: [
    { kind: 'exileTarget', target: { kind: 'targetCreature' } },
    { kind: 'gainLife', amount: { kind: 'thatCreaturePower' }, target: { kind: 'thatCreaturesController' } },
  ],
} as unknown as CardInput);

const CHASTISE: Card = parseCard({
  kind: 'instant',
  id: 'chastise-probe',
  name: 'Chastise',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 902 },
  manaCost: { generic: 3, W: 1 },
  colors: ['W'],
  effects: [
    { kind: 'destroyPermanent', target: { kind: 'targetCreature', filter: { combat: 'attacking' } } },
    { kind: 'gainLife', amount: { kind: 'thatCreaturePower' }, target: { kind: 'noTarget' } },
  ],
} as unknown as CardInput);

const lord = (bonus: number) =>
  creature('Probe Lord', 1, 5, {
    abilities: [
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        modification: { kind: 'statBonus', power: bonus, toughness: 0 },
      },
    ],
  });

type Seat = 0 | 1;
const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);
const LIFE: readonly [number, number] = [10, 30];

function swordsBoard(caster: Seat, owner: Seat, power: number, bonus: number) {
  const target = creature('Probe Target', power, 3);
  const built = scenario({
    active: caster,
    life: [...LIFE],
    battlefield: [
      { card: target, controller: owner },
      ...(bonus === 0 ? [] : [{ card: lord(bonus), controller: owner }]),
      { card: PLAINS, controller: caster },
    ],
    hands: caster === 0 ? [[SWORDS], []] : [[], [SWORDS]],
  }).state;
  const oid = oidOf(built, 'Probe Target');
  return { state: { ...built, turn: { ...built.turn, priority: caster } }, oid };
}

const castSwords = (state: GameState, caster: Seat, oid: ObjectId) =>
  reduce(state, {
    type: 'castSpell',
    player: caster,
    oid: handOidOf(state, caster, SWORDS.name),
    targets: [{ kind: 'permanent', oid }, null],
  });

const settle = (state: GameState, caster: Seat) =>
  reduceAll(state, [
    { type: 'passPriority', player: caster },
    { type: 'passPriority', player: other(caster) },
  ]);

describe('Swords to Plowshares: the last known power of the exiled creature', () => {
  it('validates as a card and offers every creature', () => {
    expect(validateCards([SWORDS, CHASTISE])).toEqual([]);
    const { state, oid } = swordsBoard(0, 1, 3, 1);
    expect(targetChoicesFor(state, SWORDS, 0)[0]).toContainEqual({ kind: 'permanent', oid });
  });

  it.each([0, 1] as const)(
    'exiles an opposing creature and pays its controller its buffed power (caster seat %i)',
    (caster) => {
      const { state, oid } = swordsBoard(caster, other(caster), 3, 2);
      const done = settle(castSwords(state, caster, oid).state, caster);
      expect(lookupObject(done.state.objects, oid)?.zone).toBe('exile');
      expect(done.state.players[other(caster)].life).toBe(LIFE[other(caster)]! + 5);
      expect(done.state.players[caster].life).toBe(LIFE[caster]);
    },
  );

  it.each([0, 1] as const)(
    'pays the caster when the caster exiles their own creature (caster seat %i)',
    (caster) => {
      const { state, oid } = swordsBoard(caster, caster, 4, 0);
      const done = settle(castSwords(state, caster, oid).state, caster);
      expect(done.state.players[caster].life).toBe(LIFE[caster]! + 4);
      expect(done.state.players[other(caster)].life).toBe(LIFE[other(caster)]);
    },
  );

  it('pays the controller at resolution, with the power it has under that controller, not the owner', () => {
    const { state, oid } = swordsBoard(0, 1, 3, 2);
    const onStack = castSwords(state, 0, oid).state;
    const object = lookupObject(onStack.objects, oid);
    if (object === undefined) throw new Error('target disappeared');
    const stolen: GameState = {
      ...onStack,
      objects: withObjects(onStack.objects, { [oid]: { ...object, controller: 0 } }),
    };
    const done = settle(stolen, 0);
    expect(lookupObject(done.state.objects, oid)?.zone).toBe('exile');
    expect(done.state.players[0].life).toBe(LIFE[0]! + 3);
    expect(done.state.players[1].life).toBe(LIFE[1]);
  });

  it('pays nothing for a creature whose power is zero', () => {
    const { state, oid } = swordsBoard(0, 1, 0, 0);
    const done = settle(castSwords(state, 0, oid).state, 0);
    expect(lookupObject(done.state.objects, oid)?.zone).toBe('exile');
    expect(done.state.players[1].life).toBe(LIFE[1]);
  });

  it('does nothing when the creature has left and come back as a new object before resolution', () => {
    const { state, oid } = swordsBoard(0, 1, 3, 0);
    const onStack = castSwords(state, 0, oid).state;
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
    expect(done.state.players[1].life).toBe(LIFE[1]);
    expect(done.state.players[0].life).toBe(LIFE[0]);
  });

  it('property: every power 0..7 and lord bonus 0..2, from both seats, pays exactly the layered power', () => {
    let checked = 0;
    for (const caster of [0, 1] as const)
      for (let power = 0; power <= 7; power += 1)
        for (let bonus = 0; bonus <= 2; bonus += 1) {
          const { state, oid } = swordsBoard(caster, other(caster), power, bonus);
          const done = settle(castSwords(state, caster, oid).state, caster);
          expect(done.state.players[other(caster)].life, `${caster} ${power} ${bonus}`).toBe(
            LIFE[other(caster)]! + power + bonus,
          );
          expect(done.state.players[caster].life).toBe(LIFE[caster]);
          checked += 1;
        }
    expect(checked).toBe(48);
  });
});

function chastiseBoard(attacker: Seat, power: number, bonus: number, attacking: boolean) {
  const caster = other(attacker);
  const target = creature('Chastised Raider', power, 3);
  const built = scenario({
    active: attacker,
    life: [...LIFE],
    battlefield: [
      { card: target, controller: attacker },
      ...(bonus === 0 ? [] : [{ card: lord(bonus), controller: attacker }]),
      ...[0, 1, 2, 3].map(() => ({ card: PLAINS, controller: caster })),
    ],
    hands: caster === 0 ? [[CHASTISE], []] : [[], [CHASTISE]],
  }).state;
  const oid = oidOf(built, 'Chastised Raider');
  return {
    caster,
    oid,
    state: {
      ...built,
      combat: { ...built.combat, attacks: attacking ? [{ oid, defender: caster }] : [] },
      turn: { ...built.turn, priority: caster },
    },
  };
}

describe('Chastise: the caster gains the last known power of the destroyed attacker', () => {
  it.each([0, 1] as const)(
    'pays the caster the buffed power of the attacker (attacker seat %i)',
    (attacker) => {
      const { state, oid, caster } = chastiseBoard(attacker, 3, 2, true);
      const cast = reduce(state, {
        type: 'castSpell',
        player: caster,
        oid: handOidOf(state, caster, CHASTISE.name),
        targets: [{ kind: 'permanent', oid }, null],
      });
      const done = settle(cast.state, caster);
      expect(lookupObject(done.state.objects, oid)?.zone).toBe('graveyard');
      expect(done.state.players[caster].life).toBe(LIFE[caster]! + 5);
      expect(done.state.players[attacker].life).toBe(LIFE[attacker]);
    },
  );

  it('offers only an attacking creature', () => {
    const idle = chastiseBoard(1, 3, 0, false);
    expect(targetChoicesFor(idle.state, CHASTISE, idle.caster)[0]).toEqual([]);
    const attacking = chastiseBoard(1, 3, 0, true);
    expect(targetChoicesFor(attacking.state, CHASTISE, attacking.caster)[0]).toEqual([
      { kind: 'permanent', oid: attacking.oid },
    ]);
  });

  it('gains nothing when the creature stops attacking before resolution', () => {
    const { state, oid, caster } = chastiseBoard(1, 3, 0, true);
    const cast = reduce(state, {
      type: 'castSpell',
      player: caster,
      oid: handOidOf(state, caster, CHASTISE.name),
      targets: [{ kind: 'permanent', oid }, null],
    });
    const stopped: GameState = { ...cast.state, combat: { ...cast.state.combat, attacks: [] } };
    const done = settle(stopped, caster);
    expect(lookupObject(done.state.objects, oid)?.zone).toBe('battlefield');
    expect(done.state.players[caster].life).toBe(LIFE[caster]);
  });
});
