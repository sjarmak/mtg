/**
 * Damage application, shared by spells and combat.
 *
 * Damage inside one combat damage step is simultaneous (CR 510.2), so callers
 * build every instance first and hand the whole batch over here. Lifelink is
 * applied with the damage (CR 702.15b) and deathtouch only *marks* the damage —
 * the kill is a state-based action, which is what makes deathtouch interact
 * correctly with trample and first strike.
 */
import {
  cardManaValue,
  hasTransformBackFace,
  isAuraCard,
  isDamagePreventionStaticModification,
  modalBackFaceOf,
} from '@mtg/dsl';
import type { ObjectId, PlayerId } from './ids';
import type { GameEvent } from './events';
import { staticPlayerRuleApplies, staticPlayerRuleInstances } from './player-rules';
import {
  affectedPlayerFor,
  applyReplacements,
  consumeReplacementEffect,
  earliestTimestamp,
  type ReplacementOutcome,
} from './replacement';
import type {
  DamageRecipient,
  ReplaceableEvent,
  ReplaceableEventKind,
  ReplacementEffect,
} from './replacement-effects';
import { triggerMatches } from './replacement-effects';
import type { GameState, PendingDamagePrevention } from './state';
import type { DamageBatchEntry, Trace } from './trace';
import { emit, playerOf, updatePlayer, withState } from './trace';
import {
  battlefieldObjects,
  createToken,
  drawCards,
  getObject,
  isOnBattlefield,
  moveObject,
  tryObject,
} from './zones';
import { hasAuraModification } from './attach';
import { opponentOf } from './ids';
import {
  canDamageBePrevented as canDamageBePreventedByRule,
  hasOtherCreatureDamageToCountersRule,
  hasSpellDamageToOpponentTokensRule,
  preventsCombatDamageToAttackingCreatures,
  preventsNoncombatDamageToPlayerWithLifeGain,
} from './game-rules';
import { counterCount, setCounterCount } from './continuous';
import { recordLifeGainedThisTurn, recordLifeLostThisTurn } from './life-history';
import { placeCounters, removeCounters } from './counters';
import { givePlayerCounters } from './player-counters';
import { totalToxicOf } from './families/pareto24c-keywords';
import { becomeMonarch } from './monarch';
import { isRingBearer, ringTierOf } from './ring';
import {
  abilitiesOf,
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasKeyword,
  hasKeywordAbility,
  hasSubtype,
  isCreatureObject,
} from './layers';
import { isPlayerProtectedFrom, isProtectedFrom } from './keyword-abilities';
import {
  canDamageBePrevented,
  canPlayerGainLife,
  hellbentDoubleDamageCount,
  opponentLifeGainBecomesLifeLoss,
  spellOrAbilityLifegainBecomesLifeLoss,
} from './game-rules';
import { removeDefenseCounters } from './siege';
import type {
  DamageInstance,
  DamagePreventionAllocation,
  DamagePreventionPlan,
  DamagePreventionSource,
} from './damage-types';
import { liveStaticAbilityAffects } from './live-static';
import { lookupObject, withObjects } from './object-table';

export type { DamageInstance, DamageRecipient };

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function recipientKey(recipient: DamageRecipient): string {
  return recipient.kind === 'player' ? `player:${String(recipient.player)}` : `permanent:${recipient.oid}`;
}

function damageInstanceKey(instance: DamageInstance): string {
  return [
    instance.sourceOid,
    String(instance.sourceIncarnation),
    recipientKey(instance.recipient),
    String(instance.controller),
    String(instance.amount),
    instance.deathtouch ? '1' : '0',
    instance.lifelink ? '1' : '0',
    instance.combat ? '1' : '0',
    instance.preventable ? '1' : '0',
    instance.exileDamagedCreatureIfItWouldDieThisTurn === true ? '1' : '0',
    instance.sourceCard?.id ?? '',
    ...(instance.infect === true ? ['infect'] : []),
    ...(instance.wither === true ? ['wither'] : []),
  ].join('|');
}

/** Stamps legacy inputs without changing simultaneous-event observation order. */
function additiveDamageBonusFor(state: GameState, instance: DamageInstance): number {
  if (instance.amount <= 0) return 0;
  const source = lookupObject(state.objects, instance.sourceOid);
  const sourceColors =
    source?.zone === 'battlefield'
      ? characteristicsOf(state, source.oid).colors
      : (instance.sourceCard?.colors ?? source?.faceCard?.colors ?? source?.card.colors ?? []);
  let bonus = 0;
  for (const permanent of battlefieldObjects(state)) {
    if (controllerOf(state, permanent.oid) !== instance.controller) continue;
    for (const ability of abilitiesOf(state, permanent.oid)) {
      if (ability.kind !== 'static' || ability.modification.kind !== 'addDamageFromControlledSources')
        continue;
      if (ability.modification.amount === undefined) continue;
      if (ability.modification.excludeSelf === true && permanent.oid === instance.sourceOid) continue;
      if (ability.modification.color !== undefined && !sourceColors.includes(ability.modification.color))
        continue;
      bonus += ability.modification.amount;
    }
  }
  return bonus;
}

function normalizedDamageInstances(
  state: GameState,
  instances: readonly DamageInstance[],
): readonly DamageInstance[] {
  return instances.map((instance) => {
    const source = lookupObject(state.objects, instance.sourceOid);
    const currentIncarnation = source?.incarnation ?? 0;
    const sourceIncarnation = instance.sourceIncarnation ?? currentIncarnation;
    const infect =
      source?.zone === 'battlefield' && currentIncarnation === sourceIncarnation
        ? hasKeywordAbility(state, source.oid, 'infect')
        : source?.lastKnownSourceCharacteristics !== undefined && currentIncarnation === sourceIncarnation + 1
          ? source.lastKnownSourceCharacteristics.infect === true
          : instance.sourceCard?.keywordAbilities?.some(({ kind }) => kind === 'infect') === true;
    const wither =
      source?.zone === 'battlefield' && currentIncarnation === sourceIncarnation
        ? hasKeywordAbility(state, source.oid, 'wither')
        : source?.lastKnownSourceCharacteristics !== undefined && currentIncarnation === sourceIncarnation + 1
          ? source.lastKnownSourceCharacteristics.wither === true
          : instance.sourceCard?.keywordAbilities?.some(({ kind }) => kind === 'wither') === true;
    let amount = instance.amount + additiveDamageBonusFor(state, instance);
    const bonuses = state.turn.damageBonusByColor;
    if (amount > 0 && bonuses !== undefined && bonuses.length > 0) {
      const sourceColors =
        source?.zone === 'battlefield' && currentIncarnation === sourceIncarnation
          ? characteristicsOf(state, source.oid).colors
          : source?.lastKnownSourceCharacteristics !== undefined &&
              currentIncarnation === sourceIncarnation + 1
            ? source.lastKnownSourceCharacteristics.colors
            : (instance.sourceCard?.colors ?? source?.card.colors ?? []);
      for (const bonus of bonuses) {
        if (bonus.controller === instance.controller && sourceColors.includes(bonus.color)) {
          amount += bonus.amount;
        }
      }
    }
    const exileIfDiesFromStatic =
      instance.exileDamagedCreatureIfItWouldDieThisTurn === true ||
      (source?.zone === 'battlefield' &&
        currentIncarnation === sourceIncarnation &&
        abilitiesOf(state, source.oid).some(
          (ability) =>
            ability.kind === 'static' && ability.modification.kind === 'creaturesDamagedBySelfExileIfDie',
        ));
    return {
      ...instance,
      amount,
      sourceIncarnation,
      ...(infect ? { infect: true as const } : {}),
      ...(wither ? { wither: true as const } : {}),
      ...(exileIfDiesFromStatic ? { exileDamagedCreatureIfItWouldDieThisTurn: true as const } : {}),
    };
  });
}

/** A batch entering a decision has one canonical spelling independent of caller order. */
function canonicalDamageInstances(instances: readonly DamageInstance[]): readonly DamageInstance[] {
  return [...instances]
    .filter((instance) => instance.amount > 0)
    .sort((left, right) => compareText(damageInstanceKey(left), damageInstanceKey(right)));
}

function markPermanent(
  state: GameState,
  oid: ObjectId,
  amount: number,
  deathtouch: boolean,
  infect: boolean,
): { readonly state: GameState; readonly battleDefeated: boolean } {
  const isCreature = isCreatureObject(state, oid);
  const isPlaneswalker = hasCardType(state, oid, 'planeswalker');
  const isBattle = hasCardType(state, oid, 'battle');
  const removed = isBattle ? removeDefenseCounters(state, oid, amount) : { state, defeated: false };
  const current = getObject(removed.state, oid);
  const counters = isPlaneswalker
    ? setCounterCount(current.counters, 'loyalty', counterCount(current.counters, 'loyalty') - amount)
    : current.counters;
  return {
    battleDefeated: removed.defeated,
    state: {
      ...removed.state,
      objects: withObjects(removed.state.objects, {
        [oid]: {
          ...current,
          damage: isCreature && !infect ? current.damage + amount : current.damage,
          deathtouched: current.deathtouched || (isCreature && deathtouch && amount > 0),
          counters,
        },
      }),
    },
  };
}

/**
 * Records that replacement effects rewrote an event. Without this the log shows
 * the *outcome* with no trace of the rewrite, which is exactly the divergence a
 * parity run against another engine would be unable to explain.
 */
export function noteReplacements(
  trace: Trace,
  appliedIds: readonly string[],
  event: ReplaceableEventKind,
): Trace {
  let current = trace;
  for (const id of appliedIds) {
    current = emit(current, { type: 'replacementApplied', id, event });
  }
  return current;
}

function loseLife(trace: Trace, player: PlayerId, amount: number): Trace {
  if (
    staticPlayerRuleApplies(trace.state, player, 'lifeTotalCantChange') ||
    trace.state.teferisProtectionUntilNextTurn?.includes(player) === true
  )
    return trace;
  const state = recordLifeLostThisTurn(
    updatePlayer(trace.state, player, (seat) => ({ ...seat, life: seat.life - amount })),
    player,
    amount,
  );
  return emit(withState(trace, state), {
    type: 'lifeChanged',
    player,
    delta: -amount,
    life: state.players[player].life,
    reason: 'damage',
  });
}

/**
 * Life gain runs through the replacement pipeline (CR 614): "if you would gain
 * life, gain twice that much" is a replacement effect, not a trigger.
 */
export function gainLife(trace: Trace, player: PlayerId, amount: number, lifelink: boolean): Trace {
  if (amount <= 0) return trace;
  if (!canPlayerGainLife(trace.state, player)) return trace;
  if (
    staticPlayerRuleApplies(trace.state, player, 'lifeTotalCantChange') ||
    trace.state.teferisProtectionUntilNextTurn?.includes(player) === true
  )
    return trace;
  const outcome = applyReplacements(trace.state, { kind: 'lifeGain', player, amount });
  const withEffects = noteReplacements(
    withState(trace, { ...trace.state, replacements: outcome.replacements }),
    outcome.appliedIds,
    'lifeGain',
  );
  const replaced = outcome.event;
  if (replaced === null || replaced.kind !== 'lifeGain' || replaced.amount <= 0) return withEffects;
  if (
    opponentLifeGainBecomesLifeLoss(withEffects.state, player) ||
    (!lifelink && spellOrAbilityLifegainBecomesLifeLoss(withEffects.state))
  ) {
    const lost = recordLifeLostThisTurn(
      updatePlayer(withEffects.state, player, (seat) => ({
        ...seat,
        life: seat.life - replaced.amount,
      })),
      player,
      replaced.amount,
    );
    return emit(withState(withEffects, lost), {
      type: 'lifeChanged',
      player,
      delta: -replaced.amount,
      life: lost.players[player].life,
      reason: 'lifeLoss',
    });
  }
  const baseState = recordLifeGainedThisTurn(
    updatePlayer(withEffects.state, player, (seat) => ({
      ...seat,
      life: seat.life + replaced.amount,
    })),
    player,
    replaced.amount,
  );
  const gained = baseState.turn.playersWhoGainedLifeThisTurn ?? [];
  const state = gained.includes(player)
    ? baseState
    : {
        ...baseState,
        turn: { ...baseState.turn, playersWhoGainedLifeThisTurn: [...gained, player] },
      };
  return emit(withState(withEffects, state), {
    type: 'lifeChanged',
    player,
    delta: replaced.amount,
    life: state.players[player].life,
    reason: lifelink ? 'lifelink' : 'gainLife',
  });
}

function sourceDamageCantBePrevented(state: GameState, instance: DamageInstance): boolean {
  if (
    instance.combat &&
    staticPlayerRuleApplies(state, instance.controller, 'combatDamageByCreaturesYouControlCantBePrevented')
  ) {
    return true;
  }
  const source = tryObject(state, instance.sourceOid);
  if (source?.zone !== 'battlefield') return false;
  return abilitiesOf(state, instance.sourceOid).some(
    (ability) => ability.kind === 'static' && ability.modification.kind === 'selfDamageCantBePrevented',
  );
}

/** One damage instance, after CR 614/615 have had their say. */
function damageEventFor(state: GameState, instance: DamageInstance): ReplaceableEvent {
  const doubleCount =
    (state.turn.doubleDamageFromPlayerThisTurn ?? []).filter((p) => p === instance.controller).length +
    (state.turn.doubleDamageControllersThisTurn ?? []).filter((c) => c === instance.controller).length;
  const preventable =
    instance.preventable && canDamageBePrevented(state) && !sourceDamageCantBePrevented(state, instance);
  let amount = doubleCount > 0 ? instance.amount * 2 ** doubleCount : instance.amount;
  if (preventable && amount > 0) {
    if (instance.recipient.kind === 'player' && instance.recipient.player !== instance.controller) {
      const preventCount = staticPlayerRuleInstances(
        state,
        instance.recipient.player,
        'preventOneDamageFromOpponentSourcesToYou',
      ).length;
      amount = Math.max(0, amount - preventCount);
    } else if (
      instance.recipient.kind === 'permanent' &&
      hasCardType(state, instance.recipient.oid, 'planeswalker')
    ) {
      const pwController = controllerOf(state, instance.recipient.oid);
      const preventCount = staticPlayerRuleInstances(
        state,
        pwController,
        'preventOneDamageToControlledPlaneswalkers',
      ).length;
      amount = Math.max(0, amount - preventCount);
    }
    if (
      amount > 1 &&
      instance.recipient.kind === 'permanent' &&
      hasSubtype(state, instance.recipient.oid, 'Dinosaur')
    ) {
      const recipientOid = instance.recipient.oid;
      if (
        staticPlayerRuleInstances(
          state,
          controllerOf(state, recipientOid),
          'preventAllButOneDamageToOtherDinosaurs',
        ).some((inst) => inst.sourceOid !== recipientOid)
      ) {
        amount = 1;
      }
    }
  }
  return {
    kind: 'damage',
    sourceOid: instance.sourceOid,
    sourceIncarnation:
      instance.sourceIncarnation ?? lookupObject(state.objects, instance.sourceOid)?.incarnation ?? 0,
    controller: instance.controller,
    recipient: instance.recipient,
    amount,
    deathtouch: instance.deathtouch,
    lifelink: instance.lifelink,
    ...(instance.infect === true ? { infect: true } : {}),
    ...(instance.wither === true ? { wither: true } : {}),
    combat: instance.combat,
    preventable,
    ...(instance.exileDamagedCreatureIfItWouldDieThisTurn === undefined
      ? {}
      : { exileDamagedCreatureIfItWouldDieThisTurn: instance.exileDamagedCreatureIfItWouldDieThisTurn }),
    ...(instance.sourceCard === undefined ? {} : { sourceCard: instance.sourceCard }),
  };
}

/** Applies the non-prevention instruction attached to one damage replacement. */
function applyDamageReplacementFollowUp(trace: Trace, effect: ReplacementEffect, amount: number): Trace {
  const followUp = effect.damageReplacementFollowUp;
  if (followUp === undefined || amount <= 0) return trace;
  const source = tryObject(trace.state, effect.sourceOid);
  const sameLiveIncarnation =
    source?.zone === 'battlefield' && (source.incarnation ?? 0) === followUp.sourceBattlefieldIncarnation;
  if (followUp.kind === 'removeCounters') {
    return sameLiveIncarnation
      ? removeCounters(trace, effect.sourceOid, followUp.counter, amount).trace
      : trace;
  }
  if (followUp.kind === 'putMinusOneCounters') {
    return sameLiveIncarnation
      ? placeCounters(trace, effect.sourceOid, 'minusOneMinusOne', amount, effect.controller)
      : trace;
  }
  if (followUp.kind === 'exileTopLibrary') {
    if (!sameLiveIncarnation) return trace;
    const owner = controllerOf(trace.state, effect.sourceOid);
    const toExile = trace.state.players[owner].library.slice(0, amount);
    return toExile.reduce((current, oid) => moveObject(current, oid, 'exile'), trace);
  }
  if (followUp.kind === 'putPlusOneCountersOnTarget') {
    const target = tryObject(trace.state, followUp.targetOid);
    if (target?.zone !== 'battlefield' || (target.incarnation ?? 0) !== followUp.targetIncarnation) {
      return trace;
    }
    return placeCounters(trace, followUp.targetOid, 'plusOnePlusOne', amount, effect.controller);
  }
  if (followUp.kind === 'destroyTargetInstead') {
    const target = tryObject(trace.state, followUp.targetOid);
    if (target?.zone !== 'battlefield' || (target.incarnation ?? 0) !== followUp.targetIncarnation) {
      return trace;
    }
    if (hasKeywordAbility(trace.state, followUp.targetOid, 'indestructible')) return trace;
    return moveObject(trace, followUp.targetOid, 'graveyard');
  }
  if (followUp.target.kind === 'permanent') {
    const target = tryObject(trace.state, followUp.target.oid);
    if (
      !('targetBattlefieldIncarnation' in followUp) ||
      target?.zone !== 'battlefield' ||
      (target.incarnation ?? 0) !== followUp.targetBattlefieldIncarnation
    )
      return trace;
  }
  const damage: DamageInstance = {
    sourceOid: effect.sourceOid,
    sourceIncarnation: followUp.sourceBattlefieldIncarnation,
    controller: effect.controller,
    recipient: followUp.target,
    amount,
    deathtouch: sameLiveIncarnation && hasKeyword(trace.state, effect.sourceOid, 'deathtouch'),
    lifelink: sameLiveIncarnation && hasKeyword(trace.state, effect.sourceOid, 'lifelink'),
    combat: false,
    preventable: true,
  };
  return applyDamage(trace, [damage]);
}

/** Protection is an event-local blanket shield, rebuilt against each recipient. */
function protectionEffectsFor(state: GameState, instance: DamageInstance): readonly ReplacementEffect[] {
  const protectedPlayers = ([0, 1] as const).filter((player) =>
    isPlayerProtectedFrom(state, player, instance.sourceCard ?? instance.sourceOid),
  );
  const playerShields = protectedPlayers.map((player, index): ReplacementEffect => ({
    id: `protection:${instance.sourceOid}:player:${player}`,
    sourceOid: instance.sourceOid,
    controller: player,
    timestamp: Number.MAX_SAFE_INTEGER - index,
    duration: 'permanent',
    selfReplacement: false,
    trigger: {
      kind: 'damage',
      toPlayer: player,
      toPermanent: null,
      toController: null,
      toPermanentCardType: null,
      fromSource: instance.sourceOid,
      fromSpellSource: null,
      combatOnly: false,
    },
    modification: { kind: 'preventDamage', amount: 'all' },
  }));
  const permanentShields = battlefieldObjects(state)
    .filter((object) => isProtectedFrom(state, object.oid, instance.sourceCard ?? instance.sourceOid))
    .map((object, index) => ({
      id: `protection:${instance.sourceOid}:${object.oid}`,
      sourceOid: object.oid,
      controller: object.controller,
      timestamp: Number.MAX_SAFE_INTEGER - index,
      duration: 'permanent' as const,
      selfReplacement: false,
      trigger: {
        kind: 'damage' as const,
        toPlayer: null,
        toPermanent: object.oid,
        toController: null,
        toPermanentCardType: null,
        fromSource: instance.sourceOid,
        fromSpellSource: null,
        combatOnly: false,
      },
      modification: { kind: 'preventDamage' as const, amount: 'all' as const },
    }));
  return [...playerShields, ...permanentShields];
}

/**
 * Live CR 615 statics, rebuilt for each damage event from current abilities.
 * Source and recipient effects are separate because a redirect must keep a
 * source-scoped prevention but shed a recipient-scoped one (and vice versa).
 */
function staticCombatPreventionEffectsFor(
  state: GameState,
  instance: DamageInstance,
): readonly ReplacementEffect[] {
  if (!instance.combat) return [];
  const turnCounterRequirement = state.turn.preventCombatDamageWithoutCounterThisTurn;
  const turnWithoutCounterShield: readonly ReplacementEffect[] = (() => {
    if (turnCounterRequirement === undefined) return [];
    const srcObj = lookupObject(state.objects, instance.sourceOid);
    if (
      srcObj?.zone !== 'battlefield' ||
      !isCreatureObject(state, instance.sourceOid) ||
      counterCount(srcObj.counters, turnCounterRequirement) > 0
    ) {
      return [];
    }
    return [
      {
        id: `turn-combat-prevention-without-counter:${instance.sourceOid}`,
        sourceOid: instance.sourceOid,
        controller: controllerOf(state, instance.sourceOid),
        timestamp: Number.MAX_SAFE_INTEGER,
        duration: 'endOfTurn' as const,
        selfReplacement: false,
        trigger: {
          kind: 'damage' as const,
          toPlayer: null,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: instance.sourceOid,
          fromSpellSource: null,
          combatOnly: true,
        },
        modification: { kind: 'preventDamage' as const, amount: 'all' as const },
      },
    ];
  })();
  return [
    ...turnWithoutCounterShield,
    ...battlefieldObjects(state).flatMap((source) => {
      const card = copiableValuesOf(state, source.oid);
      return abilitiesOf(state, source.oid).flatMap((ability, abilityIndex): readonly ReplacementEffect[] => {
        if (ability.kind !== 'static') return [];
        if (!isDamagePreventionStaticModification(ability.modification)) return [];
        if (card.kind === 'creature' && card.redirectControllerAndOtherPermanentsDamageToSelf === true) {
          return [];
        }
        const common = {
          sourceOid: source.oid,
          controller: controllerOf(state, source.oid),
          timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
          duration: 'permanent' as const,
          selfReplacement: false,
          modification: { kind: 'preventDamage' as const, amount: 'all' as const },
        };
        const sourceEffect: readonly ReplacementEffect[] =
          ability.modification.onlyDealtTo !== true &&
          isOnBattlefield(state, instance.sourceOid) &&
          liveStaticAbilityAffects(state, ability, source.oid, instance.sourceOid)
            ? [
                {
                  ...common,
                  id: `static-combat-prevention:${source.oid}:${String(abilityIndex)}:from:${instance.sourceOid}`,
                  trigger: {
                    kind: 'damage',
                    toPlayer: null,
                    toPermanent: null,
                    toController: null,
                    toPermanentCardType: null,
                    fromSource: instance.sourceOid,
                    fromSpellSource: null,
                    combatOnly: true,
                  },
                },
              ]
            : [];
        const recipientEffects = battlefieldObjects(state).flatMap((target): readonly ReplacementEffect[] => {
          if (!liveStaticAbilityAffects(state, ability, source.oid, target.oid)) return [];
          if (
            ability.modification.kind === 'preventCombatDamage' &&
            ability.modification.onlyFromBlockers === true
          ) {
            const isBlockerOfTarget = state.combat.blocks.some(
              (block) => block.attacker === target.oid && block.blockers.includes(instance.sourceOid),
            );
            if (!isBlockerOfTarget) return [];
            return [
              {
                ...common,
                id: `static-combat-prevention:${source.oid}:${String(abilityIndex)}:to:${target.oid}:from:${instance.sourceOid}`,
                trigger: {
                  kind: 'damage',
                  toPlayer: null,
                  toPermanent: target.oid,
                  toController: null,
                  toPermanentCardType: null,
                  fromSource: instance.sourceOid,
                  fromSpellSource: null,
                  combatOnly: true,
                },
              },
            ];
          }
          return [
            {
              ...common,
              id: `static-combat-prevention:${source.oid}:${String(abilityIndex)}:to:${target.oid}`,
              trigger: {
                kind: 'damage',
                toPlayer: null,
                toPermanent: target.oid,
                toController: null,
                toPermanentCardType: null,
                fromSource: null,
                fromSpellSource: null,
                combatOnly: true,
              },
            },
          ];
        });
        return [...sourceEffect, ...recipientEffects];
      });
    }),
  ];
}

/** Live life-floor replacements, rebuilt from current layer-1 abilities. */
function staticLifeFloorEffectsFor(state: GameState): readonly ReplacementEffect[] {
  return battlefieldObjects(state).flatMap((source) =>
    abilitiesOf(state, source.oid).flatMap((ability, abilityIndex): readonly ReplacementEffect[] => {
      if (
        ability.kind !== 'static' ||
        ability.modification.kind !== 'damageCannotReduceControllerLifeBelow'
      ) {
        return [];
      }
      const controller = controllerOf(state, source.oid);
      const minimum = ability.modification.minimum;
      return [
        {
          id: `static-life-floor:${source.oid}:${String(abilityIndex)}`,
          sourceOid: source.oid,
          controller,
          timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
          duration: 'permanent',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: controller,
            toPermanent: null,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            recipientLifeFloor: minimum,
            combatOnly: false,
          },
          modification: { kind: 'damageToLifeFloor', minimum },
        },
      ];
    }),
  );
}

/**
 * Guardian Seraph's live "prevent N of that damage" statics, rebuilt for each damage event so that
 * each event is reduced by N and no pool is spent between events.
 */
function staticOpponentSourcePreventionFor(state: GameState): readonly ReplacementEffect[] {
  const fromStatics = battlefieldObjects(state).flatMap((source) =>
    abilitiesOf(state, source.oid).flatMap((ability, abilityIndex): readonly ReplacementEffect[] => {
      if (ability.kind !== 'static') return [];
      const controller = controllerOf(state, source.oid);
      if (
        ability.modification.kind === 'preventDamageToYouFromOpponentSources' ||
        ability.modification.kind === 'preventDamageToYouAndCreaturesYouControl'
      ) {
        const allSources = ability.modification.kind === 'preventDamageToYouAndCreaturesYouControl';
        return [
          {
            id: `static-opponent-source-prevention:${source.oid}:${String(abilityIndex)}`,
            sourceOid: source.oid,
            controller,
            timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
            duration: 'permanent',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: controller,
              toPermanent: null,
              toController: allSources ? controller : null,
              toPermanentCardType: allSources ? 'creature' : null,
              fromSource: null,
              fromSpellSource: null,
              ...(allSources ? {} : { fromControllerOpponentOf: controller }),
              combatOnly: false,
            },
            modification: { kind: 'preventDamage', amount: ability.modification.amount },
          },
        ];
      }
      if (ability.modification.kind === 'preventNoncombatDamageToOtherControlledCreatures') {
        return [
          {
            id: `static-prevent-noncombat-other-creatures:${source.oid}:${String(abilityIndex)}`,
            sourceOid: source.oid,
            controller,
            timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
            duration: 'permanent',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: null,
              toController: controller,
              permanentsOnly: true,
              excludeSourcePermanent: true,
              toPermanentCardType: 'creature',
              fromSource: null,
              fromSpellSource: null,
              combatOnly: false,
              noncombatOnly: true,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          },
        ];
      }
      if (ability.modification.kind === 'preventDamageFromBlockedCreatures') {
        return [
          {
            id: `static-prevent-from-blocked:${source.oid}:${String(abilityIndex)}`,
            sourceOid: source.oid,
            controller,
            timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
            duration: 'permanent',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: source.oid,
              toController: null,
              toPermanentCardType: null,
              fromSource: null,
              onlyFromBlockedByPermanent: source.oid,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          },
        ];
      }
      if (ability.modification.kind === 'redirectAllDamageFromControllerToSelf') {
        return [
          {
            id: `static-redirect-controller-to-self:${source.oid}:${String(abilityIndex)}`,
            sourceOid: source.oid,
            controller,
            timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
            duration: 'permanent',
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
            modification: { kind: 'redirectDamage', to: { kind: 'permanent', oid: source.oid } },
          },
        ];
      }
      return [];
    }),
  );
  // CR 122.1c: if a permanent with a shield counter would be dealt damage, prevent that damage and remove a shield counter instead.
  const fromShieldCounters: ReplacementEffect[] = battlefieldObjects(state).flatMap((permanent) => {
    if (counterCount(permanent.counters, 'shield') <= 0) return [];
    const inc = permanent.incarnation ?? 0;
    return [
      {
        id: `shield-counter-damage:${permanent.oid}:${String(inc)}`,
        sourceOid: permanent.oid,
        controller: controllerOf(state, permanent.oid),
        timestamp: permanent.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
        duration: 'permanent',
        selfReplacement: false,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: permanent.oid,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: false,
        },
        modification: { kind: 'preventDamage', amount: 'all' },
        damageReplacementFollowUp: {
          kind: 'removeCounters',
          counter: 'shield',
          sourceBattlefieldIncarnation: inc,
          amountFrom: 'one',
        },
      },
    ];
  });
  return [...fromStatics, ...fromShieldCounters];
}

/** Palisade Giant's live source/controller-relative redirection records. */
function staticPalisadeEffectsFor(state: GameState): readonly ReplacementEffect[] {
  return battlefieldObjects(state).flatMap((source) =>
    abilitiesOf(state, source.oid).flatMap((ability, abilityIndex): readonly ReplacementEffect[] => {
      const card = copiableValuesOf(state, source.oid);
      if (
        card.kind !== 'creature' ||
        card.redirectControllerAndOtherPermanentsDamageToSelf !== true ||
        ability.kind !== 'static' ||
        ability.scope !== 'self' ||
        ability.modification.kind !== 'preventCombatDamage'
      ) {
        return [];
      }
      const controller = controllerOf(state, source.oid);
      return [
        {
          id: `static-palisade:${source.oid}:${String(abilityIndex)}`,
          sourceOid: source.oid,
          controller,
          timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
          duration: 'permanent',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: null,
            toPermanent: null,
            toController: controller,
            excludeSourcePermanent: true,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'redirectDamage', to: { kind: 'permanent', oid: source.oid } },
        },
      ];
    }),
  );
}

/** Live CR 615 prevention from attached Equipment with `preventAllNoncombatDamage`. */
function staticNoncombatAttachmentPreventionEffectsFor(
  state: GameState,
  instance: DamageInstance,
): readonly ReplacementEffect[] {
  if (instance.combat) return [];
  return battlefieldObjects(state).flatMap((source): readonly ReplacementEffect[] => {
    const host = source.attachedTo;
    if (host === undefined || !isOnBattlefield(state, host)) return [];
    const prevents = abilitiesOf(state, source.oid).some(
      (ability) =>
        ability.kind === 'activated' &&
        ability.attach !== undefined &&
        ability.attach.modifications.some((m) => m.kind === 'preventAllNoncombatDamage'),
    );
    if (!prevents) return [];
    return [
      {
        id: `static-noncombat-attachment-prevention:${source.oid}:to:${host}`,
        sourceOid: source.oid,
        controller: controllerOf(state, source.oid),
        timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
        duration: 'permanent' as const,
        selfReplacement: false,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: host,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: false,
          noncombatOnly: true,
        },
        modification: { kind: 'preventDamage' as const, amount: 'all' as const },
      },
    ];
  });
}

/** Event-local damage replacements from Defang, Gisela, and Gloom Surgeon style abilities. */
function wave18hDamageEffectsFor(state: GameState, instance: DamageInstance): readonly ReplacementEffect[] {
  const results: ReplacementEffect[] = [];
  if (
    isOnBattlefield(state, instance.sourceOid) &&
    hasAuraModification(state, instance.sourceOid, 'preventAllDamageByHost')
  ) {
    results.push({
      id: `aura-prevent-by-host:${instance.sourceOid}`,
      sourceOid: instance.sourceOid,
      controller: controllerOf(state, instance.sourceOid),
      timestamp: 0,
      duration: 'permanent',
      selfReplacement: false,
      trigger: {
        kind: 'damage',
        toPlayer: null,
        toPermanent: null,
        toController: null,
        toPermanentCardType: null,
        fromSource: instance.sourceOid,
        fromSpellSource: null,
        combatOnly: false,
      },
      modification: { kind: 'preventDamage', amount: 'all' },
    });
  }
  for (const permanent of battlefieldObjects(state)) {
    const controller = controllerOf(state, permanent.oid);
    const opponent = opponentOf(controller);
    const ts = permanent.battlefieldTimestamp ?? 0;
    for (const [abilityIndex, ability] of abilitiesOf(state, permanent.oid).entries()) {
      if (ability.kind !== 'static') continue;
      if (ability.modification.kind === 'doubleDamageToOpponentsAndPreventHalfToYou') {
        results.push(
          {
            id: `asymmetric-double:${permanent.oid}:${String(abilityIndex)}`,
            sourceOid: permanent.oid,
            controller,
            timestamp: ts,
            duration: 'permanent',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: null,
              toController: opponent,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'multiplyDamage', factor: 2 },
          },
          {
            id: `asymmetric-halve:${permanent.oid}:${String(abilityIndex)}`,
            sourceOid: permanent.oid,
            controller,
            timestamp: ts,
            duration: 'permanent',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: null,
              toController: controller,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'preventHalfRoundedUp' },
          },
        );
      } else if (
        ability.modification.kind === 'preventCombatDamageToSelfAndExileTopLibrary' &&
        instance.combat
      ) {
        results.push({
          id: `prevent-combat-exile:${permanent.oid}:${String(abilityIndex)}`,
          sourceOid: permanent.oid,
          controller,
          timestamp: ts,
          duration: 'permanent',
          selfReplacement: true,
          trigger: {
            kind: 'damage',
            toPlayer: null,
            toPermanent: permanent.oid,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: true,
          },
          modification: { kind: 'preventDamage', amount: 'all' },
          damageReplacementFollowUp: {
            kind: 'exileTopLibrary',
            sourceBattlefieldIncarnation: permanent.incarnation ?? 0,
            amountFrom: 'preventedDamage',
          },
        });
      } else if (
        ability.modification.kind === 'preventAllDamageToSelfDuringYourTurn' &&
        state.turn.active === controller &&
        instance.recipient.kind === 'permanent' &&
        instance.recipient.oid === permanent.oid
      ) {
        results.push({
          id: `prevent-self-your-turn:${permanent.oid}:${String(abilityIndex)}`,
          sourceOid: permanent.oid,
          controller,
          timestamp: ts,
          duration: 'permanent',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: null,
            toPermanent: permanent.oid,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'preventDamage', amount: 'all' },
        });
      }
    }
  }
  const oddDoublers = staticPlayerRuleInstances(
    state,
    instance.controller,
    'oddManaValueSourcesYouControlDoubleDamage',
  );
  const hellbentDoublers = hellbentDoubleDamageCount(state, instance.controller);
  for (let i = 0; i < hellbentDoublers; i += 1) {
    results.push({
      id: `hellbent-double:${String(instance.controller)}:${String(i)}:${instance.sourceOid}`,
      sourceOid: instance.sourceOid,
      controller: instance.controller,
      timestamp: 0,
      duration: 'permanent',
      selfReplacement: false,
      trigger: {
        kind: 'damage',
        toPlayer: null,
        toPermanent: null,
        toController: null,
        toPermanentCardType: null,
        fromSource: instance.sourceOid,
        fromSpellSource: null,
        combatOnly: false,
      },
      modification: { kind: 'multiplyDamage', factor: 2 },
    });
  }
  if (oddDoublers.length > 0) {
    const sourceObj = lookupObject(state.objects, instance.sourceOid);
    const mvCard =
      sourceObj !== undefined &&
      modalBackFaceOf(sourceObj.card) === null &&
      hasTransformBackFace(sourceObj.card)
        ? sourceObj.card
        : (instance.sourceCard ?? sourceObj?.faceCard ?? sourceObj?.copiableCard ?? sourceObj?.card);
    if (mvCard !== undefined && cardManaValue(mvCard) % 2 === 1) {
      for (const doubler of oddDoublers) {
        results.push({
          id: `odd-mv-double:${doubler.sourceOid}:${String(doubler.abilityIndex)}:${instance.sourceOid}`,
          sourceOid: doubler.sourceOid,
          controller: instance.controller,
          timestamp: doubler.timestamp,
          duration: 'permanent',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: null,
            toPermanent: null,
            toController: null,
            toPermanentCardType: null,
            fromSource: instance.sourceOid,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'multiplyDamage', factor: 2 },
        });
      }
    }
  }
  return results;
}

/** All event-local damage replacements, including protection and live statics. */
function staticTurnPlayerPreventionFor(
  state: GameState,
  instance: DamageInstance,
): readonly ReplacementEffect[] {
  if (instance.recipient.kind !== 'player') return [];
  const player = instance.recipient.player;
  if (
    state.turn.active !== player ||
    !staticPlayerRuleApplies(state, player, 'preventAllDamageDuringYourTurn')
  ) {
    return [];
  }
  return [
    {
      id: `turn-prevent:${player}:${state.turn.number}`,
      sourceOid: instance.sourceOid,
      controller: player,
      timestamp: Number.MAX_SAFE_INTEGER,
      duration: 'permanent',
      selfReplacement: false,
      trigger: {
        kind: 'damage',
        toPlayer: player,
        toPermanent: null,
        toController: null,
        toPermanentCardType: null,
        fromSource: null,
        fromSpellSource: null,
        combatOnly: false,
      },
      modification: { kind: 'preventDamage', amount: 'all' },
    },
  ];
}

function staticEquippedPreventionFor(state: GameState): readonly ReplacementEffect[] {
  return battlefieldObjects(state).flatMap((source) => {
    const host = source.attachedTo;
    if (host === undefined) return [];
    const controller = controllerOf(state, source.oid);
    return abilitiesOf(state, source.oid).flatMap((ability, abilityIndex): readonly ReplacementEffect[] => {
      if (ability.kind !== 'activated' || ability.attach === undefined) return [];
      return ability.attach.modifications.flatMap((mod, modIndex): readonly ReplacementEffect[] => {
        if (mod.kind !== 'preventDamageToEquipped') return [];
        const amount =
          mod.amount === 'creaturesYouControl'
            ? state.battlefield.filter(
                (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'creature'),
              ).length
            : mod.amount;
        if (amount <= 0) return [];
        return [
          {
            id: `static-equipped-prevention:${source.oid}:${String(abilityIndex)}:${String(modIndex)}`,
            sourceOid: source.oid,
            controller,
            timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
            duration: 'permanent',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: host,
              toController: null,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'preventDamage', amount },
          },
        ];
      });
    });
  });
}

/** Live CR 615 prevention from attached Auras with `preventCombatDamage` (Ghostly Possession). */
function staticAuraCombatPreventionEffectsFor(
  state: GameState,
  instance: DamageInstance,
): readonly ReplacementEffect[] {
  if (!instance.combat) return [];
  return battlefieldObjects(state).flatMap((source): readonly ReplacementEffect[] => {
    const host = source.attachedTo;
    if (host === undefined || !isOnBattlefield(state, host)) return [];
    const card = copiableValuesOf(state, source.oid);
    if (!isAuraCard(card)) return [];
    const mod = card.aura.modifications.find(
      (m) => m.kind === 'preventCombatDamage' || m.kind === 'preventAllCombatDamageToAndByHost',
    );
    if (mod === undefined) return [];
    const baseTrigger = {
      kind: 'damage' as const,
      toPlayer: null,
      toController: null,
      toPermanentCardType: null,
      fromSpellSource: null,
      combatOnly: true,
    };
    const common = {
      sourceOid: source.oid,
      controller: controllerOf(state, source.oid),
      timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
      duration: 'permanent' as const,
      selfReplacement: false,
      modification: { kind: 'preventDamage' as const, amount: 'all' as const },
    };
    const toHost: ReplacementEffect = {
      ...common,
      id: `static-aura-combat-prevention:${source.oid}:to:${host}`,
      trigger: { ...baseTrigger, toPermanent: host, fromSource: null },
    };
    if (mod.kind === 'preventCombatDamage' && mod.onlyDealtTo === true) return [toHost];
    const fromHost: ReplacementEffect = {
      ...common,
      id: `static-aura-combat-prevention:${source.oid}:from:${host}`,
      trigger: { ...baseTrigger, toPermanent: null, fromSource: host },
    };
    return [toHost, fromHost];
  });
}

/** Live CR 614 combat damage doubling from attached Equipment with `doubleEquippedCombatDamage` (Inquisitor's Flail). */
function staticEquipmentCombatDamageDoubleEffectsFor(
  state: GameState,
  instance: DamageInstance,
): readonly ReplacementEffect[] {
  if (!instance.combat) return [];
  return battlefieldObjects(state).flatMap((source): readonly ReplacementEffect[] => {
    const host = source.attachedTo;
    if (host === undefined || !isOnBattlefield(state, host)) return [];
    const doubles = abilitiesOf(state, source.oid).some(
      (ability) =>
        ability.kind === 'activated' &&
        ability.attach !== undefined &&
        ability.attach.modifications.some((m) => m.kind === 'doubleEquippedCombatDamage'),
    );
    if (!doubles) return [];
    const common = {
      sourceOid: source.oid,
      controller: controllerOf(state, source.oid),
      timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
      duration: 'permanent' as const,
      selfReplacement: false,
      modification: { kind: 'multiplyDamage' as const, factor: 2 },
    };
    const results: ReplacementEffect[] = [];
    if (instance.sourceOid === host) {
      results.push({
        ...common,
        id: `static-equip-combat-double:${source.oid}:from:${host}`,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: host,
          fromSpellSource: null,
          combatOnly: true,
        },
      });
    }
    if (
      instance.recipient.kind === 'permanent' &&
      instance.recipient.oid === host &&
      instance.sourceOid !== host &&
      isCreatureObject(state, instance.sourceOid)
    ) {
      results.push({
        ...common,
        id: `static-equip-combat-double:${source.oid}:to:${host}`,
        trigger: {
          kind: 'damage',
          toPlayer: null,
          toPermanent: host,
          toController: null,
          toPermanentCardType: null,
          fromSource: instance.sourceOid,
          fromSpellSource: null,
          combatOnly: true,
        },
      });
    }
    return results;
  });
}

function staticCreatureToYouPreventionFor(
  state: GameState,
  instance: DamageInstance,
): readonly ReplacementEffect[] {
  if (instance.recipient.kind !== 'player') return [];
  if (!isOnBattlefield(state, instance.sourceOid) || !isCreatureObject(state, instance.sourceOid)) return [];
  const recipient = instance.recipient.player;
  return battlefieldObjects(state).flatMap((source) =>
    abilitiesOf(state, source.oid).flatMap((ability, abilityIndex): readonly ReplacementEffect[] => {
      if (
        ability.kind !== 'static' ||
        ability.modification.kind !== 'preventDamageToYouFromCreatures' ||
        controllerOf(state, source.oid) !== recipient
      ) {
        return [];
      }
      return [
        {
          id: `static-creature-to-you-prevention:${source.oid}:${String(abilityIndex)}`,
          sourceOid: source.oid,
          controller: recipient,
          timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
          duration: 'permanent',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: recipient,
            toPermanent: null,
            toController: null,
            toPermanentCardType: null,
            fromSource: instance.sourceOid,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'preventDamage', amount: ability.modification.amount },
        },
      ];
    }),
  );
}

function turnCombatDamageMaxPowerPreventionFor(
  state: GameState,
  instance: DamageInstance,
): readonly ReplacementEffect[] {
  const caps = state.turn.preventCombatDamageMaxPowerThisTurn;
  if (!instance.combat || caps === undefined || caps.length === 0) return [];
  if (!isOnBattlefield(state, instance.sourceOid) || !isCreatureObject(state, instance.sourceOid)) return [];
  const sourcePower = characteristicsOf(state, instance.sourceOid).power;
  if (!caps.some((cap) => sourcePower <= cap)) return [];
  return [
    {
      id: `turn-combat-max-power-prevent:${instance.sourceOid}:${String(state.turn.number)}`,
      sourceOid: instance.sourceOid,
      controller: instance.controller,
      timestamp: Number.MAX_SAFE_INTEGER,
      duration: 'permanent',
      selfReplacement: false,
      trigger: {
        kind: 'damage',
        toPlayer: null,
        toPermanent: null,
        toController: null,
        toPermanentCardType: null,
        fromSource: instance.sourceOid,
        fromSpellSource: null,
        combatOnly: true,
      },
      modification: { kind: 'preventDamage', amount: 'all' },
    },
  ];
}

function eventLocalDamageEffectsFor(
  state: GameState,
  instance: DamageInstance,
): readonly ReplacementEffect[] {
  return [
    ...protectionEffectsFor(state, instance),
    ...staticTurnPlayerPreventionFor(state, instance),
    ...turnCombatDamageMaxPowerPreventionFor(state, instance),
    ...staticCombatPreventionEffectsFor(state, instance),
    ...staticAuraCombatPreventionEffectsFor(state, instance),
    ...staticNoncombatAttachmentPreventionEffectsFor(state, instance),
    ...staticEquipmentCombatDamageDoubleEffectsFor(state, instance),
    ...staticLifeFloorEffectsFor(state),
    ...staticOpponentSourcePreventionFor(state),
    ...staticEquippedPreventionFor(state),
    ...staticCreatureToYouPreventionFor(state, instance),
    ...staticPalisadeEffectsFor(state),
    ...staticAttachmentRedirectAndConditionalPreventionFor(state),
    ...wave18hDamageEffectsFor(state, instance),
  ];
}

/** Live CR 614/615 attachment redirection (Pariah's Shield, Pariah) and Armament of Nyx prevention. */
function staticAttachmentRedirectAndConditionalPreventionFor(state: GameState): readonly ReplacementEffect[] {
  const out: ReplacementEffect[] = [];
  for (const source of battlefieldObjects(state)) {
    const host = source.attachedTo;
    if (host === undefined || !isOnBattlefield(state, host)) continue;
    const controller = controllerOf(state, source.oid);
    const card = copiableValuesOf(state, source.oid);
    if (isAuraCard(card)) {
      if (card.aura.modifications.some((m) => m.kind === 'redirectControllerDamageToHost')) {
        out.push({
          id: `static-aura-redirect:${source.oid}:${host}`,
          sourceOid: source.oid,
          controller,
          timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
          duration: 'permanent',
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
          modification: { kind: 'redirectDamage', to: { kind: 'permanent', oid: host } },
        });
      }
      if (
        card.aura.modifications.some(
          (m) => m.kind === 'hostEnchantmentConditional' && m.otherwise === 'preventAllDamageByHost',
        ) &&
        !hasCardType(state, host, 'enchantment')
      ) {
        out.push({
          id: `static-aura-cond-prevent:${source.oid}:${host}`,
          sourceOid: source.oid,
          controller,
          timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
          duration: 'permanent',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: null,
            toPermanent: null,
            toController: null,
            toPermanentCardType: null,
            fromSource: host,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'preventDamage', amount: 'all' },
        });
      }
    } else if (
      abilitiesOf(state, source.oid).some(
        (ab) =>
          ab.kind === 'activated' &&
          ab.attach !== undefined &&
          ab.attach.modifications.some((m) => m.kind === 'redirectControllerDamageToEquipped'),
      )
    ) {
      out.push({
        id: `static-equip-redirect:${source.oid}:${host}`,
        sourceOid: source.oid,
        controller,
        timestamp: source.battlefieldTimestamp ?? Number.MAX_SAFE_INTEGER,
        duration: 'permanent',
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
        modification: { kind: 'redirectDamage', to: { kind: 'permanent', oid: host } },
      });
    }
  }
  return out;
}

function byReplacementOrder(left: ReplacementEffect, right: ReplacementEffect): number {
  if (left.timestamp !== right.timestamp) return left.timestamp - right.timestamp;
  return compareText(left.id, right.id);
}

/**
 * Whether redirected damage can still be dealt to its recipient when the chosen source deals it: a
 * player always can, a permanent only while it is the same creature, planeswalker or battle on the
 * battlefield. Otherwise the damage goes to its original recipient (Harm's Way's ruling).
 */
function redirectRecipientIsLive(
  state: GameState,
  modification: Extract<ReplacementEffect['modification'], { readonly kind: 'redirectDamageUpTo' }>,
): boolean {
  const to = modification.to;
  if (to.kind === 'player') return true;
  if (!isOnBattlefield(state, to.oid)) return false;
  const object = tryObject(state, to.oid);
  return (
    (modification.toIncarnation === undefined || (object?.incarnation ?? 0) === modification.toIncarnation) &&
    (hasCardType(state, to.oid, 'creature') ||
      hasCardType(state, to.oid, 'planeswalker') ||
      hasCardType(state, to.oid, 'battle'))
  );
}

/** CR 614 redirect shields (Harm's Way), oldest first. */
function redirectShields(state: GameState): readonly ReplacementEffect[] {
  return state.replacements
    .filter((effect) => effect.modification.kind === 'redirectDamageUpTo')
    .sort(byReplacementOrder);
}

/**
 * Whether one instance is damage this redirect shield may move. Each shield is visited once per batch,
 * so the damage it moved is never offered to it again (CR 614.5); a different shield may still move it.
 */
function redirectReaches(state: GameState, shield: ReplacementEffect, instance: DamageInstance): boolean {
  return instance.amount > 0 && triggerMatches(state, shield, damageEventFor(state, instance));
}

/**
 * The recipients one redirect shield could move damage away from, as allocation slots: one per
 * (source, recipient), biggest first so a bot that fills slots in order moves the most damage. Empty
 * when the shield's own target has left, because the damage is then dealt where it was headed.
 */
function redirectSlots(
  state: GameState,
  shield: ReplacementEffect,
  instances: readonly DamageInstance[],
): readonly DamagePreventionSource[] {
  const modification = shield.modification;
  if (modification.kind !== 'redirectDamageUpTo' || !redirectRecipientIsLive(state, modification)) return [];
  const slots = new Map<string, DamagePreventionSource>();
  for (const instance of instances) {
    if (!redirectReaches(state, shield, instance)) continue;
    const key = slotKey({ sourceOid: instance.sourceOid, recipient: instance.recipient });
    slots.set(key, {
      sourceOid: instance.sourceOid,
      recipient: instance.recipient,
      damage: (slots.get(key)?.damage ?? 0) + instance.amount,
    });
  }
  return [...slots.entries()]
    .sort(
      ([leftKey, left], [rightKey, right]) => right.damage - left.damage || compareText(leftKey, rightKey),
    )
    .map(([, slot]) => slot);
}

function slotKey(slot: { readonly sourceOid: ObjectId; readonly recipient?: DamageRecipient }): string {
  return `${slot.sourceOid}|${slot.recipient === undefined ? '' : recipientKey(slot.recipient)}`;
}

function sameSlot(
  slot: { readonly sourceOid: ObjectId; readonly recipient?: DamageRecipient },
  instance: DamageInstance,
): boolean {
  return slotKey(slot) === slotKey({ sourceOid: instance.sourceOid, recipient: instance.recipient });
}

/**
 * Moves what each redirect shield redirects, before the prevention pipeline sees the batch, so the new
 * recipient's own prevention and protection still apply to the moved share. A shield with more than
 * one slot and too little pool to cover them all was asked about first (`damagePreventionPlans`), and
 * its owner's allocation caps each slot; otherwise the pool is spent in slot order, which is then the
 * only reading. The moved share is dealt by the same source and is marked so the shield cannot move
 * it again.
 */
function applyRedirects(
  state: GameState,
  instances: readonly DamageInstance[],
  allocations: readonly DamagePreventionAllocation[],
): {
  readonly instances: readonly DamageInstance[];
  readonly replacements: readonly ReplacementEffect[];
  readonly appliedIds: readonly string[];
} {
  const appliedIds: string[] = [];
  let batch = instances;
  let replacements = state.replacements;
  for (const shield of redirectShields(state)) {
    const live = replacements.find((effect) => effect.id === shield.id);
    const modification = live?.modification;
    if (live === undefined || modification?.kind !== 'redirectDamageUpTo') continue;
    const slots = redirectSlots(state, shield, batch);
    const allocation = allocations.find((candidate) => candidate.effectId === shield.id);
    let pool = modification.amount;
    const room = slots.map((slot) => {
      const granted =
        allocation === undefined
          ? Math.min(slot.damage, pool)
          : (allocation.sources.find((chosen) => slotKey(chosen) === slotKey(slot))?.amount ?? 0);
      if (allocation === undefined) pool -= granted;
      return { slot, left: granted };
    });
    let moved = 0;
    batch = batch.flatMap((instance): readonly DamageInstance[] => {
      const entry = room.find(({ slot }) => sameSlot(slot, instance));
      if (entry === undefined || entry.left <= 0 || !redirectReaches(state, shield, instance))
        return [instance];
      const share = Math.min(instance.amount, entry.left);
      entry.left -= share;
      moved += share;
      return [
        ...(instance.amount - share > 0 ? [{ ...instance, amount: instance.amount - share }] : []),
        {
          ...instance,
          recipient: modification.to,
          amount: share,
        },
      ];
    });
    if (moved === 0) continue;
    appliedIds.push(shield.id);
    const remaining = modification.amount - moved;
    replacements = replacements.flatMap((effect): readonly ReplacementEffect[] =>
      effect.id !== shield.id
        ? [effect]
        : remaining <= 0
          ? []
          : [{ ...effect, modification: { ...modification, amount: remaining } }],
    );
  }
  return { instances: batch, replacements, appliedIds };
}

/** Maximum amount this exact shield can reach on one source's event. */
function potentialFor(
  state: GameState,
  instance: DamageInstance,
  effectId: string,
): { readonly player: PlayerId; readonly amount: number } | null {
  const event = damageEventFor(state, instance);
  const outcome = applyReplacements(
    state,
    event,
    earliestTimestamp,
    eventLocalDamageEffectsFor(state, instance),
  );
  const amount = outcome.preventions
    .filter((prevention) => prevention.effect.id === effectId)
    .reduce((sum, prevention) => sum + prevention.amount, 0);
  return amount <= 0 ? null : { player: affectedPlayerFor(state, event), amount };
}

/**
 * CR 615.7 questions in stable shield/source order.
 *
 * A plan is needed only when one numeric pool can reach multiple sources and
 * cannot cover them all. A single source and a pool large enough for every
 * source each have only one outcome, so the kernel performs them directly.
 */
function damagePreventionPlans(
  state: GameState,
  instances: readonly DamageInstance[],
): readonly DamagePreventionPlan[] {
  const plans: DamagePreventionPlan[] = [];
  // A redirect shield asks first: its slots are the recipients one chosen source would hit, and its
  // owner, not the damaged player, divides the pool among them (Harm's Way's ruling).
  for (const shield of redirectShields(state)) {
    if (shield.modification.kind !== 'redirectDamageUpTo') continue;
    const slots = redirectSlots(state, shield, instances);
    const total = slots.reduce((sum, slot) => sum + slot.damage, 0);
    if (slots.length <= 1 || shield.modification.amount >= total) continue;
    plans.push({
      effectId: shield.id,
      player: shield.controller,
      amount: shield.modification.amount,
      sources: slots,
    });
  }
  for (const shield of [...state.replacements].sort(byReplacementOrder)) {
    if (shield.modification.kind !== 'preventDamage' || shield.modification.amount === 'all') continue;
    const potentials = instances.flatMap((instance) => {
      const reached = potentialFor(state, instance, shield.id);
      return reached === null ? [] : [{ sourceOid: instance.sourceOid, ...reached }];
    });
    const players = [...new Set(potentials.map((potential) => potential.player))];
    if (players.length !== 1) continue;
    const player = players[0];
    if (player === undefined) continue;
    const bySource = new Map<ObjectId, number>();
    for (const potential of potentials) {
      bySource.set(potential.sourceOid, (bySource.get(potential.sourceOid) ?? 0) + potential.amount);
    }
    const sources: DamagePreventionSource[] = [...bySource]
      .map(([sourceOid, damage]) => ({ sourceOid, damage }))
      .sort((left, right) => compareText(left.sourceOid, right.sourceOid));
    const total = sources.reduce((sum, source) => sum + source.damage, 0);
    if (sources.length <= 1 || shield.modification.amount >= total) continue;
    plans.push({ effectId: shield.id, player, amount: shield.modification.amount, sources });
  }
  return plans;
}

/** The legal allocation interval for the current source, retaining room for the rest. */
export function damagePreventionRange(pending: PendingDamagePrevention): {
  readonly minimum: number;
  readonly maximum: number;
} {
  const source = pending.plan.sources[0];
  if (source === undefined) throw new Error('damagePreventionRange: no source is awaiting allocation');
  const laterCapacity = pending.plan.sources.slice(1).reduce((sum, candidate) => sum + candidate.damage, 0);
  return {
    minimum: Math.max(0, pending.remainingAmount - laterCapacity),
    maximum: Math.min(source.damage, pending.remainingAmount),
  };
}

type AllocationAdvance =
  | { readonly kind: 'choice'; readonly pending: PendingDamagePrevention }
  | {
      readonly kind: 'complete';
      readonly allocations: readonly DamagePreventionAllocation[];
      readonly instances: readonly DamageInstance[];
    };

/** Banks forced source shares and moves to the next real question or completion. */
function advanceDamagePrevention(pending: PendingDamagePrevention): AllocationAdvance {
  let current = pending;
  for (;;) {
    const source = current.plan.sources[0];
    if (source !== undefined) {
      const range = damagePreventionRange(current);
      if (range.minimum !== range.maximum) return { kind: 'choice', pending: current };
      current = {
        ...current,
        plan: { ...current.plan, sources: current.plan.sources.slice(1) },
        remainingAmount: current.remainingAmount - range.minimum,
        chosen: [
          ...current.chosen,
          {
            sourceOid: source.sourceOid,
            ...(source.recipient === undefined ? {} : { recipient: source.recipient }),
            amount: range.minimum,
          },
        ],
      };
      continue;
    }
    if (current.remainingAmount !== 0) {
      throw new Error('advanceDamagePrevention: allocation ended before the shield was assigned');
    }
    const allocations: readonly DamagePreventionAllocation[] = [
      ...current.allocations,
      { effectId: current.plan.effectId, sources: current.chosen },
    ];
    const [next, ...remainingPlans] = current.remainingPlans;
    if (next === undefined) {
      return {
        kind: 'complete',
        allocations,
        instances: current.instances,
      };
    }
    current = {
      ...current,
      player: next.player,
      plan: next,
      remainingPlans,
      remainingAmount: next.amount,
      chosen: [],
      allocations,
    };
  }
}

function awaitDamagePrevention(
  trace: Trace,
  instances: readonly DamageInstance[],
  plans: readonly DamagePreventionPlan[],
): Trace {
  const [plan, ...remainingPlans] = plans;
  if (plan === undefined) return trace;
  const advanced = advanceDamagePrevention({
    player: plan.player,
    instances,
    plan,
    remainingPlans,
    remainingAmount: plan.amount,
    chosen: [],
    allocations: [],
    resumePriority: trace.state.turn.priority,
  });
  if (advanced.kind === 'complete') {
    return applyDamageNow(trace, advanced.instances, advanced.allocations);
  }
  const pending = advanced.pending;
  return withState(trace, {
    ...trace.state,
    turn: {
      ...trace.state.turn,
      priority: null,
      awaiting: 'damagePrevention',
      awaitingPlayer: pending.player,
    },
    pendingDamagePrevention: pending,
  });
}

function allocatedFor(
  allocations: readonly DamagePreventionAllocation[],
  effectId: string,
  sourceOid: ObjectId,
): number {
  const allocation = allocations.find((candidate) => candidate.effectId === effectId);
  return allocation?.sources.find((source) => source.sourceOid === sourceOid)?.amount ?? 0;
}

function spendAllocated(
  allocations: readonly DamagePreventionAllocation[],
  effectId: string,
  sourceOid: ObjectId,
  amount: number,
): readonly DamagePreventionAllocation[] {
  if (amount <= 0) return allocations;
  return allocations.map((allocation) =>
    allocation.effectId !== effectId
      ? allocation
      : {
          ...allocation,
          sources: allocation.sources.map((source) =>
            source.sourceOid === sourceOid ? { ...source, amount: source.amount - amount } : source,
          ),
        },
  );
}

/** Applies one event with every chosen shield capped to this source's assigned share. */
function replacementsForAllocatedDamage(
  state: GameState,
  instance: DamageInstance,
  allocations: readonly DamagePreventionAllocation[],
): { readonly outcome: ReplacementOutcome; readonly allocations: readonly DamagePreventionAllocation[] } {
  if (allocations.length === 0) {
    return {
      outcome: applyReplacements(
        state,
        damageEventFor(state, instance),
        earliestTimestamp,
        eventLocalDamageEffectsFor(state, instance),
      ),
      allocations,
    };
  }
  const plannedIds = new Set(allocations.map((allocation) => allocation.effectId));
  const allocatedEffects = state.replacements.flatMap((effect): readonly ReplacementEffect[] => {
    if (!plannedIds.has(effect.id)) return [];
    const amount = allocatedFor(allocations, effect.id, instance.sourceOid);
    if (amount <= 0 || effect.modification.kind !== 'preventDamage' || effect.modification.amount === 'all')
      return [];
    return [
      {
        ...effect,
        modification: { kind: 'preventDamage', amount: Math.min(amount, effect.modification.amount) },
      },
    ];
  });
  const withoutPlanned: GameState = {
    ...state,
    replacements: state.replacements.filter((effect) => !plannedIds.has(effect.id)),
  };
  const raw = applyReplacements(withoutPlanned, damageEventFor(state, instance), earliestTimestamp, [
    ...eventLocalDamageEffectsFor(state, instance),
    ...allocatedEffects,
  ]);
  let remainingAllocations = allocations;
  const spentById = new Map<string, number>();
  for (const prevention of raw.preventions) {
    if (!plannedIds.has(prevention.effect.id)) continue;
    spentById.set(prevention.effect.id, (spentById.get(prevention.effect.id) ?? 0) + prevention.amount);
    remainingAllocations = spendAllocated(
      remainingAllocations,
      prevention.effect.id,
      instance.sourceOid,
      prevention.amount,
    );
  }
  const unplannedById = new Map(raw.replacements.map((effect) => [effect.id, effect]));
  const replacements = state.replacements.flatMap((effect): readonly ReplacementEffect[] => {
    if (!plannedIds.has(effect.id)) {
      const updated = unplannedById.get(effect.id);
      return updated === undefined ? [] : [updated];
    }
    const consumed = consumeReplacementEffect(effect, spentById.get(effect.id) ?? 0);
    return consumed === null ? [] : [consumed];
  });
  return { outcome: { ...raw, replacements }, allocations: remainingAllocations };
}

/**
 * Applies a batch of damage instances as one simultaneous event.
 *
 * Each instance is put through the replacement and prevention pipeline
 * individually, which is correct: CR 615 prevention shields are per damage
 * event, so a shield that eats one attacker's damage does not also eat the
 * next attacker's. The batch is still simultaneous in the sense that matters —
 * nothing dies until state-based actions run after the whole batch.
 */
function applyDamageNow(
  trace: Trace,
  instances: readonly DamageInstance[],
  allocations: readonly DamagePreventionAllocation[] = [],
): Trace {
  const redirectIds = new Set(redirectShields(trace.state).map((effect) => effect.id));
  const redirected = applyRedirects(trace.state, instances, allocations);
  let current = noteReplacements(
    withState(trace, { ...trace.state, replacements: redirected.replacements }),
    redirected.appliedIds,
    'damage',
  );
  let remainingAllocations: readonly DamagePreventionAllocation[] = allocations.filter(
    (allocation) => !redirectIds.has(allocation.effectId),
  );
  const lifelinkGains = new Map<PlayerId, number>();
  const dealtEvents: DamageBatchEntry[] = [];
  let firstDealtIndex = trace.events.length;

  for (const instance of redirected.instances) {
    if (instance.amount <= 0) continue;
    const instIncarnation =
      instance.sourceIncarnation ?? lookupObject(current.state.objects, instance.sourceOid)?.incarnation ?? 0;
    const canInstancePrevent = !sourceDamageCantBePrevented(current.state, instance);
    const preventedByCreature =
      canInstancePrevent &&
      canDamageBePrevented(current.state) &&
      ((current.state.turn.preventDamageFromCreaturesThisTurn ?? []).some(
        (entry) => entry.oid === instance.sourceOid && entry.incarnation === instIncarnation,
      ) ||
        (instance.combat &&
          (current.state.turn.preventCombatDamageFromCreaturesThisTurn ?? []).some(
            (entry) => entry.oid === instance.sourceOid && entry.incarnation === instIncarnation,
          )));
    const sourceIsCreatureForPrevention =
      (isOnBattlefield(current.state, instance.sourceOid) &&
        isCreatureObject(current.state, instance.sourceOid)) ||
      instance.sourceCard?.kind === 'creature';
    const chantGainLifePlayers =
      canInstancePrevent && canDamageBePrevented(current.state) && sourceIsCreatureForPrevention
        ? (current.state.turn.preventAllCreatureDamageGainLifeThisTurn ?? [])
        : [];
    const preventedByLightOfSanction =
      canInstancePrevent &&
      canDamageBePrevented(current.state) &&
      instance.recipient.kind === 'permanent' &&
      isOnBattlefield(current.state, instance.recipient.oid) &&
      isCreatureObject(current.state, instance.recipient.oid) &&
      controllerOf(current.state, instance.recipient.oid) === instance.controller &&
      current.state.battlefield.some(
        (permOid) =>
          controllerOf(current.state, permOid) === instance.controller &&
          abilitiesOf(current.state, permOid).some(
            (ability) =>
              ability.kind === 'static' &&
              ability.modification.kind === 'preventDamageToControlledCreaturesFromControlledSources',
          ),
      );
    const preventedByIndenturedOaf =
      canInstancePrevent &&
      canDamageBePrevented(current.state) &&
      instance.recipient.kind === 'permanent' &&
      isOnBattlefield(current.state, instance.recipient.oid) &&
      isCreatureObject(current.state, instance.recipient.oid) &&
      characteristicsOf(current.state, instance.recipient.oid).colors.includes('R') &&
      isOnBattlefield(current.state, instance.sourceOid) &&
      abilitiesOf(current.state, instance.sourceOid).some(
        (ability) =>
          ability.kind === 'static' && ability.modification.kind === 'preventDamageFromSelfToRedCreatures',
      );
    const recipientPlayer = instance.recipient.kind === 'player' ? instance.recipient.player : undefined;
    const preventedBySourceToPlayer =
      canInstancePrevent &&
      canDamageBePrevented(current.state) &&
      recipientPlayer !== undefined &&
      (current.state.turn.preventDamageFromSourceToPlayerThisTurn ?? []).some(
        (entry) =>
          entry.sourceOid === instance.sourceOid &&
          entry.sourceIncarnation === instIncarnation &&
          entry.player === recipientPlayer,
      );
    const preventedBySourceUntilNextTurn =
      canInstancePrevent &&
      canDamageBePrevented(current.state) &&
      (current.state.preventAllDamageFromSourcesUntilNextTurn ?? []).some(
        (entry) => entry.sourceOid === instance.sourceOid && entry.sourceIncarnation === instIncarnation,
      );
    const affectedRecipientController =
      instance.recipient.kind === 'player'
        ? instance.recipient.player
        : tryObject(current.state, instance.recipient.oid)?.zone === 'battlefield'
          ? controllerOf(current.state, instance.recipient.oid)
          : undefined;
    const damageSourceName = lookupObject(current.state.objects, instance.sourceOid)?.card.name;
    const preventedByChosenNameRule =
      canInstancePrevent &&
      canDamageBePrevented(current.state) &&
      affectedRecipientController !== undefined &&
      damageSourceName !== undefined &&
      staticPlayerRuleInstances(
        current.state,
        affectedRecipientController,
        'preventAllDamageFromChosenNameToYouAndYourPermanents',
      ).some(
        (ruleInst) =>
          lookupObject(current.state.objects, ruleInst.sourceOid)?.chosenCardName === damageSourceName,
      );
    if (
      preventedByCreature ||
      preventedBySourceToPlayer ||
      preventedBySourceUntilNextTurn ||
      preventedByChosenNameRule ||
      chantGainLifePlayers.length > 0 ||
      preventedByLightOfSanction ||
      preventedByIndenturedOaf
    ) {
      current = emit(current, {
        type: 'damagePrevented',
        sourceOid: instance.sourceOid,
        target: instance.recipient,
        amount: instance.amount,
      });
      for (const gainPlayer of chantGainLifePlayers) {
        current = gainLife(current, gainPlayer, instance.amount, false);
      }
      continue;
    }
    const applied = replacementsForAllocatedDamage(current.state, instance, remainingAllocations);
    const outcome = applied.outcome;
    remainingAllocations = applied.allocations;
    current = noteReplacements(
      withState(current, { ...current.state, replacements: outcome.replacements }),
      outcome.appliedIds,
      'damage',
    );
    for (const prevention of outcome.preventions) {
      current = emit(current, {
        type: 'damagePrevented',
        sourceOid: instance.sourceOid,
        target: prevention.recipient,
        amount: prevention.amount,
      });
    }
    const rawReplaced = outcome.event;
    let replaced = rawReplaced;
    if (replaced !== null && replaced.kind === 'damage' && replaced.amount > 0) {
      let halvedAmount = replaced.amount;
      for (const permOid of current.state.battlefield) {
        for (const ability of abilitiesOf(current.state, permOid)) {
          if (ability.kind === 'static' && ability.modification.kind === 'halveAllDamageRoundedDown') {
            halvedAmount = Math.floor(halvedAmount / 2);
          }
        }
      }
      if (halvedAmount !== replaced.amount) {
        replaced = { ...replaced, amount: halvedAmount };
      }
    }
    if (replaced !== null && replaced.kind === 'damage' && replaced.amount > 0) {
      let dealt = true;
      if (replaced.recipient.kind === 'permanent') {
        const oid = replaced.recipient.oid;
        // Damage to something that has already left the battlefield is dropped.
        if (!isOnBattlefield(current.state, oid)) {
          dealt = false;
        } else if (
          abilitiesOf(current.state, oid).some(
            (ability) =>
              ability.kind === 'static' && ability.modification.kind === 'damageToSelfBecomesPlusOneCounters',
          )
        ) {
          dealt = false;
          current = placeCounters(current, oid, 'plusOnePlusOne', replaced.amount, replaced.controller);
        } else {
          const asMinusOneCounters =
            replaced.infect === true ||
            replaced.wither === true ||
            (!replaced.combat &&
              isCreatureObject(current.state, oid) &&
              controllerOf(current.state, oid) !== replaced.controller &&
              staticPlayerRuleApplies(
                current.state,
                replaced.controller,
                'noncombatDamageToOpponentCreaturesAsMinusOneCounters',
              ));
          const marked = markPermanent(
            current.state,
            oid,
            replaced.amount,
            replaced.deathtouch,
            asMinusOneCounters,
          );
          current = withState(current, marked.state);
          if (asMinusOneCounters && isCreatureObject(current.state, oid)) {
            current = placeCounters(current, oid, 'minusOneMinusOne', replaced.amount, instance.controller);
          }
          if (hasCardType(marked.state, oid, 'planeswalker') || hasCardType(marked.state, oid, 'battle')) {
            const object = getObject(marked.state, oid);
            current = emit(current, {
              type: 'countersChanged',
              oid,
              plusOnePlusOne: object.counters.plusOnePlusOne,
              minusOneMinusOne: object.counters.minusOneMinusOne,
              ...(hasCardType(marked.state, oid, 'planeswalker')
                ? { loyalty: counterCount(object.counters, 'loyalty') }
                : {}),
              ...(hasCardType(marked.state, oid, 'battle')
                ? { defense: counterCount(object.counters, 'defense') }
                : {}),
            });
          }
          if (marked.battleDefeated) current = emit(current, { type: 'battleDefeated', oid });
        }
      } else {
        const player = replaced.recipient.player;
        const millReplaced =
          replaced.combat &&
          isOnBattlefield(current.state, replaced.sourceOid) &&
          current.state.battlefield.some((permOid) => {
            if (controllerOf(current.state, permOid) !== replaced.controller) return false;
            return abilitiesOf(current.state, permOid).some(
              (ability) =>
                ability.kind === 'static' &&
                ability.modification.kind === 'subtypeCombatDamageToPlayerMillsInstead' &&
                characteristicsOf(current.state, replaced.sourceOid).subtypes.includes(
                  ability.modification.subtype,
                ),
            );
          });
        const szadekReplaced =
          replaced.combat &&
          isOnBattlefield(current.state, replaced.sourceOid) &&
          abilitiesOf(current.state, replaced.sourceOid).some(
            (ability) =>
              ability.kind === 'static' &&
              ability.modification.kind === 'selfCombatDamageToPlayerCountersAndMill',
          );
        if (szadekReplaced) {
          dealt = false;
          current = placeCounters(
            current,
            replaced.sourceOid,
            'plusOnePlusOne',
            replaced.amount,
            replaced.controller,
          );
          for (let i = 0; i < replaced.amount; i += 1) {
            const topOid = current.state.players[player].library[0];
            if (topOid === undefined) break;
            current = moveObject(current, topOid, 'graveyard');
          }
        } else if (millReplaced) {
          dealt = false;
          for (let i = 0; i < replaced.amount; i += 1) {
            const topOid = current.state.players[player].library[0];
            if (topOid === undefined) break;
            current = moveObject(current, topOid, 'graveyard');
          }
        } else {
          const asInfect =
            replaced.infect === true ||
            (current.state.players[player].life <= 0 &&
              staticPlayerRuleApplies(current.state, player, 'damageToYouAsThoughInfectWhenLifeZeroOrLess'));
          const worshipApplies =
            !asInfect &&
            staticPlayerRuleApplies(current.state, player, 'worship') &&
            current.state.battlefield.some(
              (oid) => controllerOf(current.state, oid) === player && isCreatureObject(current.state, oid),
            );
          const currentLife = playerOf(current.state, player).life;
          const effectiveLoss =
            worshipApplies && currentLife > 0 && currentLife - replaced.amount < 1
              ? Math.max(0, currentLife - 1)
              : replaced.amount;
          current = asInfect
            ? givePlayerCounters(current, player, 'poison', replaced.amount)
            : effectiveLoss > 0
              ? loseLife(current, player, effectiveLoss)
              : current;
          if (replaced.combat && replaced.amount > 0) {
            const toxicTotal = totalToxicOf(
              current.state,
              replaced.sourceOid,
              replaced.sourceIncarnation ?? 0,
              replaced.sourceCard,
            );
            if (toxicTotal > 0) {
              current = givePlayerCounters(current, player, 'poison', toxicTotal);
            }
          }
          const damaged = current.state.turn.playersDealtDamageThisTurn;
          const sourceCard = lookupObject(current.state.objects, replaced.sourceOid);
          const sourceIsCreature =
            sourceCard !== undefined && isCreatureObject(current.state, replaced.sourceOid);
          const sourceKey = `${replaced.sourceOid}:${replaced.sourceIncarnation}`;
          const prevCreatures = current.state.turn.creaturesThatDamagedPlayerThisTurn ?? [[], []];
          const nextSeatCreatures =
            sourceIsCreature && !prevCreatures[player].includes(sourceKey)
              ? [...prevCreatures[player], sourceKey]
              : prevCreatures[player];
          const nextCreatures =
            nextSeatCreatures !== prevCreatures[player]
              ? player === 0
                ? ([nextSeatCreatures, prevCreatures[1]] as const)
                : ([prevCreatures[0], nextSeatCreatures] as const)
              : prevCreatures;
          if (!damaged.includes(replaced.recipient.player) || nextCreatures !== prevCreatures) {
            current = withState(current, {
              ...current.state,
              turn: {
                ...current.state.turn,
                playersDealtDamageThisTurn: damaged.includes(replaced.recipient.player)
                  ? damaged
                  : [...damaged, replaced.recipient.player],
                ...(nextCreatures !== prevCreatures
                  ? { creaturesThatDamagedPlayerThisTurn: nextCreatures }
                  : {}),
              },
            });
          }
          if (replaced.combat && replaced.amount > 0 && replaced.sourceIncarnation !== undefined) {
            const hits = current.state.turn.combatDamageCreaturesByPlayerThisTurn ?? [];
            const sourceIncarnation = replaced.sourceIncarnation;
            if (
              !hits.some(
                (hit) =>
                  hit.recipient === player &&
                  hit.sourceOid === replaced.sourceOid &&
                  hit.sourceIncarnation === sourceIncarnation,
              )
            ) {
              const sourceObject = tryObject(current.state, replaced.sourceOid);
              const subtypes =
                sourceObject?.zone === 'battlefield' && (sourceObject.incarnation ?? 0) === sourceIncarnation
                  ? characteristicsOf(current.state, replaced.sourceOid).subtypes
                  : (sourceObject?.lastKnownCopiableCard?.subtypes ?? sourceObject?.card.subtypes ?? []);
              current = withState(current, {
                ...current.state,
                turn: {
                  ...current.state.turn,
                  combatDamageCreaturesByPlayerThisTurn: [
                    ...hits,
                    {
                      recipient: player,
                      sourceOid: replaced.sourceOid,
                      sourceIncarnation,
                      subtypes: [...subtypes],
                    },
                  ],
                },
              });
            }
          }
        }
        if (replaced.combat && dealt) {
          const prevMap = current.state.turn.combatDamageDealersToPlayerThisTurn ?? { 0: [], 1: [] };
          const prevList = prevMap[player] ?? [];
          if (!prevList.some((entry) => entry.oid === replaced.sourceOid)) {
            const sourceSubtypes = current.state.battlefield.includes(replaced.sourceOid)
              ? [...characteristicsOf(current.state, replaced.sourceOid).subtypes]
              : [];
            current = withState(current, {
              ...current.state,
              turn: {
                ...current.state.turn,
                combatDamageDealersToPlayerThisTurn: {
                  ...prevMap,
                  [player]: [...prevList, { oid: replaced.sourceOid, subtypes: sourceSubtypes }],
                },
              },
            });
          }
          // CR 724.2: Whenever a creature deals combat damage to the monarch, its controller becomes the monarch.
          const combatDealerController = current.state.battlefield.includes(replaced.sourceOid)
            ? controllerOf(current.state, replaced.sourceOid)
            : tryObject(current.state, replaced.sourceOid)?.controller;
          if (current.state.monarch === player) {
            if (combatDealerController !== undefined && combatDealerController !== player) {
              current = becomeMonarch(current, combatDealerController);
            }
          }
          // Forth Eorlingas!: whenever one or more creatures you control deal combat damage to a player this turn, become the monarch.
          if (
            combatDealerController !== undefined &&
            current.state.turn.combatDamageBecomeMonarchThisTurn?.includes(combatDealerController) === true &&
            current.state.monarch !== combatDealerController
          ) {
            current = becomeMonarch(current, combatDealerController);
          }
          // CR 701.52b Tier 4: Whenever your Ring-bearer deals combat damage to a player, each opponent loses 3 life.
          if (isRingBearer(current.state, replaced.sourceOid)) {
            const dealerController = current.state.battlefield.includes(replaced.sourceOid)
              ? controllerOf(current.state, replaced.sourceOid)
              : tryObject(current.state, replaced.sourceOid)?.controller;
            if (dealerController !== undefined && ringTierOf(current.state, dealerController) >= 4) {
              current = loseLife(current, opponentOf(dealerController), 3);
            }
          }
        }
      }
      if (dealt) {
        const sourceIncarnation = replaced.sourceIncarnation;
        if (sourceIncarnation === undefined) {
          throw new Error(`damage event from ${replaced.sourceOid} lost its source incarnation`);
        }
        const paladinGrants = current.state.turn.paladinOfPrahvLifeGrants ?? [];
        for (const grant of paladinGrants) {
          if (
            grant.oid === replaced.sourceOid &&
            grant.incarnation === sourceIncarnation &&
            replaced.amount > 0
          ) {
            current = gainLife(current, grant.controller, replaced.amount, false);
          }
        }
        const sources = current.state.turn.damageSourcesThisTurn ?? [];
        if (
          !sources.some(
            (source) => source.oid === replaced.sourceOid && source.incarnation === sourceIncarnation,
          )
        ) {
          current = withState(current, {
            ...current.state,
            turn: {
              ...current.state.turn,
              damageSourcesThisTurn: [
                ...sources,
                { oid: replaced.sourceOid, incarnation: sourceIncarnation },
              ],
            },
          });
        }
        if (replaced.recipient.kind === 'player') {
          const recipientPlayer = replaced.recipient.player;
          const toPlayer = current.state.turn.damageSourcesToPlayersThisTurn ?? [];
          if (
            !toPlayer.some(
              (entry) =>
                entry.oid === replaced.sourceOid &&
                entry.incarnation === sourceIncarnation &&
                entry.player === recipientPlayer,
            )
          ) {
            current = withState(current, {
              ...current.state,
              turn: {
                ...current.state.turn,
                damageSourcesToPlayersThisTurn: [
                  ...toPlayer,
                  {
                    oid: replaced.sourceOid,
                    incarnation: sourceIncarnation,
                    player: recipientPlayer,
                  },
                ],
              },
            });
          }
          if (replaced.combat) {
            const granted = current.state.turn.grantedCombatDrawTriggers ?? [];
            const matching = granted.filter(
              (entry) => entry.oid === replaced.sourceOid && entry.incarnation === sourceIncarnation,
            );
            for (let i = 0; i < matching.length; i += 1) {
              current = drawCards(current, replaced.controller, 1);
            }
          }
        }
        if (
          replaced.recipient.kind === 'permanent' &&
          isCreatureObject(current.state, replaced.recipient.oid)
        ) {
          const oid = replaced.recipient.oid;
          const incarnation = lookupObject(current.state.objects, oid)?.incarnation ?? 0;
          const pairs = current.state.turn.damagedBySourceThisTurn ?? [];
          if (
            !pairs.some(
              (pair) =>
                pair.sourceOid === replaced.sourceOid &&
                pair.sourceIncarnation === sourceIncarnation &&
                pair.oid === oid &&
                pair.incarnation === incarnation,
            )
          ) {
            current = withState(current, {
              ...current.state,
              turn: {
                ...current.state.turn,
                damagedBySourceThisTurn: [
                  ...pairs,
                  { sourceOid: replaced.sourceOid, sourceIncarnation, oid, incarnation },
                ],
              },
            });
          }
          const damaged = current.state.turn.damagedThisTurn ?? [];
          if (!damaged.some((entry) => entry.oid === oid && entry.incarnation === incarnation)) {
            current = withState(current, {
              ...current.state,
              turn: { ...current.state.turn, damagedThisTurn: [...damaged, { oid, incarnation }] },
            });
          }
          if (instance.damagedCreaturesAttackThisTurnIfAble === true) {
            current = withState(current, {
              ...current.state,
              turnCombatRules: [
                ...current.state.turnCombatRules,
                { rule: 'attacksThisTurnIfAble', sourceOid: instance.sourceOid, subject: oid },
              ],
            });
          }
        }
        if (
          replaced.recipient.kind === 'permanent' &&
          replaced.exileDamagedCreatureIfItWouldDieThisTurn === true &&
          isCreatureObject(current.state, replaced.recipient.oid)
        ) {
          const oid = replaced.recipient.oid;
          const incarnation = lookupObject(current.state.objects, oid)?.incarnation ?? 0;
          const marked = current.state.turn.damageLinkedDeathExileThisTurn ?? [];
          if (!marked.some((entry) => entry.oid === oid && entry.incarnation === incarnation)) {
            current = withState(current, {
              ...current.state,
              nextId: current.state.nextId + 1,
              turn: {
                ...current.state.turn,
                damageLinkedDeathExileThisTurn: [
                  ...marked,
                  {
                    oid,
                    incarnation,
                    sourceOid: replaced.sourceOid,
                    sourceIncarnation,
                    controller: replaced.controller,
                    timestamp: current.state.nextId,
                  },
                ],
              },
            });
          }
        }
        const event: Extract<GameEvent, { type: 'damageDealt' }> = {
          type: 'damageDealt',
          sourceOid: replaced.sourceOid,
          target: replaced.recipient,
          amount: replaced.amount,
          deathtouch: replaced.deathtouch,
          combat: replaced.combat,
        };
        if (replaced.combat && replaced.recipient.kind === 'player') {
          const recipientPlayer = replaced.recipient.player;
          const prev = current.state.turn.combatDamageDealtPlayersByObject ?? [];
          if (
            !prev.some(
              (entry) =>
                entry.oid === replaced.sourceOid &&
                entry.incarnation === sourceIncarnation &&
                entry.player === recipientPlayer,
            )
          ) {
            current = withState(current, {
              ...current.state,
              turn: {
                ...current.state.turn,
                combatDamageDealtPlayersByObject: [
                  ...prev,
                  { oid: replaced.sourceOid, incarnation: sourceIncarnation, player: recipientPlayer },
                ],
              },
            });
          }
        }
        const commander = current.state.commander;
        if (replaced.combat && replaced.recipient.kind === 'player' && commander !== undefined) {
          const owner =
            commander.cards[0] === replaced.sourceOid
              ? 0
              : commander.cards[1] === replaced.sourceOid
                ? 1
                : undefined;
          if (owner !== undefined) {
            const player = replaced.recipient.player;
            const row = commander.damage[player];
            const updated =
              owner === 0
                ? ([row[0] + replaced.amount, row[1]] as const)
                : ([row[0], row[1] + replaced.amount] as const);
            const damage =
              player === 0
                ? ([updated, commander.damage[1]] as const)
                : ([commander.damage[0], updated] as const);
            current = withState(current, { ...current.state, commander: { ...commander, damage } });
          }
        }
        if (dealtEvents.length === 0) firstDealtIndex = current.events.length;
        const sourceObject = lookupObject(current.state.objects, replaced.sourceOid);
        const activeSourceCard =
          replaced.sourceCard ??
          (sourceObject?.zone === 'stack' ? (sourceObject.faceCard ?? sourceObject.card) : undefined);
        const sourceSpell =
          activeSourceCard !== undefined &&
          (activeSourceCard.kind === 'instant' || activeSourceCard.kind === 'sorcery')
            ? activeSourceCard.kind
            : undefined;
        dealtEvents.push({
          ...event,
          sourceController: replaced.controller,
          ...(sourceSpell === undefined ? {} : { sourceSpell }),
        });
        current = emit(current, event);
        if (replaced.amount > 0) {
          const srcKey = `${replaced.sourceOid}:${String(replaced.sourceIncarnation)}`;
          const prevMap = current.state.turn.sourceDamageDealtThisTurn ?? {};
          const nextMap = { ...prevMap, [srcKey]: (prevMap[srcKey] ?? 0) + replaced.amount };
          let nextTurn = { ...current.state.turn, sourceDamageDealtThisTurn: nextMap };
          if (replaced.recipient.kind === 'permanent') {
            const targetObj = lookupObject(current.state.objects, replaced.recipient.oid);
            if (targetObj !== undefined) {
              nextTurn = {
                ...nextTurn,
                damagedByThisTurn: [
                  ...(nextTurn.damagedByThisTurn ?? []),
                  {
                    targetOid: replaced.recipient.oid,
                    targetIncarnation: targetObj.incarnation ?? 0,
                    sourceOid: replaced.sourceOid,
                    sourceIncarnation: replaced.sourceIncarnation ?? 0,
                  },
                ],
              };
            }
          }
          current = withState(current, { ...current.state, turn: nextTurn });
        }
        if (
          replaced.combat &&
          replaced.amount > 0 &&
          (replaced.recipient.kind === 'player' ||
            (replaced.recipient.kind === 'permanent' &&
              hasCardType(current.state, replaced.recipient.oid, 'planeswalker')))
        ) {
          for (const watch of current.state.delayedCombatDamageDrawWatches ?? []) {
            if (watch.oid === replaced.sourceOid && watch.incarnation === replaced.sourceIncarnation) {
              current = drawCards(current, watch.controller, replaced.amount);
            }
          }
        }
        if (replaced.lifelink) {
          lifelinkGains.set(
            replaced.controller,
            (lifelinkGains.get(replaced.controller) ?? 0) + replaced.amount,
          );
        }
      }
    }

    for (const followUp of outcome.damageFollowUps) {
      current = applyDamageReplacementFollowUp(current, followUp.effect, followUp.amount);
    }
  }

  if ((current.state.delayedCombatDamageLootWatches ?? []).length > 0 && dealtEvents.length > 0) {
    for (const watch of current.state.delayedCombatDamageLootWatches ?? []) {
      const damagedPlayers = new Set<PlayerId>();
      for (const ev of dealtEvents) {
        if (
          ev.combat &&
          ev.amount > 0 &&
          ev.target.kind === 'player' &&
          controllerOf(current.state, ev.sourceOid) === watch.controller
        ) {
          damagedPlayers.add(ev.target.player);
        }
      }
      for (let i = 0; i < damagedPlayers.size; i += 1) {
        current = drawCards(current, watch.controller, 1);
        const hand = current.state.players[watch.controller].hand;
        if (hand.length > 0) {
          const discardOid = hand[hand.length - 1]!;
          current = moveObject(current, discardOid, 'graveyard');
          current = emit(current, { type: 'cardsDiscarded', player: watch.controller, oids: [discardOid] });
        }
      }
    }
  }

  if ((current.state.combatDamageLifeFloorEmblems ?? []).length > 0 && dealtEvents.length > 0) {
    for (const emblem of current.state.combatDamageLifeFloorEmblems ?? []) {
      const opp = opponentOf(emblem.player);
      const hitOpp = dealtEvents.some(
        (ev) =>
          ev.combat &&
          ev.amount > 0 &&
          ev.target.kind === 'player' &&
          ev.target.player === opp &&
          controllerOf(current.state, ev.sourceOid) === emblem.player &&
          hasCardType(current.state, ev.sourceOid, 'creature'),
      );
      if (hitOpp) {
        const lostThisTurn = current.state.turn.lifeLostThisTurn[opp];
        if (lostThisTurn < emblem.floor) {
          current = loseLife(current, opp, emblem.floor - lostThisTurn);
        }
      }
    }
  }

  for (const player of [0, 1] as const) {
    const gained = lifelinkGains.get(player);
    if (gained !== undefined && gained > 0) current = gainLife(current, player, gained, true);
  }
  return dealtEvents.length === 0
    ? current
    : { ...current, damageBatches: { ...current.damageBatches, [firstDealtIndex]: dealtEvents } };
}

/**
 * Applies one simultaneous damage batch, pausing for CR 615.7 when a numeric
 * shield cannot cover every source it can reach.
 */
export function applyDamage(trace: Trace, instances: readonly DamageInstance[]): Trace {
  let workingTrace = trace;
  let workingInstances = instances;
  const preventableGlobal = canDamageBePreventedByRule(workingTrace.state);
  const preventedSources = new Set([
    ...(workingTrace.state.turn.preventedSourceOidsThisTurn ?? []),
    ...(workingTrace.state.preventAllDamageFromOidsThisTurn ?? []),
  ]);
  const attackers = new Set(workingTrace.state.combat.attacks.map((a) => a.oid));

  const filtered: DamageInstance[] = [];
  for (let inst of workingInstances) {
    if (inst.amount <= 0) continue;
    const canPrevent =
      preventableGlobal && inst.preventable && !sourceDamageCantBePrevented(workingTrace.state, inst);
    // Burrenton Forge-Tender: prevent all damage from chosen color source this turn.
    if (canPrevent && preventedSources.has(inst.sourceOid)) continue;
    // Dolmen Gate: prevent all combat damage to attacking creatures you control.
    if (
      canPrevent &&
      inst.combat &&
      inst.recipient.kind === 'permanent' &&
      attackers.has(inst.recipient.oid) &&
      preventsCombatDamageToAttackingCreatures(
        workingTrace.state,
        controllerOf(workingTrace.state, inst.recipient.oid),
      )
    ) {
      continue;
    }
    // Iroas, God of Victory: prevent ALL damage (combat & noncombat) to attacking creatures you control.
    if (
      canPrevent &&
      inst.recipient.kind === 'permanent' &&
      attackers.has(inst.recipient.oid) &&
      staticPlayerRuleApplies(
        workingTrace.state,
        controllerOf(workingTrace.state, inst.recipient.oid),
        'preventAllDamageToAttackingCreaturesYouControl',
      )
    ) {
      continue;
    }
    // Losheel, Clockwork Scholar: prevent all combat damage to attacking artifact creatures you control.
    if (
      canPrevent &&
      inst.combat &&
      inst.recipient.kind === 'permanent' &&
      attackers.has(inst.recipient.oid) &&
      hasCardType(workingTrace.state, inst.recipient.oid, 'artifact') &&
      staticPlayerRuleApplies(
        workingTrace.state,
        controllerOf(workingTrace.state, inst.recipient.oid),
        'preventCombatDamageToAttackingArtifactCreatures',
      )
    ) {
      continue;
    }
    // Kiora +1: prevent all damage dealt to and dealt by target permanent until controller's next turn.
    if (
      canPrevent &&
      (workingTrace.state.untilNextTurnDamagePrevention ?? []).some((entry) => {
        const targetObj = lookupObject(workingTrace.state.objects, entry.targetOid);
        if (targetObj?.zone !== 'battlefield' || (targetObj.incarnation ?? 0) !== entry.targetIncarnation) {
          return false;
        }
        return (
          inst.sourceOid === entry.targetOid ||
          (inst.recipient.kind === 'permanent' && inst.recipient.oid === entry.targetOid)
        );
      })
    ) {
      continue;
    }
    // Stonewise Fortifier: prevent all damage dealt to this creature by target creature this turn.
    if (
      canPrevent &&
      inst.recipient.kind === 'permanent' &&
      (workingTrace.state.turn.creatureToSelfDamagePreventions ?? []).some(
        (entry) =>
          entry.recipientOid === (inst.recipient as { readonly oid: ObjectId }).oid &&
          entry.sourceOid === inst.sourceOid,
      )
    ) {
      continue;
    }
    // Avacyn, Guardian Angel: prevent all damage to target creature/player/planeswalker by sources of chosen color.
    if (canPrevent && (workingTrace.state.turn.colorDamagePreventions ?? []).length > 0) {
      const srcObj = lookupObject(workingTrace.state.objects, inst.sourceOid);
      const srcColors =
        srcObj?.zone === 'battlefield'
          ? characteristicsOf(workingTrace.state, inst.sourceOid).colors
          : (inst.sourceCard?.colors ?? srcObj?.card.colors ?? []);
      const preventedByColor = (workingTrace.state.turn.colorDamagePreventions ?? []).some(
        (entry) =>
          srcColors.includes(entry.color) &&
          ((entry.recipient.kind === 'player' &&
            inst.recipient.kind === 'player' &&
            entry.recipient.player === inst.recipient.player) ||
            (entry.recipient.kind === 'permanent' &&
              inst.recipient.kind === 'permanent' &&
              entry.recipient.oid === inst.recipient.oid)),
      );
      if (preventedByColor) continue;
    }
    // Acolyte's Reward: prevent next X devotion damage to target creature and reflect prevented damage.
    let currentInst = inst;
    if (
      canPrevent &&
      currentInst.recipient.kind === 'permanent' &&
      (workingTrace.state.turn.devotionDamagePreventions ?? []).length > 0
    ) {
      const list = workingTrace.state.turn.devotionDamagePreventions ?? [];
      const recipOid = currentInst.recipient.oid;
      const idx = list.findIndex((entry) => entry.creatureOid === recipOid && entry.remaining > 0);
      if (idx >= 0) {
        const entry = list[idx]!;
        const prevented = Math.min(currentInst.amount, entry.remaining);
        const nextList = list.map((e, i) => (i === idx ? { ...e, remaining: e.remaining - prevented } : e));
        workingTrace = withState(workingTrace, {
          ...workingTrace.state,
          turn: { ...workingTrace.state.turn, devotionDamagePreventions: nextList },
        });
        if (prevented > 0 && entry.reflectTarget !== null) {
          const reflectRecipient: DamageRecipient | null =
            entry.reflectTarget.kind === 'player'
              ? { kind: 'player', player: entry.reflectTarget.player }
              : entry.reflectTarget.kind === 'permanent'
                ? { kind: 'permanent', oid: entry.reflectTarget.oid }
                : null;
          if (reflectRecipient !== null) {
            workingTrace = applyDamage(workingTrace, [
              {
                sourceOid: entry.sourceOid,
                controller: entry.controller,
                recipient: reflectRecipient,
                amount: prevented,
                combat: false,
                preventable: true,
                deathtouch: false,
                lifelink: false,
                sourceCard: entry.sourceCard,
              },
            ]);
          }
        }
        if (prevented >= currentInst.amount) continue;
        currentInst = { ...currentInst, amount: currentInst.amount - prevented };
      }
    }
    // Ajani Steadfast -7 emblem: prevent all but 1 damage to owner or planeswalkers they control.
    if (
      canPrevent &&
      currentInst.amount > 1 &&
      (workingTrace.state.preventAllButOneEmblems ?? []).length > 0
    ) {
      const affectedPlayer =
        currentInst.recipient.kind === 'player'
          ? currentInst.recipient.player
          : hasCardType(workingTrace.state, currentInst.recipient.oid, 'planeswalker')
            ? controllerOf(workingTrace.state, currentInst.recipient.oid)
            : null;
      if (
        affectedPlayer !== null &&
        (workingTrace.state.preventAllButOneEmblems ?? []).includes(affectedPlayer)
      ) {
        currentInst = { ...currentInst, amount: 1 };
      }
    }
    inst = currentInst;
    // Purity: prevent noncombat damage to you and gain that much life.
    if (
      canPrevent &&
      !inst.combat &&
      inst.recipient.kind === 'player' &&
      preventsNoncombatDamageToPlayerWithLifeGain(workingTrace.state, inst.recipient.player)
    ) {
      workingTrace = gainLife(workingTrace, inst.recipient.player, inst.amount, false);
      continue;
    }
    // Vigor: prevent damage to another creature you control and put +1/+1 counters on it.
    if (
      canPrevent &&
      inst.recipient.kind === 'permanent' &&
      isCreatureObject(workingTrace.state, inst.recipient.oid)
    ) {
      const recipOid = inst.recipient.oid;
      const recipController = controllerOf(workingTrace.state, recipOid);
      const hasOtherVigor =
        hasOtherCreatureDamageToCountersRule(workingTrace.state, recipController) &&
        workingTrace.state.battlefield.some(
          (id) =>
            id !== recipOid &&
            controllerOf(workingTrace.state, id) === recipController &&
            abilitiesOf(workingTrace.state, id).some(
              (ab) =>
                ab.kind === 'staticGameRule' &&
                ab.rule === 'preventDamageToOtherControlledCreaturesPutCounters',
            ),
        );
      if (hasOtherVigor) {
        workingTrace = placeCounters(workingTrace, recipOid, 'plusOnePlusOne', inst.amount);
        continue;
      }
    }
    // Hostility: prevent spell damage to an opponent and create 3/1 red Elemental Shaman haste tokens.
    if (
      canPrevent &&
      !inst.combat &&
      inst.recipient.kind === 'player' &&
      inst.recipient.player !== inst.controller &&
      hasSpellDamageToOpponentTokensRule(workingTrace.state, inst.controller)
    ) {
      const srcObj = tryObject(workingTrace.state, inst.sourceOid);
      const isSpell =
        srcObj?.zone === 'stack' || srcObj?.card.kind === 'instant' || srcObj?.card.kind === 'sorcery';
      if (isSpell) {
        for (let k = 0; k < inst.amount; k += 1) {
          workingTrace = createToken(workingTrace, inst.controller, {
            name: 'Elemental Shaman',
            power: 3,
            toughness: 1,
            colors: ['R'],
            subtypes: ['Elemental', 'Shaman'],
            keywords: ['haste'],
            abilities: [],
          });
        }
        continue;
      }
    }
    filtered.push(inst);
  }
  workingInstances = filtered;

  const normalized = normalizedDamageInstances(workingTrace.state, workingInstances);
  let remainingInstances = [...normalized];
  // CR 615.1: prevent all damage dealt this turn by creatures opponents control (Obscuring Haze).
  const preventOppCreatures = workingTrace.state.turn.preventAllDamageByOpponentsCreatures ?? [];
  if (preventOppCreatures.length > 0 && canDamageBePrevented(workingTrace.state)) {
    remainingInstances = remainingInstances.filter((inst) => {
      if (!inst.preventable || inst.amount <= 0 || sourceDamageCantBePrevented(workingTrace.state, inst)) {
        return true;
      }
      const srcObj = tryObject(workingTrace.state, inst.sourceOid);
      const isCreatureSource =
        isCreatureObject(workingTrace.state, inst.sourceOid) ||
        (srcObj?.zone !== 'battlefield' && inst.sourceCard?.kind === 'creature');
      if (!isCreatureSource) return true;
      return !preventOppCreatures.some((p) => opponentOf(p) === inst.controller);
    });
  }
  // CR 615.1 / 614.1: redirect next N damage from source creature to target creature (en-Kor cycle).
  const enKorShields = workingTrace.state.turn.enKorRedirectShields ?? [];
  if (enKorShields.length > 0 && canDamageBePrevented(workingTrace.state)) {
    const updatedShields = enKorShields.map((s) => ({ ...s }));
    const redirectedInstances: DamageInstance[] = [];
    for (const inst of remainingInstances) {
      if (
        !inst.preventable ||
        inst.amount <= 0 ||
        inst.recipient.kind !== 'permanent' ||
        sourceDamageCantBePrevented(workingTrace.state, inst)
      ) {
        redirectedInstances.push(inst);
        continue;
      }
      let left = inst.amount;
      for (const shield of updatedShields) {
        if (left <= 0) break;
        if (shield.remaining <= 0 || shield.fromOid !== inst.recipient.oid) continue;
        const destObj = tryObject(workingTrace.state, shield.toOid);
        if (destObj?.zone !== 'battlefield' || (destObj.incarnation ?? 0) !== shield.toIncarnation) continue;
        const shifted = Math.min(left, shield.remaining);
        left -= shifted;
        shield.remaining -= shifted;
        redirectedInstances.push({
          ...inst,
          recipient: { kind: 'permanent', oid: shield.toOid },
          amount: shifted,
        });
      }
      if (left > 0) {
        redirectedInstances.push({ ...inst, amount: left });
      }
    }
    remainingInstances = redirectedInstances;
    const keptEnKor = updatedShields.filter((s) => s.remaining > 0);
    if (keptEnKor.length > 0) {
      workingTrace = withState(workingTrace, {
        ...workingTrace.state,
        turn: { ...workingTrace.state.turn, enKorRedirectShields: keptEnKor },
      });
    } else {
      const { enKorRedirectShields: _clearedEnKor, ...turnRest } = workingTrace.state.turn;
      workingTrace = withState(workingTrace, { ...workingTrace.state, turn: turnRest });
    }
  }
  // CR 615.1 / 615.7: prevent next N damage from a chosen source to you and/or permanents you control & retaliate (Refraction Trap).
  const chosenShields = workingTrace.state.turn.chosenSourcePreventionShields ?? [];
  if (chosenShields.length > 0 && canDamageBePrevented(workingTrace.state)) {
    const updatedChosen = chosenShields.map((s) => ({ ...s }));
    const retaliations: DamageInstance[] = [];
    for (const shield of updatedChosen) {
      if (shield.remaining <= 0) continue;
      const matchesRecipient = (inst: DamageInstance): boolean => {
        if (!inst.preventable || inst.amount <= 0 || sourceDamageCantBePrevented(workingTrace.state, inst)) {
          return false;
        }
        if (inst.recipient.kind === 'player') return inst.recipient.player === shield.player;
        const perm = tryObject(workingTrace.state, inst.recipient.oid);
        return (
          perm?.zone === 'battlefield' &&
          controllerOf(workingTrace.state, inst.recipient.oid) === shield.player
        );
      };
      if (shield.boundDamageSourceOid === null) {
        let bestSource: ObjectId | null = null;
        let bestTotal = 0;
        const totals = new Map<ObjectId, number>();
        for (const inst of remainingInstances) {
          if (!matchesRecipient(inst)) continue;
          const total = (totals.get(inst.sourceOid) ?? 0) + inst.amount;
          totals.set(inst.sourceOid, total);
          if (total > bestTotal) {
            bestTotal = total;
            bestSource = inst.sourceOid;
          }
        }
        if (bestSource !== null) {
          shield.boundDamageSourceOid = bestSource;
        }
      }
      if (shield.boundDamageSourceOid === null) continue;
      let preventedTotal = 0;
      const nextRemaining: DamageInstance[] = [];
      for (const inst of remainingInstances) {
        if (
          shield.remaining > 0 &&
          inst.sourceOid === shield.boundDamageSourceOid &&
          matchesRecipient(inst)
        ) {
          const prevented = Math.min(inst.amount, shield.remaining);
          shield.remaining -= prevented;
          preventedTotal += prevented;
          if (inst.amount > prevented) {
            nextRemaining.push({ ...inst, amount: inst.amount - prevented });
          }
        } else {
          nextRemaining.push(inst);
        }
      }
      remainingInstances = nextRemaining;
      if (preventedTotal > 0 && shield.retaliateTarget !== null && shield.retaliateTarget.kind !== 'spell') {
        if (shield.retaliateTarget.kind === 'player') {
          retaliations.push({
            sourceOid: shield.sourceOid,
            controller: shield.player,
            recipient: { kind: 'player', player: shield.retaliateTarget.player },
            amount: preventedTotal,
            deathtouch: false,
            lifelink: false,
            combat: false,
            preventable: true,
            sourceCard: shield.sourceCard,
          });
        } else if (shield.retaliateTarget.kind === 'permanent') {
          const targetObj = tryObject(workingTrace.state, shield.retaliateTarget.oid);
          if (
            targetObj?.zone === 'battlefield' &&
            (shield.retaliateTargetIncarnation === undefined ||
              (targetObj.incarnation ?? 0) === shield.retaliateTargetIncarnation)
          ) {
            retaliations.push({
              sourceOid: shield.sourceOid,
              controller: shield.player,
              recipient: { kind: 'permanent', oid: shield.retaliateTarget.oid },
              amount: preventedTotal,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
              sourceCard: shield.sourceCard,
            });
          }
        }
      }
    }
    const keptChosen = updatedChosen.filter((s) => s.remaining > 0);
    if (keptChosen.length > 0) {
      workingTrace = withState(workingTrace, {
        ...workingTrace.state,
        turn: { ...workingTrace.state.turn, chosenSourcePreventionShields: keptChosen },
      });
    } else {
      const { chosenSourcePreventionShields: _clearedChosen, ...turnRest } = workingTrace.state.turn;
      workingTrace = withState(workingTrace, { ...workingTrace.state, turn: turnRest });
    }
    if (retaliations.length > 0) {
      remainingInstances = [...remainingInstances, ...retaliations];
    }
  }
  const shields = workingTrace.state.turn.deflectNextDamageShields ?? [];
  if (shields.length > 0 && canDamageBePrevented(workingTrace.state)) {
    const consumedShields = new Set<number>();
    const retaliations: DamageInstance[] = [];
    for (let sIdx = 0; sIdx < shields.length; sIdx += 1) {
      const shield = shields[sIdx]!;
      let bestIdx = -1;
      for (let i = 0; i < remainingInstances.length; i += 1) {
        const inst = remainingInstances[i]!;
        if (
          inst.preventable &&
          !sourceDamageCantBePrevented(workingTrace.state, inst) &&
          inst.amount > 0 &&
          inst.recipient.kind === 'player' &&
          inst.recipient.player === shield.player
        ) {
          if (bestIdx === -1 || inst.amount > remainingInstances[bestIdx]!.amount) {
            bestIdx = i;
          }
        }
      }
      if (bestIdx !== -1) {
        const prevented = remainingInstances[bestIdx]!;
        remainingInstances.splice(bestIdx, 1);
        consumedShields.add(sIdx);
        retaliations.push({
          sourceOid: shield.sourceOid,
          controller: shield.player,
          recipient: { kind: 'player', player: prevented.controller },
          amount: prevented.amount,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
          sourceCard: shield.sourceCard,
        });
      }
    }
    if (consumedShields.size > 0) {
      const keptShields = shields.filter((_, i) => !consumedShields.has(i));
      workingTrace = withState(workingTrace, {
        ...workingTrace.state,
        turn: {
          ...workingTrace.state.turn,
          ...(keptShields.length > 0 ? { deflectNextDamageShields: keptShields } : {}),
        },
      });
      if (keptShields.length === 0) {
        const { deflectNextDamageShields: _cleared, ...turnRest } = workingTrace.state.turn;
        workingTrace = withState(workingTrace, { ...workingTrace.state, turn: turnRest });
      }
      remainingInstances = [...remainingInstances, ...retaliations];
    }
  }

  // Track cumulative player damage dealt this turn (Spinerock Knoll).
  let p0Dmg = workingTrace.state.turn.damageDealtToPlayersThisTurn?.[0] ?? 0;
  let p1Dmg = workingTrace.state.turn.damageDealtToPlayersThisTurn?.[1] ?? 0;
  let sawPlayerDmg = false;
  for (const inst of remainingInstances) {
    if (inst.recipient.kind === 'player' && inst.amount > 0) {
      sawPlayerDmg = true;
      if (inst.recipient.player === 0) p0Dmg += inst.amount;
      else p1Dmg += inst.amount;
    }
  }
  if (sawPlayerDmg) {
    workingTrace = withState(workingTrace, {
      ...workingTrace.state,
      turn: {
        ...workingTrace.state.turn,
        damageDealtToPlayersThisTurn: [p0Dmg, p1Dmg],
      },
    });
  }

  const canonical = canonicalDamageInstances(remainingInstances);
  const plans = damagePreventionPlans(workingTrace.state, canonical);
  return plans.length === 0
    ? applyDamageNow(workingTrace, remainingInstances)
    : awaitDamagePrevention(workingTrace, canonical, plans);
}

/** Banks one source share and applies the batch after the final share is known. */
export function answerDamagePrevention(trace: Trace, sourceOid: ObjectId, amount: number): Trace {
  const pending = trace.state.pendingDamagePrevention;
  if (pending === undefined) throw new Error('answerDamagePrevention: no allocation is pending');
  const source = pending.plan.sources[0];
  if (source === undefined || source.sourceOid !== sourceOid) {
    throw new Error('answerDamagePrevention: the submitted source is not being allocated');
  }
  const advanced = advanceDamagePrevention({
    ...pending,
    plan: { ...pending.plan, sources: pending.plan.sources.slice(1) },
    remainingAmount: pending.remainingAmount - amount,
    chosen: [
      ...pending.chosen,
      { sourceOid, ...(source.recipient === undefined ? {} : { recipient: source.recipient }), amount },
    ],
  });
  if (advanced.kind === 'choice') {
    return withState(trace, {
      ...trace.state,
      turn: {
        ...trace.state.turn,
        priority: null,
        awaiting: 'damagePrevention',
        awaitingPlayer: advanced.pending.player,
      },
      pendingDamagePrevention: advanced.pending,
    });
  }
  const clearedTurn = {
    ...trace.state.turn,
    priority: null,
    awaiting: null,
    awaitingPlayer: null,
  };
  const { pendingDamagePrevention: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, { ...withoutPending, turn: clearedTurn });
  return applyDamageNow(cleared, advanced.instances, advanced.allocations);
}

/** Damage already marked on a permanent, 0 when it is not on the battlefield. */
export function markedDamage(state: GameState, oid: ObjectId): number {
  const object = tryObject(state, oid);
  return object === undefined || object.zone !== 'battlefield' ? 0 : object.damage;
}
