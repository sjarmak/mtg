import { describe, expect, it } from 'vitest';
import type { Effect } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { Action, GameState, ObjectId } from '@mtg/kernel';
import { legalActions, lookupObject, pendingDecision, reduce, scenario, validateAction } from '@mtg/kernel';
import { creature, sorcery } from './cards';
import { handOidOf, oidOf } from './helpers';

const EDICT: Effect = { kind: 'separateIntoPilesSacrifice', target: { kind: 'targetPlayer' } };

const RELIC = parseCard({
  kind: 'artifact',
  id: 'tst-pile-relic',
  name: 'Their Relic',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 90 },
  manaCost: { generic: 1 },
  colors: [],
});

function table(theirs: readonly string[], extra = true): GameState {
  return scenario({
    battlefield: [
      { card: creature('My Wolf', 2, 2), controller: 0 },
      ...theirs.map((name) => ({
        card: name === 'Their Relic' ? RELIC : creature(name, 1, 1),
        controller: 1 as const,
      })),
    ],
    hands: [extra ? [sorcery('Pile Edict', [EDICT], {})] : [], []],
  }).state;
}

function passUntilDecision(from: GameState): GameState {
  let state = from;
  for (let guard = 0; guard < 8; guard += 1) {
    const decision = pendingDecision(state);
    if (decision?.kind !== 'priority') return state;
    state = reduce(state, { type: 'passPriority', player: decision.player }).state;
  }
  return state;
}

function cast(state: GameState): GameState {
  const oid = handOidOf(state, 0, 'Pile Edict');
  const targets = [{ kind: 'player' as const, player: 1 as const }];
  return passUntilDecision(reduce(state, { type: 'castSpell', player: 0, oid, targets }).state);
}

function pilesDecision(state: GameState) {
  const decision = pendingDecision(state);
  if (decision?.kind !== 'permanentPiles') throw new Error(`expected a pile decision, got ${decision?.kind}`);
  return decision;
}

function assign(state: GameState, ...piles: (0 | 1)[]): GameState {
  let current = state;
  for (const pile of piles) {
    const decision = pilesDecision(current);
    if (decision.next === null) throw new Error('the separation ended early');
    current = reduce(current, {
      type: 'assignPermanentToPile',
      player: decision.player,
      oid: decision.next,
      pile,
    }).state;
  }
  return current;
}

function survivors(state: GameState): readonly string[] {
  return state.battlefield.map((oid) => lookupObject(state.objects, oid)?.card.name ?? oid).sort();
}

describe('separating a player’s permanents into piles (CR 700.3)', () => {
  it('asks the caster to place each permanent after the first, then asks the targeted player for a pile', () => {
    const started = cast(table(['Their A', 'Their B', 'Their C']));
    const first = pilesDecision(started);
    expect([first.player, first.phase, first.options.length, first.complete]).toEqual([
      0,
      'separate',
      2,
      true,
    ]);
    expect(first.next).toBe(oidOf(started, 'Their B'));
    expect(first.piles).toEqual([[oidOf(started, 'Their A')], []]);

    const second = pilesDecision(assign(started, 1));
    expect(second.next).toBe(oidOf(started, 'Their C'));
    expect(second.piles).toEqual([[oidOf(started, 'Their A')], [oidOf(started, 'Their B')]]);

    const choose = pilesDecision(assign(started, 1, 0));
    expect([choose.player, choose.phase, choose.next]).toEqual([1, 'choose', null]);
    expect(choose.options.map((option) => option.type)).toEqual([
      'chooseSacrificePile',
      'chooseSacrificePile',
    ]);
    expect(choose.piles).toEqual([
      [oidOf(started, 'Their A'), oidOf(started, 'Their C')],
      [oidOf(started, 'Their B')],
    ]);
  });

  it('sacrifices exactly the pile the targeted player names and touches nothing else', () => {
    const started = cast(table(['Their A', 'Their B', 'Their C']));
    const separated = assign(started, 1, 0);
    const chooseSmall = reduce(separated, { type: 'chooseSacrificePile', player: 1, pile: 1 }).state;
    expect(survivors(chooseSmall)).toEqual(['My Wolf', 'Their A', 'Their C']);
    const chooseLarge = reduce(separated, { type: 'chooseSacrificePile', player: 1, pile: 0 }).state;
    expect(survivors(chooseLarge)).toEqual(['My Wolf', 'Their B']);
    expect(pendingDecision(chooseLarge)?.kind).not.toBe('permanentPiles');
  });

  it('takes every permanent, not only creatures, and lets either pile be empty (CR 700.3d)', () => {
    const started = cast(table(['Their A', 'Their Relic']));
    const allInFirst = assign(started, 0);
    expect(pilesDecision(allInFirst).piles[1]).toEqual([]);
    const emptied = reduce(allInFirst, { type: 'chooseSacrificePile', player: 1, pile: 1 }).state;
    expect(survivors(emptied)).toEqual(['My Wolf', 'Their A', 'Their Relic']);
    const everything = reduce(allInFirst, { type: 'chooseSacrificePile', player: 1, pile: 0 }).state;
    expect(survivors(everything)).toEqual(['My Wolf']);
  });

  it('asks no separation question for a single permanent, and nothing for none', () => {
    const one = pilesDecision(cast(table(['Their A'])));
    expect([one.player, one.phase, one.next, one.piles]).toEqual([
      1,
      'choose',
      null,
      [[oidOf(table(['Their A']), 'Their A')], []],
    ]);
    const none = cast(table([]));
    expect(pendingDecision(none)?.kind).not.toBe('permanentPiles');
    expect(none.stack).toEqual([]);
    expect(survivors(none)).toEqual(['My Wolf']);
  });

  it('refuses a placement for the wrong permanent, the wrong seat, or after separation ended', () => {
    const started = cast(table(['Their A', 'Their B', 'Their C']));
    const next = pilesDecision(started).next as ObjectId;
    const skipped = oidOf(started, 'Their C');
    const wrongOid: Action = { type: 'assignPermanentToPile', player: 0, oid: skipped, pile: 0 };
    const wrongSeat: Action = { type: 'assignPermanentToPile', player: 1, oid: next, pile: 0 };
    const early: Action = { type: 'chooseSacrificePile', player: 1, pile: 0 };
    expect(validateAction(started, wrongOid)).not.toBeNull();
    expect(validateAction(started, wrongSeat)).not.toBeNull();
    expect(validateAction(started, early)).not.toBeNull();
    const separated = assign(started, 0, 0);
    expect(
      validateAction(separated, { type: 'assignPermanentToPile', player: 0, oid: next, pile: 0 }),
    ).not.toBeNull();
    expect(validateAction(separated, { type: 'chooseSacrificePile', player: 0, pile: 0 })).not.toBeNull();
    expect(validateAction(separated, { type: 'chooseSacrificePile', player: 1, pile: 1 })).toBeNull();
  });

  it('enumerates exactly the legal answers, so every recorded choice is an index', () => {
    const started = cast(table(['Their A', 'Their B', 'Their C']));
    const decision = pilesDecision(started);
    const offered = legalActions(started).filter((option) => option.type !== 'concede');
    expect(offered).toEqual(decision.options);
    expect(offered.map((option) => (option.type === 'assignPermanentToPile' ? option.pile : -1))).toEqual([
      0, 1,
    ]);
  });

  it('keeps the pending state plain data that survives a JSON round trip', () => {
    const separated = assign(cast(table(['Their A', 'Their B', 'Their C'])), 1);
    const pending = separated.pendingPermanentPiles;
    expect(pending).toBeDefined();
    expect(JSON.parse(JSON.stringify(pending))).toEqual(pending);
  });
});
