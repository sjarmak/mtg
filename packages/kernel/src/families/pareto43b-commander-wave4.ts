/**
 * General CR-faithful kernel executions, interactive resolution pauses,
 * and step hooks for Wave 4 Commander Precon mechanics
 * (`draconic-domination` & `dance-of-the-elements`).
 */
import {
  cardManaValue,
  COLORS,
  isPermanentCard,
  type Card,
  type Color,
  type EffectOf,
  type ManaCost,
} from '@mtg/dsl';
import { printedCardSubtypes } from '../characteristics';
import type { ContinuousEffect } from '../continuous';
import { onlyObject } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  abilitiesOf,
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from '../layers';
import { payFromPool } from '../mana-plan';
import { withObjects } from '../object-table';
import type { PendingResolutionChoice } from '../state';
import { emit, playerOf, updatePlayer, withState, type Trace } from '../trace';
import { createCopiedToken, createToken, departTogether, drawCards, moveObject, tryObject } from '../zones';
import { pausePutHandCardOntoBattlefield } from './interactive-choice-pauses';
import type { ResolutionPause } from './pause';
import type { StepEntryHooks } from './step-hooks';
import { pauseWithChoice } from './wave18h-resolution-choices';

const WUBRG_COST: ManaCost = {
  generic: 0,
  W: 1,
  U: 1,
  B: 1,
  R: 1,
  G: 1,
  hasX: false,
};

function cardMatchesChosenSubtype(card: Card, subtype: string): boolean {
  if (card.keywordAbilities?.some((k) => k.kind === 'changeling') === true) return true;
  return printedCardSubtypes(card, true).includes(subtype);
}

function discardOneCard(trace: Trace, player: PlayerId, oid: ObjectId): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj?.zone !== 'hand' || obj.owner !== player) return trace;
  const moved = moveObject(trace, oid, 'graveyard');
  return emit(moved, { type: 'cardsDiscarded', player, oids: [oid] });
}

function addTemporaryPowerMod(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  power: number,
  toughness: number,
): Trace {
  if (power === 0 && toughness === 0) return trace;
  const targetObj = tryObject(trace.state, targetOid);
  if (targetObj?.zone !== 'battlefield') return trace;
  const timestamp = trace.state.nextId;
  const record: ContinuousEffect & { readonly kind: 'ptMod' } = {
    id: continuousEffectId(timestamp),
    timestamp,
    sourceOid,
    duration: 'endOfTurn',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'ptMod',
    layer: '7c',
    power,
    toughness,
  };
  return emit(
    withState(trace, {
      ...trace.state,
      nextId: timestamp + 1,
      continuous: [...trace.state.continuous, record],
    }),
    {
      type: 'continuousEffectAdded',
      id: record.id,
      targetOid,
      power,
      toughness,
      layer: '7c',
    },
  );
}

function addColoredManaBatch(
  trace: Trace,
  player: PlayerId,
  sourceOid: ObjectId,
  perColorAmount: number,
  noGeneric: boolean,
): Trace {
  let current = withState(
    trace,
    updatePlayer(trace.state, player, (seat) => {
      const nextNoGeneric: Partial<Record<Color, number>> = { ...(seat.pool.noGenericMana ?? {}) };
      if (noGeneric) {
        for (const color of COLORS) {
          nextNoGeneric[color] = (nextNoGeneric[color] ?? 0) + perColorAmount;
        }
      }
      return {
        ...seat,
        pool: {
          ...seat.pool,
          W: seat.pool.W + perColorAmount,
          U: seat.pool.U + perColorAmount,
          B: seat.pool.B + perColorAmount,
          R: seat.pool.R + perColorAmount,
          G: seat.pool.G + perColorAmount,
          ...(noGeneric ? { noGenericMana: nextNoGeneric } : {}),
        },
      };
    }),
  );
  for (const color of COLORS) {
    current = emit(current, {
      type: 'manaProduced',
      player,
      sourceOid,
      color,
      amount: perColorAmount,
    });
  }
  return current;
}

function isGreatestPowerCreature(trace: Trace, oid: ObjectId): boolean {
  const obj = tryObject(trace.state, oid);
  if (obj?.zone !== 'battlefield' || !isCreatureObject(trace.state, oid)) return false;
  const myPower = powerOf(trace.state, oid);
  for (const otherOid of trace.state.battlefield) {
    if (otherOid === oid) continue;
    if (!isCreatureObject(trace.state, otherOid)) continue;
    if (powerOf(trace.state, otherOid) >= myPower) return false;
  }
  return true;
}

export const pareto43bCommanderWave4Execution = {
  pareto43bCommanderWave4Action: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'pareto43bCommanderWave4Action'>, ctx) => {
      switch (effect.mode) {
        case 'drawForAttackingBatchThenMayPutPermanentFromHand': {
          const drawCount =
            ctx.triggeringDamageAmount !== undefined && ctx.triggeringDamageAmount > 0
              ? ctx.triggeringDamageAmount
              : ctx.trace.state.combat.attacks.filter(
                  (a) =>
                    controllerOf(ctx.trace.state, a.oid) === ctx.controller &&
                    hasSubtype(ctx.trace.state, a.oid, 'Dragon'),
                ).length;
          return drawCount > 0 ? drawCards(ctx.trace, ctx.controller, drawCount) : ctx.trace;
        }

        case 'addRemovedCountersManaForSubtype': {
          const amount = ctx.removedCounterCount ?? ctx.x ?? 0;
          if (amount <= 0) return ctx.trace;
          return withState(ctx.trace, {
            ...ctx.trace.state,
            pendingManaCombination: {
              player: ctx.controller,
              sourceOid: ctx.sourceOid,
              abilityIndex: 0,
              colors: [...COLORS],
              remaining: amount,
              restrictedSubtype: effect.subtype ?? 'Dragon',
            },
          });
        }

        case 'ifCastFromHandAndOtherCreaturesDestroyAllOtherCreatures': {
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          if (src?.castFromHand !== true) return ctx.trace;
          const others = ctx.trace.state.battlefield.filter(
            (oid) => oid !== ctx.sourceOid && isCreatureObject(ctx.trace.state, oid),
          );
          if (others.length < (effect.count ?? 5)) return ctx.trace;
          return departTogether(ctx.trace, (start) =>
            others.reduce((cur, oid) => destroyPermanent(cur, oid, 'destroyEffect'), start),
          );
        }

        case 'lookTopPutInHandIfChosenTypeCreature': {
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          const chosenType = src?.chosenCreatureType;
          if (chosenType === undefined) return ctx.trace;
          const top = playerOf(ctx.trace.state, ctx.controller).library[0];
          if (top === undefined) return ctx.trace;
          const topObj = tryObject(ctx.trace.state, top);
          if (
            topObj === undefined ||
            topObj.card.kind !== 'creature' ||
            !cardMatchesChosenSubtype(topObj.card, chosenType)
          ) {
            return ctx.trace;
          }
          return moveObject(ctx.trace, top, 'hand');
        }

        case 'selfBecomesCopyOfTargetControlledChosenTypeUntilEotExceptArtifact': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          const targetObj = tryObject(ctx.trace.state, targetOid);
          if (src?.zone !== 'battlefield' || targetObj?.zone !== 'battlefield') return ctx.trace;
          const chosenType = src.chosenCreatureType;
          if (
            chosenType === undefined ||
            controllerOf(ctx.trace.state, targetOid) !== ctx.controller ||
            !hasSubtype(ctx.trace.state, targetOid, chosenType)
          ) {
            return ctx.trace;
          }
          const ts = ctx.trace.state.nextId;
          const copyEffect: ContinuousEffect = {
            id: continuousEffectId(ts),
            timestamp: ts,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.sourceOid),
            enabledWhile: null,
            kind: 'copy',
            layer: '1',
            copyOf: targetOid,
          };
          const artifactEffect: ContinuousEffect = {
            id: continuousEffectId(ts + 1),
            timestamp: ts + 1,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.sourceOid),
            enabledWhile: null,
            kind: 'typeChange',
            layer: '4',
            addTypes: ['artifact'],
            removeTypes: [],
            addSubtypes: [],
            removeAllSubtypes: false,
          };
          return withState(ctx.trace, {
            ...ctx.trace.state,
            nextId: ts + 2,
            continuous: [...ctx.trace.state.continuous, copyEffect, artifactEffect],
          });
        }

        case 'drawAdditionalThenDiscard': {
          const drawn = drawCards(ctx.trace, ctx.controller, 1);
          const first = playerOf(drawn.state, ctx.controller).hand[0];
          return first === undefined ? drawn : discardOneCard(drawn, ctx.controller, first);
        }

        case 'ifRevealedOrControlledSubtypeAsCastDraw': {
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          const sub = effect.subtype ?? 'Dragon';
          if (src?.revealedOrControlledSubtypesAsCast?.includes(sub) !== true) return ctx.trace;
          return drawCards(ctx.trace, ctx.controller, effect.count ?? 1);
        }

        case 'putPlusOneCountersForTriggeringSpellColors': {
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          if (src?.zone !== 'battlefield') return ctx.trace;
          const spellOid = ctx.referentOid ?? ctx.triggeringStackOid;
          if (spellOid === undefined) return ctx.trace;
          const spellObj = tryObject(ctx.trace.state, spellOid);
          if (spellObj === undefined) return ctx.trace;
          const activeCard = spellObj.faceCard ?? spellObj.card;
          const colorCount =
            'devoid' in activeCard && activeCard.devoid === true ? 0 : new Set(activeCard.colors).size;
          if (colorCount <= 0) return ctx.trace;
          return placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', colorCount, ctx.controller);
        }

        case 'addTwoOfEachColor':
          return addColoredManaBatch(ctx.trace, ctx.controller, ctx.sourceOid, 2, false);

        case 'drawDiscardPumpSelfByDiscardedMv': {
          const drawn = drawCards(ctx.trace, ctx.controller, 1);
          const first = playerOf(drawn.state, ctx.controller).hand[0];
          if (first === undefined) return drawn;
          const cardObj = tryObject(drawn.state, first);
          const mv = cardObj === undefined ? 0 : cardManaValue(cardObj.card);
          const discarded = discardOneCard(drawn, ctx.controller, first);
          return addTemporaryPowerMod(discarded, ctx.sourceOid, ctx.sourceOid, mv, 0);
        }

        case 'ifSourceAttackedThisTurnTriggeringSpellGainsRebound': {
          const attacked = (ctx.trace.state.turn.attackedThisTurn ?? []).some(
            (entry) => entry.oid === ctx.sourceOid,
          );
          if (!attacked) return ctx.trace;
          const spellOid = ctx.referentOid ?? ctx.triggeringStackOid;
          if (spellOid === undefined) return ctx.trace;
          const spellObj = tryObject(ctx.trace.state, spellOid);
          if (spellObj?.zone !== 'stack') return ctx.trace;
          return withState(ctx.trace, {
            ...ctx.trace.state,
            objects: withObjects(ctx.trace.state.objects, {
              [spellOid]: { ...spellObj, reboundGranted: true as const },
            }),
          });
        }

        case 'createTokenCopyOfSacrificedWithHasteSacrificeAtEndStepUnlessWubrg': {
          const sacOid = ctx.referentOid;
          if (sacOid === undefined) return ctx.trace;
          const sacObj = tryObject(ctx.trace.state, sacOid);
          if (sacObj === undefined) return ctx.trace;
          const beforeIds = new Set(ctx.trace.state.battlefield);
          let current = createCopiedToken(ctx.trace, ctx.controller, sacObj.card);
          const newTokenOid = current.state.battlefield.find((oid) => !beforeIds.has(oid));
          if (newTokenOid === undefined) return current;
          const tokenObj = tryObject(current.state, newTokenOid);
          const ts = current.state.nextId;
          const hasteEffect: ContinuousEffect = {
            id: continuousEffectId(ts),
            timestamp: ts,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(newTokenOid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: ['haste'],
            addKeywordAbilities: [],
            removeKeywords: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          };
          const existing = current.state.delayedSacrificeUnlessWubrgAtEndStep ?? [];
          current = withState(current, {
            ...current.state,
            nextId: ts + 1,
            continuous: [...current.state.continuous, hasteEffect],
            delayedSacrificeUnlessWubrgAtEndStep: [
              ...existing,
              {
                oid: newTokenOid,
                incarnation: tokenObj?.incarnation ?? 0,
                controller: ctx.controller,
              },
            ],
          });
          return current;
        }

        case 'destroyAllArtifactsAndEnchantmentsPutCountersOnSelf': {
          const targets = ctx.trace.state.battlefield.filter(
            (oid) =>
              hasCardType(ctx.trace.state, oid, 'artifact') ||
              hasCardType(ctx.trace.state, oid, 'enchantment'),
          );
          if (targets.length === 0) return ctx.trace;
          const afterDestroy = departTogether(ctx.trace, (start) =>
            targets.reduce((cur, oid) => destroyPermanent(cur, oid, 'destroyEffect'), start),
          );
          const destroyedCount = targets.filter(
            (oid) => tryObject(afterDestroy.state, oid)?.zone !== 'battlefield',
          ).length;
          if (destroyedCount <= 0 || tryObject(afterDestroy.state, ctx.sourceOid)?.zone !== 'battlefield') {
            return afterDestroy;
          }
          return placeCounters(afterDestroy, ctx.sourceOid, 'plusOnePlusOne', destroyedCount, ctx.controller);
        }

        case 'vividCreateTokensThenGainLifePerCreature': {
          const distinctColors = new Set<Color>();
          for (const oid of ctx.trace.state.battlefield) {
            if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
            for (const color of characteristicsOf(ctx.trace.state, oid).colors) {
              distinctColors.add(color);
            }
          }
          let current = ctx.trace;
          const tokenCount = distinctColors.size;
          const power = effect.tokenPower ?? 5;
          const toughness = effect.tokenToughness ?? 5;
          const colors = effect.tokenColors ?? ['R', 'G'];
          const subtypes = effect.tokenSubtypes ?? ['Elemental'];
          for (let i = 0; i < tokenCount; i += 1) {
            current = createToken(current, ctx.controller, {
              name: subtypes[0] ?? 'Elemental',
              power,
              toughness,
              colors: [...colors],
              subtypes: [...subtypes],
              keywords: [],
            });
          }
          const creatureCount = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
          ).length;
          return creatureCount > 0 ? gainLife(current, ctx.controller, creatureCount, false) : current;
        }

        case 'dealDividedDamageAmongCreaturesAndPlaneswalkers': {
          const total = effect.count ?? 4;
          const members =
            ctx.multiTarget !== undefined ? ctx.multiTarget : ctx.target !== null ? [ctx.target] : [];
          if (members.length === 0) return ctx.trace;
          const allocations =
            ctx.damageAllocation !== undefined && ctx.damageAllocation.length === members.length
              ? ctx.damageAllocation
              : members.map((_, idx) => {
                  const base = Math.floor(total / members.length);
                  const rem = total - base * members.length;
                  return base + (idx < rem ? 1 : 0);
                });
          const events = members.flatMap((member, idx) => {
            const amount = allocations[idx] ?? 0;
            if (amount <= 0 || member.kind !== 'permanent') return [];
            const obj = tryObject(ctx.trace.state, member.oid);
            if (obj?.zone !== 'battlefield') return [];
            if (
              !isCreatureObject(ctx.trace.state, member.oid) &&
              !hasCardType(ctx.trace.state, member.oid, 'planeswalker')
            ) {
              return [];
            }
            return [
              {
                sourceOid: ctx.sourceOid,
                controller: ctx.controller,
                recipient: { kind: 'permanent' as const, oid: member.oid },
                amount,
                deathtouch: false,
                lifelink: false,
                combat: false,
                preventable: true,
              },
            ];
          });
          return events.length > 0 ? applyDamage(ctx.trace, events) : ctx.trace;
        }

        case 'addWubrgNoGeneric':
          return addColoredManaBatch(ctx.trace, ctx.controller, ctx.sourceOid, 1, true);

        case 'drawIfControlAtLeastLands': {
          const landCount = ctx.trace.state.battlefield.filter(
            (oid) =>
              controllerOf(ctx.trace.state, oid) === ctx.controller &&
              hasCardType(ctx.trace.state, oid, 'land'),
          ).length;
          return landCount >= (effect.count ?? 8) ? drawCards(ctx.trace, ctx.controller, 1) : ctx.trace;
        }

        case 'exileTargetCreatureItsControllerManifestsTop': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          const targetObj = tryObject(ctx.trace.state, targetOid);
          if (targetObj?.zone !== 'battlefield') return ctx.trace;
          const targetController = controllerOf(ctx.trace.state, targetOid);
          const afterExile = moveObject(ctx.trace, targetOid, 'exile');
          const top = playerOf(afterExile.state, targetController).library[0];
          if (top === undefined) return afterExile;
          return moveObject(afterExile, top, 'battlefield', {
            controller: targetController,
            faceDown: true,
          });
        }

        case 'enteringCreatureControllerMayDrawIfGreatestPower': {
          const enteringOid = ctx.referentOid;
          if (enteringOid === undefined || !isGreatestPowerCreature(ctx.trace, enteringOid)) {
            return ctx.trace;
          }
          const enteringController = controllerOf(ctx.trace.state, enteringOid);
          return drawCards(ctx.trace, enteringController, 1);
        }

        case 'addManaEqualGreatestControlledPower': {
          let maxPower = 0;
          for (const oid of ctx.trace.state.battlefield) {
            if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
            if (!isCreatureObject(ctx.trace.state, oid)) continue;
            maxPower = Math.max(maxPower, powerOf(ctx.trace.state, oid));
          }
          if (maxPower <= 0) return ctx.trace;
          return withState(ctx.trace, {
            ...ctx.trace.state,
            pendingManaCombination: {
              player: ctx.controller,
              sourceOid: ctx.sourceOid,
              abilityIndex: 0,
              colors: [...COLORS],
              remaining: maxPower,
            },
          });
        }

        case 'grantFlyingAndCombatDamageDrawThatManyUntilEot': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          if (tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') return ctx.trace;
          const ts = ctx.trace.state.nextId;
          const grant: ContinuousEffect = {
            id: continuousEffectId(ts),
            timestamp: ts,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(targetOid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: ['flying'],
            addKeywordAbilities: [],
            removeKeywords: [],
            removeKeywordAbilities: [],
            addAbilities: [
              {
                kind: 'triggered',
                condition: 'selfDealsCombatDamageToPlayer',
                effects: [
                  {
                    kind: 'drawCards',
                    count: { kind: 'triggeringDamageAmount' },
                    target: { kind: 'noTarget' },
                  },
                ],
              },
            ],
            prohibitActivation: false,
            removeAll: false,
          };
          return withState(ctx.trace, {
            ...ctx.trace.state,
            nextId: ts + 1,
            continuous: [...ctx.trace.state.continuous, grant],
          });
        }
      }
    },
  } satisfies EffectExecution<'pareto43bCommanderWave4Action'>,
} as const;

export const pareto43bCommanderWave4Pause = {
  pareto43bCommanderWave4Action: (ctx) => {
    const effect = ctx.step.effect;
    if (effect.kind !== 'pareto43bCommanderWave4Action') return 'continue';

    if (effect.mode === 'drawForAttackingBatchThenMayPutPermanentFromHand') {
      const drawCount =
        ctx.step.triggeringDamageAmount !== undefined && ctx.step.triggeringDamageAmount > 0
          ? ctx.step.triggeringDamageAmount
          : ctx.current.state.combat.attacks.filter(
              (a) =>
                controllerOf(ctx.current.state, a.oid) === ctx.controller &&
                hasSubtype(ctx.current.state, a.oid, 'Dragon'),
            ).length;
      const afterDraw = drawCount > 0 ? drawCards(ctx.current, ctx.controller, drawCount) : ctx.current;
      const permCards = playerOf(afterDraw.state, ctx.controller).hand.filter((oid) => {
        const obj = tryObject(afterDraw.state, oid);
        return obj !== undefined && isPermanentCard(obj.card);
      });
      if (permCards.length === 0) return afterDraw;
      return pausePutHandCardOntoBattlefield({ ...ctx, current: afterDraw }, permCards, {
        optional: true,
        prompt: 'You may put a permanent card from your hand onto the battlefield.',
      });
    }

    if (effect.mode === 'lookTopPutInHandIfChosenTypeCreature') {
      const src = tryObject(ctx.current.state, ctx.sourceOid);
      const chosenType = src?.chosenCreatureType;
      if (chosenType === undefined) return 'continue';
      const top = playerOf(ctx.current.state, ctx.controller).library[0];
      if (top === undefined) return 'continue';
      const topObj = tryObject(ctx.current.state, top);
      if (
        topObj === undefined ||
        topObj.card.kind !== 'creature' ||
        !cardMatchesChosenSubtype(topObj.card, chosenType)
      ) {
        return 'continue';
      }
      return pauseWithChoice(
        ctx,
        ctx.controller,
        `Reveal ${topObj.card.name} and put it into your hand?`,
        ['putInHand', 'leaveOnTop'],
        { kind: 'wave4Choice', subkind: 'heraldsHornReveal', cardOid: top },
      );
    }

    if (effect.mode === 'drawAdditionalThenDiscard') {
      const afterDraw = drawCards(ctx.current, ctx.controller, 1);
      const hand = playerOf(afterDraw.state, ctx.controller).hand;
      if (hand.length === 0) return afterDraw;
      if (hand.length === 1) return discardOneCard(afterDraw, ctx.controller, hand[0]!);
      return pauseWithChoice(
        { ...ctx, current: afterDraw },
        ctx.controller,
        'Choose a card to discard.',
        hand.map((oid) => `discard:${oid}`),
        { kind: 'wave4Choice', subkind: 'discard' },
      );
    }

    if (effect.mode === 'drawDiscardPumpSelfByDiscardedMv') {
      const afterDraw = drawCards(ctx.current, ctx.controller, 1);
      const hand = playerOf(afterDraw.state, ctx.controller).hand;
      if (hand.length === 0) return afterDraw;
      if (hand.length === 1) {
        const oid = hand[0]!;
        const cardObj = tryObject(afterDraw.state, oid);
        const mv = cardObj === undefined ? 0 : cardManaValue(cardObj.card);
        const discarded = discardOneCard(afterDraw, ctx.controller, oid);
        return addTemporaryPowerMod(discarded, ctx.sourceOid, ctx.sourceOid, mv, 0);
      }
      return pauseWithChoice(
        { ...ctx, current: afterDraw },
        ctx.controller,
        'Choose a card to discard for Spellbound Dragon.',
        hand.map((oid) => `discard:${oid}`),
        { kind: 'wave4Choice', subkind: 'spellboundDiscard', sourceOid: ctx.sourceOid },
      );
    }

    if (effect.mode === 'enteringCreatureControllerMayDrawIfGreatestPower') {
      const enteringOid = ctx.step.referentOid;
      if (enteringOid === undefined || !isGreatestPowerCreature(ctx.current, enteringOid)) {
        return 'continue';
      }
      const enteringController = controllerOf(ctx.current.state, enteringOid);
      return pauseWithChoice(
        ctx,
        enteringController,
        'Draw a card for Selvala, Heart of the Wilds?',
        ['draw', 'decline'],
        { kind: 'wave4Choice', subkind: 'mayDraw', player: enteringController },
      );
    }

    return 'apply';
  },
} satisfies { readonly pareto43bCommanderWave4Action: ResolutionPause };

export type Wave4ChoicePayload = Extract<
  PendingResolutionChoice['payload'],
  { readonly kind: 'wave4Choice' }
>;

export function handleWave4Choice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: Wave4ChoicePayload,
  option: string,
  resume: (trace: Trace, pending: PendingResolutionChoice) => Trace,
): Trace {
  switch (payload.subkind) {
    case 'heraldsHornReveal': {
      const next =
        option === 'putInHand' && tryObject(base.state, payload.cardOid)?.zone === 'library'
          ? moveObject(base, payload.cardOid, 'hand')
          : base;
      return resume(next, pending);
    }

    case 'discard': {
      const oid = option.replace(/^discard:/u, '') as ObjectId;
      return resume(discardOneCard(base, pending.player, oid), pending);
    }

    case 'spellboundDiscard': {
      const oid = option.replace(/^discard:/u, '') as ObjectId;
      const obj = tryObject(base.state, oid);
      const mv = obj === undefined ? 0 : cardManaValue(obj.card);
      const discarded = discardOneCard(base, pending.player, oid);
      const pumped = addTemporaryPowerMod(discarded, payload.sourceOid, payload.sourceOid, mv, 0);
      return resume(pumped, pending);
    }

    case 'mayDraw': {
      const next = option === 'draw' ? drawCards(base, payload.player, 1) : base;
      return resume(next, pending);
    }
  }
}

export const pareto43bCommanderWave4StepHooks: StepEntryHooks = {
  end: [
    (trace: Trace): Trace => {
      const entries = trace.state.delayedSacrificeUnlessWubrgAtEndStep ?? [];
      if (entries.length === 0) return trace;
      const active = trace.state.turn.active;
      const due = entries.filter((entry) => entry.controller === active);
      if (due.length === 0) return trace;
      const remaining = entries.filter((entry) => entry.controller !== active);
      let current = withState(trace, {
        ...trace.state,
        delayedSacrificeUnlessWubrgAtEndStep: remaining,
      });
      for (const entry of due) {
        const obj = tryObject(current.state, entry.oid);
        if (obj === undefined || obj.zone !== 'battlefield' || (obj.incarnation ?? 0) !== entry.incarnation) {
          continue;
        }
        const paidPool = payFromPool(playerOf(current.state, entry.controller).pool, WUBRG_COST);
        if (paidPool !== null) {
          current = withState(
            current,
            updatePlayer(current.state, entry.controller, (seat) => ({
              ...seat,
              pool: paidPool,
            })),
          );
        } else {
          current = sacrificePermanent(current, entry.oid, entry.controller);
        }
      }
      return current;
    },
  ],
};

/** Helper used by `cost.ts` for The Ur-Dragon's Eminence (command zone or battlefield) and Herald's Horn. */
export function wave4SpellCostReduction(
  state: Trace['state'],
  player: PlayerId,
  card: Card,
  castingOid?: ObjectId,
): number {
  let reduction = 0;
  const subtypes = printedCardSubtypes(card, true);
  const isDragon =
    subtypes.includes('Dragon') || card.keywordAbilities?.some((k) => k.kind === 'changeling') === true;

  if (isDragon) {
    // Check battlefield copies of The Ur-Dragon (excluding casting self, though already on battlefield)
    for (const oid of state.battlefield) {
      if (oid === castingOid) continue;
      if (controllerOf(state, oid) !== player) continue;
      if (
        abilitiesOf(state, oid).some(
          (ab) => ab.kind === 'staticPlayerRule' && ab.rule === 'eminenceOtherDragonSpellsCostOneLess',
        )
      ) {
        reduction += 1;
      }
    }
    // Check command zone copy of The Ur-Dragon (CR 113.6m — Eminence)
    const cmdOid = state.commander?.cards[player];
    if (cmdOid !== undefined && cmdOid !== castingOid) {
      const cmdObj = tryObject(state, cmdOid);
      if (
        cmdObj?.zone === 'command' &&
        cmdObj.card.abilities.some(
          (ab) => ab.kind === 'staticPlayerRule' && ab.rule === 'eminenceOtherDragonSpellsCostOneLess',
        ) === true
      ) {
        reduction += 1;
      }
    }
  }

  // Herald's Horn: Creature spells you cast of the chosen type cost {1} less to cast.
  if (card.kind === 'creature') {
    for (const oid of state.battlefield) {
      if (controllerOf(state, oid) !== player) continue;
      const obj = tryObject(state, oid);
      const chosenType = obj?.chosenCreatureType;
      if (
        chosenType !== undefined &&
        abilitiesOf(state, oid).some(
          (ab) => ab.kind === 'staticPlayerRule' && ab.rule === 'chosenTypeCreatureSpellsCostOneLess',
        ) &&
        cardMatchesChosenSubtype(card, chosenType)
      ) {
        reduction += 1;
      }
    }
  }

  return reduction;
}

/** Helper used by `legal.ts` and `cost.ts` for Ashling, the Limitless's granted Evoke {4}. */
export function hasGrantedElementalEvokeFour(
  state: Trace['state'],
  player: PlayerId,
  oid: ObjectId,
  card: Card,
): boolean {
  if (!isPermanentCard(card)) return false;
  const obj = tryObject(state, oid);
  if (obj?.zone !== 'hand' || obj.owner !== player) return false;
  if (!cardMatchesChosenSubtype(card, 'Elemental')) return false;
  return state.battlefield.some((bfOid) => {
    if (controllerOf(state, bfOid) !== player) return false;
    return abilitiesOf(state, bfOid).some(
      (ab) => ab.kind === 'staticPlayerRule' && ab.rule === 'elementalPermanentSpellsFromHandGainEvokeFour',
    );
  });
}
