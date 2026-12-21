import { ZERO_MANA_COST } from '@mtg/dsl';
import { applyDamage } from './damage';
import { sacrificePermanent } from './destruction';
import {
  advanceKillingWave,
  applyAttachAuraOption,
  applyPutHandCardOnBottomOption,
  applyTopPermanentRepeatStep,
  collectContinuation,
  eligibleAurasForHost,
  executeOrderedTypeSacrifice,
  permanentAndHandOptions,
  sacrificeIfAllowed,
} from './families/wave18h-resolution-choices';
import { applyDiscardOrSacrificeChoice } from './families/wave21-commander-precons';
import {
  creatureCardsInGraveyard,
  resolveGhoulsNightOut,
  resolveLabReveal,
  resolveShadowKinCopy,
} from './families/wave22-commander-precons';
import { handleWave22Choice } from './families/wave22-legacy-cube';
import { handleWave4Choice } from './families/pareto43b-commander-wave4';
import { handleWave5Choice } from './families/pareto44c-commander-wave5';
import { applyPutHandCardOntoBattlefieldOption } from './families/pareto32b-token-activated';
import {
  applyChooseFromRevealedZoneChoice,
  applyLookTargetPlayerTopChoice,
  applyLookTopPickSelectChoice,
  applyPutHandCardOntoBattlefieldChoice,
  applyPutHandCardsOnLibraryChoice,
  applyTellingTimePickChoice,
} from './families/interactive-choice-pauses';
import {
  applyWave21ImprintHandExileChoice,
  applyWave21ScrollRackOrderChoice,
  applyWave21ScrollRackSelectChoice,
  applyWave21SunderingTitanPickChoice,
} from './families/wave21-kld-aer';
import type { ObjectId, PlayerId } from './ids';
import {
  applyCumulativeUpkeepNonManaOption,
  applyExploitSacrificeOption,
  applyPartnerWithSearchOption,
  devourEligiblePermanents,
} from './families/pareto26d-commander-keywords';
import { characteristicsOf, controllerOf } from './layers';
import { loseLife } from './life';
import { payFromPool } from './mana-plan';
import { finishDevourEntryChoice, drawCards, moveObject, tryObject } from './zones';
import { applyResolutionEffects, discardFromHand } from './scry';
import type { PendingResolutionChoice } from './state';
import { playerOf, updatePlayer, withState } from './trace';
import type { Trace } from './trace';
import { collectTriggers } from './triggers';
import { withTurn } from './turn';

function rePause(
  trace: Trace,
  pending: PendingResolutionChoice,
  player: PlayerId,
  prompt: string,
  options: readonly string[],
  payload: PendingResolutionChoice['payload'],
  revealedOids?: readonly ObjectId[],
  since?: number,
): Trace {
  const cont = collectContinuation(pending);
  const deferredTriggers =
    since !== undefined && trace.events.length > since
      ? [...cont.deferredTriggers, ...collectTriggers(trace, since)]
      : cont.deferredTriggers;
  const nextPending: PendingResolutionChoice = {
    ...cont,
    deferredTriggers,
    ...(revealedOids === undefined ? {} : { revealedOids }),
    player,
    prompt,
    options,
    payload,
  };
  return withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'resolutionChoice',
      awaitingPlayer: player,
    }),
    pendingResolutionChoice: nextPending,
  });
}

function resume(trace: Trace, pending: PendingResolutionChoice, unbankedFrom?: number): Trace {
  return applyResolutionEffects(
    trace,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
    unbankedFrom,
  );
}

export function answerResolutionChoice(trace: Trace, player: PlayerId, option: string): Trace {
  const pending = trace.state.pendingResolutionChoice;
  if (pending === undefined) throw new Error('answerResolutionChoice: no choice is pending');
  if (pending.player !== player) {
    throw new Error(`answerResolutionChoice: expected player ${pending.player}, got ${player}`);
  }
  if (!pending.options.includes(option)) {
    throw new Error(`answerResolutionChoice: invalid option ${option}`);
  }
  const cleared = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingResolutionChoice: _answered, ...withoutPending } = cleared;
  const base = withState(trace, withoutPending);
  const since = base.events.length;
  const payload = pending.payload;
  const onRePause = (
    next: Trace,
    p: PendingResolutionChoice,
    pl: PlayerId,
    pr: string,
    opts: readonly string[],
    pay: PendingResolutionChoice['payload'],
    rev?: readonly ObjectId[],
  ) => rePause(next, p, pl, pr, opts, pay, rev, since);
  const onResume = (next: Trace, p: PendingResolutionChoice) => resume(next, p, since);

  switch (payload.kind) {
    case 'putFilteredHandCardOntoBattlefield':
      return applyPutHandCardOntoBattlefieldChoice(base, pending, option, payload.delayedSacrifice, onResume);
    case 'putHandCardsOnLibrary':
      return applyPutHandCardsOnLibraryChoice(base, pending, payload, option, onRePause, onResume);
    case 'tellingTimePick':
      return applyTellingTimePickChoice(base, pending, payload, option, onRePause, onResume);
    case 'chooseFromRevealedZone':
      return applyChooseFromRevealedZoneChoice(base, pending, payload, option, onResume);
    case 'lookTopPickSelect':
      return applyLookTopPickSelectChoice(base, pending, payload, option, onRePause, onResume);
    case 'lookTargetPlayerTop':
      return applyLookTargetPlayerTopChoice(base, pending, payload, option, onRePause, onResume);
    case 'discardOrSacrificePerDrawn': {
      const next = applyDiscardOrSacrificeChoice(base, pending.player, option, (tr, pl, oids) =>
        discardFromHand(tr, pl, oids, null),
      );
      const rem = payload.remaining - 1;
      if (rem > 0) {
        const nextOpts = [
          ...playerOf(next.state, pending.player).hand.map((oid) => `hand:${oid}`),
          ...next.state.battlefield
            .filter((oid) => controllerOf(next.state, oid) === pending.player)
            .map((oid) => `sac:${oid}`),
        ];
        if (nextOpts.length > 0) {
          return onRePause(
            next,
            pending,
            pending.player,
            `Discard a card or sacrifice a permanent (${String(rem)} remaining)`,
            nextOpts,
            { kind: 'discardOrSacrificePerDrawn', remaining: rem },
          );
        }
      }
      return onResume(next, pending);
    }
    case 'discardDrawnCards': {
      const oid = option.slice(5) as typeof pending.sourceOid;
      let next = discardFromHand(base, pending.player, [oid], null);
      const rem = payload.remaining - 1;
      const hand = playerOf(next.state, pending.player).hand;
      if (rem > 0 && hand.length > 0) {
        if (hand.length <= rem) {
          next = discardFromHand(next, pending.player, [...hand], null);
          return onResume(next, pending);
        }
        return onRePause(
          next,
          pending,
          pending.player,
          `Choose a card to discard (${String(rem)} remaining)`,
          hand.map((cardOid) => `hand:${cardOid}`),
          { kind: 'discardDrawnCards', remaining: rem },
        );
      }
      return onResume(next, pending);
    }
    case 'mayPayLifeToDraw': {
      if (option === 'payLife') {
        const afterLife = loseLife(base, pending.player, payload.life);
        const afterDraw = drawCards(afterLife, pending.player, payload.draw);
        return onResume(afterDraw, pending);
      }
      return onResume(base, pending);
    }
    case 'wave21ImprintHandExile':
      return applyWave21ImprintHandExileChoice(base, pending, payload, option, onResume);
    case 'wave21ScrollRackSelect':
      return applyWave21ScrollRackSelectChoice(base, pending, payload, option, onRePause, onResume);
    case 'wave21ScrollRackOrder':
      return applyWave21ScrollRackOrderChoice(base, pending, payload, option, onRePause, onResume);
    case 'wave21SunderingTitanPick':
      return applyWave21SunderingTitanPickChoice(base, pending, payload, option, onRePause, onResume);
    case 'sacZombieForLab': {
      const oid = option.slice(4) as ObjectId;
      const beforeZone = tryObject(base.state, oid)?.zone;
      let next = sacrificePermanent(base, oid, pending.player);
      const sacrificedNow =
        payload.sacrificed +
        (beforeZone === 'battlefield' && tryObject(next.state, oid)?.zone !== 'battlefield' ? 1 : 0);
      const rem = payload.remaining - 1;
      if (rem > 0) {
        const nextOpts = next.state.battlefield
          .filter(
            (cand) =>
              controllerOf(next.state, cand) === pending.player &&
              characteristicsOf(next.state, cand).subtypes.includes(payload.subtype),
          )
          .map((cand) => `sac:${cand}`);
        if (nextOpts.length > 0) {
          return onRePause(
            next,
            pending,
            pending.player,
            `Choose a ${payload.subtype} to sacrifice (${String(rem)} remaining)`,
            nextOpts,
            { kind: 'sacZombieForLab', remaining: rem, sacrificed: sacrificedNow, subtype: payload.subtype },
          );
        }
      }
      next = resolveLabReveal(next, pending.player, payload.subtype, sacrificedNow);
      return onResume(next, pending);
    }
    case 'ghoulsNightOutPick': {
      const oid = option.slice(5) as ObjectId;
      const nextChosen = [...payload.chosen, oid];
      if (payload.seat === 0) {
        const p1 = creatureCardsInGraveyard(base.state, 1);
        if (p1.length > 1) {
          return onRePause(
            base,
            pending,
            pending.player,
            "Choose a creature card in Player 2's graveyard",
            p1.map((c) => `pick:${c}`),
            { kind: 'ghoulsNightOutPick', seat: 1, chosen: nextChosen },
          );
        }
        const finalTrace = resolveGhoulsNightOut(base, pending.player, pending.sourceOid, [
          ...nextChosen,
          ...p1,
        ]);
        return onResume(finalTrace, pending);
      }
      const finalTrace = resolveGhoulsNightOut(base, pending.player, pending.sourceOid, nextChosen);
      return onResume(finalTrace, pending);
    }
    case 'shadowKinExileCopy': {
      if (option === 'decline') return onResume(base, pending);
      const exileOid = option.slice(5) as ObjectId;
      const afterCopy = resolveShadowKinCopy(base, pending.sourceOid, payload.sourceIncarnation, exileOid);
      return onResume(afterCopy, pending);
    }
    case 'sacrificeOtherOrExileSelf': {
      if (option.startsWith('sac:')) {
        const oid = option.slice(4);
        const afterSac = sacrificePermanent(base, oid, pending.controller);
        return resume(afterSac, pending);
      }
      const src = tryObject(base.state, pending.sourceOid);
      const afterExile =
        src?.zone === 'battlefield' && (src.incarnation ?? 0) === payload.sourceIncarnation
          ? moveObject(base, pending.sourceOid, 'exile')
          : base;
      return resume(afterExile, pending);
    }

    case 'opponentDamageOrSacrifice': {
      if (option === 'decline') return resume(base, pending);
      const src = tryObject(base.state, pending.sourceOid);
      const same = src?.zone === 'battlefield' && (src.incarnation ?? 0) === payload.sourceIncarnation;
      let next = applyDamage(base, [
        {
          sourceOid: pending.sourceOid,
          sourceIncarnation: payload.sourceIncarnation,
          controller: pending.controller,
          recipient: { kind: 'player', player },
          amount: payload.amount,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        },
      ]);
      if (same && tryObject(next.state, pending.sourceOid)?.zone === 'battlefield') {
        next = sacrificePermanent(next, pending.sourceOid, pending.controller);
      }
      return resume(next, pending);
    }

    case 'payManaPerOtherCreature': {
      if (option === 'pay') {
        const pool = base.state.players[pending.controller].pool;
        const paid = payFromPool(pool, { ...ZERO_MANA_COST, generic: payload.genericCost });
        if (paid !== null) {
          const afterPay = withState(
            base,
            updatePlayer(base.state, pending.controller, (p) => ({ ...p, pool: paid })),
          );
          return resume(afterPay, pending);
        }
      }
      const src = tryObject(base.state, pending.sourceOid);
      const afterSac =
        src?.zone === 'battlefield' && (src.incarnation ?? 0) === payload.sourceIncarnation
          ? sacrificePermanent(base, pending.sourceOid, pending.controller)
          : base;
      return resume(afterSac, pending);
    }

    case 'exilePermanentOrHand': {
      const oid = option.slice(option.indexOf(':') + 1);
      const afterExile = moveObject(base, oid, 'exile');
      let idx = payload.currentIndex;
      let rem = payload.remainingForPlayer - 1;
      while (idx < payload.players.length) {
        const p = payload.players[idx]!;
        const opts = rem > 0 ? permanentAndHandOptions(afterExile.state, p) : [];
        if (opts.length > 0) {
          return rePause(
            afterExile,
            pending,
            p,
            `Exile ${rem} permanent(s) you control and/or card(s) from your hand`,
            opts,
            {
              kind: 'exilePermanentOrHand',
              count: payload.count,
              players: payload.players,
              currentIndex: idx,
              remainingForPlayer: rem,
            },
          );
        }
        idx += 1;
        rem = payload.count;
      }
      return resume(afterExile, pending);
    }

    case 'attachAurasToSelf': {
      if (option === 'done') return resume(base, pending);
      const auraOid = option.slice(7);
      const afterAttach = applyAttachAuraOption(
        base,
        pending.controller,
        pending.sourceOid,
        payload.sourceIncarnation,
        auraOid,
      );
      const host = tryObject(afterAttach.state, pending.sourceOid);
      if (host?.zone !== 'battlefield' || (host.incarnation ?? 0) !== payload.sourceIncarnation) {
        return resume(afterAttach, pending);
      }
      const remainingAuras = eligibleAurasForHost(afterAttach.state, pending.controller, pending.sourceOid);
      if (remainingAuras.length === 0) return resume(afterAttach, pending);
      return rePause(
        afterAttach,
        pending,
        pending.controller,
        'Choose an Aura to attach to this creature, or finish',
        [...remainingAuras.map((oid) => `attach:${oid}`), 'done'],
        payload,
      );
    }

    case 'putHandCardOnBottom': {
      const oid = option.slice(5);
      return resume(applyPutHandCardOnBottomOption(base, oid), pending);
    }

    case 'putHandCardOntoBattlefield': {
      if (option === 'decline') return resume(base, pending);
      const oid = option.slice(4) as typeof pending.sourceOid;
      const afterPut = applyPutHandCardOntoBattlefieldOption(
        base,
        pending.controller,
        pending.sourceOid,
        oid,
        {
          ...(payload.sacrificeNextEndStep === true ? { sacrificeNextEndStep: true as const } : {}),
          ...(payload.returnSelfToHandIfDo === true ? { returnSelfToHandIfDo: true as const } : {}),
          ...(payload.sourceIncarnation === undefined
            ? {}
            : { sourceIncarnation: payload.sourceIncarnation }),
          ...(pending.sourceCard === undefined ? {} : { sourceCard: pending.sourceCard }),
        },
      );
      return resume(afterPut, pending, base.events.length);
    }

    case 'payLifeOrSacrifice': {
      const creatureOid = payload.creatures[payload.index]!;
      let next = base;
      const unpaid = [...payload.unpaid];
      if (option === 'payLife') {
        next = loseLife(next, player, payload.x);
      } else {
        unpaid.push(creatureOid);
      }
      const nextStop = advanceKillingWave(next.state, payload.creatures, payload.index + 1, payload.x);
      if (nextStop !== null) {
        return rePause(
          next,
          pending,
          nextStop.player,
          `Pay ${payload.x} life to keep creature ${nextStop.creature}?`,
          ['payLife', 'sacrifice'],
          {
            kind: 'payLifeOrSacrifice',
            x: payload.x,
            creatures: payload.creatures,
            index: nextStop.index,
            unpaid,
          },
        );
      }
      for (const oid of unpaid) {
        if (tryObject(next.state, oid)?.zone === 'battlefield') {
          next = sacrificeIfAllowed(next, oid, controllerOf(next.state, oid), pending.controller);
        }
      }
      return resume(next, pending);
    }

    case 'optionalTopPermanent': {
      if (option === 'decline') return resume(base, pending);
      const afterPut = moveObject(base, payload.cardOid, 'battlefield', {
        controller: pending.controller,
      });
      const step = applyTopPermanentRepeatStep(afterPut, pending.controller);
      if (step.pauseCardOid === null) return resume(step.trace, pending);
      return rePause(
        step.trace,
        pending,
        pending.controller,
        'Put the exiled permanent card onto the battlefield?',
        ['putOntoBattlefield', 'decline'],
        { kind: 'optionalTopPermanent', cardOid: step.pauseCardOid },
      );
    }

    case 'orderedTypeChoice': {
      const afterSac = executeOrderedTypeSacrifice(base, pending.controller, option);
      return resume(afterSac, pending);
    }

    case 'exploitSacrifice': {
      const afterExploit = applyExploitSacrificeOption(
        base,
        pending.sourceOid,
        pending.controller,
        payload.sourceIncarnation,
        option,
      );
      return resume(afterExploit, pending);
    }

    case 'partnerWithSearch': {
      const afterSearch = applyPartnerWithSearchOption(
        base,
        payload.partnerWith,
        payload.targetPlayer,
        option,
      );
      return resume(afterSearch, pending);
    }

    case 'cumulativeUpkeepNonMana': {
      const afterUpkeep = applyCumulativeUpkeepNonManaOption(
        base,
        pending.sourceOid,
        pending.controller,
        payload,
        option,
      );
      return resume(afterUpkeep, pending);
    }

    case 'devourEntry': {
      if (option === 'done') {
        return finishDevourEntryChoice(
          base,
          payload.entry,
          payload.count,
          payload.sacrificedCount,
          payload.sacrificedSubtypes,
        );
      }
      if (option.startsWith('sac:')) {
        const sacOid = option.slice(4) as typeof pending.sourceOid;
        const sacObj = tryObject(base.state, sacOid);
        if (sacObj?.zone === 'battlefield' && controllerOf(base.state, sacOid) === pending.controller) {
          const subtypes = [...characteristicsOf(base.state, sacOid).subtypes];
          const afterSac = sacrificePermanent(base, sacOid, pending.controller);
          const nextCount = payload.sacrificedCount + 1;
          const nextSubtypes = [...payload.sacrificedSubtypes, subtypes];
          const remaining = devourEligiblePermanents(
            afterSac.state,
            pending.controller,
            payload.entry.oid,
            payload.quality,
          );
          if (remaining.length === 0) {
            return finishDevourEntryChoice(afterSac, payload.entry, payload.count, nextCount, nextSubtypes);
          }
          return rePause(
            afterSac,
            pending,
            pending.controller,
            'Devour: sacrifice another permanent or finish',
            ['done', ...remaining.map((id) => `sac:${id}`)],
            {
              ...payload,
              sacrificedCount: nextCount,
              sacrificedSubtypes: nextSubtypes,
            },
          );
        }
      }
      return finishDevourEntryChoice(
        base,
        payload.entry,
        payload.count,
        payload.sacrificedCount,
        payload.sacrificedSubtypes,
      );
    }

    case 'chooseCreatureTypeReturnGraveyard': {
      const gy = base.state.players[pending.controller].graveyard;
      const matching = gy.filter((oid) => {
        const card = tryObject(base.state, oid)?.card;
        return card?.kind === 'creature' && card.subtypes.includes(option);
      });
      const toReturn = payload.maxCount === 'all' ? matching : matching.slice(0, payload.maxCount);
      let current = base;
      for (const oid of toReturn) {
        if (tryObject(current.state, oid)?.zone === 'graveyard') {
          current = moveObject(current, oid, 'battlefield', { controller: pending.controller });
        }
      }
      return resume(current, pending);
    }

    case 'wave22Choice':
      return handleWave22Choice(base, pending, payload, option, rePause, resume);

    case 'wave4Choice':
      return handleWave4Choice(base, pending, payload, option, resume);

    case 'wave5Choice':
      return handleWave5Choice(base, pending, payload, option, rePause, resume);
  }
}
