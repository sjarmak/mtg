/**
 * General CR-faithful kernel executions for Commander precon patterns
 * (Elven Empire & Plunder the Graves).
 */
import { cardManaValue, printedCardTypes, type EffectOf } from '@mtg/dsl';
import { placeCounters } from '../counters';
import type { EffectExecution } from '../effects';
import { opponentOf, type ObjectId } from '../ids';
import { controllerOf, hasSubtype, isCreatureObject } from '../layers';
import { loseLife } from '../life';
import { executePayment, planPayment } from '../mana';
import { linkExileToSource } from '../source-linked-exile';
import { apnapOrder } from '../state';
import { putObject, withState } from '../trace';
import { createToken, drawCards, getObject, millCards, moveObject, tryObject } from '../zones';

function cardHasSubtype(
  card: {
    readonly subtypes: readonly string[];
    readonly keywordAbilities?: readonly { readonly kind: string }[] | undefined;
  },
  subtype: string,
): boolean {
  if (card.subtypes.includes(subtype)) return true;
  return card.keywordAbilities?.some((k) => k.kind === 'changeling') === true;
}

export const cmdElvenPlunderExecution = {
  // 1. Pay {X}{X}; distribute X counters among any number of target <Subtypes> (Numa, Joraga Chieftain).
  payXXDistributeCountersAmongSubtype: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'payXXDistributeCountersAmongSubtype'>, ctx) => {
      const recipients = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasSubtype(ctx.trace.state, oid, effect.subtype),
      );
      if (recipients.length === 0) return ctx.trace;
      let paid = 0;
      let current = ctx.trace;
      const twoGeneric = { generic: 2, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } as const;
      while (paid < 10) {
        const plan = planPayment(current.state, ctx.controller, twoGeneric);
        if (plan === null) break;
        current = executePayment(current, ctx.controller, twoGeneric, plan);
        paid += 1;
      }
      if (paid <= 0) return current;
      for (let i = 0; i < paid; i++) {
        const targetOid = recipients[i % recipients.length]!;
        if (tryObject(current.state, targetOid)?.zone !== 'battlefield') continue;
        current = placeCounters(current, targetOid, effect.counter, 1, ctx.controller);
      }
      return current;
    },
  } satisfies EffectExecution<'payXXDistributeCountersAmongSubtype'>,

  // 2. Mill N cards, then return a <cardType> card or <Subtype> card from your graveyard to your hand; if you can't, draw M (Roots of Wisdom).
  millThenReturnCardOrSubtypeFromGraveyardOrDraw: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'millThenReturnCardOrSubtypeFromGraveyardOrDraw'>, ctx) => {
      let current = millCards(ctx.trace, ctx.controller, effect.millCount);
      const matches = current.state.players[ctx.controller].graveyard.filter((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined || obj.token) return false;
        return (
          printedCardTypes(obj.card).includes(effect.cardType) || cardHasSubtype(obj.card, effect.subtype)
        );
      });
      if (matches.length === 0) {
        return drawCards(current, ctx.controller, effect.fallbackDraw);
      }
      const chosen = [...matches].sort((a, b) => {
        const ca = getObject(current.state, a).card;
        const cb = getObject(current.state, b).card;
        const subDiff =
          Number(cardHasSubtype(cb, effect.subtype)) - Number(cardHasSubtype(ca, effect.subtype));
        if (subDiff !== 0) return subDiff;
        return cardManaValue(cb) - cardManaValue(ca) || a.localeCompare(b);
      })[0]!;
      current = moveObject(current, chosen, 'hand');
      return current;
    },
  } satisfies EffectExecution<'millThenReturnCardOrSubtypeFromGraveyardOrDraw'>,

  // 3. Exile the triggering card from its graveyard and link it to this source permanent (Serpent's Soul-Jar).
  exileTriggeringCardLinkedToSource: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'exileTriggeringCardLinkedToSource'>, ctx) => {
      const dyingOid = ctx.triggeringCreature;
      if (dyingOid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, dyingOid);
      if (obj === undefined || obj.zone !== 'graveyard' || obj.token) return ctx.trace;
      const moved = moveObject(ctx.trace, dyingOid, 'exile');
      const src = tryObject(moved.state, ctx.sourceOid);
      const srcIncarnation =
        ctx.sourceBattlefieldIncarnation ??
        (src?.zone === 'battlefield' ? (src.incarnation ?? 0) : undefined);
      return linkExileToSource(moved, ctx.sourceOid, srcIncarnation, [dyingOid]);
    },
  } satisfies EffectExecution<'exileTriggeringCardLinkedToSource'>,

  // 4. Until end of turn, you may cast one <cardType> spell from among cards exiled with this source permanent (Serpent's Soul-Jar).
  grantCastOneFromLinkedExileThisTurn: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'grantCastOneFromLinkedExileThisTurn'>, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      const sourceIncarnation =
        ctx.sourceBattlefieldIncarnation ?? (src?.zone === 'battlefield' ? (src.incarnation ?? 0) : 0);
      const existing = ctx.trace.state.turn.linkedExileCastPermissions ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          linkedExileCastPermissions: [
            ...existing,
            {
              player: ctx.controller,
              sourceOid: ctx.sourceOid,
              sourceIncarnation,
              cardType: effect.cardType,
              remainingCasts: 1,
            },
          ],
        },
      });
    },
  } satisfies EffectExecution<'grantCastOneFromLinkedExileThisTurn'>,

  // 5. CR 122.1: Controller gets N experience counters (Meren of Clan Nel Toth, etc.).
  getExperienceCounters: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'getExperienceCounters'>, ctx) => {
      const prev = ctx.trace.state.experienceCounters ?? [0, 0];
      const next: readonly [number, number] =
        ctx.controller === 0 ? [prev[0] + effect.count, prev[1]] : [prev[0], prev[1] + effect.count];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        experienceCounters: next,
      });
    },
  } satisfies EffectExecution<'getExperienceCounters'>,

  // 6. Choose target creature card in your graveyard; if MV <= experience counters return to battlefield, else to hand (Meren of Clan Nel Toth).
  returnTargetGraveyardCreatureByExperienceCounters: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'returnTargetGraveyardCreatureByExperienceCounters'>, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (
        obj === undefined ||
        obj.zone !== 'graveyard' ||
        obj.owner !== ctx.controller ||
        obj.token ||
        !printedCardTypes(obj.card).includes('creature')
      ) {
        return ctx.trace;
      }
      const exp = ctx.trace.state.experienceCounters?.[ctx.controller] ?? 0;
      const mv = cardManaValue(obj.card);
      if (mv <= exp) {
        return moveObject(ctx.trace, ctx.target.oid, 'battlefield', { controller: ctx.controller });
      }
      return moveObject(ctx.trace, ctx.target.oid, 'hand');
    },
  } satisfies EffectExecution<'returnTargetGraveyardCreatureByExperienceCounters'>,

  // 7. Return target card from your graveyard to your hand, then choose an opponent; they return a card from their graveyard to their hand (Skullwinder).
  returnTargetGraveyardCardAndChosenOpponentReturnsOne: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'returnTargetGraveyardCardAndChosenOpponentReturnsOne'>, ctx) => {
      let current = ctx.trace;
      if (ctx.target?.kind === 'card') {
        const obj = tryObject(current.state, ctx.target.oid);
        if (obj !== undefined && obj.zone === 'graveyard' && obj.owner === ctx.controller && !obj.token) {
          current = moveObject(current, ctx.target.oid, 'hand');
        }
      }
      const opp = opponentOf(ctx.controller);
      const oppCards = current.state.players[opp].graveyard.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && !obj.token;
      });
      if (oppCards.length > 0) {
        const chosen = [...oppCards].sort((a, b) => {
          const ca = getObject(current.state, a).card;
          const cb = getObject(current.state, b).card;
          return cardManaValue(cb) - cardManaValue(ca) || a.localeCompare(b);
        })[0]!;
        current = moveObject(current, chosen, 'hand');
      }
      return current;
    },
  } satisfies EffectExecution<'returnTargetGraveyardCardAndChosenOpponentReturnsOne'>,

  // 8. Draw X cards and lose X life, where X is the number of <cardType> cards in target player's graveyard (Corpse Augur).
  drawAndLoseLifeEqualToTargetPlayerGraveyardCardType: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'drawAndLoseLifeEqualToTargetPlayerGraveyardCardType'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
      const count = ctx.trace.state.players[targetPlayer].graveyard.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && !obj.token && printedCardTypes(obj.card).includes(effect.cardType);
      }).length;
      if (count <= 0) return ctx.trace;
      let current = drawCards(ctx.trace, ctx.controller, count);
      current = loseLife(current, ctx.controller, count);
      return current;
    },
  } satisfies EffectExecution<'drawAndLoseLifeEqualToTargetPlayerGraveyardCardType'>,

  // 9. Each player mills X cards; for each <cardType> card put into a graveyard this way, create a [tapped] P/T color Subtypes creature token (Dread Summons).
  eachPlayerMillsXCreateTokensPerMilledCardType: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'eachPlayerMillsXCreateTokensPerMilledCardType'>, ctx) => {
      const x = ctx.x ?? 0;
      if (x <= 0) return ctx.trace;
      let current = ctx.trace;
      let matchingMilled = 0;
      for (const player of apnapOrder(current.state)) {
        const toMill = current.state.players[player].library.slice(0, x);
        for (const oid of toMill) {
          current = moveObject(current, oid, 'graveyard');
          const after = tryObject(current.state, oid);
          if (
            after !== undefined &&
            after.zone === 'graveyard' &&
            !after.token &&
            printedCardTypes(after.card).includes(effect.cardType)
          ) {
            matchingMilled += 1;
          }
        }
      }
      for (let i = 0; i < matchingMilled; i++) {
        current = createToken(current, ctx.controller, {
          name: effect.tokenName,
          power: effect.power,
          toughness: effect.toughness,
          colors: [effect.color],
          subtypes: [...effect.subtypes],
          keywords: [],
          ...(effect.tapped === true ? { entersTapped: true as const } : {}),
        });
      }
      return current;
    },
  } satisfies EffectExecution<'eachPlayerMillsXCreateTokensPerMilledCardType'>,

  // 10. Return target creature card from your graveyard to the battlefield and link it to this source permanent (Diabolic Servitude).
  returnTargetCreatureFromGraveyardLinkedToSource: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'returnTargetCreatureFromGraveyardLinkedToSource'>, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (
        obj === undefined ||
        obj.zone !== 'graveyard' ||
        obj.owner !== ctx.controller ||
        obj.token ||
        !printedCardTypes(obj.card).includes('creature')
      ) {
        return ctx.trace;
      }
      let current = moveObject(ctx.trace, ctx.target.oid, 'battlefield', { controller: ctx.controller });
      const entered = tryObject(current.state, ctx.target.oid);
      const src = tryObject(current.state, ctx.sourceOid);
      if (
        entered?.zone === 'battlefield' &&
        src?.zone === 'battlefield' &&
        (ctx.sourceBattlefieldIncarnation === undefined ||
          (src.incarnation ?? 0) === ctx.sourceBattlefieldIncarnation)
      ) {
        current = withState(
          current,
          putObject(current.state, {
            ...src,
            linkedReanimated: { oid: ctx.target.oid, incarnation: entered.incarnation ?? 0 },
          }),
        );
      }
      return current;
    },
  } satisfies EffectExecution<'returnTargetCreatureFromGraveyardLinkedToSource'>,

  // 11. Exile the triggering card and return this source permanent to its owner's hand (Diabolic Servitude).
  exileTriggeringCardAndReturnSourceToOwnersHand: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'exileTriggeringCardAndReturnSourceToOwnersHand'>, ctx) => {
      let current = ctx.trace;
      const dyingOid: ObjectId | undefined = ctx.triggeringCreature;
      if (dyingOid !== undefined) {
        const dying = tryObject(current.state, dyingOid);
        if (dying !== undefined && dying.zone === 'graveyard' && !dying.token) {
          current = moveObject(current, dyingOid, 'exile');
        }
      }
      const src = tryObject(current.state, ctx.sourceOid);
      if (
        src !== undefined &&
        src.zone === 'battlefield' &&
        (ctx.sourceBattlefieldIncarnation === undefined ||
          (src.incarnation ?? 0) === ctx.sourceBattlefieldIncarnation)
      ) {
        current = moveObject(current, ctx.sourceOid, 'hand');
      }
      return current;
    },
  } satisfies EffectExecution<'exileTriggeringCardAndReturnSourceToOwnersHand'>,

  // 12. Exile the creature put onto the battlefield with this source permanent (Diabolic Servitude).
  exileLinkedReanimatedCreature: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'exileLinkedReanimatedCreature'>, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      const link = src?.linkedReanimated ?? src?.lastKnownLinkedReanimated;
      if (link === undefined) return ctx.trace;
      const target = tryObject(ctx.trace.state, link.oid);
      if (
        target === undefined ||
        target.zone !== 'battlefield' ||
        (target.incarnation ?? 0) !== link.incarnation ||
        !isCreatureObject(ctx.trace.state, link.oid)
      ) {
        return ctx.trace;
      }
      return moveObject(ctx.trace, link.oid, 'exile');
    },
  } satisfies EffectExecution<'exileLinkedReanimatedCreature'>,
} as const;
