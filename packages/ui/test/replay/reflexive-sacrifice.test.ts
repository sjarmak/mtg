import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, exampleCard, parseCard } from '@mtg/dsl';
import {
  agentView,
  controllerOf,
  legalActions,
  pendingDecision,
  reduce,
  scenario,
  stateFingerprint,
} from '@mtg/kernel';
import type { Action, GameState } from '@mtg/kernel';
import { greedyBot, randomBot } from '@mtg/sim';
import { buildPrompt } from '../../src/routes/play/prompt';
import { ActionSchema, EventSchema, SnapshotSchema } from '../../src/routes/replay/log-schema';
import { snapshotOf } from '../../tools/record-replay';

const SOURCE = parseCard({
  kind: 'planeswalker',
  id: 'test-reflexive-walker',
  name: 'Test Reflexive Walker',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, B: 1, G: 1 },
  colors: ['B', 'G'],
  subtypes: ['Grist'],
  startingLoyalty: 3,
  abilities: [
    {
      kind: 'activated',
      loyaltyCost: -2,
      cost: { mana: {} },
      effects: [{ kind: 'sacrificeCreatureForReflexiveDestroy' }],
    },
  ],
});

function move(state: GameState, type: Action['type']): Action {
  const action = legalActions(state).find((option) => option.type === type);
  if (!action) throw new Error(`expected ${type}`);
  return action;
}

describe('optional sacrifice read-side consumers', () => {
  it.each([0, 1] as const)('presents, records, and replays the actual choice from seat %s', (seat) => {
    const enemy = seat === 0 ? 1 : 0;
    const creature = exampleCard('slc-emberflow-raider');
    const friendly = exampleCard('slc-thornhide-guardian');
    const start = scenario({
      active: seat,
      battlefield: [
        { card: SOURCE, controller: seat },
        { card: creature, controller: seat },
        { card: BASIC_LANDS[0]!, controller: seat },
        { card: friendly, controller: seat },
        { card: creature, controller: enemy },
      ],
    }).state;
    const [source, own, land, otherFriendly, opposing] = start.battlefield;
    const activate = move(start, 'activateAbility');
    const stacked = reduce(start, activate).state;
    const pass1 = move(stacked, 'passPriority');
    const passed = reduce(stacked, pass1).state;
    const pass2 = move(passed, 'passPriority');
    const waiting = reduce(passed, pass2).state;
    const decision = pendingDecision(waiting);
    if (decision?.kind !== 'optionalSacrifice') throw new Error('expected the resolving sacrifice decision');
    expect(decision.permanents).toEqual([own, otherFriendly]);
    expect(decision.options).toEqual(
      expect.arrayContaining([
        { type: 'chooseOptionalSacrifice', player: seat, oid: null },
        { type: 'chooseOptionalSacrifice', player: seat, oid: own },
      ]),
    );
    expect(
      buildPrompt(waiting, decision, ['You', 'Other']).choices.map(({ label, oids }) => ({ label, oids })),
    ).toEqual(
      expect.arrayContaining([
        { label: 'Decline to sacrifice', oids: [] },
        { label: `Sacrifice ${creature.name}`, oids: [own] },
      ]),
    );
    expect(waiting.pendingOptionalSacrifice).toMatchObject({
      sourceSnapshot: SOURCE,
      sourceOid: source,
      controller: seat,
      permanents: [{ oid: own }, { oid: otherFriendly }],
      provenance: { sourceAbilityIndex: 0 },
    });
    expect(stateFingerprint(structuredClone(waiting))).toBe(stateFingerprint(waiting));
    const view = agentView(waiting, seat, decision, 'reflexive-sacrifice');
    expect(greedyBot('Greedy').decide(view)).toEqual({
      type: 'chooseOptionalSacrifice',
      player: seat,
      oid: own,
    });
    expect(decision.options).toContainEqual(randomBot('Random', 'reflexive').decide(view));
    for (const oid of [land!, opposing!]) {
      expect(() => reduce(waiting, { type: 'chooseOptionalSacrifice', player: seat, oid })).toThrow();
    }
    for (const answer of decision.options) {
      const resolved = reduce(waiting, answer);
      const replayed = [activate, pass1, pass2, answer].reduce(
        (state, action) => reduce(state, action).state,
        start,
      );
      expect(stateFingerprint(replayed)).toBe(stateFingerprint(resolved.state));
      expect(ActionSchema.parse(answer)).toEqual(answer);
      const snapshot = snapshotOf(resolved.state);
      expect(SnapshotSchema.parse(JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot);
      const markers = resolved.events
        .map((event) => EventSchema.parse(event))
        .filter((event) => event.type === 'abilityTriggered');
      if (answer.type !== 'chooseOptionalSacrifice') throw new Error('unexpected answer');
      if (answer.oid === null) {
        expect(markers).toEqual([]);
        expect(snapshot.stack).toEqual([]);
      } else {
        expect(markers).toEqual([
          expect.objectContaining({ condition: 'reflexiveSacrifice', player: seat, source }),
        ]);
        expect(snapshot.stack).toEqual([
          expect.objectContaining({ reflexiveDestroy: true, controller: seat, source, sourceCard: SOURCE }),
        ]);
        expect(controllerOf(resolved.state, opposing!)).toBe(enemy);
        const late = pendingDecision(resolved.state);
        if (late?.kind !== 'triggerTargets') throw new Error('expected a separate target decision');
        expect(late.options[0]).toMatchObject({ targets: [{ kind: 'permanent', oid: source }] });
        expect(buildPrompt(resolved.state, late, ['You', 'Other']).choices).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ detail: 'Destroy target creature or planeswalker.' }),
          ]),
        );
        const aim = greedyBot('Greedy').decide(agentView(resolved.state, seat, late, 'reflexive-aim'));
        expect(aim).toMatchObject({
          type: 'chooseTriggerTargets',
          targets: [{ kind: 'permanent', oid: opposing }],
        });
        expect(stateFingerprint(reduce(replayed, ActionSchema.parse(aim)).state)).toBe(
          stateFingerprint(reduce(resolved.state, aim).state),
        );
      }
    }
  });
});
