/**
 * Pareto 37C — Pure, universal, CR-faithful kernel execution for Classic
 * Standard & Modern (2011–2017+) tournament matchup effect families.
 */
import {
  cardManaValue,
  KEYWORDS,
  printedCardTypes,
  type Card,
  type CardFilter,
  type Color,
  type GrantableKeyword,
  type Keyword,
  type KeywordAbility,
} from '@mtg/dsl';
import {
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type PtModEffect,
} from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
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
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { linkExileToSource } from '../source-linked-exile';
import type { GameState, Target } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, withState, type Trace } from '../trace';
import {
  drawCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

const KEYWORD_SET = new Set<string>(KEYWORDS);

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

function appendKeywordsUntilEot(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  grants: readonly GrantableKeyword[],
): Trace {
  const addKeywords: Keyword[] = [];
  const addKeywordAbilities: KeywordAbility[] = [];
  for (const kw of grants) {
    if (KEYWORD_SET.has(kw)) {
      addKeywords.push(kw as Keyword);
    } else if (
      kw === 'hexproof' ||
      kw === 'indestructible' ||
      kw === 'shroud' ||
      kw === 'doubleStrike' ||
      kw === 'infect'
    ) {
      addKeywordAbilities.push({ kind: kw });
    }
  }
  if (addKeywords.length === 0 && addKeywordAbilities.length === 0) return trace;
  return appendContinuousEffects(trace, [
    (id, timestamp): AbilityChangeEffect => ({
      id,
      timestamp,
      kind: 'abilityChange',
      layer: '6',
      sourceOid,
      duration: 'endOfTurn',
      affects: onlyObject(targetOid),
      enabledWhile: null,
      addKeywords,
      removeKeywords: [],
      addKeywordAbilities,
      removeKeywordAbilities: [],
      addAbilities: [],
      prohibitActivation: false,
      removeAll: false,
    }),
  ]);
}

function mkDamageInstance(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
  preventable: boolean,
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

function distinctGraveyardCardTypes(state: GameState, player: PlayerId): number {
  const types = new Set<string>();
  for (const oid of playerOf(state, player).graveyard) {
    const obj = tryObject(state, oid);
    if (obj === undefined) continue;
    for (const t of printedCardTypes(obj.card)) types.add(t);
  }
  return types.size;
}

function evaluateClassicCondition(
  state: GameState,
  controller: PlayerId,
  condition:
    'mainPhaseCast' | 'ferocious' | 'delirium' | 'metalcraft' | 'morbid' | 'threshold' | 'raid' | 'landfall',
): boolean {
  switch (condition) {
    case 'mainPhaseCast':
      return (
        state.turn.active === controller &&
        (state.turn.step === 'precombatMain' || state.turn.step === 'postcombatMain')
      );
    case 'ferocious':
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller && isCreatureObject(state, oid) && powerOf(state, oid) >= 4,
      );
    case 'delirium':
      return distinctGraveyardCardTypes(state, controller) >= 4;
    case 'metalcraft': {
      let artifacts = 0;
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) === controller && hasCardType(state, oid, 'artifact')) {
          artifacts += 1;
        }
      }
      return artifacts >= 3;
    }
    case 'morbid':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.creature && d.died);
    case 'threshold':
      return playerOf(state, controller).graveyard.length >= 7;
    case 'raid':
      return state.turn.playersWhoAttackedWithCreatureThisTurn.includes(controller);
    case 'landfall':
      return (state.turn.landsEnteredThisTurn?.[controller] ?? 0) > 0;
  }
}

function resolveDynamicCount(
  state: GameState,
  controller: PlayerId,
  x: number,
  source:
    | 'chosenX'
    | 'halfChosenXRoundDown'
    | 'landsYouControl'
    | 'landsInYourGraveyard'
    | 'creaturesYouControl'
    | 'artifactsYouControl'
    | 'cardsInYourGraveyard'
    | 'instantsSorceriesInGraveyard',
): number {
  switch (source) {
    case 'chosenX':
      return Math.max(0, x);
    case 'halfChosenXRoundDown':
      return Math.floor(Math.max(0, x) / 2);
    case 'landsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      ).length;
    case 'landsInYourGraveyard':
      return playerOf(state, controller).graveyard.filter((oid) => {
        const obj = tryObject(state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('land');
      }).length;
    case 'creaturesYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      ).length;
    case 'artifactsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'artifact'),
      ).length;
    case 'cardsInYourGraveyard':
      return playerOf(state, controller).graveyard.length;
    case 'instantsSorceriesInGraveyard':
      return playerOf(state, controller).graveyard.filter((oid) => {
        const obj = tryObject(state, oid);
        if (obj === undefined) return false;
        const ts = printedCardTypes(obj.card);
        return ts.includes('instant') || ts.includes('sorcery');
      }).length;
  }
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
  if (filter.subtypes !== undefined && filter.subtypes.length > 0) {
    const subs = 'subtypes' in card ? card.subtypes : [];
    const basic = card.kind === 'land' && card.basicLandType !== undefined ? [card.basicLandType] : [];
    const allSubs = [...subs, ...basic];
    if (!filter.subtypes.some((s) => allSubs.includes(s))) return false;
  }
  if (filter.colors !== undefined && filter.colors.length > 0) {
    if (!filter.colors.some((c) => card.colors.includes(c))) return false;
  }
  if (filter.maxManaValue !== undefined && cardManaValue(card) > filter.maxManaValue) return false;
  return true;
}

function deterministicScry(trace: Trace, player: PlayerId, count: number): Trace {
  if (count <= 0) return trace;
  const lib = playerOf(trace.state, player).library;
  if (lib.length <= 1) return trace;
  const peek = lib.slice(0, Math.min(count, lib.length));
  const rest = lib.slice(peek.length);
  const keep: ObjectId[] = [];
  const bottom: ObjectId[] = [];
  const landsControlled = trace.state.battlefield.filter(
    (oid) => controllerOf(trace.state, oid) === player && hasCardType(trace.state, oid, 'land'),
  ).length;
  for (const oid of peek) {
    const obj = tryObject(trace.state, oid);
    if (obj === undefined) continue;
    const isLand = printedCardTypes(obj.card).includes('land');
    if (isLand && landsControlled >= 5) {
      bottom.push(oid);
    } else {
      keep.push(oid);
    }
  }
  const players = [...trace.state.players] as [
    (typeof trace.state.players)[0],
    (typeof trace.state.players)[1],
  ];
  players[player] = {
    ...players[player],
    library: [...keep, ...rest, ...bottom],
  };
  return withState(trace, { ...trace.state, players });
}

function discardDeterministic(trace: Trace, player: PlayerId, count: number): Trace {
  let cur = trace;
  for (let i = 0; i < count; i += 1) {
    const hand = playerOf(cur.state, player).hand;
    if (hand.length === 0) break;
    const oid = hand[0]!;
    cur = moveObject(cur, oid, 'graveyard');
  }
  return cur;
}

export const pareto37cClassicMatchupsExecution = {
  pareto37cClassicControlAndCombat: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let cur = ctx.trace;
      if (effect.mode === 'gainControlCompound') {
        const targetOid = targetOidOf(ctx.target);
        if (targetOid === undefined) return cur;
        const targetObj = tryObject(cur.state, targetOid);
        if (targetObj === undefined || targetObj.zone !== 'battlefield') return cur;

        const builders: ((
          id: ReturnType<typeof continuousEffectId>,
          timestamp: number,
        ) => ContinuousEffect)[] = [
          (id, timestamp): ControlEffect => ({
            id,
            timestamp,
            kind: 'control',
            layer: '2',
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(targetOid),
            enabledWhile: null,
            controller: ctx.controller,
          }),
        ];
        if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
          builders.push((id, timestamp): PtModEffect => ({
            id,
            timestamp,
            kind: 'ptMod',
            layer: '7c',
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(targetOid),
            enabledWhile: null,
            power: effect.powerDelta ?? 0,
            toughness: effect.toughnessDelta ?? 0,
          }));
        }
        cur = appendContinuousEffects(cur, builders);

        if (effect.plusOneCounters !== undefined) {
          cur = placeCounters(cur, targetOid, 'plusOnePlusOne', effect.plusOneCounters);
        }
        if (effect.untap === true) {
          cur = untapObject(cur, targetOid);
        }
        const grants: GrantableKeyword[] = [];
        if (effect.grantHaste === true) grants.push('haste');
        if (effect.grantKeywords !== undefined) {
          for (const kw of effect.grantKeywords) {
            if (!grants.includes(kw)) grants.push(kw);
          }
        }
        if (grants.length > 0) {
          cur = appendKeywordsUntilEot(cur, ctx.sourceOid, targetOid, grants);
        }
        if (effect.sacrificeAtEndStep === true) {
          const live = tryObject(cur.state, targetOid);
          if (live !== undefined && live.zone === 'battlefield') {
            cur = withState(cur, {
              ...cur.state,
              delayedSacrificeAtEndStep: [
                ...(cur.state.delayedSacrificeAtEndStep ?? []),
                {
                  oid: targetOid,
                  incarnation: live.incarnation ?? 0,
                  controller: ctx.controller,
                },
              ],
            });
          }
        }
        return cur;
      }

      if (effect.mode === 'conditionalCombatPump') {
        const targetOid = targetOidOf(ctx.target) ?? ctx.sourceOid;
        const targetObj = tryObject(cur.state, targetOid);
        if (targetObj === undefined || targetObj.zone !== 'battlefield') return cur;
        const condMet =
          effect.condition !== undefined &&
          evaluateClassicCondition(cur.state, ctx.controller, effect.condition);

        let pDelta = effect.powerDelta ?? 0;
        let tDelta = effect.toughnessDelta ?? 0;
        if (condMet && (effect.altPowerDelta !== undefined || effect.altToughnessDelta !== undefined)) {
          pDelta = effect.altPowerDelta ?? 0;
          tDelta = effect.altToughnessDelta ?? 0;
        } else if (condMet) {
          pDelta += effect.bonusPowerDelta ?? 0;
          tDelta += effect.bonusToughnessDelta ?? 0;
        }
        if (pDelta !== 0 || tDelta !== 0) {
          cur = appendContinuousEffects(cur, [
            (id, timestamp): PtModEffect => ({
              id,
              timestamp,
              kind: 'ptMod',
              layer: '7c',
              sourceOid: ctx.sourceOid,
              duration: 'endOfTurn',
              affects: onlyObject(targetOid),
              enabledWhile: null,
              power: pDelta,
              toughness: tDelta,
            }),
          ]);
        }
        const grants: GrantableKeyword[] = [...(effect.grantKeywords ?? [])];
        if (condMet && effect.bonusKeywords !== undefined) {
          for (const kw of effect.bonusKeywords) {
            if (!grants.includes(kw)) grants.push(kw);
          }
        }
        if (grants.length > 0) {
          cur = appendKeywordsUntilEot(cur, ctx.sourceOid, targetOid, grants);
        }
        return cur;
      }

      // putCountersOnGroup
      const counterKind = effect.counter ?? 'plusOnePlusOne';
      const count = effect.plusOneCounters ?? 1;
      const scope = effect.groupScope ?? 'eachOtherSubtypeYouControl';
      const matching = cur.state.battlefield.filter((oid) => {
        if (controllerOf(cur.state, oid) !== ctx.controller) return false;
        if (!isCreatureObject(cur.state, oid)) return false;
        if (
          (scope === 'eachOtherSubtypeYouControl' || scope === 'eachOtherCreatureYouControl') &&
          oid === ctx.sourceOid
        ) {
          return false;
        }
        if (
          (scope === 'eachOtherSubtypeYouControl' || scope === 'eachSubtypeYouControl') &&
          effect.subtype !== undefined
        ) {
          return hasSubtype(cur.state, oid, effect.subtype);
        }
        return true;
      });
      for (const oid of matching) {
        cur = placeCounters(cur, oid, counterKind, count);
      }
      return cur;
    },
  },

  pareto37cClassicDamageAndDiscard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let cur = ctx.trace;
      const chosenX = ctx.x ?? 0;
      const dmgAmount =
        effect.useX === true
          ? Math.max(0, chosenX)
          : effect.countBy !== undefined
            ? resolveDynamicCount(cur.state, ctx.controller, chosenX, effect.countBy)
            : (effect.amount ?? 1);
      const preventable = effect.unpreventable !== true;

      if (effect.mode === 'attackedTargetDamage') {
        if (dmgAmount <= 0) return cur;
        const attack = cur.state.combat.attacks.find((a) => a.oid === ctx.sourceOid);
        const recipient: DamageInstance['recipient'] =
          attack === undefined
            ? { kind: 'player', player: opponentOf(ctx.controller) }
            : typeof attack.defender === 'number'
              ? { kind: 'player', player: attack.defender }
              : { kind: 'permanent', oid: attack.defender.oid };
        return applyDamage(cur, [
          mkDamageInstance(cur.state, ctx.sourceOid, ctx.controller, recipient, dmgAmount, preventable),
        ]);
      }

      if (effect.mode === 'eachOpponentAndPlaneswalkerDamage') {
        if (dmgAmount <= 0) return cur;
        const opp = opponentOf(ctx.controller);
        const instances: DamageInstance[] = [
          mkDamageInstance(
            cur.state,
            ctx.sourceOid,
            ctx.controller,
            { kind: 'player', player: opp },
            dmgAmount,
            preventable,
          ),
        ];
        for (const oid of cur.state.battlefield) {
          if (controllerOf(cur.state, oid) === opp && hasCardType(cur.state, oid, 'planeswalker')) {
            instances.push(
              mkDamageInstance(
                cur.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'permanent', oid },
                dmgAmount,
                preventable,
              ),
            );
          }
        }
        return applyDamage(cur, instances);
      }

      if (effect.mode === 'eachOpponentDrain') {
        if (dmgAmount <= 0) return cur;
        const opp = opponentOf(ctx.controller);
        cur = applyDamage(cur, [
          mkDamageInstance(
            cur.state,
            ctx.sourceOid,
            ctx.controller,
            { kind: 'player', player: opp },
            dmgAmount,
            preventable,
          ),
        ]);
        return gainLife(cur, ctx.controller, dmgAmount, false);
      }

      // filteredUnpreventableDamage
      const targetOid = targetOidOf(ctx.target);
      const targetPlayer = targetPlayerOf(ctx.target);

      if (targetOid !== undefined) {
        const targetObj = tryObject(cur.state, targetOid);
        if (targetObj === undefined || targetObj.zone !== 'battlefield') return cur;
        const targetChars = characteristicsOf(cur.state, targetOid);
        const targetCtrl = controllerOf(cur.state, targetOid);
        const targetIsNonColor =
          effect.ifNonColorSacrificeLand !== undefined &&
          !targetChars.colors.includes(effect.ifNonColorSacrificeLand);

        const instances: DamageInstance[] = [];
        if (dmgAmount > 0) {
          instances.push(
            mkDamageInstance(
              cur.state,
              ctx.sourceOid,
              ctx.controller,
              { kind: 'permanent', oid: targetOid },
              dmgAmount,
              preventable,
            ),
          );
          if (effect.alsoDamageSameName === true) {
            for (const oid of cur.state.battlefield) {
              if (oid === targetOid) continue;
              if (!isCreatureObject(cur.state, oid)) continue;
              if (characteristicsOf(cur.state, oid).name === targetChars.name) {
                instances.push(
                  mkDamageInstance(
                    cur.state,
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'permanent', oid },
                    dmgAmount,
                    preventable,
                  ),
                );
              }
            }
          }
          cur = applyDamage(cur, instances);
        }

        if (targetIsNonColor && dmgAmount > 0) {
          const landOid = cur.state.battlefield.find(
            (oid) => controllerOf(cur.state, oid) === ctx.controller && hasCardType(cur.state, oid, 'land'),
          );
          if (landOid !== undefined) {
            cur = sacrificePermanent(cur, landOid, ctx.controller);
          }
        }
        if (effect.targetControllerDiscards !== undefined) {
          const disc =
            effect.targetControllerDiscards === 'sameAsDamage' ? dmgAmount : effect.targetControllerDiscards;
          if (disc > 0) cur = discardDeterministic(cur, targetCtrl, disc);
        }
        return cur;
      }

      if (targetPlayer !== undefined) {
        if (dmgAmount > 0) {
          cur = applyDamage(cur, [
            mkDamageInstance(
              cur.state,
              ctx.sourceOid,
              ctx.controller,
              { kind: 'player', player: targetPlayer },
              dmgAmount,
              preventable,
            ),
          ]);
        }
        if (effect.targetControllerDiscards !== undefined) {
          const disc =
            effect.targetControllerDiscards === 'sameAsDamage' ? dmgAmount : effect.targetControllerDiscards;
          if (disc > 0) cur = discardDeterministic(cur, targetPlayer, disc);
        }
      }
      return cur;
    },
  },

  pareto37cClassicLandAndManaFlow: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let cur = ctx.trace;
      switch (effect.mode) {
        case 'sacrificeAnyNumberSearchLands': {
          const controlledLands = cur.state.battlefield.filter(
            (oid) => controllerOf(cur.state, oid) === ctx.controller && hasCardType(cur.state, oid, 'land'),
          );
          const libraryLands = playerOf(cur.state, ctx.controller).library.filter((oid) => {
            const obj = tryObject(cur.state, oid);
            return obj !== undefined && printedCardTypes(obj.card).includes('land');
          });
          const sacCount = Math.min(controlledLands.length, libraryLands.length);
          for (let i = 0; i < sacCount; i += 1) {
            const landOid = controlledLands[i]!;
            if (tryObject(cur.state, landOid)?.zone === 'battlefield') {
              cur = sacrificePermanent(cur, landOid, ctx.controller);
            }
          }
          const toPut = playerOf(cur.state, ctx.controller)
            .library.filter((oid) => {
              const obj = tryObject(cur.state, oid);
              return obj !== undefined && printedCardTypes(obj.card).includes('land');
            })
            .slice(0, sacCount);
          for (const oid of toPut) {
            cur = moveObject(cur, oid, 'battlefield', {
              controller: ctx.controller,
              ...(effect.tapped === true ? { tapped: true } : {}),
            });
          }
          cur = shuffleLibrary(cur, ctx.controller);
          return cur;
        }
        case 'extraLandPlaysThisTurn': {
          const add = effect.count ?? 1;
          const existing = cur.state.turn.extraLandPlaysThisTurn ?? [0, 0];
          const next: readonly [number, number] =
            ctx.controller === 0 ? [existing[0] + add, existing[1]] : [existing[0], existing[1] + add];
          return withState(cur, {
            ...cur.state,
            turn: { ...cur.state.turn, extraLandPlaysThisTurn: next },
          });
        }
        case 'addAnyCombinationMana': {
          const amount = effect.count ?? 2;
          const palette: readonly Color[] = effect.colors ?? ['R', 'G', 'U', 'W', 'B'];
          const handColors: Color[] = [];
          for (const oid of playerOf(cur.state, ctx.controller).hand) {
            const obj = tryObject(cur.state, oid);
            if (obj === undefined) continue;
            for (const c of obj.card.colors) {
              if (palette.includes(c) && !handColors.includes(c)) handColors.push(c);
            }
          }
          const chosenPalette = handColors.length > 0 ? handColors : palette;
          for (let i = 0; i < amount; i += 1) {
            const color = chosenPalette[i % chosenPalette.length]!;
            cur = addManaToPool(cur, ctx.controller, ctx.sourceOid, color, 1);
          }
          if (effect.drawCount !== undefined && effect.drawCount > 0) {
            cur = drawCards(cur, ctx.controller, effect.drawCount);
          }
          return cur;
        }
        case 'conditionalSearchLibrary': {
          const condMet =
            effect.condition !== undefined &&
            evaluateClassicCondition(cur.state, ctx.controller, effect.condition);
          const activeFilter: CardFilter =
            (condMet ? effect.enhancedFilter : effect.baseFilter) ??
            (condMet ? { cardTypes: ['creature', 'land'] } : { supertypes: ['basic'], cardTypes: ['land'] });
          const lib = playerOf(cur.state, ctx.controller).library;
          const candidates = lib.filter((oid) => {
            const obj = tryObject(cur.state, oid);
            return obj !== undefined && cardMatchesFilter(obj.card, activeFilter);
          });
          if (candidates.length > 0) {
            const chosen = condMet
              ? candidates.reduce((best, oid) => {
                  const bCard = tryObject(cur.state, best)?.card;
                  const cCard = tryObject(cur.state, oid)?.card;
                  if (bCard === undefined || cCard === undefined) return best;
                  return cardManaValue(cCard) > cardManaValue(bCard) ? oid : best;
                }, candidates[0]!)
              : candidates[0]!;
            const dest = effect.searchDestination ?? 'hand';
            if (dest === 'hand') {
              cur = moveObject(cur, chosen, 'hand');
            } else {
              cur = moveObject(cur, chosen, 'battlefield', {
                controller: ctx.controller,
                ...(dest === 'battlefieldTapped' ? { tapped: true } : {}),
              });
            }
          }
          cur = shuffleLibrary(cur, ctx.controller);
          return cur;
        }
        case 'sacrificeDisjunctiveAndDraw': {
          const types = effect.sacrificeCardTypes ?? ['creature', 'land'];
          const sacOid = cur.state.battlefield.find(
            (oid) =>
              controllerOf(cur.state, oid) === ctx.controller &&
              types.some((t) => hasCardType(cur.state, oid, t)),
          );
          if (sacOid !== undefined) {
            cur = sacrificePermanent(cur, sacOid, ctx.controller);
          }
          cur = drawCards(cur, ctx.controller, effect.drawCount ?? 1);
          return cur;
        }
      }
    },
  },

  pareto37cClassicZoneAndCardFlow: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let cur = ctx.trace;
      const chosenX = ctx.x ?? 0;
      switch (effect.mode) {
        case 'revealTopToHandLoseMvLife': {
          const maxIterations = effect.repeatable === true ? 60 : 1;
          for (let i = 0; i < maxIterations; i += 1) {
            const lib = playerOf(cur.state, ctx.controller).library;
            if (lib.length === 0) break;
            if (effect.repeatable === true && i > 0) {
              const nextCard = tryObject(cur.state, lib[0]!)?.card;
              const nextMv = nextCard !== undefined ? cardManaValue(nextCard) : 0;
              if (playerOf(cur.state, ctx.controller).life - nextMv <= 5) break;
            }
            const topOid = lib[0]!;
            const topObj = tryObject(cur.state, topOid);
            if (topObj === undefined) break;
            const mv = cardManaValue(topObj.card);
            cur = moveObject(cur, topOid, 'hand');
            if (mv > 0) cur = loseLife(cur, ctx.controller, mv);
          }
          return cur;
        }
        case 'scryThenDraw': {
          cur = deterministicScry(cur, ctx.controller, effect.scryCount ?? 1);
          cur = drawCards(cur, ctx.controller, effect.drawCount ?? 1);
          return cur;
        }
        case 'conditionalEachPlayerDrawThenDestroyAll': {
          const minPower = effect.minPower ?? 4;
          const drawCount = effect.drawCount ?? 1;
          const players: readonly PlayerId[] = [0, 1];
          for (const p of players) {
            const hasBig = cur.state.battlefield.some(
              (oid) =>
                controllerOf(cur.state, oid) === p &&
                isCreatureObject(cur.state, oid) &&
                powerOf(cur.state, oid) >= minPower,
            );
            if (hasBig) cur = drawCards(cur, p, drawCount);
          }
          const creatures = cur.state.battlefield.filter((oid) => isCreatureObject(cur.state, oid));
          for (const oid of creatures) {
            if (tryObject(cur.state, oid)?.zone === 'battlefield') {
              cur = destroyPermanent(cur, oid, 'destroyEffect');
            }
          }
          return cur;
        }
        case 'scaledGainLifeAndDraw': {
          const x =
            effect.scaleBy !== undefined
              ? resolveDynamicCount(cur.state, ctx.controller, chosenX, effect.scaleBy)
              : Math.max(0, chosenX);
          if (x > 0) {
            cur = gainLife(cur, ctx.controller, x, false);
            cur = drawCards(cur, ctx.controller, x);
          }
          return cur;
        }
        case 'reanimateGraveyardMaxMvAndDelayedExile': {
          const maxMv = effect.useX === true ? Math.max(0, chosenX) : (effect.maxManaValue ?? 3);
          const gy = [...playerOf(cur.state, ctx.controller).graveyard];
          const reanimated: ObjectId[] = [];
          for (const oid of gy) {
            const obj = tryObject(cur.state, oid);
            if (obj === undefined) continue;
            if (!printedCardTypes(obj.card).includes('creature')) continue;
            if (cardManaValue(obj.card) > maxMv) continue;
            cur = moveObject(cur, oid, 'battlefield', { controller: ctx.controller });
            reanimated.push(oid);
          }
          if (reanimated.length > 0) {
            const sourceCard = tryObject(cur.state, ctx.sourceOid)?.card;
            cur = scheduleTokenDeparture(
              cur,
              {
                sourceOid: ctx.sourceOid,
                sourceCard,
                sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
                controller: ctx.controller,
              },
              { when: 'nextEndStep', action: 'exile' },
              reanimated,
            );
          }
          if (effect.exileSourceSpell === true) {
            const src = tryObject(cur.state, ctx.sourceOid);
            if (src !== undefined && src.zone !== 'exile') {
              cur = moveObject(cur, ctx.sourceOid, 'exile');
            }
          }
          return cur;
        }
        case 'exileFromHandOrGraveyard': {
          const opp = targetPlayerOf(ctx.target) ?? opponentOf(ctx.controller);
          const nonlandHand = playerOf(cur.state, opp).hand.filter((oid) => {
            const obj = tryObject(cur.state, oid);
            return obj !== undefined && !printedCardTypes(obj.card).includes('land');
          });
          if (nonlandHand.length > 0) {
            const best = nonlandHand.reduce((acc, oid) => {
              const aCard = tryObject(cur.state, acc)?.card;
              const bCard = tryObject(cur.state, oid)?.card;
              if (aCard === undefined || bCard === undefined) return acc;
              return cardManaValue(bCard) > cardManaValue(aCard) ? oid : acc;
            }, nonlandHand[0]!);
            cur = moveObject(cur, best, 'exile');
          } else {
            const gy = playerOf(cur.state, opp).graveyard;
            if (gy.length > 0) {
              cur = moveObject(cur, gy[0]!, 'exile');
            }
          }
          if (effect.loseLife !== undefined && effect.loseLife > 0) {
            cur = loseLife(cur, ctx.controller, effect.loseLife);
          }
          return cur;
        }
        case 'shuffleSelfAndScry': {
          const src = tryObject(cur.state, ctx.sourceOid);
          if (src !== undefined && src.zone !== 'library') {
            cur = putOnLibrary(cur, ctx.sourceOid, 'top');
            cur = shuffleLibrary(cur, src.owner);
          }
          cur = deterministicScry(cur, ctx.controller, effect.scryCount ?? 2);
          return cur;
        }
        case 'bounceAndForbidCastUntilNextTurn': {
          const targetOid = targetOidOf(ctx.target);
          if (targetOid === undefined) return cur;
          const targetObj = tryObject(cur.state, targetOid);
          if (targetObj === undefined || targetObj.zone !== 'battlefield') return cur;
          const cardName = characteristicsOf(cur.state, targetOid).name;
          const owner = targetObj.owner;
          cur = moveObject(cur, targetOid, 'hand');
          cur = withState(cur, {
            ...cur.state,
            cantCastCardNamesUntilNextTurn: [
              ...(cur.state.cantCastCardNamesUntilNextTurn ?? []),
              {
                cardName,
                opponent: owner,
                untilTurnOf: ctx.controller,
                createdTurn: cur.state.turn.number,
              },
            ],
          });
          return cur;
        }
        case 'opponentMaySacrificeToTapAndPumpSelf': {
          const opp = opponentOf(ctx.controller);
          const src = tryObject(cur.state, ctx.sourceOid);
          if (src === undefined || src.zone !== 'battlefield') return cur;
          const oppCreatures = cur.state.battlefield.filter(
            (oid) => controllerOf(cur.state, oid) === opp && isCreatureObject(cur.state, oid),
          );
          if (oppCreatures.length === 0) return cur;
          const weakest = oppCreatures.reduce((best, oid) =>
            powerOf(cur.state, oid) < powerOf(cur.state, best) ? oid : best,
          );
          cur = sacrificePermanent(cur, weakest, opp);
          cur = tapObject(cur, ctx.sourceOid);
          cur = placeCounters(cur, ctx.sourceOid, 'plusOnePlusOne', effect.plusOneCounters ?? 1);
          return cur;
        }
        case 'deliriumUpkeepLoseLife': {
          if (distinctGraveyardCardTypes(cur.state, ctx.controller) < 4) {
            cur = loseLife(cur, ctx.controller, effect.amount ?? 4);
          }
          return cur;
        }
        case 'exileMultiZoneLinked': {
          const maxCount = effect.count ?? 3;
          const src = tryObject(cur.state, ctx.sourceOid);
          const srcIncarnation = src?.incarnation;
          const exiled: ObjectId[] = [];
          const explicit = targetOidOf(ctx.target);
          if (explicit !== undefined && explicit !== ctx.sourceOid) {
            const obj = tryObject(cur.state, explicit);
            if (obj !== undefined && (obj.zone === 'battlefield' || obj.zone === 'graveyard')) {
              cur = moveObject(cur, explicit, 'exile');
              exiled.push(explicit);
            }
          }
          if (exiled.length < maxCount) {
            const opp = opponentOf(ctx.controller);
            const oppCreatures = cur.state.battlefield.filter(
              (oid) =>
                oid !== ctx.sourceOid &&
                !exiled.includes(oid) &&
                controllerOf(cur.state, oid) === opp &&
                isCreatureObject(cur.state, oid),
            );
            for (const oid of oppCreatures) {
              if (exiled.length >= maxCount) break;
              cur = moveObject(cur, oid, 'exile');
              exiled.push(oid);
            }
          }
          if (exiled.length > 0 && srcIncarnation !== undefined) {
            cur = linkExileToSource(cur, ctx.sourceOid, srcIncarnation, exiled);
          }
          return cur;
        }
        case 'selfLibraryMillAction': {
          const src = tryObject(cur.state, ctx.sourceOid);
          if (src === undefined || src.zone !== 'graveyard') return cur;
          if (effect.millOutcome === 'exileDrainOpponents') {
            const amt = effect.amount ?? 3;
            cur = moveObject(cur, ctx.sourceOid, 'exile');
            cur = applyDamage(cur, [
              mkDamageInstance(
                cur.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: opponentOf(ctx.controller) },
                amt,
                true,
              ),
            ]);
            cur = gainLife(cur, ctx.controller, amt, false);
            return cur;
          }
          return moveObject(cur, ctx.sourceOid, 'battlefield', { controller: ctx.controller });
        }
        case 'defendingPlayerExilesTop': {
          const opp = opponentOf(ctx.controller);
          const count = effect.count ?? 1;
          const top = playerOf(cur.state, opp).library.slice(0, count);
          for (const oid of top) {
            cur = moveObject(cur, oid, 'exile');
          }
          return cur;
        }
      }
    },
  },
} satisfies Partial<EffectExecutionTable>;
