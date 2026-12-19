import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { DeckList, GameSetup, ObjectId, PlayerId } from '@mtg/kernel';
import { humanSeat, lookupObject } from '@mtg/kernel';
import type { SeatSnapshot, Table } from '@mtg/netplay';
import { createTable } from '@mtg/netplay';

function edict(index: number): Card {
  return parseCard({
    kind: 'sorcery',
    id: `netplay-pile-edict-${String(index)}`,
    name: `Pile Edict ${String(index)}`,
    rarity: 'common',
    set: { code: 'NET', collectorNumber: index },
    manaCost: {},
    colors: [],
    effects: [{ kind: 'separateIntoPilesSacrifice', target: { kind: 'targetPlayer' } }],
  });
}

function bear(index: number): Card {
  return parseCard({
    kind: 'creature',
    id: `netplay-free-bear-${String(index)}`,
    name: `Free Bear ${String(index)}`,
    rarity: 'common',
    set: { code: 'NET', collectorNumber: 100 + index },
    manaCost: {},
    colors: [],
    subtypes: ['Bear'],
    power: 1,
    toughness: 1,
  });
}

const DECKS: readonly [DeckList, DeckList] = [
  { name: 'edicts', cards: Array.from({ length: 40 }, (_unused, index) => edict(index + 1)) },
  { name: 'bears', cards: Array.from({ length: 40 }, (_unused, index) => bear(index + 1)) },
];
const SETUP: GameSetup = { seed: 'netplay/piles/v0', decks: DECKS, maximumTurns: 12 };

function table(): Table {
  return createTable({
    id: 'piles-table',
    setup: SETUP,
    seats: [humanSeat('One'), humanSeat('Two')],
    seating: [
      { name: 'One', token: 'one' },
      { name: 'Two', token: 'two' },
    ],
  });
}

function nameOf(snapshot: SeatSnapshot, oid: ObjectId): string | undefined {
  return lookupObject(snapshot.state.objects, oid)?.card.name;
}

function indexFor(snapshot: SeatSnapshot): number {
  const decision = snapshot.pending;
  if (decision === null) throw new Error('the owing seat received no decision');
  const { options } = decision;
  const find = (test: (option: (typeof options)[number]) => boolean): number => options.findIndex(test);
  switch (decision.kind) {
    case 'mulligan':
      return find((option) => option.type === 'keepHand');
    case 'priority': {
      const opposing = snapshot.state.battlefield.filter(
        (oid) => lookupObject(snapshot.state.objects, oid)?.controller === 1,
      ).length;
      const cast = find((option) => {
        if (option.type !== 'castSpell') return false;
        const name = nameOf(snapshot, option.oid) ?? '';
        if (name.startsWith('Pile Edict')) {
          return opposing >= 3 && option.targets[0]?.kind === 'player' && option.targets[0].player === 1;
        }
        return name.startsWith('Free Bear') && snapshot.seat === 1;
      });
      return cast >= 0 ? cast : find((option) => option.type === 'passPriority');
    }
    case 'declareAttackers':
      return find((option) => option.type === 'declareAttackers' && option.attackers.length === 0);
    case 'declareBlockers':
      return find((option) => option.type === 'declareBlockers' && option.blocks.length === 0);
    default:
      return find((option) => option.type !== 'concede');
  }
}

function step(live: Table, index?: number): void {
  const awaiting = live.snapshotFor(0).awaiting;
  if (awaiting === null) throw new Error('the game ended');
  const snapshot = live.snapshotFor(awaiting);
  const chosen = index ?? indexFor(snapshot);
  if (chosen < 0) throw new Error(`no drive option for ${snapshot.pending?.kind ?? 'nothing'}`);
  const refusal = live.apply(awaiting, { kind: 'choose', index: chosen, at: snapshot.decisions });
  if (refusal !== null) throw new Error(refusal.refused);
}

function untilPiles(live: Table, phase: 'separate' | 'choose'): PlayerId {
  for (let guard = 0; guard < 4000; guard += 1) {
    const awaiting = live.snapshotFor(0).awaiting;
    if (awaiting === null) throw new Error('the game ended before the piles');
    const pending = live.snapshotFor(awaiting).pending;
    if (pending?.kind === 'permanentPiles' && pending.phase === phase) return awaiting;
    step(live);
  }
  throw new Error('the game never reached the piles');
}

function concealedFrom(snapshot: SeatSnapshot): readonly ObjectId[] {
  const other: PlayerId = snapshot.seat === 0 ? 1 : 0;
  return [
    ...snapshot.state.players[0].library,
    ...snapshot.state.players[1].library,
    ...snapshot.state.players[other].hand,
  ];
}

describe('a pile separation in a netplay snapshot', () => {
  it('shows the waiting seat the piles as they stand and nothing it may not see, in both phases', () => {
    const live = table();
    const caster = untilPiles(live, 'separate');
    expect(caster).toBe(0);
    const other: PlayerId = 1;

    const separating = live.snapshotFor(caster);
    const waiting = live.snapshotFor(other);
    const decision = separating.pending;
    if (decision?.kind !== 'permanentPiles') throw new Error('the caster received no pile decision');
    expect(decision.options.filter((option) => option.type !== 'concede')).toHaveLength(2);
    expect(waiting.pending).toBeNull();
    expect(waiting.awaiting).toBe(caster);
    expect(waiting.state.pendingPermanentPiles).toEqual(separating.state.pendingPermanentPiles);
    for (const oid of concealedFrom(waiting))
      expect(lookupObject(waiting.state.objects, oid)).toBeUndefined();
    const seen = JSON.stringify(waiting);
    for (const oid of concealedFrom(waiting)) {
      const name = nameOf(separating, oid);
      if (name !== undefined) expect(seen).not.toContain(`"${name}"`);
    }
    const piled = [...decision.piles[0], ...decision.piles[1]];
    expect(piled.length).toBeGreaterThan(0);
    for (const oid of piled) expect(nameOf(waiting, oid)).toBeDefined();

    for (let guard = 0; guard < 20; guard += 1) {
      const awaiting = live.snapshotFor(0).awaiting;
      const pending = awaiting === null ? null : live.snapshotFor(awaiting).pending;
      if (pending?.kind !== 'permanentPiles' || pending.phase !== 'separate') break;
      step(live, guard % 2);
    }

    const chooser = untilPiles(live, 'choose');
    expect(chooser).toBe(1);
    const choosing = live.snapshotFor(chooser);
    const watching = live.snapshotFor(0);
    expect(watching.pending).toBeNull();
    expect(watching.awaiting).toBe(chooser);
    expect(watching.state.pendingPermanentPiles).toEqual(choosing.state.pendingPermanentPiles);
    expect(watching.state.pendingPermanentPiles?.pileA.length).toBeGreaterThan(0);
    for (const oid of concealedFrom(watching))
      expect(lookupObject(watching.state.objects, oid)).toBeUndefined();

    const before = new Set(watching.state.battlefield);
    step(live, 0);
    const afterWatching = live.snapshotFor(0);
    const afterChoosing = live.snapshotFor(1);
    expect(afterWatching.state.battlefield).toEqual(afterChoosing.state.battlefield);
    expect(afterWatching.state.battlefield.length).toBeLessThan(before.size);
    expect(afterWatching.state.pendingPermanentPiles).toBeUndefined();
  });
});
