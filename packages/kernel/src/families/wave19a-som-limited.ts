/**
 * Wave 19A kernel effect executions covering Scars of Mirrodin Limited mechanics.
 * Imports `../effects` for types only to preserve the family registry's cycle freedom.
 */
import { manaValue, printedCardTypes, type Card, type CardKind } from '@mtg/dsl';
import { attachedSources, attachEquipmentByEffect, unattachFromHost } from '../attach';
import { counterCount, objectFilter, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { opponentOf, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf, hasCardType, hasKeyword, isCreatureObject } from '../layers';
import { executePayment, planPayment } from '../mana';
import { staticPlayerRuleApplies } from '../player-rules';
import { linkExileToSource } from '../source-linked-exile';
import { copiableCardOf } from '../state';
import { emit, putObject, updatePlayer, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  millCards,
  moveObject,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

function cardMatchesFilter(
  card: Card,
  cardTypes?: readonly CardKind[],
  excludeCardTypes?: readonly CardKind[],
): boolean {
  const types = printedCardTypes(card);
  if (cardTypes !== undefined && cardTypes.length > 0 && !cardTypes.some((t) => types.includes(t)))
    return false;
  if (excludeCardTypes !== undefined && excludeCardTypes.some((t) => types.includes(t))) return false;
  return true;
}

function addContinuous(trace: Trace, effect: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, effect],
  });
}

function controlsThreeArtifacts(trace: Trace, player: PlayerId): boolean {
  let count = 0;
  for (const oid of trace.state.battlefield) {
    if (controllerOf(trace.state, oid) === player && hasCardType(trace.state, oid, 'artifact')) {
      count += 1;
      if (count >= 3) return true;
    }
  }
  return false;
}

function reduceLifeDirect(trace: Trace, player: PlayerId, amount: number): Trace {
  if (amount <= 0) return trace;
  if (staticPlayerRuleApplies(trace.state, player, 'lifeTotalCantChange')) return trace;
  const state = updatePlayer(trace.state, player, (seat) => ({ ...seat, life: seat.life - amount }));
  return emit(withState(trace, state), {
    type: 'lifeChanged',
    player,
    delta: -amount,
    life: state.players[player].life,
    reason: 'lifeLoss',
  });
}

function dealNoncombatDamage(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  amount: number,
  recipient:
    | { readonly kind: 'player'; readonly player: PlayerId }
    | { readonly kind: 'permanent'; readonly oid: ObjectId },
): Trace {
  if (amount <= 0) return trace;
  const obj = tryObject(trace.state, sourceOid);
  return applyDamage(trace, [
    {
      sourceOid,
      sourceIncarnation: obj?.incarnation ?? 0,
      controller,
      amount,
      recipient,
      combat: false,
      preventable: true,
      deathtouch: hasKeyword(trace.state, sourceOid, 'deathtouch'),
      lifelink: hasKeyword(trace.state, sourceOid, 'lifelink'),
    },
  ]);
}

function cardManaValue(card: Card): number {
  return card.kind === 'land' ? 0 : manaValue(card.manaCost);
}

function permanentTargetOid(
  target: { readonly kind: string; readonly oid?: ObjectId } | null,
): ObjectId | null {
  return target?.kind === 'permanent' && target.oid !== undefined ? target.oid : null;
}

function playerTargetId(
  target: { readonly kind: string; readonly player?: PlayerId } | null,
  fallback: PlayerId,
): PlayerId {
  return target?.kind === 'player' && target.player !== undefined ? target.player : fallback;
}

export const wave19aSomLimitedExecution = {
  destroyNonlandPermanentsMvXDamagedControllers: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const x = ctx.x ?? 0;
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      const srcInc = src?.incarnation ?? 0;
      const damagedPlayers = new Set(
        (ctx.trace.state.turn.combatDamageDealtPlayersByObject ?? [])
          .filter((e) => e.oid === ctx.sourceOid && e.incarnation === srcInc)
          .map((e) => e.player),
      );
      if (damagedPlayers.size === 0) return ctx.trace;
      const victims = ctx.trace.state.battlefield.filter((oid) => {
        if (!damagedPlayers.has(controllerOf(ctx.trace.state, oid))) return false;
        if (hasCardType(ctx.trace.state, oid, 'land')) return false;
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && cardManaValue(copiableCardOf(obj)) === x;
      });
      return victims.length === 0
        ? ctx.trace
        : destroyPermanents(
            ctx.trace,
            victims.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
          );
    },
  },
  destroyNonlandPermanentsMvEqualsSourceCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      const count = src === undefined ? 0 : counterCount(src.counters, effect.counter);
      const victims = ctx.trace.state.battlefield.filter((oid) => {
        if (hasCardType(ctx.trace.state, oid, 'land')) return false;
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && cardManaValue(copiableCardOf(obj)) === count;
      });
      return victims.length === 0
        ? ctx.trace
        : destroyPermanents(
            ctx.trace,
            victims.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
          );
    },
  },
  destroyAllOtherPermanentsExcept: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const victims = ctx.trace.state.battlefield.filter((oid) => {
        if (oid === ctx.sourceOid) return false;
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined) return false;
        if (effect.excludeTokens && obj.token) return false;
        const types = characteristicsOf(ctx.trace.state, oid).cardTypes;
        return !effect.excludeCardTypes.some((t) => types.includes(t));
      });
      return victims.length === 0
        ? ctx.trace
        : destroyPermanents(
            ctx.trace,
            victims.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
          );
    },
  },
  destroyAllTappedCreatures: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const victims = ctx.trace.state.battlefield.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && obj.tapped && isCreatureObject(ctx.trace.state, oid);
      });
      return victims.length === 0
        ? ctx.trace
        : destroyPermanents(
            ctx.trace,
            victims.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
          );
    },
  },
  targetPlayerSacrificesAttackingCreatures: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const targetPlayer = playerTargetId(ctx.target, opponentOf(ctx.controller));
      const needed =
        effect.metalcraftCount !== undefined && controlsThreeArtifacts(ctx.trace, ctx.controller)
          ? effect.metalcraftCount
          : effect.count;
      const attacking = ctx.trace.state.combat.attacks
        .map((a) => a.oid)
        .filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === targetPlayer && isCreatureObject(ctx.trace.state, oid),
        )
        .slice(0, needed);
      return attacking.reduce((cur, oid) => sacrificePermanent(cur, oid, targetPlayer), ctx.trace);
    },
  },
  tapTargetsAndUnattachEquipment: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const targets = (ctx.multiTarget ?? (ctx.target ? [ctx.target] : []))
        .map((t) => (t.kind === 'permanent' ? t.oid : null))
        .filter((oid): oid is ObjectId => oid !== null);
      let current = ctx.trace;
      for (const oid of targets) {
        current = tapObject(current, oid);
        current = unattachFromHost(current, oid);
      }
      return current;
    },
  },
  exileUntilNextEndStep: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const targetOid =
        effect.target.kind === 'selfCreature' ? ctx.sourceOid : permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, targetOid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      const returnController = effect.returnController === 'owner' ? targetObj.owner : ctx.controller;
      const moved = moveObject(ctx.trace, targetOid, 'exile');
      const exiled = tryObject(moved.state, targetOid);
      if (exiled?.zone !== 'exile' || exiled.token) return moved;
      const linkId = moved.state.nextLinkedExileId ?? 0;
      const stateWithLink = {
        ...putObject(moved.state, { ...exiled, linkedExileId: linkId }),
        nextLinkedExileId: linkId + 1,
        delayedEndStepReturns: [
          ...(moved.state.delayedEndStepReturns ?? []),
          { oid: targetOid, linkId, controller: returnController },
        ],
      };
      return withState(moved, stateWithLink);
    },
  },
  sacrificeSelfUnlessBounceControlled: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const candidate = ctx.trace.state.battlefield.find(
        (oid) =>
          oid !== ctx.sourceOid &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, effect.cardType),
      );
      if (candidate !== undefined) return moveObject(ctx.trace, candidate, 'hand');
      const self = tryObject(ctx.trace.state, ctx.sourceOid);
      return self?.zone === 'battlefield'
        ? sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller)
        : ctx.trace;
    },
  },
  sacrificeSelfUnlessDiscardCard: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const hand = ctx.trace.state.players[ctx.controller].hand;
      if (hand.length > 0) return moveObject(ctx.trace, hand[0]!, 'graveyard');
      const self = tryObject(ctx.trace.state, ctx.sourceOid);
      return self?.zone === 'battlefield'
        ? sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller)
        : ctx.trace;
    },
  },
  createTokensForEachAttachedEquipment: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const count = attachedSources(ctx.trace.state, ctx.sourceOid).filter((oid) =>
        characteristicsOf(ctx.trace.state, oid).subtypes.includes('Equipment'),
      ).length;
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        current = createToken(current, ctx.controller, {
          name: effect.subtype,
          power: effect.power,
          toughness: effect.toughness,
          colors: [effect.color],
          subtypes: [effect.subtype],
          keywords: [],
        });
      }
      return current;
    },
  },
  preventAllDamageDealtByTargets: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const targets = (ctx.multiTarget ?? (ctx.target ? [ctx.target] : []))
        .map((t) => (t.kind === 'permanent' ? t.oid : null))
        .filter((oid): oid is ObjectId => oid !== null);
      const entries = targets.flatMap((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj?.zone === 'battlefield' ? [{ oid, incarnation: obj.incarnation ?? 0 }] : [];
      });
      if (entries.length === 0) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          preventDamageFromCreaturesThisTurn: [
            ...(ctx.trace.state.turn.preventDamageFromCreaturesThisTurn ?? []),
            ...entries,
          ],
        },
      });
    },
  },
  preventAllDamageFromChosenSourceToYou: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const threat = ctx.trace.state.battlefield.find(
        (oid) => controllerOf(ctx.trace.state, oid) === opp && isCreatureObject(ctx.trace.state, oid),
      );
      if (threat === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, threat);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          preventDamageFromSourceToPlayerThisTurn: [
            ...(ctx.trace.state.turn.preventDamageFromSourceToPlayerThisTurn ?? []),
            { sourceOid: threat, sourceIncarnation: obj?.incarnation ?? 0, player: ctx.controller },
          ],
        },
      });
    },
  },
  payXToGainXLife: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let paid = 0;
      let current = ctx.trace;
      while (paid < 10) {
        const plan = planPayment(current.state, ctx.controller, {
          generic: 1,
          W: 0,
          U: 0,
          B: 0,
          R: 0,
          G: 0,
          hasX: false,
        });
        if (plan === null) break;
        current = executePayment(
          current,
          ctx.controller,
          { generic: 1, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
          plan,
        );
        paid += 1;
      }
      return paid > 0 ? gainLife(current, ctx.controller, paid, false) : current;
    },
  },
  payManaToDealDamage: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const plan = planPayment(ctx.trace.state, ctx.controller, effect.manaCost);
      if (plan === null) return ctx.trace;
      const paid = executePayment(ctx.trace, ctx.controller, effect.manaCost, plan);
      const recipient =
        ctx.target?.kind === 'player'
          ? ({ kind: 'player', player: ctx.target.player } as const)
          : ctx.target?.kind === 'permanent'
            ? ({ kind: 'permanent', oid: ctx.target.oid } as const)
            : ({ kind: 'player', player: opponentOf(ctx.controller) } as const);
      return dealNoncombatDamage(paid, ctx.sourceOid, ctx.controller, effect.amount, recipient);
    },
  },
  returnTriggeringPermanentToOwnersHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target) ?? ctx.referentOid ?? null;
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      return obj?.zone === 'battlefield' ? moveObject(ctx.trace, oid, 'hand') : ctx.trace;
    },
  },
  loseLifeUnlessDiscard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const opp = playerTargetId(ctx.target, opponentOf(ctx.controller));
      const hand = ctx.trace.state.players[opp].hand;
      if (hand.length > 0 && ctx.trace.state.players[opp].life <= effect.amount + 3) {
        return moveObject(ctx.trace, hand[0]!, 'graveyard');
      }
      return reduceLifeDirect(ctx.trace, opp, effect.amount);
    },
  },
  addCardTypeUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const id = `wave19a-add-type-${String(ctx.trace.state.nextId)}`;
      return addContinuous(ctx.trace, {
        id,
        kind: 'typeChange',
        layer: '4',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [oid] }),
        enabledWhile: null,
        addTypes: [effect.cardType],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      });
    },
  },
  grantProtectionFromCardTypeUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const id = `wave19a-prot-type-${String(ctx.trace.state.nextId)}`;
      return addContinuous(ctx.trace, {
        id,
        kind: 'abilityChange',
        layer: '6',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [oid] }),
        enabledWhile: null,
        addKeywords: [],
        addKeywordAbilities: [
          { kind: 'protection', quality: { kind: 'cardType', cardType: effect.cardType } },
        ],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
        removeKeywords: [],
        removeKeywordAbilities: [],
      });
    },
  },
  creatureDealsPowerDamageToTargetWithKeyword: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const slots = ctx.multiTarget ?? [];
      const attacker = slots[0]?.kind === 'permanent' ? slots[0].oid : permanentTargetOid(ctx.target);
      const defender = slots[1]?.kind === 'permanent' ? slots[1].oid : null;
      if (attacker === null || defender === null) return ctx.trace;
      if (
        !isCreatureObject(ctx.trace.state, attacker) ||
        !hasKeyword(ctx.trace.state, defender, effect.keyword)
      ) {
        return ctx.trace;
      }
      const power = characteristicsOf(ctx.trace.state, attacker).power;
      return dealNoncombatDamage(ctx.trace, attacker, controllerOf(ctx.trace.state, attacker), power, {
        kind: 'permanent',
        oid: defender,
      });
    },
  },
  dealDamageToTwoDistinctTargets: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const slots = ctx.multiTarget ?? (ctx.target ? [ctx.target] : []);
      let current = ctx.trace;
      if (slots[0]) {
        const recipient =
          slots[0].kind === 'player'
            ? ({ kind: 'player', player: slots[0].player } as const)
            : ({ kind: 'permanent', oid: slots[0].oid } as const);
        current = dealNoncombatDamage(current, ctx.sourceOid, ctx.controller, effect.firstAmount, recipient);
      }
      if (slots[1]) {
        const recipient =
          slots[1].kind === 'player'
            ? ({ kind: 'player', player: slots[1].player } as const)
            : ({ kind: 'permanent', oid: slots[1].oid } as const);
        current = dealNoncombatDamage(current, ctx.sourceOid, ctx.controller, effect.secondAmount, recipient);
      }
      return current;
    },
  },
  destroyLandAndDamageController: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const landController = controllerOf(ctx.trace.state, oid);
      const destroyed = destroyPermanent(ctx.trace, oid, 'destroyEffect');
      return dealNoncombatDamage(destroyed, ctx.sourceOid, ctx.controller, effect.amount, {
        kind: 'player',
        player: landController,
      });
    },
  },
  destroyArtifactAndPumpSelfByManaValue: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      const mv = obj === undefined ? 0 : cardManaValue(copiableCardOf(obj));
      const destroyed = destroyPermanent(ctx.trace, oid, 'destroyEffect');
      if (mv <= 0) return destroyed;
      const id = `wave19a-artifact-pump-${String(destroyed.state.nextId)}`;
      return addContinuous(destroyed, {
        id,
        kind: 'ptMod',
        layer: '7c',
        timestamp: destroyed.state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [ctx.sourceOid] }),
        enabledWhile: null,
        power: mv,
        toughness: 0,
      });
    },
  },
  returnCardTypeFromGraveyardAndGainManaValueLife: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const oid =
        permanentTargetOid(ctx.target) ??
        ctx.trace.state.players[ctx.controller].graveyard.find((id) => {
          const obj = tryObject(ctx.trace.state, id);
          return obj !== undefined && printedCardTypes(copiableCardOf(obj)).includes(effect.cardType);
        }) ??
        null;
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      const mv = obj === undefined ? 0 : cardManaValue(copiableCardOf(obj));
      const moved = moveObject(ctx.trace, oid, 'hand');
      return mv > 0 ? gainLife(moved, ctx.controller, mv, false) : moved;
    },
  },
  destroyCreatureControllerLosesLifeCreaturesDiedThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const victimController = controllerOf(ctx.trace.state, oid);
      const destroyed = destroyPermanent(ctx.trace, oid, 'destroyEffect');
      const diedCount = destroyed.state.turn.battlefieldToGraveyardThisTurn.filter((entry) => {
        const o = tryObject(destroyed.state, entry.oid);
        return o !== undefined && printedCardTypes(copiableCardOf(o)).includes('creature');
      }).length;
      return reduceLifeDirect(destroyed, victimController, diedCount);
    },
  },
  eachOpponentLosesXLifeYouGainLifeLost: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const x = ctx.x ?? 0;
      if (x <= 0) return ctx.trace;
      const opp = opponentOf(ctx.controller);
      const before = ctx.trace.state.players[opp].life;
      const afterLoss = reduceLifeDirect(ctx.trace, opp, x);
      const lost = Math.max(0, before - afterLoss.state.players[opp].life);
      return lost > 0 ? gainLife(afterLoss, ctx.controller, lost, false) : afterLoss;
    },
  },
  discardCardReturnSelfIfLand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const targetPlayer = playerTargetId(ctx.target, opponentOf(ctx.controller));
      const hand = ctx.trace.state.players[targetPlayer].hand;
      if (hand.length === 0) return ctx.trace;
      const cardOid = hand[0]!;
      const card = copiableCardOf(tryObject(ctx.trace.state, cardOid)!);
      const discarded = moveObject(ctx.trace, cardOid, 'graveyard');
      if (printedCardTypes(card).includes('land')) {
        const self = tryObject(discarded.state, ctx.sourceOid);
        if (self !== undefined && (self.zone === 'stack' || self.zone === 'graveyard')) {
          return moveObject(discarded, ctx.sourceOid, 'hand');
        }
      }
      return discarded;
    },
  },
  revealTopDealMvDamageAndReturnIfLand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opp = playerTargetId(ctx.target, opponentOf(ctx.controller));
      const topOid = ctx.trace.state.players[opp].library[0];
      if (topOid === undefined) return ctx.trace;
      const topCard = copiableCardOf(tryObject(ctx.trace.state, topOid)!);
      const mv = cardManaValue(topCard);
      let current = ctx.trace;
      if (mv > 0) {
        current = dealNoncombatDamage(current, ctx.sourceOid, ctx.controller, mv, {
          kind: 'player',
          player: opp,
        });
        const oppCreatures = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
        );
        for (const oid of oppCreatures) {
          current = dealNoncombatDamage(current, ctx.sourceOid, ctx.controller, mv, {
            kind: 'permanent',
            oid,
          });
        }
      }
      if (printedCardTypes(topCard).includes('land')) {
        const self = tryObject(current.state, ctx.sourceOid);
        if (self !== undefined && (self.zone === 'stack' || self.zone === 'graveyard')) {
          return moveObject(current, ctx.sourceOid, 'hand');
        }
      }
      return current;
    },
  },
  eachPlayerShufflesHandDrawsSameMetalcraftDamage: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      for (const seat of [0, 1] as const) {
        const hand = [...current.state.players[seat].hand];
        for (const oid of hand) {
          current = moveObject(current, oid, 'library');
        }
        current = shuffleLibrary(current, seat);
        if (hand.length > 0) {
          current = drawCards(current, seat, hand.length);
        }
      }
      if (controlsThreeArtifacts(current, ctx.controller)) {
        const opp = opponentOf(ctx.controller);
        const drawn = current.state.turn.cardsDrawnThisTurn?.[opp] ?? 0;
        if (drawn > 0) {
          current = dealNoncombatDamage(current, ctx.sourceOid, ctx.controller, drawn, {
            kind: 'player',
            player: opp,
          });
        }
      }
      return current;
    },
  },
  sacrificeTargetThenRevealUntilPutOntoBattlefield: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null) return ctx.trace;
      const targetController = controllerOf(ctx.trace.state, targetOid);
      let current = sacrificePermanent(ctx.trace, targetOid, targetController);
      const lib = current.state.players[targetController].library;
      let found: ObjectId | undefined;
      for (const oid of lib) {
        const obj = tryObject(current.state, oid);
        if (obj !== undefined && printedCardTypes(copiableCardOf(obj)).includes(effect.cardType)) {
          found = oid;
          break;
        }
      }
      if (found !== undefined) {
        current = moveObject(current, found, 'battlefield', { controller: targetController });
      }
      return shuffleLibrary(current, targetController);
    },
  },
  revealTopXPutPermanentsMvAtMostXRestGraveyard: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const x = ctx.x ?? 0;
      if (x <= 0) return ctx.trace;
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, x);
      let current = ctx.trace;
      for (const oid of top) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        const card = copiableCardOf(obj);
        const types = printedCardTypes(card);
        const isPermanent = types.some(
          (t) =>
            t === 'artifact' ||
            t === 'creature' ||
            t === 'enchantment' ||
            t === 'land' ||
            t === 'planeswalker',
        );
        if (isPermanent && cardManaValue(card) <= x) {
          current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
        } else {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      return current;
    },
  },
  gainControlOfEquipmentAndAttachUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const equipOid = permanentTargetOid(ctx.target);
      if (equipOid === null) return ctx.trace;
      const id = `wave19a-steal-equip-${String(ctx.trace.state.nextId)}`;
      let current = addContinuous(ctx.trace, {
        id,
        kind: 'control',
        layer: '2',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [equipOid] }),
        enabledWhile: null,
        controller: ctx.controller,
      });
      if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
        current = attachEquipmentByEffect(current, equipOid, ctx.sourceOid);
      }
      return current;
    },
  },
  tapXUntappedSubtypePumpAndDamage: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const candidates = ctx.trace.state.battlefield.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return (
          obj !== undefined &&
          !obj.tapped &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          characteristicsOf(ctx.trace.state, oid).subtypes.includes(effect.subtype)
        );
      });
      if (candidates.length === 0) return ctx.trace;
      let current = ctx.trace;
      for (const oid of candidates) {
        current = tapObject(current, oid);
      }
      const x = candidates.length;
      const id = `wave19a-tap-subtype-pump-${String(current.state.nextId)}`;
      current = addContinuous(current, {
        id,
        kind: 'ptMod',
        layer: '7c',
        timestamp: current.state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [ctx.sourceOid] }),
        enabledWhile: null,
        power: x,
        toughness: 0,
      });
      return dealNoncombatDamage(current, ctx.sourceOid, ctx.controller, x, {
        kind: 'player',
        player: opponentOf(ctx.controller),
      });
    },
  },
  returnOpponentGraveyardCardMvXTappedAndMillX: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const x = ctx.x ?? 0;
      const opp = opponentOf(ctx.controller);
      const oid =
        permanentTargetOid(ctx.target) ??
        ctx.trace.state.players[opp].graveyard.find((id) => {
          const obj = tryObject(ctx.trace.state, id);
          if (obj === undefined) return false;
          const card = copiableCardOf(obj);
          return cardMatchesFilter(card, effect.cardTypes) && cardManaValue(card) === x;
        }) ??
        null;
      if (oid === null) return ctx.trace;
      const moved = moveObject(ctx.trace, oid, 'battlefield', { controller: ctx.controller, tapped: true });
      return x > 0 ? millCards(moved, opp, x) : moved;
    },
  },
  putCountersOnEachCreatureTargetPlayerControls: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const targetPlayer = playerTargetId(ctx.target, opponentOf(ctx.controller));
      const victims = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === targetPlayer && isCreatureObject(ctx.trace.state, oid),
      );
      return victims.reduce(
        (cur, oid) => placeCounters(cur, oid, effect.counter, effect.count, ctx.controller),
        ctx.trace,
      );
    },
  },
  putCountersOnEachOtherCreature: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const victims = ctx.trace.state.battlefield.filter(
        (oid) => oid !== ctx.sourceOid && isCreatureObject(ctx.trace.state, oid),
      );
      return victims.reduce(
        (cur, oid) => placeCounters(cur, oid, effect.counter, effect.count, ctx.controller),
        ctx.trace,
      );
    },
  },
  putCountersOnAnyNumberControlledLands: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const lands = (ctx.multiTarget ?? [])
        .map((t) => (t.kind === 'permanent' ? t.oid : null))
        .filter(
          (oid): oid is ObjectId => oid !== null && controllerOf(ctx.trace.state, oid) === ctx.controller,
        );
      let current = ctx.trace;
      for (const oid of lands) {
        current = placeCounters(current, oid, effect.counter, effect.count, ctx.controller);
        const typeId = `wave19a-land-anim-type-${String(current.state.nextId)}`;
        current = addContinuous(current, {
          id: typeId,
          kind: 'typeChange',
          layer: '4',
          timestamp: current.state.nextId,
          sourceOid: ctx.sourceOid,
          duration: 'permanent',
          affects: objectFilter({ oids: [oid] }),
          enabledWhile: null,
          addTypes: ['creature'],
          removeTypes: [],
          addSubtypes: [effect.subtype],
          removeAllSubtypes: false,
        });
        const colorId = `wave19a-land-anim-color-${String(current.state.nextId)}`;
        current = addContinuous(current, {
          id: colorId,
          kind: 'colorChange',
          layer: '5',
          timestamp: current.state.nextId,
          sourceOid: ctx.sourceOid,
          duration: 'permanent',
          affects: objectFilter({ oids: [oid] }),
          enabledWhile: null,
          setColors: [effect.color],
          addColors: [],
        });
        const ptId = `wave19a-land-anim-pt-${String(current.state.nextId)}`;
        current = addContinuous(current, {
          id: ptId,
          kind: 'ptSet',
          layer: '7b',
          timestamp: current.state.nextId,
          sourceOid: ctx.sourceOid,
          duration: 'permanent',
          affects: objectFilter({ oids: [oid] }),
          enabledWhile: null,
          power: effect.power,
          toughness: effect.toughness,
        });
      }
      return current;
    },
  },
  becomeArtifactCreatureWithCounterPt: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield') return ctx.trace;
      const count = counterCount(src.counters, effect.counter);
      let current = ctx.trace;
      const typeId = `wave19a-mass-type-${String(current.state.nextId)}`;
      current = addContinuous(current, {
        id: typeId,
        kind: 'typeChange',
        layer: '4',
        timestamp: current.state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [ctx.sourceOid] }),
        enabledWhile: null,
        addTypes: ['artifact', 'creature'],
        removeTypes: [],
        addSubtypes: [effect.subtype],
        removeAllSubtypes: false,
      });
      const ptId = `wave19a-mass-pt-${String(current.state.nextId)}`;
      return addContinuous(current, {
        id: ptId,
        kind: 'ptSet',
        layer: '7b',
        timestamp: current.state.nextId,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [ctx.sourceOid] }),
        enabledWhile: null,
        power: count,
        toughness: count,
      });
    },
  },
  imprintExileCardFromHand: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const candidate = ctx.trace.state.players[ctx.controller].hand.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined) return false;
        return cardMatchesFilter(
          copiableCardOf(obj),
          effect.filter.cardTypes,
          effect.filter.excludeCardTypes,
        );
      });
      if (candidate === undefined) return ctx.trace;
      const moved = moveObject(ctx.trace, candidate, 'exile');
      const src = tryObject(moved.state, ctx.sourceOid);
      return linkExileToSource(moved, ctx.sourceOid, src?.incarnation, [candidate]);
    },
  },
  imprintLookTopExileFaceDownRestBottom: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, effect.count);
      if (top.length === 0) return ctx.trace;
      const chosen =
        top.find((oid) => {
          const obj = tryObject(ctx.trace.state, oid);
          return obj !== undefined && copiableCardOf(obj).kind === 'creature';
        }) ?? top[0]!;
      const moved = moveObject(ctx.trace, chosen, 'exile');
      const exiled = tryObject(moved.state, chosen);
      let current =
        exiled?.zone === 'exile'
          ? withState(moved, putObject(moved.state, { ...exiled, faceDown: true }))
          : moved;
      const src = tryObject(current.state, ctx.sourceOid);
      current = linkExileToSource(current, ctx.sourceOid, src?.incarnation, [chosen]);
      const rest = top.filter((oid) => oid !== chosen);
      const seat = current.state.players[ctx.controller];
      const remainingLib = seat.library.filter((oid) => !rest.includes(oid));
      return withState(
        current,
        updatePlayer(current.state, ctx.controller, (p) => ({ ...p, library: [...remainingLib, ...rest] })),
      );
    },
  },
  turnLinkedExileFaceUpPutIfCreature: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const live = tryObject(ctx.trace.state, ctx.sourceOid);
      const refs = live?.linkedExile ?? live?.lastKnownLinkedExile ?? [];
      let current = ctx.trace;
      for (const ref of refs) {
        const obj = tryObject(current.state, ref.oid);
        if (obj?.zone !== 'exile' || obj.linkedExileId !== ref.linkId) continue;
        const { faceDown: _fd, ...faceUpObj } = obj;
        const faceUp = withState(current, putObject(current.state, faceUpObj));
        current = faceUp;
        if (printedCardTypes(copiableCardOf(obj)).includes('creature')) {
          current = moveObject(current, ref.oid, 'battlefield', { controller: ctx.controller });
        }
      }
      return current;
    },
  },
  imprintExileTriggeringCardReplacingPrevious: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield') return ctx.trace;
      const targetOid = permanentTargetOid(ctx.target) ?? ctx.referentOid ?? null;
      if (targetOid === null) return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, targetOid);
      if (targetObj?.zone !== 'graveyard' || targetObj.token) return ctx.trace;
      let current = ctx.trace;
      for (const prev of src.linkedExile ?? []) {
        const prevObj = tryObject(current.state, prev.oid);
        if (prevObj?.zone === 'exile' && prevObj.linkedExileId === prev.linkId) {
          current = moveObject(current, prev.oid, 'graveyard');
        }
      }
      const clearedSrc = tryObject(current.state, ctx.sourceOid);
      if (clearedSrc !== undefined) {
        current = withState(current, putObject(current.state, { ...clearedSrc, linkedExile: [] }));
      }
      const moved = moveObject(current, targetOid, 'exile');
      const liveSrc = tryObject(moved.state, ctx.sourceOid);
      return linkExileToSource(moved, ctx.sourceOid, liveSrc?.incarnation, [targetOid]);
    },
  },
  createTokenCopyOfLinkedExile: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      const ref = src?.linkedExile?.[0];
      if (ref === undefined) return ctx.trace;
      const exiled = tryObject(ctx.trace.state, ref.oid);
      if (exiled?.zone !== 'exile' || exiled.linkedExileId !== ref.linkId) return ctx.trace;
      const card = copiableCardOf(exiled);
      const before = new Set(ctx.trace.state.battlefield);
      let current = createCopiedToken(ctx.trace, ctx.controller, card);
      const created = current.state.battlefield.find((oid) => !before.has(oid));
      if (created !== undefined && effect.grantHaste) {
        const id = `wave19a-token-haste-${String(current.state.nextId)}`;
        current = addContinuous(current, {
          id,
          kind: 'abilityChange',
          layer: '6',
          timestamp: current.state.nextId,
          sourceOid: ctx.sourceOid,
          duration: 'whileSubjectRemains',
          affects: objectFilter({ oids: [created] }),
          enabledWhile: null,
          addKeywords: ['haste'],
          addKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
          removeKeywords: [],
          removeKeywordAbilities: [],
        });
      }
      if (created !== undefined && effect.exileAtNextEndStep) {
        const tok = tryObject(current.state, created);
        current = withState(current, {
          ...current.state,
          delayedEndStepExiles: [
            ...(current.state.delayedEndStepExiles ?? []),
            { oid: created, incarnation: tok?.incarnation ?? 0 },
          ],
        });
      }
      return current;
    },
  },
  imprintSearchLibraryLand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      if (
        staticPlayerRuleApplies(ctx.trace.state, ctx.controller, 'cantSearchLibraries') &&
        !(ctx.trace.state.turn.playersIgnoringSearchLock ?? []).includes(ctx.controller)
      ) {
        return ctx.trace;
      }
      const landOid = ctx.trace.state.players[ctx.controller].library.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && printedCardTypes(copiableCardOf(obj)).includes('land');
      });
      let current = ctx.trace;
      if (landOid !== undefined) {
        current = moveObject(current, landOid, 'exile');
        const src = tryObject(current.state, ctx.sourceOid);
        current = linkExileToSource(current, ctx.sourceOid, src?.incarnation, [landOid]);
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },
  returnTriggeringCardAndAttachSelfIfPaid: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target) ?? ctx.referentOid ?? null;
      if (targetOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'graveyard' || obj.token) return ctx.trace;
      const plan = planPayment(ctx.trace.state, ctx.controller, effect.manaCost);
      if (plan === null) return ctx.trace;
      const paid = executePayment(ctx.trace, ctx.controller, effect.manaCost, plan);
      const returned = moveObject(paid, targetOid, 'battlefield', { controller: ctx.controller });
      if (
        tryObject(returned.state, ctx.sourceOid)?.zone === 'battlefield' &&
        tryObject(returned.state, targetOid)?.zone === 'battlefield'
      ) {
        return attachEquipmentByEffect(returned, ctx.sourceOid, targetOid);
      }
      return returned;
    },
  },
  sacrificeUnattachedPermanent: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target) ?? ctx.referentOid ?? null;
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      return obj?.zone === 'battlefield'
        ? sacrificePermanent(ctx.trace, oid, controllerOf(ctx.trace.state, oid))
        : ctx.trace;
    },
  },
  copySpellTargetingOnlySingleSubtype: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      // Triggered on stack-cast in triggers/stack; safe no-op if called without a spell referent.
      return ctx.trace;
    },
  },
  tapTargetArtifactLockWhileSourceTapped: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const tapped = tapObject(ctx.trace, oid);
      const targetObj = tryObject(tapped.state, oid);
      const srcObj = tryObject(tapped.state, ctx.sourceOid);
      if (targetObj?.zone !== 'battlefield' || srcObj?.zone !== 'battlefield') return tapped;
      return withState(tapped, {
        ...tapped.state,
        tappedSourceUntapHolds: [
          ...(tapped.state.tappedSourceUntapHolds ?? []),
          {
            oid,
            incarnation: targetObj.incarnation ?? 0,
            sourceOid: ctx.sourceOid,
            sourceIncarnation: srcObj.incarnation ?? 0,
          },
        ],
      });
    },
  },
  untapEachOtherMatchingYouControl: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const targets = ctx.trace.state.battlefield.filter((oid) => {
        if (oid === ctx.sourceOid || controllerOf(ctx.trace.state, oid) !== ctx.controller) return false;
        const traits = characteristicsOf(ctx.trace.state, oid);
        if (effect.cardType !== undefined && !traits.cardTypes.includes(effect.cardType)) return false;
        if (effect.subtype !== undefined && !traits.subtypes.includes(effect.subtype)) return false;
        return true;
      });
      return targets.reduce((cur, oid) => untapObject(cur, oid), ctx.trace);
    },
  },
  counterTargetSpellTargetingControlledPermanent: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const top = ctx.trace.state.stack.at(-1);
      if (top === undefined || top.ability !== undefined) return ctx.trace;
      return moveObject(ctx.trace, top.oid, 'graveyard');
    },
  },
  nameNonlandCardAndExileAllPlayerZones: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const targetPlayer = playerTargetId(ctx.target, opponentOf(ctx.controller));
      const seat = ctx.trace.state.players[targetPlayer];
      const candidate = [...seat.graveyard, ...seat.hand, ...seat.library].find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && !printedCardTypes(copiableCardOf(obj)).includes('land');
      });
      if (candidate === undefined) return shuffleLibrary(ctx.trace, targetPlayer);
      const chosenName = copiableCardOf(tryObject(ctx.trace.state, candidate)!).name;
      const matching = [...seat.graveyard, ...seat.hand, ...seat.library].filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && copiableCardOf(obj).name === chosenName;
      });
      let current = ctx.trace;
      for (const oid of matching) {
        current = moveObject(current, oid, 'exile');
      }
      return shuffleLibrary(current, targetPlayer);
    },
  },
} satisfies {
  readonly destroyNonlandPermanentsMvXDamagedControllers: EffectExecution<'destroyNonlandPermanentsMvXDamagedControllers'>;
  readonly destroyNonlandPermanentsMvEqualsSourceCounters: EffectExecution<'destroyNonlandPermanentsMvEqualsSourceCounters'>;
  readonly destroyAllOtherPermanentsExcept: EffectExecution<'destroyAllOtherPermanentsExcept'>;
  readonly destroyAllTappedCreatures: EffectExecution<'destroyAllTappedCreatures'>;
  readonly targetPlayerSacrificesAttackingCreatures: EffectExecution<'targetPlayerSacrificesAttackingCreatures'>;
  readonly tapTargetsAndUnattachEquipment: EffectExecution<'tapTargetsAndUnattachEquipment'>;
  readonly exileUntilNextEndStep: EffectExecution<'exileUntilNextEndStep'>;
  readonly sacrificeSelfUnlessBounceControlled: EffectExecution<'sacrificeSelfUnlessBounceControlled'>;
  readonly sacrificeSelfUnlessDiscardCard: EffectExecution<'sacrificeSelfUnlessDiscardCard'>;
  readonly createTokensForEachAttachedEquipment: EffectExecution<'createTokensForEachAttachedEquipment'>;
  readonly preventAllDamageDealtByTargets: EffectExecution<'preventAllDamageDealtByTargets'>;
  readonly preventAllDamageFromChosenSourceToYou: EffectExecution<'preventAllDamageFromChosenSourceToYou'>;
  readonly payXToGainXLife: EffectExecution<'payXToGainXLife'>;
  readonly payManaToDealDamage: EffectExecution<'payManaToDealDamage'>;
  readonly returnTriggeringPermanentToOwnersHand: EffectExecution<'returnTriggeringPermanentToOwnersHand'>;
  readonly loseLifeUnlessDiscard: EffectExecution<'loseLifeUnlessDiscard'>;
  readonly addCardTypeUntilEndOfTurn: EffectExecution<'addCardTypeUntilEndOfTurn'>;
  readonly grantProtectionFromCardTypeUntilEndOfTurn: EffectExecution<'grantProtectionFromCardTypeUntilEndOfTurn'>;
  readonly creatureDealsPowerDamageToTargetWithKeyword: EffectExecution<'creatureDealsPowerDamageToTargetWithKeyword'>;
  readonly dealDamageToTwoDistinctTargets: EffectExecution<'dealDamageToTwoDistinctTargets'>;
  readonly destroyLandAndDamageController: EffectExecution<'destroyLandAndDamageController'>;
  readonly destroyArtifactAndPumpSelfByManaValue: EffectExecution<'destroyArtifactAndPumpSelfByManaValue'>;
  readonly returnCardTypeFromGraveyardAndGainManaValueLife: EffectExecution<'returnCardTypeFromGraveyardAndGainManaValueLife'>;
  readonly destroyCreatureControllerLosesLifeCreaturesDiedThisTurn: EffectExecution<'destroyCreatureControllerLosesLifeCreaturesDiedThisTurn'>;
  readonly eachOpponentLosesXLifeYouGainLifeLost: EffectExecution<'eachOpponentLosesXLifeYouGainLifeLost'>;
  readonly discardCardReturnSelfIfLand: EffectExecution<'discardCardReturnSelfIfLand'>;
  readonly revealTopDealMvDamageAndReturnIfLand: EffectExecution<'revealTopDealMvDamageAndReturnIfLand'>;
  readonly eachPlayerShufflesHandDrawsSameMetalcraftDamage: EffectExecution<'eachPlayerShufflesHandDrawsSameMetalcraftDamage'>;
  readonly sacrificeTargetThenRevealUntilPutOntoBattlefield: EffectExecution<'sacrificeTargetThenRevealUntilPutOntoBattlefield'>;
  readonly revealTopXPutPermanentsMvAtMostXRestGraveyard: EffectExecution<'revealTopXPutPermanentsMvAtMostXRestGraveyard'>;
  readonly gainControlOfEquipmentAndAttachUntilEndOfTurn: EffectExecution<'gainControlOfEquipmentAndAttachUntilEndOfTurn'>;
  readonly tapXUntappedSubtypePumpAndDamage: EffectExecution<'tapXUntappedSubtypePumpAndDamage'>;
  readonly returnOpponentGraveyardCardMvXTappedAndMillX: EffectExecution<'returnOpponentGraveyardCardMvXTappedAndMillX'>;
  readonly putCountersOnEachCreatureTargetPlayerControls: EffectExecution<'putCountersOnEachCreatureTargetPlayerControls'>;
  readonly putCountersOnEachOtherCreature: EffectExecution<'putCountersOnEachOtherCreature'>;
  readonly putCountersOnAnyNumberControlledLands: EffectExecution<'putCountersOnAnyNumberControlledLands'>;
  readonly becomeArtifactCreatureWithCounterPt: EffectExecution<'becomeArtifactCreatureWithCounterPt'>;
  readonly imprintExileCardFromHand: EffectExecution<'imprintExileCardFromHand'>;
  readonly imprintLookTopExileFaceDownRestBottom: EffectExecution<'imprintLookTopExileFaceDownRestBottom'>;
  readonly turnLinkedExileFaceUpPutIfCreature: EffectExecution<'turnLinkedExileFaceUpPutIfCreature'>;
  readonly imprintExileTriggeringCardReplacingPrevious: EffectExecution<'imprintExileTriggeringCardReplacingPrevious'>;
  readonly createTokenCopyOfLinkedExile: EffectExecution<'createTokenCopyOfLinkedExile'>;
  readonly imprintSearchLibraryLand: EffectExecution<'imprintSearchLibraryLand'>;
  readonly returnTriggeringCardAndAttachSelfIfPaid: EffectExecution<'returnTriggeringCardAndAttachSelfIfPaid'>;
  readonly sacrificeUnattachedPermanent: EffectExecution<'sacrificeUnattachedPermanent'>;
  readonly copySpellTargetingOnlySingleSubtype: EffectExecution<'copySpellTargetingOnlySingleSubtype'>;
  readonly tapTargetArtifactLockWhileSourceTapped: EffectExecution<'tapTargetArtifactLockWhileSourceTapped'>;
  readonly untapEachOtherMatchingYouControl: EffectExecution<'untapEachOtherMatchingYouControl'>;
  readonly counterTargetSpellTargetingControlledPermanent: EffectExecution<'counterTargetSpellTargetingControlledPermanent'>;
  readonly nameNonlandCardAndExileAllPlayerZones: EffectExecution<'nameNonlandCardAndExileAllPlayerZones'>;
};
