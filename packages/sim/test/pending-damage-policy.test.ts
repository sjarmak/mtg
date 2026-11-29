import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { Action, GameState, PlayerId } from '@mtg/kernel';
import {
  agentView,
  pendingDecision,
  reduce,
  scenario,
  settleAgentAction,
  tableObjects,
  validateAction,
} from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, DEFAULT_SEARCH_CONFIG, decideGreedy, decideSearch } from '@mtg/sim';
import { creature, instant, MOUNTAIN } from './cards';

const DEVICE = parseCard({
  kind: 'artifact',
  id: 'tst-damage-device',
  name: 'Damage Device',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 701 },
  manaCost: { generic: 1 },
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, tapSelf: true, sacrificeSelf: true },
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    },
  ],
});
const DEFENDER = creature('Test Defender', 3, 4);

function upkeepPosition(life = 20, damage = 0): GameState {
  const spell = instant(
    'Three Damage',
    [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } }],
    { generic: 1, R: 1 },
    ['R'],
  );
  const { state } = scenario({
    seed: 'sim/upkeep-damage-sequence',
    turn: 10,
    life: [20, life],
    battlefield: [
      { card: DEVICE, controller: 0, token: true },
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
      { card: DEFENDER, controller: 1, damage },
    ],
    hands: [[spell], []],
  });
  return { ...state, turn: { ...state.turn, step: 'upkeep' } };
}

function position(
  amount: number,
  controller: PlayerId = 0,
  ownTarget = false,
  pendingAbility = false,
): GameState {
  const spell = instant(
    'Pending Spark',
    [{ kind: 'dealDamage', amount, target: { kind: 'targetCreature' } }],
    {},
  );
  const pendingDevice = parseCard({
    ...DEVICE,
    id: 'tst-pending-device',
    name: 'Pending Device',
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true, sacrificeSelf: true },
        effects: [{ kind: 'dealDamage', amount, target: { kind: 'targetCreature' } }],
      },
    ],
  });
  let state = scenario({
    seed: 'sim/pending-damage',
    active: controller,
    battlefield: [
      { card: DEVICE, controller: 0 },
      { card: MOUNTAIN, controller: 0 },
      { card: DEFENDER, controller: 1 },
      ...(ownTarget ? [{ card: creature('Own Defender', 3, 4), controller: 0 as const }] : []),
      ...(pendingAbility ? [{ card: pendingDevice, controller }] : []),
    ],
    hands: pendingAbility ? [[], []] : controller === 0 ? [[spell], []] : [[], [spell]],
  }).state;
  const target = tableObjects(state.objects).find(
    (object) =>
      object.card.id !== DEVICE.id &&
      object.card.kind === 'creature' &&
      object.controller === (ownTarget ? 0 : 1),
  );
  const pendingOid = tableObjects(state.objects).find((object) => object.card.id === pendingDevice.id)?.oid;
  const cast = pendingDecision(state, 512)?.options.find(
    (action) =>
      (pendingAbility
        ? action.type === 'activateAbility' && action.oid === pendingOid
        : action.type === 'castSpell') &&
      (action.type === 'castSpell' || action.type === 'activateAbility') &&
      action.targets[0]?.kind === 'permanent' &&
      action.targets[0].oid === target?.oid,
  );
  if (cast === undefined) throw new Error('damage spell was not offered');
  state = reduce(state, cast).state;
  if (controller === 1) state = reduce(state, { type: 'passPriority', player: 1 }).state;
  return state;
}

function choose(state: GameState, policy: 'greedy' | 'search' = 'greedy') {
  const decision = pendingDecision(state, 512);
  if (decision?.player !== 0) throw new Error('bot has no priority');
  const view = agentView(state, 0, decision, 'pending-damage-test', (action) =>
    settleAgentAction(state, action),
  );
  const chosen =
    policy === 'greedy'
      ? decideGreedy(view, DEFAULT_GREEDY_CONFIG)
      : decideSearch(view, DEFAULT_SEARCH_CONFIG);
  expect(validateAction(state, chosen)).toBeNull();
  return chosen;
}

describe('damage targeting with an unresolved spell', () => {
  it.each(['greedy', 'search'] as const)(
    '%s holds upkeep sacrifice damage and combines it with the three-damage instant',
    (policy) => {
      let state = upkeepPosition();
      const defender = tableObjects(state.objects).find((object) => object.card.id === DEFENDER.id);
      if (defender === undefined) throw new Error('defender is missing');
      const actions: Action[] = [];
      const first = choose(state, policy);
      for (
        let step = 0;
        step < 64 && state.turn.number === 10 && state.battlefield.includes(defender.oid);
        step += 1
      ) {
        const decision = pendingDecision(state, 512);
        if (decision === null) break;
        const action =
          decision.player === 0
            ? choose(state, policy)
            : { type: 'passPriority' as const, player: decision.player };
        if (action.type === 'castSpell' || action.type === 'activateAbility') actions.push(action);
        state = reduce(state, action).state;
      }
      expect(first.type).toBe('passPriority');
      expect(actions.map((action) => action.type)).toEqual(['castSpell', 'activateAbility']);
      for (const action of actions) {
        expect(action).toMatchObject({ targets: [{ kind: 'permanent', oid: defender.oid }] });
      }
      expect(state.players[1].life).toBe(20);
      expect(state.battlefield).not.toContain(defender.oid);
      expect(state.turn.number).toBe(10);
    },
  );

  it('does not hold lethal upkeep damage', () => {
    expect(choose(upkeepPosition(2))).toMatchObject({
      type: 'activateAbility',
      targets: [{ kind: 'player', player: 1 }],
    });
  });

  it('does not hold an immediate creature kill in upkeep', () => {
    const state = upkeepPosition(20, 3);
    const defender = tableObjects(state.objects).find((object) => object.card.id === DEFENDER.id);
    expect(choose(state)).toMatchObject({
      type: 'activateAbility',
      targets: [{ kind: 'permanent', oid: defender?.oid }],
    });
  });

  it.each(['greedy', 'search'] as const)(
    '%s finishes the creature its own spell has not hit yet',
    (policy) => {
      const state = position(3);
      const defender = tableObjects(state.objects).find((object) => object.card.id === DEFENDER.id);
      expect(defender?.damage).toBe(0);
      expect(state.stack).toHaveLength(1);
      const chosen = choose(state, policy);
      expect(chosen).toMatchObject({
        type: 'activateAbility',
        targets: [{ kind: 'permanent', oid: defender?.oid }],
      });
      const resolved = settleAgentAction(state, chosen);
      expect(resolved.players[1].life).toBe(20);
      expect(resolved.battlefield).not.toContain(defender?.oid);
    },
  );

  it.each([
    [1, 0, false, 'not enough combined damage'],
    [4, 0, false, 'already lethal without another activation'],
    [3, 1, false, 'an opposing spell'],
    [3, 0, true, 'damage aimed at a different creature'],
  ] as const)(
    'does not claim a kill from %s damage: %s/%s (%s)',
    (amount, controller, ownTarget, _reason) => {
      expect(choose(position(amount, controller, ownTarget))).toMatchObject({
        type: 'activateAbility',
        targets: [{ kind: 'player', player: 1 }],
      });
    },
  );

  it('counts an unresolved activation after its source was sacrificed', () => {
    const state = position(3, 0, false, true);
    const defender = tableObjects(state.objects).find((object) => object.card.id === DEFENDER.id);
    expect(state.stack).toHaveLength(1);
    const chosen = choose(state);
    expect(chosen).toMatchObject({
      type: 'activateAbility',
      targets: [{ kind: 'permanent', oid: defender?.oid }],
    });
    const resolved = settleAgentAction(state, chosen);
    expect(resolved.players[1].life).toBe(20);
    expect(resolved.battlefield).not.toContain(defender?.oid);
  });

  it('still finishes a creature after the first spell resolves and marks damage', () => {
    const state = position(3);
    const resolved = reduce(reduce(state, { type: 'passPriority', player: 0 }).state, {
      type: 'passPriority',
      player: 1,
    }).state;
    expect(resolved.stack).toHaveLength(0);
    const defender = tableObjects(resolved.objects).find((object) => object.card.id === DEFENDER.id);
    expect(defender?.damage).toBe(3);
    expect(choose(resolved)).toMatchObject({
      type: 'activateAbility',
      targets: [{ kind: 'permanent', oid: defender?.oid }],
    });
  });
});
