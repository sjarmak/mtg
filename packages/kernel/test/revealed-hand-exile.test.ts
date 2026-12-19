import { describe, expect, it } from 'vitest';
import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  collectTriggers,
  lookupObject,
  pendingDecision,
  putTriggersOnStack,
  reduce,
  resolveTop,
  scenario,
  settle,
  type Action,
  type GameEvent,
  type GameState,
  type ObjectId,
  type ReduceResult,
  type Trace,
} from '@mtg/kernel';
import { creature, instant, MOUNTAIN, sorcery } from './cards';
import { oidOf } from './helpers';

function exileSource(filter: Record<string, unknown>, name: string): Card {
  return parseCard({
    kind: 'creature',
    id: `${name.toLowerCase().replaceAll(' ', '-')}-probe`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 900 },
    manaCost: { generic: 1, B: 1 },
    colors: ['B'],
    subtypes: ['Vampire'],
    power: 1,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'chooseFromRevealedHand',
            target: { kind: 'targetOpponent' },
            filter,
            outcome: { kind: 'exileChosen' },
          },
        ],
      },
    ],
  } as unknown as CardInput);
}

const SIN_COLLECTOR = exileSource({ cardTypes: ['instant', 'sorcery'] }, 'Sin Collector');
const APPETITE = exileSource({ minManaValue: 4 }, 'Appetite Source');
const DRAW = [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] as const;
const FILLER = creature('Library Filler', 1, 1);

function triggerFrom(state: GameState, event: GameEvent): Trace {
  const scan: Trace = { state, events: [event], eventStates: [state] };
  const triggers = collectTriggers(scan, 0);
  expect(triggers).toHaveLength(1);
  return settle(putTriggersOnStack(beginTrace(state), triggers));
}

function pause(source: Card, hand: readonly Card[], library: readonly Card[] = [FILLER]): ReduceResult {
  const opened = scenario({
    seed: 'reveal/exile',
    active: 1,
    step: 'upkeep',
    battlefield: [{ card: source, controller: 0 }],
    hands: [[], hand],
    libraries: [[FILLER], library],
  });
  const stacked = triggerFrom(opened.state, {
    type: 'permanentEntered',
    oid: oidOf(opened.state, source.name),
    controller: 0,
  });
  const targets = pendingDecision(stacked.state);
  if (targets?.kind !== 'triggerTargets') throw new Error('trigger did not ask for its opponent');
  const aim = targets.options.find(
    (action) =>
      action.type === 'chooseTriggerTargets' &&
      action.targets[0]?.kind === 'player' &&
      action.targets[0].player === 1,
  );
  if (aim === undefined) throw new Error('opponent not targetable');
  return resolveTop(reduce(stacked.state, aim));
}

function names(state: GameState, oids: readonly ObjectId[]): readonly string[] {
  return oids.map((oid) => lookupObject(state.objects, oid)?.card.name ?? '?');
}

function offered(paused: ReduceResult): readonly ObjectId[] {
  const decision = pendingDecision(paused.state) as unknown as {
    kind: string;
    options: readonly { chosen: ObjectId | null }[];
  } | null;
  if (decision?.kind !== 'revealedHandChoice') throw new Error('no revealed-hand choice');
  return decision.options.map((option) => option.chosen as ObjectId);
}

function pick(paused: ReduceResult, chosen: ObjectId): ReduceResult {
  return reduce(paused.state, { type: 'chooseFromRevealedHand', player: 0, chosen } as unknown as Action);
}

describe('exile the chosen card from a revealed hand', () => {
  const BOLT = instant('Bolt', DRAW);
  const RITUAL = sorcery('Ritual', DRAW);
  const BEAR = creature('Bear', 2, 2);

  it('offers exactly the instants and sorceries, with no way to decline', () => {
    const paused = pause(SIN_COLLECTOR, [BEAR, BOLT, MOUNTAIN, RITUAL]);
    const options = offered(paused);

    expect([...names(paused.state, options)].sort()).toEqual(['Bolt', 'Ritual']);
    expect(options).not.toContain(null);
  });

  it('exiles only the chosen card and leaves every other card where it was', () => {
    const paused = pause(SIN_COLLECTOR, [BEAR, BOLT, RITUAL]);
    const bolt = offered(paused).find((oid) => names(paused.state, [oid])[0] === 'Bolt');
    if (bolt === undefined) throw new Error('Bolt not offered');
    const done = pick(paused, bolt);

    expect(lookupObject(done.state.objects, bolt)?.zone).toBe('exile');
    expect([...names(done.state, done.state.players[1].hand)].sort()).toEqual(['Bear', 'Ritual']);
    expect(done.state.players[1].library).toEqual(paused.state.players[1].library);
    expect(done.state.players[1].graveyard).toEqual([]);
    expect(pendingDecision(done.state)?.kind).toBe('priority');
  });

  it('keeps no other copy of the same name out of the hand (no Shimian-style purge)', () => {
    const paused = pause(SIN_COLLECTOR, [BOLT, BOLT], [BOLT]);
    const [first] = offered(paused);
    if (first === undefined) throw new Error('nothing offered');
    const done = pick(paused, first);

    expect(names(done.state, done.state.players[1].hand)).toEqual(['Bolt']);
    expect(names(done.state, done.state.players[1].library)).toEqual(['Bolt']);
  });

  it('does nothing when no revealed card satisfies the filter', () => {
    const done = pause(SIN_COLLECTOR, [BEAR, MOUNTAIN]);

    expect(pendingDecision(done.state)?.kind).toBe('priority');
    expect([...names(done.state, done.state.players[1].hand)].sort()).toEqual(['Bear', 'Mountain']);
  });

  it('with "mana value 4 or greater" offers cards of 4 and 6 but not 3', () => {
    const three = creature('Three', 1, 1, { cost: { generic: 3 } });
    const four = sorcery('Four', DRAW, { generic: 3, B: 1 });
    const six = creature('Six', 3, 3, { cost: { generic: 6 } });
    const paused = pause(APPETITE, [three, four, six, MOUNTAIN]);

    expect([...names(paused.state, offered(paused))].sort()).toEqual(['Four', 'Six']);
  });
});
