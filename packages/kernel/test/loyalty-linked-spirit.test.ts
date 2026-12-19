import { describe, expect, it } from 'vitest';
import { parseCard, type Card } from '@mtg/dsl';
import {
  controllerOf,
  createToken,
  legalActions,
  lookupObject,
  moveObject,
  pendingDecision,
  publiclyIdentified,
  scenario,
  seatEvents,
  seatState,
  stateFingerprint,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { apply, handOidOf } from './helpers';
import { controlledBy, onlyObject, withContinuous } from './continuous-helpers';

const BASE = { rarity: 'common', set: { code: 'TST', collectorNumber: 1 }, manaCost: {} };
const SECRET = parseCard({
  ...BASE,
  kind: 'creature',
  id: 'hidden-spirit-card',
  name: 'Hidden Spirit Card',
  power: 3,
  toughness: 4,
});
const DOUBLER = parseCard({
  ...BASE,
  kind: 'enchantment',
  id: 'spirit-doubler',
  name: 'Spirit Doubler',
  abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: 'doubleCreatedTokens' }],
});
const BOUNCE = parseCard({
  ...BASE,
  kind: 'instant',
  id: 'spirit-bounce',
  name: 'Spirit Bounce',
  effects: [{ kind: 'returnToHand', target: { kind: 'targetPermanent' } }],
});
const STEAL = parseCard({
  ...BASE,
  kind: 'instant',
  id: 'spirit-steal',
  name: 'Spirit Steal',
  effects: [{ kind: 'gainControl', target: { kind: 'targetCreature' } }],
});
const SWEEP = parseCard({
  ...BASE,
  kind: 'sorcery',
  id: 'spirit-sweep',
  name: 'Spirit Sweep',
  effects: [
    {
      kind: 'destroyPermanent',
      scope: 'allPermanents',
      scopeFilter: { cardTypes: ['creature'] },
      target: { kind: 'noTarget' },
    },
  ],
});

function linker() {
  return parseCard({
    ...BASE,
    kind: 'artifact',
    id: 'spirit-linker',
    name: 'Spirit Linker',
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true },
        effects: [{ kind: 'exileTopWithLinkedSpirit' }],
      },
    ],
  });
}

function pass(current: ReduceResult) {
  const decision = pendingDecision(current.state);
  if (decision?.kind !== 'priority') throw new Error(`expected priority, got ${decision?.kind}`);
  return apply(current, { type: 'passPriority', player: decision.player });
}

function resolveOne(current: ReduceResult) {
  return pass(pass(current));
}

function cast(current: ReduceResult, player: 0 | 1, card: Card, oid: string) {
  return apply(current, {
    type: 'castSpell',
    player,
    oid: handOidOf(current.state, player, card.name),
    targets: [{ kind: 'permanent', oid }],
  });
}

function open(seat: 0 | 1, doublers: number, empty = false) {
  const source = linker();
  const other: 0 | 1 = seat === 0 ? 1 : 0;
  const start = scenario({
    active: seat,
    libraries: empty ? [[], []] : seat === 0 ? [[SECRET, SECRET], [SECRET]] : [[SECRET], [SECRET, SECRET]],
    hands: [
      [BOUNCE, BOUNCE, BOUNCE, STEAL, SWEEP],
      [BOUNCE, BOUNCE, BOUNCE, STEAL, SWEEP],
    ],
    battlefield: [
      { card: source, controller: seat },
      ...Array.from({ length: doublers }, () => ({ card: DOUBLER, controller: seat })),
    ],
  });
  const sourceOid = start.state.battlefield[0]!;
  const secretOid = start.state.players[seat].library[0]!;
  const activation = legalActions(start.state).find(
    (action) => action.type === 'activateAbility' && action.oid === sourceOid,
  );
  if (activation === undefined) throw new Error('missing linked-spirit activation');
  const created = resolveOne(apply(start, activation));
  const tokens = created.state.battlefield.filter((oid) => lookupObject(created.state.objects, oid)?.token);
  return { start, created, tokens, sourceOid, secretOid, other, activation };
}

describe('private exile linked to the first Spirit departure', () => {
  it('creates the Spirit and its no-op return trigger even when the library is empty', () => {
    for (const seat of [0, 1] as const) {
      const { created: initial, tokens } = open(seat, 0, true);
      let created = initial;
      expect(tokens).toHaveLength(1);
      expect(created.state.exile).toHaveLength(0);
      created = resolveOne(cast(created, seat, BOUNCE, tokens[0]!));
      expect(created.state.stack).toHaveLength(1);
      created = resolveOne(created);
      expect(created.state.stack).toHaveLength(0);
      expect(created.state.tokenLinkedExiles ?? []).toHaveLength(0);
    }
  });

  it('keeps the creator look permission when the source changes controller', () => {
    for (const seat of [0, 1] as const) {
      const { created: initial, sourceOid, secretOid, other } = open(seat, 0);
      let created = initial;
      created = {
        ...created,
        state: withContinuous(created.state, [controlledBy(onlyObject(sourceOid), other)]),
      };
      expect(controllerOf(created.state, sourceOid)).toBe(other);
      expect(
        lookupObject(seatState(created.state, other, 'stolen-source').objects, secretOid),
      ).toBeUndefined();
      expect(lookupObject(seatState(created.state, seat, 'creator').objects, secretOid)?.card.id).toBe(
        SECRET.id,
      );
    }
  });

  it('puts only one return on the stack when every doubled token dies in the same resolution', () => {
    for (const seat of [0, 1] as const) {
      const { created: initial, tokens, secretOid } = open(seat, 2);
      let created = initial;
      expect(tokens).toHaveLength(4);
      created = apply(created, {
        type: 'castSpell',
        player: seat,
        oid: handOidOf(created.state, seat, SWEEP.name),
        targets: [null],
      });
      created = resolveOne(created);
      expect(created.state.stack).toHaveLength(1);
      expect(created.state.exile).toContain(secretOid);
      created = resolveOne(created);
      expect(created.state.players[seat].hand.filter((oid) => oid === secretOid)).toHaveLength(1);
      expect(created.state.tokenLinkedExiles ?? []).toHaveLength(0);
    }
  });

  it('exiles one card for either seat, creates the replacement cohort and reveals only to its creator', () => {
    for (const seat of [0, 1] as const)
      for (let doublers = 0; doublers <= 2; doublers += 1) {
        const { created, tokens, secretOid, other } = open(seat, doublers);
        expect(tokens).toHaveLength(2 ** doublers);
        expect(created.state.exile).toEqual([secretOid]);
        expect(lookupObject(seatState(created.state, seat, 'owner').objects, secretOid)?.card.name).toBe(
          SECRET.name,
        );
        const opponent = seatState(created.state, other, 'opponent');
        expect(lookupObject(opponent.objects, secretOid)).toBeUndefined();
        expect(opponent.exile).not.toContain(secretOid);
        expect(JSON.stringify(opponent)).not.toContain(SECRET.id);
        const projectedEvents = seatEvents(created.events, other, 'events');
        expect(JSON.stringify(projectedEvents)).not.toContain(secretOid);
        expect(JSON.stringify(seatEvents(created.events, seat, 'events'))).toContain(secretOid);
      }
  });

  it('stacks the return under the creator after token control changes and the source leaves', () => {
    for (const seat of [0, 1] as const) {
      const { created: initial, tokens, sourceOid, secretOid, other } = open(seat, 1);
      let created = initial;
      created = resolveOne(cast(created, seat, BOUNCE, sourceOid));
      expect(created.state.stack).toHaveLength(0);
      created = pass(created);
      created = resolveOne(cast(created, other, STEAL, tokens[0]!));
      expect(controllerOf(created.state, tokens[0]!)).toBe(other);
      expect(lookupObject(seatState(created.state, other, 'stolen').objects, secretOid)).toBeUndefined();
      created = cast(created, seat, BOUNCE, tokens[0]!);
      created = resolveOne(created);
      expect(created.state.exile).toContain(secretOid);
      expect(created.state.players[seat].hand).not.toContain(secretOid);
      expect(created.state.stack).toHaveLength(1);
      expect(created.state.stack[0]!.controller).toBe(seat);
      created = resolveOne(created);
      expect(created.state.players[seat].hand).toContain(secretOid);
      expect(created.state.exile).not.toContain(secretOid);
      expect(JSON.stringify(seatEvents(created.events, other, 'returned'))).not.toContain(secretOid);
      expect(JSON.stringify(seatState(created.state, other, 'returned'))).not.toContain(secretOid);
      created = resolveOne(cast(created, seat, BOUNCE, tokens[1]!));
      expect(created.state.stack).toHaveLength(0);
      expect(created.state.players[seat].hand.filter((oid) => oid === secretOid)).toHaveLength(1);
    }
  });

  it('does not return a later exile incarnation and preserves genuine public revelations', () => {
    for (const seat of [0, 1] as const) {
      const { created: initial, tokens, secretOid, other } = open(seat, 0);
      let created = initial;
      created = moveObject(created, secretOid, 'graveyard');
      const reveal = created.events.at(-1)!;
      expect(publiclyIdentified(reveal)).toContain(secretOid);
      expect(JSON.stringify(seatState(created.state, other, 'public'))).toContain(SECRET.id);
      expect(JSON.stringify(seatEvents([reveal], other, 'public'))).toContain(secretOid);
      created = moveObject(created, secretOid, 'exile');
      const publicExile = created.events.at(-1)!;
      expect(publicExile).not.toHaveProperty('identityVisibleTo');
      expect(JSON.stringify(seatState(created.state, other, 'public-exile'))).toContain(SECRET.id);
      created = resolveOne(cast(created, seat, BOUNCE, tokens[0]!));
      expect(created.state.stack).toHaveLength(1);
      created = resolveOne(created);
      expect(created.state.exile).toContain(secretOid);
      expect(created.state.players[seat].hand).not.toContain(secretOid);
    }
  });

  it('does not trigger on an unrelated token and keys private event identity by viewer, not owner', () => {
    const { created: initial, secretOid, other } = open(0, 0);
    let created = initial;
    const ordinary = created.events.find((event) => event.type === 'zoneChanged' && event.oid === secretOid)!;
    expect(publiclyIdentified(ordinary)).toEqual([]);
    expect(
      JSON.stringify(seatEvents([{ ...ordinary, owner: other } as typeof ordinary], other, 'nonowner')),
    ).not.toContain(secretOid);
    created = createToken(created, 0, {
      name: 'Decoy',
      power: 1,
      toughness: 1,
      colors: [],
      subtypes: ['Spirit'],
      keywords: [],
    });
    const decoy = created.state.battlefield.find(
      (oid) => lookupObject(created.state.objects, oid)?.card.name === 'Decoy',
    )!;
    created = resolveOne(cast(created, 0, BOUNCE, decoy));
    expect(created.state.stack).toHaveLength(0);
    expect(created.state.exile).toContain(secretOid);
  });

  it('replays public actions to the same private state and event stream', () => {
    const { start, activation } = open(0, 0);
    const actions: Action[] = [
      activation,
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ];
    const first = actions.reduce(apply, start);
    const second = actions.reduce(apply, start);
    expect(stateFingerprint(first.state)).toBe(stateFingerprint(second.state));
    expect(first.events).toEqual(second.events);
    expect(first.state.exile).toHaveLength(1);
  });
});
