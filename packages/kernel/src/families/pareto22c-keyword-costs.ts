import { objectFilter } from '../continuous';
import type { EffectExecution } from '../effects';
import { continuousEffectId } from '../ids';
import { scheduleTokenDeparture } from '../token-departure';
import { putObject, withState } from '../trace';
import { createCopiedToken, moveObject, tryObject } from '../zones';

export const pareto22cKeywordCostsExecution = {
  /**
   * CR 702.84a: Unearth returns this card from its owner's graveyard to the
   * battlefield under its controller's control. It gains haste. Exile it at
   * the beginning of the next end step or if it would leave the battlefield.
   */
  unearthSelf: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj === undefined || obj.zone !== 'graveyard') return ctx.trace;
      const current = moveObject(ctx.trace, ctx.sourceOid, 'battlefield', { controller: ctx.controller });
      const entered = tryObject(current.state, ctx.sourceOid);
      if (entered === undefined || entered.zone !== 'battlefield') return current;
      const effectId = current.state.nextId;
      return withState(current, {
        ...putObject(current.state, {
          ...entered,
          exileOnLeaveOrEndStep: { turn: current.state.turn.number, owner: entered.owner },
        }),
        nextId: effectId + 1,
        continuous: [
          ...current.state.continuous,
          {
            id: continuousEffectId(effectId),
            sourceOid: ctx.sourceOid,
            layer: '6' as const,
            timestamp: effectId,
            duration: 'permanent' as const,
            affects: objectFilter({ oids: [ctx.sourceOid] }),
            enabledWhile: null,
            kind: 'abilityChange' as const,
            addKeywords: ['haste' as const],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          },
        ],
      });
    },
  } satisfies EffectExecution<'unearthSelf'>,

  /**
   * CR 702.141a: Encore creates a token copy of the exiled source card for
   * each opponent (one opponent in 2-player Magic) that attacks that opponent
   * this turn if able, gains haste, and is sacrificed at the beginning of the
   * next end step.
   */
  encoreSelf: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const sourceCard =
        ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return ctx.trace;
      const before = new Set(ctx.trace.state.battlefield);
      const createdTrace = createCopiedToken(ctx.trace, ctx.controller, sourceCard);
      const created = createdTrace.state.battlefield.filter((oid) => !before.has(oid));
      if (created.length === 0) return createdTrace;
      const effectId = createdTrace.state.nextId;
      const granted = withState(createdTrace, {
        ...createdTrace.state,
        nextId: effectId + 1,
        continuous: [
          ...createdTrace.state.continuous,
          {
            id: continuousEffectId(effectId),
            sourceOid: ctx.sourceOid,
            layer: '6' as const,
            timestamp: effectId,
            duration: 'permanent' as const,
            affects: objectFilter({ oids: created }),
            enabledWhile: null,
            kind: 'abilityChange' as const,
            addKeywords: ['haste' as const],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          },
        ],
        turnCombatRules: [
          ...createdTrace.state.turnCombatRules,
          ...created.map((subject) => ({
            rule: 'attacksThisTurnIfAble' as const,
            sourceOid: ctx.sourceOid,
            subject,
          })),
        ],
      });
      return scheduleTokenDeparture(
        granted,
        {
          sourceOid: ctx.sourceOid,
          sourceCard,
          sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
          controller: ctx.controller,
        },
        { when: 'nextEndStep', action: 'sacrifice' },
        created,
      );
    },
  } satisfies EffectExecution<'encoreSelf'>,
} as const;
