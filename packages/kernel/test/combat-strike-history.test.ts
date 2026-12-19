import type { AbilityInput, Card } from '@mtg/dsl';
import {
  eventsOfType,
  hasKeyword,
  hasKeywordAbility,
  pendingDecision,
  scenario,
  type ObjectId,
  type ReduceResult,
  type Target,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, enchantment, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

type Seat = 0 | 1;
type Strike = 'none' | 'first' | 'double' | 'both';
type Mode = 'ordinary' | 'zero-power' | 'prevented';
interface Case {
  readonly seat: Seat;
  readonly role: 'attacker' | 'blocker';
  readonly before: Strike;
  readonly after: Strike;
  readonly mode: Mode;
}

const STRIKES = ['none', 'first', 'double', 'both'] as const;
const REMOVE = instant(
  'Test Remove Strike Source',
  [{ kind: 'destroyPermanent', target: { kind: 'targetPermanent' } }],
  {},
);
const FIRST = instant(
  'Test Grant First Strike',
  [{ kind: 'grantKeywordUntilEndOfTurn', keyword: 'firstStrike', target: { kind: 'targetCreature' } }],
  {},
);
const DOUBLE = instant(
  'Test Grant Double Strike',
  [{ kind: 'grantKeywordUntilEndOfTurn', keyword: 'doubleStrike', target: { kind: 'targetCreature' } }],
  {},
);
const PUMP = instant(
  'Test Raise Zero Power',
  [{ kind: 'pumpUntilEndOfTurn', power: 2, toughness: 0, target: { kind: 'targetCreature' } }],
  {},
);
const FOG = instant('Test Prevent Combat Damage', [{ kind: 'preventCombatDamage' }], {});
const CLOCK = creature('Test First Step Clock', 0, 20, { keywords: ['firstStrike'] });

const first = (strike: Strike) => strike === 'first' || strike === 'both';
const double = (strike: Strike) => strike === 'double' || strike === 'both';
const opponent = (seat: Seat): Seat => (seat === 0 ? 1 : 0);

function sourceFor(strike: Strike): Card {
  const abilities: AbilityInput[] = [];
  for (const keyword of [
    ...(first(strike) ? ['firstStrike' as const] : []),
    ...(double(strike) ? ['doubleStrike' as const] : []),
  ])
    abilities.push({
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: 'Soldier',
      modification: { kind: 'grantKeyword', keyword },
    });
  return enchantment('Test Initial Strike Source', {}, abilities);
}

function cast(start: ReduceResult, seat: Seat, card: Card, target: Target | null): ReduceResult {
  let current = start;
  const priority = pendingDecision(current.state);
  if (priority?.kind !== 'priority') throw new Error('Expected a spell priority window');
  if (priority.player !== seat) current = apply(current, { type: 'passPriority', player: priority.player });
  current = apply(current, {
    type: 'castSpell',
    player: seat,
    oid: handOidOf(current.state, seat, card.name),
    targets: [target],
  });
  for (let guard = 0; guard < 8; guard++) {
    if (current.state.stack.length === 0) return current;
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error('Spell resolution lost priority');
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('Strike fixture spell did not resolve');
}

function reach(
  start: ReduceResult,
  step: 'firstStrikeDamage' | 'combatDamage',
  attacker: ObjectId,
  blocker?: ObjectId,
): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 32; guard++) {
    if (current.state.turn.step === step) return current;
    const decision = pendingDecision(current.state);
    if (decision?.kind === 'declareBlockers')
      current = apply(current, {
        type: 'declareBlockers',
        player: decision.player,
        blocks: blocker === undefined ? [] : [{ attacker, blocker }],
      });
    else if (decision?.kind === 'priority')
      current = apply(current, { type: 'passPriority', player: decision.player });
    else throw new Error(`Unexpected combat decision ${decision?.kind}`);
  }
  throw new Error(`Combat did not reach ${step}`);
}

function opening(testCase: Case) {
  const { seat, role, mode, before } = testCase;
  const active = role === 'attacker' ? seat : opponent(seat);
  const subject = creature('Test Strike Subject', mode === 'zero-power' ? 0 : 2, 20, {
    subtypes: ['Soldier'],
  });
  const rival = creature('Test Strike Rival', 0, 20);
  const source = sourceFor(before);
  const hand = [REMOVE, FIRST, DOUBLE, PUMP, FOG];
  const start = scenario({
    active,
    step: 'declareAttackers',
    hands: seat === 0 ? [hand, []] : [[], hand],
    battlefield: [
      { card: subject, controller: seat },
      { card: rival, controller: opponent(seat) },
      { card: source, controller: seat },
      { card: CLOCK, controller: active },
    ],
  });
  const subjectOid = oidOf(start.state, subject.name);
  const rivalOid = oidOf(start.state, rival.name);
  const attacker = role === 'attacker' ? subjectOid : rivalOid;
  const blocker = role === 'attacker' ? rivalOid : subjectOid;
  let current = apply(start, {
    type: 'declareAttackers',
    player: active,
    attackers: [attacker, oidOf(start.state, CLOCK.name)].map((oid) => ({
      oid,
      defender: opponent(active),
    })),
  });
  if (mode === 'prevented') current = cast(current, seat, FOG, null);
  return { current, subjectOid, sourceOid: oidOf(start.state, source.name), attacker, blocker };
}

function transition(start: ReduceResult, testCase: Case, subject: ObjectId, source: ObjectId) {
  let current = cast(start, testCase.seat, REMOVE, { kind: 'permanent', oid: source });
  const target = { kind: 'permanent' as const, oid: subject };
  if (first(testCase.after)) current = cast(current, testCase.seat, FIRST, target);
  if (double(testCase.after)) current = cast(current, testCase.seat, DOUBLE, target);
  if (testCase.mode === 'zero-power') current = cast(current, testCase.seat, PUMP, target);
  expect(hasKeyword(current.state, subject, 'firstStrike')).toBe(first(testCase.after));
  expect(hasKeywordAbility(current.state, subject, 'doubleStrike')).toBe(double(testCase.after));
  return current;
}

function damage(current: ReduceResult, source: ObjectId, from: number) {
  const events = current.events.slice(from);
  return {
    dealt: eventsOfType(events, 'damageDealt')
      .filter((event) => event.sourceOid === source)
      .reduce((sum, event) => sum + event.amount, 0),
    prevented: eventsOfType(events, 'damagePrevented')
      .filter((event) => event.sourceOid === source)
      .reduce((sum, event) => sum + event.amount, 0),
  };
}

function expected(testCase: Case) {
  const firstStepParticipant = first(testCase.before) || double(testCase.before);
  const regularStepParticipant = !firstStepParticipant || double(testCase.after);
  const firstAmount = firstStepParticipant && testCase.mode !== 'zero-power' ? 2 : 0;
  const normalAmount = regularStepParticipant ? 2 : 0;
  const split = (amount: number) => ({
    dealt: testCase.mode === 'prevented' ? 0 : amount,
    prevented: testCase.mode === 'prevented' ? amount : 0,
  });
  return { first: split(firstAmount), normal: split(normalAmount), steps: [true, false] };
}

function observe(testCase: Case) {
  const { current, subjectOid, sourceOid, attacker, blocker } = opening(testCase);
  const early = reach(current, 'firstStrikeDamage', attacker, blocker);
  expect(hasKeyword(early.state, subjectOid, 'firstStrike')).toBe(first(testCase.before));
  expect(hasKeywordAbility(early.state, subjectOid, 'doubleStrike')).toBe(double(testCase.before));
  const changed = transition(early, testCase, subjectOid, sourceOid);
  const late = reach(changed, 'combatDamage', attacker, blocker);
  return {
    first: damage(early, subjectOid, 0),
    normal: damage(late, subjectOid, changed.events.length),
    steps: eventsOfType(late.events, 'combatDamageStep').map((event) => event.firstStrike),
  };
}

describe('combat damage eligibility retains the first-step strike cohort (CR 510.4)', () => {
  const cases = ([0, 1] as const).flatMap((seat) =>
    (['attacker', 'blocker'] as const).flatMap((role) =>
      (['ordinary', 'zero-power', 'prevented'] as const).flatMap((mode) =>
        STRIKES.flatMap((before) => STRIKES.map((after) => ({ seat, role, mode, before, after }))),
      ),
    ),
  );
  it.each(cases)('bounded eligibility: seat $seat $role $mode $before -> $after', (testCase) =>
    expect(observe(testCase)).toEqual(expected(testCase)),
  );

  it('retains first-step history across interactive prevention allocation and grant removal', () => {
    const shield = instant(
      'Test Allocate Strike Prevention',
      [{ kind: 'preventNextDamageToYouAndRetaliate', amount: 3, target: { kind: 'noTarget' } }],
      {},
    );
    const attackers = [
      creature('Test First Strike Pair Alpha', 2, 20, { subtypes: ['Soldier'] }),
      creature('Test First Strike Pair Beta', 3, 20, { subtypes: ['Soldier'] }),
    ];
    const source = sourceFor('first');
    const start = scenario({
      step: 'declareAttackers',
      hands: [[REMOVE], [shield]],
      battlefield: [...attackers, source].map((card) => ({ card, controller: 0 as const })),
    });
    const oids = attackers.map((card) => oidOf(start.state, card.name));
    const declared = apply(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: oids.map((oid) => ({ oid, defender: 1 as const })),
    });
    const protectedCombat = cast(declared, 1, shield, null);
    const paused = reach(protectedCombat, 'firstStrikeDamage', oids[0]!);
    expect(pendingDecision(paused.state)?.kind).toBe('damagePrevention');
    const allocated = apply(paused, {
      type: 'allocateDamagePrevention',
      player: 1,
      sourceOid: oids[0]!,
      amount: 2,
    });
    expect(allocated.state.players.map((player) => player.life)).toEqual([20, 18]);
    const removed = cast(allocated, 0, REMOVE, { kind: 'permanent', oid: oidOf(start.state, source.name) });
    const late = reach(removed, 'combatDamage', oids[0]!);
    expect(late.state.players.map((player) => player.life)).toEqual([20, 18]);
    expect(eventsOfType(late.events.slice(removed.events.length), 'damageDealt')).toEqual([]);
  });
});
