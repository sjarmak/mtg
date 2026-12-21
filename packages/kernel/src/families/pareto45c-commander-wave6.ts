/**
 * General CR-faithful kernel executions and rules helpers for Wave 6 Commander Precon mechanics
 * (`heavenly-inferno` — Kaalia of the Vast, `world-shaper` — Hearthhull, the Worldseed,
 * and `explorers-of-the-deep` — Hakbal of the Surging Soul).
 */
import { cardManaValue, isPermanentCard, printedCardTypes, type ArtifactCard } from '@mtg/dsl';
import { attachEquipmentByEffect, attachedSources } from '../attach';
import { counterCount, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage } from '../damage';
import { destroyPermanent, destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { controllerOf, hasCardType, hasSubtype, isCreatureObject, powerOf } from '../layers';
import { executePayment, planPayment } from '../mana';
import { withObjects } from '../object-table';
import { staticPlayerRuleApplies, staticPlayerRuleInstances } from '../player-rules';
import { copySpellOnStack } from '../stack-spell-targets';
import type { GameState } from '../state';
import { emit, playerOf, updatePlayer, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  moveObject,
  putOnLibrary,
  revealTopCards,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

const ZERO_MANA = { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } as const;
const ONE_GENERIC = { generic: 1, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } as const;

function addPermanentControlChange(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  newController: PlayerId,
): Trace {
  if (tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
  const ts = trace.state.nextId;
  const record: ContinuousEffect = {
    id: continuousEffectId(ts),
    timestamp: ts,
    sourceOid,
    duration: 'permanent',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'control',
    layer: '2',
    controller: newController,
  };
  return withState(trace, {
    ...trace.state,
    nextId: ts + 1,
    continuous: [...trace.state.continuous, record],
  });
}

function grantTemporaryIndestructible(trace: Trace, sourceOid: ObjectId, targetOid: ObjectId): Trace {
  if (tryObject(trace.state, targetOid)?.zone !== 'battlefield') return trace;
  const ts = trace.state.nextId;
  const record: ContinuousEffect = {
    id: continuousEffectId(ts),
    timestamp: ts,
    sourceOid,
    duration: 'endOfTurn',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords: [],
    removeKeywords: [],
    addAbilities: [],
    removeAll: false,
    addKeywordAbilities: [{ kind: 'indestructible' }],
    removeKeywordAbilities: [],
    prohibitActivation: false,
  };
  return withState(trace, {
    ...trace.state,
    nextId: ts + 1,
    continuous: [...trace.state.continuous, record],
  });
}

function exileCardLinkedToSource(trace: Trace, sourceOid: ObjectId, cardOid: ObjectId): Trace {
  const afterExile = moveObject(trace, cardOid, 'exile');
  const exiledObj = tryObject(afterExile.state, cardOid);
  const sourceObj = tryObject(afterExile.state, sourceOid);
  if (exiledObj?.zone !== 'exile' || sourceObj === undefined) return afterExile;
  const linkId = afterExile.state.nextId;
  return withState(afterExile, {
    ...afterExile.state,
    nextId: linkId + 1,
    objects: withObjects(afterExile.state.objects, {
      [cardOid]: { ...exiledObj, linkedExileId: linkId },
      [sourceOid]: {
        ...sourceObj,
        linkedExile: [...(sourceObj.linkedExile ?? []), { oid: cardOid, linkId }],
      },
    }),
  });
}

function createMapToken(trace: Trace, controller: PlayerId): Trace {
  const card: ArtifactCard = {
    id: 'token-map',
    kind: 'artifact',
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA,
    name: 'Map',
    colors: [],
    supertypes: [],
    subtypes: ['Map'],
    keywords: [],
    effects: [],
    costReduction: null,
    abilities: [
      {
        kind: 'activated',
        cost: {
          mana: ONE_GENERIC,
          tapSelf: true,
          sacrificeSelf: true,
        },
        activateOnlyAsSorcery: true,
        effects: [{ kind: 'explore' }],
      },
    ],
  };
  return createCopiedToken(trace, controller, card);
}

function createLanderToken(trace: Trace, controller: PlayerId): Trace {
  const card: ArtifactCard = {
    id: 'token-lander',
    kind: 'artifact',
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA,
    name: 'Lander',
    colors: [],
    supertypes: [],
    subtypes: ['Lander'],
    keywords: [],
    effects: [],
    costReduction: null,
    abilities: [
      {
        kind: 'activated',
        cost: {
          mana: { generic: 2, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
          tapSelf: true,
          sacrificeSelf: true,
        },
        effects: [
          {
            kind: 'searchLibrary',
            filter: { cardTypes: ['land'], supertypes: ['basic'] },
            count: 1,
            destination: 'battlefieldTapped',
          },
        ],
      },
    ],
  };
  return createCopiedToken(trace, controller, card);
}

/** CR 701.40 / Topography Tracker: number of explore iterations for one explore event. */
export function exploreCountForPlayer(state: GameState, player: PlayerId): number {
  const doublers = staticPlayerRuleInstances(state, player, 'exploreDoubled').length;
  return doublers > 0 ? 1 + doublers : 1;
}

/** Perform one CR 701.40 explore step for `creatureOid` (without doubling; callers apply `exploreCountForPlayer`). */
function performSingleExplore(trace: Trace, controller: PlayerId, creatureOid: ObjectId): Trace {
  const top = playerOf(trace.state, controller).library[0];
  const topCard = top === undefined ? undefined : tryObject(trace.state, top)?.card;
  const land = topCard !== undefined && printedCardTypes(topCard).includes('land');
  const revealed = top === undefined ? trace : revealTopCards(trace, controller, 1);
  const reported = emit(revealed, { type: 'explored', player: controller, oid: creatureOid, land });
  if (top !== undefined && land) {
    return moveObject(reported, top, 'hand');
  }
  const countered =
    tryObject(reported.state, creatureOid)?.zone === 'battlefield'
      ? placeCounters(reported, creatureOid, 'plusOnePlusOne', 1, controller)
      : reported;
  return countered;
}

/** CR 701.40 explore respecting Topography Tracker's replacement effect. */
function exploreWithReplacement(trace: Trace, controller: PlayerId, creatureOid: ObjectId): Trace {
  const iterations = exploreCountForPlayer(trace.state, controller);
  let current = trace;
  for (let i = 0; i < iterations; i += 1) {
    if (tryObject(current.state, creatureOid)?.zone !== 'battlefield') break;
    current = performSingleExplore(current, controller, creatureOid);
  }
  return current;
}

function phaseOutPermanents(trace: Trace, controller: PlayerId, oids: readonly ObjectId[]): Trace {
  if (oids.length === 0) return trace;
  const toPhase = new Set<ObjectId>();
  for (const oid of oids) {
    if (!trace.state.battlefield.includes(oid)) continue;
    toPhase.add(oid);
    for (const attached of attachedSources(trace.state, oid)) {
      if (trace.state.battlefield.includes(attached)) toPhase.add(attached);
    }
  }
  if (toPhase.size === 0) return trace;
  const phasedEntries = [...toPhase].map((oid) => ({ oid, controller }));
  return withState(trace, {
    ...trace.state,
    battlefield: trace.state.battlefield.filter((oid) => !toPhase.has(oid)),
    phasedOutPermanents: [...(trace.state.phasedOutPermanents ?? []), ...phasedEntries],
  });
}

function putThirdFromTopOfLibrary(trace: Trace, oid: ObjectId): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj === undefined || (obj.zone !== 'graveyard' && obj.zone !== 'exile')) return trace;
  return putOnLibrary(trace, oid, 'thirdFromTop');
}

/** CR 601.3 / Coven: whether `player` controls three or more creatures with different powers. */
export function playerHasCoven(state: GameState, player: PlayerId): boolean {
  const powers = new Set<number>();
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player || !isCreatureObject(state, oid)) continue;
    powers.add(powerOf(state, oid));
    if (powers.size >= 3) return true;
  }
  return false;
}

const pareto45cCommanderWave6Action: EffectExecution<'pareto45cCommanderWave6Action'> = {
  recheck: 'printedMode',
  apply: (effect, ctx) => {
    switch (effect.mode) {
      case 'eachOtherPlayerCreatesDragonToken': {
        const excluded = ctx.target?.kind === 'player' ? ctx.target.player : undefined;
        let current = ctx.trace;
        for (const seat of [0, 1] as const) {
          if (seat === excluded) continue;
          current = createToken(current, seat, {
            name: 'Dragon',
            colors: ['R'],
            subtypes: ['Dragon'],
            power: 5,
            toughness: 5,
            keywords: ['flying'],
          });
        }
        return current;
      }

      case 'ifCastFromHandDestroyOpponentsCreaturesThenTapOtherControlled': {
        const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
        if (sourceObj?.castFromHand !== true) return ctx.trace;
        const toDestroy = ctx.trace.state.battlefield
          .filter(
            (oid) =>
              isCreatureObject(ctx.trace.state, oid) && controllerOf(ctx.trace.state, oid) !== ctx.controller,
          )
          .map((oid) => ({ oid, reason: 'destroyEffect' as const }));
        let current = toDestroy.length > 0 ? destroyPermanents(ctx.trace, toDestroy) : ctx.trace;
        const toTap = current.state.battlefield.filter(
          (oid) =>
            oid !== ctx.sourceOid &&
            isCreatureObject(current.state, oid) &&
            controllerOf(current.state, oid) === ctx.controller,
        );
        for (const oid of toTap) {
          current = tapObject(current, oid);
        }
        return current;
      }

      case 'ifControlTwoMountainsMayDestroyArtifact': {
        const mountains = ctx.trace.state.battlefield.filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            hasSubtype(ctx.trace.state, oid, 'Mountain'),
        ).length;
        if (mountains < 2 || ctx.target?.kind !== 'permanent') return ctx.trace;
        if (!hasCardType(ctx.trace.state, ctx.target.oid, 'artifact')) return ctx.trace;
        return destroyPermanent(ctx.trace, ctx.target.oid, 'destroyEffect');
      }

      case 'ifControlTwoPlainsMayDestroyEnchantment': {
        const plains = ctx.trace.state.battlefield.filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            hasSubtype(ctx.trace.state, oid, 'Plains'),
        ).length;
        if (plains < 2 || ctx.target?.kind !== 'permanent') return ctx.trace;
        if (!hasCardType(ctx.trace.state, ctx.target.oid, 'enchantment')) return ctx.trace;
        return destroyPermanent(ctx.trace, ctx.target.oid, 'destroyEffect');
      }

      case 'destroyArtifactOrEnchantmentIfKickedDealMvDamageToCreature': {
        if (ctx.target?.kind !== 'permanent') return ctx.trace;
        const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
        if (targetObj?.zone !== 'battlefield') return ctx.trace;
        const mv = cardManaValue(targetObj.card);
        let current = destroyPermanent(ctx.trace, ctx.target.oid, 'destroyEffect');
        const kicked = (tryObject(ctx.trace.state, ctx.sourceOid)?.kicked ?? 0) > 0;
        if (!kicked) return current;
        const oppCreatures = current.state.battlefield.filter(
          (oid) =>
            isCreatureObject(current.state, oid) && controllerOf(current.state, oid) !== ctx.controller,
        );
        const anyCreatures =
          oppCreatures.length > 0
            ? oppCreatures
            : current.state.battlefield.filter((oid) => isCreatureObject(current.state, oid));
        const creatureTarget = anyCreatures[0];
        if (creatureTarget !== undefined && mv > 0) {
          current = applyDamage(current, [
            {
              sourceOid: ctx.sourceOid,
              ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
              controller: ctx.controller,
              recipient: { kind: 'permanent', oid: creatureTarget },
              amount: mv,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            },
          ]);
        }
        return current;
      }

      case 'stationPutChargeCountersEqualToTappedPower': {
        const amount = Math.max(0, ctx.paidTappedPower ?? 0);
        if (amount <= 0 || tryObject(ctx.trace.state, ctx.sourceOid)?.zone !== 'battlefield') {
          return ctx.trace;
        }
        return placeCounters(ctx.trace, ctx.sourceOid, 'charge', amount, ctx.controller);
      }

      case 'drawTwoAndPlayAdditionalLandThisTurn': {
        let current = drawCards(ctx.trace, ctx.controller, 2);
        const prev = current.state.turn.extraLandPlaysThisTurn ?? ([0, 0] as const);
        const extraLandPlaysThisTurn: readonly [number, number] =
          ctx.controller === 0 ? [prev[0] + 1, prev[1]] : [prev[0], prev[1] + 1];
        current = withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            extraLandPlaysThisTurn,
          },
        });
        return current;
      }

      case 'youAndDefenderDiscardOrSacrificeDrawPerLand': {
        const defender = opponentOf(ctx.controller);
        let current = ctx.trace;
        let landsPutIntoGraveyard = 0;
        for (const player of [ctx.controller, defender] as const) {
          const hand = playerOf(current.state, player).hand;
          const controlledPerms = current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === player,
          );
          if (hand.length > 0) {
            // Prefer discarding a land for controller (draws a card), or lowest-value card for opponent.
            const landInHand =
              player === ctx.controller
                ? hand.find((oid) => tryObject(current.state, oid)?.card.kind === 'land')
                : undefined;
            const toDiscard = landInHand ?? hand[0]!;
            const card = tryObject(current.state, toDiscard)?.card;
            current = moveObject(current, toDiscard, 'graveyard');
            if (card !== undefined && printedCardTypes(card).includes('land')) {
              landsPutIntoGraveyard += 1;
            }
          } else if (controlledPerms.length > 0) {
            const toSac = controlledPerms[0]!;
            const obj = tryObject(current.state, toSac);
            const wasLand = obj !== undefined && !obj.token && printedCardTypes(obj.card).includes('land');
            current = sacrificePermanent(current, toSac, player);
            if (wasLand) landsPutIntoGraveyard += 1;
          }
        }
        return landsPutIntoGraveyard > 0
          ? drawCards(current, ctx.controller, landsPutIntoGraveyard)
          : current;
      }

      case 'exileTopCardLinkedToSource': {
        const top = playerOf(ctx.trace.state, ctx.controller).library[0];
        if (top === undefined) return ctx.trace;
        return exileCardLinkedToSource(ctx.trace, ctx.sourceOid, top);
      }

      case 'createTappedBeastAndUntapSelf': {
        const before = ctx.trace.events.length;
        let current = createToken(ctx.trace, ctx.controller, {
          name: 'Beast',
          colors: ['G'],
          subtypes: ['Beast'],
          power: 4,
          toughness: 4,
          keywords: [],
        });
        for (const ev of current.events.slice(before)) {
          if (ev.type === 'tokenCreated') {
            current = tapObject(current, ev.oid);
          }
        }
        if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
          current = untapObject(current, ctx.sourceOid);
        }
        return current;
      }

      case 'createLanderTokenWithReminder':
        return createLanderToken(ctx.trace, ctx.controller);

      case 'sacrificeAnyNumberOtherPermanentsThenDrawThatMany': {
        const others = ctx.trace.state.battlefield.filter(
          (oid) => oid !== ctx.sourceOid && controllerOf(ctx.trace.state, oid) === ctx.controller,
        );
        // Deterministic value heuristic: sacrifice excess lands beyond 4 and non-essential tokens/small permanents.
        const lands = others.filter((oid) => hasCardType(ctx.trace.state, oid, 'land'));
        const toSac: ObjectId[] = [];
        for (const oid of others) {
          const obj = tryObject(ctx.trace.state, oid);
          if (obj?.token === true) toSac.push(oid);
        }
        if (lands.length > 4) {
          for (const landOid of lands.slice(4)) {
            if (!toSac.includes(landOid)) toSac.push(landOid);
          }
        }
        let current = ctx.trace;
        let sacrificed = 0;
        for (const oid of toSac) {
          if (!current.state.battlefield.includes(oid)) continue;
          current = sacrificePermanent(current, oid, ctx.controller);
          sacrificed += 1;
        }
        return sacrificed > 0 ? drawCards(current, ctx.controller, sacrificed) : current;
      }

      case 'mayPutSelfThirdFromTopOfOwnersLibrary':
        return putThirdFromTopOfLibrary(ctx.trace, ctx.sourceOid);

      case 'ifMainPhaseAdditionalCombatUntapCreaturesAtBegin': {
        const { active, step } = ctx.trace.state.turn;
        if (active !== ctx.controller || (step !== 'precombatMain' && step !== 'postcombatMain')) {
          return ctx.trace;
        }
        if (step === 'postcombatMain') {
          return withState(ctx.trace, {
            ...ctx.trace.state,
            turn: {
              ...ctx.trace.state.turn,
              postcombatAdditionalCombatPhases:
                (ctx.trace.state.turn.postcombatAdditionalCombatPhases ?? 0) + 1,
              untapCreaturesAtExtraCombatCount:
                (ctx.trace.state.turn.untapCreaturesAtExtraCombatCount ?? 0) + 1,
            },
          });
        }
        return withState(ctx.trace, {
          ...ctx.trace.state,
          turn: {
            ...ctx.trace.state.turn,
            additionalCombatPhases: (ctx.trace.state.turn.additionalCombatPhases ?? 0) + 1,
            untapCreaturesAtExtraCombatCount:
              (ctx.trace.state.turn.untapCreaturesAtExtraCombatCount ?? 0) + 1,
          },
        });
      }

      case 'dealSourcePowerDamageToAnyTarget': {
        if (ctx.target === null || (ctx.target.kind !== 'player' && ctx.target.kind !== 'permanent')) {
          return ctx.trace;
        }
        const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
        const amount =
          sourceObj?.zone === 'battlefield'
            ? powerOf(ctx.trace.state, ctx.sourceOid)
            : (sourceObj?.card.kind === 'creature' ? sourceObj.card.power : 0) +
              (sourceObj?.lastKnownPlusOnePlusOneCounters ??
                sourceObj?.lastKnownCounters?.plusOnePlusOne ??
                0);
        if (amount <= 0) return ctx.trace;
        return applyDamage(ctx.trace, [
          {
            sourceOid: ctx.sourceOid,
            ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
            controller: ctx.controller,
            recipient: ctx.target,
            amount,
            deathtouch: false,
            lifelink: false,
            combat: false,
            preventable: true,
          },
        ]);
      }

      case 'eachPlayerChoosesSixLandsSacrificesRestDealSixToEachCreature': {
        let current = ctx.trace;
        for (const seat of [ctx.controller, opponentOf(ctx.controller)] as const) {
          const lands = current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === seat && hasCardType(current.state, oid, 'land'),
          );
          if (lands.length > 6) {
            for (const excess of lands.slice(6)) {
              current = sacrificePermanent(current, excess, seat);
            }
          }
        }
        const creatures = current.state.battlefield.filter((oid) => isCreatureObject(current.state, oid));
        if (creatures.length > 0) {
          current = applyDamage(
            current,
            creatures.map((creatureOid) => ({
              sourceOid: ctx.sourceOid,
              ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
              controller: ctx.controller,
              recipient: { kind: 'permanent' as const, oid: creatureOid },
              amount: 6,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            })),
          );
        }
        return current;
      }

      case 'dealXDamageAnyTargetPutUpToXLandsFromHandOrGraveyardTapped': {
        const x = Math.max(0, ctx.x ?? 0);
        let current = ctx.trace;
        if (
          x > 0 &&
          ctx.target !== null &&
          (ctx.target.kind === 'player' || ctx.target.kind === 'permanent')
        ) {
          current = applyDamage(current, [
            {
              sourceOid: ctx.sourceOid,
              ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
              controller: ctx.controller,
              recipient: ctx.target,
              amount: x,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            },
          ]);
        }
        if (x <= 0) return current;
        const player = playerOf(current.state, ctx.controller);
        const candidates = [
          ...player.graveyard.filter((oid) => {
            const c = tryObject(current.state, oid)?.card;
            return c !== undefined && printedCardTypes(c).includes('land');
          }),
          ...player.hand.filter((oid) => {
            const c = tryObject(current.state, oid)?.card;
            return c !== undefined && printedCardTypes(c).includes('land');
          }),
        ].slice(0, x);
        for (const landOid of candidates) {
          current = moveObject(current, landOid, 'battlefield', {
            controller: ctx.controller,
            tapped: true,
          });
        }
        return current;
      }

      case 'forAnyNumberOfOpponentsDestroyTargetNonlandPermanent': {
        if (ctx.target?.kind !== 'permanent') return ctx.trace;
        if (
          controllerOf(ctx.trace.state, ctx.target.oid) === ctx.controller ||
          hasCardType(ctx.trace.state, ctx.target.oid, 'land')
        ) {
          return ctx.trace;
        }
        return destroyPermanent(ctx.trace, ctx.target.oid, 'destroyEffect');
      }

      case 'eachMerfolkYouControlExplores': {
        const merfolk = ctx.trace.state.battlefield.filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            isCreatureObject(ctx.trace.state, oid) &&
            hasSubtype(ctx.trace.state, oid, 'Merfolk'),
        );
        let current = ctx.trace;
        for (const oid of merfolk) {
          if (!current.state.battlefield.includes(oid)) continue;
          current = exploreWithReplacement(current, ctx.controller, oid);
        }
        return current;
      }

      case 'mayPutLandFromHandElseDraw': {
        const landInHand = playerOf(ctx.trace.state, ctx.controller).hand.find((oid) => {
          const c = tryObject(ctx.trace.state, oid)?.card;
          return c !== undefined && printedCardTypes(c).includes('land');
        });
        if (landInHand !== undefined) {
          return moveObject(ctx.trace, landInHand, 'battlefield', { controller: ctx.controller });
        }
        return drawCards(ctx.trace, ctx.controller, 1);
      }

      case 'descendEightCopyThisSpellTwice': {
        const permanentCardsInGy = playerOf(ctx.trace.state, ctx.controller).graveyard.filter((oid) => {
          const card = tryObject(ctx.trace.state, oid)?.card;
          return card !== undefined && isPermanentCard(card);
        }).length;
        if (permanentCardsInGy < 8) return ctx.trace;
        const onStack = ctx.trace.state.stack.some(
          (item) => item.ability === null && item.oid === ctx.sourceOid,
        );
        if (!onStack) return ctx.trace;
        let current = copySpellOnStack(ctx.trace, ctx.sourceOid, { controller: ctx.controller });
        current = copySpellOnStack(current, ctx.sourceOid, { controller: ctx.controller });
        return current;
      }

      case 'returnTargetPermanentFromGraveyardToHandAndExileSelf': {
        let current = ctx.trace;
        if (ctx.target?.kind === 'card') {
          const targetObj = tryObject(current.state, ctx.target.oid);
          if (
            targetObj?.zone === 'graveyard' &&
            targetObj.owner === ctx.controller &&
            isPermanentCard(targetObj.card)
          ) {
            current = moveObject(current, ctx.target.oid, 'hand');
          }
        }
        const selfObj = tryObject(current.state, ctx.sourceOid);
        if (selfObj !== undefined && selfObj.zone === 'stack') {
          current = moveObject(current, ctx.sourceOid, 'exile');
        }
        return current;
      }

      case 'mayPayOneCreateMerfolkToken': {
        const plan = planPayment(ctx.trace.state, ctx.controller, ONE_GENERIC);
        if (plan === null) return ctx.trace;
        const paid = executePayment(ctx.trace, ctx.controller, ONE_GENERIC, plan);
        return createToken(paid, ctx.controller, {
          name: 'Merfolk',
          colors: ['U'],
          subtypes: ['Merfolk'],
          power: 1,
          toughness: 1,
          keywords: [],
        });
      }

      case 'drawPerCreatureWithPlusOneCounterAndGrantIndestructible': {
        const matching = ctx.trace.state.battlefield.filter((oid) => {
          if (controllerOf(ctx.trace.state, oid) !== ctx.controller) return false;
          if (!isCreatureObject(ctx.trace.state, oid)) return false;
          const obj = tryObject(ctx.trace.state, oid);
          return obj !== undefined && counterCount(obj.counters, 'plusOnePlusOne') > 0;
        });
        let current = matching.length > 0 ? drawCards(ctx.trace, ctx.controller, matching.length) : ctx.trace;
        for (const oid of matching) {
          current = grantTemporaryIndestructible(current, ctx.sourceOid, oid);
        }
        return current;
      }

      case 'proliferateThenPhaseOutChosenControlledWithNewCounter': {
        let current = ctx.trace;
        const controlledCountered: ObjectId[] = [];
        for (const oid of current.state.battlefield) {
          const obj = tryObject(current.state, oid);
          if (obj === undefined) continue;
          const isOurs = controllerOf(current.state, oid) === ctx.controller;
          let receivedCounter = false;
          for (const [kind, count] of Object.entries(obj.counters)) {
            if (typeof count !== 'number' || count <= 0) continue;
            const negative = kind === 'minusOneMinusOne' || kind === 'stun';
            if ((isOurs && !negative) || (!isOurs && negative)) {
              current = placeCounters(current, oid, kind as keyof typeof obj.counters, 1, ctx.controller);
              if (isOurs) receivedCounter = true;
            }
          }
          if (receivedCounter) controlledCountered.push(oid);
        }
        const opponent = opponentOf(ctx.controller);
        const oppPoison = playerOf(current.state, opponent).poison ?? 0;
        if (oppPoison > 0) {
          current = withState(
            current,
            updatePlayer(current.state, opponent, (p) => ({ ...p, poison: (p.poison ?? 0) + 1 })),
          );
        }
        return phaseOutPermanents(current, ctx.controller, controlledCountered);
      }

      case 'exileTargetArtifactOrEnchantmentRecordMv': {
        if (ctx.target?.kind !== 'permanent') return ctx.trace;
        const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
        if (targetObj?.zone !== 'battlefield') return ctx.trace;
        const mv = cardManaValue(targetObj.card);
        const exiled = moveObject(ctx.trace, ctx.target.oid, 'exile');
        return withState(exiled, {
          ...exiled.state,
          turn: {
            ...exiled.state.turn,
            lastExiledPermanentManaValue: mv,
          },
        });
      }

      case 'putRecordedMvCountersOnControlledCreature': {
        if (ctx.target?.kind !== 'permanent') return ctx.trace;
        const mv = ctx.trace.state.turn.lastExiledPermanentManaValue ?? 0;
        if (mv <= 0 || tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') {
          return ctx.trace;
        }
        return placeCounters(ctx.trace, ctx.target.oid, 'plusOnePlusOne', mv, ctx.controller);
      }

      case 'putShieldCounterOnAnotherControlledCreature': {
        if (ctx.target?.kind !== 'permanent' || ctx.target.oid === ctx.sourceOid) return ctx.trace;
        if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
        return placeCounters(ctx.trace, ctx.target.oid, 'shield', 1, ctx.controller);
      }

      case 'gainControlArtifactMvXOrLessAttachIfEquipment': {
        if (ctx.target?.kind !== 'permanent') return ctx.trace;
        const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
        const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
        if (sourceObj === undefined || targetObj?.zone !== 'battlefield') return ctx.trace;
        const maxMv = sourceObj.kicked ?? 0;
        if (maxMv <= 0 || !hasCardType(ctx.trace.state, ctx.target.oid, 'artifact')) return ctx.trace;
        if (cardManaValue(targetObj.card) > maxMv) return ctx.trace;
        let current = addPermanentControlChange(ctx.trace, ctx.sourceOid, ctx.target.oid, ctx.controller);
        if (
          hasSubtype(current.state, ctx.target.oid, 'Equipment') &&
          sourceObj.zone === 'battlefield' &&
          isCreatureObject(current.state, ctx.sourceOid)
        ) {
          current = attachEquipmentByEffect(current, ctx.target.oid, ctx.sourceOid);
        }
        return current;
      }

      case 'createMapTokenWithReminder':
        return createMapToken(ctx.trace, ctx.controller);

      case 'returnEachCreatureWithoutPlusOneCounterToHand': {
        const toBounce = ctx.trace.state.battlefield.filter((oid) => {
          if (!isCreatureObject(ctx.trace.state, oid)) return false;
          const obj = tryObject(ctx.trace.state, oid);
          return obj !== undefined && counterCount(obj.counters, 'plusOnePlusOne') === 0;
        });
        let current = ctx.trace;
        for (const oid of toBounce) {
          if (!current.state.battlefield.includes(oid)) continue;
          current = moveObject(current, oid, 'hand');
        }
        return current;
      }
    }
  },
};

export const pareto45cCommanderWave6Effects = {
  pareto45cCommanderWave6Action,
} as const;

export const pareto45cCommanderWave6ZeroMana = ZERO_MANA;
export const wave6PlayerCantSearchLibraries = (state: GameState, player: PlayerId): boolean =>
  staticPlayerRuleApplies(state, player, 'opponentsCantSearchLibraries');
