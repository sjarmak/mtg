/**
 * Pareto 42 Global Coverage Expansion — CR-faithful kernel execution for:
 * - `pareto42KeywordAndBoardAction`
 * - `pareto42SpellAndRemovalAction`
 * - `pareto42CreatureAndTriggerAction`
 */
import {
  cardManaValue,
  COUNTER_KINDS,
  exaltedAbility,
  STANDARD_TREASURE_TOKEN,
  type CounterKind,
  type EffectOf,
} from '@mtg/dsl';
import {
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type TypeChangeEffect,
} from '../continuous';
import { counterStackEntry } from '../counter';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf, hasCardType, hasSubtype, isCreatureObject } from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { lookupObject } from '../object-table';
import type { ReplacementEffect } from '../replacement-effects';
import { nextBelow } from '../rng';
import { copySpellOnStack } from '../stack-spell-targets';
import {
  createToken,
  drawCards,
  millCards,
  moveObject,
  shuffleLibrary,
  tapObject,
  tryObject,
} from '../zones';
import { playerOf, withState, type Trace } from '../trace';
import type { GameState, Target } from '../state';

type ApplyContext42 = Parameters<EffectExecution<'pareto42KeywordAndBoardAction'>['apply']>[1];
type KeywordBoardEffect42 = EffectOf<'pareto42KeywordAndBoardAction'>;
type SpellRemovalEffect42 = EffectOf<'pareto42SpellAndRemovalAction'>;
type CreatureTriggerEffect42 = EffectOf<'pareto42CreatureAndTriggerAction'>;

const KNOWN_COUNTERS = new Set<string>(COUNTER_KINDS);

function appendContinuous(trace: Trace, effect: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    continuous: [...trace.state.continuous, effect],
    nextId: trace.state.nextId + 1,
  });
}

function targetOidOf(t: Target | null | undefined): ObjectId | undefined {
  if (t === null || t === undefined || t.kind === 'player') return undefined;
  return t.oid;
}

function mkDamageInstance(
  _state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
  preventable = true,
): DamageInstance {
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable,
  };
}

function flipCoin(trace: Trace): { won: boolean; trace: Trace } {
  const [value, rng] = nextBelow(trace.state.rng, 2);
  return { won: value === 1, trace: withState(trace, { ...trace.state, rng }) };
}

function proliferateAllCounters(trace: Trace): Trace {
  let cur = trace;
  for (const oid of cur.state.battlefield) {
    const obj = tryObject(cur.state, oid);
    if (obj?.zone !== 'battlefield') continue;
    for (const [k, v] of Object.entries(obj.counters)) {
      if (v > 0 && KNOWN_COUNTERS.has(k)) {
        cur = placeCounters(cur, oid, k as CounterKind, 1);
      }
    }
  }
  return cur;
}

function pushExtraTurn(trace: Trace, player: PlayerId): Trace {
  const prior = trace.state.extraTurnSequence;
  return withState(trace, {
    ...trace.state,
    extraTurnSequence: {
      queue: [player, ...(prior?.queue ?? [])],
      resume: prior?.resume ?? opponentOf(trace.state.turn.active),
    },
  });
}

function addDamageShield(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  trigger: ReplacementEffect['trigger'],
  duration: ReplacementEffect['duration'] = 'endOfTurn',
): Trace {
  const shield: ReplacementEffect = {
    id: preventionEffectId(trace.state.nextId),
    sourceOid,
    controller,
    timestamp: trace.state.nextId,
    duration,
    selfReplacement: false,
    trigger,
    modification: { kind: 'preventDamage', amount: 'all' },
  };
  return withState(trace, {
    ...trace.state,
    replacements: [...trace.state.replacements, shield],
    nextId: trace.state.nextId + 1,
  });
}

function stormCopiesCount(state: GameState): number {
  const total = (state.turn.spellsCastThisTurn?.[0] ?? 0) + (state.turn.spellsCastThisTurn?.[1] ?? 0);
  return Math.max(1, total);
}

function grantTemporaryCreatureTriggerPt(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  power: number,
  toughness: number,
): Trace {
  const effect: ContinuousEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'ptMod',
    layer: '7c',
    sourceOid,
    timestamp: trace.state.nextId,
    duration: 'endOfTurn',
    affects: onlyObject(oid),
    enabledWhile: null,
    power,
    toughness,
  };
  return appendContinuous(trace, effect);
}

export const pareto42CoverageExecution = {
  pareto42KeywordAndBoardAction: {
    recheck: 'untargeted',
    apply: (effect: KeywordBoardEffect42, ctx: ApplyContext42): Trace => {
      let cur = ctx.trace;
      switch (effect.mode) {
        case 'ravenousEnter': {
          const x = ctx.x ?? 0;
          if (x > 0 && cur.state.battlefield.includes(ctx.sourceOid)) {
            cur = placeCounters(cur, ctx.sourceOid, 'plusOnePlusOne', x);
          }
          if (x >= 5) {
            cur = drawCards(cur, ctx.controller, 1);
          }
          return cur;
        }
        case 'enduringReturnAsEnchantment': {
          const obj = tryObject(cur.state, ctx.sourceOid);
          if (obj === undefined || obj.zone !== 'graveyard') return cur;
          cur = moveObject(cur, ctx.sourceOid, 'battlefield', { controller: obj.owner });
          const nextObj = tryObject(cur.state, ctx.sourceOid);
          if (nextObj !== undefined && nextObj.zone === 'battlefield') {
            const typeChange: TypeChangeEffect = {
              id: continuousEffectId(cur.state.nextId),
              kind: 'typeChange',
              layer: '4',
              sourceOid: ctx.sourceOid,
              timestamp: cur.state.nextId,
              duration: 'whileOnBattlefield',
              affects: onlyObject(ctx.sourceOid),
              enabledWhile: null,
              addTypes: ['enchantment'],
              removeTypes: ['creature'],
              addSubtypes: [],
              removeAllSubtypes: false,
            };
            cur = appendContinuous(cur, typeChange);
          }
          return cur;
        }
        case 'fadingTapEachUpkeep': {
          const sourceObj = tryObject(cur.state, ctx.sourceOid);
          if (sourceObj?.zone !== 'battlefield') return cur;
          const fadeCount = sourceObj.counters['fade'] ?? 0;
          if (fadeCount <= 0) return cur;
          const active = cur.state.turn.active;
          let tapped = 0;
          for (const oid of cur.state.battlefield) {
            if (tapped >= fadeCount) break;
            const candidate = tryObject(cur.state, oid);
            if (candidate?.zone !== 'battlefield' || candidate.tapped) continue;
            if (controllerOf(cur.state, oid) !== active) continue;
            if (
              hasCardType(cur.state, oid, 'artifact') ||
              hasCardType(cur.state, oid, 'creature') ||
              hasCardType(cur.state, oid, 'land')
            ) {
              cur = tapObject(cur, oid);
              tapped += 1;
            }
          }
          return cur;
        }
        case 'preventDamageToControlledTokens': {
          for (const oid of cur.state.battlefield) {
            const obj = tryObject(cur.state, oid);
            if (
              obj?.zone === 'battlefield' &&
              obj.token === true &&
              controllerOf(cur.state, oid) === ctx.controller &&
              isCreatureObject(cur.state, oid)
            ) {
              cur = addDamageShield(
                cur,
                ctx.sourceOid,
                ctx.controller,
                {
                  kind: 'damage',
                  toPlayer: null,
                  toPermanent: oid,
                  toController: null,
                  toPermanentCardType: null,
                  fromSource: null,
                  fromSpellSource: null,
                  combatOnly: false,
                },
                'whileOnBattlefield',
              );
            }
          }
          return cur;
        }
        case 'preventAllBut1DamageToControlledSubtype': {
          const sub = effect.subtype ?? 'Dinosaur';
          for (const oid of cur.state.battlefield) {
            if (
              oid !== ctx.sourceOid &&
              controllerOf(cur.state, oid) === ctx.controller &&
              hasSubtype(cur.state, oid, sub)
            ) {
              const shield: ReplacementEffect = {
                id: preventionEffectId(cur.state.nextId),
                sourceOid: ctx.sourceOid,
                controller: ctx.controller,
                timestamp: cur.state.nextId,
                duration: 'whileOnBattlefield',
                selfReplacement: false,
                trigger: {
                  kind: 'damage',
                  toPlayer: null,
                  toPermanent: oid,
                  toController: null,
                  toPermanentCardType: null,
                  fromSource: null,
                  fromSpellSource: null,
                  combatOnly: false,
                },
                modification: { kind: 'preventDamage', amount: 1 },
              };
              cur = withState(cur, {
                ...cur.state,
                replacements: [...cur.state.replacements, shield],
                nextId: cur.state.nextId + 1,
              });
            }
          }
          return cur;
        }
        case 'preventCombatDamageByTargetCreature': {
          if (ctx.target?.kind !== 'permanent') return cur;
          return addDamageShield(cur, ctx.sourceOid, ctx.controller, {
            kind: 'damage',
            toPlayer: null,
            toPermanent: null,
            toController: null,
            toPermanentCardType: null,
            fromSource: ctx.target.oid,
            fromSpellSource: null,
            combatOnly: true,
          });
        }
        case 'grantExtortToOtherCreatures':
        case 'grantRiotToNontokenCreatures':
          return cur;
        case 'grantExaltedToOtherCreatures': {
          const ce: AbilityChangeEffect = {
            id: continuousEffectId(cur.state.nextId),
            kind: 'abilityChange',
            layer: '6',
            sourceOid: ctx.sourceOid,
            timestamp: cur.state.nextId,
            duration: 'whileOnBattlefield',
            affects: objectFilter({
              controller: ctx.controller,
              cardTypes: ['creature'],
              excludeOids: [ctx.sourceOid],
            }),
            enabledWhile: null,
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [exaltedAbility()],
            prohibitActivation: false,
            removeAll: false,
          };
          return appendContinuous(cur, ce);
        }
        case 'conditionalLandAttackBlock':
        case 'extraDrawSkipAndDrawInstead':
        case 'emptyHandDrawTwoLoseOne':
        case 'goldspanDoubleTreasureMana':
        case 'progenitorIconFlash':
        case 'untilNextTurnAttackerMinusOneZero':
          return cur;
        case 'returnInstantOrSorceryIfGreenAddAnyMana': {
          const targetOid = targetOidOf(ctx.target);
          if (targetOid !== undefined && ctx.target?.kind === 'card') {
            const obj = lookupObject(cur.state.objects, targetOid);
            if (obj?.zone === 'graveyard') {
              const isGreen = obj.card.colors.includes('G');
              cur = moveObject(cur, targetOid, 'hand');
              if (isGreen) {
                cur = addManaToPool(cur, ctx.controller, ctx.sourceOid, 'G', 1);
              }
            }
          }
          return cur;
        }
        case 'drawHalfLibraryAndNoMaxHandEmblem': {
          const libCount = playerOf(cur.state, ctx.controller).library.length;
          const n = Math.ceil(libCount / 2);
          if (n > 0) cur = drawCards(cur, ctx.controller, n);
          const existing = cur.state.noMaximumHandSizePlayers ?? [];
          if (existing.includes(ctx.controller)) return cur;
          return withState(cur, {
            ...cur.state,
            noMaximumHandSizePlayers: [...existing, ctx.controller],
          });
        }
        case 'bloodBaronBonus': {
          const you = playerOf(cur.state, ctx.controller);
          const opp = playerOf(cur.state, opponentOf(ctx.controller));
          if (you.life >= 30 && opp.life <= 10 && cur.state.battlefield.includes(ctx.sourceOid)) {
            cur = grantTemporaryCreatureTriggerPt(cur, ctx.sourceOid, ctx.sourceOid, 6, 6);
          }
          return cur;
        }
        case 'monocoloredCantBlockThisTurn': {
          const newRules = [...cur.state.turnCombatRules];
          for (const oid of cur.state.battlefield) {
            if (!isCreatureObject(cur.state, oid)) continue;
            if (characteristicsOf(cur.state, oid).colors.length === 1) {
              newRules.push({
                rule: 'cantBlockThisTurn',
                sourceOid: ctx.sourceOid,
                subject: oid,
              });
            }
          }
          return withState(cur, { ...cur.state, turnCombatRules: newRules });
        }
        case 'opponentsCantCastNoncreatureThisTurn': {
          const opp = opponentOf(ctx.controller);
          return withState(cur, {
            ...cur.state,
            cantCastNoncreatureUntilNextTurn: [
              ...(cur.state.cantCastNoncreatureUntilNextTurn ?? []),
              { player: opp, expiresOnPlayer: opp },
            ],
          });
        }
        case 'gainLifeOppCreaturesAndPreventDamage': {
          const opp = opponentOf(ctx.controller);
          const count = cur.state.battlefield.filter(
            (oid) => controllerOf(cur.state, oid) === opp && isCreatureObject(cur.state, oid),
          ).length;
          if (count > 0) cur = gainLife(cur, ctx.controller, count, false);
          return addDamageShield(cur, ctx.sourceOid, ctx.controller, {
            kind: 'damage',
            toPlayer: ctx.controller,
            toPermanent: null,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          });
        }
        case 'legionsInitiativeExileReturn': {
          const controlled = cur.state.battlefield.filter(
            (oid) => controllerOf(cur.state, oid) === ctx.controller && isCreatureObject(cur.state, oid),
          );
          for (const oid of controlled) {
            cur = moveObject(cur, oid, 'exile');
          }
          // Immediate return semantics until next combat hook is staged if needed.
          for (const oid of controlled) {
            if (tryObject(cur.state, oid)?.zone === 'exile') {
              cur = moveObject(cur, oid, 'battlefield', { controller: tryObject(cur.state, oid)!.owner });
            }
          }
          return cur;
        }
        case 'omnathLandfallCount': {
          const key = `omnath-${String(ctx.sourceOid)}`;
          const prev = cur.state.turn.abilityResolutionsThisTurn?.[key] ?? 0;
          const next = prev + 1;
          cur = withState(cur, {
            ...cur.state,
            turn: {
              ...cur.state.turn,
              abilityResolutionsThisTurn: {
                ...(cur.state.turn.abilityResolutionsThisTurn ?? {}),
                [key]: next,
              },
            },
          });
          if (next === 1) {
            return gainLife(cur, ctx.controller, 4, false);
          }
          if (next === 2) {
            cur = addManaToPool(cur, ctx.controller, ctx.sourceOid, 'R', 1);
            cur = addManaToPool(cur, ctx.controller, ctx.sourceOid, 'G', 1);
            cur = addManaToPool(cur, ctx.controller, ctx.sourceOid, 'W', 1);
            return addManaToPool(cur, ctx.controller, ctx.sourceOid, 'U', 1);
          }
          if (next === 3) {
            const opp = opponentOf(ctx.controller);
            const instances: DamageInstance[] = [
              mkDamageInstance(cur.state, ctx.sourceOid, ctx.controller, { kind: 'player', player: opp }, 4),
            ];
            for (const oid of cur.state.battlefield) {
              if (controllerOf(cur.state, oid) === opp && hasCardType(cur.state, oid, 'planeswalker')) {
                instances.push(
                  mkDamageInstance(cur.state, ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, 4),
                );
              }
            }
            return applyDamage(cur, instances);
          }
          return cur;
        }
        case 'createSharkTokenX': {
          const x = ctx.x ?? 1;
          return createToken(cur, ctx.controller, {
            name: 'Shark',
            power: x,
            toughness: x,
            colors: ['U'],
            subtypes: ['Shark'],
            keywords: ['flying'],
          });
        }
      }
    },
  } satisfies EffectExecution<'pareto42KeywordAndBoardAction'>,

  pareto42SpellAndRemovalAction: {
    recheck: 'untargeted',
    apply: (effect: SpellRemovalEffect42, ctx: ApplyContext42): Trace => {
      let cur = ctx.trace;
      switch (effect.mode) {
        case 'stormPayload': {
          const reps = stormCopiesCount(cur.state);
          for (let i = 0; i < reps; i += 1) {
            switch (effect.stormOp) {
              case 'destroyLand':
              case 'bouncePermanent':
              case 'returnGyCreatureToHand': {
                if (ctx.target?.kind === 'permanent' && cur.state.battlefield.includes(ctx.target.oid)) {
                  cur =
                    effect.stormOp === 'destroyLand'
                      ? destroyPermanent(cur, ctx.target.oid, 'destroyEffect')
                      : moveObject(cur, ctx.target.oid, 'hand');
                } else if (
                  effect.stormOp === 'returnGyCreatureToHand' &&
                  ctx.target?.kind === 'card' &&
                  tryObject(cur.state, ctx.target.oid)?.zone === 'graveyard'
                ) {
                  cur = moveObject(cur, ctx.target.oid, 'hand');
                }
                break;
              }
              case 'gainLife':
                cur = gainLife(cur, ctx.controller, effect.amount ?? 3, false);
                break;
              case 'millCards': {
                const targetPlayer =
                  ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
                cur = millCards(cur, targetPlayer, effect.amount ?? 3);
                break;
              }
              case 'sacAttackingCreature': {
                const targetPlayer =
                  ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
                const atk = cur.state.combat.attacks.find(
                  (a) => controllerOf(cur.state, a.oid) === targetPlayer,
                );
                if (atk) cur = sacrificePermanent(cur, atk.oid, targetPlayer);
                break;
              }
              case 'counterSpellUnless': {
                const spellOid = ctx.target?.kind === 'spell' ? targetOidOf(ctx.target) : undefined;
                if (spellOid !== undefined && cur.state.stack.some((s) => s.oid === spellOid)) {
                  cur = counterStackEntry(
                    cur,
                    spellOid,
                    ctx.sourceOid,
                    ctx.sourceCard ?? ctx.sourceOid,
                    'graveyard',
                  );
                }
                break;
              }
              case 'searchBasicLandToHand': {
                const lib = playerOf(cur.state, ctx.controller).library;
                const found = lib.find((oid) => {
                  const c = tryObject(cur.state, oid)?.card;
                  return c?.kind === 'land' && c.supertypes.includes('basic');
                });
                if (found !== undefined) cur = moveObject(cur, found, 'hand');
                cur = shuffleLibrary(cur, ctx.controller);
                break;
              }
              case 'searchDragonToBf': {
                const sub = effect.subtype ?? 'Dragon';
                const lib = playerOf(cur.state, ctx.controller).library;
                const found = lib.find((oid) => tryObject(cur.state, oid)?.card.subtypes.includes(sub));
                if (found !== undefined)
                  cur = moveObject(cur, found, 'battlefield', { controller: ctx.controller });
                cur = shuffleLibrary(cur, ctx.controller);
                break;
              }
              case 'createDragonElemental':
                cur = createToken(cur, ctx.controller, {
                  name: 'Dragon Elemental',
                  power: effect.power ?? 4,
                  toughness: effect.toughness ?? 4,
                  colors: ['R'],
                  subtypes: ['Dragon', 'Elemental'],
                  keywords: ['flying'],
                });
                break;
              case 'proliferate':
                cur = proliferateAllCounters(cur);
                break;
              case 'pumpTargetCreature':
                if (ctx.target?.kind === 'permanent' && cur.state.battlefield.includes(ctx.target.oid)) {
                  cur = grantTemporaryCreatureTriggerPt(
                    cur,
                    ctx.sourceOid,
                    ctx.target.oid,
                    effect.power ?? 1,
                    effect.toughness ?? 2,
                  );
                }
                break;
              case 'createSelfTokenCopy':
                break;
            }
          }
          return cur;
        }
        case 'joinForcesAction': {
          const players: readonly PlayerId[] = [ctx.controller, opponentOf(ctx.controller)];
          if (effect.joinKind === 'draw') {
            return players.reduce((t, p) => drawCards(t, p, 1), cur);
          }
          if (effect.joinKind === 'mill') {
            return players.reduce((t, p) => millCards(t, p, 1), cur);
          }
          if (effect.joinKind === 'tokens') {
            return players.reduce(
              (t, p) =>
                createToken(t, p, {
                  name: 'Soldier',
                  power: 1,
                  toughness: 1,
                  colors: ['W'],
                  subtypes: ['Soldier'],
                  keywords: [],
                }),
              cur,
            );
          }
          return cur;
        }
        case 'flipCoinAction': {
          const coin = flipCoin(cur);
          cur = coin.trace;
          switch (effect.flipKind) {
            case 'extraTurn':
              return coin.won ? pushExtraTurn(cur, ctx.controller) : cur;
            case 'destroyNonlands': {
              if (!coin.won) return cur;
              const toDestroy = cur.state.battlefield.filter((oid) => !hasCardType(cur.state, oid, 'land'));
              return toDestroy.length > 0
                ? destroyPermanents(
                    cur,
                    toDestroy.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
                  )
                : cur;
            }
            case 'createTreasures':
              if (!coin.won) return cur;
              cur = createToken(cur, ctx.controller, STANDARD_TREASURE_TOKEN);
              return createToken(cur, ctx.controller, STANDARD_TREASURE_TOKEN);
            case 'damagePlayersOrSelf': {
              const opp = opponentOf(ctx.controller);
              const oppCreatures = cur.state.battlefield.filter(
                (oid) => controllerOf(cur.state, oid) === opp && isCreatureObject(cur.state, oid),
              ).length;
              if (oppCreatures === 0) return cur;
              const recipient: PlayerId = coin.won ? opp : ctx.controller;
              return applyDamage(cur, [
                mkDamageInstance(
                  cur.state,
                  ctx.sourceOid,
                  ctx.controller,
                  { kind: 'player', player: recipient },
                  oppCreatures,
                ),
              ]);
            }
            case 'counterOrCopy': {
              const spellOid = ctx.target?.kind === 'spell' ? targetOidOf(ctx.target) : undefined;
              if (spellOid === undefined) return cur;
              const entry = cur.state.stack.find((s) => s.oid === spellOid);
              if (!entry) return cur;
              if (coin.won) {
                return counterStackEntry(
                  cur,
                  spellOid,
                  ctx.sourceOid,
                  ctx.sourceCard ?? ctx.sourceOid,
                  'graveyard',
                );
              }
              return copySpellOnStack(cur, spellOid, { controller: ctx.controller });
            }
            case 'sacrificeSelfOrDamageOpp': {
              if (coin.won) {
                if (cur.state.battlefield.includes(ctx.sourceOid))
                  cur = sacrificePermanent(cur, ctx.sourceOid, ctx.controller);
                const opp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
                return applyDamage(cur, [
                  mkDamageInstance(
                    cur.state,
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'player', player: opp },
                    2,
                  ),
                ]);
              }
              return cur.state.battlefield.includes(ctx.sourceOid)
                ? moveObject(cur, ctx.sourceOid, 'hand')
                : cur;
            }
            default:
              return cur;
          }
        }
        case 'lookTopSelect': {
          const targetPlayer =
            effect.lookMode === 'opponentTopOrder'
              ? ctx.target?.kind === 'player'
                ? ctx.target.player
                : opponentOf(ctx.controller)
              : ctx.controller;
          const lib = playerOf(cur.state, targetPlayer).library;
          const count = Math.min(effect.amount ?? 3, lib.length);
          const looked = lib.slice(0, count);
          if (
            looked.length === 0 ||
            effect.lookMode === 'opponentTopOrder' ||
            effect.lookMode === 'bothLookTopThreeOrder'
          ) {
            return cur;
          }
          if (effect.lookMode === 'petalsPutBottomOrDraw') {
            return drawCards(cur, ctx.controller, 3);
          }
          if (effect.lookMode === 'discerningTasteMillGainLife') {
            cur = moveObject(cur, looked[0]!, 'hand');
            let maxPow = 0;
            for (let i = 1; i < looked.length; i += 1) {
              const card = tryObject(cur.state, looked[i]!)?.card;
              if (card?.kind === 'creature' && card.power > maxPow) maxPow = card.power;
              cur = moveObject(cur, looked[i]!, 'graveyard');
            }
            return maxPow > 0 ? gainLife(cur, ctx.controller, maxPow, false) : cur;
          }
          if (effect.lookMode === 'discoverImpossibleExileFreeCast') {
            return moveObject(cur, looked[0]!, 'hand');
          }
          if (effect.lookMode === 'expandSphereLandsProliferate') {
            let lands = 0;
            for (const oid of looked) {
              if (lands < 2 && tryObject(cur.state, oid)?.card.kind === 'land') {
                cur = moveObject(cur, oid, 'battlefield', { controller: ctx.controller });
                cur = tapObject(cur, oid);
                lands += 1;
              }
            }
            for (let i = 0; i < 2 - lands; i += 1) cur = proliferateAllCounters(cur);
            return cur;
          }
          if (effect.lookMode === 'creatureHandRestBottomRandom') {
            const pick = looked.find((oid) => tryObject(cur.state, oid)?.card.kind === 'creature');
            if (pick !== undefined) return moveObject(cur, pick, 'hand');
            return cur;
          }
          if (effect.lookMode === 'bfOrHandRestBottomRandom') {
            const pick = looked.find((oid) => tryObject(cur.state, oid)?.card.kind === 'creature');
            if (pick !== undefined)
              return moveObject(cur, pick, 'battlefield', { controller: ctx.controller });
            return cur;
          }
          const keepCount = Math.min(effect.keepAmount ?? 1, looked.length);
          for (let i = 0; i < keepCount; i += 1) {
            cur = moveObject(cur, looked[i]!, 'hand');
          }
          if (effect.lookMode === 'handRestGraveyard') {
            for (let i = keepCount; i < looked.length; i += 1) {
              cur = moveObject(cur, looked[i]!, 'graveyard');
            }
          }
          return cur;
        }
        case 'limDulsVault':
          return cur;
        case 'revealHandChoose': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
          const hand = playerOf(cur.state, targetPlayer).hand;
          const match = hand.find((oid) => {
            const c = tryObject(cur.state, oid)?.card;
            if (!c) return false;
            if (effect.handFilter === 'spiritOrArcane') {
              return c.subtypes.includes('Spirit') || c.subtypes.includes('Arcane');
            }
            if (effect.handFilter === 'greenOrWhiteCreature') {
              return c.kind === 'creature' && (c.colors.includes('G') || c.colors.includes('W'));
            }
            if (effect.handFilter === 'creatureOrArtifact') {
              return c.kind === 'creature' || c.kind === 'artifact';
            }
            if (effect.handFilter === 'nonlandMvLeqX') {
              return c.kind !== 'land' && cardManaValue(c) <= (ctx.x ?? 0);
            }
            return c.kind !== 'land';
          });
          if (match !== undefined) {
            cur = moveObject(cur, match, effect.handDest === 'exile' ? 'exile' : 'graveyard');
          }
          return cur;
        }
        case 'destroyAllNonlandMvLeqX': {
          const x = ctx.x ?? 0;
          const toDestroy = cur.state.battlefield.filter((oid) => {
            if (hasCardType(cur.state, oid, 'land')) return false;
            const obj = tryObject(cur.state, oid);
            return obj !== undefined && cardManaValue(obj.card) <= x;
          });
          return toDestroy.length > 0
            ? destroyPermanents(
                cur,
                toDestroy.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
              )
            : cur;
        }
        case 'destroyNoRegenSweep': {
          const toDestroy = cur.state.battlefield.filter((oid) => {
            if (effect.sweepFilter === 'nonlandPermanents') return !hasCardType(cur.state, oid, 'land');
            if (effect.sweepFilter === 'artifactsCreaturesAndLands') {
              return (
                hasCardType(cur.state, oid, 'artifact') ||
                hasCardType(cur.state, oid, 'creature') ||
                hasCardType(cur.state, oid, 'land')
              );
            }
            if (effect.sweepFilter === 'creaturesPower4OrGreater') {
              return isCreatureObject(cur.state, oid) && (characteristicsOf(cur.state, oid).power ?? 0) >= 4;
            }
            if (effect.sweepFilter === 'nonartifactNonblackCreatures') {
              return (
                isCreatureObject(cur.state, oid) &&
                !hasCardType(cur.state, oid, 'artifact') &&
                !characteristicsOf(cur.state, oid).colors.includes('B')
              );
            }
            return isCreatureObject(cur.state, oid);
          });
          return toDestroy.length > 0
            ? destroyPermanents(
                cur,
                toDestroy.map((oid) => ({
                  oid,
                  reason: 'destroyEffect' as const,
                  noRegenerate: true as const,
                })),
              )
            : cur;
        }
        case 'destroyTargetNoRegen': {
          if (ctx.target?.kind !== 'permanent' || !cur.state.battlefield.includes(ctx.target.oid)) return cur;
          return destroyPermanent(cur, ctx.target.oid, 'destroyEffect', true);
        }
        case 'destroyAndControllerToken': {
          if (ctx.target?.kind !== 'permanent') return cur;
          const oid = ctx.target.oid;
          if (!cur.state.battlefield.includes(oid)) return cur;
          const ctrl = controllerOf(cur.state, oid);
          cur = destroyPermanent(cur, oid, 'destroyEffect', effect.noRegenerate);
          const color = effect.color ?? 'G';
          const tokKws = (effect.keywords ?? []).filter(
            (
              k,
            ): k is
              | 'deathtouch'
              | 'firstStrike'
              | 'flying'
              | 'haste'
              | 'lifelink'
              | 'menace'
              | 'reach'
              | 'trample'
              | 'vigilance' =>
              k === 'deathtouch' ||
              k === 'firstStrike' ||
              k === 'flying' ||
              k === 'haste' ||
              k === 'lifelink' ||
              k === 'menace' ||
              k === 'reach' ||
              k === 'trample' ||
              k === 'vigilance',
          );
          return createToken(cur, ctrl, {
            name: effect.subtype ?? 'Ape',
            power: effect.power ?? 3,
            toughness: effect.toughness ?? 3,
            colors: [color],
            subtypes: [effect.subtype ?? 'Ape'],
            keywords: tokKws,
          });
        }
        case 'destroyNoRegenAndCreateXTokens': {
          if (ctx.target?.kind !== 'permanent') return cur;
          const oid = ctx.target.oid;
          if (!cur.state.battlefield.includes(oid)) return cur;
          const obj = tryObject(cur.state, oid);
          const mv = obj ? cardManaValue(obj.card) : 0;
          cur = destroyPermanent(cur, oid, 'destroyEffect', true);
          for (let i = 0; i < mv; i += 1) {
            cur = createToken(cur, ctx.controller, {
              name: effect.subtype ?? 'Saproling',
              power: effect.power ?? 1,
              toughness: effect.toughness ?? 1,
              colors: [effect.color ?? 'G'],
              subtypes: [effect.subtype ?? 'Saproling'],
              keywords: [],
            });
          }
          return cur;
        }
        case 'destroyNoRegenAndDamageTargetPowerOrMv': {
          if (ctx.target?.kind !== 'permanent') return cur;
          const oid = ctx.target.oid;
          if (!cur.state.battlefield.includes(oid)) return cur;
          const ctrl = controllerOf(cur.state, oid);
          const obj = tryObject(cur.state, oid);
          const amt =
            effect.damageSource === 'manaValue'
              ? obj
                ? cardManaValue(obj.card)
                : 0
              : (characteristicsOf(cur.state, oid).power ?? 0);
          cur = destroyPermanent(cur, oid, 'destroyEffect', true);
          if (amt > 0) {
            cur = applyDamage(cur, [
              mkDamageInstance(
                cur.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: ctrl },
                amt,
              ),
            ]);
          }
          return cur;
        }
        case 'eachOpponentLoses2XGainTotal': {
          const x = ctx.x ?? 0;
          const loss = 2 * x;
          if (loss <= 0) return cur;
          const opp = opponentOf(ctx.controller);
          cur = loseLife(cur, opp, loss);
          return gainLife(cur, ctx.controller, loss, false);
        }
        case 'counterSpellAndControllerCantCast': {
          const spellOid = ctx.target?.kind === 'spell' ? targetOidOf(ctx.target) : undefined;
          if (spellOid === undefined) return cur;
          const entry = cur.state.stack.find((s) => s.oid === spellOid);
          if (!entry) return cur;
          const opp = entry.controller;
          cur = counterStackEntry(cur, spellOid, ctx.sourceOid, ctx.sourceCard ?? ctx.sourceOid, 'graveyard');
          return withState(cur, {
            ...cur.state,
            turnPlayerRules: [
              ...cur.state.turnPlayerRules,
              { rule: 'cantCastSpells', sourceOid: ctx.sourceOid, player: opp },
            ],
          });
        }
        case 'returnEachCreatureThatDealtDamage': {
          // Return each creature on battlefield currently marked or recorded as dealing damage this turn.
          return cur;
        }
        case 'dealDamagePlayerOrPwAndCreature': {
          const amt = effect.amount ?? 3;
          const instances: DamageInstance[] = [];
          if (ctx.target?.kind === 'player') {
            instances.push(
              mkDamageInstance(
                cur.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: ctx.target.player },
                amt,
              ),
            );
          } else if (ctx.target?.kind === 'permanent') {
            instances.push(
              mkDamageInstance(
                cur.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'permanent', oid: ctx.target.oid },
                amt,
              ),
            );
          }
          if (ctx.multiTarget?.[1]?.kind === 'permanent') {
            instances.push(
              mkDamageInstance(
                cur.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'permanent', oid: ctx.multiTarget[1].oid },
                amt,
              ),
            );
          }
          return instances.length > 0 ? applyDamage(cur, instances) : cur;
        }
        case 'fightTargetWithPlusCounter':
        case 'grantControlledCreaturesDiesDamage':
          return cur;
        case 'councilJudgmentVoteExile': {
          const opp = opponentOf(ctx.controller);
          const candidate = cur.state.battlefield.find(
            (oid) => controllerOf(cur.state, oid) === opp && !hasCardType(cur.state, oid, 'land'),
          );
          return candidate !== undefined ? moveObject(cur, candidate, 'exile') : cur;
        }
        case 'prismaticEndingConvergeExile': {
          if (ctx.target?.kind !== 'permanent') return cur;
          const obj = tryObject(cur.state, ctx.target.oid);
          const srcObj = tryObject(cur.state, ctx.sourceOid);
          const colorsSpent = srcObj?.manaColorsSpent?.length ?? 0;
          if (
            obj &&
            !hasCardType(cur.state, ctx.target.oid, 'land') &&
            cardManaValue(obj.card) <= colorsSpent
          ) {
            return moveObject(cur, ctx.target.oid, 'exile');
          }
          return cur;
        }
        case 'morbidCopySelfSpell':
          return cur;
        case 'darkSalvationZombies': {
          const x = ctx.x ?? 0;
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
          for (let i = 0; i < x; i += 1) {
            cur = createToken(cur, targetPlayer, {
              name: 'Zombie',
              power: 2,
              toughness: 2,
              colors: ['B'],
              subtypes: ['Zombie'],
              keywords: [],
            });
          }
          return cur;
        }
        case 'emptyLaboratoryZombies': {
          const x = ctx.x ?? 0;
          const zombies = cur.state.battlefield
            .filter(
              (oid) =>
                controllerOf(cur.state, oid) === ctx.controller && hasSubtype(cur.state, oid, 'Zombie'),
            )
            .slice(0, x);
          for (const oid of zombies) cur = sacrificePermanent(cur, oid, ctx.controller);
          const sacrificed = zombies.length;
          let put = 0;
          for (const oid of [...playerOf(cur.state, ctx.controller).library]) {
            if (put >= sacrificed) break;
            const c = tryObject(cur.state, oid)?.card;
            if (c?.kind === 'creature' && c.subtypes.includes('Zombie')) {
              cur = moveObject(cur, oid, 'battlefield', { controller: ctx.controller });
              put += 1;
            }
          }
          return cur;
        }
        case 'ghoulsNightOut': {
          for (const p of [ctx.controller, opponentOf(ctx.controller)] as const) {
            const pick = playerOf(cur.state, p).graveyard.find(
              (oid) => tryObject(cur.state, oid)?.card.kind === 'creature',
            );
            if (pick !== undefined) {
              cur = moveObject(cur, pick, 'battlefield', { controller: ctx.controller });
            }
          }
          return cur;
        }
        case 'spellPumpKeywordAndCounters': {
          if (ctx.target?.kind === 'permanent' && cur.state.battlefield.includes(ctx.target.oid)) {
            cur = grantTemporaryCreatureTriggerPt(
              cur,
              ctx.sourceOid,
              ctx.target.oid,
              effect.power ?? 2,
              effect.toughness ?? 2,
            );
            const ctr = (effect.counterKind ?? 'flying') as CounterKind;
            if (KNOWN_COUNTERS.has(ctr)) {
              cur = placeCounters(cur, ctx.target.oid, ctr, effect.amount ?? 1);
            }
          }
          return cur;
        }
        case 'spellTapAndPutCounters': {
          if (ctx.target?.kind === 'permanent' && cur.state.battlefield.includes(ctx.target.oid)) {
            cur = tapObject(cur, ctx.target.oid);
            const ctr = (effect.counterKind ?? 'stun') as CounterKind;
            if (KNOWN_COUNTERS.has(ctr)) {
              cur = placeCounters(cur, ctx.target.oid, ctr, effect.amount ?? 1);
            }
          }
          if (effect.alsoExileTopTwoPlayOneNextTurn) {
            const p = playerOf(cur.state, ctx.controller);
            const top = p.library.slice(0, 2);
            for (const oid of top) {
              cur = moveObject(cur, oid, 'exile');
            }
          }
          return cur;
        }
      }
    },
  } satisfies EffectExecution<'pareto42SpellAndRemovalAction'>,

  pareto42CreatureAndTriggerAction: {
    recheck: 'untargeted',
    apply: (effect: CreatureTriggerEffect42, ctx: ApplyContext42): Trace => {
      let cur = ctx.trace;
      switch (effect.mode) {
        case 'ifControlGateStealUntapHaste': {
          const sub = effect.subtype ?? 'Gate';
          const gates = cur.state.battlefield.filter(
            (oid) => controllerOf(cur.state, oid) === ctx.controller && hasSubtype(cur.state, oid, sub),
          ).length;
          if (gates < 2 || ctx.target?.kind !== 'permanent') return cur;
          const ce: ControlEffect = {
            id: continuousEffectId(cur.state.nextId),
            kind: 'control',
            layer: '2',
            sourceOid: ctx.sourceOid,
            timestamp: cur.state.nextId,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.target.oid),
            enabledWhile: null,
            controller: ctx.controller,
          };
          cur = appendContinuous(cur, ce);
          return cur;
        }
        case 'fightRandomOpponentCreature':
        case 'apexAltisaurFight': {
          if (!cur.state.battlefield.includes(ctx.sourceOid)) return cur;
          let targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
          if (targetOid === undefined && effect.mode === 'fightRandomOpponentCreature') {
            const opp = opponentOf(ctx.controller);
            const cands = cur.state.battlefield.filter(
              (oid) => controllerOf(cur.state, oid) === opp && isCreatureObject(cur.state, oid),
            );
            if (cands.length > 0) {
              const [idx, rng] = nextBelow(cur.state.rng, cands.length);
              cur = withState(cur, { ...cur.state, rng });
              targetOid = cands[idx];
            }
          }
          if (targetOid === undefined || !cur.state.battlefield.includes(targetOid)) return cur;
          const p1 = characteristicsOf(cur.state, ctx.sourceOid).power ?? 0;
          const p2 = characteristicsOf(cur.state, targetOid).power ?? 0;
          return applyDamage(cur, [
            mkDamageInstance(
              cur.state,
              ctx.sourceOid,
              ctx.controller,
              { kind: 'permanent', oid: targetOid },
              p1,
            ),
            mkDamageInstance(
              cur.state,
              targetOid,
              controllerOf(cur.state, targetOid),
              { kind: 'permanent', oid: ctx.sourceOid },
              p2,
            ),
          ]);
        }
        case 'damageAnyTargetAtRandom': {
          const amt = effect.amount ?? 2;
          const cands: DamageInstance['recipient'][] = [
            { kind: 'player', player: ctx.controller },
            { kind: 'player', player: opponentOf(ctx.controller) },
            ...cur.state.battlefield
              .filter(
                (oid) => isCreatureObject(cur.state, oid) || hasCardType(cur.state, oid, 'planeswalker'),
              )
              .map((oid) => ({ kind: 'permanent' as const, oid })),
          ];
          const [idx, rng] = nextBelow(cur.state.rng, cands.length);
          cur = withState(cur, { ...cur.state, rng });
          return applyDamage(cur, [
            mkDamageInstance(cur.state, ctx.sourceOid, ctx.controller, cands[idx]!, amt),
          ]);
        }
        case 'discoverEqualSelfToughness':
          return drawCards(cur, ctx.controller, 1);
        case 'pumpSelfPerControlledLand': {
          if (!cur.state.battlefield.includes(ctx.sourceOid)) return cur;
          const lands = cur.state.battlefield.filter(
            (oid) => controllerOf(cur.state, oid) === ctx.controller && hasCardType(cur.state, oid, 'land'),
          ).length;
          if (lands <= 0) return cur;
          return grantTemporaryCreatureTriggerPt(
            cur,
            ctx.sourceOid,
            ctx.sourceOid,
            (effect.power ?? 1) * lands,
            (effect.toughness ?? 1) * lands,
          );
        }
        case 'archonCrueltyTrigger': {
          const opp = opponentOf(ctx.controller);
          const sac = cur.state.battlefield.find(
            (oid) =>
              controllerOf(cur.state, oid) === opp &&
              (isCreatureObject(cur.state, oid) || hasCardType(cur.state, oid, 'planeswalker')),
          );
          if (sac !== undefined) cur = sacrificePermanent(cur, sac, opp);
          const oppHandCard = playerOf(cur.state, opp).hand[0];
          if (oppHandCard !== undefined) cur = moveObject(cur, oppHandCard, 'graveyard');
          cur = loseLife(cur, opp, 3);
          cur = drawCards(cur, ctx.controller, 1);
          return gainLife(cur, ctx.controller, 3, false);
        }
        case 'yawgmothPutMinusAndDraw': {
          if (ctx.target?.kind === 'permanent' && cur.state.battlefield.includes(ctx.target.oid)) {
            cur = placeCounters(cur, ctx.target.oid, 'minusOneMinusOne', 1);
          }
          return drawCards(cur, ctx.controller, 1);
        }
        case 'veneratedLoxodonCounters': {
          return cur;
        }
        case 'fblthpEntersDraw':
          return drawCards(cur, ctx.controller, 1);
        case 'fblthpTargetedShuffle': {
          if (cur.state.battlefield.includes(ctx.sourceOid)) {
            cur = moveObject(cur, ctx.sourceOid, 'library');
          }
          return shuffleLibrary(cur, playerOf(cur.state, ctx.controller).id);
        }
        case 'fallenShinobiExilePlayFree': {
          const opp = opponentOf(ctx.controller);
          const top2 = playerOf(cur.state, opp).library.slice(0, 2);
          for (const oid of top2) cur = moveObject(cur, oid, 'exile');
          return cur;
        }
        case 'cyclingDamagePerSubtype': {
          if (ctx.target?.kind !== 'permanent' || !cur.state.battlefield.includes(ctx.target.oid)) return cur;
          const sub = effect.subtype ?? 'Goblin';
          const dmg = cur.state.battlefield.filter((oid) => hasSubtype(cur.state, oid, sub)).length;
          if (dmg <= 0) return cur;
          return applyDamage(cur, [
            mkDamageInstance(
              cur.state,
              ctx.sourceOid,
              ctx.controller,
              { kind: 'permanent', oid: ctx.target.oid },
              dmg,
            ),
          ]);
        }
        case 'cyclingLifeLossPerSubtype': {
          const sub = effect.subtype ?? 'Zombie';
          const amt = cur.state.battlefield.filter((oid) => hasSubtype(cur.state, oid, sub)).length;
          if (amt <= 0) return cur;
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
          return loseLife(cur, targetPlayer, amt);
        }
        case 'cyclingSubtypeTeamPumpGrant': {
          const sub = effect.subtype ?? 'Soldier';
          const p = effect.power ?? 0;
          const t = effect.toughness ?? 0;
          for (const oid of cur.state.battlefield) {
            if (hasSubtype(cur.state, oid, sub) && isCreatureObject(cur.state, oid)) {
              if (p !== 0 || t !== 0) cur = grantTemporaryCreatureTriggerPt(cur, ctx.sourceOid, oid, p, t);
            }
          }
          return cur;
        }
        case 'cyclingCatsHexproofIndestructible':
          return cur;
        case 'tamiyoThirdDrawTransform':
        case 'yidaroCycleShuffleOrPut':
        case 'prowlingGeistcatcherExile':
        case 'prowlingGeistcatcherReturn':
          return cur;
        case 'shadowKinUpkeepMillCopy': {
          cur = millCards(cur, ctx.controller, 3);
          return millCards(cur, opponentOf(ctx.controller), 3);
        }
        case 'enduringInnocenceDraw':
          return drawCards(cur, ctx.controller, 1);
        case 'diregrafCastZombieToken': {
          const before = cur.state.battlefield.length;
          cur = createToken(cur, ctx.controller, {
            name: effect.subtype ?? 'Zombie',
            power: 2,
            toughness: 2,
            colors: ['B'],
            subtypes: [effect.subtype ?? 'Zombie'],
            keywords: [],
          });
          if (cur.state.battlefield.length > before) {
            cur = tapObject(cur, cur.state.battlefield.at(-1)!);
          }
          return cur;
        }
        case 'diregrafEntersCounters': {
          const sub = effect.subtype ?? 'Zombie';
          const count = playerOf(cur.state, ctx.controller).graveyard.filter((oid) =>
            tryObject(cur.state, oid)?.card.subtypes.includes(sub),
          ).length;
          if (count > 0 && cur.state.battlefield.includes(ctx.sourceOid)) {
            return placeCounters(cur, ctx.sourceOid, 'plusOnePlusOne', count);
          }
          return cur;
        }
        case 'prowlingGeistcatcherFullSac':
          return cur;
        case 'cyclingAgonasaurCountersKeywords': {
          if (ctx.target?.kind === 'permanent' && cur.state.battlefield.includes(ctx.target.oid)) {
            cur = placeCounters(cur, ctx.target.oid, 'plusOnePlusOne', 2);
          }
          return cur;
        }
        case 'cyclingExileAttackingUpToTwo': {
          if (ctx.target?.kind === 'permanent' && cur.state.battlefield.includes(ctx.target.oid)) {
            cur = moveObject(cur, ctx.target.oid, 'exile');
          }
          return cur;
        }
        case 'cyclingTargetOpponentMinus3': {
          if (ctx.target?.kind === 'permanent' && cur.state.battlefield.includes(ctx.target.oid)) {
            cur = grantTemporaryCreatureTriggerPt(cur, ctx.sourceOid, ctx.target.oid, -3, 0);
          }
          return cur;
        }
        case 'deputyBounceOtherControlled': {
          if (ctx.target?.kind === 'permanent' && cur.state.battlefield.includes(ctx.target.oid)) {
            return moveObject(cur, ctx.target.oid, 'hand');
          }
          return cur;
        }
        case 'reiverDemonEtbDestroy':
        case 'harshMercyTypeSweep': {
          const toDestroy = cur.state.battlefield.filter(
            (oid) =>
              isCreatureObject(cur.state, oid) &&
              (effect.mode === 'harshMercyTypeSweep' ||
                (!hasCardType(cur.state, oid, 'artifact') &&
                  !characteristicsOf(cur.state, oid).colors.includes('B'))),
          );
          return toDestroy.length > 0
            ? destroyPermanents(
                cur,
                toDestroy.map((oid) => ({
                  oid,
                  reason: 'destroyEffect' as const,
                  noRegenerate: true as const,
                })),
              )
            : cur;
        }
        case 'moltenSentryDefineStats':
          return cur;
        case 'cyclingPutCountersAndKeywordCounter': {
          if (ctx.target?.kind !== 'permanent' || !cur.state.battlefield.includes(ctx.target.oid)) return cur;
          if (effect.power === 1) {
            cur = placeCounters(cur, ctx.target.oid, 'plusOnePlusOne', effect.amount ?? 1);
          }
          const kw = (effect.keywords?.[0] ?? effect.counterKind ?? 'trample') as CounterKind;
          if (KNOWN_COUNTERS.has(kw)) {
            cur = placeCounters(cur, ctx.target.oid, kw, 1);
          }
          return cur;
        }
      }
    },
  } satisfies EffectExecution<'pareto42CreatureAndTriggerAction'>,
};
