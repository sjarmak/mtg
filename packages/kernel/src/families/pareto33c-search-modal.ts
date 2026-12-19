/**
 * Pareto 33C CR-faithful kernel executions for Library Search, Graveyard, and Modal clusters.
 */
import {
  cardManaValue,
  mana,
  printedCardTypes,
  type Card,
  type CardFilter,
  type EffectOf,
  type TokenSpec,
} from '@mtg/dsl';
import { onlyObject, type ContinuousEffect } from '../continuous';
import { counterStackEntry } from '../counter';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { lookupObject } from '../object-table';
import { nextBelow } from '../rng';
import { discardFromHand } from '../scry';
import { apnapOrder, type GameState } from '../state';
import { playerOf, putObject, withState, type Trace } from '../trace';
import { cardMatchesCardFilter } from '../zone-filter';
import {
  createToken,
  drawCards,
  getObject,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

function noncombatDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
): DamageInstance {
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
  };
}

function addHasteContinuous(
  trace: Trace,
  targetOid: ObjectId,
  sourceOid: ObjectId,
  duration: 'endOfTurn' | 'permanent' = 'endOfTurn',
): Trace {
  const effect: ContinuousEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'abilityChange',
    layer: '6',
    affects: onlyObject(targetOid),
    addKeywords: ['haste'],
    removeKeywords: [],
    addKeywordAbilities: [],
    removeKeywordAbilities: [],
    addAbilities: [],
    removeAll: false,
    prohibitActivation: false,
    duration,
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

function addPermanentControlChange(
  trace: Trace,
  targetOid: ObjectId,
  newController: PlayerId,
  sourceOid: ObjectId,
): Trace {
  const effect: ContinuousEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'control',
    layer: '2',
    affects: onlyObject(targetOid),
    controller: newController,
    duration: 'permanent',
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

function addCantActivateAbilitiesThisTurn(trace: Trace, targetOid: ObjectId, sourceOid: ObjectId): Trace {
  const effect: ContinuousEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'abilityChange',
    layer: '6',
    affects: onlyObject(targetOid),
    addKeywords: [],
    removeKeywords: [],
    addKeywordAbilities: [],
    removeKeywordAbilities: [],
    addAbilities: [],
    removeAll: false,
    prohibitActivation: true,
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

function scoreCardForSearch(card: Card): number {
  if (card.kind === 'land') return 1;
  return 2 + cardManaValue(card);
}

function bestMatchingOids(
  state: GameState,
  oids: readonly ObjectId[],
  controller: PlayerId,
  filter: CardFilter | undefined,
  maxCount: number,
  extra?: (card: Card) => boolean,
): ObjectId[] {
  const matches = oids.filter((oid) => {
    const obj = lookupObject(state.objects, oid);
    if (obj === undefined) return false;
    if (filter !== undefined && !cardMatchesCardFilter(obj.card, controller, filter)) return false;
    if (extra !== undefined && !extra(obj.card)) return false;
    return true;
  });
  return [...matches]
    .sort(
      (a, b) => scoreCardForSearch(getObject(state, b).card) - scoreCardForSearch(getObject(state, a).card),
    )
    .slice(0, maxCount);
}

function isBasicLandCard(card: Card): boolean {
  return card.kind === 'land' && card.supertypes.includes('basic');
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

function scheduleDelayedEndStepLeave(
  trace: Trace,
  oid: ObjectId,
  controller: PlayerId,
  leave: 'sacrifice' | 'exile' | 'returnToHand',
): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj?.zone !== 'battlefield') return trace;
  const incarnation = obj.incarnation ?? 0;
  if (leave === 'sacrifice') {
    return withState(trace, {
      ...trace.state,
      delayedSacrificeAtEndStep: [
        ...(trace.state.delayedSacrificeAtEndStep ?? []),
        { oid, incarnation, controller },
      ],
    });
  }
  if (leave === 'exile') {
    return withState(trace, {
      ...trace.state,
      delayedEndStepExiles: [...(trace.state.delayedEndStepExiles ?? []), { oid, incarnation }],
    });
  }
  return withState(trace, {
    ...trace.state,
    delayedReturnToHandAtEndStep: [...(trace.state.delayedReturnToHandAtEndStep ?? []), { oid, incarnation }],
  });
}

function hasThreshold(state: GameState, player: PlayerId): boolean {
  return playerOf(state, player).graveyard.length >= 7;
}

function hasFerocious(state: GameState, player: PlayerId): boolean {
  return state.battlefield.some(
    (oid) => controllerOf(state, oid) === player && isCreatureObject(state, oid) && powerOf(state, oid) >= 4,
  );
}

function searchBasicLandsToBattlefield(
  trace: Trace,
  player: PlayerId,
  maxCount: number,
  tapped: boolean,
): Trace {
  let current = trace;
  const lib = playerOf(current.state, player).library;
  const chosen = lib.filter((oid) => isBasicLandCard(getObject(current.state, oid).card)).slice(0, maxCount);
  for (const oid of chosen) {
    current = moveToBattlefieldUnderController(current, oid, player, tapped);
  }
  return shuffleLibrary(current, player);
}

function cardPower(card: Card): number {
  return card.kind === 'creature' && typeof card.power === 'number' ? card.power : 0;
}

function cardSubtypesOf(card: Card): readonly string[] {
  return 'subtypes' in card && card.subtypes !== undefined ? card.subtypes : [];
}

function markAttacking(trace: Trace, oid: ObjectId, defender: PlayerId): Trace {
  const existing = trace.state.combat.attacks.some((a) => a.oid === oid);
  if (existing) return trace;
  return withState(trace, {
    ...trace.state,
    combat: {
      ...trace.state.combat,
      attacks: [...trace.state.combat.attacks, { oid, defender }],
    },
  });
}

export const pareto33cSearchModalExecution = {
  // =========================================================================
  // Zero-field kinds
  // =========================================================================

  searchLibrarySameManaValueAsSource: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'searchLibrarySameManaValueAsSource'>, ctx) => {
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      const targetMv = sourceObj !== undefined ? cardManaValue(sourceObj.card) : 0;
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const chosen = bestMatchingOids(
        ctx.trace.state,
        lib,
        ctx.controller,
        undefined,
        1,
        (card) => cardManaValue(card) === targetMv,
      );
      let current = ctx.trace;
      if (chosen[0] !== undefined) {
        current = moveObject(current, chosen[0], 'hand');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'searchLibrarySameManaValueAsSource'>,

  discardToSearchSameManaValue: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'discardToSearchSameManaValue'>, ctx) => {
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const nonland = hand.find((oid) => getObject(ctx.trace.state, oid).card.kind !== 'land');
      if (nonland === undefined) return ctx.trace;
      const mv = cardManaValue(getObject(ctx.trace.state, nonland).card);
      let current = discardFromHand(ctx.trace, ctx.controller, [nonland], null);
      const lib = playerOf(current.state, ctx.controller).library;
      const chosen = bestMatchingOids(
        current.state,
        lib,
        ctx.controller,
        undefined,
        1,
        (card) => cardManaValue(card) === mv,
      );
      if (chosen[0] !== undefined) {
        current = moveObject(current, chosen[0], 'hand');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'discardToSearchSameManaValue'>,

  searchLibraryAndGiveControlToOpponent: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'searchLibraryAndGiveControlToOpponent'>, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const chosen = bestMatchingOids(ctx.trace.state, lib, ctx.controller, undefined, 1);
      let current = ctx.trace;
      if (chosen[0] !== undefined) {
        current = moveObject(current, chosen[0], 'hand');
      }
      current = shuffleLibrary(current, ctx.controller);
      const sourceObj = tryObject(current.state, ctx.sourceOid);
      if (sourceObj?.zone === 'battlefield') {
        current = addPermanentControlChange(
          current,
          ctx.sourceOid,
          opponentOf(ctx.controller),
          ctx.sourceOid,
        );
      }
      return current;
    },
  } satisfies EffectExecution<'searchLibraryAndGiveControlToOpponent'>,

  searchLibrarySameNameFromHandOrHellbent: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'searchLibrarySameNameFromHandOrHellbent'>, ctx) => {
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      let current = ctx.trace;
      if (hand.length === 0) {
        // Hellbent: search for any card
        const chosen = bestMatchingOids(current.state, lib, ctx.controller, undefined, 1);
        if (chosen[0] !== undefined) {
          current = moveObject(current, chosen[0], 'hand');
        }
        return shuffleLibrary(current, ctx.controller);
      }
      // Reveal a card in hand that has a same-name copy in library if possible
      const libNames = new Set(lib.map((oid) => getObject(current.state, oid).card.name));
      const revealedOid =
        hand.find((oid) => libNames.has(getObject(current.state, oid).card.name)) ?? hand[0]!;
      const revealedName = getObject(current.state, revealedOid).card.name;
      const match = lib.find((oid) => getObject(current.state, oid).card.name === revealedName);
      if (match !== undefined) {
        current = moveObject(current, match, 'hand');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'searchLibrarySameNameFromHandOrHellbent'>,

  eachOpponentLosesLifePerCreatureTheyControl: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'eachOpponentLosesLifePerCreatureTheyControl'>, ctx) => {
      let current = ctx.trace;
      for (const player of apnapOrder(current.state)) {
        if (player === ctx.controller) continue;
        const creatures = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === player && isCreatureObject(current.state, oid),
        ).length;
        if (creatures > 0) {
          current = loseLife(current, player, creatures);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'eachOpponentLosesLifePerCreatureTheyControl'>,

  returnAllOtherNonlandPermanentsToHands: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'returnAllOtherNonlandPermanentsToHands'>, ctx) => {
      let current = ctx.trace;
      const toBounce = current.state.battlefield.filter(
        (oid) => oid !== ctx.sourceOid && !hasCardType(current.state, oid, 'land'),
      );
      for (const oid of toBounce) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = moveObject(current, oid, 'hand');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'returnAllOtherNonlandPermanentsToHands'>,

  // =========================================================================
  // Target-only kinds
  // =========================================================================

  counterSpellToLibraryTop: {
    recheck: 'spellOnStack',
    apply: (_effect: EffectOf<'counterSpellToLibraryTop'>, ctx) => {
      if (ctx.target?.kind !== 'spell') return ctx.trace;
      const targetOid = ctx.target.oid;
      const wasOnStack = ctx.trace.state.stack.some((entry) => entry.oid === targetOid);
      if (!wasOnStack) return ctx.trace;
      const countered = counterStackEntry(ctx.trace, targetOid, ctx.sourceOid, ctx.sourceOid);
      const stillOnStack = countered.state.stack.some((entry) => entry.oid === targetOid);
      if (stillOnStack) return countered;
      // Only move real cards (not spell copies) to top of owner's library.
      const obj = tryObject(countered.state, targetOid);
      if (obj === undefined || obj.zone === 'library') return countered;
      return putOnLibrary(countered, targetOid, 'top');
    },
  } satisfies EffectExecution<'counterSpellToLibraryTop'>,

  targetPlayerDiscardsHandDrawsSame: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'targetPlayerDiscardsHandDrawsSame'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const hand = [...playerOf(ctx.trace.state, targetPlayer).hand];
      let current = ctx.trace;
      for (const oid of hand) {
        if (tryObject(current.state, oid)?.zone === 'hand') {
          current = discardFromHand(current, targetPlayer, [oid], null);
        }
      }
      return hand.length > 0 ? drawCards(current, targetPlayer, hand.length) : current;
    },
  } satisfies EffectExecution<'targetPlayerDiscardsHandDrawsSame'>,

  targetOpponentSacrificesAttackingCreature: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'targetOpponentSacrificesAttackingCreature'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const attackers = ctx.trace.state.combat.attacks
        .map((a) => a.oid)
        .filter(
          (oid) =>
            tryObject(ctx.trace.state, oid)?.zone === 'battlefield' &&
            controllerOf(ctx.trace.state, oid) === targetPlayer,
        );
      if (attackers.length === 0) return ctx.trace;
      const weakest = [...attackers].sort(
        (a, b) => powerOf(ctx.trace.state, a) - powerOf(ctx.trace.state, b),
      )[0]!;
      return sacrificePermanent(ctx.trace, weakest, targetPlayer);
    },
  } satisfies EffectExecution<'targetOpponentSacrificesAttackingCreature'>,

  ownerPutsTargetOnTopOrBottomOfLibrary: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'ownerPutsTargetOnTopOrBottomOfLibrary'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      return putOnLibrary(ctx.trace, ctx.target.oid, 'top');
    },
  } satisfies EffectExecution<'ownerPutsTargetOnTopOrBottomOfLibrary'>,

  tapPermanentLockActivatedAbilitiesThisTurn: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'tapPermanentLockActivatedAbilitiesThisTurn'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const tapped = obj.tapped ? ctx.trace : tapObject(ctx.trace, ctx.target.oid);
      return addCantActivateAbilitiesThisTurn(tapped, ctx.target.oid, ctx.sourceOid);
    },
  } satisfies EffectExecution<'tapPermanentLockActivatedAbilitiesThisTurn'>,

  // =========================================================================
  // Parameterized Library Search kinds
  // =========================================================================

  sacrificeLandThenSearchBasicLands: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'sacrificeLandThenSearchBasicLands'>, ctx) => {
      let current = ctx.trace;
      const lands = current.state.battlefield.filter(
        (oid) =>
          controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'land'),
      );
      if (lands[0] !== undefined) {
        current = sacrificePermanent(current, lands[0], ctx.controller);
      }
      const searchCount =
        effect.enhancedCondition === 'ferocious' &&
        effect.enhancedCount !== undefined &&
        hasFerocious(current.state, ctx.controller)
          ? effect.enhancedCount
          : effect.count;
      return searchBasicLandsToBattlefield(current, ctx.controller, searchCount, effect.tapped === true);
    },
  } satisfies EffectExecution<'sacrificeLandThenSearchBasicLands'>,

  thresholdSearchBasicLands: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'thresholdSearchBasicLands'>, ctx) => {
      const count = hasThreshold(ctx.trace.state, ctx.controller) ? effect.thresholdCount : effect.baseCount;
      return searchBasicLandsToBattlefield(ctx.trace, ctx.controller, count, effect.tapped === true);
    },
  } satisfies EffectExecution<'thresholdSearchBasicLands'>,

  eachPlayerMaySearchBasicLands: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'eachPlayerMaySearchBasicLands'>, ctx) => {
      let current = ctx.trace;
      for (const player of apnapOrder(current.state)) {
        current = searchBasicLandsToBattlefield(current, player, effect.count, effect.tapped === true);
      }
      return current;
    },
  } satisfies EffectExecution<'eachPlayerMaySearchBasicLands'>,

  replaceNonbasicsWithBasicLands: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'replaceNonbasicsWithBasicLands'>, ctx) => {
      let current = ctx.trace;
      const landLossCounts = new Map<PlayerId, number>();
      if (effect.mode === 'destroyNonbasicLands') {
        const nonbasics = current.state.battlefield.filter(
          (oid) =>
            hasCardType(current.state, oid, 'land') &&
            !characteristicsOf(current.state, oid).supertypes.includes('basic'),
        );
        const controllers = new Map(nonbasics.map((oid) => [oid, controllerOf(current.state, oid)]));
        current = destroyPermanents(
          current,
          nonbasics.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
        );
        for (const oid of nonbasics) {
          if (tryObject(current.state, oid)?.zone !== 'battlefield') {
            const owner = controllers.get(oid)!;
            landLossCounts.set(owner, (landLossCounts.get(owner) ?? 0) + 1);
          }
        }
      } else {
        for (const player of apnapOrder(current.state)) {
          const targets = current.state.battlefield.filter((oid) => {
            if (controllerOf(current.state, oid) !== player) return false;
            const chars = characteristicsOf(current.state, oid);
            return (
              chars.cardTypes.includes('artifact') ||
              chars.cardTypes.includes('enchantment') ||
              (chars.cardTypes.includes('land') && !chars.supertypes.includes('basic'))
            );
          });
          for (const oid of targets) {
            if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
            const wasLand = hasCardType(current.state, oid, 'land');
            current = sacrificePermanent(current, oid, player);
            if (wasLand && tryObject(current.state, oid)?.zone !== 'battlefield') {
              landLossCounts.set(player, (landLossCounts.get(player) ?? 0) + 1);
            }
          }
        }
      }
      for (const player of apnapOrder(current.state)) {
        const count = landLossCounts.get(player) ?? 0;
        if (count > 0) {
          current = searchBasicLandsToBattlefield(current, player, count, effect.tapped === true);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'replaceNonbasicsWithBasicLands'>,

  temptingOfferSearchOrReanimate: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'temptingOfferSearchOrReanimate'>, ctx) => {
      let current = ctx.trace;
      if (effect.mode === 'searchLandToBattlefield') {
        const searchedPlayers = new Set<PlayerId>();
        const takeLand = (player: PlayerId): boolean => {
          const lib = playerOf(current.state, player).library;
          const land = lib.find((oid) => getObject(current.state, oid).card.kind === 'land');
          if (land === undefined) return false;
          current = moveToBattlefieldUnderController(current, land, player, false);
          searchedPlayers.add(player);
          return true;
        };
        takeLand(ctx.controller);
        let oppAccepted = 0;
        for (const player of apnapOrder(current.state)) {
          if (player === ctx.controller) continue;
          if (takeLand(player)) oppAccepted += 1;
        }
        for (let i = 0; i < oppAccepted; i += 1) {
          takeLand(ctx.controller);
        }
        for (const player of searchedPlayers) {
          current = shuffleLibrary(current, player);
        }
        return current;
      }
      // reanimateCreature
      const reanimateOne = (player: PlayerId): boolean => {
        const gy = playerOf(current.state, player).graveyard;
        const best = bestMatchingOids(current.state, gy, player, { cardTypes: ['creature'] }, 1)[0];
        if (best === undefined) return false;
        current = moveToBattlefieldUnderController(current, best, player, false);
        return true;
      };
      reanimateOne(ctx.controller);
      let oppAccepted = 0;
      for (const player of apnapOrder(current.state)) {
        if (player === ctx.controller) continue;
        if (reanimateOne(player)) oppAccepted += 1;
      }
      for (let i = 0; i < oppAccepted; i += 1) {
        reanimateOne(ctx.controller);
      }
      return current;
    },
  } satisfies EffectExecution<'temptingOfferSearchOrReanimate'>,

  searchLibraryAndCastFree: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'searchLibraryAndCastFree'>, ctx) => {
      let current = ctx.trace;
      if (effect.unattachSource === true) {
        const src = tryObject(current.state, ctx.sourceOid);
        if (src?.zone === 'battlefield' && src.attachedTo !== undefined) {
          const { attachedTo: _removed, ...detached } = src;
          current = withState(current, putObject(current.state, detached));
        }
      }
      const lib = playerOf(current.state, ctx.controller).library;
      const chosen = bestMatchingOids(
        current.state,
        lib,
        ctx.controller,
        effect.filter,
        1,
        (card) => effect.maxManaValue === undefined || cardManaValue(card) <= effect.maxManaValue,
      )[0];
      if (chosen !== undefined) {
        current = moveObject(current, chosen, 'exile');
        const exiled = tryObject(current.state, chosen);
        if (exiled?.zone === 'exile') {
          current = withState(
            current,
            putObject(current.state, {
              ...exiled,
              exileCastPermission: {
                player: ctx.controller,
                turn: current.state.turn.number,
              },
            }),
          );
        }
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'searchLibraryAndCastFree'>,

  searchLibraryExileAndPlayUntilEot: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'searchLibraryExileAndPlayUntilEot'>, ctx) => {
      const targetPlayer =
        effect.libraryScope === 'damagedPlayerLibrary'
          ? (ctx.triggeringPlayer ?? opponentOf(ctx.controller))
          : ctx.controller;
      const lib = playerOf(ctx.trace.state, targetPlayer).library;
      const maxCount = effect.anyNumber === true ? lib.length : 1;
      const chosen = bestMatchingOids(ctx.trace.state, lib, ctx.controller, effect.filter, maxCount);
      let current = ctx.trace;
      for (const oid of chosen) {
        current = moveObject(current, oid, 'exile');
        const exiled = tryObject(current.state, oid);
        if (exiled?.zone === 'exile') {
          current = withState(
            current,
            putObject(current.state, {
              ...exiled,
              ...(effect.withoutPayingManaCost === true
                ? {
                    exileCastPermission: {
                      player: ctx.controller,
                      turn: current.state.turn.number,
                    },
                  }
                : {
                    exilePlayPermission: {
                      player: ctx.controller,
                      turn: current.state.turn.number,
                    },
                  }),
            }),
          );
        }
      }
      return shuffleLibrary(current, targetPlayer);
    },
  } satisfies EffectExecution<'searchLibraryExileAndPlayUntilEot'>,

  searchLibrarySubtypeOrNamedToBattlefield: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'searchLibrarySubtypeOrNamedToBattlefield'>, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const named = lib.find((oid) => getObject(ctx.trace.state, oid).card.name === effect.cardName);
      let current = ctx.trace;
      if (named !== undefined) {
        current = moveToBattlefieldUnderController(current, named, ctx.controller, false);
      } else {
        const chosen = bestMatchingOids(
          current.state,
          lib,
          ctx.controller,
          { subtypes: [effect.subtype] },
          1,
        )[0];
        if (chosen !== undefined) {
          current = moveObject(current, chosen, 'hand');
        }
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'searchLibrarySubtypeOrNamedToBattlefield'>,

  // =========================================================================
  // Parameterized Graveyard kinds
  // =========================================================================

  exileFromGraveyardAdvanced: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'exileFromGraveyardAdvanced'>, ctx) => {
      let current = ctx.trace;
      if (effect.mode === 'eachOpponentsGraveyard') {
        for (const player of apnapOrder(current.state)) {
          if (player === ctx.controller) continue;
          for (const oid of [...playerOf(current.state, player).graveyard]) {
            current = moveObject(current, oid, 'exile');
          }
        }
        return current;
      }
      if (effect.mode === 'allMatchingTargetPlayerGainLife') {
        const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
        const matching = playerOf(current.state, targetPlayer).graveyard.filter(
          (oid) =>
            effect.filter === undefined ||
            cardMatchesCardFilter(getObject(current.state, oid).card, ctx.controller, effect.filter),
        );
        let exiledCount = 0;
        for (const oid of matching) {
          current = moveObject(current, oid, 'exile');
          if (tryObject(current.state, oid)?.zone === 'exile') exiledCount += 1;
        }
        if (exiledCount > 0) {
          current = gainLife(current, ctx.controller, exiledCount * (effect.lifePerCard ?? 1), false);
        }
        return current;
      }
      if (effect.mode === 'targetCardConditionalManaOrDrain') {
        const targetOid =
          ctx.target?.kind === 'card' || ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
        const obj = targetOid !== undefined ? tryObject(current.state, targetOid) : undefined;
        if (obj?.zone !== 'graveyard') return current;
        const wasLand = obj.card.kind === 'land';
        current = moveObject(current, obj.oid, 'exile');
        if (tryObject(current.state, obj.oid)?.zone !== 'exile') return current;
        if (wasLand) {
          const color = effect.manaColors?.[0] ?? 'R';
          return addManaToPool(current, ctx.controller, ctx.sourceOid, color, 1);
        }
        const drain = effect.drainIfCreature ?? 2;
        current = gainLife(current, ctx.controller, drain, false);
        for (const player of apnapOrder(current.state)) {
          if (player === ctx.controller) continue;
          current = applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player }, drain),
          ]);
        }
        return current;
      }
      // upToTarget
      const targetOids: ObjectId[] = [];
      if (ctx.multiTarget !== undefined && ctx.multiTarget.length > 0) {
        for (const t of ctx.multiTarget) {
          if (t.kind === 'card' || t.kind === 'permanent') targetOids.push(t.oid);
        }
      } else if (ctx.target?.kind === 'card' || ctx.target?.kind === 'permanent') {
        targetOids.push(ctx.target.oid);
      }
      let creatureCount = 0;
      for (const oid of targetOids) {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'graveyard') continue;
        const wasCreature = printedCardTypes(obj.card).includes('creature');
        current = moveObject(current, oid, 'exile');
        if (tryObject(current.state, oid)?.zone === 'exile' && wasCreature) {
          creatureCount += 1;
        }
      }
      if (creatureCount > 0 && effect.drainIfCreature !== undefined) {
        const total = creatureCount * effect.drainIfCreature;
        for (const player of apnapOrder(current.state)) {
          if (player !== ctx.controller) {
            current = loseLife(current, player, total);
          }
        }
        current = gainLife(current, ctx.controller, total, false);
      } else if (creatureCount > 0 && effect.lifePerCard !== undefined) {
        current = gainLife(current, ctx.controller, creatureCount * effect.lifePerCard, false);
      }
      return current;
    },
  } satisfies EffectExecution<'exileFromGraveyardAdvanced'>,

  returnGraveyardCreaturesBatch: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'returnGraveyardCreaturesBatch'>, ctx) => {
      let current = ctx.trace;
      if (effect.mode === 'eachPlayerChooseType') {
        for (const player of apnapOrder(current.state)) {
          const gy = playerOf(current.state, player).graveyard;
          const counts = new Map<string, number>();
          for (const oid of gy) {
            const card = getObject(current.state, oid).card;
            if (!printedCardTypes(card).includes('creature')) continue;
            for (const sub of cardSubtypesOf(card)) {
              counts.set(sub, (counts.get(sub) ?? 0) + 1);
            }
          }
          const bestType = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
          if (bestType === undefined) continue;
          for (const oid of [...gy]) {
            if (cardSubtypesOf(getObject(current.state, oid).card).includes(bestType)) {
              current = moveObject(current, oid, 'hand');
            }
          }
        }
        return current;
      }
      const fromBfSet = new Set(
        (current.state.turn.graveyardEntriesThisTurn ?? []).map((entry) => entry.oid),
      );
      const gy = [...playerOf(current.state, ctx.controller).graveyard];
      for (const oid of gy) {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'graveyard' || !fromBfSet.has(oid)) continue;
        if (!printedCardTypes(obj.card).includes('creature')) continue;
        current = moveObject(current, oid, 'hand');
      }
      return current;
    },
  } satisfies EffectExecution<'returnGraveyardCreaturesBatch'>,

  reanimateWithRiders: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'reanimateWithRiders'>, ctx) => {
      let current = ctx.trace;
      const targetOids: ObjectId[] = [];
      if (effect.topOfGraveyard === true) {
        const gy = playerOf(current.state, ctx.controller).graveyard;
        for (let i = gy.length - 1; i >= 0; i -= 1) {
          const oid = gy[i]!;
          if (printedCardTypes(getObject(current.state, oid).card).includes('creature')) {
            targetOids.push(oid);
            break;
          }
        }
      } else if (effect.distinctManaValueUpToX === true) {
        const x = ctx.x ?? 0;
        const gy = playerOf(current.state, ctx.controller).graveyard;
        const seenMvs = new Set<number>();
        const candidates = [...gy]
          .filter((oid) => {
            const c = getObject(current.state, oid).card;
            return printedCardTypes(c).includes('creature') && cardManaValue(c) <= x;
          })
          .sort(
            (a, b) =>
              scoreCardForSearch(getObject(current.state, b).card) -
              scoreCardForSearch(getObject(current.state, a).card),
          );
        for (const oid of candidates) {
          const mv = cardManaValue(getObject(current.state, oid).card);
          if (!seenMvs.has(mv)) {
            seenMvs.add(mv);
            targetOids.push(oid);
          }
        }
      } else if (ctx.multiTarget !== undefined && ctx.multiTarget.length > 0) {
        for (const t of ctx.multiTarget) {
          if (t.kind === 'card' || t.kind === 'permanent') targetOids.push(t.oid);
        }
      } else if (ctx.target?.kind === 'card' || ctx.target?.kind === 'permanent') {
        targetOids.push(ctx.target.oid);
      } else {
        // Fallback for untargeted or plural X reanimation (e.g. Wake the Dead when targets weren't split)
        const gy = playerOf(current.state, ctx.controller).graveyard;
        const count = effect.xTargets === true ? (ctx.x ?? 0) : 1;
        const chosen = bestMatchingOids(
          current.state,
          gy,
          ctx.controller,
          effect.cardFilter ?? { cardTypes: ['creature'] },
          count,
        );
        targetOids.push(...chosen);
      }

      for (const oid of targetOids) {
        const beforeObj = tryObject(current.state, oid);
        if (beforeObj?.zone !== 'graveyard') continue;
        const mv = cardManaValue(beforeObj.card);
        current = moveToBattlefieldUnderController(
          current,
          oid,
          ctx.controller,
          effect.tappedAndAttacking === true,
        );
        const entered = tryObject(current.state, oid);
        if (entered?.zone !== 'battlefield') continue;
        if (effect.tappedAndAttacking === true) {
          current = markAttacking(current, oid, opponentOf(ctx.controller));
        }
        if (effect.haste === true) {
          current = addHasteContinuous(current, oid, ctx.sourceOid, 'endOfTurn');
        }
        if (effect.delayedLeave !== undefined) {
          current = scheduleDelayedEndStepLeave(current, oid, ctx.controller, effect.delayedLeave);
        }
        if (effect.lifelinkCounter === true) {
          const llEff: ContinuousEffect = {
            id: continuousEffectId(current.state.nextId),
            kind: 'abilityChange',
            layer: '6',
            affects: onlyObject(oid),
            addKeywords: ['lifelink'],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            removeAll: false,
            prohibitActivation: false,
            duration: 'permanent',
            timestamp: current.state.nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          };
          current = withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [...current.state.continuous, llEff],
          });
        }
        if (effect.extraColor !== undefined) {
          const colorEff: ContinuousEffect = {
            id: continuousEffectId(current.state.nextId),
            kind: 'colorChange',
            layer: '5',
            affects: onlyObject(oid),
            setColors: null,
            addColors: [effect.extraColor],
            duration: 'permanent',
            timestamp: current.state.nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          };
          current = withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [...current.state.continuous, colorEff],
          });
        }
        if (effect.extraSubtype !== undefined) {
          const subEff: ContinuousEffect = {
            id: continuousEffectId(current.state.nextId),
            kind: 'typeChange',
            layer: '4',
            affects: onlyObject(oid),
            addTypes: [],
            removeTypes: [],
            addSubtypes: [effect.extraSubtype],
            removeAllSubtypes: false,
            duration: 'permanent',
            timestamp: current.state.nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          };
          current = withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [...current.state.continuous, subEff],
          });
        }
        if (effect.counterIfColorSpent !== undefined) {
          const spent = tryObject(current.state, ctx.sourceOid)?.manaColorsSpent ?? [];
          if (spent.includes(effect.counterIfColorSpent)) {
            current = placeCounters(current, oid, 'plusOnePlusOne', 1);
          }
        }
        if (effect.loseLifeEqualToMv === true && mv > 0) {
          current = loseLife(current, ctx.controller, mv);
        }
      }

      if (effect.shuffleSelfIntoLibrary === true) {
        const srcObj = tryObject(current.state, ctx.sourceOid);
        if (srcObj !== undefined) {
          current = putOnLibrary(current, ctx.sourceOid, 'top');
          current = shuffleLibrary(current, srcObj.owner);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'reanimateWithRiders'>,

  returnGraveyardCardWithPayoff: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'returnGraveyardCardWithPayoff'>, ctx) => {
      let current = ctx.trace;
      switch (effect.mode) {
        case 'damagePowerToAny': {
          const gyTarget =
            ctx.target?.kind === 'card'
              ? ctx.target.oid
              : bestMatchingOids(
                  current.state,
                  playerOf(current.state, ctx.controller).graveyard,
                  ctx.controller,
                  { cardTypes: ['creature'] },
                  1,
                )[0];
          if (gyTarget === undefined) return current;
          const obj = tryObject(current.state, gyTarget);
          if (obj?.zone !== 'graveyard') return current;
          const dmg = cardPower(obj.card);
          current = moveObject(current, gyTarget, 'hand');
          if (dmg > 0) {
            const recipient: DamageInstance['recipient'] =
              ctx.target?.kind === 'permanent'
                ? { kind: 'permanent', oid: ctx.target.oid }
                : ctx.target?.kind === 'player'
                  ? { kind: 'player', player: ctx.target.player }
                  : { kind: 'player', player: opponentOf(ctx.controller) };
            current = applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, dmg)]);
          }
          return current;
        }
        case 'topLibraryDamagePowerToCreature': {
          const gy = playerOf(current.state, ctx.controller).graveyard;
          const gyTarget = bestMatchingOids(
            current.state,
            gy,
            ctx.controller,
            { cardTypes: ['creature'] },
            1,
          )[0];
          if (gyTarget === undefined) return current;
          const dmg = cardPower(getObject(current.state, gyTarget).card);
          current = putOnLibrary(current, gyTarget, 'top');
          if (dmg > 0 && ctx.target?.kind === 'permanent') {
            current = applyDamage(current, [
              noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: ctx.target.oid }, dmg),
            ]);
          }
          return current;
        }
        case 'damageMvToOpponentCreaturesExileSelf': {
          if (ctx.target?.kind !== 'card') return current;
          const obj = tryObject(current.state, ctx.target.oid);
          if (obj?.zone !== 'graveyard') return current;
          const mv = cardManaValue(obj.card);
          current = moveObject(current, ctx.target.oid, 'hand');
          if (mv > 0) {
            const oppCreatures = current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) !== ctx.controller && isCreatureObject(current.state, oid),
            );
            for (const oid of oppCreatures) {
              current = applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, mv),
              ]);
            }
          }
          if (tryObject(current.state, ctx.sourceOid) !== undefined) {
            current = moveObject(current, ctx.sourceOid, 'exile');
          }
          return current;
        }
        case 'twoSharingCreatureType': {
          const gy = playerOf(current.state, ctx.controller).graveyard;
          const byType = new Map<string, ObjectId[]>();
          for (const oid of gy) {
            const card = getObject(current.state, oid).card;
            if (!printedCardTypes(card).includes('creature')) continue;
            for (const sub of cardSubtypesOf(card)) {
              const list = byType.get(sub) ?? [];
              list.push(oid);
              byType.set(sub, list);
            }
          }
          const pair = [...byType.values()].find((list) => list.length >= 2)?.slice(0, 2);
          if (pair !== undefined) {
            for (const oid of pair) {
              current = moveObject(current, oid, 'hand');
            }
          }
          return current;
        }
        case 'opponentChoiceFromYourGraveyard': {
          if (effect.millCount !== undefined) {
            current = millCards(current, ctx.controller, effect.millCount);
          }
          const gy = playerOf(current.state, ctx.controller).graveyard;
          const candidates = gy.filter((oid) => {
            const card = getObject(current.state, oid).card;
            return effect.nonlandOnly === true
              ? card.kind !== 'land'
              : printedCardTypes(card).includes('creature');
          });
          if (candidates.length === 0) return current;
          // Opponent picks the lowest-value legal card
          const worst = [...candidates].sort(
            (a, b) =>
              scoreCardForSearch(getObject(current.state, a).card) -
              scoreCardForSearch(getObject(current.state, b).card),
          )[0]!;
          return moveObject(current, worst, 'hand');
        }
        case 'randomFromTargetOpponentGraveyardToBattlefield': {
          const opp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
          const candidates = playerOf(current.state, opp).graveyard.filter((oid) =>
            printedCardTypes(getObject(current.state, oid).card).includes('creature'),
          );
          if (candidates.length === 0) return current;
          const [index, rng] = nextBelow(current.state.rng, candidates.length);
          current = withState(current, { ...current.state, rng });
          return moveToBattlefieldUnderController(current, candidates[index]!, ctx.controller, false);
        }
        case 'upkeepRandomCreatureBattlefieldElseHand': {
          const gy = playerOf(current.state, ctx.controller).graveyard;
          if (gy.length === 0) return current;
          const [index, rng] = nextBelow(current.state.rng, gy.length);
          current = withState(current, { ...current.state, rng });
          const picked = gy[index]!;
          if (printedCardTypes(getObject(current.state, picked).card).includes('creature')) {
            return moveToBattlefieldUnderController(current, picked, ctx.controller, false);
          }
          return moveObject(current, picked, 'hand');
        }
        case 'diesExileSelfThenReturnCard': {
          const src = tryObject(current.state, ctx.sourceOid);
          if (src?.zone !== 'graveyard') return current;
          current = moveObject(current, ctx.sourceOid, 'exile');
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'exile') return current;
          if (effect.destination === 'revealUntilCreatureToBattlefield') {
            const lib = [...playerOf(current.state, ctx.controller).library];
            const revealed: ObjectId[] = [];
            let foundCreature: ObjectId | undefined;
            for (const oid of lib) {
              if (printedCardTypes(getObject(current.state, oid).card).includes('creature')) {
                foundCreature = oid;
                break;
              }
              revealed.push(oid);
            }
            if (foundCreature !== undefined) {
              current = moveToBattlefieldUnderController(current, foundCreature, ctx.controller, false);
            }
            for (const oid of revealed) {
              current = moveObject(current, oid, 'graveyard');
            }
            return current;
          }
          const targetOid =
            ctx.target?.kind === 'card'
              ? ctx.target.oid
              : playerOf(current.state, ctx.controller).graveyard.find((id) => id !== ctx.sourceOid);
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'graveyard') {
            return current;
          }
          return effect.destination === 'libraryTop'
            ? putOnLibrary(current, targetOid, 'top')
            : moveObject(current, targetOid, 'hand');
        }
      }
    },
  } satisfies EffectExecution<'returnGraveyardCardWithPayoff'>,

  shuffleGraveyardCardsIntoLibrary: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'shuffleGraveyardCardsIntoLibrary'>, ctx) => {
      let current = ctx.trace;
      if (effect.mode === 'timetwister') {
        if (effect.exileSelf === true && tryObject(current.state, ctx.sourceOid) !== undefined) {
          current = moveObject(current, ctx.sourceOid, 'exile');
        }
        for (const player of apnapOrder(current.state)) {
          for (const oid of [...playerOf(current.state, player).hand]) {
            current = putOnLibrary(current, oid, 'top');
          }
          for (const oid of [...playerOf(current.state, player).graveyard]) {
            if (oid === ctx.sourceOid) continue;
            current = putOnLibrary(current, oid, 'top');
          }
          current = shuffleLibrary(current, player);
        }
        for (const player of apnapOrder(current.state)) {
          current = drawCards(current, player, 7);
        }
        if (effect.untapLands !== undefined) {
          const tappedLands = current.state.battlefield
            .filter(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller &&
                hasCardType(current.state, oid, 'land') &&
                getObject(current.state, oid).tapped,
            )
            .slice(0, effect.untapLands);
          for (const oid of tappedLands) {
            current = untapObject(current, oid);
          }
        }
        return current;
      }
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      if (effect.mode === 'targetPlayerBottomRandom') {
        const gy = [...playerOf(current.state, targetPlayer).graveyard];
        for (const oid of gy) {
          current = putOnLibrary(current, oid, 'bottom');
        }
        return current;
      }
      // targetPlayerUpToN
      const gy = [...playerOf(current.state, targetPlayer).graveyard].slice(0, effect.count ?? 3);
      for (const oid of gy) {
        current = putOnLibrary(current, oid, 'top');
      }
      return shuffleLibrary(current, targetPlayer);
    },
  } satisfies EffectExecution<'shuffleGraveyardCardsIntoLibrary'>,

  castTargetSpellFromGraveyardFree: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'castTargetSpellFromGraveyardFree'>, ctx) => {
      if (ctx.target?.kind !== 'card' && ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'graveyard' || (obj.card.kind !== 'instant' && obj.card.kind !== 'sorcery')) {
        return ctx.trace;
      }
      let current = withState(
        ctx.trace,
        putObject(ctx.trace.state, {
          ...obj,
          flashbackGrant: {
            turn: ctx.trace.state.turn.number,
            cost: mana(),
            ...(effect.exileIfWouldGoToGraveyard === true ? { exileOnlyFromGraveyard: true as const } : {}),
          },
          ...(effect.exileIfWouldGoToGraveyard === true ? { exileIfWouldGoToGraveyard: true } : {}),
        }),
      );
      if (effect.exileSelf === true && tryObject(current.state, ctx.sourceOid) !== undefined) {
        current = moveObject(current, ctx.sourceOid, 'exile');
      }
      return current;
    },
  } satisfies EffectExecution<'castTargetSpellFromGraveyardFree'>,

  discardAndDrawCreateTokensPerNonland: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'discardAndDrawCreateTokensPerNonland'>, ctx) => {
      let current = ctx.trace;
      let nonlandDiscarded = 0;
      for (let i = 0; i < effect.discardCount; i += 1) {
        const hand = playerOf(current.state, ctx.controller).hand;
        if (hand.length === 0) break;
        const oid = hand[hand.length - 1]!;
        if (getObject(current.state, oid).card.kind !== 'land') nonlandDiscarded += 1;
        current = discardFromHand(current, ctx.controller, [oid], null);
      }
      current = drawCards(current, ctx.controller, effect.drawCount);
      const spec: TokenSpec = {
        name: effect.token.name,
        power: effect.token.power,
        toughness: effect.token.toughness,
        colors: [...effect.token.colors],
        subtypes: [...effect.token.subtypes],
        keywords: [...effect.token.keywords],
        ...(effect.token.artifact === true ? { artifact: true } : {}),
      };
      for (let i = 0; i < nonlandDiscarded; i += 1) {
        current = createToken(current, ctx.controller, spec);
      }
      return current;
    },
  } satisfies EffectExecution<'discardAndDrawCreateTokensPerNonland'>,

  exileTopChooseOnePlayThisTurn: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'exileTopChooseOnePlayThisTurn'>, ctx) => {
      let current = ctx.trace;
      const exiledOids: ObjectId[] = [];
      for (let i = 0; i < effect.count; i += 1) {
        const lib = playerOf(current.state, ctx.controller).library;
        if (lib.length === 0) break;
        const oid = lib[0]!;
        current = moveObject(current, oid, 'exile');
        if (tryObject(current.state, oid)?.zone === 'exile') {
          exiledOids.push(oid);
        }
      }
      if (exiledOids.length === 0) return current;
      const chosen = [...exiledOids].sort(
        (a, b) =>
          scoreCardForSearch(getObject(current.state, b).card) -
          scoreCardForSearch(getObject(current.state, a).card),
      )[0]!;
      const obj = getObject(current.state, chosen);
      return withState(
        current,
        putObject(current.state, {
          ...obj,
          exilePlayPermission: { player: ctx.controller, turn: current.state.turn.number },
        }),
      );
    },
  } satisfies EffectExecution<'exileTopChooseOnePlayThisTurn'>,

  thresholdAddMana: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'thresholdAddMana'>, ctx) => {
      const pips = hasThreshold(ctx.trace.state, ctx.controller) ? effect.thresholdMana : effect.baseMana;
      let current = ctx.trace;
      for (const color of pips) {
        current = addManaToPool(current, ctx.controller, ctx.sourceOid, color, 1);
      }
      return current;
    },
  } satisfies EffectExecution<'thresholdAddMana'>,

  // =========================================================================
  // Parameterized Modal & Shared Clause kinds
  // =========================================================================

  destroyAllBySubtype: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'destroyAllBySubtype'>, ctx) => {
      const targets = ctx.trace.state.battlefield.filter((oid) => {
        if (!isCreatureObject(ctx.trace.state, oid)) return false;
        const matches = hasSubtype(ctx.trace.state, oid, effect.subtype);
        return effect.negated === true ? !matches : matches;
      });
      return destroyPermanents(
        ctx.trace,
        targets.map((oid) => ({
          oid,
          reason: 'destroyEffect' as const,
          ...(effect.cantRegenerate === true ? { noRegenerate: true as const } : {}),
        })),
      );
    },
  } satisfies EffectExecution<'destroyAllBySubtype'>,

  targetOpponentExilesFromHand: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'targetOpponentExilesFromHand'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        const hand = playerOf(current.state, targetPlayer).hand;
        if (hand.length === 0) break;
        current = moveObject(current, hand[hand.length - 1]!, 'exile');
      }
      return current;
    },
  } satisfies EffectExecution<'targetOpponentExilesFromHand'>,

  dealDamageEachCreatureAndPlaneswalker: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'dealDamageEachCreatureAndPlaneswalker'>, ctx) => {
      let current = ctx.trace;
      const targets = current.state.battlefield.filter(
        (oid) => isCreatureObject(current.state, oid) || hasCardType(current.state, oid, 'planeswalker'),
      );
      for (const oid of targets) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, effect.amount),
          ]);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'dealDamageEachCreatureAndPlaneswalker'>,

  dealDamageEqualToControlledCreatures: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'dealDamageEqualToControlledCreatures'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
      const count = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && isCreatureObject(ctx.trace.state, oid),
      ).length;
      if (count <= 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: ctx.target.oid }, count),
      ]);
    },
  } satisfies EffectExecution<'dealDamageEqualToControlledCreatures'>,

  bounceTargetAndControllerLosesLife: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'bounceTargetAndControllerLosesLife'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const targetController = controllerOf(ctx.trace.state, ctx.target.oid);
      const bounced = moveObject(ctx.trace, ctx.target.oid, 'hand');
      return loseLife(bounced, targetController, effect.lifeLoss);
    },
  } satisfies EffectExecution<'bounceTargetAndControllerLosesLife'>,
};
