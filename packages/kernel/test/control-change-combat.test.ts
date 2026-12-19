import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  controllerOf,
  eligibleAttackers,
  legalActions,
  lookupObject,
  onlyObject,
  pendingDecision,
  reduce,
  scenario,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { artifact, creature, instant, PLAINS, SWAMP } from './cards';
import { controlledBy, withContinuous } from './continuous-helpers';
import { handOidOf, oidOf } from './helpers';

const CHASTISE: Card = parseCard({
  kind: 'instant',
  id: 'chastise-combat-probe',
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
const STEAL = instant('Steal Probe', [{ kind: 'gainControl', target: { kind: 'targetCreature' } }], {});
const STEAL_UNTIL_END = instant(
  'Threaten Probe',
  [{ kind: 'gainControlUntilEndOfTurn', target: { kind: 'targetCreature' } }],
  {},
);
const FOE_BLOCKER = creature('Stealing Blocker', 2, 5, { cost: {} });

const other = (seat: PlayerId): PlayerId => (seat === 0 ? 1 : 0);
const step = (state: GameState, action: Parameters<typeof reduce>[1]): GameState =>
  reduce(state, action).state;

function handsFor(
  attacker: PlayerId,
  response: Card,
  responder: PlayerId,
): [readonly Card[], readonly Card[]] {
  const mine = responder === attacker ? [CHASTISE, response] : [CHASTISE];
  const theirs = responder === attacker ? [] : [response];
  return attacker === 0 ? [mine, theirs] : [theirs, mine];
}

function attackState(
  attacker: PlayerId,
  response: Card,
  responder: PlayerId = other(attacker),
): { state: GameState; attackerOid: ObjectId } {
  const defender = other(attacker);
  const body = creature('Probe Attacker', 3, 3, { cost: {} });
  let state = scenario({
    seed: `control-combat/${String(attacker)}`,
    active: attacker,
    step: 'declareAttackers',
    life: [20, 20],
    battlefield: [
      { card: body, controller: attacker, summoningSick: false },
      { card: creature('Second Attacker', 1, 1, { cost: {} }), controller: attacker, summoningSick: false },
      ...Array.from({ length: 4 }, () => ({ card: PLAINS, controller: attacker })),
      { card: FOE_BLOCKER, controller: defender, summoningSick: false },
      { card: SWAMP, controller: defender },
    ],
    hands: handsFor(attacker, response, responder),
  }).state;
  const attackerOid = oidOf(state, 'Probe Attacker');
  state = step(state, {
    type: 'declareAttackers',
    player: attacker,
    attackers: [
      { oid: attackerOid, defender },
      { oid: oidOf(state, 'Second Attacker'), defender },
    ],
  });
  return { state, attackerOid };
}

function cast(state: GameState, seat: PlayerId, name: string, aim: ObjectId): GameState {
  let current = state;
  for (let guard = 0; guard < 4; guard += 1) {
    const decision = pendingDecision(current);
    if (decision?.kind !== 'priority' || decision.player === seat) break;
    current = step(current, { type: 'passPriority', player: decision.player });
  }
  const oid = handOidOf(current, seat, name);
  const action = legalActions(current).find(
    (candidate) =>
      candidate.type === 'castSpell' &&
      candidate.oid === oid &&
      candidate.targets.some((t) => t?.kind === 'permanent' && t.oid === aim),
  );
  if (action === undefined) throw new Error(`${name} cannot be cast at ${aim}`);
  return step(current, action);
}

function resolveAll(state: GameState): GameState {
  let current = state;
  for (let guard = 0; guard < 12 && current.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current);
    if (decision?.kind !== 'priority') throw new Error(`unexpected ${String(decision?.kind)}`);
    current = step(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

const attacking = (state: GameState, oid: ObjectId) => state.combat.attacks.some((a) => a.oid === oid);

const matureCreature = (haste: boolean) =>
  creature('Continuity Probe', 2, 2, {
    keywords: haste ? ['haste'] : [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true },
        effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
      },
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true },
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });

function optionsFor(state: GameState, oid: ObjectId) {
  const actions = legalActions(state);
  return {
    attack: eligibleAttackers(state).includes(oid),
    mana: actions.some((a) => a.type === 'activateManaAbility' && a.oid === oid),
    ability: actions.some((a) => a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 1),
  };
}

const READY = { attack: true, mana: true, ability: true };
const SICK = { attack: false, mana: false, ability: false };

function nextTurnPriority(start: GameState, seat: PlayerId): GameState {
  let state = start;
  for (let i = 0; i < 30 && state.turn.number === start.turn.number; i += 1) {
    const decision = pendingDecision(state);
    if (decision?.kind === 'priority') {
      state = step(state, { type: 'passPriority', player: decision.player });
    } else if (decision?.kind === 'declareAttackers') {
      state = step(state, { type: 'declareAttackers', player: decision.player, attackers: [] });
    } else {
      throw new Error(`unexpected ${String(decision?.kind)}`);
    }
  }
  const decision = pendingDecision(state);
  if (decision?.kind !== 'priority') throw new Error(`unexpected ${String(decision?.kind)}`);
  if (decision.player !== seat) {
    state = step(state, { type: 'passPriority', player: decision.player });
  }
  expect(state.turn.number).toBe(start.turn.number + 1);
  expect(state.turn).toMatchObject({ priority: seat, step: 'upkeep' });
  return state;
}

describe.each([0, 1] as const)('continuous control for seat %i (CR 302.6)', (seat) => {
  it.each([STEAL, STEAL_UNTIL_END])(
    '$name resets all three permissions unless the creature has haste',
    (spell) => {
      for (const haste of [false, true]) {
        const body = matureCreature(haste);
        const start = scenario({
          active: seat,
          battlefield: [{ card: body, controller: other(seat) }],
          hands: seat === 0 ? [[spell], []] : [[], [spell]],
        }).state;
        const oid = oidOf(start, body.name);
        const stolen = resolveAll(cast(start, seat, spell.name, oid));
        expect(stolen.turn.priority).toBe(seat);
        expect(controllerOf(stolen, oid)).toBe(seat);
        expect(optionsFor(stolen, oid)).toEqual(haste ? READY : SICK);
      }
    },
  );

  it('bounded animation: control before becoming a creature still limits tap permissions', () => {
    for (const haste of [false, true]) {
      const body = artifact('Animating Continuity Probe', {}, [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true },
          effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
        },
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
        {
          kind: 'activated',
          cost: { mana: { generic: 1 } },
          effects: [
            {
              kind: 'animateSourceUntilEndOfTurn',
              power: 2,
              toughness: 2,
              colors: ['G'],
              subtypes: ['Construct'],
              keywords: haste ? ['haste'] : [],
              target: { kind: 'selfPermanent' },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: { generic: 1 } },
          effects: [{ kind: 'targetPlayerGainsControlOfSelfPermanent', target: { kind: 'targetOpponent' } }],
        },
      ]);
      const start = scenario({
        active: seat,
        battlefield: [
          { card: body, controller: other(seat), summoningSick: false },
          { card: PLAINS, controller: seat },
          { card: SWAMP, controller: other(seat) },
        ],
      }).state;
      const oid = oidOf(start, body.name);
      const funded = step(start, {
        type: 'activateManaAbility',
        player: seat,
        oid: oidOf(start, 'Plains'),
        color: 'W',
      });
      const response = step(funded, { type: 'passPriority', player: seat });
      const giver = step(response, {
        type: 'activateManaAbility',
        player: other(seat),
        oid: oidOf(start, 'Swamp'),
        color: 'B',
      });
      const transfer = legalActions(giver).find(
        (a) =>
          a.type === 'activateAbility' &&
          a.oid === oid &&
          a.abilityIndex === 3 &&
          a.targets.some((target) => target?.kind === 'player' && target.player === seat),
      );
      if (transfer === undefined) throw new Error('missing transfer ability');
      const stolen = resolveAll(step(giver, transfer));
      expect(optionsFor(stolen, oid)).toEqual({ attack: false, mana: true, ability: true });
      const animate = legalActions(stolen).find(
        (a) => a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 2,
      );
      if (animate === undefined) throw new Error('missing animation ability');
      const animated = resolveAll(step(stolen, animate));
      expect(controllerOf(animated, oid)).toBe(seat);
      expect(optionsFor(animated, oid)).toEqual(haste ? READY : SICK);
    }
  });

  it('does not let the owner tap after the temporary theft expires during their cleanup', () => {
    const thief = other(seat);
    const body = matureCreature(false);
    const start = scenario({
      active: seat,
      battlefield: [{ card: body, controller: seat }],
      hands: seat === 0 ? [[], [STEAL_UNTIL_END]] : [[STEAL_UNTIL_END], []],
    }).state;
    const oid = oidOf(start, body.name);
    expect(optionsFor(start, oid)).toEqual(READY);
    const stolen = resolveAll(cast(start, thief, STEAL_UNTIL_END.name, oid));
    expect(controllerOf(stolen, oid)).toBe(thief);
    const state = nextTurnPriority(stolen, seat);
    expect(controllerOf(state, oid)).toBe(seat);
    expect(state.turn).toMatchObject({ active: thief, priority: seat, step: 'upkeep' });
    expect(optionsFor(state, oid)).toEqual(SICK);
  });

  it('bounded control effects: expiring an overridden effect preserves tap permissions', () => {
    for (const previousController of [0, 1] as const)
      for (const haste of [false, true]) {
        const body = matureCreature(haste);
        const start = scenario({
          active: seat,
          battlefield: [{ card: body, controller: other(seat), summoningSick: false }],
        }).state;
        const oid = oidOf(start, body.name);
        const controlled = withContinuous(start, [
          controlledBy(onlyObject(oid), previousController, { ts: 1, duration: 'endOfTurn' }),
          controlledBy(onlyObject(oid), seat, { ts: 2 }),
        ]);
        expect(controllerOf(controlled, oid)).toBe(seat);
        const done = nextTurnPriority(controlled, seat);
        expect(controllerOf(done, oid)).toBe(seat);
        expect(optionsFor(done, oid)).toEqual({ attack: false, mana: true, ability: true });
      }
  });

  it('bounded turn boundaries: returned control is ready only on its own turn or with haste', () => {
    for (const incoming of [0, 1] as const)
      for (const haste of [false, true]) {
        const body = matureCreature(haste);
        const start = scenario({
          active: other(incoming),
          battlefield: [{ card: body, controller: seat, summoningSick: false }],
        }).state;
        const oid = oidOf(start, body.name);
        const stolen = withContinuous(start, [
          controlledBy(onlyObject(oid), other(seat), { duration: { untilNextTurnOf: incoming } }),
        ]);
        expect(controllerOf(stolen, oid)).toBe(other(seat));
        const done = nextTurnPriority(stolen, seat);
        expect(controllerOf(done, oid)).toBe(seat);
        const ready = seat === incoming || haste;
        expect(optionsFor(done, oid)).toEqual({
          attack: seat === incoming && ready,
          mana: ready,
          ability: ready,
        });
      }
  });
});

describe('a creature whose control changes leaves combat (CR 506.4)', () => {
  it.each([0, 1] as const)(
    'a stolen attacker is no longer attacking, so Chastise fizzles (attacker seat %i)',
    (attacker) => {
      const { state, attackerOid } = attackState(attacker, STEAL);
      const toppedChastise = cast(state, attacker, 'Chastise', attackerOid);
      const stolen = cast(toppedChastise, other(attacker), 'Steal Probe', attackerOid);
      expect(stolen.stack).toHaveLength(2);
      const done = resolveAll(stolen);
      expect(lookupObject(done.objects, attackerOid)?.zone).toBe('battlefield');
      expect(controllerOf(done, attackerOid)).toBe(other(attacker));
      expect(attacking(done, attackerOid)).toBe(false);
      expect(done.players[attacker].life).toBe(20);
      expect(done.players[other(attacker)].life).toBe(20);
    },
  );

  it.each([0, 1] as const)(
    'the same holds for a control change that lasts until end of turn (attacker seat %i)',
    (attacker) => {
      const { state, attackerOid } = attackState(attacker, STEAL_UNTIL_END);
      const stolen = cast(
        cast(state, attacker, 'Chastise', attackerOid),
        other(attacker),
        'Threaten Probe',
        attackerOid,
      );
      const done = resolveAll(stolen);
      expect(attacking(done, attackerOid)).toBe(false);
      expect(lookupObject(done.objects, attackerOid)?.zone).toBe('battlefield');
      expect(done.players[attacker].life).toBe(20);
    },
  );

  it.each([0, 1] as const)(
    'control that does not change keeps the attacker in combat and Chastise kills it (attacker seat %i)',
    (attacker) => {
      const { state, attackerOid } = attackState(attacker, STEAL);
      const done = resolveAll(cast(state, attacker, 'Chastise', attackerOid));
      expect(lookupObject(done.objects, attackerOid)?.zone).toBe('graveyard');
      expect(done.players[attacker].life).toBe(23);
    },
  );

  it.each([0, 1] as const)(
    'a stolen blocker leaves the block and the attack stays on (attacker seat %i)',
    (attacker) => {
      const { state, attackerOid } = attackState(attacker, STEAL, attacker);
      const blocker = oidOf(state, 'Stealing Blocker');
      let ready = state;
      for (let guard = 0; guard < 6; guard += 1) {
        const holder = pendingDecision(ready);
        if (holder?.kind !== 'priority') break;
        ready = step(ready, { type: 'passPriority', player: holder.player });
      }
      const decision = pendingDecision(ready);
      if (decision?.kind !== 'declareBlockers') throw new Error(`unexpected ${String(decision?.kind)}`);
      const blocked = step(ready, {
        type: 'declareBlockers',
        player: decision.player,
        blocks: [{ blocker, attacker: attackerOid }],
      });
      expect(blocked.combat.blocks.some((b) => b.blockers.includes(blocker))).toBe(true);
      const done = resolveAll(cast(blocked, attacker, 'Steal Probe', blocker));
      expect(controllerOf(done, blocker)).toBe(attacker);
      expect(done.combat.blocks.some((b) => b.blockers.includes(blocker))).toBe(false);
      expect(attacking(done, attackerOid)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    'only the creature whose control changed leaves combat (attacker seat %i)',
    (attacker) => {
      const { state, attackerOid } = attackState(attacker, STEAL);
      const other2 = oidOf(state, 'Second Attacker');
      expect(attacking(state, other2)).toBe(true);
      const done = resolveAll(
        cast(cast(state, attacker, 'Chastise', attackerOid), other(attacker), 'Steal Probe', attackerOid),
      );
      expect(attacking(done, attackerOid)).toBe(false);
      expect(attacking(done, other2)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    'taking control of a creature you already control leaves it attacking (attacker seat %i)',
    (attacker) => {
      const { state, attackerOid } = attackState(attacker, STEAL, attacker);
      const done = resolveAll(cast(state, attacker, 'Steal Probe', attackerOid));
      expect(controllerOf(done, attackerOid)).toBe(attacker);
      expect(attacking(done, attackerOid)).toBe(true);
    },
  );
});
