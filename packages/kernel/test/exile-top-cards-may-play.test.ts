import { describe, expect, it } from 'vitest';
import type { CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { GameState, ReduceResult } from '@mtg/kernel';
import { legalActions, lookupObject, scenario } from '@mtg/kernel';
import { creature, instant, lands, MOUNTAIN } from './cards';
import { apply, handOidOf } from './helpers';

const ACT_ON_IMPULSE = parseCard({
  kind: 'sorcery',
  id: 'm15-act-on-impulse',
  name: 'Act on Impulse',
  rarity: 'uncommon',
  set: { code: 'M15', collectorNumber: 126 },
  colors: ['R'],
  manaCost: { generic: 2, R: 1 },
  effects: [{ kind: 'exileTopCardsMayPlay', count: 3, printedReminder: true }],
} as unknown as CardInput);

const IMPULSE_BEAR = creature('Impulse Bear', 2, 2, { cost: { generic: 1 } });
const IMPULSE_BOLT = instant(
  'Impulse Bolt',
  [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
  {
    R: 1,
  },
);
const BURIED = creature('Buried Giant', 5, 5, { cost: { generic: 5 } });

function resolveImpulse(mountains: number, hand: readonly (typeof MOUNTAIN)[] = []): ReduceResult {
  const start = scenario({
    battlefield: lands(MOUNTAIN, mountains).map((card) => ({ card, controller: 0 as const })),
    hands: [[ACT_ON_IMPULSE, ...hand], []],
    libraries: [[MOUNTAIN, IMPULSE_BEAR, IMPULSE_BOLT, BURIED], []],
  });
  let current = apply(start, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(start.state, 0, 'Act on Impulse'),
    targets: [null],
  });
  for (let step = 0; step < 4 && current.state.stack.length > 0; step += 1) {
    const pass = legalActions(current.state).find((action) => action.type === 'passPriority');
    if (pass === undefined) break;
    current = apply(current, pass);
  }
  return current;
}

function exiled(state: GameState, name: string) {
  const oid = state.exile.find((candidate) => lookupObject(state.objects, candidate)?.card.name === name);
  if (oid === undefined) throw new Error(`${name} is not in exile`);
  return oid;
}

function offers(state: GameState, type: 'castSpell' | 'playLand', oid: string): boolean {
  return legalActions(state).some((action) => action.type === type && 'oid' in action && action.oid === oid);
}

describe('Act on Impulse', () => {
  it('exiles exactly the top three cards, leaving the fourth in the library', () => {
    const done = resolveImpulse(4);
    expect(done.state.exile.map((oid) => lookupObject(done.state.objects, oid)?.card.name).sort()).toEqual([
      'Impulse Bear',
      'Impulse Bolt',
      'Mountain',
    ]);
    expect(
      done.state.players[0].library.map((oid) => lookupObject(done.state.objects, oid)?.card.name),
    ).toEqual(['Buried Giant']);
  });

  it('lets you cast an exiled spell, paying its mana cost like any other cast', () => {
    const done = resolveImpulse(4);
    const bear = exiled(done.state, 'Impulse Bear');
    expect(offers(done.state, 'castSpell', bear)).toBe(true);
    const cast = apply(done, { type: 'castSpell', player: 0, oid: bear, targets: [] });
    expect(lookupObject(cast.state.objects, bear)?.zone).toBe('stack');
    const tapped = cast.state.battlefield.filter(
      (oid) => lookupObject(cast.state.objects, oid)?.tapped === true,
    );
    expect(tapped).toHaveLength(4);
  });

  it('offers no cast of an exiled spell the player cannot afford', () => {
    const done = resolveImpulse(3);
    expect(offers(done.state, 'castSpell', exiled(done.state, 'Impulse Bear'))).toBe(false);
    expect(offers(done.state, 'castSpell', exiled(done.state, 'Impulse Bolt'))).toBe(false);
  });

  it('lets you play the exiled land while the land drop is unused, then uses it up', () => {
    const done = resolveImpulse(3);
    const land = exiled(done.state, 'Mountain');
    expect(offers(done.state, 'playLand', land)).toBe(true);
    const played = apply(done, { type: 'playLand', player: 0, oid: land });
    expect(played.state.battlefield).toContain(land);
    expect(played.state.turn.landsPlayed).toBe(1);
  });

  it('does not let you play the exiled land after the land drop is spent', () => {
    const done = resolveImpulse(3, [MOUNTAIN]);
    const fromHand = handOidOf(done.state, 0, 'Mountain');
    const played = apply(done, { type: 'playLand', player: 0, oid: fromHand });
    expect(offers(played.state, 'playLand', exiled(played.state, 'Mountain'))).toBe(false);
  });

  it('gives the permission to the caster only', () => {
    const done = resolveImpulse(4);
    const bear = exiled(done.state, 'Impulse Bear');
    const opponentView = {
      ...done.state,
      turn: { ...done.state.turn, active: 1 as const, priority: 1 as const },
    };
    const opponentActions = legalActions(opponentView);
    expect(opponentActions.some((action) => 'oid' in action && action.oid === bear)).toBe(false);
    expect(
      opponentActions.some((action) => 'oid' in action && action.oid === exiled(done.state, 'Mountain')),
    ).toBe(false);
  });

  it('lapses on the next turn, because the permission names this turn only', () => {
    const done = resolveImpulse(4);
    const later = { ...done.state, turn: { ...done.state.turn, number: done.state.turn.number + 2 } };
    expect(offers(later, 'castSpell', exiled(later, 'Impulse Bear'))).toBe(false);
    expect(offers(later, 'playLand', exiled(later, 'Mountain'))).toBe(false);
  });
});

const RESOLUTION_PROBE = parseCard({
  kind: 'sorcery',
  id: 'tst-resolution-probe',
  name: 'Resolution Probe',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 9 },
  colors: ['R'],
  manaCost: { R: 1 },
  effects: [{ kind: 'exileTopCardsMayPlay', count: 1, permission: 'cast', duration: 'duringResolution' }],
} as unknown as CardInput);

function probe(top: typeof MOUNTAIN): ReduceResult {
  const start = scenario({
    battlefield: lands(MOUNTAIN, 2).map((card) => ({ card, controller: 0 as const })),
    hands: [[RESOLUTION_PROBE], []],
    libraries: [[top, BURIED], []],
  });
  let current = apply(start, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(start.state, 0, 'Resolution Probe'),
    targets: [null],
  });
  for (let step = 0; step < 2; step += 1) {
    const pass = legalActions(current.state).find((action) => action.type === 'passPriority');
    if (pass === undefined) break;
    current = apply(current, pass);
  }
  return current;
}

describe('exiling the top card with permission to cast it while the ability resolves', () => {
  it('stops the resolution on an optional cast at the normal cost, ignoring sorcery timing', () => {
    const done = probe(IMPULSE_BEAR as typeof MOUNTAIN);
    const options = legalActions(done.state);
    const bear = exiled(done.state, 'Impulse Bear');
    expect(options.some((action) => action.type === 'declineFreeCast')).toBe(true);
    const cast = options.find((action) => action.type === 'castSpell' && action.oid === bear);
    expect(cast).toBeDefined();
    expect(cast).not.toMatchObject({ castingCost: 'withoutMana' });
    const after = apply(done, cast!);
    expect(lookupObject(after.state.objects, bear)?.zone).toBe('stack');
    expect(
      after.state.battlefield.filter((oid) => lookupObject(after.state.objects, oid)?.tapped === true),
    ).toHaveLength(2);
  });

  it('leaves the card in exile with no later permission when it is declined', () => {
    const done = probe(IMPULSE_BEAR as typeof MOUNTAIN);
    const decline = legalActions(done.state).find((action) => action.type === 'declineFreeCast');
    const after = apply(done, decline!);
    const bear = exiled(after.state, 'Impulse Bear');
    expect(offers(after.state, 'castSpell', bear)).toBe(false);
  });

  it('cannot cast a land, so the resolution just finishes with the land exiled', () => {
    const done = probe(MOUNTAIN);
    expect(legalActions(done.state).some((action) => action.type === 'declineFreeCast')).toBe(false);
    expect(done.state.stack).toHaveLength(0);
    expect(done.state.exile.map((oid) => lookupObject(done.state.objects, oid)?.card.name)).toContain(
      'Mountain',
    );
  });
});

const IMPULSE_RIDER = parseCard({
  kind: 'sorcery',
  id: 'tst-impulse-rider',
  name: 'Impulse Rider',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 10 },
  colors: [],
  manaCost: {},
  effects: [
    { kind: 'exileTopCardsMayPlay', count: 1, permission: 'cast', duration: 'duringResolution' },
    {
      kind: 'dealDamage',
      amount: 2,
      target: { kind: 'noTarget' },
      players: 'eachOpponent',
      onlyIfExiledCardNotCast: true,
    },
  ],
} as unknown as CardInput);

function rider(top: typeof MOUNTAIN, mountains: number): ReduceResult {
  const start = scenario({
    battlefield: lands(MOUNTAIN, mountains).map((card) => ({ card, controller: 0 as const })),
    hands: [[IMPULSE_RIDER], []],
    libraries: [[top, BURIED], []],
  });
  let current = apply(start, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(start.state, 0, 'Impulse Rider'),
    targets: [null, null],
  });
  for (let step = 0; step < 2; step += 1) {
    const pass = legalActions(current.state).find((action) => action.type === 'passPriority');
    if (pass === undefined) break;
    current = apply(current, pass);
  }
  return current;
}

describe('damage that applies only if the exiled card was not cast', () => {
  it('deals no damage when the exiled card is cast', () => {
    const done = rider(IMPULSE_BEAR as typeof MOUNTAIN, 1);
    const before = done.state.players[1].life;
    const cast = legalActions(done.state).find(
      (action) => action.type === 'castSpell' && action.oid === exiled(done.state, 'Impulse Bear'),
    );
    const after = apply(done, cast!);
    expect(after.state.players[1].life).toBe(before);
  });

  it('deals 2 damage to each opponent when the cast is declined', () => {
    const done = rider(IMPULSE_BEAR as typeof MOUNTAIN, 1);
    const before = done.state.players[1].life;
    const decline = legalActions(done.state).find((action) => action.type === 'declineFreeCast');
    const after = apply(done, decline!);
    expect(after.state.players[1].life).toBe(before - 2);
    expect(after.state.players[0].life).toBe(done.state.players[0].life);
  });

  it('deals 2 damage when the exiled card is a land and cannot be cast', () => {
    const done = rider(MOUNTAIN, 1);
    expect(done.state.players[1].life).toBe(18);
  });

  it('deals 2 damage when the exiled spell cannot be afforded', () => {
    const done = rider(IMPULSE_BEAR as typeof MOUNTAIN, 0);
    expect(done.state.players[1].life).toBe(18);
  });
});
