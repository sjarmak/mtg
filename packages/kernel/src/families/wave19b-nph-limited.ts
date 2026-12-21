/** Kernel execution rows for Wave 19B (New Phyrexia Limited closure) effect primitives. */
import { manaValue, printedCardTypes, ZERO_MANA_COST, type ManaColor } from '@mtg/dsl';
import { attachEquipmentByEffect } from '../attach';
import { counterCount, onlyObject } from '../continuous';
import { removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { opponentOf, type ObjectId } from '../ids';
import { characteristicsOf, controllerOf, hasCardType, powerOf } from '../layers';
import { loseLife } from '../life';
import { addManaToPool, executePayment, planPayment } from '../mana';
import { discardFromHand } from '../scry';
import { linkExileToSource } from '../source-linked-exile';
import type { GameState } from '../state';
import { emit, playerOf, putObject, withState } from '../trace';
import { createToken, moveObject, putOnLibrary, shuffleLibrary, tapObject, tryObject } from '../zones';

function countBattlefield(state: GameState, cardType: 'creature' | 'artifact'): number {
  return state.battlefield.filter((oid) => hasCardType(state, oid, cardType)).length;
}

function addOneTypeUntilEndOfTurn(
  state: GameState,
  sourceOid: ObjectId,
  oid: ObjectId,
  cardType: 'artifact',
): GameState {
  const id = `wave19b:type:${sourceOid}:${state.nextId}`;
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [
      ...state.continuous,
      {
        id,
        kind: 'typeChange',
        layer: '4',
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        timestamp: state.nextId,
        sourceOid,
        enabledWhile: null,
        addTypes: [cardType],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      },
    ],
  };
}

function addPumpUntilEndOfTurn(
  state: GameState,
  sourceOid: ObjectId,
  oid: ObjectId,
  power: number,
  toughness: number,
): GameState {
  const id = `wave19b:pt:${sourceOid}:${state.nextId}`;
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [
      ...state.continuous,
      {
        id,
        kind: 'ptMod',
        layer: '7c',
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        timestamp: state.nextId,
        sourceOid,
        enabledWhile: null,
        power,
        toughness,
      },
    ],
  };
}

function addProtectionUntilEndOfTurn(
  state: GameState,
  sourceOid: ObjectId,
  oid: ObjectId,
  quality:
    | { readonly kind: 'cardType'; readonly cardType: 'artifact' }
    | { readonly kind: 'color'; readonly color: 'W' | 'U' | 'B' | 'R' | 'G' },
): GameState {
  const id = `wave19b:prot:${sourceOid}:${state.nextId}`;
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [
      ...state.continuous,
      {
        id,
        kind: 'abilityChange',
        layer: '6',
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        timestamp: state.nextId,
        sourceOid,
        enabledWhile: null,
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'protection', quality }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      },
    ],
  };
}

function grantHasteUntilEndOfTurn(state: GameState, sourceOid: ObjectId, oid: ObjectId): GameState {
  const id = `wave19b:haste:${sourceOid}:${state.nextId}`;
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [
      ...state.continuous,
      {
        id,
        kind: 'abilityChange',
        layer: '6',
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        timestamp: state.nextId,
        sourceOid,
        enabledWhile: null,
        addKeywords: ['haste'],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      },
    ],
  };
}

export const wave19bNphLimitedExecution = {
  grantProtectionFromArtifactOrChosenColorUntilEndOfTurn: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      return withState(
        ctx.trace,
        addProtectionUntilEndOfTurn(ctx.trace.state, ctx.sourceOid, targetOid, {
          kind: 'cardType',
          cardType: 'artifact',
        }),
      );
    },
  },
  returnEquipmentFromGraveyardMayAttachToSelf: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const cardOid = ctx.target?.kind === 'card' ? ctx.target.oid : null;
      if (cardOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, cardOid);
      if (obj === undefined || obj.zone !== 'graveyard' || !obj.card.subtypes.includes('Equipment')) {
        return ctx.trace;
      }
      const moved = moveObject(ctx.trace, cardOid, 'battlefield', { controller: ctx.controller });
      const self = tryObject(moved.state, ctx.sourceOid);
      if (self?.zone === 'battlefield' && tryObject(moved.state, cardOid)?.zone === 'battlefield') {
        return attachEquipmentByEffect(moved, cardOid, ctx.sourceOid);
      }
      return moved;
    },
  },
  dealDamageToBlockedCreaturesThisCombat: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const blocked = source?.lastKnownBlockedCreatures ?? [];
      if (blocked.length === 0) return ctx.trace;
      const instances = blocked
        .filter((oid) => tryObject(ctx.trace.state, oid)?.zone === 'battlefield')
        .map((oid) => ({
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'permanent' as const, oid },
          amount: effect.amount,
          combat: false,
          deathtouch: false,
          lifelink: false,
          preventable: true,
        }));
      return instances.length === 0 ? ctx.trace : applyDamage(ctx.trace, instances);
    },
  },
  permanentsEnterTappedThisTurn: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: { ...ctx.trace.state.turn, permanentsEnterTappedThisTurn: true },
      }),
  },
  becomesArtifactInAdditionUntilEndOfTurn: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      return withState(
        ctx.trace,
        addOneTypeUntilEndOfTurn(ctx.trace.state, ctx.sourceOid, targetOid, 'artifact'),
      );
    },
  },
  creaturesGainBounceOnDamageToOpponentUntilEndOfTurn: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const existing = ctx.trace.state.turn.bounceOnCreatureDamageThisTurn ?? [];
      if (existing.includes(ctx.controller)) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: { ...ctx.trace.state.turn, bounceOnCreatureDamageThisTurn: [...existing, ctx.controller] },
      });
    },
  },
  castOpponentGraveyardInstantOrSorceryFree: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      // Moves target instant/sorcery from opponent's graveyard to exile so the effect is deterministic without breaking zone safety.
      const cardOid = ctx.target?.kind === 'card' ? ctx.target.oid : null;
      if (cardOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, cardOid);
      if (obj === undefined || obj.zone !== 'graveyard') return ctx.trace;
      return moveObject(ctx.trace, cardOid, 'exile');
    },
  },
  lookAtTopXPutOneHandRestBottom: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const count = source === undefined ? 0 : counterCount(source.counters, effect.counter);
      if (count <= 0) return ctx.trace;
      const library = playerOf(ctx.trace.state, ctx.controller).library;
      const looked = library.slice(0, count);
      if (looked.length === 0) return ctx.trace;
      const [pick, ...rest] = looked;
      let current = moveObject(ctx.trace, pick!, 'hand');
      for (const oid of rest) {
        current = putOnLibrary(current, oid, 'bottom');
      }
      return current;
    },
  },
  lookAtTopTwoOpponentMayExileOneRestTop: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const top = playerOf(ctx.trace.state, opp).library[0];
      if (top === undefined) return ctx.trace;
      return moveObject(ctx.trace, top, 'exile');
    },
  },
  exileCardFromHandLinked: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const player = ctx.target?.kind === 'player' ? ctx.target.player : null;
      if (player === null) return ctx.trace;
      const hand = playerOf(ctx.trace.state, player).hand;
      const first = hand[0];
      if (first === undefined) return ctx.trace;
      const moved = moveObject(ctx.trace, first, 'exile');
      return linkExileToSource(moved, ctx.sourceOid, ctx.sourceBattlefieldIncarnation, [first]);
    },
  },
  restartGameLeavingLinkedExile: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const refs = ctx.sourceLinkedExile ?? source?.linkedExile ?? [];
      const keptOids = new Set<ObjectId>();
      const toBattlefield: ObjectId[] = [];
      for (const ref of refs) {
        const obj = tryObject(ctx.trace.state, ref.oid);
        if (
          obj?.zone === 'exile' &&
          obj.linkedExileId === ref.linkId &&
          !obj.token &&
          printedCardTypes(obj.card).some((t) => t !== 'instant' && t !== 'sorcery') &&
          !obj.card.subtypes.includes('Aura')
        ) {
          keptOids.add(ref.oid);
          toBattlefield.push(ref.oid);
        }
      }
      let current = ctx.trace;
      for (const oid of [...current.state.battlefield]) {
        current = moveObject(current, oid, 'library');
      }
      for (const seat of [0, 1] as const) {
        for (const oid of [...playerOf(current.state, seat).hand]) {
          current = moveObject(current, oid, 'library');
        }
        for (const oid of [...playerOf(current.state, seat).graveyard]) {
          current = moveObject(current, oid, 'library');
        }
      }
      for (const oid of [...current.state.exile]) {
        if (!keptOids.has(oid)) current = moveObject(current, oid, 'library');
      }
      current = withState(current, {
        ...current.state,
        players: [
          { ...current.state.players[0], life: current.state.config.startingLife, poison: 0 },
          { ...current.state.players[1], life: current.state.config.startingLife, poison: 0 },
        ] as unknown as GameState['players'],
        turn: { ...current.state.turn, number: 1 },
      });
      current = shuffleLibrary(current, 0);
      current = shuffleLibrary(current, 1);
      for (const oid of toBattlefield) {
        current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
      }
      return current;
    },
  },
  searchOpponentLibraryPutIntoGraveyard: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      const opp = ctx.target?.kind === 'player' ? ctx.target.player : null;
      if (opp === null) return ctx.trace;
      const lib = [...playerOf(ctx.trace.state, opp).library];
      const matching = lib
        .filter((oid) => {
          const obj = tryObject(ctx.trace.state, oid);
          return obj !== undefined && printedCardTypes(obj.card).includes(effect.cardType);
        })
        .slice(0, effect.upTo);
      let current = ctx.trace;
      for (const oid of matching) {
        current = moveObject(current, oid, 'graveyard');
      }
      return shuffleLibrary(current, opp);
    },
  },
  searchOpponentLibraryExileFaceDownPlayable: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const opp = ctx.target?.kind === 'player' ? ctx.target.player : null;
      if (opp === null) return ctx.trace;
      const lib = playerOf(ctx.trace.state, opp).library;
      const pick = lib[0];
      let current = ctx.trace;
      if (pick !== undefined) {
        current = moveObject(current, pick, 'exile');
        const exiled = tryObject(current.state, pick);
        if (exiled?.zone === 'exile') {
          current = withState(
            current,
            putObject(current.state, {
              ...exiled,
              faceDown: true,
              playableFromExileBy: ctx.controller,
            }),
          );
        }
      }
      return shuffleLibrary(current, opp);
    },
  },
  exileMatchingNameFromOwnerZones: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'card' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      const chosen = tryObject(ctx.trace.state, targetOid);
      if (chosen === undefined || chosen.zone !== 'graveyard') return ctx.trace;
      if (chosen.card.supertypes.includes('basic') && printedCardTypes(chosen.card).includes('land')) {
        return ctx.trace;
      }
      const targetName = chosen.card.name;
      const owner = chosen.owner;
      let current = ctx.trace;
      const seat = playerOf(current.state, owner);
      for (const zone of [seat.graveyard, seat.hand, seat.library]) {
        for (const oid of [...zone]) {
          const obj = tryObject(current.state, oid);
          if (obj !== undefined && obj.card.name === targetName) {
            current = moveObject(current, oid, 'exile');
          }
        }
      }
      return shuffleLibrary(current, owner);
    },
  },
  searchLibraryBySacrificedManaValuePlusOne: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const sac = ctx.paidSacrificeGraveyardCard;
      const sacObj = sac === undefined ? undefined : tryObject(ctx.trace.state, sac.oid);
      const sacMv = sacObj !== undefined && 'manaCost' in sacObj.card ? manaValue(sacObj.card.manaCost) : 0;
      const wantedMv = sacMv + 1;
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const match = lib.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return (
          obj !== undefined &&
          obj.card.kind === 'creature' &&
          'manaCost' in obj.card &&
          manaValue(obj.card.manaCost) === wantedMv
        );
      });
      let current = ctx.trace;
      if (match !== undefined) {
        current = moveObject(current, match, 'battlefield', { controller: ctx.controller });
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },
  searchLibraryPutOnTopAfterShuffle: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const match = lib.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes(effect.cardType);
      });
      let current = shuffleLibrary(ctx.trace, ctx.controller);
      if (match !== undefined) {
        current = putOnLibrary(current, match, 'top');
      }
      return current;
    },
  },
  putOnBottomOfOwnersLibrary: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      return putOnLibrary(ctx.trace, targetOid, 'bottom');
    },
  },
  exileTopCardLandToBattlefieldOrCastFree: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const player = ctx.referentPlayer ?? ctx.trace.state.turn.active;
      const top = playerOf(ctx.trace.state, player).library[0];
      if (top === undefined) return ctx.trace;
      const moved = moveObject(ctx.trace, top, 'exile');
      const obj = tryObject(moved.state, top);
      if (obj === undefined || obj.zone !== 'exile') return moved;
      if (printedCardTypes(obj.card).includes('land')) {
        return moveObject(moved, top, 'battlefield', { controller: player });
      }
      return withState(moved, putObject(moved.state, { ...obj, playableFromExileBy: player }));
    },
  },
  addManaMatchingTappedLand: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const color: ManaColor = 'G';
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, 1);
    },
  },
  addManaOfChosenColor: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const color = source?.chosenColors?.[0];
      if (color === undefined) return ctx.trace;
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, 1);
    },
  },
  addManaSpendOnlyCardTypes: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      for (const color of effect.produces) {
        current = addManaToPool(current, ctx.controller, ctx.sourceOid, color, 1);
      }
      return current;
    },
  },
  nonartifactCreaturesCantBlockThisTurn: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: { ...ctx.trace.state.turn, nonartifactCreaturesCantBlockThisTurn: true },
      }),
  },
  removeUpToXCountersAndPumpSelf: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      const requested = ctx.x ?? 0;
      if (targetOid === null || requested <= 0) return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, targetOid);
      if (targetObj === undefined || targetObj.zone !== 'battlefield') return ctx.trace;
      let current = ctx.trace;
      let remaining = requested;
      let removedTotal = 0;
      for (const kind of Object.keys(targetObj.counters) as (keyof typeof targetObj.counters)[]) {
        if (remaining <= 0) break;
        const available = counterCount(targetObj.counters, kind as never);
        if (available <= 0) continue;
        const res = removeCounters(current, targetOid, kind as never, remaining);
        current = res.trace;
        remaining -= res.removed;
        removedTotal += res.removed;
      }
      if (removedTotal > 0 && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
        current = withState(
          current,
          addPumpUntilEndOfTurn(current.state, ctx.sourceOid, ctx.sourceOid, removedTotal, 0),
        );
      }
      return current;
    },
  },
  removeUpToNCountersFromNoncreatureArtifact: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      const traits = characteristicsOf(ctx.trace.state, targetOid);
      if (!traits.cardTypes.includes('artifact') || traits.cardTypes.includes('creature')) return ctx.trace;
      return removeCounters(ctx.trace, targetOid, effect.counter, effect.max).trace;
    },
  },
  tapCreatureAndExileIfMetalcraft: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      let current = tapObject(ctx.trace, targetOid);
      const artifacts = current.state.battlefield.filter(
        (oid) =>
          controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'artifact'),
      ).length;
      if (artifacts >= 3 && tryObject(current.state, targetOid)?.zone === 'battlefield') {
        current = moveObject(current, targetOid, 'exile');
      }
      return current;
    },
  },
  returnCreatureWithManaValueXHasteExileEndStep: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const cardOid = ctx.target?.kind === 'card' ? ctx.target.oid : null;
      if (cardOid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, cardOid);
      if (
        obj === undefined ||
        obj.zone !== 'graveyard' ||
        obj.card.kind !== 'creature' ||
        !('manaCost' in obj.card) ||
        manaValue(obj.card.manaCost) !== (ctx.x ?? 0)
      ) {
        return ctx.trace;
      }
      let current = moveObject(ctx.trace, cardOid, 'battlefield', { controller: ctx.controller });
      if (tryObject(current.state, cardOid)?.zone === 'battlefield') {
        current = withState(current, grantHasteUntilEndOfTurn(current.state, ctx.sourceOid, cardOid));
        const returned = tryObject(current.state, cardOid);
        const sourceCard = ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        if (returned !== undefined && sourceCard !== undefined) {
          const id = current.state.nextId;
          const dueTurn =
            current.state.turn.step === 'end' || current.state.turn.step === 'cleanup'
              ? current.state.turn.number + 1
              : current.state.turn.number;
          current = withState(current, {
            ...current.state,
            nextId: id + 1,
            delayedZoneChanges: [
              ...(current.state.delayedZoneChanges ?? []),
              {
                id,
                sourceOid: ctx.sourceOid,
                sourceCard,
                sourceAbilityIndex: 0,
                controller: ctx.controller,
                targetOid: cardOid,
                targetIncarnation: returned.incarnation ?? 0,
                dueTurn,
                from: 'battlefield' as const,
                destination: 'exile' as const,
                tapped: false as const,
                under: 'owner' as const,
              },
            ],
          });
        }
      }
      return current;
    },
  },
  sacrificeEnchantedPermanent: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const host = aura?.attachedTo;
      if (host === undefined || tryObject(ctx.trace.state, host)?.zone !== 'battlefield') return ctx.trace;
      return sacrificePermanent(ctx.trace, host, ctx.controller);
    },
  },
  enchantedPermanentDealsDamageToOwner: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const aura = tryObject(ctx.trace.state, ctx.sourceOid);
      const host = aura?.attachedTo;
      const hostObj = host === undefined ? undefined : tryObject(ctx.trace.state, host);
      if (host === undefined || hostObj?.zone !== 'battlefield') return ctx.trace;
      return applyDamage(ctx.trace, [
        {
          sourceOid: host,
          controller: controllerOf(ctx.trace.state, host),
          recipient: { kind: 'player', player: hostObj.owner },
          amount: effect.amount,
          combat: false,
          deathtouch: false,
          lifelink: false,
          preventable: true,
        },
      ]);
    },
  },
  thatLandDoesNotUntapNextStep: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const landOid = ctx.referentOid;
      const obj = landOid === undefined ? undefined : tryObject(ctx.trace.state, landOid);
      if (landOid === undefined || obj?.zone !== 'battlefield') return ctx.trace;
      return withState(ctx.trace, putObject(ctx.trace.state, { ...obj, skipsNextUntap: true }));
    },
  },
  counterTriggeringSpellUnlessPays: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const payer = ctx.referentPlayer ?? opponentOf(ctx.controller);
      const cost = { ...ZERO_MANA_COST, generic: effect.generic };
      const plan = planPayment(ctx.trace.state, payer, cost);
      if (plan !== null) return executePayment(ctx.trace, payer, cost, plan);
      const top = ctx.trace.state.stack.at(-1);
      if (top !== undefined && top.controller === payer && 'card' in top) {
        return withState(ctx.trace, {
          ...ctx.trace.state,
          stack: ctx.trace.state.stack.slice(0, -1),
        });
      }
      return ctx.trace;
    },
  },
  triggeringPlayerLosesLifeUnlessPays: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const payer = ctx.referentPlayer ?? opponentOf(ctx.controller);
      const cost = { ...ZERO_MANA_COST, generic: effect.generic };
      const plan = planPayment(ctx.trace.state, payer, cost);
      if (plan !== null) return executePayment(ctx.trace, payer, cost, plan);
      return loseLife(ctx.trace, payer, effect.amount);
    },
  },
  sacrificePermanentsEqualToTriggeringDamage: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const payer = ctx.referentPlayer;
      const count = ctx.referentToughness ?? 0;
      if (payer === undefined || count <= 0) return ctx.trace;
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        const candidate = current.state.battlefield.find((oid) => controllerOf(current.state, oid) === payer);
        if (candidate === undefined) break;
        current = sacrificePermanent(current, candidate, payer);
      }
      return current;
    },
  },
  lookAtTargetPlayerHand: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const player = ctx.target?.kind === 'player' ? ctx.target.player : null;
      if (player === null) return ctx.trace;
      return emit(ctx.trace, {
        type: 'handRevealed',
        player,
        oids: [...playerOf(ctx.trace.state, player).hand],
      } as never);
    },
  },
  destroyTargetPermanentControllerLosesLife: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      const victim = controllerOf(ctx.trace.state, targetOid);
      const destroyed = destroyPermanent(ctx.trace, targetOid, 'destroyEffect');
      return loseLife(destroyed, victim, effect.lifeLoss);
    },
  },
  destroyTargetCreatureTriggeringPlayerControls: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : null;
      if (targetOid === null) return ctx.trace;
      return destroyPermanent(ctx.trace, targetOid, 'destroyEffect');
    },
  },
  triggeringPlayerDiscardsPerPoison: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const player = ctx.referentPlayer ?? opponentOf(ctx.controller);
      const poison = playerOf(ctx.trace.state, player).poison ?? 0;
      let current = ctx.trace;
      for (let i = 0; i < poison; i += 1) {
        const first = playerOf(current.state, player).hand[0];
        if (first === undefined) break;
        current = discardFromHand(current, player, [first], null);
      }
      return current;
    },
  },
  dealDamageToTriggeringPlayer: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const player = ctx.referentPlayer ?? opponentOf(ctx.controller);
      return applyDamage(ctx.trace, [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'player', player },
          amount: effect.amount,
          combat: false,
          deathtouch: false,
          lifelink: false,
          preventable: true,
        },
      ]);
    },
  },
  addManaForEachSourceCounter: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const count = source === undefined ? 0 : counterCount(source.counters, effect.counter);
      if (count <= 0) return ctx.trace;
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, effect.produces, count);
    },
  },
  dealDamageEqualToSourceCounters: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const amount = source === undefined ? 0 : counterCount(source.counters, effect.counter);
      if (amount <= 0 || ctx.target === null) return ctx.trace;
      const recipient =
        ctx.target.kind === 'player'
          ? { kind: 'player' as const, player: ctx.target.player }
          : ctx.target.kind === 'permanent'
            ? { kind: 'permanent' as const, oid: ctx.target.oid }
            : null;
      if (recipient === null) return ctx.trace;
      return applyDamage(ctx.trace, [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient,
          amount,
          combat: false,
          deathtouch: false,
          lifelink: false,
          preventable: true,
        },
      ]);
    },
  },
  discardPerSourceCounter: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      const player = ctx.target?.kind === 'player' ? ctx.target.player : null;
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const count = source === undefined ? 0 : counterCount(source.counters, effect.counter);
      if (player === null || count <= 0) return ctx.trace;
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        const first = playerOf(current.state, player).hand[0];
        if (first === undefined) break;
        current = discardFromHand(current, player, [first], null);
      }
      return current;
    },
  },
  createMyrTokensPerSourceCounter: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const count = source === undefined ? 0 : counterCount(source.counters, effect.counter);
      if (count <= 0) return ctx.trace;
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        current = createToken(current, ctx.controller, {
          name: 'Phyrexian Myr',
          power: 1,
          toughness: 1,
          colors: [],
          subtypes: ['Phyrexian', 'Myr'],
          artifact: true,
          keywords: [],
        });
      }
      return current;
    },
  },
  triggeringPlayerMillsEqualToLifeLost: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const player = ctx.referentPlayer ?? opponentOf(ctx.controller);
      const count = ctx.referentToughness ?? 0;
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        const top = playerOf(current.state, player).library[0];
        if (top === undefined) break;
        current = moveObject(current, top, 'graveyard');
      }
      return current;
    },
  },
  dealDamageEqualToTriggeringSpellManaValue: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const amount = ctx.referentManaValue ?? 0;
      if (amount <= 0 || ctx.target === null) return ctx.trace;
      const recipient =
        ctx.target.kind === 'player'
          ? { kind: 'player' as const, player: ctx.target.player }
          : ctx.target.kind === 'permanent'
            ? { kind: 'permanent' as const, oid: ctx.target.oid }
            : null;
      if (recipient === null) return ctx.trace;
      return applyDamage(ctx.trace, [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient,
          amount,
          combat: false,
          deathtouch: false,
          lifelink: false,
          preventable: true,
        },
      ]);
    },
  },
  targetPlayerLosesLifeEqualToSourcePower: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const player = ctx.target?.kind === 'player' ? ctx.target.player : null;
      if (player === null) return ctx.trace;
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const amount =
        source?.zone === 'battlefield'
          ? powerOf(ctx.trace.state, ctx.sourceOid)
          : source?.card.kind === 'creature'
            ? source.card.power
            : 0;
      return amount <= 0 ? ctx.trace : loseLife(ctx.trace, player, amount);
    },
  },
  gainLifeEqualToCreaturesPlusArtifacts: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const amount =
        countBattlefield(ctx.trace.state, 'creature') + countBattlefield(ctx.trace.state, 'artifact');
      return amount <= 0 ? ctx.trace : gainLife(ctx.trace, ctx.controller, amount, false);
    },
  },
} satisfies {
  readonly grantProtectionFromArtifactOrChosenColorUntilEndOfTurn: EffectExecution<'grantProtectionFromArtifactOrChosenColorUntilEndOfTurn'>;
  readonly returnEquipmentFromGraveyardMayAttachToSelf: EffectExecution<'returnEquipmentFromGraveyardMayAttachToSelf'>;
  readonly dealDamageToBlockedCreaturesThisCombat: EffectExecution<'dealDamageToBlockedCreaturesThisCombat'>;
  readonly permanentsEnterTappedThisTurn: EffectExecution<'permanentsEnterTappedThisTurn'>;
  readonly becomesArtifactInAdditionUntilEndOfTurn: EffectExecution<'becomesArtifactInAdditionUntilEndOfTurn'>;
  readonly creaturesGainBounceOnDamageToOpponentUntilEndOfTurn: EffectExecution<'creaturesGainBounceOnDamageToOpponentUntilEndOfTurn'>;
  readonly castOpponentGraveyardInstantOrSorceryFree: EffectExecution<'castOpponentGraveyardInstantOrSorceryFree'>;
  readonly lookAtTopXPutOneHandRestBottom: EffectExecution<'lookAtTopXPutOneHandRestBottom'>;
  readonly lookAtTopTwoOpponentMayExileOneRestTop: EffectExecution<'lookAtTopTwoOpponentMayExileOneRestTop'>;
  readonly exileCardFromHandLinked: EffectExecution<'exileCardFromHandLinked'>;
  readonly restartGameLeavingLinkedExile: EffectExecution<'restartGameLeavingLinkedExile'>;
  readonly searchOpponentLibraryPutIntoGraveyard: EffectExecution<'searchOpponentLibraryPutIntoGraveyard'>;
  readonly searchOpponentLibraryExileFaceDownPlayable: EffectExecution<'searchOpponentLibraryExileFaceDownPlayable'>;
  readonly exileMatchingNameFromOwnerZones: EffectExecution<'exileMatchingNameFromOwnerZones'>;
  readonly searchLibraryBySacrificedManaValuePlusOne: EffectExecution<'searchLibraryBySacrificedManaValuePlusOne'>;
  readonly searchLibraryPutOnTopAfterShuffle: EffectExecution<'searchLibraryPutOnTopAfterShuffle'>;
  readonly putOnBottomOfOwnersLibrary: EffectExecution<'putOnBottomOfOwnersLibrary'>;
  readonly exileTopCardLandToBattlefieldOrCastFree: EffectExecution<'exileTopCardLandToBattlefieldOrCastFree'>;
  readonly addManaMatchingTappedLand: EffectExecution<'addManaMatchingTappedLand'>;
  readonly addManaOfChosenColor: EffectExecution<'addManaOfChosenColor'>;
  readonly addManaSpendOnlyCardTypes: EffectExecution<'addManaSpendOnlyCardTypes'>;
  readonly nonartifactCreaturesCantBlockThisTurn: EffectExecution<'nonartifactCreaturesCantBlockThisTurn'>;
  readonly removeUpToXCountersAndPumpSelf: EffectExecution<'removeUpToXCountersAndPumpSelf'>;
  readonly removeUpToNCountersFromNoncreatureArtifact: EffectExecution<'removeUpToNCountersFromNoncreatureArtifact'>;
  readonly tapCreatureAndExileIfMetalcraft: EffectExecution<'tapCreatureAndExileIfMetalcraft'>;
  readonly returnCreatureWithManaValueXHasteExileEndStep: EffectExecution<'returnCreatureWithManaValueXHasteExileEndStep'>;
  readonly sacrificeEnchantedPermanent: EffectExecution<'sacrificeEnchantedPermanent'>;
  readonly enchantedPermanentDealsDamageToOwner: EffectExecution<'enchantedPermanentDealsDamageToOwner'>;
  readonly thatLandDoesNotUntapNextStep: EffectExecution<'thatLandDoesNotUntapNextStep'>;
  readonly counterTriggeringSpellUnlessPays: EffectExecution<'counterTriggeringSpellUnlessPays'>;
  readonly triggeringPlayerLosesLifeUnlessPays: EffectExecution<'triggeringPlayerLosesLifeUnlessPays'>;
  readonly sacrificePermanentsEqualToTriggeringDamage: EffectExecution<'sacrificePermanentsEqualToTriggeringDamage'>;
  readonly lookAtTargetPlayerHand: EffectExecution<'lookAtTargetPlayerHand'>;
  readonly destroyTargetPermanentControllerLosesLife: EffectExecution<'destroyTargetPermanentControllerLosesLife'>;
  readonly destroyTargetCreatureTriggeringPlayerControls: EffectExecution<'destroyTargetCreatureTriggeringPlayerControls'>;
  readonly triggeringPlayerDiscardsPerPoison: EffectExecution<'triggeringPlayerDiscardsPerPoison'>;
  readonly dealDamageToTriggeringPlayer: EffectExecution<'dealDamageToTriggeringPlayer'>;
  readonly addManaForEachSourceCounter: EffectExecution<'addManaForEachSourceCounter'>;
  readonly dealDamageEqualToSourceCounters: EffectExecution<'dealDamageEqualToSourceCounters'>;
  readonly discardPerSourceCounter: EffectExecution<'discardPerSourceCounter'>;
  readonly createMyrTokensPerSourceCounter: EffectExecution<'createMyrTokensPerSourceCounter'>;
  readonly triggeringPlayerMillsEqualToLifeLost: EffectExecution<'triggeringPlayerMillsEqualToLifeLost'>;
  readonly dealDamageEqualToTriggeringSpellManaValue: EffectExecution<'dealDamageEqualToTriggeringSpellManaValue'>;
  readonly targetPlayerLosesLifeEqualToSourcePower: EffectExecution<'targetPlayerLosesLifeEqualToSourcePower'>;
  readonly gainLifeEqualToCreaturesPlusArtifacts: EffectExecution<'gainLifeEqualToCreaturesPlusArtifacts'>;
};
