/**
 * CR-faithful kernel execution for Pareto 45B MTGO Vintage / Holiday Cube
 * (`vintage-cube-2026-12`) closure clusters.
 */
import {
  cardManaValue,
  hasTransformBackFace,
  mana,
  type Card,
  type EffectOf,
  type TokenSpec,
} from '@mtg/dsl';
import { objectFilter, onlyObject, type AbilityChangeEffect, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { givePlayerCounters } from '../player-counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { addEmblem } from '../emblems';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { colorsOf, controllerOf, hasCardType, hasSubtype, isCreatureObject, powerOf } from '../layers';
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
} from '../zones';

const PLAYERS: readonly PlayerId[] = [0, 1];

const FISH_11_BLUE_TOKEN: TokenSpec = {
  name: 'Fish',
  power: 1,
  toughness: 1,
  colors: ['U'],
  subtypes: ['Fish'],
  keywords: [],
  entersTapped: true,
};

const CAT_WARRIOR_21_WHITE_TOKEN: TokenSpec = {
  name: 'Cat Warrior',
  power: 2,
  toughness: 1,
  colors: ['W'],
  subtypes: ['Cat', 'Warrior'],
  keywords: [],
};

const ORC_ARMY_00_BLACK_TOKEN: TokenSpec = {
  name: 'Orc Army',
  power: 0,
  toughness: 0,
  colors: ['B'],
  subtypes: ['Orc', 'Army'],
  keywords: [],
};

const INSECT_11_GREEN_TOKEN: TokenSpec = {
  name: 'Insect',
  power: 1,
  toughness: 1,
  colors: ['G'],
  subtypes: ['Insect'],
  keywords: [],
};

const GOBLIN_SHAMAN_22_RED_TREASURE_TOKEN: TokenSpec = {
  name: 'Goblin Shaman',
  power: 2,
  toughness: 2,
  colors: ['R'],
  subtypes: ['Goblin', 'Shaman'],
  keywords: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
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
          },
        },
      ],
    },
  ],
};

const DRAGON_44_RED_FLYING_FIREBENDING_TOKEN: TokenSpec = {
  name: 'Dragon',
  power: 4,
  toughness: 4,
  colors: ['R'],
  subtypes: ['Dragon'],
  keywords: ['flying'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      effects: [{ kind: 'addMana', produces: ['R'], amount: 4 }],
    },
  ],
};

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

function grantFreeExileCast(trace: Trace, player: PlayerId, oid: ObjectId): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj?.zone !== 'exile') return trace;
  const prev = trace.state.turn.freeExileCastableThisTurn ?? [];
  return withState(trace, {
    ...trace.state,
    turn: {
      ...trace.state.turn,
      freeExileCastableThisTurn: [...prev, { player, oid, incarnation: obj.incarnation ?? 0 }],
    },
  });
}

function amassOrcs(trace: Trace, controller: PlayerId, amount: number): Trace {
  let current = trace;
  const existingArmy = current.state.battlefield.find(
    (oid) =>
      controllerOf(current.state, oid) === controller &&
      isCreatureObject(current.state, oid) &&
      hasSubtype(current.state, oid, 'Army'),
  );
  if (existingArmy !== undefined) {
    return placeCounters(current, existingArmy, 'plusOnePlusOne', amount);
  }
  const before = new Set(current.state.battlefield);
  current = createToken(current, controller, ORC_ARMY_00_BLACK_TOKEN);
  const createdOid = current.state.battlefield.find((oid) => !before.has(oid));
  return createdOid !== undefined ? placeCounters(current, createdOid, 'plusOnePlusOne', amount) : current;
}

function makeKeywordGrant(
  id: number,
  sourceOid: ObjectId,
  duration: ContinuousEffect['duration'],
  affects: ContinuousEffect['affects'],
  keywords: readonly ('flying' | 'firstStrike' | 'haste' | 'lifelink')[],
): AbilityChangeEffect {
  return {
    id: continuousEffectId(id),
    timestamp: id,
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords: [...keywords],
    removeKeywords: [],
    addKeywordAbilities: [],
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
  };
}

function linkExileToSource(trace: Trace, sourceOid: ObjectId, exiledOid: ObjectId): Trace {
  const src = tryObject(trace.state, sourceOid);
  const exiled = tryObject(trace.state, exiledOid);
  if (src?.zone !== 'battlefield' || exiled?.zone !== 'exile') return trace;
  const linkId = trace.state.nextId;
  let current = withState(trace, { ...trace.state, nextId: linkId + 1 });
  current = withState(current, putObject(current.state, { ...exiled, linkedExileId: linkId }));
  const updatedSrc = tryObject(current.state, sourceOid);
  if (updatedSrc?.zone === 'battlefield') {
    const linked = updatedSrc.linkedExile ?? [];
    current = withState(
      current,
      putObject(current.state, { ...updatedSrc, linkedExile: [...linked, { oid: exiledOid, linkId }] }),
    );
  }
  return current;
}

function controlledCreatures(trace: Trace, controller: PlayerId): readonly ObjectId[] {
  return trace.state.battlefield.filter(
    (oid) => controllerOf(trace.state, oid) === controller && isCreatureObject(trace.state, oid),
  );
}

function applyPareto45bAction(
  effect: EffectOf<'pareto45bVintageCubeCloseAction'>,
  ctx: Parameters<EffectExecution<'pareto45bVintageCubeCloseAction'>['apply']>[1],
): Trace {
  let current = ctx.trace;
  const opp = opponentOf(ctx.controller);

  switch (effect.mode) {
    case 'giftTappedFishBounceOpponent': {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      if (targetOid === undefined) return current;
      const targetObj = tryObject(current.state, targetOid);
      if (targetObj?.zone !== 'battlefield') return current;
      const targetController = controllerOf(current.state, targetOid);
      if (targetController === ctx.controller || hasCardType(current.state, targetOid, 'land')) {
        return current;
      }
      const needsGift = !isCreatureObject(current.state, targetOid);
      if (needsGift) {
        current = createToken(current, targetController, FISH_11_BLUE_TOKEN);
      }
      return moveObject(current, targetOid, 'hand');
    }

    case 'combatDamageToPlayerBecomeMonarchThisTurn': {
      const prev = current.state.turn.combatDamageBecomeMonarchThisTurn ?? [];
      if (prev.includes(ctx.controller)) return current;
      return withState(current, {
        ...current.state,
        turn: {
          ...current.state.turn,
          combatDamageBecomeMonarchThisTurn: [...prev, ctx.controller],
        },
      });
    }

    case 'bounceOpponentSpellOrNonlandPermanent': {
      if (ctx.target?.kind === 'permanent') {
        const obj = tryObject(current.state, ctx.target.oid);
        if (
          obj?.zone === 'battlefield' &&
          controllerOf(current.state, ctx.target.oid) !== ctx.controller &&
          !hasCardType(current.state, ctx.target.oid, 'land')
        ) {
          return moveObject(current, ctx.target.oid, 'hand');
        }
        return current;
      }
      const stack = current.state.stack;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        const entry = stack[i]!;
        if (entry.ability === null && entry.controller !== ctx.controller) {
          const nextStack = [...stack.slice(0, i), ...stack.slice(i + 1)];
          current = withState(current, { ...current.state, stack: nextStack });
          return moveObject(current, entry.oid, 'hand');
        }
      }
      return current;
    }

    case 'addRedRedCreatureHasteMana': {
      current = addManaToPool(current, ctx.controller, ctx.sourceOid, 'R', 2, false, true);
      const prev = current.state.turn.creatureHasteManaPending ?? [];
      return withState(current, {
        ...current.state,
        turn: {
          ...current.state.turn,
          creatureHasteManaPending: prev.includes(ctx.controller) ? prev : [...prev, ctx.controller],
        },
      });
    }

    case 'waterbendSacrificeSelfScry2': {
      const src = tryObject(current.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield') return current;
      current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
      const after = tryObject(current.state, ctx.sourceOid);
      if (after?.zone === 'battlefield') return current;
      const lib = playerOf(current.state, ctx.controller).library;
      const top = lib.slice(0, 2);
      if (top.length > 0) {
        current = emit(current, {
          type: 'cardsScried',
          player: ctx.controller,
          count: top.length,
          bottom: 0,
        });
      }
      return current;
    }

    case 'transformSelfFace': {
      const src = tryObject(current.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield') return current;
      if (hasTransformBackFace(src.card)) {
        return transformSourceOf(
          current,
          {
            sourceCard: src.card,
            ...(ctx.sourceIncarnationAtStackCreation !== undefined
              ? { sourceIncarnationAtStackCreation: ctx.sourceIncarnationAtStackCreation }
              : {}),
          },
          ctx.sourceOid,
        );
      }
      if ('modalBackFace' in src.card && src.card.modalBackFace !== undefined) {
        const flipped: Card = {
          ...src.card.modalBackFace,
          id: src.card.id,
          set: src.card.set,
          rarity: src.card.rarity,
        } as Card;
        current = withState(
          current,
          putObject(current.state, {
            ...src,
            card: flipped,
          }),
        );
        return emit(current, {
          type: 'permanentTransformed',
          oid: ctx.sourceOid,
          from: src.card.name,
          to: flipped.name,
        });
      }
      return current;
    }

    case 'cauldronExileGraveyardPutCounter': {
      if (ctx.target?.kind !== 'card') return current;
      const cardObj = tryObject(current.state, ctx.target.oid);
      if (cardObj?.zone !== 'graveyard') return current;
      const wasCreature = cardObj.card.kind === 'creature';
      current = moveObject(current, ctx.target.oid, 'exile');
      current = linkExileToSource(current, ctx.sourceOid, ctx.target.oid);
      if (wasCreature) {
        const recipient = controlledCreatures(current, ctx.controller)[0];
        if (recipient !== undefined) {
          current = placeCounters(current, recipient, 'plusOnePlusOne', 1);
        }
      }
      return current;
    }

    case 'mightstoneAddTwoArtifactMana': {
      return addManaToPool(current, ctx.controller, ctx.sourceOid, 'C', 2, true);
    }

    case 'ajaniCreateCatAndRedPermanentDamage': {
      current = createToken(current, ctx.controller, CAT_WARRIOR_21_WHITE_TOKEN);
      const hasOtherRed = current.state.battlefield.some(
        (oid) =>
          oid !== ctx.sourceOid &&
          controllerOf(current.state, oid) === ctx.controller &&
          colorsOf(current.state, oid).includes('R'),
      );
      if (!hasOtherRed) return current;
      const creatureCount = controlledCreatures(current, ctx.controller).length;
      if (creatureCount <= 0) return current;
      const recipient: DamageInstance['recipient'] =
        ctx.target?.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : ctx.target?.kind === 'permanent'
            ? { kind: 'permanent', oid: ctx.target.oid }
            : { kind: 'player', player: opp };
      return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, creatureCount)]);
    }

    case 'putCountersAndFlyingUntilNextTurn': {
      const creatures = controlledCreatures(current, ctx.controller);
      for (const oid of creatures) {
        current = placeCounters(current, oid, 'plusOnePlusOne', 1);
      }
      if (creatures.length === 0) return current;
      const flyingEffect = makeKeywordGrant(
        current.state.nextId,
        ctx.sourceOid,
        { untilNextTurnOf: ctx.controller },
        objectFilter({ oids: [...creatures] }),
        ['flying'],
      );
      return appendContinuousEffects(current, [flyingEffect]);
    }

    case 'eachOpponentBounceArtifactOrCreature': {
      const candidates = current.state.battlefield.filter(
        (oid) =>
          controllerOf(current.state, oid) === opp &&
          (isCreatureObject(current.state, oid) || hasCardType(current.state, oid, 'artifact')),
      );
      if (candidates.length === 0) return current;
      candidates.sort((a, b) => {
        const objA = tryObject(current.state, a);
        const objB = tryObject(current.state, b);
        const mvA = objA !== undefined ? cardManaValue(objA.card) : 0;
        const mvB = objB !== undefined ? cardManaValue(objB.card) : 0;
        return mvB - mvA;
      });
      return moveObject(current, candidates[0]!, 'hand');
    }

    case 'drawThreeThenPutHandSizeCounters': {
      current = drawCards(current, ctx.controller, 3);
      const handSize = playerOf(current.state, ctx.controller).hand.length;
      if (handSize <= 0) return current;
      for (const oid of controlledCreatures(current, ctx.controller)) {
        current = placeCounters(current, oid, 'plusOnePlusOne', handSize);
      }
      return current;
    }

    case 'kaitoNinjaEmblem': {
      return addEmblem(current, ctx.controller, {
        name: 'Kaito Emblem',
        abilities: [
          {
            kind: 'static',
            scope: 'creaturesYouControl',
            subtype: 'Ninja',
            modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
          },
        ],
      });
    }

    case 'surveilTwoDrawPerOpponentLostLife': {
      const lib = playerOf(current.state, ctx.controller).library;
      const top = lib.slice(0, 2);
      if (top.length > 0) {
        current = emit(current, {
          type: 'cardsScried',
          player: ctx.controller,
          count: top.length,
          bottom: 0,
        });
      }
      const lostCount = PLAYERS.filter(
        (p) => p !== ctx.controller && (current.state.turn.lifeLostThisTurn[p] ?? 0) > 0,
      ).length;
      return lostCount > 0 ? drawCards(current, ctx.controller, lostCount) : current;
    }

    case 'tapAndPutTwoStunCounters': {
      if (ctx.target?.kind !== 'permanent') return current;
      const targetObj = tryObject(current.state, ctx.target.oid);
      if (targetObj?.zone !== 'battlefield') return current;
      current = tapObject(current, ctx.target.oid);
      return placeCounters(current, ctx.target.oid, 'stun', 2);
    }

    case 'tamiyoNameRevealTopFour': {
      const lib = playerOf(current.state, ctx.controller).library;
      const topFour = lib.slice(0, 4);
      if (topFour.length === 0) return current;
      const firstNonland = topFour.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && obj.card.kind !== 'land';
      });
      const chosenName =
        firstNonland !== undefined ? tryObject(current.state, firstNonland)?.card.name : undefined;
      for (const oid of topFour) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        if (chosenName !== undefined && obj.card.name === chosenName) {
          current = moveObject(current, oid, 'hand');
        } else {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      return current;
    }

    case 'exileUpToOneColoredPermanent': {
      const candidate =
        ctx.target?.kind === 'permanent'
          ? ctx.target.oid
          : ctx.multiTarget?.[0]?.kind === 'permanent'
            ? ctx.multiTarget[0].oid
            : undefined;
      if (candidate === undefined) return current;
      const obj = tryObject(current.state, candidate);
      if (obj?.zone !== 'battlefield') return current;
      if (colorsOf(current.state, candidate).length === 0) return current;
      return moveObject(current, candidate, 'exile');
    }

    case 'uginExileColorlessNonlandsCastFree': {
      const lib = [...playerOf(current.state, ctx.controller).library];
      const colorlessNonlands = lib.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && obj.card.kind !== 'land' && obj.card.colors.length === 0;
      });
      for (const oid of colorlessNonlands) {
        current = moveObject(current, oid, 'exile');
        current = grantFreeExileCast(current, ctx.controller, oid);
      }
      return shuffleLibrary(current, ctx.controller);
    }

    case 'revealHandDiscardNonlandThenDraw': {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
      const hand = playerOf(current.state, targetPlayer).hand;
      const nonland = hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && obj.card.kind !== 'land';
      });
      if (nonland === undefined) return current;
      current = discardOneCard(current, targetPlayer, nonland);
      return drawCards(current, targetPlayer, 1);
    }

    case 'mayDiscardUpToTwoDrawThatMany': {
      const hand = [...playerOf(current.state, ctx.controller).hand];
      const toDiscard = hand.slice(0, 2);
      if (toDiscard.length === 0) return current;
      for (const oid of toDiscard) {
        current = discardOneCard(current, ctx.controller, oid);
      }
      return drawCards(current, ctx.controller, toDiscard.length);
    }

    case 'createDragonWithFlyingAndFirebending': {
      return createToken(current, ctx.controller, DRAGON_44_RED_FLYING_FIREBENDING_TOKEN);
    }

    case 'bilboCastFromGraveyardExileInstantSorcery': {
      const prev = current.state.turn.bilboGraveyardCastThisTurn ?? [];
      if (prev.includes(ctx.controller)) return current;
      return withState(current, {
        ...current.state,
        turn: {
          ...current.state.turn,
          bilboGraveyardCastThisTurn: [...prev, ctx.controller],
        },
      });
    }

    case 'copySelfIfCastNoncreatureSpellThisTurn': {
      const count = current.state.turn.noncreatureSpellsCastThisTurn?.[ctx.controller] ?? 0;
      if (count <= 0) return current;
      const src = tryObject(current.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield') return current;
      return createCopiedToken(current, ctx.controller, src.card);
    }

    case 'causticBroncoRevealAndDrain': {
      const top = playerOf(current.state, ctx.controller).library[0];
      if (top === undefined) return current;
      const topObj = tryObject(current.state, top);
      const mv = topObj !== undefined ? cardManaValue(topObj.card) : 0;
      current = moveObject(current, top, 'hand');
      if (mv <= 0) return current;
      const src = tryObject(current.state, ctx.sourceOid);
      if (src?.saddledThisTurn === true) {
        return loseLife(current, opp, mv);
      }
      return loseLife(current, ctx.controller, mv);
    }

    case 'crabominationExileThreeCastFree': {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
      const topLib = playerOf(current.state, targetPlayer).library[0];
      if (topLib !== undefined) {
        current = moveObject(current, topLib, 'exile');
        current = grantFreeExileCast(current, ctx.controller, topLib);
      }
      const gy = playerOf(current.state, targetPlayer).graveyard;
      if (gy.length > 0) {
        const [gyIndex, nextRng] = nextBelow(current.state.rng, gy.length);
        current = withState(current, { ...current.state, rng: nextRng });
        const gyOid = gy[gyIndex]!;
        current = moveObject(current, gyOid, 'exile');
        current = grantFreeExileCast(current, ctx.controller, gyOid);
      }
      const hand = playerOf(current.state, targetPlayer).hand;
      if (hand.length > 0) {
        const [handIndex, nextRng] = nextBelow(current.state.rng, hand.length);
        current = withState(current, { ...current.state, rng: nextRng });
        const handOid = hand[handIndex]!;
        current = moveObject(current, handOid, 'exile');
        current = grantFreeExileCast(current, ctx.controller, handOid);
      }
      return current;
    }

    case 'bowmastersDamageAndAmassOrcs': {
      const recipient: DamageInstance['recipient'] | null =
        ctx.target?.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : ctx.target?.kind === 'permanent'
            ? { kind: 'permanent', oid: ctx.target.oid }
            : null;
      if (recipient !== null) {
        current = applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, 1)]);
      }
      return amassOrcs(current, ctx.controller, 1);
    }

    case 'balemurkMillFourReturnNonAvatarOrWalker': {
      current = millCards(current, ctx.controller, 4);
      const gy = playerOf(current.state, ctx.controller).graveyard;
      const candidate = gy.find((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) return false;
        if (obj.card.kind === 'planeswalker') return true;
        return obj.card.kind === 'creature' && !obj.card.subtypes.includes('Avatar');
      });
      return candidate !== undefined ? moveObject(current, candidate, 'hand') : current;
    }

    case 'batrocDealPowerToUpToKickedTargets': {
      const src = tryObject(current.state, ctx.sourceOid);
      const kicked = src?.kicked ?? 0;
      if (kicked <= 0) return current;
      const dmg = Math.max(0, powerOf(current.state, ctx.sourceOid));
      if (dmg <= 0) return current;
      const targets =
        ctx.multiTarget !== undefined && ctx.multiTarget.length > 0
          ? ctx.multiTarget.slice(0, kicked)
          : ctx.target !== null
            ? [ctx.target]
            : [{ kind: 'player' as const, player: opp }];
      const instances: DamageInstance[] = [];
      for (const t of targets) {
        if (t.kind === 'player') {
          instances.push(
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: t.player }, dmg),
          );
        } else if (t.kind === 'permanent') {
          instances.push(
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: t.oid }, dmg),
          );
        }
      }
      return instances.length > 0 ? applyDamage(current, instances) : current;
    }

    case 'dealTwoPlusSacrificedMvDamage': {
      const sacObj =
        ctx.paidSacrificeGraveyardCard !== undefined
          ? tryObject(current.state, ctx.paidSacrificeGraveyardCard.oid)
          : undefined;
      const sacMv = sacObj !== undefined ? cardManaValue(sacObj.card) : 0;
      const amount = 2 + sacMv;
      const recipient: DamageInstance['recipient'] | null =
        ctx.target?.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : ctx.target?.kind === 'permanent'
            ? { kind: 'permanent', oid: ctx.target.oid }
            : null;
      return recipient !== null
        ? applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, amount)])
        : current;
    }

    case 'millThreeMayPutLandToHand': {
      const before = new Set(playerOf(current.state, ctx.controller).graveyard);
      current = millCards(current, ctx.controller, 3);
      const after = playerOf(current.state, ctx.controller).graveyard;
      const milledLand = after.find((oid) => {
        if (before.has(oid)) return false;
        const obj = tryObject(current.state, oid);
        return obj?.card.kind === 'land';
      });
      return milledLand !== undefined ? moveObject(current, milledLand, 'hand') : current;
    }

    case 'ifKickedExileTargetLand': {
      const src = tryObject(current.state, ctx.sourceOid);
      if ((src?.kicked ?? 0) <= 0) return current;
      const candidate =
        ctx.target?.kind === 'permanent'
          ? ctx.target.oid
          : ctx.multiTarget?.[0]?.kind === 'permanent'
            ? ctx.multiTarget[0].oid
            : undefined;
      if (candidate === undefined) return current;
      const obj = tryObject(current.state, candidate);
      if (obj?.zone !== 'battlefield' || !hasCardType(current.state, candidate, 'land')) return current;
      return moveObject(current, candidate, 'exile');
    }

    case 'springheartLandfallCopyOrInsect': {
      const src = tryObject(current.state, ctx.sourceOid);
      const hostOid = src?.attachedTo;
      if (
        hostOid !== undefined &&
        controllerOf(current.state, hostOid) === ctx.controller &&
        isCreatureObject(current.state, hostOid)
      ) {
        const pool = playerOf(current.state, ctx.controller).pool;
        const paid = payFromPool(pool, mana({ generic: 1, G: 1 }));
        if (paid !== null) {
          const hostObj = tryObject(current.state, hostOid);
          if (hostObj !== undefined) {
            current = withState(
              current,
              updatePlayer(current.state, ctx.controller, (p) => ({ ...p, pool: paid })),
            );
            return createCopiedToken(current, ctx.controller, hostObj.card);
          }
        }
      }
      return createToken(current, ctx.controller, INSECT_11_GREEN_TOKEN);
    }

    case 'phyrexianDragonEngineGraveyardDraw': {
      const hand = [...playerOf(current.state, ctx.controller).hand];
      for (const oid of hand) {
        current = discardOneCard(current, ctx.controller, oid);
      }
      return drawCards(current, ctx.controller, 3);
    }

    case 'exileGraveyardCardDrainIfCreature': {
      const targets =
        ctx.multiTarget !== undefined && ctx.multiTarget.length > 0
          ? ctx.multiTarget
          : ctx.target !== null
            ? [ctx.target]
            : [];
      let exiledCreatures = 0;
      for (const t of targets) {
        if (t.kind !== 'card') continue;
        const obj = tryObject(current.state, t.oid);
        if (obj?.zone !== 'graveyard') continue;
        if (obj.card.kind === 'creature') exiledCreatures += 1;
        current = moveObject(current, t.oid, 'exile');
      }
      const drainCount = (effect.count ?? 1) === 1 ? (exiledCreatures > 0 ? 1 : 0) : exiledCreatures;
      if (drainCount > 0) {
        current = loseLife(current, opp, drainCount);
        current = gainLife(current, ctx.controller, drainCount, false);
      }
      return current;
    }

    case 'exileEightGraveyardBecomePrepared': {
      const gy = playerOf(current.state, ctx.controller).graveyard;
      if (gy.length < 8) return current;
      for (const oid of gy.slice(0, 8)) {
        current = moveObject(current, oid, 'exile');
      }
      const src = tryObject(current.state, ctx.sourceOid);
      if (src?.zone === 'battlefield') {
        current = withState(current, putObject(current.state, { ...src, prepared: true }));
      }
      return current;
    }

    case 'becomePreparedIfEightLands': {
      const landCount = current.state.battlefield.filter(
        (oid) =>
          controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'land'),
      ).length;
      if (landCount < 8) return current;
      const src = tryObject(current.state, ctx.sourceOid);
      if (src?.zone === 'battlefield') {
        current = withState(current, putObject(current.state, { ...src, prepared: true }));
      }
      return current;
    }

    case 'sheHulkReflectCreatureDamage': {
      const reflected = current.state.turn.sheHulkReflectedThisTurn ?? [];
      if (reflected.includes(ctx.sourceOid)) return current;
      const amount = ctx.triggeringDamageAmount ?? 0;
      if (amount <= 0) return current;
      const recipient: DamageInstance['recipient'] | null =
        ctx.target?.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : ctx.target?.kind === 'permanent'
            ? { kind: 'permanent', oid: ctx.target.oid }
            : null;
      if (recipient === null) return current;
      current = withState(current, {
        ...current.state,
        turn: {
          ...current.state.turn,
          sheHulkReflectedThisTurn: [...reflected, ctx.sourceOid],
        },
      });
      return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, amount)]);
    }

    case 'etaliExileUntilNonlandCastFree': {
      for (const p of PLAYERS) {
        while (playerOf(current.state, p).library.length > 0) {
          const top = playerOf(current.state, p).library[0]!;
          const topObj = tryObject(current.state, top);
          current = moveObject(current, top, 'exile');
          if (topObj !== undefined && topObj.card.kind !== 'land') {
            current = grantFreeExileCast(current, ctx.controller, top);
            break;
          }
        }
      }
      return current;
    }

    case 'reanimateCreatureWithLifelinkCounter': {
      const targetOid =
        ctx.target?.kind === 'card'
          ? ctx.target.oid
          : ctx.multiTarget?.[0]?.kind === 'card'
            ? ctx.multiTarget[0].oid
            : undefined;
      if (targetOid === undefined) return current;
      const obj = tryObject(current.state, targetOid);
      if (obj?.zone !== 'graveyard' || obj.owner !== ctx.controller || obj.card.kind !== 'creature') {
        return current;
      }
      current = moveObject(current, targetOid, 'battlefield', { controller: ctx.controller });
      if (tryObject(current.state, targetOid)?.zone === 'battlefield') {
        const lifelinkGrant = makeKeywordGrant(
          current.state.nextId,
          ctx.sourceOid,
          'permanent',
          onlyObject(targetOid),
          ['lifelink'],
        );
        current = appendContinuousEffects(current, [lifelinkGrant]);
      }
      return current;
    }

    case 'exileUpToOneOtherNonlandUntilLeaves': {
      const targetOid =
        ctx.target?.kind === 'permanent'
          ? ctx.target.oid
          : ctx.multiTarget?.[0]?.kind === 'permanent'
            ? ctx.multiTarget[0].oid
            : undefined;
      if (targetOid === undefined || targetOid === ctx.sourceOid) return current;
      const obj = tryObject(current.state, targetOid);
      if (obj?.zone !== 'battlefield' || hasCardType(current.state, targetOid, 'land')) return current;
      current = moveObject(current, targetOid, 'exile');
      return linkExileToSource(current, ctx.sourceOid, targetOid);
    }

    case 'eachOpponentKeepOneOfEachTypeSacrificeRest': {
      const oppNonlands = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === opp && !hasCardType(current.state, oid, 'land'),
      );
      const kept = new Set<ObjectId>();
      for (const kind of ['artifact', 'creature', 'enchantment', 'planeswalker'] as const) {
        const best = oppNonlands.find((oid) => !kept.has(oid) && hasCardType(current.state, oid, kind));
        if (best !== undefined) kept.add(best);
      }
      for (const oid of oppNonlands) {
        if (!kept.has(oid)) current = sacrificePermanent(current, oid, opp);
      }
      return current;
    }

    case 'putCounterAndFirstStrikeUntilEot': {
      const targetOid =
        ctx.target?.kind === 'permanent'
          ? ctx.target.oid
          : ctx.multiTarget?.[0]?.kind === 'permanent'
            ? ctx.multiTarget[0].oid
            : undefined;
      if (targetOid === undefined) return current;
      const obj = tryObject(current.state, targetOid);
      if (obj?.zone !== 'battlefield' || !isCreatureObject(current.state, targetOid)) return current;
      current = placeCounters(current, targetOid, 'plusOnePlusOne', 1);
      const grant = makeKeywordGrant(
        current.state.nextId,
        ctx.sourceOid,
        'endOfTurn',
        onlyObject(targetOid),
        ['firstStrike'],
      );
      return appendContinuousEffects(current, [grant]);
    }

    case 'youDrawACard': {
      return drawCards(current, ctx.controller, 1);
    }

    case 'createHastyTokenCopySacEndStep': {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      if (targetOid === undefined || targetOid === ctx.sourceOid) return current;
      const obj = tryObject(current.state, targetOid);
      if (
        obj?.zone !== 'battlefield' ||
        controllerOf(current.state, targetOid) !== ctx.controller ||
        !isCreatureObject(current.state, targetOid)
      ) {
        return current;
      }
      const before = new Set(current.state.battlefield);
      current = createCopiedToken(current, ctx.controller, obj.card);
      const createdOid = current.state.battlefield.find((oid) => !before.has(oid));
      if (createdOid === undefined) return current;
      const grant = makeKeywordGrant(
        current.state.nextId,
        ctx.sourceOid,
        'permanent',
        onlyObject(createdOid),
        ['haste'],
      );
      current = appendContinuousEffects(current, [grant]);
      const liveCopy = tryObject(current.state, createdOid);
      if (liveCopy?.zone === 'battlefield') {
        current = withState(current, {
          ...current.state,
          delayedSacrificeAtEndStep: [
            ...(current.state.delayedSacrificeAtEndStep ?? []),
            {
              oid: createdOid,
              incarnation: liveCopy.incarnation ?? 0,
              controller: ctx.controller,
            },
          ],
        });
      }
      return current;
    }

    case 'putCounterOnEachTappedControlledCreature': {
      for (const oid of controlledCreatures(current, ctx.controller)) {
        if (tryObject(current.state, oid)?.tapped === true) {
          current = placeCounters(current, oid, 'plusOnePlusOne', 1);
        }
      }
      return current;
    }

    case 'createGoblinShamanTreasureToken': {
      return createToken(current, ctx.controller, GOBLIN_SHAMAN_22_RED_TREASURE_TOKEN);
    }

    case 'etaliPoisonCombatDamage': {
      const amount = ctx.triggeringDamageAmount ?? 0;
      const targetPlayer = ctx.triggeringPlayer ?? opp;
      return amount > 0 ? givePlayerCounters(current, targetPlayer, 'poison', amount) : current;
    }

    case 'airbendUpToOneOtherCreatureOrSpell': {
      const targetOid =
        ctx.target?.kind === 'permanent'
          ? ctx.target.oid
          : ctx.multiTarget?.[0]?.kind === 'permanent'
            ? ctx.multiTarget[0].oid
            : undefined;
      if (targetOid !== undefined && targetOid !== ctx.sourceOid) {
        const obj = tryObject(current.state, targetOid);
        if (obj?.zone === 'battlefield' && isCreatureObject(current.state, targetOid)) {
          return moveObject(current, targetOid, 'exile');
        }
      }
      const stack = current.state.stack;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        const entry = stack[i]!;
        if (entry.ability === null && entry.oid !== ctx.sourceOid) {
          const nextStack = [...stack.slice(0, i), ...stack.slice(i + 1)];
          current = withState(current, { ...current.state, stack: nextStack });
          return moveObject(current, entry.oid, 'exile');
        }
      }
      return current;
    }

    case 'exileAjaniReturnTransformed': {
      const src = tryObject(current.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield' || !hasTransformBackFace(src.card)) return current;
      const owner = src.owner;
      current = moveObject(current, ctx.sourceOid, 'exile');
      current = moveObject(current, ctx.sourceOid, 'battlefield', { controller: owner });
      const returned = tryObject(current.state, ctx.sourceOid);
      if (returned?.zone === 'battlefield') {
        current = transformSourceOf(current, { sourceCard: returned.card }, ctx.sourceOid);
      }
      return current;
    }
  }
}

const pareto45bVintageCubeCloseAction: EffectExecution<'pareto45bVintageCubeCloseAction'> = {
  recheck: 'printedMode',
  apply: (effect, ctx) => applyPareto45bAction(effect, ctx),
};

export const pareto45bVintageCubeCloseExecution = {
  pareto45bVintageCubeCloseAction,
} satisfies {
  readonly pareto45bVintageCubeCloseAction: EffectExecution<'pareto45bVintageCubeCloseAction'>;
};

/** Helper to grant haste until end of turn when Arena of Glory mana was spent on a creature spell. */
export function grantArenaOfGloryHaste(trace: Trace, oid: ObjectId, sourceOid: ObjectId): Trace {
  const hasteEffect = makeKeywordGrant(trace.state.nextId, sourceOid, 'endOfTurn', onlyObject(oid), [
    'haste',
  ]);
  return appendContinuousEffects(trace, [hasteEffect]);
}
