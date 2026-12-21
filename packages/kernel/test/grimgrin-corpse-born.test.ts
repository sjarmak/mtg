/**
 * Grimgrin, Corpse-Born (ISD): "Grimgrin enters tapped and doesn't untap during your
 * untap step. Sacrifice another creature: Untap Grimgrin and put a +1/+1 counter on it.
 * Whenever Grimgrin attacks, destroy target creature defending player controls, then
 * put a +1/+1 counter on Grimgrin."
 *
 * CR 614.1c makes the entry clause a replacement, CR 502.3 lets a permanent skip its
 * untap, CR 602.2 pays the sacrifice on activation, and CR 508.1 / 603.3 put the attack
 * trigger on the stack after attackers are declared. Each expectation is worked out
 * from the printed text and those rules.
 */
import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { CardInput } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  eventsOfType,
  getObject,
  legalActions,
  moveObject,
  pendingDecision,
  playerOf,
  reduce,
  scenario,
  lookupObject,
} from '@mtg/kernel';
import type { Action, GameState, ObjectId, ReduceResult } from '@mtg/kernel';
import { creature } from './cards';
import { apply, oidOf } from './helpers';

const COUNTER = {
  kind: 'putCounters',
  counter: 'plusOnePlusOne',
  count: 1,
  target: { kind: 'selfCreature' },
} as const;

const GRIMGRIN = parseCard({
  kind: 'creature',
  id: 'isd-grimgrin-kernel',
  name: 'Grimgrin, Corpse-Born',
  rarity: 'mythic',
  set: { code: 'ISD', collectorNumber: 1 },
  supertypes: ['legendary'],
  manaCost: { generic: 3, U: 1, B: 1 },
  colors: ['U', 'B'],
  subtypes: ['Zombie', 'Warrior'],
  keywords: [],
  keywordAbilities: [],
  power: 5,
  toughness: 5,
  printedEntryReference: 'cardNameBeforeComma',
  entryReplacement: { kind: 'entersTappedDoesNotUntap' },
  abilities: [
    {
      kind: 'activated',
      cost: {
        mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
        tapSelf: false,
        sacrificeSelf: false,
        sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
      },
      effects: [{ kind: 'untapPermanent', target: { kind: 'selfCreature' } }, COUNTER],
      printedSourceReference: 'cardNameBeforeComma',
    },
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      printedSourceReference: 'cardNameBeforeComma',
      effects: [
        { kind: 'destroyPermanent', target: { kind: 'targetCreatureDefendingPlayerControls' } },
        COUNTER,
      ],
    },
  ],
} as unknown as CardInput);

const BEAR = creature('Grim Bear', 2, 2);
const FODDER = creature('Grim Fodder', 1, 1);
const VICTIM = creature('Grim Victim', 3, 3);
const BYSTANDER = creature('Grim Bystander', 2, 2);

function counters(state: GameState, oid: ObjectId): number {
  return counterCount(getObject(state, oid).counters, 'plusOnePlusOne');
}

function tapped(state: GameState, oid: ObjectId): boolean {
  return lookupObject(state.objects, oid)?.tapped === true;
}

function passUntilTurn(from: ReduceResult, turn: number): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 600; guard += 1) {
    if (current.state.turn.number >= turn && current.state.turn.step !== 'untap') return current;
    const decision = pendingDecision(current.state);
    if (decision === null) throw new Error('the game ended early');
    const option: Action | undefined =
      decision.kind === 'priority' ? { type: 'passPriority', player: decision.player } : decision.options[0];
    if (option === undefined) throw new Error(`no option for ${decision.kind}`);
    current = apply(current, option);
  }
  throw new Error('never reached the turn');
}

describe('Grimgrin enters tapped', () => {
  it('arrives tapped from the hand', () => {
    const start = scenario({ hands: [[GRIMGRIN], []] });
    const hand = playerOf(start.state, 0).hand[0];
    if (hand === undefined) throw new Error('Grimgrin is not in hand');
    const done = moveObject(beginTrace(start.state), hand, 'battlefield', { controller: 0 });

    expect(tapped(done.state, oidOf(done.state, GRIMGRIN.name))).toBe(true);
  });
});

describe("Grimgrin doesn't untap during your untap step", () => {
  it('stays tapped through its controller untap step while another creature untaps', () => {
    const start = scenario({
      battlefield: [
        { card: GRIMGRIN, controller: 0, tapped: true, summoningSick: false },
        { card: BEAR, controller: 0, tapped: true, summoningSick: false },
      ],
      active: 1,
      turn: 2,
      step: 'precombatMain',
    });
    const done = passUntilTurn(start, start.state.turn.number + 1);
    const grimgrin = oidOf(start.state, GRIMGRIN.name);

    expect(done.state.turn.active).toBe(0);
    expect(tapped(done.state, oidOf(start.state, BEAR.name))).toBe(false);
    expect(tapped(done.state, grimgrin)).toBe(true);
    expect(eventsOfType(done.events, 'untapSkipped').map((event) => event.oid)).toContain(grimgrin);
  });
});

describe('Grimgrin sacrifice ability', () => {
  function board(): GameState {
    return scenario({
      battlefield: [
        { card: GRIMGRIN, controller: 0, tapped: true, summoningSick: false },
        { card: FODDER, controller: 0 },
        { card: BEAR, controller: 0 },
      ],
    }).state;
  }

  function sacrificeFor(state: GameState, paid: ObjectId): Extract<Action, { type: 'activateAbility' }> {
    const found = legalActions(state).find(
      (action): action is Extract<Action, { type: 'activateAbility' }> =>
        action.type === 'activateAbility' &&
        action.oid === oidOf(state, GRIMGRIN.name) &&
        action.sacrifices[0] === paid,
    );
    if (found === undefined) throw new Error('that sacrifice was not offered');
    return found;
  }

  function resolveAll(from: ReduceResult): ReduceResult {
    let current = from;
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision === null || decision.kind !== 'priority' || current.state.stack.length === 0)
        return current;
      current = reduce(current.state, { type: 'passPriority', player: decision.player });
    }
    throw new Error('the stack did not empty');
  }

  it('offers only creatures other than Grimgrin', () => {
    const start = board();
    const offered = legalActions(start)
      .filter((action) => action.type === 'activateAbility' && action.oid === oidOf(start, GRIMGRIN.name))
      .map((action) => (action.type === 'activateAbility' ? action.sacrifices[0] : undefined));

    expect(new Set(offered)).toEqual(new Set([oidOf(start, FODDER.name), oidOf(start, BEAR.name)]));
  });

  it('untaps Grimgrin and puts a +1/+1 counter on it, losing the sacrificed creature', () => {
    const start = board();
    const grimgrin = oidOf(start, GRIMGRIN.name);
    const fodder = oidOf(start, FODDER.name);
    const done = resolveAll(reduce(start, sacrificeFor(start, fodder)));

    expect(lookupObject(done.state.objects, fodder)?.zone).toBe('graveyard');
    expect(tapped(done.state, grimgrin)).toBe(false);
    expect(counters(done.state, grimgrin)).toBe(1);
  });

  it('can be repeated, one counter per creature sacrificed', () => {
    const start = board();
    const first = resolveAll(reduce(start, sacrificeFor(start, oidOf(start, FODDER.name))));
    const second = resolveAll(reduce(first.state, sacrificeFor(first.state, oidOf(start, BEAR.name))));

    expect(counters(second.state, oidOf(start, GRIMGRIN.name))).toBe(2);
  });
});

describe('Grimgrin attack trigger', () => {
  function attackStart(): ReduceResult {
    return scenario({
      battlefield: [
        { card: GRIMGRIN, controller: 0, summoningSick: false },
        { card: VICTIM, controller: 1 },
        { card: BYSTANDER, controller: 1 },
        { card: BEAR, controller: 0 },
      ],
      active: 0,
      turn: 3,
      step: 'declareAttackers',
    });
  }

  function attack(): ReduceResult {
    const start = attackStart();
    return apply(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: oidOf(start.state, GRIMGRIN.name), defender: 1 }],
    });
  }

  it('destroys only the chosen creature the defending player controls, then adds a counter', () => {
    const attacked = attack();
    const decision = pendingDecision(attacked.state);
    if (decision?.kind !== 'triggerTargets') throw new Error('the trigger did not ask for a target');
    const victim = oidOf(attacked.state, VICTIM.name);
    const offered = decision.options.flatMap((option) =>
      option.type === 'chooseTriggerTargets' && option.targets[0]?.kind === 'permanent'
        ? [option.targets[0].oid]
        : [],
    );

    // The defending player's two creatures only: not Grimgrin, not my own Bear.
    expect(new Set(offered)).toEqual(new Set([victim, oidOf(attacked.state, BYSTANDER.name)]));

    const entry = attacked.state.stack.find((candidate) => candidate.ability !== null);
    if (entry === undefined) throw new Error('no trigger on the stack');
    let current = apply(attacked, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: entry.oid,
      // One slot per effect: the destroy is aimed, the counter is not.
      targets: [{ kind: 'permanent', oid: victim }, null],
    });
    for (let guard = 0; guard < 6 && current.state.stack.length > 0; guard += 1) {
      const next = pendingDecision(current.state);
      if (next?.kind !== 'priority') break;
      current = apply(current, { type: 'passPriority', player: next.player });
    }

    expect(lookupObject(current.state.objects, victim)?.zone).toBe('graveyard');
    expect(lookupObject(current.state.objects, oidOf(current.state, BYSTANDER.name))?.zone).toBe(
      'battlefield',
    );
    expect(counters(current.state, oidOf(current.state, GRIMGRIN.name))).toBe(1);
  });
});
