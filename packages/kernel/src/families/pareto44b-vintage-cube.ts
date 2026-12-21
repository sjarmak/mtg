/**
 * CR-faithful kernel execution and step hooks for Pareto 44B MTGO Vintage / Holiday Cube
 * (`vintage-cube-2026-12`) clusters.
 */
import {
  cardManaValue,
  isBasicLand,
  mana,
  printedCardTypes,
  type ArtifactCard,
  type Card,
  type EffectOf,
  type ManaCost,
  type TokenSpec,
} from '@mtg/dsl';
import {
  counterCount,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { addEmblem } from '../emblems';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { controllerOf, hasCardType, hasSubtype, isCreatureObject, powerOf } from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { payFromPool } from '../mana-plan';
import { nextBelow } from '../rng';
import { emit, playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { transformSourceOf } from '../transform';
import {
  createCopiedToken,
  createToken,
  drawCards,
  millCards,
  moveObject,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';
import type { StepEntryHooks } from './step-hooks';

const PLAYERS: readonly PlayerId[] = [0, 1];

const ROGUE_22_BLACK_TOKEN: TokenSpec = {
  name: 'Rogue',
  power: 2,
  toughness: 2,
  colors: ['B'],
  subtypes: ['Rogue'],
  keywords: [],
};

const TREASURE_TOKEN: TokenSpec = {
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
      effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
    },
  ],
};

function buildIncubatorTokenCard(): ArtifactCard {
  return {
    id: 'token-incubator',
    kind: 'artifact',
    name: 'Incubator',
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: mana({}),
    colors: [],
    supertypes: [],
    subtypes: ['Incubator'],
    keywords: [],
    effects: [],
    costReduction: null,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
        transformSelf: true,
        effects: [],
      },
    ],
    backFace: {
      kind: 'creature',
      name: 'Phyrexian',
      colors: [],
      supertypes: [],
      subtypes: ['Phyrexian'],
      artifact: true,
      power: 0,
      toughness: 0,
      keywords: [],
      effects: [],
      abilities: [],
      costReduction: null,
    },
  };
}

function appendContinuousEffects(trace: Trace, effects: readonly ContinuousEffect[]): Trace {
  if (effects.length === 0) return trace;
  const state = trace.state;
  return withState(trace, {
    ...state,
    nextId: state.nextId + effects.length,
    continuous: [...state.continuous, ...effects],
  });
}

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

function discardOneCard(trace: Trace, player: PlayerId, oid: ObjectId): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj?.zone !== 'hand' || obj.owner !== player) return trace;
  const moved = moveObject(trace, oid, 'graveyard');
  return emit(moved, { type: 'cardsDiscarded', player, oids: [oid] });
}

function cardTypesCountInGraveyard(trace: Trace, player: PlayerId): number {
  const types = new Set<string>();
  for (const oid of playerOf(trace.state, player).graveyard) {
    const obj = tryObject(trace.state, oid);
    if (obj === undefined) continue;
    for (const kind of printedCardTypes(obj.card)) {
      types.add(kind);
    }
  }
  return types.size;
}

function highestManaValueNonlandInHand(trace: Trace, player: PlayerId): ObjectId | undefined {
  let bestOid: ObjectId | undefined;
  let bestMv = -1;
  for (const oid of playerOf(trace.state, player).hand) {
    const obj = tryObject(trace.state, oid);
    if (obj === undefined || obj.card.kind === 'land') continue;
    const mv = cardManaValue(obj.card);
    if (mv > bestMv) {
      bestMv = mv;
      bestOid = oid;
    }
  }
  return bestOid;
}

function attachDepartureReturn(
  trace: Trace,
  sourceOid: ObjectId,
  exiledOid: ObjectId,
  destination: 'battlefield' | 'hand',
): Trace {
  const source = tryObject(trace.state, sourceOid);
  const exiled = tryObject(trace.state, exiledOid);
  if (source?.zone !== 'battlefield' || exiled?.zone !== 'exile') return trace;
  const inc = exiled.incarnation ?? 0;
  return withState(
    trace,
    putObject(trace.state, {
      ...source,
      returnFromExileOnDeparture: [
        ...(source.returnFromExileOnDeparture ?? []),
        { oid: exiledOid, incarnation: inc, destination },
      ],
    }),
  );
}

function searchBasicLandTappedForPlayer(trace: Trace, player: PlayerId): Trace {
  const library = playerOf(trace.state, player).library;
  const basicOid = library.find((oid) => {
    const obj = tryObject(trace.state, oid);
    return obj !== undefined && isBasicLand(obj.card);
  });
  let current = trace;
  if (basicOid !== undefined) {
    current = moveObject(current, basicOid, 'battlefield', { controller: player, tapped: true });
  }
  return shuffleLibrary(current, player);
}

const pareto44bVintageCubeAction: EffectExecution<'pareto44bVintageCubeAction'> = {
  recheck: 'printedMode',
  apply(effect: EffectOf<'pareto44bVintageCubeAction'>, ctx) {
    let current = ctx.trace;
    switch (effect.mode) {
      case 'balanceLandsHandsCreatures': {
        // CR 701.17 / Balance: lands -> cards in hand -> creatures
        const landsByPlayer = PLAYERS.map((p) =>
          current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === p && hasCardType(current.state, oid, 'land'),
          ),
        );
        const minLands = Math.min(...landsByPlayer.map((arr) => arr.length));
        for (const p of PLAYERS) {
          const excess = landsByPlayer[p]!.length - minLands;
          for (let i = 0; i < excess; i += 1) {
            const oid = landsByPlayer[p]![i]!;
            if (tryObject(current.state, oid)?.zone === 'battlefield') {
              current = sacrificePermanent(current, oid, p);
            }
          }
        }
        const handsByPlayer = PLAYERS.map((p) => [...playerOf(current.state, p).hand]);
        const minHand = Math.min(...handsByPlayer.map((arr) => arr.length));
        for (const p of PLAYERS) {
          const excess = handsByPlayer[p]!.length - minHand;
          for (let i = 0; i < excess; i += 1) {
            const oid = handsByPlayer[p]![i]!;
            current = discardOneCard(current, p, oid);
          }
        }
        const creaturesByPlayer = PLAYERS.map((p) =>
          current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === p && isCreatureObject(current.state, oid),
          ),
        );
        const minCreatures = Math.min(...creaturesByPlayer.map((arr) => arr.length));
        for (const p of PLAYERS) {
          const excess = creaturesByPlayer[p]!.length - minCreatures;
          for (let i = 0; i < excess; i += 1) {
            const oid = creaturesByPlayer[p]![i]!;
            if (tryObject(current.state, oid)?.zone === 'battlefield') {
              current = sacrificePermanent(current, oid, p);
            }
          }
        }
        return current;
      }

      case 'windsOfAbandon': {
        const toExile: ObjectId[] =
          effect.scope === 'permanentsOpponentsControl'
            ? current.state.battlefield.filter(
                (oid) =>
                  controllerOf(current.state, oid) !== ctx.controller && isCreatureObject(current.state, oid),
              )
            : ctx.target?.kind === 'permanent' &&
                tryObject(current.state, ctx.target.oid)?.zone === 'battlefield'
              ? [ctx.target.oid]
              : [];
        const controllers: PlayerId[] = [];
        for (const oid of toExile) {
          if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
          const ctrl = controllerOf(current.state, oid);
          current = moveObject(current, oid, 'exile');
          if (tryObject(current.state, oid)?.zone === 'exile') {
            controllers.push(ctrl);
          }
        }
        for (const ctrl of controllers) {
          current = searchBasicLandTappedForPlayer(current, ctrl);
        }
        return current;
      }

      case 'bounceNonlandDrawIfControlled': {
        if (ctx.target?.kind !== 'permanent') return current;
        const oid = ctx.target.oid;
        if (tryObject(current.state, oid)?.zone !== 'battlefield') return current;
        const controlledByCaster = controllerOf(current.state, oid) === ctx.controller;
        current = moveObject(current, oid, 'hand');
        return controlledByCaster ? drawCards(current, ctx.controller, 1) : current;
      }

      case 'flashCreatureFromHand': {
        const hand = playerOf(current.state, ctx.controller).hand;
        let bestOid: ObjectId | undefined;
        let bestMv = -1;
        for (const oid of hand) {
          const obj = tryObject(current.state, oid);
          if (obj === undefined || obj.card.kind !== 'creature') continue;
          const mv = cardManaValue(obj.card);
          if (mv > bestMv) {
            bestMv = mv;
            bestOid = oid;
          }
        }
        if (bestOid === undefined) return current;
        const card = tryObject(current.state, bestOid)?.card;
        if (card === undefined || card.kind !== 'creature') return current;
        current = moveObject(current, bestOid, 'battlefield', { controller: ctx.controller });
        if (tryObject(current.state, bestOid)?.zone !== 'battlefield') return current;
        const reducedCost: ManaCost = {
          ...card.manaCost,
          generic: Math.max(0, card.manaCost.generic - 2),
        };
        const paidPool = payFromPool(playerOf(current.state, ctx.controller).pool, reducedCost, false, true);
        if (paidPool !== null) {
          return withState(
            current,
            updatePlayer(current.state, ctx.controller, (seat) => ({ ...seat, pool: paidPool })),
          );
        }
        return sacrificePermanent(current, bestOid, ctx.controller);
      }

      case 'chainOfSmog': {
        if (ctx.target?.kind !== 'player') return current;
        const victim = ctx.target.player;
        for (let i = 0; i < 2; i += 1) {
          const oid = playerOf(current.state, victim).hand[0];
          if (oid === undefined) break;
          current = discardOneCard(current, victim, oid);
        }
        return current;
      }

      case 'destroyUpToTwoArtifactsOrEnchantments': {
        const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
        for (const target of targets) {
          if (target.kind !== 'permanent') continue;
          if (tryObject(current.state, target.oid)?.zone !== 'battlefield') continue;
          current = destroyPermanent(current, target.oid, 'destroyEffect');
        }
        return current;
      }

      case 'grantHexproofIndestructibleGainLife': {
        if (
          ctx.target?.kind === 'permanent' &&
          tryObject(current.state, ctx.target.oid)?.zone === 'battlefield'
        ) {
          const baseId = current.state.nextId;
          const grant: AbilityChangeEffect = {
            id: continuousEffectId(baseId),
            timestamp: baseId,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.target.oid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [{ kind: 'hexproof' }, { kind: 'indestructible' }],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          };
          current = appendContinuousEffects(current, [grant]);
        }
        return gainLife(current, ctx.controller, effect.count ?? 2, false);
      }

      case 'destroyAllArtifactsAndCreaturesMvXOrLess': {
        const maxMv = ctx.x ?? 0;
        const doomed = current.state.battlefield.filter((oid) => {
          const obj = tryObject(current.state, oid);
          if (obj === undefined) return false;
          if (!hasCardType(current.state, oid, 'artifact') && !isCreatureObject(current.state, oid)) {
            return false;
          }
          return cardManaValue(obj.card) <= maxMv;
        });
        for (const oid of doomed) {
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
        }
        return current;
      }

      case 'sunfallExileAllCreaturesIncubateX': {
        const creatures = current.state.battlefield.filter((oid) => isCreatureObject(current.state, oid));
        let exiledCount = 0;
        for (const oid of creatures) {
          if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
          current = moveObject(current, oid, 'exile');
          if (tryObject(current.state, oid)?.zone === 'exile') {
            exiledCount += 1;
          }
        }
        const before = new Set(current.state.battlefield);
        current = createCopiedToken(current, ctx.controller, buildIncubatorTokenCard());
        const tokenOid = current.state.battlefield.find((oid) => !before.has(oid));
        if (tokenOid !== undefined && exiledCount > 0) {
          current = placeCounters(current, tokenOid, 'plusOnePlusOne', exiledCount, ctx.controller);
        }
        return current;
      }

      case 'wrennRetraceEmblem': {
        return addEmblem(current, ctx.controller, {
          name: 'Wrenn and Six Emblem',
          castInstantAndSorceryFromGraveyardExile: true,
        });
      }

      case 'garrukAttackBoostUntilNextTurn': {
        const controlledCreatures = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
        );
        const baseId = current.state.nextId;
        const effects: ContinuousEffect[] = [];
        let offset = 0;
        for (const oid of controlledCreatures) {
          const pt: PtModEffect = {
            id: continuousEffectId(baseId + offset),
            timestamp: baseId + offset,
            sourceOid: ctx.sourceOid,
            duration: { untilNextTurnOf: ctx.controller },
            affects: onlyObject(oid),
            enabledWhile: null,
            kind: 'ptMod',
            layer: '7c',
            power: 2,
            toughness: 2,
          };
          offset += 1;
          const kw: AbilityChangeEffect = {
            id: continuousEffectId(baseId + offset),
            timestamp: baseId + offset,
            sourceOid: ctx.sourceOid,
            duration: { untilNextTurnOf: ctx.controller },
            affects: onlyObject(oid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: ['trample'],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          };
          offset += 1;
          effects.push(pt, kw);
        }
        return appendContinuousEffects(current, effects);
      }

      case 'untapArtifactOrCreatureCounterIfBoth': {
        if (ctx.target?.kind !== 'permanent') return current;
        const oid = ctx.target.oid;
        if (tryObject(current.state, oid)?.zone !== 'battlefield') return current;
        current = untapObject(current, oid);
        if (hasCardType(current.state, oid, 'artifact') && isCreatureObject(current.state, oid)) {
          current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctx.controller);
        }
        return current;
      }

      case 'tezzeretCombatRobotEmblem': {
        return withState(current, {
          ...current.state,
          tezzeretCombatRobotEmblems: [...(current.state.tezzeretCombatRobotEmblems ?? []), ctx.controller],
        });
      }

      case 'oneRingBurdenDraw': {
        if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
        // Uses 'charge' counter storage to match pareto39b's upkeep burden-counter life-loss trigger.
        current = placeCounters(current, ctx.sourceOid, 'charge', 1, ctx.controller);
        const obj = tryObject(current.state, ctx.sourceOid);
        const burdenCount = obj !== undefined ? counterCount(obj.counters, 'charge') : 0;
        return burdenCount > 0 ? drawCards(current, ctx.controller, burdenCount) : current;
      }

      case 'mayTapOrUntapTargetCreature': {
        if (ctx.target?.kind !== 'permanent') return current;
        const obj = tryObject(current.state, ctx.target.oid);
        if (obj === undefined || obj.zone !== 'battlefield') return current;
        const controlledByCaster = controllerOf(current.state, ctx.target.oid) === ctx.controller;
        if (controlledByCaster) {
          return obj.tapped ? untapObject(current, ctx.target.oid) : current;
        }
        return obj.tapped ? current : tapObject(current, ctx.target.oid);
      }

      case 'putStunCounterOnTappedCreature': {
        const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
        for (const target of targets) {
          if (target.kind !== 'permanent') continue;
          if (tryObject(current.state, target.oid)?.zone !== 'battlefield') continue;
          current = placeCounters(current, target.oid, 'stun', 1, ctx.controller);
        }
        return current;
      }

      case 'currencyConverterProcessExiled': {
        const src = tryObject(current.state, ctx.sourceOid);
        const linked = src?.linkedExile ?? [];
        const activeRef = linked.find((ref) => {
          const exiled = tryObject(current.state, ref.oid);
          return exiled?.zone === 'exile' && exiled.linkedExileId === ref.linkId;
        });
        if (activeRef === undefined || src === undefined) return current;
        const exiledObj = tryObject(current.state, activeRef.oid);
        if (exiledObj === undefined) return current;
        const isLand = exiledObj.card.kind === 'land';
        current = withState(
          current,
          putObject(current.state, {
            ...src,
            linkedExile: linked.filter((ref) => ref !== activeRef),
          }),
        );
        current = moveObject(current, activeRef.oid, 'graveyard');
        return isLand
          ? createToken(current, ctx.controller, TREASURE_TOKEN)
          : createToken(current, ctx.controller, ROGUE_22_BLACK_TOKEN);
      }

      case 'memoryJarExileHandsDrawSeven': {
        const entries: { readonly player: PlayerId; readonly oids: readonly ObjectId[] }[] = [];
        for (const player of PLAYERS) {
          const handOids = [...playerOf(current.state, player).hand];
          const exiledOids: ObjectId[] = [];
          for (const oid of handOids) {
            current = moveObject(current, oid, 'exile');
            const movedObj = tryObject(current.state, oid);
            if (movedObj?.zone === 'exile') {
              current = withState(current, putObject(current.state, { ...movedObj, faceDown: true }));
              exiledOids.push(oid);
            }
          }
          entries.push({ player, oids: exiledOids });
        }
        current = withState(current, {
          ...current.state,
          memoryJarEndStepReturns: [...(current.state.memoryJarEndStepReturns ?? []), ...entries],
        });
        for (const player of PLAYERS) {
          current = drawCards(current, player, 7);
        }
        return current;
      }

      case 'eachOpponentSacrificesCreatures': {
        const opp = opponentOf(ctx.controller);
        const count = effect.count ?? 3;
        const oppCreatures = current.state.battlefield
          .filter((oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid))
          .sort((a, b) => powerOf(current.state, a) - powerOf(current.state, b));
        for (const oid of oppCreatures.slice(0, count)) {
          if (tryObject(current.state, oid)?.zone === 'battlefield') {
            current = sacrificePermanent(current, oid, opp);
          }
        }
        return current;
      }

      case 'lookRandomHandCardDrawNextUpkeep': {
        if (ctx.target?.kind === 'player') {
          const hand = playerOf(current.state, ctx.target.player).hand;
          if (hand.length > 0) {
            const [_idx, rng] = nextBelow(current.state.rng, hand.length);
            current = withState(current, { ...current.state, rng });
          }
        }
        return withState(current, {
          ...current.state,
          delayedUpkeepDraws: [
            ...(current.state.delayedUpkeepDraws ?? []),
            { player: ctx.controller, count: 1 },
          ],
        });
      }

      case 'blinkNonlandPermanentYouControl': {
        const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
        const target = targets[0];
        if (target?.kind !== 'permanent') return current;
        const obj = tryObject(current.state, target.oid);
        if (obj === undefined || obj.zone !== 'battlefield') return current;
        const owner = obj.owner;
        current = moveObject(current, target.oid, 'exile');
        if (tryObject(current.state, target.oid)?.zone === 'exile') {
          current = moveObject(current, target.oid, 'battlefield', { controller: owner });
        }
        return current;
      }

      case 'lookOpponentHandExileNonlandUntilLeaves': {
        if (ctx.target?.kind !== 'player') return current;
        const opp = ctx.target.player;
        const pick = highestManaValueNonlandInHand(current, opp);
        if (pick === undefined) return current;
        if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
        current = moveObject(current, pick, 'exile');
        return attachDepartureReturn(current, ctx.sourceOid, pick, 'hand');
      }

      case 'lookOpponentHandExileNonlandAndDraw': {
        if (ctx.target?.kind !== 'player') return current;
        const opp = ctx.target.player;
        const pick = highestManaValueNonlandInHand(current, opp);
        if (pick === undefined) return current;
        current = moveObject(current, pick, 'exile');
        return drawCards(current, opp, 1);
      }

      case 'cloakAndDaggerExileUntilLeaves': {
        if (ctx.target?.kind !== 'player') return current;
        if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
        const opp = ctx.target.player;
        const oppCreatures = current.state.battlefield
          .filter((oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid))
          .sort((a, b) => powerOf(current.state, b) - powerOf(current.state, a));
        const bestCreature = oppCreatures[0];
        if (bestCreature !== undefined) {
          current = moveObject(current, bestCreature, 'exile');
          return attachDepartureReturn(current, ctx.sourceOid, bestCreature, 'battlefield');
        }
        const pick = highestManaValueNonlandInHand(current, opp);
        if (pick === undefined) return current;
        current = moveObject(current, pick, 'exile');
        return attachDepartureReturn(current, ctx.sourceOid, pick, 'hand');
      }

      case 'cecilLoseDamageLifeMaybeTransform': {
        const dmg = ctx.triggeringDamageAmount ?? 0;
        if (dmg > 0) {
          current = loseLife(current, ctx.controller, dmg);
        }
        const halfStarting = current.state.commander !== undefined ? 20 : 10;
        if (playerOf(current.state, ctx.controller).life <= halfStarting) {
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = untapObject(current, ctx.sourceOid);
            current = transformSourceOf(
              current,
              {
                ...(ctx.sourceIncarnationAtStackCreation !== undefined
                  ? { sourceIncarnationAtStackCreation: ctx.sourceIncarnationAtStackCreation }
                  : {}),
                ...(ctx.sourceCard !== undefined ? { sourceCard: ctx.sourceCard } : {}),
              },
              ctx.sourceOid,
            );
          }
        }
        return current;
      }

      case 'otherAttackingCreaturesGainIndestructible': {
        const attacks = current.state.combat?.attacks ?? [];
        const baseId = current.state.nextId;
        const effects: ContinuousEffect[] = [];
        let offset = 0;
        for (const attack of attacks) {
          if (attack.oid === ctx.sourceOid) continue;
          if (tryObject(current.state, attack.oid)?.zone !== 'battlefield') continue;
          effects.push({
            id: continuousEffectId(baseId + offset),
            timestamp: baseId + offset,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(attack.oid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [{ kind: 'indestructible' }],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          });
          offset += 1;
        }
        return appendContinuousEffects(current, effects);
      }

      case 'damageDefendingPlayerPerArtifact': {
        const defender = opponentOf(ctx.controller);
        const artifactCount = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === defender && hasCardType(current.state, oid, 'artifact'),
        ).length;
        if (artifactCount <= 0) return current;
        return applyDamage(current, [
          noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: defender }, artifactCount),
        ]);
      }

      case 'screamingNemesisReflectDamage': {
        const dmg = ctx.triggeringDamageAmount ?? 0;
        if (dmg <= 0 || ctx.target === null) return current;
        if (ctx.target.kind === 'permanent') {
          if (ctx.target.oid === ctx.sourceOid) return current;
          if (tryObject(current.state, ctx.target.oid)?.zone !== 'battlefield') return current;
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: ctx.target.oid }, dmg),
          ]);
        }
        if (ctx.target.kind === 'player') {
          const targetPlayer = ctx.target.player;
          current = applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: targetPlayer }, dmg),
          ]);
          const existing = current.state.cantGainLifePlayersForGame ?? [];
          if (!existing.includes(targetPlayer)) {
            current = withState(current, {
              ...current.state,
              cantGainLifePlayersForGame: [...existing, targetPlayer],
            });
          }
          return current;
        }
        return current;
      }

      case 'scythecatLandfallCounterOrDouble': {
        if (ctx.target?.kind !== 'permanent') return current;
        const targetOid = ctx.target.oid;
        if (tryObject(current.state, targetOid)?.zone !== 'battlefield') return current;
        const srcInc = tryObject(current.state, ctx.sourceOid)?.incarnation ?? 0;
        const key = `${ctx.sourceOid}:${String(srcInc)}`;
        const prevCounts = current.state.turn.scythecatLandfallCountsThisTurn ?? {};
        const nextCount = (prevCounts[key] ?? 0) + 1;
        current = withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            scythecatLandfallCountsThisTurn: { ...prevCounts, [key]: nextCount },
          },
        });
        if (nextCount === 2) {
          const existing = counterCount(tryObject(current.state, targetOid)!.counters, 'plusOnePlusOne');
          return existing > 0
            ? placeCounters(current, targetOid, 'plusOnePlusOne', existing, ctx.controller)
            : current;
        }
        return placeCounters(current, targetOid, 'plusOnePlusOne', 1, ctx.controller);
      }

      case 'ursineMonstrosityBeginCombat': {
        current = millCards(current, ctx.controller, 1);
        if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
        const cardTypes = cardTypesCountInGraveyard(current, ctx.controller);
        const baseId = current.state.nextId;
        const effects: ContinuousEffect[] = [
          {
            id: continuousEffectId(baseId),
            timestamp: baseId,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.sourceOid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [{ kind: 'indestructible' }],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          },
        ];
        if (cardTypes > 0) {
          effects.push({
            id: continuousEffectId(baseId + 1),
            timestamp: baseId + 1,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.sourceOid),
            enabledWhile: null,
            kind: 'ptMod',
            layer: '7c',
            power: cardTypes,
            toughness: cardTypes,
          });
        }
        return appendContinuousEffects(current, effects);
      }

      case 'copySelfSpellIfCastAnotherThisTurn': {
        const spellsCast = current.state.turn.spellsCastThisTurn?.[ctx.controller] ?? 0;
        if (spellsCast < 2) return current;
        const copyCard: Card | undefined = ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        if (copyCard === undefined) return current;
        return createCopiedToken(current, ctx.controller, copyCard);
      }

      case 'tishanaCounterAbilityLoseAllAbilities': {
        const stack = current.state.stack;
        // Find top activated or triggered ability on the stack other than Tishana's own trigger.
        let targetIndex = -1;
        for (let i = stack.length - 1; i >= 0; i -= 1) {
          const entry = stack[i]!;
          if (entry.ability !== null && entry.ability.sourceOid !== ctx.sourceOid) {
            targetIndex = i;
            break;
          }
        }
        if (targetIndex < 0) return current;
        const countered = stack[targetIndex]!;
        const nextStack = [...stack.slice(0, targetIndex), ...stack.slice(targetIndex + 1)];
        current = withState(current, { ...current.state, stack: nextStack });
        const sourcePermOid = countered.ability?.sourceOid;
        if (
          sourcePermOid !== undefined &&
          tryObject(current.state, sourcePermOid)?.zone === 'battlefield' &&
          tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield' &&
          (hasCardType(current.state, sourcePermOid, 'artifact') ||
            isCreatureObject(current.state, sourcePermOid) ||
            hasCardType(current.state, sourcePermOid, 'planeswalker'))
        ) {
          const baseId = current.state.nextId;
          const stripAbilities: AbilityChangeEffect = {
            id: continuousEffectId(baseId),
            timestamp: baseId,
            sourceOid: ctx.sourceOid,
            duration: 'whileSourceAndSubjectRemain',
            affects: onlyObject(sourcePermOid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: true,
          };
          current = appendContinuousEffects(current, [stripAbilities]);
        }
        return current;
      }

      case 'millDamageMayPutCreatureToHand': {
        const amount = ctx.triggeringDamageAmount ?? 0;
        if (amount <= 0) return current;
        const topOids = playerOf(current.state, ctx.controller).library.slice(0, amount);
        current = millCards(current, ctx.controller, amount);
        let bestCreature: ObjectId | undefined;
        let bestMv = -1;
        for (const oid of topOids) {
          const obj = tryObject(current.state, oid);
          if (obj?.zone !== 'graveyard' || obj.card.kind !== 'creature') continue;
          const mv = cardManaValue(obj.card);
          if (mv > bestMv) {
            bestMv = mv;
            bestCreature = oid;
          }
        }
        return bestCreature !== undefined ? moveObject(current, bestCreature, 'hand') : current;
      }

      case 'kinnanExtraNonlandMana': {
        return addManaToPool(current, ctx.controller, ctx.sourceOid, 'G', 1);
      }

      case 'kinnanLookTopFivePutNonHuman': {
        const seat = playerOf(current.state, ctx.controller);
        const topFive = seat.library.slice(0, 5);
        if (topFive.length === 0) return current;
        let bestOid: ObjectId | undefined;
        let bestMv = -1;
        for (const oid of topFive) {
          const obj = tryObject(current.state, oid);
          if (obj === undefined || obj.card.kind !== 'creature') continue;
          if (obj.card.subtypes.includes('Human')) continue;
          const mv = cardManaValue(obj.card);
          if (mv > bestMv) {
            bestMv = mv;
            bestOid = oid;
          }
        }
        const rest = topFive.filter((oid) => oid !== bestOid);
        // Shuffle `rest` using RNG before placing on bottom of library.
        const shuffledRest = [...rest];
        let rng = current.state.rng;
        for (let i = shuffledRest.length - 1; i > 0; i -= 1) {
          const [j, nextRng] = nextBelow(rng, i + 1);
          rng = nextRng;
          const tmp = shuffledRest[i]!;
          shuffledRest[i] = shuffledRest[j]!;
          shuffledRest[j] = tmp;
        }
        const remainingLibrary = seat.library.slice(topFive.length);
        current = withState(
          current,
          updatePlayer({ ...current.state, rng }, ctx.controller, (p) => ({
            ...p,
            library: [...remainingLibrary, ...shuffledRest],
          })),
        );
        if (bestOid !== undefined) {
          current = moveObject(current, bestOid, 'battlefield', { controller: ctx.controller });
        }
        return current;
      }

      case 'okoyeCounterAndMonarchAttackGrant': {
        if (ctx.target?.kind !== 'permanent') return current;
        const oid = ctx.target.oid;
        if (tryObject(current.state, oid)?.zone !== 'battlefield') return current;
        current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctx.controller);
        if (current.state.monarch === opponentOf(ctx.controller)) {
          const baseId = current.state.nextId;
          const grant: AbilityChangeEffect = {
            id: continuousEffectId(baseId),
            timestamp: baseId,
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(oid),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: ['trample'],
            removeKeywords: [],
            addKeywordAbilities: [{ kind: 'doubleStrike' }],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          };
          current = appendContinuousEffects(current, [grant]);
        }
        return current;
      }
    }
  },
};

export const pareto44bVintageCubeStepHooks: StepEntryHooks = {
  beginCombat: [
    (trace: Trace): Trace => {
      const active = trace.state.turn.active;
      const count = (trace.state.tezzeretCombatRobotEmblems ?? []).filter((p) => p === active).length;
      if (count === 0) return trace;
      let current = trace;
      for (let i = 0; i < count; i += 1) {
        const artifactOid =
          current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === active &&
              hasCardType(current.state, oid, 'artifact') &&
              !isCreatureObject(current.state, oid),
          ) ??
          current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === active && hasCardType(current.state, oid, 'artifact'),
          );
        if (artifactOid === undefined) continue;
        const wasCreature = isCreatureObject(current.state, artifactOid);
        current = placeCounters(current, artifactOid, 'plusOnePlusOne', 3, active);
        if (!wasCreature && tryObject(current.state, artifactOid)?.zone === 'battlefield') {
          const baseId = current.state.nextId;
          const typeEffect: TypeChangeEffect = {
            id: continuousEffectId(baseId),
            timestamp: baseId,
            sourceOid: artifactOid,
            duration: 'permanent',
            affects: onlyObject(artifactOid),
            enabledWhile: null,
            kind: 'typeChange',
            layer: '4',
            addTypes: ['creature'],
            removeTypes: [],
            addSubtypes: hasSubtype(current.state, artifactOid, 'Robot') ? [] : ['Robot'],
            removeAllSubtypes: false,
          };
          const ptEffect: PtSetEffect = {
            id: continuousEffectId(baseId + 1),
            timestamp: baseId + 1,
            sourceOid: artifactOid,
            duration: 'permanent',
            affects: onlyObject(artifactOid),
            enabledWhile: null,
            kind: 'ptSet',
            layer: '7b',
            power: 0,
            toughness: 0,
          };
          current = appendContinuousEffects(current, [typeEffect, ptEffect]);
        }
      }
      return current;
    },
  ],
  end: [
    (trace: Trace): Trace => {
      const pending = trace.state.memoryJarEndStepReturns;
      if (pending === undefined || pending.length === 0) return trace;
      let current = withState(trace, { ...trace.state, memoryJarEndStepReturns: [] });
      for (const entry of pending) {
        const currentHand = [...playerOf(current.state, entry.player).hand];
        for (const oid of currentHand) {
          current = discardOneCard(current, entry.player, oid);
        }
        for (const oid of entry.oids) {
          const obj = tryObject(current.state, oid);
          if (obj?.zone === 'exile') {
            current = moveObject(current, oid, 'hand');
          }
        }
      }
      return current;
    },
  ],
};

export const pareto44bVintageCubeExecution = {
  pareto44bVintageCubeAction,
} satisfies {
  readonly pareto44bVintageCubeAction: EffectExecution<'pareto44bVintageCubeAction'>;
};
