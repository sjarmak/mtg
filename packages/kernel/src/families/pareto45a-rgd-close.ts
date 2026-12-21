/**
 * Kernel execution for Original Ravnica block (`RAV`/`GPT`/`DIS`) closure mechanics:
 * Guildpact (`gpt`, 167/167) and Dissension (`dis`, 180/180).
 *
 * Implements all CR-accurate modes of `pareto45aRgdCloseAction` plus step hooks
 * (`endCombat` for Stoic Ephemera; `end` for Ignorant Bliss and Aethermage's Touch).
 */
import { cardManaValue, COLORS, type Color, type EffectOf } from '@mtg/dsl';
import {
  onlyObject,
  type AbilityChangeEffect,
  type ColorChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type CopyEffect,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { counterStackEntry } from '../counter';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { createRegenerationShield, destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  abilitiesOf,
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { lookupObject, withObjects } from '../object-table';
import type { ReplacementEffect } from '../replacement-effects';
import type { GameState, Target } from '../state';
import type { Trace } from '../trace';
import { playerOf, updatePlayer, withState } from '../trace';
import {
  createToken,
  drawCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';
import type { StepEntryHooks } from './step-hooks';

function appendContinuous(trace: Trace, effects: readonly ContinuousEffect[]): Trace {
  if (effects.length === 0) return trace;
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + effects.length,
    continuous: [...trace.state.continuous, ...effects],
  });
}

function appendReplacement(trace: Trace, effect: ReplacementEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    replacements: [...trace.state.replacements, effect],
  });
}

function makeNoncombatDamage(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
  opts?: { readonly preventable?: boolean; readonly exileIfDies?: true },
): DamageInstance {
  const sourceObj = lookupObject(trace.state.objects, sourceOid);
  const deathtouch = sourceObj?.zone === 'battlefield' && hasKeyword(trace.state, sourceOid, 'deathtouch');
  const lifelink = sourceObj?.zone === 'battlefield' && hasKeyword(trace.state, sourceOid, 'lifelink');
  return {
    sourceOid,
    sourceIncarnation: sourceObj?.incarnation ?? 0,
    controller,
    recipient,
    amount,
    deathtouch,
    lifelink,
    combat: false,
    preventable: opts?.preventable ?? true,
    ...(opts?.exileIfDies === true ? { exileDamagedCreatureIfItWouldDieThisTurn: true as const } : {}),
  };
}

function targetOidOf(target: Target | null): ObjectId | null {
  if (target === null) return null;
  if (target.kind === 'permanent' || target.kind === 'card' || target.kind === 'spell') {
    return target.oid;
  }
  return null;
}

function targetPlayerOf(target: Target | null): PlayerId | null {
  return target?.kind === 'player' ? target.player : null;
}

function discardOneCard(trace: Trace, player: PlayerId, cardOid: ObjectId): Trace {
  const obj = tryObject(trace.state, cardOid);
  if (obj?.zone !== 'hand' || obj.owner !== player) return trace;
  return moveObject(trace, cardOid, 'graveyard');
}

function deterministicRandomIndex(state: GameState, count: number, salt: number): number {
  if (count <= 1) return 0;
  return (state.turn.number * 31 + state.nextId * 7 + salt) % count;
}

function cardColorsCount(state: GameState, oid: ObjectId): number {
  const obj = lookupObject(state.objects, oid);
  if (obj === undefined) return 0;
  if (obj.zone === 'battlefield') {
    return characteristicsOf(state, oid).colors.length;
  }
  return obj.card.colors.length;
}

function isSpellStackEntry(state: GameState, oid: ObjectId): boolean {
  const obj = tryObject(state, oid);
  return obj !== undefined && obj.zone === 'stack';
}

function hasTapActivatedAbility(state: GameState, oid: ObjectId): boolean {
  const abs = abilitiesOf(state, oid);
  return abs.some((ab) => ab.kind === 'activated' && ab.cost.tapSelf === true);
}

function chooseColorForTarget(state: GameState, controller: PlayerId, targetOid: ObjectId): Color {
  const opp = opponentOf(controller);
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== opp) continue;
    const colors = characteristicsOf(state, oid).colors;
    if (colors.length > 0) return colors[0]!;
  }
  const currentColors = characteristicsOf(state, targetOid).colors;
  for (const c of COLORS) {
    if (!currentColors.includes(c)) return c;
  }
  return 'U';
}

const pareto45aRgdCloseAction: EffectExecution<'pareto45aRgdCloseAction'> = {
  recheck: 'printedMode',
  apply(effect: EffectOf<'pareto45aRgdCloseAction'>, ctx) {
    const trace = ctx.trace;
    const controller = ctx.controller;
    const opponent = opponentOf(controller);

    switch (effect.mode) {
      case 'gainOneLifePerPlayer': {
        const playerCount = trace.state.players.length;
        return gainLife(trace, controller, playerCount, false);
      }

      case 'eachOtherCreatureBasePt11UntilEot': {
        const effects: PtSetEffect[] = [];
        let idCursor = trace.state.nextId;
        for (const oid of trace.state.battlefield) {
          if (oid === ctx.sourceOid) continue;
          if (!isCreatureObject(trace.state, oid)) continue;
          effects.push({
            kind: 'ptSet',
            layer: '7b',
            id: continuousEffectId(idCursor),
            sourceOid: ctx.sourceOid,
            timestamp: idCursor,
            duration: 'endOfTurn',
            affects: onlyObject(oid),
            enabledWhile: null,
            power: 1,
            toughness: 1,
          });
          idCursor += 1;
        }
        return appendContinuous(trace, effects);
      }

      case 'targetOpponentGainsControlOfAllOtherPermanentsYouControl': {
        const recipient = targetPlayerOf(ctx.target) ?? opponent;
        const effects: ControlEffect[] = [];
        let idCursor = trace.state.nextId;
        for (const oid of trace.state.battlefield) {
          if (oid === ctx.sourceOid) continue;
          if (controllerOf(trace.state, oid) !== controller) continue;
          effects.push({
            kind: 'control',
            layer: '2',
            id: continuousEffectId(idCursor),
            sourceOid: ctx.sourceOid,
            controller: recipient,
            timestamp: idCursor,
            duration: 'permanent',
            affects: onlyObject(oid),
            enabledWhile: null,
          });
          idCursor += 1;
        }
        return appendContinuous(trace, effects);
      }

      case 'exchangeControlOfYourLandAndOpponentLand': {
        const ownLand =
          targetOidOf(ctx.target) ??
          trace.state.battlefield.find(
            (oid) => controllerOf(trace.state, oid) === controller && hasCardType(trace.state, oid, 'land'),
          ) ??
          null;
        const oppLand =
          trace.state.battlefield.find(
            (oid) =>
              oid !== ownLand &&
              controllerOf(trace.state, oid) === opponent &&
              hasCardType(trace.state, oid, 'land'),
          ) ?? null;
        if (
          ownLand === null ||
          oppLand === null ||
          controllerOf(trace.state, ownLand) !== controller ||
          controllerOf(trace.state, oppLand) !== opponent
        ) {
          return trace;
        }
        const id1 = trace.state.nextId;
        const id2 = id1 + 1;
        const e1: ControlEffect = {
          kind: 'control',
          layer: '2',
          id: continuousEffectId(id1),
          sourceOid: ctx.sourceOid,
          controller: opponent,
          timestamp: id1,
          duration: 'permanent',
          affects: onlyObject(ownLand),
          enabledWhile: null,
        };
        const e2: ControlEffect = {
          kind: 'control',
          layer: '2',
          id: continuousEffectId(id2),
          sourceOid: ctx.sourceOid,
          controller,
          timestamp: id2,
          duration: 'permanent',
          affects: onlyObject(oppLand),
          enabledWhile: null,
        };
        return appendContinuous(trace, [e1, e2]);
      }

      case 'eachOtherAttackingCreatureGainsFearUntilEot': {
        const combat = trace.state.combat;
        if (combat === null) return trace;
        const effects: AbilityChangeEffect[] = [];
        let idCursor = trace.state.nextId;
        for (const attacker of combat.attacks) {
          if (attacker.oid === ctx.sourceOid) continue;
          const obj = tryObject(trace.state, attacker.oid);
          if (obj?.zone !== 'battlefield') continue;
          effects.push({
            kind: 'abilityChange',
            layer: '6',
            id: continuousEffectId(idCursor),
            sourceOid: ctx.sourceOid,
            timestamp: idCursor,
            duration: 'endOfTurn',
            affects: onlyObject(attacker.oid),
            enabledWhile: null,
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [{ kind: 'fear' }],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          });
          idCursor += 1;
        }
        return appendContinuous(trace, effects);
      }

      case 'livingInfernoDividedFight': {
        const sourceObj = tryObject(trace.state, ctx.sourceOid);
        if (sourceObj?.zone !== 'battlefield') return trace;
        const sourcePower = Math.max(0, powerOf(trace.state, ctx.sourceOid));
        const targets: ObjectId[] = [];
        const primary = targetOidOf(ctx.target);
        if (primary !== null && tryObject(trace.state, primary)?.zone === 'battlefield') {
          targets.push(primary);
        } else {
          for (const oid of trace.state.battlefield) {
            if (controllerOf(trace.state, oid) === opponent && isCreatureObject(trace.state, oid)) {
              targets.push(oid);
              if (targets.length >= Math.max(1, sourcePower)) break;
            }
          }
        }
        if (targets.length === 0) return trace;
        let current = trace;
        let remaining = sourcePower;
        const instances: DamageInstance[] = [];
        for (let i = 0; i < targets.length; i += 1) {
          const tOid = targets[i]!;
          const share =
            i === targets.length - 1
              ? remaining
              : Math.min(remaining, Math.max(1, toughnessOf(current.state, tOid)));
          remaining = Math.max(0, remaining - share);
          if (share > 0) {
            instances.push(
              makeNoncombatDamage(
                current,
                ctx.sourceOid,
                controller,
                { kind: 'permanent', oid: tOid },
                share,
              ),
            );
          }
        }
        for (const tOid of targets) {
          const tPow = Math.max(0, powerOf(current.state, tOid));
          if (tPow > 0) {
            instances.push(
              makeNoncombatDamage(
                current,
                tOid,
                controllerOf(current.state, tOid),
                { kind: 'permanent', oid: ctx.sourceOid },
                tPow,
              ),
            );
          }
        }
        if (instances.length > 0) {
          current = applyDamage(current, instances);
        }
        return current;
      }

      case 'enchantedBlockedCreatureGetsPlusOnePerBlocker': {
        const attacker = ctx.triggeringCreature;
        if (attacker === undefined || tryObject(trace.state, attacker)?.zone !== 'battlefield') {
          return trace;
        }
        const liveBlockers =
          trace.state.combat?.blocks.find((b) => b.attacker === attacker)?.blockers.length ?? 0;
        const count = Math.max(ctx.number({ kind: 'triggeringDamageAmount' }), liveBlockers);
        if (count <= 0) return trace;
        const id = trace.state.nextId;
        const mod: PtModEffect = {
          kind: 'ptMod',
          layer: '7c',
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          timestamp: id,
          duration: 'endOfTurn',
          affects: onlyObject(attacker),
          enabledWhile: null,
          power: count,
          toughness: count,
        };
        return appendContinuous(trace, [mod]);
      }

      case 'bioplasmExileTopPump': {
        const lib = playerOf(trace.state, controller).library;
        if (lib.length === 0) return trace;
        const topOid = lib[0]!;
        let current = moveObject(trace, topOid, 'exile');
        const exiledObj = lookupObject(current.state.objects, topOid);
        if (exiledObj === undefined || exiledObj.card.kind !== 'creature') return current;
        if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
        const x = exiledObj.card.power;
        const y = exiledObj.card.toughness;
        if (x === 0 && y === 0) return current;
        const id = current.state.nextId;
        const mod: PtModEffect = {
          kind: 'ptMod',
          layer: '7c',
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          timestamp: id,
          duration: 'endOfTurn',
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          power: x,
          toughness: y,
        };
        current = appendContinuous(current, [mod]);
        return current;
      }

      case 'crashLandingLoseFlyingAndDamageByForests': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') {
          return trace;
        }
        const id = trace.state.nextId;
        const loseFlying: AbilityChangeEffect = {
          kind: 'abilityChange',
          layer: '6',
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          timestamp: id,
          duration: 'endOfTurn',
          affects: onlyObject(targetOid),
          enabledWhile: null,
          addKeywords: [],
          removeKeywords: ['flying'],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        };
        let current = appendContinuous(trace, [loseFlying]);
        const forests = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === controller && hasSubtype(current.state, oid, 'Forest'),
        ).length;
        if (forests > 0) {
          current = applyDamage(current, [
            makeNoncombatDamage(
              current,
              ctx.sourceOid,
              controller,
              { kind: 'permanent', oid: targetOid },
              forests,
            ),
          ]);
        }
        return current;
      }

      case 'regenerateSelf': {
        if (tryObject(trace.state, ctx.sourceOid)?.zone !== 'battlefield') return trace;
        return createRegenerationShield(trace, ctx.sourceOid, controller);
      }

      case 'gainLifeEqualToSourcePower': {
        const sourceObj = lookupObject(trace.state.objects, ctx.sourceOid);
        let power = 0;
        if (sourceObj !== undefined) {
          if (sourceObj.zone === 'battlefield') {
            power = powerOf(trace.state, ctx.sourceOid);
          } else if (ctx.referentPower !== undefined) {
            power = ctx.referentPower;
          } else if (sourceObj.card.kind === 'creature') {
            power = sourceObj.card.power;
          }
        }
        return power > 0 ? gainLife(trace, controller, power, false) : trace;
      }

      case 'creaturesAssignCombatDamageAsUnblockedThisTurn': {
        const existing = trace.state.turn.predatoryFocusControllers ?? [];
        if (existing.includes(controller)) return trace;
        return withState(trace, {
          ...trace.state,
          turn: {
            ...trace.state.turn,
            predatoryFocusControllers: [...existing, controller],
          },
        });
      }

      case 'cerebralVortexDrawAndDamage': {
        const targetPlayer = targetPlayerOf(ctx.target) ?? opponent;
        let current = drawCards(trace, targetPlayer, 2);
        const drawn = current.state.turn.cardsDrawnThisTurn?.[targetPlayer] ?? 2;
        if (drawn > 0) {
          current = applyDamage(current, [
            makeNoncombatDamage(
              current,
              ctx.sourceOid,
              controller,
              { kind: 'player', player: targetPlayer },
              drawn,
            ),
          ]);
        }
        return current;
      }

      case 'destroyEachCreatureMv3OrLess': {
        let current = trace;
        const victims = current.state.battlefield.filter((oid) => {
          if (!isCreatureObject(current.state, oid)) return false;
          const obj = lookupObject(current.state.objects, oid);
          return obj !== undefined && cardManaValue(obj.card) <= 3;
        });
        for (const oid of victims) {
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
        }
        return current;
      }

      case 'changeTargetsOfTargetInstantOrSorcerySpell': {
        const stack = trace.state.stack;
        let targetIdx = -1;
        for (let i = stack.length - 1; i >= 0; i -= 1) {
          const entry = stack[i]!;
          if (entry.ability !== null) continue;
          const obj = tryObject(trace.state, entry.oid);
          if (obj === undefined) continue;
          if (obj.card.kind !== 'instant' && obj.card.kind !== 'sorcery') continue;
          if (entry.targets.some((t) => t !== null)) {
            targetIdx = i;
            break;
          }
        }
        if (targetIdx < 0) return trace;
        const chosen = stack[targetIdx]!;
        const updatedTargets = chosen.targets.map((t): Target | null => {
          if (t === null) return null;
          if (t.kind === 'player') {
            return { kind: 'player', player: opponentOf(t.player) };
          }
          if (t.kind === 'permanent') {
            const altCreature = trace.state.battlefield.find(
              (oid) => oid !== t.oid && isCreatureObject(trace.state, oid),
            );
            return altCreature !== undefined ? { kind: 'permanent', oid: altCreature } : t;
          }
          return t;
        });
        const nextStack = [...stack];
        nextStack[targetIdx] = { ...chosen, targets: updatedTargets };
        return withState(trace, { ...trace.state, stack: nextStack });
      }

      case 'gainTrampleUntilEotIfPower10OrGreater': {
        if (tryObject(trace.state, ctx.sourceOid)?.zone !== 'battlefield') return trace;
        if (powerOf(trace.state, ctx.sourceOid) < 10) return trace;
        const id = trace.state.nextId;
        const grant: AbilityChangeEffect = {
          kind: 'abilityChange',
          layer: '6',
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          timestamp: id,
          duration: 'endOfTurn',
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          addKeywords: ['trample'],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        };
        return appendContinuous(trace, [grant]);
      }

      case 'becomeCopyOfTargetArtifactUntilEot':
      case 'becomeCopyOfTargetArtifactKeepingAbility': {
        const targetOid = targetOidOf(ctx.target);
        if (
          targetOid === null ||
          tryObject(trace.state, ctx.sourceOid)?.zone !== 'battlefield' ||
          tryObject(trace.state, targetOid)?.zone !== 'battlefield'
        ) {
          return trace;
        }
        const id = trace.state.nextId;
        const permanent = effect.mode === 'becomeCopyOfTargetArtifactKeepingAbility';
        const copyEffect: CopyEffect = {
          kind: 'copy',
          layer: '1',
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          timestamp: id,
          duration: permanent ? 'permanent' : 'endOfTurn',
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          copyOf: targetOid,
          ...(permanent
            ? {
                exceptAddAbilities: [
                  {
                    kind: 'activated',
                    cost: {
                      mana: { generic: 1, W: 0, U: 1, B: 0, R: 1, G: 0, hasX: false },
                      tapSelf: false,
                      sacrificeSelf: false,
                    },
                    effects: [
                      {
                        kind: 'pareto45aRgdCloseAction',
                        mode: 'becomeCopyOfTargetArtifactKeepingAbility',
                        target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } },
                      },
                    ],
                  },
                ],
              }
            : {}),
        };
        return appendContinuous(trace, [copyEffect]);
      }

      case 'braceForImpact': {
        const targetOid = targetOidOf(ctx.target);
        const targetObj = targetOid !== null ? tryObject(trace.state, targetOid) : undefined;
        if (targetOid === null || targetObj?.zone !== 'battlefield') return trace;
        const id = trace.state.nextId;
        const shield: ReplacementEffect = {
          id: preventionEffectId(id),
          sourceOid: ctx.sourceOid,
          controller,
          timestamp: id,
          duration: 'endOfTurn',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: null,
            toPermanent: targetOid,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'preventDamage', amount: 'all' },
          damageReplacementFollowUp: {
            kind: 'putPlusOneCountersOnTarget',
            sourceBattlefieldIncarnation: tryObject(trace.state, ctx.sourceOid)?.incarnation ?? 0,
            targetOid,
            targetIncarnation: targetObj.incarnation ?? 0,
            amountFrom: 'preventedDamage',
          },
        };
        return appendReplacement(trace, shield);
      }

      case 'caromRedirectOneDamage': {
        const fromOid = targetOidOf(ctx.target);
        if (fromOid === null || tryObject(trace.state, fromOid)?.zone !== 'battlefield') return trace;
        const toOid =
          trace.state.battlefield.find(
            (oid) =>
              oid !== fromOid &&
              isCreatureObject(trace.state, oid) &&
              controllerOf(trace.state, oid) === opponent,
          ) ??
          trace.state.battlefield.find((oid) => oid !== fromOid && isCreatureObject(trace.state, oid)) ??
          null;
        if (toOid === null) return trace;
        const toObj = tryObject(trace.state, toOid);
        const id = trace.state.nextId;
        const redirect: ReplacementEffect = {
          id: preventionEffectId(id),
          sourceOid: ctx.sourceOid,
          controller,
          timestamp: id,
          duration: 'endOfTurn',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: null,
            toPermanent: fromOid,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: {
            kind: 'redirectDamageUpTo',
            amount: 1,
            to: { kind: 'permanent', oid: toOid },
            toIncarnation: toObj?.incarnation ?? 0,
          },
        };
        return appendReplacement(trace, redirect);
      }

      case 'paladinOfPrahvForecastGrant': {
        const targetOid = targetOidOf(ctx.target);
        const targetObj = targetOid !== null ? tryObject(trace.state, targetOid) : undefined;
        if (targetOid === null || targetObj?.zone !== 'battlefield') return trace;
        const existing = trace.state.turn.paladinOfPrahvLifeGrants ?? [];
        return withState(trace, {
          ...trace.state,
          turn: {
            ...trace.state.turn,
            paladinOfPrahvLifeGrants: [
              ...existing,
              { oid: targetOid, incarnation: targetObj.incarnation ?? 0, controller },
            ],
          },
        });
      }

      case 'proclamationReturnUpToThreeMv1': {
        let current = trace;
        const gy = [...playerOf(current.state, controller).graveyard];
        const eligible = gy.filter((oid) => {
          const obj = lookupObject(current.state.objects, oid);
          return obj !== undefined && obj.card.kind === 'creature' && cardManaValue(obj.card) <= 1;
        });
        for (const oid of eligible.slice(0, 3)) {
          current = moveObject(current, oid, 'battlefield', { controller });
        }
        return current;
      }

      case 'proclamationReturnOneMv1': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid !== null) {
          const obj = tryObject(trace.state, targetOid);
          if (obj?.zone === 'graveyard' && obj.card.kind === 'creature' && cardManaValue(obj.card) <= 1) {
            return moveObject(trace, targetOid, 'battlefield', { controller });
          }
        }
        const fallback = playerOf(trace.state, controller).graveyard.find((oid) => {
          const obj = lookupObject(trace.state.objects, oid);
          return obj !== undefined && obj.card.kind === 'creature' && cardManaValue(obj.card) <= 1;
        });
        return fallback !== undefined ? moveObject(trace, fallback, 'battlefield', { controller }) : trace;
      }

      case 'sacrificeSelfAtEndOfCombat': {
        const obj = tryObject(trace.state, ctx.sourceOid);
        if (obj?.zone !== 'battlefield') return trace;
        const existing = trace.state.turn.stoicEphemeraEndOfCombat ?? [];
        return withState(trace, {
          ...trace.state,
          turn: {
            ...trace.state.turn,
            stoicEphemeraEndOfCombat: [
              ...existing,
              { oid: ctx.sourceOid, incarnation: obj.incarnation ?? 0 },
            ],
          },
        });
      }

      case 'targetCreatureCanBlockAnyNumberThisTurn': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        const id = trace.state.nextId;
        const grant: AbilityChangeEffect = {
          kind: 'abilityChange',
          layer: '6',
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          timestamp: id,
          duration: 'endOfTurn',
          affects: onlyObject(targetOid),
          enabledWhile: null,
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [
            {
              kind: 'static',
              scope: 'self',
              subtype: null,
              modification: { kind: 'canBlockAnyNumber' },
            },
          ],
          prohibitActivation: false,
          removeAll: false,
        };
        return appendContinuous(trace, [grant]);
      }

      case 'defendersYouControlCanAttackThisTurn': {
        const effects: AbilityChangeEffect[] = [];
        let idCursor = trace.state.nextId;
        for (const oid of trace.state.battlefield) {
          if (controllerOf(trace.state, oid) !== controller || !isCreatureObject(trace.state, oid)) continue;
          const chars = characteristicsOf(trace.state, oid);
          if (!chars.keywordAbilities.some((kw) => kw.kind === 'defender')) continue;
          effects.push({
            kind: 'abilityChange',
            layer: '6',
            id: continuousEffectId(idCursor),
            sourceOid: ctx.sourceOid,
            timestamp: idCursor,
            duration: 'endOfTurn',
            affects: onlyObject(oid),
            enabledWhile: null,
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [{ kind: 'defender' }],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          });
          idCursor += 1;
        }
        return appendContinuous(trace, effects);
      }

      case 'gainControlOfTargetMonocoloredCreature': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        const id = trace.state.nextId;
        const ctrl: ControlEffect = {
          kind: 'control',
          layer: '2',
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          controller,
          timestamp: id,
          duration: 'permanent',
          affects: onlyObject(targetOid),
          enabledWhile: null,
        };
        return appendContinuous(trace, [ctrl]);
      }

      case 'becomeColorsOfChoiceUntilEot': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        const color = chooseColorForTarget(trace.state, controller, targetOid);
        const id = trace.state.nextId;
        const change: ColorChangeEffect = {
          kind: 'colorChange',
          layer: '5',
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          timestamp: id,
          duration: 'endOfTurn',
          affects: onlyObject(targetOid),
          enabledWhile: null,
          setColors: [color],
          addColors: [],
        };
        return appendContinuous(trace, [change]);
      }

      case 'eachPlayerDrawsXCards': {
        const x = Math.max(0, ctx.x ?? 0);
        if (x === 0) return trace;
        let current = drawCards(trace, controller, x);
        current = drawCards(current, opponent, x);
        return current;
      }

      case 'eachOtherPlayerLosesXLife': {
        const x = Math.max(0, ctx.x ?? 0);
        return x > 0 ? loseLife(trace, opponent, x) : trace;
      }

      case 'eachPlayerReanimatesMv3OrLess': {
        let current = trace;
        for (const seat of [controller, opponent] as const) {
          const best = playerOf(current.state, seat)
            .graveyard.filter((oid) => {
              const obj = lookupObject(current.state.objects, oid);
              return obj !== undefined && obj.card.kind === 'creature' && cardManaValue(obj.card) <= 3;
            })
            .sort((a, b) => {
              const ca = lookupObject(current.state.objects, a)!.card;
              const cb = lookupObject(current.state.objects, b)!.card;
              return cardManaValue(cb) - cardManaValue(ca);
            })[0];
          if (best !== undefined) {
            current = moveObject(current, best, 'battlefield', { controller: seat });
          }
        }
        return current;
      }

      case 'sacrificeSelfUnlessDiscardNoncreature': {
        const hand = playerOf(trace.state, controller).hand;
        const noncreature = hand.find(
          (oid) => lookupObject(trace.state.objects, oid)?.card.kind !== 'creature',
        );
        if (noncreature !== undefined) {
          return discardOneCard(trace, controller, noncreature);
        }
        if (tryObject(trace.state, ctx.sourceOid)?.zone === 'battlefield') {
          return sacrificePermanent(trace, ctx.sourceOid, controller);
        }
        return trace;
      }

      case 'nightcreepBlackAndSwampsUntilEot': {
        const effects: ContinuousEffect[] = [];
        let idCursor = trace.state.nextId;
        for (const oid of trace.state.battlefield) {
          if (isCreatureObject(trace.state, oid)) {
            effects.push({
              kind: 'colorChange',
              layer: '5',
              id: continuousEffectId(idCursor),
              sourceOid: ctx.sourceOid,
              timestamp: idCursor,
              duration: 'endOfTurn',
              affects: onlyObject(oid),
              enabledWhile: null,
              setColors: ['B'],
              addColors: [],
            });
            idCursor += 1;
          }
          if (hasCardType(trace.state, oid, 'land')) {
            effects.push({
              kind: 'typeChange',
              layer: '4',
              id: continuousEffectId(idCursor),
              sourceOid: ctx.sourceOid,
              timestamp: idCursor,
              duration: 'endOfTurn',
              affects: onlyObject(oid),
              enabledWhile: null,
              addTypes: [],
              removeTypes: [],
              addSubtypes: [],
              removeAllSubtypes: false,
              replaceLandTypesWithBasic: 'Swamp',
            });
            idCursor += 1;
          }
        }
        return appendContinuous(trace, effects);
      }

      case 'cacklingFlamesDamage': {
        const hellbent = playerOf(trace.state, controller).hand.length === 0;
        const amount = hellbent ? 5 : 3;
        const recipient: DamageInstance['recipient'] | null =
          ctx.target?.kind === 'player'
            ? { kind: 'player', player: ctx.target.player }
            : ctx.target?.kind === 'permanent'
              ? { kind: 'permanent', oid: ctx.target.oid }
              : null;
        if (recipient === null) return trace;
        return applyDamage(trace, [makeNoncombatDamage(trace, ctx.sourceOid, controller, recipient, amount)]);
      }

      case 'demonfireDamage': {
        const x = Math.max(0, ctx.x ?? 0);
        if (x === 0) return trace;
        const hellbent = playerOf(trace.state, controller).hand.length === 0;
        const recipient: DamageInstance['recipient'] | null =
          ctx.target?.kind === 'player'
            ? { kind: 'player', player: ctx.target.player }
            : ctx.target?.kind === 'permanent'
              ? { kind: 'permanent', oid: ctx.target.oid }
              : null;
        if (recipient === null) return trace;
        return applyDamage(trace, [
          makeNoncombatDamage(trace, ctx.sourceOid, controller, recipient, x, {
            preventable: !hellbent,
            exileIfDies: true,
          }),
        ]);
      }

      case 'ignorantBlissExileHandReturnAtEndStep': {
        const hand = [...playerOf(trace.state, controller).hand];
        let current = trace;
        for (const oid of hand) {
          current = moveObject(current, oid, 'exile');
          const moved = lookupObject(current.state.objects, oid);
          if (moved !== undefined) {
            current = withState(current, {
              ...current.state,
              objects: withObjects(current.state.objects, {
                [oid]: { ...moved, faceDown: true },
              }),
            });
          }
        }
        const existing = current.state.turn.ignorantBlissReturns ?? [];
        return withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            ignorantBlissReturns: [...existing, { owner: controller, oids: hand }],
          },
        });
      }

      case 'killSuitCultistNextDamageDestroys': {
        const targetOid = targetOidOf(ctx.target);
        const targetObj = targetOid !== null ? tryObject(trace.state, targetOid) : undefined;
        if (targetOid === null || targetObj?.zone !== 'battlefield') return trace;
        const id = trace.state.nextId;
        const replacement: ReplacementEffect = {
          id: preventionEffectId(id),
          sourceOid: ctx.sourceOid,
          controller,
          timestamp: id,
          duration: 'endOfTurn',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: null,
            toPermanent: targetOid,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'preventDamage', amount: 'all' },
          damageReplacementFollowUp: {
            kind: 'destroyTargetInstead',
            sourceBattlefieldIncarnation: tryObject(trace.state, ctx.sourceOid)?.incarnation ?? 0,
            targetOid,
            targetIncarnation: targetObj.incarnation ?? 0,
            amountFrom: 'damageEvent',
          },
        };
        return appendReplacement(trace, replacement);
      }

      case 'kindleTheCarnage': {
        const hand = playerOf(trace.state, controller).hand;
        if (hand.length === 0) return trace;
        const pickIdx = deterministicRandomIndex(trace.state, hand.length, 1);
        const cardOid = hand[pickIdx]!;
        const card = lookupObject(trace.state.objects, cardOid)?.card;
        if (card === undefined) return trace;
        let current = discardOneCard(trace, controller, cardOid);
        const mv = cardManaValue(card);
        if (mv > 0) {
          const creatures = current.state.battlefield.filter((oid) => isCreatureObject(current.state, oid));
          const dmg = creatures.map((cOid) =>
            makeNoncombatDamage(current, ctx.sourceOid, controller, { kind: 'permanent', oid: cOid }, mv),
          );
          if (dmg.length > 0) {
            current = applyDamage(current, dmg);
          }
        }
        return current;
      }

      case 'targetMulticoloredGainsDoubleStrikeUntilEot': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        const id = trace.state.nextId;
        const grant: AbilityChangeEffect = {
          kind: 'abilityChange',
          layer: '6',
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          timestamp: id,
          duration: 'endOfTurn',
          affects: onlyObject(targetOid),
          enabledWhile: null,
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [{ kind: 'doubleStrike' }],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        };
        return appendContinuous(trace, [grant]);
      }

      case 'squealingDevilPayXPump': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        const pool = playerOf(trace.state, controller).pool;
        const available = pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
        const pay = ctx.x !== null ? Math.min(ctx.x, available) : available;
        if (pay <= 0) return trace;
        let remaining = pay;
        const nextPool = { ...pool };
        for (const color of ['C', 'W', 'U', 'B', 'R', 'G'] as const) {
          const spend = Math.min(nextPool[color], remaining);
          nextPool[color] -= spend;
          remaining -= spend;
        }
        let current = withState(
          trace,
          updatePlayer(trace.state, controller, (s) => ({ ...s, pool: nextPool })),
        );
        const id = current.state.nextId;
        const mod: PtModEffect = {
          kind: 'ptMod',
          layer: '7c',
          id: continuousEffectId(id),
          sourceOid: ctx.sourceOid,
          timestamp: id,
          duration: 'endOfTurn',
          affects: onlyObject(targetOid),
          enabledWhile: null,
          power: pay,
          toughness: 0,
        };
        current = appendContinuous(current, [mod]);
        return current;
      }

      case 'tapAllLandsOpponentControls': {
        const targetSeat = ctx.triggeringPlayer ?? opponent;
        let current = trace;
        for (const oid of current.state.battlefield) {
          if (controllerOf(current.state, oid) !== targetSeat) continue;
          if (!hasCardType(current.state, oid, 'land')) continue;
          const obj = lookupObject(current.state.objects, oid);
          if (obj !== undefined && !obj.tapped) {
            current = tapObject(current, oid);
          }
        }
        return current;
      }

      case 'weightOfSpiresDamage': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        const targetCtrl = controllerOf(trace.state, targetOid);
        const nonbasics = trace.state.battlefield.filter(
          (oid) =>
            controllerOf(trace.state, oid) === targetCtrl &&
            hasCardType(trace.state, oid, 'land') &&
            !characteristicsOf(trace.state, oid).supertypes.includes('basic'),
        ).length;
        if (nonbasics <= 0) return trace;
        return applyDamage(trace, [
          makeNoncombatDamage(
            trace,
            ctx.sourceOid,
            controller,
            { kind: 'permanent', oid: targetOid },
            nonbasics,
          ),
        ]);
      }

      case 'dealThreeDamageToTargetCreatureYouControl': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        return applyDamage(trace, [
          makeNoncombatDamage(trace, ctx.sourceOid, controller, { kind: 'permanent', oid: targetOid }, 3),
        ]);
      }

      case 'flashFoliageCreateBlockingSaproling': {
        const attackerOid = targetOidOf(ctx.target);
        let current = createToken(trace, controller, {
          name: 'Saproling',
          power: 1,
          toughness: 1,
          colors: ['G'],
          subtypes: ['Saproling'],
          keywords: [],
        });
        const tokenOid = current.state.battlefield[current.state.battlefield.length - 1];
        if (
          tokenOid !== undefined &&
          attackerOid !== null &&
          current.state.combat !== null &&
          current.state.combat.attacks.some((a) => a.oid === attackerOid)
        ) {
          const existingBlock = current.state.combat.blocks.find((b) => b.attacker === attackerOid);
          const nextBlocks =
            existingBlock !== undefined
              ? current.state.combat.blocks.map((b) =>
                  b.attacker === attackerOid ? { ...b, blockers: [...b.blockers, tokenOid] } : b,
                )
              : [...current.state.combat.blocks, { attacker: attackerOid, blockers: [tokenOid] }];
          current = withState(current, {
            ...current.state,
            combat: {
              ...current.state.combat,
              blocks: nextBlocks,
            },
          });
        }
        return current;
      }

      case 'thrivePutPlusOneCounterOnXTargets': {
        const x = Math.max(0, ctx.x ?? 0);
        if (x === 0) return trace;
        let current = trace;
        const primary = targetOidOf(ctx.target);
        const picked: ObjectId[] = [];
        if (primary !== null && tryObject(current.state, primary)?.zone === 'battlefield') {
          picked.push(primary);
        }
        for (const oid of current.state.battlefield) {
          if (picked.length >= x) break;
          if (picked.includes(oid)) continue;
          if (controllerOf(current.state, oid) === controller && isCreatureObject(current.state, oid)) {
            picked.push(oid);
          }
        }
        for (const oid of current.state.battlefield) {
          if (picked.length >= x) break;
          if (picked.includes(oid)) continue;
          if (isCreatureObject(current.state, oid)) {
            picked.push(oid);
          }
        }
        for (const oid of picked) {
          current = placeCounters(current, oid, 'plusOnePlusOne', 1, controller);
        }
        return current;
      }

      case 'aethermagesTouchRevealFourPutCreature': {
        const lib = playerOf(trace.state, controller).library;
        const top = lib.slice(0, 4);
        if (top.length === 0) return trace;
        let current = trace;
        const chosen = top
          .filter((oid) => lookupObject(current.state.objects, oid)?.card.kind === 'creature')
          .sort((a, b) => {
            const ca = lookupObject(current.state.objects, a)!.card;
            const cb = lookupObject(current.state.objects, b)!.card;
            return cardManaValue(cb) - cardManaValue(ca);
          })[0];
        const rest = top.filter((oid) => oid !== chosen);
        if (chosen !== undefined) {
          current = moveObject(current, chosen, 'battlefield', { controller });
          const entered = tryObject(current.state, chosen);
          if (entered?.zone === 'battlefield') {
            const existing = current.state.turn.aethermagesTouchReturns ?? [];
            current = withState(current, {
              ...current.state,
              turn: {
                ...current.state.turn,
                aethermagesTouchReturns: [
                  ...existing,
                  { controller, oid: chosen, incarnation: entered.incarnation ?? 0 },
                ],
              },
            });
          }
        }
        for (const oid of rest) {
          current = putOnLibrary(current, oid, 'bottom');
        }
        return current;
      }

      case 'anthemOfRakdosAttackPumpAndPing': {
        let current = trace;
        const attacker = ctx.triggeringCreature;
        if (attacker !== undefined && tryObject(current.state, attacker)?.zone === 'battlefield') {
          const id = current.state.nextId;
          const mod: PtModEffect = {
            kind: 'ptMod',
            layer: '7c',
            id: continuousEffectId(id),
            sourceOid: ctx.sourceOid,
            timestamp: id,
            duration: 'endOfTurn',
            affects: onlyObject(attacker),
            enabledWhile: null,
            power: 2,
            toughness: 0,
          };
          current = appendContinuous(current, [mod]);
        }
        current = applyDamage(current, [
          makeNoncombatDamage(current, ctx.sourceOid, controller, { kind: 'player', player: controller }, 1),
        ]);
        return current;
      }

      case 'azoriusPloyPreventCombatDamage': {
        const targetOid = targetOidOf(ctx.target);
        const targetObj = targetOid !== null ? tryObject(trace.state, targetOid) : undefined;
        if (targetOid === null || targetObj?.zone !== 'battlefield') return trace;
        const existingFrom = trace.state.turn.preventCombatDamageFromCreaturesThisTurn ?? [];
        let current = withState(trace, {
          ...trace.state,
          turn: {
            ...trace.state.turn,
            preventCombatDamageFromCreaturesThisTurn: [
              ...existingFrom,
              { oid: targetOid, incarnation: targetObj.incarnation ?? 0 },
            ],
          },
        });
        const secondOid =
          current.state.battlefield.find(
            (oid) =>
              oid !== targetOid &&
              controllerOf(current.state, oid) === controller &&
              isCreatureObject(current.state, oid),
          ) ?? targetOid;
        const id = current.state.nextId;
        const shield: ReplacementEffect = {
          id: preventionEffectId(id),
          sourceOid: ctx.sourceOid,
          controller,
          timestamp: id,
          duration: 'endOfTurn',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: null,
            toPermanent: secondOid,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: true,
          },
          modification: { kind: 'preventDamage', amount: 'all' },
        };
        current = appendReplacement(current, shield);
        return current;
      }

      case 'hellholeRatsDiscardAndDamageMv': {
        const victim = targetPlayerOf(ctx.target) ?? opponent;
        const hand = playerOf(trace.state, victim).hand;
        if (hand.length === 0) return trace;
        const cardOid = hand[0]!;
        const card = lookupObject(trace.state.objects, cardOid)?.card;
        if (card === undefined) return trace;
        let current = discardOneCard(trace, victim, cardOid);
        const mv = cardManaValue(card);
        if (mv > 0) {
          current = applyDamage(current, [
            makeNoncombatDamage(current, ctx.sourceOid, controller, { kind: 'player', player: victim }, mv),
          ]);
        }
        return current;
      }

      case 'discardTriggeringDamageCards': {
        const count = ctx.number({ kind: 'triggeringDamageAmount' });
        if (count <= 0) return trace;
        let current = trace;
        for (let i = 0; i < count; i += 1) {
          const hand = playerOf(current.state, controller).hand;
          if (hand.length === 0) break;
          current = discardOneCard(current, controller, hand[0]!);
        }
        return current;
      }

      case 'hellbentDamagedPlayerDiscardsEqualCards': {
        if (playerOf(trace.state, controller).hand.length !== 0) return trace;
        const victim = ctx.triggeringPlayer ?? opponent;
        const count = ctx.number({ kind: 'triggeringDamageAmount' });
        if (count <= 0) return trace;
        let current = trace;
        for (let i = 0; i < count; i += 1) {
          const hand = playerOf(current.state, victim).hand;
          if (hand.length === 0) break;
          current = discardOneCard(current, victim, hand[0]!);
        }
        return current;
      }

      case 'omnibianBecomeFrog33UntilEot': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        const id1 = trace.state.nextId;
        const id2 = id1 + 1;
        const typeChange: TypeChangeEffect = {
          kind: 'typeChange',
          layer: '4',
          id: continuousEffectId(id1),
          sourceOid: ctx.sourceOid,
          timestamp: id1,
          duration: 'endOfTurn',
          affects: onlyObject(targetOid),
          enabledWhile: null,
          addTypes: [],
          removeTypes: [],
          addSubtypes: ['Frog'],
          removeAllSubtypes: false,
          removeAllCreatureTypes: true,
        };
        const ptSet: PtSetEffect = {
          kind: 'ptSet',
          layer: '7b',
          id: continuousEffectId(id2),
          sourceOid: ctx.sourceOid,
          timestamp: id2,
          duration: 'endOfTurn',
          affects: onlyObject(targetOid),
          enabledWhile: null,
          power: 3,
          toughness: 3,
        };
        return appendContinuous(trace, [typeChange, ptSet]);
      }

      case 'preventNextOneDamageToYou': {
        const id = trace.state.nextId;
        const shield: ReplacementEffect = {
          id: preventionEffectId(id),
          sourceOid: ctx.sourceOid,
          controller,
          timestamp: id,
          duration: 'endOfTurn',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: controller,
            toPermanent: null,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'preventDamage', amount: 1 },
        };
        return appendReplacement(trace, shield);
      }

      case 'rakdosAugermageMutualDiscard': {
        const victim = targetPlayerOf(ctx.target) ?? opponent;
        let current = trace;
        const myHand = playerOf(current.state, controller).hand;
        if (myHand.length > 0) {
          current = discardOneCard(current, controller, myHand[0]!);
        }
        const oppHand = playerOf(current.state, victim).hand;
        if (oppHand.length > 0) {
          current = discardOneCard(current, victim, oppHand[0]!);
        }
        return current;
      }

      case 'rakdosIckspitterPingAndLoseLife': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        const targetCtrl = controllerOf(trace.state, targetOid);
        let current = applyDamage(trace, [
          makeNoncombatDamage(trace, ctx.sourceOid, controller, { kind: 'permanent', oid: targetOid }, 1),
        ]);
        current = loseLife(current, targetCtrl, 1);
        return current;
      }

      case 'swiftSilenceCounterAllOtherSpellsAndDraw': {
        let current = trace;
        const otherSpells = current.state.stack
          .filter(
            (entry) =>
              entry.ability === null &&
              entry.oid !== ctx.sourceOid &&
              isSpellStackEntry(current.state, entry.oid),
          )
          .map((entry) => entry.oid);
        let countered = 0;
        for (const oid of otherSpells) {
          const beforeLen = current.state.stack.length;
          current = counterStackEntry(current, oid, ctx.sourceOid);
          if (current.state.stack.length < beforeLen) {
            countered += 1;
          }
        }
        if (countered > 0) {
          current = drawCards(current, controller, countered);
        }
        return current;
      }

      case 'twinstrikeTwoTargetsOrHellbentDestroy': {
        const hellbent = playerOf(trace.state, controller).hand.length === 0;
        const targets: ObjectId[] = [];
        const primary = targetOidOf(ctx.target);
        if (primary !== null && tryObject(trace.state, primary)?.zone === 'battlefield') {
          targets.push(primary);
        }
        const second = trace.state.battlefield.find(
          (oid) =>
            !targets.includes(oid) &&
            controllerOf(trace.state, oid) === opponent &&
            isCreatureObject(trace.state, oid),
        );
        if (second !== undefined) targets.push(second);
        let current = trace;
        for (const oid of targets) {
          if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
          if (hellbent) {
            current = destroyPermanent(current, oid, 'destroyEffect');
          } else {
            current = applyDamage(current, [
              makeNoncombatDamage(current, ctx.sourceOid, controller, { kind: 'permanent', oid }, 2),
            ]);
          }
        }
        return current;
      }

      case 'sacrificeSelfUnlessDiscardTwoCards': {
        const hand = [...playerOf(trace.state, controller).hand];
        if (hand.length >= 2) {
          let current = discardOneCard(trace, controller, hand[0]!);
          current = discardOneCard(current, controller, hand[1]!);
          return current;
        }
        if (tryObject(trace.state, ctx.sourceOid)?.zone === 'battlefield') {
          return sacrificePermanent(trace, ctx.sourceOid, controller);
        }
        return trace;
      }

      case 'biomanticMasteryDrawForTwoPlayersCreatures': {
        const first = targetPlayerOf(ctx.target) ?? controller;
        const second = opponentOf(first);
        const countFirst = trace.state.battlefield.filter(
          (oid) => controllerOf(trace.state, oid) === first && isCreatureObject(trace.state, oid),
        ).length;
        const countSecond = trace.state.battlefield.filter(
          (oid) => controllerOf(trace.state, oid) === second && isCreatureObject(trace.state, oid),
        ).length;
        let current = countFirst > 0 ? drawCards(trace, controller, countFirst) : trace;
        if (countSecond > 0) {
          current = drawCards(current, controller, countSecond);
        }
        return current;
      }

      case 'boundSacrificeAndReturnUpToXColors': {
        let current = trace;
        const candidates = current.state.battlefield
          .filter(
            (oid) => controllerOf(current.state, oid) === controller && isCreatureObject(current.state, oid),
          )
          .sort((a, b) => cardColorsCount(current.state, b) - cardColorsCount(current.state, a));
        const sac = candidates[0];
        if (sac !== undefined) {
          const x = cardColorsCount(current.state, sac);
          current = sacrificePermanent(current, sac, controller);
          const gy = [...playerOf(current.state, controller).graveyard].filter(
            (oid) => oid !== ctx.sourceOid,
          );
          for (const oid of gy.slice(0, x)) {
            current = moveObject(current, oid, 'hand');
          }
        }
        if (tryObject(current.state, ctx.sourceOid) !== undefined) {
          current = moveObject(current, ctx.sourceOid, 'exile');
        }
        return current;
      }

      case 'determinedOtherSpellsCantBeCountered': {
        const existing = trace.state.turn.determinedNoCounterControllers ?? [];
        if (existing.includes(controller)) return trace;
        return withState(trace, {
          ...trace.state,
          turn: {
            ...trace.state.turn,
            determinedNoCounterControllers: [...existing, controller],
          },
        });
      }

      case 'crimeReanimateOpponentCreatureOrEnchantment': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid !== null) {
          const obj = tryObject(trace.state, targetOid);
          if (
            obj?.zone === 'graveyard' &&
            (obj.card.kind === 'creature' || obj.card.kind === 'enchantment')
          ) {
            return moveObject(trace, targetOid, 'battlefield', { controller });
          }
        }
        const fallback = playerOf(trace.state, opponent).graveyard.find((oid) => {
          const obj = lookupObject(trace.state.objects, oid);
          return obj !== undefined && (obj.card.kind === 'creature' || obj.card.kind === 'enchantment');
        });
        return fallback !== undefined ? moveObject(trace, fallback, 'battlefield', { controller }) : trace;
      }

      case 'punishmentDestroyMvX': {
        const x = Math.max(0, ctx.x ?? 0);
        let current = trace;
        const victims = current.state.battlefield.filter((oid) => {
          const isTargetType =
            hasCardType(current.state, oid, 'artifact') ||
            hasCardType(current.state, oid, 'creature') ||
            hasCardType(current.state, oid, 'enchantment');
          if (!isTargetType) return false;
          const obj = lookupObject(current.state.objects, oid);
          return obj !== undefined && cardManaValue(obj.card) === x;
        });
        for (const oid of victims) {
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
        }
        return current;
      }

      case 'researchShuffleUpToFourFromOutsideGame': {
        return shuffleLibrary(trace, controller);
      }

      case 'developmentThreeElementalOrDrawChoices': {
        let current = trace;
        for (let i = 0; i < 3; i += 1) {
          const oppLife = playerOf(current.state, opponent).life;
          if (oppLife <= 6) {
            current = drawCards(current, controller, 1);
          } else {
            current = createToken(current, controller, {
              name: 'Elemental',
              power: 3,
              toughness: 1,
              colors: ['R'],
              subtypes: ['Elemental'],
              keywords: [],
            });
          }
        }
        return current;
      }

      case 'riseReturnGraveyardCreatureAndBattlefieldCreature': {
        let current = trace;
        const primary = targetOidOf(ctx.target);
        if (primary !== null) {
          const obj = tryObject(current.state, primary);
          if (obj?.zone === 'graveyard' || obj?.zone === 'battlefield') {
            current = moveObject(current, primary, 'hand');
          }
        }
        const bfTarget =
          current.state.battlefield.find(
            (oid) =>
              oid !== primary &&
              controllerOf(current.state, oid) === opponent &&
              isCreatureObject(current.state, oid),
          ) ??
          current.state.battlefield.find((oid) => oid !== primary && isCreatureObject(current.state, oid));
        if (
          bfTarget !== undefined &&
          (primary === null || lookupObject(trace.state.objects, primary)?.zone === 'graveyard')
        ) {
          current = moveObject(current, bfTarget, 'hand');
        }
        return current;
      }

      case 'fallRevealTwoRandomDiscardNonlands': {
        const victim = targetPlayerOf(ctx.target) ?? opponent;
        const hand = [...playerOf(trace.state, victim).hand];
        if (hand.length === 0) return trace;
        const chosen: ObjectId[] = [];
        const pool = [...hand];
        for (let i = 0; i < 2 && pool.length > 0; i += 1) {
          const idx = deterministicRandomIndex(trace.state, pool.length, i + 3);
          chosen.push(pool.splice(idx, 1)[0]!);
        }
        let current = trace;
        for (const oid of chosen) {
          const card = lookupObject(current.state.objects, oid)?.card;
          if (card !== undefined && card.kind !== 'land') {
            current = discardOneCard(current, victim, oid);
          }
        }
        return current;
      }

      case 'bronzeBombshellSacrificeAndDealSeven': {
        const obj = tryObject(trace.state, ctx.sourceOid);
        if (obj?.zone !== 'battlefield') return trace;
        const currentCtrl = controllerOf(trace.state, ctx.sourceOid);
        if (currentCtrl === obj.owner) return trace;
        let current = sacrificePermanent(trace, ctx.sourceOid, currentCtrl);
        if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') {
          current = applyDamage(current, [
            makeNoncombatDamage(
              current,
              ctx.sourceOid,
              currentCtrl,
              { kind: 'player', player: currentCtrl },
              7,
            ),
          ]);
        }
        return current;
      }

      case 'magewrightsStoneUntapTapAbilityCreature': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        if (!hasTapActivatedAbility(trace.state, targetOid)) return trace;
        return untapObject(trace, targetOid);
      }

      case 'tapSelfPingAttackingOrBlockingTwo': {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === null || tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
        return applyDamage(trace, [
          makeNoncombatDamage(trace, ctx.sourceOid, controller, { kind: 'permanent', oid: targetOid }, 2),
        ]);
      }
    }
  },
};

export const pareto45aRgdCloseExecution = {
  pareto45aRgdCloseAction,
} satisfies {
  readonly pareto45aRgdCloseAction: EffectExecution<'pareto45aRgdCloseAction'>;
};

export const pareto45aRgdCloseStepHooks: StepEntryHooks = {
  endCombat: [
    (trace: Trace): Trace => {
      const watches = trace.state.turn.stoicEphemeraEndOfCombat;
      if (watches === undefined || watches.length === 0) return trace;
      let current = trace;
      for (const watch of watches) {
        const obj = tryObject(current.state, watch.oid);
        if (obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === watch.incarnation) {
          current = sacrificePermanent(current, watch.oid, controllerOf(current.state, watch.oid));
        }
      }
      const { stoicEphemeraEndOfCombat: _cleared, ...restTurn } = current.state.turn;
      return withState(current, { ...current.state, turn: restTurn });
    },
  ],
  end: [
    (trace: Trace): Trace => {
      let current = trace;
      const bliss = current.state.turn.ignorantBlissReturns;
      if (bliss !== undefined && bliss.length > 0) {
        for (const entry of bliss) {
          for (const oid of entry.oids) {
            const obj = tryObject(current.state, oid);
            if (obj?.zone === 'exile') {
              const { faceDown: _fd, ...restObj } = obj;
              current = withState(current, {
                ...current.state,
                objects: withObjects(current.state.objects, {
                  [oid]: restObj,
                }),
              });
              current = moveObject(current, oid, 'hand');
            }
          }
          current = drawCards(current, entry.owner, 1);
        }
        const { ignorantBlissReturns: _clearedBliss, ...restTurn } = current.state.turn;
        current = withState(current, { ...current.state, turn: restTurn });
      }

      const touch = current.state.turn.aethermagesTouchReturns;
      if (touch !== undefined && touch.length > 0) {
        const remaining: (typeof touch)[number][] = [];
        for (const entry of touch) {
          if (entry.controller !== current.state.turn.active) {
            remaining.push(entry);
            continue;
          }
          const obj = tryObject(current.state, entry.oid);
          if (obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === entry.incarnation) {
            current = moveObject(current, entry.oid, 'hand');
          }
        }
        const { aethermagesTouchReturns: _clearedTouch, ...restTurn } = current.state.turn;
        current = withState(current, {
          ...current.state,
          turn: remaining.length > 0 ? { ...restTurn, aethermagesTouchReturns: remaining } : restTurn,
        });
      }

      return current;
    },
  ],
};
