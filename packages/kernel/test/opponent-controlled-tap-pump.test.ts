/**
 * Two-seat and three-seat multiplayer target enumeration, CR 608.2b legality
 * recheck, and resolution for `targetCreatureOpponentControls` on
 * `tapPermanent` and `pumpUntilEndOfTurn` (#535).
 */
import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput, type Effect } from '@mtg/dsl';
import {
  beginTrace,
  getObject,
  legalActions,
  objectFilter,
  objectId,
  pendingDecision,
  powerOf,
  reduce,
  reduceAll,
  scenario,
  targetChoicesForEffects,
  toughnessOf,
  validateAction,
  type GameObject,
  type GameState,
  type ObjectId,
  type PlayerId,
  type PlayerState,
  type Target,
} from '@mtg/kernel';
import { applyEffect, isTargetStillLegal } from '../src/effects';
import { NO_COUNTERS } from '../src/continuous';
import { withObjects } from '../src/object-table';
import { creature, PLAINS, SWAMP, lands } from './cards';
import { withContinuous } from './continuous-helpers';

const SEAT_0 = 0 as PlayerId;
const SEAT_1 = 1 as PlayerId;
// Seat 2 models a third multiplayer seat ahead of #527 widening PlayerId.
const SEAT_2 = 2 as unknown as PlayerId;
const THREE_SEATS: readonly PlayerId[] = [SEAT_0, SEAT_1, SEAT_2];

const TAP_OPPONENT_CREATURE: Extract<Effect, { kind: 'tapPermanent' }> = {
  kind: 'tapPermanent',
  target: { kind: 'targetCreatureOpponentControls' },
};

const TAP_HOLD_OPPONENT_CREATURE: Extract<Effect, { kind: 'tapPermanent' }> = {
  kind: 'tapPermanent',
  target: { kind: 'targetCreatureOpponentControls' },
  doesNotUntap: true,
};

const SHRINK_OPPONENT_CREATURE: Extract<Effect, { kind: 'pumpUntilEndOfTurn' }> = {
  kind: 'pumpUntilEndOfTurn',
  power: -1,
  toughness: -1,
  target: { kind: 'targetCreatureOpponentControls' },
};

function activatedSource(id: string, name: string, effect: Effect): CardInput {
  return {
    kind: 'artifact',
    id,
    name,
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1 },
    colors: [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true },
        effects: [effect],
      },
    ],
  };
}

function etbCreature(id: string, name: string, color: 'W' | 'B', effect: Effect): CardInput {
  return {
    kind: 'creature',
    id,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 2 },
    manaCost: color === 'W' ? { generic: 1, W: 1 } : { generic: 1, B: 1 },
    colors: [color],
    power: 2,
    toughness: 2,
    subtypes: ['Soldier'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [effect],
      },
    ],
  };
}

function permanentTargets(targets: readonly (Target | null)[]): readonly ObjectId[] {
  return targets.flatMap((target) => (target?.kind === 'permanent' ? [target.oid] : []));
}

function findByName(state: GameState, name: string): ObjectId {
  const oid = state.battlefield.find((id) => getObject(state, id).card.name === name);
  if (oid === undefined) throw new Error(`missing battlefield permanent: ${name}`);
  return oid;
}

function passUntilEmptyStack(state: GameState): GameState {
  let current = state;
  for (let guard = 0; guard < 8 && current.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current);
    if (decision?.kind !== 'priority') break;
    current = reduceAll(current, [{ type: 'passPriority', player: decision.player }]).state;
  }
  return current;
}

/**
 * Adds a third seat and its creature onto a live battlefield state so target
 * enumeration, legality recheck, and resolution can be exercised with three
 * distinct controllers.
 */
function buildThreeSeatBoard(
  extraPermanents: readonly {
    readonly card: ReturnType<typeof parseCard>;
    readonly controller: PlayerId;
  }[] = [],
): {
  readonly state: GameState;
  readonly seat0Creature: ObjectId;
  readonly seat1Creature: ObjectId;
  readonly seat2Creature: ObjectId;
} {
  const base = scenario({
    active: SEAT_0,
    battlefield: [
      ...extraPermanents,
      { card: creature('Grizzly Bears', 2, 2), controller: SEAT_0 },
      { card: creature('Hill Giant', 3, 3), controller: SEAT_1 },
    ],
  }).state;

  const thirdSeat: PlayerState = {
    ...base.players[1],
    id: SEAT_2,
    hand: [],
    graveyard: [],
    library: [],
  };
  const thirdOid = objectId(base.nextId);
  const thirdObject: GameObject = {
    oid: thirdOid,
    card: creature('Serra Angel', 4, 4),
    owner: SEAT_2,
    controller: SEAT_2,
    zone: 'battlefield',
    tapped: false,
    summoningSick: false,
    damage: 0,
    deathtouched: false,
    token: false,
    counters: NO_COUNTERS,
    battlefieldTimestamp: base.nextId,
    incarnation: 0,
  };
  const state: GameState = {
    ...base,
    players: [...base.players, thirdSeat] as unknown as GameState['players'],
    objects: withObjects(base.objects, { [thirdOid]: thirdObject }),
    battlefield: [...base.battlefield, thirdOid],
    nextId: base.nextId + 1,
  };
  return {
    state,
    seat0Creature: findByName(state, 'Grizzly Bears'),
    seat1Creature: findByName(state, 'Hill Giant'),
    seat2Creature: thirdOid,
  };
}

describe('targetCreatureOpponentControls resolution for tapPermanent and pumpUntilEndOfTurn', () => {
  it.each([0, 1] as const)(
    'resolves ETB tapPermanent (with doesNotUntap) against opponent creatures only in two-seat games (seat %i)',
    (seat) => {
      const opponent: PlayerId = seat === 0 ? 1 : 0;
      const tapper = parseCard(etbCreature('tst-etb-tap', 'Tapper', 'W', TAP_HOLD_OPPONENT_CREATURE));
      const start = scenario({
        active: seat,
        hands: seat === 0 ? [[tapper], []] : [[], [tapper]],
        battlefield: [
          { card: creature('Allied Bear', 2, 2), controller: seat },
          { card: creature('Enemy Bear', 3, 3), controller: opponent },
          ...lands(PLAINS, 2).map((land) => ({ card: land, controller: seat })),
        ],
      }).state;

      const spellOid = start.players[seat].hand[0]!;
      const castAction = legalActions(start).find(
        (action) => action.type === 'castSpell' && action.oid === spellOid,
      );
      expect(castAction).toBeDefined();

      let current = reduce(start, castAction!).state;
      current = passUntilEmptyStack(current);

      const decision = pendingDecision(current);
      expect(decision?.kind).toBe('triggerTargets');

      const friendly = findByName(current, 'Allied Bear');
      const opposing = findByName(current, 'Enemy Bear');
      const offered = legalActions(current)
        .filter((action) => action.type === 'chooseTriggerTargets')
        .map((action) => (action.type === 'chooseTriggerTargets' ? action.targets[0] : null));
      expect(offered).toEqual([{ kind: 'permanent', oid: opposing }]);

      const chooseOpposing = legalActions(current).find((action) => action.type === 'chooseTriggerTargets')!;
      expect(
        validateAction(current, {
          type: 'chooseTriggerTargets',
          player: seat,
          oid: chooseOpposing.oid,
          targets: [{ kind: 'permanent', oid: friendly }],
        }),
      ).not.toBeNull();

      current = passUntilEmptyStack(reduce(current, chooseOpposing).state);

      expect(getObject(current, opposing).tapped).toBe(true);
      expect(getObject(current, opposing).skipsNextUntap).toBe(true);
      expect(getObject(current, friendly).tapped).toBe(false);
    },
  );

  it.each([0, 1] as const)(
    'resolves ETB pumpUntilEndOfTurn (-1/-1) against opponent creatures only in two-seat games (seat %i)',
    (seat) => {
      const opponent: PlayerId = seat === 0 ? 1 : 0;
      const assassin = parseCard(etbCreature('tst-etb-shrink', 'Assassin', 'B', SHRINK_OPPONENT_CREATURE));
      const start = scenario({
        active: seat,
        hands: seat === 0 ? [[assassin], []] : [[], [assassin]],
        battlefield: [
          { card: creature('Allied Bear', 2, 2), controller: seat },
          { card: creature('Enemy Bear', 3, 3), controller: opponent },
          ...lands(SWAMP, 2).map((land) => ({ card: land, controller: seat })),
        ],
      }).state;

      const spellOid = start.players[seat].hand[0]!;
      const castAction = legalActions(start).find(
        (action) => action.type === 'castSpell' && action.oid === spellOid,
      );
      expect(castAction).toBeDefined();

      let current = passUntilEmptyStack(reduce(start, castAction!).state);
      expect(pendingDecision(current)?.kind).toBe('triggerTargets');

      const friendly = findByName(current, 'Allied Bear');
      const opposing = findByName(current, 'Enemy Bear');
      const offered = legalActions(current)
        .filter((action) => action.type === 'chooseTriggerTargets')
        .map((action) => (action.type === 'chooseTriggerTargets' ? action.targets[0] : null));
      expect(offered).toEqual([{ kind: 'permanent', oid: opposing }]);

      const chooseOpposing = legalActions(current).find((action) => action.type === 'chooseTriggerTargets')!;
      current = passUntilEmptyStack(reduce(current, chooseOpposing).state);

      expect(powerOf(current, opposing)).toBe(2);
      expect(toughnessOf(current, opposing)).toBe(2);
      expect(powerOf(current, friendly)).toBe(2);
      expect(toughnessOf(current, friendly)).toBe(2);
    },
  );

  describe('three-seat multiplayer targeting and resolution', () => {
    it.each([
      ['tapPermanent', TAP_OPPONENT_CREATURE],
      ['tapPermanent (doesNotUntap)', TAP_HOLD_OPPONENT_CREATURE],
      ['pumpUntilEndOfTurn (-1/-1)', SHRINK_OPPONENT_CREATURE],
    ] as const)(
      '%s enumerates both opponents and excludes controller from every seat (0, 1, 2)',
      (_label, effect) => {
        const { state, seat0Creature, seat1Creature, seat2Creature } = buildThreeSeatBoard();
        const bySeat = new Map<PlayerId, ObjectId>([
          [SEAT_0, seat0Creature],
          [SEAT_1, seat1Creature],
          [SEAT_2, seat2Creature],
        ]);

        for (const chooser of THREE_SEATS) {
          const own = bySeat.get(chooser)!;
          const opposing = THREE_SEATS.filter((seat) => seat !== chooser).map((seat) => bySeat.get(seat)!);

          const offered = permanentTargets(targetChoicesForEffects(state, [effect], chooser)[0] ?? []);
          expect(offered).toHaveLength(2);
          expect(offered).toEqual(expect.arrayContaining(opposing));
          expect(offered).not.toContain(own);

          for (const oid of opposing) {
            expect(isTargetStillLegal(state, effect, [{ kind: 'permanent', oid }], 0, chooser)).toBe(true);
          }
          expect(isTargetStillLegal(state, effect, [{ kind: 'permanent', oid: own }], 0, chooser)).toBe(
            false,
          );

          // CR 608.2b: if an opponent's creature comes under the chooser's control in layer 2,
          // it stops being a legal target.
          const stolen = withContinuous(state, [
            {
              id: 'ce-steal',
              kind: 'control',
              layer: '2',
              affects: objectFilter({ oids: [opposing[1]!] }),
              controller: chooser,
              duration: 'permanent',
              timestamp: 999,
              sourceOid: own,
              enabledWhile: null,
            },
          ]);
          expect(
            isTargetStillLegal(stolen, effect, [{ kind: 'permanent', oid: opposing[1]! }], 0, chooser),
          ).toBe(false);
        }
      },
    );

    it('resolves tapPermanent (plain and doesNotUntap) on either opponent seat 1 or seat 2 without touching controller', () => {
      const tapCard = parseCard(activatedSource('tst-3seat-tap', 'Source', TAP_HOLD_OPPONENT_CREATURE));
      const { state, seat0Creature, seat1Creature, seat2Creature } = buildThreeSeatBoard([
        { card: tapCard, controller: SEAT_0 },
      ]);
      const sourceOid = findByName(state, 'Source');

      const offeredTargets = legalActions(state)
        .filter((action) => action.type === 'activateAbility' && action.oid === sourceOid)
        .map((action) => (action.type === 'activateAbility' ? action.targets[0] : null));
      expect(offeredTargets).toHaveLength(2);
      expect(offeredTargets).toEqual(
        expect.arrayContaining([
          { kind: 'permanent', oid: seat1Creature },
          { kind: 'permanent', oid: seat2Creature },
        ]),
      );

      // Controller's own creature is refused.
      expect(
        validateAction(state, {
          type: 'activateAbility',
          player: SEAT_0,
          oid: sourceOid,
          abilityIndex: 0,
          targets: [{ kind: 'permanent', oid: seat0Creature }],
          sacrifices: [],
        }),
      ).not.toBeNull();

      // Targeting seat 2's creature validates and resolves through the stack.
      const tapSeat2 = {
        type: 'activateAbility',
        player: SEAT_0,
        oid: sourceOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: seat2Creature }],
        sacrifices: [],
      } as const;
      expect(validateAction(state, tapSeat2)).toBeNull();
      const afterSeat2 = passUntilEmptyStack(reduce(state, tapSeat2).state);
      expect(getObject(afterSeat2, seat2Creature).tapped).toBe(true);
      expect(getObject(afterSeat2, seat2Creature).skipsNextUntap).toBe(true);
      expect(getObject(afterSeat2, seat1Creature).tapped).toBe(false);
      expect(getObject(afterSeat2, seat0Creature).tapped).toBe(false);

      // Targeting seat 1's creature also validates and resolves cleanly.
      const tapSeat1 = {
        ...tapSeat2,
        targets: [{ kind: 'permanent', oid: seat1Creature }],
      } as const;
      expect(validateAction(state, tapSeat1)).toBeNull();
      const afterSeat1 = passUntilEmptyStack(reduce(state, tapSeat1).state);
      expect(getObject(afterSeat1, seat1Creature).tapped).toBe(true);
      expect(getObject(afterSeat1, seat1Creature).skipsNextUntap).toBe(true);
      expect(getObject(afterSeat1, seat2Creature).tapped).toBe(false);
      expect(getObject(afterSeat1, seat0Creature).tapped).toBe(false);

      // Direct effect resolution from seat 2 targeting seat 0's and seat 1's creatures.
      for (const targetOid of [seat0Creature, seat1Creature]) {
        const applied = applyEffect(
          beginTrace(state),
          seat2Creature,
          SEAT_2,
          TAP_OPPONENT_CREATURE,
          { kind: 'permanent', oid: targetOid },
          0,
        ).state;
        expect(getObject(applied, targetOid).tapped).toBe(true);
        expect(getObject(applied, seat2Creature).tapped).toBe(false);
      }
    });

    it('resolves pumpUntilEndOfTurn (-1/-1) on either opponent seat 1 or seat 2 without touching controller', () => {
      const shrinkCard = parseCard(activatedSource('tst-3seat-shrink', 'Source', SHRINK_OPPONENT_CREATURE));
      const { state, seat0Creature, seat1Creature, seat2Creature } = buildThreeSeatBoard([
        { card: shrinkCard, controller: SEAT_0 },
      ]);
      const sourceOid = findByName(state, 'Source');

      const offeredTargets = legalActions(state)
        .filter((action) => action.type === 'activateAbility' && action.oid === sourceOid)
        .map((action) => (action.type === 'activateAbility' ? action.targets[0] : null));
      expect(offeredTargets).toHaveLength(2);
      expect(offeredTargets).toEqual(
        expect.arrayContaining([
          { kind: 'permanent', oid: seat1Creature },
          { kind: 'permanent', oid: seat2Creature },
        ]),
      );

      // Controller's own creature is refused.
      expect(
        validateAction(state, {
          type: 'activateAbility',
          player: SEAT_0,
          oid: sourceOid,
          abilityIndex: 0,
          targets: [{ kind: 'permanent', oid: seat0Creature }],
          sacrifices: [],
        }),
      ).not.toBeNull();

      // Targeting seat 2's 4/4 Serra Angel validates and resolves to 3/3.
      const shrinkSeat2 = {
        type: 'activateAbility',
        player: SEAT_0,
        oid: sourceOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: seat2Creature }],
        sacrifices: [],
      } as const;
      expect(validateAction(state, shrinkSeat2)).toBeNull();
      const afterSeat2 = passUntilEmptyStack(reduce(state, shrinkSeat2).state);
      expect(powerOf(afterSeat2, seat2Creature)).toBe(3);
      expect(toughnessOf(afterSeat2, seat2Creature)).toBe(3);
      expect(powerOf(afterSeat2, seat1Creature)).toBe(3);
      expect(toughnessOf(afterSeat2, seat1Creature)).toBe(3);
      expect(powerOf(afterSeat2, seat0Creature)).toBe(2);
      expect(toughnessOf(afterSeat2, seat0Creature)).toBe(2);

      // Targeting seat 1's 3/3 Hill Giant validates and resolves to 2/2.
      const shrinkSeat1 = {
        ...shrinkSeat2,
        targets: [{ kind: 'permanent', oid: seat1Creature }],
      } as const;
      expect(validateAction(state, shrinkSeat1)).toBeNull();
      const afterSeat1 = passUntilEmptyStack(reduce(state, shrinkSeat1).state);
      expect(powerOf(afterSeat1, seat1Creature)).toBe(2);
      expect(toughnessOf(afterSeat1, seat1Creature)).toBe(2);
      expect(powerOf(afterSeat1, seat2Creature)).toBe(4);
      expect(toughnessOf(afterSeat1, seat2Creature)).toBe(4);
      expect(powerOf(afterSeat1, seat0Creature)).toBe(2);
      expect(toughnessOf(afterSeat1, seat0Creature)).toBe(2);

      // Direct effect resolution from seat 2 targeting seat 0's 2/2 and seat 1's 3/3.
      const seat2ShrinksSeat0 = applyEffect(
        beginTrace(state),
        seat2Creature,
        SEAT_2,
        SHRINK_OPPONENT_CREATURE,
        { kind: 'permanent', oid: seat0Creature },
        0,
      ).state;
      expect(powerOf(seat2ShrinksSeat0, seat0Creature)).toBe(1);
      expect(toughnessOf(seat2ShrinksSeat0, seat0Creature)).toBe(1);
      expect(powerOf(seat2ShrinksSeat0, seat2Creature)).toBe(4);
      expect(toughnessOf(seat2ShrinksSeat0, seat2Creature)).toBe(4);
    });
  });
});
