/**
 * Pareto 37D — Pure, universal, CR-faithful kernel execution for 2012–2016
 * Modern Classics tournament staples.
 */
import {
  cardManaValue,
  printedCardTypes,
  ZERO_MANA_COST,
  type Card,
  type CardFilter,
  type Color,
  type ManaCost,
  type TokenSpec,
} from '@mtg/dsl';
import {
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type PtModEffect,
  type PtSetEffect,
} from '../continuous';
import { counterStackEntry } from '../counter';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecutionTable } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool, executePayment, planPayment } from '../mana';
import { lookupObject } from '../object-table';
import type { GameState, Target } from '../state';
import { playerOf, withState, type Trace } from '../trace';
import {
  createToken,
  drawCards,
  moveObject,
  moveObjectsToBattlefieldSimultaneously,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
} from '../zones';
import type { StepEntryHooks } from './step-hooks';

function targetOidOf(t: Target | null | undefined): ObjectId | undefined {
  if (t === null || t === undefined || t.kind === 'player') return undefined;
  return t.oid;
}

function targetPlayerOf(t: Target | null | undefined): PlayerId | undefined {
  if (t === null || t === undefined || t.kind !== 'player') return undefined;
  return t.player;
}

function appendContinuousEffects(
  trace: Trace,
  builders: readonly ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[],
): Trace {
  if (builders.length === 0) return trace;
  let state = trace.state;
  const added: ContinuousEffect[] = [];
  for (const build of builders) {
    const id = continuousEffectId(state.nextId);
    added.push(build(id, state.nextId));
    state = { ...state, nextId: state.nextId + 1 };
  }
  return withState(trace, { ...state, continuous: [...state.continuous, ...added] });
}

function mkDamageInstance(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
  preventable = true,
): DamageInstance {
  const ch = state.battlefield.includes(sourceOid) ? characteristicsOf(state, sourceOid) : undefined;
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch: ch?.keywords.includes('deathtouch') ?? false,
    lifelink: ch?.keywords.includes('lifelink') ?? false,
    combat: false,
    preventable,
  };
}

function cardMatchesFilter(card: Card, filter: CardFilter): boolean {
  const types = printedCardTypes(card);
  if (filter.cardTypes !== undefined && filter.cardTypes.length > 0) {
    if (!filter.cardTypes.some((t) => types.includes(t))) return false;
  }
  if (filter.excludeCardTypes !== undefined && filter.excludeCardTypes.length > 0) {
    if (filter.excludeCardTypes.some((t) => types.includes(t))) return false;
  }
  if (filter.supertypes !== undefined && filter.supertypes.length > 0) {
    const sups = card.supertypes ?? [];
    if (!filter.supertypes.some((s) => sups.includes(s))) return false;
  }
  if (filter.excludeSupertypes !== undefined && filter.excludeSupertypes.length > 0) {
    const sups = card.supertypes ?? [];
    if (filter.excludeSupertypes.some((s) => sups.includes(s))) return false;
  }
  if (filter.subtypes !== undefined && filter.subtypes.length > 0) {
    const subs = card.subtypes ?? [];
    if (!filter.subtypes.some((s) => subs.includes(s))) return false;
  }
  if (filter.colors !== undefined && filter.colors.length > 0) {
    if (!filter.colors.some((c) => card.colors.includes(c))) return false;
  }
  if (filter.maxManaValue !== undefined && cardManaValue(card) > filter.maxManaValue) return false;
  if (filter.minManaValue !== undefined && cardManaValue(card) < filter.minManaValue) return false;
  return true;
}

function matchesCreatureFlightFilter(
  state: GameState,
  oid: ObjectId,
  filter: 'withoutFlying' | 'withFlying' | 'allCreatures',
): boolean {
  if (!isCreatureObject(state, oid)) return false;
  if (filter === 'allCreatures') return true;
  const flies = hasKeyword(state, oid, 'flying');
  return filter === 'withFlying' ? flies : !flies;
}

function isPermanentCard(card: Card): boolean {
  const types = printedCardTypes(card);
  return types.some(
    (t) =>
      t === 'artifact' || t === 'creature' || t === 'enchantment' || t === 'land' || t === 'planeswalker',
  );
}

function kiraShieldUsedThisTurn(state: GameState, sourceOid: ObjectId): boolean {
  return state.continuous.some(
    (ce) =>
      ce.kind === 'ptMod' &&
      ce.sourceOid === sourceOid &&
      ce.duration === 'endOfTurn' &&
      ce.power === 0 &&
      ce.toughness === 0 &&
      ce.affects.oids?.length === 1 &&
      ce.affects.oids[0] === sourceOid,
  );
}

function genericManaCost(amount: number): ManaCost {
  return { ...ZERO_MANA_COST, generic: amount };
}

export const pareto37dModernClassicsExecution = {
  // -------------------------------------------------------------------------
  // 1. pareto37dManaSpentAndStorm
  // -------------------------------------------------------------------------
  pareto37dManaSpentAndStorm: {
    recheck: 'untargeted' as const,
    apply(effect, ctx) {
      let cur = ctx.trace;
      switch (effect.mode) {
        case 'sunburstEnterCounters': {
          const obj = lookupObject(cur.state.objects, ctx.sourceOid);
          if (obj === undefined || obj.zone !== 'battlefield') return cur;
          const colorsSpent = obj.manaColorsSpent?.length ?? 0;
          if (colorsSpent <= 0) return cur;
          const counter =
            effect.counter ?? (isCreatureObject(cur.state, ctx.sourceOid) ? 'plusOnePlusOne' : 'charge');
          return placeCounters(cur, ctx.sourceOid, counter, colorsSpent);
        }

        case 'destroyMatchingEqualCounters': {
          const obj = tryObject(cur.state, ctx.sourceOid);
          if (obj === undefined) return cur;
          const counter = effect.counter ?? 'charge';
          const bag = obj.zone === 'battlefield' ? obj.counters : obj.lastKnownCounters;
          const count = bag?.[counter] ?? 0;
          const cmp = effect.comparison ?? 'equal';
          const toDestroy = cur.state.battlefield.filter((oid) => {
            if (effect.nonlandOnly === true && hasCardType(cur.state, oid, 'land')) return false;
            const permObj = tryObject(cur.state, oid);
            if (permObj === undefined) return false;
            const mv = cardManaValue(permObj.card);
            return cmp === 'atMost' ? mv <= count : mv === count;
          });
          if (toDestroy.length === 0) return cur;
          return destroyPermanents(
            cur,
            toDestroy.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
          );
        }

        case 'convergeDrawLoseLife': {
          const colorsSpent = lookupObject(cur.state.objects, ctx.sourceOid)?.manaColorsSpent?.length ?? 0;
          if (colorsSpent <= 0) return cur;
          cur = drawCards(cur, ctx.controller, colorsSpent);
          if (effect.loseLife === true) {
            cur = loseLife(cur, ctx.controller, colorsSpent);
          }
          return cur;
        }

        case 'colorSpentConditionalDamage': {
          const spent = lookupObject(cur.state.objects, ctx.sourceOid)?.manaColorsSpent ?? [];
          const amount = effect.amount ?? 3;
          const hitA = effect.colorA !== undefined && spent.includes(effect.colorA);
          const hitB = effect.colorB !== undefined && spent.includes(effect.colorB);
          const filterA = effect.filterA ?? 'withoutFlying';
          const filterB = effect.filterB ?? 'withFlying';
          if (hitA) {
            const targetsA = cur.state.battlefield.filter((oid) =>
              matchesCreatureFlightFilter(cur.state, oid, filterA),
            );
            if (targetsA.length > 0) {
              cur = applyDamage(
                cur,
                targetsA.map((oid) =>
                  mkDamageInstance(
                    cur.state,
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'permanent', oid },
                    amount,
                  ),
                ),
              );
            }
          }
          if (hitB) {
            const targetsB = cur.state.battlefield.filter((oid) =>
              matchesCreatureFlightFilter(cur.state, oid, filterB),
            );
            if (targetsB.length > 0) {
              cur = applyDamage(
                cur,
                targetsB.map((oid) =>
                  mkDamageInstance(
                    cur.state,
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'permanent', oid },
                    amount,
                  ),
                ),
              );
            }
          }
          return cur;
        }

        case 'stormPayload': {
          const totalCast =
            (cur.state.turn.spellsCastThisTurn?.[0] ?? 0) + (cur.state.turn.spellsCastThisTurn?.[1] ?? 0);
          const resolutions = Math.max(1, totalCast);
          const action = effect.stormAction ?? 'damageAnyTarget';
          if (action === 'damageAnyTarget') {
            const dmg = effect.amount ?? 1;
            const targetPlayer = targetPlayerOf(ctx.target);
            const targetOid = targetOidOf(ctx.target);
            if (targetPlayer !== undefined) {
              for (let i = 0; i < resolutions; i += 1) {
                cur = applyDamage(cur, [
                  mkDamageInstance(
                    cur.state,
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'player', player: targetPlayer },
                    dmg,
                  ),
                ]);
              }
            } else if (targetOid !== undefined) {
              for (let i = 0; i < resolutions; i += 1) {
                if (!cur.state.battlefield.includes(targetOid)) break;
                cur = applyDamage(cur, [
                  mkDamageInstance(
                    cur.state,
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'permanent', oid: targetOid },
                    dmg,
                  ),
                ]);
              }
            }
            return cur;
          }
          if (action === 'createTokens') {
            const perResolution = effect.tokenCount ?? 2;
            const totalTokens = perResolution * resolutions;
            const spec: TokenSpec = {
              name: effect.tokenName ?? effect.tokenSubtypes?.[0] ?? 'Goblin',
              power: effect.tokenPower ?? 1,
              toughness: effect.tokenToughness ?? 1,
              colors: [...(effect.tokenColors ?? ['R'])],
              subtypes: [...(effect.tokenSubtypes ?? ['Goblin'])],
              keywords: [],
            };
            for (let i = 0; i < totalTokens; i += 1) {
              cur = createToken(cur, ctx.controller, spec);
            }
            return cur;
          }
          if (action === 'drainTargetPlayer') {
            const amt = (effect.amount ?? 2) * resolutions;
            const targetPlayer = targetPlayerOf(ctx.target) ?? opponentOf(ctx.controller);
            cur = loseLife(cur, targetPlayer, amt);
            cur = gainLife(cur, ctx.controller, amt, false);
            return cur;
          }
          // pumpCreaturesYouControl
          const dp = (effect.powerDelta ?? 1) * resolutions;
          const dt = (effect.toughnessDelta ?? 0) * resolutions;
          const controlled = cur.state.battlefield.filter(
            (oid) => controllerOf(cur.state, oid) === ctx.controller && isCreatureObject(cur.state, oid),
          );
          if (controlled.length === 0) return cur;
          return appendContinuousEffects(cur, [
            (id, timestamp): PtModEffect => ({
              id,
              timestamp,
              kind: 'ptMod',
              layer: '7c',
              sourceOid: ctx.sourceOid,
              duration: 'endOfTurn',
              affects: objectFilter({ oids: controlled }),
              enabledWhile: null,
              power: dp,
              toughness: dt,
            }),
          ]);
        }

        case 'addAnyColorManaAndDraw': {
          const amount = effect.amount ?? 1;
          const palette: readonly Color[] = ['U', 'R', 'G', 'W', 'B'];
          const handColors: Color[] = [];
          for (const oid of playerOf(cur.state, ctx.controller).hand) {
            const obj = tryObject(cur.state, oid);
            if (obj === undefined) continue;
            for (const c of obj.card.colors) {
              if (!handColors.includes(c)) handColors.push(c);
            }
          }
          const chosenPalette = handColors.length > 0 ? handColors : palette;
          for (let i = 0; i < amount; i += 1) {
            cur = addManaToPool(
              cur,
              ctx.controller,
              ctx.sourceOid,
              chosenPalette[i % chosenPalette.length]!,
              1,
            );
          }
          if (effect.drawCount !== undefined && effect.drawCount > 0) {
            cur = drawCards(cur, ctx.controller, effect.drawCount);
          }
          return cur;
        }
      }
    },
  },

  // -------------------------------------------------------------------------
  // 2. pareto37dClassicRemovalAndBounce
  // -------------------------------------------------------------------------
  pareto37dClassicRemovalAndBounce: {
    recheck: 'untargeted' as const,
    apply(effect, ctx) {
      let cur = ctx.trace;
      switch (effect.mode) {
        case 'destroyLandNonbasicBurn': {
          const targetOid = targetOidOf(ctx.target);
          if (targetOid === undefined || !cur.state.battlefield.includes(targetOid)) return cur;
          const targetObj = tryObject(cur.state, targetOid);
          if (targetObj === undefined) return cur;
          const wasNonbasic = !targetObj.card.supertypes.includes('basic');
          const landController = controllerOf(cur.state, targetOid);
          cur = destroyPermanent(cur, targetOid, 'destroyEffect');
          if (wasNonbasic) {
            cur = applyDamage(cur, [
              mkDamageInstance(
                cur.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: landController },
                effect.amount ?? 2,
              ),
            ]);
          }
          return cur;
        }

        case 'returnOwnedTypesToHand': {
          const types = effect.cardTypes ?? ['artifact'];
          const owners: readonly PlayerId[] =
            effect.ownerScope === 'eachPlayer'
              ? [0, 1]
              : effect.ownerScope === 'controller'
                ? [ctx.controller]
                : [targetPlayerOf(ctx.target) ?? opponentOf(ctx.controller)];
          const matching = cur.state.battlefield.filter((oid) => {
            const obj = tryObject(cur.state, oid);
            if (obj === undefined || !owners.includes(obj.owner)) return false;
            return types.some((t) => hasCardType(cur.state, oid, t));
          });
          for (const oid of matching) {
            if (cur.state.battlefield.includes(oid)) {
              cur = moveObject(cur, oid, 'hand');
            }
          }
          return cur;
        }

        case 'destroyTypesAndGainLifePer': {
          const types = effect.cardTypes ?? ['artifact', 'enchantment'];
          const matching = cur.state.battlefield.filter((oid) =>
            types.some((t) => hasCardType(cur.state, oid, t)),
          );
          if (matching.length === 0) return cur;
          cur = destroyPermanents(
            cur,
            matching.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
          );
          const destroyed = matching.filter((oid) => !cur.state.battlefield.includes(oid)).length;
          if (destroyed > 0) {
            cur = gainLife(cur, ctx.controller, destroyed * (effect.lifePerDestroyed ?? 2), false);
          }
          return cur;
        }

        case 'bounceTargetAndSameName': {
          const targetOid = targetOidOf(ctx.target);
          if (targetOid === undefined || !cur.state.battlefield.includes(targetOid)) return cur;
          const targetName = characteristicsOf(cur.state, targetOid).name;
          const matching = cur.state.battlefield.filter(
            (oid) => characteristicsOf(cur.state, oid).name === targetName,
          );
          for (const oid of matching) {
            if (cur.state.battlefield.includes(oid)) {
              cur = moveObject(cur, oid, 'hand');
            }
          }
          return cur;
        }

        case 'destroyLeastPowerCreature': {
          const creatures = cur.state.battlefield.filter((oid) => isCreatureObject(cur.state, oid));
          if (creatures.length === 0) return cur;
          let minPower = Infinity;
          for (const oid of creatures) {
            const p = powerOf(cur.state, oid);
            if (p < minPower) minPower = p;
          }
          const tied = creatures.filter((oid) => powerOf(cur.state, oid) === minPower);
          // Controller chooses among tied creatures: prefer an opponent's creature.
          const chosen = tied.find((oid) => controllerOf(cur.state, oid) !== ctx.controller) ?? tied[0];
          if (chosen === undefined) return cur;
          return destroyPermanent(cur, chosen, 'destroyEffect', effect.cannotBeRegenerated);
        }

        case 'sacrificeSelfIfNoCreatures': {
          if (!cur.state.battlefield.includes(ctx.sourceOid)) return cur;
          const hasCreature = cur.state.battlefield.some((oid) => isCreatureObject(cur.state, oid));
          if (hasCreature) return cur;
          return sacrificePermanent(cur, ctx.sourceOid, ctx.controller);
        }

        case 'returnBattlefieldToGraveyardCohort': {
          const types = effect.cardTypes;
          const eachPlayer = effect.ownerScope === 'eachPlayer';
          const cohort = cur.state.turn.battlefieldToGraveyardThisTurn.filter((entry) => {
            const obj = tryObject(cur.state, entry.oid);
            if (obj === undefined || obj.zone !== 'graveyard' || obj.token) return false;
            if ((obj.incarnation ?? 0) !== entry.incarnation) return false;
            if (!eachPlayer && obj.owner !== ctx.controller) return false;
            if (!isPermanentCard(obj.card)) return false;
            if (types !== undefined && types.length > 0) {
              const cardTypes = printedCardTypes(obj.card);
              if (!types.some((t) => cardTypes.includes(t))) return false;
            }
            return true;
          });
          if (cohort.length === 0) return cur;
          return moveObjectsToBattlefieldSimultaneously(
            cur,
            cohort.map((entry) => ({ oid: entry.oid })),
          );
        }
      }
    },
  },

  // -------------------------------------------------------------------------
  // 3. pareto37dClassicControlAndTutor
  // -------------------------------------------------------------------------
  pareto37dClassicControlAndTutor: {
    recheck: 'untargeted' as const,
    apply(effect, ctx) {
      let cur = ctx.trace;
      switch (effect.mode) {
        case 'stealCreaturePowerAtMostLandSubtypeWhileTapped': {
          const targetOid = targetOidOf(ctx.target);
          if (targetOid === undefined || !cur.state.battlefield.includes(targetOid)) return cur;
          const sourceObj = tryObject(cur.state, ctx.sourceOid);
          // CR 611.2b: duration already expired if source isn't on the battlefield or isn't tapped
          if (sourceObj === undefined || sourceObj.zone !== 'battlefield' || !sourceObj.tapped) {
            return cur;
          }
          const landSubtype = effect.landSubtype ?? 'Island';
          const landCount = cur.state.battlefield.filter(
            (oid) =>
              controllerOf(cur.state, oid) === ctx.controller && hasSubtype(cur.state, oid, landSubtype),
          ).length;
          if (powerOf(cur.state, targetOid) > landCount) return cur;
          return appendContinuousEffects(cur, [
            (id, timestamp): ControlEffect => ({
              id,
              timestamp,
              kind: 'control',
              layer: '2',
              sourceOid: ctx.sourceOid,
              duration: 'whileSourceRemainsTapped',
              affects: onlyObject(targetOid),
              enabledWhile: null,
              controller: ctx.controller,
            }),
          ]);
        }

        case 'searchLibraryManaValueFilter': {
          if (effect.sacrificeSelfFirst === true) {
            if (!cur.state.battlefield.includes(ctx.sourceOid)) return cur;
            cur = sacrificePermanent(cur, ctx.sourceOid, ctx.controller);
          }
          const maxMv = effect.useX === true ? Math.max(0, ctx.x ?? 0) : effect.maxManaValue;
          const lib = playerOf(cur.state, ctx.controller).library;
          let bestOid: ObjectId | undefined;
          let bestMv = -1;
          for (const oid of lib) {
            const obj = tryObject(cur.state, oid);
            if (obj === undefined) continue;
            if (effect.searchFilter !== undefined && !cardMatchesFilter(obj.card, effect.searchFilter)) {
              continue;
            }
            if (effect.colorlessOnly === true && obj.card.colors.length > 0) continue;
            const mv = cardManaValue(obj.card);
            if (maxMv !== undefined && mv > maxMv) continue;
            if (mv > bestMv) {
              bestMv = mv;
              bestOid = oid;
            }
          }
          if (bestOid !== undefined) {
            const dest = effect.destination === 'hand' ? 'hand' : 'battlefield';
            cur = moveObject(cur, bestOid, dest);
            if (dest === 'battlefield' && effect.tapped === true && cur.state.battlefield.includes(bestOid)) {
              cur = tapObject(cur, bestOid);
            }
          }
          return shuffleLibrary(cur, ctx.controller);
        }

        case 'putUpToOneGraveyardCardOnBottomAndDraw': {
          // CR 602.2b: targets are chosen before paying costs, so a sacrificed source cannot target itself.
          const gy = playerOf(cur.state, ctx.controller).graveyard.filter((oid) => oid !== ctx.sourceOid);
          const explicit = targetOidOf(ctx.target);
          const chosen = explicit !== undefined && gy.includes(explicit) ? explicit : gy[gy.length - 1];
          if (chosen !== undefined) {
            cur = putOnLibrary(cur, chosen, 'bottom');
          }
          return drawCards(cur, ctx.controller, effect.drawCount ?? 1);
        }

        case 'copyEnteringCreaturePtUntilEot': {
          if (!cur.state.battlefield.includes(ctx.sourceOid)) return cur;
          const trigOid = ctx.triggeringCreature;
          if (trigOid === undefined) return cur;
          const trigObj = tryObject(cur.state, trigOid);
          if (trigObj === undefined) return cur;
          if (effect.colorlessOnly === true) {
            const cols =
              trigObj.zone === 'battlefield'
                ? characteristicsOf(cur.state, trigOid).colors
                : trigObj.card.colors;
            if (cols.length > 0) return cur;
          }
          const p =
            trigObj.zone === 'battlefield'
              ? powerOf(cur.state, trigOid)
              : trigObj.card.kind === 'creature'
                ? trigObj.card.power
                : 0;
          const t =
            trigObj.zone === 'battlefield'
              ? toughnessOf(cur.state, trigOid)
              : trigObj.card.kind === 'creature'
                ? trigObj.card.toughness
                : 1;
          return appendContinuousEffects(cur, [
            (id, timestamp): PtSetEffect => ({
              id,
              timestamp,
              kind: 'ptSet',
              layer: '7b',
              sourceOid: ctx.sourceOid,
              duration: 'endOfTurn',
              affects: onlyObject(ctx.sourceOid),
              enabledWhile: null,
              power: p,
              toughness: t,
            }),
          ]);
        }
      }
    },
  },

  // -------------------------------------------------------------------------
  // 4. pareto37dClassicPermanentRules
  // -------------------------------------------------------------------------
  pareto37dClassicPermanentRules: {
    recheck: 'untargeted' as const,
    apply(effect, ctx) {
      let cur = ctx.trace;
      switch (effect.mode) {
        case 'grantExtraLandPlaysThisTurn': {
          if (cur.state.turn.active !== ctx.controller) return cur;
          const add = effect.count ?? 2;
          const existing = cur.state.turn.extraLandPlaysThisTurn ?? ([0, 0] as const);
          const next: readonly [number, number] =
            ctx.controller === 0 ? [existing[0] + add, existing[1]] : [existing[0], existing[1] + add];
          return withState(cur, {
            ...cur.state,
            turn: { ...cur.state.turn, extraLandPlaysThisTurn: next },
          });
        }

        case 'installSymmetricTribalLord': {
          if (!cur.state.battlefield.includes(ctx.sourceOid)) return cur;
          const alreadyInstalled = cur.state.continuous.some(
            (ce) => ce.sourceOid === ctx.sourceOid && ce.duration === 'whileOnBattlefield',
          );
          if (alreadyInstalled) return cur;
          const subtype = effect.subtype ?? 'Merfolk';
          const filter = objectFilter({
            excludeOids: [ctx.sourceOid],
            cardTypes: ['creature'],
            subtypes: [subtype],
          });
          const builders: ((
            id: ReturnType<typeof continuousEffectId>,
            timestamp: number,
          ) => ContinuousEffect)[] = [];
          const dp = effect.powerDelta ?? 0;
          const dt = effect.toughnessDelta ?? 0;
          if (dp !== 0 || dt !== 0) {
            builders.push((id, timestamp): PtModEffect => ({
              id,
              timestamp,
              kind: 'ptMod',
              layer: '7c',
              sourceOid: ctx.sourceOid,
              duration: 'whileOnBattlefield',
              affects: filter,
              enabledWhile: null,
              power: dp,
              toughness: dt,
            }));
          }
          if (effect.landwalk !== undefined) {
            const landType = effect.landwalk;
            builders.push((id, timestamp): AbilityChangeEffect => ({
              id,
              timestamp,
              kind: 'abilityChange',
              layer: '6',
              sourceOid: ctx.sourceOid,
              duration: 'whileOnBattlefield',
              affects: filter,
              enabledWhile: null,
              addKeywords: [],
              removeKeywords: [],
              addKeywordAbilities: [{ kind: 'landwalk', landType }],
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: false,
            }));
          }
          return appendContinuousEffects(cur, builders);
        }

        case 'exileOpponentDeathCreateToken': {
          const opp = opponentOf(ctx.controller);
          const trigOid = ctx.triggeringCreature;
          let targetGyOid: ObjectId | undefined;
          if (trigOid !== undefined) {
            const trigObj = tryObject(cur.state, trigOid);
            if (trigObj !== undefined && trigObj.zone === 'graveyard' && !trigObj.token) {
              targetGyOid = trigOid;
            }
          }
          if (targetGyOid === undefined) {
            const recent = [...cur.state.turn.battlefieldToGraveyardThisTurn].reverse().find((entry) => {
              const obj = tryObject(cur.state, entry.oid);
              return (
                obj !== undefined &&
                obj.zone === 'graveyard' &&
                !obj.token &&
                obj.owner === opp &&
                (obj.incarnation ?? 0) === entry.incarnation &&
                printedCardTypes(obj.card).includes('creature')
              );
            });
            targetGyOid = recent?.oid;
          }
          if (targetGyOid !== undefined) {
            cur = moveObject(cur, targetGyOid, 'exile');
          }
          const spec: TokenSpec = {
            name: effect.tokenName ?? effect.tokenSubtypes?.[0] ?? 'Zombie',
            power: effect.tokenPower ?? 2,
            toughness: effect.tokenToughness ?? 2,
            colors: [...(effect.tokenColors ?? ['B'])],
            subtypes: [...(effect.tokenSubtypes ?? ['Zombie'])],
            keywords: [],
          };
          return createToken(cur, ctx.controller, spec);
        }

        case 'subtypeEntersDestroyTarget': {
          const types = effect.destroyCardTypes ?? ['artifact', 'enchantment'];
          const explicit = targetOidOf(ctx.target);
          if (
            explicit !== undefined &&
            cur.state.battlefield.includes(explicit) &&
            types.some((t) => hasCardType(cur.state, explicit, t))
          ) {
            return destroyPermanent(cur, explicit, 'destroyEffect');
          }
          // Fallback if untargeted: destroy an opponent's matching permanent, else own.
          const matching = cur.state.battlefield.filter((oid) =>
            types.some((t) => hasCardType(cur.state, oid, t)),
          );
          const chosen =
            matching.find((oid) => controllerOf(cur.state, oid) !== ctx.controller) ?? matching[0];
          if (chosen === undefined) return cur;
          return destroyPermanent(cur, chosen, 'destroyEffect');
        }

        case 'upkeepPermanentTypeTax': {
          const active = cur.state.turn.active;
          const cardType = effect.taxCardType ?? 'artifact';
          const tax = genericManaCost(effect.taxGenericMana ?? 1);
          const controlled = cur.state.battlefield.filter(
            (oid) => controllerOf(cur.state, oid) === active && hasCardType(cur.state, oid, cardType),
          );
          for (const oid of controlled) {
            if (!cur.state.battlefield.includes(oid)) continue;
            const plan = planPayment(cur.state, active, tax);
            if (plan !== null) {
              cur = executePayment(cur, active, tax, plan);
            } else {
              cur = sacrificePermanent(cur, oid, active);
            }
          }
          return cur;
        }

        case 'counterFirstTargetEachTurn': {
          if (kiraShieldUsedThisTurn(cur.state, ctx.sourceOid)) return cur;
          // Mark shield consumed for this creature for the remainder of this turn (expires at cleanup)
          cur = appendContinuousEffects(cur, [
            (id, timestamp): PtModEffect => ({
              id,
              timestamp,
              kind: 'ptMod',
              layer: '7c',
              sourceOid: ctx.sourceOid,
              duration: 'endOfTurn',
              affects: onlyObject(ctx.sourceOid),
              enabledWhile: null,
              power: 0,
              toughness: 0,
            }),
          ]);
          for (let i = cur.state.stack.length - 1; i >= 0; i -= 1) {
            const entry = cur.state.stack[i];
            if (entry === undefined) continue;
            const targetsSource =
              entry.targets.some((t) => t?.kind === 'permanent' && t.oid === ctx.sourceOid) ||
              Object.values(entry.multiTargets ?? {}).some((group) =>
                group.some((t) => t?.kind === 'permanent' && t.oid === ctx.sourceOid),
              );
            if (targetsSource) {
              return counterStackEntry(cur, entry.oid, ctx.sourceOid);
            }
          }
          return cur;
        }
      }
    },
  },
} satisfies Partial<EffectExecutionTable>;

/**
 * Step entry hooks for pareto37d:
 * - State-based zero-creature sacrifice check for Porphyry Nodes / Drop of Honey
 *   on upkeep and end step if no creature is on the battlefield.
 */
export const pareto37dModernClassicsStepHooks: StepEntryHooks = {
  upkeep: [
    (trace) => {
      if (trace.state.battlefield.some((oid) => isCreatureObject(trace.state, oid))) return trace;
      let cur = trace;
      const nodes = [...cur.state.battlefield].filter((oid) => {
        const obj = tryObject(cur.state, oid);
        if (obj === undefined) return false;
        return obj.card.abilities.some(
          (ab) =>
            ab.kind === 'triggered' &&
            ab.effects.some(
              (e) => e.kind === 'pareto37dClassicRemovalAndBounce' && e.mode === 'sacrificeSelfIfNoCreatures',
            ),
        );
      });
      for (const oid of nodes) {
        if (cur.state.battlefield.includes(oid)) {
          cur = sacrificePermanent(cur, oid, controllerOf(cur.state, oid));
        }
      }
      return cur;
    },
  ],
  end: [
    (trace) => {
      if (trace.state.battlefield.some((oid) => isCreatureObject(trace.state, oid))) return trace;
      let cur = trace;
      const nodes = [...cur.state.battlefield].filter((oid) => {
        const obj = tryObject(cur.state, oid);
        if (obj === undefined) return false;
        return obj.card.abilities.some(
          (ab) =>
            ab.kind === 'triggered' &&
            ab.effects.some(
              (e) => e.kind === 'pareto37dClassicRemovalAndBounce' && e.mode === 'sacrificeSelfIfNoCreatures',
            ),
        );
      });
      for (const oid of nodes) {
        if (cur.state.battlefield.includes(oid)) {
          cur = sacrificePermanent(cur, oid, controllerOf(cur.state, oid));
        }
      }
      return cur;
    },
  ],
};
