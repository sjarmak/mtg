import { describe, expect, it } from 'vitest';
import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  collectTriggers,
  eventsOfType,
  moveObject,
  lookupObject,
  pendingDecision,
  playerOf,
  putTriggersOnStack,
  reduce,
  resolveTop,
  scenario,
  settle,
  type GameState,
  type ReduceResult,
  type Trace,
} from '@mtg/kernel';
import { creature, MOUNTAIN } from './cards';
import { oidOf } from './helpers';

const EXPLORER = parseCard({
  kind: 'creature',
  id: 'explorer-kernel',
  name: 'Probe Explorer',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  subtypes: ['Merfolk', 'Scout'],
  power: 1,
  toughness: 1,
  abilities: [{ kind: 'triggered', condition: 'selfEnters', effects: [{ kind: 'explore' }] }],
} as unknown as CardInput);
const SPELLCARD = creature('Top Bear', 2, 2);

function explore(
  library: readonly Card[],
  departed = false,
): { result: ReduceResult; source: string; start: GameState } {
  const start = scenario({
    battlefield: [{ card: EXPLORER, controller: 0 }],
    libraries: [library, []],
  }).state;
  const source = oidOf(start, EXPLORER.name);
  const scan: Trace = {
    state: start,
    events: [{ type: 'permanentEntered', oid: source, controller: 0 }],
    eventStates: [start],
  };
  const stacked = settle(putTriggersOnStack(beginTrace(start), collectTriggers(scan, 0)));
  const ready = departed ? moveObject(stacked, source, 'graveyard') : stacked;
  return { result: resolveTop(ready), source, start };
}

describe('explore (CR 701.44)', () => {
  it('puts a revealed land into the hand and adds no counter', () => {
    const { result, source, start } = explore([MOUNTAIN, SPELLCARD]);
    const hand = playerOf(result.state, 0).hand.map((o) => lookupObject(result.state.objects, o)?.card.name);
    expect(hand).toContain('Mountain');
    expect(playerOf(result.state, 0).library).toHaveLength(playerOf(start, 0).library.length - 1);
    expect(lookupObject(result.state.objects, source)?.counters.plusOnePlusOne ?? 0).toBe(0);
    expect(pendingDecision(result.state)?.kind).toBe('priority');
  });

  it('puts a +1/+1 counter on a nonland reveal, then lets the card stay or go to the graveyard', () => {
    const { result, source } = explore([SPELLCARD, MOUNTAIN]);
    expect(lookupObject(result.state.objects, source)?.counters).toMatchObject({ plusOnePlusOne: 1 });
    const decision = pendingDecision(result.state);
    if (decision?.kind !== 'surveil')
      throw new Error(`expected a top-or-graveyard choice, got ${decision?.kind}`);
    const toGraveyard = decision.options.find((a) => a.type === 'surveil' && a.graveyard.length === 1);
    const stays = decision.options.find((a) => a.type === 'surveil' && a.top.length === 1);
    expect(toGraveyard).toBeDefined();
    expect(stays).toBeDefined();
    if (toGraveyard === undefined) return;
    const done = reduce(result.state, toGraveyard).state;
    const grave = playerOf(done, 0).graveyard.map((o) => lookupObject(done.objects, o)?.card.name);
    expect(grave).toContain('Top Bear');
  });

  it('still puts the counter when the library is empty', () => {
    const { result, source } = explore([]);
    expect(lookupObject(result.state.objects, source)?.counters).toMatchObject({ plusOnePlusOne: 1 });
  });

  it('reports an explored event for a land and for a nonland, never a surveil', () => {
    const land = explore([MOUNTAIN, SPELLCARD]).result;
    expect(eventsOfType(land.events, 'explored').map((e) => e.land)).toEqual([true]);
    const nonland = explore([SPELLCARD, MOUNTAIN]);
    expect(eventsOfType(nonland.result.events, 'explored').map((e) => e.land)).toEqual([false]);
    const decision = pendingDecision(nonland.result.state);
    if (decision?.kind !== 'surveil') throw new Error('no choice');
    const stays = decision.options.find((a) => a.type === 'surveil' && a.top.length === 1);
    if (stays === undefined) throw new Error('no stay option');
    const after = reduce(nonland.result.state, stays);
    expect(eventsOfType(after.events, 'cardsSurveilled')).toHaveLength(0);
  });

  it("asks the exploring creature's controller, even after the creature left, and gives no counter", () => {
    const { result, source } = explore([SPELLCARD, MOUNTAIN], true);
    const decision = pendingDecision(result.state);
    if (decision?.kind !== 'surveil') throw new Error('no choice');
    expect(decision.player).toBe(0);
    expect(lookupObject(result.state.objects, source)?.zone).toBe('graveyard');
    expect(lookupObject(result.state.objects, source)?.counters.plusOnePlusOne ?? 0).toBe(0);
  });

  it('still moves a revealed land to hand after the creature left', () => {
    const { result } = explore([MOUNTAIN, SPELLCARD], true);
    const hand = playerOf(result.state, 0).hand.map((o) => lookupObject(result.state.objects, o)?.card.name);
    expect(hand).toContain('Mountain');
  });
});
