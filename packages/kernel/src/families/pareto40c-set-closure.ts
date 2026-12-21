/**
 * Pareto 40C — CR-faithful kernel execution closing near-100% Limited/Constructed
 * sets (`pareto40cStaticAndReplacement`, `pareto40cSpellAndTriggerActions`).
 */
import { cardManaValue, COUNTER_KINDS, printedCardTypes, type CounterKind, type EffectOf } from '@mtg/dsl';
import {
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type PtModEffect,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId } from '../ids';
import { controllerOf, hasCardType, hasKeywordAbility, hasSubtype, isCreatureObject } from '../layers';
import { loseLife } from '../life';
import { discardFromHand } from '../scry';
import { linkExileToSource } from '../source-linked-exile';
import { playerOf, withState, type Trace } from '../trace';
import {
  drawCards,
  moveObject,
  moveObjectsToBattlefieldSimultaneously,
  shuffleLibrary,
  tapObject,
  tryObject,
} from '../zones';

type StaticReplacementEffect40c = EffectOf<'pareto40cStaticAndReplacement'>;
type SpellTriggerEffect40c = EffectOf<'pareto40cSpellAndTriggerActions'>;
type ApplyContext40c = Parameters<EffectExecution<'pareto40cSpellAndTriggerActions'>['apply']>[1];

const KNOWN_COUNTER_KINDS = new Set<string>(COUNTER_KINDS);

function resolveCounterKind(name: string | undefined, fallback: CounterKind = 'hour'): CounterKind {
  if (name !== undefined && KNOWN_COUNTER_KINDS.has(name)) {
    return name as CounterKind;
  }
  return fallback;
}

function targetOidOf(target: ApplyContext40c['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function targetOidsOf(ctx: ApplyContext40c): readonly ObjectId[] {
  if (ctx.multiTarget !== undefined && ctx.multiTarget.length > 0) {
    return ctx.multiTarget.flatMap((t) => (t.kind === 'player' ? [] : [t.oid]));
  }
  const single = targetOidOf(ctx.target);
  return single !== undefined ? [single] : [];
}

function appendContinuous(trace: Trace, effect: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, effect],
  });
}

function applyStaticOrReplacement40c(effect: StaticReplacementEffect40c, ctx: ApplyContext40c): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const sourceObj = tryObject(current.state, sourceOid);
  const chosenType = sourceObj?.chosenCreatureType;

  switch (effect.mode) {
    case 'allChosenTypeBonus': {
      if (chosenType === undefined) return current;
      const eff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileOnBattlefield',
        affects: objectFilter({ cardTypes: ['creature'], subtypes: [chosenType] }),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: 1,
        toughness: 1,
      };
      return appendContinuous(current, eff);
    }

    case 'allChosenTypeShroud': {
      if (chosenType === undefined) return current;
      const eff: AbilityChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileOnBattlefield',
        affects: objectFilter({ cardTypes: ['creature'], subtypes: [chosenType] }),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'shroud' }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      return appendContinuous(current, eff);
    }

    case 'controlledChosenTypeBonusAndBlessingVigilance': {
      if (chosenType === undefined) return current;
      const ptEff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileOnBattlefield',
        affects: objectFilter({ controller, cardTypes: ['creature'], subtypes: [chosenType] }),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: 1,
        toughness: 1,
      };
      current = appendContinuous(current, ptEff);
      const vigEff: AbilityChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileOnBattlefield',
        affects: objectFilter({ controller, cardTypes: ['creature'], subtypes: [chosenType] }),
        enabledWhile: { kind: 'hasCitysBlessing' },
        kind: 'abilityChange',
        layer: '6',
        addKeywords: ['vigilance'],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      return appendContinuous(current, vigEff);
    }

    case 'midnightOilDrawAndRemoveCounters': {
      current = drawCards(current, controller, 1);
      return removeCounters(
        current,
        sourceOid,
        resolveCounterKind(effect.counterName, 'hour'),
        effect.amount ?? 2,
      ).trace;
    }

    case 'midnightOilDiscardLoseLife':
      return loseLife(current, controller, effect.amount ?? 1);

    case 'metalworkColossusGyReturn': {
      if (sourceObj?.zone !== 'graveyard' || sourceObj.owner !== controller) return current;
      return moveObject(current, sourceOid, 'hand');
    }

    case 'deathsShadowMinusLife':
    case 'omnathKeepGreenMana':
    case 'omnathPtPerGreenMana':
    case 'questForRenewalUntapOpponents':
    case 'chosenTypeInAdditionOnSelf':
    case 'chosenTypeOtherControlledEntersCounter':
    case 'midnightOilMaxHandSize':
    case 'metalworkColossusAffinity':
      return current;
  }
}

function applySpellOrTrigger40c(effect: SpellTriggerEffect40c, ctx: ApplyContext40c): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const tOid = targetOidOf(ctx.target);
  const tPlayer = ctx.target !== null && ctx.target.kind === 'player' ? ctx.target.player : undefined;
  const opp = opponentOf(controller);

  switch (effect.mode) {
    case 'revealUntilNonlandPutAllInHand': {
      const lib = playerOf(current.state, controller).library;
      const toHand: ObjectId[] = [];
      for (const oid of lib) {
        toHand.push(oid);
        const card = tryObject(current.state, oid)?.card;
        if (card !== undefined && !printedCardTypes(card).includes('land')) break;
      }
      for (const oid of toHand) {
        current = moveObject(current, oid, 'hand');
      }
      return current;
    }

    case 'revealHandScaledBySubtypesChooseDiscard': {
      const recipient = tPlayer ?? opp;
      const sub = effect.subtype ?? 'Swamp';
      const count = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === controller && hasSubtype(current.state, oid, sub),
      ).length;
      if (count <= 0) return current;
      const hand = playerOf(current.state, recipient).hand;
      if (hand.length === 0) return current;
      const revealed = hand.slice(0, Math.min(count, hand.length));
      const best = [...revealed].sort((a, b) => {
        const ca = tryObject(current.state, a)!.card;
        const cb = tryObject(current.state, b)!.card;
        return cardManaValue(cb) - cardManaValue(ca);
      })[0];
      return best !== undefined ? discardFromHand(current, recipient, [best], null) : current;
    }

    case 'debuffAndTapAnySubtypesForCounters': {
      if (tOid !== undefined && tryObject(current.state, tOid)?.zone === 'battlefield') {
        const eff: PtModEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid,
          timestamp: current.state.nextId,
          duration: 'endOfTurn',
          affects: onlyObject(tOid),
          enabledWhile: null,
          kind: 'ptMod',
          layer: '7c',
          power: effect.powerDelta ?? -3,
          toughness: effect.toughnessDelta ?? -3,
        };
        current = appendContinuous(current, eff);
      }
      const sub = effect.subtype ?? 'Vampire';
      const candidates = current.state.battlefield.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return (
          obj !== undefined &&
          !obj.tapped &&
          controllerOf(current.state, oid) === controller &&
          isCreatureObject(current.state, oid) &&
          hasSubtype(current.state, oid, sub)
        );
      });
      for (const vamp of candidates) {
        current = tapObject(current, vamp);
        current = placeCounters(current, vamp, 'plusOnePlusOne', 1, controller);
      }
      return current;
    }

    case 'putCounterAndForceOtherTargetBlock': {
      const oids = targetOidsOf(ctx);
      const attacker = ctx.referentOid ?? oids[0];
      const blocker = ctx.referentOid !== undefined ? oids[0] : oids[1];
      if (
        ctx.referentOid === undefined &&
        attacker !== undefined &&
        tryObject(current.state, attacker)?.zone === 'battlefield'
      ) {
        current = placeCounters(current, attacker, 'plusOnePlusOne', 1, controller);
      }
      if (
        attacker !== undefined &&
        blocker !== undefined &&
        attacker !== blocker &&
        tryObject(current.state, attacker)?.zone === 'battlefield' &&
        tryObject(current.state, blocker)?.zone === 'battlefield'
      ) {
        current = withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            forcedBlockerPairs: [...(current.state.turn.forcedBlockerPairs ?? []), { blocker, attacker }],
          },
        });
      }
      return current;
    }

    case 'admonitionAngelExileLandfall': {
      if (tOid === undefined || tOid === sourceOid) return current;
      const obj = tryObject(current.state, tOid);
      if (obj === undefined || obj.zone !== 'battlefield' || hasCardType(current.state, tOid, 'land')) {
        return current;
      }
      current = moveObject(current, tOid, 'exile');
      if (tryObject(current.state, tOid)?.zone === 'exile') {
        current = linkExileToSource(current, sourceOid, ctx.sourceBattlefieldIncarnation, [tOid]);
      }
      return current;
    }

    case 'admonitionAngelReturnLinked': {
      const source = tryObject(current.state, sourceOid);
      const refs = ctx.sourceLinkedExile ?? source?.lastKnownLinkedExile ?? source?.linkedExile ?? [];
      const toReturn = refs.flatMap((ref) => {
        const obj = tryObject(current.state, ref.oid);
        if (obj?.zone !== 'exile' || obj.linkedExileId !== ref.linkId || obj.token) return [];
        return [{ oid: ref.oid, entry: { controller: obj.owner } }];
      });
      if (toReturn.length === 0) return current;
      return moveObjectsToBattlefieldSimultaneously(current, toReturn);
    }

    case 'voyagerDrakeMultikickerFlying': {
      const oids = targetOidsOf(ctx).filter((oid) => tryObject(current.state, oid)?.zone === 'battlefield');
      if (oids.length === 0) return current;
      const eff: AbilityChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [...oids] }),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: ['flying'],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      return appendContinuous(current, eff);
    }

    case 'marshalsAnthemMultikickerReanimate': {
      for (const oid of targetOidsOf(ctx)) {
        const obj = tryObject(current.state, oid);
        if (
          obj !== undefined &&
          obj.zone === 'graveyard' &&
          printedCardTypes(obj.card).includes('creature')
        ) {
          current = moveObject(current, oid, 'battlefield', { controller });
        }
      }
      return current;
    }

    case 'indomitableCreativityPolymorph': {
      const oids = targetOidsOf(ctx).filter((oid) => {
        const obj = tryObject(current.state, oid);
        return (
          obj?.zone === 'battlefield' &&
          (hasCardType(current.state, oid, 'artifact') || hasCardType(current.state, oid, 'creature'))
        );
      });
      const destroyedByOwner = new Map<0 | 1, number>();
      for (const oid of oids) {
        const ownerController = controllerOf(current.state, oid);
        const beforeInd = hasKeywordAbility(current.state, oid, 'indestructible');
        current = destroyPermanent(current, oid, 'destroyEffect');
        const stillOnBf = tryObject(current.state, oid)?.zone === 'battlefield';
        if (!stillOnBf && !beforeInd) {
          destroyedByOwner.set(ownerController, (destroyedByOwner.get(ownerController) ?? 0) + 1);
        }
      }
      for (const [seat, needed] of destroyedByOwner.entries()) {
        const toPut: ObjectId[] = [];
        for (const libOid of [...playerOf(current.state, seat).library]) {
          if (toPut.length >= needed) break;
          const card = tryObject(current.state, libOid)?.card;
          if (
            card !== undefined &&
            (printedCardTypes(card).includes('artifact') || printedCardTypes(card).includes('creature'))
          ) {
            current = moveObject(current, libOid, 'exile');
            toPut.push(libOid);
          }
        }
        for (const exOid of toPut) {
          current = moveObject(current, exOid, 'battlefield', { controller: seat });
        }
        current = shuffleLibrary(current, seat);
      }
      return current;
    }

    case 'darkIntimationsSpell': {
      const oppPerm = current.state.battlefield.find(
        (oid) =>
          controllerOf(current.state, oid) === opp &&
          (hasCardType(current.state, oid, 'creature') || hasCardType(current.state, oid, 'planeswalker')),
      );
      if (oppPerm !== undefined) {
        current = sacrificePermanent(current, oppPerm, opp);
      }
      const oppDiscard = playerOf(current.state, opp).hand[0];
      if (oppDiscard !== undefined) {
        current = discardFromHand(current, opp, [oppDiscard], null);
      }
      const gyReturn = playerOf(current.state, controller).graveyard.find((oid) => {
        const card = tryObject(current.state, oid)?.card;
        return (
          card !== undefined &&
          (printedCardTypes(card).includes('creature') || printedCardTypes(card).includes('planeswalker'))
        );
      });
      if (gyReturn !== undefined) {
        current = moveObject(current, gyReturn, 'hand');
      }
      return drawCards(current, controller, 1);
    }

    case 'darkIntimationsGyBolasBonus': {
      const obj = tryObject(current.state, sourceOid);
      if (obj?.zone === 'graveyard') {
        current = moveObject(current, sourceOid, 'exile');
      }
      if (
        ctx.triggeringCreature !== undefined &&
        tryObject(current.state, ctx.triggeringCreature)?.zone === 'battlefield'
      ) {
        current = placeCounters(current, ctx.triggeringCreature, 'loyalty', 1, controller);
      }
      return current;
    }
  }
}

export const pareto40cSetClosureExecution = {
  pareto40cStaticAndReplacement: {
    recheck: 'untargeted',
    apply: applyStaticOrReplacement40c,
  } satisfies EffectExecution<'pareto40cStaticAndReplacement'>,
  pareto40cSpellAndTriggerActions: {
    recheck: 'untargeted',
    apply: applySpellOrTrigger40c,
  } satisfies EffectExecution<'pareto40cSpellAndTriggerActions'>,
} as const;
