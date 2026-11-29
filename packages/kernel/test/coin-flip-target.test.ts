/**
 * A coin flip whose branch names a target (mtg-lab #378): the target is chosen
 * as the spell goes on the stack (CR 601.2c), before the coin, and only the
 * branch that owns it uses it.
 */
import { CardSchema, type Card } from '@mtg/dsl';
import {
  beginTrace,
  legalActions,
  lookupObject,
  moveObject,
  nextBelow,
  pendingDecision,
  scenario,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, lands, MOUNTAIN } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

// Built with the schema alone: the validator that admits a targeted spell
// branch ships with the DSL half of #378, and this file pins the kernel half.
const LUCKY_BLAST: Card = CardSchema.parse({
  kind: 'sorcery',
  id: 'tst-lucky-blast',
  name: 'Lucky Blast',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 901 },
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  effects: [
    {
      kind: 'flipCoin',
      winEffects: [{ kind: 'dealDamage', amount: 4, target: { kind: 'anyTarget' } }],
      loseEffects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
    },
  ],
});

function board(seed: string): ReduceResult {
  return scenario({
    seed,
    active: 0,
    step: 'precombatMain',
    battlefield: [
      ...lands(MOUNTAIN, 2).map((card) => ({ card, controller: 0 as const })),
      { card: creature('Hill Brute', 3, 3), controller: 1 },
    ],
    hands: [[LUCKY_BLAST], []],
  });
}

function seedFor(result: 'win' | 'loss'): string {
  for (let index = 0; index < 200; index += 1) {
    const seed = `coin-flip-target/${result}/${String(index)}`;
    const [pick] = nextBelow(board(seed).state.rng, 2);
    if ((pick === 1 ? 'win' : 'loss') === result) return seed;
  }
  throw new Error(`no deterministic ${result} seed found`);
}

function cast(start: ReduceResult): ReduceResult {
  return apply(start, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(start.state, 0, 'Lucky Blast'),
    targets: [{ kind: 'permanent', oid: oidOf(start.state, 'Hill Brute') }],
  });
}

function settle(start: ReduceResult): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 12; guard += 1) {
    if (current.state.stack.length === 0) return current;
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('the stack did not empty');
}

function zoneOf(result: ReduceResult, oid: string): string | undefined {
  return lookupObject(result.state.objects, oid)?.zone;
}

describe('a coin flip with a targeted branch', () => {
  it('offers every legal target for the branch when the spell is cast', () => {
    const start = board(seedFor('win'));
    const blast = handOidOf(start.state, 0, 'Lucky Blast');
    const aims = legalActions(start.state)
      .filter((action) => action.type === 'castSpell' && action.oid === blast)
      .map((action) => (action.type === 'castSpell' ? action.targets[0] : undefined));

    expect(aims).toEqual(
      expect.arrayContaining([
        { kind: 'permanent', oid: oidOf(start.state, 'Hill Brute') },
        { kind: 'player', player: 1 },
        { kind: 'player', player: 0 },
      ]),
    );
    expect(aims).not.toContainEqual(null);
  });

  it('deals the damage to the chosen target on a win', () => {
    const start = board(seedFor('win'));
    const brute = oidOf(start.state, 'Hill Brute');
    const done = settle(cast(start));

    expect(zoneOf(done, brute)).toBe('graveyard');
    expect(done.state.players[0].life).toBe(20);
  });

  it('runs only the losing branch on a loss and leaves the target alone', () => {
    const start = board(seedFor('loss'));
    const brute = oidOf(start.state, 'Hill Brute');
    const done = settle(cast(start));

    expect(zoneOf(done, brute)).toBe('battlefield');
    expect(done.state.players[0].life).toBe(22);
  });

  it('does not flip at all when its only target is gone before it resolves (CR 608.2b)', () => {
    const start = board(seedFor('loss'));
    const brute = oidOf(start.state, 'Hill Brute');
    const stacked = cast(start);
    const removed = moveObject(beginTrace(stacked.state), brute, 'graveyard');
    const gone: ReduceResult = { state: removed.state, events: [...stacked.events, ...removed.events] };
    const done = settle(gone);

    expect(done.events.some((event) => event.type === 'coinFlipped')).toBe(false);
    expect(done.state.players[0].life).toBe(20);
  });
});
