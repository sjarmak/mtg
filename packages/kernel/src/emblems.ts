import type { Card, EmblemSpec } from '@mtg/dsl';
import { emblemTriggerEffectsOf, parseCard } from '@mtg/dsl';
import { emblemStaticEffects } from './abilities';
import type { GameEvent } from './events';
import type { PlayerId } from './ids';
import { emblemId } from './ids';
import type { Emblem, GameState } from './state';
import type { Trace } from './trace';
import { emblemTriggerMatchCount } from './structured-trigger';
import { emit, withState } from './trace';
import type { PendingTrigger } from './triggers';

type TriggeringEmblemSpec = Extract<EmblemSpec, { readonly triggers: unknown }>;

export function addEmblem(trace: Trace, controller: PlayerId, spec: EmblemSpec): Trace {
  const id = emblemId(trace.state.nextId);
  const emblem: Emblem = { id, controller, spec };
  const registration = emblemStaticEffects(emblem, trace.state.nextId + 1);
  const state: GameState = {
    ...trace.state,
    nextId: registration.nextId,
    emblems: [...trace.state.emblems, emblem],
    continuous: [...trace.state.continuous, ...registration.effects],
  };
  return emit(withState(trace, state), { type: 'emblemCreated', id, player: controller, name: spec.name });
}

function emblemSourceCard(spec: TriggeringEmblemSpec): Card {
  return parseCard({
    kind: 'enchantment',
    id: `emblem-${spec.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`,
    name: spec.name,
    rarity: 'common',
    set: { code: 'EMB', collectorNumber: 1 },
    manaCost: {},
    abilities: spec.triggers.map((trigger) => ({
      kind: 'triggered',
      condition: 'structured',
      event: trigger.event,
      ...(trigger.optional === true ? { optional: true } : {}),
      effects: emblemTriggerEffectsOf(trigger),
    })),
  });
}

import { lookupObject } from './object-table';

/** Whether `player` controls an emblem granting no maximum hand size (e.g. Tamiyo, the Moon Sage). */
export function hasNoMaximumHandSizeEmblem(state: GameState, player: PlayerId): boolean {
  return state.emblems.some(
    (emblem) =>
      emblem.controller === player &&
      'noMaximumHandSize' in emblem.spec &&
      emblem.spec.noMaximumHandSize === true,
  );
}

export function emblemTriggersFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  return state.emblems.flatMap((emblem) => {
    if ('returnFromGraveyardFromAnywhere' in emblem.spec && emblem.spec.returnFromGraveyardFromAnywhere) {
      if (event.type === 'zoneChanged' && event.to === 'graveyard' && event.owner === emblem.controller) {
        const target = lookupObject(state.objects, event.oid);
        if (target?.zone !== 'graveyard' || target.token) return [];
        return [
          {
            sourceOid: emblem.id,
            sourceCard: parseCard({
              kind: 'enchantment',
              id: `emblem-${emblem.spec.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`,
              name: emblem.spec.name,
              rarity: 'common',
              set: { code: 'EMB', collectorNumber: 1 },
              manaCost: {},
              abilities: [
                {
                  kind: 'triggered',
                  condition: 'controlledCreatureDies',
                  optional: true,
                  effects: [
                    {
                      kind: 'returnFromGraveyard',
                      destination: 'hand',
                      target: { kind: 'triggeringCreature' },
                    },
                  ],
                },
              ],
            }),
            index: 0,
            condition: 'controlledCreatureDies',
            controller: emblem.controller,
            triggeringCreature: event.oid,
            triggeringCreatureIncarnation: target.incarnation ?? 0,
            sourceCharacteristics: { colors: [], subtypes: [], keywords: [] },
          },
        ];
      }
      return [];
    }
    if (!('triggers' in emblem.spec)) return [];
    const spec: TriggeringEmblemSpec = emblem.spec;
    return spec.triggers.flatMap((trigger, index): readonly PendingTrigger[] =>
      Array.from({ length: emblemTriggerMatchCount(state, event, trigger.event, emblem.controller) }, () => ({
        sourceOid: emblem.id,
        sourceCard: emblemSourceCard(spec),
        index,
        condition: 'structured',
        controller: emblem.controller,
        sourceCharacteristics: { colors: [], subtypes: [], keywords: [] },
        ...(event.type === 'zoneChanged' && event.from === 'battlefield' && event.to === 'graveyard'
          ? { triggeringCreature: event.oid }
          : {}),
        ...(event.type === 'stepBegan' ? { triggeringPlayer: event.active } : {}),
      })),
    );
  });
}
