/**
 * Kernel execution rows for Pareto 24A general Library Search & Top-of-Library families.
 */
import {
  BASIC_LAND_TYPES,
  manaSourceColors,
  manaValue,
  type BasicLandType,
  type Card,
  type CardKind,
} from '@mtg/dsl';
import { onlyObject } from '../continuous';
import { placeCounters } from '../counters';
import type { EffectExecution } from '../effects';
import { opponentOf, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf, hasCardType } from '../layers';
import { loseLife } from '../life';
import { searchLibraryTopLimit } from '../player-rules';
import { nextBelow } from '../rng';
import { discardFromHand } from '../scry';
import { emit, playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import type { GameState } from '../state';
import { cardMatchesCardFilter } from '../zone-filter';
import { moveObject, putOnLibrary, shuffleLibrary, tryObject } from '../zones';

function searchableLibrary(state: GameState, player: PlayerId): readonly ObjectId[] {
  const lib = playerOf(state, player).library;
  const limit = searchLibraryTopLimit(state, player);
  return limit === null ? [...lib] : lib.slice(0, limit);
}

function cardManaValue(card: Card): number {
  return card.kind === 'land' ? 0 : manaValue(card.manaCost);
}

function cardPrintedTypes(card: Card): readonly CardKind[] {
  if (card.kind === 'land') return card.artifact === true ? ['artifact', 'land'] : ['land'];
  if (card.kind === 'creature') {
    const out: CardKind[] = ['creature'];
    if (card.artifact === true) out.push('artifact');
    if (card.enchantment === true) out.push('enchantment');
    return out;
  }
  if (card.kind === 'enchantment') {
    return card.artifact === true ? ['artifact', 'enchantment'] : ['enchantment'];
  }
  return [card.kind];
}

function cardColors(card: Card): readonly string[] {
  return 'colors' in card ? card.colors : [];
}

function cardSubtypes(card: Card): readonly string[] {
  return 'subtypes' in card && card.subtypes !== undefined ? card.subtypes : [];
}

function cardBasicLandTypes(card: Card): readonly BasicLandType[] {
  const out: BasicLandType[] = [];
  if (card.kind === 'land' && card.basicLandType !== undefined) {
    out.push(card.basicLandType);
  }
  for (const s of cardSubtypes(card)) {
    if ((BASIC_LAND_TYPES as readonly string[]).includes(s) && !out.includes(s as BasicLandType)) {
      out.push(s as BasicLandType);
    }
  }
  return out;
}

function cardScore(card: Card): number {
  if (card.kind === 'land') return 1;
  return 2 + cardManaValue(card);
}

function isPermanentCard(card: Card): boolean {
  return card.kind !== 'instant' && card.kind !== 'sorcery';
}

function cardMatchesKeywordAbilityReq(
  card: Card,
  req: 'defender' | 'flash' | 'flashback' | 'instantOrFlash',
): boolean {
  const abilities =
    'keywordAbilities' in card && card.keywordAbilities !== undefined ? card.keywordAbilities : [];
  if (req === 'instantOrFlash') {
    return card.kind === 'instant' || abilities.some((a) => a.kind === 'flash');
  }
  return abilities.some((a) => a.kind === req);
}

function moveSearchedCard(
  trace: Trace,
  oid: ObjectId,
  destination: 'hand' | 'battlefield' | 'battlefieldTapped' | 'exile',
  controller: PlayerId,
): Trace {
  if (destination === 'hand') return moveObject(trace, oid, 'hand', { controller });
  if (destination === 'exile') return moveObject(trace, oid, 'exile');
  return moveObject(trace, oid, 'battlefield', {
    controller,
    tapped: destination === 'battlefieldTapped',
  });
}

function putCardOnTopAt(trace: Trace, owner: PlayerId, oid: ObjectId, zeroBasedIndex: number): Trace {
  let current = trace;
  const obj = tryObject(current.state, oid);
  if (obj === undefined) return current;
  if (obj.zone !== 'library') {
    current = moveObject(current, oid, 'library');
  }
  const lib = [...playerOf(current.state, owner).library].filter((id) => id !== oid);
  const pos = Math.min(Math.max(0, zeroBasedIndex), lib.length);
  lib.splice(pos, 0, oid);
  return withState(
    current,
    updatePlayer(current.state, owner, (seat) => ({ ...seat, library: lib })),
  );
}

export const pareto24aSearchLookExecution = {
  searchLibraryToGraveyard: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const chosen: ObjectId[] = [];
      const chosenSet = new Set<ObjectId>();
      const library = searchableLibrary(current.state, ctx.controller);

      if (effect.filterQuotas !== undefined) {
        for (const quota of effect.filterQuotas) {
          let foundForQuota = 0;
          for (const oid of library) {
            if (foundForQuota >= quota.count) break;
            if (chosenSet.has(oid)) continue;
            const obj = tryObject(current.state, oid);
            if (obj === undefined) continue;
            if (cardMatchesCardFilter(obj.card, ctx.controller, quota.filter)) {
              chosen.push(oid);
              chosenSet.add(oid);
              foundForQuota += 1;
            }
          }
        }
      } else if (effect.filter !== undefined) {
        const limit = effect.count ?? 1;
        const candidates = library.filter((oid) => {
          const obj = tryObject(current.state, oid);
          if (obj === undefined) return false;
          if (!cardMatchesCardFilter(obj.card, ctx.controller, effect.filter!)) return false;
          if (
            effect.hasKeywordAbility !== undefined &&
            !cardMatchesKeywordAbilityReq(obj.card, effect.hasKeywordAbility)
          ) {
            return false;
          }
          return true;
        });
        candidates.sort((a, b) => {
          const ca = tryObject(current.state, a)?.card;
          const cb = tryObject(current.state, b)?.card;
          return (cb ? cardScore(cb) : 0) - (ca ? cardScore(ca) : 0);
        });
        for (const oid of candidates.slice(0, limit)) {
          chosen.push(oid);
        }
      }

      for (const oid of chosen) {
        current = moveObject(current, oid, 'graveyard');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },

  searchLibraryConstrained: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const library = searchableLibrary(current.state, ctx.controller);
      const chosenX = effect.exactManaValueFromChosenX === true ? ctx.number({ kind: 'chosenX' }) : undefined;

      let limit: number;
      if (effect.anyNumber === true) {
        limit = library.length;
      } else if (effect.countFromPlayersWithMoreLands !== undefined) {
        const threshold = effect.countFromPlayersWithMoreLands;
        const myLands = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'land'),
        ).length;
        const opp = opponentOf(ctx.controller);
        const oppLands = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === opp && hasCardType(current.state, oid, 'land'),
        ).length;
        limit = oppLands >= myLands + threshold ? 1 : 0;
      } else if (effect.count !== undefined) {
        limit = Math.max(0, ctx.number(effect.count));
      } else {
        limit = 1;
      }

      const controlledCreatureNames =
        effect.sameNameAsControlledCreature === true
          ? new Set(
              current.state.battlefield
                .filter(
                  (oid) =>
                    oid !== ctx.sourceOid &&
                    controllerOf(current.state, oid) === ctx.controller &&
                    hasCardType(current.state, oid, 'creature'),
                )
                .map((oid) => characteristicsOf(current.state, oid).name),
            )
          : undefined;

      const maxDevotionMv =
        effect.maxManaValueFromDevotion !== undefined
          ? ctx.number({ kind: 'devotion', color: effect.maxManaValueFromDevotion })
          : undefined;

      const candidates = library.filter((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) return false;
        const card = obj.card;
        if (effect.hasManaAbilityOrBasicLand === true) {
          const isBasicLand = card.kind === 'land' && card.supertypes.includes('basic');
          const isManaArtifact =
            cardPrintedTypes(card).includes('artifact') && manaSourceColors(card).length > 0;
          if (!isBasicLand && !isManaArtifact) return false;
        } else if (!cardMatchesCardFilter(card, ctx.controller, effect.filter)) {
          return false;
        }
        if (chosenX !== undefined && cardManaValue(card) !== chosenX) return false;
        if (maxDevotionMv !== undefined && cardManaValue(card) > maxDevotionMv) return false;
        if (effect.maxToughness !== undefined) {
          if (card.kind !== 'creature' || card.toughness > effect.maxToughness) return false;
        }
        if (effect.minPowerOrToughness !== undefined) {
          if (
            card.kind !== 'creature' ||
            (card.power < effect.minPowerOrToughness && card.toughness < effect.minPowerOrToughness)
          ) {
            return false;
          }
        }
        if (effect.multicolored === true && cardColors(card).length < 2) return false;
        if (effect.allCardTypes !== undefined) {
          const printed = cardPrintedTypes(card);
          if (!effect.allCardTypes.every((t) => printed.includes(t))) return false;
        }
        if (
          effect.hasKeywordAbility !== undefined &&
          !cardMatchesKeywordAbilityReq(card, effect.hasKeywordAbility)
        ) {
          return false;
        }
        if (controlledCreatureNames !== undefined && !controlledCreatureNames.has(card.name)) return false;
        return true;
      });

      candidates.sort((a, b) => {
        const ca = tryObject(current.state, a)?.card;
        const cb = tryObject(current.state, b)?.card;
        return (cb ? cardScore(cb) : 0) - (ca ? cardScore(ca) : 0);
      });

      let chosen: ObjectId[] = [];
      if (effect.filterQuotas !== undefined) {
        const chosenSet = new Set<ObjectId>();
        for (const quota of effect.filterQuotas) {
          let foundForQuota = 0;
          for (const oid of library) {
            if (foundForQuota >= quota.count) break;
            if (chosenSet.has(oid)) continue;
            const obj = tryObject(current.state, oid);
            if (obj !== undefined && cardMatchesCardFilter(obj.card, ctx.controller, quota.filter)) {
              chosen.push(oid);
              chosenSet.add(oid);
              foundForQuota += 1;
            }
          }
        }
      } else if (effect.shareLandType === true) {
        const byType = new Map<BasicLandType, ObjectId[]>();
        for (const oid of candidates) {
          const card = tryObject(current.state, oid)?.card;
          if (card === undefined) continue;
          for (const t of cardBasicLandTypes(card)) {
            const list = byType.get(t) ?? [];
            list.push(oid);
            byType.set(t, list);
          }
        }
        let bestGroup: ObjectId[] = [];
        for (const group of byType.values()) {
          if (group.length > bestGroup.length) bestGroup = group;
        }
        chosen = bestGroup.slice(0, limit);
      } else if (effect.totalManaValueAtMost !== undefined) {
        let budget = effect.totalManaValueAtMost;
        for (const oid of candidates) {
          if (chosen.length >= limit) break;
          const card = tryObject(current.state, oid)?.card;
          if (card === undefined) continue;
          const mv = cardManaValue(card);
          if (mv <= budget) {
            chosen.push(oid);
            budget -= mv;
          }
        }
      } else {
        const seenNames = new Set<string>();
        const seenPowers = new Set<number>();
        for (const oid of candidates) {
          if (chosen.length >= limit) break;
          const card = tryObject(current.state, oid)?.card;
          if (card === undefined) continue;
          if (effect.differentNames === true && seenNames.has(card.name)) continue;
          if (effect.differentPowers === true && card.kind === 'creature' && seenPowers.has(card.power)) {
            continue;
          }
          chosen.push(oid);
          seenNames.add(card.name);
          if (card.kind === 'creature') seenPowers.add(card.power);
        }
      }

      if (effect.reveal === true && chosen.length > 0) {
        current = emit(current, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: chosen,
        });
      }

      if (effect.destination === 'libraryTop') {
        current = shuffleLibrary(current, ctx.controller);
        if (effect.positionFromTop !== undefined && chosen.length === 1) {
          current = putCardOnTopAt(current, ctx.controller, chosen[0]!, effect.positionFromTop - 1);
        } else {
          // Place in order on top of library (first chosen is on top).
          for (let i = chosen.length - 1; i >= 0; i -= 1) {
            current = putCardOnTopAt(current, ctx.controller, chosen[i]!, 0);
          }
        }
        return current;
      }

      for (const oid of chosen) {
        current = moveSearchedCard(current, oid, effect.destination, ctx.controller);
      }

      if (effect.discardAtRandom === true) {
        const hand = [...playerOf(current.state, ctx.controller).hand];
        if (hand.length > 0) {
          const [pickIndex, nextRng] = nextBelow(current.state.rng, hand.length);
          current = withState(current, { ...current.state, rng: nextRng });
          const discarded = hand[pickIndex];
          if (discarded !== undefined) {
            current = discardFromHand(current, ctx.controller, [discarded], {
              sourceOid: ctx.sourceOid,
              controller: ctx.controller,
            });
          }
        }
      }

      return shuffleLibrary(current, ctx.controller);
    },
  },

  searchLibrarySameNameAsTarget: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
      if (targetObj === undefined) return ctx.trace;
      const targetName = characteristicsOf(ctx.trace.state, ctx.target.oid).name;
      const limit = effect.count ?? 1;
      let current = ctx.trace;
      const chosen = searchableLibrary(current.state, ctx.controller)
        .filter((oid) => {
          const obj = tryObject(current.state, oid);
          if (obj === undefined || obj.card.name !== targetName) return false;
          if (effect.permanentOnly === true && !isPermanentCard(obj.card)) return false;
          return true;
        })
        .slice(0, limit);

      if (effect.reveal === true && chosen.length > 0) {
        current = emit(current, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: chosen,
        });
      }
      for (const oid of chosen) {
        current = moveSearchedCard(current, oid, effect.destination, ctx.controller);
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },

  searchLibraryAndGraveyard: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const chosenX =
        effect.maxManaValueFromChosenX === true || effect.finalePumpIfXAtLeastTen === true
          ? ctx.number({ kind: 'chosenX' })
          : undefined;
      const chosen: ObjectId[] = [];
      const chosenSet = new Set<ObjectId>();
      const seat = playerOf(current.state, ctx.controller);
      const pool: readonly ObjectId[] = [
        ...seat.graveyard,
        ...searchableLibrary(current.state, ctx.controller),
      ];

      if (effect.names !== undefined) {
        for (const name of effect.names) {
          const found = pool.find((oid) => {
            if (chosenSet.has(oid)) return false;
            const obj = tryObject(current.state, oid);
            return obj !== undefined && obj.card.name === name;
          });
          if (found !== undefined) {
            chosen.push(found);
            chosenSet.add(found);
          }
        }
      } else {
        const limit = effect.count ?? 1;
        const filter = effect.filter ?? {};
        const candidates = pool.filter((oid) => {
          const obj = tryObject(current.state, oid);
          if (obj === undefined) return false;
          if (!cardMatchesCardFilter(obj.card, ctx.controller, filter)) return false;
          if (
            effect.maxManaValueFromChosenX === true &&
            chosenX !== undefined &&
            cardManaValue(obj.card) > chosenX
          ) {
            return false;
          }
          return true;
        });
        candidates.sort((a, b) => {
          const ca = tryObject(current.state, a)?.card;
          const cb = tryObject(current.state, b)?.card;
          return (cb ? cardScore(cb) : 0) - (ca ? cardScore(ca) : 0);
        });
        for (const oid of candidates.slice(0, limit)) {
          chosen.push(oid);
        }
      }

      if (effect.reveal === true && chosen.length > 0) {
        current = emit(current, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: chosen,
        });
      }
      for (const oid of chosen) {
        current = moveSearchedCard(current, oid, effect.destination, ctx.controller);
      }
      current = shuffleLibrary(current, ctx.controller);

      if (effect.finalePumpIfXAtLeastTen === true && chosenX !== undefined && chosenX >= 10) {
        const creatures = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller &&
            hasCardType(current.state, oid, 'creature'),
        );
        for (const oid of creatures) {
          const idBase = current.state.nextId;
          current = withState(current, {
            ...current.state,
            nextId: idBase + 2,
            continuous: [
              ...current.state.continuous,
              {
                id: `pareto24a:finale-pt:${String(idBase)}`,
                kind: 'ptMod',
                layer: '7c',
                duration: 'endOfTurn',
                affects: onlyObject(oid),
                timestamp: idBase,
                sourceOid: ctx.sourceOid,
                enabledWhile: null,
                power: chosenX,
                toughness: chosenX,
              },
              {
                id: `pareto24a:finale-haste:${String(idBase + 1)}`,
                kind: 'abilityChange',
                layer: '6',
                duration: 'endOfTurn',
                affects: onlyObject(oid),
                timestamp: idBase + 1,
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

  lookTopSelect: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const lookCount = Math.max(0, ctx.number(effect.count));
      const chosenX =
        effect.take === 'chosenX' || effect.maxManaValueFromChosenX === true
          ? ctx.number({ kind: 'chosenX' })
          : undefined;
      const top = [...playerOf(current.state, ctx.controller).library.slice(0, lookCount)];

      if (effect.revealAll === true && top.length > 0) {
        current = emit(current, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: top,
        });
      }

      // Winding Way: choose creature or land based on which matches more in the window.
      let primaryFilter = effect.filter;
      if (effect.chooseCreatureOrLand === true) {
        const creatureCount = top.filter(
          (oid) => tryObject(current.state, oid)?.card.kind === 'creature',
        ).length;
        const landCount = top.filter((oid) => tryObject(current.state, oid)?.card.kind === 'land').length;
        primaryFilter = { cardTypes: [creatureCount >= landCount ? 'creature' : 'land'] };
      }

      const maxTake =
        effect.take === 'any'
          ? top.length
          : effect.take === 'chosenX'
            ? Math.max(0, chosenX ?? 0)
            : effect.take;

      const primaryCandidates = top.filter((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) return false;
        if (!cardMatchesCardFilter(obj.card, ctx.controller, primaryFilter)) return false;
        if (
          effect.maxManaValueFromChosenX === true &&
          chosenX !== undefined &&
          cardManaValue(obj.card) > chosenX
        ) {
          return false;
        }
        return true;
      });
      primaryCandidates.sort((a, b) => {
        const ca = tryObject(current.state, a)?.card;
        const cb = tryObject(current.state, b)?.card;
        return (cb ? cardScore(cb) : 0) - (ca ? cardScore(ca) : 0);
      });

      const primaryChosen = primaryCandidates.slice(0, maxTake);
      const takenSet = new Set<ObjectId>(primaryChosen);

      let secondaryChosen: ObjectId | undefined;
      if (effect.secondFilter !== undefined) {
        const secondaryCandidates = top.filter((oid) => {
          if (takenSet.has(oid)) return false;
          const obj = tryObject(current.state, oid);
          return obj !== undefined && cardMatchesCardFilter(obj.card, ctx.controller, effect.secondFilter!);
        });
        secondaryCandidates.sort((a, b) => {
          const ca = tryObject(current.state, a)?.card;
          const cb = tryObject(current.state, b)?.card;
          return (cb ? cardScore(cb) : 0) - (ca ? cardScore(ca) : 0);
        });
        secondaryChosen = secondaryCandidates[0];
        if (secondaryChosen !== undefined) takenSet.add(secondaryChosen);
      }

      if (effect.revealChosen === true && takenSet.size > 0) {
        current = emit(current, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: [...takenSet],
        });
      }

      for (const oid of primaryChosen) {
        const cardBefore = tryObject(current.state, oid)?.card;
        if (effect.destination === 'top') {
          current = putCardOnTopAt(current, ctx.controller, oid, 0);
        } else {
          current = moveSearchedCard(current, oid, effect.destination, ctx.controller);
          if (
            effect.bonusIfPutMvAtMost !== undefined &&
            cardBefore !== undefined &&
            cardManaValue(cardBefore) <= effect.bonusIfPutMvAtMost.maxMv &&
            tryObject(current.state, oid)?.zone === 'battlefield'
          ) {
            current = placeCounters(
              current,
              oid,
              'plusOnePlusOne',
              effect.bonusIfPutMvAtMost.plusOneCounters,
              ctx.controller,
            );
          }
        }
      }

      if (secondaryChosen !== undefined) {
        const secondDest = effect.secondDestination ?? effect.destination;
        if (secondDest === 'top') {
          current = putCardOnTopAt(current, ctx.controller, secondaryChosen, 0);
        } else {
          current = moveSearchedCard(current, secondaryChosen, secondDest, ctx.controller);
        }
      }

      // Planar Genesis fallback: if no land put onto battlefield, put a card into hand.
      if (takenSet.size === 0 && effect.fallbackPutAnyToHand === true && top.length > 0) {
        const sorted = [...top].sort((a, b) => {
          const ca = tryObject(current.state, a)?.card;
          const cb = tryObject(current.state, b)?.card;
          return (cb ? cardScore(cb) : 0) - (ca ? cardScore(ca) : 0);
        });
        const best = sorted[0];
        if (best !== undefined) {
          takenSet.add(best);
          current = moveObject(current, best, 'hand', { controller: ctx.controller });
        }
      }

      // Rosecot Knight fallback: if none taken, put a +1/+1 counter on source creature.
      if (takenSet.size === 0 && effect.fallbackCounterOnSelf === true) {
        if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
          current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller);
        }
      }

      const restOids = top.filter((oid) => !takenSet.has(oid));
      if (effect.rest === 'shuffle') {
        current = shuffleLibrary(current, ctx.controller);
      } else if (effect.rest === 'graveyard') {
        for (const oid of restOids) {
          if (tryObject(current.state, oid)?.zone === 'library') {
            current = moveObject(current, oid, 'graveyard');
          }
        }
      } else if (effect.rest === 'hand') {
        for (const oid of restOids) {
          if (tryObject(current.state, oid)?.zone === 'library') {
            current = moveObject(current, oid, 'hand', { controller: ctx.controller });
          }
        }
      } else if (effect.rest === 'bottom' || effect.rest === 'randomBottom') {
        for (const oid of restOids) {
          if (tryObject(current.state, oid)?.zone === 'library') {
            current = putOnLibrary(current, oid, 'bottom');
          }
        }
      }
      // effect.rest === 'top' leaves remaining cards on top of library.

      if (
        effect.winIfCountAtLeastLibrary === true &&
        lookCount >= playerOf(current.state, ctx.controller).library.length
      ) {
        current = withState(current, {
          ...current.state,
          result: {
            winner: ctx.controller,
            loser: opponentOf(ctx.controller),
            reason: 'spellOrAbility',
            endedOnTurn: current.state.turn.number,
          },
        });
      }

      return current;
    },
  },

  lookTopSplitZones: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const top = [...playerOf(current.state, ctx.controller).library.slice(0, effect.count)];
      if (top.length === 0) return current;

      if (effect.mode === 'moonlightBargain') {
        for (const oid of top) {
          const life = playerOf(current.state, ctx.controller).life;
          const card = tryObject(current.state, oid)?.card;
          if (card !== undefined && life > 4 && cardScore(card) >= 2) {
            current = loseLife(current, ctx.controller, 2);
            current = moveObject(current, oid, 'hand', { controller: ctx.controller });
          } else {
            current = moveObject(current, oid, 'graveyard');
          }
        }
        return current;
      }

      const sorted = [...top].sort((a, b) => {
        const ca = tryObject(current.state, a)?.card;
        const cb = tryObject(current.state, b)?.card;
        return (cb ? cardScore(cb) : 0) - (ca ? cardScore(ca) : 0);
      });

      if (effect.mode === 'oneTopRestGraveyard') {
        const keep = sorted[0];
        for (const oid of top) {
          if (oid !== keep && tryObject(current.state, oid)?.zone === 'library') {
            current = moveObject(current, oid, 'graveyard');
          }
        }
        return current;
      }

      const toHand = sorted[0];
      const second = sorted[1];
      const third = sorted[2];
      if (toHand !== undefined) {
        current = moveObject(current, toHand, 'hand', { controller: ctx.controller });
      }
      if (effect.mode === 'expressiveIteration') {
        if (second !== undefined) {
          current = moveObject(current, second, 'exile');
          const exiledObj = tryObject(current.state, second);
          if (exiledObj?.zone === 'exile') {
            current = withState(
              current,
              putObject(current.state, {
                ...exiledObj,
                exilePlayPermission: {
                  player: ctx.controller,
                  turn: current.state.turn.number,
                },
              }),
            );
            const existing = current.state.exilePlayableUntilEndOfTurn ?? [];
            current = withState(current, {
              ...current.state,
              exilePlayableUntilEndOfTurn: [...existing, { oid: second, controller: ctx.controller }],
            });
          }
        }
        if (third !== undefined && tryObject(current.state, third)?.zone === 'library') {
          current = putOnLibrary(current, third, 'bottom');
        }
      } else {
        // handGraveyardBottom (Moment of Truth)
        if (second !== undefined && tryObject(current.state, second)?.zone === 'library') {
          current = moveObject(current, second, 'graveyard');
        }
        if (third !== undefined && tryObject(current.state, third)?.zone === 'library') {
          current = putOnLibrary(current, third, 'bottom');
        }
      }
      return current;
    },
  },

  lookTargetPlayerTopLibrary: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const targetPlayer = ctx.target.player;
      let current = ctx.trace;
      const count = Math.max(0, ctx.number(effect.count));
      const top = [...playerOf(current.state, targetPlayer).library.slice(0, count)];
      if (top.length === 0) return current;

      const isOpponent = targetPlayer !== ctx.controller;
      switch (effect.action) {
        case 'mayGraveyard': {
          const oid = top[0]!;
          const card = tryObject(current.state, oid)?.card;
          if (card !== undefined && isOpponent && cardScore(card) >= 2) {
            current = moveObject(current, oid, 'graveyard');
          }
          return current;
        }
        case 'mayBottom': {
          const oid = top[0]!;
          const card = tryObject(current.state, oid)?.card;
          if (card !== undefined && isOpponent && cardScore(card) >= 2) {
            current = putOnLibrary(current, oid, 'bottom');
          }
          return current;
        }
        case 'oneGraveyardRestTop': {
          const sorted = [...top].sort((a, b) => {
            const ca = tryObject(current.state, a)?.card;
            const cb = tryObject(current.state, b)?.card;
            return (cb ? cardScore(cb) : 0) - (ca ? cardScore(ca) : 0);
          });
          const toMill = isOpponent ? sorted[0] : sorted[sorted.length - 1];
          if (toMill !== undefined) {
            current = moveObject(current, toMill, 'graveyard');
          }
          return current;
        }
        case 'exileAnyRestTop': {
          if (isOpponent) {
            for (const oid of top) {
              const card = tryObject(current.state, oid)?.card;
              if (card !== undefined && cardScore(card) >= 2) {
                current = moveObject(current, oid, 'exile');
              }
            }
          }
          return current;
        }
        case 'exileOneRestTop': {
          const sorted = [...top].sort((a, b) => {
            const ca = tryObject(current.state, a)?.card;
            const cb = tryObject(current.state, b)?.card;
            return (cb ? cardScore(cb) : 0) - (ca ? cardScore(ca) : 0);
          });
          const toExile = isOpponent ? sorted[0] : sorted[sorted.length - 1];
          if (toExile !== undefined) {
            current = moveObject(current, toExile, 'exile');
          }
          return current;
        }
        case 'reorderMayShuffle':
        case 'mayShuffle': {
          const topCard = tryObject(current.state, top[0]!)?.card;
          if (topCard !== undefined && isOpponent && cardScore(topCard) >= 3) {
            current = shuffleLibrary(current, targetPlayer);
          }
          return current;
        }
        case 'bottomAnyRestTop': {
          if (isOpponent) {
            for (const oid of top) {
              const card = tryObject(current.state, oid)?.card;
              if (card !== undefined && cardScore(card) >= 2) {
                current = putOnLibrary(current, oid, 'bottom');
              }
            }
          }
          return current;
        }
      }
    },
  },

  lookTopOneBranch: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const top = playerOf(current.state, ctx.controller).library[0];
      if (top === undefined) return current;
      const obj = tryObject(current.state, top);
      if (obj === undefined) return current;
      if (cardMatchesCardFilter(obj.card, ctx.controller, effect.filter)) {
        if (effect.revealOnMatch === true) {
          current = emit(current, {
            type: 'libraryCardsRevealed',
            player: ctx.controller,
            oids: [top],
          });
        }
        return moveSearchedCard(current, top, effect.matchDestination, ctx.controller);
      }
      if (effect.elseDestination === 'bottom') {
        return putOnLibrary(current, top, 'bottom');
      }
      if (effect.elseDestination === 'graveyard') {
        return moveObject(current, top, 'graveyard');
      }
      if (effect.elseDestination === 'hand') {
        return moveObject(current, top, 'hand', { controller: ctx.controller });
      }
      return current;
    },
  },
} satisfies {
  readonly searchLibraryToGraveyard: EffectExecution<'searchLibraryToGraveyard'>;
  readonly searchLibraryConstrained: EffectExecution<'searchLibraryConstrained'>;
  readonly searchLibrarySameNameAsTarget: EffectExecution<'searchLibrarySameNameAsTarget'>;
  readonly searchLibraryAndGraveyard: EffectExecution<'searchLibraryAndGraveyard'>;
  readonly lookTopSelect: EffectExecution<'lookTopSelect'>;
  readonly lookTopSplitZones: EffectExecution<'lookTopSplitZones'>;
  readonly lookTargetPlayerTopLibrary: EffectExecution<'lookTargetPlayerTopLibrary'>;
  readonly lookTopOneBranch: EffectExecution<'lookTopOneBranch'>;
};
