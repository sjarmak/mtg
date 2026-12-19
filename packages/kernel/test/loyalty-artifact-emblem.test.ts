import { describe, expect, it } from 'vitest';
import {
  advanceToStep,
  beginTrace,
  characteristicsOf,
  counterCount,
  lookupObject,
  moveObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  withObjects,
  type PlayerId,
  type ReduceResult,
  type ScenarioSpec,
  type Step,
} from '@mtg/kernel';
import { artifact, creature, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const LEGACY = sorcery(
  'Dark Legacy',
  [
    {
      kind: 'createEmblem',
      emblem: { name: 'Dark Legacy', beginCombatArtifactAnimation: true },
    },
  ],
  {},
);

function pass(from: ReduceResult): ReduceResult {
  const decision = pendingDecision(from.state);
  if (decision?.kind !== 'priority') throw new Error(`Expected priority, got ${decision?.kind}`);
  return apply(from, { type: 'passPriority', player: decision.player });
}

function advanceQuietly(from: ReduceResult, step: Step): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 80; guard += 1) {
    if (current.state.turn.step === step) return current;
    const decision = pendingDecision(current.state);
    current =
      decision?.kind === 'declareAttackers'
        ? apply(current, { type: 'declareAttackers', player: decision.player, attackers: [] })
        : pass(current);
  }
  throw new Error(`Never reached ${step}`);
}

function createLegacy(spec: ScenarioSpec = {}, controller: PlayerId = 0): ReduceResult {
  const started = scenario({
    ...spec,
    active: controller,
    hands: controller === 0 ? [[LEGACY], []] : [[], [LEGACY]],
  });
  const cast = apply(started, {
    type: 'castSpell',
    player: controller,
    oid: handOidOf(started.state, controller, LEGACY.name),
    targets: [null],
  });
  const done = pass(pass(cast));
  expect(done.state.emblems).toHaveLength(1);
  expect(done.state.players[controller].graveyard).toHaveLength(1);
  return done;
}

function aim(from: ReduceResult, target: string): ReduceResult {
  const decision = pendingDecision(from.state);
  if (decision?.kind !== 'triggerTargets') throw new Error(`Expected emblem targets, got ${decision?.kind}`);
  return apply(from, {
    type: 'chooseTriggerTargets',
    player: decision.player,
    oid: decision.oid,
    targets: [{ kind: 'permanent', oid: target }],
  });
}

describe('loyalty artifact emblem', () => {
  it('creates a persistent command-zone trigger and animates only a noncreature artifact', () => {
    const relic = artifact('Test Relic');
    const created = createLegacy({ battlefield: [{ card: relic, controller: 0 }] });
    const target = oidOf(created.state, relic.name);
    const entered = advanceToStep(created, 'beginCombat');
    const resolved = pass(pass(aim(entered, target)));
    expect(counterCount(lookupObject(resolved.state.objects, target)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(powerOf(resolved.state, target)).toBe(3);
    expect(toughnessOf(resolved.state, target)).toBe(3);
    expect(characteristicsOf(resolved.state, target).cardTypes).toEqual(
      expect.arrayContaining(['artifact', 'creature']),
    );
    expect(characteristicsOf(resolved.state, target).subtypes).toContain('Robot');
    const later = advanceQuietly(resolved, 'postcombatMain');
    expect(powerOf(later.state, target)).toBe(3);
    expect(later.state.emblems).toHaveLength(1);
  });

  it('uses current control, not ownership, and never triggers on the other turn', () => {
    const yours = artifact('Controlled Relic');
    const theirs = artifact('Owned Relic');
    const created = createLegacy({
      battlefield: [
        { card: yours, controller: 0 },
        { card: theirs, controller: 1 },
        { card: creature('Not An Artifact', 2, 3), controller: 0 },
      ],
    });
    const yourOid = oidOf(created.state, yours.name);
    const theirOid = oidOf(created.state, theirs.name);
    const owned = {
      ...created.state,
      objects: withObjects(created.state.objects, {
        [yourOid]: { ...lookupObject(created.state.objects, yourOid)!, owner: 1 },
        [theirOid]: { ...lookupObject(created.state.objects, theirOid)!, owner: 0 },
      }),
    };
    const entered = advanceToStep({ ...created, state: owned }, 'beginCombat');
    const decision = pendingDecision(entered.state);
    expect(decision?.kind).toBe('triggerTargets');
    if (decision?.kind !== 'triggerTargets') throw new Error('No emblem target decision');
    expect(decision.options).toHaveLength(1);
    expect(decision.options[0]).toMatchObject({ targets: [{ kind: 'permanent', oid: yourOid }] });
    const resolved = pass(pass(aim(entered, yourOid)));
    const next = advanceQuietly(resolved, 'upkeep');
    const opponentCombat = advanceToStep(next, 'beginCombat');
    expect(opponentCombat.state.turn.active).toBe(1);
    expect(opponentCombat.state.stack).toHaveLength(0);
    expect(
      counterCount(lookupObject(opponentCombat.state.objects, yourOid)!.counters, 'plusOnePlusOne'),
    ).toBe(3);
  });

  it('satisfies the bounded property that existing creature stats gain exactly three for either seat', () => {
    let cases = 0;
    for (const controller of [0, 1] as const) {
      for (let index = 0; index < 40; index += 1) {
        const power = index % 8;
        const toughness = Math.floor(index / 8) + 1;
        const construct = creature('Test Construct', power, toughness, {
          artifact: true,
          subtypes: ['Golem'],
        });
        const created = createLegacy({ battlefield: [{ card: construct, controller }] }, controller);
        const target = oidOf(created.state, construct.name);
        const entered = advanceToStep(created, 'beginCombat');
        const resolved = pass(pass(aim(entered, target)));
        expect(powerOf(resolved.state, target)).toBe(power + 3);
        expect(toughnessOf(resolved.state, target)).toBe(toughness + 3);
        expect(characteristicsOf(resolved.state, target).subtypes).toEqual(['Golem']);
        cases += 1;
      }
    }
    expect(cases).toBe(80);
  });

  it('does not carry animation or counters through a zone change', () => {
    const relic = artifact('Test Relic');
    const created = createLegacy({ battlefield: [{ card: relic, controller: 0 }] });
    const target = oidOf(created.state, relic.name);
    const entered = advanceToStep(created, 'beginCombat');
    const resolved = pass(pass(aim(entered, target)));
    const departed = moveObject(beginTrace(resolved.state), target, 'exile');
    const returned = moveObject(departed, target, 'battlefield');
    expect(characteristicsOf(returned.state, target).cardTypes).toEqual(['artifact']);
    expect(characteristicsOf(returned.state, target).subtypes).not.toContain('Robot');
    expect(counterCount(lookupObject(returned.state.objects, target)!.counters, 'plusOnePlusOne')).toBe(0);
  });

  it('fizzles against a blinked target rather than animating the new incarnation', () => {
    const relic = artifact('Test Relic');
    const created = createLegacy({ battlefield: [{ card: relic, controller: 0 }] });
    const target = oidOf(created.state, relic.name);
    const aimed = aim(advanceToStep(created, 'beginCombat'), target);
    const departed = moveObject(beginTrace(aimed.state), target, 'exile');
    const returned = moveObject(departed, target, 'battlefield');
    const resolved = pass(pass({ state: returned.state, events: returned.events }));
    expect(characteristicsOf(resolved.state, target).cardTypes).toEqual(['artifact']);
    expect(counterCount(lookupObject(resolved.state.objects, target)!.counters, 'plusOnePlusOne')).toBe(0);
    expect(resolved.events.some((event) => event.type === 'effectSkipped')).toBe(true);
  });

  it('removes an un-targetable emblem trigger before asking a player', () => {
    const created = createLegacy({ battlefield: [{ card: artifact('Opposing Relic'), controller: 1 }] });
    const entered = advanceToStep(created, 'beginCombat');
    expect(entered.state.stack).toHaveLength(0);
    expect(pendingDecision(entered.state)?.kind).toBe('priority');
  });

  it('keeps simultaneous emblem and permanent combat triggers in APNAP order', () => {
    const watcher = creature('Combat Watcher', 2, 4, {
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'beginCombat' },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const created = createLegacy({
      life: [17, 23],
      battlefield: [
        { card: artifact('Test Relic'), controller: 0 },
        { card: watcher, controller: 0 },
        { card: watcher, controller: 1 },
      ],
    });
    const entered = advanceToStep(created, 'beginCombat');
    expect(entered.state.stack.map((entry) => entry.controller)).toEqual([0, 0, 1]);
    const aimed = aim(entered, oidOf(entered.state, 'Test Relic'));
    const opponentResolved = pass(pass(aimed));
    expect(opponentResolved.state.players.map((player) => player.life)).toEqual([17, 24]);
    const yoursResolved = pass(pass(opponentResolved));
    expect(yoursResolved.state.players.map((player) => player.life)).toEqual([18, 24]);
    expect(
      characteristicsOf(yoursResolved.state, oidOf(yoursResolved.state, 'Test Relic')).cardTypes,
    ).toEqual(['artifact']);
    const resolved = pass(pass(yoursResolved));
    expect(resolved.state.stack).toHaveLength(0);
    expect(resolved.state.players.map((player) => player.life)).toEqual([18, 24]);
    expect(powerOf(resolved.state, oidOf(resolved.state, 'Test Relic'))).toBe(3);
  });

  it('untaps either type but places one counter only on their intersection', () => {
    const spell = sorcery(
      'Untap Test',
      [
        {
          kind: 'untapArtifactOrCreatureAndCounterIfArtifactCreature',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact', 'creature'] } },
        },
      ],
      {},
    );
    let cases = 0;
    for (const controller of [0, 1] as const) {
      for (const tapped of [false, true]) {
        for (const [card, expected] of [
          [artifact('Test Relic'), 0],
          [creature('Test Soldier', 2, 5), 0],
          [creature('Test Construct', 4, 1, { artifact: true }), 1],
        ] as const) {
          const start = scenario({
            active: controller,
            battlefield: [{ card, controller, tapped }],
            hands: controller === 0 ? [[spell], []] : [[], [spell]],
          });
          const target = oidOf(start.state, card.name);
          const cast = apply(start, {
            type: 'castSpell',
            player: controller,
            oid: handOidOf(start.state, controller, spell.name),
            targets: [{ kind: 'permanent', oid: target }],
          });
          const resolved = pass(pass(cast));
          expect(lookupObject(resolved.state.objects, target)!.tapped).toBe(false);
          expect(counterCount(lookupObject(resolved.state.objects, target)!.counters, 'plusOnePlusOne')).toBe(
            expected,
          );
          cases += 1;
        }
      }
    }
    expect(cases).toBe(12);
  });

  it('keeps repeated emblems as independent triggers after both creators leave', () => {
    let current = scenario({
      hands: [[LEGACY, LEGACY], []],
      battlefield: [{ card: artifact('Test Relic'), controller: 0 }],
    });
    for (let count = 0; count < 2; count += 1) {
      current = pass(
        pass(
          apply(current, {
            type: 'castSpell',
            player: 0,
            oid: handOidOf(current.state, 0, LEGACY.name),
            targets: [null],
          }),
        ),
      );
    }
    const entered = advanceToStep(current, 'beginCombat');
    expect(entered.state.emblems).toHaveLength(2);
    expect(entered.state.players[0].graveyard).toHaveLength(2);
    expect(entered.state.stack).toHaveLength(2);
    const target = oidOf(entered.state, 'Test Relic');
    const aimed = aim(aim(entered, target), target);
    const resolved = pass(pass(pass(pass(aimed))));
    expect(counterCount(lookupObject(resolved.state.objects, target)!.counters, 'plusOnePlusOne')).toBe(6);
    expect(powerOf(resolved.state, target)).toBe(6);
    expect(toughnessOf(resolved.state, target)).toBe(6);
  });
});
