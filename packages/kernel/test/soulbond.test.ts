/**
 * Soulbond (CR 702.95), from the keyword's rules text rather than from any card's
 * implementation: given this board and this answer, these are the legal choices,
 * events and resulting state.
 *
 * The keyword with a lifelink grant: "Soulbond (You may pair this creature with another unpaired
 * creature when either enters. They remain paired for as long as you control both
 * of them.) As long as this creature is paired with another creature, both
 * creatures have lifelink."
 */
import { describe, expect, it } from 'vitest';
import { soulbondAbilities, type AbilityInput, type Card } from '@mtg/dsl';
import {
  beginTrace,
  checkStateBasedActions,
  botSeat,
  characteristicsOf,
  choose,
  createSession,
  eligibleAttackers,
  eligibleBlockers,
  eventsOfType,
  humanSeat,
  lookupObject,
  moveObject,
  objectFilter,
  partnerOf,
  pendingDecision,
  playerOf,
  powerOf,
  reduce,
  reduceAll,
  replaySession,
  scenario,
  simpleAgent,
  stateFingerprint,
  toughnessOf,
  withObjects,
  type Action,
  type ContinuousEffect,
  type Decision,
  type GameEvent,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { creature, MOUNTAIN, sorcery } from './cards';
import { oidOf } from './helpers';

const PAIRED_LIFELINK = {
  kind: 'static',
  scope: 'pairedCreatures',
  subtype: null,
  printedSubjectReference: 'thisCreature',
  modification: { kind: 'grantKeyword', keyword: 'lifelink' },
} as const;

const PAIRED_BONUS = {
  kind: 'static',
  scope: 'pairedCreatures',
  subtype: null,
  printedSubjectReference: 'thisCreature',
  modification: { kind: 'statBonus', power: 2, toughness: 2 },
} as const;

function bonder(name: string, paired: AbilityInput, power = 2, toughness = 2): Card {
  return creature(name, power, toughness, {
    cost: { generic: 1 },
    abilities: [...soulbondAbilities(), paired],
  });
}

const PILGRIM = bonder('Test Pilgrim', PAIRED_LIFELINK, 2, 1);
const FRIEND = creature('Test Friend', 3, 3);
const OTHER = creature('Test Other', 4, 4);

type Run = { readonly state: GameState; readonly events: readonly GameEvent[] };

function pass(run: Run): Run {
  const step = reduceAll(run.state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]);
  return { state: step.state, events: [...run.events, ...step.events] };
}

/** Casts a creature from player 0's hand and passes until it and its triggers have resolved or a decision is owed. */
function castAndResolve(start: GameState, name: string): Run {
  const oid = playerOf(start, 0).hand.find((entry) => lookupObject(start.objects, entry)?.card.name === name);
  if (oid === undefined) throw new Error(`no ${name} in hand`);
  const cast = reduce(start, { type: 'castSpell', player: 0, oid, targets: [] });
  let run: Run = cast;
  for (let guard = 0; guard < 6; guard += 1) {
    if (pendingDecision(run.state)?.kind === 'soulbondPair') return run;
    if (run.state.stack.length === 0) return run;
    run = pass(run);
  }
  return run;
}

function soulbondDecision(state: GameState): Extract<Decision, { kind: 'soulbondPair' }> {
  const decision = pendingDecision(state);
  if (decision?.kind !== 'soulbondPair')
    throw new Error(`expected a soulbond pairing, saw ${decision?.kind}`);
  return decision;
}

function answer(run: Run, partner: ObjectId | null): Run {
  const step = reduce(run.state, { type: 'chooseSoulbondPair', player: 0, partner });
  return { state: step.state, events: [...run.events, ...step.events] };
}

function board(extra: readonly Card[] = [], hand: readonly Card[] = [PILGRIM]): GameState {
  return scenario({
    battlefield: [
      { card: MOUNTAIN, controller: 0 },
      ...extra.map((card) => ({ card, controller: 0 as const })),
    ],
    hands: [[...hand], []],
  }).state;
}

function steal(state: GameState, oid: ObjectId, player: 0 | 1): GameState {
  const timestamp = state.nextId;
  const effect: ContinuousEffect = {
    id: `continuous:${String(timestamp)}`,
    kind: 'control',
    layer: '2',
    affects: objectFilter({ oids: [oid] }),
    controller: player,
    duration: 'permanent',
    timestamp,
    sourceOid: oid,
    enabledWhile: null,
  };
  return { ...state, nextId: timestamp + 1, continuous: [...state.continuous, effect] };
}

describe('soulbond when the soulbond creature enters (CR 702.95a)', () => {
  it('asks its controller, offering each other unpaired creature and then a decline', () => {
    const run = castAndResolve(board([FRIEND, OTHER]), PILGRIM.name);
    const decision = soulbondDecision(run.state);
    const friend = oidOf(run.state, FRIEND.name);
    const other = oidOf(run.state, OTHER.name);
    expect(decision.player).toBe(0);
    expect(decision.partners).toEqual([friend, other]);
    expect(decision.options).toEqual<Action[]>([
      { type: 'chooseSoulbondPair', player: 0, partner: friend },
      { type: 'chooseSoulbondPair', player: 0, partner: other },
      { type: 'chooseSoulbondPair', player: 0, partner: null },
    ]);
  });

  it('pairs both creatures, so each has lifelink and the pair is public in the event log', () => {
    const cast = castAndResolve(board([FRIEND]), PILGRIM.name);
    const friend = oidOf(cast.state, FRIEND.name);
    const paired = answer(cast, friend);
    const pilgrim = oidOf(paired.state, PILGRIM.name);
    expect(eventsOfType(paired.events, 'creaturesPaired')).toEqual([
      { type: 'creaturesPaired', player: 0, oid: pilgrim, partner: friend },
    ]);
    expect(partnerOf(paired.state, pilgrim)).toBe(friend);
    expect(partnerOf(paired.state, friend)).toBe(pilgrim);
    expect(characteristicsOf(paired.state, pilgrim).keywords).toContain('lifelink');
    expect(characteristicsOf(paired.state, friend).keywords).toContain('lifelink');
  });

  it('declining pairs nothing and the bonus never applies', () => {
    const run = answer(castAndResolve(board([FRIEND]), PILGRIM.name), null);
    const friend = oidOf(run.state, FRIEND.name);
    expect(partnerOf(run.state, friend)).toBeUndefined();
    expect(characteristicsOf(run.state, friend).keywords).not.toContain('lifelink');
    expect(eventsOfType(run.events, 'creaturesPaired')).toHaveLength(0);
  });

  it('does not trigger when there is no other creature to pair with', () => {
    const run = castAndResolve(board(), PILGRIM.name);
    expect(pendingDecision(run.state)?.kind).not.toBe('soulbondPair');
    expect(oidOf(run.state, PILGRIM.name)).toBeDefined();
  });

  it('never offers an opponent creature', () => {
    const start = scenario({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: FRIEND, controller: 0 },
        { card: OTHER, controller: 1 },
      ],
      hands: [[PILGRIM], []],
    }).state;
    const decision = soulbondDecision(castAndResolve(start, PILGRIM.name).state);
    expect(decision.partners).toEqual([oidOf(start, FRIEND.name)]);
  });

  it('offers no pairing when every other creature is already paired', () => {
    const start = board([FRIEND, OTHER]);
    const friend = oidOf(start, FRIEND.name);
    const other = oidOf(start, OTHER.name);
    const pairedStart: GameState = {
      ...start,
      objects: withObjects(start.objects, {
        [friend]: { ...lookupObject(start.objects, friend)!, pair: { with: other, controller: 0 } },
        [other]: { ...lookupObject(start.objects, other)!, pair: { with: friend, controller: 0 } },
      }),
    };
    expect(partnerOf(pairedStart, friend)).toBe(other);
    expect(pendingDecision(castAndResolve(pairedStart, PILGRIM.name).state)?.kind).not.toBe('soulbondPair');
  });

  it('refuses a constructed pairing the decision never offered', () => {
    const run = castAndResolve(board([FRIEND]), PILGRIM.name);
    const self = oidOf(run.state, PILGRIM.name);
    expect(() => reduce(run.state, { type: 'chooseSoulbondPair', player: 0, partner: self })).toThrow(
      /may pair/,
    );
  });
});

describe('soulbond when another creature enters later (CR 702.95a)', () => {
  const SUMMON = sorcery(
    'Test Summon',
    [
      {
        kind: 'createToken',
        count: 1,
        token: {
          name: 'Newcomer',
          power: 1,
          toughness: 1,
          colors: ['W'],
          subtypes: [],
          keywords: [],
          abilities: [],
        },
      },
    ],
    { generic: 1 },
  );

  function castSummon(start: GameState): Run {
    const oid = playerOf(start, 0).hand[0] ?? '';
    let run: Run = reduce(start, { type: 'castSpell', player: 0, oid, targets: [null] });
    for (let guard = 0; guard < 6 && run.state.stack.length > 0; guard += 1) {
      if (pendingDecision(run.state)?.kind === 'soulbondPair') break;
      run = pass(run);
    }
    return run;
  }

  it('offers only the creature that entered', () => {
    const start = scenario({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: PILGRIM, controller: 0 },
        { card: FRIEND, controller: 0 },
      ],
      hands: [[SUMMON], []],
    }).state;
    const run = castSummon(start);
    const decision = soulbondDecision(run.state);
    const token = decision.partners[0] ?? '';
    expect(decision.partners).toHaveLength(1);
    expect(lookupObject(run.state.objects, token)?.card.name).toBe('Newcomer');
    const paired = answer(run, token);
    expect(partnerOf(paired.state, oidOf(paired.state, PILGRIM.name))).toBe(token);
    expect(partnerOf(paired.state, oidOf(paired.state, FRIEND.name))).toBeUndefined();
  });

  it('does not trigger while the soulbond creature is already paired (both must be unpaired)', () => {
    const start = scenario({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: PILGRIM, controller: 0 },
        { card: FRIEND, controller: 0 },
      ],
      hands: [[SUMMON], []],
    }).state;
    const pilgrim = oidOf(start, PILGRIM.name);
    const friend = oidOf(start, FRIEND.name);
    const pairedStart: GameState = {
      ...start,
      objects: withObjects(start.objects, {
        [pilgrim]: { ...lookupObject(start.objects, pilgrim)!, pair: { with: friend, controller: 0 } },
        [friend]: { ...lookupObject(start.objects, friend)!, pair: { with: pilgrim, controller: 0 } },
      }),
    };
    expect(partnerOf(pairedStart, pilgrim)).toBe(friend);
    const run = castSummon(pairedStart);
    expect(pendingDecision(run.state)?.kind).not.toBe('soulbondPair');
  });
});

describe('how a pair ends (CR 702.95e)', () => {
  function pairedBoard(): { run: Run; pilgrim: ObjectId; friend: ObjectId } {
    const cast = castAndResolve(board([FRIEND]), PILGRIM.name);
    const friend = oidOf(cast.state, FRIEND.name);
    const run = answer(cast, friend);
    return { run, pilgrim: oidOf(run.state, PILGRIM.name), friend };
  }

  it('ends when the partner leaves the battlefield, and the survivor is unpaired and loses the bonus', () => {
    const { run, pilgrim, friend } = pairedBoard();
    const departed = checkStateBasedActions(moveObject(beginTrace(run.state), friend, 'graveyard')).state;
    expect(partnerOf(departed, pilgrim)).toBeUndefined();
    expect(characteristicsOf(departed, pilgrim).keywords).not.toContain('lifelink');
    expect(lookupObject(departed.objects, pilgrim)?.pair).toBeUndefined();
  });

  it('ends when another player gains control of either creature, and stays ended when control comes back', () => {
    const { run, pilgrim, friend } = pairedBoard();
    const stolen = steal(run.state, friend, 1);
    expect(partnerOf(stolen, pilgrim)).toBeUndefined();
    expect(characteristicsOf(stolen, pilgrim).keywords).not.toContain('lifelink');
    // The record is cleared the next time state-based actions run, so a creature
    // that returns to its owner is not paired again on its own.
    const settled = reduce(stolen, { type: 'passPriority', player: 0 }).state;
    const returned: GameState = {
      ...settled,
      continuous: settled.continuous.filter((effect) => effect.kind !== 'control'),
    };
    expect(partnerOf(returned, pilgrim)).toBeUndefined();
    expect(lookupObject(returned.objects, friend)?.pair).toBeUndefined();
  });

  it('ends when either creature stops being a creature', () => {
    const { run, pilgrim, friend } = pairedBoard();
    const timestamp = run.state.nextId;
    const noLongerCreature: ContinuousEffect = {
      id: `continuous:${String(timestamp)}`,
      kind: 'typeChange',
      layer: '4',
      affects: objectFilter({ oids: [friend] }),
      addTypes: [],
      removeTypes: ['creature'],
      addSubtypes: [],
      removeAllSubtypes: false,
      duration: 'permanent',
      timestamp,
      sourceOid: friend,
      enabledWhile: null,
    };
    const changed: GameState = {
      ...run.state,
      nextId: timestamp + 1,
      continuous: [...run.state.continuous, noLongerCreature],
    };
    expect(partnerOf(changed, pilgrim)).toBeUndefined();
    expect(characteristicsOf(changed, pilgrim).keywords).not.toContain('lifelink');
    const settled = checkStateBasedActions(beginTrace(changed)).state;
    expect(lookupObject(settled.objects, pilgrim)?.pair).toBeUndefined();
    expect(lookupObject(settled.objects, friend)?.pair).toBeUndefined();
  });

  it('a creature that left and returned is a new object with no partner', () => {
    const { run, pilgrim, friend } = pairedBoard();
    const away = moveObject(beginTrace(run.state), friend, 'hand');
    const bounced = moveObject(away, friend, 'battlefield').state;
    expect(partnerOf(bounced, friend)).toBeUndefined();
    expect(partnerOf(bounced, pilgrim)).toBeUndefined();
  });
});

describe('what a pair grants', () => {
  it("a +2/+2 pair bonus reads each creature's own printed size", () => {
    const bonus = bonder('Test Bonus', PAIRED_BONUS, 2, 2);
    const cast = castAndResolve(board([FRIEND], [bonus]), bonus.name);
    const friend = oidOf(cast.state, FRIEND.name);
    const run = answer(cast, friend);
    const source = oidOf(run.state, bonus.name);
    expect([powerOf(run.state, source), toughnessOf(run.state, source)]).toEqual([4, 4]);
    expect([powerOf(run.state, friend), toughnessOf(run.state, friend)]).toEqual([5, 5]);
    const unpaired = answer(castAndResolve(board([FRIEND], [bonus]), bonus.name), null);
    expect(powerOf(unpaired.state, oidOf(unpaired.state, FRIEND.name))).toBe(3);
  });
});

describe('the pairing is a recorded decision', () => {
  const DECK = (name: string) => ({
    name,
    cards: [
      ...Array.from({ length: 14 }, () => MOUNTAIN),
      ...Array.from({ length: 10 }, () => FRIEND),
      ...Array.from({ length: 6 }, () => PILGRIM),
    ],
  });
  const SETUP = { seed: 'soulbond/v0', decks: [DECK('Human'), DECK('Bot')] as const, maximumTurns: 12 };
  const seats = () => [humanSeat('Human'), botSeat(simpleAgent('greedy'))] as const;

  it('a bot offered a pairing pairs, and the whole game replays to the same fingerprint', () => {
    // Play the human seat with a trivial policy: take the first option every time.
    let session = createSession(SETUP, seats());
    const choicesSeen: Decision['kind'][] = [];
    for (let guard = 0; guard < 400 && session.pending !== null && session.result === null; guard += 1) {
      choicesSeen.push(session.pending.kind);
      session = choose(session, 0);
    }
    const pairedByEither = eventsOfType(session.events, 'creaturesPaired');
    expect(pairedByEither.length).toBeGreaterThan(0);
    const replay = replaySession(SETUP, seats(), session.choices);
    expect(stateFingerprint(replay.state)).toBe(stateFingerprint(session.state));
    expect(eventsOfType(replay.events, 'creaturesPaired')).toEqual(pairedByEither);
  });

  it('the bot seat takes the pairing it is offered', () => {
    const bots = [botSeat(simpleAgent('greedy')), botSeat(simpleAgent('greedy'))] as const;
    const session = createSession(SETUP, bots);
    const pairs = eventsOfType(session.events, 'creaturesPaired');
    expect(pairs.length).toBeGreaterThan(0);
    for (const pair of pairs) expect(pair.partner).not.toBe(pair.oid);
  });
});

describe("a creature that can't attack or block unless it's paired with a creature with soulbond", () => {
  const KNOT = creature('Test Knot', 5, 5, {
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        enabledWhile: { kind: 'selfNotPairedWithSoulbond' },
        modification: { kind: 'cantAttackOrBlock' },
      },
    ],
  });

  function pairRecords(state: GameState, a: ObjectId, b: ObjectId, player: 0 | 1): GameState {
    return {
      ...state,
      objects: withObjects(state.objects, {
        [a]: { ...lookupObject(state.objects, a)!, pair: { with: b, controller: player } },
        [b]: { ...lookupObject(state.objects, b)!, pair: { with: a, controller: player } },
      }),
    };
  }

  it('can neither attack nor block while unpaired', () => {
    const attacking = scenario({ battlefield: [{ card: KNOT, controller: 0 }] }).state;
    expect(eligibleAttackers(attacking)).not.toContain(oidOf(attacking, KNOT.name));
    const defending = scenario({ battlefield: [{ card: KNOT, controller: 1 }] }).state;
    expect(eligibleBlockers(defending)).not.toContain(oidOf(defending, KNOT.name));
  });

  it("can attack once a soulbond creature's pairing resolves with it, and not if that pairing is declined", () => {
    const start = scenario({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: KNOT, controller: 0 },
      ],
      hands: [[PILGRIM], []],
    }).state;
    const cast = castAndResolve(start, PILGRIM.name);
    const knot = oidOf(cast.state, KNOT.name);
    expect(eligibleAttackers(answer(cast, null).state)).not.toContain(knot);
    const paired = answer(cast, knot);
    expect(partnerOf(paired.state, knot)).toBe(oidOf(paired.state, PILGRIM.name));
    expect(eligibleAttackers(paired.state)).toContain(knot);
  });

  it('can block while paired with a soulbond creature', () => {
    const start = scenario({
      battlefield: [
        { card: KNOT, controller: 1 },
        { card: PILGRIM, controller: 1 },
      ],
    }).state;
    const knot = oidOf(start, KNOT.name);
    const paired = pairRecords(start, knot, oidOf(start, PILGRIM.name), 1);
    expect(eligibleBlockers(paired)).toContain(knot);
  });

  it('is restricted again when its partner no longer has soulbond', () => {
    const start = scenario({
      battlefield: [
        { card: KNOT, controller: 0 },
        { card: PILGRIM, controller: 0 },
      ],
    }).state;
    const knot = oidOf(start, KNOT.name);
    const pilgrim = oidOf(start, PILGRIM.name);
    const paired = pairRecords(start, knot, pilgrim, 0);
    expect(eligibleAttackers(paired)).toContain(knot);
    const timestamp = paired.nextId;
    const loseAbilities: ContinuousEffect = {
      id: `continuous:${String(timestamp)}`,
      kind: 'abilityChange',
      layer: '6',
      affects: objectFilter({ oids: [pilgrim] }),
      addKeywords: [],
      removeKeywords: [],
      addKeywordAbilities: [],
      removeKeywordAbilities: [],
      addAbilities: [],
      prohibitActivation: false,
      removeAll: true,
      duration: 'permanent',
      timestamp,
      sourceOid: pilgrim,
      enabledWhile: null,
    };
    const stripped: GameState = {
      ...paired,
      nextId: timestamp + 1,
      continuous: [...paired.continuous, loseAbilities],
    };
    expect(partnerOf(stripped, knot)).toBe(pilgrim);
    expect(eligibleAttackers(stripped)).not.toContain(knot);
  });
});
