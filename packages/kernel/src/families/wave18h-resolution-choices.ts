import { isAuraCard, type CardKind } from '@mtg/dsl';
import { attachAuraTo, isLegalAuraHost } from '../attach';
import { counterCount } from '../continuous';
import { sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { opponentOf } from '../ids';
import type { ObjectId, PlayerId } from '../ids';
import { controllerOf, hasCardType, isCreatureObject } from '../layers';
import { poolTotal } from '../mana-plan';
import { moveObject, putOnLibrary, tryObject } from '../zones';
import { staticPlayerRuleApplies } from '../player-rules';
import type { GameState, PendingResolutionChoice, PendingResolutionEffect } from '../state';
import type { PendingTrigger } from '../triggers';
import { withState } from '../trace';
import type { Trace } from '../trace';
import { withTurn } from '../turn';
import type { ResolutionPause, ResolutionPauseContext } from './pause';

const PERMANENT_CARD_TYPES = new Set<string>([
  'artifact',
  'battle',
  'creature',
  'enchantment',
  'land',
  'planeswalker',
]);

function isPermanentCardObject(state: GameState, oid: ObjectId): boolean {
  const obj = tryObject(state, oid);
  if (obj === undefined) return false;
  const active = obj.faceCard ?? obj.card;
  return PERMANENT_CARD_TYPES.has(active.kind);
}

export function eligibleAurasForHost(
  state: GameState,
  controller: PlayerId,
  hostOid: ObjectId,
): readonly ObjectId[] {
  const out: ObjectId[] = [];
  for (const oid of state.battlefield) {
    const obj = tryObject(state, oid);
    if (obj === undefined || obj.attachedTo === hostOid) continue;
    if (!isAuraCard(obj.faceCard ?? obj.card)) continue;
    if (isLegalAuraHost(state, obj.card, hostOid, controller)) out.push(oid);
  }
  const p = state.players[controller];
  for (const oid of [...p.graveyard, ...p.hand]) {
    const obj = tryObject(state, oid);
    if (obj === undefined) continue;
    if (!isAuraCard(obj.faceCard ?? obj.card)) continue;
    if (isLegalAuraHost(state, obj.card, hostOid, controller)) out.push(oid);
  }
  return out;
}

export function permanentAndHandOptions(state: GameState, player: PlayerId): readonly string[] {
  const out: string[] = [];
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) === player) out.push(`perm:${oid}`);
  }
  for (const oid of state.players[player].hand) {
    out.push(`hand:${oid}`);
  }
  return out;
}

export function sacrificeIfAllowed(
  trace: Trace,
  oid: ObjectId,
  sacrificingPlayer: PlayerId,
  effectController: PlayerId,
): Trace {
  if (
    sacrificingPlayer !== effectController &&
    (staticPlayerRuleApplies(
      trace.state,
      sacrificingPlayer,
      'opponentsSpellsAndAbilitiesCantCauseSacrifice',
    ) ||
      staticPlayerRuleApplies(trace.state, sacrificingPlayer, 'opponentsCantCauseDiscardOrSacrifice'))
  ) {
    return trace;
  }
  return sacrificePermanent(trace, oid, sacrificingPlayer);
}

export function pauseWithChoice(
  ctx: ResolutionPauseContext,
  player: PlayerId,
  prompt: string,
  options: readonly string[],
  payload: PendingResolutionChoice['payload'],
  revealedOids?: readonly ObjectId[],
  extraTriggers?: readonly PendingTrigger[],
): Trace {
  const pendingResolutionChoice: PendingResolutionChoice = {
    sourceOid: ctx.sourceOid,
    controller: ctx.controller,
    remaining: ctx.remaining,
    x: ctx.x,
    objectToGraveyard: ctx.objectToGraveyard,
    tally: ctx.tally(),
    deferredTriggers:
      extraTriggers === undefined || extraTriggers.length === 0
        ? ctx.bankedTriggers()
        : [...ctx.bankedTriggers(), ...extraTriggers],
    ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
    ...(revealedOids === undefined ? {} : { revealedOids }),
    player,
    prompt,
    options,
    payload,
  };
  return withState(ctx.current, {
    ...withTurn(ctx.current.state, {
      priority: null,
      awaiting: 'resolutionChoice',
      awaitingPlayer: player,
    }),
    pendingResolutionChoice,
  });
}

function advanceExileXPerPlayer(
  ctx: ResolutionPauseContext,
  players: readonly PlayerId[],
  startIndex: number,
  remainingForPlayer: number,
): Trace | 'continue' {
  const state = ctx.current.state;
  let idx = startIndex;
  let rem = remainingForPlayer;
  while (idx < players.length) {
    const player = players[idx]!;
    if (rem <= 0) {
      idx += 1;
      rem = remainingForPlayer;
      continue;
    }
    const opts = permanentAndHandOptions(state, player);
    if (opts.length === 0) {
      idx += 1;
      rem = remainingForPlayer;
      continue;
    }
    return pauseWithChoice(
      ctx,
      player,
      `Exile ${rem} permanent(s) you control and/or card(s) from your hand`,
      opts,
      {
        kind: 'exilePermanentOrHand',
        count: remainingForPlayer,
        players,
        currentIndex: idx,
        remainingForPlayer: rem,
      },
    );
  }
  return 'continue';
}

export function advanceKillingWave(
  state: GameState,
  creatures: readonly ObjectId[],
  startIndex: number,
  x: number,
): { readonly index: number; readonly player: PlayerId; readonly creature: ObjectId } | null {
  for (let i = startIndex; i < creatures.length; i += 1) {
    const oid = creatures[i]!;
    const obj = tryObject(state, oid);
    if (obj?.zone !== 'battlefield' || !isCreatureObject(state, oid)) continue;
    const owner = controllerOf(state, oid);
    if (state.players[owner].life < x) continue;
    return { index: i, player: owner, creature: oid };
  }
  return null;
}

export function orderedTypePermutations(): readonly string[] {
  return [
    'artifact,creature,land',
    'artifact,land,creature',
    'creature,artifact,land',
    'creature,land,artifact',
    'land,artifact,creature',
    'land,creature,artifact',
  ];
}

export function executeOrderedTypeSacrifice(trace: Trace, controller: PlayerId, option: string): Trace {
  const types = option.split(',') as CardKind[];
  const players: readonly PlayerId[] = [trace.state.turn.active, opponentOf(trace.state.turn.active)];
  let current = trace;
  for (let t = 0; t < types.length; t += 1) {
    const cardType = types[t]!;
    const count = t + 1;
    for (const player of players) {
      if (
        player !== controller &&
        (staticPlayerRuleApplies(current.state, player, 'opponentsSpellsAndAbilitiesCantCauseSacrifice') ||
          staticPlayerRuleApplies(current.state, player, 'opponentsCantCauseDiscardOrSacrifice'))
      ) {
        continue;
      }
      const candidates = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === player && hasCardType(current.state, oid, cardType),
      );
      for (const oid of candidates.slice(0, count)) {
        current = sacrificePermanent(current, oid, player);
      }
    }
  }
  return current;
}

export function applyTopPermanentRepeatStep(
  current: Trace,
  controller: PlayerId,
): { readonly trace: Trace; readonly pauseCardOid: ObjectId | null } {
  const top = current.state.players[controller].library[0];
  if (top === undefined) return { trace: current, pauseCardOid: null };
  const moved = moveObject(current, top, 'exile');
  if (!isPermanentCardObject(moved.state, top)) return { trace: moved, pauseCardOid: null };
  return { trace: moved, pauseCardOid: top };
}

function uninterruptibleError(name: string): () => never {
  return () => {
    throw new Error(`${name} must be applied through the interruptible resolution runner`);
  };
}

export const wave18hResolutionChoiceExecution = {
  exileSelfUnlessSacrificeAnotherCreature: {
    recheck: 'untargeted',
    apply: uninterruptibleError('exileSelfUnlessSacrificeAnotherCreature'),
  },
  opponentMayTakeDamageToSacrificeSelf: {
    recheck: 'untargeted',
    apply: uninterruptibleError('opponentMayTakeDamageToSacrificeSelf'),
  },
  sacrificeSelfUnlessPayManaPerOtherCreature: {
    recheck: 'untargeted',
    apply: uninterruptibleError('sacrificeSelfUnlessPayManaPerOtherCreature'),
  },
  exileXPerPlayerPermanentsOrHand: {
    recheck: 'untargeted',
    apply: uninterruptibleError('exileXPerPlayerPermanentsOrHand'),
  },
  attachAurasToSelf: {
    recheck: 'untargeted',
    apply: uninterruptibleError('attachAurasToSelf'),
  },
  putCardFromHandOnBottomOfLibrary: {
    recheck: 'untargeted',
    apply: uninterruptibleError('putCardFromHandOnBottomOfLibrary'),
  },
  forEachCreatureSacrificeUnlessPayLife: {
    recheck: 'untargeted',
    apply: uninterruptibleError('forEachCreatureSacrificeUnlessPayLife'),
  },
  exileTopPermanentRepeat: {
    recheck: 'untargeted',
    apply: uninterruptibleError('exileTopPermanentRepeat'),
  },
  orderedTypeSacrifice: {
    recheck: 'untargeted',
    apply: uninterruptibleError('orderedTypeSacrifice'),
  },
} satisfies {
  readonly exileSelfUnlessSacrificeAnotherCreature: EffectExecution<'exileSelfUnlessSacrificeAnotherCreature'>;
  readonly opponentMayTakeDamageToSacrificeSelf: EffectExecution<'opponentMayTakeDamageToSacrificeSelf'>;
  readonly sacrificeSelfUnlessPayManaPerOtherCreature: EffectExecution<'sacrificeSelfUnlessPayManaPerOtherCreature'>;
  readonly exileXPerPlayerPermanentsOrHand: EffectExecution<'exileXPerPlayerPermanentsOrHand'>;
  readonly attachAurasToSelf: EffectExecution<'attachAurasToSelf'>;
  readonly putCardFromHandOnBottomOfLibrary: EffectExecution<'putCardFromHandOnBottomOfLibrary'>;
  readonly forEachCreatureSacrificeUnlessPayLife: EffectExecution<'forEachCreatureSacrificeUnlessPayLife'>;
  readonly exileTopPermanentRepeat: EffectExecution<'exileTopPermanentRepeat'>;
  readonly orderedTypeSacrifice: EffectExecution<'orderedTypeSacrifice'>;
};

export const wave18hResolutionChoicePauses = {
  exileSelfUnlessSacrificeAnotherCreature: (ctx) => {
    const src = tryObject(ctx.current.state, ctx.sourceOid);
    if (src?.zone !== 'battlefield') return 'continue';
    const incarnation = src.incarnation ?? 0;
    const others = ctx.current.state.battlefield.filter(
      (oid) =>
        oid !== ctx.sourceOid &&
        controllerOf(ctx.current.state, oid) === ctx.controller &&
        isCreatureObject(ctx.current.state, oid),
    );
    if (others.length === 0) {
      return { ...moveObject(ctx.current, ctx.sourceOid, 'exile') };
    }
    return pauseWithChoice(
      ctx,
      ctx.controller,
      'Sacrifice another creature or exile this creature',
      [...others.map((oid) => `sac:${oid}`), 'exileSelf'],
      { kind: 'sacrificeOtherOrExileSelf', sourceIncarnation: incarnation },
    );
  },

  opponentMayTakeDamageToSacrificeSelf: (ctx) => {
    if (ctx.step.effect.kind !== 'opponentMayTakeDamageToSacrificeSelf') return 'continue';
    const src = tryObject(ctx.current.state, ctx.sourceOid);
    if (src?.zone !== 'battlefield') return 'continue';
    const opp = opponentOf(ctx.controller);
    return pauseWithChoice(
      ctx,
      opp,
      `Take ${ctx.step.effect.amount} damage to have its controller sacrifice this creature?`,
      ['takeDamage', 'decline'],
      {
        kind: 'opponentDamageOrSacrifice',
        amount: ctx.step.effect.amount,
        sourceIncarnation: src.incarnation ?? 0,
      },
    );
  },

  sacrificeSelfUnlessPayManaPerOtherCreature: (ctx) => {
    if (ctx.step.effect.kind !== 'sacrificeSelfUnlessPayManaPerOtherCreature') return 'continue';
    const src = tryObject(ctx.current.state, ctx.sourceOid);
    if (src?.zone !== 'battlefield') return 'continue';
    const otherCount = ctx.current.state.battlefield.filter(
      (oid) =>
        oid !== ctx.sourceOid &&
        controllerOf(ctx.current.state, oid) === ctx.controller &&
        isCreatureObject(ctx.current.state, oid),
    ).length;
    const genericCost = otherCount * ctx.step.effect.genericPerCreature;
    if (genericCost <= 0) return 'continue';
    const pool = ctx.current.state.players[ctx.controller].pool;
    if (poolTotal(pool) < genericCost) {
      return sacrificePermanent(ctx.current, ctx.sourceOid, ctx.controller);
    }
    return pauseWithChoice(
      ctx,
      ctx.controller,
      `Pay {${genericCost}} or sacrifice this creature`,
      ['pay', 'sacrifice'],
      {
        kind: 'payManaPerOtherCreature',
        genericCost,
        sourceIncarnation: src.incarnation ?? 0,
      },
    );
  },

  exileXPerPlayerPermanentsOrHand: (ctx) => {
    if (ctx.step.effect.kind !== 'exileXPerPlayerPermanentsOrHand') return 'continue';
    const counters = tryObject(ctx.current.state, ctx.sourceOid)?.counters;
    const count = counters === undefined ? 0 : counterCount(counters, ctx.step.effect.counter);
    if (count <= 0) return 'continue';
    const active = ctx.current.state.turn.active;
    return advanceExileXPerPlayer(ctx, [active, opponentOf(active)], 0, count);
  },

  attachAurasToSelf: (ctx) => {
    const src = tryObject(ctx.current.state, ctx.sourceOid);
    if (src?.zone !== 'battlefield') return 'continue';
    const eligible = eligibleAurasForHost(ctx.current.state, ctx.controller, ctx.sourceOid);
    if (eligible.length === 0) return 'continue';
    return pauseWithChoice(
      ctx,
      ctx.controller,
      'Choose an Aura to attach to this creature, or finish',
      [...eligible.map((oid) => `attach:${oid}`), 'done'],
      { kind: 'attachAurasToSelf', sourceIncarnation: src.incarnation ?? 0 },
    );
  },

  putCardFromHandOnBottomOfLibrary: (ctx) => {
    const hand = ctx.current.state.players[ctx.controller].hand;
    if (hand.length === 0) return 'continue';
    return pauseWithChoice(
      ctx,
      ctx.controller,
      'Put a card from your hand on the bottom of your library',
      hand.map((oid) => `hand:${oid}`),
      { kind: 'putHandCardOnBottom' },
    );
  },

  forEachCreatureSacrificeUnlessPayLife: (ctx) => {
    const x = ctx.x ?? 0;
    if (x <= 0) return 'continue';
    const creatures = ctx.current.state.battlefield.filter((oid) => isCreatureObject(ctx.current.state, oid));
    if (creatures.length === 0) return 'continue';
    const unpaid: ObjectId[] = [];
    for (const oid of creatures) {
      const owner = controllerOf(ctx.current.state, oid);
      if (ctx.current.state.players[owner].life < x) unpaid.push(oid);
    }
    const next = advanceKillingWave(ctx.current.state, creatures, 0, x);
    if (next === null) {
      let current = ctx.current;
      for (const oid of unpaid) {
        current = sacrificeIfAllowed(current, oid, controllerOf(current.state, oid), ctx.controller);
      }
      return current;
    }
    return pauseWithChoice(
      ctx,
      next.player,
      `Pay ${x} life to keep creature ${next.creature}?`,
      ['payLife', 'sacrifice'],
      {
        kind: 'payLifeOrSacrifice',
        x,
        creatures,
        index: next.index,
        unpaid,
      },
    );
  },

  exileTopPermanentRepeat: (ctx) => {
    const step = applyTopPermanentRepeatStep(ctx.current, ctx.controller);
    if (step.pauseCardOid === null) return step.trace;
    return pauseWithChoice(
      { ...ctx, current: step.trace },
      ctx.controller,
      'Put the exiled permanent card onto the battlefield?',
      ['putOntoBattlefield', 'decline'],
      { kind: 'optionalTopPermanent', cardOid: step.pauseCardOid },
    );
  },

  orderedTypeSacrifice: (ctx) =>
    pauseWithChoice(
      ctx,
      ctx.controller,
      'Choose an order for artifacts, creatures, and lands',
      orderedTypePermutations(),
      { kind: 'orderedTypeChoice' },
    ),
} satisfies {
  readonly exileSelfUnlessSacrificeAnotherCreature: ResolutionPause;
  readonly opponentMayTakeDamageToSacrificeSelf: ResolutionPause;
  readonly sacrificeSelfUnlessPayManaPerOtherCreature: ResolutionPause;
  readonly exileXPerPlayerPermanentsOrHand: ResolutionPause;
  readonly attachAurasToSelf: ResolutionPause;
  readonly putCardFromHandOnBottomOfLibrary: ResolutionPause;
  readonly forEachCreatureSacrificeUnlessPayLife: ResolutionPause;
  readonly exileTopPermanentRepeat: ResolutionPause;
  readonly orderedTypeSacrifice: ResolutionPause;
};

/** Helper used by `answerResolutionChoice` for attaching one chosen Aura or moving hand card. */
export function applyAttachAuraOption(
  trace: Trace,
  controller: PlayerId,
  hostOid: ObjectId,
  sourceIncarnation: number,
  auraOid: ObjectId,
): Trace {
  const host = tryObject(trace.state, hostOid);
  if (host?.zone !== 'battlefield' || (host.incarnation ?? 0) !== sourceIncarnation) return trace;
  const aura = tryObject(trace.state, auraOid);
  if (aura === undefined) return trace;
  if (aura.zone === 'battlefield') {
    return attachAuraTo(trace, auraOid, hostOid);
  }
  if (aura.zone === 'graveyard' || aura.zone === 'hand') {
    return moveObject(trace, auraOid, 'battlefield', { controller, auraHost: hostOid });
  }
  return trace;
}

export function applyPutHandCardOnBottomOption(trace: Trace, oid: ObjectId): Trace {
  return putOnLibrary(trace, oid, 'bottom');
}

export function collectContinuation(
  pending: PendingResolutionChoice,
  remaining: readonly PendingResolutionEffect[] = pending.remaining,
): Pick<
  PendingResolutionChoice,
  | 'sourceOid'
  | 'controller'
  | 'remaining'
  | 'x'
  | 'objectToGraveyard'
  | 'tally'
  | 'deferredTriggers'
  | 'sourceCard'
> {
  return {
    sourceOid: pending.sourceOid,
    controller: pending.controller,
    remaining,
    x: pending.x,
    objectToGraveyard: pending.objectToGraveyard,
    tally: pending.tally,
    deferredTriggers: pending.deferredTriggers,
    ...(pending.sourceCard === undefined ? {} : { sourceCard: pending.sourceCard }),
  };
}
