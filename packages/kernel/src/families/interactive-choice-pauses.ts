/**
 * Shared reusable interactive `ResolutionPause` builders and answer handlers
 * for hand-to-battlefield, hand-to-library, top-library selection, and
 * graveyard/battlefield choice effects.
 */
import { cardManaValue } from '@mtg/dsl';
import { placeCounters } from '../counters';
import { destroyPermanent } from '../destruction';
import { opponentOf, type ObjectId, type PlayerId } from '../ids';
import { shuffle } from '../rng';
import type { PendingResolutionChoice } from '../state';
import { emit, playerOf, updatePlayer, withState, type Trace } from '../trace';
import { collectTriggers } from '../triggers';
import { drawCards, getObject, moveObject, putOnLibrary, shuffleLibrary, tryObject } from '../zones';
import type { ResolutionPauseContext } from './pause';
import { pauseWithChoice } from './wave18h-resolution-choices';

function moveLibraryCardToBottom(trace: Trace, oid: ObjectId): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj?.zone !== 'library') return trace;
  const owner = getObject(trace.state, oid).owner;
  return withState(
    trace,
    updatePlayer(trace.state, owner, (p) => ({
      ...p,
      library: [...p.library.filter((id) => id !== oid), oid],
    })),
  );
}

function putCardOnTopAt(trace: Trace, owner: PlayerId, oid: ObjectId, zeroBasedIndex: number): Trace {
  let current = trace;
  const obj = tryObject(current.state, oid);
  if (obj === undefined) return current;
  if (obj.zone !== 'library') {
    current = moveObject(current, oid, 'library');
  }
  const lib = [...playerOf(current.state, owner).library].filter((id) => id !== oid);
  const pos = Math.min(Math.max(0, zeroBasedIndex), lib.length);
  lib.splice(pos, 0, oid);
  return withState(
    current,
    updatePlayer(current.state, owner, (seat) => ({ ...seat, library: lib })),
  );
}
export function uninterruptibleResolutionError(name: string): () => never {
  return () => {
    throw new Error(`${name} must be applied through the interruptible resolution runner`);
  };
}

export function applyPutHandCardOntoBattlefieldMove(
  trace: Trace,
  controller: PlayerId,
  oid: ObjectId,
  delayedSacrifice?: true,
): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj === undefined || obj.zone !== 'hand' || obj.owner !== controller) return trace;
  let current = moveObject(trace, oid, 'battlefield', { controller });
  if (delayedSacrifice === true) {
    const moved = tryObject(current.state, oid);
    if (moved?.zone === 'battlefield') {
      const existing = current.state.delayedSacrificeAtEndStep ?? [];
      current = withState(current, {
        ...current.state,
        delayedSacrificeAtEndStep: [...existing, { oid, incarnation: moved.incarnation ?? 0, controller }],
      });
    }
  }
  return current;
}

export function pausePutHandCardOntoBattlefield(
  ctx: ResolutionPauseContext,
  candidates: readonly ObjectId[],
  opts: {
    readonly optional: boolean;
    readonly prompt: string;
    readonly delayedSacrifice?: true;
  },
): Trace | 'continue' {
  if (candidates.length === 0) return 'continue';
  if (!opts.optional && candidates.length === 1) {
    return applyPutHandCardOntoBattlefieldMove(
      ctx.current,
      ctx.controller,
      candidates[0]!,
      opts.delayedSacrifice,
    );
  }
  const options = [...candidates.map((oid) => `hand:${oid}`), ...(opts.optional ? ['decline'] : [])];
  return pauseWithChoice(ctx, ctx.controller, opts.prompt, options, {
    kind: 'putFilteredHandCardOntoBattlefield',
    ...(opts.delayedSacrifice === true ? { delayedSacrifice: true as const } : {}),
  });
}

export function pausePutHandCardsOnLibrary(
  ctx: ResolutionPauseContext,
  afterPreStep: Trace,
  opts: {
    readonly position: 'top' | 'bottom';
    readonly putCount: number;
    readonly optional: boolean;
    readonly prompt: string;
    readonly drawAfterCount?: number;
  },
): Trace | 'continue' {
  const preLen = ctx.current.events.length;
  const extraTriggers =
    afterPreStep.events.length > preLen ? collectTriggers(afterPreStep, preLen) : undefined;
  const hand = playerOf(afterPreStep.state, ctx.controller).hand;
  if (hand.length === 0 || opts.putCount <= 0) {
    return afterPreStep;
  }
  const remainingPut = Math.min(opts.putCount, hand.length);
  if (!opts.optional && hand.length === 1 && remainingPut === 1) {
    const moved = putOnLibrary(afterPreStep, hand[0]!, opts.position);
    return opts.drawAfterCount !== undefined ? drawCards(moved, ctx.controller, opts.drawAfterCount) : moved;
  }
  const options = [...hand.map((oid) => `hand:${oid}`), ...(opts.optional ? ['decline'] : [])];
  return pauseWithChoice(
    { ...ctx, current: afterPreStep },
    ctx.controller,
    opts.prompt,
    options,
    {
      kind: 'putHandCardsOnLibrary',
      position: opts.position,
      remainingPut,
      ...(opts.drawAfterCount !== undefined ? { drawAfterCount: opts.drawAfterCount } : {}),
    },
    undefined,
    extraTriggers,
  );
}

export function pauseTellingTimePick(
  ctx: ResolutionPauseContext,
  cards: readonly ObjectId[],
): Trace | 'continue' {
  if (cards.length === 0) return 'continue';
  if (cards.length === 1) {
    return moveObject(ctx.current, cards[0]!, 'hand');
  }
  return pauseWithChoice(
    ctx,
    ctx.controller,
    'Choose a card to put into your hand',
    cards.map((oid) => `hand:${oid}`),
    { kind: 'tellingTimePick', phase: 'hand', cards },
    cards,
  );
}

export function pauseChooseFromRevealedZone(
  ctx: ResolutionPauseContext,
  afterPreStep: Trace,
  opts: {
    readonly player: PlayerId;
    readonly prompt: string;
    readonly action: 'returnToHand' | 'putOnBattlefield' | 'exile' | 'keepOneDestroyRest' | 'putOnBottom';
    readonly prefix: string;
    readonly candidates: readonly ObjectId[];
    readonly optional: boolean;
    readonly revealedOids?: readonly ObjectId[];
    readonly allWindow?: readonly ObjectId[];
    readonly restDestination?: 'bottom';
  },
): Trace | 'continue' {
  const preLen = ctx.current.events.length;
  const extraTriggers =
    afterPreStep.events.length > preLen ? collectTriggers(afterPreStep, preLen) : undefined;
  const { candidates, allWindow, restDestination } = opts;

  if (candidates.length === 0) {
    if (restDestination === 'bottom' && allWindow !== undefined) {
      let current = afterPreStep;
      for (const oid of allWindow) {
        current = moveLibraryCardToBottom(current, oid);
      }
      return current;
    }
    return afterPreStep;
  }

  if (!opts.optional && candidates.length === 1) {
    return executeSingleZoneChoice(afterPreStep, ctx.controller, {
      action: opts.action,
      chosenOid: candidates[0]!,
      candidates,
      allWindow,
      restDestination,
    });
  }

  const options = [
    ...candidates.map((oid) => `${opts.prefix}:${oid}`),
    ...(opts.optional ? ['decline'] : []),
  ];
  return pauseWithChoice(
    { ...ctx, current: afterPreStep },
    opts.player,
    opts.prompt,
    options,
    {
      kind: 'chooseFromRevealedZone',
      action: opts.action,
      candidates,
      ...(allWindow !== undefined ? { allWindow } : {}),
      ...(restDestination !== undefined ? { restDestination } : {}),
    },
    opts.revealedOids,
    extraTriggers,
  );
}

export function executeSingleZoneChoice(
  trace: Trace,
  controller: PlayerId,
  spec: {
    readonly action: 'returnToHand' | 'putOnBattlefield' | 'exile' | 'keepOneDestroyRest' | 'putOnBottom';
    readonly chosenOid: ObjectId | null;
    readonly candidates: readonly ObjectId[];
    readonly allWindow?: readonly ObjectId[] | undefined;
    readonly restDestination?: 'bottom' | undefined;
  },
): Trace {
  let current = trace;
  const { chosenOid, action, candidates, allWindow, restDestination } = spec;
  if (action === 'keepOneDestroyRest') {
    for (const oid of candidates) {
      if (oid !== chosenOid && tryObject(current.state, oid)?.zone === 'battlefield') {
        current = destroyPermanent(current, oid, 'destroyEffect');
      }
    }
    return current;
  }
  if (chosenOid !== null) {
    if (action === 'returnToHand') {
      current = moveObject(current, chosenOid, 'hand');
    } else if (action === 'putOnBattlefield') {
      current = moveObject(current, chosenOid, 'battlefield', { controller });
    } else if (action === 'exile') {
      current = moveObject(current, chosenOid, 'exile');
    } else if (action === 'putOnBottom') {
      current = moveLibraryCardToBottom(current, chosenOid);
    }
  }
  if (restDestination === 'bottom' && allWindow !== undefined) {
    for (const oid of allWindow) {
      if (oid !== chosenOid) {
        current = moveLibraryCardToBottom(current, oid);
      }
    }
  }
  return current;
}

export function applyPutHandCardOntoBattlefieldChoice(
  base: Trace,
  pending: PendingResolutionChoice,
  option: string,
  delayedSacrifice: true | undefined,
  resume: (trace: Trace, pending: PendingResolutionChoice) => Trace,
): Trace {
  if (option === 'decline') return resume(base, pending);
  const oid = option.slice(5);
  const afterPut = applyPutHandCardOntoBattlefieldMove(base, pending.controller, oid, delayedSacrifice);
  return resume(afterPut, pending);
}

export function applyPutHandCardsOnLibraryChoice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: Extract<PendingResolutionChoice['payload'], { readonly kind: 'putHandCardsOnLibrary' }>,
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
  if (option === 'decline') return resume(base, pending);
  const oid = option.slice(5);
  const afterPut = putOnLibrary(base, oid, payload.position);
  const nextRemaining = payload.remainingPut - 1;
  const nextHand = playerOf(afterPut.state, pending.controller).hand;
  if (nextRemaining > 0 && nextHand.length > 0) {
    return rePause(
      afterPut,
      pending,
      pending.controller,
      payload.position === 'top'
        ? 'Choose a card from your hand to put on top of your library'
        : 'Choose a card from your hand to put on the bottom of your library',
      nextHand.map((h) => `hand:${h}`),
      { ...payload, remainingPut: nextRemaining },
    );
  }
  const afterDraw =
    payload.drawAfterCount !== undefined
      ? drawCards(afterPut, pending.controller, payload.drawAfterCount)
      : afterPut;
  return resume(afterDraw, pending);
}

export function applyTellingTimePickChoice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: Extract<PendingResolutionChoice['payload'], { readonly kind: 'tellingTimePick' }>,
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
  const colonIdx = option.indexOf(':');
  const oid = option.slice(colonIdx + 1);
  if (payload.phase === 'hand') {
    const afterHand = moveObject(base, oid, 'hand');
    const remaining = payload.cards.filter((c) => c !== oid);
    if (remaining.length <= 1) {
      return resume(afterHand, pending);
    }
    return rePause(
      afterHand,
      pending,
      pending.controller,
      'Choose a card to put on top of your library (the other goes on the bottom)',
      remaining.map((c) => `top:${c}`),
      { kind: 'tellingTimePick', phase: 'top', cards: remaining },
      remaining,
    );
  }
  const other = payload.cards.find((c) => c !== oid);
  let next = putOnLibrary(base, oid, 'top');
  if (other !== undefined) {
    next = moveLibraryCardToBottom(next, other);
  }
  return resume(next, pending);
}

export function applyChooseFromRevealedZoneChoice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: Extract<PendingResolutionChoice['payload'], { readonly kind: 'chooseFromRevealedZone' }>,
  option: string,
  resume: (trace: Trace, pending: PendingResolutionChoice) => Trace,
): Trace {
  const chosenOid = option === 'decline' ? null : option.slice(option.indexOf(':') + 1);
  const next = executeSingleZoneChoice(base, pending.controller, {
    action: payload.action,
    chosenOid,
    candidates: payload.candidates,
    allWindow: payload.allWindow,
    restDestination: payload.restDestination,
  });
  return resume(next, pending);
}

type LookTopDestination = 'hand' | 'battlefield' | 'battlefieldTapped' | 'top';
type LookTopRest = 'bottom' | 'randomBottom' | 'graveyard' | 'hand' | 'shuffle' | 'top';
type LookTopPayload = Extract<PendingResolutionChoice['payload'], { readonly kind: 'lookTopPickSelect' }>;
type TargetTopPayload = Extract<PendingResolutionChoice['payload'], { readonly kind: 'lookTargetPlayerTop' }>;
type RePauseFn = (
  trace: Trace,
  pending: PendingResolutionChoice,
  player: PlayerId,
  prompt: string,
  options: readonly string[],
  payload: PendingResolutionChoice['payload'],
  revealedOids?: readonly ObjectId[],
) => Trace;
type ResumeFn = (trace: Trace, pending: PendingResolutionChoice) => Trace;

function lookTopPrefixFor(dest: LookTopDestination): string {
  if (dest === 'top') return 'top';
  if (dest === 'hand') return 'take';
  return 'bf';
}

function lookTopPickPrompt(dest: LookTopDestination, optional: boolean, remainingPick: number): string {
  const target =
    dest === 'hand'
      ? 'put into your hand'
      : dest === 'top'
        ? 'put on top of your library'
        : 'put onto the battlefield';
  if (optional) {
    return remainingPick > 1
      ? `You may choose up to ${String(remainingPick)} cards to ${target}`
      : `You may choose a card to ${target}`;
  }
  return remainingPick > 1
    ? `Choose ${String(remainingPick)} cards to ${target}`
    : `Choose a card to ${target}`;
}

function moveLookTopChosen(
  trace: Trace,
  oid: ObjectId,
  dest: LookTopDestination,
  controller: PlayerId,
  bonusIfPutMvAtMost?: { readonly maxMv: number; readonly plusOneCounters: number },
): Trace {
  if (dest === 'top') return putCardOnTopAt(trace, controller, oid, 0);
  if (dest === 'hand') return moveObject(trace, oid, 'hand', { controller });
  const cardBefore = tryObject(trace.state, oid)?.card;
  let current = moveObject(trace, oid, 'battlefield', {
    controller,
    tapped: dest === 'battlefieldTapped',
  });
  if (
    bonusIfPutMvAtMost !== undefined &&
    cardBefore !== undefined &&
    cardManaValue(cardBefore) <= bonusIfPutMvAtMost.maxMv &&
    tryObject(current.state, oid)?.zone === 'battlefield'
  ) {
    current = placeCounters(current, oid, 'plusOnePlusOne', bonusIfPutMvAtMost.plusOneCounters, controller);
  }
  return current;
}

function finalizeLookTopPickSelect(
  trace: Trace,
  controller: PlayerId,
  sourceOid: ObjectId,
  spec: {
    readonly top: readonly ObjectId[];
    readonly picked: readonly ObjectId[];
    readonly secondaryPicked: readonly ObjectId[];
    readonly fallbackHandOid?: ObjectId;
    readonly destination: LookTopDestination;
    readonly secondDestination?: LookTopDestination;
    readonly rest: LookTopRest;
    readonly revealChosen?: true;
    readonly bonusIfPutMvAtMost?: { readonly maxMv: number; readonly plusOneCounters: number };
    readonly fallbackCounterOnSelf?: true;
    readonly winIfCountAtLeastLibrary?: true;
    readonly lookCountForWinCheck?: number;
  },
): Trace {
  let current = trace;
  const taken = [
    ...spec.picked,
    ...spec.secondaryPicked,
    ...(spec.fallbackHandOid === undefined ? [] : [spec.fallbackHandOid]),
  ];
  const takenSet = new Set(taken);
  if (spec.revealChosen === true && taken.length > 0) {
    current = emit(current, { type: 'libraryCardsRevealed', player: controller, oids: taken });
  }
  if (spec.destination === 'top') {
    for (let i = spec.picked.length - 1; i >= 0; i -= 1) {
      current = putCardOnTopAt(current, controller, spec.picked[i]!, 0);
    }
  } else {
    for (const oid of spec.picked) {
      current = moveLookTopChosen(current, oid, spec.destination, controller, spec.bonusIfPutMvAtMost);
    }
  }
  const secondDest = spec.secondDestination ?? spec.destination;
  for (const oid of spec.secondaryPicked) {
    current = moveLookTopChosen(current, oid, secondDest, controller);
  }
  if (spec.fallbackHandOid !== undefined) {
    current = moveObject(current, spec.fallbackHandOid, 'hand', { controller });
  }
  if (taken.length === 0 && spec.fallbackCounterOnSelf === true) {
    if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
      current = placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller);
    }
  }
  const restOids = spec.top.filter((oid) => !takenSet.has(oid));
  if (spec.rest === 'shuffle') {
    current = shuffleLibrary(current, controller);
  } else if (spec.rest === 'graveyard') {
    for (const oid of restOids) {
      if (tryObject(current.state, oid)?.zone === 'library') {
        current = moveObject(current, oid, 'graveyard');
      }
    }
  } else if (spec.rest === 'hand') {
    for (const oid of restOids) {
      if (tryObject(current.state, oid)?.zone === 'library') {
        current = moveObject(current, oid, 'hand', { controller });
      }
    }
  } else if (spec.rest === 'bottom') {
    for (const oid of restOids) {
      if (tryObject(current.state, oid)?.zone === 'library') {
        current = moveLibraryCardToBottom(current, oid);
      }
    }
  } else if (spec.rest === 'randomBottom') {
    const remainingInLib = restOids.filter((oid) => tryObject(current.state, oid)?.zone === 'library');
    if (remainingInLib.length > 0) {
      const [shuffled, rng] = shuffle(remainingInLib, current.state.rng);
      current = withState(current, { ...current.state, rng });
      for (const oid of shuffled) {
        current = moveLibraryCardToBottom(current, oid);
      }
    }
  }
  if (
    spec.winIfCountAtLeastLibrary === true &&
    spec.lookCountForWinCheck !== undefined &&
    spec.lookCountForWinCheck >= playerOf(current.state, controller).library.length
  ) {
    current = withState(current, {
      ...current.state,
      result: {
        winner: controller,
        loser: opponentOf(controller),
        reason: 'spellOrAbility',
        endedOnTurn: current.state.turn.number,
      },
    });
  }
  return current;
}

function advanceLookTopAfterPrimary(
  trace: Trace,
  controller: PlayerId,
  sourceOid: ObjectId,
  payload: Omit<LookTopPayload, 'phase' | 'candidates' | 'remainingPick'>,
  picked: readonly ObjectId[],
  secondaryPicked: readonly ObjectId[],
  onPause: (
    nextTrace: Trace,
    prompt: string,
    options: readonly string[],
    nextPayload: LookTopPayload,
  ) => Trace,
  onDone: (finalTrace: Trace) => Trace,
): Trace {
  const secCandidates = (payload.secondCandidates ?? []).filter((oid) => !picked.includes(oid));
  if (secCandidates.length > 0) {
    const secDest = payload.secondDestination ?? payload.destination;
    const prefix = lookTopPrefixFor(secDest);
    return onPause(
      trace,
      lookTopPickPrompt(secDest, true, 1),
      [...secCandidates.map((oid) => `${prefix}:${oid}`), 'decline'],
      {
        ...payload,
        phase: 'secondary',
        candidates: secCandidates,
        picked,
        secondaryPicked,
        remainingPick: 1,
      },
    );
  }
  if (picked.length === 0 && secondaryPicked.length === 0 && payload.fallbackPutAnyToHand === true) {
    if (payload.top.length === 1) {
      return onDone(
        finalizeLookTopPickSelect(trace, controller, sourceOid, {
          ...payload,
          picked,
          secondaryPicked,
          fallbackHandOid: payload.top[0]!,
        }),
      );
    }
    if (payload.top.length > 1) {
      return onPause(
        trace,
        'Choose a card to put into your hand',
        payload.top.map((oid) => `take:${oid}`),
        {
          ...payload,
          phase: 'fallbackHand',
          candidates: payload.top,
          picked,
          secondaryPicked,
          remainingPick: 1,
        },
      );
    }
  }
  return onDone(
    finalizeLookTopPickSelect(trace, controller, sourceOid, {
      ...payload,
      picked,
      secondaryPicked,
    }),
  );
}

export function pauseLookTopPickSelect(
  ctx: ResolutionPauseContext,
  opts: {
    readonly top: readonly ObjectId[];
    readonly candidates: readonly ObjectId[];
    readonly maxTake: number;
    readonly optional: boolean;
    readonly destination: LookTopDestination;
    readonly rest: LookTopRest;
    readonly revealAll?: true;
    readonly revealChosen?: true;
    readonly chooseCreatureOrLand?: true;
    readonly secondCandidates?: readonly ObjectId[];
    readonly secondDestination?: LookTopDestination;
    readonly bonusIfPutMvAtMost?: { readonly maxMv: number; readonly plusOneCounters: number };
    readonly fallbackCounterOnSelf?: true;
    readonly fallbackPutAnyToHand?: true;
    readonly winIfCountAtLeastLibrary?: true;
    readonly lookCountForWinCheck?: number;
  },
): Trace {
  const basePayload: Omit<LookTopPayload, 'phase' | 'candidates' | 'remainingPick'> = {
    kind: 'lookTopPickSelect',
    top: opts.top,
    picked: [],
    secondaryPicked: [],
    optional: opts.optional,
    destination: opts.destination,
    rest: opts.rest,
    ...(opts.revealAll === true ? { revealAll: true as const } : {}),
    ...(opts.revealChosen === true ? { revealChosen: true as const } : {}),
    ...(opts.secondCandidates === undefined ? {} : { secondCandidates: opts.secondCandidates }),
    ...(opts.secondDestination === undefined ? {} : { secondDestination: opts.secondDestination }),
    ...(opts.bonusIfPutMvAtMost === undefined ? {} : { bonusIfPutMvAtMost: opts.bonusIfPutMvAtMost }),
    ...(opts.fallbackCounterOnSelf === true ? { fallbackCounterOnSelf: true as const } : {}),
    ...(opts.fallbackPutAnyToHand === true ? { fallbackPutAnyToHand: true as const } : {}),
    ...(opts.winIfCountAtLeastLibrary === true ? { winIfCountAtLeastLibrary: true as const } : {}),
    ...(opts.lookCountForWinCheck === undefined ? {} : { lookCountForWinCheck: opts.lookCountForWinCheck }),
  };

  if (opts.chooseCreatureOrLand === true && opts.top.length > 0) {
    return pauseWithChoice(ctx, ctx.controller, 'Choose creature or land', ['creature', 'land'], {
      ...basePayload,
      phase: 'chooseCreatureOrLand',
      candidates: [],
      remainingPick: 0,
    });
  }

  let preTrace = ctx.current;
  if (opts.revealAll === true && opts.top.length > 0) {
    preTrace = emit(preTrace, { type: 'libraryCardsRevealed', player: ctx.controller, oids: opts.top });
  }
  const preLen = ctx.current.events.length;
  const extraTriggers = preTrace.events.length > preLen ? collectTriggers(preTrace, preLen) : undefined;

  const startPause = (
    nextTrace: Trace,
    prompt: string,
    options: readonly string[],
    nextPayload: LookTopPayload,
  ) =>
    pauseWithChoice(
      { ...ctx, current: nextTrace },
      ctx.controller,
      prompt,
      options,
      nextPayload,
      opts.top,
      extraTriggers,
    );

  if (opts.candidates.length > 0 && opts.maxTake > 0) {
    if (!opts.optional && opts.candidates.length <= opts.maxTake) {
      return advanceLookTopAfterPrimary(
        preTrace,
        ctx.controller,
        ctx.sourceOid,
        basePayload,
        opts.candidates,
        [],
        startPause,
        (finalTrace) => finalTrace,
      );
    }
    const prefix = lookTopPrefixFor(opts.destination);
    return startPause(
      preTrace,
      lookTopPickPrompt(opts.destination, opts.optional, opts.maxTake),
      [...opts.candidates.map((oid) => `${prefix}:${oid}`), ...(opts.optional ? ['decline'] : [])],
      {
        ...basePayload,
        phase: 'primary',
        candidates: opts.candidates,
        remainingPick: opts.maxTake,
      },
    );
  }

  return advanceLookTopAfterPrimary(
    preTrace,
    ctx.controller,
    ctx.sourceOid,
    basePayload,
    [],
    [],
    startPause,
    (finalTrace) => finalTrace,
  );
}

export function applyLookTopPickSelectChoice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: LookTopPayload,
  option: string,
  rePause: RePauseFn,
  resume: ResumeFn,
): Trace {
  const onPause = (
    nextTrace: Trace,
    prompt: string,
    options: readonly string[],
    nextPayload: LookTopPayload,
  ) => rePause(nextTrace, pending, pending.controller, prompt, options, nextPayload, payload.top);
  const onDone = (finalTrace: Trace) => resume(finalTrace, pending);

  if (payload.phase === 'chooseCreatureOrLand') {
    const chosenKind = option === 'creature' ? 'creature' : 'land';
    let current = base;
    if (payload.revealAll === true && payload.top.length > 0) {
      current = emit(current, {
        type: 'libraryCardsRevealed',
        player: pending.controller,
        oids: payload.top,
      });
    }
    const picked = payload.top.filter((oid) => tryObject(current.state, oid)?.card.kind === chosenKind);
    return onDone(
      finalizeLookTopPickSelect(current, pending.controller, pending.sourceOid, {
        ...payload,
        picked,
        secondaryPicked: [],
      }),
    );
  }

  if (payload.phase === 'fallbackHand') {
    const oid = option.slice(option.indexOf(':') + 1);
    return onDone(
      finalizeLookTopPickSelect(base, pending.controller, pending.sourceOid, {
        ...payload,
        fallbackHandOid: oid,
      }),
    );
  }

  if (payload.phase === 'secondary') {
    const secPicked = option === 'decline' ? [] : [option.slice(option.indexOf(':') + 1)];
    if (payload.picked.length === 0 && secPicked.length === 0 && payload.fallbackPutAnyToHand === true) {
      if (payload.top.length === 1) {
        return onDone(
          finalizeLookTopPickSelect(base, pending.controller, pending.sourceOid, {
            ...payload,
            secondaryPicked: secPicked,
            fallbackHandOid: payload.top[0]!,
          }),
        );
      }
      if (payload.top.length > 1) {
        return onPause(
          base,
          'Choose a card to put into your hand',
          payload.top.map((oid) => `take:${oid}`),
          {
            ...payload,
            phase: 'fallbackHand',
            candidates: payload.top,
            secondaryPicked: secPicked,
            remainingPick: 1,
          },
        );
      }
    }
    return onDone(
      finalizeLookTopPickSelect(base, pending.controller, pending.sourceOid, {
        ...payload,
        secondaryPicked: secPicked,
      }),
    );
  }

  if (option === 'decline' || option === 'done') {
    return advanceLookTopAfterPrimary(
      base,
      pending.controller,
      pending.sourceOid,
      payload,
      payload.picked,
      payload.secondaryPicked,
      onPause,
      onDone,
    );
  }

  const oid = option.slice(option.indexOf(':') + 1);
  const nextPicked = [...payload.picked, oid];
  const nextCandidates = payload.candidates.filter((id) => id !== oid);
  const nextRemaining = payload.remainingPick - 1;
  if (nextRemaining > 0 && nextCandidates.length > 0) {
    if (!payload.optional && nextCandidates.length <= nextRemaining) {
      return advanceLookTopAfterPrimary(
        base,
        pending.controller,
        pending.sourceOid,
        payload,
        [...nextPicked, ...nextCandidates],
        payload.secondaryPicked,
        onPause,
        onDone,
      );
    }
    const prefix = lookTopPrefixFor(payload.destination);
    return onPause(
      base,
      lookTopPickPrompt(payload.destination, payload.optional, nextRemaining),
      [...nextCandidates.map((id) => `${prefix}:${id}`), ...(payload.optional ? ['done'] : [])],
      {
        ...payload,
        candidates: nextCandidates,
        picked: nextPicked,
        remainingPick: nextRemaining,
      },
    );
  }

  return advanceLookTopAfterPrimary(
    base,
    pending.controller,
    pending.sourceOid,
    payload,
    nextPicked,
    payload.secondaryPicked,
    onPause,
    onDone,
  );
}

function applyTargetPlayerLibraryOrder(
  trace: Trace,
  targetPlayer: PlayerId,
  ordered: readonly ObjectId[],
  position: 'top' | 'bottom',
): Trace {
  if (ordered.length === 0) return trace;
  const lib = playerOf(trace.state, targetPlayer).library;
  const movedSet = new Set(ordered);
  const rest = lib.filter((id) => !movedSet.has(id));
  return withState(
    trace,
    updatePlayer(trace.state, targetPlayer, (seat) => ({
      ...seat,
      library: position === 'top' ? [...ordered, ...rest] : [...rest, ...ordered],
    })),
  );
}

export function pauseLookTargetPlayerTop(
  ctx: ResolutionPauseContext,
  targetPlayer: PlayerId,
  action: TargetTopPayload['action'],
  top: readonly ObjectId[],
): Trace | 'continue' {
  if (top.length === 0) return 'continue';
  const basePayload: Omit<TargetTopPayload, 'phase' | 'remaining'> = {
    kind: 'lookTargetPlayerTop',
    targetPlayer,
    action,
    orderedTop: [],
    orderedBottom: [],
  };

  switch (action) {
    case 'mayGraveyard':
      return pauseWithChoice(
        ctx,
        ctx.controller,
        "You may put the top card of that player's library into their graveyard",
        [...top.map((oid) => `mill:${oid}`), 'decline'],
        { ...basePayload, phase: 'pick', remaining: top },
        top,
      );
    case 'mayBottom':
      return pauseWithChoice(
        ctx,
        ctx.controller,
        "You may put the top card of that player's library on the bottom of their library",
        [...top.map((oid) => `bottom:${oid}`), 'decline'],
        { ...basePayload, phase: 'pick', remaining: top },
        top,
      );
    case 'oneGraveyardRestTop':
      if (top.length === 1) {
        return moveObject(ctx.current, top[0]!, 'graveyard');
      }
      return pauseWithChoice(
        ctx,
        ctx.controller,
        "Choose a card from that player's library to put into their graveyard",
        top.map((oid) => `mill:${oid}`),
        { ...basePayload, phase: 'pick', remaining: top },
        top,
      );
    case 'exileOneRestTop':
      if (top.length === 1) {
        return moveObject(ctx.current, top[0]!, 'exile');
      }
      return pauseWithChoice(
        ctx,
        ctx.controller,
        "Choose a card from that player's library to exile",
        top.map((oid) => `exile:${oid}`),
        { ...basePayload, phase: 'pick', remaining: top },
        top,
      );
    case 'exileAnyRestTop':
      return pauseWithChoice(
        ctx,
        ctx.controller,
        "Choose any number of cards from that player's library to exile",
        [...top.map((oid) => `exile:${oid}`), 'done'],
        { ...basePayload, phase: 'pick', remaining: top },
        top,
      );
    case 'bottomAnyRestTop':
      return pauseWithChoice(
        ctx,
        ctx.controller,
        "Choose any number of cards to put on the bottom of that player's library",
        [...top.map((oid) => `bottom:${oid}`), 'done'],
        { ...basePayload, phase: 'pick', remaining: top },
        top,
      );
    case 'reorderMayShuffle':
      if (top.length > 1) {
        return pauseWithChoice(
          ctx,
          ctx.controller,
          "Choose the next card to put on top of that player's library",
          top.map((oid) => `top:${oid}`),
          { ...basePayload, phase: 'orderTop', remaining: top },
          top,
        );
      }
      return pauseWithChoice(
        ctx,
        ctx.controller,
        'You may have that player shuffle their library',
        ['shuffle', 'decline'],
        { ...basePayload, phase: 'mayShuffle', remaining: top },
        top,
      );
    case 'mayShuffle':
      return pauseWithChoice(
        ctx,
        ctx.controller,
        'You may have that player shuffle their library',
        ['shuffle', 'decline'],
        { ...basePayload, phase: 'mayShuffle', remaining: top },
        top,
      );
  }
}

export function applyLookTargetPlayerTopChoice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: TargetTopPayload,
  option: string,
  rePause: RePauseFn,
  resume: ResumeFn,
): Trace {
  const transitionToOrderTop = (nextTrace: Trace, rest: readonly ObjectId[]): Trace => {
    if (rest.length > 1) {
      return rePause(
        nextTrace,
        pending,
        pending.controller,
        "Choose the next card to put on top of that player's library",
        rest.map((id) => `top:${id}`),
        { ...payload, phase: 'orderTop', remaining: rest, orderedTop: [] },
        rest,
      );
    }
    if (payload.action === 'reorderMayShuffle') {
      return rePause(
        nextTrace,
        pending,
        pending.controller,
        'You may have that player shuffle their library',
        ['shuffle', 'decline'],
        { ...payload, phase: 'mayShuffle', remaining: rest },
        rest,
      );
    }
    return resume(nextTrace, pending);
  };

  if (payload.phase === 'mayShuffle') {
    const next = option === 'shuffle' ? shuffleLibrary(base, payload.targetPlayer) : base;
    return resume(next, pending);
  }

  if (payload.phase === 'orderTop') {
    const oid = option.slice(option.indexOf(':') + 1);
    const nextOrdered = [...payload.orderedTop, oid];
    const nextRemaining = payload.remaining.filter((id) => id !== oid);
    if (nextRemaining.length > 1) {
      return rePause(
        base,
        pending,
        pending.controller,
        "Choose the next card to put on top of that player's library",
        nextRemaining.map((id) => `top:${id}`),
        { ...payload, remaining: nextRemaining, orderedTop: nextOrdered },
        nextRemaining,
      );
    }
    const finalOrdered = [...nextOrdered, ...nextRemaining];
    const orderedTrace = applyTargetPlayerLibraryOrder(base, payload.targetPlayer, finalOrdered, 'top');
    if (payload.action === 'reorderMayShuffle') {
      return rePause(
        orderedTrace,
        pending,
        pending.controller,
        'You may have that player shuffle their library',
        ['shuffle', 'decline'],
        { ...payload, phase: 'mayShuffle', remaining: finalOrdered, orderedTop: finalOrdered },
        finalOrdered,
      );
    }
    return resume(orderedTrace, pending);
  }

  if (option === 'decline' || option === 'done') {
    let current = base;
    if (payload.action === 'bottomAnyRestTop' && payload.orderedBottom.length > 0) {
      current = applyTargetPlayerLibraryOrder(current, payload.targetPlayer, payload.orderedBottom, 'bottom');
    }
    if (payload.action === 'exileAnyRestTop' || payload.action === 'bottomAnyRestTop') {
      return transitionToOrderTop(current, payload.remaining);
    }
    return resume(current, pending);
  }

  const oid = option.slice(option.indexOf(':') + 1);
  const nextRemaining = payload.remaining.filter((id) => id !== oid);

  switch (payload.action) {
    case 'mayGraveyard':
      return resume(moveObject(base, oid, 'graveyard'), pending);
    case 'mayBottom':
      return resume(moveLibraryCardToBottom(base, oid), pending);
    case 'oneGraveyardRestTop':
      return transitionToOrderTop(moveObject(base, oid, 'graveyard'), nextRemaining);
    case 'exileOneRestTop':
      return transitionToOrderTop(moveObject(base, oid, 'exile'), nextRemaining);
    case 'exileAnyRestTop': {
      const afterExile = moveObject(base, oid, 'exile');
      if (nextRemaining.length > 0) {
        return rePause(
          afterExile,
          pending,
          pending.controller,
          "Choose any number of cards from that player's library to exile",
          [...nextRemaining.map((id) => `exile:${id}`), 'done'],
          { ...payload, remaining: nextRemaining },
          nextRemaining,
        );
      }
      return resume(afterExile, pending);
    }
    case 'bottomAnyRestTop': {
      const nextBottom = [...payload.orderedBottom, oid];
      if (nextRemaining.length > 0) {
        return rePause(
          base,
          pending,
          pending.controller,
          "Choose any number of cards to put on the bottom of that player's library",
          [...nextRemaining.map((id) => `bottom:${id}`), 'done'],
          { ...payload, remaining: nextRemaining, orderedBottom: nextBottom },
          nextRemaining,
        );
      }
      return resume(applyTargetPlayerLibraryOrder(base, payload.targetPlayer, nextBottom, 'bottom'), pending);
    }
    default:
      return resume(base, pending);
  }
}
