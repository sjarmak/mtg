import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { mana, parseCard } from '@mtg/dsl';
import type { GameState, PlayerAgent } from '@mtg/kernel';
import {
  agentView,
  lookupObject,
  pendingDecision,
  playerOf,
  reduce,
  scenario,
  settleAgentAction,
  validateAction,
} from '@mtg/kernel';
import { greedyBot, strongBot } from '@mtg/sim';
import { creature, MOUNTAIN, PLAINS } from './cards';

function phyrexianPumper(): Card {
  return parseCard({
    id: 'nph-139-sim-probe',
    name: 'Immolating Souleater',
    set: { code: 'NPH', collectorNumber: 139 },
    rarity: 'common',
    colors: [],
    supertypes: [],
    subtypes: ['Phyrexian', 'Dog'],
    keywords: [],
    effects: [],
    kind: 'creature',
    artifact: true,
    manaCost: mana({ generic: 2 }),
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ phyrexian: { R: 1 } }), tapSelf: false, sacrificeSelf: false },
        printedSourceReference: 'thisCreature',
        printedPhyrexianReminder: true,
        effects: [{ kind: 'pumpUntilEndOfTurn', target: { kind: 'selfCreature' }, power: 1, toughness: 0 }],
      },
    ],
  });
}

function oidNamed(state: GameState, name: string): string {
  const found = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.name === name);
  if (found === undefined) throw new Error(`missing ${name} on battlefield`);
  return found;
}

function advanceCombat(
  startState: GameState,
  agents: readonly [PlayerAgent, PlayerAgent],
  maxDecisions = 32,
): { readonly state: GameState; readonly activations: number } {
  let state = startState;
  let activations = 0;
  for (let step = 0; step < maxDecisions && state.result === null; step += 1) {
    if (state.turn.step === 'postcombatMain' || state.turn.step === 'endCombat') break;
    const decision = pendingDecision(state);
    if (decision === null) break;
    const at = state;
    const action = agents[decision.player].decide(
      agentView(at, decision.player, decision, `sim-pump:${String(step)}`, (candidate) =>
        settleAgentAction(at, candidate),
      ),
    );
    expect(validateAction(state, action)).toBeNull();
    if (action.type === 'activateAbility' && action.player === 0) activations += 1;
    state = reduce(state, action).state;
  }
  return { state, activations };
}

function blockedCombatState(
  life: readonly [number, number],
  extraBattlefield: readonly { readonly card: Card; readonly controller: 0 | 1 }[] = [],
  indestructibleBlocker = false,
): { readonly state: GameState; readonly attackerOid: string; readonly blockerOid: string } {
  const blocker = parseCard({
    kind: 'creature',
    id: `tst-blocker-${indestructibleBlocker ? 'ind' : 'plain'}`,
    name: 'Test Blocker',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 901 },
    manaCost: mana({ generic: 3 }),
    colors: [],
    power: 4,
    toughness: 3,
    ...(indestructibleBlocker ? { keywordAbilities: [{ kind: 'indestructible' }] } : {}),
  });
  const base = scenario({
    seed: 'sim/phyrexian-pump/blocked',
    active: 0,
    step: 'declareAttackers',
    life,
    battlefield: [
      { card: phyrexianPumper(), controller: 0, summoningSick: false },
      { card: blocker, controller: 1, summoningSick: false },
      ...extraBattlefield,
    ],
    libraries: [
      [PLAINS, PLAINS, PLAINS],
      [PLAINS, PLAINS, PLAINS],
    ],
  }).state;
  const attackerOid = oidNamed(base, 'Immolating Souleater');
  const blockerOid = oidNamed(base, 'Test Blocker');
  let state = reduce(base, {
    type: 'declareAttackers',
    player: 0,
    attackers: [{ oid: attackerOid, defender: 1 }],
  }).state;
  while (state.turn.step === 'declareAttackers') {
    const decision = pendingDecision(state);
    if (decision === null || decision.kind !== 'priority') break;
    state = reduce(state, { type: 'passPriority', player: decision.player }).state;
  }
  state = reduce(state, {
    type: 'declareBlockers',
    player: 1,
    blocks: [{ blocker: blockerOid, attacker: attackerOid }],
  }).state;
  return { state, attackerOid, blockerOid };
}

function unblockedCombatState(
  life: readonly [number, number],
  extraBattlefield: readonly { readonly card: Card; readonly controller: 0 | 1 }[] = [],
): { readonly state: GameState; readonly attackerOid: string } {
  const base = scenario({
    seed: 'sim/phyrexian-pump/unblocked',
    active: 0,
    step: 'declareAttackers',
    life,
    battlefield: [{ card: phyrexianPumper(), controller: 0, summoningSick: false }, ...extraBattlefield],
    libraries: [
      [PLAINS, PLAINS, PLAINS],
      [PLAINS, PLAINS, PLAINS],
    ],
  }).state;
  const attackerOid = oidNamed(base, 'Immolating Souleater');
  let state = reduce(base, {
    type: 'declareAttackers',
    player: 0,
    attackers: [{ oid: attackerOid, defender: 1 }],
  }).state;
  while (state.turn.step === 'declareAttackers') {
    const decision = pendingDecision(state);
    if (decision === null || decision.kind !== 'priority') break;
    state = reduce(state, { type: 'passPriority', player: decision.player }).state;
  }
  return { state, attackerOid };
}

const STRONG_KNOWLEDGE = {
  ownDeck: [phyrexianPumper(), MOUNTAIN, PLAINS, PLAINS, PLAINS],
  opponentPool: [creature('Test Blocker', 4, 3), PLAINS, PLAINS, PLAINS],
};

describe('sim bots repeatable Phyrexian combat pump', { timeout: 30_000 }, () => {
  it('greedyBot pays 4 life (2 activations) when 1/1 {R/P}: +1/+0 is blocked by a 4/3 at 20 life', () => {
    const { state, blockerOid } = blockedCombatState([20, 20]);
    const result = advanceCombat(state, [greedyBot('g0'), greedyBot('g1')]);

    expect(result.activations).toBe(2);
    expect(playerOf(result.state, 0).life).toBe(16);
    expect(lookupObject(result.state.objects, blockerOid)?.zone).toBe('graveyard');
  });

  it('strongBot pays 4 life (2 activations) when 1/1 {R/P}: +1/+0 is blocked by a 4/3 at 20 life', () => {
    const { state, blockerOid } = blockedCombatState([20, 20]);
    const result = advanceCombat(state, [strongBot('s0', STRONG_KNOWLEDGE), greedyBot('g1')]);

    expect(result.activations).toBe(2);
    expect(playerOf(result.state, 0).life).toBe(16);
    expect(lookupObject(result.state.objects, blockerOid)?.zone).toBe('graveyard');
  });

  it('spends {R} mana before 2 life when red mana is available, even at 4 life', () => {
    const { state, blockerOid } = blockedCombatState([4, 20], [{ card: MOUNTAIN, controller: 0 }]);
    const result = advanceCombat(state, [greedyBot('g0'), greedyBot('g1')]);

    expect(result.activations).toBe(2);
    expect(playerOf(result.state, 0).life).toBe(2);
    expect(lookupObject(result.state.objects, oidNamed(result.state, 'Mountain'))?.tapped).toBe(true);
    expect(lookupObject(result.state.objects, blockerOid)?.zone).toBe('graveyard');
  });

  it('does not suicide at 4 life when 1/1 {R/P}: +1/+0 is blocked by a 4/3 without red mana', () => {
    for (const bot of [greedyBot('g0'), strongBot('s0', STRONG_KNOWLEDGE)]) {
      const { state, blockerOid } = blockedCombatState([4, 20]);
      const result = advanceCombat(state, [bot, greedyBot('g1')]);

      expect(result.activations).toBe(0);
      expect(result.state.result).toBeNull();
      expect(playerOf(result.state, 0).life).toBe(4);
      expect(lookupObject(result.state.objects, blockerOid)?.zone).toBe('battlefield');
    }
  });

  it('does not pump uselessly against an indestructible 4/3 blocker', () => {
    const { state, blockerOid } = blockedCombatState([20, 20], [], true);
    const result = advanceCombat(state, [greedyBot('g0'), greedyBot('g1')]);

    expect(result.activations).toBe(0);
    expect(playerOf(result.state, 0).life).toBe(20);
    expect(lookupObject(result.state.objects, blockerOid)?.zone).toBe('battlefield');
  });

  it('handles unblocked 1/1 {R/P}: +1/+0 cleanly: no reckless life burn, mana chip, and lethal pump', () => {
    const nonLethal = unblockedCombatState([20, 20]);
    const nonLethalRun = advanceCombat(nonLethal.state, [greedyBot('g0'), greedyBot('g1')]);
    expect(nonLethalRun.activations).toBe(0);
    expect(playerOf(nonLethalRun.state, 0).life).toBe(20);
    expect(playerOf(nonLethalRun.state, 1).life).toBe(19);

    const withMana = unblockedCombatState(
      [20, 20],
      [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    );
    const withManaRun = advanceCombat(withMana.state, [greedyBot('g0'), greedyBot('g1')]);
    expect(withManaRun.activations).toBe(2);
    expect(playerOf(withManaRun.state, 0).life).toBe(20);
    expect(playerOf(withManaRun.state, 1).life).toBe(17);

    const lethal = unblockedCombatState([20, 5]);
    const lethalRun = advanceCombat(lethal.state, [greedyBot('g0'), greedyBot('g1')]);
    expect(lethalRun.activations).toBe(4);
    expect(playerOf(lethalRun.state, 0).life).toBe(12);
    expect(lethalRun.state.result?.winner).toBe(0);

    const lowLifeLethal = unblockedCombatState([8, 5]);
    const lowLifeRun = advanceCombat(lowLifeLethal.state, [greedyBot('g0'), greedyBot('g1')]);
    expect(lowLifeRun.activations).toBe(0);
    expect(lowLifeRun.state.result).toBeNull();
    expect(playerOf(lowLifeRun.state, 0).life).toBe(8);
    expect(playerOf(lowLifeRun.state, 1).life).toBe(4);
  });

  it('pumps twice when blocking an attacking 4/3 at 20 life to kill it', () => {
    const attacker = creature('Test Blocker', 4, 3);
    const base = scenario({
      seed: 'sim/phyrexian-pump/defend',
      active: 1,
      step: 'declareAttackers',
      life: [20, 20],
      battlefield: [
        { card: phyrexianPumper(), controller: 0, summoningSick: false },
        { card: attacker, controller: 1, summoningSick: false },
      ],
      libraries: [
        [PLAINS, PLAINS, PLAINS],
        [PLAINS, PLAINS, PLAINS],
      ],
    }).state;
    const souleaterOid = oidNamed(base, 'Immolating Souleater');
    const attackerOid = oidNamed(base, 'Test Blocker');
    let state = reduce(base, {
      type: 'declareAttackers',
      player: 1,
      attackers: [{ oid: attackerOid, defender: 0 }],
    }).state;
    while (state.turn.step === 'declareAttackers') {
      const decision = pendingDecision(state);
      if (decision === null || decision.kind !== 'priority') break;
      state = reduce(state, { type: 'passPriority', player: decision.player }).state;
    }
    state = reduce(state, {
      type: 'declareBlockers',
      player: 0,
      blocks: [{ blocker: souleaterOid, attacker: attackerOid }],
    }).state;
    const result = advanceCombat(state, [greedyBot('g0'), greedyBot('g1')]);

    expect(result.activations).toBe(2);
    expect(playerOf(result.state, 0).life).toBe(16);
    expect(lookupObject(result.state.objects, attackerOid)?.zone).toBe('graveyard');
  });

  it('does not pump {R/P}: +1/+0 in precombatMain before combat', () => {
    const start = scenario({
      seed: 'sim/phyrexian-pump/precombat',
      active: 0,
      step: 'precombatMain',
      life: [20, 20],
      battlefield: [{ card: phyrexianPumper(), controller: 0, summoningSick: false }],
      libraries: [[PLAINS], [PLAINS]],
    }).state;
    const decision = pendingDecision(start);
    if (decision === null || decision.kind !== 'priority') throw new Error('expected priority decision');
    const action = greedyBot('g0').decide(
      agentView(start, 0, decision, 'precombat', (candidate) => settleAgentAction(start, candidate)),
    );
    expect(action.type).toBe('passPriority');
  });
});
