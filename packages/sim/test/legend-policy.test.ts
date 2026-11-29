/**
 * Which copy of a legend the bot keeps, and which permanent it sacrifices,
 * when an Aura has locked one of two identical bodies down.
 *
 * Filed from a lab game: the bot controlled a legend its opponent had
 * enchanted with an Aura that reads "Enchanted creature can't attack or block",
 * cast a second copy, and kept the enchanted one. The kernel offered two
 * distinct objects and the UI told them apart ("holding ..."), so the choice was
 * the policy's. `boardCreatureValue` prices a body through the layers, and a
 * combat restriction is not a characteristic, so both copies scored the same
 * and the tie went to entry order, which is the older, enchanted copy.
 *
 * The board is played rather than stated: the Aura is cast and resolves onto the
 * older copy, then the second copy is cast and the kernel raises CR 704.5j
 * itself, for each seat in turn.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { parseCard, basicLand } from '@mtg/dsl';
import type { Action, Decision, GameState, ObjectId, PlayerId, ReduceResult } from '@mtg/kernel';
import { agentView, lookupObject, pendingDecision, reduce, scenario, validateAction } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, greedyBot } from '@mtg/sim';
import { choosePermanentToSacrifice } from '../src/policies/sacrifice';

const PLAINS = basicLand('Plains', 'LGP', 1);

const TYRANT: Card = parseCard({
  kind: 'creature',
  id: 'lgp-vellum-tyrant',
  name: 'Vellum Tyrant',
  rarity: 'rare',
  set: { code: 'LGP', collectorNumber: 2 },
  manaCost: { generic: 1 },
  colors: [],
  supertypes: ['legendary'],
  keywords: ['menace'],
  power: 3,
  toughness: 3,
});

/** `Enchanted creature can't attack or block.` */
const STILLNESS: Card = parseCard({
  kind: 'enchantment',
  id: 'lgp-stillness-ward',
  name: 'Stillness Ward',
  rarity: 'common',
  set: { code: 'LGP', collectorNumber: 3 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: { enchant: 'creature', modifications: [{ kind: 'cantAttack' }, { kind: 'cantBlock' }] },
});

function apply(current: ReduceResult, action: Action): ReduceResult {
  expect(validateAction(current.state, action)).toBeNull();
  return reduce(current.state, action);
}

function handOid(state: GameState, player: PlayerId, name: string): ObjectId {
  const oid = state.players[player].hand.find((o) => lookupObject(state.objects, o)?.card.name === name);
  if (oid === undefined) throw new Error(`no ${name} in hand`);
  return oid;
}

function cast(current: ReduceResult, player: PlayerId, name: string, target?: ObjectId): ReduceResult {
  const decision = pendingDecision(current.state, 4096);
  const oid = handOid(current.state, player, name);
  const option = decision?.options.find(
    (action) =>
      action.type === 'castSpell' &&
      action.oid === oid &&
      (target === undefined || (action.targets[0]?.kind === 'permanent' && action.targets[0].oid === target)),
  );
  if (option === undefined) throw new Error(`no cast of ${name}`);
  const opponent = (1 - player) as PlayerId;
  return apply(apply(apply(current, option), { type: 'passPriority', player }), {
    type: 'passPriority',
    player: opponent,
  });
}

/** The legend rule raised by casting a second copy beside one held under the Aura. */
function lockedDuplicate(seat: PlayerId): {
  readonly state: GameState;
  readonly decision: Extract<Decision, { kind: 'legendRule' }>;
  readonly locked: ObjectId;
} {
  const start = scenario({
    seed: `sim/legend-policy/${String(seat)}`,
    active: seat,
    battlefield: [
      { card: TYRANT, controller: seat },
      ...Array.from({ length: 3 }, () => ({ card: PLAINS, controller: seat })),
    ],
    hands: seat === 0 ? [[STILLNESS, TYRANT], []] : [[], [STILLNESS, TYRANT]],
  });
  const locked = start.state.battlefield.find(
    (oid) => lookupObject(start.state.objects, oid)?.card.name === TYRANT.name,
  );
  if (locked === undefined) throw new Error('no legend on the battlefield');
  const enchanted = cast(start, seat, STILLNESS.name, locked);
  const aura = enchanted.state.battlefield.find(
    (oid) => lookupObject(enchanted.state.objects, oid)?.card.name === STILLNESS.name,
  );
  expect(aura === undefined ? undefined : lookupObject(enchanted.state.objects, aura)?.attachedTo).toBe(
    locked,
  );
  const asked = cast(enchanted, seat, TYRANT.name);
  const decision = pendingDecision(asked.state);
  if (decision?.kind !== 'legendRule') throw new Error(`expected the legend rule, got ${decision?.kind}`);
  expect(decision.candidates).toHaveLength(2);
  expect(decision.candidates[0]).toBe(locked);
  return { state: asked.state, decision, locked };
}

describe('the legend rule with one copy under a lockdown Aura', () => {
  it.each([0, 1] as const)('keeps the free copy when seat %i is asked', (seat) => {
    const { state, decision, locked } = lockedDuplicate(seat);
    const view = agentView(state, seat, decision, 'test/legend-policy');
    const action = greedyBot('Bot').decide(view);
    expect(action.type).toBe('keepLegend');
    expect(validateAction(state, action)).toBeNull();
    if (action.type !== 'keepLegend') throw new Error('unreachable');
    expect(action.oid).not.toBe(locked);
  });
});

describe('a sacrifice between the two copies', () => {
  it('gives up the copy under the lockdown Aura', () => {
    const { state, decision, locked } = lockedDuplicate(0);
    const sacrifice: Extract<Decision, { kind: 'permanentSacrifice' }> = {
      kind: 'permanentSacrifice',
      player: 0,
      permanents: decision.candidates,
      remaining: 1,
      options: decision.candidates.map((oid): Action => ({ type: 'sacrificePermanent', player: 0, oid })),
      complete: true,
    };
    const view = agentView(state, 0, sacrifice, 'test/legend-policy/sacrifice');
    const reversed = { ...sacrifice, options: [...sacrifice.options].reverse() };
    for (const offered of [sacrifice, reversed]) {
      expect(choosePermanentToSacrifice(view, DEFAULT_GREEDY_CONFIG, offered).oid).toBe(locked);
    }
  });
});
