/**
 * Kernel execution for Dragon's Maze Limited & MTGO Legacy Cube 2021 closure mechanics.
 *
 * Implements all seven modes of `pareto43aDgmLegacyAction` with CR-accurate rules:
 * - Dragonshift (ordinary single target and overloaded sweep, layers 4/5/6/7b)
 * - Hidden Strings (two distinct permanent targets, optional tap/untap)
 * - Ral Zarek (+1 tap first permanent, untap second; -7 flip N coins for extra turns)
 * - Trait Doctoring (layer-3 color word or basic land type text change until end of turn)
 * - Emrakul, the Promised End (CR 720 control target opponent during next turn + extra turn after)
 * - Sawtusk Demolisher (destroy target noncreature permanent; controller creates 3/3 green Beast token)
 */
import {
  BASIC_LAND_TYPES,
  COLORS,
  type BasicLandType,
  type Color,
  type EffectOf,
  type TokenSpec,
} from '@mtg/dsl';
import {
  onlyObject,
  type AbilityChangeEffect,
  type ColorChangeEffect,
  type ContinuousEffect,
  type PtSetEffect,
  type TextChangeEffect,
  type TypeChangeEffect,
} from '../continuous';
import { destroyPermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId } from '../ids';
import { characteristicsOf, controllerOf, isCreatureObject } from '../layers';
import { nextBelow } from '../rng';
import type { Trace } from '../trace';
import { emit, withState } from '../trace';
import { createToken, tapObject, tryObject, untapObject } from '../zones';

const BEAST_33_GREEN_TOKEN: TokenSpec = {
  name: 'Beast',
  power: 3,
  toughness: 3,
  colors: ['G'],
  subtypes: ['Beast'],
  keywords: [],
};

function appendContinuousEffects(trace: Trace, effects: readonly ContinuousEffect[]): Trace {
  if (effects.length === 0) return trace;
  const state = trace.state;
  return withState(trace, {
    ...state,
    nextId: state.nextId + effects.length,
    continuous: [...state.continuous, ...effects],
  });
}

function applyDragonshiftToCreatures(trace: Trace, sourceOid: ObjectId, oids: readonly ObjectId[]): Trace {
  const live = oids.filter((oid) => tryObject(trace.state, oid)?.zone === 'battlefield');
  if (live.length === 0) return trace;
  const baseId = trace.state.nextId;
  const effects: ContinuousEffect[] = [];
  let offset = 0;
  for (const oid of live) {
    const affects = onlyObject(oid);
    const typeEffect: TypeChangeEffect = {
      id: continuousEffectId(baseId + offset),
      timestamp: baseId + offset,
      sourceOid,
      duration: 'endOfTurn',
      affects,
      enabledWhile: null,
      kind: 'typeChange',
      layer: '4',
      addTypes: [],
      removeTypes: [],
      addSubtypes: ['Dragon'],
      removeAllSubtypes: false,
      removeAllCreatureTypes: true,
    };
    offset += 1;
    const colorEffect: ColorChangeEffect = {
      id: continuousEffectId(baseId + offset),
      timestamp: baseId + offset,
      sourceOid,
      duration: 'endOfTurn',
      affects,
      enabledWhile: null,
      kind: 'colorChange',
      layer: '5',
      setColors: ['U', 'R'],
      addColors: [],
    };
    offset += 1;
    const abilityEffect: AbilityChangeEffect = {
      id: continuousEffectId(baseId + offset),
      timestamp: baseId + offset,
      sourceOid,
      duration: 'endOfTurn',
      affects,
      enabledWhile: null,
      kind: 'abilityChange',
      layer: '6',
      addKeywords: ['flying'],
      removeKeywords: [],
      addKeywordAbilities: [],
      removeKeywordAbilities: [],
      addAbilities: [],
      prohibitActivation: false,
      removeAll: true,
    };
    offset += 1;
    const ptEffect: PtSetEffect = {
      id: continuousEffectId(baseId + offset),
      timestamp: baseId + offset,
      sourceOid,
      duration: 'endOfTurn',
      affects,
      enabledWhile: null,
      kind: 'ptSet',
      layer: '7b',
      power: 4,
      toughness: 4,
    };
    offset += 1;
    effects.push(typeEffect, colorEffect, abilityEffect, ptEffect);
  }
  return appendContinuousEffects(trace, effects);
}

function nextBasicLandType(current: BasicLandType): BasicLandType {
  const index = BASIC_LAND_TYPES.indexOf(current);
  return BASIC_LAND_TYPES[(index + 1) % BASIC_LAND_TYPES.length]!;
}

function nextColor(current: Color): Color {
  const index = COLORS.indexOf(current);
  return COLORS[(index + 1) % COLORS.length]!;
}

const pareto43aDgmLegacyAction: EffectExecution<'pareto43aDgmLegacyAction'> = {
  recheck: 'printedMode',
  apply(effect: EffectOf<'pareto43aDgmLegacyAction'>, ctx) {
    let current = ctx.trace;
    switch (effect.mode) {
      case 'dragonshiftTransform': {
        if (effect.scope === 'permanentsYouControl') {
          const controlledCreatures = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
          );
          return applyDragonshiftToCreatures(current, ctx.sourceOid, controlledCreatures);
        }
        if (ctx.target?.kind !== 'permanent') return current;
        return applyDragonshiftToCreatures(current, ctx.sourceOid, [ctx.target.oid]);
      }

      case 'mayTapOrUntapTwoPermanents': {
        const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
        for (const target of targets) {
          if (target.kind !== 'permanent') continue;
          const obj = tryObject(current.state, target.oid);
          if (obj === undefined || obj.zone !== 'battlefield') continue;
          const controlledByCaster = controllerOf(current.state, target.oid) === ctx.controller;
          if (controlledByCaster) {
            if (obj.tapped) current = untapObject(current, target.oid);
          } else if (!obj.tapped) {
            current = tapObject(current, target.oid);
          }
        }
        return current;
      }

      case 'tapThenUntapAnotherPermanent': {
        const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
        const first = targets[0];
        const second = targets[1];
        if (first?.kind === 'permanent' && tryObject(current.state, first.oid)?.zone === 'battlefield') {
          current = tapObject(current, first.oid);
        }
        if (second?.kind === 'permanent' && tryObject(current.state, second.oid)?.zone === 'battlefield') {
          current = untapObject(current, second.oid);
        }
        return current;
      }

      case 'flipCoinsExtraTurns': {
        const flips = effect.count ?? 5;
        let heads = 0;
        for (let i = 0; i < flips; i += 1) {
          const [roll, rng] = nextBelow(current.state.rng, 2);
          const won = roll === 0;
          if (won) heads += 1;
          current = emit(withState(current, { ...current.state, rng }), {
            type: 'coinFlipped',
            player: ctx.controller,
            sourceOid: ctx.sourceOid,
            result: won ? 'win' : 'loss',
          });
        }
        if (heads <= 0) return current;
        const prior = current.state.extraTurnSequence;
        const added = Array.from({ length: heads }, () => ctx.controller);
        return withState(current, {
          ...current.state,
          extraTurnSequence: {
            queue: [...added, ...(prior?.queue ?? [])],
            resume: prior?.resume ?? opponentOf(current.state.turn.active),
          },
        });
      }

      case 'changeTextColorOrBasicLandTypeUntilEot': {
        if (ctx.target?.kind !== 'permanent') return current;
        const targetOid = ctx.target.oid;
        if (tryObject(current.state, targetOid)?.zone !== 'battlefield') return current;
        const chars = characteristicsOf(current.state, targetOid);
        const basicSubtype = BASIC_LAND_TYPES.find((landType) => chars.subtypes.includes(landType));
        const landwalkAbility = chars.keywordAbilities.find((kw) => kw.kind === 'landwalk');
        const protectionColorAbility = chars.keywordAbilities.find(
          (kw): kw is Extract<(typeof chars.keywordAbilities)[number], { readonly kind: 'protection' }> =>
            kw.kind === 'protection' && kw.quality.kind === 'color',
        );
        const baseId = current.state.nextId;
        let textEffect: TextChangeEffect;
        if (basicSubtype !== undefined) {
          textEffect = {
            id: continuousEffectId(baseId),
            timestamp: baseId,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(targetOid),
            enabledWhile: null,
            kind: 'textChange',
            layer: '3',
            fromSubtype: basicSubtype,
            toSubtype: nextBasicLandType(basicSubtype),
          };
        } else if (landwalkAbility?.kind === 'landwalk') {
          textEffect = {
            id: continuousEffectId(baseId),
            timestamp: baseId,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(targetOid),
            enabledWhile: null,
            kind: 'textChange',
            layer: '3',
            fromSubtype: landwalkAbility.landType,
            toSubtype: nextBasicLandType(landwalkAbility.landType),
          };
        } else if (protectionColorAbility?.quality.kind === 'color') {
          const fromColor = protectionColorAbility.quality.color;
          textEffect = {
            id: continuousEffectId(baseId),
            timestamp: baseId,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(targetOid),
            enabledWhile: null,
            kind: 'textChange',
            layer: '3',
            fromSubtype: '',
            toSubtype: '',
            fromColor,
            toColor: nextColor(fromColor),
          };
        } else {
          textEffect = {
            id: continuousEffectId(baseId),
            timestamp: baseId,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(targetOid),
            enabledWhile: null,
            kind: 'textChange',
            layer: '3',
            fromSubtype: 'Plains',
            toSubtype: 'Island',
          };
        }
        return appendContinuousEffects(current, [textEffect]);
      }

      case 'controlOpponentNextTurnThenExtraTurn': {
        if (ctx.target?.kind !== 'player') return current;
        const targetPlayer = ctx.target.player;
        return withState(current, {
          ...current.state,
          pendingTurnControls: [
            ...(current.state.pendingTurnControls ?? []),
            { target: targetPlayer, controller: ctx.controller, extraTurnAfter: true as const },
          ],
        });
      }

      case 'destroyNoncreaturePermanentControllerCreatesBeast': {
        if (ctx.target?.kind !== 'permanent') return current;
        const targetOid = ctx.target.oid;
        if (tryObject(current.state, targetOid)?.zone !== 'battlefield') return current;
        const targetController = controllerOf(current.state, targetOid);
        current = destroyPermanent(current, targetOid, 'destroyEffect');
        return createToken(current, targetController, BEAST_33_GREEN_TOKEN);
      }
    }
  },
};

export const pareto43aDgmLegacyExecution = {
  pareto43aDgmLegacyAction,
} satisfies {
  readonly pareto43aDgmLegacyAction: EffectExecution<'pareto43aDgmLegacyAction'>;
};
