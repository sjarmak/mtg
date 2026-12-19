import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  hasKeywordAbility,
  legalActions,
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { artifact, creature, enchantment, FOREST, instant, PLAINS } from './cards';
import { handOidOf } from './helpers';

const HEROIC = parseCard({
  kind: 'instant',
  id: 'heroic-intervention-kernel',
  name: 'Heroic Intervention',
  rarity: 'uncommon',
  set: { code: 'AER', collectorNumber: 1 },
  colors: ['G'],
  manaCost: { generic: 1, G: 1 },
  effects: [
    {
      kind: 'grantKeywordUntilEndOfTurn',
      keyword: 'hexproof',
      additionalKeywords: ['indestructible'],
      target: { kind: 'noTarget' },
      scope: 'permanentsYouControl',
    },
  ],
} as unknown as CardInput);

const ZAP = (name: string): Card =>
  instant(name, [{ kind: 'destroyPermanent', target: { kind: 'targetPermanent' } }], {});
const SWEEP_ARTIFACTS = instant(
  'Sweep Artifacts',
  [
    {
      kind: 'destroyPermanent',
      target: { kind: 'noTarget' },
      scope: 'allPermanents',
      scopeFilter: { cardTypes: ['artifact'] },
    },
  ],
  {},
);
const SHRINK_ALL = instant(
  'Shrink All',
  [
    {
      kind: 'pumpUntilEndOfTurn',
      power: -8,
      toughness: -8,
      target: { kind: 'noTarget' },
      scope: 'allPermanents',
      scopeFilter: { cardTypes: ['creature'] },
    },
  ],
  {},
);
const EDICT = instant(
  'Artifact Edict',
  [
    {
      kind: 'sacrificePermanent',
      count: 1,
      filter: { cardTypes: ['artifact'] },
      players: 'eachPlayer',
      target: { kind: 'noTarget' },
    },
  ],
  {},
);
const LATE = artifact('Late Arrival', {});

const KINDS = ['Creature', 'Artifact', 'Enchantment', 'Forest'] as const;
const PERMANENTS: Readonly<Record<(typeof KINDS)[number], (owner: string) => Card>> = {
  Creature: (owner) => creature(`${owner} Creature`, 2, 2, { cost: {} }),
  Artifact: (owner) => artifact(`${owner} Artifact`, {}),
  Enchantment: (owner) => enchantment(`${owner} Enchantment`, {}),
  Forest: (owner) => (owner === 'Mine' ? FOREST : PLAINS),
};

function board(seat: PlayerId, withHeroic: boolean): GameState {
  const other: PlayerId = seat === 0 ? 1 : 0;
  const mine = KINDS.map((kind) => PERMANENTS[kind]('Mine'));
  const theirs = KINDS.map((kind) => PERMANENTS[kind]('Theirs'));
  const own = [HEROIC, ZAP('Caster Zap'), LATE];
  const foe = [ZAP('Opposing Zap'), SWEEP_ARTIFACTS, SHRINK_ALL, EDICT];
  return scenario({
    seed: `heroic/${String(seat)}`,
    active: seat,
    battlefield: [
      ...mine.map((card) => ({ card, controller: seat })),
      { card: FOREST, controller: seat },
      ...theirs.map((card) => ({ card, controller: other })),
    ],
    hands: seat === 0 ? [withHeroic ? own : own.slice(1), foe] : [foe, withHeroic ? own : own.slice(1)],
  }).state;
}

const step = (state: GameState, action: Parameters<typeof reduce>[1]): GameState =>
  reduce(state, action).state;

function holder(state: GameState): PlayerId {
  const decision = pendingDecision(state);
  if (decision?.kind !== 'priority') throw new Error(`expected priority, got ${String(decision?.kind)}`);
  return decision.player;
}

function resolveAll(from: GameState): GameState {
  let current = from;
  for (let guard = 0; guard < 12 && current.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current);
    if (decision?.kind === 'priority') {
      current = step(current, { type: 'passPriority', player: decision.player });
    } else if (decision?.kind === 'permanentSacrifice') {
      const [first] = decision.options;
      if (first === undefined) throw new Error('no sacrifice option');
      current = step(current, first);
    } else throw new Error(`unexpected ${String(decision?.kind)}`);
  }
  return current;
}

function nameOf(state: GameState, oid: ObjectId): string {
  return lookupObject(state.objects, oid)?.card.name ?? 'gone';
}

function onBoard(state: GameState, name: string): ObjectId | undefined {
  return state.battlefield.find((oid) => nameOf(state, oid) === name);
}

function actFor(state: GameState, seat: PlayerId): GameState {
  let current = state;
  for (let guard = 0; guard < 4 && holder(current) !== seat; guard += 1) {
    current = step(current, { type: 'passPriority', player: holder(current) });
  }
  return current;
}

function cast(state: GameState, seat: PlayerId, name: string, aim?: ObjectId): GameState {
  const ready = actFor(state, seat);
  const oid = handOidOf(ready, seat, name);
  const action = legalActions(ready).find(
    (candidate) =>
      candidate.type === 'castSpell' &&
      candidate.oid === oid &&
      (aim === undefined || candidate.targets.some((t) => t?.kind === 'permanent' && t.oid === aim)),
  );
  if (action === undefined) throw new Error(`${name} cannot be cast at ${String(aim)}`);
  return resolveAll(step(ready, action));
}

function offered(state: GameState, seat: PlayerId, name: string): readonly string[] {
  const ready = actFor(state, seat);
  const oid = handOidOf(ready, seat, name);
  return legalActions(ready)
    .flatMap((candidate) =>
      candidate.type === 'castSpell' && candidate.oid === oid
        ? candidate.targets.flatMap((t) => (t?.kind === 'permanent' ? [nameOf(ready, t.oid)] : []))
        : [],
    )
    .sort();
}

const protectedNames = (state: GameState, owner: 'Mine' | 'Theirs') =>
  state.battlefield
    .filter((oid) => {
      const name = nameOf(state, oid);
      return name.startsWith(owner) || name === (owner === 'Mine' ? 'Forest' : 'Plains');
    })
    .map((oid) => [
      hasKeywordAbility(state, oid, 'hexproof'),
      hasKeywordAbility(state, oid, 'indestructible'),
    ]);

const seats = [0, 1] as const;

describe('Heroic Intervention: permanents you control gain hexproof and indestructible', () => {
  it.each(seats)('grants both keywords to every permanent type of its controller only (seat %i)', (seat) => {
    const before = board(seat, true);
    expect(protectedNames(before, 'Mine').flat().some(Boolean)).toBe(false);
    const after = cast(before, seat, 'Heroic Intervention');
    const mine = protectedNames(after, 'Mine');
    expect(mine.length).toBeGreaterThanOrEqual(5);
    expect(mine.every(([hexproof, indestructible]) => hexproof && indestructible)).toBe(true);
    const theirs = protectedNames(after, 'Theirs');
    expect(theirs).toHaveLength(4);
    expect(theirs.flat().some(Boolean)).toBe(false);
  });

  it.each(seats)(
    "hides the controller's permanents from the opponent but not from the controller (seat %i)",
    (seat) => {
      const other: PlayerId = seat === 0 ? 1 : 0;
      const after = cast(board(seat, true), seat, 'Heroic Intervention');
      const foeAims = offered(after, other, 'Opposing Zap');
      expect(foeAims.some((name) => name.startsWith('Mine') || name === 'Forest')).toBe(false);
      expect(foeAims).toEqual(
        expect.arrayContaining(['Theirs Artifact', 'Theirs Creature', 'Theirs Enchantment', 'Plains']),
      );
      const ownAims = offered(after, seat, 'Caster Zap');
      expect(ownAims).toEqual(
        expect.arrayContaining(['Mine Artifact', 'Mine Creature', 'Mine Enchantment', 'Theirs Artifact']),
      );
    },
  );

  it.each(seats)("survives a destroy sweep that kills the opponent's artifact (seat %i)", (seat) => {
    const other: PlayerId = seat === 0 ? 1 : 0;
    const after = cast(cast(board(seat, true), seat, 'Heroic Intervention'), other, 'Sweep Artifacts');
    expect(onBoard(after, 'Mine Artifact')).toBeDefined();
    expect(onBoard(after, 'Theirs Artifact')).toBeUndefined();
  });

  it.each(seats)('does not survive toughness loss or a sacrifice (seat %i)', (seat) => {
    const other: PlayerId = seat === 0 ? 1 : 0;
    const protectedState = cast(board(seat, true), seat, 'Heroic Intervention');
    const shrunk = cast(protectedState, other, 'Shrink All');
    expect(onBoard(shrunk, 'Mine Creature')).toBeUndefined();
    expect(onBoard(shrunk, 'Theirs Creature')).toBeUndefined();
    const edict = cast(protectedState, other, 'Artifact Edict');
    expect(onBoard(edict, 'Mine Artifact')).toBeUndefined();
    expect(onBoard(edict, 'Theirs Artifact')).toBeUndefined();
  });

  it.each(seats)('does not reach a permanent that enters afterward (seat %i)', (seat) => {
    const other: PlayerId = seat === 0 ? 1 : 0;
    const cast1 = cast(board(seat, true), seat, 'Heroic Intervention');
    const late = onBoard(cast(cast1, seat, 'Late Arrival'), 'Late Arrival');
    const after = cast(cast1, seat, 'Late Arrival');
    const arrived = onBoard(after, 'Late Arrival');
    expect(late).toBeDefined();
    if (arrived === undefined) throw new Error('late arrival did not enter');
    expect(hasKeywordAbility(after, arrived, 'hexproof')).toBe(false);
    expect(hasKeywordAbility(after, arrived, 'indestructible')).toBe(false);
    expect(offered(after, other, 'Opposing Zap')).toContain('Late Arrival');
    const swept = cast(after, other, 'Sweep Artifacts');
    expect(onBoard(swept, 'Late Arrival')).toBeUndefined();
    expect(onBoard(swept, 'Mine Artifact')).toBeDefined();
  });

  it.each(seats)('ends with the turn (seat %i)', (seat) => {
    let current = cast(board(seat, true), seat, 'Heroic Intervention');
    const turn = current.turn.number;
    for (let guard = 0; guard < 60 && current.turn.number === turn; guard += 1) {
      const decision = pendingDecision(current);
      if (decision === null) throw new Error('ended');
      current = step(
        current,
        decision.kind === 'priority'
          ? { type: 'passPriority', player: decision.player }
          : decision.options[0]!,
      );
    }
    expect(current.turn.number).toBe(turn + 1);
    const mine = protectedNames(current, 'Mine');
    expect(mine.length).toBeGreaterThanOrEqual(5);
    expect(mine.flat().some(Boolean)).toBe(false);
  });
});
