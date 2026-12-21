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
  simpleAgent,
  validateAction,
} from '@mtg/kernel';
import { creature, MOUNTAIN, PLAINS } from './cards';
import { oidOf } from './helpers';

function phyrexianPumper(): Card {
  return parseCard({
    id: 'nph-139-probe',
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
      agentView(at, decision.player, decision, `pump-probe:${String(step)}`, (candidate) =>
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
  blockerKeywords: readonly 'indestructible'[] = [],
): { readonly state: GameState; readonly attackerOid: string; readonly blockerOid: string } {
  const blocker = creature('Test Blocker', 4, 3, {
    ...(blockerKeywords.includes('indestructible') ? { keywordAbilities: [{ kind: 'indestructible' }] } : {}),
  });
  const base = scenario({
    seed: 'kernel/phyrexian-pump/blocked',
    active: 0,
    step: 'declareAttackers',
    life,
    battlefield: [
      { card: phyrexianPumper(), controller: 0, summoningSick: false },
      { card: blocker, controller: 1, summoningSick: false },
      ...extraBattlefield,
    ],
    libraries: [
      [PLAINS, PLAINS],
      [PLAINS, PLAINS],
    ],
  }).state;
  const attackerOid = oidOf(base, 'Immolating Souleater');
  const blockerOid = oidOf(base, 'Test Blocker');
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
    seed: 'kernel/phyrexian-pump/unblocked',
    active: 0,
    step: 'declareAttackers',
    life,
    battlefield: [{ card: phyrexianPumper(), controller: 0, summoningSick: false }, ...extraBattlefield],
    libraries: [
      [PLAINS, PLAINS],
      [PLAINS, PLAINS],
    ],
  }).state;
  const attackerOid = oidOf(base, 'Immolating Souleater');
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

describe('simpleAgent repeatable Phyrexian combat pump', () => {
  it('pays 4 life (2 activations) when 1/1 {R/P}: +1/+0 is blocked by a 4/3 at 20 life', () => {
    const { state, blockerOid } = blockedCombatState([20, 20]);
    const result = advanceCombat(state, [simpleAgent('a'), simpleAgent('b')]);

    expect(result.activations).toBe(2);
    expect(playerOf(result.state, 0).life).toBe(16);
    expect(lookupObject(result.state.objects, blockerOid)?.zone).toBe('graveyard');
  });

  it('prefers {R} mana before paying life when red mana is available', () => {
    const { state, blockerOid } = blockedCombatState([20, 20], [{ card: MOUNTAIN, controller: 0 }]);
    const result = advanceCombat(state, [simpleAgent('a'), simpleAgent('b')]);

    expect(result.activations).toBe(2);
    expect(playerOf(result.state, 0).life).toBe(18);
    expect(lookupObject(result.state.objects, oidOf(result.state, 'Mountain'))?.tapped).toBe(true);
    expect(lookupObject(result.state.objects, blockerOid)?.zone).toBe('graveyard');
  });

  it('does not suicide at 4 life when 1/1 {R/P}: +1/+0 is blocked by a 4/3 without mana', () => {
    const { state, blockerOid } = blockedCombatState([4, 20]);
    const result = advanceCombat(state, [simpleAgent('a'), simpleAgent('b')]);

    expect(result.activations).toBe(0);
    expect(result.state.result).toBeNull();
    expect(playerOf(result.state, 0).life).toBe(4);
    expect(lookupObject(result.state.objects, blockerOid)?.zone).toBe('battlefield');
  });

  it('does not waste life pumping against an indestructible blocker', () => {
    const { state, blockerOid } = blockedCombatState([20, 20], [], ['indestructible']);
    const result = advanceCombat(state, [simpleAgent('a'), simpleAgent('b')]);

    expect(result.activations).toBe(0);
    expect(playerOf(result.state, 0).life).toBe(20);
    expect(lookupObject(result.state.objects, blockerOid)?.zone).toBe('battlefield');
  });

  it('handles unblocked 1/1 {R/P}: +1/+0 without non-lethal life burn, and pumps for lethal safely', () => {
    const nonLethal = unblockedCombatState([20, 20]);
    const nonLethalRun = advanceCombat(nonLethal.state, [simpleAgent('a'), simpleAgent('b')]);
    expect(nonLethalRun.activations).toBe(0);
    expect(playerOf(nonLethalRun.state, 0).life).toBe(20);
    expect(playerOf(nonLethalRun.state, 1).life).toBe(19);

    const lethal = unblockedCombatState([20, 5]);
    const lethalRun = advanceCombat(lethal.state, [simpleAgent('a'), simpleAgent('b')]);
    expect(lethalRun.activations).toBe(4);
    expect(playerOf(lethalRun.state, 0).life).toBe(12);
    expect(lethalRun.state.result?.winner).toBe(0);

    const lowLifeUnblocked = unblockedCombatState([8, 5]);
    const lowLifeRun = advanceCombat(lowLifeUnblocked.state, [simpleAgent('a'), simpleAgent('b')]);
    expect(lowLifeRun.activations).toBe(0);
    expect(lowLifeRun.state.result).toBeNull();
    expect(playerOf(lowLifeRun.state, 0).life).toBe(8);
    expect(playerOf(lowLifeRun.state, 1).life).toBe(4);
  });

  it('does not pump {R/P}: +1/+0 in precombatMain before combat', () => {
    const start = scenario({
      seed: 'kernel/phyrexian-pump/precombat',
      active: 0,
      step: 'precombatMain',
      life: [20, 20],
      battlefield: [{ card: phyrexianPumper(), controller: 0, summoningSick: false }],
      libraries: [[PLAINS], [PLAINS]],
    }).state;
    const decision = pendingDecision(start);
    if (decision === null || decision.kind !== 'priority') throw new Error('expected priority decision');
    const action = simpleAgent('a').decide(
      agentView(start, 0, decision, 'precombat', (candidate) => settleAgentAction(start, candidate)),
    );
    expect(action.type).toBe('passPriority');
  });
});
