/**
 * Pareto 31A CR-faithful kernel executions for Legacy Cube and Commander precons.
 */
import { cardManaValue, printedCardTypes, type EffectOf, type Keyword, type TokenSpec } from '@mtg/dsl';
import { objectFilter, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { addEmblem } from '../emblems';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from '../layers';
import { loseLife } from '../life';
import { lookupObject } from '../object-table';
import { discardFromHand } from '../scry';
import { apnapOrder, type GameState } from '../state';
import { satisfiesTargetFilter } from '../target-filter';
import { playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  getObject,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';
import type { StepEntryHooks } from './step-hooks';
import {
  pauseChooseFromRevealedZone,
  pausePutHandCardsOnLibrary,
  uninterruptibleResolutionError,
} from './interactive-choice-pauses';
import type { ResolutionPause } from './pause';

function noncombatDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
  preventable = true,
): DamageInstance {
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable,
  };
}

interface SimpleTokenInput {
  readonly name: string;
  readonly power: number;
  readonly toughness: number;
  readonly colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[];
  readonly subtypes: readonly string[];
  readonly keywords: readonly Keyword[];
  readonly artifact?: true | undefined;
  readonly predefined?: 'Treasure' | 'Food' | 'Clue' | undefined;
}

function toTokenSpec(spec: SimpleTokenInput): TokenSpec {
  if (spec.predefined === 'Treasure') {
    return {
      name: 'Treasure',
      colors: [],
      subtypes: ['Treasure'],
      keywords: [],
      artifact: true,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
            tapSelf: true,
            sacrificeSelf: true,
          },
          effects: [{ kind: 'addMana', amount: 1, produces: ['W', 'U', 'B', 'R', 'G'] }],
        },
      ],
    };
  }
  if (spec.predefined === 'Food') {
    return {
      name: 'Food',
      colors: [],
      subtypes: ['Food'],
      keywords: [],
      artifact: true,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: { generic: 2, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
            tapSelf: true,
            sacrificeSelf: true,
          },
          effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
        },
      ],
    };
  }
  if (spec.predefined === 'Clue') {
    return {
      name: 'Clue',
      colors: [],
      subtypes: ['Clue'],
      keywords: [],
      artifact: true,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: { generic: 2, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
            tapSelf: false,
            sacrificeSelf: true,
          },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    };
  }
  return {
    name: spec.name,
    power: spec.power,
    toughness: spec.toughness,
    colors: [...spec.colors],
    subtypes: [...spec.subtypes],
    keywords: [...spec.keywords],
    ...(spec.artifact === true ? { artifact: true as const } : {}),
  };
}

function isCastDuringYourMainPhase(state: GameState, controller: PlayerId): boolean {
  return (
    state.turn.active === controller &&
    (state.turn.step === 'precombatMain' || state.turn.step === 'postcombatMain')
  );
}

function hasDelirium(state: GameState, controller: PlayerId): boolean {
  const types = new Set<string>();
  for (const oid of state.players[controller].graveyard) {
    const obj = lookupObject(state.objects, oid);
    if (obj === undefined) continue;
    for (const t of printedCardTypes(obj.card)) types.add(t);
  }
  return types.size >= 4;
}

function addHasteContinuous(trace: Trace, oid: ObjectId, sourceOid: ObjectId): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const effect: ContinuousEffect = {
    id,
    kind: 'abilityChange',
    layer: '6',
    affects: onlyObject(oid),
    addKeywords: ['haste'],
    removeKeywords: [],
    addKeywordAbilities: [],
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
    duration: 'endOfTurn',
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, effect],
  });
}

function moveToBattlefieldUnderController(
  trace: Trace,
  oid: ObjectId,
  controller: PlayerId,
  tapped = false,
): Trace {
  let current = moveObject(trace, oid, 'battlefield', { controller });
  const entered = tryObject(current.state, oid);
  if (entered?.zone === 'battlefield' && tapped && !entered.tapped) {
    current = tapObject(current, oid);
  }
  return current;
}

function cardMatchesTypes(card: { readonly kind: string }, cardTypes: readonly string[]): boolean {
  return printedCardTypes(card as Parameters<typeof printedCardTypes>[0]).some((t) => cardTypes.includes(t));
}

function putAtLibraryIndex(trace: Trace, oid: ObjectId, depthFromTop: number): Trace {
  const owner = getObject(trace.state, oid).owner;
  const moved = moveObject(trace, oid, 'library');
  if (getObject(moved.state, oid).zone !== 'library') return moved;
  const rest = playerOf(moved.state, owner).library.filter((entry) => entry !== oid);
  const at = Math.min(Math.max(0, depthFromTop), rest.length);
  const library = [...rest.slice(0, at), oid, ...rest.slice(at)];
  return withState(
    moved,
    updatePlayer(moved.state, owner, (seat) => ({ ...seat, library })),
  );
}

export const pareto31aCubePreconsStepHooks: StepEntryHooks = {
  end: [
    (trace: Trace): Trace => {
      const active = trace.state.turn.active;
      const emblems = (trace.state.endStepZombieEmblems ?? []).filter((e) => e.player === active);
      if (emblems.length === 0) return trace;
      let current = trace;
      for (const emblem of emblems) {
        const zombies = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === active && hasSubtype(current.state, oid, 'Zombie'),
        ).length;
        const total = emblem.baseCount + zombies;
        for (let i = 0; i < total; i += 1) {
          current = createToken(current, active, {
            name: 'Zombie',
            power: 2,
            toughness: 2,
            colors: ['B'],
            subtypes: ['Zombie'],
            keywords: [],
          });
        }
      }
      return current;
    },
  ],
};

export const pareto31aCubePreconsExecution = {
  // 1. Brainstorm / Jace TMS 0
  drawAndPutFromHandOnTopOfLibrary: {
    recheck: 'untargeted',
    apply: uninterruptibleResolutionError('drawAndPutFromHandOnTopOfLibrary'),
  } satisfies EffectExecution<'drawAndPutFromHandOnTopOfLibrary'>,

  // 2. Jace TMS +2 (Fateseal 1)
  lookAtTopOfTargetPlayersLibraryMayPutOnBottom: {
    recheck: 'printedMode',
    apply: uninterruptibleResolutionError('lookAtTopOfTargetPlayersLibraryMayPutOnBottom'),
  } satisfies EffectExecution<'lookAtTopOfTargetPlayersLibraryMayPutOnBottom'>,

  // 3. Jace TMS -12
  exileTargetPlayersLibraryAndShuffleHandIn: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'exileTargetPlayersLibraryAndShuffleHandIn'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      let current = ctx.trace;
      for (const oid of [...playerOf(current.state, targetPlayer).library]) {
        current = moveObject(current, oid, 'exile');
      }
      for (const oid of [...playerOf(current.state, targetPlayer).hand]) {
        current = putOnLibrary(current, oid, 'top');
      }
      return shuffleLibrary(current, targetPlayer);
    },
  } satisfies EffectExecution<'exileTargetPlayersLibraryAndShuffleHandIn'>,

  // 4. Relic of Progenitus ability 1
  targetPlayerExilesCardFromGraveyard: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'targetPlayerExilesCardFromGraveyard'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const count = effect.count ?? 1;
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        const gy = playerOf(current.state, targetPlayer).graveyard;
        if (gy.length === 0) break;
        current = moveObject(current, gy[gy.length - 1]!, 'exile');
      }
      return current;
    },
  } satisfies EffectExecution<'targetPlayerExilesCardFromGraveyard'>,

  // 5. Ajani Vengeant -7
  destroyAllPermanentsTargetPlayerControls: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'destroyAllPermanentsTargetPlayerControls'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const victims = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === targetPlayer &&
          satisfiesTargetFilter(ctx.trace.state, oid, effect.filter),
      );
      let current = ctx.trace;
      for (const oid of victims) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = destroyPermanent(current, oid, 'destroyEffect');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'destroyAllPermanentsTargetPlayerControls'>,

  // 6. Teferi, Time Raveler +1
  grantCastSorceriesAsThoughFlashUntilNextTurn: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'grantCastSorceriesAsThoughFlashUntilNextTurn'>, ctx) => {
      const existing = ctx.trace.state.castSorceriesAsThoughFlashUntilNextTurn ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        castSorceriesAsThoughFlashUntilNextTurn: [
          ...existing,
          { player: ctx.controller, expiresOnPlayer: ctx.controller },
        ],
      });
    },
  } satisfies EffectExecution<'grantCastSorceriesAsThoughFlashUntilNextTurn'>,

  // 7. Sneak Attack / Ilharg / Through the Breach
  putFromHandOntoBattlefieldWithHasteAndDelayedLeave: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'putFromHandOntoBattlefieldWithHasteAndDelayedLeave'>, ctx) => {
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const creatures = hand
        .map((oid) => getObject(ctx.trace.state, oid))
        .filter((obj) => obj.card.kind === 'creature')
        .sort((a, b) => cardManaValue(b.card) - cardManaValue(a.card));
      const chosen = creatures[0];
      if (chosen === undefined) return ctx.trace;
      let current = moveToBattlefieldUnderController(
        ctx.trace,
        chosen.oid,
        ctx.controller,
        effect.tappedAndAttacking === true,
      );
      const entered = tryObject(current.state, chosen.oid);
      if (entered?.zone !== 'battlefield') return current;
      if (effect.tappedAndAttacking === true) {
        const opp = opponentOf(ctx.controller);
        if (current.state.combat.attacks.every((a) => a.oid !== chosen.oid)) {
          current = withState(current, {
            ...current.state,
            combat: {
              ...current.state.combat,
              attacks: [...current.state.combat.attacks, { oid: chosen.oid, defender: opp }],
            },
          });
        }
      } else {
        current = addHasteContinuous(current, chosen.oid, ctx.sourceOid);
      }
      const incarnation = entered.incarnation ?? 0;
      if (effect.delayedAction === 'sacrifice') {
        const existing = current.state.delayedSacrificeAtEndStep ?? [];
        current = withState(current, {
          ...current.state,
          delayedSacrificeAtEndStep: [
            ...existing,
            { oid: chosen.oid, incarnation, controller: ctx.controller },
          ],
        });
      } else {
        const existing = current.state.delayedReturnToHandAtEndStep ?? [];
        current = withState(current, {
          ...current.state,
          delayedReturnToHandAtEndStep: [
            ...existing,
            { oid: chosen.oid, incarnation, fromBattlefield: true as const },
          ],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'putFromHandOntoBattlefieldWithHasteAndDelayedLeave'>,

  // 8. Reanimate
  reanimateFromAnyGraveyardAndLoseLifeEqualToMv: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'reanimateFromAnyGraveyardAndLoseLifeEqualToMv'>, ctx) => {
      if (ctx.target?.kind !== 'card' && ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'graveyard' || obj.card.kind !== 'creature') return ctx.trace;
      const mv = cardManaValue(obj.card);
      let current = moveToBattlefieldUnderController(ctx.trace, obj.oid, ctx.controller);
      if (mv > 0) current = loseLife(current, ctx.controller, mv);
      return current;
    },
  } satisfies EffectExecution<'reanimateFromAnyGraveyardAndLoseLifeEqualToMv'>,

  // 9. Exhume
  eachPlayerReturnsCreatureFromGraveyardToBattlefield: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'eachPlayerReturnsCreatureFromGraveyardToBattlefield'>, ctx) => {
      let current = ctx.trace;
      for (const seat of apnapOrder(current.state)) {
        const candidates = playerOf(current.state, seat)
          .graveyard.map((oid) => getObject(current.state, oid))
          .filter((obj) => obj.card.kind === 'creature')
          .sort((a, b) => cardManaValue(b.card) - cardManaValue(a.card));
        const pick = candidates[0];
        if (pick !== undefined) {
          current = moveToBattlefieldUnderController(current, pick.oid, seat);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'eachPlayerReturnsCreatureFromGraveyardToBattlefield'>,

  // 10. Living Death
  livingDeathSwapGraveyardsAndBattlefield: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'livingDeathSwapGraveyardsAndBattlefield'>, ctx) => {
      let current = ctx.trace;
      const exiledBySeat = new Map<PlayerId, ObjectId[]>();
      for (const seat of apnapOrder(current.state)) {
        const list: ObjectId[] = [];
        for (const oid of [...playerOf(current.state, seat).graveyard]) {
          if (getObject(current.state, oid).card.kind === 'creature') {
            current = moveObject(current, oid, 'exile');
            if (tryObject(current.state, oid)?.zone === 'exile') list.push(oid);
          }
        }
        exiledBySeat.set(seat, list);
      }
      for (const seat of apnapOrder(current.state)) {
        const creatures = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === seat && isCreatureObject(current.state, oid),
        );
        for (const oid of creatures) {
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            current = sacrificePermanent(current, oid, seat);
          }
        }
      }
      for (const seat of apnapOrder(current.state)) {
        for (const oid of exiledBySeat.get(seat) ?? []) {
          if (tryObject(current.state, oid)?.zone === 'exile') {
            current = moveToBattlefieldUnderController(current, oid, seat);
          }
        }
      }
      return current;
    },
  } satisfies EffectExecution<'livingDeathSwapGraveyardsAndBattlefield'>,

  // 11. Show and Tell
  eachPlayerMayPutCardFromHandOntoBattlefield: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'eachPlayerMayPutCardFromHandOntoBattlefield'>, ctx) => {
      let current = ctx.trace;
      const picks: { readonly seat: PlayerId; readonly oid: ObjectId }[] = [];
      for (const seat of apnapOrder(current.state)) {
        const eligible = playerOf(current.state, seat)
          .hand.map((oid) => getObject(current.state, oid))
          .filter((obj) => cardMatchesTypes(obj.card, effect.cardTypes))
          .sort((a, b) => cardManaValue(b.card) - cardManaValue(a.card));
        if (eligible[0] !== undefined) picks.push({ seat, oid: eligible[0].oid });
      }
      for (const pick of picks) {
        if (tryObject(current.state, pick.oid)?.zone === 'hand') {
          current = moveToBattlefieldUnderController(current, pick.oid, pick.seat);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'eachPlayerMayPutCardFromHandOntoBattlefield'>,

  // 12. Prismari Command: Target player creates N tokens
  targetPlayerCreatesToken: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'targetPlayerCreatesToken'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
      const spec = toTokenSpec(effect.token);
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        current = createToken(current, targetPlayer, spec);
      }
      return current;
    },
  } satisfies EffectExecution<'targetPlayerCreatesToken'>,

  // 13. Plow Under / Unexpectedly Absent
  putTargetsOnTopOfOwnersLibraries: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'putTargetsOnTopOfOwnersLibraries'>, ctx) => {
      const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
      const depth = effect.beneathTopX === true ? (ctx.x ?? 0) : 0;
      let current = ctx.trace;
      for (const t of targets) {
        if (t?.kind !== 'permanent') continue;
        if (tryObject(current.state, t.oid)?.zone !== 'battlefield') continue;
        current =
          depth === 0 ? putOnLibrary(current, t.oid, 'top') : putAtLibraryIndex(current, t.oid, depth);
      }
      return current;
    },
  } satisfies EffectExecution<'putTargetsOnTopOfOwnersLibraries'>,

  // 14. Escape to the Wilds / Showdown of the Skalds
  exileTopAndPlayUntilEndOfNextTurn: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'exileTopAndPlayUntilEndOfNextTurn'>, ctx) => {
      let current = ctx.trace;
      const throughTurn = current.state.turn.number + 2;
      for (let i = 0; i < effect.count; i += 1) {
        const lib = playerOf(current.state, ctx.controller).library;
        if (lib.length === 0) break;
        const oid = lib[0]!;
        current = moveObject(current, oid, 'exile');
        const exiled = tryObject(current.state, oid);
        if (exiled?.zone === 'exile') {
          current = withState(
            current,
            putObject(current.state, {
              ...exiled,
              exilePlayPermission: {
                player: ctx.controller,
                turn: current.state.turn.number,
                throughTurn,
              },
            }),
          );
        }
      }
      return current;
    },
  } satisfies EffectExecution<'exileTopAndPlayUntilEndOfNextTurn'>,

  // 15. Fractured Identity
  exileNonlandAndOtherPlayersCreateTokenCopy: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'exileNonlandAndOtherPlayersCreateTokenCopy'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const origController = controllerOf(ctx.trace.state, targetOid);
      const copiedCard = copiableValuesOf(ctx.trace.state, targetOid);
      let current = moveObject(ctx.trace, targetOid, 'exile');
      if (tryObject(current.state, targetOid)?.zone !== 'exile') return current;
      const otherPlayer = opponentOf(origController);
      current = createCopiedToken(current, otherPlayer, copiedCard);
      return current;
    },
  } satisfies EffectExecution<'exileNonlandAndOtherPlayersCreateTokenCopy'>,

  // 16. Slash the Ranks
  destroyAllExceptCommanders: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'destroyAllExceptCommanders'>, ctx) => {
      const cmdOids = new Set(ctx.trace.state.commander?.cards ?? []);
      const victims = ctx.trace.state.battlefield.filter((oid) => {
        if (cmdOids.has(oid)) return false;
        return effect.cardTypes.some((t) => hasCardType(ctx.trace.state, oid, t));
      });
      let current = ctx.trace;
      for (const oid of victims) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = destroyPermanent(current, oid, 'destroyEffect');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'destroyAllExceptCommanders'>,

  // 17. Fire Prophecy
  mayPutCardFromHandOnBottomThenDraw: {
    recheck: 'untargeted',
    apply: uninterruptibleResolutionError('mayPutCardFromHandOnBottomThenDraw'),
  } satisfies EffectExecution<'mayPutCardFromHandOnBottomThenDraw'>,

  // 18. Chandra, Awakened Inferno +2
  eachOpponentGetsUpkeepDamageEmblem: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'eachOpponentGetsUpkeepDamageEmblem'>, ctx) => {
      const opp = opponentOf(ctx.controller);
      return addEmblem(ctx.trace, opp, {
        name: 'Chandra Upkeep Emblem',
        triggers: [
          {
            kind: 'triggered',
            event: { kind: 'phase', step: 'upkeep', controller: 'you' },
            effects: [{ kind: 'dealDamage', amount: effect.amount, target: { kind: 'noTarget' } }],
          },
        ],
      });
    },
  } satisfies EffectExecution<'eachOpponentGetsUpkeepDamageEmblem'>,

  // 19. Chandra, Awakened Inferno -X / exile burn
  dealDamageExileIfDiesThisTurn: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealDamageExileIfDiesThisTurn'>, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const amount = effect.amount === 'chosenX' ? (ctx.x ?? 0) : effect.amount;
      if (amount <= 0) return ctx.trace;
      let current = ctx.trace;
      if (ctx.target.kind === 'permanent') {
        const existing = current.state.turn.exileIfDiesThisTurn ?? [];
        if (!existing.includes(ctx.target.oid)) {
          current = withState(current, {
            ...current.state,
            turn: { ...current.state.turn, exileIfDiesThisTurn: [...existing, ctx.target.oid] },
          });
        }
      }
      const recipient: DamageInstance['recipient'] =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : { kind: 'permanent', oid: ctx.target.oid };
      return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, amount)]);
    },
  } satisfies EffectExecution<'dealDamageExileIfDiesThisTurn'>,

  // 20. Chandra, Acolyte of Flame 0: loyalty on each matching PW
  putLoyaltyCounterOnEachMatchingPlaneswalker: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'putLoyaltyCounterOnEachMatchingPlaneswalker'>, ctx) => {
      let current = ctx.trace;
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) !== ctx.controller) continue;
        if (!hasCardType(current.state, oid, 'planeswalker')) continue;
        if (
          effect.color !== undefined &&
          !characteristicsOf(current.state, oid).colors.includes(effect.color)
        )
          continue;
        current = placeCounters(current, oid, 'loyalty', effect.count);
      }
      return current;
    },
  } satisfies EffectExecution<'putLoyaltyCounterOnEachMatchingPlaneswalker'>,

  // 21. Chandra, Acolyte of Flame 0: hasty sac-at-end-step tokens
  createHastySacEndStepTokens: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createHastySacEndStepTokens'>, ctx) => {
      const spec = toTokenSpec(effect.token);
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        const before = new Set(current.state.battlefield);
        current = createToken(current, ctx.controller, spec);
        const createdOid = current.state.battlefield.find((id) => !before.has(id));
        if (createdOid !== undefined) {
          current = addHasteContinuous(current, createdOid, ctx.sourceOid);
          const obj = getObject(current.state, createdOid);
          const existing = current.state.delayedSacrificeAtEndStep ?? [];
          current = withState(current, {
            ...current.state,
            delayedSacrificeAtEndStep: [
              ...existing,
              { oid: createdOid, incarnation: obj.incarnation ?? 0, controller: ctx.controller },
            ],
          });
        }
      }
      return current;
    },
  } satisfies EffectExecution<'createHastySacEndStepTokens'>,

  // 22. Chandra, Acolyte of Flame -2
  castTargetInstantOrSorceryFromGraveyardExileInstead: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'castTargetInstantOrSorceryFromGraveyardExileInstead'>, ctx) => {
      if (ctx.target?.kind !== 'card' && ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (
        obj?.zone !== 'graveyard' ||
        (obj.card.kind !== 'instant' && obj.card.kind !== 'sorcery') ||
        cardManaValue(obj.card) > effect.maxManaValue
      ) {
        return ctx.trace;
      }
      return withState(
        ctx.trace,
        putObject(ctx.trace.state, {
          ...obj,
          flashbackGrant: {
            turn: ctx.trace.state.turn.number,
            cost: obj.card.manaCost,
            exileOnlyFromGraveyard: true,
          },
          exileIfWouldGoToGraveyard: true,
        }),
      );
    },
  } satisfies EffectExecution<'castTargetInstantOrSorceryFromGraveyardExileInstead'>,

  // 23. Liliana, the Last Hope -7
  createEndStepDynamicZombieEmblem: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createEndStepDynamicZombieEmblem'>, ctx) => {
      const existing = ctx.trace.state.endStepZombieEmblems ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        endStepZombieEmblems: [...existing, { player: ctx.controller, baseCount: effect.baseCount }],
      });
    },
  } satisfies EffectExecution<'createEndStepDynamicZombieEmblem'>,

  // 24. Dack Fayden -6
  createSpellTargetStealEmblem: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'createSpellTargetStealEmblem'>, ctx) => {
      const existing = ctx.trace.state.spellTargetStealEmblems ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        spellTargetStealEmblems: [...existing, ctx.controller],
      });
    },
  } satisfies EffectExecution<'createSpellTargetStealEmblem'>,

  // 25. Nahiri, the Harbinger -8
  searchLibraryPutOntoBattlefieldHasteReturnToHandEndStep: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'searchLibraryPutOntoBattlefieldHasteReturnToHandEndStep'>, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const candidates = lib
        .map((oid) => getObject(ctx.trace.state, oid))
        .filter((obj) => cardMatchesTypes(obj.card, effect.cardTypes))
        .sort((a, b) => cardManaValue(b.card) - cardManaValue(a.card));
      const pick = candidates[0];
      let current = ctx.trace;
      if (pick !== undefined) {
        current = moveToBattlefieldUnderController(current, pick.oid, ctx.controller);
      }
      current = shuffleLibrary(current, ctx.controller);
      if (pick !== undefined) {
        const entered = tryObject(current.state, pick.oid);
        if (entered?.zone === 'battlefield') {
          current = addHasteContinuous(current, pick.oid, ctx.sourceOid);
          const existing = current.state.delayedReturnToHandAtEndStep ?? [];
          current = withState(current, {
            ...current.state,
            delayedReturnToHandAtEndStep: [
              ...existing,
              { oid: pick.oid, incarnation: entered.incarnation ?? 0, fromBattlefield: true as const },
            ],
          });
        }
      }
      return current;
    },
  } satisfies EffectExecution<'searchLibraryPutOntoBattlefieldHasteReturnToHandEndStep'>,

  // 26. Daretti -1 / Grist -2
  maySacrificeMatchingIfYouDoDestroyTarget: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'maySacrificeMatchingIfYouDoDestroyTarget'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const fodder = ctx.trace.state.battlefield
        .filter(
          (oid) =>
            oid !== targetOid &&
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            hasCardType(ctx.trace.state, oid, effect.sacrificeType),
        )
        .sort(
          (a, b) =>
            cardManaValue(getObject(ctx.trace.state, a).card) -
            cardManaValue(getObject(ctx.trace.state, b).card),
        );
      const sacOid = fodder[0];
      if (sacOid === undefined) return ctx.trace;
      let current = sacrificePermanent(ctx.trace, sacOid, ctx.controller);
      if (tryObject(current.state, targetOid)?.zone === 'battlefield') {
        current = destroyPermanent(current, targetOid, 'destroyEffect');
      }
      return current;
    },
  } satisfies EffectExecution<'maySacrificeMatchingIfYouDoDestroyTarget'>,

  // 27. Daretti -6
  createMultipleTokenCopiesOfTargetArtifactOrGraveyardArtifact: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'createMultipleTokenCopiesOfTargetArtifactOrGraveyardArtifact'>, ctx) => {
      if (ctx.target?.kind !== 'card' && ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj === undefined || (obj.zone !== 'battlefield' && obj.zone !== 'graveyard')) return ctx.trace;
      const cardToCopy = obj.zone === 'battlefield' ? copiableValuesOf(ctx.trace.state, obj.oid) : obj.card;
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        current = createCopiedToken(current, ctx.controller, cardToCopy);
      }
      return current;
    },
  } satisfies EffectExecution<'createMultipleTokenCopiesOfTargetArtifactOrGraveyardArtifact'>,

  // 28. Oko, Thief of Crowns +1
  turnTargetIntoBaseCreatureLosingAbilities: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'turnTargetIntoBaseCreatureLosingAbilities'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      if (tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const baseTs = nextId;
      const affects = onlyObject(targetOid);
      const effects: ContinuousEffect[] = [
        {
          id: continuousEffectId(nextId++),
          kind: 'typeChange',
          layer: '4',
          affects,
          addTypes: ['creature'],
          removeTypes: ['artifact', 'enchantment', 'land', 'planeswalker'],
          addSubtypes: [effect.subtype],
          removeAllSubtypes: true,
          duration: 'whileSubjectRemains',
          timestamp: baseTs,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
        {
          id: continuousEffectId(nextId++),
          kind: 'colorChange',
          layer: '5',
          affects,
          setColors: [effect.color],
          addColors: [],
          duration: 'whileSubjectRemains',
          timestamp: baseTs,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
        {
          id: continuousEffectId(nextId++),
          kind: 'abilityChange',
          layer: '6',
          affects,
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: true,
          duration: 'whileSubjectRemains',
          timestamp: baseTs,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
        {
          id: continuousEffectId(nextId++),
          kind: 'ptSet',
          layer: '7b',
          affects,
          power: effect.power,
          toughness: effect.toughness,
          duration: 'whileSubjectRemains',
          timestamp: baseTs,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
      ];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, ...effects],
      });
    },
  } satisfies EffectExecution<'turnTargetIntoBaseCreatureLosingAbilities'>,

  // 29. Dakkon -6
  putPermanentFromHandOrGraveyardOntoBattlefield: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'putPermanentFromHandOrGraveyardOntoBattlefield'>, ctx) => {
      const seat = playerOf(ctx.trace.state, ctx.controller);
      const candidates = [...seat.hand, ...seat.graveyard]
        .map((oid) => getObject(ctx.trace.state, oid))
        .filter((obj) => cardMatchesTypes(obj.card, [effect.cardType]))
        .sort((a, b) => cardManaValue(b.card) - cardManaValue(a.card));
      const pick = candidates[0];
      if (pick === undefined) return ctx.trace;
      return moveToBattlefieldUnderController(ctx.trace, pick.oid, ctx.controller);
    },
  } satisfies EffectExecution<'putPermanentFromHandOrGraveyardOntoBattlefield'>,

  // 30. Sword of Hearth and Home
  swordBlinkAndRampBasicLand: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'swordBlinkAndRampBasicLand'>, ctx) => {
      let current = ctx.trace;
      let blinkedOid: ObjectId | undefined;
      const chosenTarget = ctx.multiTarget?.[0] ?? ctx.target;
      if (chosenTarget?.kind === 'permanent') {
        const obj = tryObject(current.state, chosenTarget.oid);
        if (obj?.zone === 'battlefield' && obj.owner === ctx.controller) {
          current = moveObject(current, obj.oid, 'exile');
          if (tryObject(current.state, obj.oid)?.zone === 'exile') {
            blinkedOid = obj.oid;
          }
        }
      }
      const basicLand = playerOf(current.state, ctx.controller).library.find((oid) => {
        const c = getObject(current.state, oid).card;
        return c.kind === 'land' && c.supertypes.includes('basic');
      });
      if (blinkedOid !== undefined) {
        current = moveToBattlefieldUnderController(current, blinkedOid, ctx.controller);
      }
      if (basicLand !== undefined) {
        current = moveToBattlefieldUnderController(current, basicLand, ctx.controller);
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'swordBlinkAndRampBasicLand'>,

  // 31. Solitude ETB
  exileTargetAndControllerGainsLifeEqualToPower: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'exileTargetAndControllerGainsLifeEqualToPower'>, ctx) => {
      const chosenTarget = ctx.multiTarget?.[0] ?? ctx.target;
      if (chosenTarget?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, chosenTarget.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const targetController = controllerOf(ctx.trace.state, obj.oid);
      const pwr = Math.max(0, powerOf(ctx.trace.state, obj.oid));
      let current = moveObject(ctx.trace, obj.oid, 'exile');
      if (pwr > 0) current = gainLife(current, targetController, pwr, false);
      return current;
    },
  } satisfies EffectExecution<'exileTargetAndControllerGainsLifeEqualToPower'>,

  // 32. Careful Consideration
  targetPlayerDrawsAndDiscardsEnhancedIfMainPhase: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'targetPlayerDrawsAndDiscardsEnhancedIfMainPhase'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
      const discardCount = isCastDuringYourMainPhase(ctx.trace.state, ctx.controller)
        ? effect.mainPhaseDiscardCount
        : effect.discardCount;
      let current = drawCards(ctx.trace, targetPlayer, effect.drawCount);
      const hand = playerOf(current.state, targetPlayer).hand;
      const toDiscard = hand.slice(Math.max(0, hand.length - discardCount));
      if (toDiscard.length > 0) {
        current = discardFromHand(current, targetPlayer, toDiscard, null);
      }
      return current;
    },
  } satisfies EffectExecution<'targetPlayerDrawsAndDiscardsEnhancedIfMainPhase'>,

  // 33. Return to Dust
  exileTargetAndOptionalSecondIfMainPhase: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'exileTargetAndOptionalSecondIfMainPhase'>, ctx) => {
      let current = ctx.trace;
      const primaryOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      if (primaryOid !== undefined && tryObject(current.state, primaryOid)?.zone === 'battlefield') {
        current = moveObject(current, primaryOid, 'exile');
      }
      if (isCastDuringYourMainPhase(current.state, ctx.controller)) {
        const opp = opponentOf(ctx.controller);
        const second = current.state.battlefield.find(
          (oid) =>
            oid !== primaryOid &&
            controllerOf(current.state, oid) === opp &&
            (hasCardType(current.state, oid, 'artifact') || hasCardType(current.state, oid, 'enchantment')),
        );
        if (second !== undefined) {
          current = moveObject(current, second, 'exile');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'exileTargetAndOptionalSecondIfMainPhase'>,

  // 34. Unholy Heat (Delirium)
  dealDamageEnhancedIfDelirium: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealDamageEnhancedIfDelirium'>, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const amount = hasDelirium(ctx.trace.state, ctx.controller) ? effect.enhancedAmount : effect.amount;
      const recipient: DamageInstance['recipient'] =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : { kind: 'permanent', oid: ctx.target.oid };
      return applyDamage(ctx.trace, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, amount)]);
    },
  } satisfies EffectExecution<'dealDamageEnhancedIfDelirium'>,

  // 35. Nissa, Who Shakes the World +1
  animateLandWithCountersAndKeywordsPermanently: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'animateLandWithCountersAndKeywordsPermanently'>, ctx) => {
      const chosenTarget = ctx.multiTarget?.[0] ?? ctx.target;
      if (chosenTarget?.kind !== 'permanent') return ctx.trace;
      const targetOid = chosenTarget.oid;
      if (tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') return ctx.trace;
      let current = placeCounters(ctx.trace, targetOid, 'plusOnePlusOne', effect.counters);
      current = untapObject(current, targetOid);
      let nextId = current.state.nextId;
      const baseTs = nextId;
      const affects = onlyObject(targetOid);
      const added: ContinuousEffect[] = [
        {
          id: continuousEffectId(nextId++),
          kind: 'typeChange',
          layer: '4',
          affects,
          addTypes: ['creature'],
          removeTypes: [],
          addSubtypes: [effect.subtype],
          removeAllSubtypes: false,
          duration: 'whileSubjectRemains',
          timestamp: baseTs,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
        {
          id: continuousEffectId(nextId++),
          kind: 'abilityChange',
          layer: '6',
          affects,
          addKeywords: [...effect.keywords],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
          duration: 'whileSubjectRemains',
          timestamp: baseTs,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
        {
          id: continuousEffectId(nextId++),
          kind: 'ptSet',
          layer: '7b',
          affects,
          power: 0,
          toughness: 0,
          duration: 'whileSubjectRemains',
          timestamp: baseTs,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
      ];
      return withState(current, {
        ...current.state,
        nextId,
        continuous: [...current.state.continuous, ...added],
      });
    },
  } satisfies EffectExecution<'animateLandWithCountersAndKeywordsPermanently'>,

  // 36. Nissa, Who Shakes the World -8
  createLandsIndestructibleEmblemAndSearchSubtypesTapped: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createLandsIndestructibleEmblemAndSearchSubtypesTapped'>, ctx) => {
      let current = addEmblem(ctx.trace, ctx.controller, {
        name: 'Nissa Lands Emblem',
        abilities: [
          {
            kind: 'static',
            scope: 'landsYouControl',
            subtype: null,
            modifications: [{ kind: 'grantKeyword', keyword: 'indestructible' }],
          },
        ],
      });
      const matches = playerOf(current.state, ctx.controller).library.filter((oid) =>
        getObject(current.state, oid).card.subtypes.includes(effect.subtype),
      );
      for (const oid of matches) {
        current = moveToBattlefieldUnderController(current, oid, ctx.controller, true);
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'createLandsIndestructibleEmblemAndSearchSubtypesTapped'>,

  // 37. Lolth, Spider Queen -8
  createCombatDamageLifeFloorEmblem: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createCombatDamageLifeFloorEmblem'>, ctx) => {
      const existing = ctx.trace.state.combatDamageLifeFloorEmblems ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        combatDamageLifeFloorEmblems: [...existing, { player: ctx.controller, floor: effect.floor }],
      });
    },
  } satisfies EffectExecution<'createCombatDamageLifeFloorEmblem'>,

  // 38. Saheeli, Sublime Artificer -2
  artifactBecomesCopyOfAnotherControlledUntilEot: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'artifactBecomesCopyOfAnotherControlledUntilEot'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      if (tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield') return ctx.trace;
      const otherCandidates = ctx.trace.state.battlefield
        .filter(
          (oid) =>
            oid !== targetOid &&
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            (hasCardType(ctx.trace.state, oid, 'artifact') || hasCardType(ctx.trace.state, oid, 'creature')),
        )
        .sort(
          (a, b) =>
            cardManaValue(getObject(ctx.trace.state, b).card) -
            cardManaValue(getObject(ctx.trace.state, a).card),
        );
      const templateOid = otherCandidates[0];
      if (templateOid === undefined) return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const ts = nextId;
      const copyEffect: ContinuousEffect = {
        id: continuousEffectId(nextId++),
        kind: 'copy',
        layer: '1',
        affects: onlyObject(targetOid),
        copyOf: templateOid,
        duration: 'endOfTurn',
        timestamp: ts,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const addArtifactType: ContinuousEffect = {
        id: continuousEffectId(nextId++),
        kind: 'typeChange',
        layer: '4',
        affects: onlyObject(targetOid),
        addTypes: ['artifact'],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
        duration: 'endOfTurn',
        timestamp: ts,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, copyEffect, addArtifactType],
      });
    },
  } satisfies EffectExecution<'artifactBecomesCopyOfAnotherControlledUntilEot'>,

  // 39. Return of the Wildspeaker
  drawEqualToGreatestPowerNonSubtype: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'drawEqualToGreatestPowerNonSubtype'>, ctx) => {
      let maxPower = 0;
      for (const oid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
        if (!isCreatureObject(ctx.trace.state, oid)) continue;
        if (hasSubtype(ctx.trace.state, oid, effect.excludedSubtype)) continue;
        const p = powerOf(ctx.trace.state, oid);
        if (p > maxPower) maxPower = p;
      }
      return maxPower > 0 ? drawCards(ctx.trace, ctx.controller, maxPower) : ctx.trace;
    },
  } satisfies EffectExecution<'drawEqualToGreatestPowerNonSubtype'>,

  // 40. Syphon Flesh
  eachOtherPlayerSacrificesAndCreateTokensPerSacrificed: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'eachOtherPlayerSacrificesAndCreateTokensPerSacrificed'>, ctx) => {
      const opp = opponentOf(ctx.controller);
      const creatures = ctx.trace.state.battlefield
        .filter((oid) => controllerOf(ctx.trace.state, oid) === opp && isCreatureObject(ctx.trace.state, oid))
        .sort((a, b) => powerOf(ctx.trace.state, a) - powerOf(ctx.trace.state, b));
      const victim = creatures[0];
      if (victim === undefined) return ctx.trace;
      let current = sacrificePermanent(ctx.trace, victim, opp);
      current = createToken(current, ctx.controller, toTokenSpec(effect.token));
      return current;
    },
  } satisfies EffectExecution<'eachOtherPlayerSacrificesAndCreateTokensPerSacrificed'>,

  // 41. Court of Bounty
  monarchUpkeepPutLandOrCreatureFromHand: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'monarchUpkeepPutLandOrCreatureFromHand'>, ctx) => {
      const isMonarch = ctx.trace.state.monarch === ctx.controller;
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const eligible = hand
        .map((oid) => getObject(ctx.trace.state, oid))
        .filter((obj) => obj.card.kind === 'land' || (isMonarch && obj.card.kind === 'creature'))
        .sort((a, b) => cardManaValue(b.card) - cardManaValue(a.card));
      const pick = eligible[0];
      if (pick === undefined) return ctx.trace;
      return moveToBattlefieldUnderController(ctx.trace, pick.oid, ctx.controller);
    },
  } satisfies EffectExecution<'monarchUpkeepPutLandOrCreatureFromHand'>,

  // 42. Banefire
  banefireVariableDamage: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'banefireVariableDamage'>, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const amount = ctx.x ?? 0;
      if (amount <= 0) return ctx.trace;
      const preventable = amount < effect.threshold;
      const recipient: DamageInstance['recipient'] =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : { kind: 'permanent', oid: ctx.target.oid };
      return applyDamage(ctx.trace, [
        noncombatDamage(ctx.sourceOid, ctx.controller, recipient, amount, preventable),
      ]);
    },
  } satisfies EffectExecution<'banefireVariableDamage'>,

  // 43. Emeria's Call
  nonSubtypeCreaturesGainIndestructibleUntilNextTurn: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'nonSubtypeCreaturesGainIndestructibleUntilNextTurn'>, ctx) => {
      const targets = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          isCreatureObject(ctx.trace.state, oid) &&
          !hasSubtype(ctx.trace.state, oid, effect.excludedSubtype),
      );
      if (targets.length === 0) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      const grant: ContinuousEffect = {
        id,
        kind: 'abilityChange',
        layer: '6',
        affects: objectFilter({ oids: targets }),
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'indestructible' }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
        duration: { untilNextTurnOf: ctx.controller },
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, grant],
      });
    },
  } satisfies EffectExecution<'nonSubtypeCreaturesGainIndestructibleUntilNextTurn'>,

  // 44. Legion Warboss
  createTokenWithHasteAttacksIfAble: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createTokenWithHasteAttacksIfAble'>, ctx) => {
      const before = new Set(ctx.trace.state.battlefield);
      let current = createToken(ctx.trace, ctx.controller, toTokenSpec(effect.token));
      const createdOid = current.state.battlefield.find((id) => !before.has(id));
      if (createdOid !== undefined) {
        current = addHasteContinuous(current, createdOid, ctx.sourceOid);
        current = withState(current, {
          ...current.state,
          turnCombatRules: [
            ...current.state.turnCombatRules,
            { rule: 'attacksThisTurnIfAble', sourceOid: ctx.sourceOid, subject: createdOid },
          ],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'createTokenWithHasteAttacksIfAble'>,

  // 45. Liliana, the Last Hope -2
  millAndMayReturnCreatureFromGraveyardToHand: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'millAndMayReturnCreatureFromGraveyardToHand'>, ctx) => {
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        const lib = playerOf(current.state, ctx.controller).library;
        if (lib.length === 0) break;
        current = moveObject(current, lib[0]!, 'graveyard');
      }
      const candidates = playerOf(current.state, ctx.controller)
        .graveyard.map((oid) => getObject(current.state, oid))
        .filter((obj) => obj.card.kind === 'creature')
        .sort((a, b) => cardManaValue(b.card) - cardManaValue(a.card));
      const pick = candidates[0];
      if (pick !== undefined) {
        current = moveObject(current, pick.oid, 'hand');
      }
      return current;
    },
  } satisfies EffectExecution<'millAndMayReturnCreatureFromGraveyardToHand'>,

  // 46. Nahiri, the Harbinger -2
  exileEnchantmentOrTappedArtifactOrCreature: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'exileEnchantmentOrTappedArtifactOrCreature'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const legal =
        hasCardType(ctx.trace.state, obj.oid, 'enchantment') ||
        (obj.tapped &&
          (hasCardType(ctx.trace.state, obj.oid, 'artifact') ||
            hasCardType(ctx.trace.state, obj.oid, 'creature')));
      if (!legal) return ctx.trace;
      return moveObject(ctx.trace, obj.oid, 'exile');
    },
  } satisfies EffectExecution<'exileEnchantmentOrTappedArtifactOrCreature'>,

  // 47. Oko, Thief of Crowns -5
  exchangeControlOfOwnPermanentAndOpponentSmallCreature: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'exchangeControlOfOwnPermanentAndOpponentSmallCreature'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const ownOid = ctx.target.oid;
      if (tryObject(ctx.trace.state, ownOid)?.zone !== 'battlefield') return ctx.trace;
      const opp = opponentOf(ctx.controller);
      const oppCandidates = ctx.trace.state.battlefield
        .filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === opp &&
            isCreatureObject(ctx.trace.state, oid) &&
            powerOf(ctx.trace.state, oid) <= effect.maxPower,
        )
        .sort((a, b) => powerOf(ctx.trace.state, b) - powerOf(ctx.trace.state, a));
      const oppOid = oppCandidates[0];
      if (oppOid === undefined) return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const ts = nextId;
      const giveOwn: ContinuousEffect = {
        id: continuousEffectId(nextId++),
        kind: 'control',
        layer: '2',
        affects: onlyObject(ownOid),
        controller: opp,
        duration: 'whileSubjectRemains',
        timestamp: ts,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const takeOpp: ContinuousEffect = {
        id: continuousEffectId(nextId++),
        kind: 'control',
        layer: '2',
        affects: onlyObject(oppOid),
        controller: ctx.controller,
        duration: 'whileSubjectRemains',
        timestamp: ts,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, giveOwn, takeOpp],
      });
    },
  } satisfies EffectExecution<'exchangeControlOfOwnPermanentAndOpponentSmallCreature'>,

  // 48. Ilharg / WAR God-Eternals
  putDepartedSourceIntoOwnerLibraryThirdFromTop: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'putDepartedSourceIntoOwnerLibraryThirdFromTop'>, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj === undefined || (obj.zone !== 'graveyard' && obj.zone !== 'exile')) return ctx.trace;
      return putOnLibrary(ctx.trace, obj.oid, 'thirdFromTop');
    },
  } satisfies EffectExecution<'putDepartedSourceIntoOwnerLibraryThirdFromTop'>,

  // 49. Allosaurus Shepherd
  setSubtypeCreaturesBasePtAndAddSubtypeUntilEot: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'setSubtypeCreaturesBasePtAndAddSubtypeUntilEot'>, ctx) => {
      const targets = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          isCreatureObject(ctx.trace.state, oid) &&
          hasSubtype(ctx.trace.state, oid, effect.subtype),
      );
      if (targets.length === 0) return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const ts = nextId;
      const affects = objectFilter({ oids: targets });
      const added: ContinuousEffect[] = [
        {
          id: continuousEffectId(nextId++),
          kind: 'typeChange',
          layer: '4',
          affects,
          addTypes: [],
          removeTypes: [],
          addSubtypes: [effect.addedSubtype],
          removeAllSubtypes: false,
          duration: 'endOfTurn',
          timestamp: ts,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
        {
          id: continuousEffectId(nextId++),
          kind: 'ptSet',
          layer: '7b',
          affects,
          power: effect.power,
          toughness: effect.toughness,
          duration: 'endOfTurn',
          timestamp: ts,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
      ];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, ...added],
      });
    },
  } satisfies EffectExecution<'setSubtypeCreaturesBasePtAndAddSubtypeUntilEot'>,

  // 50. Earthshaker Giant
  pumpOtherControlledCreaturesAndGrantKeywordUntilEot: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'pumpOtherControlledCreaturesAndGrantKeywordUntilEot'>, ctx) => {
      const targets = ctx.trace.state.battlefield.filter(
        (oid) =>
          oid !== ctx.sourceOid &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          isCreatureObject(ctx.trace.state, oid),
      );
      if (targets.length === 0) return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const ts = nextId;
      const affects = objectFilter({ oids: targets });
      const added: ContinuousEffect[] = [
        {
          id: continuousEffectId(nextId++),
          kind: 'ptMod',
          layer: '7c',
          affects,
          power: effect.power,
          toughness: effect.toughness,
          duration: 'endOfTurn',
          timestamp: ts,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
        {
          id: continuousEffectId(nextId++),
          kind: 'abilityChange',
          layer: '6',
          affects,
          addKeywords: [effect.keyword],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
          duration: 'endOfTurn',
          timestamp: ts,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        },
      ];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, ...added],
      });
    },
  } satisfies EffectExecution<'pumpOtherControlledCreaturesAndGrantKeywordUntilEot'>,
} as const;

export const pareto31aCubePreconsPause = {
  drawAndPutFromHandOnTopOfLibrary: (ctx) => {
    if (ctx.step.effect.kind !== 'drawAndPutFromHandOnTopOfLibrary') return 'continue';
    const afterDraw = drawCards(ctx.current, ctx.controller, ctx.step.effect.drawCount);
    return pausePutHandCardsOnLibrary(ctx, afterDraw, {
      position: 'top',
      putCount: ctx.step.effect.putCount,
      optional: false,
      prompt: 'Choose a card from your hand to put on top of your library',
    });
  },
  lookAtTopOfTargetPlayersLibraryMayPutOnBottom: (ctx) => {
    if (ctx.step.effect.kind !== 'lookAtTopOfTargetPlayersLibraryMayPutOnBottom') return 'continue';
    const targetPlayer =
      ctx.step.target?.kind === 'player' ? ctx.step.target.player : opponentOf(ctx.controller);
    const lib = playerOf(ctx.current.state, targetPlayer).library;
    if (lib.length === 0) return 'continue';
    const topOid = lib[0]!;
    return pauseChooseFromRevealedZone(ctx, ctx.current, {
      player: ctx.controller,
      prompt: "You may put the top card of that player's library on the bottom of their library",
      action: 'putOnBottom',
      prefix: 'bottom',
      candidates: [topOid],
      optional: true,
      revealedOids: [topOid],
    });
  },
  mayPutCardFromHandOnBottomThenDraw: (ctx) => {
    if (ctx.step.effect.kind !== 'mayPutCardFromHandOnBottomThenDraw') return 'continue';
    const hand = playerOf(ctx.current.state, ctx.controller).hand;
    if (hand.length === 0) return 'continue';
    const n = ctx.step.effect.count ?? 1;
    return pausePutHandCardsOnLibrary(ctx, ctx.current, {
      position: 'bottom',
      putCount: Math.min(n, hand.length),
      optional: true,
      prompt: 'You may put a card from your hand on the bottom of your library',
      drawAfterCount: n,
    });
  },
} satisfies {
  readonly drawAndPutFromHandOnTopOfLibrary: ResolutionPause;
  readonly lookAtTopOfTargetPlayersLibraryMayPutOnBottom: ResolutionPause;
  readonly mayPutCardFromHandOnBottomThenDraw: ResolutionPause;
};
