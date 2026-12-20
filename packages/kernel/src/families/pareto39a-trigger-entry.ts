/**
 * Pareto 39A CR-faithful kernel executions for top post-Pareto-38 `trigger.entry`
 * and ability-worded ETB clusters:
 * - `pareto39aEntryRemovalAndControl`
 * - `pareto39aEntryDamageLifeAndStats`
 * - `pareto39aEntryLibraryAndCardFlow`
 * - `pareto39aEntryGraveyardAndExile`
 */
import {
  cardManaValue,
  isCastable,
  isGrantableKeywordAbilityKind,
  mana,
  printedCardTypes,
  type BasicLandType,
  type Card,
  type Color,
  type EffectOf,
  type GrantableKeyword,
} from '@mtg/dsl';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ColorChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type EffectDuration,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsIndefinitely, grantExileCastsThisTurn } from '../exile-casting';
import { canPlayerLoseGame } from '../game-rules';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { executePayment, planPayment } from '../mana';
import { givePlayerCounters } from '../player-counters';
import { discardFromHand } from '../scry';
import type { GameObject, GameState } from '../state';
import { playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import {
  battlefieldObjects,
  creaturesControlledBy,
  drawCards,
  holdTapped,
  landsControlledBy,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

type ApplyContext = Parameters<EffectExecution<'pareto39aEntryRemovalAndControl'>['apply']>[1];
type RemovalControlEffect = EffectOf<'pareto39aEntryRemovalAndControl'>;
type DamageStatsEffect = EffectOf<'pareto39aEntryDamageLifeAndStats'>;
type LibraryCardFlowEffect = EffectOf<'pareto39aEntryLibraryAndCardFlow'>;
type GraveyardExileEffect = EffectOf<'pareto39aEntryGraveyardAndExile'>;

const BASIC_LAND_TYPES: readonly BasicLandType[] = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];

function targetOidOf(target: ApplyContext['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function targetPlayerOf(target: ApplyContext['target']): PlayerId | undefined {
  return target !== null && target.kind === 'player' ? target.player : undefined;
}

function targetOidsOf(ctx: ApplyContext): readonly ObjectId[] {
  const out: ObjectId[] = [];
  if (ctx.multiTarget !== undefined && ctx.multiTarget.length > 0) {
    for (const t of ctx.multiTarget) {
      if (t.kind !== 'player') out.push(t.oid);
    }
  } else {
    const single = targetOidOf(ctx.target);
    if (single !== undefined) out.push(single);
  }
  return out;
}

function noncombatDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
): DamageInstance {
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
  };
}

function appendContinuous(trace: Trace, mod: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, mod],
  });
}

function grantKeywords(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keywords: readonly GrantableKeyword[],
  duration: EffectDuration,
): Trace {
  if (oids.length === 0 || keywords.length === 0) return trace;
  const plain = keywords.filter((k) => !isGrantableKeywordAbilityKind(k));
  const abilityKws = keywords.filter((k) => isGrantableKeywordAbilityKind(k)).map((k) => ({ kind: k }));
  const mod: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'abilityChange',
    layer: '6',
    affects: objectFilter({ oids: [...oids] }),
    addKeywords: plain,
    removeKeywords: [],
    addKeywordAbilities: abilityKws,
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function addPump(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (oids.length === 0 || (power === 0 && toughness === 0)) return trace;
  const mod: PtModEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'ptMod',
    layer: '7c',
    affects: objectFilter({ oids: [...oids] }),
    power,
    toughness,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function setBasePt(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  power: number,
  toughness: number,
  duration: EffectDuration = 'permanent',
): Trace {
  const mod: PtSetEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'ptSet',
    layer: '7b',
    affects: onlyObject(oid),
    power,
    toughness,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function setControl(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  newController: PlayerId,
  duration: EffectDuration,
): Trace {
  const mod: ControlEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'control',
    layer: '2',
    affects: onlyObject(oid),
    controller: newController,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function linkExileUntilLeaves(trace: Trace, sourceOid: ObjectId, exiledOid: ObjectId): Trace {
  const src = tryObject(trace.state, sourceOid);
  const exiled = tryObject(trace.state, exiledOid);
  if (!src || src.zone !== 'battlefield' || !exiled || exiled.zone !== 'exile') return trace;
  const inc = exiled.incarnation ?? 0;
  const existing = src.returnFromExileOnDeparture ?? [];
  return withState(
    trace,
    putObject(trace.state, {
      ...src,
      returnFromExileOnDeparture: [...existing, { oid: exiledOid, incarnation: inc }],
    }),
  );
}

function scheduleEndStepExileReturn(trace: Trace, exiledOid: ObjectId): Trace {
  const exiled = tryObject(trace.state, exiledOid);
  if (!exiled || exiled.zone !== 'exile') return trace;
  const inc = exiled.incarnation ?? 0;
  const existing = trace.state.delayedReturnFromExileAtEndStep ?? [];
  return withState(trace, {
    ...trace.state,
    delayedReturnFromExileAtEndStep: [...existing, { oid: exiledOid, incarnation: inc }],
  });
}

function countBasicLandTypes(state: GameState, player: PlayerId): number {
  const seen = new Set<BasicLandType>();
  for (const obj of landsControlledBy(state, player)) {
    const subs = characteristicsOf(state, obj.oid).subtypes;
    for (const bt of BASIC_LAND_TYPES) {
      if (subs.includes(bt)) seen.add(bt);
    }
  }
  return seen.size;
}

function countColorsAmongPermanents(state: GameState, player: PlayerId): number {
  const seen = new Set<Color>();
  for (const obj of battlefieldObjects(state)) {
    if (controllerOf(state, obj.oid) !== player) continue;
    for (const c of characteristicsOf(state, obj.oid).colors) seen.add(c);
  }
  return seen.size;
}

function countGraveyardCardTypes(state: GameState, player: PlayerId): number {
  const seen = new Set<string>();
  for (const oid of playerOf(state, player).graveyard) {
    const obj = tryObject(state, oid);
    if (!obj) continue;
    for (const t of printedCardTypes(obj.card)) seen.add(t);
  }
  return seen.size;
}

function computeScale(
  state: GameState,
  controller: PlayerId,
  sourceOid: ObjectId,
  scaleBy: DamageStatsEffect['scaleBy'],
  subtype: string | undefined,
  targetPlayer?: PlayerId,
): number {
  const opp = targetPlayer ?? opponentOf(controller);
  const src = tryObject(state, sourceOid);
  switch (scaleBy) {
    case 'colorsAmongPermanents':
      return countColorsAmongPermanents(state, controller);
    case 'basicLandTypesAmongLands':
      return countBasicLandTypes(state, controller);
    case 'creatureCardsInYourGraveyard':
      return playerOf(state, controller).graveyard.filter(
        (oid) => tryObject(state, oid)?.card.kind === 'creature',
      ).length;
    case 'permanentCardsInYourGraveyard':
      return playerOf(state, controller).graveyard.filter((oid) => {
        const k = tryObject(state, oid)?.card.kind;
        return k !== undefined && k !== 'instant' && k !== 'sorcery';
      }).length;
    case 'redManaSymbolsAmongPermanents': {
      let total = 0;
      for (const obj of battlefieldObjects(state)) {
        if (controllerOf(state, obj.oid) !== controller) continue;
        if (isCastable(obj.card)) total += obj.card.manaCost.R;
      }
      return total;
    }
    case 'colorsOfManaSpent':
      return src?.manaColorsSpent?.length ?? (src && isCastable(src.card) ? src.card.colors.length : 1);
    case 'manaSpentToCast':
      return src?.spellManaSpent ?? (src ? cardManaValue(src.card) : 0);
    case 'landsYouControl':
      return landsControlledBy(state, controller).length;
    case 'nonbasicLandsYouControl':
      return landsControlledBy(state, controller).filter((obj) => !obj.card.supertypes.includes('basic'))
        .length;
    case 'differentlyNamedLandsYouControl': {
      const names = new Set<string>();
      for (const obj of landsControlledBy(state, controller)) names.add(obj.card.name);
      return names.size;
    }
    case 'mountainsYouControl':
      return landsControlledBy(state, controller).filter((obj) => hasSubtype(state, obj.oid, 'Mountain'))
        .length;
    case 'creaturesYouControl':
      return creaturesControlledBy(state, controller).length;
    case 'subtypeYouControl':
      return subtype !== undefined
        ? battlefieldObjects(state).filter(
            (obj) => controllerOf(state, obj.oid) === controller && hasSubtype(state, obj.oid, subtype),
          ).length
        : 0;
    case 'artifactsYouControlHalfRoundedDown': {
      const arts = battlefieldObjects(state).filter(
        (obj) => controllerOf(state, obj.oid) === controller && hasCardType(state, obj.oid, 'artifact'),
      ).length;
      return Math.floor(arts / 2);
    }
    case 'spellsCastThisTurn':
      return state.turn.spellsCastThisTurn?.[controller] ?? 1;
    case 'creatureTypesAmongNonBorgCreatures': {
      const types = new Set<string>();
      for (const obj of creaturesControlledBy(state, controller)) {
        if (hasSubtype(state, obj.oid, 'Borg')) continue;
        for (const s of characteristicsOf(state, obj.oid).subtypes) types.add(s);
      }
      return types.size;
    }
    case 'nonbasicLandsTargetOpponentControls':
      return landsControlledBy(state, opp).filter((obj) => !obj.card.supertypes.includes('basic')).length;
    case 'creaturesTargetOpponentControls':
      return creaturesControlledBy(state, opp).length;
    case 'toughnessGreaterThanPowerCreatures':
      return creaturesControlledBy(state, controller).filter(
        (obj) => toughnessOf(state, obj.oid) > powerOf(state, obj.oid),
      ).length;
    case 'baseTwoTwoCreatures':
      return creaturesControlledBy(state, controller).filter(
        (obj) => obj.card.kind === 'creature' && obj.card.power === 2 && obj.card.toughness === 2,
      ).length;
    case 'countersOnSelf':
      if (!src) return 0;
      return Object.values(src.counters).reduce((acc, n) => acc + (n ?? 0), 0);
    case 'otherPermanentsMvThreeOrMore':
      return battlefieldObjects(state).filter(
        (obj) =>
          obj.oid !== sourceOid &&
          controllerOf(state, obj.oid) === controller &&
          cardManaValue(obj.card) >= 3,
      ).length;
    case 'selfPower':
      return src && isCreatureObject(state, src.oid) ? Math.max(0, powerOf(state, src.oid)) : 0;
    case 'announcedX':
      return src?.enteredChosenX ?? 0;
    case 'announcedXHalfRoundedDown':
      return Math.floor((src?.enteredChosenX ?? 0) / 2);
    case 'timesKicked':
      return src?.kicked ?? 0;
    case 'opponentsCount':
      return 1;
    case 'targetHandSize':
      return playerOf(state, opp).hand.length;
    default:
      return 0;
  }
}

function checkCondition(
  state: GameState,
  controller: PlayerId,
  sourceOid: ObjectId,
  condition: RemovalControlEffect['condition'],
): boolean {
  if (condition === undefined) return true;
  const opp = opponentOf(controller);
  const src = tryObject(state, sourceOid);
  switch (condition) {
    case 'corrupted':
      return (playerOf(state, opp).poison ?? 0) >= 3;
    case 'gainedLifeThisTurn':
      return (state.turn.lifeGainedThisTurn?.[controller] ?? 0) > 0;
    case 'threshold':
      return playerOf(state, controller).graveyard.length >= 7;
    case 'delirium':
      return countGraveyardCardTypes(state, controller) >= 4;
    case 'morbid':
      return (state.turn.creaturesPutIntoGraveyardThisTurn ?? []).length > 0;
    case 'adamant':
      return (src?.manaColorsSpent?.length ?? 0) >= 1 && (src?.spellManaSpent ?? 0) >= 3;
    case 'voidThisTurn':
      return (state.turn.creaturesPutIntoGraveyardThisTurn ?? []).length > 0;
    case 'opponentMoreLands':
      return landsControlledBy(state, opp).length > landsControlledBy(state, controller).length;
    case 'attackedThisTurn':
      return state.turn.playersWhoAttackedWithCreatureThisTurn.includes(controller);
    case 'wasCast':
      return src?.castFromHand === true || (src?.spellManaSpent ?? 0) > 0;
    case 'wasCastFromHand':
      return src?.castFromHand === true;
    case 'notCastFromHand':
      return src?.castFromHand !== true;
    case 'wasKicked':
      return (src?.kicked ?? 0) > 0;
    case 'enteredOrCastFromLibrary':
      return src?.castFromHand !== true;
    case 'noMonarch':
      return state.monarch === undefined;
    case 'additionalCostPaid':
      return (src?.kicked ?? 0) > 0;
    case 'sneakCostPaid':
      return (src?.kicked ?? 0) > 0;
  }
}

function proliferateOnce(trace: Trace, controller: PlayerId): Trace {
  let next = trace;
  for (const obj of battlefieldObjects(next.state)) {
    const isYours = controllerOf(next.state, obj.oid) === controller;
    if (isYours && counterCount(obj.counters, 'plusOnePlusOne') > 0) {
      next = placeCounters(next, obj.oid, 'plusOnePlusOne', 1);
    } else if (!isYours && counterCount(obj.counters, 'minusOneMinusOne') > 0) {
      next = placeCounters(next, obj.oid, 'minusOneMinusOne', 1);
    } else if (isYours && counterCount(obj.counters, 'loyalty') > 0) {
      next = placeCounters(next, obj.oid, 'loyalty', 1);
    } else if (!isYours && counterCount(obj.counters, 'stun') > 0) {
      next = placeCounters(next, obj.oid, 'stun', 1);
    }
  }
  const opp = opponentOf(controller);
  if ((playerOf(next.state, opp).poison ?? 0) > 0) {
    next = withState(
      next,
      updatePlayer(next.state, opp, (p) => ({ ...p, poison: (p.poison ?? 0) + 1 })),
    );
  }
  return next;
}

function cardMatchesCategory(
  card: Card,
  category: LibraryCardFlowEffect['cardCategory'],
  subtype?: string,
): boolean {
  switch (category) {
    case 'basicLand':
      return card.kind === 'land' && card.supertypes.includes('basic');
    case 'basicPlains':
      return card.kind === 'land' && card.supertypes.includes('basic') && card.subtypes.includes('Plains');
    case 'plains':
      return card.kind === 'land' && (card.basicLandType === 'Plains' || card.subtypes.includes('Plains'));
    case 'land':
      return card.kind === 'land';
    case 'creature':
      return card.kind === 'creature';
    case 'creatureOrLand':
      return card.kind === 'creature' || card.kind === 'land';
    case 'artifactOrLand':
      return card.kind === 'artifact' || card.kind === 'land';
    case 'enchantment':
      return card.kind === 'enchantment';
    case 'permanent':
      return card.kind !== 'instant' && card.kind !== 'sorcery';
    case 'auraOrEquipment':
      return (
        (card.kind === 'enchantment' && card.subtypes.includes('Aura')) ||
        (card.kind === 'artifact' && card.subtypes.includes('Equipment'))
      );
    case 'hasXInManaCost':
      return isCastable(card) && card.manaCost.hasX === true;
    case 'createsToken':
      return card.kind !== 'land' && JSON.stringify(card).includes('createToken');
    case 'nonland':
      return card.kind !== 'land';
    case 'subtype':
      return subtype !== undefined && card.subtypes.includes(subtype);
    default:
      return true;
  }
}

export const pareto39aTriggerEntryExecution = {
  pareto39aEntryRemovalAndControl: {
    recheck: 'untargeted',
    apply: (effect: RemovalControlEffect, ctx: ApplyContext) => {
      const { controller, sourceOid } = ctx;
      const opp = opponentOf(controller);
      const tOids = targetOidsOf(ctx);
      let next = ctx.trace;

      if (
        effect.condition !== undefined &&
        effect.op !== 'sacrificeCreatureUnlessCondition' &&
        !checkCondition(next.state, controller, sourceOid, effect.condition)
      ) {
        return next;
      }

      if (effect.mode === 'airbend') {
        const targets: ObjectId[] =
          tOids.length > 0
            ? [...tOids]
            : effect.op === 'airbendAnyOtherOwnedNonland'
              ? battlefieldObjects(next.state)
                  .filter(
                    (o) =>
                      o.oid !== sourceOid &&
                      controllerOf(next.state, o.oid) === controller &&
                      !hasCardType(next.state, o.oid, 'land'),
                  )
                  .map((o) => o.oid)
              : [];
        for (const oid of targets) {
          const obj = tryObject(next.state, oid);
          if (!obj || obj.zone !== 'battlefield') continue;
          const owner = obj.owner;
          next = moveObject(next, oid, 'exile');
          if (tryObject(next.state, oid)?.zone === 'exile') {
            next = grantExileCastsIndefinitely(next, owner, [oid]);
          }
        }
        return next;
      }

      if (effect.mode === 'exileUntilLeavesOrBlink') {
        switch (effect.op) {
          case 'exileUntilLeavesDifferentPlayersWithReturnCounters': {
            const targets =
              tOids.length > 0
                ? tOids
                : battlefieldObjects(next.state)
                    .filter((o) => o.oid !== sourceOid && isCreatureObject(next.state, o.oid))
                    .slice(0, 2)
                    .map((o) => o.oid);
            for (const oid of targets) {
              const obj = tryObject(next.state, oid);
              if (!obj || obj.zone !== 'battlefield') continue;
              next = moveObject(next, oid, 'exile');
              next = linkExileUntilLeaves(next, sourceOid, oid);
            }
            return next;
          }
          case 'exileAnotherControlledUntilLeavesDistributePowerCounters': {
            const chosen =
              tOids[0] !== undefined
                ? tryObject(next.state, tOids[0])
                : creaturesControlledBy(next.state, controller).find((o) => o.oid !== sourceOid);
            if (!chosen || chosen.zone !== 'battlefield') return next;
            const pwr = Math.max(0, powerOf(next.state, chosen.oid));
            next = moveObject(next, chosen.oid, 'exile');
            next = linkExileUntilLeaves(next, sourceOid, chosen.oid);
            if (pwr > 0) {
              const recipient = creaturesControlledBy(next.state, controller)[0];
              if (recipient) next = placeCounters(next, recipient.oid, 'plusOnePlusOne', pwr);
            }
            return next;
          }
          case 'exileUntilLeavesPerOpponent': {
            const target =
              tOids[0] !== undefined
                ? tryObject(next.state, tOids[0])
                : creaturesControlledBy(next.state, opp)[0];
            if (target && target.zone === 'battlefield') {
              next = moveObject(next, target.oid, 'exile');
              next = linkExileUntilLeaves(next, sourceOid, target.oid);
            }
            return next;
          }
          case 'exileReturnAtEndStep': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') {
              next = moveObject(next, target.oid, 'exile');
              next = scheduleEndStepExileReturn(next, target.oid);
            }
            return next;
          }
          case 'exileReturnAtEndStepUnlessPay': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') {
              next = moveObject(next, target.oid, 'exile');
              const cost = effect.manaCost;
              const plan = cost !== undefined ? planPayment(next.state, controller, cost) : null;
              if (plan !== null && cost !== undefined) {
                next = executePayment(next, controller, cost, plan);
              } else {
                next = scheduleEndStepExileReturn(next, target.oid);
              }
            }
            return next;
          }
          case 'exileAnyOtherOwnedNonlandsReturnAtEndStep': {
            const owned = battlefieldObjects(next.state).filter(
              (o) =>
                o.oid !== sourceOid &&
                o.owner === controller &&
                controllerOf(next.state, o.oid) === controller &&
                !hasCardType(next.state, o.oid, 'land'),
            );
            for (const o of owned) {
              next = moveObject(next, o.oid, 'exile');
              next = scheduleEndStepExileReturn(next, o.oid);
            }
            return next;
          }
          case 'flickerImmediate': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') {
              const owner = target.owner;
              next = moveObject(next, target.oid, 'exile');
              if (tryObject(next.state, target.oid)?.zone === 'exile') {
                next = moveObject(next, target.oid, 'battlefield', { controller: owner });
              }
            }
            return next;
          }
          case 'flickerLandsTapped': {
            const lands =
              tOids.length > 0
                ? tOids
                : landsControlledBy(next.state, controller)
                    .slice(0, effect.upToCount ?? 3)
                    .map((o) => o.oid);
            for (const oid of lands) {
              const obj = tryObject(next.state, oid);
              if (!obj || obj.zone !== 'battlefield') continue;
              const owner = obj.owner;
              next = moveObject(next, oid, 'exile');
              if (tryObject(next.state, oid)?.zone === 'exile') {
                next = moveObject(next, oid, 'battlefield', { controller: owner, tapped: true });
              }
            }
            return next;
          }
          default: {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') {
              next = moveObject(next, target.oid, 'exile');
              next = linkExileUntilLeaves(next, sourceOid, target.oid);
            }
            return next;
          }
        }
      }

      if (effect.mode === 'destroyOrExile') {
        switch (effect.op) {
          case 'destroyAttackingExileIfSubtype': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') {
              if (effect.subtype !== undefined && hasSubtype(next.state, target.oid, effect.subtype)) {
                next = moveObject(next, target.oid, 'exile');
              } else {
                next = destroyPermanent(next, target.oid, 'destroyEffect');
              }
            }
            return next;
          }
          case 'destroyAndMill': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') {
              next = destroyPermanent(next, target.oid, 'destroyEffect');
            }
            const millPlayer = targetPlayerOf(ctx.target) ?? opp;
            return millCards(next, millPlayer, effect.amount ?? 3);
          }
          case 'destroyArtifactOrLandAndDistributeCountersTrample': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') {
              next = destroyPermanent(next, target.oid, 'destroyEffect');
            }
            const allies = creaturesControlledBy(next.state, controller)
              .filter((o) => o.oid !== sourceOid)
              .slice(0, effect.secondAmount ?? 3);
            const total = effect.amount ?? 3;
            for (let i = 0; i < total && allies.length > 0; i += 1) {
              const c = allies[i % allies.length]!;
              next = placeCounters(next, c.oid, 'plusOnePlusOne', 1);
            }
            if (allies.length > 0) {
              next = grantKeywords(
                next,
                sourceOid,
                allies.map((a) => a.oid),
                ['trample'],
                'endOfTurn',
              );
            }
            return next;
          }
          case 'destroyLegendaryControllerCreatesJunk': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') {
              next = destroyPermanent(next, target.oid, 'destroyEffect');
            }
            return next;
          }
          case 'destroyOpponentsWithCounter': {
            const key = effect.counter ?? effect.counterName ?? 'prey';
            const victims = creaturesControlledBy(next.state, opp).filter((o) =>
              Object.entries(o.counters).some(([k, v]) => k === key && typeof v === 'number' && v > 0),
            );
            for (const v of victims) next = destroyPermanent(next, v.oid, 'destroyEffect');
            return next;
          }
          case 'exileGreaterPowerGrantLegendaryProtection': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            const srcPower = isCreatureObject(next.state, sourceOid) ? powerOf(next.state, sourceOid) : 0;
            if (target && target.zone === 'battlefield' && powerOf(next.state, target.oid) > srcPower) {
              const colors = characteristicsOf(next.state, target.oid).colors;
              next = moveObject(next, target.oid, 'exile');
              const legends = creaturesControlledBy(next.state, controller).filter((o) =>
                o.card.supertypes.includes('legendary'),
              );
              if (legends.length > 0 && colors.length > 0) {
                const mod: AbilityChangeEffect = {
                  id: continuousEffectId(next.state.nextId),
                  kind: 'abilityChange',
                  layer: '6',
                  affects: objectFilter({ oids: legends.map((l) => l.oid) }),
                  addKeywords: [],
                  removeKeywords: [],
                  addKeywordAbilities: colors.map((color) => ({
                    kind: 'protection' as const,
                    quality: { kind: 'color' as const, color },
                  })),
                  removeKeywordAbilities: [],
                  addAbilities: [],
                  prohibitActivation: false,
                  removeAll: false,
                  duration: 'endOfTurn',
                  timestamp: next.state.nextId,
                  sourceOid,
                  enabledWhile: null,
                };
                next = appendContinuous(next, mod);
              }
            }
            return next;
          }
          case 'exileNonlandAndGraveyardNonland': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') {
              next = moveObject(next, target.oid, 'exile');
            }
            const gyTarget =
              tOids[1] !== undefined
                ? tryObject(next.state, tOids[1])
                : playerOf(next.state, opp)
                    .graveyard.map((oid) => tryObject(next.state, oid))
                    .find((o): o is GameObject => o !== undefined && o.card.kind !== 'land');
            if (gyTarget && gyTarget.zone === 'graveyard') {
              next = moveObject(next, gyTarget.oid, 'exile');
            }
            return next;
          }
          case 'exileAllNonColorlessArtifacts': {
            const arts = battlefieldObjects(next.state).filter(
              (o) =>
                hasCardType(next.state, o.oid, 'artifact') &&
                characteristicsOf(next.state, o.oid).colors.length > 0,
            );
            for (const a of arts) next = moveObject(next, a.oid, 'exile');
            return next;
          }
          case 'exileTargetConverge': {
            const colors = computeScale(next.state, controller, sourceOid, 'colorsOfManaSpent', undefined);
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield' && cardManaValue(target.card) <= colors) {
              next = moveObject(next, target.oid, 'exile');
            }
            return next;
          }
          case 'optionalCostDestroyTarget': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (!target || target.zone !== 'battlefield') return next;
            let paid = false;
            if (effect.optionalCost === 'sacrificeAnotherCreature') {
              const sac = creaturesControlledBy(next.state, controller).find((o) => o.oid !== sourceOid);
              if (sac) {
                next = sacrificePermanent(next, sac.oid, controller);
                paid = true;
              }
            } else {
              const plan =
                effect.manaCost !== undefined ? planPayment(next.state, controller, effect.manaCost) : null;
              if (plan !== null && effect.manaCost !== undefined) {
                next = executePayment(next, controller, effect.manaCost, plan);
                paid = true;
              } else if (playerOf(next.state, controller).hand.length > 0) {
                next = discardFromHand(next, controller, [playerOf(next.state, controller).hand[0]!], null);
                paid = true;
              }
            }
            if (paid && tryObject(next.state, target.oid)?.zone === 'battlefield') {
              next = destroyPermanent(next, target.oid, 'destroyEffect');
            }
            return next;
          }
          case 'exileTarget': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') next = moveObject(next, target.oid, 'exile');
            return next;
          }
          default: {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield')
              next = destroyPermanent(next, target.oid, 'destroyEffect');
            return next;
          }
        }
      }

      if (effect.mode === 'bounceOrEdict') {
        switch (effect.op) {
          case 'bounceAllOpponentsColorCreatures': {
            const color = effect.color ?? 'U';
            const victims = creaturesControlledBy(next.state, opp).filter((o) =>
              characteristicsOf(next.state, o.oid).colors.includes(color),
            );
            for (const v of victims) next = moveObject(next, v.oid, 'hand');
            return next;
          }
          case 'eachOpponentSacrificesNontokenCreatureOrPlaneswalker': {
            const victim = battlefieldObjects(next.state).find(
              (o) =>
                controllerOf(next.state, o.oid) === opp &&
                !o.token &&
                (isCreatureObject(next.state, o.oid) || hasCardType(next.state, o.oid, 'planeswalker')),
            );
            if (victim) next = sacrificePermanent(next, victim.oid, opp);
            return next;
          }
          case 'eachOpponentSacrificesTenthRoundedUp': {
            const oppCreatures = creaturesControlledBy(next.state, opp);
            const count = Math.ceil(oppCreatures.length / 10);
            for (const v of oppCreatures.slice(0, count)) {
              next = sacrificePermanent(next, v.oid, opp);
            }
            return next;
          }
          case 'sacrificeCreatureUnlessCondition': {
            if (checkCondition(next.state, controller, sourceOid, effect.condition)) return next;
            const victim = creaturesControlledBy(next.state, controller)[0];
            if (victim) next = sacrificePermanent(next, victim.oid, controller);
            return next;
          }
          case 'secretDualChoiceSacrifice': {
            const oppCreatures = creaturesControlledBy(next.state, opp);
            if (oppCreatures.length === 0) return next;
            const sorted = [...oppCreatures].sort(
              (a, b) => powerOf(next.state, b.oid) - powerOf(next.state, a.oid),
            );
            const youPick = sorted[0]!;
            const oppPick = sorted[sorted.length - 1]!;
            next = sacrificePermanent(next, youPick.oid, opp);
            if (oppPick.oid !== youPick.oid && tryObject(next.state, oppPick.oid)?.zone === 'battlefield') {
              next = sacrificePermanent(next, oppPick.oid, opp);
            }
            return next;
          }
          case 'sacrificeSelfUnlessTripleCost': {
            const sacCount = effect.amount ?? 3;
            const lifeCost = effect.secondAmount ?? 3;
            const drawCount = effect.thirdAmount ?? 3;
            const others = creaturesControlledBy(next.state, controller).filter((o) => o.oid !== sourceOid);
            if (others.length >= sacCount && playerOf(next.state, controller).life > lifeCost) {
              for (const o of others.slice(0, sacCount)) next = sacrificePermanent(next, o.oid, controller);
              next = loseLife(next, controller, lifeCost);
              next = drawCards(next, opp, drawCount);
            } else if (tryObject(next.state, sourceOid)?.zone === 'battlefield') {
              next = sacrificePermanent(next, sourceOid, controller);
            }
            return next;
          }
          case 'opponentExilesNontokenCreatureAndGraveyardNonland': {
            const victim = creaturesControlledBy(next.state, opp).find((o) => !o.token);
            if (victim) next = moveObject(next, victim.oid, 'exile');
            const gyCard = playerOf(next.state, opp)
              .graveyard.map((oid) => tryObject(next.state, oid))
              .find((o): o is GameObject => o !== undefined && o.card.kind !== 'land');
            if (gyCard) next = moveObject(next, gyCard.oid, 'exile');
            return next;
          }
          case 'optionalSacrificeEachOpponentSacrificesCreature': {
            const sac = battlefieldObjects(next.state).find(
              (o) =>
                controllerOf(next.state, o.oid) === controller &&
                (isCreatureObject(next.state, o.oid) || hasCardType(next.state, o.oid, 'planeswalker')),
            );
            if (!sac) return next;
            next = sacrificePermanent(next, sac.oid, controller);
            const oppVictim = creaturesControlledBy(next.state, opp)[0];
            if (oppVictim) next = sacrificePermanent(next, oppVictim.oid, opp);
            return next;
          }
          default: {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'battlefield') next = moveObject(next, target.oid, 'hand');
            return next;
          }
        }
      }

      // tapStunGoadControlOrRedirect
      switch (effect.op) {
        case 'tapAllCreaturesYouDontControl': {
          for (const c of creaturesControlledBy(next.state, opp)) next = tapObject(next, c.oid);
          return next;
        }
        case 'tapSelfAndTargetFreeze': {
          if (tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = tapObject(next, sourceOid);
            next = holdTapped(next, sourceOid, controller);
          }
          const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
          if (target && target.zone === 'battlefield') {
            next = tapObject(next, target.oid);
            next = holdTapped(next, target.oid, controllerOf(next.state, target.oid));
          }
          return next;
        }
        case 'tapPerOpponentFreeze': {
          const target =
            tOids[0] !== undefined
              ? tryObject(next.state, tOids[0])
              : creaturesControlledBy(next.state, opp)[0];
          if (target && target.zone === 'battlefield') {
            next = tapObject(next, target.oid);
            next = holdTapped(next, target.oid, opp);
          }
          return next;
        }
        case 'tapPerOpponentStunAndGainLifeScaled': {
          const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
          const target =
            tOids[0] !== undefined
              ? tryObject(next.state, tOids[0])
              : battlefieldObjects(next.state).find(
                  (o) => controllerOf(next.state, o.oid) === opp && !hasCardType(next.state, o.oid, 'land'),
                );
          if (target && target.zone === 'battlefield') {
            next = tapObject(next, target.oid);
            if (x > 0) next = placeCounters(next, target.oid, 'stun', x);
          }
          if (x > 0) next = gainLife(next, controller, x, false);
          return next;
        }
        case 'tapAndLoseAbilitiesWhileOnBattlefield': {
          const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
          if (target && target.zone === 'battlefield') {
            next = tapObject(next, target.oid);
            const mod: AbilityChangeEffect = {
              id: continuousEffectId(next.state.nextId),
              kind: 'abilityChange',
              layer: '6',
              affects: onlyObject(target.oid),
              addKeywords: [],
              removeKeywords: [],
              addKeywordAbilities: [],
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: true,
              duration: 'whileOnBattlefield',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            next = appendContinuous(next, mod);
          }
          return next;
        }
        case 'tapEnchantedCreature': {
          const src = tryObject(next.state, sourceOid);
          if (
            src?.attachedTo !== undefined &&
            tryObject(next.state, src.attachedTo)?.zone === 'battlefield'
          ) {
            next = tapObject(next, src.attachedTo);
          }
          return next;
        }
        case 'cantBlockAndGoad': {
          const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
          if (target && target.zone === 'battlefield') {
            next = withState(next, putObject(next.state, { ...target, goadedUntilNextTurnBy: controller }));
            next = withState(next, {
              ...next.state,
              turnCombatRules: [
                ...(next.state.turnCombatRules ?? []),
                { rule: 'cantBlockThisTurn', sourceOid, subject: target.oid },
              ],
            });
          }
          return next;
        }
        case 'goadSelfAndTargetWhileControlled': {
          const src = tryObject(next.state, sourceOid);
          if (src && src.zone === 'battlefield') {
            next = withState(next, putObject(next.state, { ...src, goadedUntilNextTurnBy: opp }));
          }
          const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
          if (target && target.zone === 'battlefield') {
            next = withState(next, putObject(next.state, { ...target, goadedUntilNextTurnBy: controller }));
          }
          return next;
        }
        case 'amassAndThreaten': {
          const army = creaturesControlledBy(next.state, controller).find((o) =>
            hasSubtype(next.state, o.oid, 'Army'),
          );
          let armyPower = effect.amount ?? 2;
          if (army) {
            next = placeCounters(next, army.oid, 'plusOnePlusOne', effect.amount ?? 2);
            armyPower = powerOf(next.state, army.oid);
          }
          const victim = creaturesControlledBy(next.state, opp).find(
            (o) => !o.card.supertypes.includes('legendary') && powerOf(next.state, o.oid) <= armyPower,
          );
          if (victim) {
            next = setControl(next, sourceOid, victim.oid, controller, 'endOfTurn');
            next = untapObject(next, victim.oid);
            next = grantKeywords(next, sourceOid, [victim.oid], ['haste'], 'endOfTurn');
          }
          return next;
        }
        case 'threatenWithLifelinkHaste': {
          const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
          if (target && target.zone === 'battlefield') {
            next = setControl(next, sourceOid, target.oid, controller, 'endOfTurn');
            next = untapObject(next, target.oid);
            next = grantKeywords(next, sourceOid, [target.oid], ['lifelink', 'haste'], 'endOfTurn');
          }
          return next;
        }
        case 'tapPerOpponentControlSmallerWhileControlled': {
          const tapper = creaturesControlledBy(next.state, controller).find((o) => !o.tapped);
          if (!tapper) return next;
          const pwr = powerOf(next.state, tapper.oid);
          next = tapObject(next, tapper.oid);
          const victim = creaturesControlledBy(next.state, opp).find(
            (o) => powerOf(next.state, o.oid) <= pwr,
          );
          if (victim) {
            next = setControl(next, sourceOid, victim.oid, controller, 'whileOnBattlefield');
          }
          return next;
        }
        case 'turnTappedNontokenCreaturesFaceDownHorrors': {
          const victims =
            tOids.length > 0
              ? tOids
              : battlefieldObjects(next.state)
                  .filter((o) => isCreatureObject(next.state, o.oid) && o.tapped && !o.token)
                  .map((o) => o.oid);
          for (const oid of victims) {
            const obj = tryObject(next.state, oid);
            if (!obj || obj.zone !== 'battlefield' || obj.token) continue;
            next = withState(next, putObject(next.state, { ...obj, faceDown: true }));
            next = setBasePt(next, sourceOid, oid, 2, 2, 'permanent');
          }
          return next;
        }
        case 'counterSpellOrAbility': {
          const top = next.state.stack[next.state.stack.length - 1];
          const topObj = top !== undefined ? tryObject(next.state, top.oid) : undefined;
          if (
            top &&
            top.ability === undefined &&
            topObj &&
            (topObj.card.kind === 'instant' || topObj.card.kind === 'sorcery')
          ) {
            const stack = next.state.stack.slice(0, -1);
            next = withState(next, { ...next.state, stack });
            next = moveObject(next, top.oid, 'graveyard');
          }
          return next;
        }
        case 'redirectSingleTargetInstantOrSorceryToSelf': {
          const top = next.state.stack[next.state.stack.length - 1];
          const topObj = top !== undefined ? tryObject(next.state, top.oid) : undefined;
          if (
            top &&
            top.ability === undefined &&
            topObj &&
            (topObj.card.kind === 'instant' || topObj.card.kind === 'sorcery') &&
            top.targets.length === 1 &&
            tryObject(next.state, sourceOid)?.zone === 'battlefield'
          ) {
            const updated = { ...top, targets: [{ kind: 'permanent' as const, oid: sourceOid }] };
            const stack = [...next.state.stack.slice(0, -1), updated];
            next = withState(next, { ...next.state, stack });
          }
          return next;
        }
        case 'creaturesSmallPowerCantBlockThisTurn': {
          const maxP = effect.amount ?? 2;
          const smalls = battlefieldObjects(next.state).filter(
            (o) => isCreatureObject(next.state, o.oid) && powerOf(next.state, o.oid) <= maxP,
          );
          if (smalls.length > 0) {
            next = withState(next, {
              ...next.state,
              turnCombatRules: [
                ...(next.state.turnCombatRules ?? []),
                ...smalls.map((s) => ({
                  rule: 'cantBlockThisTurn' as const,
                  sourceOid,
                  subject: s.oid,
                })),
              ],
            });
          }
          return next;
        }
        case 'loseAbilitiesBecomeBasePtCreature': {
          const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
          if (target && target.zone === 'battlefield') {
            const abilityMod: AbilityChangeEffect = {
              id: continuousEffectId(next.state.nextId),
              kind: 'abilityChange',
              layer: '6',
              affects: onlyObject(target.oid),
              addKeywords: [],
              removeKeywords: [],
              addKeywordAbilities: [],
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: true,
              duration: 'permanent',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            next = appendContinuous(next, abilityMod);
            const typeMod: TypeChangeEffect = {
              id: continuousEffectId(next.state.nextId),
              kind: 'typeChange',
              layer: '4',
              affects: onlyObject(target.oid),
              addTypes: ['creature'],
              removeTypes: [],
              addSubtypes: [effect.subtype ?? 'Lizard'],
              removeAllSubtypes: true,
              duration: 'permanent',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            next = appendContinuous(next, typeMod);
            const colorMod: ColorChangeEffect = {
              id: continuousEffectId(next.state.nextId),
              kind: 'colorChange',
              layer: '5',
              affects: onlyObject(target.oid),
              setColors: [effect.color ?? 'G'],
              addColors: [],
              duration: 'permanent',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            next = appendContinuous(next, colorMod);
            next = setBasePt(
              next,
              sourceOid,
              target.oid,
              effect.basePower ?? 4,
              effect.baseToughness ?? 4,
              'permanent',
            );
          }
          return next;
        }
        default:
          return next;
      }
    },
  } satisfies EffectExecution<'pareto39aEntryRemovalAndControl'>,

  pareto39aEntryDamageLifeAndStats: {
    recheck: 'untargeted',
    apply: (effect: DamageStatsEffect, ctx: ApplyContext) => {
      const { controller, sourceOid } = ctx;
      const opp = opponentOf(controller);
      const tOids = targetOidsOf(ctx);
      let next = ctx.trace;

      if (
        effect.condition !== undefined &&
        effect.op !== 'morbidShrink' &&
        !checkCondition(next.state, controller, sourceOid, effect.condition)
      ) {
        return next;
      }

      if (effect.mode === 'dealDamageOrFight') {
        const amt =
          effect.scaleBy !== undefined
            ? computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype)
            : (effect.amount ?? 1);
        switch (effect.op) {
          case 'dealDamageDivided': {
            if (amt <= 0) return next;
            if (tOids.length > 0) {
              const first = tOids[0]!;
              return applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: first }, amt),
              ]);
            }
            const tPlayer = targetPlayerOf(ctx.target);
            if (tPlayer !== undefined) {
              return applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'player', player: tPlayer }, amt),
              ]);
            }
            const oppCreature = creaturesControlledBy(next.state, opp)[0];
            if (oppCreature) {
              return applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: oppCreature.oid }, amt),
              ]);
            }
            return next;
          }
          case 'dealDamageEachOpponent':
            return amt > 0
              ? applyDamage(next, [
                  noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, amt),
                ])
              : next;
          case 'dealDamageEachOpponentAndTheirCreatures': {
            if (amt <= 0) return next;
            const inst: DamageInstance[] = [
              noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, amt),
              ...creaturesControlledBy(next.state, opp).map((c) =>
                noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: c.oid }, amt),
              ),
            ];
            return applyDamage(next, inst);
          }
          case 'dealDamageEachOtherNonFlyingAndEachPlayer': {
            if (amt <= 0) return next;
            const inst: DamageInstance[] = [
              noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, amt),
              noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, amt),
            ];
            for (const c of battlefieldObjects(next.state)) {
              if (
                c.oid !== sourceOid &&
                isCreatureObject(next.state, c.oid) &&
                !characteristicsOf(next.state, c.oid).keywords.includes('flying')
              ) {
                inst.push(noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: c.oid }, amt));
              }
            }
            return applyDamage(next, inst);
          }
          case 'dealDamageDestroyIfSubtype': {
            const targetOid = tOids[0];
            const targetPlayer = targetPlayerOf(ctx.target);
            if (targetOid !== undefined && amt > 0) {
              next = applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: targetOid }, amt),
              ]);
              if (
                effect.subtype !== undefined &&
                tryObject(next.state, targetOid)?.zone === 'battlefield' &&
                hasSubtype(next.state, targetOid, effect.subtype)
              ) {
                next = destroyPermanent(next, targetOid, 'destroyEffect');
              }
            } else if (targetPlayer !== undefined && amt > 0) {
              next = applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'player', player: targetPlayer }, amt),
              ]);
            }
            return next;
          }
          case 'optionalSacOrDiscardDealDamage': {
            let paid = false;
            const art = battlefieldObjects(next.state).find(
              (o) =>
                controllerOf(next.state, o.oid) === controller && hasCardType(next.state, o.oid, 'artifact'),
            );
            if (art) {
              next = sacrificePermanent(next, art.oid, controller);
              paid = true;
            } else {
              const nonland = playerOf(next.state, controller).hand.find((oid) => {
                const o = tryObject(next.state, oid);
                return o !== undefined && o.card.kind !== 'land';
              });
              if (nonland !== undefined) {
                next = discardFromHand(next, controller, [nonland], null);
                paid = true;
              }
            }
            if (!paid || amt <= 0) return next;
            const dest: DamageInstance['recipient'] =
              tOids[0] !== undefined
                ? { kind: 'permanent', oid: tOids[0] }
                : { kind: 'player', player: targetPlayerOf(ctx.target) ?? opp };
            return applyDamage(next, [noncombatDamage(sourceOid, controller, dest, amt)]);
          }
          case 'monarchAndSelfPowerDamage': {
            const p = targetPlayerOf(ctx.target) ?? controller;
            next = withState(next, { ...next.state, monarch: p });
            const pwr = isCreatureObject(next.state, sourceOid)
              ? Math.max(0, powerOf(next.state, sourceOid))
              : 0;
            if (pwr > 0) {
              const dest: DamageInstance['recipient'] =
                tOids[0] !== undefined
                  ? { kind: 'permanent', oid: tOids[0] }
                  : { kind: 'player', player: opp };
              next = applyDamage(next, [noncombatDamage(sourceOid, controller, dest, pwr)]);
            }
            return next;
          }
          case 'eachOtherSubtypeDealsPowerDamage': {
            const targetOid = tOids[0];
            if (targetOid === undefined || tryObject(next.state, targetOid)?.zone !== 'battlefield') {
              return next;
            }
            const sub = effect.subtype ?? 'Bird';
            const inst: DamageInstance[] = [];
            for (const c of creaturesControlledBy(next.state, controller)) {
              if (c.oid === sourceOid || !hasSubtype(next.state, c.oid, sub)) continue;
              const pwr = powerOf(next.state, c.oid);
              if (pwr > 0) {
                inst.push(noncombatDamage(c.oid, controller, { kind: 'permanent', oid: targetOid }, pwr));
              }
            }
            return inst.length > 0 ? applyDamage(next, inst) : next;
          }
          case 'selfPowerDamageUpToKickedTargets': {
            const k = computeScale(next.state, controller, sourceOid, 'timesKicked', undefined);
            const pwr = isCreatureObject(next.state, sourceOid)
              ? Math.max(0, powerOf(next.state, sourceOid))
              : 0;
            if (k <= 0 || pwr <= 0) return next;
            const targets =
              tOids.length > 0
                ? tOids.slice(0, k)
                : creaturesControlledBy(next.state, opp)
                    .slice(0, k)
                    .map((c) => c.oid);
            if (targets.length === 0) {
              return applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, pwr),
              ]);
            }
            return applyDamage(
              next,
              targets.map((oid) => noncombatDamage(sourceOid, controller, { kind: 'permanent', oid }, pwr)),
            );
          }
          case 'fightTarget': {
            const targetOid = tOids[0];
            if (
              targetOid === undefined ||
              !isCreatureObject(next.state, sourceOid) ||
              !isCreatureObject(next.state, targetOid)
            ) {
              return next;
            }
            const inst: DamageInstance[] = [];
            const sp = powerOf(next.state, sourceOid);
            const tp = powerOf(next.state, targetOid);
            if (sp > 0)
              inst.push(noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: targetOid }, sp));
            if (tp > 0)
              inst.push(
                noncombatDamage(
                  targetOid,
                  controllerOf(next.state, targetOid),
                  { kind: 'permanent', oid: sourceOid },
                  tp,
                ),
              );
            return inst.length > 0 ? applyDamage(next, inst) : next;
          }
          case 'pumpAndOptionalFight': {
            const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
            if (x > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
              next = addPump(next, sourceOid, [sourceOid], x, 0, 'endOfTurn');
            }
            const targetOid = tOids[0];
            if (
              targetOid !== undefined &&
              isCreatureObject(next.state, sourceOid) &&
              isCreatureObject(next.state, targetOid)
            ) {
              const inst: DamageInstance[] = [];
              const sp = powerOf(next.state, sourceOid);
              const tp = powerOf(next.state, targetOid);
              if (sp > 0)
                inst.push(noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: targetOid }, sp));
              if (tp > 0)
                inst.push(
                  noncombatDamage(
                    targetOid,
                    controllerOf(next.state, targetOid),
                    { kind: 'permanent', oid: sourceOid },
                    tp,
                  ),
                );
              if (inst.length > 0) next = applyDamage(next, inst);
            }
            return next;
          }
          case 'choosePairFightDrawOnDeath': {
            const ally =
              tOids[0] !== undefined
                ? tryObject(next.state, tOids[0])
                : creaturesControlledBy(next.state, controller).find((c) => c.oid !== sourceOid);
            const enemy =
              tOids[1] !== undefined
                ? tryObject(next.state, tOids[1])
                : creaturesControlledBy(next.state, opp)[0];
            if (
              ally &&
              enemy &&
              isCreatureObject(next.state, ally.oid) &&
              isCreatureObject(next.state, enemy.oid)
            ) {
              const inst: DamageInstance[] = [];
              const ap = powerOf(next.state, ally.oid);
              const ep = powerOf(next.state, enemy.oid);
              if (ap > 0)
                inst.push(noncombatDamage(ally.oid, controller, { kind: 'permanent', oid: enemy.oid }, ap));
              if (ep > 0)
                inst.push(noncombatDamage(enemy.oid, opp, { kind: 'permanent', oid: ally.oid }, ep));
              if (inst.length > 0) next = applyDamage(next, inst);
            }
            return next;
          }
          case 'attachEquipmentReflexivePowerDamage': {
            const host =
              tOids[0] !== undefined
                ? tryObject(next.state, tOids[0])
                : creaturesControlledBy(next.state, controller)[0];
            if (!host || host.zone !== 'battlefield') return next;
            const equips = battlefieldObjects(next.state).filter(
              (o) =>
                controllerOf(next.state, o.oid) === controller &&
                hasCardType(next.state, o.oid, 'artifact') &&
                hasSubtype(next.state, o.oid, 'Equipment') &&
                o.attachedTo !== host.oid,
            );
            for (const eq of equips) {
              next = withState(next, putObject(next.state, { ...eq, attachedTo: host.oid }));
            }
            if (equips.length > 0) {
              const victim =
                tOids[1] !== undefined
                  ? tryObject(next.state, tOids[1])
                  : creaturesControlledBy(next.state, opp)[0];
              const pwr = powerOf(next.state, host.oid);
              if (victim && victim.zone === 'battlefield' && pwr > 0) {
                next = applyDamage(next, [
                  noncombatDamage(host.oid, controller, { kind: 'permanent', oid: victim.oid }, pwr),
                ]);
              }
            }
            return next;
          }
          default: {
            if (amt <= 0) return next;
            if (tOids[0] !== undefined) {
              return applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: tOids[0] }, amt),
              ]);
            }
            const tp = targetPlayerOf(ctx.target) ?? opp;
            return applyDamage(next, [
              noncombatDamage(sourceOid, controller, { kind: 'player', player: tp }, amt),
            ]);
          }
        }
      }

      if (effect.mode === 'lifeAndLossPrevention') {
        const x =
          effect.scaleBy !== undefined
            ? computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype)
            : (effect.amount ?? 1);
        switch (effect.op) {
          case 'drainEachOpponentScaled':
            if (x > 0) {
              next = loseLife(next, opp, x);
              next = gainLife(next, controller, x, false);
            }
            return next;
          case 'drainHalfLifeRoundedUp': {
            const tp = targetPlayerOf(ctx.target) ?? opp;
            const loss = Math.ceil(Math.max(0, playerOf(next.state, tp).life) / 2);
            if (loss > 0) {
              next = loseLife(next, tp, loss);
              next = gainLife(next, controller, loss, false);
            }
            return next;
          }
          case 'exchangeLifeAndDrawLost': {
            const tp = targetPlayerOf(ctx.target) ?? opp;
            const yourLife = playerOf(next.state, controller).life;
            const oppLife = playerOf(next.state, tp).life;
            next = withState(
              next,
              updatePlayer(next.state, controller, (p) => ({ ...p, life: oppLife })),
            );
            next = withState(
              next,
              updatePlayer(next.state, tp, (p) => ({ ...p, life: yourLife })),
            );
            if (oppLife < yourLife) {
              next = drawCards(next, controller, yourLife - oppLife);
            }
            return next;
          }
          case 'setLifeToTotalToughness': {
            const totalT = creaturesControlledBy(next.state, controller).reduce(
              (acc, c) => acc + Math.max(0, toughnessOf(next.state, c.oid)),
              0,
            );
            return withState(
              next,
              updatePlayer(next.state, controller, (p) => ({ ...p, life: totalT })),
            );
          }
          case 'preventNextLossDrawAndSetLife':
            return next;
          case 'loseGameUnlessCastFromHand': {
            if (!checkCondition(next.state, controller, sourceOid, 'notCastFromHand')) return next;
            if (canPlayerLoseGame(next.state, controller)) {
              next = withState(next, {
                ...next.state,
                result: {
                  winner: opp,
                  loser: controller,
                  reason: 'spellOrAbility',
                  endedOnTurn: next.state.turn.number,
                },
              });
            }
            return next;
          }
          case 'eachOpponentDiscardLoseLifeExileTop': {
            const hand = playerOf(next.state, opp).hand;
            for (const oid of hand.slice(0, effect.amount ?? 1)) {
              next = discardFromHand(next, opp, [oid], null);
            }
            next = loseLife(next, opp, effect.secondAmount ?? 2);
            const lib = playerOf(next.state, opp).library;
            for (const oid of lib.slice(0, effect.thirdAmount ?? 3)) {
              next = moveObject(next, oid, 'exile');
            }
            return next;
          }
          case 'targetOpponentDiscardsHalfRoundedDown': {
            const tp = targetPlayerOf(ctx.target) ?? opp;
            const hand = playerOf(next.state, tp).hand;
            const count = Math.floor(hand.length / 2);
            for (const oid of hand.slice(0, count)) next = discardFromHand(next, tp, [oid], null);
            return next;
          }
          case 'villainousWheelOrHandDamage': {
            const hand = [...playerOf(next.state, opp).hand];
            const n = hand.length;
            if (n > 0) {
              next = applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, n),
              ]);
            }
            return next;
          }
          case 'flipCoinPerOpponentDrawOrDamage': {
            const win = (next.state.turn.number + next.state.nextId) % 2 === 0;
            if (win) {
              return drawCards(next, controller, 1);
            }
            return applyDamage(next, [
              noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, effect.amount ?? 3),
            ]);
          }
          default:
            return x > 0 ? gainLife(next, controller, x, false) : next;
        }
      }

      if (effect.mode === 'pumpDebuffOrDelayedTrigger') {
        switch (effect.op) {
          case 'pumpUpToXTargetsScaled': {
            const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
            if (x <= 0) return next;
            const targets =
              tOids.length > 0
                ? tOids.slice(0, x)
                : creaturesControlledBy(next.state, controller)
                    .slice(0, x)
                    .map((c) => c.oid);
            return addPump(next, sourceOid, targets, x, x, 'endOfTurn');
          }
          case 'revealHandColorPumpNegativeX': {
            const targetOid = tOids[0];
            if (targetOid === undefined) return next;
            const color = effect.color ?? 'B';
            const matches = playerOf(next.state, controller).hand.filter((oid) => {
              const o = tryObject(next.state, oid);
              return o !== undefined && isCastable(o.card) && o.card.colors.includes(color);
            }).length;
            if (matches > 0) next = addPump(next, sourceOid, [targetOid], -matches, -matches, 'endOfTurn');
            return next;
          }
          case 'morbidShrink': {
            const targetOid = tOids[0];
            if (targetOid === undefined) return next;
            const isMorbid = checkCondition(next.state, controller, sourceOid, 'morbid');
            const delta = isMorbid ? -13 : -1;
            return addPump(next, sourceOid, [targetOid], delta, delta, 'endOfTurn');
          }
          case 'conditionalShrink': {
            const targetOid = tOids[0];
            if (targetOid === undefined) return next;
            return addPump(
              next,
              sourceOid,
              [targetOid],
              effect.powerDelta ?? -4,
              effect.toughnessDelta ?? -4,
              'endOfTurn',
            );
          }
          case 'chooseCreatureOthersShrink': {
            const chosen = tOids[0] !== undefined ? tOids[0] : creaturesControlledBy(next.state, opp)[0]?.oid;
            const others = battlefieldObjects(next.state)
              .filter((o) => isCreatureObject(next.state, o.oid) && o.oid !== sourceOid && o.oid !== chosen)
              .map((o) => o.oid);
            return addPump(
              next,
              sourceOid,
              others,
              effect.powerDelta ?? -2,
              effect.toughnessDelta ?? -2,
              'endOfTurn',
            );
          }
          case 'staggeredDebuffUntilNextTurn': {
            const oppCreatures = creaturesControlledBy(next.state, opp).map((c) => c.oid);
            const first = tOids[0] ?? oppCreatures[0];
            const second = tOids[1] ?? oppCreatures.find((id) => id !== first);
            const third = tOids[2] ?? oppCreatures.find((id) => id !== first && id !== second);
            if (first !== undefined) next = addPump(next, sourceOid, [first], -3, 0, 'endOfTurn');
            if (second !== undefined) next = addPump(next, sourceOid, [second], -2, 0, 'endOfTurn');
            if (third !== undefined) next = addPump(next, sourceOid, [third], -1, 0, 'endOfTurn');
            return next;
          }
          case 'teamPumpConditional': {
            const team = creaturesControlledBy(next.state, controller).map((c) => c.oid);
            return addPump(
              next,
              sourceOid,
              team,
              effect.powerDelta ?? 2,
              effect.toughnessDelta ?? 0,
              'endOfTurn',
            );
          }
          case 'massacreGirlChain': {
            const others = battlefieldObjects(next.state)
              .filter((o) => isCreatureObject(next.state, o.oid) && o.oid !== sourceOid)
              .map((o) => o.oid);
            return addPump(next, sourceOid, others, -1, -1, 'endOfTurn');
          }
          case 'delayedOpponentCreatureDamageDestroy':
          case 'preventDamageToTargetPutCounters':
            return next;
          case 'grantIndestructibleWhileControlled': {
            const targetOid = tOids[0];
            if (targetOid === undefined) return next;
            return grantKeywords(next, sourceOid, [targetOid], ['indestructible'], 'whileOnBattlefield');
          }
          case 'grantPersistUntilEot': {
            const targetOid = tOids[0];
            if (targetOid === undefined) return next;
            const mod: AbilityChangeEffect = {
              id: continuousEffectId(next.state.nextId),
              kind: 'abilityChange',
              layer: '6',
              affects: onlyObject(targetOid),
              addKeywords: [],
              removeKeywords: [],
              addKeywordAbilities: [{ kind: 'persist' }],
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: false,
              duration: 'endOfTurn',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            return appendContinuous(next, mod);
          }
          case 'becomeMonarchOrGiveMonarch': {
            const dest =
              effect.target?.kind === 'targetOpponent' ? (targetPlayerOf(ctx.target) ?? opp) : controller;
            return withState(next, { ...next.state, monarch: dest });
          }
          case 'earthbendOp': {
            const n =
              effect.scaleBy !== undefined
                ? computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype)
                : (effect.amount ?? 1);
            const land =
              tOids[0] !== undefined
                ? tryObject(next.state, tOids[0])
                : landsControlledBy(next.state, controller)[0];
            if (land && land.zone === 'battlefield') {
              const typeMod: TypeChangeEffect = {
                id: continuousEffectId(next.state.nextId),
                kind: 'typeChange',
                layer: '4',
                affects: onlyObject(land.oid),
                addTypes: ['creature'],
                removeTypes: [],
                addSubtypes: [],
                removeAllSubtypes: false,
                duration: 'permanent',
                timestamp: next.state.nextId,
                sourceOid,
                enabledWhile: null,
              };
              next = appendContinuous(next, typeMod);
              next = setBasePt(next, sourceOid, land.oid, 0, 0, 'permanent');
              next = grantKeywords(next, sourceOid, [land.oid], ['haste'], 'permanent');
              if (n > 0) next = placeCounters(next, land.oid, 'plusOnePlusOne', n);
            }
            return next;
          }
          case 'radOrEnergyCounters': {
            if (effect.counterName === 'energy') {
              const n = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
              if (n > 0) next = givePlayerCounters(next, controller, 'energy', n);
              return next;
            }
            return next;
          }
          case 'takeInitiativeOrVenture':
            return next;
          default: {
            const targetOid = tOids[0] ?? sourceOid;
            const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
            const signed = effect.scaleSign === 'negative' ? -x : x;
            const pd = signed;
            const td = effect.scalePowerOnly === true ? 0 : signed;
            if (pd !== 0 || td !== 0) next = addPump(next, sourceOid, [targetOid], pd, td, 'endOfTurn');
            if (effect.keyword !== undefined) {
              next = grantKeywords(next, sourceOid, [targetOid], [effect.keyword], 'endOfTurn');
            }
            return next;
          }
        }
      }

      // countersAndAnimation
      switch (effect.op) {
        case 'doublePlusOneCounters': {
          const targetOid = tOids[0] ?? sourceOid;
          const obj = tryObject(next.state, targetOid);
          if (obj && obj.zone === 'battlefield') {
            const cur = counterCount(obj.counters, 'plusOnePlusOne');
            if (cur > 0) next = placeCounters(next, targetOid, 'plusOnePlusOne', cur);
          }
          return next;
        }
        case 'optionalPayProliferate': {
          const cost = effect.manaCost ?? mana({ generic: 3 });
          const plan = planPayment(next.state, controller, cost);
          if (plan !== null) {
            next = executePayment(next, controller, cost, plan);
            const times = effect.amount ?? 1;
            for (let i = 0; i < times; i += 1) next = proliferateOnce(next, controller);
          }
          return next;
        }
        case 'putXPlusOneCountersAndDrawHalf': {
          const x = computeScale(next.state, controller, sourceOid, 'announcedX', undefined);
          if (x > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, 'plusOnePlusOne', x);
          }
          const draw = Math.floor(x / 2);
          if (draw > 0) next = drawCards(next, controller, draw);
          return next;
        }
        case 'putXPlusOneCountersAndMillDouble': {
          const x = computeScale(next.state, controller, sourceOid, 'announcedX', undefined);
          if (x > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, 'plusOnePlusOne', x);
          }
          if (x > 0) next = millCards(next, controller, x * 2);
          return next;
        }
        case 'putCountersPerKicked': {
          const k = computeScale(next.state, controller, sourceOid, 'timesKicked', undefined);
          if (k > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, 'charge', k);
          }
          return next;
        }
        case 'putCountersPerOpponentCreaturesAndAttach': {
          const n = creaturesControlledBy(next.state, opp).length;
          if (n > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, 'charge', n);
          }
          const host =
            tOids[0] !== undefined
              ? tryObject(next.state, tOids[0])
              : creaturesControlledBy(next.state, controller)[0];
          const src = tryObject(next.state, sourceOid);
          if (src && src.zone === 'battlefield' && host && host.zone === 'battlefield') {
            next = withState(next, putObject(next.state, { ...src, attachedTo: host.oid }));
          }
          return next;
        }
        case 'attachUpToOneEquipmentToSelf': {
          const eq =
            tOids[0] !== undefined
              ? tryObject(next.state, tOids[0])
              : battlefieldObjects(next.state).find(
                  (o) =>
                    controllerOf(next.state, o.oid) === controller &&
                    hasCardType(next.state, o.oid, 'artifact') &&
                    hasSubtype(next.state, o.oid, 'Equipment'),
                );
          if (eq && eq.zone === 'battlefield' && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = withState(next, putObject(next.state, { ...eq, attachedTo: sourceOid }));
          }
          return next;
        }
        case 'payManaAnyNumberForCounters': {
          const cost = effect.manaCost ?? mana({ generic: 1, W: 1 });
          let paid = 0;
          while (paid < 10) {
            const plan = planPayment(next.state, controller, cost);
            if (plan === null) break;
            next = executePayment(next, controller, cost, plan);
            paid += 1;
          }
          if (paid > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, 'charge', paid);
          }
          return next;
        }
        case 'kathrilKeywordCounters': {
          const kwList: readonly GrantableKeyword[] = [
            'flying',
            'firstStrike',
            'doubleStrike',
            'deathtouch',
            'hexproof',
            'indestructible',
            'lifelink',
            'menace',
            'reach',
            'trample',
            'vigilance',
          ];
          const gyCreatures = playerOf(next.state, controller)
            .graveyard.map((oid) => tryObject(next.state, oid))
            .filter((o): o is GameObject => o !== undefined && o.card.kind === 'creature');
          const present = new Set<GrantableKeyword>();
          for (const g of gyCreatures) {
            if (g.card.kind === 'creature') {
              for (const kw of g.card.keywords) {
                if (kwList.includes(kw)) present.add(kw);
              }
              for (const kwa of g.card.keywordAbilities ?? []) {
                const k = kwa.kind as GrantableKeyword;
                if (kwList.includes(k)) present.add(k);
              }
            }
          }
          const recipient =
            tryObject(next.state, sourceOid)?.zone === 'battlefield'
              ? sourceOid
              : creaturesControlledBy(next.state, controller)[0]?.oid;
          if (recipient !== undefined && present.size > 0) {
            const granted = [...present];
            next = grantKeywords(next, sourceOid, [recipient], granted, 'permanent');
            if (tryObject(next.state, sourceOid)?.zone === 'battlefield') {
              next = placeCounters(next, sourceOid, 'plusOnePlusOne', granted.length);
            }
          }
          return next;
        }
        case 'putCountersAndAnimateArtifact': {
          const targetOid = tOids[0];
          const target = targetOid !== undefined ? tryObject(next.state, targetOid) : undefined;
          if (target && target.zone === 'battlefield') {
            next = placeCounters(next, target.oid, 'plusOnePlusOne', effect.amount ?? 3);
            const typeMod: TypeChangeEffect = {
              id: continuousEffectId(next.state.nextId),
              kind: 'typeChange',
              layer: '4',
              affects: onlyObject(target.oid),
              addTypes: ['creature'],
              removeTypes: [],
              addSubtypes: [effect.subtype ?? 'Homunculus'],
              removeAllSubtypes: false,
              duration: 'permanent',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            next = appendContinuous(next, typeMod);
            next = setBasePt(next, sourceOid, target.oid, 0, 0, 'permanent');
            next = grantKeywords(next, sourceOid, [target.oid], [effect.keyword ?? 'flying'], 'permanent');
          }
          return next;
        }
        default: {
          if (effect.may === true) {
            const hand = playerOf(next.state, controller).hand;
            if (hand.length === 0) return next;
            next = discardFromHand(next, controller, [hand[0]!], null);
          }
          if (tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, 'plusOnePlusOne', effect.amount ?? 1);
          }
          return next;
        }
      }
    },
  } satisfies EffectExecution<'pareto39aEntryDamageLifeAndStats'>,

  pareto39aEntryLibraryAndCardFlow: {
    recheck: 'untargeted',
    apply: (effect: LibraryCardFlowEffect, ctx: ApplyContext) => {
      const { controller, sourceOid } = ctx;
      const opp = opponentOf(controller);
      let next = ctx.trace;

      if (
        effect.condition !== undefined &&
        effect.op !== 'drawOneOrTwoIfFromLibrary' &&
        effect.op !== 'drawThenDiscardUnlessPaid' &&
        !checkCondition(next.state, controller, sourceOid, effect.condition)
      ) {
        return next;
      }

      if (effect.mode === 'lookRevealOrExileTop') {
        switch (effect.op) {
          case 'lookTopScaledPickOne': {
            const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
            const lib = playerOf(next.state, controller).library;
            const top = lib.slice(0, x);
            if (top.length === 0) return next;
            const pick = top[0]!;
            const rest = top.slice(1);
            if (effect.destination === 'hand') {
              next = moveObject(next, pick, 'hand');
            }
            for (const oid of rest) next = putOnLibrary(next, oid, 'bottom');
            return next;
          }
          case 'lookOpponentTopExileFaceDownPlayable': {
            const tp = targetPlayerOf(ctx.target) ?? opp;
            const lib = playerOf(next.state, tp).library;
            const top = lib.slice(0, effect.amount ?? 9);
            const exiled = top.slice(0, effect.secondAmount ?? 2);
            const rest = top.slice(exiled.length);
            for (const oid of exiled) {
              next = moveObject(next, oid, 'exile');
              const obj = tryObject(next.state, oid);
              if (obj && obj.zone === 'exile') {
                next = withState(
                  next,
                  putObject(next.state, {
                    ...obj,
                    faceDownInExile: true,
                    exilePlayPermission: {
                      player: controller,
                      turn: null,
                      indefinite: true,
                      anyManaType: true,
                    },
                  }),
                );
              }
            }
            for (const oid of rest) next = putOnLibrary(next, oid, 'bottom');
            return next;
          }
          case 'lookEachOpponentTopExileFaceDown': {
            const top = playerOf(next.state, opp).library[0];
            if (top !== undefined) {
              next = moveObject(next, top, 'exile');
              const obj = tryObject(next.state, top);
              if (obj && obj.zone === 'exile') {
                next = withState(next, putObject(next.state, { ...obj, faceDownInExile: true }));
              }
            }
            return next;
          }
          case 'revealTopPutMatchingOntoBattlefield': {
            const lib = playerOf(next.state, controller).library;
            const top = lib.slice(0, effect.amount ?? 6);
            const rest: ObjectId[] = [];
            for (const oid of top) {
              const obj = tryObject(next.state, oid);
              if (
                obj &&
                cardMatchesCategory(obj.card, effect.cardCategory ?? 'subtype', effect.subtype) &&
                (effect.maxManaValue === undefined || cardManaValue(obj.card) <= effect.maxManaValue)
              ) {
                next = moveObject(next, oid, 'battlefield', { controller });
              } else {
                rest.push(oid);
              }
            }
            for (const oid of rest) next = putOnLibrary(next, oid, 'bottom');
            return next;
          }
          case 'revealTopPutAllMatchingToHand': {
            const lib = playerOf(next.state, controller).library;
            const top = lib.slice(0, effect.amount ?? 7);
            const rest: ObjectId[] = [];
            for (const oid of top) {
              const obj = tryObject(next.state, oid);
              if (
                obj &&
                cardMatchesCategory(obj.card, effect.cardCategory ?? 'enchantment', effect.subtype)
              ) {
                next = moveObject(next, oid, 'hand');
              } else {
                rest.push(oid);
              }
            }
            for (const oid of rest) next = putOnLibrary(next, oid, 'bottom');
            return next;
          }
          case 'lookTopRevealMatchingToHand': {
            const lib = playerOf(next.state, controller).library;
            const top = lib.slice(0, effect.amount ?? 6);
            let picked: ObjectId | undefined;
            for (const oid of top) {
              const obj = tryObject(next.state, oid);
              if (
                picked === undefined &&
                obj &&
                cardMatchesCategory(obj.card, effect.cardCategory ?? 'createsToken', effect.subtype)
              ) {
                picked = oid;
              }
            }
            if (picked !== undefined) next = moveObject(next, picked, 'hand');
            for (const oid of top) {
              if (oid !== picked) next = putOnLibrary(next, oid, 'bottom');
            }
            return next;
          }
          case 'revealUntilXPermToBattlefield': {
            const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
            if (x <= 0) return next;
            const lib = [...playerOf(next.state, controller).library];
            const found: ObjectId[] = [];
            const missed: ObjectId[] = [];
            for (const oid of lib) {
              const obj = tryObject(next.state, oid);
              if (obj && cardMatchesCategory(obj.card, 'permanent')) {
                found.push(oid);
                if (found.length >= x) break;
              } else {
                missed.push(oid);
              }
            }
            for (const oid of found) next = moveObject(next, oid, 'battlefield', { controller });
            for (const oid of missed) next = putOnLibrary(next, oid, 'bottom');
            return next;
          }
          case 'revealUntilSubtypeToBattlefield': {
            const lib = [...playerOf(next.state, controller).library];
            const match = lib.find((oid) => {
              const obj = tryObject(next.state, oid);
              return obj !== undefined && cardMatchesCategory(obj.card, 'subtype', effect.subtype);
            });
            if (match !== undefined) next = moveObject(next, match, 'battlefield', { controller });
            return shuffleLibrary(next, controller);
          }
          case 'revealUntilNonlandMinMvSuspend': {
            const minMv = effect.minManaValue ?? 3;
            const lib = [...playerOf(next.state, controller).library];
            const missed: ObjectId[] = [];
            let hit: ObjectId | undefined;
            for (const oid of lib) {
              const obj = tryObject(next.state, oid);
              if (obj && obj.card.kind !== 'land' && cardManaValue(obj.card) >= minMv) {
                hit = oid;
                break;
              }
              missed.push(oid);
            }
            if (hit !== undefined) {
              next = moveObject(next, hit, 'exile');
              const exObj = tryObject(next.state, hit);
              if (exObj && exObj.zone === 'exile') {
                next = withState(next, putObject(next.state, { ...exObj, timeCounters: effect.amount ?? 3 }));
              }
            }
            for (const oid of missed) next = putOnLibrary(next, oid, 'bottom');
            return next;
          }
          case 'opponentSplitsTopThreePiles': {
            const lib = playerOf(next.state, controller).library;
            const top = lib.slice(0, 3);
            if (top.length === 0) return next;
            const toHand = top.slice(0, Math.min(2, top.length));
            const toGy = top.slice(toHand.length);
            for (const oid of toHand) next = moveObject(next, oid, 'hand');
            for (const oid of toGy) next = moveObject(next, oid, 'graveyard');
            return next;
          }
          case 'eachPlayerExilesTopScaled': {
            const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
            for (const p of [controller, opp] as const) {
              const top = playerOf(next.state, p).library.slice(0, x);
              for (const oid of top) next = moveObject(next, oid, 'exile');
            }
            return next;
          }
          case 'eachOpponentExilesTopScaledChooseLandPlayable': {
            const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
            const top = playerOf(next.state, opp).library.slice(0, x);
            let landOid: ObjectId | undefined;
            for (const oid of top) {
              next = moveObject(next, oid, 'exile');
              const obj = tryObject(next.state, oid);
              if (landOid === undefined && obj && obj.zone === 'exile' && obj.card.kind === 'land') {
                landOid = oid;
              }
            }
            if (landOid !== undefined) {
              const obj = tryObject(next.state, landOid);
              if (obj) {
                next = withState(
                  next,
                  putObject(next.state, {
                    ...obj,
                    exilePlayPermission: { player: controller, turn: null, indefinite: true },
                  }),
                );
              }
            }
            return next;
          }
          case 'exileTopXImpulseNextTurn': {
            const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
            const top = playerOf(next.state, controller).library.slice(0, x);
            for (const oid of top) {
              next = moveObject(next, oid, 'exile');
              const obj = tryObject(next.state, oid);
              if (obj && obj.zone === 'exile') {
                next = withState(
                  next,
                  putObject(next.state, {
                    ...obj,
                    exilePlayPermission: {
                      player: controller,
                      turn: null,
                      throughTurn: next.state.turn.number + 2,
                    },
                  }),
                );
              }
            }
            return next;
          }
          case 'parleyRevealCountersAndDraw': {
            let nonlands = 0;
            for (const p of [controller, opp] as const) {
              const top = playerOf(next.state, p).library[0];
              if (top !== undefined && tryObject(next.state, top)?.card.kind !== 'land') nonlands += 1;
            }
            if (nonlands > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
              next = placeCounters(next, sourceOid, 'plusOnePlusOne', nonlands);
            }
            next = drawCards(next, controller, 1);
            next = drawCards(next, opp, 1);
            return next;
          }
          default:
            return next;
        }
      }

      if (effect.mode === 'searchLibrary') {
        switch (effect.op) {
          case 'searchUpToXBasicLandsToHand': {
            const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
            const matches = playerOf(next.state, controller)
              .library.filter((oid) => {
                const o = tryObject(next.state, oid);
                return o !== undefined && cardMatchesCategory(o.card, 'basicLand');
              })
              .slice(0, x);
            for (const oid of matches) next = moveObject(next, oid, 'hand');
            return shuffleLibrary(next, controller);
          }
          case 'searchPlainsToBattlefieldTappedIfOpponentMoreLands': {
            const match = playerOf(next.state, controller).library.find((oid) => {
              const o = tryObject(next.state, oid);
              return o !== undefined && cardMatchesCategory(o.card, effect.cardCategory ?? 'plains');
            });
            if (match !== undefined)
              next = moveObject(next, match, 'battlefield', { controller, tapped: true });
            return shuffleLibrary(next, controller);
          }
          case 'searchCardCategoryToTop': {
            const match = playerOf(next.state, controller).library.find((oid) => {
              const o = tryObject(next.state, oid);
              return o !== undefined && cardMatchesCategory(o.card, effect.cardCategory ?? 'enchantment');
            });
            next = shuffleLibrary(next, controller);
            if (match !== undefined) next = putOnLibrary(next, match, 'top');
            return next;
          }
          case 'searchSubtypeOrBasicLandToHand': {
            const match = playerOf(next.state, controller).library.find((oid) => {
              const o = tryObject(next.state, oid);
              return (
                o !== undefined &&
                (cardMatchesCategory(o.card, 'subtype', effect.subtype) ||
                  cardMatchesCategory(o.card, 'basicLand'))
              );
            });
            if (match !== undefined) next = moveObject(next, match, 'hand');
            return shuffleLibrary(next, controller);
          }
          case 'searchSubtypePermanentToBattlefield': {
            const match = playerOf(next.state, controller).library.find((oid) => {
              const o = tryObject(next.state, oid);
              return (
                o !== undefined &&
                cardMatchesCategory(o.card, 'permanent') &&
                cardMatchesCategory(o.card, 'subtype', effect.subtype)
              );
            });
            if (match !== undefined) next = moveObject(next, match, 'battlefield', { controller });
            return shuffleLibrary(next, controller);
          }
          case 'searchTwoDifferentNamesOpponentSplits': {
            const seen = new Set<string>();
            const picked: ObjectId[] = [];
            for (const oid of playerOf(next.state, controller).library) {
              const o = tryObject(next.state, oid);
              if (!o || seen.has(o.card.name)) continue;
              seen.add(o.card.name);
              picked.push(oid);
              if (picked.length === 2) break;
            }
            if (picked.length === 2) {
              next = moveObject(next, picked[0]!, 'hand');
              next = moveObject(next, picked[1]!, 'graveyard');
            }
            return shuffleLibrary(next, controller);
          }
          case 'searchAnyLandsExileSetBasePt': {
            const lands = playerOf(next.state, controller).library.filter(
              (oid) => tryObject(next.state, oid)?.card.kind === 'land',
            );
            for (const oid of lands) next = moveObject(next, oid, 'exile');
            next = shuffleLibrary(next, controller);
            if (lands.length > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
              next = setBasePt(next, sourceOid, sourceOid, lands.length, lands.length, 'permanent');
            }
            return next;
          }
          case 'searchMultiZoneNamedToBattlefield': {
            const names = new Set<string>();
            if (effect.cardNameOne !== undefined) names.add(effect.cardNameOne);
            if (effect.cardNameTwo !== undefined) names.add(effect.cardNameTwo);
            const p = playerOf(next.state, controller);
            const foundNames = new Set<string>();
            for (const zone of [p.graveyard, p.hand, p.library]) {
              for (const oid of [...zone]) {
                const o = tryObject(next.state, oid);
                if (o && names.has(o.card.name) && !foundNames.has(o.card.name)) {
                  foundNames.add(o.card.name);
                  next = moveObject(next, oid, 'battlefield', { controller });
                }
              }
            }
            return shuffleLibrary(next, controller);
          }
          default:
            return shuffleLibrary(next, controller);
        }
      }

      if (effect.mode === 'millAndPick') {
        switch (effect.op) {
          case 'millAndReturnAllLandsTapped': {
            next = millCards(next, controller, effect.amount ?? 4);
            const lands = [...playerOf(next.state, controller).graveyard].filter(
              (oid) => tryObject(next.state, oid)?.card.kind === 'land',
            );
            for (const oid of lands)
              next = moveObject(next, oid, 'battlefield', { controller, tapped: true });
            return next;
          }
          case 'eachPlayerMillsReanimateEvenMvCreature': {
            const count = effect.amount ?? 4;
            const milled: ObjectId[] = [];
            for (const p of [controller, opp] as const) {
              const before = new Set(playerOf(next.state, p).graveyard);
              next = millCards(next, p, count);
              for (const oid of playerOf(next.state, p).graveyard) {
                if (!before.has(oid)) milled.push(oid);
              }
            }
            const pick = milled.find((oid) => {
              const o = tryObject(next.state, oid);
              return o !== undefined && o.card.kind === 'creature' && cardManaValue(o.card) % 2 === 0;
            });
            if (pick !== undefined) next = moveObject(next, pick, 'battlefield', { controller });
            return next;
          }
          case 'eachOpponentMillsReanimateFaceDownCybermen': {
            const x = computeScale(next.state, controller, sourceOid, 'announcedX', undefined);
            const before = new Set(playerOf(next.state, opp).graveyard);
            next = millCards(next, opp, x);
            const milledCreatures = playerOf(next.state, opp).graveyard.filter((oid) => {
              if (before.has(oid)) return false;
              return tryObject(next.state, oid)?.card.kind === 'creature';
            });
            for (const oid of milledCreatures) {
              next = moveObject(next, oid, 'battlefield', { controller });
              const obj = tryObject(next.state, oid);
              if (obj && obj.zone === 'battlefield') {
                next = withState(next, putObject(next.state, { ...obj, faceDown: true }));
                next = setBasePt(next, sourceOid, oid, 2, 2, 'permanent');
              }
            }
            return next;
          }
          case 'millScaled': {
            const n = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
            return n > 0 ? millCards(next, controller, n) : next;
          }
          default: {
            const before = new Set(playerOf(next.state, controller).graveyard);
            next = millCards(next, controller, effect.amount ?? 4);
            const pool =
              effect.cardCategory === 'auraOrEquipment'
                ? playerOf(next.state, controller).graveyard
                : playerOf(next.state, controller).graveyard.filter((oid) => !before.has(oid));
            const match = pool.find((oid) => {
              const o = tryObject(next.state, oid);
              return o !== undefined && cardMatchesCategory(o.card, effect.cardCategory ?? 'creatureOrLand');
            });
            if (match !== undefined) {
              if (effect.destination === 'top') {
                next = putOnLibrary(next, match, 'top');
              } else {
                next = moveObject(next, match, 'hand');
              }
            }
            return next;
          }
        }
      }

      // drawDiscardOrHandPut
      switch (effect.op) {
        case 'drawScaledThenDiscard': {
          const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
          if (x > 0) {
            next = drawCards(next, controller, x);
            const disc = effect.amount ?? 2;
            const hand = [...playerOf(next.state, controller).hand];
            for (const oid of hand.slice(0, disc)) next = discardFromHand(next, controller, [oid], null);
          }
          return next;
        }
        case 'drawConditional':
          return drawCards(next, controller, effect.amount ?? 1);
        case 'drawOneOrTwoIfFromLibrary': {
          const fromLib = checkCondition(next.state, controller, sourceOid, 'enteredOrCastFromLibrary');
          return drawCards(next, controller, fromLib ? 2 : 1);
        }
        case 'drawScaledAndLoseLife': {
          const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
          if (x > 0) {
            next = drawCards(next, controller, x);
            next = loseLife(next, controller, x);
          }
          return next;
        }
        case 'drawAndOpponentMayDraw': {
          next = drawCards(next, controller, 1);
          next = drawCards(next, targetPlayerOf(ctx.target) ?? opp, 1);
          return next;
        }
        case 'discardAnyNumberDrawPlusOne': {
          const hand = [...playerOf(next.state, controller).hand];
          for (const oid of hand) next = discardFromHand(next, controller, [oid], null);
          return drawCards(next, controller, hand.length + 1);
        }
        case 'drawThenDiscardUnlessPaid': {
          next = drawCards(next, controller, 1);
          if (!checkCondition(next.state, controller, sourceOid, 'additionalCostPaid')) {
            const first = playerOf(next.state, controller).hand[0];
            if (first !== undefined) next = discardFromHand(next, controller, [first], null);
          }
          return next;
        }
        case 'revealHandScaledChooseDiscard': {
          const tp = targetPlayerOf(ctx.target) ?? opp;
          const gyC = computeScale(
            next.state,
            controller,
            sourceOid,
            'creatureCardsInYourGraveyard',
            undefined,
          );
          const revealed = playerOf(next.state, tp).hand.slice(0, 1 + gyC);
          if (revealed.length > 0) next = discardFromHand(next, tp, [revealed[0]!], null);
          return next;
        }
        case 'repeatPutLandFromHandTappedAndDraw': {
          let guard = 0;
          while (guard < 20) {
            const land = playerOf(next.state, controller).hand.find(
              (oid) => tryObject(next.state, oid)?.card.kind === 'land',
            );
            if (land === undefined) break;
            next = moveObject(next, land, 'battlefield', { controller, tapped: true });
            next = drawCards(next, controller, 1);
            guard += 1;
          }
          return next;
        }
        case 'drawAndPutUpToNLandsTapped': {
          next = drawCards(next, controller, effect.amount ?? 3);
          const lands = playerOf(next.state, controller)
            .hand.filter((oid) => tryObject(next.state, oid)?.card.kind === 'land')
            .slice(0, effect.secondAmount ?? 3);
          for (const oid of lands) next = moveObject(next, oid, 'battlefield', { controller, tapped: true });
          return next;
        }
        default: {
          const x = computeScale(next.state, controller, sourceOid, effect.scaleBy, effect.subtype);
          return x > 0 ? drawCards(next, controller, x) : next;
        }
      }
    },
  } satisfies EffectExecution<'pareto39aEntryLibraryAndCardFlow'>,

  pareto39aEntryGraveyardAndExile: {
    recheck: 'untargeted',
    apply: (effect: GraveyardExileEffect, ctx: ApplyContext) => {
      const { controller, sourceOid } = ctx;
      const opp = opponentOf(controller);
      const tOids = targetOidsOf(ctx);
      let next = ctx.trace;

      if (
        effect.condition !== undefined &&
        !checkCondition(next.state, controller, sourceOid, effect.condition)
      ) {
        return next;
      }

      if (effect.mode === 'reanimateOrReturn') {
        switch (effect.op) {
          case 'reanimateAndGainMvLife': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'graveyard' && target.card.kind === 'creature') {
              const mv = cardManaValue(target.card);
              next = moveObject(next, target.oid, 'battlefield', { controller });
              if (mv > 0) next = gainLife(next, controller, mv, false);
            }
            return next;
          }
          case 'reanimateDomainOrHand': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'graveyard' && target.card.kind === 'creature') {
              const domain = countBasicLandTypes(next.state, controller);
              if (cardManaValue(target.card) <= domain) {
                next = moveObject(next, target.oid, 'battlefield', { controller });
              } else {
                next = moveObject(next, target.oid, 'hand');
              }
            }
            return next;
          }
          case 'reanimateAttackAndCombatDamageSac': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (
              target &&
              target.zone === 'graveyard' &&
              target.card.kind === 'creature' &&
              cardManaValue(target.card) <= (effect.maxManaValue ?? 3)
            ) {
              next = moveObject(next, target.oid, 'battlefield', { controller });
            }
            return next;
          }
          case 'assimilateOpponentGraveyardCreature': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'graveyard' && target.card.kind === 'creature') {
              next = moveObject(next, target.oid, 'battlefield', { controller });
              if (tryObject(next.state, target.oid)?.zone === 'battlefield') {
                next = placeCounters(next, target.oid, 'plusOnePlusOne', 1);
                const typeMod: TypeChangeEffect = {
                  id: continuousEffectId(next.state.nextId),
                  kind: 'typeChange',
                  layer: '4',
                  affects: onlyObject(target.oid),
                  addTypes: ['artifact', 'creature'],
                  removeTypes: [],
                  addSubtypes: ['Borg'],
                  removeAllSubtypes: true,
                  duration: 'permanent',
                  timestamp: next.state.nextId,
                  sourceOid,
                  enabledWhile: null,
                };
                next = appendContinuous(next, typeMod);
              }
            }
            return next;
          }
          case 'returnSelfFromGraveyardToBattlefield': {
            const self = tryObject(next.state, sourceOid);
            if (self && self.zone === 'graveyard') {
              next = moveObject(next, sourceOid, 'battlefield', { controller });
            }
            return next;
          }
          default: {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (
              target &&
              target.zone === 'graveyard' &&
              (effect.maxManaValue === undefined || cardManaValue(target.card) <= effect.maxManaValue)
            ) {
              next = moveObject(next, target.oid, 'battlefield', {
                controller,
                ...(effect.tapped === true ? { tapped: true } : {}),
              });
            }
            return next;
          }
        }
      }

      if (effect.mode === 'castFromGraveyardOrExile') {
        switch (effect.op) {
          case 'payXCastGraveyardInstantOrSorceryFreeExile':
          case 'castGraveyardInstantOrSorceryAnyColorExile': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (
              target &&
              target.zone === 'graveyard' &&
              (target.card.kind === 'instant' || target.card.kind === 'sorcery')
            ) {
              next = moveObject(next, target.oid, 'exile');
              next = grantExileCastsThisTurn(next, controller, [target.oid]);
            }
            return next;
          }
          case 'voidExileCopyCastGraveyardSpellFree': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (
              target &&
              target.zone === 'graveyard' &&
              (target.card.kind === 'instant' || target.card.kind === 'sorcery') &&
              cardManaValue(target.card) <= (effect.maxManaValue ?? 2)
            ) {
              next = moveObject(next, target.oid, 'exile');
              next = grantExileCastsThisTurn(next, controller, [target.oid]);
            }
            return next;
          }
          case 'exileGraveyardCardPlayUntilNextTurn': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'graveyard') {
              next = moveObject(next, target.oid, 'exile');
              const exObj = tryObject(next.state, target.oid);
              if (exObj && exObj.zone === 'exile') {
                next = withState(
                  next,
                  putObject(next.state, {
                    ...exObj,
                    exilePlayPermission: {
                      player: controller,
                      turn: null,
                      throughTurn: next.state.turn.number + 2,
                    },
                  }),
                );
              }
            }
            return next;
          }
          case 'exileEachTypeCopyCastUpToTotalMvFree': {
            const seenTypes = new Set<string>();
            const toExile: ObjectId[] = [];
            for (const oid of playerOf(next.state, controller).graveyard) {
              const obj = tryObject(next.state, oid);
              if (!obj || obj.card.kind === 'land') continue;
              if (!seenTypes.has(obj.card.kind)) {
                seenTypes.add(obj.card.kind);
                toExile.push(oid);
              }
            }
            for (const oid of toExile) next = moveObject(next, oid, 'exile');
            if (toExile.length > 0) next = grantExileCastsThisTurn(next, controller, toExile);
            return next;
          }
          case 'millOpponentExileNoncreaturePlayWhileControlled': {
            const tp = targetPlayerOf(ctx.target) ?? opp;
            next = millCards(next, tp, effect.amount ?? 3);
            const pick = playerOf(next.state, tp)
              .graveyard.map((oid) => tryObject(next.state, oid))
              .find(
                (o): o is GameObject =>
                  o !== undefined && o.card.kind !== 'creature' && o.card.kind !== 'land',
              );
            if (pick) {
              next = moveObject(next, pick.oid, 'exile');
              const exObj = tryObject(next.state, pick.oid);
              const src = tryObject(next.state, sourceOid);
              if (exObj && exObj.zone === 'exile' && src && src.zone === 'battlefield') {
                next = withState(
                  next,
                  putObject(next.state, {
                    ...exObj,
                    exilePlayPermission: {
                      player: controller,
                      turn: null,
                      indefiniteUntilSourceLeaves: { oid: sourceOid, incarnation: src.incarnation ?? 0 },
                    },
                  }),
                );
              }
            }
            return next;
          }
          default:
            return next;
        }
      }

      if (effect.mode === 'exileGraveyardOrShuffle') {
        switch (effect.op) {
          case 'exilePlayerGraveyardCountersPerCreature': {
            const tp = targetPlayerOf(ctx.target) ?? opp;
            const gy = [...playerOf(next.state, tp).graveyard];
            let creaturesExiled = 0;
            for (const oid of gy) {
              if (tryObject(next.state, oid)?.card.kind === 'creature') creaturesExiled += 1;
              next = moveObject(next, oid, 'exile');
            }
            if (creaturesExiled > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
              next = placeCounters(next, sourceOid, 'plusOnePlusOne', creaturesExiled);
            }
            return next;
          }
          case 'exileExtractSameNamePlayOneWhileControlled': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (!target || target.zone !== 'graveyard') return next;
            const owner = target.owner;
            const cardName = target.card.name;
            next = moveObject(next, target.oid, 'exile');
            const p = playerOf(next.state, owner);
            for (const zone of [p.graveyard, p.hand, p.library]) {
              for (const oid of [...zone]) {
                if (tryObject(next.state, oid)?.card.name === cardName) {
                  next = moveObject(next, oid, 'exile');
                }
              }
            }
            next = shuffleLibrary(next, owner);
            const exObj = tryObject(next.state, target.oid);
            const src = tryObject(next.state, sourceOid);
            if (exObj && exObj.zone === 'exile' && src && src.zone === 'battlefield') {
              next = withState(
                next,
                putObject(next.state, {
                  ...exObj,
                  exilePlayPermission: {
                    player: controller,
                    turn: null,
                    anyColorMana: true,
                    indefiniteUntilSourceLeaves: { oid: sourceOid, incarnation: src.incarnation ?? 0 },
                  },
                }),
              );
            }
            return next;
          }
          case 'exileOpponentGraveyardCardEachOpponentLosesLife': {
            const target = tOids[0] !== undefined ? tryObject(next.state, tOids[0]) : undefined;
            if (target && target.zone === 'graveyard') next = moveObject(next, target.oid, 'exile');
            return loseLife(next, opp, effect.amount ?? 2);
          }
          case 'exileUpToXKickedInstantsWithCounter': {
            const k = computeScale(next.state, controller, sourceOid, 'timesKicked', undefined);
            const picks = playerOf(next.state, controller)
              .graveyard.filter((oid) => tryObject(next.state, oid)?.card.kind === 'instant')
              .slice(0, k);
            for (const oid of picks) next = moveObject(next, oid, 'exile');
            return next;
          }
          case 'exileHandOrGraveyardWithCageCounter': {
            const p = playerOf(next.state, controller);
            const candidate = [...p.graveyard, ...p.hand].find((oid) => {
              const k = tryObject(next.state, oid)?.card.kind;
              return k === 'artifact' || k === 'creature';
            });
            if (candidate !== undefined) next = moveObject(next, candidate, 'exile');
            return next;
          }
          case 'collectEvidence': {
            const needed = effect.amount ?? 4;
            let total = 0;
            const picks: ObjectId[] = [];
            for (const oid of playerOf(next.state, controller).graveyard) {
              const o = tryObject(next.state, oid);
              if (!o) continue;
              picks.push(oid);
              total += cardManaValue(o.card);
              if (total >= needed) break;
            }
            if (total >= needed) {
              for (const oid of picks) next = moveObject(next, oid, 'exile');
            }
            return next;
          }
          case 'eldraziProcessCounterSpell': {
            const oppExiled = next.state.exile.filter((oid) => tryObject(next.state, oid)?.owner === opp);
            if (oppExiled.length < 2) return next;
            for (const oid of oppExiled.slice(0, 2)) next = moveObject(next, oid, 'graveyard');
            const top = next.state.stack[next.state.stack.length - 1];
            if (top && top.ability === undefined) {
              next = withState(next, { ...next.state, stack: next.state.stack.slice(0, -1) });
              next = moveObject(next, top.oid, 'graveyard');
            }
            return next;
          }
          case 'shuffleUpToNFromGraveyard': {
            const picks =
              tOids.length > 0
                ? tOids
                : playerOf(next.state, controller).graveyard.slice(0, effect.amount ?? 3);
            if (picks.length === 0) return next;
            for (const oid of picks) {
              if (tryObject(next.state, oid)?.zone === 'graveyard') next = putOnLibrary(next, oid, 'bottom');
            }
            return shuffleLibrary(next, controller);
          }
          default: {
            for (const p of [controller, opp] as const) {
              for (const oid of [...playerOf(next.state, p).graveyard]) {
                next = moveObject(next, oid, 'exile');
              }
            }
            return next;
          }
        }
      }

      // voteEtb (CR 701.32)
      switch (effect.op) {
        case 'willOfTheCouncilGraceOrCondemnation': {
          const yourGy = playerOf(next.state, controller).graveyard.filter(
            (oid) => tryObject(next.state, oid)?.card.kind === 'creature',
          );
          const oppGy = playerOf(next.state, opp).graveyard.filter(
            (oid) => tryObject(next.state, oid)?.card.kind === 'creature',
          );
          const yourVoteGrace = yourGy.length > oppGy.length;
          const oppVoteGrace = oppGy.length > yourGy.length;
          if (yourVoteGrace && oppVoteGrace) {
            for (const oid of [...yourGy]) next = moveObject(next, oid, 'battlefield', { controller });
            for (const oid of [...oppGy]) next = moveObject(next, oid, 'battlefield', { controller: opp });
          } else {
            const others = battlefieldObjects(next.state).filter(
              (o) => isCreatureObject(next.state, o.oid) && o.oid !== sourceOid,
            );
            for (const c of others) next = destroyPermanent(next, c.oid, 'destroyEffect');
          }
          return next;
        }
        case 'willOfTheCouncilReturnGraveyardCard': {
          const candidates = playerOf(next.state, controller)
            .graveyard.map((oid) => tryObject(next.state, oid))
            .filter(
              (o): o is GameObject =>
                o !== undefined &&
                (o.card.kind === 'artifact' || o.card.kind === 'creature' || o.card.kind === 'enchantment'),
            );
          if (candidates.length === 0) return next;
          const sorted = [...candidates].sort((a, b) => cardManaValue(b.card) - cardManaValue(a.card));
          const yourPick = sorted[0]!;
          const oppPick = sorted[sorted.length - 1]!;
          next = moveObject(next, yourPick.oid, 'hand');
          if (oppPick.oid !== yourPick.oid && tryObject(next.state, oppPick.oid)?.zone === 'graveyard') {
            next = moveObject(next, oppPick.oid, 'hand');
          }
          return next;
        }
        case 'councilsDilemmaSproutOrHarvest': {
          if (tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, 'plusOnePlusOne', 2);
          }
          return gainLife(next, controller, 3, false);
        }
        case 'willOfTheCouncilProtectionFromColor': {
          const voteColors: readonly Color[] = ['U', 'B', 'R', 'G'];
          const oppColor =
            creaturesControlledBy(next.state, opp)
              .flatMap((c) => characteristicsOf(next.state, c.oid).colors)
              .find((c) => voteColors.includes(c)) ?? 'B';
          const secondColor = oppColor === 'B' ? 'U' : 'B';
          const winners: readonly Color[] = [oppColor, secondColor];
          if (tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            const mod: AbilityChangeEffect = {
              id: continuousEffectId(next.state.nextId),
              kind: 'abilityChange',
              layer: '6',
              affects: onlyObject(sourceOid),
              addKeywords: [],
              removeKeywords: [],
              addKeywordAbilities: winners.map((color) => ({
                kind: 'protection' as const,
                quality: { kind: 'color' as const, color },
              })),
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: false,
              duration: 'permanent',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            next = appendContinuous(next, mod);
          }
          return next;
        }
        case 'councilsDilemmaFeatherOrQuill': {
          if (tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, 'plusOnePlusOne', 1);
          }
          next = drawCards(next, controller, 1);
          const first = playerOf(next.state, controller).hand[0];
          if (first !== undefined) next = discardFromHand(next, controller, [first], null);
          return next;
        }
        default: {
          for (const c of creaturesControlledBy(next.state, controller)) {
            next = placeCounters(next, c.oid, 'plusOnePlusOne', 1);
          }
          const oppCreature = creaturesControlledBy(next.state, opp)[0];
          if (oppCreature) {
            next = setControl(next, sourceOid, oppCreature.oid, controller, 'permanent');
          }
          return next;
        }
      }
    },
  } satisfies EffectExecution<'pareto39aEntryGraveyardAndExile'>,
} as const;
