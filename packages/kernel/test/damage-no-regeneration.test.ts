import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  createRegenerationShield,
  lookupObject,
  pendingDecision,
  playerOf,
  scenario,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, instant, MOUNTAIN } from './cards';
import { damageToPermanent, replacement, withReplacements } from './continuous-helpers';
import { apply, oidOf } from './helpers';

const INCINERATE = parseCard({
  kind: 'instant',
  id: 'tst-incinerate',
  name: 'Incinerate',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 7 },
  manaCost: { generic: 1, R: 1 },
  colors: ['R'],
  effects: [
    { kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } },
    { kind: 'cantBeRegeneratedThisTurn', target: { kind: 'thatCreature' }, onlyIfDealtDamage: true },
  ],
} as never);
const KILL = instant('Plain Kill', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
  generic: 1,
});
const SEATS = [0, 1] as const;

function setup(player: 0 | 1, toughness: number) {
  const other: 0 | 1 = player === 0 ? 1 : 0;
  const bear = creature('Shielded Bear', toughness, toughness);
  const opened = scenario({
    active: player,
    battlefield: [
      ...Array.from({ length: 6 }, () => ({ card: MOUNTAIN, controller: player })),
      { card: bear, controller: other },
    ],
    hands: player === 0 ? [[INCINERATE, KILL], []] : [[], [INCINERATE, KILL]],
  });
  return { opened, bear: oidOf(opened.state, 'Shielded Bear'), other };
}

function cast(
  from: ReduceResult,
  player: 0 | 1,
  name: string,
  target: { kind: 'permanent'; oid: string } | { kind: 'player'; player: 0 | 1 },
): ReduceResult {
  const hand = playerOf(from.state, player).hand;
  const oid = hand.find((candidate) => lookupObject(from.state.objects, candidate)?.card.name === name);
  if (oid === undefined) throw new Error(`${name} is not in hand`);
  const lands = from.state.battlefield.filter((candidate) => {
    const object = lookupObject(from.state.objects, candidate);
    return object?.controller === player && object.card.kind === 'land' && !object.tapped;
  });
  let current = from;
  for (const land of lands.slice(0, 2)) {
    current = apply(current, { type: 'activateManaAbility', player, oid: land, color: 'R' });
  }
  current = apply(current, {
    type: 'castSpell',
    player,
    oid,
    targets: name === 'Incinerate' ? [target as never, null] : [target as never],
  });
  for (let guard = 0; guard < 6 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

describe('"A creature dealt damage this way can\'t be regenerated this turn"', () => {
  it.each(SEATS)('kills a regeneration-shielded creature the damage destroys (seat %i)', (player) => {
    const { opened, bear } = setup(player, 3);
    const shielded = {
      state: createRegenerationShield(beginTrace(opened.state), bear, 1).state,
      events: opened.events,
    };
    const after = cast(shielded, player, 'Incinerate', { kind: 'permanent', oid: bear });
    expect(lookupObject(after.state.objects, bear)?.zone).toBe('graveyard');
  });

  it.each(SEATS)('keeps a later destroy from being regenerated this turn (seat %i)', (player) => {
    const { opened, bear } = setup(player, 5);
    const shielded = {
      state: createRegenerationShield(beginTrace(opened.state), bear, 1).state,
      events: opened.events,
    };
    const burned = cast(shielded, player, 'Incinerate', { kind: 'permanent', oid: bear });
    expect(lookupObject(burned.state.objects, bear)?.zone).toBe('battlefield');
    const killed = cast(burned, player, 'Plain Kill', { kind: 'permanent', oid: bear });
    expect(lookupObject(killed.state.objects, bear)?.zone).toBe('graveyard');
  });

  it.each(SEATS)(
    'lets a shield save the creature when the same destroy comes without it (seat %i)',
    (player) => {
      const { opened, bear } = setup(player, 5);
      const shielded = {
        state: createRegenerationShield(beginTrace(opened.state), bear, 1).state,
        events: opened.events,
      };
      const killed = cast(shielded, player, 'Plain Kill', { kind: 'permanent', oid: bear });
      expect(lookupObject(killed.state.objects, bear)?.zone).toBe('battlefield');
    },
  );

  it.each(SEATS)('does nothing extra when the target is a player (seat %i)', (player) => {
    const { opened, other } = setup(player, 5);
    const after = cast(opened, player, 'Incinerate', { kind: 'player', player: other });
    expect(playerOf(after.state, other).life).toBe(17);
  });

  it.each(SEATS)('marks nothing when the damage is prevented (seat %i)', (player) => {
    const { opened, bear } = setup(player, 5);
    const prevented = withReplacements(opened.state, [
      replacement(damageToPermanent(bear), { kind: 'preventDamage', amount: 'all' }, { id: 'shield' }),
    ]);
    const burned = cast(
      { state: createRegenerationShield(beginTrace(prevented), bear, 1).state, events: [] },
      player,
      'Incinerate',
      {
        kind: 'permanent',
        oid: bear,
      },
    );
    expect(lookupObject(burned.state.objects, bear)?.damage).toBe(0);
    const killed = cast(burned, player, 'Plain Kill', { kind: 'permanent', oid: bear });
    expect(lookupObject(killed.state.objects, bear)?.zone).toBe('battlefield');
  });
});
