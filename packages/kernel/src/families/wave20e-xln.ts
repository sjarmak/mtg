/**
 * Wave 20E kernel execution for general XLN Limited mechanics.
 */
import {
  cardManaValue,
  printedCardTypes,
  STANDARD_TREASURE_TOKEN,
  type Card,
  type TokenSpec,
} from '@mtg/dsl';
import { counterCount, onlyObject } from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { EffectExecution } from '../effects';
import { canPlayerGainLife } from '../game-rules';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasKeyword,
  isCreatureObject,
  powerOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { lookupObject, withObjects } from '../object-table';
import { nextBelow, shuffle } from '../rng';
import { copiableCardOf, type GameState, type StackEntry } from '../state';
import { emit, withState, type Trace } from '../trace';
import { transformSourceOf } from '../transform';
import {
  battlefieldObjects,
  createCopiedToken,
  createToken,
  creaturesControlledBy,
  drawCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tryObject,
  untapObject,
} from '../zones';

function opponentOf(player: PlayerId): PlayerId {
  return player === 0 ? 1 : 0;
}

function isBasicLandCard(card: Card): boolean {
  return card.kind === 'land' && card.supertypes.includes('basic');
}

function discardOneCard(trace: Trace, player: PlayerId, oid: ObjectId): Trace {
  const moved = moveObject(trace, oid, 'graveyard');
  return emit(moved, { type: 'cardsDiscarded', player, oids: [oid] });
}

function counterStackObject(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const idx = trace.state.stack.findIndex((s) => s.oid === entry.oid);
  if (idx === -1) return trace;
  const nextStack = trace.state.stack.filter((s) => s.oid !== entry.oid);
  let next = withState(trace, { ...trace.state, stack: nextStack });
  if (entry.ability === null && entry.copiedSpell === undefined) {
    next = moveObject(next, entry.oid, 'graveyard');
  }
  return emit(next, {
    type: 'spellCountered',
    oid: entry.oid,
    by: sourceOid,
  });
}

function searchPlayerLibraryForBasicLandsTapped(trace: Trace, player: PlayerId, maxCount: number): Trace {
  if (maxCount <= 0) return trace;
  const basics = trace.state.players[player].library.filter((oid) => {
    const obj = tryObject(trace.state, oid);
    return obj !== undefined && isBasicLandCard(obj.card);
  });
  const chosen = basics.slice(0, maxCount);
  let current = trace;
  for (const oid of chosen) {
    current = moveObject(current, oid, 'battlefield', { controller: player, tapped: true });
  }
  return shuffleLibrary(current, player);
}

function cardSubtypes(card: Card): readonly string[] {
  return card.subtypes;
}

function matchesLookFilter(
  card: Card,
  effect: {
    readonly cardTypes?: readonly string[] | undefined;
    readonly subtypes?: readonly string[] | undefined;
    readonly excludeCardTypes?: readonly string[] | undefined;
  },
): boolean {
  const types = printedCardTypes(card);
  const subs = cardSubtypes(card);
  if (effect.excludeCardTypes !== undefined && effect.excludeCardTypes.length > 0) {
    return !effect.excludeCardTypes.some((t) => types.includes(t as Card['kind']));
  }
  const matchType =
    effect.cardTypes !== undefined && effect.cardTypes.some((t) => types.includes(t as Card['kind']));
  const matchSub = effect.subtypes !== undefined && effect.subtypes.some((s) => subs.includes(s));
  return matchType || matchSub;
}

function cardValueScore(card: Card): number {
  if (card.kind === 'land') return 1;
  return 2 + cardManaValue(card) + (card.kind === 'creature' ? (card.power ?? 0) : 0);
}

function controlsPlaneswalkerWithSubtype(state: GameState, player: PlayerId, subtype: string): boolean {
  return battlefieldObjects(state).some(
    (obj) =>
      controllerOf(state, obj.oid) === player &&
      hasCardType(state, obj.oid, 'planeswalker') &&
      characteristicsOf(state, obj.oid).subtypes.includes(subtype),
  );
}

function addIndefiniteLandAnimation(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  subtype: string,
  basePower: number,
  baseToughness: number,
  keyword?:
    | 'haste'
    | 'flying'
    | 'firstStrike'
    | 'deathtouch'
    | 'lifelink'
    | 'menace'
    | 'reach'
    | 'trample'
    | 'vigilance',
): Trace {
  const baseTs = trace.state.nextId;
  let nextId = baseTs;
  const newEffects = [
    {
      id: continuousEffectId(nextId++),
      sourceOid,
      timestamp: baseTs,
      duration: 'whileSubjectRemains' as const,
      affects: onlyObject(targetOid),
      enabledWhile: null,
      kind: 'typeChange' as const,
      layer: '4' as const,
      addTypes: ['creature' as const],
      removeTypes: [] as const,
      addSubtypes: [subtype],
      removeAllSubtypes: false,
    },
    ...(keyword !== undefined
      ? [
          {
            id: continuousEffectId(nextId++),
            sourceOid,
            timestamp: baseTs,
            duration: 'whileSubjectRemains' as const,
            affects: onlyObject(targetOid),
            enabledWhile: null,
            kind: 'abilityChange' as const,
            layer: '6' as const,
            addKeywords: [keyword],
            removeKeywords: [] as const,
            addKeywordAbilities: [] as const,
            removeKeywordAbilities: [] as const,
            addAbilities: [] as const,
            prohibitActivation: false,
            removeAll: false,
          },
        ]
      : []),
    {
      id: continuousEffectId(nextId++),
      sourceOid,
      timestamp: baseTs,
      duration: 'whileSubjectRemains' as const,
      affects: onlyObject(targetOid),
      enabledWhile: null,
      kind: 'ptSet' as const,
      layer: '7b' as const,
      power: basePower,
      toughness: baseToughness,
    },
  ];
  return withState(trace, {
    ...trace.state,
    nextId,
    continuous: [...trace.state.continuous, ...newEffects],
  });
}

export const wave20eXlnExecution = {
  exchangeLifeTotals: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const players = (ctx.multiTarget ?? [])
        .filter((t): t is { readonly kind: 'player'; readonly player: PlayerId } => t.kind === 'player')
        .map((t) => t.player);
      const p1 = players[0] ?? ctx.controller;
      const p2 = players[1] ?? opponentOf(p1);
      if (p1 === p2) return ctx.trace;
      const life1 = ctx.trace.state.players[p1].life;
      const life2 = ctx.trace.state.players[p2].life;
      if (life1 === life2) return ctx.trace;
      // CR 119.7: if either player can't gain life and their total would increase, the exchange can't happen.
      if (life2 > life1 && !canPlayerGainLife(ctx.trace.state, p1)) return ctx.trace;
      if (life1 > life2 && !canPlayerGainLife(ctx.trace.state, p2)) return ctx.trace;
      let current = ctx.trace;
      if (life2 > life1) current = gainLife(current, p1, life2 - life1, false);
      else current = loseLife(current, p1, life1 - life2);
      if (life1 > life2) current = gainLife(current, p2, life1 - life2, false);
      else current = loseLife(current, p2, life2 - life1);
      return current;
    },
  },

  searchLibrarySameNameToHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      const targetName = ctx.sourceCard?.name ?? (sourceObj ? copiableCardOf(sourceObj).name : undefined);
      if (targetName === undefined) return ctx.trace;
      const matches = ctx.trace.state.players[ctx.controller].library.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && obj.card.name === targetName;
      });
      let current = ctx.trace;
      for (const oid of matches) {
        current = moveObject(current, oid, 'hand', { controller: ctx.controller });
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },

  mayRevealSubtypeFromHandGainLife: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const hand = ctx.trace.state.players[ctx.controller].hand;
      const matching = hand.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && cardSubtypes(obj.card).includes(effect.subtype);
      });
      if (matching === undefined) return ctx.trace;
      const revealed = emit(ctx.trace, {
        type: 'handRevealed',
        player: ctx.controller,
        oids: [matching],
      });
      return gainLife(revealed, ctx.controller, effect.life, false);
    },
  },

  putThisSpellOnBottomOfLibrary: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj === undefined || obj.token) return ctx.trace;
      return putOnLibrary(ctx.trace, ctx.sourceOid, 'bottom');
    },
  },

  exileAttackingCreaturesSearchBasicLands: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const targetPlayer = ctx.target.player;
      const attackers = ctx.trace.state.combat.attacks
        .map((a) => a.oid)
        .filter((oid) => {
          const obj = tryObject(ctx.trace.state, oid);
          return obj?.zone === 'battlefield' && controllerOf(ctx.trace.state, oid) === targetPlayer;
        });
      let current = ctx.trace;
      let exiledCount = 0;
      for (const oid of attackers) {
        const before = tryObject(current.state, oid);
        if (before?.zone !== 'battlefield') continue;
        current = moveObject(current, oid, 'exile');
        exiledCount += 1;
      }
      return searchPlayerLibraryForBasicLandsTapped(current, targetPlayer, exiledCount);
    },
  },

  eachOpponentMaySearchBasicLandTapped: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      return searchPlayerLibraryForBasicLandsTapped(ctx.trace, opp, 1);
    },
  },

  lookTopRevealMatchingToHand: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, effect.count);
      if (top.length === 0) return ctx.trace;
      const candidates = top.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && matchesLookFilter(obj.card, effect);
      });
      const chosen = candidates.sort((a, b) => {
        const ca = tryObject(ctx.trace.state, a)?.card;
        const cb = tryObject(ctx.trace.state, b)?.card;
        return (cb ? cardValueScore(cb) : 0) - (ca ? cardValueScore(ca) : 0);
      })[0];
      let current = ctx.trace;
      if (chosen !== undefined) {
        current = emit(current, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: [chosen],
        });
        current = moveObject(current, chosen, 'hand', { controller: ctx.controller });
      }
      for (const oid of top) {
        if (oid === chosen) continue;
        if (tryObject(current.state, oid)?.zone === 'library') {
          current = putOnLibrary(current, oid, 'bottom');
        }
      }
      return current;
    },
  },

  blinkCreatureDrawIfSubtype: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const hadSubtype = characteristicsOf(ctx.trace.state, obj.oid).subtypes.includes(effect.subtype);
      const owner = obj.owner;
      const isToken = obj.token;
      let current = moveObject(ctx.trace, obj.oid, 'exile');
      if (!isToken && tryObject(current.state, obj.oid)?.zone === 'exile') {
        current = moveObject(current, obj.oid, 'battlefield', { controller: owner });
      }
      if (hadSubtype) {
        current = drawCards(current, ctx.controller, 1);
      }
      return current;
    },
  },

  counterSpellOrAbilityTargetingYouOrControlledCreature: {
    recheck: 'stackObject',
    apply: (_effect, ctx) => {
      const targetOid = ctx.target?.kind === 'spell' ? ctx.target.oid : null;
      const entry =
        targetOid !== null
          ? ctx.trace.state.stack.find((s) => s.oid === targetOid)
          : ctx.trace.state.stack.find(
              (s) =>
                s.oid !== ctx.sourceOid &&
                s.targets.some(
                  (t) =>
                    t !== null &&
                    ((t.kind === 'player' && t.player === ctx.controller) ||
                      (t.kind === 'permanent' &&
                        isCreatureObject(ctx.trace.state, t.oid) &&
                        controllerOf(ctx.trace.state, t.oid) === ctx.controller)),
                ),
            );
      if (entry === undefined) return ctx.trace;
      return counterStackObject(ctx.trace, entry, ctx.sourceOid);
    },
  },

  returnOneOfEachSubtypeFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const returned = new Set<ObjectId>();
      for (const subtype of effect.subtypes) {
        const gy = current.state.players[ctx.controller].graveyard;
        const candidates = gy.filter((oid) => {
          if (returned.has(oid)) return false;
          const obj = tryObject(current.state, oid);
          return obj !== undefined && cardSubtypes(obj.card).includes(subtype);
        });
        const best = candidates.sort((a, b) => {
          const ca = tryObject(current.state, a)?.card;
          const cb = tryObject(current.state, b)?.card;
          return (cb ? cardValueScore(cb) : 0) - (ca ? cardValueScore(ca) : 0);
        })[0];
        if (best !== undefined) {
          returned.add(best);
          current = moveObject(current, best, 'hand', { controller: ctx.controller });
        }
      }
      return current;
    },
  },

  drawDiscardRandomCountersIfSharedType: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = drawCards(ctx.trace, ctx.controller, effect.drawCount);
      const discardedTypes: readonly string[][] = [];
      const discardedTypeLists: (readonly string[])[] = [];
      for (let i = 0; i < effect.discardCount; i += 1) {
        const hand = current.state.players[ctx.controller].hand;
        if (hand.length === 0) break;
        const [pick, nextRng] = nextBelow(current.state.rng, hand.length);
        current = withState(current, { ...current.state, rng: nextRng });
        const oid = hand[pick]!;
        const obj = tryObject(current.state, oid);
        if (obj !== undefined) {
          discardedTypeLists.push(printedCardTypes(obj.card));
        }
        current = discardOneCard(current, ctx.controller, oid);
      }
      void discardedTypes;
      let shared = false;
      for (let i = 0; i < discardedTypeLists.length && !shared; i += 1) {
        for (let j = i + 1; j < discardedTypeLists.length && !shared; j += 1) {
          if (discardedTypeLists[i]!.some((t) => discardedTypeLists[j]!.includes(t))) {
            shared = true;
          }
        }
      }
      if (shared && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
        current = placeCounters(
          current,
          ctx.sourceOid,
          'plusOnePlusOne',
          effect.counterCount,
          ctx.controller,
        );
      }
      return current;
    },
  },

  putXCountersAndAnimateLand: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const x = ctx.x ?? 0;
      let current = ctx.trace;
      if (x > 0) {
        current = placeCounters(current, obj.oid, 'plusOnePlusOne', x, ctx.controller);
      }
      return addIndefiniteLandAnimation(
        current,
        ctx.sourceOid,
        obj.oid,
        effect.subtype,
        effect.basePower,
        effect.baseToughness,
        effect.keyword,
      );
    },
  },

  revealTopByDamagePutSubtypeCreatures: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const count = ctx.referentManaValue ?? ctx.x ?? 0;
      if (count <= 0) return ctx.trace;
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, count);
      if (top.length === 0) return ctx.trace;
      let current = emit(ctx.trace, {
        type: 'libraryTopRevealed',
        player: ctx.controller,
        oids: top,
      });
      const rest: ObjectId[] = [];
      for (const oid of top) {
        const obj = tryObject(current.state, oid);
        if (
          obj !== undefined &&
          printedCardTypes(obj.card).includes('creature') &&
          cardSubtypes(obj.card).includes(effect.subtype)
        ) {
          current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
        } else {
          rest.push(oid);
        }
      }
      const [shuffledRest, nextRng] = shuffle(rest, current.state.rng);
      current = withState(current, { ...current.state, rng: nextRng });
      for (const oid of shuffledRest) {
        if (tryObject(current.state, oid)?.zone === 'library') {
          current = putOnLibrary(current, oid, 'bottom');
        }
      }
      return current;
    },
  },

  exileUntilSourceLeavesMayCastAnyMana: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (
        source?.zone !== 'battlefield' ||
        (ctx.sourceBattlefieldIncarnation !== undefined &&
          (source.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation)
      ) {
        return ctx.trace;
      }
      const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
      if (targetObj?.zone !== 'battlefield' || targetObj.oid === ctx.sourceOid) return ctx.trace;
      let current = moveObject(ctx.trace, targetObj.oid, 'exile');
      const exiled = tryObject(current.state, targetObj.oid);
      const freshSource = tryObject(current.state, ctx.sourceOid);
      if (exiled?.zone !== 'exile' || freshSource?.zone !== 'battlefield') return current;
      const nextExiled = {
        ...exiled,
        exilePlayPermission: {
          player: ctx.controller,
          turn: null,
          castOnly: true as const,
          anyManaType: true as const,
        },
      };
      const nextSource = {
        ...freshSource,
        returnFromExileOnDeparture: [
          ...(freshSource.returnFromExileOnDeparture ?? []),
          { oid: exiled.oid, incarnation: exiled.incarnation ?? 0, destination: 'battlefield' as const },
        ],
      };
      current = withState(current, {
        ...current.state,
        objects: withObjects(current.state.objects, {
          [exiled.oid]: nextExiled,
          [freshSource.oid]: nextSource,
        }),
      });
      return current;
    },
  },

  mayDiscardToUntapSelf: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield' || !source.tapped) return ctx.trace;
      const hand = ctx.trace.state.players[ctx.controller].hand;
      if (hand.length === 0) return ctx.trace;
      const discardOid = [...hand].sort((a, b) => {
        const ca = tryObject(ctx.trace.state, a)?.card;
        const cb = tryObject(ctx.trace.state, b)?.card;
        return (ca ? cardValueScore(ca) : 0) - (cb ? cardValueScore(cb) : 0);
      })[0]!;
      const discarded = discardOneCard(ctx.trace, ctx.controller, discardOid);
      return untapObject(discarded, ctx.sourceOid);
    },
  },

  revealTopBySpellManaValueCastFree: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const count = ctx.referentManaValue ?? ctx.x ?? 0;
      if (count <= 0) return ctx.trace;
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, count);
      if (top.length === 0) return ctx.trace;
      let current = emit(ctx.trace, {
        type: 'libraryTopRevealed',
        player: ctx.controller,
        oids: top,
      });
      // Choose highest-value nonland permanent card with MV <= X (or non-targeted spell) to put into play/cast free
      const eligible = top.filter((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined || obj.card.kind === 'land') return false;
        if (cardManaValue(obj.card) > count) return false;
        // Put permanent spells directly onto stack/battlefield cleanly; avoid spells with mandatory illegal targets
        return (
          obj.card.kind === 'creature' ||
          obj.card.kind === 'artifact' ||
          obj.card.kind === 'enchantment' ||
          obj.card.kind === 'planeswalker'
        );
      });
      const chosen = eligible.sort((a, b) => {
        const ca = tryObject(current.state, a)?.card;
        const cb = tryObject(current.state, b)?.card;
        return (cb ? cardValueScore(cb) : 0) - (ca ? cardValueScore(ca) : 0);
      })[0];
      const rest = top.filter((oid) => oid !== chosen);
      if (chosen !== undefined) {
        const chosenObj = tryObject(current.state, chosen);
        if (
          chosenObj !== undefined &&
          !(chosenObj.card.kind === 'enchantment' && chosenObj.card.aura !== undefined)
        ) {
          current = emit(current, {
            type: 'spellCast',
            player: ctx.controller,
            oid: chosen,
            targets: [],
            chosenX: null,
            fromZone: 'library',
          });
          current = moveObject(current, chosen, 'battlefield', { controller: ctx.controller });
        } else {
          rest.push(chosen);
        }
      }
      const [shuffledRest, nextRng] = shuffle(rest, current.state.rng);
      current = withState(current, { ...current.state, rng: nextRng });
      for (const oid of shuffledRest) {
        if (tryObject(current.state, oid)?.zone === 'library') {
          current = putOnLibrary(current, oid, 'bottom');
        }
      }
      return current;
    },
  },

  revealTopPunisherPayLifeToExile: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, effect.count);
      if (top.length === 0) return ctx.trace;
      let current = emit(ctx.trace, {
        type: 'libraryTopRevealed',
        player: ctx.controller,
        oids: top,
      });
      const opp = opponentOf(ctx.controller);
      for (const oid of top) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        const oppLife = current.state.players[opp].life;
        const shouldPay =
          oppLife > effect.lifePayment + 3 && obj.card.kind !== 'land' && cardValueScore(obj.card) >= 4;
        if (shouldPay) {
          current = loseLife(current, opp, effect.lifePayment);
          current = moveObject(current, oid, 'exile');
        } else {
          current = moveObject(current, oid, 'hand', { controller: ctx.controller });
        }
      }
      return current;
    },
  },

  exileGraveyardCreaturesOpponentPilesReanimate: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOids = (ctx.multiTarget ?? [])
        .filter((t): t is { readonly kind: 'card'; readonly oid: ObjectId } => t.kind === 'card')
        .map((t) => t.oid);
      if (targetOids.length === 0) return ctx.trace;
      let current = ctx.trace;
      const exiled: ObjectId[] = [];
      for (const oid of targetOids) {
        if (tryObject(current.state, oid)?.zone === 'graveyard') {
          current = moveObject(current, oid, 'exile');
          if (tryObject(current.state, oid)?.zone === 'exile') exiled.push(oid);
        }
      }
      if (exiled.length === 0) return current;
      // Opponent partitions into two balanced piles by score; controller takes the higher-score pile.
      const sorted = [...exiled].sort((a, b) => {
        const ca = tryObject(current.state, a)?.card;
        const cb = tryObject(current.state, b)?.card;
        return (cb ? cardValueScore(cb) : 0) - (ca ? cardValueScore(ca) : 0);
      });
      const pileA: ObjectId[] = [];
      const pileB: ObjectId[] = [];
      let scoreA = 0;
      let scoreB = 0;
      for (const oid of sorted) {
        const score = cardValueScore(tryObject(current.state, oid)!.card);
        if (scoreA <= scoreB) {
          pileA.push(oid);
          scoreA += score;
        } else {
          pileB.push(oid);
          scoreB += score;
        }
      }
      const chosenPile = scoreA >= scoreB ? pileA : pileB;
      const otherPile = scoreA >= scoreB ? pileB : pileA;
      for (const oid of chosenPile) {
        current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
      }
      for (const oid of otherPile) {
        current = moveObject(current, oid, 'graveyard');
      }
      return current;
    },
  },

  grantCombatDamageLootUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        delayedCombatDamageLootWatches: [
          ...(ctx.trace.state.delayedCombatDamageLootWatches ?? []),
          { controller: ctx.controller },
        ],
      }),
  },

  createTokenWithSpellTargetSacrifice: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const spec: TokenSpec = {
        name: effect.subtype,
        power: effect.power,
        toughness: effect.toughness,
        colors: [effect.color],
        subtypes: [effect.subtype],
        keywords: [],
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfBecomesTarget',
            effects: [{ kind: 'sacrificeSelf', target: { kind: 'noTarget' } }],
          },
        ],
      };
      return createToken(ctx.trace, ctx.controller, spec);
    },
  },

  createNonlegendaryTokenCopiesOfSelf: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const baseCard = ctx.sourceCard ?? (source ? copiableCardOf(source) : undefined);
      if (baseCard === undefined) return ctx.trace;
      const nonLegendaryCard: Card = {
        ...baseCard,
        supertypes: baseCard.supertypes.filter((s) => s !== 'legendary'),
      };
      let current = ctx.trace;
      for (let i = 0; i < effect.count; i += 1) {
        current = createCopiedToken(current, ctx.controller, nonLegendaryCard);
      }
      return current;
    },
  },

  searchLibraryOrGraveyardNamedCardToHand: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const gyMatch = ctx.trace.state.players[ctx.controller].graveyard.find(
        (oid) => tryObject(ctx.trace.state, oid)?.card.name === effect.cardName,
      );
      if (gyMatch !== undefined) {
        return moveObject(ctx.trace, gyMatch, 'hand', { controller: ctx.controller });
      }
      const libMatch = ctx.trace.state.players[ctx.controller].library.find(
        (oid) => tryObject(ctx.trace.state, oid)?.card.name === effect.cardName,
      );
      let current = ctx.trace;
      if (libMatch !== undefined) {
        current = emit(current, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: [libMatch],
        });
        current = moveObject(current, libMatch, 'hand', { controller: ctx.controller });
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },

  subtypeCreatureBite: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const fighters = creaturesControlledBy(ctx.trace.state, ctx.controller).filter((obj) =>
        characteristicsOf(ctx.trace.state, obj.oid).subtypes.includes(effect.subtype),
      );
      if (fighters.length === 0) return ctx.trace;
      const best = [...fighters].sort(
        (a, b) => powerOf(ctx.trace.state, b.oid) - powerOf(ctx.trace.state, a.oid),
      )[0]!;
      const dmg = powerOf(ctx.trace.state, best.oid);
      if (dmg <= 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        {
          sourceOid: best.oid,
          sourceIncarnation: best.incarnation ?? 0,
          controller: ctx.controller,
          recipient: { kind: 'permanent', oid: ctx.target.oid },
          amount: dmg,
          deathtouch: hasKeyword(ctx.trace.state, best.oid, 'deathtouch'),
          lifelink: hasKeyword(ctx.trace.state, best.oid, 'lifelink'),
          combat: false,
          preventable: true,
        },
      ]);
    },
  },

  pumpWithPlaneswalkerSubtypeBonus: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
      const hasPw = controlsPlaneswalkerWithSubtype(
        ctx.trace.state,
        ctx.controller,
        effect.planeswalkerSubtype,
      );
      const power = hasPw ? effect.bonusPower : effect.power;
      const toughness = hasPw ? effect.bonusToughness : effect.toughness;
      const timestamp = ctx.trace.state.nextId;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: timestamp + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id: continuousEffectId(timestamp),
            sourceOid: ctx.sourceOid,
            timestamp,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.target.oid),
            enabledWhile: null,
            kind: 'ptMod' as const,
            layer: '7c' as const,
            power,
            toughness,
          },
        ],
      });
    },
  },

  surveilThenMayTransformIfGraveyardAtLeast: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const top = current.state.players[ctx.controller].library.slice(0, effect.surveilCount);
      const gyLen = current.state.players[ctx.controller].graveyard.length;
      for (const oid of top) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        // Surveil heuristic: bin lands late or to reach transform threshold.
        if (gyLen < effect.threshold || obj.card.kind === 'land') {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      if (current.state.players[ctx.controller].graveyard.length >= effect.threshold) {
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
      return current;
    },
  },

  putCounterThenTransformIfAtLeast: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.scryCount !== undefined && effect.scryCount > 0) {
        const top = current.state.players[ctx.controller].library.slice(0, effect.scryCount);
        for (const oid of top) {
          const obj = tryObject(current.state, oid);
          if (obj !== undefined && obj.card.kind === 'land' && current.state.turn.number >= 5) {
            current = putOnLibrary(current, oid, 'bottom');
          }
        }
      }
      const source = tryObject(current.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return current;
      current = placeCounters(current, ctx.sourceOid, effect.counter, 1, ctx.controller);
      const afterCounter = tryObject(current.state, ctx.sourceOid);
      const count = afterCounter ? counterCount(afterCounter.counters, effect.counter) : 0;
      if (count >= effect.threshold) {
        current = removeCounters(current, ctx.sourceOid, effect.counter, count).trace;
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
        if (effect.treasureCount !== undefined && effect.treasureCount > 0) {
          for (let i = 0; i < effect.treasureCount; i += 1) {
            current = createToken(current, ctx.controller, STANDARD_TREASURE_TOKEN);
          }
        }
      }
      return current;
    },
  },

  scheduleExileReturnSelfTransformedAtEndOfCombat: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        delayedEndOfCombatSacrifices: [
          ...(ctx.trace.state.delayedEndOfCombatSacrifices ?? []),
          {
            oid: ctx.sourceOid,
            incarnation: source.incarnation ?? 0,
            exileReturnTransformed: true as const,
            controller: ctx.controller,
          },
        ],
      });
    },
  },

  untapAndRemoveFromCombat: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const untapped = untapObject(ctx.trace, targetOid);
      const nextAttacks = untapped.state.combat.attacks.filter((a) => a.oid !== targetOid);
      const nextBlocks = untapped.state.combat.blocks
        .filter((b) => b.attacker !== targetOid)
        .map((b) => ({ ...b, blockers: b.blockers.filter((id) => id !== targetOid) }))
        .filter((b) => b.blockers.length > 0);
      return withState(untapped, {
        ...untapped.state,
        combat: {
          ...untapped.state.combat,
          attacks: nextAttacks,
          blocks: nextBlocks,
        },
      });
    },
  },

  addManaAndCopyNextInstantOrSorcery: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const added = addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, 'U', 1);
      const sourceCard = ctx.sourceCard ?? lookupObject(added.state.objects, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return added;
      const nextId = added.state.nextId;
      return withState(added, {
        ...added.state,
        nextId: nextId + 1,
        delayedSpellCopies: [
          ...(added.state.delayedSpellCopies ?? []),
          {
            id: nextId,
            controller: ctx.controller,
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
          },
        ],
      });
    },
  },
} satisfies {
  readonly exchangeLifeTotals: EffectExecution<'exchangeLifeTotals'>;
  readonly searchLibrarySameNameToHand: EffectExecution<'searchLibrarySameNameToHand'>;
  readonly mayRevealSubtypeFromHandGainLife: EffectExecution<'mayRevealSubtypeFromHandGainLife'>;
  readonly putThisSpellOnBottomOfLibrary: EffectExecution<'putThisSpellOnBottomOfLibrary'>;
  readonly exileAttackingCreaturesSearchBasicLands: EffectExecution<'exileAttackingCreaturesSearchBasicLands'>;
  readonly eachOpponentMaySearchBasicLandTapped: EffectExecution<'eachOpponentMaySearchBasicLandTapped'>;
  readonly lookTopRevealMatchingToHand: EffectExecution<'lookTopRevealMatchingToHand'>;
  readonly blinkCreatureDrawIfSubtype: EffectExecution<'blinkCreatureDrawIfSubtype'>;
  readonly counterSpellOrAbilityTargetingYouOrControlledCreature: EffectExecution<'counterSpellOrAbilityTargetingYouOrControlledCreature'>;
  readonly returnOneOfEachSubtypeFromGraveyard: EffectExecution<'returnOneOfEachSubtypeFromGraveyard'>;
  readonly drawDiscardRandomCountersIfSharedType: EffectExecution<'drawDiscardRandomCountersIfSharedType'>;
  readonly putXCountersAndAnimateLand: EffectExecution<'putXCountersAndAnimateLand'>;
  readonly revealTopByDamagePutSubtypeCreatures: EffectExecution<'revealTopByDamagePutSubtypeCreatures'>;
  readonly exileUntilSourceLeavesMayCastAnyMana: EffectExecution<'exileUntilSourceLeavesMayCastAnyMana'>;
  readonly mayDiscardToUntapSelf: EffectExecution<'mayDiscardToUntapSelf'>;
  readonly revealTopBySpellManaValueCastFree: EffectExecution<'revealTopBySpellManaValueCastFree'>;
  readonly revealTopPunisherPayLifeToExile: EffectExecution<'revealTopPunisherPayLifeToExile'>;
  readonly exileGraveyardCreaturesOpponentPilesReanimate: EffectExecution<'exileGraveyardCreaturesOpponentPilesReanimate'>;
  readonly grantCombatDamageLootUntilEndOfTurn: EffectExecution<'grantCombatDamageLootUntilEndOfTurn'>;
  readonly createTokenWithSpellTargetSacrifice: EffectExecution<'createTokenWithSpellTargetSacrifice'>;
  readonly createNonlegendaryTokenCopiesOfSelf: EffectExecution<'createNonlegendaryTokenCopiesOfSelf'>;
  readonly searchLibraryOrGraveyardNamedCardToHand: EffectExecution<'searchLibraryOrGraveyardNamedCardToHand'>;
  readonly subtypeCreatureBite: EffectExecution<'subtypeCreatureBite'>;
  readonly pumpWithPlaneswalkerSubtypeBonus: EffectExecution<'pumpWithPlaneswalkerSubtypeBonus'>;
  readonly surveilThenMayTransformIfGraveyardAtLeast: EffectExecution<'surveilThenMayTransformIfGraveyardAtLeast'>;
  readonly putCounterThenTransformIfAtLeast: EffectExecution<'putCounterThenTransformIfAtLeast'>;
  readonly scheduleExileReturnSelfTransformedAtEndOfCombat: EffectExecution<'scheduleExileReturnSelfTransformedAtEndOfCombat'>;
  readonly untapAndRemoveFromCombat: EffectExecution<'untapAndRemoveFromCombat'>;
  readonly addManaAndCopyNextInstantOrSorcery: EffectExecution<'addManaAndCopyNextInstantOrSorcery'>;
};
