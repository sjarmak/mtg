import type { StructuredTrigger } from '@mtg/dsl';
import type { GameEvent } from './events';
import type { ObjectId, PlayerId } from './ids';
import { abilitiesOf, controllerOf, triggerBearingPermanents } from './layers';
import type { GameState } from './state';
import { satisfiesTargetFilter, spellSatisfiesFilter } from './target-filter';

type SubjectEvent = Extract<StructuredTrigger, { subject: unknown }>;
type Subjects = {
  kind: SubjectEvent['kind'];
  oids: readonly ObjectId[];
  player?: PlayerId;
  alsoLeaves?: true;
};

function objectSubjects(state: GameState, event: GameEvent): Subjects | undefined {
  switch (event.type) {
    case 'permanentEntered':
      return { kind: 'enters', oids: [event.oid] };
    case 'zoneChanged':
      if (event.from !== 'battlefield') return undefined;
      return event.to === 'graveyard'
        ? { kind: 'dies', oids: [event.oid], alsoLeaves: true }
        : { kind: 'leaves', oids: [event.oid] };
    case 'spellCast':
      return { kind: 'casts', oids: [event.oid], player: event.player };
    case 'attackersDeclared':
      return { kind: 'attacks', oids: event.attacks.map((attack) => attack.oid) };
    case 'blockersDeclared':
      return { kind: 'blocks', oids: [...new Set(event.blocks.flatMap((block) => block.blockers))] };
    case 'damageDealt':
      return event.combat &&
        event.amount > 0 &&
        event.target.kind === 'player' &&
        state.battlefield.includes(event.sourceOid)
        ? { kind: 'combatDamageToPlayer', oids: [event.sourceOid] }
        : undefined;
    case 'permanentTapped':
      return { kind: 'taps', oids: [event.oid] };
    default:
      return undefined;
  }
}

function controllerMatches(relation: 'you' | 'opponent' | undefined, source: PlayerId, subject: PlayerId) {
  return relation === undefined || (relation === 'you') === (source === subject);
}

export function structuredTriggerMatches(
  state: GameState,
  event: GameEvent,
  damageBatch?: readonly Extract<GameEvent, { type: 'damageDealt' }>[],
) {
  const subjects = objectSubjects(state, event);
  const blocked =
    event.type === 'blockersDeclared'
      ? [...new Set(event.blocks.filter((block) => block.blockers.length > 0).map((block) => block.attacker))]
      : [];
  if (!subjects && event.type !== 'stepBegan' && damageBatch === undefined) return [];
  return triggerBearingPermanents(state).flatMap((oid) =>
    abilitiesOf(state, oid).flatMap((ability, index) => {
      if (ability.kind !== 'triggered' || ability.event === undefined) return [];
      const rule = ability.event;
      const match = { oid, structuredIndex: index, condition: 'structured' as const };
      const controller = controllerOf(state, oid);
      if (rule.kind === 'phase') {
        return event.type === 'stepBegan' &&
          event.step === rule.step &&
          controllerMatches(rule.controller, controller, event.active)
          ? [match]
          : [];
      }
      if (rule.kind === 'attackersDeclared') {
        return event.type === 'attackersDeclared' &&
          event.attacks.length > 0 &&
          controllerMatches(rule.controller, controller, event.player)
          ? [match]
          : [];
      }
      if (rule.kind === 'damageReceived') {
        const total = (damageBatch ?? []).reduce(
          (sum, hit) =>
            hit.target.kind === 'permanent' && hit.target.oid === oid && (!rule.combatOnly || hit.combat)
              ? sum + hit.amount
              : sum,
          0,
        );
        return total > 0 ? [{ ...match, triggeringDamageAmount: total }] : [];
      }
      if (!subjects) return [];
      if (
        rule.kind === 'combatDamageToPlayer' &&
        rule.recipient === 'opponent' &&
        !(
          event.type === 'damageDealt' &&
          event.target.kind === 'player' &&
          event.target.player !== controller
        )
      )
        return [];
      const oids =
        rule.kind === subjects.kind || (rule.kind === 'leaves' && subjects.alsoLeaves)
          ? subjects.oids
          : rule.kind === 'becomesBlocked'
            ? blocked
            : [];
      const { other, self, filter, controller: relation } = rule.subject;
      const matchesFilter = rule.kind === 'casts' ? spellSatisfiesFilter : satisfiesTargetFilter;
      return oids.flatMap((subject) =>
        (filter.orSelf && subject === oid) ||
        ((!other || subject !== oid) &&
          (!self || subject === oid) &&
          controllerMatches(relation, controller, subjects.player ?? controllerOf(state, subject)) &&
          matchesFilter(state, subject, filter))
          ? [match]
          : [],
      );
    }),
  );
}
