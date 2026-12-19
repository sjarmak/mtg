import type { TriggeredAbility } from '@mtg/dsl';
import type { ContinuousEffect } from './continuous';
import { onlyObject } from './continuous';
import { placeCounters } from './counters';
import { abilityObjectId, continuousEffectId, type ObjectId, type PlayerId } from './ids';
import { characteristicsOf, hasCardType } from './layers';
import type { StackEntry } from './state';
import type { Trace } from './trace';
import { emit, withState } from './trace';
import { untapObject } from './zones';
import { removeTriggersWithoutTargets } from './trigger-choice';

const ARTIFACT_TRIGGER: TriggeredAbility = {
  kind: 'triggered',
  condition: 'structured',
  event: { kind: 'phase', step: 'beginCombat', controller: 'you' },
  effects: [{ kind: 'putThreeCountersAndAnimateArtifact', target: { kind: 'targetArtifactYouControl' } }],
};

export function putLoyaltyEmblemTriggers(trace: Trace): Trace {
  let current = trace;
  for (const emblem of trace.state.emblems) {
    if (!('beginCombatArtifactAnimation' in emblem.spec) || emblem.controller !== trace.state.turn.active)
      continue;
    const state = current.state;
    const oid = abilityObjectId(state.nextId);
    const entry: StackEntry = {
      oid,
      controller: emblem.controller,
      ability: { sourceOid: emblem.id, index: 0 },
      emblemTrigger: ARTIFACT_TRIGGER,
      targets: [],
      mode: null,
      triggerContext: null,
      x: null,
      sourceCharacteristics: { colors: [], subtypes: [] },
    };
    current = emit(
      withState(current, { ...state, nextId: state.nextId + 1, stack: [...state.stack, entry] }),
      {
        type: 'abilityTriggered',
        oid,
        source: emblem.id,
        player: emblem.controller,
        index: 0,
        condition: 'structured',
      },
    );
  }
  return removeTriggersWithoutTargets(current);
}

function artifactAnimationEffects(
  timestamp: number,
  sourceOid: ObjectId,
  targetOid: ObjectId,
): readonly ContinuousEffect[] {
  const common = {
    timestamp,
    sourceOid,
    duration: 'whileSubjectRemains' as const,
    affects: onlyObject(targetOid),
    enabledWhile: null,
  };
  return [
    {
      ...common,
      id: continuousEffectId(timestamp),
      kind: 'typeChange',
      layer: '4',
      addTypes: ['creature'],
      removeTypes: [],
      addSubtypes: ['Robot'],
      removeAllSubtypes: false,
    },
    {
      ...common,
      id: continuousEffectId(timestamp + 1),
      kind: 'ptSet',
      layer: '7b',
      power: 0,
      toughness: 0,
    },
  ];
}

export function putThreeCountersAndAnimateArtifact(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  controller?: PlayerId,
): Trace {
  const counted = placeCounters(trace, targetOid, 'plusOnePlusOne', 3, controller);
  if (hasCardType(counted.state, targetOid, 'creature')) return counted;
  const state = counted.state;
  const timestamp = state.nextId;
  const effects = artifactAnimationEffects(timestamp, sourceOid, targetOid);
  return emit(
    withState(counted, {
      ...state,
      nextId: timestamp + effects.length,
      continuous: [...state.continuous, ...effects],
    }),
    {
      type: 'permanentAnimated',
      effectIds: effects.map((effect) => effect.id),
      sourceOid,
      targetOid,
      power: 0,
      toughness: 0,
      colors: characteristicsOf(state, targetOid).colors,
      subtypes: ['Robot'],
    },
  );
}

export function untapArtifactOrCreatureAndCounterIfArtifactCreature(
  trace: Trace,
  targetOid: ObjectId,
  controller?: PlayerId,
): Trace {
  const untapped = untapObject(trace, targetOid);
  return hasCardType(untapped.state, targetOid, 'artifact') &&
    hasCardType(untapped.state, targetOid, 'creature')
    ? placeCounters(untapped, targetOid, 'plusOnePlusOne', 1, controller)
    : untapped;
}
