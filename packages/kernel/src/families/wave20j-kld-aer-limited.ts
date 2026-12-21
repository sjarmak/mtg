import {
  cardManaValue,
  isCastable,
  isGrantableKeywordAbilityKind,
  isPermanentCard,
  mana,
  printedCardTypes,
  type Card,
  type CounterKind,
  type GrantableKeyword,
  type Keyword,
} from '@mtg/dsl';
import { attachEquipmentByEffect } from '../attach';
import { counterStackEntry } from '../counter';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, preventionEffectId } from '../ids';
import type { ObjectId, PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasSubtype,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { counterCount, onlyObject } from '../continuous';
import { givePlayerCounters } from '../player-counters';
import { nextBelow, shuffle } from '../rng';
import { isAttacking, isBlocking } from '../target-filter';
import { scheduleTokenDeparture } from '../token-departure';
import type { PendingOriginalFreeCast } from '../state';
import { emit, playerOf, putObject, updatePlayer, withState } from '../trace';
import { withTurn } from '../turn';
import {
  createCopiedToken,
  createToken,
  creaturesControlledBy,
  drawCards,
  millCards,
  moveObject,
  putOnLibrary,
  revealTopCards,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';
import type { ResolutionPause } from './pause';
import { pausePutHandCardOntoBattlefield, uninterruptibleResolutionError } from './interactive-choice-pauses';

function permanentTargetOid(target: unknown): ObjectId | null {
  return typeof target === 'object' &&
    target !== null &&
    'kind' in target &&
    target.kind === 'permanent' &&
    'oid' in target &&
    typeof target.oid === 'string'
    ? target.oid
    : null;
}

function playerTargetId(target: unknown): PlayerId | null {
  return typeof target === 'object' &&
    target !== null &&
    'kind' in target &&
    target.kind === 'player' &&
    'player' in target &&
    (target.player === 0 || target.player === 1)
    ? target.player
    : null;
}

function cardTargetOid(target: unknown): ObjectId | null {
  return typeof target === 'object' &&
    target !== null &&
    'kind' in target &&
    target.kind === 'card' &&
    'oid' in target &&
    typeof target.oid === 'string'
    ? target.oid
    : null;
}

function makeAbilityGrant(
  id: string,
  timestamp: number,
  sourceOid: ObjectId,
  duration: 'endOfTurn' | 'permanent',
  targetOid: ObjectId,
  keyword: GrantableKeyword,
) {
  const isAbility = isGrantableKeywordAbilityKind(keyword);
  return {
    id,
    timestamp,
    sourceOid,
    duration,
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'abilityChange' as const,
    layer: '6' as const,
    addKeywords: isAbility ? ([] as const) : ([keyword as Keyword] as const),
    removeKeywords: [] as const,
    addKeywordAbilities: isAbility ? ([{ kind: keyword }] as const) : ([] as const),
    removeKeywordAbilities: [] as const,
    addAbilities: [] as const,
    prohibitActivation: false,
    removeAll: false,
  };
}

function makeDamageInstance(
  ctx: { readonly sourceOid: ObjectId; readonly sourceCard?: Card; readonly controller: PlayerId },
  recipient:
    | { readonly kind: 'player'; readonly player: PlayerId }
    | { readonly kind: 'permanent'; readonly oid: ObjectId },
  amount: number,
) {
  return {
    sourceOid: ctx.sourceOid,
    ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
    controller: ctx.controller,
    recipient,
    amount,
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
  };
}

/**
 * Resolution pauses for Wave 20J KLD/AER Limited effects that interrupt resolution
 * to ask a player for a free-cast choice.
 */
export const wave20jKldAerLimitedPause = {
  mayCastFromHandWithoutPayingManaCost: ({
    current,
    step,
    sourceOid,
    controller,
    sourceCard,
    remaining,
    x,
    objectToGraveyard,
    tally,
    bankedTriggers,
  }) => {
    const effect = step.effect;
    if (effect.kind !== 'mayCastFromHandWithoutPayingManaCost') return 'continue';
    const candidates: PendingOriginalFreeCast[] = [];
    for (const oid of playerOf(current.state, controller).hand) {
      const obj = tryObject(current.state, oid);
      if (obj === undefined || !isCastable(obj.card)) continue;
      if (cardManaValue(obj.card) > effect.maxManaValue) continue;
      candidates.push({ oid, incarnation: obj.incarnation ?? 0, card: obj.card });
    }
    if (candidates.length === 0) return 'continue';
    return withState(current, {
      ...withTurn(current.state, {
        priority: null,
        awaiting: 'freeCast',
        awaitingPlayer: controller,
      }),
      pendingFreeCast: {
        player: controller,
        oid: candidates[0]!.oid,
        from: 'hand',
        originalCandidates: candidates,
        castAtMostOne: true,
        optional: true,
        sourceOid,
        ...(sourceCard === undefined ? {} : { sourceCard }),
        controller,
        remaining,
        x,
        objectToGraveyard,
        tally: tally(),
        deferredTriggers: bankedTriggers(),
      },
    });
  },
  lookTopCastFreeRestBottom: ({
    current,
    step,
    sourceOid,
    controller,
    sourceCard,
    remaining,
    x,
    objectToGraveyard,
    tally,
    bankedTriggers,
  }) => {
    const effect = step.effect;
    if (effect.kind !== 'lookTopCastFreeRestBottom') return 'continue';
    const top = playerOf(current.state, controller).library.slice(0, effect.count);
    if (top.length === 0) return 'continue';
    const candidates: PendingOriginalFreeCast[] = [];
    for (const oid of top) {
      const obj = tryObject(current.state, oid);
      if (obj === undefined || !isCastable(obj.card)) continue;
      candidates.push({ oid, incarnation: obj.incarnation ?? 0, card: obj.card });
    }
    if (candidates.length === 0) {
      const rest = playerOf(current.state, controller).library.slice(top.length);
      const [ordered, rng] = shuffle(top, current.state.rng);
      return withState(current, {
        ...updatePlayer(current.state, controller, (seat) => ({
          ...seat,
          library: [...rest, ...ordered],
        })),
        rng,
      });
    }
    return withState(current, {
      ...withTurn(current.state, {
        priority: null,
        awaiting: 'freeCast',
        awaitingPlayer: controller,
      }),
      pendingFreeCast: {
        player: controller,
        oid: candidates[0]!.oid,
        from: 'library',
        originalCandidates: candidates,
        castAtMostOne: true,
        bottomRemainingLibrary: top,
        optional: true,
        sourceOid,
        ...(sourceCard === undefined ? {} : { sourceCard }),
        controller,
        remaining,
        x,
        objectToGraveyard,
        tally: tally(),
        deferredTriggers: bankedTriggers(),
      },
    });
  },
  revealUntilNonlandCastFreeRestBottom: ({
    current,
    step,
    sourceOid,
    controller,
    sourceCard,
    remaining,
    x,
    objectToGraveyard,
    tally,
    bankedTriggers,
  }) => {
    const effect = step.effect;
    if (effect.kind !== 'revealUntilNonlandCastFreeRestBottom') return 'continue';
    const lib = playerOf(current.state, controller).library;
    if (lib.length === 0) return 'continue';
    const revealed: ObjectId[] = [];
    let hit: ObjectId | undefined;
    for (const oid of lib) {
      revealed.push(oid);
      const obj = tryObject(current.state, oid);
      if (
        obj !== undefined &&
        !printedCardTypes(obj.card).includes('land') &&
        cardManaValue(obj.card) <= effect.maxManaValue
      ) {
        hit = oid;
        break;
      }
    }
    const revealedTrace = revealTopCards(current, controller, revealed.length);
    const hitObj = hit === undefined ? undefined : tryObject(revealedTrace.state, hit);
    if (hit === undefined || hitObj === undefined || !isCastable(hitObj.card)) {
      const [ordered, rng] = shuffle(revealed, revealedTrace.state.rng);
      const rest = playerOf(revealedTrace.state, controller).library.slice(revealed.length);
      return withState(revealedTrace, {
        ...updatePlayer(revealedTrace.state, controller, (seat) => ({
          ...seat,
          library: [...rest, ...ordered],
        })),
        rng,
      });
    }
    return withState(revealedTrace, {
      ...withTurn(revealedTrace.state, {
        priority: null,
        awaiting: 'freeCast',
        awaitingPlayer: controller,
      }),
      pendingFreeCast: {
        player: controller,
        oid: hit,
        from: 'library',
        card: hitObj.card,
        castAtMostOne: true,
        bottomRemainingLibrary: revealed,
        optional: true,
        sourceOid,
        ...(sourceCard === undefined ? {} : { sourceCard }),
        controller,
        remaining,
        x,
        objectToGraveyard,
        tally: tally(),
        deferredTriggers: bankedTriggers(),
      },
    });
  },
  castTargetInstantFromGraveyardFreeExile: ({
    current,
    step,
    sourceOid,
    controller,
    sourceCard,
    remaining,
    x,
    objectToGraveyard,
    tally,
    bankedTriggers,
  }) => {
    const effect = step.effect;
    if (effect.kind !== 'castTargetInstantFromGraveyardFreeExile') return 'continue';
    const targetOid = cardTargetOid(step.target);
    if (targetOid === null) return 'continue';
    const obj = tryObject(current.state, targetOid);
    if (obj === undefined || obj.zone !== 'graveyard' || obj.card.kind !== 'instant') return 'continue';
    return withState(current, {
      ...withTurn(current.state, {
        priority: null,
        awaiting: 'freeCast',
        awaitingPlayer: controller,
      }),
      pendingFreeCast: {
        player: controller,
        oid: targetOid,
        from: 'graveyard',
        card: obj.card,
        optional: true,
        sourceOid,
        ...(sourceCard === undefined ? {} : { sourceCard }),
        controller,
        remaining,
        x,
        objectToGraveyard,
        tally: tally(),
        deferredTriggers: bankedTriggers(),
      },
    });
  },
  putCreatureFromHandMatchingChargeCounters: ({
    current,
    sourceOid,
    controller,
    step,
    remaining,
    x,
    objectToGraveyard,
    tally,
    bankedTriggers,
    sourceCard,
  }) => {
    if (step.effect.kind !== 'putCreatureFromHandMatchingChargeCounters') return 'continue';
    const selfObj = tryObject(current.state, sourceOid);
    if (selfObj === undefined) return 'continue';
    const charge = counterCount(selfObj.counters, 'charge');
    const hand = playerOf(current.state, controller).hand;
    const candidates = hand.filter((oid) => {
      const obj = tryObject(current.state, oid);
      return obj !== undefined && obj.card.kind === 'creature' && cardManaValue(obj.card) === charge;
    });
    return pausePutHandCardOntoBattlefield(
      {
        current,
        sourceOid,
        controller,
        step,
        remaining,
        x,
        objectToGraveyard,
        tally,
        bankedTriggers,
        sourceCard,
      },
      candidates,
      {
        optional: true,
        prompt: `You may put a creature card with mana value ${charge} from your hand onto the battlefield`,
      },
    );
  },
} satisfies {
  readonly mayCastFromHandWithoutPayingManaCost: ResolutionPause;
  readonly lookTopCastFreeRestBottom: ResolutionPause;
  readonly revealUntilNonlandCastFreeRestBottom: ResolutionPause;
  readonly castTargetInstantFromGraveyardFreeExile: ResolutionPause;
  readonly putCreatureFromHandMatchingChargeCounters: ResolutionPause;
};

/**
 * Kernel execution rows for the general Wave 20J KLD/AER Limited effect family.
 */
export const wave20jKldAerLimitedExecution = {
  mayCastFromHandWithoutPayingManaCost: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'mayCastFromHandWithoutPayingManaCost must be applied through the interruptible resolution runner',
      );
    },
  } satisfies EffectExecution<'mayCastFromHandWithoutPayingManaCost'>,
  lookTopCastFreeRestBottom: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'lookTopCastFreeRestBottom must be applied through the interruptible resolution runner',
      );
    },
  } satisfies EffectExecution<'lookTopCastFreeRestBottom'>,
  revealUntilNonlandCastFreeRestBottom: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'revealUntilNonlandCastFreeRestBottom must be applied through the interruptible resolution runner',
      );
    },
  } satisfies EffectExecution<'revealUntilNonlandCastFreeRestBottom'>,
  castTargetInstantFromGraveyardFreeExile: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error(
        'castTargetInstantFromGraveyardFreeExile must be applied through the interruptible resolution runner',
      );
    },
  } satisfies EffectExecution<'castTargetInstantFromGraveyardFreeExile'>,
  revealUntilCardTypeToBattlefieldDamageSelf: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      if (lib.length === 0) return ctx.trace;
      const revealed: ObjectId[] = [];
      let hit: ObjectId | undefined;
      for (const oid of lib) {
        revealed.push(oid);
        const obj = tryObject(ctx.trace.state, oid);
        if (obj !== undefined && printedCardTypes(obj.card).includes(effect.cardType)) {
          hit = oid;
          break;
        }
      }
      let current = revealTopCards(ctx.trace, ctx.controller, revealed.length);
      if (hit !== undefined) {
        current = moveObject(current, hit, 'battlefield');
      }
      const restRevealed = revealed.filter((id) => id !== hit);
      if (restRevealed.length > 0) {
        const curLib = playerOf(current.state, ctx.controller).library;
        const remaining = curLib.filter((id) => !restRevealed.includes(id));
        const [ordered, rng] = shuffle(restRevealed, current.state.rng);
        current = withState(current, {
          ...updatePlayer(current.state, ctx.controller, (seat) => ({
            ...seat,
            library: [...remaining, ...ordered],
          })),
          rng,
        });
      }
      if (revealed.length > 0) {
        current = applyDamage(current, [
          {
            sourceOid: ctx.sourceOid,
            ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
            controller: ctx.controller,
            recipient: { kind: 'player', player: ctx.controller },
            amount: revealed.length,
            deathtouch: false,
            lifelink: false,
            combat: false,
            preventable: true,
          },
        ]);
      }
      return current;
    },
  } satisfies EffectExecution<'revealUntilCardTypeToBattlefieldDamageSelf'>,
  revealTopPutMatchingToHandRestBottom: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const top = lib.slice(0, effect.count);
      if (top.length === 0) return ctx.trace;
      let current = revealTopCards(ctx.trace, ctx.controller, top.length);
      const toBottom: ObjectId[] = [];
      for (const oid of top) {
        const obj = tryObject(current.state, oid);
        if (obj !== undefined && isPermanentCard(obj.card) && !printedCardTypes(obj.card).includes('land')) {
          current = moveObject(current, oid, 'hand');
        } else {
          toBottom.push(oid);
        }
      }
      for (const oid of toBottom) {
        if (playerOf(current.state, ctx.controller).library.includes(oid)) {
          current = putOnLibrary(current, oid, 'bottom');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'revealTopPutMatchingToHandRestBottom'>,
  putCardFromGraveyardOnTopOfLibrary: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const gy = playerOf(ctx.trace.state, ctx.controller).graveyard;
      const candidate = [...gy].reverse().find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return (
          obj !== undefined &&
          effect.cardTypes.some((cardType) => printedCardTypes(obj.card).includes(cardType))
        );
      });
      if (candidate === undefined) return ctx.trace;
      return putOnLibrary(ctx.trace, candidate, 'top');
    },
  } satisfies EffectExecution<'putCardFromGraveyardOnTopOfLibrary'>,
  exchangeControlOfTargets: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const first = permanentTargetOid(ctx.target);
      const second = permanentTargetOid(ctx.multiTarget?.[0] ?? ctx.multiTarget?.[1]);
      if (first === null || second === null || first === second) return ctx.trace;
      const objA = tryObject(ctx.trace.state, first);
      const objB = tryObject(ctx.trace.state, second);
      if (objA?.zone !== 'battlefield' || objB?.zone !== 'battlefield') return ctx.trace;
      const ctrlA = controllerOf(ctx.trace.state, first);
      const ctrlB = controllerOf(ctx.trace.state, second);
      if (ctrlA === ctrlB) return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const effA = {
        id: continuousEffectId(nextId),
        timestamp: nextId++,
        sourceOid: ctx.sourceOid,
        duration: 'permanent' as const,
        affects: onlyObject(first),
        enabledWhile: null,
        kind: 'control' as const,
        layer: '2' as const,
        controller: ctrlB,
      };
      const effB = {
        id: continuousEffectId(nextId),
        timestamp: nextId++,
        sourceOid: ctx.sourceOid,
        duration: 'permanent' as const,
        affects: onlyObject(second),
        enabledWhile: null,
        kind: 'control' as const,
        layer: '2' as const,
        controller: ctrlA,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, effA, effB],
      });
    },
  } satisfies EffectExecution<'exchangeControlOfTargets'>,
  animateArtifactIfNotCreature: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target) ?? ctx.referentOid ?? null;
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const chars = characteristicsOf(ctx.trace.state, oid);
      if (chars.cardTypes.includes('creature')) return ctx.trace;
      if (effect.excludeVehicles === true && chars.subtypes.includes('Vehicle')) return ctx.trace;
      const nextId = ctx.trace.state.nextId;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: nextId + 2,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id: continuousEffectId(nextId),
            timestamp: nextId,
            sourceOid: ctx.sourceOid,
            duration: 'permanent',
            affects: onlyObject(oid),
            enabledWhile: null,
            kind: 'typeChange',
            layer: '4',
            addTypes: ['artifact', 'creature'],
            removeTypes: [],
            addSubtypes: [effect.subtype],
            removeAllSubtypes: false,
          },
          {
            id: continuousEffectId(nextId + 1),
            timestamp: nextId + 1,
            sourceOid: ctx.sourceOid,
            duration: 'permanent',
            affects: onlyObject(oid),
            enabledWhile: null,
            kind: 'ptSet',
            layer: '7b',
            power: effect.power,
            toughness: effect.toughness,
          },
        ],
      });
    },
  } satisfies EffectExecution<'animateArtifactIfNotCreature'>,
  giveAnotherCounterOfEachKind: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const playerTarget = playerTargetId(ctx.target);
      if (playerTarget !== null) {
        let current = ctx.trace;
        const seat = playerOf(current.state, playerTarget);
        let didOne = false;
        if ((seat.energy ?? 0) > 0) {
          current = givePlayerCounters(current, playerTarget, 'energy', 1, ctx.sourceOid);
          didOne = true;
        }
        if ((seat.poison ?? 0) > 0 && !(effect.chooseOne === true && didOne)) {
          current = givePlayerCounters(current, playerTarget, 'poison', 1, ctx.sourceOid);
        }
        return current;
      }
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield' || obj.counters === undefined) return ctx.trace;
      const kinds = (Object.entries(obj.counters) as [CounterKind, number][])
        .filter(([, count]) => count > 0)
        .map(([kind]) => kind);
      const selected = effect.chooseOne === true ? kinds.slice(0, 1) : kinds;
      return selected.reduce(
        (current, counter) => placeCounters(current, oid, counter, 1, ctx.controller),
        ctx.trace,
      );
    },
  } satisfies EffectExecution<'giveAnotherCounterOfEachKind'>,
  createTokenCopyOfTarget: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const targetOid =
        effect.ofEnchantedArtifact === true ? (source?.attachedTo ?? null) : permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, targetOid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      const copied = copiableValuesOf(ctx.trace.state, targetOid);
      const before = new Set(ctx.trace.state.battlefield);
      let current = createCopiedToken(ctx.trace, ctx.controller, copied);
      const created = current.state.battlefield.filter((id) => !before.has(id));
      for (const tokenOid of created) {
        let nextId = current.state.nextId;
        const added = [];
        if (effect.alsoArtifact === true && !hasCardType(current.state, tokenOid, 'artifact')) {
          added.push({
            id: continuousEffectId(nextId),
            timestamp: nextId++,
            sourceOid: ctx.sourceOid,
            duration: 'permanent' as const,
            affects: onlyObject(tokenOid),
            enabledWhile: null,
            kind: 'typeChange' as const,
            layer: '4' as const,
            addTypes: ['artifact'] as const,
            removeTypes: [] as const,
            addSubtypes: [] as const,
            removeAllSubtypes: false,
          });
        }
        if (effect.haste === true) {
          added.push(
            makeAbilityGrant(
              continuousEffectId(nextId),
              nextId++,
              ctx.sourceOid,
              'permanent',
              tokenOid,
              'haste',
            ),
          );
        }
        if (added.length > 0) {
          current = withState(current, {
            ...current.state,
            nextId,
            continuous: [...current.state.continuous, ...added],
          });
        }
      }
      if (effect.exileAtNextEndStep === true && created.length > 0) {
        const sourceCard = ctx.delayedSourceCard ?? ctx.sourceCard ?? source?.card;
        current = scheduleTokenDeparture(
          current,
          {
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
          },
          { when: 'nextEndStep', action: 'exile' },
          created,
        );
      }
      if (effect.winIfSameNameArtifactsAtLeast !== undefined) {
        const counts = new Map<string, number>();
        for (const oid of current.state.battlefield) {
          if (controllerOf(current.state, oid) !== ctx.controller) continue;
          if (!hasCardType(current.state, oid, 'artifact')) continue;
          const name = characteristicsOf(current.state, oid).name;
          const next = (counts.get(name) ?? 0) + 1;
          counts.set(name, next);
          if (next >= effect.winIfSameNameArtifactsAtLeast) {
            current = withState(current, {
              ...current.state,
              result: {
                winner: ctx.controller,
                loser: opponentOf(ctx.controller),
                reason: 'spellOrAbility',
                endedOnTurn: current.state.turn.number,
              },
            });
            break;
          }
        }
      }
      return current;
    },
  } satisfies EffectExecution<'createTokenCopyOfTarget'>,
  discardHandDrawSame: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const hand = [...playerOf(ctx.trace.state, ctx.controller).hand];
      if (hand.length === 0) return ctx.trace;
      let current = ctx.trace;
      for (const oid of hand) {
        current = moveObject(current, oid, 'graveyard');
      }
      current = emit(current, { type: 'cardsDiscarded', player: ctx.controller, oids: hand });
      return drawCards(current, ctx.controller, hand.length);
    },
  } satisfies EffectExecution<'discardHandDrawSame'>,
  preventCombatDamageToPlayersThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let nextId = ctx.trace.state.nextId;
      const shields = ([0, 1] as const).map((player) => ({
        id: preventionEffectId(nextId),
        sourceOid: ctx.sourceOid,
        controller: ctx.controller,
        timestamp: nextId++,
        duration: 'endOfTurn' as const,
        selfReplacement: false,
        trigger: {
          kind: 'damage' as const,
          toPlayer: player,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: true,
        },
        modification: { kind: 'preventDamage' as const, amount: 'all' as const },
      }));
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        replacements: [...ctx.trace.state.replacements, ...shields],
      });
    },
  } satisfies EffectExecution<'preventCombatDamageToPlayersThisTurn'>,
  eachOpponentSacrificesArtifactAndNonartifactCreature: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      let current = ctx.trace;
      const creatures = creaturesControlledBy(current.state, opp);
      const artifactCreature = creatures.find((c) => hasCardType(current.state, c.oid, 'artifact'));
      const nonartifactCreature = creatures.find((c) => !hasCardType(current.state, c.oid, 'artifact'));
      if (artifactCreature !== undefined) {
        current = sacrificePermanent(current, artifactCreature.oid, opp);
      }
      if (
        nonartifactCreature !== undefined &&
        tryObject(current.state, nonartifactCreature.oid)?.zone === 'battlefield'
      ) {
        current = sacrificePermanent(current, nonartifactCreature.oid, opp);
      }
      return current;
    },
  } satisfies EffectExecution<'eachOpponentSacrificesArtifactAndNonartifactCreature'>,
  destroyEachWithoutCounterRemoveCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const toDestroy = current.state.battlefield.filter((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'battlefield') return false;
        if (effect.nonlandOnly === true && hasCardType(current.state, oid, 'land')) return false;
        return (obj.counters?.[effect.counter] ?? 0) === 0;
      });
      for (const oid of toDestroy) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = destroyPermanent(current, oid, 'destroyEffect');
        }
      }
      for (const oid of [...current.state.battlefield]) {
        const obj = tryObject(current.state, oid);
        const count = obj?.counters?.[effect.counter] ?? 0;
        if (count > 0) {
          current = removeCounters(current, oid, effect.counter, count).trace;
        }
      }
      return current;
    },
  } satisfies EffectExecution<'destroyEachWithoutCounterRemoveCounters'>,
  flipCoinDamageOnLoss: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const [flip, rng] = nextBelow(ctx.trace.state.rng, 2);
      const updated = withState(ctx.trace, { ...ctx.trace.state, rng });
      if (flip === 0) return updated;
      return applyDamage(updated, [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'player', player: ctx.controller },
          amount: effect.damage,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        },
      ]);
    },
  } satisfies EffectExecution<'flipCoinDamageOnLoss'>,
  gainLifePerDestroyedThisResolution: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const start = ctx.since;
      const destroyed = ctx.trace.events
        .slice(start)
        .filter((e) => e.type === 'zoneChanged' && e.from === 'battlefield' && e.to === 'graveyard').length;
      if (destroyed <= 0) return ctx.trace;
      return gainLife(ctx.trace, ctx.controller, destroyed * effect.lifePerPermanent, false);
    },
  } satisfies EffectExecution<'gainLifePerDestroyedThisResolution'>,
  drawCardPerReturnedThisResolution: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const start = ctx.since;
      const returned = ctx.trace.events
        .slice(start)
        .filter((e) => e.type === 'zoneChanged' && e.from === 'battlefield' && e.to === 'hand').length;
      if (returned <= 0) return ctx.trace;
      return drawCards(ctx.trace, ctx.controller, returned);
    },
  } satisfies EffectExecution<'drawCardPerReturnedThisResolution'>,
  moveAllCountersFromOtherPermanentsToSelf: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const selfObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (selfObj?.zone !== 'battlefield') return ctx.trace;
      let current = ctx.trace;
      let total = 0;
      for (const oid of [...current.state.battlefield]) {
        if (oid === ctx.sourceOid) continue;
        if (controllerOf(current.state, oid) !== ctx.controller) continue;
        const obj = tryObject(current.state, oid);
        const count = obj?.counters?.[effect.counter] ?? 0;
        if (count > 0) {
          current = removeCounters(current, oid, effect.counter, count).trace;
          total += count;
        }
      }
      if (total > 0) {
        current = placeCounters(current, ctx.sourceOid, effect.counter, total, ctx.controller);
      }
      return current;
    },
  } satisfies EffectExecution<'moveAllCountersFromOtherPermanentsToSelf'>,
  conditionalTargetKeywordGrant: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target) ?? ctx.referentOid ?? null;
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const chars = characteristicsOf(ctx.trace.state, oid);
      if (!effect.cardTypes.every((t) => chars.cardTypes.includes(t))) return ctx.trace;
      const timestamp = ctx.trace.state.nextId;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: timestamp + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          makeAbilityGrant(
            continuousEffectId(timestamp),
            timestamp,
            ctx.sourceOid,
            'endOfTurn',
            oid,
            effect.keyword,
          ),
        ],
      });
    },
  } satisfies EffectExecution<'conditionalTargetKeywordGrant'>,
  targetCreatureDealsPowerDamageToOtherTarget: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const attackerOid = permanentTargetOid(ctx.target) ?? ctx.referentOid ?? null;
      const victimOid = permanentTargetOid(ctx.multiTarget?.[0] ?? ctx.multiTarget?.[1]);
      if (attackerOid === null || victimOid === null) return ctx.trace;
      const attackerObj = tryObject(ctx.trace.state, attackerOid);
      const victimObj = tryObject(ctx.trace.state, victimOid);
      if (attackerObj?.zone !== 'battlefield' || victimObj?.zone !== 'battlefield') return ctx.trace;
      const amount = powerOf(ctx.trace.state, attackerOid);
      if (amount <= 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        {
          sourceOid: attackerOid,
          controller: controllerOf(ctx.trace.state, attackerOid),
          recipient: { kind: 'permanent', oid: victimOid },
          amount,
          deathtouch: characteristicsOf(ctx.trace.state, attackerOid).keywords.includes('deathtouch'),
          lifelink: characteristicsOf(ctx.trace.state, attackerOid).keywords.includes('lifelink'),
          combat: false,
          preventable: true,
        },
      ]);
    },
  } satisfies EffectExecution<'targetCreatureDealsPowerDamageToOtherTarget'>,
  damageTargetEqualToBasePlusArtifactCount: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const victimOid = permanentTargetOid(ctx.target);
      if (victimOid === null) return ctx.trace;
      if (tryObject(ctx.trace.state, victimOid)?.zone !== 'battlefield') return ctx.trace;
      const artifacts = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, 'artifact'),
      ).length;
      return applyDamage(ctx.trace, [
        {
          sourceOid: ctx.sourceOid,
          ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
          controller: ctx.controller,
          recipient: { kind: 'permanent', oid: victimOid },
          amount: effect.base + artifacts,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        },
      ]);
    },
  } satisfies EffectExecution<'damageTargetEqualToBasePlusArtifactCount'>,
  putCounterThenOnAllControlledWithCounter: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid !== null && tryObject(current.state, targetOid)?.zone === 'battlefield') {
        current = placeCounters(current, targetOid, effect.counter, 1, ctx.controller);
      }
      const creatures = creaturesControlledBy(current.state, ctx.controller).filter(
        (c) => (c.counters?.[effect.counter] ?? 0) > 0,
      );
      for (const c of creatures) {
        current = placeCounters(current, c.oid, effect.counter, 1, ctx.controller);
      }
      return current;
    },
  } satisfies EffectExecution<'putCounterThenOnAllControlledWithCounter'>,
  revealTopPermanentToBattlefieldOrMayBottom: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const top = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (top === undefined) return ctx.trace;
      const revealed = revealTopCards(ctx.trace, ctx.controller, 1);
      const obj = tryObject(revealed.state, top);
      if (obj !== undefined && isPermanentCard(obj.card)) {
        return moveObject(revealed, top, 'battlefield');
      }
      return revealed;
    },
  } satisfies EffectExecution<'revealTopPermanentToBattlefieldOrMayBottom'>,
  eachPlayerMayScry: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      for (const player of [ctx.controller, opponentOf(ctx.controller)] as const) {
        const count = Math.min(effect.count, playerOf(current.state, player).library.length);
        if (count > 0) {
          current = emit(current, { type: 'cardsScried', player, count, bottom: 0 });
        }
      }
      return current;
    },
  } satisfies EffectExecution<'eachPlayerMayScry'>,
  velocityCounterOrSacrificeDraw: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const participated =
        ctx.trace.state.combat.attacks.some((a) => a.oid === ctx.sourceOid) ||
        ctx.trace.state.combat.blocks.some((b) => b.blockers.includes(ctx.sourceOid));
      if (!participated) return ctx.trace;
      let current = placeCounters(ctx.trace, ctx.sourceOid, effect.counter, 1, ctx.controller);
      const count = tryObject(current.state, ctx.sourceOid)?.counters?.[effect.counter] ?? 0;
      if (count >= effect.threshold) {
        current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        current = drawCards(current, ctx.controller, effect.draw);
      }
      return current;
    },
  } satisfies EffectExecution<'velocityCounterOrSacrificeDraw'>,
  destroyTargetCreatureGainLifeEqualToToughness: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const tough = toughnessOf(ctx.trace.state, targetOid);
      const after = destroyPermanent(ctx.trace, targetOid, 'destroyEffect');
      const destroyed = tryObject(after.state, targetOid)?.zone !== 'battlefield';
      return (effect.unconditional === true || destroyed) && tough > 0
        ? gainLife(after, ctx.controller, tough, false)
        : after;
    },
  } satisfies EffectExecution<'destroyTargetCreatureGainLifeEqualToToughness'>,
  targetCreatureCantBeBlockedByLowPower: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [
          ...ctx.trace.state.turnCombatRules,
          {
            rule: 'cantBeBlockedByMaxPowerThisTurn',
            sourceOid: ctx.sourceOid,
            subject: targetOid,
            maxPower: effect.maxPower,
          },
        ],
      });
    },
  } satisfies EffectExecution<'targetCreatureCantBeBlockedByLowPower'>,
  lookOpponentTopExileOneFaceDownCastAnyMana: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const opp = playerTargetId(ctx.target) ?? opponentOf(ctx.controller);
      const top = playerOf(ctx.trace.state, opp).library.slice(0, effect.count);
      if (top.length === 0) return ctx.trace;
      const chosen =
        top.find((oid) => {
          const obj = tryObject(ctx.trace.state, oid);
          return obj !== undefined && isCastable(obj.card);
        }) ?? top[0]!;
      let current = moveObject(ctx.trace, chosen, 'exile');
      const exiledObj = tryObject(current.state, chosen);
      if (exiledObj?.zone === 'exile') {
        current = withState(
          current,
          putObject(current.state, {
            ...exiledObj,
            exilePlayPermission: {
              player: ctx.controller,
              turn: current.state.turn.number,
              indefinite: true,
              castOnly: true,
              anyManaType: true,
            },
          }),
        );
      }
      const rest = top.filter((id) => id !== chosen);
      if (rest.length > 0) {
        const curLib = playerOf(current.state, opp).library;
        const remaining = curLib.filter((id) => !rest.includes(id));
        const [ordered, rng] = shuffle(rest, current.state.rng);
        current = withState(current, {
          ...updatePlayer(current.state, opp, (seat) => ({
            ...seat,
            library: [...remaining, ...ordered],
          })),
          rng,
        });
      }
      return current;
    },
  } satisfies EffectExecution<'lookOpponentTopExileOneFaceDownCastAnyMana'>,
  searchLibraryArtifactUpToXToBattlefield: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const maxMv = ctx.x ?? 0;
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      let best: ObjectId | undefined;
      let bestMv = -1;
      for (const oid of lib) {
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined || !printedCardTypes(obj.card).includes('artifact')) continue;
        const mv = cardManaValue(obj.card);
        if (mv <= maxMv && mv > bestMv) {
          best = oid;
          bestMv = mv;
        }
      }
      const moved = best === undefined ? ctx.trace : moveObject(ctx.trace, best, 'battlefield');
      return shuffleLibrary(moved, ctx.controller);
    },
  } satisfies EffectExecution<'searchLibraryArtifactUpToXToBattlefield'>,
  createNamedArtifactManaToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const tokenCard: Card = {
        id: `token:${effect.name.toLowerCase().replace(/\s+/gu, '-')}`,
        name: effect.name,
        kind: 'artifact',
        manaCost: mana({}),
        colors: [],
        supertypes: [],
        subtypes: [],
        keywords: [],
        effects: [],
        costReduction: null,
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana({}), tapSelf: true, sacrificeSelf: true },
            effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
          },
        ],
        rarity: 'common',
        set: { code: 'TOK', collectorNumber: 1 },
      };
      return createCopiedToken(ctx.trace, ctx.controller, tokenCard);
    },
  } satisfies EffectExecution<'createNamedArtifactManaToken'>,
  untapAllNonlandPermanentsYouControl: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      for (const oid of [...current.state.battlefield]) {
        if (controllerOf(current.state, oid) !== ctx.controller) continue;
        if (hasCardType(current.state, oid, 'land')) continue;
        if (tryObject(current.state, oid)?.tapped === true) {
          current = untapObject(current, oid);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'untapAllNonlandPermanentsYouControl'>,
  createDynamicArtifactCreatureToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const size =
        effect.countSource === 'creaturesYouControl'
          ? creaturesControlledBy(ctx.trace.state, ctx.controller).length
          : (ctx.x ?? 0);
      return createToken(ctx.trace, ctx.controller, {
        name: effect.subtype,
        power: size,
        toughness: size,
        colors: [],
        subtypes: [effect.subtype],
        keywords: [],
        artifact: true,
      });
    },
  } satisfies EffectExecution<'createDynamicArtifactCreatureToken'>,
  createTappedAttackingLegendaryTokenExileEndOfCombat: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const before = new Set(ctx.trace.state.battlefield);
      let current = createToken(ctx.trace, ctx.controller, {
        name: effect.name,
        power: effect.power,
        toughness: effect.toughness,
        colors: [...effect.colors],
        subtypes: [...effect.subtypes],
        legendary: true,
        keywords: [],
      });
      const created = current.state.battlefield.filter((id) => !before.has(id));
      const defender = opponentOf(ctx.controller);
      for (const oid of created) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        current = withState(current, putObject(current.state, { ...obj, tapped: true }));
        current = withState(current, {
          ...current.state,
          combat: {
            ...current.state.combat,
            attacks: [...current.state.combat.attacks, { oid, defender }],
          },
        });
      }
      if (created.length > 0) {
        const sourceCard =
          ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        current = scheduleTokenDeparture(
          current,
          {
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
          },
          { when: 'endOfCombat', action: 'exile' },
          created,
        );
      }
      return current;
    },
  } satisfies EffectExecution<'createTappedAttackingLegendaryTokenExileEndOfCombat'>,
  putCountersOnCreaturesAndOtherPlaneswalkers: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      for (const c of creaturesControlledBy(current.state, ctx.controller)) {
        current = placeCounters(current, c.oid, 'plusOnePlusOne', effect.creatureCount, ctx.controller);
      }
      for (const oid of [...current.state.battlefield]) {
        if (oid === ctx.sourceOid) continue;
        if (controllerOf(current.state, oid) !== ctx.controller) continue;
        if (!hasCardType(current.state, oid, 'planeswalker')) continue;
        current = placeCounters(current, oid, 'loyalty', effect.planeswalkerCount, ctx.controller);
      }
      return current;
    },
  } satisfies EffectExecution<'putCountersOnCreaturesAndOtherPlaneswalkers'>,
  searchLibraryUpToDifferentNamedArtifactsToBattlefield: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const seenNames = new Set<string>();
      const chosen: ObjectId[] = [];
      for (const oid of lib) {
        if (chosen.length >= effect.maxCount) break;
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined || !printedCardTypes(obj.card).includes('artifact')) continue;
        if (seenNames.has(obj.card.name)) continue;
        seenNames.add(obj.card.name);
        chosen.push(oid);
      }
      let current = ctx.trace;
      for (const oid of chosen) {
        current = moveObject(current, oid, 'battlefield');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'searchLibraryUpToDifferentNamedArtifactsToBattlefield'>,
  counterSpellMatching: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const stackTarget =
        ctx.target?.kind === 'spell'
          ? ctx.target.oid
          : ctx.trace.state.stack[ctx.trace.state.stack.length - 1]?.oid;
      if (stackTarget === undefined) return ctx.trace;
      const entry = ctx.trace.state.stack.find((e) => e.oid === stackTarget);
      if (entry === undefined) return ctx.trace;
      if (entry.ability !== null && effect.allowAbilities !== true) return ctx.trace;
      if (effect.colorlessOnly === true && entry.ability === null) {
        const obj = tryObject(ctx.trace.state, entry.oid);
        if (obj !== undefined && obj.card.colors.length > 0) return ctx.trace;
      }
      return counterStackEntry(ctx.trace, stackTarget, ctx.sourceOid);
    },
  } satisfies EffectExecution<'counterSpellMatching'>,
  destroyTargetCreatureOrVehicle: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const ok = hasCardType(ctx.trace.state, oid, 'creature') || hasSubtype(ctx.trace.state, oid, 'Vehicle');
      return ok ? destroyPermanent(ctx.trace, oid, 'destroyEffect') : ctx.trace;
    },
  } satisfies EffectExecution<'destroyTargetCreatureOrVehicle'>,
  gainControlPermanentUntapHasteUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const st = ctx.trace.state;
      const legal =
        effect.scopeFilter === 'creatureOrVehicle'
          ? hasCardType(st, oid, 'creature') || hasSubtype(st, oid, 'Vehicle')
          : hasCardType(st, oid, 'artifact') || hasCardType(st, oid, 'creature');
      if (!legal) return ctx.trace;
      const ctrlId = continuousEffectId(st.nextId);
      const hasteId = continuousEffectId(st.nextId + 1);
      let current = withState(ctx.trace, {
        ...st,
        nextId: st.nextId + 2,
        continuous: [
          ...st.continuous,
          {
            id: ctrlId,
            kind: 'control' as const,
            layer: '2' as const,
            sourceOid: ctx.sourceOid,
            timestamp: ctx.since,
            duration: 'endOfTurn' as const,
            affects: onlyObject(oid),
            enabledWhile: null,
            controller: ctx.controller,
          },
          makeAbilityGrant(hasteId, ctx.since + 1, ctx.sourceOid, 'endOfTurn', oid, 'haste'),
        ],
      });
      if (tryObject(current.state, oid)?.tapped === true) {
        current = untapObject(current, oid);
      }
      return current;
    },
  } satisfies EffectExecution<'gainControlPermanentUntapHasteUntilEndOfTurn'>,
  returnAnyNumberNonlandNontokenYouControlAndDraw: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const candidates = ctx.trace.state.battlefield.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return (
          obj !== undefined &&
          !obj.token &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          !hasCardType(ctx.trace.state, oid, 'land')
        );
      });
      let current = ctx.trace;
      let returned = 0;
      for (const oid of candidates) {
        current = moveObject(current, oid, 'hand');
        returned += 1;
      }
      return returned > 0 ? drawCards(current, ctx.controller, returned) : current;
    },
  } satisfies EffectExecution<'returnAnyNumberNonlandNontokenYouControlAndDraw'>,
  shuffleAnyNumberFromYourGraveyardIntoLibrary: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const gy = [...playerOf(ctx.trace.state, ctx.controller).graveyard];
      if (gy.length === 0) return ctx.trace;
      let current = ctx.trace;
      for (const oid of gy) {
        current = putOnLibrary(current, oid, 'bottom');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'shuffleAnyNumberFromYourGraveyardIntoLibrary'>,
  canAttackAsThoughNoDefenderThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [
          ...ctx.trace.state.turnCombatRules,
          { rule: 'canAttackAsThoughNoDefender', sourceOid: ctx.sourceOid, subject: ctx.sourceOid },
        ],
      }),
  } satisfies EffectExecution<'canAttackAsThoughNoDefenderThisTurn'>,
  tapAndLockAbilities: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      let current = ctx.trace;
      if (effect.tap === true && tryObject(current.state, oid)?.tapped === false) {
        current = tapObject(current, oid);
      }
      if (effect.powerDelta !== undefined) {
        const id = continuousEffectId(current.state.nextId);
        current = withState(current, {
          ...current.state,
          nextId: current.state.nextId + 1,
          continuous: [
            ...current.state.continuous,
            {
              id,
              kind: 'ptMod' as const,
              layer: '7c' as const,
              sourceOid: ctx.sourceOid,
              timestamp: ctx.since,
              duration: 'endOfTurn' as const,
              affects: onlyObject(oid),
              enabledWhile: null,
              power: effect.powerDelta,
              toughness: 0,
            },
          ],
        });
      }
      if (effect.untilYourNextTurn === true) {
        current = withState(current, {
          ...current.state,
          lockedActivatedAbilitiesUntilNextTurn: [
            ...(current.state.lockedActivatedAbilitiesUntilNextTurn ?? []),
            { oid, expiresOnPlayer: ctx.controller },
          ],
        });
      } else {
        current = withState(
          current,
          withTurn(current.state, {
            lockedActivatedAbilitiesThisTurn: [
              ...(current.state.turn.lockedActivatedAbilitiesThisTurn ?? []),
              oid,
            ],
          }),
        );
      }
      return current;
    },
  } satisfies EffectExecution<'tapAndLockAbilities'>,
  preventDamageFromChosenSourceThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const chosenSource =
        ctx.trace.state.battlefield.find(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === opp && hasCardType(ctx.trace.state, oid, 'creature'),
        ) ?? ctx.sourceOid;
      const nextId = ctx.trace.state.nextId;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: nextId + 1,
        replacements: [
          ...ctx.trace.state.replacements,
          {
            id: preventionEffectId(nextId),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: nextId,
            duration: 'endOfTurn' as const,
            selfReplacement: false,
            trigger: {
              kind: 'damage' as const,
              toPlayer: ctx.controller,
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: chosenSource,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'preventDamage' as const, amount: 'all' as const },
          },
        ],
      });
    },
  } satisfies EffectExecution<'preventDamageFromChosenSourceThisTurn'>,
  optionalSacrificeAndRewards: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const candidate = ctx.trace.state.battlefield.find(
        (oid) =>
          oid !== ctx.sourceOid &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, effect.sacrificeCardType),
      );
      if (candidate === undefined) return ctx.trace;
      let current = sacrificePermanent(ctx.trace, candidate, ctx.controller);
      if (effect.selfPlusOneCounters !== undefined && effect.selfPlusOneCounters > 0) {
        current = placeCounters(
          current,
          ctx.sourceOid,
          'plusOnePlusOne',
          effect.selfPlusOneCounters,
          ctx.controller,
        );
      }
      if (effect.eachOpponentLosesLife !== undefined && effect.eachOpponentLosesLife > 0) {
        current = loseLife(current, opponentOf(ctx.controller), effect.eachOpponentLosesLife);
      }
      return current;
    },
  } satisfies EffectExecution<'optionalSacrificeAndRewards'>,
  pumpCreaturesWithoutCountersUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const affected = ctx.trace.state.battlefield.filter((oid) => {
        if (!hasCardType(ctx.trace.state, oid, 'creature')) return false;
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined) return false;
        return Object.values(obj.counters).every((n) => (n ?? 0) === 0);
      });
      if (affected.length === 0) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id,
            kind: 'ptMod' as const,
            layer: '7c' as const,
            sourceOid: ctx.sourceOid,
            timestamp: ctx.since,
            duration: 'endOfTurn' as const,
            affects: {
              ...onlyObject(affected[0]!),
              oids: affected,
            },
            enabledWhile: null,
            power: effect.power,
            toughness: effect.toughness,
          },
        ],
      });
    },
  } satisfies EffectExecution<'pumpCreaturesWithoutCountersUntilEndOfTurn'>,
  creaturesWithoutKeywordCantBlockThisTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [
          ...ctx.trace.state.turnCombatRules,
          { rule: 'cantBlockWithoutKeywordThisTurn', sourceOid: ctx.sourceOid, keyword: effect.keyword },
        ],
      }),
  } satisfies EffectExecution<'creaturesWithoutKeywordCantBlockThisTurn'>,
  returnUpToOneOfEachTypeFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      for (const cardType of effect.types) {
        const gy = playerOf(current.state, ctx.controller).graveyard;
        const found = gy.find((oid) => {
          const obj = tryObject(current.state, oid);
          return obj !== undefined && printedCardTypes(obj.card).includes(cardType);
        });
        if (found !== undefined) {
          current = moveObject(current, found, 'hand');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'returnUpToOneOfEachTypeFromGraveyard'>,
  destroyXArtifactsAndCreateTokens: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const x = ctx.x ?? 0;
      if (x <= 0) return ctx.trace;
      const opp = opponentOf(ctx.controller);
      const artifacts = [
        ...ctx.trace.state.battlefield.filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === opp && hasCardType(ctx.trace.state, oid, 'artifact'),
        ),
        ...ctx.trace.state.battlefield.filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            hasCardType(ctx.trace.state, oid, 'artifact'),
        ),
      ].slice(0, x);
      let current = ctx.trace;
      for (const oid of artifacts) {
        current = destroyPermanent(current, oid, 'destroyEffect');
      }
      for (let i = 0; i < x; i += 1) {
        current = createToken(current, ctx.controller, {
          name: effect.tokenSubtype,
          power: effect.tokenPower,
          toughness: effect.tokenToughness,
          colors: [effect.tokenColor],
          subtypes: [effect.tokenSubtype],
          keywords: [],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'destroyXArtifactsAndCreateTokens'>,
  returnXCardsFromGraveyardAndExileSelf: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const x = ctx.x ?? 0;
      const gy = [...playerOf(ctx.trace.state, ctx.controller).graveyard].slice(0, x);
      let current = ctx.trace;
      for (const oid of gy) {
        current = moveObject(current, oid, 'hand');
      }
      if (tryObject(current.state, ctx.sourceOid) !== undefined) {
        current = moveObject(current, ctx.sourceOid, 'exile');
      }
      return current;
    },
  } satisfies EffectExecution<'returnXCardsFromGraveyardAndExileSelf'>,
  movePlusOneCountersFromSelfToTarget: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null || targetOid === ctx.sourceOid) return ctx.trace;
      const selfObj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (selfObj === undefined) return ctx.trace;
      const count = counterCount(selfObj.counters, 'plusOnePlusOne');
      if (count <= 0) return ctx.trace;
      const { trace: afterRemove, removed } = removeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', 1);
      return removed > 0
        ? placeCounters(afterRemove, targetOid, 'plusOnePlusOne', removed, ctx.controller)
        : afterRemove;
    },
  } satisfies EffectExecution<'movePlusOneCountersFromSelfToTarget'>,
  gainLifePerSpellCastThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const castCount = Math.max(1, ctx.trace.state.turn.spellsCastThisTurn?.[ctx.controller] ?? 1);
      return gainLife(ctx.trace, ctx.controller, castCount, false);
    },
  } satisfies EffectExecution<'gainLifePerSpellCastThisTurn'>,
  grantChoiceOfKeywordsUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const keyword = effect.keywords[0];
      if (keyword === undefined) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          makeAbilityGrant(id, ctx.since, ctx.sourceOid, 'endOfTurn', ctx.sourceOid, keyword),
        ],
      });
    },
  } satisfies EffectExecution<'grantChoiceOfKeywordsUntilEndOfTurn'>,
  pumpChoiceUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const id = continuousEffectId(ctx.trace.state.nextId);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id,
            kind: 'ptMod' as const,
            layer: '7c' as const,
            sourceOid: ctx.sourceOid,
            timestamp: ctx.since,
            duration: 'endOfTurn' as const,
            affects: onlyObject(ctx.sourceOid),
            enabledWhile: null,
            power: effect.powerA,
            toughness: effect.toughnessA,
          },
        ],
      });
    },
  } satisfies EffectExecution<'pumpChoiceUntilEndOfTurn'>,
  dividedDamageToCombatCreatures: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const targets = ctx.trace.state.battlefield
        .filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === opp &&
            hasCardType(ctx.trace.state, oid, 'creature') &&
            (isAttacking(ctx.trace.state, oid) || isBlocking(ctx.trace.state, oid)),
        )
        .slice(0, effect.maxTargets);
      if (targets.length === 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        makeDamageInstance(ctx, { kind: 'permanent', oid: targets[0]! }, effect.amount),
      ]);
    },
  } satisfies EffectExecution<'dividedDamageToCombatCreatures'>,
  dividedDamageByGreatestPower: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const mine = creaturesControlledBy(ctx.trace.state, ctx.controller);
      const maxPower = mine.reduce((best, obj) => Math.max(best, powerOf(ctx.trace.state, obj.oid)), 0);
      if (maxPower <= 0) return ctx.trace;
      const opp = opponentOf(ctx.controller);
      const oppCreatures = creaturesControlledBy(ctx.trace.state, opp);
      if (oppCreatures.length === 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        makeDamageInstance(ctx, { kind: 'permanent', oid: oppCreatures[0]!.oid }, maxPower),
      ]);
    },
  } satisfies EffectExecution<'dividedDamageByGreatestPower'>,
  punisherDrawOrMillDamage: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const opp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const oppLife = playerOf(ctx.trace.state, opp).life;
      if (oppLife <= 6) {
        return drawCards(ctx.trace, ctx.controller, effect.count);
      }
      const beforeGy = new Set(playerOf(ctx.trace.state, ctx.controller).graveyard);
      const milled = millCards(ctx.trace, ctx.controller, effect.count);
      const newlyMilled = playerOf(milled.state, ctx.controller).graveyard.filter(
        (oid) => !beforeGy.has(oid),
      );
      const totalMv = newlyMilled.reduce((sum, oid) => {
        const obj = tryObject(milled.state, oid);
        return sum + (obj === undefined ? 0 : cardManaValue(obj.card));
      }, 0);
      if (totalMv <= 0) return milled;
      return applyDamage(milled, [makeDamageInstance(ctx, { kind: 'player', player: opp }, totalMv)]);
    },
  } satisfies EffectExecution<'punisherDrawOrMillDamage'>,
  eachPlayerKeepsOneOfEachType: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      for (const player of [0, 1] as const) {
        const nonlands = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === player && !hasCardType(current.state, oid, 'land'),
        );
        const keep = new Set<ObjectId>();
        for (const cardType of ['artifact', 'creature', 'enchantment', 'planeswalker'] as const) {
          const best = nonlands.find((oid) => hasCardType(current.state, oid, cardType));
          if (best !== undefined) keep.add(best);
        }
        for (const oid of nonlands) {
          if (!keep.has(oid)) {
            current = sacrificePermanent(current, oid, player);
          }
        }
      }
      return current;
    },
  } satisfies EffectExecution<'eachPlayerKeepsOneOfEachType'>,
  exileTopDamageTargetOrPlayThisTurn: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const top = lib[0];
      if (top === undefined) return ctx.trace;
      const exiled = moveObject(ctx.trace, top, 'exile');
      const exiledObj = tryObject(exiled.state, top);
      const mv = exiledObj === undefined ? 0 : cardManaValue(exiledObj.card);
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid !== null && mv > 0 && controllerOf(exiled.state, targetOid) !== ctx.controller) {
        return applyDamage(exiled, [makeDamageInstance(ctx, { kind: 'permanent', oid: targetOid }, mv)]);
      }
      if (exiledObj === undefined) return exiled;
      return withState(
        exiled,
        putObject(exiled.state, {
          ...exiledObj,
          exilePlayPermission: { player: ctx.controller, turn: exiled.state.turn.number },
        }),
      );
    },
  } satisfies EffectExecution<'exileTopDamageTargetOrPlayThisTurn'>,
  grantActivatedAbilityWhileControlled: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null || !hasCardType(ctx.trace.state, targetOid, 'artifact')) return ctx.trace;
      const grantedAbility =
        effect.grantKind === 'tapDraw'
          ? {
              kind: 'activated' as const,
              cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
              effects: [{ kind: 'drawCards' as const, count: 1, target: { kind: 'noTarget' as const } }],
            }
          : {
              kind: 'activated' as const,
              cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
              effects: [{ kind: 'dealDamage' as const, amount: 2, target: { kind: 'anyTarget' as const } }],
            };
      const id = continuousEffectId(ctx.trace.state.nextId);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id,
            kind: 'abilityChange' as const,
            layer: '6' as const,
            sourceOid: ctx.sourceOid,
            timestamp: ctx.since,
            duration: 'permanent' as const,
            affects: onlyObject(targetOid),
            enabledWhile: null,
            addKeywords: [] as const,
            removeKeywords: [] as const,
            addKeywordAbilities: [] as const,
            removeKeywordAbilities: [] as const,
            addAbilities: [grantedAbility],
            prohibitActivation: false,
            removeAll: false,
          },
        ],
      });
    },
  } satisfies EffectExecution<'grantActivatedAbilityWhileControlled'>,
  targetPlayerDamagedBySourceCantCastNoncreature: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        cantCastNoncreatureUntilNextTurn: [
          ...(ctx.trace.state.cantCastNoncreatureUntilNextTurn ?? []),
          { player: targetPlayer, expiresOnPlayer: ctx.controller },
        ],
      });
    },
  } satisfies EffectExecution<'targetPlayerDamagedBySourceCantCastNoncreature'>,
  returnTriggeringArtifactUnlessOpponentTakesDamage: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const opp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const gy = playerOf(ctx.trace.state, ctx.controller).graveyard;
      const artifact = [...gy].reverse().find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && !obj.token && printedCardTypes(obj.card).includes('artifact');
      });
      if (artifact === undefined) return ctx.trace;
      if (playerOf(ctx.trace.state, opp).life > effect.damage + 4) {
        return applyDamage(ctx.trace, [
          makeDamageInstance(ctx, { kind: 'player', player: opp }, effect.damage),
        ]);
      }
      return moveObject(ctx.trace, artifact, 'hand');
    },
  } satisfies EffectExecution<'returnTriggeringArtifactUnlessOpponentTakesDamage'>,
  putCreatureFromHandMatchingChargeCounters: {
    recheck: 'untargeted',
    apply: uninterruptibleResolutionError('putCreatureFromHandMatchingChargeCounters'),
  } satisfies EffectExecution<'putCreatureFromHandMatchingChargeCounters'>,
  putPlusOneCounterIfPutCounterThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      if (ctx.trace.state.turn.putPlusOneCounterOnOwnPermanentThisTurn?.includes(ctx.controller) !== true) {
        return ctx.trace;
      }
      return placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller);
    },
  } satisfies EffectExecution<'putPlusOneCounterIfPutCounterThisTurn'>,
  drawIfControlGreatestArtifactManaValue: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let myMax = -1;
      let globalMax = -1;
      for (const oid of ctx.trace.state.battlefield) {
        if (!hasCardType(ctx.trace.state, oid, 'artifact')) continue;
        const mv = cardManaValue(copiableValuesOf(ctx.trace.state, oid));
        if (mv > globalMax) globalMax = mv;
        if (controllerOf(ctx.trace.state, oid) === ctx.controller && mv > myMax) myMax = mv;
      }
      return myMax >= 0 && myMax >= globalMax ? drawCards(ctx.trace, ctx.controller, 1) : ctx.trace;
    },
  } satisfies EffectExecution<'drawIfControlGreatestArtifactManaValue'>,
  returnLesserManaValueArtifactFromGraveyard: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const gy = playerOf(ctx.trace.state, ctx.controller).graveyard;
      const refObj = ctx.referentOid === undefined ? undefined : tryObject(ctx.trace.state, ctx.referentOid);
      const maxMv = refObj === undefined ? 99 : cardManaValue(refObj.card) - 1;
      const found = gy.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return (
          obj !== undefined &&
          printedCardTypes(obj.card).includes('artifact') &&
          cardManaValue(obj.card) <= maxMv
        );
      });
      return found === undefined ? ctx.trace : moveObject(ctx.trace, found, 'hand');
    },
  } satisfies EffectExecution<'returnLesserManaValueArtifactFromGraveyard'>,
  pumpTargetByArtifactCountPlusMinus: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const x = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, 'artifact'),
      ).length;
      if (x <= 0) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id,
            kind: 'ptMod' as const,
            layer: '7c' as const,
            sourceOid: ctx.sourceOid,
            timestamp: ctx.since,
            duration: 'endOfTurn' as const,
            affects: onlyObject(targetOid),
            enabledWhile: null,
            power: x,
            toughness: -x,
          },
        ],
      });
    },
  } satisfies EffectExecution<'pumpTargetByArtifactCountPlusMinus'>,
  createEmblemOpponentsUntapAtMostTwo: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        opponentsUntapAtMostTwoEmblems: [
          ...(ctx.trace.state.opponentsUntapAtMostTwoEmblems ?? []),
          ctx.controller,
        ],
      }),
  } satisfies EffectExecution<'createEmblemOpponentsUntapAtMostTwo'>,
  createEmblemAnimateArtifactAtCombat: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        animateArtifactCombatEmblems: [
          ...(ctx.trace.state.animateArtifactCombatEmblems ?? []),
          ctx.controller,
        ],
      }),
  } satisfies EffectExecution<'createEmblemAnimateArtifactAtCombat'>,
  mayAttachSelfToTriggeringCreature: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const host = ctx.referentOid;
      if (host === undefined || tryObject(ctx.trace.state, host)?.zone !== 'battlefield') return ctx.trace;
      return attachEquipmentByEffect(ctx.trace, ctx.sourceOid, host);
    },
  } satisfies EffectExecution<'mayAttachSelfToTriggeringCreature'>,
  sacrificeArtifactOrCreatureDrawManaValue: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const candidate = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          (hasCardType(ctx.trace.state, oid, 'artifact') || hasCardType(ctx.trace.state, oid, 'creature')),
      );
      if (candidate === undefined) return ctx.trace;
      const mv = cardManaValue(copiableValuesOf(ctx.trace.state, candidate));
      const sacrificed = sacrificePermanent(ctx.trace, candidate, ctx.controller);
      return mv > 0 ? drawCards(sacrificed, ctx.controller, mv) : sacrificed;
    },
  } satisfies EffectExecution<'sacrificeArtifactOrCreatureDrawManaValue'>,
  returnPermanentYouControlAndCounterSpell: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const candidate = ctx.trace.state.battlefield.find(
        (oid) => controllerOf(ctx.trace.state, oid) === ctx.controller,
      );
      if (candidate === undefined) return ctx.trace;
      const bounced = moveObject(ctx.trace, candidate, 'hand');
      const topSpell = [...bounced.state.stack].reverse().find((e) => e.ability === null)?.oid;
      return topSpell === undefined ? bounced : counterStackEntry(bounced, topSpell, ctx.sourceOid);
    },
  } satisfies EffectExecution<'returnPermanentYouControlAndCounterSpell'>,
  sacrificeXCreaturesDestroyXCreatures: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const mine = creaturesControlledBy(ctx.trace.state, ctx.controller).map((o) => o.oid);
      const theirs = creaturesControlledBy(ctx.trace.state, opponentOf(ctx.controller)).map((o) => o.oid);
      const count = Math.min(mine.length, theirs.length);
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        current = sacrificePermanent(current, mine[i]!, ctx.controller);
      }
      for (let i = 0; i < count; i += 1) {
        current = destroyPermanent(current, theirs[i]!, 'destroyEffect');
      }
      return current;
    },
  } satisfies EffectExecution<'sacrificeXCreaturesDestroyXCreatures'>,
  copyArtifactAndOrCreature: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const artifact = current.state.battlefield.find((oid) => hasCardType(current.state, oid, 'artifact'));
      if (artifact !== undefined) {
        const copied = copiableValuesOf(current.state, artifact);
        current = createCopiedToken(current, ctx.controller, copied);
      }
      const creature = current.state.battlefield.find((oid) => hasCardType(current.state, oid, 'creature'));
      if (creature !== undefined) {
        const copied = copiableValuesOf(current.state, creature);
        const asArtifact: Card = copied.kind === 'creature' ? { ...copied, artifact: true } : copied;
        current = createCopiedToken(current, ctx.controller, asArtifact);
      }
      return current;
    },
  } satisfies EffectExecution<'copyArtifactAndOrCreature'>,
  tapXArtifactsLookTopXTakeOne: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const untappedArtifacts = ctx.trace.state.battlefield.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return (
          obj !== undefined &&
          !obj.tapped &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, 'artifact')
        );
      });
      const x = Math.min(untappedArtifacts.length, playerOf(ctx.trace.state, ctx.controller).library.length);
      if (x <= 0) return ctx.trace;
      let current = ctx.trace;
      for (let i = 0; i < x; i += 1) {
        current = tapObject(current, untappedArtifacts[i]!);
      }
      const top = playerOf(current.state, ctx.controller).library.slice(0, x);
      const chosen = top[0];
      if (chosen !== undefined) current = moveObject(current, chosen, 'hand');
      for (const rest of top.slice(1)) {
        current = putOnLibrary(current, rest, 'bottom');
      }
      return current;
    },
  } satisfies EffectExecution<'tapXArtifactsLookTopXTakeOne'>,
  exileTopCastIfLesserManaValueOrHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const top = lib[0];
      if (top === undefined) return ctx.trace;
      const revealed = revealTopCards(ctx.trace, ctx.controller, 1);
      return moveObject(revealed, top, 'hand');
    },
  } satisfies EffectExecution<'exileTopCastIfLesserManaValueOrHand'>,
  dubiousChallengeSplit: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const topTen = lib.slice(0, 10);
      const creatures = topTen
        .filter((oid) => tryObject(ctx.trace.state, oid)?.card.kind === 'creature')
        .slice(0, 2);
      let current = ctx.trace;
      for (const oid of creatures) {
        current = moveObject(current, oid, 'exile');
      }
      current = shuffleLibrary(current, ctx.controller);
      const opp = opponentOf(ctx.controller);
      if (creatures[0] !== undefined) {
        current = moveObject(current, creatures[0], 'battlefield', { controller: opp });
      }
      if (creatures[1] !== undefined) {
        current = moveObject(current, creatures[1], 'battlefield', { controller: ctx.controller });
      }
      return current;
    },
  } satisfies EffectExecution<'dubiousChallengeSplit'>,
  dealDamageToEnchantedPermanentController: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const host = aura?.attachedTo;
      if (host === undefined) return ctx.trace;
      const hostCtrl = controllerOf(ctx.trace.state, host);
      return applyDamage(ctx.trace, [
        makeDamageInstance(ctx, { kind: 'player', player: hostCtrl }, effect.amount),
      ]);
    },
  } satisfies EffectExecution<'dealDamageToEnchantedPermanentController'>,
  returnEnchantedCardToHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const host = ctx.referentOid;
      if (host === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, host);
      if (obj === undefined || obj.zone !== 'graveyard') return ctx.trace;
      return moveObject(ctx.trace, host, 'hand');
    },
  } satisfies EffectExecution<'returnEnchantedCardToHand'>,
  dealUnboundedDamage: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target === null) return ctx.trace;
      if (ctx.target.kind === 'player') {
        return applyDamage(ctx.trace, [
          makeDamageInstance(ctx, { kind: 'player', player: ctx.target.player }, effect.amount),
        ]);
      }
      if (ctx.target.kind === 'permanent') {
        return applyDamage(ctx.trace, [
          makeDamageInstance(ctx, { kind: 'permanent', oid: ctx.target.oid }, effect.amount),
        ]);
      }
      return ctx.trace;
    },
  } satisfies EffectExecution<'dealUnboundedDamage'>,
};
