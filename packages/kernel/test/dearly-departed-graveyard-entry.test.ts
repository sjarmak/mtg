/**
 * Dearly Departed (ISD): "As long as this creature is in your graveyard, each
 * Human creature you control enters with an additional +1/+1 counter on it."
 *
 * CR 614.1c makes this a replacement of the entry event, CR 113.6 lets a
 * static ability of a card in the graveyard work only while the card is there,
 * and CR 702.73a gives a changeling every creature type in every zone. Each
 * expectation below is stated from the printed text and those rules, never read
 * back from the code: given this position and this action, these are the
 * entering creature's counters, its events and its resulting size.
 */
import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { Ability, Card } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  eventsOfType,
  getObject,
  moveObject,
  playerOf,
  powerOf,
  reduce,
  reduceAll,
  scenario,
  toughnessOf,
  lookupObject,
} from '@mtg/kernel';
import type { GameState, ObjectId, ReduceResult } from '@mtg/kernel';
import { creature, MOUNTAIN, sorcery } from './cards';
import { oidOf } from './helpers';

const RECOGNITION: Ability = {
  kind: 'static',
  scope: 'self',
  subtype: null,
  printedSubjectReference: 'thisCreature',
  modification: { kind: 'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard', subtype: 'Human' },
};

const DEPARTED = creature('Dearly Departed', 5, 5, {
  cost: { generic: 4, W: 2 },
  subtypes: ['Spirit'],
  abilities: [RECOGNITION],
});
const VILLAGER = creature('Test Villager', 1, 1, { subtypes: ['Human', 'Peasant'] });
const WOLF = creature('Test Wolf', 2, 2, { subtypes: ['Wolf'] });
const SHIFTER = creature('Test Shifter', 1, 1, {
  subtypes: ['Shapeshifter'],
  keywordAbilities: [{ kind: 'changeling' }],
});
/** A Human that prints its own entry clause of two counters. */
const COUNTED = parseCard({
  kind: 'creature',
  id: 'tst-counted-human',
  name: 'Test Counted Human',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 301 },
  manaCost: { generic: 1 },
  colors: [],
  subtypes: ['Human'],
  power: 0,
  toughness: 0,
  entryReplacement: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: 2 },
});
const CALL_VILLAGER = sorcery(
  'Call the Villager',
  [
    {
      kind: 'createToken',
      count: 1,
      token: { name: 'Villager', power: 1, toughness: 1, colors: ['W'], subtypes: ['Human'], keywords: [] },
    },
  ],
  { generic: 1 },
);

const LANDS = [
  { card: MOUNTAIN, controller: 0 as const },
  { card: MOUNTAIN, controller: 0 as const },
];

function counters(state: GameState, oid: ObjectId): number {
  return counterCount(getObject(state, oid).counters, 'plusOnePlusOne');
}

function board(spec: {
  readonly hand?: readonly Card[];
  readonly graveyards?: readonly [readonly Card[], readonly Card[]];
  readonly extra?: readonly { readonly card: Card; readonly controller: 0 | 1 }[];
}): GameState {
  return scenario({
    battlefield: [...LANDS, ...(spec.extra ?? [])],
    hands: [spec.hand ?? [], []],
    graveyards: spec.graveyards ?? [[DEPARTED], []],
  }).state;
}

/** Casts the named card from player 0's hand and passes until it resolves. */
function castAndResolve(start: GameState, name: string): ReduceResult {
  const oid = playerOf(start, 0).hand.find(
    (candidate) => lookupObject(start.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`${name} is not in hand`);
  // A creature spell has no target slots; the token sorcery has one effect and so one empty slot.
  const targets = name === CALL_VILLAGER.name ? [null] : [];
  const cast = reduce(start, { type: 'castSpell', player: 0, oid, targets });
  const resolved = reduceAll(cast.state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]);
  return { state: resolved.state, events: [...cast.events, ...resolved.events] };
}

describe('Dearly Departed in the graveyard', () => {
  it('puts a +1/+1 counter on a Human creature spell as it enters, making a 1/1 a 2/2', () => {
    const done = castAndResolve(board({ hand: [VILLAGER] }), VILLAGER.name);
    const villager = oidOf(done.state, VILLAGER.name);

    expect(counters(done.state, villager)).toBe(1);
    expect(powerOf(done.state, villager)).toBe(2);
    expect(toughnessOf(done.state, villager)).toBe(2);
    expect(eventsOfType(done.events, 'countersChanged')).toEqual([
      expect.objectContaining({ oid: villager, plusOnePlusOne: 1, minusOneMinusOne: 0 }),
    ]);
  });

  it('leaves a non-Human creature without a counter', () => {
    const done = castAndResolve(board({ hand: [WOLF] }), WOLF.name);
    const wolf = oidOf(done.state, WOLF.name);

    expect(counters(done.state, wolf)).toBe(0);
    expect(powerOf(done.state, wolf)).toBe(2);
    expect(eventsOfType(done.events, 'countersChanged')).toEqual([]);
  });

  it('reaches a changeling, which is a Human in every zone (CR 702.73a)', () => {
    const done = castAndResolve(board({ hand: [SHIFTER] }), SHIFTER.name);
    expect(counters(done.state, oidOf(done.state, SHIFTER.name))).toBe(1);
  });

  it('reaches a Human token created by a spell', () => {
    const done = castAndResolve(board({ hand: [CALL_VILLAGER] }), CALL_VILLAGER.name);
    const token = oidOf(done.state, 'Villager');

    expect(counters(done.state, token)).toBe(1);
    expect(powerOf(done.state, token)).toBe(2);
  });

  it('reaches a Human put onto the battlefield from the graveyard', () => {
    const start = board({ graveyards: [[DEPARTED, VILLAGER], []] });
    const villager = playerOf(start, 0).graveyard.find(
      (oid) => lookupObject(start.objects, oid)?.card.name === VILLAGER.name,
    );
    if (villager === undefined) throw new Error('the villager is not in the graveyard');
    const moved = moveObject(beginTrace(start), villager, 'battlefield');

    expect(counters(moved.state, oidOf(moved.state, VILLAGER.name))).toBe(1);
  });

  it('adds to the counters a creature already enters with instead of replacing them', () => {
    const done = castAndResolve(board({ hand: [COUNTED] }), COUNTED.name);
    expect(counters(done.state, oidOf(done.state, COUNTED.name))).toBe(3);
  });

  it('adds one counter for each Dearly Departed in the graveyard', () => {
    const done = castAndResolve(
      board({ hand: [VILLAGER], graveyards: [[DEPARTED, DEPARTED], []] }),
      VILLAGER.name,
    );
    expect(counters(done.state, oidOf(done.state, VILLAGER.name))).toBe(2);
  });

  it('applies only to creatures its own controller controls', () => {
    const done = castAndResolve(board({ hand: [VILLAGER], graveyards: [[], [DEPARTED]] }), VILLAGER.name);
    expect(counters(done.state, oidOf(done.state, VILLAGER.name))).toBe(0);
  });

  it('does nothing from the battlefield, from exile, or from the hand', () => {
    const onBattlefield = castAndResolve(
      board({ hand: [VILLAGER], graveyards: [[], []], extra: [{ card: DEPARTED, controller: 0 }] }),
      VILLAGER.name,
    );
    expect(counters(onBattlefield.state, oidOf(onBattlefield.state, VILLAGER.name))).toBe(0);

    const start = board({ hand: [VILLAGER] });
    const departed = playerOf(start, 0).graveyard[0];
    if (departed === undefined) throw new Error('missing Dearly Departed');
    const exiled = moveObject(beginTrace(start), departed, 'exile').state;
    const afterExile = castAndResolve(exiled, VILLAGER.name);
    expect(counters(afterExile.state, oidOf(afterExile.state, VILLAGER.name))).toBe(0);

    const inHand = castAndResolve(board({ hand: [VILLAGER, DEPARTED], graveyards: [[], []] }), VILLAGER.name);
    expect(counters(inHand.state, oidOf(inHand.state, VILLAGER.name))).toBe(0);
  });

  it('does not touch a Human already on the battlefield', () => {
    const start = board({ extra: [{ card: VILLAGER, controller: 0 }] });
    const villager = oidOf(start, VILLAGER.name);
    expect(counters(start, villager)).toBe(0);
    expect(powerOf(start, villager)).toBe(1);
  });

  it('stops applying the moment Dearly Departed leaves the graveyard for the battlefield', () => {
    const start = board({ hand: [VILLAGER] });
    const departed = playerOf(start, 0).graveyard[0];
    if (departed === undefined) throw new Error('missing Dearly Departed');
    const returned = moveObject(beginTrace(start), departed, 'battlefield').state;
    const done = castAndResolve(returned, VILLAGER.name);
    expect(counters(done.state, oidOf(done.state, VILLAGER.name))).toBe(0);
  });
});
