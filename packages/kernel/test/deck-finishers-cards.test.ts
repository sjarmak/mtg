import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  moveObject,
  playerOf,
  reduce,
  reduceAll,
  resolveAnswered,
  resolveTop,
  scenario,
  settle,
  lookupObject,
  type GameState,
  type Target,
} from '@mtg/kernel';
import { artifact, creature, instant, ISLAND } from './cards';
import { handOidOf, oidOf } from './helpers';

const SPELL_MASTERY = {
  kind: 'countComparison',
  comparison: 'GE',
  threshold: 2,
  count: {
    kind: 'filteredCount',
    zone: 'graveyard',
    whose: 'you',
    filter: { cardTypes: ['instant', 'sorcery'] },
  },
} as const;

const SEND_TO_SLEEP: Card = instant(
  'Send to Sleep',
  [
    {
      kind: 'tapPermanent',
      target: { kind: 'targetCreature', count: 2 },
      doesNotUntap: true,
      doesNotUntapOnlyIf: { condition: SPELL_MASTERY, abilityWord: 'Spell mastery' },
    } as never,
  ],
  { generic: 1, U: 1 },
);

const FANGREN: Card = creature('Fangren Marauder', 5, 5, {
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'dies', subject: { filter: { cardTypes: ['artifact'] } } },
      optional: true,
      effects: [{ kind: 'gainLife', amount: 5, target: { kind: 'noTarget' } }],
    },
  ],
});

const SPINE: Card = parseCard({
  kind: 'artifact',
  id: 'tst-spine',
  name: 'Spine of Ish Sah',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 801 },
  manaCost: { generic: 7 },
  colors: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfPutIntoGraveyardFromBattlefield',
      effects: [{ kind: 'returnDepartedSourceToOwnerHand' }],
    },
  ],
} as unknown as CardInput);

function permanent(oid: string): Target {
  return { kind: 'permanent', oid };
}

const LATE_SPELL: Card = instant('Late Spell', [
  { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } },
]);

function board(seat: 0 | 1, graveyardSpells: number, graveyardCreatures = 0) {
  const filler = [
    ...Array.from({ length: graveyardCreatures }, (_, index) =>
      creature(`Spent Creature ${String(index)}`, 1, 1),
    ),
    ...Array.from({ length: graveyardSpells }, (_, index) =>
      instant(`Spent Spell ${String(index)}`, [
        { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } },
      ]),
    ),
  ];
  const other = seat === 0 ? 1 : 0;
  const start = scenario({
    active: seat,
    battlefield: [
      ...[ISLAND, ISLAND].map((card) => ({ card, controller: seat })),
      { card: creature('Sleeper A', 2, 2), controller: other },
      { card: creature('Sleeper B', 2, 2), controller: other },
    ],
    hands: seat === 0 ? [[SEND_TO_SLEEP, LATE_SPELL], []] : [[], [SEND_TO_SLEEP, LATE_SPELL]],
    graveyards: seat === 0 ? [filler, []] : [[], filler],
  });
  const spell = handOidOf(start.state, seat, 'Send to Sleep');
  const a = oidOf(start.state, 'Sleeper A');
  const b = oidOf(start.state, 'Sleeper B');
  const cast = reduce(start.state, {
    type: 'castSpell',
    player: seat,
    oid: spell,
    targets: [null],
    multiTargets: { 0: [permanent(a), permanent(b)] },
  });
  const resolve = (state: GameState): GameState =>
    reduceAll(state, [
      { type: 'passPriority', player: seat },
      { type: 'passPriority', player: other },
    ]).state;
  return { cast: cast.state, resolve, a, b, seat };
}

function cast(seat: 0 | 1, graveyardSpells: number, graveyardCreatures = 0) {
  const { cast: onStack, resolve, a, b } = board(seat, graveyardSpells, graveyardCreatures);
  return { state: resolve(onStack), a, b };
}

function graveyardCardNamed(state: GameState, seat: 0 | 1, name: string) {
  const oid = playerOf(state, seat).graveyard.find(
    (id) => lookupObject(state.objects, id)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`${name} is not in the graveyard`);
  return oid;
}

describe('Send to Sleep reads Spell mastery as it resolves, not as it is cast', () => {
  it.each([0, 1] as const)(
    'holds when a second instant reaches the graveyard after the cast (seat %i)',
    (seat) => {
      const { cast: onStack, resolve, a, b } = board(seat, 1);
      expect(playerOf(onStack, seat).graveyard).toHaveLength(1);
      const late = handOidOf(onStack, seat, 'Late Spell');
      const done = resolve(moveObject(beginTrace(onStack), late, 'graveyard').state);
      for (const oid of [a, b]) {
        expect(lookupObject(done.objects, oid)?.skipsNextUntap).toBe(true);
      }
    },
  );

  it.each([0, 1] as const)(
    'does not hold when the graveyard drops below two after the cast (seat %i)',
    (seat) => {
      const { cast: onStack, resolve, a, b } = board(seat, 2);
      const removed = moveObject(
        beginTrace(onStack),
        graveyardCardNamed(onStack, seat, 'Spent Spell 0'),
        'exile',
      ).state;
      const done = resolve(removed);
      for (const oid of [a, b]) {
        expect(lookupObject(done.objects, oid)?.tapped).toBe(true);
        expect('skipsNextUntap' in (lookupObject(done.objects, oid) ?? {})).toBe(false);
      }
    },
  );
});

describe('Send to Sleep (Spell mastery: the two tapped creatures also stay tapped)', () => {
  it.each([0, 1] as const)(
    'taps both and holds them with two instants and sorceries in the graveyard (seat %i)',
    (seat) => {
      const { state, a, b } = cast(seat, 2);
      for (const oid of [a, b]) {
        expect(lookupObject(state.objects, oid)?.tapped).toBe(true);
        expect(lookupObject(state.objects, oid)?.skipsNextUntap).toBe(true);
      }
    },
  );

  it.each([0, 1] as const)(
    'only taps them with one in the graveyard besides the spell itself (seat %i)',
    (seat) => {
      const { state, a, b } = cast(seat, 1);
      for (const oid of [a, b]) {
        expect(lookupObject(state.objects, oid)?.tapped).toBe(true);
        expect('skipsNextUntap' in (lookupObject(state.objects, oid) ?? {})).toBe(false);
      }
    },
  );
});

function artifactDies(controller: 0 | 1) {
  const start = scenario({
    battlefield: [
      { card: FANGREN, controller: 0 },
      { card: artifact('Trinket', { generic: 1 }), controller },
      { card: creature('Bystander', 2, 2), controller },
    ],
  }).state;
  return start;
}

function lifeOf(state: GameState, seat: 0 | 1): number {
  return state.players[seat].life;
}

describe('Send to Sleep (creature cards in the graveyard do not count)', () => {
  it('does not hold with one instant and two creature cards in the graveyard', () => {
    const { state, a } = cast(0, 1, 2);
    expect('skipsNextUntap' in (lookupObject(state.objects, a) ?? {})).toBe(false);
  });
});

describe('Fangren Marauder (an artifact is put into a graveyard from the battlefield)', () => {
  it.each([0, 1] as const)(
    'offers the life gain for an artifact of either player (controller %i), and gains 5 when accepted',
    (controller) => {
      const start = artifactDies(controller);
      const before = lifeOf(start, 0);
      const trace = settle(moveObject(beginTrace(start), oidOf(start, 'Trinket'), 'graveyard'));
      expect(trace.state.stack).toHaveLength(1);
      const asked = resolveTop(trace);
      expect(asked.state.turn.awaiting).toBe('optionalTrigger');
      expect(lifeOf(resolveAnswered(asked, true).state, 0)).toBe(before + 5);
    },
  );

  it('gains nothing when the optional trigger is declined', () => {
    const start = artifactDies(1);
    const trace = settle(moveObject(beginTrace(start), oidOf(start, 'Trinket'), 'graveyard'));
    const declined = resolveAnswered(resolveTop(trace), false);
    expect(lifeOf(declined.state, 0)).toBe(lifeOf(start, 0));
  });

  it('does not trigger for a nonartifact creature dying, or for an artifact leaving to exile', () => {
    const start = artifactDies(1);
    const creatureDied = settle(moveObject(beginTrace(start), oidOf(start, 'Bystander'), 'graveyard'));
    expect(creatureDied.state.stack).toHaveLength(0);
    const exiled = settle(moveObject(beginTrace(start), oidOf(start, 'Trinket'), 'exile'));
    expect(exiled.state.stack).toHaveLength(0);
  });
});

describe('Spine of Ish Sah (returns itself to its owner hand from the graveyard)', () => {
  it.each([0, 1] as const)(
    'goes back to the owner hand after being put into a graveyard (seat %i)',
    (seat) => {
      const start = scenario({ battlefield: [{ card: SPINE, controller: seat }] }).state;
      const oid = oidOf(start, 'Spine of Ish Sah');
      const trace = settle(moveObject(beginTrace(start), oid, 'graveyard'));
      expect(trace.state.stack).toHaveLength(1);
      const resolved = resolveTop(trace).state;
      expect(lookupObject(resolved.objects, oid)?.zone).toBe('hand');
      expect(playerOf(resolved, seat).hand).toContain(oid);
    },
  );

  it('stays in exile when it is exiled instead of put into a graveyard', () => {
    const start = scenario({ battlefield: [{ card: SPINE, controller: 0 }] }).state;
    const oid = oidOf(start, 'Spine of Ish Sah');
    const trace = settle(moveObject(beginTrace(start), oid, 'exile'));
    expect(trace.state.stack).toHaveLength(0);
    expect(lookupObject(trace.state.objects, oid)?.zone).toBe('exile');
  });
});
