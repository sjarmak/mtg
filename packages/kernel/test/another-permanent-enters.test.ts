/**
 * Controlled-permanent entry conditions: the broad creature form plus the
 * two source-excluding "another" forms.
 *
 * All extend `case 'permanentEntered'`, the same event `selfEnters` already
 * reads. The probes distinguish the broad form, which sees a creature source's
 * own arrival, from the two `another` forms, which exclude it; they also pin
 * the creature filter and the entering permanent's controller.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import {
  eventsOfType,
  playerOf,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type ObjectId,
  type ReduceResult,
  lookupObject,
} from '@mtg/kernel';
import { artifact, creature, MOUNTAIN, sorcery } from './cards';
import { oidOf } from './helpers';

/** A noncreature permanent, so its trigger can only be the unfiltered member. */
function permanentWarden(name: string): Card {
  return artifact(name, { generic: 1 }, [
    {
      kind: 'triggered',
      condition: 'anotherControlledPermanentEnters',
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    },
  ]);
}

function creatureWarden(name: string): Card {
  return creature(name, 2, 2, {
    abilities: [
      {
        kind: 'triggered',
        condition: 'anotherControlledCreatureEnters',
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

/**
 * A token that carries the unfiltered condition on itself, so its own arrival
 * is the self-exclusion check: if the scan ever included the entering
 * permanent, this is the ability that would fire off nothing else.
 */
const MAKE_SELF_WATCHING_TOKEN = callSentinels(1);

function callSentinels(count: number): Card {
  return sorcery(
    'Call the Sentinel',
    [
      {
        kind: 'createToken',
        count,
        token: {
          name: 'Sentinel',
          power: 2,
          toughness: 2,
          colors: ['R'],
          subtypes: ['Soldier'],
          keywords: [],
          abilities: [
            {
              kind: 'triggered',
              condition: 'controlledCreatureEnters',
              effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
            },
            {
              kind: 'triggered',
              condition: 'anotherControlledPermanentEnters',
              effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
            },
          ],
        },
      },
    ],
    { generic: 1, R: 1 },
  );
}

function conditionsFiredBy(result: ReduceResult, source: ObjectId): readonly string[] {
  return eventsOfType(result.events, 'abilityTriggered')
    .filter((event) => event.source === source)
    .map((event) => event.condition);
}

/** Casts the lone sorcery in the caster's hand and resolves it fully. */
function castAndResolve(state: GameState, player: 0 | 1): ReduceResult {
  const oid = playerOf(state, player).hand[0] ?? '';
  const cast = reduce(state, { type: 'castSpell', player, oid, targets: [null] });
  const resolved = reduceAll(cast.state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]);
  return { state: resolved.state, events: [...cast.events, ...resolved.events] };
}

function tokenOid(state: GameState): ObjectId {
  const found = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.token === true);
  if (found === undefined) throw new Error('no token on the battlefield');
  return found;
}

describe('whenever another permanent you control enters the battlefield', () => {
  it('fires the permanent watcher and the creature watcher off a creature token, never the token itself', () => {
    const start = scenario({
      battlefield: [
        { card: permanentWarden('Permanent Warden'), controller: 0 },
        { card: creatureWarden('Creature Warden'), controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[MAKE_SELF_WATCHING_TOKEN], []],
    }).state;

    const result = castAndResolve(start, 0);
    const permanentOid = oidOf(result.state, 'Permanent Warden');
    const creatureOid = oidOf(result.state, 'Creature Warden');
    const sentinel = tokenOid(result.state);

    expect(conditionsFiredBy(result, permanentOid)).toEqual(['anotherControlledPermanentEnters']);
    expect(conditionsFiredBy(result, creatureOid)).toEqual(['anotherControlledCreatureEnters']);
    // The broad condition sees the token's own arrival; the source-excluding
    // sibling on the same token does not.
    expect(conditionsFiredBy(result, sentinel)).toEqual(['controlledCreatureEnters']);
  });

  it('lets every token of one batch see all of its batchmates arrive (CR 603.6a)', () => {
    const start = scenario({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[callSentinels(3)], []],
    }).state;

    const result = castAndResolve(start, 0);
    const sentinels = result.state.battlefield.filter(
      (oid) => lookupObject(result.state.objects, oid)?.token === true,
    );
    expect(sentinels).toHaveLength(3);
    // One at a time, the first Sentinel would see three arrivals and the last
    // only its own; entering together, each sees all three.
    for (const sentinel of sentinels) {
      const fired = conditionsFiredBy(result, sentinel);
      expect(fired.filter((condition) => condition === 'controlledCreatureEnters')).toHaveLength(3);
      expect(fired.filter((condition) => condition === 'anotherControlledPermanentEnters')).toHaveLength(2);
    }
  });

  it('fires the permanent watcher but not the creature watcher when a land enters', () => {
    const start = scenario({
      battlefield: [
        { card: permanentWarden('Permanent Warden'), controller: 0 },
        { card: creatureWarden('Creature Warden'), controller: 0 },
      ],
      hands: [[MOUNTAIN], []],
    }).state;
    const oid = playerOf(start, 0).hand[0] ?? '';
    const result = reduce(start, { type: 'playLand', player: 0, oid });

    const permanentOid = oidOf(result.state, 'Permanent Warden');
    const creatureOid = oidOf(result.state, 'Creature Warden');
    expect(conditionsFiredBy(result, permanentOid)).toEqual(['anotherControlledPermanentEnters']);
    expect(conditionsFiredBy(result, creatureOid)).toEqual([]);
  });

  it("does not fire for a permanent watcher when the entering permanent is the opponent's", () => {
    const start = scenario({
      battlefield: [{ card: permanentWarden('Permanent Warden'), controller: 0 }],
      hands: [[], [MOUNTAIN]],
      active: 1,
    }).state;
    const oid = playerOf(start, 1).hand[0] ?? '';
    const result = reduce(start, { type: 'playLand', player: 1, oid });

    const permanentOid = oidOf(result.state, 'Permanent Warden');
    expect(conditionsFiredBy(result, permanentOid)).toEqual([]);
  });
});
