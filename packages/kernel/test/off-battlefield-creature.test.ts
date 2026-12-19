import { describe, expect, it } from 'vitest';
import { parseCard, renderTypeLine } from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  counterCount,
  createRng,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  lookupObject,
  matchesFilter,
  moveObject,
  nextBelow,
  objectFilter,
  powerOf,
  scenario,
  shuffle,
  toughnessOf,
  type ZoneId,
} from '@mtg/kernel';
import { creature, planeswalker } from './cards';
import { handOidOf, oidOf } from './helpers';
import { copies, onlyObject, pump, withContinuous } from './continuous-helpers';

const ZONES: readonly ZoneId[] = [
  'hand',
  'stack',
  'battlefield',
  'graveyard',
  'library',
  'exile',
  'command',
  'battlefield',
  'hand',
];

function walker(name: string, power = 1, toughness = 1, subtype = 'Insect') {
  return parseCard({
    ...planeswalker(name, 3, []),
    supertypes: ['legendary'],
    subtypes: ['Tamiyo'],
    offBattlefieldCreature: { power, toughness, subtypes: [subtype] },
  });
}

describe('intrinsic off-battlefield creature characteristics', () => {
  it('adds rather than replaces types and subtypes through every zone, independently of names and layer-walk fast paths', () => {
    for (const seat of [0, 1] as const) {
      for (const [name, power, toughness, subtype] of [
        ['Zone Sage', 1, 1, 'Insect'],
        ['Away Scholar', -2, 5, 'Scout'],
        ['Hidden Seer', 3, 2, 'Tamiyo'],
      ] as const) {
        const card = walker(name, power, toughness, subtype);
        const control = creature('Unrelated Body', 2, 4);
        const start = scenario({
          active: seat,
          hands: seat === 0 ? [[card], []] : [[], [card]],
          battlefield: [{ card: control, controller: seat === 0 ? 1 : 0 }],
        });
        const oid = handOidOf(start.state, seat, card.name);
        const controlOid = oidOf(start.state, control.name);
        let trace = beginTrace(start.state);
        expect(renderTypeLine(card)).toBe('Legendary Planeswalker — Tamiyo');
        for (const zone of ZONES) {
          if (lookupObject(trace.state.objects, oid)!.zone !== zone) trace = moveObject(trace, oid, zone);
          const onBattlefield = zone === 'battlefield';
          const expectedTypes = onBattlefield ? ['planeswalker'] : ['planeswalker', 'creature'];
          const expectedSubtypes = onBattlefield ? ['Tamiyo'] : [...new Set(['Tamiyo', subtype])];
          for (const state of [
            trace.state,
            withContinuous(trace.state, [pump(onlyObject(controlOid), 7, 3)]),
          ]) {
            const current = characteristicsOf(state, oid);
            expect(current.cardTypes).toEqual(expectedTypes);
            expect(current.subtypes).toEqual(expectedSubtypes);
            expect(current.supertypes).toEqual(['legendary']);
            expect(current.startingLoyalty).toBe(3);
            expect(current.controller).toBe(seat);
            expect([current.power, current.toughness]).toEqual(onBattlefield ? [0, 0] : [power, toughness]);
            expect([powerOf(state, oid), toughnessOf(state, oid)]).toEqual(
              onBattlefield ? [0, 0] : [power, toughness],
            );
            expect(isCreatureObject(state, oid)).toBe(!onBattlefield);
            expect(hasCardType(state, oid, 'creature')).toBe(!onBattlefield);
            expect(hasCardType(state, oid, 'planeswalker')).toBe(true);
            expect(hasSubtype(state, oid, subtype)).toBe(onBattlefield ? subtype === 'Tamiyo' : true);
            expect(hasSubtype(state, oid, 'Tamiyo')).toBe(true);
          }
          if (onBattlefield)
            expect(counterCount(lookupObject(trace.state.objects, oid)!.counters, 'loyalty')).toBe(3);
          expect([powerOf(trace.state, controlOid), toughnessOf(trace.state, controlOid)]).toEqual([2, 4]);
        }
      }
    }
  });

  it('copies only the battlefield face and does not move the source controller or mutate the printed card', () => {
    const card = walker('Copy Source');
    const body = creature('Copy Recipient', 2, 4);
    const start = scenario({
      battlefield: [
        { card, controller: 1 },
        { card: body, controller: 0 },
      ],
    });
    const source = oidOf(start.state, card.name);
    const recipient = oidOf(start.state, body.name);
    const copied = withContinuous(start.state, [copies(onlyObject(recipient), source)]);
    const current = characteristicsOf(copied, recipient);
    expect([
      current.name,
      current.controller,
      current.cardTypes,
      current.subtypes,
      current.power,
      current.toughness,
    ]).toEqual([card.name, 0, ['planeswalker'], ['Tamiyo'], 0, 0]);
    expect(characteristicsOf(copied, source).controller).toBe(1);
    const moved = moveObject(beginTrace(copied), recipient, 'graveyard');
    expect(characteristicsOf(moved.state, recipient).cardTypes).toEqual(['creature']);
    expect([powerOf(moved.state, recipient), toughnessOf(moved.state, recipient)]).toEqual([2, 4]);
    expect(card.kind).toBe('planeswalker');
    expect(card.subtypes).toEqual(['Tamiyo']);
  });

  it('contributes both card types to live graveyard counts but only the printed planeswalker type on the battlefield', () => {
    const card = walker('Buried Witness');
    const counter = creature('Type Census', 0, 1, {
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: {
            kind: 'definePt',
            countOf: 'graveyardCardTypesEach',
            powerOffset: 0,
            toughnessOffset: 1,
          },
        },
      ],
    });
    const start = scenario({
      battlefield: [{ card: counter, controller: 0 }],
      graveyards: [[card], [planeswalker('Ordinary Witness', 3, [])]],
    });
    const oid = oidOf(start.state, counter.name);
    const buried = start.state.players[0].graveyard[0]!;
    expect([powerOf(start.state, oid), toughnessOf(start.state, oid)]).toEqual([2, 3]);
    const returned = moveObject(beginTrace(start.state), buried, 'battlefield');
    expect([powerOf(returned.state, oid), toughnessOf(returned.state, oid)]).toEqual([1, 2]);
    const exiled = moveObject(returned, buried, 'exile');
    expect(isCreatureObject(exiled.state, buried)).toBe(true);
    expect([powerOf(exiled.state, oid), toughnessOf(exiled.state, oid)]).toEqual([1, 2]);
  });

  it('preserves the additive zone invariant for seeded stats, subtype collisions and shuffled zone histories', () => {
    let rng = createRng('off-battlefield-creature/property');
    for (let sample = 0; sample < 40; sample++) {
      const [power, afterPower] = nextBelow(rng, 41);
      const [toughness, afterToughness] = nextBelow(afterPower, 41);
      const [zones, next] = shuffle(ZONES, afterToughness);
      rng = next;
      const subtype = sample % 2 === 0 ? 'Insect' : 'Tamiyo';
      const card = walker(`Zone Witness ${sample}`, power - 20, toughness - 20, subtype);
      const start = scenario({ hands: [[card], []] });
      const oid = handOidOf(start.state, 0, card.name);
      let trace = beginTrace(start.state);
      for (const zone of zones) {
        if (lookupObject(trace.state.objects, oid)!.zone !== zone) trace = moveObject(trace, oid, zone);
        const current = characteristicsOf(trace.state, oid);
        const offBattlefield = zone !== 'battlefield';
        expect(current.cardTypes).toEqual(offBattlefield ? ['planeswalker', 'creature'] : ['planeswalker']);
        expect(current.subtypes).toEqual(
          offBattlefield && subtype !== 'Tamiyo' ? ['Tamiyo', subtype] : ['Tamiyo'],
        );
        expect([powerOf(trace.state, oid), toughnessOf(trace.state, oid)]).toEqual(
          offBattlefield ? [power - 20, toughness - 20] : [0, 0],
        );
        expect(
          matchesFilter(
            objectFilter({ allCardTypes: ['planeswalker', 'creature'], subtypes: [subtype] }),
            oid,
            current,
            false,
          ),
        ).toBe(offBattlefield);
        expect(current.supertypes).toEqual(['legendary']);
        expect(renderTypeLine(card)).toBe('Legendary Planeswalker — Tamiyo');
      }
    }
  });
});
