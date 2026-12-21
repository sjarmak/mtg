/**
 * Kernel execution for Original Ravnica (`rav` Limited) closure mechanics.
 *
 * Implements all CR-accurate modes of:
 * - `pareto44aRavnicaAction` (Radiance spells, Boros Fury-Shield, Chant of Vitu-Ghazi,
 *   Festival of the Guildpact, Drake Familiar, Quickchange, Stasis Cell, Hex,
 *   Sadistic Augermage, Blockbuster, Coalhauler Swine, Flame Fusillade,
 *   Flash Conscription, Razia's Purification, Gaze of the Gorgon, Master Warcraft,
 *   Shadow of Doubt, Crown of Convergence, Cyclopean Snare, Plague Boiler, Voyager Staff)
 * - `pareto44aRavnicaStackAction` (Induce Paranoia, Reroute)
 */
import { cardManaValue, COLORS, ZERO_MANA_COST, type Color, type EffectOf } from '@mtg/dsl';
import { attachAuraTo, isLegalAuraHost } from '../attach';
import {
  counterCount,
  onlyObject,
  type AbilityChangeEffect,
  type ColorChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
} from '../continuous';
import { counterStackEntry } from '../counter';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { createRegenerationShield, destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasKeyword,
  isCreatureObject,
  powerOf,
} from '../layers';
import { lookupObject } from '../object-table';
import type { ReplacementEffect } from '../replacement-effects';
import type { GameState, StackEntry, Target } from '../state';
import type { Trace } from '../trace';
import { emit, playerOf, updatePlayer, withState } from '../trace';
import { millCards, moveObject, putOnLibrary, tapObject, tryObject, untapObject } from '../zones';

export function isActivatedAbilityStackEntry(state: GameState, entry: StackEntry): boolean {
  if (entry.ability === null) return false;
  const sourceCard = entry.sourceCard ?? lookupObject(state.objects, entry.ability.sourceOid)?.card;
  if (sourceCard === undefined || !('abilities' in sourceCard)) return false;
  return sourceCard.abilities[entry.ability.index]?.kind === 'activated';
}

function appendContinuous(trace: Trace, effects: readonly ContinuousEffect[]): Trace {
  if (effects.length === 0) return trace;
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + effects.length,
    continuous: [...trace.state.continuous, ...effects],
  });
}

function sharesColor(a: readonly Color[], b: readonly Color[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  return a.some((c) => b.includes(c));
}

function radianceCohort(
  trace: Trace,
  targetOid: ObjectId,
  cardType: 'creature' | 'enchantment',
): readonly ObjectId[] {
  const targetObj = tryObject(trace.state, targetOid);
  if (targetObj?.zone !== 'battlefield') return [];
  const targetColors = characteristicsOf(trace.state, targetOid).colors;
  const cohort: ObjectId[] = [targetOid];
  if (targetColors.length === 0) return cohort;
  for (const oid of trace.state.battlefield) {
    if (oid === targetOid) continue;
    if (!hasCardType(trace.state, oid, cardType)) continue;
    if (sharesColor(targetColors, characteristicsOf(trace.state, oid).colors)) {
      cohort.push(oid);
    }
  }
  return cohort;
}

function chooseUsefulColor(trace: Trace, controller: PlayerId, targetOid: ObjectId): Color {
  const targetCtrl = controllerOf(trace.state, targetOid);
  const opponent = opponentOf(controller);
  // If protecting our own creature, choose a color represented among opponent's permanents.
  if (targetCtrl === controller) {
    for (const oid of trace.state.battlefield) {
      if (controllerOf(trace.state, oid) !== opponent) continue;
      const colors = characteristicsOf(trace.state, oid).colors;
      if (colors.length > 0) return colors[0]!;
    }
  }
  const targetColors = characteristicsOf(trace.state, targetOid).colors;
  if (targetColors.length > 0) return targetColors[0]!;
  return 'W';
}

function makeNoncombatDamage(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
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
    preventable: true,
  };
}

function permanentKeepPriority(trace: Trace, oid: ObjectId): number {
  const chars = characteristicsOf(trace.state, oid);
  const obj = lookupObject(trace.state.objects, oid);
  const mv = obj !== undefined ? cardManaValue(obj.card) : 0;
  let score = mv * 10;
  if (chars.cardTypes.includes('planeswalker')) score += 45;
  if (chars.cardTypes.includes('creature')) score += 30 + chars.power * 3 + chars.toughness;
  if (chars.cardTypes.includes('land')) score += 25;
  if (chars.cardTypes.includes('enchantment') || chars.cardTypes.includes('artifact')) score += 20;
  return score;
}

const pareto44aRavnicaAction: EffectExecution<'pareto44aRavnicaAction'> = {
  recheck: 'printedMode',
  apply(effect: EffectOf<'pareto44aRavnicaAction'>, ctx) {
    let current = ctx.trace;
    switch (effect.mode) {
      case 'radianceProtectionFromChosenColor': {
        if (ctx.target?.kind !== 'permanent') return current;
        const cohort = radianceCohort(current, ctx.target.oid, 'creature');
        if (cohort.length === 0) return current;
        const chosenColor = chooseUsefulColor(current, ctx.controller, ctx.target.oid);
        const baseId = current.state.nextId;
        const effects: ContinuousEffect[] = cohort.map((oid, idx): AbilityChangeEffect => ({
          id: continuousEffectId(baseId + idx),
          timestamp: baseId + idx,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(oid),
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [{ kind: 'protection', quality: { kind: 'color', color: chosenColor } }],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        }));
        return appendContinuous(current, effects);
      }

      case 'borosFuryShield': {
        if (ctx.target?.kind !== 'permanent') return current;
        const targetObj = tryObject(current.state, ctx.target.oid);
        if (targetObj?.zone !== 'battlefield') return current;
        const targetPower = Math.max(0, powerOf(current.state, ctx.target.oid));
        const targetController = controllerOf(current.state, ctx.target.oid);
        const existing = current.state.turn.preventCombatDamageFromCreaturesThisTurn ?? [];
        current = withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            preventCombatDamageFromCreaturesThisTurn: [
              ...existing,
              { oid: ctx.target.oid, incarnation: targetObj.incarnation ?? 0 },
            ],
          },
        });
        const spentRed =
          lookupObject(current.state.objects, ctx.sourceOid)?.manaColorsSpent?.includes('R') === true;
        if (spentRed && targetPower > 0) {
          current = applyDamage(current, [
            makeNoncombatDamage(
              current,
              ctx.sourceOid,
              ctx.controller,
              { kind: 'player', player: targetController },
              targetPower,
            ),
          ]);
        }
        return current;
      }

      case 'preventAllCreatureDamageGainLife': {
        const existing = current.state.turn.preventAllCreatureDamageGainLifeThisTurn ?? [];
        return withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            preventAllCreatureDamageGainLifeThisTurn: [...existing, ctx.controller],
          },
        });
      }

      case 'preventNextXDamageToYou': {
        const amount = ctx.x ?? 0;
        if (amount <= 0) return current;
        const state = current.state;
        const shield: ReplacementEffect = {
          id: preventionEffectId(state.nextId),
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          timestamp: state.nextId,
          duration: 'endOfTurn',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: ctx.controller,
            toPermanent: null,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'preventDamage', amount },
        };
        return withState(current, {
          ...state,
          replacements: [...state.replacements, shield],
          nextId: state.nextId + 1,
        });
      }

      case 'radianceDestroyEnchantments': {
        if (ctx.target?.kind !== 'permanent') return current;
        const cohort = radianceCohort(current, ctx.target.oid, 'enchantment');
        for (const oid of cohort) {
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
        }
        return current;
      }

      case 'sacrificeSelfUnlessReturnEnchantment': {
        const enchantments = current.state.battlefield.filter((oid) =>
          hasCardType(current.state, oid, 'enchantment'),
        );
        if (enchantments.length === 0) {
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
          }
          return current;
        }
        // Prefer bouncing an opponent's enchantment, otherwise lowest-MV controlled enchantment.
        const opponentEnchantment = enchantments.find(
          (oid) => controllerOf(current.state, oid) !== ctx.controller,
        );
        const chosen = opponentEnchantment ?? enchantments[0]!;
        return moveObject(current, chosen, 'hand');
      }

      case 'becomeColorsOfChoiceUntilEot': {
        if (ctx.target?.kind !== 'permanent') return current;
        if (tryObject(current.state, ctx.target.oid)?.zone !== 'battlefield') return current;
        const currentColors = characteristicsOf(current.state, ctx.target.oid).colors;
        const nextColor: Color = COLORS.find((c) => !currentColors.includes(c)) ?? 'U';
        const id = current.state.nextId;
        const colorEffect: ColorChangeEffect = {
          id: continuousEffectId(id),
          timestamp: id,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(ctx.target.oid),
          enabledWhile: null,
          kind: 'colorChange',
          layer: '5',
          setColors: [nextColor],
          addColors: [],
        };
        return appendContinuous(current, [colorEffect]);
      }

      case 'attachThisAuraToTargetCreature': {
        if (ctx.target?.kind !== 'permanent') return current;
        const sourceObj = tryObject(current.state, ctx.sourceOid);
        if (sourceObj?.zone !== 'battlefield') return current;
        if (!isLegalAuraHost(current.state, sourceObj.card, ctx.target.oid)) return current;
        return attachAuraTo(current, ctx.sourceOid, ctx.target.oid);
      }

      case 'destroySixTargetCreatures': {
        const targets: readonly Target[] =
          ctx.multiTarget !== undefined ? ctx.multiTarget : ctx.target !== null ? [ctx.target] : [];
        for (const t of targets) {
          if (t.kind !== 'permanent') continue;
          if (
            tryObject(current.state, t.oid)?.zone === 'battlefield' &&
            isCreatureObject(current.state, t.oid)
          ) {
            current = destroyPermanent(current, t.oid, 'destroyEffect');
          }
        }
        return current;
      }

      case 'eachPlayerPutsCardFromHandOnTopOfLibrary': {
        const order: readonly PlayerId[] = [current.state.turn.active, opponentOf(current.state.turn.active)];
        for (const pid of order) {
          const hand = playerOf(current.state, pid).hand;
          const cardOid = hand[0];
          if (cardOid !== undefined) {
            current = putOnLibrary(current, cardOid, 'top');
          }
        }
        return current;
      }

      case 'dealDamageToEachTappedCreatureAndEachPlayer': {
        const amount = effect.amount ?? 3;
        const instances: DamageInstance[] = [];
        for (const oid of current.state.battlefield) {
          const obj = lookupObject(current.state.objects, oid);
          if (obj?.zone === 'battlefield' && obj.tapped && isCreatureObject(current.state, oid)) {
            instances.push(
              makeNoncombatDamage(current, ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, amount),
            );
          }
        }
        for (const pid of [0, 1] as const) {
          instances.push(
            makeNoncombatDamage(
              current,
              ctx.sourceOid,
              ctx.controller,
              { kind: 'player', player: pid },
              amount,
            ),
          );
        }
        return applyDamage(current, instances);
      }

      case 'dealTriggeringDamageToEachPlayer': {
        const amount = ctx.triggeringDamageAmount ?? 0;
        if (amount <= 0) return current;
        return applyDamage(current, [
          makeNoncombatDamage(current, ctx.sourceOid, ctx.controller, { kind: 'player', player: 0 }, amount),
          makeNoncombatDamage(current, ctx.sourceOid, ctx.controller, { kind: 'player', player: 1 }, amount),
        ]);
      }

      case 'permanentsYouControlGainTapPingUntilEot': {
        const controlled = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === ctx.controller,
        );
        if (controlled.length === 0) return current;
        const baseId = current.state.nextId;
        const effects: ContinuousEffect[] = controlled.map((oid, idx): AbilityChangeEffect => ({
          id: continuousEffectId(baseId + idx),
          timestamp: baseId + idx,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(oid),
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [
            {
              kind: 'activated',
              cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
              effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
            },
          ],
          prohibitActivation: false,
          removeAll: false,
        }));
        return appendContinuous(current, effects);
      }

      case 'flashConscription': {
        if (ctx.target?.kind !== 'permanent') return current;
        if (tryObject(current.state, ctx.target.oid)?.zone !== 'battlefield') return current;
        current = untapObject(current, ctx.target.oid);
        const spentWhite =
          lookupObject(current.state.objects, ctx.sourceOid)?.manaColorsSpent?.includes('W') === true;
        const baseId = current.state.nextId;
        const controlEffect: ControlEffect = {
          id: continuousEffectId(baseId),
          timestamp: baseId,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(ctx.target.oid),
          enabledWhile: null,
          kind: 'control',
          layer: '2',
          controller: ctx.controller,
        };
        const grantedCombatLifeTriggers = spentWhite
          ? [
              {
                kind: 'triggered' as const,
                condition: 'selfDealsCombatDamageToPlayer' as const,
                effects: [
                  {
                    kind: 'pareto44aRavnicaAction' as const,
                    mode: 'gainLifeEqualToTriggeringDamage' as const,
                    target: { kind: 'noTarget' as const },
                  },
                ],
              },
              {
                kind: 'triggered' as const,
                condition: 'selfDealsCombatDamageToCreature' as const,
                effects: [
                  {
                    kind: 'pareto44aRavnicaAction' as const,
                    mode: 'gainLifeEqualToTriggeringDamage' as const,
                    target: { kind: 'noTarget' as const },
                  },
                ],
              },
            ]
          : [];
        const abilityEffect: AbilityChangeEffect = {
          id: continuousEffectId(baseId + 1),
          timestamp: baseId + 1,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(ctx.target.oid),
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: ['haste'],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: grantedCombatLifeTriggers,
          prohibitActivation: false,
          removeAll: false,
        };
        return appendContinuous(current, [controlEffect, abilityEffect]);
      }

      case 'gainLifeEqualToTriggeringDamage': {
        const amount = ctx.triggeringDamageAmount ?? 0;
        if (amount <= 0) return current;
        return gainLife(current, ctx.controller, amount, false);
      }

      case 'radianceCantBlockUntilEot': {
        if (ctx.target?.kind !== 'permanent') return current;
        const cohort = radianceCohort(current, ctx.target.oid, 'creature');
        if (cohort.length === 0) return current;
        return withState(current, {
          ...current.state,
          turnCombatRules: [
            ...current.state.turnCombatRules,
            ...cohort.map((subject) => ({
              rule: 'cantBlockThisTurn' as const,
              sourceOid: ctx.sourceOid,
              subject,
            })),
          ],
        });
      }

      case 'radianceDamageAndGainLife': {
        if (ctx.target?.kind !== 'permanent') return current;
        const x = ctx.x ?? 0;
        if (x <= 0) return current;
        const cohort = radianceCohort(current, ctx.target.oid, 'creature');
        if (cohort.length === 0) return current;
        const eventMark = current.events.length;
        const instances = cohort.map((oid) =>
          makeNoncombatDamage(current, ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, x),
        );
        current = applyDamage(current, instances);
        let totalDealt = 0;
        for (let i = eventMark; i < current.events.length; i += 1) {
          const ev = current.events[i];
          if (ev?.type === 'damageDealt' && ev.sourceOid === ctx.sourceOid) {
            totalDealt += ev.amount;
          }
        }
        if (totalDealt > 0) {
          current = gainLife(current, ctx.controller, totalDealt, false);
        }
        return current;
      }

      case 'eachPlayerKeepsThreePermanentsSacrificesRest': {
        const order: readonly PlayerId[] = [current.state.turn.active, opponentOf(current.state.turn.active)];
        const toSacrifice: { readonly oid: ObjectId; readonly player: PlayerId }[] = [];
        for (const pid of order) {
          const owned = current.state.battlefield.filter((oid) => controllerOf(current.state, oid) === pid);
          if (owned.length <= 3) continue;
          const ranked = [...owned].sort(
            (a, b) => permanentKeepPriority(current, b) - permanentKeepPriority(current, a),
          );
          const kept = new Set(ranked.slice(0, 3));
          for (const oid of owned) {
            if (!kept.has(oid)) toSacrifice.push({ oid, player: pid });
          }
        }
        for (const entry of toSacrifice) {
          if (tryObject(current.state, entry.oid)?.zone === 'battlefield') {
            current = sacrificePermanent(current, entry.oid, entry.player);
          }
        }
        return current;
      }

      case 'gazeOfTheGorgon': {
        if (ctx.target?.kind !== 'permanent') return current;
        const targetObj = tryObject(current.state, ctx.target.oid);
        if (targetObj?.zone !== 'battlefield') return current;
        current = createRegenerationShield(current, ctx.target.oid, ctx.controller);
        const existing = current.state.turn.gazeOfTheGorgonEndOfCombat ?? [];
        return withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            gazeOfTheGorgonEndOfCombat: [
              ...existing,
              { oid: ctx.target.oid, incarnation: targetObj.incarnation ?? 0 },
            ],
          },
        });
      }

      case 'masterWarcraft': {
        return withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            attackDeclarationAuthority: ctx.controller,
            blockDeclarationAuthority: ctx.controller,
          },
        });
      }

      case 'playersCantSearchLibrariesThisTurn': {
        return withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            playersCantSearchLibrariesThisTurn: true,
          },
        });
      }

      case 'putTopLibraryCardOnBottom': {
        const lib = playerOf(current.state, ctx.controller).library;
        if (lib.length <= 1) return current;
        const reordered = [...lib.slice(1), lib[0]!];
        return withState(
          current,
          updatePlayer(current.state, ctx.controller, (seat) => ({ ...seat, library: reordered })),
        );
      }

      case 'tapTargetCreatureThenReturnSelfToHand': {
        if (
          ctx.target?.kind === 'permanent' &&
          tryObject(current.state, ctx.target.oid)?.zone === 'battlefield'
        ) {
          current = tapObject(current, ctx.target.oid);
        }
        if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
          current = moveObject(current, ctx.sourceOid, 'hand');
        }
        return current;
      }

      case 'putOrRemovePlagueCounterOnSelf': {
        const src = tryObject(current.state, ctx.sourceOid);
        if (src?.zone !== 'battlefield') return current;
        const currentPlague = counterCount(src.counters, 'plague');
        const myNonlands = current.state.battlefield.filter(
          (oid) =>
            oid !== ctx.sourceOid &&
            controllerOf(current.state, oid) === ctx.controller &&
            !hasCardType(current.state, oid, 'land'),
        ).length;
        const oppNonlands = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) !== ctx.controller && !hasCardType(current.state, oid, 'land'),
        ).length;
        if (currentPlague >= 1 && myNonlands > oppNonlands) {
          return removeCounters(current, ctx.sourceOid, 'plague', 1).trace;
        }
        return placeCounters(current, ctx.sourceOid, 'plague', 1, ctx.controller);
      }

      case 'plagueBoilerSacrificeAndDestroyNonlands': {
        const src = tryObject(current.state, ctx.sourceOid);
        if (src?.zone !== 'battlefield') return current;
        current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') return current;
        const nonlands = current.state.battlefield.filter((oid) => !hasCardType(current.state, oid, 'land'));
        for (const oid of nonlands) {
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
        }
        return current;
      }

      case 'exileTargetCreatureReturnAtNextEndStep': {
        if (ctx.target?.kind !== 'permanent') return current;
        const targetOid = ctx.target.oid;
        if (tryObject(current.state, targetOid)?.zone !== 'battlefield') return current;
        const srcObj = lookupObject(current.state.objects, ctx.sourceOid);
        const sourceCard = srcObj?.card ?? ctx.delayedSourceCard;
        if (sourceCard === undefined) return current;
        current = moveObject(current, targetOid, 'exile');
        const exiled = tryObject(current.state, targetOid);
        if (exiled?.zone !== 'exile') return current;
        const existing = current.state.delayedZoneChanges ?? [];
        return withState(current, {
          ...current.state,
          nextId: current.state.nextId + 1,
          delayedZoneChanges: [
            ...existing,
            {
              id: current.state.nextId,
              sourceOid: ctx.sourceOid,
              sourceCard,
              sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
              controller: ctx.controller,
              targetOid,
              targetIncarnation: exiled.incarnation ?? 0,
              dueTurn: current.state.turn.number,
              from: 'exile',
              destination: 'battlefield',
              tapped: false,
              under: 'owner',
            },
          ],
        });
      }
      case 'induceParanoia': {
        if (ctx.target?.kind !== 'spell') return current;
        const stackOid = ctx.target.oid;
        const entry = current.state.stack.find((e) => e.oid === stackOid && e.ability === null);
        if (entry === undefined) return current;
        const targetController = entry.controller;
        const spellCard = entry.sourceCard ?? lookupObject(current.state.objects, stackOid)?.card;
        const targetMv = spellCard !== undefined ? cardManaValue(spellCard) : 0;
        current = counterStackEntry(current, stackOid, ctx.sourceOid);
        const spentBlack =
          lookupObject(current.state.objects, ctx.sourceOid)?.manaColorsSpent?.includes('B') === true;
        if (spentBlack && targetMv > 0) {
          current = millCards(current, targetController, targetMv);
        }
        return current;
      }

      case 'rerouteActivatedAbility': {
        if (ctx.target?.kind !== 'spell') return current;
        const stackOid = ctx.target.oid;
        const entry = current.state.stack.find(
          (e) => e.oid === stackOid && isActivatedAbilityStackEntry(current.state, e),
        );
        if (entry === undefined) return current;
        const nonNullSlots = entry.targets
          .map((t, i) => ({ t, i }))
          .filter((slot): slot is { t: Target; i: number } => slot.t !== null);
        if (nonNullSlots.length !== 1) return current;
        const { t: oldTarget, i: slotIdx } = nonNullSlots[0]!;
        let newTarget: Target = oldTarget;
        if (oldTarget.kind === 'player') {
          newTarget = { kind: 'player', player: opponentOf(oldTarget.player) };
        } else if (oldTarget.kind === 'permanent') {
          const oldIsCreature = isCreatureObject(current.state, oldTarget.oid);
          const alt = current.state.battlefield.find(
            (oid) => oid !== oldTarget.oid && (oldIsCreature ? isCreatureObject(current.state, oid) : true),
          );
          if (alt !== undefined) newTarget = { kind: 'permanent', oid: alt };
        }
        if (newTarget === oldTarget) return current;
        const nextTargets = entry.targets.map((t, i) => (i === slotIdx ? newTarget : t));
        const updated = withState(current, {
          ...current.state,
          stack: current.state.stack.map((e) =>
            e.oid === stackOid && e.ability !== null ? { ...e, targets: nextTargets } : e,
          ),
        });
        return emit(updated, {
          type: 'spellTargetsChanged',
          player: ctx.controller,
          oid: stackOid,
          targets: nextTargets.filter((t): t is Target => t !== null),
        });
      }
    }
  },
};

import type { StepEntryHooks } from './step-hooks';

export const pareto44aRavnicaRgdExecution = {
  pareto44aRavnicaAction,
} satisfies {
  readonly pareto44aRavnicaAction: EffectExecution<'pareto44aRavnicaAction'>;
};

/** End-of-combat delayed destruction for Gaze of the Gorgon. */
export const pareto44aRavnicaRgdStepHooks: StepEntryHooks = {
  endCombat: [
    (trace: Trace): Trace => {
      const watched = trace.state.turn.gazeOfTheGorgonEndOfCombat;
      if (watched === undefined || watched.length === 0) return trace;
      const pairs = trace.state.turn.blockedPairsThisTurn ?? [];
      const toDestroy = new Set<ObjectId>();
      for (const entry of watched) {
        for (const pair of pairs) {
          if (pair.attackerOid === entry.oid && pair.attackerIncarnation === entry.incarnation) {
            toDestroy.add(pair.blockerOid);
          } else if (pair.blockerOid === entry.oid && pair.blockerIncarnation === entry.incarnation) {
            toDestroy.add(pair.attackerOid);
          }
        }
      }
      const { gazeOfTheGorgonEndOfCombat: _cleared, ...restTurn } = trace.state.turn;
      let current = withState(trace, { ...trace.state, turn: restTurn });
      for (const oid of toDestroy) {
        if (tryObject(current.state, oid)?.zone === 'battlefield' && isCreatureObject(current.state, oid)) {
          current = destroyPermanent(current, oid, 'destroyEffect');
        }
      }
      return current;
    },
  ],
};
