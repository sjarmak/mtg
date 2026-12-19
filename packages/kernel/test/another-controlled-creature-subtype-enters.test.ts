import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import {
  eventsOfType,
  lookupObject,
  playerOf,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { creature, MOUNTAIN, sorcery } from './cards';

function watcher(name: string, subtype: string, extra: Record<string, unknown> = {}): Card {
  return creature(name, 2, 3, {
    subtypes: ['Human', 'Wizard'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'anotherControlledCreatureSubtypeEnters',
        creatureSubtype: subtype,
        effects: [{ kind: 'untapPermanent', target: { kind: 'selfCreature' } }],
        ...extra,
      },
    ],
  });
}

function summon(name: string, subtypes: readonly string[]): Card {
  return sorcery(
    name,
    [
      {
        kind: 'createToken',
        count: 1,
        token: {
          name: 'Newcomer',
          power: 1,
          toughness: 1,
          colors: ['W'],
          subtypes: [...subtypes],
          keywords: [],
          abilities: [],
        },
      },
    ],
    { generic: 1 },
  );
}

function oidNamed(state: GameState, name: string): ObjectId {
  const oid = state.battlefield.find(
    (candidate) => lookupObject(state.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`no ${name}`);
  return oid;
}

function run(spell: Card, captain: Card, caster: 0 | 1 = 0) {
  const start = scenario({
    active: caster,
    battlefield: [
      { card: captain, controller: 0, tapped: true },
      { card: MOUNTAIN, controller: caster },
    ],
    hands: caster === 0 ? [[spell], []] : [[], [spell]],
  }).state;
  const oid = playerOf(start, caster).hand[0] ?? '';
  const cast = reduce(start, { type: 'castSpell', player: caster, oid, targets: [null] });
  const passes = reduceAll(cast.state, [
    { type: 'passPriority', player: caster },
    { type: 'passPriority', player: (1 - caster) as 0 | 1 },
  ]);
  const settled = reduceAll(passes.state, [
    { type: 'passPriority', player: caster },
    { type: 'passPriority', player: (1 - caster) as 0 | 1 },
  ]);
  const events = [...cast.events, ...passes.events, ...settled.events];
  const captainOid = oidNamed(settled.state, captain.name);
  return {
    state: settled.state,
    tapped: lookupObject(settled.state.objects, captainOid)?.tapped,
    fired: eventsOfType(events, 'abilityTriggered').filter((event) => event.source === captainOid),
  };
}

describe('another <subtype> you control enters', () => {
  it('untaps the source when another Human enters under its controller', () => {
    const result = run(summon('Call Human', ['Human']), watcher('Mist Captain', 'Human'));
    expect(result.fired).toHaveLength(1);
    expect(result.tapped).toBe(false);
  });

  it('matches one of several subtypes', () => {
    const result = run(summon('Call Soldier', ['Human', 'Soldier']), watcher('Mist Captain', 'Human'));
    expect(result.tapped).toBe(false);
  });

  it('ignores a creature without the printed subtype', () => {
    const result = run(summon('Call Elf', ['Elf']), watcher('Mist Captain', 'Human'));
    expect(result.fired).toHaveLength(0);
    expect(result.tapped).toBe(true);
  });

  it('ignores a Human that enters under the opponent', () => {
    const result = run(summon('Rival Human', ['Human']), watcher('Mist Captain', 'Human'), 1);
    expect(result.fired).toHaveLength(0);
    expect(result.tapped).toBe(true);
  });

  it('reads the subtype off the ability, not off the source', () => {
    const result = run(summon('Call Human', ['Human']), watcher('Elf Captain', 'Elf'));
    expect(result.fired).toHaveLength(0);
    expect(result.tapped).toBe(true);
  });

  it('never answers its own arrival', () => {
    const own = creature('Lone Human', 2, 2, {
      subtypes: ['Human'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'anotherControlledCreatureSubtypeEnters',
          creatureSubtype: 'Human',
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const start = scenario({
      battlefield: [{ card: MOUNTAIN, controller: 0 }],
      hands: [[own], []],
    }).state;
    const oid = playerOf(start, 0).hand[0] ?? '';
    const cast = reduce(start, { type: 'castSpell', player: 0, oid, targets: [] });
    const resolved = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]);
    expect(eventsOfType([...cast.events, ...resolved.events], 'abilityTriggered')).toHaveLength(0);
  });
});
