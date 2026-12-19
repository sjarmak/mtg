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
import type { PlayerId } from './ids';
import {
  applyCumulativeUpkeepNonManaOption,
  applyExploitSacrificeOption,
  applyPartnerWithSearchOption,
  devourEligiblePermanents,
} from './families/pareto26d-commander-keywords';
import { characteristicsOf, controllerOf } from './layers';
import { loseLife } from './life';
import { payFromPool } from './mana-plan';
import { finishDevourEntryChoice, moveObject, tryObject } from './zones';
import { applyResolutionEffects } from './scry';
import type { PendingResolutionChoice } from './state';
import { updatePlayer, withState } from './trace';
import type { Trace } from './trace';
import { withTurn } from './turn';

function rePause(
  trace: Trace,
  pending: PendingResolutionChoice,
  player: PlayerId,
  prompt: string,
  options: readonly string[],
  payload: PendingResolutionChoice['payload'],
): Trace {
  const nextPending: PendingResolutionChoice = {
    ...collectContinuation(pending),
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

function resume(trace: Trace, pending: PendingResolutionChoice): Trace {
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
  const payload = pending.payload;

  switch (payload.kind) {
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
  }
}
