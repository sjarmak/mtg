/**
 * Pareto 24C kernel execution and keyword helpers:
 * - Effect execution for `blinkPermanentWithCounter`, `doubleTargetPowerUntilEndOfTurn`,
 *   `conditionalCastFromGraveyardDraw`, `investigateIfCastFromGraveyard`,
 *   `putCounterOnTargetAndOthersIfCastFromGraveyard`, `colorsCantBlockThisTurn`.
 * - CR 702.164 Toxic total calculation helper (`totalToxicOf`).
 * - CR 702.61 Split second stack check helper (`stackHasSplitSecond`).
 * - CR 702.163 For Mirrodin! (2/2 red Rebel) and Job select (1/1 colorless Hero) token specs.
 */
import { STANDARD_CLUE_TOKEN, type Card, type TokenSpec } from '@mtg/dsl';
import { onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import type { EffectExecutionTable } from '../effects';
import { continuousEffectId, type ObjectId } from '../ids';
import { characteristicsOf, controllerOf, isCreatureObject, powerOf } from '../layers';
import { lookupObject } from '../object-table';
import type { GameState } from '../state';
import { withState } from '../trace';
import { battlefieldObjects, createToken, drawCards, moveObject, tryObject } from '../zones';

/** CR 702.163a: For Mirrodin! creates a 2/2 red Rebel creature token. */
export const FOR_MIRRODIN_REBEL_TOKEN: TokenSpec = {
  name: 'Rebel',
  power: 2,
  toughness: 2,
  colors: ['R'],
  subtypes: ['Rebel'],
  keywords: [],
};

/** Job select creates a 1/1 colorless Hero creature token. */
export const JOB_SELECT_HERO_TOKEN: TokenSpec = {
  name: 'Hero',
  power: 1,
  toughness: 1,
  colors: [],
  subtypes: ['Hero'],
  keywords: [],
};

/**
 * CR 702.164a-b: total toxic value of a damage source. Multiple instances of
 * toxic are cumulative.
 */
export function totalToxicOf(
  state: GameState,
  sourceOid: ObjectId,
  sourceIncarnation: number,
  sourceCard?: Card,
): number {
  const source = lookupObject(state.objects, sourceOid);
  const currentIncarnation = source?.incarnation ?? 0;
  const abilities =
    source?.zone === 'battlefield' && currentIncarnation === sourceIncarnation
      ? characteristicsOf(state, source.oid).keywordAbilities
      : (sourceCard?.keywordAbilities ?? source?.card.keywordAbilities ?? []);
  let total = 0;
  for (const ability of abilities) {
    if (ability.kind === 'toxic') total += ability.count;
  }
  return total;
}

/**
 * CR 702.61a: whether any spell currently on the stack has split second.
 * While true, players can't cast spells or activate abilities that aren't mana abilities.
 */
export function stackHasSplitSecond(state: GameState): boolean {
  return state.stack.some((entry) => {
    if (entry.ability !== null) return false;
    const obj = lookupObject(state.objects, entry.oid);
    const card = entry.sourceCard ?? obj?.faceCard ?? obj?.card;
    return card?.keywordAbilities?.some((ability) => ability.kind === 'splitSecond') === true;
  });
}

export const pareto24cKeywordsExecution = {
  blinkPermanentWithCounter: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const before = tryObject(ctx.trace.state, oid);
      if (before?.zone !== 'battlefield') return ctx.trace;
      const returnController = effect.returnController === 'owner' ? before.owner : ctx.controller;
      const exiled = moveObject(ctx.trace, oid, 'exile');
      const afterExile = tryObject(exiled.state, oid);
      if (afterExile === undefined || afterExile.zone !== 'exile' || afterExile.token) return exiled;
      const returned = moveObject(exiled, oid, 'battlefield', { controller: returnController });
      return placeCounters(returned, oid, effect.counter, effect.count);
    },
  },

  doubleTargetPowerUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const power = powerOf(ctx.trace.state, targetOid);
      const id = continuousEffectId(ctx.trace.state.nextId);
      const bonus: ContinuousEffect = {
        id,
        sourceOid: ctx.sourceOid,
        timestamp: ctx.trace.state.nextId,
        duration: 'endOfTurn',
        enabledWhile: null,
        affects: onlyObject(targetOid),
        kind: 'ptMod',
        layer: '7c',
        power,
        toughness: 0,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, bonus],
      });
    },
  },

  conditionalCastFromGraveyardDraw: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const sourceObj = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      const conditionMet =
        effect.conditionMode === 'castFromGraveyard'
          ? sourceObj?.castFromGraveyard === true
          : sourceObj?.castFromHand !== true;
      const count = conditionMet ? effect.bonusCount : effect.baseCount;
      return drawCards(ctx.trace, ctx.controller, count);
    },
  },

  investigateIfCastFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const sourceObj = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      const count = sourceObj?.castFromGraveyard === true ? effect.bonusCount : effect.baseCount;
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        current = createToken(current, ctx.controller, STANDARD_CLUE_TOKEN);
      }
      return current;
    },
  },

  putCounterOnTargetAndOthersIfCastFromGraveyard: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const targetObj = tryObject(ctx.trace.state, targetOid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      let current = placeCounters(ctx.trace, targetOid, 'plusOnePlusOne', effect.count);
      const sourceObj = lookupObject(current.state.objects, ctx.sourceOid);
      if (sourceObj?.castFromGraveyard === true) {
        const others = battlefieldObjects(current.state).filter(
          (obj) =>
            obj.oid !== targetOid &&
            controllerOf(current.state, obj.oid) === ctx.controller &&
            isCreatureObject(current.state, obj.oid),
        );
        for (const other of others) {
          current = placeCounters(current, other.oid, 'plusOnePlusOne', effect.count);
        }
      }
      return current;
    },
  },

  colorsCantBlockThisTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const affected = battlefieldObjects(ctx.trace.state).filter((obj) => {
        if (!isCreatureObject(ctx.trace.state, obj.oid)) return false;
        const colors = characteristicsOf(ctx.trace.state, obj.oid).colors;
        return effect.colors.some((c) => colors.includes(c));
      });
      if (affected.length === 0) return ctx.trace;
      const existing = ctx.trace.state.turnCombatRules;
      const added = affected.map((obj) => ({
        rule: 'cantBlockThisTurn' as const,
        sourceOid: ctx.sourceOid,
        subject: obj.oid,
      }));
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [...existing, ...added],
      });
    },
  },
} satisfies Partial<EffectExecutionTable>;
