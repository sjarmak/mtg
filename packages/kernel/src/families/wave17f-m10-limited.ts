import { isAuraCard, printedCardTypes } from '@mtg/dsl';
import { isLegalAuraHost } from '../attach';
import { applyDamage } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { opponentOf } from '../ids';
import type { ObjectId, PlayerId } from '../ids';
import { controllerOf, hasCardType, hasKeyword, hasKeywordAbility, hasSubtype, powerOf } from '../layers';
import { nextBelow } from '../rng';
import { copySpellOnStack } from '../stack-spell-targets';
import type { DelayedTokenDeparture } from '../state';
import { emit, playerOf, putObject, updatePlayer, withState } from '../trace';
import { moveObject, revealTopCards, shuffleLibrary, tryObject } from '../zones';

function apnapPlayers(active: PlayerId): readonly PlayerId[] {
  return active === 0 ? [0, 1] : [1, 0];
}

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

/**
 * Kernel execution rows for the general Wave 17F M10 Limited effect family.
 *
 * Note: `revealTopPlayFreeOrExile` and `revealTopCreatureToBattlefieldOrMayBottom`
 * are intercepted by the interruptible resolution runner in `scry.ts`.
 */
export const wave17fM10LimitedExecution = {
  revealTopPlayFreeOrExile: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('revealTopPlayFreeOrExile must be applied through the interruptible resolution runner');
    },
  } satisfies EffectExecution<'revealTopPlayFreeOrExile'>,
  revealTopCreatureToBattlefieldOrMayBottom: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error(
        'revealTopCreatureToBattlefieldOrMayBottom must be applied through the interruptible resolution runner',
      );
    },
  } satisfies EffectExecution<'revealTopCreatureToBattlefieldOrMayBottom'>,
  sacrificeSelfAtEndStepIfActivatedAtLeast: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const incarnation = source.incarnation ?? 0;
      const abilityIndex = ctx.sourceAbilityIndex ?? 0;
      const key = `${ctx.sourceOid}:${String(incarnation)}:${String(abilityIndex)}`;
      const count = ctx.trace.state.turn.abilityActivationsThisTurn?.[key] ?? 0;
      if (count < effect.atLeast) return ctx.trace;
      const sourceCard = ctx.delayedSourceCard ?? ctx.sourceCard ?? source.card;
      const { step, number } = ctx.trace.state.turn;
      const pastWindow = step === 'end' || step === 'cleanup';
      const id = ctx.trace.state.nextId;
      const record: DelayedTokenDeparture = {
        id,
        sourceOid: ctx.sourceOid,
        sourceCard,
        sourceAbilityIndex: abilityIndex,
        controller: ctx.controller,
        tokens: [{ oid: ctx.sourceOid, incarnation }],
        when: 'nextEndStep',
        action: 'sacrifice',
        dueTurn: pastWindow ? number + 1 : number,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id + 1,
        delayedTokenDepartures: [...(ctx.trace.state.delayedTokenDepartures ?? []), record],
      });
    },
  } satisfies EffectExecution<'sacrificeSelfAtEndStepIfActivatedAtLeast'>,
  destroyTargetAtNextEndStep: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const target = tryObject(ctx.trace.state, oid);
      if (target?.zone !== 'battlefield') return ctx.trace;
      const sourceCard =
        ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return ctx.trace;
      const { step, number } = ctx.trace.state.turn;
      const pastWindow = step === 'end' || step === 'cleanup';
      const id = ctx.trace.state.nextId;
      const record: DelayedTokenDeparture = {
        id,
        sourceOid: ctx.sourceOid,
        sourceCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
        tokens: [{ oid, incarnation: target.incarnation ?? 0 }],
        when: 'nextEndStep',
        action: 'destroy',
        dueTurn: pastWindow ? number + 1 : number,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id + 1,
        delayedTokenDepartures: [...(ctx.trace.state.delayedTokenDepartures ?? []), record],
      });
    },
  } satisfies EffectExecution<'destroyTargetAtNextEndStep'>,
  destroyOneOfTargetsAtRandom: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const primary = permanentTargetOid(ctx.target);
      const candidates =
        primary === null || tryObject(ctx.trace.state, primary)?.zone !== 'battlefield' ? [] : [primary];
      if (candidates.length === 0) return ctx.trace;
      if (candidates.length === 1) {
        return destroyPermanent(ctx.trace, candidates[0]!, 'destroyEffect');
      }
      const [index, rng] = nextBelow(ctx.trace.state.rng, candidates.length);
      const updated = withState(ctx.trace, { ...ctx.trace.state, rng });
      return destroyPermanent(updated, candidates[index]!, 'destroyEffect');
    },
  } satisfies EffectExecution<'destroyOneOfTargetsAtRandom'>,
  tapSubtypeDealDamageAndBacklash: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      let current = ctx.trace;
      const tapped: { readonly oid: ObjectId; readonly power: number }[] = [];
      for (const oid of [...current.state.battlefield]) {
        const obj = tryObject(current.state, oid);
        if (
          obj?.zone !== 'battlefield' ||
          obj.tapped ||
          controllerOf(current.state, oid) !== ctx.controller ||
          !hasCardType(current.state, oid, 'creature') ||
          !hasSubtype(current.state, oid, effect.subtype)
        ) {
          continue;
        }
        const power = powerOf(current.state, oid);
        current = withState(current, putObject(current.state, { ...obj, tapped: true }));
        current = emit(current, { type: 'permanentTapped', oid });
        tapped.push({ oid, power });
      }
      if (targetOid === null || tapped.length === 0) return current;
      const targetObj = tryObject(current.state, targetOid);
      if (targetObj?.zone !== 'battlefield' || !hasCardType(current.state, targetOid, 'creature')) {
        return current;
      }
      const targetPower = powerOf(current.state, targetOid);
      const forward = tapped
        .filter((entry) => entry.power > 0)
        .map((entry) => {
          const obj = tryObject(current.state, entry.oid)!;
          return {
            sourceOid: entry.oid,
            sourceIncarnation: obj.incarnation ?? 0,
            controller: controllerOf(current.state, entry.oid),
            recipient: { kind: 'permanent' as const, oid: targetOid },
            amount: entry.power,
            deathtouch: hasKeyword(current.state, entry.oid, 'deathtouch'),
            lifelink: hasKeyword(current.state, entry.oid, 'lifelink'),
            ...(hasKeywordAbility(current.state, entry.oid, 'infect') ? { infect: true as const } : {}),
            combat: false,
            preventable: true,
          };
        });
      if (forward.length > 0) current = applyDamage(current, forward);
      if (targetPower > 0 && tapped.length > 0) {
        const first = tapped[0]!;
        const targetNow = tryObject(current.state, targetOid);
        current = applyDamage(current, [
          {
            sourceOid: targetOid,
            sourceIncarnation: targetNow?.incarnation ?? targetObj.incarnation ?? 0,
            controller: controllerOf(current.state, targetOid),
            recipient: { kind: 'permanent', oid: first.oid },
            amount: targetPower,
            deathtouch: hasKeyword(current.state, targetOid, 'deathtouch'),
            lifelink: hasKeyword(current.state, targetOid, 'lifelink'),
            ...(hasKeywordAbility(current.state, targetOid, 'infect') ? { infect: true as const } : {}),
            combat: false,
            preventable: true,
          },
        ]);
      }
      return current;
    },
  } satisfies EffectExecution<'tapSubtypeDealDamageAndBacklash'>,
  exileLibraryPutExiledOnTop: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const chosen = current.state.exile
        .filter((oid) => tryObject(current.state, oid)?.owner === ctx.controller)
        .slice(0, effect.maxCards);
      const libraryCards = [...playerOf(current.state, ctx.controller).library];
      for (const oid of libraryCards) {
        current = moveObject(current, oid, 'exile');
      }
      if (chosen.length === 0) return current;
      for (const oid of chosen) {
        current = moveObject(current, oid, 'library');
      }
      return withState(
        current,
        updatePlayer(current.state, ctx.controller, (seat) => ({
          ...seat,
          library: [...chosen, ...seat.library.filter((oid) => !chosen.includes(oid))],
        })),
      );
    },
  } satisfies EffectExecution<'exileLibraryPutExiledOnTop'>,
  eachOtherPlayerCopiesSpell: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const topSpell = [...ctx.trace.state.stack]
        .reverse()
        .find((entry) => entry.ability === null && entry.copiedSpell === undefined);
      if (topSpell === undefined) return ctx.trace;
      const otherPlayer = opponentOf(topSpell.controller);
      return copySpellOnStack(ctx.trace, topSpell.oid, { controller: otherPlayer });
    },
  } satisfies EffectExecution<'eachOtherPlayerCopiesSpell'>,
  shuffleOwnedPermanentsRevealToBattlefield: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const players = apnapPlayers(current.state.turn.active);
      const revealCounts = new Map<PlayerId, number>();
      for (const player of players) {
        const owned = current.state.battlefield.filter(
          (oid) => tryObject(current.state, oid)?.owner === player,
        );
        revealCounts.set(player, owned.length);
        for (const oid of owned) {
          const obj = tryObject(current.state, oid);
          if (obj === undefined) continue;
          current = obj.token
            ? sacrificePermanent(current, oid, obj.controller)
            : moveObject(current, oid, 'library');
        }
        current = shuffleLibrary(current, player);
      }
      for (const player of players) {
        const count = revealCounts.get(player) ?? 0;
        const revealed = playerOf(current.state, player).library.slice(0, count);
        if (revealed.length === 0) continue;
        current = revealTopCards(current, player, revealed.length);
        const permanents = revealed.filter((oid) => {
          const card = tryObject(current.state, oid)?.card;
          if (card === undefined) return false;
          const types = printedCardTypes(card);
          return types.includes('artifact') || types.includes('creature') || types.includes('land');
        });
        for (const oid of permanents) {
          current = moveObject(current, oid, 'battlefield', { controller: player });
        }
        const enchantments = revealed.filter((oid) => {
          if (permanents.includes(oid)) return false;
          const card = tryObject(current.state, oid)?.card;
          return card !== undefined && printedCardTypes(card).includes('enchantment');
        });
        const placed = new Set<ObjectId>(permanents);
        for (const oid of enchantments) {
          const card = tryObject(current.state, oid)?.card;
          if (card === undefined) continue;
          if (
            isAuraCard(card) &&
            !current.state.battlefield.some((host) => isLegalAuraHost(current.state, card, host, player))
          ) {
            continue;
          }
          current = moveObject(current, oid, 'battlefield', { controller: player });
          placed.add(oid);
        }
        const rest = revealed.filter((oid) => !placed.has(oid));
        if (rest.length > 0) {
          current = withState(
            current,
            updatePlayer(current.state, player, (seat) => ({
              ...seat,
              library: [...seat.library.filter((oid) => !rest.includes(oid)), ...rest],
            })),
          );
        }
      }
      return current;
    },
  } satisfies EffectExecution<'shuffleOwnedPermanentsRevealToBattlefield'>,
};
