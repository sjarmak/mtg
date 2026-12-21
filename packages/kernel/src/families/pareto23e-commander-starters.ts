/**
 * Kernel execution rows for Pareto 23E:
 * - Generalized `Choose a creature type.` spell/ability templates
 * - Generalized modal / command / confluence / Victimize / Amass templates
 * - Starter Commander Decks (`scd`) & `commander-precons` reusable templates
 */
import {
  cardManaValue,
  COLORS,
  isAuraCard,
  isGrantableKeywordAbilityKind,
  isPermanentCard,
  type GrantableKeyword,
} from '@mtg/dsl';
import { attachAuraTo, isLegalAuraEntryHost } from '../attach';
import { objectFilter, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { discardFromHand } from '../scry';
import type { GameState } from '../state';
import { emit, playerOf, putObject, withState } from '../trace';
import {
  createCopiedToken,
  createToken,
  creaturesControlledBy,
  creaturesOnBattlefield,
  drawCards,
  exileGraveyard,
  getObject,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';
import { pausePutHandCardOntoBattlefield, uninterruptibleResolutionError } from './interactive-choice-pauses';
import type { ResolutionPause } from './pause';

const CREATURE_TYPE_FALLBACK = 'Zombie';

function mkDmg(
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

function permanentCreatureSubtypes(state: GameState, oid: ObjectId): readonly string[] {
  const ch = characteristicsOf(state, oid);
  return ch.subtypes;
}

function chooseBestCreatureTypeForController(
  state: GameState,
  controller: PlayerId,
  mode:
    | 'controlledPermanents'
    | 'controlledCreatures'
    | 'opponentCreatures'
    | 'graveyardCreatures'
    | 'opponentHandAndBoard',
  targetPlayer?: PlayerId,
): string {
  const counts = new Map<string, number>();
  const bump = (subtype: string, weight = 1) => {
    counts.set(subtype, (counts.get(subtype) ?? 0) + weight);
  };
  if (mode === 'graveyardCreatures') {
    for (const oid of playerOf(state, controller).graveyard) {
      const card = getObject(state, oid).card;
      if (card.kind === 'creature') {
        for (const sub of card.subtypes) bump(sub, 1);
      }
    }
  } else if (mode === 'opponentHandAndBoard') {
    const victim = targetPlayer ?? opponentOf(controller);
    for (const oid of playerOf(state, victim).hand) {
      const card = getObject(state, oid).card;
      if (card.kind === 'creature') {
        for (const sub of card.subtypes) bump(sub, 1);
      }
    }
    for (const obj of creaturesControlledBy(state, victim)) {
      for (const sub of permanentCreatureSubtypes(state, obj.oid)) bump(sub, 2);
    }
  } else if (mode === 'opponentCreatures') {
    const opp = opponentOf(controller);
    for (const obj of creaturesControlledBy(state, opp)) {
      for (const sub of permanentCreatureSubtypes(state, obj.oid)) bump(sub, 1);
    }
    for (const obj of creaturesControlledBy(state, controller)) {
      for (const sub of permanentCreatureSubtypes(state, obj.oid)) bump(sub, -1);
    }
  } else {
    const seat = targetPlayer ?? controller;
    for (const oid of state.battlefield) {
      if (controllerOf(state, oid) !== seat) continue;
      if (mode === 'controlledCreatures' && !isCreatureObject(state, oid)) continue;
      for (const sub of permanentCreatureSubtypes(state, oid)) bump(sub, 1);
    }
  }
  let best = CREATURE_TYPE_FALLBACK;
  let bestScore = -Infinity;
  for (const [sub, score] of counts.entries()) {
    if (score > bestScore || (score === bestScore && sub < best)) {
      best = sub;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : CREATURE_TYPE_FALLBACK;
}

function addPtModToGroup(
  state: GameState,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
): GameState {
  if (oids.length === 0) return state;
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [
      ...state.continuous,
      {
        id: `pareto23e:pt:${sourceOid}:${String(state.nextId)}`,
        kind: 'ptMod',
        layer: '7c',
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [...oids] }),
        timestamp: state.nextId,
        sourceOid,
        enabledWhile: null,
        power,
        toughness,
      },
    ],
  };
}

function addGrantKeywordToGroup(
  state: GameState,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keyword: GrantableKeyword,
): GameState {
  if (oids.length === 0) return state;
  const isAbility = isGrantableKeywordAbilityKind(keyword);
  const effect: ContinuousEffect = {
    id: `pareto23e:kw:${sourceOid}:${String(state.nextId)}`,
    kind: 'abilityChange',
    layer: '6',
    duration: 'endOfTurn',
    affects: objectFilter({ oids: [...oids] }),
    timestamp: state.nextId,
    sourceOid,
    enabledWhile: null,
    addKeywords: isAbility ? [] : [keyword],
    removeKeywords: [],
    addKeywordAbilities: isAbility ? [{ kind: keyword }] : [],
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
  };
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [...state.continuous, effect],
  };
}

function addControlEffect(
  state: GameState,
  sourceOid: ObjectId,
  oid: ObjectId,
  newController: PlayerId,
): GameState {
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [
      ...state.continuous,
      {
        id: `pareto23e:ctrl:${sourceOid}:${String(state.nextId)}`,
        kind: 'control',
        layer: '2',
        duration: 'permanent',
        affects: onlyObject(oid),
        timestamp: state.nextId,
        sourceOid,
        enabledWhile: null,
        controller: newController,
      },
    ],
  };
}

function lowestPowerCreatures(state: GameState, player: PlayerId, count: number): readonly ObjectId[] {
  return creaturesControlledBy(state, player)
    .map((obj) => ({ oid: obj.oid, p: powerOf(state, obj.oid), mv: cardManaValue(obj.card) }))
    .sort((a, b) => a.p - b.p || a.mv - b.mv || a.oid.localeCompare(b.oid))
    .slice(0, count)
    .map((entry) => entry.oid);
}

export const pareto23eCommanderStartersExecution = {
  chooseCreatureTypeBoardEffect: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const { controller, sourceOid } = ctx;
      let current = ctx.trace;
      switch (effect.action) {
        case 'drawPerControlledPermanent':
        case 'drawPerControlledCreature': {
          const creaturesOnly = effect.action === 'drawPerControlledCreature';
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            creaturesOnly ? 'controlledCreatures' : 'controlledPermanents',
          );
          const count = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === controller &&
              (!creaturesOnly || isCreatureObject(current.state, oid)) &&
              hasSubtype(current.state, oid, chosen),
          ).length;
          return count > 0 ? drawCards(current, controller, count) : current;
        }
        case 'gainLifePerControlledPermanent': {
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            'controlledPermanents',
          );
          const count = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === controller && hasSubtype(current.state, oid, chosen),
          ).length;
          const total = count * (effect.lifePer ?? 2);
          return total > 0 ? gainLife(current, controller, total, false) : current;
        }
        case 'destroyNonMatchingCreatures': {
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            'controlledCreatures',
          );
          const doomed = creaturesOnBattlefield(current.state)
            .filter((obj) => !hasSubtype(current.state, obj.oid, chosen))
            .map((obj) => ({ oid: obj.oid, reason: 'destroyEffect' as const }));
          return doomed.length > 0 ? destroyPermanents(current, doomed) : current;
        }
        case 'returnNonMatchingCreaturesToHand': {
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            'controlledCreatures',
          );
          const targets = creaturesOnBattlefield(current.state)
            .filter((obj) => !hasSubtype(current.state, obj.oid, chosen))
            .map((obj) => obj.oid);
          for (const oid of targets) {
            if (tryObject(current.state, oid)?.zone === 'battlefield') {
              current = moveObject(current, oid, 'hand');
            }
          }
          return current;
        }
        case 'pumpNonMatchingCreatures': {
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            'controlledCreatures',
          );
          const targets = creaturesOnBattlefield(current.state)
            .filter((obj) => !hasSubtype(current.state, obj.oid, chosen))
            .map((obj) => obj.oid);
          return withState(
            current,
            addPtModToGroup(current.state, sourceOid, targets, effect.power ?? -3, effect.toughness ?? -3),
          );
        }
        case 'pumpMatchingCreatures': {
          const negative = (effect.power ?? 0) < 0 || (effect.toughness ?? 0) < 0;
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            negative && effect.affected !== 'you' ? 'opponentCreatures' : 'controlledCreatures',
          );
          const targets = creaturesOnBattlefield(current.state)
            .filter(
              (obj) =>
                (effect.affected !== 'you' || controllerOf(current.state, obj.oid) === controller) &&
                hasSubtype(current.state, obj.oid, chosen),
            )
            .map((obj) => obj.oid);
          let nextState = addPtModToGroup(
            current.state,
            sourceOid,
            targets,
            effect.power ?? 1,
            effect.toughness ?? 0,
          );
          if (effect.keyword !== undefined) {
            nextState = addGrantKeywordToGroup(nextState, sourceOid, targets, effect.keyword);
          }
          return withState(current, nextState);
        }
        case 'returnAllMatchingFromGraveyard': {
          const chosen = chooseBestCreatureTypeForController(current.state, controller, 'graveyardCreatures');
          const matching = playerOf(current.state, controller).graveyard.filter((oid) => {
            const card = getObject(current.state, oid).card;
            return card.kind === 'creature' && card.subtypes.includes(chosen);
          });
          for (const oid of matching) {
            if (tryObject(current.state, oid)?.zone === 'graveyard') {
              current = moveObject(current, oid, 'battlefield', { controller });
            }
          }
          return current;
        }
        case 'gainControlIfMost': {
          const opp = opponentOf(controller);
          const candidates = new Set<string>();
          for (const obj of creaturesOnBattlefield(current.state)) {
            for (const sub of permanentCreatureSubtypes(current.state, obj.oid)) candidates.add(sub);
          }
          let chosen = CREATURE_TYPE_FALLBACK;
          let bestOppCount = 0;
          for (const sub of candidates) {
            const mine = creaturesControlledBy(current.state, controller).filter((o) =>
              hasSubtype(current.state, o.oid, sub),
            ).length;
            const theirs = creaturesControlledBy(current.state, opp).filter((o) =>
              hasSubtype(current.state, o.oid, sub),
            ).length;
            if (mine > theirs && theirs > bestOppCount) {
              chosen = sub;
              bestOppCount = theirs;
            }
          }
          const mine = creaturesControlledBy(current.state, controller).filter((o) =>
            hasSubtype(current.state, o.oid, chosen),
          ).length;
          const theirs = creaturesControlledBy(current.state, opp).filter((o) =>
            hasSubtype(current.state, o.oid, chosen),
          ).length;
          if (mine <= theirs) return current;
          let nextState = current.state;
          for (const obj of creaturesControlledBy(nextState, opp)) {
            if (hasSubtype(nextState, obj.oid, chosen)) {
              nextState = addControlEffect(nextState, sourceOid, obj.oid, controller);
            }
          }
          return withState(current, nextState);
        }
        case 'createHasteExileCopies': {
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            'controlledCreatures',
          );
          const matching = creaturesControlledBy(current.state, controller)
            .filter((obj) => hasSubtype(current.state, obj.oid, chosen))
            .map((obj) => obj.oid);
          for (const oid of matching) {
            const before = new Set(current.state.battlefield);
            current = createCopiedToken(current, controller, copiableValuesOf(current.state, oid));
            for (const created of current.state.battlefield) {
              if (!before.has(created)) {
                current = withState(
                  current,
                  addGrantKeywordToGroup(current.state, sourceOid, [created], 'haste'),
                );
                const obj = tryObject(current.state, created);
                if (obj !== undefined) {
                  current = withState(
                    current,
                    putObject(current.state, {
                      ...obj,
                      exileOnLeaveOrEndStep: { turn: current.state.turn.number, owner: controller },
                    }),
                  );
                }
              }
            }
          }
          return current;
        }
        case 'revealUntilMatchingToBattlefield': {
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            'controlledCreatures',
          );
          const targetCount =
            effect.singleCard === true
              ? 1
              : creaturesControlledBy(current.state, controller).filter((o) =>
                  hasSubtype(current.state, o.oid, chosen),
                ).length;
          if (targetCount <= 0) return current;
          const lib = [...playerOf(current.state, controller).library];
          const found: ObjectId[] = [];
          for (const oid of lib) {
            const card = getObject(current.state, oid).card;
            if (card.kind === 'creature' && card.subtypes.includes(chosen)) {
              found.push(oid);
              if (found.length >= targetCount) break;
            }
          }
          for (const oid of found) {
            if (tryObject(current.state, oid)?.zone === 'library') {
              current = moveObject(current, oid, 'battlefield', { controller });
            }
          }
          return shuffleLibrary(current, controller);
        }
        case 'lookTopTakeMatching': {
          const lib = playerOf(current.state, controller).library;
          const top = lib.slice(0, effect.count ?? 6);
          const counts = new Map<string, number>();
          for (const oid of top) {
            const card = getObject(current.state, oid).card;
            for (const sub of card.subtypes) {
              counts.set(sub, (counts.get(sub) ?? 0) + 1);
            }
          }
          let chosen = CREATURE_TYPE_FALLBACK;
          let best = 0;
          for (const [sub, c] of counts.entries()) {
            if (c > best) {
              chosen = sub;
              best = c;
            }
          }
          for (const oid of top) {
            const card = getObject(current.state, oid).card;
            if (card.subtypes.includes(chosen)) {
              current = moveObject(current, oid, 'hand');
            } else {
              current = putOnLibrary(current, oid, 'bottom');
            }
          }
          return current;
        }
      }
    },
  },

  chooseCreatureTypeTargetedEffect: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      const { controller, sourceOid } = ctx;
      let current = ctx.trace;
      switch (effect.action) {
        case 'damagePerControlledPermanent': {
          if (ctx.target === null) return current;
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            'controlledPermanents',
          );
          const count = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === controller && hasSubtype(current.state, oid, chosen),
          ).length;
          if (count <= 0) return current;
          const recipient =
            ctx.target.kind === 'player'
              ? ({ kind: 'player', player: ctx.target.player } as const)
              : ctx.target.kind === 'permanent'
                ? ({ kind: 'permanent', oid: ctx.target.oid } as const)
                : null;
          if (recipient === null) return current;
          return applyDamage(current, [mkDmg(sourceOid, controller, recipient, count)]);
        }
        case 'pumpPerControlledPermanent': {
          if (ctx.target?.kind !== 'permanent') return current;
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            'controlledPermanents',
          );
          const count = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === controller && hasSubtype(current.state, oid, chosen),
          ).length;
          if (count <= 0) return current;
          return withState(
            current,
            addPtModToGroup(
              current.state,
              sourceOid,
              [ctx.target.oid],
              (effect.powerPer ?? -1) * count,
              (effect.toughnessPer ?? -1) * count,
            ),
          );
        }
        case 'targetPlayerDrawsAndLosesLifePerControlled': {
          if (ctx.target?.kind !== 'player') return current;
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            'controlledCreatures',
            ctx.target.player,
          );
          const count = creaturesControlledBy(current.state, ctx.target.player).filter((o) =>
            hasSubtype(current.state, o.oid, chosen),
          ).length;
          if (count <= 0) return current;
          current = drawCards(current, ctx.target.player, count);
          return loseLife(current, ctx.target.player, count);
        }
        case 'revealHandDiscardAndDestroy': {
          if (ctx.target?.kind !== 'player') return current;
          const victim = ctx.target.player;
          const chosen = chooseBestCreatureTypeForController(
            current.state,
            controller,
            'opponentHandAndBoard',
            victim,
          );
          const hand = [...playerOf(current.state, victim).hand];
          current = emit(current, { type: 'handRevealed', player: victim, oids: hand });
          const toDiscard = hand.filter((oid) => {
            const card = getObject(current.state, oid).card;
            return card.kind === 'creature' && card.subtypes.includes(chosen);
          });
          if (toDiscard.length > 0) {
            current = discardFromHand(current, victim, toDiscard, null);
          }
          const toDestroy = creaturesControlledBy(current.state, victim)
            .filter((o) => hasSubtype(current.state, o.oid, chosen))
            .map((o) => ({ oid: o.oid, reason: 'destroyEffect' as const, noRegenerate: true as const }));
          return toDestroy.length > 0 ? destroyPermanents(current, toDestroy) : current;
        }
      }
    },
  },

  victimizeReanimate: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const sacCandidate = lowestPowerCreatures(current.state, ctx.controller, 1)[0];
      if (sacCandidate === undefined) return current;
      current = sacrificePermanent(current, sacCandidate, ctx.controller);
      const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
      for (const t of targets) {
        if (t.kind !== 'card') continue;
        if (tryObject(current.state, t.oid)?.zone !== 'graveyard') continue;
        current = moveObject(current, t.oid, 'battlefield', {
          controller: ctx.controller,
          ...(effect.tapped === true ? { tapped: true } : {}),
        });
      }
      return current;
    },
  },

  searchZonesForAuraAttachedToSelf: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const host = tryObject(current.state, ctx.sourceOid);
      if (host?.zone !== 'battlefield') return current;
      const seat = playerOf(current.state, ctx.controller);
      const zones: readonly (readonly ObjectId[])[] = [seat.graveyard, seat.hand, seat.library];
      let chosen: ObjectId | undefined;
      let searchedLibrary = false;
      for (let z = 0; z < zones.length; z += 1) {
        const list = zones[z]!;
        if (z === 2) searchedLibrary = true;
        for (const oid of list) {
          const card = getObject(current.state, oid).card;
          if (isAuraCard(card) && isLegalAuraEntryHost(current.state, card, ctx.sourceOid, ctx.controller)) {
            chosen = oid;
            break;
          }
        }
        if (chosen !== undefined) break;
      }
      if (chosen !== undefined) {
        current = moveObject(current, chosen, 'battlefield', { controller: ctx.controller });
        if (tryObject(current.state, chosen)?.zone === 'battlefield') {
          current = attachAuraTo(current, chosen, ctx.sourceOid);
        }
      }
      return searchedLibrary ? shuffleLibrary(current, ctx.controller) : current;
    },
  },

  amassKeywordAction: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      let armyOid = current.state.battlefield.find(
        (oid) =>
          controllerOf(current.state, oid) === ctx.controller && hasSubtype(current.state, oid, 'Army'),
      );
      if (armyOid === undefined) {
        const before = new Set(current.state.battlefield);
        current = createToken(current, ctx.controller, {
          name: `${effect.subtype} Army`,
          power: 0,
          toughness: 0,
          colors: ['B'],
          subtypes: [effect.subtype, 'Army'],
          keywords: [],
        });
        armyOid = current.state.battlefield.find((oid) => !before.has(oid));
      } else if (!hasSubtype(current.state, armyOid, effect.subtype)) {
        const oid = armyOid;
        current = withState(current, {
          ...current.state,
          nextId: current.state.nextId + 1,
          continuous: [
            ...current.state.continuous,
            {
              id: `pareto23e:amass:${oid}:${String(current.state.nextId)}`,
              kind: 'typeChange',
              layer: '4',
              duration: 'permanent',
              affects: onlyObject(oid),
              timestamp: current.state.nextId,
              sourceOid: ctx.sourceOid,
              enabledWhile: null,
              addTypes: [],
              removeTypes: [],
              addSubtypes: [effect.subtype],
              removeAllSubtypes: false,
            },
          ],
        });
      }
      if (armyOid !== undefined) {
        current = placeCounters(current, armyOid, 'plusOnePlusOne', effect.count, ctx.controller);
      }
      return current;
    },
  },

  sacrificeSelfUnlessRemoveCounter: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const available = source.counters[effect.counter] ?? 0;
      if (available >= effect.count) {
        return removeCounters(ctx.trace, ctx.sourceOid, effect.counter, effect.count).trace;
      }
      return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
    },
  },

  eachCreatureDealsDamageToController: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const instances = creaturesOnBattlefield(ctx.trace.state).map((obj) => {
        const ctrl = controllerOf(ctx.trace.state, obj.oid);
        return mkDmg(obj.oid, ctrl, { kind: 'player', player: ctrl }, effect.amount);
      });
      return instances.length > 0 ? applyDamage(ctx.trace, instances) : ctx.trace;
    },
  },

  pumpFilteredCombatCreaturesUntilEndOfTurn: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const combatOids =
        effect.combat === 'attacking'
          ? new Set(ctx.trace.state.combat.attacks.map((a) => a.oid))
          : new Set(ctx.trace.state.combat.blocks.flatMap((b) => b.blockers));
      const matched = creaturesOnBattlefield(ctx.trace.state)
        .filter((obj) => {
          if (!combatOids.has(obj.oid)) return false;
          if (effect.affected === 'you' && controllerOf(ctx.trace.state, obj.oid) !== ctx.controller) {
            return false;
          }
          if (
            effect.affected === 'otherYou' &&
            (controllerOf(ctx.trace.state, obj.oid) !== ctx.controller || obj.oid === ctx.sourceOid)
          ) {
            return false;
          }
          if (effect.keyword !== undefined && !hasKeyword(ctx.trace.state, obj.oid, effect.keyword)) {
            return false;
          }
          return true;
        })
        .map((obj) => obj.oid);
      return withState(
        ctx.trace,
        addPtModToGroup(ctx.trace.state, ctx.sourceOid, matched, effect.power, effect.toughness),
      );
    },
  },

  grantKeywordToTriggeringCreatureUntilEndOfTurn: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const oid = ctx.triggeringCreature;
      if (oid === undefined || tryObject(ctx.trace.state, oid)?.zone !== 'battlefield') return ctx.trace;
      return withState(
        ctx.trace,
        addGrantKeywordToGroup(ctx.trace.state, ctx.sourceOid, [oid], effect.keyword),
      );
    },
  },

  destroyTargetAndLoseLifeEqualManaValue: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const mv = cardManaValue(copiableValuesOf(ctx.trace.state, ctx.target.oid));
      const afterDestroy = destroyPermanent(ctx.trace, ctx.target.oid, 'destroyEffect');
      return mv > 0 ? loseLife(afterDestroy, ctx.controller, mv) : afterDestroy;
    },
  },

  eachOpponentSacrificesAndControllerCreatesTokens: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const players: readonly PlayerId[] =
        effect.whose === 'each' ? [ctx.controller, opponentOf(ctx.controller)] : [opponentOf(ctx.controller)];
      let sacrificedCount = 0;
      let totalPower = 0;
      for (const p of players) {
        const chosen = lowestPowerCreatures(current.state, p, effect.sacrificeCount);
        for (const oid of chosen) {
          if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
          totalPower += Math.max(0, powerOf(current.state, oid));
          current = sacrificePermanent(current, oid, p);
          sacrificedCount += 1;
        }
      }
      if (effect.mode === 'perSacrificedZombie') {
        for (let i = 0; i < sacrificedCount; i += 1) {
          current = createToken(current, ctx.controller, {
            name: 'Zombie',
            power: 2,
            toughness: 2,
            colors: ['B'],
            subtypes: ['Zombie'],
            keywords: [],
          });
        }
      } else if (effect.mode === 'fixedTappedZombies') {
        const count = effect.tokenCount ?? 6;
        for (let i = 0; i < count; i += 1) {
          current = createToken(current, ctx.controller, {
            name: 'Zombie',
            power: 2,
            toughness: 2,
            colors: ['B'],
            subtypes: ['Zombie'],
            keywords: [],
            entersTapped: true,
          });
        }
      } else {
        current = createToken(current, ctx.controller, {
          name: 'Demon',
          power: totalPower,
          toughness: totalPower,
          colors: ['B'],
          subtypes: ['Demon'],
          keywords: ['flying'],
        });
      }
      return current;
    },
  },

  eachOpponentDiscardsAndControllerDraws: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      const hand = playerOf(current.state, opp).hand;
      const toDiscard = hand.slice(0, Math.min(effect.count, hand.length));
      if (toDiscard.length === 0) return current;
      current = discardFromHand(current, opp, toDiscard, null);
      return drawCards(current, ctx.controller, toDiscard.length);
    },
  },

  eachOpponentSacrificesGreatestManaValue: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const candidates = ctx.trace.state.battlefield
        .filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === opp &&
            (isCreatureObject(ctx.trace.state, oid) || hasCardType(ctx.trace.state, oid, 'planeswalker')),
        )
        .map((oid) => ({ oid, mv: cardManaValue(copiableValuesOf(ctx.trace.state, oid)) }))
        .sort((a, b) => b.mv - a.mv || a.oid.localeCompare(b.oid));
      const victim = candidates[0];
      return victim === undefined ? ctx.trace : sacrificePermanent(ctx.trace, victim.oid, opp);
    },
  },

  destroyAllCreaturesEachPlayerLosesLifePerDestroyed: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const before = creaturesOnBattlefield(ctx.trace.state).map((o) => ({
        oid: o.oid,
        controller: controllerOf(ctx.trace.state, o.oid),
      }));
      if (before.length === 0) return ctx.trace;
      let current = destroyPermanents(
        ctx.trace,
        before.map((b) => ({ oid: b.oid, reason: 'destroyEffect' as const })),
      );
      const lostByPlayer = new Map<PlayerId, number>();
      for (const b of before) {
        if (tryObject(current.state, b.oid)?.zone !== 'battlefield') {
          lostByPlayer.set(b.controller, (lostByPlayer.get(b.controller) ?? 0) + 1);
        }
      }
      for (const p of [ctx.controller, opponentOf(ctx.controller)] as const) {
        const loss = lostByPlayer.get(p) ?? 0;
        if (loss > 0) current = loseLife(current, p, loss);
      }
      return current;
    },
  },

  doubleTargetCreaturePowerUntilEndOfTurn: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
      const p = powerOf(ctx.trace.state, ctx.target.oid);
      return withState(ctx.trace, addPtModToGroup(ctx.trace.state, ctx.sourceOid, [ctx.target.oid], p, 0));
    },
  },

  addManaPerOpponentTappedLand: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const count = ctx.trace.state.battlefield.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return (
          obj !== undefined &&
          obj.tapped &&
          controllerOf(ctx.trace.state, oid) === opp &&
          hasCardType(ctx.trace.state, oid, 'land')
        );
      }).length;
      return count > 0
        ? addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, effect.color, count)
        : ctx.trace;
    },
  },

  dealDamageAndIfCreaturePump: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target === null) return ctx.trace;
      if (ctx.target.kind === 'player') {
        return applyDamage(ctx.trace, [
          mkDmg(ctx.sourceOid, ctx.controller, { kind: 'player', player: ctx.target.player }, effect.amount),
        ]);
      }
      if (ctx.target.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const wasCreature = isCreatureObject(ctx.trace.state, oid);
      const after = applyDamage(ctx.trace, [
        mkDmg(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, effect.amount),
      ]);
      if (!wasCreature || tryObject(after.state, oid)?.zone !== 'battlefield') return after;
      return withState(
        after,
        addPtModToGroup(after.state, ctx.sourceOid, [oid], effect.power, effect.toughness),
      );
    },
  },

  returnOwnCreatureThenDestroyAllCreatures: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const own = creaturesControlledBy(current.state, ctx.controller)
        .map((o) => ({ oid: o.oid, mv: cardManaValue(o.card), p: powerOf(current.state, o.oid) }))
        .sort((a, b) => b.mv - a.mv || b.p - a.p || a.oid.localeCompare(b.oid));
      if (own[0] !== undefined) {
        current = moveObject(current, own[0].oid, 'hand');
      }
      const all = creaturesOnBattlefield(current.state).map((o) => ({
        oid: o.oid,
        reason: 'destroyEffect' as const,
      }));
      return all.length > 0 ? destroyPermanents(current, all) : current;
    },
  },

  eachPlayerGainsControlOfOwnedCreatures: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let nextState = ctx.trace.state;
      for (const obj of creaturesOnBattlefield(nextState)) {
        if (controllerOf(nextState, obj.oid) !== obj.owner) {
          nextState = addControlEffect(nextState, ctx.sourceOid, obj.oid, obj.owner);
        }
      }
      return withState(ctx.trace, nextState);
    },
  },

  drawCardsPerOpponent: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      if (effect.onlyFewerCreatures === true) {
        const mine = creaturesControlledBy(ctx.trace.state, ctx.controller).length;
        const theirs = creaturesControlledBy(ctx.trace.state, opp).length;
        return theirs < mine ? drawCards(ctx.trace, ctx.controller, 1) : ctx.trace;
      }
      return drawCards(ctx.trace, ctx.controller, 1);
    },
  },

  targetOpponentDrawsAndYouDraw: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const afterOpp = drawCards(ctx.trace, ctx.target.player, effect.opponentCount);
      return drawCards(afterOpp, ctx.controller, effect.controllerCount);
    },
  },

  drawCardsForCreaturesDiedUnderYourControlThisTurn: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const died = (ctx.trace.state.turn.battlefieldDeparturesThisTurn ?? []).filter(
        (d) => d.creature && d.died && d.controller === ctx.controller,
      ).length;
      return died > 0 ? drawCards(ctx.trace, ctx.controller, died) : ctx.trace;
    },
  },

  dealDamageUnlessSacrificeCreature: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const opp = ctx.target.player;
      const oppLife = playerOf(ctx.trace.state, opp).life;
      const sacCandidate = lowestPowerCreatures(ctx.trace.state, opp, 1)[0];
      if (sacCandidate !== undefined && oppLife <= effect.amount + 4) {
        return sacrificePermanent(ctx.trace, sacCandidate, opp);
      }
      return applyDamage(ctx.trace, [
        mkDmg(ctx.sourceOid, ctx.controller, { kind: 'player', player: opp }, effect.amount),
      ]);
    },
  },

  dealDamageToOpponentFlyersAndTap: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const flyers = creaturesControlledBy(ctx.trace.state, opp)
        .filter((o) => hasKeyword(ctx.trace.state, o.oid, 'flying'))
        .map((o) => o.oid);
      if (flyers.length === 0) return ctx.trace;
      let current = applyDamage(
        ctx.trace,
        flyers.map((oid) => mkDmg(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, effect.amount)),
      );
      for (const oid of flyers) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = tapObject(current, oid);
        }
      }
      return current;
    },
  },

  pumpTargetPlayerCreaturesAndUntap: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const oids = creaturesControlledBy(ctx.trace.state, ctx.target.player).map((o) => o.oid);
      let current = withState(
        ctx.trace,
        addPtModToGroup(ctx.trace.state, ctx.sourceOid, oids, effect.power, effect.toughness),
      );
      for (const oid of oids) {
        current = untapObject(current, oid);
      }
      return current;
    },
  },

  destroyTargetCreateSaprolingsEqualMv: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const mv = cardManaValue(copiableValuesOf(ctx.trace.state, ctx.target.oid));
      let current = destroyPermanent(ctx.trace, ctx.target.oid, 'destroyEffect');
      for (let i = 0; i < mv; i += 1) {
        current = createToken(current, ctx.controller, {
          name: 'Saproling',
          power: 1,
          toughness: 1,
          colors: ['G'],
          subtypes: ['Saproling'],
          keywords: [],
        });
      }
      return current;
    },
  },

  chaosWarpShuffleAndRevealPermanent: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const owner = obj.owner;
      let current = putOnLibrary(ctx.trace, ctx.target.oid, 'top');
      current = shuffleLibrary(current, owner);
      const topOid = playerOf(current.state, owner).library[0];
      if (topOid === undefined) return current;
      const topCard = getObject(current.state, topOid).card;
      if (isPermanentCard(topCard)) {
        current = moveObject(current, topOid, 'battlefield', { controller: owner });
      }
      return current;
    },
  },

  pumpXAndFightUpToOneOpponentCreature: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const mine = ctx.target.oid;
      if (tryObject(ctx.trace.state, mine)?.zone !== 'battlefield') return ctx.trace;
      const x = ctx.x ?? 0;
      let current =
        x > 0
          ? withState(ctx.trace, addPtModToGroup(ctx.trace.state, ctx.sourceOid, [mine], x, x))
          : ctx.trace;
      const myPower = powerOf(current.state, mine);
      const myToughness = toughnessOf(current.state, mine);
      const opp = opponentOf(ctx.controller);
      const foe = creaturesControlledBy(current.state, opp)
        .filter(
          (o) => toughnessOf(current.state, o.oid) <= myPower && powerOf(current.state, o.oid) < myToughness,
        )
        .sort((a, b) => powerOf(current.state, b.oid) - powerOf(current.state, a.oid))[0];
      if (foe !== undefined) {
        const foePower = powerOf(current.state, foe.oid);
        const instances: DamageInstance[] = [
          ...(myPower > 0 ? [mkDmg(mine, ctx.controller, { kind: 'permanent', oid: foe.oid }, myPower)] : []),
          ...(foePower > 0 ? [mkDmg(foe.oid, opp, { kind: 'permanent', oid: mine }, foePower)] : []),
        ];
        if (instances.length > 0) current = applyDamage(current, instances);
      }
      return current;
    },
  },

  fieryConfluenceChooseThree: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      for (let choice = 0; choice < 3; choice += 1) {
        const oppArtifacts = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === opp && hasCardType(current.state, oid, 'artifact'),
        );
        const oppLife = playerOf(current.state, opp).life;
        if (oppLife <= 6) {
          current = applyDamage(current, [
            mkDmg(ctx.sourceOid, ctx.controller, { kind: 'player', player: opp }, 2),
          ]);
        } else if (oppArtifacts[0] !== undefined) {
          current = destroyPermanent(current, oppArtifacts[0], 'destroyEffect');
        } else {
          current = applyDamage(current, [
            mkDmg(ctx.sourceOid, ctx.controller, { kind: 'player', player: opp }, 2),
          ]);
        }
      }
      return current;
    },
  },

  exileTopChooseOnePlayUntilNextTurn: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const exiled: ObjectId[] = [];
      for (let i = 0; i < effect.count; i += 1) {
        const top = playerOf(current.state, ctx.controller).library[0];
        if (top === undefined) break;
        current = moveObject(current, top, 'exile');
        exiled.push(top);
      }
      if (exiled.length === 0) return current;
      const best = exiled[0]!;
      const obj = tryObject(current.state, best);
      if (obj !== undefined) {
        const throughTurn =
          effect.thisTurn === true
            ? current.state.turn.number
            : current.state.turn.active === ctx.controller
              ? current.state.turn.number + 2
              : current.state.turn.number + 1;
        current = withState(
          current,
          putObject(current.state, {
            ...obj,
            exilePlayPermission: {
              player: ctx.controller,
              turn: throughTurn,
              ...(effect.thisTurn === true ? {} : { throughTurn }),
            },
          }),
        );
      }
      return current;
    },
  },

  addManaAndRetainUntilEndOfTurn: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      for (const color of COLORS) {
        const qty = effect.mana[color];
        if (qty > 0) {
          current = addManaToPool(current, ctx.controller, ctx.sourceOid, color, qty);
        }
      }
      if (effect.mana.generic > 0) {
        current = addManaToPool(current, ctx.controller, ctx.sourceOid, 'C', effect.mana.generic);
      }
      return current;
    },
  },

  dealDamageToTargetAndUpToTwoOtherTargets: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const recipient =
        ctx.target.kind === 'player'
          ? ({ kind: 'player', player: ctx.target.player } as const)
          : ctx.target.kind === 'permanent'
            ? ({ kind: 'permanent', oid: ctx.target.oid } as const)
            : null;
      if (recipient === null) return ctx.trace;
      const opp = opponentOf(ctx.controller);
      const instances: DamageInstance[] = [
        mkDmg(ctx.sourceOid, ctx.controller, recipient, effect.primaryAmount),
      ];
      const secondary: DamageInstance['recipient'][] = [];
      for (const foe of creaturesControlledBy(ctx.trace.state, opp)) {
        if (recipient.kind === 'permanent' && recipient.oid === foe.oid) continue;
        secondary.push({ kind: 'permanent', oid: foe.oid });
        if (secondary.length >= 2) break;
      }
      if (secondary.length < 2 && !(recipient.kind === 'player' && recipient.player === opp)) {
        secondary.push({ kind: 'player', player: opp });
      }
      for (const sec of secondary) {
        instances.push(mkDmg(ctx.sourceOid, ctx.controller, sec, effect.secondaryAmount));
      }
      return applyDamage(ctx.trace, instances);
    },
  },

  dredgeTheMireEachOpponentChoosesGraveyardCreature: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const candidates = playerOf(ctx.trace.state, opp).graveyard.filter(
        (oid) => getObject(ctx.trace.state, oid).card.kind === 'creature',
      );
      const chosen = candidates[0];
      return chosen === undefined
        ? ctx.trace
        : moveObject(ctx.trace, chosen, 'battlefield', { controller: ctx.controller });
    },
  },

  archfiendKeepUpToTwoSacrificeRest: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const victim = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      const creatures = creaturesControlledBy(ctx.trace.state, victim);
      if (creatures.length <= effect.keepCount) return ctx.trace;
      const toSac = lowestPowerCreatures(ctx.trace.state, victim, creatures.length - effect.keepCount);
      let current = ctx.trace;
      for (const oid of toSac) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = sacrificePermanent(current, oid, victim);
        }
      }
      return current;
    },
  },

  dealDamageEqualToSourceDamageReceivedToTargetOpponent: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const amount = ctx.triggeringDamageAmount ?? 0;
      if (amount <= 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        mkDmg(ctx.sourceOid, ctx.controller, { kind: 'player', player: ctx.target.player }, amount),
      ]);
    },
  },

  opponentsCantGainLifeThisTurn: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const existing = ctx.trace.state.turn.cantGainLifePlayersThisTurn ?? [];
      if (existing.includes(opp)) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          cantGainLifePlayersThisTurn: [...existing, opp],
        },
      });
    },
  },

  putLandFromHandOntoBattlefieldOptional: {
    recheck: 'untargeted' as const,
    apply: uninterruptibleResolutionError('putLandFromHandOntoBattlefieldOptional'),
  },

  sacrificePermanentThenDraw: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const own = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === ctx.controller,
      );
      if (own[0] !== undefined) {
        current = sacrificePermanent(current, own[0], ctx.controller);
      }
      return drawCards(current, ctx.controller, effect.count);
    },
  },

  exileAllOpponentsGraveyards: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => exileGraveyard(ctx.trace, opponentOf(ctx.controller)),
  },

  targetPlayerDrawsAndDiscards: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      let current = drawCards(ctx.trace, ctx.target.player, effect.drawCount);
      const hand = playerOf(current.state, ctx.target.player).hand;
      const toDiscard = hand.slice(0, Math.min(effect.discardCount, hand.length));
      if (toDiscard.length > 0) {
        current = discardFromHand(current, ctx.target.player, toDiscard, null);
      }
      return current;
    },
  },

  shamanicRevelationFerociousLife: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const count = creaturesControlledBy(ctx.trace.state, ctx.controller).filter(
        (o) => powerOf(ctx.trace.state, o.oid) >= effect.minPower,
      ).length;
      const total = count * effect.lifePer;
      return total > 0 ? gainLife(ctx.trace, ctx.controller, total, false) : ctx.trace;
    },
  },

  youAndPermanentsGainHexproofUntilEndOfTurn: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const ownPermanents = ctx.trace.state.battlefield.filter(
        (oid) => controllerOf(ctx.trace.state, oid) === ctx.controller,
      );
      const withHexproofPermanents = addGrantKeywordToGroup(
        ctx.trace.state,
        ctx.sourceOid,
        ownPermanents,
        'hexproof',
      );
      const existing = withHexproofPermanents.turn.hexproofPlayersThisTurn ?? [];
      return withState(ctx.trace, {
        ...withHexproofPermanents,
        turn: {
          ...withHexproofPermanents.turn,
          hexproofPlayersThisTurn: existing.includes(ctx.controller)
            ? existing
            : [...existing, ctx.controller],
        },
      });
    },
  },

  dealDamageToCreatureAndGainEqualLife: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const after = applyDamage(ctx.trace, [
        mkDmg(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: ctx.target.oid }, effect.amount),
      ]);
      return gainLife(after, ctx.controller, effect.amount, false);
    },
  },

  returnOwnCreatureToHandAndSearchBasicLandTapped: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      if (tryObject(ctx.trace.state, ctx.sourceOid)?.zone !== 'battlefield') return ctx.trace;
      let current = moveObject(ctx.trace, ctx.sourceOid, 'hand');
      const found = playerOf(current.state, ctx.controller).library.find((oid) => {
        const card = getObject(current.state, oid).card;
        return card.kind === 'land' && card.subtypes.includes(effect.basicLandType);
      });
      if (found !== undefined) {
        current = moveObject(current, found, 'battlefield', {
          controller: ctx.controller,
          tapped: true,
        });
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },

  returnSelfFromGraveyardToHand: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      if (tryObject(ctx.trace.state, ctx.sourceOid)?.zone !== 'graveyard') return ctx.trace;
      return moveObject(ctx.trace, ctx.sourceOid, 'hand');
    },
  },

  destroyAllNontokenCreatures: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const doomed = creaturesOnBattlefield(ctx.trace.state)
        .filter((o) => o.token !== true)
        .map((o) => ({ oid: o.oid, reason: 'destroyEffect' as const }));
      return doomed.length > 0 ? destroyPermanents(ctx.trace, doomed) : ctx.trace;
    },
  },
} satisfies {
  readonly chooseCreatureTypeBoardEffect: EffectExecution<'chooseCreatureTypeBoardEffect'>;
  readonly chooseCreatureTypeTargetedEffect: EffectExecution<'chooseCreatureTypeTargetedEffect'>;
  readonly victimizeReanimate: EffectExecution<'victimizeReanimate'>;
  readonly searchZonesForAuraAttachedToSelf: EffectExecution<'searchZonesForAuraAttachedToSelf'>;
  readonly amassKeywordAction: EffectExecution<'amassKeywordAction'>;
  readonly sacrificeSelfUnlessRemoveCounter: EffectExecution<'sacrificeSelfUnlessRemoveCounter'>;
  readonly eachCreatureDealsDamageToController: EffectExecution<'eachCreatureDealsDamageToController'>;
  readonly pumpFilteredCombatCreaturesUntilEndOfTurn: EffectExecution<'pumpFilteredCombatCreaturesUntilEndOfTurn'>;
  readonly grantKeywordToTriggeringCreatureUntilEndOfTurn: EffectExecution<'grantKeywordToTriggeringCreatureUntilEndOfTurn'>;
  readonly destroyTargetAndLoseLifeEqualManaValue: EffectExecution<'destroyTargetAndLoseLifeEqualManaValue'>;
  readonly eachOpponentSacrificesAndControllerCreatesTokens: EffectExecution<'eachOpponentSacrificesAndControllerCreatesTokens'>;
  readonly eachOpponentDiscardsAndControllerDraws: EffectExecution<'eachOpponentDiscardsAndControllerDraws'>;
  readonly eachOpponentSacrificesGreatestManaValue: EffectExecution<'eachOpponentSacrificesGreatestManaValue'>;
  readonly destroyAllCreaturesEachPlayerLosesLifePerDestroyed: EffectExecution<'destroyAllCreaturesEachPlayerLosesLifePerDestroyed'>;
  readonly doubleTargetCreaturePowerUntilEndOfTurn: EffectExecution<'doubleTargetCreaturePowerUntilEndOfTurn'>;
  readonly addManaPerOpponentTappedLand: EffectExecution<'addManaPerOpponentTappedLand'>;
  readonly dealDamageAndIfCreaturePump: EffectExecution<'dealDamageAndIfCreaturePump'>;
  readonly returnOwnCreatureThenDestroyAllCreatures: EffectExecution<'returnOwnCreatureThenDestroyAllCreatures'>;
  readonly eachPlayerGainsControlOfOwnedCreatures: EffectExecution<'eachPlayerGainsControlOfOwnedCreatures'>;
  readonly drawCardsPerOpponent: EffectExecution<'drawCardsPerOpponent'>;
  readonly targetOpponentDrawsAndYouDraw: EffectExecution<'targetOpponentDrawsAndYouDraw'>;
  readonly drawCardsForCreaturesDiedUnderYourControlThisTurn: EffectExecution<'drawCardsForCreaturesDiedUnderYourControlThisTurn'>;
  readonly dealDamageUnlessSacrificeCreature: EffectExecution<'dealDamageUnlessSacrificeCreature'>;
  readonly dealDamageToOpponentFlyersAndTap: EffectExecution<'dealDamageToOpponentFlyersAndTap'>;
  readonly pumpTargetPlayerCreaturesAndUntap: EffectExecution<'pumpTargetPlayerCreaturesAndUntap'>;
  readonly destroyTargetCreateSaprolingsEqualMv: EffectExecution<'destroyTargetCreateSaprolingsEqualMv'>;
  readonly chaosWarpShuffleAndRevealPermanent: EffectExecution<'chaosWarpShuffleAndRevealPermanent'>;
  readonly pumpXAndFightUpToOneOpponentCreature: EffectExecution<'pumpXAndFightUpToOneOpponentCreature'>;
  readonly fieryConfluenceChooseThree: EffectExecution<'fieryConfluenceChooseThree'>;
  readonly exileTopChooseOnePlayUntilNextTurn: EffectExecution<'exileTopChooseOnePlayUntilNextTurn'>;
  readonly addManaAndRetainUntilEndOfTurn: EffectExecution<'addManaAndRetainUntilEndOfTurn'>;
  readonly dealDamageToTargetAndUpToTwoOtherTargets: EffectExecution<'dealDamageToTargetAndUpToTwoOtherTargets'>;
  readonly dredgeTheMireEachOpponentChoosesGraveyardCreature: EffectExecution<'dredgeTheMireEachOpponentChoosesGraveyardCreature'>;
  readonly archfiendKeepUpToTwoSacrificeRest: EffectExecution<'archfiendKeepUpToTwoSacrificeRest'>;
  readonly dealDamageEqualToSourceDamageReceivedToTargetOpponent: EffectExecution<'dealDamageEqualToSourceDamageReceivedToTargetOpponent'>;
  readonly opponentsCantGainLifeThisTurn: EffectExecution<'opponentsCantGainLifeThisTurn'>;
  readonly putLandFromHandOntoBattlefieldOptional: EffectExecution<'putLandFromHandOntoBattlefieldOptional'>;
  readonly sacrificePermanentThenDraw: EffectExecution<'sacrificePermanentThenDraw'>;
  readonly exileAllOpponentsGraveyards: EffectExecution<'exileAllOpponentsGraveyards'>;
  readonly targetPlayerDrawsAndDiscards: EffectExecution<'targetPlayerDrawsAndDiscards'>;
  readonly shamanicRevelationFerociousLife: EffectExecution<'shamanicRevelationFerociousLife'>;
  readonly youAndPermanentsGainHexproofUntilEndOfTurn: EffectExecution<'youAndPermanentsGainHexproofUntilEndOfTurn'>;
  readonly dealDamageToCreatureAndGainEqualLife: EffectExecution<'dealDamageToCreatureAndGainEqualLife'>;
  readonly returnOwnCreatureToHandAndSearchBasicLandTapped: EffectExecution<'returnOwnCreatureToHandAndSearchBasicLandTapped'>;
  readonly returnSelfFromGraveyardToHand: EffectExecution<'returnSelfFromGraveyardToHand'>;
  readonly destroyAllNontokenCreatures: EffectExecution<'destroyAllNontokenCreatures'>;
};

export const pareto23eCommanderStartersPause = {
  putLandFromHandOntoBattlefieldOptional: (ctx) => {
    const lands = playerOf(ctx.current.state, ctx.controller).hand.filter(
      (oid) => getObject(ctx.current.state, oid).card.kind === 'land',
    );
    return pausePutHandCardOntoBattlefield(ctx, lands, {
      optional: true,
      prompt: 'You may put a land card from your hand onto the battlefield',
    });
  },
} satisfies { readonly putLandFromHandOntoBattlefieldOptional: ResolutionPause };
