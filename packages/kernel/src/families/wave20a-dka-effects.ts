import { printedCardTypes } from '@mtg/dsl';
import { applyDamage } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, destroyPermanents } from '../destruction';
import type { EffectExecution } from '../effects';
import type { ObjectId } from '../ids';
import { controllerOf, hasCardType, hasKeyword, hasKeywordAbility, hasSubtype, powerOf } from '../layers';
import { lookupObject, withObjects } from '../object-table';
import type { DamageRecipient } from '../replacement-effects';
import { nextBelow } from '../rng';
import { discardFromHand } from '../scry';
import type { GameState } from '../state';
import { emit, withState, type Trace } from '../trace';
import { selectPrintedByCardFilter } from '../zone-filter';
import {
  createCopiedToken,
  drawCards,
  isOnBattlefield,
  moveObject,
  moveObjectsToBattlefieldSimultaneously,
  putOnLibrary,
  revealTopCards,
  tryObject,
} from '../zones';

function makeDamageInstance(
  state: GameState,
  sourceOid: ObjectId,
  recipient: DamageRecipient,
  amount: number,
): DamageInstance {
  const source = tryObject(state, sourceOid);
  const onField = source?.zone === 'battlefield';
  return {
    sourceOid,
    ...(source === undefined ? {} : { sourceIncarnation: source.incarnation ?? 0 }),
    controller: onField
      ? controllerOf(state, sourceOid)
      : (source?.lastKnownController ?? source?.controller ?? 0),
    recipient,
    amount,
    deathtouch: onField ? hasKeyword(state, sourceOid, 'deathtouch') : false,
    lifelink: onField ? hasKeyword(state, sourceOid, 'lifelink') : false,
    ...(onField && hasKeywordAbility(state, sourceOid, 'infect') ? { infect: true as const } : {}),
    combat: false,
    preventable: true,
  };
}

/** CR 506.4: remove a creature from combat cleanly without changing its zone or tap status. */
export function removeCreatureFromCombat(trace: Trace, oid: ObjectId): Trace {
  const { combat } = trace.state;
  const wasAttacking = combat.attacks.some((attack) => attack.oid === oid);
  const wasBlocking = combat.blocks.some((block) => block.blockers.includes(oid));
  if (!wasAttacking && !wasBlocking) return trace;
  const attacks = combat.attacks.filter((attack) => attack.oid !== oid);
  const blocks = combat.blocks
    .filter((block) => block.attacker !== oid)
    .map((block) => ({
      ...block,
      blockers: block.blockers.filter((blocker) => blocker !== oid),
    }))
    .filter((block) => block.blockers.length > 0);
  const attackerOrders = combat.attackerOrders
    ?.filter((entry) => entry.blocker !== oid)
    .map((entry) => ({
      ...entry,
      attackers: entry.attackers.filter((attacker) => attacker !== oid),
    }))
    .filter((entry) => entry.attackers.length > 1);
  return withState(trace, {
    ...trace.state,
    combat: {
      ...combat,
      attacks,
      blocks,
      ...(attackerOrders === undefined ? {} : { attackerOrders }),
    },
  });
}

export const wave20aDkaEffectsExecution = {
  selfDamageEqualToPower: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const target = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (target === null || !isOnBattlefield(ctx.trace.state, target)) return ctx.trace;
      const amount = powerOf(ctx.trace.state, target);
      if (amount <= 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        makeDamageInstance(ctx.trace.state, target, { kind: 'permanent', oid: target }, amount),
      ]);
    },
  },

  discardHandThenDrawThatMany: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const hand = [...ctx.trace.state.players[ctx.controller].hand];
      if (hand.length === 0) return ctx.trace;
      const afterDiscard = discardFromHand(ctx.trace, ctx.controller, hand, {
        sourceOid: ctx.sourceOid,
        controller: ctx.controller,
      });
      return drawCards(afterDiscard, ctx.controller, hand.length);
    },
  },

  returnRandomCardFromGraveyardToHand: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const graveyard = ctx.trace.state.players[ctx.controller].graveyard;
      const candidates = selectPrintedByCardFilter(ctx.trace.state, graveyard, effect.filter);
      if (candidates.length === 0) return ctx.trace;
      const [index, rng] = nextBelow(ctx.trace.state.rng, candidates.length);
      const chosen = candidates[index];
      if (chosen === undefined) return ctx.trace;
      const advanced = withState(ctx.trace, { ...ctx.trace.state, rng });
      return moveObject(advanced, chosen, 'hand');
    },
  },

  removeFromCombat: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const target = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (target === null || !isOnBattlefield(ctx.trace.state, target)) return ctx.trace;
      return removeCreatureFromCombat(ctx.trace, target);
    },
  },

  revealTopIfMatchingRemoveFromCombat: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library[0];
      if (top === undefined) return ctx.trace;
      let current = revealTopCards(ctx.trace, ctx.controller, 1);
      const matched = selectPrintedByCardFilter(current.state, [top], effect.filter).length === 1;
      if (matched) {
        const attacker = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
        if (attacker !== null && isOnBattlefield(current.state, attacker)) {
          current = removeCreatureFromCombat(current, attacker);
        }
      }
      return tryObject(current.state, top)?.zone === 'library'
        ? putOnLibrary(current, top, 'bottom')
        : current;
    },
  },

  exileControlledNonlandsReturnAtNextEndStep: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const targetPlayer = ctx.target.player;
      const toExile = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === targetPlayer && !hasCardType(ctx.trace.state, oid, 'land'),
      );
      if (toExile.length === 0) return ctx.trace;
      const sourceCard = ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      let current = ctx.trace;
      const exiled: { readonly oid: ObjectId; readonly incarnation: number }[] = [];
      for (const oid of toExile) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined || obj.zone !== 'battlefield') continue;
        const isToken = obj.token;
        current = moveObject(current, oid, 'exile');
        if (!isToken) {
          const movedObj = tryObject(current.state, oid);
          if (movedObj !== undefined && movedObj.zone === 'exile') {
            exiled.push({ oid, incarnation: movedObj.incarnation ?? 0 });
          }
        }
      }
      if (sourceCard === undefined || exiled.length === 0) return current;
      const dueTurn =
        current.state.turn.step === 'end' || current.state.turn.step === 'cleanup'
          ? current.state.turn.number + 1
          : current.state.turn.number;
      for (const entry of exiled) {
        const id = current.state.nextId;
        const delayed = {
          id,
          sourceOid: ctx.sourceOid,
          sourceCard,
          sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
          controller: ctx.controller,
          targetOid: entry.oid,
          targetIncarnation: entry.incarnation,
          dueTurn,
          from: 'exile' as const,
          destination: 'battlefield' as const,
          tapped: false,
          under: 'owner' as const,
        };
        current = withState(current, {
          ...current.state,
          nextId: id + 1,
          delayedZoneChanges: [...(current.state.delayedZoneChanges ?? []), delayed],
        });
        current = emit(current, {
          type: 'delayedZoneChangeScheduled',
          id,
          source: ctx.sourceOid,
          target: entry.oid,
          targetIncarnation: entry.incarnation,
          dueTurn,
        });
      }
      return current;
    },
  },

  returnAllMatchingFromGraveyardTapped: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const graveyard = ctx.trace.state.players[ctx.controller].graveyard;
      const candidates = selectPrintedByCardFilter(ctx.trace.state, graveyard, effect.filter);
      let current =
        candidates.length > 0
          ? moveObjectsToBattlefieldSimultaneously(
              ctx.trace,
              candidates.map((oid) => ({ oid, entry: { controller: ctx.controller, tapped: true } })),
            )
          : ctx.trace;
      if (effect.thenDestroySubtype !== undefined) {
        const subtype = effect.thenDestroySubtype;
        const toDestroy = current.state.battlefield.filter((oid) => hasSubtype(current.state, oid, subtype));
        if (toDestroy.length > 0) {
          current = destroyPermanents(
            current,
            toDestroy.map((oid) => ({ oid, reason: 'destroyEffect' as const, canRegenerate: true })),
          );
        }
      }
      return current;
    },
  },

  creatureBrawlWithControllerOthers: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const target = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (target === null || !isOnBattlefield(ctx.trace.state, target)) return ctx.trace;
      const targetController = controllerOf(ctx.trace.state, target);
      const others = ctx.trace.state.battlefield.filter(
        (oid) =>
          oid !== target &&
          controllerOf(ctx.trace.state, oid) === targetController &&
          hasCardType(ctx.trace.state, oid, 'creature'),
      );
      if (others.length === 0) return ctx.trace;
      let current = ctx.trace;
      const targetPower = powerOf(current.state, target);
      if (targetPower > 0) {
        current = applyDamage(
          current,
          others.map((oid) =>
            makeDamageInstance(current.state, target, { kind: 'permanent', oid }, targetPower),
          ),
        );
      }
      const retaliations = others
        .filter((oid) => isOnBattlefield(current.state, oid))
        .map((oid) => ({ oid, amount: powerOf(current.state, oid) }))
        .filter((entry) => entry.amount > 0);
      if (retaliations.length > 0 && isOnBattlefield(current.state, target)) {
        current = applyDamage(
          current,
          retaliations.map((entry) =>
            makeDamageInstance(current.state, entry.oid, { kind: 'permanent', oid: target }, entry.amount),
          ),
        );
      }
      return current;
    },
  },

  dealDamageToAttackedPlayerOrPlaneswalker: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const attacker = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (attacker === null) return ctx.trace;
      const attack = ctx.trace.state.combat.attacks.find((entry) => entry.oid === attacker);
      if (attack === undefined) return ctx.trace;
      const damageTarget =
        attack.defender === 0 || attack.defender === 1
          ? ({ kind: 'player', player: attack.defender } as const)
          : ({ kind: 'permanent', oid: attack.defender.oid } as const);
      if (damageTarget.kind === 'permanent' && !isOnBattlefield(ctx.trace.state, damageTarget.oid)) {
        return ctx.trace;
      }
      return applyDamage(ctx.trace, [
        makeDamageInstance(ctx.trace.state, ctx.sourceOid, damageTarget, effect.amount),
      ]);
    },
  },

  triggeringCreatureDealsTriggeringDamageToController: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const creature = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (creature === null || typeof effect.amount !== 'number' || effect.amount <= 0) return ctx.trace;
      const obj = tryObject(ctx.trace.state, creature);
      if (obj === undefined) return ctx.trace;
      const recipient =
        obj.zone === 'battlefield'
          ? controllerOf(ctx.trace.state, creature)
          : (obj.lastKnownController ?? obj.controller);
      return applyDamage(ctx.trace, [
        makeDamageInstance(ctx.trace.state, creature, { kind: 'player', player: recipient }, effect.amount),
      ]);
    },
  },

  discardOrChooseFromRevealedHandIf: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error(
        'discardOrChooseFromRevealedHandIf must be applied through the interruptible resolution runner',
      );
    },
  },

  lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield must be applied through the interruptible resolution runner',
      );
    },
  },

  dealDamageToEnchantedPlayerPerCurse: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const auraObj = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      const enchantedPlayer = auraObj?.attachedToPlayer;
      if (enchantedPlayer === undefined) return ctx.trace;
      const curseCount = ctx.trace.state.battlefield.filter(
        (oid) =>
          lookupObject(ctx.trace.state.objects, oid)?.attachedToPlayer === enchantedPlayer &&
          hasSubtype(ctx.trace.state, oid, 'Curse'),
      ).length;
      if (curseCount <= 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        makeDamageInstance(
          ctx.trace.state,
          ctx.sourceOid,
          { kind: 'player', player: enchantedPlayer },
          curseCount,
        ),
      ]);
    },
  },

  eachOtherPlayerMayCopyTriggeringSpell: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'eachOtherPlayerMayCopyTriggeringSpell must be applied through the interruptible resolution runner',
      );
    },
  },

  searchLibraryForDistinctCurseAttachToEnchantedPlayer: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'searchLibraryForDistinctCurseAttachToEnchantedPlayer must be applied through the interruptible resolution runner',
      );
    },
  },

  sacrificeSubtypeOrTapAndDamageYou: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'sacrificeSubtypeOrTapAndDamageYou must be applied through the interruptible resolution runner',
      );
    },
  },

  destroyTargetArtifactAndDamageControllerIfPutInGraveyard: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const target = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (target === null || !isOnBattlefield(ctx.trace.state, target)) return ctx.trace;
      const targetController = controllerOf(ctx.trace.state, target);
      const afterDestroy = destroyPermanent(ctx.trace, target, 'destroyEffect', true);
      const putInGraveyard = tryObject(afterDestroy.state, target)?.zone === 'graveyard';
      if (!putInGraveyard) return afterDestroy;
      return applyDamage(afterDestroy, [
        makeDamageInstance(
          afterDestroy.state,
          ctx.sourceOid,
          { kind: 'player', player: targetController },
          effect.damage,
        ),
      ]);
    },
  },

  transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error(
        'transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer must be applied through the interruptible resolution runner',
      );
    },
  },

  triggeringCreatureDealsPowerDamage: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const target = ctx.target;
      if (target === null) return ctx.trace;
      const creatureOid = ctx.referentOid ?? ctx.sourceOid;
      const creatureObj = tryObject(ctx.trace.state, creatureOid);
      const amount =
        creatureObj?.zone === 'battlefield'
          ? powerOf(ctx.trace.state, creatureOid)
          : (ctx.referentPower ?? 0);
      if (amount <= 0) return ctx.trace;
      if (target.kind === 'player') {
        return applyDamage(ctx.trace, [
          makeDamageInstance(ctx.trace.state, creatureOid, { kind: 'player', player: target.player }, amount),
        ]);
      }
      if (target.kind === 'permanent' && isOnBattlefield(ctx.trace.state, target.oid)) {
        return applyDamage(ctx.trace, [
          makeDamageInstance(ctx.trace.state, creatureOid, { kind: 'permanent', oid: target.oid }, amount),
        ]);
      }
      return ctx.trace;
    },
  },

  lookTopRemovedCountersPutOneHandRestBottom: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'lookTopRemovedCountersPutOneHandRestBottom must be applied through the interruptible resolution runner',
      );
    },
  },

  returnLinkedExileToBattlefieldUnderOwnersControl: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const refs = ctx.sourceLinkedExile ?? source?.lastKnownLinkedExile ?? source?.linkedExile ?? [];
      const toReturn = refs.flatMap((ref) => {
        const obj = tryObject(ctx.trace.state, ref.oid);
        if (obj?.zone !== 'exile' || obj.linkedExileId !== ref.linkId || obj.token) return [];
        if (effect.creaturesOnly === true && !printedCardTypes(obj.card).includes('creature')) return [];
        return [{ oid: ref.oid, entry: { controller: obj.owner } }];
      });
      if (toReturn.length === 0) return ctx.trace;
      return moveObjectsToBattlefieldSimultaneously(ctx.trace, toReturn);
    },
  },

  sacrificeNontokenCreatureCreateTokensEqualToToughness: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'sacrificeNontokenCreatureCreateTokensEqualToToughness must be applied through the interruptible resolution runner',
      );
    },
  },

  destroyUpToTargetCreaturesOrOtherPlaneswalkersReturnUnderYourControl: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targets = (ctx.multiTarget ?? []).flatMap((t) =>
        t.kind === 'permanent' && isOnBattlefield(ctx.trace.state, t.oid) ? [t.oid] : [],
      );
      if (targets.length === 0) return ctx.trace;
      const afterDestroy = destroyPermanents(
        ctx.trace,
        targets.map((oid) => ({ oid, reason: 'destroyEffect' as const, canRegenerate: true })),
      );
      const toReturn = targets.filter((oid) => {
        const obj = tryObject(afterDestroy.state, oid);
        return obj?.zone === 'graveyard' && !obj.token;
      });
      if (toReturn.length === 0) return afterDestroy;
      return moveObjectsToBattlefieldSimultaneously(
        afterDestroy,
        toReturn.map((oid) => ({ oid, entry: { controller: ctx.controller } })),
      );
    },
  },

  counterSpellMayCastSharingCardTypeFromHandFree: {
    recheck: 'spellOnStack',
    apply: () => {
      throw new Error(
        'counterSpellMayCastSharingCardTypeFromHandFree must be applied through the interruptible resolution runner',
      );
    },
  },

  triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled must be applied through the interruptible resolution runner',
      );
    },
  },

  mayCastTargetGraveyardCreatureGainActivatedAbilitiesThisTurn: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'card' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj === undefined || obj.zone !== 'graveyard' || obj.card.kind !== 'creature') return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        objects: withObjects(ctx.trace.state.objects, {
          [targetOid]: {
            ...obj,
            graveyardCastPermission: {
              player: ctx.controller,
              turn: ctx.trace.state.turn.number,
              grantActivatedAbilitiesTo: ctx.sourceOid,
            },
          },
        }),
      });
    },
  },

  exileTargetGraveyardCreatureCreateTokenCopyWithSubtypeExileAtEndStep: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = ctx.target?.kind === 'card' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj === undefined || obj.zone !== 'graveyard' || obj.card.kind !== 'creature') return ctx.trace;
      const exiled = moveObject(ctx.trace, targetOid, 'exile');
      if (tryObject(exiled.state, targetOid)?.zone !== 'exile') return exiled;
      const copiedCard = {
        ...obj.card,
        subtypes: obj.card.subtypes.includes(effect.addedSubtype)
          ? obj.card.subtypes
          : [...obj.card.subtypes, effect.addedSubtype],
      };
      const beforeIds = new Set(exiled.state.battlefield);
      const created = createCopiedToken(exiled, ctx.controller, copiedCard);
      const tokenOid = created.state.battlefield.find((oid) => !beforeIds.has(oid));
      if (tokenOid === undefined) return created;
      const tokenObj = tryObject(created.state, tokenOid);
      const incarnation = tokenObj?.incarnation ?? 0;
      const id = created.state.nextId;
      const dueTurn =
        created.state.turn.step === 'end' || created.state.turn.step === 'cleanup'
          ? created.state.turn.number + 1
          : created.state.turn.number;
      const delayed = {
        id,
        sourceOid: ctx.sourceOid,
        sourceCard: ctx.sourceCard ?? copiedCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
        targetOid: tokenOid,
        targetIncarnation: incarnation,
        dueTurn,
        from: 'battlefield' as const,
        destination: 'exile' as const,
        tapped: false as const,
        under: 'owner' as const,
        when: 'nextEndStep' as const,
      };
      const scheduled = withState(created, {
        ...created.state,
        nextId: id + 1,
        delayedZoneChanges: [...(created.state.delayedZoneChanges ?? []), delayed],
      });
      return emit(scheduled, {
        type: 'delayedZoneChangeScheduled',
        id,
        source: ctx.sourceOid,
        target: tokenOid,
        targetIncarnation: incarnation,
        dueTurn,
      });
    },
  },
} satisfies {
  readonly selfDamageEqualToPower: EffectExecution<'selfDamageEqualToPower'>;
  readonly discardHandThenDrawThatMany: EffectExecution<'discardHandThenDrawThatMany'>;
  readonly returnRandomCardFromGraveyardToHand: EffectExecution<'returnRandomCardFromGraveyardToHand'>;
  readonly removeFromCombat: EffectExecution<'removeFromCombat'>;
  readonly revealTopIfMatchingRemoveFromCombat: EffectExecution<'revealTopIfMatchingRemoveFromCombat'>;
  readonly exileControlledNonlandsReturnAtNextEndStep: EffectExecution<'exileControlledNonlandsReturnAtNextEndStep'>;
  readonly returnAllMatchingFromGraveyardTapped: EffectExecution<'returnAllMatchingFromGraveyardTapped'>;
  readonly creatureBrawlWithControllerOthers: EffectExecution<'creatureBrawlWithControllerOthers'>;
  readonly dealDamageToAttackedPlayerOrPlaneswalker: EffectExecution<'dealDamageToAttackedPlayerOrPlaneswalker'>;
  readonly triggeringCreatureDealsTriggeringDamageToController: EffectExecution<'triggeringCreatureDealsTriggeringDamageToController'>;
  readonly discardOrChooseFromRevealedHandIf: EffectExecution<'discardOrChooseFromRevealedHandIf'>;
  readonly lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield: EffectExecution<'lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield'>;
  readonly dealDamageToEnchantedPlayerPerCurse: EffectExecution<'dealDamageToEnchantedPlayerPerCurse'>;
  readonly eachOtherPlayerMayCopyTriggeringSpell: EffectExecution<'eachOtherPlayerMayCopyTriggeringSpell'>;
  readonly searchLibraryForDistinctCurseAttachToEnchantedPlayer: EffectExecution<'searchLibraryForDistinctCurseAttachToEnchantedPlayer'>;
  readonly sacrificeSubtypeOrTapAndDamageYou: EffectExecution<'sacrificeSubtypeOrTapAndDamageYou'>;
  readonly destroyTargetArtifactAndDamageControllerIfPutInGraveyard: EffectExecution<'destroyTargetArtifactAndDamageControllerIfPutInGraveyard'>;
  readonly transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer: EffectExecution<'transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer'>;
  readonly triggeringCreatureDealsPowerDamage: EffectExecution<'triggeringCreatureDealsPowerDamage'>;
  readonly lookTopRemovedCountersPutOneHandRestBottom: EffectExecution<'lookTopRemovedCountersPutOneHandRestBottom'>;
  readonly returnLinkedExileToBattlefieldUnderOwnersControl: EffectExecution<'returnLinkedExileToBattlefieldUnderOwnersControl'>;
  readonly sacrificeNontokenCreatureCreateTokensEqualToToughness: EffectExecution<'sacrificeNontokenCreatureCreateTokensEqualToToughness'>;
  readonly destroyUpToTargetCreaturesOrOtherPlaneswalkersReturnUnderYourControl: EffectExecution<'destroyUpToTargetCreaturesOrOtherPlaneswalkersReturnUnderYourControl'>;
  readonly counterSpellMayCastSharingCardTypeFromHandFree: EffectExecution<'counterSpellMayCastSharingCardTypeFromHandFree'>;
  readonly triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled: EffectExecution<'triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled'>;
  readonly mayCastTargetGraveyardCreatureGainActivatedAbilitiesThisTurn: EffectExecution<'mayCastTargetGraveyardCreatureGainActivatedAbilitiesThisTurn'>;
  readonly exileTargetGraveyardCreatureCreateTokenCopyWithSubtypeExileAtEndStep: EffectExecution<'exileTargetGraveyardCreatureCreateTokenCopyWithSubtypeExileAtEndStep'>;
};
