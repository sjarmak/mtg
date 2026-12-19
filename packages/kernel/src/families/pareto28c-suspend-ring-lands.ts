/**
 * Pareto 28C kernel execution rows and step hooks:
 * - CR 701.52: The Ring tempts you, Ring emblem tiers 1-4, and Ring-bearer payoffs
 * - CR 118.6 / 702.62: Absent mana cost Suspend 0-cost spells & Asmoranomardicadaistinaculdacar
 * - CR 701.55: Discover and high-Pareto utility & tapped lands
 */
import {
  BASIC_LAND_TYPES,
  cardManaValue,
  COLORS,
  isCastable,
  manaSourceColors,
  printedCardTypes,
  STANDARD_TREASURE_TOKEN,
  type Card,
  type Color,
  type CounterKind,
  type ManaColor,
  type TokenSpec,
} from '@mtg/dsl';
import { isLegalAuraHost } from '../attach';
import { onlyObject, type ContinuousEffect } from '../continuous';
import { counterStackEntry } from '../counter';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { loseLife } from '../life';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecutionTable } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from '../layers';
import { addManaToPool } from '../mana';
import { isRingBearer, ringBearerOf, ringTemptsCountOf, temptWithRing } from '../ring';
import { nextUint32 } from '../rng';
import type { GameState, PendingFreeCast } from '../state';
import { emit, playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { withTurn } from '../turn';
import {
  createToken,
  drawCards,
  getObject,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tryObject,
  untapObject,
} from '../zones';
import type { StepEntryHooks } from './step-hooks';

const BASIC_LAND_SET = new Set<string>(BASIC_LAND_TYPES);

function isHistoricCard(card: Card): boolean {
  if (card.supertypes.includes('legendary')) return true;
  if (card.subtypes.includes('Saga')) return true;
  return printedCardTypes(card).includes('artifact');
}

function controlledCreatureCandidates(
  state: GameState,
  player: PlayerId,
): readonly { readonly oid: ObjectId; readonly power: number }[] {
  return state.battlefield
    .filter((oid) => controllerOf(state, oid) === player && isCreatureObject(state, oid))
    .map((oid) => ({ oid, power: powerOf(state, oid) ?? 0 }));
}

export function executeRingTemptsYou(trace: Trace, player: PlayerId, preferredOid?: ObjectId): Trace {
  return temptWithRing(trace, player, controlledCreatureCandidates(trace.state, player), preferredOid);
}

function shuffleArrayWithRng<T>(
  items: readonly T[],
  rng: GameState['rng'],
): { readonly shuffled: T[]; readonly rng: GameState['rng'] } {
  const out = [...items];
  let currentRng = rng;
  for (let i = out.length - 1; i > 0; i -= 1) {
    const [val, nextRng] = nextUint32(currentRng);
    currentRng = nextRng;
    const j = val % (i + 1);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return { shuffled: out, rng: currentRng };
}

function putCardsOnBottomRandom(trace: Trace, oids: readonly ObjectId[]): Trace {
  if (oids.length === 0) return trace;
  const { shuffled, rng } = shuffleArrayWithRng(oids, trace.state.rng);
  let current = withState(trace, { ...trace.state, rng });
  for (const oid of shuffled) {
    current = putOnLibrary(current, oid, 'bottom');
  }
  return current;
}

function addPermanentTypeChange(
  state: GameState,
  sourceOid: ObjectId,
  oid: ObjectId,
  duration: 'permanent' | 'endOfTurn',
  addTypes: readonly Card['kind'][],
  addSubtypes: readonly string[],
): GameState {
  const id = continuousEffectId(state.nextId);
  const effect: ContinuousEffect = {
    id,
    kind: 'typeChange',
    layer: '4',
    duration,
    affects: onlyObject(oid),
    timestamp: state.nextId,
    sourceOid,
    enabledWhile: null,
    addTypes,
    addSubtypes,
    removeTypes: [],
    removeAllSubtypes: false,
  };
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [...state.continuous, effect],
  };
}

function addBasePtAndAbility(
  state: GameState,
  sourceOid: ObjectId,
  oid: ObjectId,
  power: number,
  toughness: number,
  duration: 'permanent' | 'endOfTurn',
  addKeywords: readonly ('haste' | 'vigilance' | 'lifelink')[],
): GameState {
  let next = state;
  const ptEffect: ContinuousEffect = {
    id: continuousEffectId(next.nextId),
    kind: 'ptSet',
    layer: '7b',
    duration,
    affects: onlyObject(oid),
    timestamp: next.nextId,
    sourceOid,
    enabledWhile: null,
    power,
    toughness,
  };
  next = { ...next, nextId: next.nextId + 1, continuous: [...next.continuous, ptEffect] };
  if (addKeywords.length > 0) {
    const kwEffect: ContinuousEffect = {
      id: continuousEffectId(next.nextId),
      kind: 'abilityChange',
      layer: '6',
      duration,
      affects: onlyObject(oid),
      timestamp: next.nextId,
      sourceOid,
      enabledWhile: null,
      addKeywords,
      removeKeywords: [],
      addKeywordAbilities: [],
      removeKeywordAbilities: [],
      addAbilities: [],
      prohibitActivation: false,
      removeAll: false,
    };
    next = { ...next, nextId: next.nextId + 1, continuous: [...next.continuous, kwEffect] };
  }
  return next;
}

/**
 * Step entry hooks for Pareto 28C:
 * - CR 701.52b Tier 3: At end of combat, sacrifice creatures that blocked a Tier 3+ Ring-bearer.
 * - Undiscovered Paradise: At controller's untap step, return marked land to owner's hand.
 */
export const pareto28cSuspendRingLandsStepHooks = {
  untap: [
    (trace: Trace): Trace => {
      const pending = trace.state.returnToHandNextUntap;
      if (pending === undefined || pending.length === 0) return trace;
      const active = trace.state.turn.active;
      const due = pending.filter((entry) => entry.controller === active);
      if (due.length === 0) return trace;
      const remaining = pending.filter((entry) => entry.controller !== active);
      let current = withState(trace, {
        ...trace.state,
        ...(remaining.length > 0 ? { returnToHandNextUntap: remaining } : {}),
      });
      if (remaining.length === 0 && 'returnToHandNextUntap' in current.state) {
        const { returnToHandNextUntap: _cleared, ...rest } = current.state;
        current = withState(current, rest);
      }
      for (const entry of due) {
        const obj = tryObject(current.state, entry.oid);
        if (obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === entry.incarnation) {
          current = moveObject(current, entry.oid, 'hand');
        }
      }
      return current;
    },
  ],
  endCombat: [
    (trace: Trace): Trace => {
      const due = trace.state.ringTier3SacrificeAtEndOfCombat;
      if (due === undefined || due.length === 0) return trace;
      const { ringTier3SacrificeAtEndOfCombat: _cleared, ...rest } = trace.state;
      let current = withState(trace, rest);
      for (const entry of due) {
        const obj = tryObject(current.state, entry.oid);
        if (obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === entry.incarnation) {
          current = sacrificePermanent(current, entry.oid, controllerOf(current.state, entry.oid));
        }
      }
      return current;
    },
  ],
} satisfies StepEntryHooks;

function firstAvailableManaColor(
  state: GameState,
  player: PlayerId,
  allowed: readonly ManaColor[],
): ManaColor {
  if (allowed.length === 1) return allowed[0]!;
  // Prefer commander identity or WUBRG first color deterministically
  const cmdIdentity = state.commander?.cards[player];
  if (cmdIdentity !== undefined) {
    const cmdCard = tryObject(state, cmdIdentity)?.card;
    if (cmdCard !== undefined) {
      for (const c of cmdCard.colors) {
        if (allowed.includes(c)) return c;
      }
    }
  }
  return allowed[0] ?? 'C';
}

export const pareto28cSuspendRingLandsExecution = {
  // === 1. The Ring tempts you (CR 701.52) ===
  ringTemptsYou: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => executeRingTemptsYou(ctx.trace, ctx.controller),
  },

  ringTemptsYouThenEachPlayerMillsRingBearerPower: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = executeRingTemptsYou(ctx.trace, ctx.controller);
      const bearer = ringBearerOf(current.state, ctx.controller);
      const amount = bearer !== null ? Math.max(0, powerOf(current.state, bearer) ?? 0) : 0;
      if (amount > 0) {
        current = millCards(current, ctx.controller, amount);
        current = millCards(current, opponentOf(ctx.controller), amount);
      }
      return current;
    },
  },

  revealLandsPerLegendaryOntoBattlefieldTapped: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const legendaryCount = current.state.battlefield.filter((oid) => {
        if (controllerOf(current.state, oid) !== ctx.controller) return false;
        const chars = characteristicsOf(current.state, oid);
        return (
          chars !== undefined &&
          chars.cardTypes.includes('creature') &&
          chars.supertypes.includes('legendary')
        );
      }).length;
      if (legendaryCount <= 0) return current;
      const lib = [...playerOf(current.state, ctx.controller).library];
      const lands: ObjectId[] = [];
      const rest: ObjectId[] = [];
      for (const oid of lib) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        if (printedCardTypes(obj.card).includes('land')) {
          lands.push(oid);
          if (lands.length >= legendaryCount) break;
        } else {
          rest.push(oid);
        }
      }
      if (lands.length + rest.length > 0) {
        current = emit(current, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: [...lands, ...rest],
        });
      }
      for (const landOid of lands) {
        current = moveObject(current, landOid, 'battlefield', {
          controller: ctx.controller,
          tapped: true,
        });
      }
      current = putCardsOnBottomRandom(current, rest);
      return current;
    },
  },

  opponentRevealsUntilLandOntoYourBattlefieldTapped: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const opp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      let current = ctx.trace;
      const lib = [...playerOf(current.state, opp).library];
      let landOid: ObjectId | undefined;
      const toGraveyard: ObjectId[] = [];
      for (const oid of lib) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        if (printedCardTypes(obj.card).includes('land')) {
          landOid = oid;
          break;
        }
        toGraveyard.push(oid);
      }
      if (landOid !== undefined) {
        current = moveObject(current, landOid, 'battlefield', {
          controller: ctx.controller,
          tapped: true,
        });
      }
      for (const oid of toGraveyard) {
        current = moveObject(current, oid, 'graveyard');
      }
      return current;
    },
  },

  counterSpellAndIfLegendaryRingTemptsYou: {
    recheck: 'spellOnStack' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'spell') return ctx.trace;
      const targetOid = ctx.target.oid;
      const entry = ctx.trace.state.stack.find((e) => e.oid === targetOid);
      if (entry === undefined) return ctx.trace;
      const spellObj = tryObject(ctx.trace.state, entry.oid);
      const isLegendary = spellObj?.card.supertypes.includes('legendary') === true;
      let current = counterStackEntry(ctx.trace, entry.oid, ctx.sourceOid);
      if (isLegendary) {
        current = executeRingTemptsYou(current, ctx.controller);
      }
      return current;
    },
  },

  targetOpponentCreatureDealsPowerDamageToAnother: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const dealer = ctx.target.oid;
      const dealerObj = tryObject(ctx.trace.state, dealer);
      if (dealerObj?.zone !== 'battlefield') return ctx.trace;
      const dealerController = controllerOf(ctx.trace.state, dealer);
      const pwr = powerOf(ctx.trace.state, dealer) ?? 0;
      const other = ctx.trace.state.battlefield.find(
        (oid) =>
          oid !== dealer &&
          controllerOf(ctx.trace.state, oid) === dealerController &&
          isCreatureObject(ctx.trace.state, oid),
      );
      if (other === undefined || pwr <= 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        {
          sourceOid: dealer,
          sourceIncarnation: dealerObj.incarnation ?? 0,
          controller: dealerController,
          recipient: { kind: 'permanent', oid: other },
          amount: pwr,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        },
      ]);
    },
  },

  searchLibraryCardSharingColorWithLegendaryCreature: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const colors = new Set<Color>();
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) !== ctx.controller) continue;
        const chars = characteristicsOf(current.state, oid);
        if (
          chars !== undefined &&
          chars.cardTypes.includes('creature') &&
          chars.supertypes.includes('legendary')
        ) {
          for (const c of chars.colors) colors.add(c);
        }
      }
      if (colors.size > 0) {
        const hit = playerOf(current.state, ctx.controller).library.find((oid) => {
          const obj = tryObject(current.state, oid);
          return obj !== undefined && obj.card.colors.some((c) => colors.has(c));
        });
        if (hit !== undefined) {
          current = emit(current, { type: 'libraryCardsRevealed', player: ctx.controller, oids: [hit] });
          current = moveObject(current, hit, 'hand');
        }
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },

  ifSelfIsRingBearerAndTemptedAtLeastDraw: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      if (
        isRingBearer(ctx.trace.state, ctx.sourceOid) &&
        ringTemptsCountOf(ctx.trace.state, ctx.controller) >= effect.count
      ) {
        return drawCards(ctx.trace, ctx.controller, 1);
      }
      return ctx.trace;
    },
  },

  // === 2. Absent Mana Cost / Suspend 0-cost & Asmoranomardicadaistinaculdacar ===
  eachPlayerDiscardsHandDrawsFixed: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const seats: readonly PlayerId[] = [ctx.controller, opponentOf(ctx.controller)];
      for (const seat of seats) {
        const hand = [...playerOf(current.state, seat).hand];
        for (const oid of hand) {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      for (const seat of seats) {
        current = drawCards(current, seat, effect.count);
      }
      return current;
    },
  },

  livingEndSwapGraveyardAndBattlefieldCreatures: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const seats: readonly PlayerId[] = [ctx.controller, opponentOf(ctx.controller)];
      const exiledBySeat: Record<PlayerId, ObjectId[]> = { 0: [], 1: [] };
      // 1. Each player exiles all creature cards from their graveyard.
      for (const seat of seats) {
        const gyCreatures = playerOf(current.state, seat).graveyard.filter((oid) => {
          const obj = tryObject(current.state, oid);
          return obj !== undefined && printedCardTypes(obj.card).includes('creature');
        });
        for (const oid of gyCreatures) {
          current = moveObject(current, oid, 'exile');
          if (tryObject(current.state, oid)?.zone === 'exile') {
            exiledBySeat[seat].push(oid);
          }
        }
      }
      // 2. Each player sacrifices all creatures they control.
      for (const seat of seats) {
        const bfCreatures = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === seat && isCreatureObject(current.state, oid),
        );
        for (const oid of bfCreatures) {
          current = sacrificePermanent(current, oid, seat);
        }
      }
      // 3. Each player puts all cards they exiled this way onto the battlefield.
      for (const seat of seats) {
        for (const oid of exiledBySeat[seat]) {
          if (tryObject(current.state, oid)?.zone === 'exile') {
            current = moveObject(current, oid, 'battlefield', { controller: seat });
          }
        }
      }
      return current;
    },
  },

  searchOpponentLibraryCreatureOntoYourBattlefield: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      const opp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      let current = ctx.trace;
      const creatures = playerOf(current.state, opp).library.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('creature');
      });
      if (creatures.length > 0) {
        creatures.sort(
          (a, b) =>
            cardManaValue(getObject(current.state, b).card) - cardManaValue(getObject(current.state, a).card),
        );
        current = moveObject(current, creatures[0]!, 'battlefield', { controller: ctx.controller });
      }
      return shuffleLibrary(current, opp);
    },
  },

  restoreBalanceEqualizeResources: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const seats: readonly PlayerId[] = [ctx.controller, opponentOf(ctx.controller)];
      // Lands
      const landsBySeat = seats.map((s) =>
        current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === s && hasCardType(current.state, oid, 'land'),
        ),
      );
      const minLands = Math.min(landsBySeat[0]!.length, landsBySeat[1]!.length);
      for (const [idx, seat] of seats.entries()) {
        const excess = landsBySeat[idx]!.slice(minLands);
        for (const oid of excess) {
          current = sacrificePermanent(current, oid, seat);
        }
      }
      // Creatures
      const creaturesBySeat = seats.map((s) =>
        current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === s && isCreatureObject(current.state, oid),
        ),
      );
      const minCreatures = Math.min(creaturesBySeat[0]!.length, creaturesBySeat[1]!.length);
      for (const [idx, seat] of seats.entries()) {
        const excess = creaturesBySeat[idx]!.slice(minCreatures);
        for (const oid of excess) {
          current = sacrificePermanent(current, oid, seat);
        }
      }
      // Hands
      const handsBySeat = seats.map((s) => [...playerOf(current.state, s).hand]);
      const minHand = Math.min(handsBySeat[0]!.length, handsBySeat[1]!.length);
      for (const [idx] of seats.entries()) {
        const excess = handsBySeat[idx]!.slice(minHand);
        for (const oid of excess) {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      return current;
    },
  },

  playLandsAndCastSpellsFromGraveyardUntilEot: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const curPlay = ctx.trace.state.playLandsAndCastSpellsFromGraveyardThisTurn ?? [];
      const curExile = ctx.trace.state.exileToGraveyardThisTurn ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        playLandsAndCastSpellsFromGraveyardThisTurn: curPlay.includes(ctx.controller)
          ? curPlay
          : [...curPlay, ctx.controller],
        ...(effect.exileToGraveyardThisTurn === true
          ? {
              exileToGraveyardThisTurn: curExile.includes(ctx.controller)
                ? curExile
                : [...curExile, ctx.controller],
            }
          : {}),
      });
    },
  },

  shuffleOwnedPermanentsRevealPutOntoBattlefield: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const owned = current.state.battlefield.filter(
        (oid) => tryObject(current.state, oid)?.owner === ctx.controller,
      );
      const count = owned.length;
      for (const oid of owned) {
        current = putOnLibrary(current, oid, 'top');
      }
      current = shuffleLibrary(current, ctx.controller);
      const top = playerOf(current.state, ctx.controller).library.slice(0, count);
      if (top.length === 0) return current;
      current = emit(current, { type: 'libraryCardsRevealed', player: ctx.controller, oids: top });
      const nonAuraPermanents: ObjectId[] = [];
      const auras: ObjectId[] = [];
      const rest: ObjectId[] = [];
      for (const oid of top) {
        const card = getObject(current.state, oid).card;
        if (card.kind === 'instant' || card.kind === 'sorcery') {
          rest.push(oid);
        } else if (card.kind === 'enchantment' && card.aura !== undefined) {
          auras.push(oid);
        } else {
          nonAuraPermanents.push(oid);
        }
      }
      for (const oid of nonAuraPermanents) {
        current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
      }
      for (const auraOid of auras) {
        const card = getObject(current.state, auraOid).card;
        if (card.kind === 'enchantment' && card.aura !== undefined) {
          const host = current.state.battlefield.find((cand) =>
            isLegalAuraHost(current.state, card, cand, ctx.controller),
          );
          if (host !== undefined) {
            current = moveObject(current, auraOid, 'battlefield', {
              controller: ctx.controller,
              auraHost: host,
            });
          } else {
            rest.push(auraOid);
          }
        }
      }
      return putCardsOnBottomRandom(current, rest);
    },
  },

  repeatEachPlayerMayPutPermanentFromHand: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const seats: readonly PlayerId[] = [ctx.controller, opponentOf(ctx.controller)];
      let progress = true;
      let rounds = 0;
      while (progress && rounds < 20) {
        progress = false;
        rounds += 1;
        for (const seat of seats) {
          const candidate = playerOf(current.state, seat).hand.find((oid) => {
            const card = getObject(current.state, oid).card;
            return (
              card.kind === 'artifact' ||
              card.kind === 'creature' ||
              (card.kind === 'enchantment' && card.aura === undefined) ||
              card.kind === 'land'
            );
          });
          if (candidate !== undefined) {
            current = moveObject(current, candidate, 'battlefield', { controller: seat });
            progress = true;
          }
        }
      }
      return current;
    },
  },

  targetCreatureDealsDamageToItself: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      return applyDamage(ctx.trace, [
        {
          sourceOid: ctx.target.oid,
          sourceIncarnation: targetObj.incarnation ?? 0,
          controller: controllerOf(ctx.trace.state, ctx.target.oid),
          recipient: { kind: 'permanent', oid: ctx.target.oid },
          amount: effect.amount,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        },
      ]);
    },
  },

  // === 3. Discover (CR 701.55) & High-Pareto Land Effects ===
  discover: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const lib = [...playerOf(current.state, ctx.controller).library];
      let hitOid: ObjectId | undefined;
      const missed: ObjectId[] = [];
      for (const oid of lib) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        current = moveObject(current, oid, 'exile');
        const isLand = printedCardTypes(obj.card).includes('land');
        if (!isLand && cardManaValue(obj.card) <= effect.value) {
          hitOid = oid;
          break;
        }
        missed.push(oid);
      }
      current = putCardsOnBottomRandom(current, missed);
      if (hitOid !== undefined) {
        const hitObj = tryObject(current.state, hitOid);
        if (hitObj?.zone === 'exile' && isCastable(hitObj.card)) {
          const pendingFreeCast: PendingFreeCast = {
            player: ctx.controller,
            oid: hitOid,
            from: 'exile',
            optional: true,
            toHandOnDecline: true,
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            remaining: [],
            x: null,
            objectToGraveyard: null,
            tally: { exiled: 0, exiledPermanents: 0, damage: 0, lifeLost: 0 },
            deferredTriggers: [],
          };
          return withState(
            current,
            withTurn(
              { ...current.state, pendingFreeCast },
              { awaiting: 'freeCast', awaitingPlayer: ctx.controller },
            ),
          );
        }
        if (hitObj?.zone === 'exile') {
          current = moveObject(current, hitOid, 'hand');
        }
      }
      return current;
    },
  },

  putSelfFromHandOntoBattlefield: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'hand') return ctx.trace;
      return moveObject(ctx.trace, ctx.sourceOid, 'battlefield', { controller: ctx.controller });
    },
  },

  phaseOutUpToOneTargetCreature: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      // Model phasing out cleanly via exile + delayed return on controller's next untap (phase in).
      const exiled = moveObject(ctx.trace, ctx.target.oid, 'exile');
      const after = tryObject(exiled.state, ctx.target.oid);
      if (after?.zone !== 'exile') return exiled;
      const dueTurn = exiled.state.turn.number + 1;
      const id = exiled.state.nextId;
      const srcCard = ctx.sourceCard ?? getObject(exiled.state, ctx.sourceOid).card;
      return withState(exiled, {
        ...exiled.state,
        nextId: id + 1,
        delayedZoneChanges: [
          ...(exiled.state.delayedZoneChanges ?? []),
          {
            id,
            sourceOid: ctx.sourceOid,
            sourceCard: srcCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
            targetOid: ctx.target.oid,
            targetIncarnation: after.incarnation ?? 0,
            dueTurn,
            from: 'exile',
            destination: 'battlefield',
            tapped: obj.tapped,
            under: 'owner',
          },
        ],
      });
    },
  },

  putCounterOnEachCreatureEnteredThisTurn: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const entered = [
        ...(current.state.turn.creaturesEnteredThisTurnOids?.[0] ?? []),
        ...(current.state.turn.creaturesEnteredThisTurnOids?.[1] ?? []),
      ];
      const uniqueEntered = new Set(entered);
      for (const oid of current.state.battlefield) {
        if (!uniqueEntered.has(oid) || !isCreatureObject(current.state, oid)) continue;
        if (effect.subtypes !== undefined && effect.subtypes.length > 0) {
          if (controllerOf(current.state, oid) !== ctx.controller) continue;
          if (!effect.subtypes.some((sub) => hasSubtype(current.state, oid, sub))) continue;
        }
        current = placeCounters(current, oid, effect.counter, effect.count, ctx.controller);
      }
      return current;
    },
  },

  putCounterOnTargetCreatureEnteredThisTurn: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      if (effect.filter === 'commander') {
        let current = ctx.trace;
        if (isCreatureObject(current.state, ctx.target.oid)) {
          current = placeCounters(current, ctx.target.oid, 'plusOnePlusOne', 1, ctx.controller);
        }
        if (hasCardType(current.state, ctx.target.oid, 'planeswalker')) {
          current = placeCounters(current, ctx.target.oid, 'loyalty', 1, ctx.controller);
        }
        return current;
      }
      return placeCounters(ctx.trace, ctx.target.oid, effect.counter, effect.count, ctx.controller);
    },
  },

  opponentsCreaturesLoseHexproofAndShroudUntilEot: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const existing = ctx.trace.state.suppressOpponentHexproofThisTurn ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        suppressOpponentHexproofThisTurn: [
          ...existing,
          { player: ctx.controller, shroudToo: effect.hexproofOnly !== true },
        ],
      });
    },
  },

  targetLegendaryBecomesGodAndGetsCounter: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
      const current = withState(
        ctx.trace,
        addPermanentTypeChange(ctx.trace.state, ctx.sourceOid, ctx.target.oid, 'permanent', [], ['God']),
      );
      return placeCounters(current, ctx.target.oid, 'plusOnePlusOne', 1, ctx.controller);
    },
  },

  destroyOpponentPermanentMaySearchBasicLand: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const targetController = controllerOf(ctx.trace.state, ctx.target.oid);
      let current = destroyPermanent(ctx.trace, ctx.target.oid, 'destroyEffect');
      const landHit = playerOf(current.state, targetController).library.find((oid) => {
        const cand = tryObject(current.state, oid);
        if (cand === undefined || !printedCardTypes(cand.card).includes('land')) return false;
        if (effect.basicLandType === true) {
          return (
            (cand.card.kind === 'land' && cand.card.basicLandType !== undefined) ||
            cand.card.subtypes.some((s) => BASIC_LAND_SET.has(s))
          );
        }
        return cand.card.supertypes.includes('basic');
      });
      if (landHit !== undefined) {
        current = moveObject(current, landHit, 'battlefield', { controller: targetController });
      }
      current = shuffleLibrary(current, targetController);
      if (effect.createTreasure === true) {
        const setCode = tryObject(current.state, ctx.sourceOid)?.card.set.code;
        current = createToken(current, ctx.controller, STANDARD_TREASURE_TOKEN, setCode);
      }
      return current;
    },
  },

  putCommanderFromCommandZoneIntoHand: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const cmdOid = ctx.trace.state.commander?.cards[ctx.controller];
      if (cmdOid === undefined) return ctx.trace;
      if (tryObject(ctx.trace.state, cmdOid)?.zone !== 'command') return ctx.trace;
      return moveObject(ctx.trace, cmdOid, 'hand');
    },
  },

  mayCastCreatureSpellsWithFlashThisTurn: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const existing = ctx.trace.state.mayCastCreatureSpellsWithFlashThisTurn ?? [];
      if (existing.includes(ctx.controller)) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        mayCastCreatureSpellsWithFlashThisTurn: [...existing, ctx.controller],
      });
    },
  },

  drawCardIfArtifactAndIfEnchantment: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const hasArtifact = current.state.battlefield.some(
        (oid) =>
          controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'artifact'),
      );
      const hasEnchantment = current.state.battlefield.some(
        (oid) =>
          controllerOf(current.state, oid) === ctx.controller &&
          hasCardType(current.state, oid, 'enchantment'),
      );
      if (hasArtifact) current = drawCards(current, ctx.controller, 1);
      if (hasEnchantment) current = drawCards(current, ctx.controller, 1);
      return current;
    },
  },

  becomeCopyOfGraveyardPermanentUntilEot: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const targetOid = ctx.target.oid;
      const template = tryObject(ctx.trace.state, targetOid)?.card;
      const self = tryObject(ctx.trace.state, ctx.sourceOid);
      if (template === undefined || self?.zone !== 'battlefield') return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      const effect: ContinuousEffect = {
        id,
        kind: 'copy',
        layer: '1',
        duration: 'endOfTurn',
        affects: onlyObject(ctx.sourceOid),
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
        copyOf: targetOid,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, effect],
      });
    },
  },

  returnSelfFromGraveyardToBattlefieldTapped: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      return moveObject(ctx.trace, ctx.sourceOid, 'battlefield', {
        controller: ctx.controller,
        tapped: true,
      });
    },
  },

  addManaForEachMonocoloredPermanentColor: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const colors = new Set<Color>();
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) !== ctx.controller) continue;
        const chars = characteristicsOf(current.state, oid);
        if (chars !== undefined && chars.colors.length === 1) {
          colors.add(chars.colors[0]!);
        }
      }
      for (const color of COLORS) {
        if (colors.has(color)) {
          current = addManaToPool(current, ctx.controller, ctx.sourceOid, color, 1);
        }
      }
      return current;
    },
  },

  addManaAnyTypeControlledSubtypeCouldProduce: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const available = new Set<ManaColor>();
      for (const oid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
        if (
          effect.sourceScope === 'gate'
            ? !hasSubtype(ctx.trace.state, oid, 'Gate')
            : !hasCardType(ctx.trace.state, oid, 'land')
        ) {
          continue;
        }
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined) continue;
        for (const c of manaSourceColors(obj.card)) {
          if (effect.anyColorOnly === true && c === 'C') continue;
          available.add(c);
        }
      }
      if (available.size === 0) return ctx.trace;
      const chosen = firstAvailableManaColor(ctx.trace.state, ctx.controller, [...available]);
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, chosen, 1);
    },
  },

  addManaColorOfControlledPermanent: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const available = new Set<Color>();
      for (const oid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
        const chars = characteristicsOf(ctx.trace.state, oid);
        if (chars === undefined) continue;
        if (effect.legendaryOnly === true && !chars.supertypes.includes('legendary')) continue;
        for (const c of chars.colors) available.add(c);
      }
      if (available.size === 0) return ctx.trace;
      const chosen = firstAvailableManaColor(ctx.trace.state, ctx.controller, [...available]);
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, chosen, 1);
    },
  },

  addManaAndGainLifeForX: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const amount = Math.max(0, ctx.x ?? 0);
      if (amount === 0) return ctx.trace;
      const chosen = firstAvailableManaColor(ctx.trace.state, ctx.controller, COLORS);
      const current = addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, chosen, amount);
      return gainLife(current, ctx.controller, amount, false);
    },
  },

  addManaAndReturnSelfNextUntap: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const chosen = firstAvailableManaColor(ctx.trace.state, ctx.controller, COLORS);
      let current = addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, chosen, 1);
      const obj = tryObject(current.state, ctx.sourceOid);
      if (obj?.zone === 'battlefield') {
        const existing = current.state.returnToHandNextUntap ?? [];
        current = withState(current, {
          ...current.state,
          returnToHandNextUntap: [
            ...existing,
            { oid: ctx.sourceOid, incarnation: obj.incarnation ?? 0, controller: ctx.controller },
          ],
        });
      }
      return current;
    },
  },

  addManaAndEachOpponentGainsLife: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const chosen = firstAvailableManaColor(ctx.trace.state, ctx.controller, effect.produces);
      const current = addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, chosen, 1);
      return gainLife(current, opponentOf(ctx.controller), effect.life, false);
    },
  },

  addManaAndPutCounterOnSelf: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const chosen = firstAvailableManaColor(ctx.trace.state, ctx.controller, effect.produces);
      let current = addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, chosen, 1);
      if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, ctx.sourceOid, effect.counter, 1, ctx.controller);
      }
      return current;
    },
  },

  addManaAndGetPoisonCounter: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const chosen = firstAvailableManaColor(ctx.trace.state, ctx.controller, effect.produces);
      const current = addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, chosen, 1);
      return withState(
        current,
        updatePlayer(current.state, ctx.controller, (seat) => ({
          ...seat,
          poison: (seat.poison ?? 0) + 1,
        })),
      );
    },
  },

  addManaCommanderIdentityWithCounterRider: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const chosen = firstAvailableManaColor(ctx.trace.state, ctx.controller, COLORS);
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, chosen, 1);
    },
  },

  addManaPerControlledSubtype: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const count = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasSubtype(ctx.trace.state, oid, effect.subtype) &&
          (effect.landWord !== true || hasCardType(ctx.trace.state, oid, 'land')),
      ).length;
      if (count <= 0) return ctx.trace;
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, effect.produces, count);
    },
  },

  earthbend: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      let current = withState(
        ctx.trace,
        addPermanentTypeChange(ctx.trace.state, ctx.sourceOid, ctx.target.oid, 'permanent', ['creature'], []),
      );
      current = withState(
        current,
        addBasePtAndAbility(current.state, ctx.sourceOid, ctx.target.oid, 0, 0, 'permanent', ['haste']),
      );
      current = placeCounters(current, ctx.target.oid, 'plusOnePlusOne', effect.value, ctx.controller);
      const existing = current.state.earthbendReturnOnLeave ?? [];
      return withState(current, {
        ...current.state,
        earthbendReturnOnLeave: [...existing, { oid: ctx.target.oid, incarnation: obj.incarnation ?? 0 }],
      });
    },
  },

  targetCreatureOwnerShufflesIntoLibrary: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const current = putOnLibrary(ctx.trace, ctx.target.oid, 'top');
      return shuffleLibrary(current, obj.owner);
    },
  },

  moveCounterBetweenTargetPermanents: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const fromOid = ctx.target.oid;
      const fromObj = tryObject(ctx.trace.state, fromOid);
      if (fromObj?.zone !== 'battlefield') return ctx.trace;
      const counterKind = (Object.entries(fromObj.counters) as [CounterKind, number][]).find(
        ([, n]) => n > 0,
      )?.[0];
      if (counterKind === undefined) return ctx.trace;
      const toOid = ctx.trace.state.battlefield.find(
        (oid) => oid !== fromOid && controllerOf(ctx.trace.state, oid) === ctx.controller,
      );
      if (toOid === undefined) return ctx.trace;
      const current = removeCounters(ctx.trace, fromOid, counterKind, 1).trace;
      return placeCounters(current, toOid, counterKind, 1, ctx.controller);
    },
  },

  exileTargetCreatureLinkedToSource: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const before = tryObject(ctx.trace.state, targetOid);
      if (before?.zone !== 'battlefield') return ctx.trace;
      let current = moveObject(ctx.trace, targetOid, 'exile');
      const after = tryObject(current.state, targetOid);
      const source = tryObject(current.state, ctx.sourceOid);
      if (after?.zone !== 'exile' || source === undefined) return current;
      const linkId = current.state.nextLinkedExileId ?? 1;
      const existingLinks = source.linkedExile ?? [];
      current = withState(current, {
        ...putObject(putObject(current.state, { ...after, linkedExileId: linkId }), {
          ...source,
          linkedExile: [...existingLinks, { oid: targetOid, linkId }],
        }),
        nextLinkedExileId: linkId + 1,
      });
      return current;
    },
  },

  returnAllLinkedExiledCreaturesToOwners: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const links = source?.lastKnownLinkedExile ?? source?.linkedExile ?? [];
      let current = ctx.trace;
      for (const link of links) {
        const exiled = tryObject(current.state, link.oid);
        if (exiled?.zone === 'exile' && exiled.linkedExileId === link.linkId) {
          current = moveObject(current, link.oid, 'battlefield', { controller: exiled.owner });
        }
      }
      return current;
    },
  },

  createPilotTokenForRoads: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const setCode = tryObject(ctx.trace.state, ctx.sourceOid)?.card.set.code;
      const pilot: TokenSpec = {
        name: 'Pilot',
        subtypes: ['Pilot'],
        power: 1,
        toughness: 1,
        colors: [],
        keywords: [],
      };
      return createToken(ctx.trace, ctx.controller, pilot, setCode);
    },
  },

  createTwoAttackingWarriorsDelayedSacrificeOnAttackThisTurn: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const existing = ctx.trace.state.dalkovanAttackTriggerThisTurn ?? [];
      if (existing.includes(ctx.controller)) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        dalkovanAttackTriggerThisTurn: [...existing, ctx.controller],
      });
    },
  },

  targetCreatureCantBeBlockedByMostLifePlayerThisTurn: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const opp = opponentOf(ctx.controller);
      const oppLife = playerOf(ctx.trace.state, opp).life;
      const myLife = playerOf(ctx.trace.state, ctx.controller).life;
      const chosenPlayer: PlayerId = oppLife >= myLife ? opp : ctx.controller;
      const existing = ctx.trace.state.cantBeBlockedByPlayerThisTurn ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        cantBeBlockedByPlayerThisTurn: [...existing, { oid: ctx.target.oid, player: chosenPlayer }],
      });
    },
  },

  exileTopMayCastInstantOrSorceryUntilNextTurn: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const top = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (top === undefined) return ctx.trace;
      let current = moveObject(ctx.trace, top, 'exile');
      const obj = tryObject(current.state, top);
      if (obj?.zone !== 'exile') return current;
      if (obj.card.kind === 'instant' || obj.card.kind === 'sorcery') {
        current = withState(
          current,
          putObject(current.state, {
            ...obj,
            exilePlayPermission: {
              player: ctx.controller,
              turn: current.state.turn.number + 2,
              throughTurn: current.state.turn.number + 2,
            },
          }),
        );
      }
      return current;
    },
  },

  targetVehicleBecomesArtifactCreatureUntilEot: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
      return withState(
        ctx.trace,
        addPermanentTypeChange(
          ctx.trace.state,
          ctx.sourceOid,
          ctx.target.oid,
          'endOfTurn',
          ['artifact', 'creature'],
          [],
        ),
      );
    },
  },

  scryOneMayRevealBasicLandOntoBattlefieldTapped: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const top = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (top === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, top);
      if (obj === undefined) return ctx.trace;
      if (printedCardTypes(obj.card).includes('land') && obj.card.supertypes.includes('basic')) {
        const current = emit(ctx.trace, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: [top],
        });
        return moveObject(current, top, 'battlefield', {
          controller: ctx.controller,
          tapped: true,
        });
      }
      return ctx.trace;
    },
  },

  lookTopMayRevealSubtypeToHandOrBottom: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const top = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (top === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, top);
      if (obj === undefined) return ctx.trace;
      if (obj.card.subtypes.includes(effect.subtype)) {
        const current = emit(ctx.trace, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: [top],
        });
        return moveObject(current, top, 'hand');
      }
      return ctx.trace;
    },
  },

  targetCreaturesSharingTypeCantBeBlockedThisTurn: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const first = ctx.target.oid;
      const firstSubtypes = characteristicsOf(ctx.trace.state, first)?.subtypes ?? [];
      const second = ctx.trace.state.battlefield.find(
        (oid) =>
          oid !== first &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          isCreatureObject(ctx.trace.state, oid) &&
          firstSubtypes.some((s) => hasSubtype(ctx.trace.state, oid, s)),
      );
      const affected = second === undefined ? [first] : [first, second];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [
          ...ctx.trace.state.turnCombatRules,
          ...affected.map((oid) => ({
            rule: 'cantBeBlockedThisTurn' as const,
            sourceOid: ctx.sourceOid,
            subject: oid,
          })),
        ],
      });
    },
  },

  untapTargetSubtypeAndIfCreaturePump: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      let current = untapObject(ctx.trace, ctx.target.oid);
      if (isCreatureObject(current.state, ctx.target.oid)) {
        const id = continuousEffectId(current.state.nextId);
        current = withState(current, {
          ...current.state,
          nextId: current.state.nextId + 1,
          continuous: [
            ...current.state.continuous,
            {
              id,
              kind: 'ptMod',
              layer: '7c',
              duration: 'endOfTurn',
              affects: onlyObject(ctx.target.oid),
              timestamp: current.state.nextId,
              sourceOid: ctx.sourceOid,
              enabledWhile: null,
              power: effect.power,
              toughness: effect.toughness,
            },
          ],
        });
      }
      return current;
    },
  },

  putCountersOnUpToTwoTargetsAndGrantKeywords: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      const oids =
        ctx.multiTarget !== undefined && ctx.multiTarget.length > 0
          ? ctx.multiTarget
              .filter(
                (t): t is { readonly kind: 'permanent'; readonly oid: ObjectId } => t.kind === 'permanent',
              )
              .map((t) => t.oid)
          : ctx.target?.kind === 'permanent'
            ? [ctx.target.oid]
            : [];
      let current = ctx.trace;
      for (const oid of oids) {
        if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
        current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctx.controller);
        const id = continuousEffectId(current.state.nextId);
        current = withState(current, {
          ...current.state,
          nextId: current.state.nextId + 1,
          continuous: [
            ...current.state.continuous,
            {
              id,
              kind: 'abilityChange',
              layer: '6',
              duration: 'endOfTurn',
              affects: onlyObject(oid),
              timestamp: current.state.nextId,
              sourceOid: ctx.sourceOid,
              enabledWhile: null,
              addKeywords: [...effect.keywords],
              removeKeywords: [],
              addKeywordAbilities: [],
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: false,
            },
          ],
        });
      }
      return current;
    },
  },

  searchLibraryForAuraAndOrEquipmentToHand: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const lib = playerOf(current.state, ctx.controller).library;
      const aura = lib.find((oid) => tryObject(current.state, oid)?.card.subtypes.includes('Aura'));
      const equip = lib.find(
        (oid) => oid !== aura && tryObject(current.state, oid)?.card.subtypes.includes('Equipment'),
      );
      const hits = [aura, equip].filter((x): x is ObjectId => x !== undefined);
      if (hits.length > 0) {
        current = emit(current, { type: 'libraryCardsRevealed', player: ctx.controller, oids: hits });
        for (const oid of hits) current = moveObject(current, oid, 'hand');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },

  lookTopRevealBasicLandToTopRestBottom: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const top = playerOf(current.state, ctx.controller).library.slice(0, effect.lookCount);
      if (top.length === 0) return current;
      const hit = top.find((oid) => {
        const card = tryObject(current.state, oid)?.card;
        return (
          card !== undefined && printedCardTypes(card).includes('land') && card.supertypes.includes('basic')
        );
      });
      const rest = top.filter((oid) => oid !== hit);
      for (const oid of rest) current = putOnLibrary(current, oid, 'bottom');
      if (hit !== undefined) {
        current = emit(current, { type: 'libraryCardsRevealed', player: ctx.controller, oids: [hit] });
        current = putOnLibrary(current, hit, 'top');
      }
      return current;
    },
  },

  lookTopRevealHistoricToHandRestBottom: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const top = playerOf(current.state, ctx.controller).library.slice(0, effect.lookCount);
      if (top.length === 0) return current;
      const hit = top.find((oid) => {
        const card = tryObject(current.state, oid)?.card;
        return card !== undefined && isHistoricCard(card);
      });
      if (hit !== undefined) {
        current = emit(current, { type: 'libraryCardsRevealed', player: ctx.controller, oids: [hit] });
        current = moveObject(current, hit, 'hand');
      }
      return putCardsOnBottomRandom(
        current,
        top.filter((oid) => oid !== hit),
      );
    },
  },

  millThenReturnCreatureOrPlaneswalkerFromGraveyard: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = millCards(ctx.trace, ctx.controller, effect.millCount);
      const hit = playerOf(current.state, ctx.controller).graveyard.find((oid) => {
        const card = tryObject(current.state, oid)?.card;
        if (card === undefined) return false;
        const types = printedCardTypes(card);
        return types.includes('creature') || types.includes('planeswalker');
      });
      if (hit !== undefined) {
        current = moveObject(current, hit, 'hand');
      }
      return current;
    },
  },

  searchLibraryAnyNumberOfSubtypeOntoBattlefield: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const hits = playerOf(current.state, ctx.controller).library.filter((oid) =>
        tryObject(current.state, oid)?.card.subtypes.includes(effect.subtype),
      );
      for (const oid of hits) {
        current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },

  nextSpellHasImproviseThisTurn: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const existing = ctx.trace.state.nextSpellHasImproviseThisTurn ?? [];
      if (existing.includes(ctx.controller)) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextSpellHasImproviseThisTurn: [...existing, ctx.controller],
      });
    },
  },

  targetCreatureConnivesX: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
      const count =
        effect.countMode === 'one'
          ? 1
          : ctx.trace.state.turn.battlefieldToGraveyardThisTurn.filter((entry) =>
              printedCardTypes(getObject(ctx.trace.state, entry.oid).card).includes('creature'),
            ).length;
      if (count <= 0) return ctx.trace;
      let current = drawCards(ctx.trace, ctx.controller, count);
      let nonlandDiscarded = 0;
      for (let i = 0; i < count; i += 1) {
        const hand = playerOf(current.state, ctx.controller).hand;
        if (hand.length === 0) break;
        const chosen = hand[hand.length - 1]!;
        const card = getObject(current.state, chosen).card;
        if (!printedCardTypes(card).includes('land')) nonlandDiscarded += 1;
        current = moveObject(current, chosen, 'graveyard');
      }
      if (nonlandDiscarded > 0 && tryObject(current.state, ctx.target.oid)?.zone === 'battlefield') {
        current = placeCounters(current, ctx.target.oid, 'plusOnePlusOne', nonlandDiscarded, ctx.controller);
      }
      return current;
    },
  },

  moveCounterFromSelfToTargetCreature: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield' || (src.counters[effect.counter] ?? 0) < 1) return ctx.trace;
      if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
      const current = removeCounters(ctx.trace, ctx.sourceOid, effect.counter, 1).trace;
      return placeCounters(current, ctx.target.oid, effect.counter, 1, ctx.controller);
    },
  },

  returnAdventureCardFromGraveyardToHand: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      return moveObject(ctx.trace, ctx.target.oid, 'hand');
    },
  },

  returnHistoricCardFromGraveyardAndExileAllGraveyards: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      if (ctx.target?.kind === 'card') {
        const obj = tryObject(current.state, ctx.target.oid);
        if (obj?.zone === 'graveyard' && isHistoricCard(obj.card)) {
          current = moveObject(current, ctx.target.oid, 'hand');
        }
      }
      for (const seat of [0, 1] as const) {
        const gy = [...playerOf(current.state, seat).graveyard];
        for (const oid of gy) {
          current = moveObject(current, oid, 'exile');
        }
      }
      return current;
    },
  },

  createTokensWithHasteUntilEot: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const setCode = tryObject(ctx.trace.state, ctx.sourceOid)?.card.set.code;
      const spec: TokenSpec = {
        name: effect.subtypes.join(' '),
        subtypes: [...effect.subtypes],
        power: effect.power,
        toughness: effect.toughness,
        colors: [...effect.colors],
        keywords: [],
      };
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        const beforeCount = current.state.battlefield.length;
        current = createToken(current, ctx.controller, spec, setCode);
        const createdOid = current.state.battlefield[beforeCount];
        if (createdOid !== undefined) {
          const id = continuousEffectId(current.state.nextId);
          current = withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [
              ...current.state.continuous,
              {
                id,
                kind: 'abilityChange',
                layer: '6',
                duration: 'endOfTurn',
                affects: onlyObject(createdOid),
                timestamp: current.state.nextId,
                sourceOid: ctx.sourceOid,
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
          });
        }
      }
      return current;
    },
  },

  returnLandYouControlToHandIfSubtypeSurveil: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const otherSubtypeLand = current.state.battlefield.find(
        (oid) =>
          oid !== ctx.sourceOid &&
          controllerOf(current.state, oid) === ctx.controller &&
          hasCardType(current.state, oid, 'land') &&
          hasSubtype(current.state, oid, effect.subtype),
      );
      const chosen =
        otherSubtypeLand ??
        current.state.battlefield.find(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'land'),
        );
      if (chosen === undefined) return current;
      const wasOtherSubtype = chosen !== ctx.sourceOid && hasSubtype(current.state, chosen, effect.subtype);
      current = moveObject(current, chosen, 'hand');
      if (wasOtherSubtype) {
        // Surveil N (look at top N; keep on top for deterministic default)
        const top = playerOf(current.state, ctx.controller).library.slice(0, effect.surveilCount);
        if (top.length > 0) {
          current = emit(current, {
            type: 'cardsSurveilled',
            player: ctx.controller,
            count: top.length,
            graveyard: 0,
          });
        }
      }
      return current;
    },
  },

  putShadowCounterMakeWraith: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
      let current = placeCounters(ctx.trace, ctx.target.oid, 'shadow', 1, ctx.controller);
      const existing = current.state.shadowCounterWraithOids ?? [];
      if (!existing.includes(ctx.target.oid)) {
        current = withState(current, {
          ...current.state,
          shadowCounterWraithOids: [...existing, ctx.target.oid],
        });
      }
      return current;
    },
  },

  counterTriggeringSpell: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const candidateOid =
        ctx.triggeringCreature ??
        ctx.trace.state.stack.findLast((entry) => 'card' in entry && entry.controller !== ctx.controller)
          ?.oid;
      if (candidateOid === undefined) return ctx.trace;
      const onStack = ctx.trace.state.stack.some((entry) => entry.oid === candidateOid);
      if (!onStack) return ctx.trace;
      return counterStackEntry(ctx.trace, candidateOid, ctx.sourceOid);
    },
  },

  amassChosenX: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const amount = ctx.x ?? 0;
      if (amount <= 0) return ctx.trace;
      let current = ctx.trace;
      let armyOid = current.state.battlefield.find(
        (oid) =>
          controllerOf(current.state, oid) === ctx.controller && hasSubtype(current.state, oid, 'Army'),
      );
      if (armyOid === undefined) {
        const before = new Set(current.state.battlefield);
        const singular = effect.subtype.endsWith('s') ? effect.subtype.slice(0, -1) : effect.subtype;
        current = createToken(current, ctx.controller, {
          name: `${singular} Army`,
          subtypes: [singular, 'Army'],
          power: 0,
          toughness: 0,
          colors: ['B'],
          keywords: [],
        });
        armyOid = current.state.battlefield.find((oid) => !before.has(oid));
      }
      if (armyOid === undefined) return current;
      return placeCounters(current, armyOid, 'plusOnePlusOne', amount, ctx.controller);
    },
  },

  putLandFromHandOntoBattlefieldTappedOptional: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const landOid = playerOf(ctx.trace.state, ctx.controller).hand.find(
        (oid) => tryObject(ctx.trace.state, oid)?.card.kind === 'land',
      );
      if (landOid === undefined) return ctx.trace;
      return moveObject(ctx.trace, landOid, 'battlefield', { tapped: true, controller: ctx.controller });
    },
  },

  optionalPayLifeAndDraw: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const life = playerOf(ctx.trace.state, ctx.controller).life;
      if (life <= effect.life) return ctx.trace;
      const afterLife = loseLife(ctx.trace, ctx.controller, effect.life);
      return drawCards(afterLife, ctx.controller, effect.drawCount);
    },
  },
} satisfies Partial<EffectExecutionTable>;
