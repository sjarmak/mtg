/**
 * Kernel coverage for `TargetSpec.count` (mtg-kg44): "up to two target
 * creatures" on `tapPermanent`, the shape the reviewer asked for on the set's
 * counted-target card.
 *
 * A counted slot is castable at zero legal targets on purpose — "up to two"
 * means zero is a legal choice, not a degenerate one — so the first three
 * cases climb legal-creature count (zero, one, two) and assert castability
 * and resolution at each rung. `target-choices.ts`'s `[null]` short-circuit
 * for a counted slot exists exactly so the zero-target case does not read as
 * "no legal action"; these tests are what would catch a regression of that
 * short-circuit turning into "no creatures, no cast."
 *
 * The fourth case is CR 608.2b's partial-survivor rule, the reason
 * `survivingMultipleTargets` exists as a function distinct from the
 * single-target `isTargetStillLegal`: one of two chosen targets leaves the
 * battlefield in response, and the spell still resolves, still taps the
 * survivor, and is not reported as fizzled — a whole-object fizzle only
 * applies when every target of every instruction became illegal, and this
 * spell has a second (still-legal) target left.
 *
 * The remaining cases are `validateCast`'s new rejection paths for a
 * hand-built `multiTargets` action: too many members, a repeated member, and
 * a member that was never a legal target to begin with. These mirror CR
 * 601.2c ("no two targets may be the same object", "all chosen targets must
 * be legal") applied to a submitted action rather than to the enumerator,
 * since a human or a bot can submit a `multiTargets` payload the enumerator
 * never offered.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import type { GameState, Target } from '@mtg/kernel';
import {
  eventsOfType,
  legalActions,
  pendingDecision,
  playerOf,
  reduce,
  reduceAll,
  scenario,
  validateAction,
  lookupObject,
} from '@mtg/kernel';
import { creature, instant, ISLAND, PLAINS } from './cards';
import { oidOf } from './helpers';

/** The card's own effect list: tap up to two, they don't untap next. */
const STAKES: Card = instant(
  'Test Frost Stakes',
  [{ kind: 'tapPermanent', target: { kind: 'targetCreature', count: 2 }, doesNotUntap: true }],
  { generic: 1, U: 1 },
);

/** Answers a chosen target by destroying it before the spell resolves. */
const SHATTER: Card = instant(
  'Test Shatter Creature',
  [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
  {
    generic: 1,
    W: 1,
  },
);

function islands(count: number): { card: typeof ISLAND; controller: 0 }[] {
  return Array.from({ length: count }, () => ({ card: ISLAND, controller: 0 as const }));
}

function plains(count: number): { card: typeof PLAINS; controller: 0 }[] {
  return Array.from({ length: count }, () => ({ card: PLAINS, controller: 0 as const }));
}

function permanent(oid: string): Target {
  return { kind: 'permanent', oid };
}

function permanents(oids: readonly string[]): readonly Target[] {
  return oids.map(permanent);
}

function targetKey(target: Target): string {
  return target.kind === 'player' ? `player:${String(target.player)}` : `${target.kind}:${target.oid}`;
}

function beginPluralCast(state: GameState, oid: string) {
  const action = legalActions(state).find(
    (candidate) => candidate.type === 'beginCastSpell' && candidate.oid === oid,
  );
  if (action?.type !== 'beginCastSpell') throw new Error('plural cast was not offered');
  return reduce(state, action);
}

function pluralTargetsOf(state: GameState) {
  const decision = pendingDecision(state);
  if (decision?.kind !== 'pluralTargets') throw new Error('plural targets were not staged');
  return decision;
}

function choiceKeys(state: GameState): readonly string[] {
  return pluralTargetsOf(state)
    .options.flatMap((action) =>
      action.type === 'choosePluralTarget'
        ? [action.target === null ? 'finish' : targetKey(action.target)]
        : [],
    )
    .sort();
}

it.each([0, 1] as const)('returns both chosen nonland permanents to hand from seat %d', (seat) => {
  const other = seat === 0 ? 1 : 0;
  const bounce = instant('Test Return Pair', [
    {
      kind: 'returnToHand',
      target: { kind: 'targetPermanent', count: 2, filter: { excludeCardTypes: ['land'] } },
    },
  ]);
  const start = scenario({
    active: seat,
    hands: seat === 0 ? [[bounce], []] : [[], [bounce]],
    battlefield: [
      { card: ISLAND, controller: seat },
      { card: creature('Test First Return', 2, 2), controller: seat },
      { card: creature('Test Second Return', 3, 3), controller: other },
    ],
  });
  const oid = playerOf(start.state, seat).hand[0]!;
  const first = oidOf(start.state, 'Test First Return');
  const second = oidOf(start.state, 'Test Second Return');
  const begun = beginPluralCast(start.state, oid);
  expect(choiceKeys(begun.state)).toEqual(['finish', `permanent:${first}`, `permanent:${second}`].sort());
  const cast = reduce(start.state, {
    type: 'castSpell',
    player: seat,
    oid,
    targets: [null],
    multiTargets: { 0: permanents([first, second]) },
  });
  const done = reduceAll(cast.state, [
    { type: 'passPriority', player: seat },
    { type: 'passPriority', player: other },
  ]);
  expect(playerOf(done.state, seat).hand).toContain(first);
  expect(playerOf(done.state, other).hand).toContain(second);
});

describe('a counted target slot (mtg-kg44)', () => {
  it('is castable with zero legal creatures on the battlefield', () => {
    const start = scenario({ battlefield: islands(2), hands: [[STAKES], []] });
    const stakes = playerOf(start.state, 0).hand[0] ?? '';

    const begun = beginPluralCast(start.state, stakes);
    expect(choiceKeys(begun.state)).toEqual(['finish']);

    const cast = reduce(start.state, { type: 'castSpell', player: 0, oid: stakes, targets: [null] });
    expect(
      validateAction(start.state, { type: 'castSpell', player: 0, oid: stakes, targets: [null] }),
    ).toBeNull();
    const done = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]);
    expect(eventsOfType(done.events, 'spellFizzled')).toEqual([]);
  });

  it('offers zero- and one-member choices with exactly one legal creature, and tapping the one taps it', () => {
    const bear = creature('Test Lone Bear', 2, 2, { cost: { generic: 1 } });
    const start = scenario({
      battlefield: [...islands(2), { card: bear, controller: 1 }],
      hands: [[STAKES], []],
    });
    const stakes = playerOf(start.state, 0).hand[0] ?? '';
    const victim = oidOf(start.state, 'Test Lone Bear');

    const begun = beginPluralCast(start.state, stakes);
    expect(choiceKeys(begun.state)).toEqual(['finish', `permanent:${victim}`]);

    const cast = reduce(start.state, {
      type: 'castSpell',
      player: 0,
      oid: stakes,
      targets: [null],
      multiTargets: { 0: [permanent(victim)] },
    });
    const done = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]);
    expect(lookupObject(done.state.objects, victim)?.tapped).toBe(true);
    expect(eventsOfType(done.events, 'spellFizzled')).toEqual([]);
  });

  it('offers 0/1/1/2-member choices with two legal creatures, and casting on both taps both', () => {
    const bearA = creature('Test Board Bear A', 2, 2, { cost: { generic: 1 } });
    const bearB = creature('Test Board Bear B', 2, 2, { cost: { generic: 1 } });
    const start = scenario({
      battlefield: [...islands(2), { card: bearA, controller: 1 }, { card: bearB, controller: 1 }],
      hands: [[STAKES], []],
    });
    const stakes = playerOf(start.state, 0).hand[0] ?? '';
    const bearAOid = oidOf(start.state, 'Test Board Bear A');
    const bearBOid = oidOf(start.state, 'Test Board Bear B');

    const begun = beginPluralCast(start.state, stakes);
    expect(choiceKeys(begun.state)).toEqual(['finish', `permanent:${bearAOid}`, `permanent:${bearBOid}`]);
    const first = pluralTargetsOf(begun.state).options.find(
      (action) =>
        action.type === 'choosePluralTarget' &&
        action.target?.kind === 'permanent' &&
        action.target.oid === bearAOid,
    );
    if (first === undefined) throw new Error('first creature target was not offered');
    expect(choiceKeys(reduce(begun.state, first).state)).toEqual(['finish', `permanent:${bearBOid}`]);

    const cast = reduce(start.state, {
      type: 'castSpell',
      player: 0,
      oid: stakes,
      targets: [null],
      multiTargets: { 0: permanents([bearAOid, bearBOid]) },
    });
    const done = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]);
    expect(lookupObject(done.state.objects, bearAOid)?.tapped).toBe(true);
    expect(lookupObject(done.state.objects, bearBOid)?.tapped).toBe(true);
  });

  it('CR 608.2b: taps only the survivor when one of two chosen targets is destroyed in response', () => {
    const bearA = creature('Test Survivor Bear', 2, 2, { cost: { generic: 1 } });
    const bearB = creature('Test Doomed Bear', 2, 2, { cost: { generic: 1 } });
    const start = scenario({
      battlefield: [
        ...islands(2),
        ...plains(2),
        { card: bearA, controller: 1 },
        { card: bearB, controller: 1 },
      ],
      hands: [[STAKES, SHATTER], []],
    });
    const stakes = playerOf(start.state, 0).hand[0] ?? '';
    const shatter = playerOf(start.state, 0).hand[1] ?? '';
    const survivor = oidOf(start.state, 'Test Survivor Bear');
    const doomed = oidOf(start.state, 'Test Doomed Bear');

    const cast = reduce(start.state, {
      type: 'castSpell',
      player: 0,
      oid: stakes,
      targets: [null],
      multiTargets: { 0: permanents([survivor, doomed]) },
    });
    const answered = reduce(cast.state, {
      type: 'castSpell',
      player: 0,
      oid: shatter,
      targets: [{ kind: 'permanent', oid: doomed }],
    });
    const done = reduceAll(answered.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]);

    expect(lookupObject(done.state.objects, doomed)?.zone).toBe('graveyard');
    expect(lookupObject(done.state.objects, survivor)?.tapped).toBe(true);
    expect(eventsOfType(done.events, 'spellFizzled')).toEqual([]);
  });

  it('validateCast rejects a multiTargets list longer than the slot allows', () => {
    const bearA = creature('Test Over Bear A', 2, 2, { cost: { generic: 1 } });
    const bearB = creature('Test Over Bear B', 2, 2, { cost: { generic: 1 } });
    const bearC = creature('Test Over Bear C', 2, 2, { cost: { generic: 1 } });
    const start = scenario({
      battlefield: [
        ...islands(2),
        { card: bearA, controller: 1 },
        { card: bearB, controller: 1 },
        { card: bearC, controller: 1 },
      ],
      hands: [[STAKES], []],
    });
    const stakes = playerOf(start.state, 0).hand[0] ?? '';
    const oids = [
      oidOf(start.state, 'Test Over Bear A'),
      oidOf(start.state, 'Test Over Bear B'),
      oidOf(start.state, 'Test Over Bear C'),
    ];

    const error = validateAction(start.state, {
      type: 'castSpell',
      player: 0,
      oid: stakes,
      targets: [null],
      multiTargets: { 0: permanents(oids) },
    });
    expect(error).not.toBeNull();
  });

  it('validateCast rejects a multiTargets list naming the same object twice', () => {
    const bear = creature('Test Dup Bear', 2, 2, { cost: { generic: 1 } });
    const start = scenario({
      battlefield: [...islands(2), { card: bear, controller: 1 }],
      hands: [[STAKES], []],
    });
    const stakes = playerOf(start.state, 0).hand[0] ?? '';
    const victim = oidOf(start.state, 'Test Dup Bear');

    const error = validateAction(start.state, {
      type: 'castSpell',
      player: 0,
      oid: stakes,
      targets: [null],
      multiTargets: { 0: [permanent(victim), permanent(victim)] },
    });
    expect(error).not.toBeNull();
  });

  it('validateCast rejects a multiTargets member that is not a legal target', () => {
    const bear = creature('Test Illegal Bear', 2, 2, { cost: { generic: 1 } });
    const start = scenario({
      battlefield: [...islands(2), { card: bear, controller: 1 }],
      hands: [[STAKES], []],
    });
    const stakes = playerOf(start.state, 0).hand[0] ?? '';
    const creatureOid = oidOf(start.state, 'Test Illegal Bear');

    // A land is on the battlefield but is not a creature, so it is not a
    // legal member of a `targetCreature` counted slot.
    const land = start.state.battlefield.find((oid) => oid !== creatureOid) ?? '';

    const error = validateAction(start.state, {
      type: 'castSpell',
      player: 0,
      oid: stakes,
      targets: [null],
      multiTargets: { 0: [permanent(land)] },
    });
    expect(error).not.toBeNull();
  });
});

/**
 * `count` was `z.literal(2)` until `mtg-hgmz`. Downpour (M13 48, common) is
 * "Tap up to three target creatures.", one of the M11/M13 identities the DSL
 * refused, and the kernel already read the number rather than the literal:
 * `subsetsUpToSize(candidates, count, cap)` and `members.length > count` are
 * both generic. These are the tests that say so out loud, so a future
 * re-pinning of the schema has to break something.
 */
describe('a counted slot at three (mtg-hgmz)', () => {
  const DOWNPOUR: Card = instant(
    'Test Downpour',
    [{ kind: 'tapPermanent', target: { kind: 'targetCreature', count: 3 } }],
    { generic: 1, U: 1 },
  );

  it('offers zero through three members and taps all three', () => {
    const start = scenario({
      battlefield: [
        ...islands(2),
        { card: creature('Test Rain Bear A', 2, 2, { cost: { generic: 1 } }), controller: 1 },
        { card: creature('Test Rain Bear B', 2, 2, { cost: { generic: 1 } }), controller: 1 },
        { card: creature('Test Rain Bear C', 2, 2, { cost: { generic: 1 } }), controller: 1 },
      ],
      hands: [[DOWNPOUR], []],
    });
    const spell = playerOf(start.state, 0).hand[0] ?? '';
    const victims = [
      oidOf(start.state, 'Test Rain Bear A'),
      oidOf(start.state, 'Test Rain Bear B'),
      oidOf(start.state, 'Test Rain Bear C'),
    ];

    const begun = beginPluralCast(start.state, spell);
    expect(choiceKeys(begun.state)).toEqual(['finish', ...victims.map((oid) => `permanent:${oid}`).sort()]);

    const cast = reduce(start.state, {
      type: 'castSpell',
      player: 0,
      oid: spell,
      targets: [null],
      multiTargets: { 0: permanents(victims) },
    });
    const done = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]);
    expect(victims.every((oid) => lookupObject(done.state.objects, oid)?.tapped === true)).toBe(true);
    expect(eventsOfType(done.events, 'spellFizzled')).toEqual([]);
  });

  it('still refuses a fourth member', () => {
    const start = scenario({
      battlefield: [
        ...islands(2),
        { card: creature('Test Flood Bear A', 2, 2, { cost: { generic: 1 } }), controller: 1 },
        { card: creature('Test Flood Bear B', 2, 2, { cost: { generic: 1 } }), controller: 1 },
        { card: creature('Test Flood Bear C', 2, 2, { cost: { generic: 1 } }), controller: 1 },
        { card: creature('Test Flood Bear D', 2, 2, { cost: { generic: 1 } }), controller: 1 },
      ],
      hands: [[DOWNPOUR], []],
    });
    const spell = playerOf(start.state, 0).hand[0] ?? '';
    const error = validateAction(start.state, {
      type: 'castSpell',
      player: 0,
      oid: spell,
      targets: [null],
      multiTargets: {
        0: permanents(['A', 'B', 'C', 'D'].map((suffix) => oidOf(start.state, `Test Flood Bear ${suffix}`))),
      },
    });
    expect(error).not.toBeNull();
  });
});
