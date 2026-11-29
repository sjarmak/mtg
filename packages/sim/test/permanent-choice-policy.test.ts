/**
 * The bot's other choices among permanents it controls, after the legend-rule
 * report (`legend-policy.test.ts`): what it pays a sacrifice cost with, which
 * creature a Clone copies or a Populate duplicates, and which permanent a
 * "return a creature you control" instruction sends back.
 *
 * Each one priced its candidates with something blind to the difference that
 * decides it. A sacrifice cost read `boardCreatureValue`, which cannot see a
 * combat restriction, so a creature an Aura had locked down tied its free twin.
 * A copy read current power and toughness, which include an Aura's pump that the
 * copy never gets (CR 707.2). And the return-to-hand choice took option 0.
 *
 * Every board puts the candidate the old policy would wrongly take first in
 * enumeration order where a tie would decide it, so a tie fails the test.
 */
import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { basicLand, parseCard } from '@mtg/dsl';
import type { Action, AgentView, Decision, GameState, ObjectId, PlayerId, ReduceResult } from '@mtg/kernel';
import {
  legalActions,
  lookupObject,
  observeState,
  pendingDecision,
  reduce,
  scenario,
  validateAction,
} from '@mtg/kernel';
import { chooseActivation, decideGreedy, DEFAULT_GREEDY_CONFIG } from '@mtg/sim';
import { bestTargetingPerCard } from '../src/policies/cast';

const PLAINS = basicLand('Plains', 'PCP', 1);
const MOUNTAIN = basicLand('Mountain', 'PCP', 2);
const ISLAND = basicLand('Island', 'PCP', 3);

let collector = 10;

function body(name: string, power: number, toughness: number): Card {
  collector += 1;
  return parseCard({
    kind: 'creature',
    id: `pcp-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'PCP', collectorNumber: collector },
    manaCost: { generic: 2 },
    colors: [],
    keywords: ['menace'],
    power,
    toughness,
  });
}

function aura(name: string, modifications: readonly object[]): Card {
  collector += 1;
  return parseCard({
    kind: 'enchantment',
    id: `pcp-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'PCP', collectorNumber: collector },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    subtypes: ['Aura'],
    aura: { enchant: 'creature', modifications },
  } as unknown as CardInput);
}

const WARDEN = body('Cinder Warden', 3, 3);
const SPROUT = body('Hollow Sprout', 1, 1);
const HULK = body('Quarry Hulk', 4, 4);

/** `Enchanted creature can't attack or block.` */
const STILLNESS = aura('Stillness Ward', [{ kind: 'cantAttack' }, { kind: 'cantBlock' }]);
/** `Enchanted creature gets +4/+4.` */
const GIRDING = aura('Girding Hymn', [{ kind: 'statBonus', power: 4, toughness: 4 }]);

/** `As an additional cost, sacrifice a creature. Deal damage equal to its power to any target.` */
const HURL: Card = parseCard({
  kind: 'instant',
  id: 'pcp-hurl-ember',
  name: 'Hurl Ember',
  rarity: 'common',
  set: { code: 'PCP', collectorNumber: 40 },
  colors: ['R'],
  manaCost: { generic: 1, R: 1 },
  additionalCost: { sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } } },
  effects: [{ kind: 'dealDamage', amount: { kind: 'paidSacrificePower' }, target: { kind: 'anyTarget' } }],
} as unknown as CardInput);

/** A harmful upkeep trigger and a free donation that costs a creature, the shape of an outlet the bot takes. */
const CURSED_LANTERN: Card = parseCard({
  kind: 'artifact',
  id: 'pcp-cursed-lantern',
  name: 'Cursed Lantern',
  rarity: 'common',
  set: { code: 'PCP', collectorNumber: 41 },
  manaCost: { generic: 1 },
  colors: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'beginningOfYourUpkeep',
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'noTarget' } }],
    },
    {
      kind: 'activated',
      cost: { mana: {}, sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } } },
      effects: [{ kind: 'targetPlayerGainsControlOfSelfPermanent', target: { kind: 'targetOpponent' } }],
    },
  ],
} as unknown as CardInput);

const CLONE: Card = parseCard({
  kind: 'creature',
  id: 'pcp-mirror-shape',
  name: 'Mirror Shape',
  rarity: 'rare',
  set: { code: 'PCP', collectorNumber: 42 },
  manaCost: { generic: 3, U: 1 },
  colors: ['U'],
  subtypes: ['Shapeshifter'],
  power: 0,
  toughness: 0,
  entryReplacement: { kind: 'entersAsCopyOfCreature' },
} as unknown as CardInput);

const CONFIG = { ...DEFAULT_GREEDY_CONFIG, cast: { ...DEFAULT_GREEDY_CONFIG.cast, holdInstants: false } };

function apply(current: ReduceResult, action: Action): ReduceResult {
  expect(validateAction(current.state, action)).toBeNull();
  return reduce(current.state, action);
}

function oidsNamed(state: GameState, name: string): readonly ObjectId[] {
  return state.battlefield.filter((oid) => lookupObject(state.objects, oid)?.card.name === name);
}

function handOid(state: GameState, player: PlayerId, name: string): ObjectId {
  const oid = state.players[player].hand.find((o) => lookupObject(state.objects, o)?.card.name === name);
  if (oid === undefined) throw new Error(`no ${name} in hand`);
  return oid;
}

/** Casts a held card as player 0 (at `target`, when given) and lets it resolve. */
function cast(current: ReduceResult, name: string, target?: ObjectId): ReduceResult {
  const oid = handOid(current.state, 0, name);
  const option = pendingDecision(current.state, 4096)?.options.find(
    (action) =>
      action.type === 'castSpell' &&
      action.oid === oid &&
      (target === undefined || (action.targets[0]?.kind === 'permanent' && action.targets[0].oid === target)),
  );
  if (option === undefined) throw new Error(`no cast of ${name}`);
  return apply(apply(apply(current, option), { type: 'passPriority', player: 0 }), {
    type: 'passPriority',
    player: 1,
  });
}

/**
 * Two identical creatures of player 0's, the second (later in entry order) under
 * `enchantment`, plus whatever else the test needs.
 */
function twins(
  enchantment: Card,
  extra: readonly { readonly card: Card; readonly controller: PlayerId; readonly token?: boolean }[],
  hand: readonly Card[],
): { readonly start: ReduceResult; readonly free: ObjectId; readonly enchanted: ObjectId } {
  const start = scenario({
    seed: `sim/permanent-choice/${enchantment.name}/${hand.map((card) => card.name).join('+')}`,
    battlefield: [
      { card: WARDEN, controller: 0 },
      { card: WARDEN, controller: 0 },
      { card: PLAINS, controller: 0 },
      { card: PLAINS, controller: 0 },
      ...extra,
    ],
    hands: [[enchantment, ...hand], []],
  });
  const [free, enchanted] = oidsNamed(start.state, WARDEN.name);
  if (free === undefined || enchanted === undefined)
    throw new Error('both twins should be on the battlefield');
  const done = cast(start, enchantment.name, enchanted);
  const auraOid = oidsNamed(done.state, enchantment.name)[0];
  expect(auraOid === undefined ? undefined : lookupObject(done.state.objects, auraOid)?.attachedTo).toBe(
    enchanted,
  );
  return { start: done, free, enchanted };
}

function priorityView(state: GameState): AgentView {
  const options = legalActions(state).filter((action) => action.type !== 'concede');
  return {
    state: observeState(state, 0, 'test/permanent-choice-policy'),
    player: 0,
    decision: { kind: 'priority', player: 0, options, complete: true },
  };
}

function viewOf(state: GameState, decision: Decision): AgentView {
  return { state: observeState(state, 0, 'test/permanent-choice-policy'), player: 0, decision };
}

describe('a sacrifice paid as a cost', () => {
  it('spends the creature a lockdown Aura has disabled when a spell asks for one', () => {
    const { start, free, enchanted } = twins(
      STILLNESS,
      [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: HULK, controller: 1 },
      ],
      [HURL],
    );
    const candidate = bestTargetingPerCard(priorityView(start.state), CONFIG).find(
      (entry) => entry.card.name === HURL.name,
    );
    if (candidate?.action.type !== 'castSpell') throw new Error('the policy offered no cast of the spell');
    expect(candidate.action.sacrifices).toEqual([enchanted]);
    expect(candidate.action.sacrifices).not.toContain(free);
  });

  it('spends the creature a lockdown Aura has disabled when an activation asks for one', () => {
    const { start, enchanted } = twins(STILLNESS, [{ card: CURSED_LANTERN, controller: 0 }], []);
    const decision = pendingDecision(start.state, 512);
    if (decision === null) throw new Error('no decision pending');
    const action = chooseActivation(viewOf(start.state, decision), CONFIG);
    if (action?.type !== 'activateAbility') throw new Error('the bot did not use the outlet');
    expect(validateAction(start.state, action)).toBeNull();
    expect(action.sacrifices).toEqual([enchanted]);
  });
});

describe('a copy choice', () => {
  it('copies the bigger printed creature, not the one an Aura is pumping', () => {
    // Quarry Hulk is a printed 4/4. The enchanted Cinder Warden reads 7/7, but
    // a copy of it is a 3/3: the Aura's bonus is not a copiable value.
    const { start, enchanted } = twins(
      GIRDING,
      [
        { card: HULK, controller: 1 },
        ...Array.from({ length: 4 }, () => ({ card: ISLAND, controller: 0 as PlayerId })),
      ],
      [CLONE],
    );
    const asked = cast(start, CLONE.name);
    const decision = pendingDecision(asked.state);
    if (decision?.kind !== 'entryCopy') throw new Error(`expected a copy choice, got ${decision?.kind}`);
    expect(decision.creatures).toContain(enchanted);
    const action = decideGreedy(viewOf(asked.state, decision), CONFIG);
    expect(validateAction(asked.state, action)).toBeNull();
    if (action.type !== 'chooseEntryCopy') throw new Error('the bot answered something else');
    expect(action.copyOf).toBe(oidsNamed(asked.state, HULK.name)[0]);
  });

  it('populates the bigger printed token, not the one an Aura is pumping', () => {
    const { start, free, enchanted } = twinsOfTokens();
    const decision: Extract<Decision, { kind: 'populate' }> = {
      kind: 'populate',
      player: 0,
      tokens: [enchanted, free],
      options: [
        { type: 'choosePopulateToken', player: 0, token: enchanted },
        { type: 'choosePopulateToken', player: 0, token: free },
      ],
      complete: true,
    };
    expect(decideGreedy(viewOf(start.state, decision), CONFIG)).toEqual(decision.options[1]);
  });
});

/** A 1/1 token under a +4/+4 Aura (5/5 now) and a 3/3 token beside it. */
function twinsOfTokens(): {
  readonly start: ReduceResult;
  readonly free: ObjectId;
  readonly enchanted: ObjectId;
} {
  const start = scenario({
    seed: 'sim/permanent-choice/populate',
    battlefield: [
      { card: WARDEN, controller: 0, token: true },
      { card: SPROUT, controller: 0, token: true },
      { card: PLAINS, controller: 0 },
      { card: PLAINS, controller: 0 },
    ],
    hands: [[GIRDING], []],
  });
  const free = oidsNamed(start.state, WARDEN.name)[0];
  const sprout = oidsNamed(start.state, SPROUT.name)[0];
  if (free === undefined || sprout === undefined) throw new Error('both tokens should be on the battlefield');
  return { start: cast(start, GIRDING.name, sprout), free, enchanted: sprout };
}

describe('a mandatory return of a permanent you control to hand', () => {
  function bounce(state: GameState, candidates: readonly ObjectId[]): Action {
    const decision: Extract<Decision, { kind: 'battlefieldChoice' }> = {
      kind: 'battlefieldChoice',
      player: 0,
      permanents: candidates,
      options: candidates.map((chosen): Action => ({ type: 'chooseFromBattlefield', player: 0, chosen })),
      complete: true,
    };
    return decideGreedy(viewOf(state, decision), CONFIG);
  }

  it('returns the creature a lockdown Aura has disabled, which frees it', () => {
    const { start, free, enchanted } = twins(STILLNESS, [], []);
    for (const order of [
      [free, enchanted],
      [enchanted, free],
    ]) {
      expect(bounce(start.state, order)).toEqual({
        type: 'chooseFromBattlefield',
        player: 0,
        chosen: enchanted,
      });
    }
  });

  it('returns a card rather than a token, which would cease to exist', () => {
    const start = scenario({
      seed: 'sim/permanent-choice/token-bounce',
      battlefield: [
        { card: WARDEN, controller: 0, token: true },
        { card: WARDEN, controller: 0 },
      ],
    });
    const [token, card] = oidsNamed(start.state, WARDEN.name);
    if (token === undefined || card === undefined) throw new Error('both should be on the battlefield');
    expect(bounce(start.state, [token, card])).toEqual({
      type: 'chooseFromBattlefield',
      player: 0,
      chosen: card,
    });
  });
});
