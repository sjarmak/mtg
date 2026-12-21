import { printedCardTypes, type BasicLandType, type Card, type EffectOf } from '@mtg/dsl';
import { applyDamage } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { opponentOf, type ObjectId, type PlayerId } from '../ids';
import { hasCardType, hasSubtype } from '../layers';
import { lookupObject } from '../object-table';
import { linkExileToSource } from '../source-linked-exile';
import type { PendingResolutionChoice } from '../state';
import { playerOf, putObject, withState, type Trace } from '../trace';
import { millCards, moveObject, putOnLibrary, tryObject } from '../zones';
import type { ResolutionPause, ResolutionPauseContext } from './pause';
import { uninterruptibleResolutionError } from './interactive-choice-pauses';
import { pauseWithChoice } from './wave18h-resolution-choices';
import { effectiveCardColors } from './wave21-kld-aer-helpers';

const BASIC_LAND_TYPE_ORDER: readonly BasicLandType[] = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];

type Wave21Action = EffectOf<'wave21ArtifactAndImprintAction'>;
type ApplyContext21 = Parameters<EffectExecution<'wave21ArtifactAndImprintAction'>['apply']>[1];

function playerTargetId(target: ApplyContext21['target'], fallback: PlayerId): PlayerId {
  return target !== null && target.kind === 'player' ? target.player : fallback;
}

function makeDamageInstance(
  ctx: { readonly sourceOid: ObjectId; readonly sourceCard?: Card; readonly controller: PlayerId },
  recipient: { readonly kind: 'player'; readonly player: PlayerId },
  amount: number,
): DamageInstance {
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

function executeScrollRackSwap(
  trace: Trace,
  controller: PlayerId,
  chosen: readonly ObjectId[],
): { readonly trace: Trace; readonly exiledOids: readonly ObjectId[] } {
  let current = trace;
  const exiledOids: ObjectId[] = [];
  for (const oid of chosen) {
    const obj = tryObject(current.state, oid);
    if (obj?.zone !== 'hand' || obj.owner !== controller) continue;
    current = moveObject(current, oid, 'exile');
    const exiled = tryObject(current.state, oid);
    if (exiled?.zone === 'exile') {
      current = withState(current, putObject(current.state, { ...exiled, faceDownInExile: true }));
      exiledOids.push(oid);
    }
  }
  const toPut = Math.min(exiledOids.length, playerOf(current.state, controller).library.length);
  for (let i = 0; i < toPut; i += 1) {
    const top = playerOf(current.state, controller).library[0];
    if (top === undefined) break;
    current = moveObject(current, top, 'hand');
  }
  return { trace: current, exiledOids };
}

function advanceSunderingTitanStep(
  trace: Trace,
  remainingTypes: readonly BasicLandType[],
  picked: readonly ObjectId[],
):
  | { readonly done: true; readonly trace: Trace }
  | {
      readonly done: false;
      readonly type: BasicLandType;
      readonly remainingTypes: readonly BasicLandType[];
      readonly candidates: readonly ObjectId[];
      readonly picked: readonly ObjectId[];
    } {
  const nextPicked = [...picked];
  for (let i = 0; i < remainingTypes.length; i += 1) {
    const landType = remainingTypes[i]!;
    const candidates = trace.state.battlefield.filter(
      (oid) => hasCardType(trace.state, oid, 'land') && hasSubtype(trace.state, oid, landType),
    );
    if (candidates.length === 0) continue;
    if (candidates.length === 1) {
      nextPicked.push(candidates[0]!);
      continue;
    }
    return {
      done: false,
      type: landType,
      remainingTypes: remainingTypes.slice(i + 1),
      candidates,
      picked: nextPicked,
    };
  }
  let current = trace;
  for (const oid of new Set(nextPicked)) {
    if (tryObject(current.state, oid)?.zone === 'battlefield') {
      current = destroyPermanent(current, oid, 'destroyEffect');
    }
  }
  return { done: true, trace: current };
}

export const wave21KldAerPause: {
  readonly wave21ArtifactAndImprintAction: ResolutionPause;
} = {
  wave21ArtifactAndImprintAction: (ctx: ResolutionPauseContext) => {
    const effect = ctx.step.effect as Wave21Action;
    switch (effect.mode) {
      case 'mayExileNonartifactNonlandFromHandLinked': {
        const source = tryObject(ctx.current.state, ctx.sourceOid);
        const sourceIncarnation = source?.zone === 'battlefield' ? (source.incarnation ?? 0) : -1;
        const hand = playerOf(ctx.current.state, ctx.controller).hand;
        const candidates = hand.filter((oid) => {
          const card = lookupObject(ctx.current.state.objects, oid)?.card;
          if (card === undefined) return false;
          const types = printedCardTypes(card);
          return !types.includes('artifact') && !types.includes('land');
        });
        if (candidates.length === 0) return 'continue';
        return pauseWithChoice(
          ctx,
          ctx.controller,
          'Imprint — Choose a nonartifact, nonland card from your hand to exile, or decline',
          [...candidates.map((oid) => `hand:${oid}`), 'decline'],
          { kind: 'wave21ImprintHandExile', sourceIncarnation },
        );
      }
      case 'scrollRack': {
        const hand = playerOf(ctx.current.state, ctx.controller).hand;
        if (hand.length === 0) return 'continue';
        return pauseWithChoice(
          ctx,
          ctx.controller,
          'Choose cards from your hand to exile face down, or finish',
          ['done', ...hand.map((oid) => `hand:${oid}`)],
          { kind: 'wave21ScrollRackSelect', chosen: [] },
        );
      }
      case 'sunderingTitanDestroyLands': {
        const step = advanceSunderingTitanStep(ctx.current, BASIC_LAND_TYPE_ORDER, []);
        if (step.done) return step.trace;
        return pauseWithChoice(
          ctx,
          ctx.controller,
          `Choose a ${step.type} to destroy`,
          step.candidates.map((oid) => `land:${oid}`),
          {
            kind: 'wave21SunderingTitanPick',
            remainingTypes: step.remainingTypes,
            picked: step.picked,
          },
        );
      }
      default:
        return 'apply';
    }
  },
};

export function applyWave21ImprintHandExileChoice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: Extract<PendingResolutionChoice['payload'], { readonly kind: 'wave21ImprintHandExile' }>,
  option: string,
  resume: (trace: Trace, pending: PendingResolutionChoice) => Trace,
): Trace {
  if (option === 'decline') return resume(base, pending);
  const oid = option.slice(5);
  const obj = tryObject(base.state, oid);
  if (obj?.zone !== 'hand' || obj.owner !== pending.controller) return resume(base, pending);
  const moved = moveObject(base, oid, 'exile');
  const linked =
    payload.sourceIncarnation >= 0
      ? linkExileToSource(moved, pending.sourceOid, payload.sourceIncarnation, [oid])
      : moved;
  return resume(linked, pending);
}

export function applyWave21ScrollRackSelectChoice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: Extract<PendingResolutionChoice['payload'], { readonly kind: 'wave21ScrollRackSelect' }>,
  option: string,
  rePause: (
    trace: Trace,
    pending: PendingResolutionChoice,
    player: PlayerId,
    prompt: string,
    options: readonly string[],
    payload: PendingResolutionChoice['payload'],
    revealedOids?: readonly ObjectId[],
  ) => Trace,
  resume: (trace: Trace, pending: PendingResolutionChoice) => Trace,
): Trace {
  let nextChosen = [...payload.chosen];
  if (option !== 'done') {
    const oid = option.slice(5);
    if (!nextChosen.includes(oid)) nextChosen.push(oid);
    const remainingHand = playerOf(base.state, pending.controller).hand.filter(
      (id) => !nextChosen.includes(id),
    );
    if (remainingHand.length > 0) {
      return rePause(
        base,
        pending,
        pending.controller,
        'Choose cards from your hand to exile face down, or finish',
        ['done', ...remainingHand.map((id) => `hand:${id}`)],
        { kind: 'wave21ScrollRackSelect', chosen: nextChosen },
      );
    }
  }
  if (nextChosen.length === 0) return resume(base, pending);
  const { trace: afterSwap, exiledOids } = executeScrollRackSwap(base, pending.controller, nextChosen);
  if (exiledOids.length === 0) return resume(afterSwap, pending);
  if (exiledOids.length === 1) {
    return resume(putOnLibrary(afterSwap, exiledOids[0]!, 'top'), pending);
  }
  return rePause(
    afterSwap,
    pending,
    pending.controller,
    'Put an exiled card on top of your library (last chosen will be on top)',
    exiledOids.map((id) => `top:${id}`),
    { kind: 'wave21ScrollRackOrder', remaining: exiledOids },
    exiledOids,
  );
}

export function applyWave21ScrollRackOrderChoice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: Extract<PendingResolutionChoice['payload'], { readonly kind: 'wave21ScrollRackOrder' }>,
  option: string,
  rePause: (
    trace: Trace,
    pending: PendingResolutionChoice,
    player: PlayerId,
    prompt: string,
    options: readonly string[],
    payload: PendingResolutionChoice['payload'],
    revealedOids?: readonly ObjectId[],
  ) => Trace,
  resume: (trace: Trace, pending: PendingResolutionChoice) => Trace,
): Trace {
  const oid = option.slice(4);
  const afterPut = putOnLibrary(base, oid, 'top');
  const remaining = payload.remaining.filter((id) => id !== oid);
  if (remaining.length === 0) return resume(afterPut, pending);
  if (remaining.length === 1) {
    return resume(putOnLibrary(afterPut, remaining[0]!, 'top'), pending);
  }
  return rePause(
    afterPut,
    pending,
    pending.controller,
    'Put an exiled card on top of your library (last chosen will be on top)',
    remaining.map((id) => `top:${id}`),
    { kind: 'wave21ScrollRackOrder', remaining },
    remaining,
  );
}

export function applyWave21SunderingTitanPickChoice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: Extract<PendingResolutionChoice['payload'], { readonly kind: 'wave21SunderingTitanPick' }>,
  option: string,
  rePause: (
    trace: Trace,
    pending: PendingResolutionChoice,
    player: PlayerId,
    prompt: string,
    options: readonly string[],
    payload: PendingResolutionChoice['payload'],
    revealedOids?: readonly ObjectId[],
  ) => Trace,
  resume: (trace: Trace, pending: PendingResolutionChoice) => Trace,
): Trace {
  const oid = option.slice(5);
  const step = advanceSunderingTitanStep(base, payload.remainingTypes, [...payload.picked, oid]);
  if (step.done) return resume(step.trace, pending);
  return rePause(
    base,
    pending,
    pending.controller,
    `Choose a ${step.type} to destroy`,
    step.candidates.map((id) => `land:${id}`),
    { kind: 'wave21SunderingTitanPick', remainingTypes: step.remainingTypes, picked: step.picked },
  );
}

export const wave21KldAerExecution = {
  wave21ArtifactAndImprintAction: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      switch (effect.mode) {
        case 'mayExileNonartifactNonlandFromHandLinked':
        case 'scrollRack':
        case 'sunderingTitanDestroyLands':
          return uninterruptibleResolutionError(`wave21ArtifactAndImprintAction.${effect.mode}`)();
        case 'grindstoneMillRepeat': {
          const targetPlayer = playerTargetId(ctx.target, opponentOf(ctx.controller));
          const millCount = effect.count ?? 2;
          let current = ctx.trace;
          for (let guard = 0; guard < 200; guard += 1) {
            const beforeLib = playerOf(current.state, targetPlayer).library;
            if (beforeLib.length === 0) break;
            const toMill = beforeLib.slice(0, millCount);
            current = millCards(current, targetPlayer, millCount);
            if (toMill.length < 2) break;
            const cardColors = toMill
              .map((oid) => tryObject(current.state, oid)?.card)
              .filter((card): card is NonNullable<typeof card> => card !== undefined)
              .map((card) => effectiveCardColors(current.state, card));
            let shared = false;
            for (let i = 0; i < cardColors.length && !shared; i += 1) {
              for (let j = i + 1; j < cardColors.length && !shared; j += 1) {
                if (cardColors[i]!.some((c) => cardColors[j]!.includes(c))) {
                  shared = true;
                }
              }
            }
            if (!shared) break;
          }
          return current;
        }
        case 'blackViseUpkeepDamage': {
          const victim = ctx.triggeringPlayer ?? ctx.referentPlayer ?? opponentOf(ctx.controller);
          const handSize = playerOf(ctx.trace.state, victim).hand.length;
          const damage = handSize - (effect.threshold ?? 4);
          if (damage <= 0) return ctx.trace;
          return applyDamage(ctx.trace, [
            makeDamageInstance(ctx, { kind: 'player', player: victim }, damage),
          ]);
        }
      }
    },
  } satisfies EffectExecution<'wave21ArtifactAndImprintAction'>,
} as const;
