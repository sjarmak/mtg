/**
 * General CR-faithful kernel executions, resolution pauses, and step hooks
 * for Wave 22 MTGO Legacy Cube 2021 closure mechanics.
 */
import {
  BASIC_LAND_TYPES,
  cardManaValue,
  printedCardTypes,
  ZERO_MANA_COST,
  type BasicLandType,
  type Card,
  type EffectOf,
  type Keyword,
  type KeywordAbility,
  type TokenSpec,
} from '@mtg/dsl';
import { counterCount, objectFilter, onlyObject } from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { canBeTargetedBy } from '../keyword-abilities';
import { characteristicsOf, controllerOf, hasCardType, hasSubtype, isCreatureObject } from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { lookupObject, withObjects } from '../object-table';
import { discardFromHand } from '../scry';
import { linkExileToSource } from '../source-linked-exile';
import { copySpellOnStack } from '../stack-spell-targets';
import {
  copiableCardOf,
  type DelayedZoneChange,
  type GameState,
  type LinkedExileReference,
  type PendingResolutionChoice,
} from '../state';
import { playerOf, putObject, withState, type Trace } from '../trace';
import { transformSourceOf } from '../transform';
import {
  createCopiedToken,
  createToken,
  drawCards,
  moveObject,
  moveObjectsToBattlefieldSimultaneously,
  shuffleLibrary,
  tapObject,
  tryObject,
} from '../zones';
import type { ResolutionPause } from './pause';
import type { StepEntryHooks } from './step-hooks';
import { pauseWithChoice } from './wave18h-resolution-choices';

type Wave22Effect = EffectOf<'wave22LegacyAction'>;
type Wave22ChoicePayload = Extract<PendingResolutionChoice['payload'], { readonly kind: 'wave22Choice' }>;

function currentSourceOnBattlefield(state: GameState, oid: ObjectId, incarnation?: number) {
  const obj = tryObject(state, oid);
  if (obj?.zone !== 'battlefield') return undefined;
  if (incarnation !== undefined && (obj.incarnation ?? 0) !== incarnation) return undefined;
  return obj;
}

function linkCardIfSourceAlive(
  trace: Trace,
  sourceOid: ObjectId,
  sourceIncarnation: number | undefined,
  exiledOid: ObjectId,
): Trace {
  if (currentSourceOnBattlefield(trace.state, sourceOid, sourceIncarnation) === undefined) {
    return trace;
  }
  return linkExileToSource(trace, sourceOid, sourceIncarnation, [exiledOid]);
}

function isManaCostZeroOrOneArtifact(card: Card): boolean {
  if (card.kind === 'land' || !printedCardTypes(card).includes('artifact')) return false;
  const cost = card.manaCost;
  if (
    cost.hasX === true ||
    cost.W !== 0 ||
    cost.U !== 0 ||
    cost.B !== 0 ||
    cost.R !== 0 ||
    cost.G !== 0 ||
    (cost.C ?? 0) > 0 ||
    Object.keys(cost.hybrid ?? {}).length > 0 ||
    Object.keys(cost.phyrexian ?? {}).length > 0 ||
    Object.keys(cost.twobrid ?? {}).length > 0
  ) {
    return false;
  }
  return cost.generic === 0 || cost.generic === 1;
}

function makeConstructTokenSpec(): TokenSpec {
  return {
    name: 'Construct',
    power: 0,
    toughness: 0,
    colors: [],
    subtypes: ['Construct'],
    keywords: [],
    artifact: true,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        modification: {
          kind: 'statBonusPer',
          power: 1,
          toughness: 1,
          each: { kind: 'countMatching', filter: { cardTypes: ['artifact'] }, whose: 'you' },
        },
      },
    ],
  };
}

function eligibleGristTargets(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
): readonly ObjectId[] {
  return state.battlefield.filter(
    (oid) =>
      (hasCardType(state, oid, 'creature') || hasCardType(state, oid, 'planeswalker')) &&
      canBeTargetedBy(state, oid, sourceOid, controller),
  );
}

function eligibleTangleWireTargets(state: GameState, player: PlayerId): readonly ObjectId[] {
  return state.battlefield.filter((oid) => {
    const obj = tryObject(state, oid);
    if (obj?.zone !== 'battlefield' || obj.tapped || controllerOf(state, oid) !== player) return false;
    return (
      hasCardType(state, oid, 'artifact') ||
      hasCardType(state, oid, 'creature') ||
      hasCardType(state, oid, 'land')
    );
  });
}

function sunderingLandOptionsForType(state: GameState, landType: BasicLandType): readonly ObjectId[] {
  return state.battlefield.filter(
    (oid) => hasCardType(state, oid, 'land') && hasSubtype(state, oid, landType),
  );
}

function grantShinobiExilePlayPermissions(trace: Trace, controller: PlayerId, targetPlayer: PlayerId): Trace {
  const top = playerOf(trace.state, targetPlayer).library.slice(0, 2);
  let current = trace;
  const castable: ObjectId[] = [];
  for (const oid of top) {
    current = moveObject(current, oid, 'exile');
    const obj = tryObject(current.state, oid);
    if (obj?.zone !== 'exile') continue;
    if (printedCardTypes(obj.card).includes('land')) {
      current = withState(
        current,
        putObject(current.state, {
          ...obj,
          exilePlayPermission: {
            player: controller,
            turn: current.state.turn.number,
          },
        }),
      );
    } else {
      castable.push(oid);
    }
  }
  return castable.length === 0 ? current : grantExileCastsThisTurn(current, controller, castable);
}

function applyNecromancyReanimate(
  trace: Trace,
  sourceOid: ObjectId,
  sourceIncarnation: number | undefined,
  controller: PlayerId,
  targetCardOid: ObjectId,
): Trace {
  if (currentSourceOnBattlefield(trace.state, sourceOid, sourceIncarnation) === undefined) {
    return trace;
  }
  const gyObj = tryObject(trace.state, targetCardOid);
  if (
    gyObj === undefined ||
    gyObj.zone !== 'graveyard' ||
    !printedCardTypes(gyObj.card).includes('creature')
  ) {
    return trace;
  }
  let current = moveObject(trace, targetCardOid, 'battlefield', { controller });
  const creatureOnBf = tryObject(current.state, targetCardOid);
  const srcAfter = currentSourceOnBattlefield(current.state, sourceOid, sourceIncarnation);
  if (creatureOnBf?.zone !== 'battlefield' || srcAfter === undefined) {
    return current;
  }
  const auraId = continuousEffectId(current.state.nextId);
  current = withState(current, {
    ...current.state,
    nextId: current.state.nextId + 1,
    continuous: [
      ...current.state.continuous,
      {
        id: auraId,
        kind: 'typeChange',
        layer: '4',
        affects: onlyObject(sourceOid),
        enabledWhile: null,
        duration: 'whileOnBattlefield',
        timestamp: current.state.nextId,
        sourceOid,
        addTypes: [],
        removeTypes: [],
        addSubtypes: ['Aura'],
        removeAllSubtypes: false,
      },
    ],
    objects: withObjects(current.state.objects, {
      [sourceOid]: {
        ...srcAfter,
        attachedTo: targetCardOid,
        linkedReanimated: { oid: targetCardOid, incarnation: creatureOnBf.incarnation ?? 0 },
      },
    }),
  });
  return current;
}

export const wave22LegacyCubeExecution = {
  wave22LegacyAction: {
    recheck: 'printedMode',
    apply: (effect: Wave22Effect, ctx) => {
      switch (effect.mode) {
        case 'exileUpToOneTargetPermanentLinked':
        case 'exileTargetCreatureLinked': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
          if (targetObj?.zone !== 'battlefield') return ctx.trace;
          const moved = moveObject(ctx.trace, ctx.target.oid, 'exile');
          const exiled = tryObject(moved.state, ctx.target.oid);
          if (exiled?.zone !== 'exile') return moved;
          return linkCardIfSourceAlive(
            moved,
            ctx.sourceOid,
            ctx.sourceBattlefieldIncarnation,
            ctx.target.oid,
          );
        }

        case 'exiledCardOwnerCreatesIllusionEqualToMv': {
          const refs: readonly LinkedExileReference[] =
            ctx.sourceLinkedExile ??
            tryObject(ctx.trace.state, ctx.sourceOid)?.lastKnownLinkedExile ??
            tryObject(ctx.trace.state, ctx.sourceOid)?.linkedExile ??
            [];
          let current = ctx.trace;
          for (const ref of refs) {
            const exiled = lookupObject(current.state.objects, ref.oid);
            if (exiled === undefined || exiled.zone !== 'exile' || exiled.linkedExileId !== ref.linkId) {
              continue;
            }
            const mv = cardManaValue(exiled.card);
            current = createToken(current, exiled.owner, {
              name: 'Illusion',
              power: mv,
              toughness: mv,
              colors: ['U'],
              subtypes: ['Illusion'],
              keywords: [],
            });
          }
          return current;
        }

        case 'grantChosenFromVigilanceLifelinkIndestructible':
          return ctx.trace;

        case 'opponentsCantCastNoncreatureSpellsThisTurn': {
          const opp = opponentOf(ctx.controller);
          const existing = ctx.trace.state.turn.playersCantCastNoncreatureSpellsThisTurn ?? [];
          if (existing.includes(opp)) return ctx.trace;
          return withState(ctx.trace, {
            ...ctx.trace.state,
            turn: {
              ...ctx.trace.state.turn,
              playersCantCastNoncreatureSpellsThisTurn: [...existing, opp],
            },
          });
        }

        case 'putCounterOnConvokingCreatures': {
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          let current = ctx.trace;
          for (const convOid of src?.convokedByOids ?? []) {
            if (tryObject(current.state, convOid)?.zone === 'battlefield') {
              current = placeCounters(current, convOid, 'plusOnePlusOne', 1, ctx.controller);
            }
          }
          return current;
        }

        case 'transformSelfAtBeginningOfNextUpkeep': {
          const src = currentSourceOnBattlefield(
            ctx.trace.state,
            ctx.sourceOid,
            ctx.sourceBattlefieldIncarnation,
          );
          if (src === undefined) return ctx.trace;
          const inc = src.incarnation ?? 0;
          const existing = ctx.trace.state.delayedTransformsAtNextUpkeep ?? [];
          if (existing.some((e) => e.oid === ctx.sourceOid && e.incarnation === inc)) return ctx.trace;
          return withState(ctx.trace, {
            ...ctx.trace.state,
            delayedTransformsAtNextUpkeep: [...existing, { oid: ctx.sourceOid, incarnation: inc }],
          });
        }

        case 'dealDamageToEachOtherCreatureAndEachOpponent': {
          const amount = effect.amount ?? 3;
          const opp = opponentOf(ctx.controller);
          const instances = [
            ...ctx.trace.state.battlefield
              .filter((oid) => oid !== ctx.sourceOid && isCreatureObject(ctx.trace.state, oid))
              .map((oid) => ({
                sourceOid: ctx.sourceOid,
                ...(ctx.sourceIncarnationAtStackCreation === undefined
                  ? {}
                  : { sourceIncarnation: ctx.sourceIncarnationAtStackCreation }),
                ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
                controller: ctx.controller,
                recipient: { kind: 'permanent' as const, oid },
                amount,
                deathtouch: false,
                lifelink: false,
                combat: false,
                preventable: true,
              })),
            {
              sourceOid: ctx.sourceOid,
              ...(ctx.sourceIncarnationAtStackCreation === undefined
                ? {}
                : { sourceIncarnation: ctx.sourceIncarnationAtStackCreation }),
              ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
              controller: ctx.controller,
              recipient: { kind: 'player' as const, player: opp },
              amount,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            },
          ];
          return instances.length === 0 ? ctx.trace : applyDamage(ctx.trace, instances);
        }

        case 'willOfTheCouncilExileMostVotes':
          return ctx.trace;

        case 'returnAllLinkedExiledToOwnersBattlefield': {
          const refs: readonly LinkedExileReference[] =
            ctx.sourceLinkedExile ??
            tryObject(ctx.trace.state, ctx.sourceOid)?.lastKnownLinkedExile ??
            tryObject(ctx.trace.state, ctx.sourceOid)?.linkedExile ??
            [];
          const toReturn = refs.flatMap((ref) => {
            const exiled = tryObject(ctx.trace.state, ref.oid);
            if (exiled?.zone !== 'exile' || exiled.linkedExileId !== ref.linkId || exiled.token) return [];
            return [{ oid: ref.oid, entry: { controller: exiled.owner } }];
          });
          return toReturn.length === 0
            ? ctx.trace
            : moveObjectsToBattlefieldSimultaneously(ctx.trace, toReturn);
        }

        case 'opponentsNoncreatureSpellsCostMoreUntilYourNextTurn': {
          const opp = opponentOf(ctx.controller);
          return withState(ctx.trace, {
            ...ctx.trace.state,
            noncreatureSpellTaxes: [
              ...(ctx.trace.state.noncreatureSpellTaxes ?? []),
              { player: opp, amount: effect.count ?? 2, expiresOnPlayer: ctx.controller },
            ],
          });
        }

        case 'reanimateCreatureOrPlaneswalkerWithCounter': {
          if (ctx.target?.kind !== 'card') return ctx.trace;
          const obj = tryObject(ctx.trace.state, ctx.target.oid);
          if (obj?.zone !== 'graveyard') return ctx.trace;
          const moved = moveObject(ctx.trace, ctx.target.oid, 'battlefield', { controller: ctx.controller });
          if (tryObject(moved.state, ctx.target.oid)?.zone !== 'battlefield') return moved;
          const counter = hasCardType(moved.state, ctx.target.oid, 'planeswalker')
            ? 'loyalty'
            : 'plusOnePlusOne';
          return placeCounters(moved, ctx.target.oid, counter, 1, ctx.controller);
        }

        case 'convergeExileTargetNonlandPermanent': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
          if (targetObj?.zone !== 'battlefield' || hasCardType(ctx.trace.state, ctx.target.oid, 'land')) {
            return ctx.trace;
          }
          const colorsSpent =
            lookupObject(ctx.trace.state.objects, ctx.sourceOid)?.manaColorsSpent?.length ?? 0;
          const targetCard = copiableCardOf(targetObj);
          if (cardManaValue(targetCard) > colorsSpent) return ctx.trace;
          return moveObject(ctx.trace, ctx.target.oid, 'exile');
        }

        case 'removeCounterAndTransformIfZero': {
          const counter = effect.counter ?? 'ice';
          const src = currentSourceOnBattlefield(
            ctx.trace.state,
            ctx.sourceOid,
            ctx.sourceBattlefieldIncarnation,
          );
          if (src === undefined) return ctx.trace;
          const removed = removeCounters(ctx.trace, ctx.sourceOid, counter, 1);
          const after = tryObject(removed.trace.state, ctx.sourceOid);
          if (after?.zone !== 'battlefield') return removed.trace;
          if (counterCount(after.counters, counter) === 0) {
            const inc = ctx.sourceIncarnationAtStackCreation ?? after.incarnation;
            return transformSourceOf(
              removed.trace,
              {
                ...(inc !== undefined ? { sourceIncarnationAtStackCreation: inc } : {}),
                ...(ctx.sourceCard !== undefined ? { sourceCard: ctx.sourceCard } : {}),
              },
              ctx.sourceOid,
            );
          }
          return removed.trace;
        }

        case 'returnAllNonSubtypeCreaturesToOwnersHands': {
          const subtype = effect.subtype ?? 'Horror';
          const toBounce = ctx.trace.state.battlefield.filter(
            (oid) => isCreatureObject(ctx.trace.state, oid) && !hasSubtype(ctx.trace.state, oid, subtype),
          );
          let current = ctx.trace;
          for (const oid of toBounce) {
            if (tryObject(current.state, oid)?.zone === 'battlefield') {
              current = moveObject(current, oid, 'hand');
            }
          }
          return current;
        }

        case 'drawExileHandCreateTokenCopyIfCreature': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
          return drawCards(ctx.trace, targetPlayer, 1);
        }

        case 'exileCreatedTokensAtNextEndStep': {
          const inc = ctx.sourceBattlefieldIncarnation ?? ctx.sourceIncarnationAtStackCreation ?? 0;
          const created = (ctx.trace.state.artisanCreatedTokens ?? []).filter(
            (entry) => entry.sourceOid === ctx.sourceOid && entry.sourceIncarnation === inc,
          );
          if (created.length === 0) return ctx.trace;
          const sourceCard = ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
          if (sourceCard === undefined) return ctx.trace;
          let state = ctx.trace.state;
          const dueTurn =
            state.turn.step === 'end' || state.turn.step === 'cleanup'
              ? state.turn.number + 1
              : state.turn.number;
          const added: DelayedZoneChange[] = [];
          for (const entry of created) {
            const tokenObj = tryObject(state, entry.tokenOid);
            if (tokenObj?.zone !== 'battlefield' || (tokenObj.incarnation ?? 0) !== entry.tokenIncarnation) {
              continue;
            }
            const id = state.nextId;
            state = { ...state, nextId: id + 1 };
            added.push({
              id,
              sourceOid: ctx.sourceOid,
              sourceCard,
              sourceAbilityIndex: 1,
              controller: ctx.controller,
              targetOid: entry.tokenOid,
              targetIncarnation: entry.tokenIncarnation,
              dueTurn,
              from: 'battlefield',
              destination: 'exile',
              tapped: false,
              under: 'owner',
            });
          }
          if (added.length === 0) return ctx.trace;
          return withState(ctx.trace, {
            ...state,
            delayedZoneChanges: [...(state.delayedZoneChanges ?? []), ...added],
          });
        }

        case 'shuffleSelfIntoOwnersLibrary': {
          const src = currentSourceOnBattlefield(
            ctx.trace.state,
            ctx.sourceOid,
            ctx.sourceBattlefieldIncarnation,
          );
          if (src === undefined) return ctx.trace;
          const owner = src.owner;
          const moved = moveObject(ctx.trace, ctx.sourceOid, 'library');
          return shuffleLibrary(moved, owner);
        }

        case 'createXBlueSharkToken': {
          const x = Math.max(0, ctx.x ?? 0);
          return createToken(ctx.trace, ctx.controller, {
            name: 'Shark',
            power: x,
            toughness: x,
            colors: ['U'],
            subtypes: ['Shark'],
            keywords: ['flying'],
          });
        }

        case 'putMinusCounterOnUpToOneTargetAndDraw': {
          let current = ctx.trace;
          if (
            ctx.target?.kind === 'permanent' &&
            tryObject(current.state, ctx.target.oid)?.zone === 'battlefield'
          ) {
            current = placeCounters(current, ctx.target.oid, 'minusOneMinusOne', 1, ctx.controller);
          }
          return drawCards(current, ctx.controller, 1);
        }

        case 'archonOfCrueltyTrigger': {
          const targetOpp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
          const amount = effect.amount ?? 3;
          let current = loseLife(ctx.trace, targetOpp, amount);
          current = drawCards(current, ctx.controller, 1);
          return gainLife(current, ctx.controller, amount, false);
        }

        case 'becomeCopyOfLinkedExileVehicleUntilEot': {
          const src = currentSourceOnBattlefield(
            ctx.trace.state,
            ctx.sourceOid,
            ctx.sourceBattlefieldIncarnation,
          );
          if (src === undefined) return ctx.trace;
          let lastCreatureRef: LinkedExileReference | undefined;
          for (const ref of src.linkedExile ?? []) {
            const exiled = lookupObject(ctx.trace.state.objects, ref.oid);
            if (
              exiled?.zone === 'exile' &&
              exiled.linkedExileId === ref.linkId &&
              exiled.card.kind === 'creature'
            ) {
              lastCreatureRef = ref;
            }
          }
          if (lastCreatureRef === undefined) return ctx.trace;
          const copyId = continuousEffectId(ctx.trace.state.nextId);
          const typeId = continuousEffectId(ctx.trace.state.nextId + 1);
          const baseTs = ctx.trace.state.nextId;
          return withState(ctx.trace, {
            ...ctx.trace.state,
            nextId: ctx.trace.state.nextId + 2,
            continuous: [
              ...ctx.trace.state.continuous,
              {
                id: copyId,
                kind: 'copy',
                layer: '1',
                affects: onlyObject(ctx.sourceOid),
                enabledWhile: null,
                duration: 'endOfTurn',
                timestamp: baseTs,
                sourceOid: ctx.sourceOid,
                copyOf: lastCreatureRef.oid,
              },
              {
                id: typeId,
                kind: 'typeChange',
                layer: '4',
                affects: onlyObject(ctx.sourceOid),
                enabledWhile: null,
                duration: 'endOfTurn',
                timestamp: baseTs + 1,
                sourceOid: ctx.sourceOid,
                addTypes: ['artifact'],
                removeTypes: [],
                addSubtypes: ['Vehicle'],
                removeAllSubtypes: false,
              },
            ],
          });
        }

        case 'necromancyEnterAnimate': {
          if (ctx.target?.kind !== 'card') return ctx.trace;
          return applyNecromancyReanimate(
            ctx.trace,
            ctx.sourceOid,
            ctx.sourceBattlefieldIncarnation,
            ctx.controller,
            ctx.target.oid,
          );
        }

        case 'necromancyLeavesSacrificeAttached': {
          const src = tryObject(ctx.trace.state, ctx.sourceOid);
          const link = src?.linkedReanimated ?? src?.lastKnownLinkedReanimated;
          if (link === undefined) return ctx.trace;
          const creature = tryObject(ctx.trace.state, link.oid);
          if (creature?.zone !== 'battlefield' || (creature.incarnation ?? 0) !== link.incarnation) {
            return ctx.trace;
          }
          return sacrificePermanent(ctx.trace, link.oid, controllerOf(ctx.trace.state, link.oid));
        }

        case 'copySourceSpellWithNewTarget':
          return ctx.trace;

        case 'addRedManaUntilEndOfTurn': {
          const withMana = addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, 'R', 1);
          const existing = withMana.state.turn.retainedRedManaUntilEotPlayers ?? [];
          if (existing.includes(ctx.controller)) return withMana;
          return withState(withMana, {
            ...withMana.state,
            turn: { ...withMana.state.turn, retainedRedManaUntilEotPlayers: [...existing, ctx.controller] },
          });
        }

        case 'dealTriggeringDamageToTargetPlaneswalkerThatPlayerControls': {
          const amount = ctx.triggeringDamageAmount ?? 0;
          if (amount <= 0 || ctx.target?.kind !== 'permanent') return ctx.trace;
          if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
          return applyDamage(ctx.trace, [
            {
              sourceOid: ctx.sourceOid,
              ...(ctx.sourceIncarnationAtStackCreation === undefined
                ? {}
                : { sourceIncarnation: ctx.sourceIncarnationAtStackCreation }),
              ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
              controller: ctx.controller,
              recipient: { kind: 'permanent', oid: ctx.target.oid },
              amount,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            },
          ]);
        }

        case 'createBeastWithChosenKeywordCounter':
          return createToken(ctx.trace, ctx.controller, {
            name: 'Beast',
            power: 3,
            toughness: 3,
            colors: ['G'],
            subtypes: ['Beast'],
            keywords: [],
          });

        case 'delayedNextCreatureCastSearchLesserMv': {
          if (effect.count === undefined) {
            return withState(ctx.trace, {
              ...ctx.trace.state,
              turn: {
                ...ctx.trace.state.turn,
                delayedNextCreatureCastSearch: [
                  ...(ctx.trace.state.turn.delayedNextCreatureCastSearch ?? []),
                  ctx.controller,
                ],
              },
            });
          }
          return shuffleLibrary(ctx.trace, ctx.controller);
        }

        case 'manifestTopOfYourLibrary': {
          const top = playerOf(ctx.trace.state, ctx.controller).library[0];
          if (top === undefined) return ctx.trace;
          return moveObject(ctx.trace, top, 'battlefield', {
            controller: ctx.controller,
            faceDown: true,
          });
        }

        case 'grantFaceUpNontokenCreaturesDiesManifestUntilEot': {
          const eligible = ctx.trace.state.battlefield.filter((oid) => {
            const obj = tryObject(ctx.trace.state, oid);
            return (
              obj?.zone === 'battlefield' &&
              controllerOf(ctx.trace.state, oid) === ctx.controller &&
              isCreatureObject(ctx.trace.state, oid) &&
              !obj.token &&
              obj.faceDown !== true
            );
          });
          if (eligible.length === 0) return ctx.trace;
          const id = continuousEffectId(ctx.trace.state.nextId);
          return withState(ctx.trace, {
            ...ctx.trace.state,
            nextId: ctx.trace.state.nextId + 1,
            continuous: [
              ...ctx.trace.state.continuous,
              {
                id,
                kind: 'abilityChange',
                layer: '6',
                affects: objectFilter({ oids: eligible }),
                enabledWhile: null,
                duration: 'endOfTurn',
                timestamp: ctx.trace.state.nextId,
                sourceOid: ctx.sourceOid,
                addKeywords: [],
                addKeywordAbilities: [],
                removeKeywords: [],
                removeKeywordAbilities: [],
                addAbilities: [
                  {
                    kind: 'triggered',
                    condition: 'selfDies',
                    effects: [
                      {
                        kind: 'wave22LegacyAction',
                        mode: 'manifestTopOfYourLibrary',
                        target: { kind: 'noTarget' },
                      },
                    ],
                  },
                ],
                prohibitActivation: false,
                removeAll: false,
              },
            ],
          });
        }

        case 'reanimateTargetPermanentFromThatPlayersGraveyard': {
          if (ctx.target?.kind !== 'card') return ctx.trace;
          const gy = tryObject(ctx.trace.state, ctx.target.oid);
          if (gy?.zone !== 'graveyard') return ctx.trace;
          return moveObject(ctx.trace, ctx.target.oid, 'battlefield', { controller: ctx.controller });
        }

        case 'triggeringPlayerExilesTopTwoPlayFreeUntilEot': {
          const targetPlayer = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
          return grantShinobiExilePlayPermissions(ctx.trace, ctx.controller, targetPlayer);
        }

        case 'gain3LifeDrawCardMayPutLandFromHand': {
          const afterLife = gainLife(ctx.trace, ctx.controller, 3, false);
          return drawCards(afterLife, ctx.controller, 1);
        }

        case 'eachOpponentDiscardsOrLoses3LifeIfNoNonland': {
          const opp = opponentOf(ctx.controller);
          return playerOf(ctx.trace.state, opp).hand.length === 0
            ? loseLife(ctx.trace, opp, effect.amount ?? 3)
            : ctx.trace;
        }

        case 'maySacrificeCreatureThenDestroyCreatureOrPlaneswalker':
          return ctx.trace;

        case 'eachOpponentLosesLifeEqualToYourGraveyardCreatures': {
          const count = playerOf(ctx.trace.state, ctx.controller).graveyard.filter((oid) => {
            const c = tryObject(ctx.trace.state, oid)?.card;
            return (
              c !== undefined &&
              (printedCardTypes(c).includes('creature') ||
                (c.kind === 'planeswalker' && c.offBattlefieldCreature !== undefined))
            );
          }).length;
          return count > 0 ? loseLife(ctx.trace, opponentOf(ctx.controller), count) : ctx.trace;
        }

        case 'omnathLandfallCountedResolution': {
          const inc = ctx.sourceBattlefieldIncarnation ?? ctx.sourceIncarnationAtStackCreation ?? 0;
          const key = `${ctx.sourceOid}:${String(inc)}`;
          const prev = ctx.trace.state.turn.omnathResolutions?.[key] ?? 0;
          const nextCount = prev + 1;
          const tracked = withState(ctx.trace, {
            ...ctx.trace.state,
            turn: {
              ...ctx.trace.state.turn,
              omnathResolutions: { ...(ctx.trace.state.turn.omnathResolutions ?? {}), [key]: nextCount },
            },
          });
          if (nextCount === 1) return gainLife(tracked, ctx.controller, 4, false);
          if (nextCount === 2) {
            let current = addManaToPool(tracked, ctx.controller, ctx.sourceOid, 'R', 1);
            current = addManaToPool(current, ctx.controller, ctx.sourceOid, 'G', 1);
            current = addManaToPool(current, ctx.controller, ctx.sourceOid, 'W', 1);
            return addManaToPool(current, ctx.controller, ctx.sourceOid, 'U', 1);
          }
          if (nextCount === 3) {
            const opp = opponentOf(ctx.controller);
            const pws = tracked.state.battlefield.filter(
              (oid) =>
                controllerOf(tracked.state, oid) === opp && hasCardType(tracked.state, oid, 'planeswalker'),
            );
            const instances = [opp, ...pws].map((dest) => ({
              sourceOid: ctx.sourceOid,
              ...(ctx.sourceIncarnationAtStackCreation === undefined
                ? {}
                : { sourceIncarnation: ctx.sourceIncarnationAtStackCreation }),
              ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
              controller: ctx.controller,
              recipient:
                typeof dest === 'number'
                  ? ({ kind: 'player', player: dest } as const)
                  : ({ kind: 'permanent', oid: dest } as const),
              amount: 4,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            }));
            return applyDamage(tracked, instances);
          }
          return tracked;
        }

        case 'sunderingTitanChooseAndDestroyLands':
        case 'upkeepPlayerTapsArtifactCreatureOrLandPerFadeCounter':
          return ctx.trace;

        case 'imprintExileTargetNontokenCreature': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const obj = tryObject(ctx.trace.state, ctx.target.oid);
          if (
            obj?.zone !== 'battlefield' ||
            obj.token ||
            !isCreatureObject(ctx.trace.state, ctx.target.oid)
          ) {
            return ctx.trace;
          }
          const moved = moveObject(ctx.trace, ctx.target.oid, 'exile');
          const exiled = tryObject(moved.state, ctx.target.oid);
          if (exiled?.zone !== 'exile') return moved;
          return linkCardIfSourceAlive(
            moved,
            ctx.sourceOid,
            ctx.sourceBattlefieldIncarnation,
            ctx.target.oid,
          );
        }

        case 'exileTopCardOfEachPlayersLibraryLinked': {
          let current = ctx.trace;
          for (const player of [ctx.controller, opponentOf(ctx.controller)] as const) {
            const topOid = playerOf(current.state, player).library[0];
            if (topOid === undefined) continue;
            current = moveObject(current, topOid, 'exile');
            if (tryObject(current.state, topOid)?.zone === 'exile') {
              current = linkCardIfSourceAlive(
                current,
                ctx.sourceOid,
                ctx.sourceBattlefieldIncarnation,
                topOid,
              );
            }
          }
          return current;
        }

        case 'grantSelfTapAddColorless': {
          if (
            currentSourceOnBattlefield(ctx.trace.state, ctx.sourceOid, ctx.sourceBattlefieldIncarnation) ===
            undefined
          ) {
            return ctx.trace;
          }
          const id = continuousEffectId(ctx.trace.state.nextId);
          return withState(ctx.trace, {
            ...ctx.trace.state,
            nextId: ctx.trace.state.nextId + 1,
            continuous: [
              ...ctx.trace.state.continuous,
              {
                id,
                kind: 'abilityChange',
                layer: '6',
                affects: onlyObject(ctx.sourceOid),
                enabledWhile: null,
                duration: 'whileOnBattlefield',
                timestamp: ctx.trace.state.nextId,
                sourceOid: ctx.sourceOid,
                addKeywords: [],
                addKeywordAbilities: [],
                removeKeywords: [],
                removeKeywordAbilities: [],
                addAbilities: [
                  {
                    kind: 'activated',
                    cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
                    effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
                  },
                ],
                prohibitActivation: false,
                removeAll: false,
              },
            ],
          });
        }

        case 'grantSelfTapCreateConstruct': {
          if (
            currentSourceOnBattlefield(ctx.trace.state, ctx.sourceOid, ctx.sourceBattlefieldIncarnation) ===
            undefined
          ) {
            return ctx.trace;
          }
          const id = continuousEffectId(ctx.trace.state.nextId);
          return withState(ctx.trace, {
            ...ctx.trace.state,
            nextId: ctx.trace.state.nextId + 1,
            continuous: [
              ...ctx.trace.state.continuous,
              {
                id,
                kind: 'abilityChange',
                layer: '6',
                affects: onlyObject(ctx.sourceOid),
                enabledWhile: null,
                duration: 'whileOnBattlefield',
                timestamp: ctx.trace.state.nextId,
                sourceOid: ctx.sourceOid,
                addKeywords: [],
                addKeywordAbilities: [],
                removeKeywords: [],
                removeKeywordAbilities: [],
                addAbilities: [
                  {
                    kind: 'activated',
                    cost: { mana: { ...ZERO_MANA_COST, generic: 2 }, tapSelf: true, sacrificeSelf: false },
                    effects: [{ kind: 'createToken', count: 1, token: makeConstructTokenSpec() }],
                  },
                ],
                prohibitActivation: false,
                removeAll: false,
              },
            ],
          });
        }

        case 'searchArtifactManaCostZeroOrOne':
          return shuffleLibrary(ctx.trace, ctx.controller);

        case 'grantSelfCastFromGraveyardThisTurn': {
          const obj = tryObject(ctx.trace.state, ctx.sourceOid);
          if (obj?.zone !== 'graveyard' || obj.owner !== ctx.controller) return ctx.trace;
          return withState(
            ctx.trace,
            putObject(ctx.trace.state, {
              ...obj,
              graveyardCastPermission: { player: ctx.controller, turn: ctx.trace.state.turn.number },
            }),
          );
        }
      }
    },
  } satisfies EffectExecution<'wave22LegacyAction'>,
} as const;

export const wave22LegacyCubePause = {
  wave22LegacyAction: (ctx) => {
    const effect = ctx.step.effect;
    if (effect.kind !== 'wave22LegacyAction') return 'continue';

    switch (effect.mode) {
      case 'grantChosenFromVigilanceLifelinkIndestructible': {
        const t = ctx.step.target;
        if (t === null || t.kind !== 'permanent') return 'continue';
        const targetObj = tryObject(ctx.current.state, t.oid);
        if (targetObj?.zone !== 'battlefield') return 'continue';
        return pauseWithChoice(
          ctx,
          ctx.controller,
          'Choose vigilance, lifelink, or indestructible',
          ['vigilance', 'lifelink', 'indestructible'],
          {
            kind: 'wave22Choice',
            subkind: 'gideonKeyword',
            targetOid: t.oid,
            targetIncarnation: targetObj.incarnation ?? 0,
          },
        );
      }

      case 'willOfTheCouncilExileMostVotes': {
        const eligible = ctx.current.state.battlefield.filter(
          (oid) =>
            !hasCardType(ctx.current.state, oid, 'land') &&
            controllerOf(ctx.current.state, oid) !== ctx.controller,
        );
        if (eligible.length === 0) return 'continue';
        return pauseWithChoice(
          ctx,
          ctx.controller,
          "Vote for a nonland permanent you don't control to exile",
          eligible.map((oid) => `perm:${oid}`),
          {
            kind: 'wave22Choice',
            subkind: 'willOfCouncil',
            stage: 0,
            votes: [],
          },
        );
      }

      case 'reanimateCreatureOrPlaneswalkerWithCounter': {
        const t = ctx.step.target;
        if (t === null || t.kind !== 'card') return 'continue';
        const gyObj = tryObject(ctx.current.state, t.oid);
        if (gyObj?.zone !== 'graveyard') return 'continue';
        return pauseWithChoice(
          ctx,
          ctx.controller,
          'Put a +1/+1 counter or a loyalty counter on it',
          ['plusOnePlusOne', 'loyalty'],
          {
            kind: 'wave22Choice',
            subkind: 'reanimateCounter',
            targetOid: t.oid,
            targetIncarnation: gyObj.incarnation ?? 0,
          },
        );
      }

      case 'drawExileHandCreateTokenCopyIfCreature': {
        const targetPlayer = ctx.step.target?.kind === 'player' ? ctx.step.target.player : ctx.controller;
        const afterDraw = drawCards(ctx.current, targetPlayer, 1);
        const hand = playerOf(afterDraw.state, targetPlayer).hand;
        if (hand.length === 0) return afterDraw;
        const src = tryObject(afterDraw.state, ctx.sourceOid);
        return pauseWithChoice(
          { ...ctx, current: afterDraw },
          targetPlayer,
          'Exile a card from your hand',
          hand.map((oid) => `hand:${oid}`),
          {
            kind: 'wave22Choice',
            subkind: 'artisanExileHand',
            targetPlayer,
            sourceIncarnation: src?.incarnation ?? 0,
          },
        );
      }

      case 'archonOfCrueltyTrigger': {
        const targetOpp =
          ctx.step.target?.kind === 'player' ? ctx.step.target.player : opponentOf(ctx.controller);
        const amount = effect.amount ?? 3;
        const sacs = ctx.current.state.battlefield.filter(
          (oid) =>
            controllerOf(ctx.current.state, oid) === targetOpp &&
            (hasCardType(ctx.current.state, oid, 'creature') ||
              hasCardType(ctx.current.state, oid, 'planeswalker')),
        );
        if (sacs.length > 0) {
          return pauseWithChoice(
            ctx,
            targetOpp,
            'Sacrifice a creature or planeswalker',
            sacs.map((oid) => `sac:${oid}`),
            {
              kind: 'wave22Choice',
              subkind: 'archonSacOrDiscard',
              stage: 0,
              targetPlayer: targetOpp,
              amount,
            },
          );
        }
        const hand = playerOf(ctx.current.state, targetOpp).hand;
        if (hand.length > 0) {
          return pauseWithChoice(
            ctx,
            targetOpp,
            'Discard a card',
            hand.map((oid) => `hand:${oid}`),
            {
              kind: 'wave22Choice',
              subkind: 'archonSacOrDiscard',
              stage: 1,
              targetPlayer: targetOpp,
              amount,
            },
          );
        }
        return 'apply';
      }

      case 'copySourceSpellWithNewTarget': {
        const spellEntry = ctx.current.state.stack.find((e) => e.oid === ctx.sourceOid && e.ability === null);
        if (spellEntry === undefined) return 'continue';
        const newTargets = ctx.current.state.battlefield.filter(
          (oid) =>
            isCreatureObject(ctx.current.state, oid) &&
            !characteristicsOf(ctx.current.state, oid).colors.includes('B') &&
            canBeTargetedBy(ctx.current.state, oid, ctx.sourceOid, ctx.controller),
        );
        return pauseWithChoice(
          ctx,
          ctx.controller,
          'Copy spell and choose a new target?',
          ['decline', 'keepTarget', ...newTargets.map((oid) => `target:${oid}`)],
          {
            kind: 'wave22Choice',
            subkind: 'maliciousCopyTarget',
          },
        );
      }

      case 'createBeastWithChosenKeywordCounter': {
        const before = ctx.current.events.length;
        const created = createToken(ctx.current, ctx.controller, {
          name: 'Beast',
          power: 3,
          toughness: 3,
          colors: ['G'],
          subtypes: ['Beast'],
          keywords: [],
        });
        const tokEvent = created.events.slice(before).find((e) => e.type === 'tokenCreated');
        if (tokEvent?.type !== 'tokenCreated') return created;
        const tokObj = tryObject(created.state, tokEvent.oid);
        return pauseWithChoice(
          { ...ctx, current: created },
          ctx.controller,
          'Choose a vigilance, reach, or trample counter',
          ['vigilance', 'reach', 'trample'],
          {
            kind: 'wave22Choice',
            subkind: 'beastKeywordCounter',
            targetOid: tokEvent.oid,
            targetIncarnation: tokObj?.incarnation ?? 0,
          },
        );
      }

      case 'delayedNextCreatureCastSearchLesserMv': {
        if (effect.count === undefined) return 'apply';
        const ceiling = effect.count;
        const lib = playerOf(ctx.current.state, ctx.controller).library;
        const candidates = lib.filter((oid) => {
          const c = tryObject(ctx.current.state, oid)?.card;
          return c !== undefined && printedCardTypes(c).includes('creature') && cardManaValue(c) < ceiling;
        });
        return pauseWithChoice(
          ctx,
          ctx.controller,
          `Search your library for a creature card with mana value less than ${String(ceiling)}`,
          ['decline', ...candidates.map((oid) => `lib:${oid}`)],
          {
            kind: 'wave22Choice',
            subkind: 'vivienSearch',
          },
          lib,
        );
      }

      case 'reanimateTargetPermanentFromThatPlayersGraveyard': {
        const t = ctx.step.target;
        if (t === null || t.kind !== 'card') return 'continue';
        const gyObj = tryObject(ctx.current.state, t.oid);
        if (gyObj?.zone !== 'graveyard') return 'continue';
        return pauseWithChoice(
          ctx,
          ctx.controller,
          'Put target permanent card onto the battlefield under your control?',
          ['put', 'decline'],
          {
            kind: 'wave22Choice',
            subkind: 'zarethPut',
            targetOid: t.oid,
            targetIncarnation: gyObj.incarnation ?? 0,
          },
        );
      }

      case 'gain3LifeDrawCardMayPutLandFromHand': {
        const afterLife = gainLife(ctx.current, ctx.controller, 3, false);
        const afterDraw = drawCards(afterLife, ctx.controller, 1);
        const lands = playerOf(afterDraw.state, ctx.controller).hand.filter((oid) => {
          const c = tryObject(afterDraw.state, oid)?.card;
          return c !== undefined && printedCardTypes(c).includes('land');
        });
        if (lands.length === 0) return afterDraw;
        return pauseWithChoice(
          { ...ctx, current: afterDraw },
          ctx.controller,
          'You may put a land card from your hand onto the battlefield',
          ['decline', ...lands.map((oid) => `hand:${oid}`)],
          {
            kind: 'wave22Choice',
            subkind: 'uroLand',
          },
        );
      }

      case 'eachOpponentDiscardsOrLoses3LifeIfNoNonland': {
        const opp = opponentOf(ctx.controller);
        const hand = playerOf(ctx.current.state, opp).hand;
        if (hand.length === 0) return 'apply';
        return pauseWithChoice(
          ctx,
          opp,
          'Discard a card',
          hand.map((oid) => `hand:${oid}`),
          {
            kind: 'wave22Choice',
            subkind: 'kroxaDiscard',
            targetPlayer: opp,
            amount: effect.amount ?? 3,
          },
        );
      }

      case 'maySacrificeCreatureThenDestroyCreatureOrPlaneswalker': {
        const creatures = ctx.current.state.battlefield.filter(
          (oid) =>
            controllerOf(ctx.current.state, oid) === ctx.controller &&
            isCreatureObject(ctx.current.state, oid),
        );
        if (creatures.length === 0) return 'continue';
        return pauseWithChoice(
          ctx,
          ctx.controller,
          'You may sacrifice a creature',
          ['decline', ...creatures.map((oid) => `sac:${oid}`)],
          {
            kind: 'wave22Choice',
            subkind: 'gristSacOrTarget',
            stage: 0,
          },
        );
      }

      case 'sunderingTitanChooseAndDestroyLands': {
        const remainingTypes = [...BASIC_LAND_TYPES];
        while (remainingTypes.length > 0) {
          const landType = remainingTypes.shift()!;
          const opts = sunderingLandOptionsForType(ctx.current.state, landType);
          if (opts.length > 0) {
            return pauseWithChoice(
              ctx,
              ctx.controller,
              `Choose a ${landType} to destroy`,
              opts.map((oid) => `perm:${oid}`),
              {
                kind: 'wave22Choice',
                subkind: 'sunderingTitanLand',
                basicLandTypes: remainingTypes,
                selectedOids: [],
              },
            );
          }
        }
        return 'continue';
      }

      case 'upkeepPlayerTapsArtifactCreatureOrLandPerFadeCounter': {
        const src = tryObject(ctx.current.state, ctx.sourceOid);
        const fadeCount =
          src?.zone === 'battlefield'
            ? counterCount(src.counters, 'fade')
            : (src?.lastKnownCounters?.fade ?? 0);
        if (fadeCount <= 0) return 'continue';
        const active = ctx.current.state.turn.active;
        const opts = eligibleTangleWireTargets(ctx.current.state, active);
        if (opts.length === 0) return 'continue';
        return pauseWithChoice(
          ctx,
          active,
          `Tap an untapped artifact, creature, or land (${String(fadeCount)} remaining)`,
          opts.map((oid) => `tap:${oid}`),
          {
            kind: 'wave22Choice',
            subkind: 'tangleWireTap',
            targetPlayer: active,
            amount: fadeCount,
          },
        );
      }

      case 'imprintExileTargetNontokenCreature': {
        const t = ctx.step.target;
        if (t === null || t.kind !== 'permanent') return 'continue';
        const obj = tryObject(ctx.current.state, t.oid);
        if (obj?.zone !== 'battlefield' || obj.token || !isCreatureObject(ctx.current.state, t.oid)) {
          return 'continue';
        }
        const src = tryObject(ctx.current.state, ctx.sourceOid);
        return pauseWithChoice(ctx, ctx.controller, 'Exile target nontoken creature?', ['exile', 'decline'], {
          kind: 'wave22Choice',
          subkind: 'duplicantExile',
          targetOid: t.oid,
          targetIncarnation: obj.incarnation ?? 0,
          sourceIncarnation: src?.incarnation ?? 0,
        });
      }

      case 'searchArtifactManaCostZeroOrOne': {
        const lib = playerOf(ctx.current.state, ctx.controller).library;
        const candidates = lib.filter((oid) => {
          const c = tryObject(ctx.current.state, oid)?.card;
          return c !== undefined && isManaCostZeroOrOneArtifact(c);
        });
        return pauseWithChoice(
          ctx,
          ctx.controller,
          'Search your library for an artifact card with mana cost {0} or {1}',
          ['decline', ...candidates.map((oid) => `lib:${oid}`)],
          {
            kind: 'wave22Choice',
            subkind: 'urzaSearch',
          },
          lib,
        );
      }

      default:
        return 'apply';
    }
  },
} satisfies { readonly wave22LegacyAction: ResolutionPause };

export function handleWave22Choice(
  base: Trace,
  pending: PendingResolutionChoice,
  payload: Wave22ChoicePayload,
  option: string,
  onRePause: (
    trace: Trace,
    pending: PendingResolutionChoice,
    player: PlayerId,
    prompt: string,
    options: readonly string[],
    payload: PendingResolutionChoice['payload'],
    revealedOids?: readonly ObjectId[],
    since?: number,
  ) => Trace,
  onResume: (trace: Trace, pending: PendingResolutionChoice, unbankedFrom?: number) => Trace,
): Trace {
  const since = base.events.length;
  switch (payload.subkind) {
    case 'gideonKeyword': {
      const targetOid = payload.targetOid;
      const targetObj = targetOid === undefined ? undefined : tryObject(base.state, targetOid);
      if (
        targetOid === undefined ||
        targetObj?.zone !== 'battlefield' ||
        (targetObj.incarnation ?? 0) !== payload.targetIncarnation
      ) {
        return onResume(base, pending, since);
      }
      const choice =
        option === 'lifelink' ? 'lifelink' : option === 'indestructible' ? 'indestructible' : 'vigilance';
      const addKeywords: readonly Keyword[] = choice === 'indestructible' ? [] : [choice];
      const addKeywordAbilities: readonly KeywordAbility[] =
        choice === 'indestructible' ? [{ kind: 'indestructible' }] : [];
      const id = continuousEffectId(base.state.nextId);
      const next = withState(base, {
        ...base.state,
        nextId: base.state.nextId + 1,
        continuous: [
          ...base.state.continuous,
          {
            id,
            kind: 'abilityChange',
            layer: '6',
            affects: onlyObject(targetOid),
            enabledWhile: null,
            duration: 'endOfTurn',
            timestamp: base.state.nextId,
            sourceOid: pending.sourceOid,
            addKeywords,
            addKeywordAbilities,
            removeKeywords: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          },
        ],
      });
      return onResume(next, pending, since);
    }

    case 'willOfCouncil': {
      const votedOid = option.slice(5);
      const votes = [...(payload.votes ?? []), votedOid];
      if ((payload.stage ?? 0) === 0) {
        const opp = opponentOf(pending.controller);
        const eligible = base.state.battlefield.filter(
          (oid) =>
            !hasCardType(base.state, oid, 'land') && controllerOf(base.state, oid) !== pending.controller,
        );
        if (eligible.length > 0) {
          return onRePause(
            base,
            pending,
            opp,
            'Vote for a nonland permanent to exile',
            eligible.map((oid) => `perm:${oid}`),
            {
              kind: 'wave22Choice',
              subkind: 'willOfCouncil',
              stage: 1,
              votes,
            },
            undefined,
            since,
          );
        }
      }
      const counts = new Map<ObjectId, number>();
      for (const oid of votes) counts.set(oid, (counts.get(oid) ?? 0) + 1);
      const maxVotes = Math.max(0, ...counts.values());
      let current = base;
      if (maxVotes > 0) {
        for (const [oid, count] of counts) {
          if (count === maxVotes && tryObject(current.state, oid)?.zone === 'battlefield') {
            current = moveObject(current, oid, 'exile');
          }
        }
      }
      return onResume(current, pending, since);
    }

    case 'reanimateCounter': {
      const targetOid = payload.targetOid;
      const obj = targetOid === undefined ? undefined : tryObject(base.state, targetOid);
      if (
        targetOid === undefined ||
        obj?.zone !== 'graveyard' ||
        (obj.incarnation ?? 0) !== payload.targetIncarnation
      ) {
        return onResume(base, pending, since);
      }
      const moved = moveObject(base, targetOid, 'battlefield', { controller: pending.controller });
      if (tryObject(moved.state, targetOid)?.zone !== 'battlefield') return onResume(moved, pending, since);
      const counter = option === 'loyalty' ? 'loyalty' : 'plusOnePlusOne';
      const countered = placeCounters(moved, targetOid, counter, 1, pending.controller);
      return onResume(countered, pending, since);
    }

    case 'artisanExileHand': {
      const targetPlayer = payload.targetPlayer ?? pending.controller;
      const cardOid = option.slice(5);
      const handObj = tryObject(base.state, cardOid);
      if (handObj?.zone !== 'hand' || handObj.owner !== targetPlayer) {
        return onResume(base, pending, since);
      }
      let current = moveObject(base, cardOid, 'exile');
      const exiled = tryObject(current.state, cardOid);
      if (exiled?.zone === 'exile' && printedCardTypes(exiled.card).includes('creature')) {
        const before = current.events.length;
        current = createCopiedToken(current, targetPlayer, exiled.card);
        const tokEvent = current.events.slice(before).find((e) => e.type === 'tokenCreated');
        if (tokEvent?.type === 'tokenCreated') {
          const tok = tryObject(current.state, tokEvent.oid);
          if (tok !== undefined) {
            current = withState(current, {
              ...current.state,
              artisanCreatedTokens: [
                ...(current.state.artisanCreatedTokens ?? []),
                {
                  sourceOid: pending.sourceOid,
                  sourceIncarnation: payload.sourceIncarnation ?? 0,
                  tokenOid: tok.oid,
                  tokenIncarnation: tok.incarnation ?? 0,
                },
              ],
            });
          }
        }
      }
      return onResume(current, pending, since);
    }

    case 'archonSacOrDiscard': {
      const targetOpp = payload.targetPlayer ?? opponentOf(pending.controller);
      const amount = payload.amount ?? 3;
      let current = base;
      if ((payload.stage ?? 0) === 0 && option.startsWith('sac:')) {
        const sacOid = option.slice(4);
        if (
          tryObject(current.state, sacOid)?.zone === 'battlefield' &&
          controllerOf(current.state, sacOid) === targetOpp
        ) {
          current = sacrificePermanent(current, sacOid, targetOpp);
        }
        const hand = playerOf(current.state, targetOpp).hand;
        if (hand.length > 0) {
          return onRePause(
            current,
            pending,
            targetOpp,
            'Discard a card',
            hand.map((oid) => `hand:${oid}`),
            {
              kind: 'wave22Choice',
              subkind: 'archonSacOrDiscard',
              stage: 1,
              targetPlayer: targetOpp,
              amount,
            },
            undefined,
            since,
          );
        }
      } else if (option.startsWith('hand:')) {
        const discardOid = option.slice(5);
        if (tryObject(current.state, discardOid)?.zone === 'hand') {
          current = discardFromHand(current, targetOpp, [discardOid], null);
        }
      }
      current = loseLife(current, targetOpp, amount);
      current = drawCards(current, pending.controller, 1);
      current = gainLife(current, pending.controller, amount, false);
      return onResume(current, pending, since);
    }

    case 'maliciousCopyTarget': {
      if (option === 'decline') return onResume(base, pending, since);
      const spellEntry = base.state.stack.find((e) => e.oid === pending.sourceOid && e.ability === null);
      if (spellEntry === undefined) return onResume(base, pending, since);
      if (option === 'keepTarget') {
        const copied = copySpellOnStack(base, pending.sourceOid);
        return onResume(copied, pending, since);
      }
      if (option.startsWith('target:')) {
        const targetOid = option.slice(7);
        const copied = copySpellOnStack(base, pending.sourceOid, {
          controller: pending.controller,
          targets: [{ kind: 'permanent', oid: targetOid }],
        });
        return onResume(copied, pending, since);
      }
      return onResume(base, pending, since);
    }

    case 'beastKeywordCounter': {
      const tokOid = payload.targetOid;
      const tokObj = tokOid === undefined ? undefined : tryObject(base.state, tokOid);
      if (
        tokOid === undefined ||
        tokObj?.zone !== 'battlefield' ||
        (tokObj.incarnation ?? 0) !== payload.targetIncarnation
      ) {
        return onResume(base, pending, since);
      }
      const counter = option === 'reach' ? 'reach' : option === 'trample' ? 'trample' : 'vigilance';
      return onResume(placeCounters(base, tokOid, counter, 1, pending.controller), pending, since);
    }

    case 'vivienSearch':
    case 'urzaSearch': {
      let current = base;
      if (option.startsWith('lib:')) {
        const libOid = option.slice(4);
        if (tryObject(current.state, libOid)?.zone === 'library') {
          current = moveObject(current, libOid, 'battlefield', { controller: pending.controller });
        }
      }
      current = shuffleLibrary(current, pending.controller);
      return onResume(current, pending, since);
    }

    case 'zarethPut': {
      const targetOid = payload.targetOid;
      const gyObj = targetOid === undefined ? undefined : tryObject(base.state, targetOid);
      if (
        option === 'put' &&
        targetOid !== undefined &&
        gyObj?.zone === 'graveyard' &&
        (gyObj.incarnation ?? 0) === payload.targetIncarnation
      ) {
        const moved = moveObject(base, targetOid, 'battlefield', { controller: pending.controller });
        return onResume(moved, pending, since);
      }
      return onResume(base, pending, since);
    }

    case 'uroLand': {
      if (option.startsWith('hand:')) {
        const landOid = option.slice(5);
        const obj = tryObject(base.state, landOid);
        if (obj?.zone === 'hand' && printedCardTypes(obj.card).includes('land')) {
          return onResume(
            moveObject(base, landOid, 'battlefield', { controller: pending.controller }),
            pending,
            since,
          );
        }
      }
      return onResume(base, pending, since);
    }

    case 'kroxaDiscard': {
      const opp = payload.targetPlayer ?? opponentOf(pending.controller);
      const amount = payload.amount ?? 3;
      const cardOid = option.slice(5);
      const obj = tryObject(base.state, cardOid);
      if (obj?.zone !== 'hand') return onResume(base, pending, since);
      const wasNonland = !printedCardTypes(obj.card).includes('land');
      const afterDiscard = discardFromHand(base, opp, [cardOid], null);
      const afterLife = wasNonland ? afterDiscard : loseLife(afterDiscard, opp, amount);
      return onResume(afterLife, pending, since);
    }

    case 'gristSacOrTarget': {
      if ((payload.stage ?? 0) === 0) {
        if (option === 'decline' || !option.startsWith('sac:')) return onResume(base, pending, since);
        const sacOid = option.slice(4);
        if (tryObject(base.state, sacOid)?.zone !== 'battlefield') return onResume(base, pending, since);
        const afterSac = sacrificePermanent(base, sacOid, pending.controller);
        const targets = eligibleGristTargets(afterSac.state, pending.sourceOid, pending.controller);
        if (targets.length === 0) return onResume(afterSac, pending, since);
        return onRePause(
          afterSac,
          pending,
          pending.controller,
          'Destroy target creature or planeswalker',
          targets.map((oid) => `target:${oid}`),
          {
            kind: 'wave22Choice',
            subkind: 'gristSacOrTarget',
            stage: 1,
          },
          undefined,
          since,
        );
      }
      if (option.startsWith('target:')) {
        const targetOid = option.slice(7);
        if (
          tryObject(base.state, targetOid)?.zone === 'battlefield' &&
          canBeTargetedBy(base.state, targetOid, pending.sourceOid, pending.controller)
        ) {
          return onResume(destroyPermanent(base, targetOid, 'destroyEffect'), pending, since);
        }
      }
      return onResume(base, pending, since);
    }

    case 'sunderingTitanLand': {
      const selectedOids = [...(payload.selectedOids ?? [])];
      if (option.startsWith('perm:')) {
        const landOid = option.slice(5);
        if (!selectedOids.includes(landOid)) selectedOids.push(landOid);
      }
      const remainingTypes = [...(payload.basicLandTypes ?? [])];
      while (remainingTypes.length > 0) {
        const landType = remainingTypes.shift()!;
        const opts = sunderingLandOptionsForType(base.state, landType);
        if (opts.length > 0) {
          return onRePause(
            base,
            pending,
            pending.controller,
            `Choose a ${landType} to destroy`,
            opts.map((oid) => `perm:${oid}`),
            {
              kind: 'wave22Choice',
              subkind: 'sunderingTitanLand',
              basicLandTypes: remainingTypes,
              selectedOids,
            },
            undefined,
            since,
          );
        }
      }
      const toDestroy = selectedOids.filter((oid) => tryObject(base.state, oid)?.zone === 'battlefield');
      return onResume(
        toDestroy.length === 0
          ? base
          : destroyPermanents(
              base,
              toDestroy.map((oid) => ({ oid, reason: 'destroyEffect' })),
            ),
        pending,
        since,
      );
    }

    case 'tangleWireTap': {
      const player = payload.targetPlayer ?? base.state.turn.active;
      const tapOid = option.slice(4);
      let current = base;
      const targetObj = tryObject(current.state, tapOid);
      if (
        targetObj?.zone === 'battlefield' &&
        !targetObj.tapped &&
        controllerOf(current.state, tapOid) === player
      ) {
        current = tapObject(current, tapOid);
      }
      const rem = (payload.amount ?? 1) - 1;
      if (rem > 0) {
        const opts = eligibleTangleWireTargets(current.state, player);
        if (opts.length > 0) {
          return onRePause(
            current,
            pending,
            player,
            `Tap an untapped artifact, creature, or land (${String(rem)} remaining)`,
            opts.map((oid) => `tap:${oid}`),
            {
              kind: 'wave22Choice',
              subkind: 'tangleWireTap',
              targetPlayer: player,
              amount: rem,
            },
            undefined,
            since,
          );
        }
      }
      return onResume(current, pending, since);
    }

    case 'duplicantExile': {
      if (option !== 'exile' || payload.targetOid === undefined) return onResume(base, pending, since);
      const targetObj = tryObject(base.state, payload.targetOid);
      if (
        targetObj?.zone !== 'battlefield' ||
        targetObj.token ||
        (targetObj.incarnation ?? 0) !== payload.targetIncarnation
      ) {
        return onResume(base, pending, since);
      }
      const moved = moveObject(base, payload.targetOid, 'exile');
      if (tryObject(moved.state, payload.targetOid)?.zone !== 'exile') return onResume(moved, pending, since);
      return onResume(
        linkCardIfSourceAlive(moved, pending.sourceOid, payload.sourceIncarnation, payload.targetOid),
        pending,
        since,
      );
    }
  }
}

export const wave22LegacyCubeStepHooks: StepEntryHooks = {
  upkeep: [
    (trace) => {
      const due = trace.state.delayedTransformsAtNextUpkeep ?? [];
      if (due.length === 0) return trace;
      const { delayedTransformsAtNextUpkeep: _cleared, ...rest } = trace.state;
      let current = withState(trace, rest);
      for (const entry of due) {
        const obj = currentSourceOnBattlefield(current.state, entry.oid, entry.incarnation);
        if (obj === undefined) continue;
        current = transformSourceOf(
          current,
          { sourceIncarnationAtStackCreation: entry.incarnation, sourceCard: obj.card },
          entry.oid,
        );
      }
      return current;
    },
  ],
  cleanup: [
    (trace) => {
      const toSacrifice = trace.state.battlefield.filter(
        (oid) => tryObject(trace.state, oid)?.sacrificeAtNextCleanup === true,
      );
      if (toSacrifice.length === 0) return trace;
      let current = trace;
      for (const oid of toSacrifice) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = sacrificePermanent(current, oid, controllerOf(current.state, oid));
        }
      }
      return current;
    },
  ],
};
