/**
 * Pareto 28B kernel execution for dedicated non-duplicating activated ability & impulse-draw primitives.
 */
import {
  BASIC_LAND_TYPES,
  cardManaValue,
  COLORS,
  KEYWORDS,
  printedCardTypes,
  type BasicLandType,
  type Color,
  type GrantableKeyword,
  type Keyword,
  type KeywordAbility,
} from '@mtg/dsl';
import { attachEquipmentByEffect } from '../attach';
import { counterCount, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { lookupObject } from '../object-table';
import type { GameState } from '../state';
import { withState, type Trace } from '../trace';
import { drawCards, getObject, moveObject, tryObject } from '../zones';

const KEYWORD_SET = new Set<string>(KEYWORDS);

function appendContinuousEffects(
  trace: Trace,
  builders: readonly ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[],
): Trace {
  let state = trace.state;
  const added: ContinuousEffect[] = [];
  for (const build of builders) {
    const id = continuousEffectId(state.nextId);
    added.push(build(id, state.nextId));
    state = { ...state, nextId: state.nextId + 1 };
  }
  return withState(trace, { ...state, continuous: [...state.continuous, ...added] });
}

function splitGrantableKeywords(keywords: readonly GrantableKeyword[]): {
  readonly addKeywords: readonly Keyword[];
  readonly addKeywordAbilities: readonly KeywordAbility[];
} {
  const addKeywords: Keyword[] = [];
  const addKeywordAbilities: KeywordAbility[] = [];
  for (const kw of keywords) {
    if (KEYWORD_SET.has(kw)) {
      addKeywords.push(kw as Keyword);
    } else {
      addKeywordAbilities.push({ kind: kw } as KeywordAbility);
    }
  }
  return { addKeywords, addKeywordAbilities };
}

function mkDamage(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
): DamageInstance {
  const source = tryObject(state, sourceOid);
  const onField = source?.zone === 'battlefield';
  const chars = onField ? characteristicsOf(state, sourceOid) : undefined;
  return {
    sourceOid,
    ...(source === undefined ? {} : { sourceIncarnation: source.incarnation ?? 0 }),
    controller,
    recipient,
    amount,
    deathtouch: chars?.keywords.includes('deathtouch') ?? false,
    lifelink: chars?.keywords.includes('lifelink') ?? false,
    combat: false,
    preventable: true,
  };
}

function preferredBasicLandType(state: GameState, controller: PlayerId): BasicLandType {
  const hand = state.players[controller].hand;
  const colorCounts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const oid of hand) {
    const obj = tryObject(state, oid);
    if (obj === undefined) continue;
    for (const c of obj.card.colors) colorCounts[c] += 1;
  }
  const map: Record<Color, BasicLandType> = {
    W: 'Plains',
    U: 'Island',
    B: 'Swamp',
    R: 'Mountain',
    G: 'Forest',
  };
  let bestColor: Color = 'U';
  let bestCount = -1;
  for (const c of COLORS) {
    if (colorCounts[c] > bestCount) {
      bestCount = colorCounts[c];
      bestColor = c;
    }
  }
  return BASIC_LAND_TYPES.includes(map[bestColor]) ? map[bestColor] : 'Island';
}

export const pareto28bActivatedImpulseExecution = {
  adaptSelf: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source === undefined || source.zone !== 'battlefield') return ctx.trace;
      if (counterCount(source.counters, 'plusOnePlusOne') > 0) return ctx.trace;
      return placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', effect.count, ctx.controller);
    },
  },

  upgradeSelfCharacteristics: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source === undefined || source.zone !== 'battlefield') return ctx.trace;
      if (
        effect.ifSelfHasSubtype !== undefined &&
        !hasSubtype(ctx.trace.state, ctx.sourceOid, effect.ifSelfHasSubtype)
      ) {
        return ctx.trace;
      }
      let current = ctx.trace;
      const builders: ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[] =
        [];
      if (effect.subtypes !== undefined && effect.subtypes.length > 0) {
        const subtypes = [...effect.subtypes];
        builders.push((id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'whileSubjectRemains',
          enabledWhile: null,
          affects: onlyObject(ctx.sourceOid),
          kind: 'typeChange',
          layer: '4',
          addTypes: [],
          removeTypes: [],
          addSubtypes: subtypes,
          removeAllSubtypes: false,
          removeAllCreatureTypes: true,
        }));
      }
      if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
        const power = effect.basePower;
        const toughness = effect.baseToughness;
        builders.push((id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'whileSubjectRemains',
          enabledWhile: null,
          affects: onlyObject(ctx.sourceOid),
          kind: 'ptSet',
          layer: '7b',
          power,
          toughness,
        }));
      }
      if (effect.keywords !== undefined && effect.keywords.length > 0) {
        const { addKeywords, addKeywordAbilities } = splitGrantableKeywords(effect.keywords);
        builders.push((id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'whileSubjectRemains',
          enabledWhile: null,
          affects: onlyObject(ctx.sourceOid),
          kind: 'abilityChange',
          layer: '6',
          removeAll: false,
          addKeywords,
          removeKeywords: [],
          addKeywordAbilities,
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
        }));
      }
      if (effect.protectionFromEachOpponent === true) {
        builders.push((id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'whileSubjectRemains',
          enabledWhile: null,
          affects: onlyObject(ctx.sourceOid),
          kind: 'abilityChange',
          layer: '6',
          removeAll: false,
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [{ kind: 'hexproof' }],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
        }));
      }
      if (builders.length > 0) {
        current = appendContinuousEffects(current, builders);
      }
      if (effect.putPlusOneCounters !== undefined) {
        current = placeCounters(
          current,
          ctx.sourceOid,
          'plusOnePlusOne',
          effect.putPlusOneCounters,
          ctx.controller,
        );
      }
      return current;
    },
  },

  pumpSelfEitherWayUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source === undefined || source.zone !== 'battlefield') return ctx.trace;
      const currentToughness = toughnessOf(ctx.trace.state, ctx.sourceOid);
      // Prefer aggressive option A when it leaves the creature alive (> 0 toughness); otherwise defensive option B.
      const useA = currentToughness + effect.toughnessA > 0;
      const power = useA ? effect.powerA : effect.powerB;
      const toughness = useA ? effect.toughnessA : effect.toughnessB;
      return appendContinuousEffects(ctx.trace, [
        (id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'endOfTurn',
          enabledWhile: null,
          affects: onlyObject(ctx.sourceOid),
          kind: 'ptMod',
          layer: '7c',
          power,
          toughness,
        }),
      ]);
    },
  },

  becomeChosenCreatureTypeUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid =
        effect.target.kind === 'selfCreature'
          ? ctx.sourceOid
          : ctx.target?.kind === 'permanent'
            ? ctx.target.oid
            : undefined;
      if (oid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj === undefined || obj.zone !== 'battlefield') return ctx.trace;
      // Pick the most common creature subtype among controller's other creatures (avoiding Wall if excluded).
      const counts = new Map<string, number>();
      for (const candidate of ctx.trace.state.battlefield) {
        if (candidate === oid || controllerOf(ctx.trace.state, candidate) !== ctx.controller) continue;
        if (!isCreatureObject(ctx.trace.state, candidate)) continue;
        for (const sub of characteristicsOf(ctx.trace.state, candidate).subtypes) {
          if (effect.excludeWall === true && sub === 'Wall') continue;
          counts.set(sub, (counts.get(sub) ?? 0) + 1);
        }
      }
      let chosen = 'Illusion';
      let best = 0;
      for (const [sub, c] of counts) {
        if (c > best) {
          best = c;
          chosen = sub;
        }
      }
      return appendContinuousEffects(ctx.trace, [
        (id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'endOfTurn',
          enabledWhile: null,
          affects: onlyObject(oid),
          kind: 'typeChange',
          layer: '4',
          addTypes: [],
          removeTypes: [],
          addSubtypes: [chosen],
          removeAllSubtypes: false,
          removeAllCreatureTypes: true,
        }),
      ]);
    },
  },

  becomeColorOrColorlessUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid =
        effect.target.kind === 'selfCreature'
          ? ctx.sourceOid
          : ctx.target?.kind === 'permanent'
            ? ctx.target.oid
            : undefined;
      if (oid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj === undefined || obj.zone !== 'battlefield') return ctx.trace;
      const currentColors = characteristicsOf(ctx.trace.state, oid).colors;
      const nextColor: Color = COLORS.find((c) => !currentColors.includes(c)) ?? 'U';
      const setColors: readonly Color[] = effect.mode === 'colorless' ? [] : [nextColor];
      return appendContinuousEffects(ctx.trace, [
        (id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'endOfTurn',
          enabledWhile: null,
          affects: onlyObject(oid),
          kind: 'colorChange',
          layer: '5',
          setColors,
          addColors: [],
        }),
      ]);
    },
  },

  eachControlledLandBecomesChosenBasicTypeUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const landType = preferredBasicLandType(ctx.trace.state, ctx.controller);
      const lands = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && hasCardType(ctx.trace.state, oid, 'land'),
      );
      if (lands.length === 0) return ctx.trace;
      return appendContinuousEffects(
        ctx.trace,
        lands.map((oid) => (id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'endOfTurn',
          enabledWhile: null,
          affects: onlyObject(oid),
          kind: 'typeChange',
          layer: '4',
          addTypes: [],
          removeTypes: [],
          addSubtypes: [],
          removeAllSubtypes: false,
          replaceLandTypesWithBasic: landType,
        })),
      );
    },
  },

  lookAtTopCardsOfLibrary: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetPlayer =
        effect.target.kind !== 'noTarget' && ctx.target?.kind === 'player'
          ? ctx.target.player
          : ctx.controller;
      if (effect.mayPutIntoGraveyard !== true) return ctx.trace;
      const top = ctx.trace.state.players[targetPlayer].library[0];
      if (top === undefined) return ctx.trace;
      // If looking at an opponent's library and it's a nonland card, mill it.
      if (targetPlayer !== ctx.controller) {
        const card = getObject(ctx.trace.state, top).card;
        if (!printedCardTypes(card).includes('land')) {
          return moveObject(ctx.trace, top, 'graveyard');
        }
      }
      return ctx.trace;
    },
  },

  addManaBasePlusRemovedCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const bonus = ctx.removedCounterCount ?? 0;
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, effect.color, 1 + bonus);
    },
  },

  addManaEqualSacrificedArtifactMv: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const mv = ctx.referentManaValue ?? 0;
      return mv > 0 ? addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, effect.color, mv) : ctx.trace;
    },
  },

  cantBeBlockedExceptByTraitThisTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source === undefined || source.zone !== 'battlefield') return ctx.trace;
      const blockerFilter =
        effect.trait === 'defender'
          ? { excludeKeywordAbilities: ['defender' as const] }
          : { excludeKeywords: ['haste' as const] };
      return appendContinuousEffects(ctx.trace, [
        (id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'endOfTurn',
          enabledWhile: null,
          affects: onlyObject(ctx.sourceOid),
          kind: 'abilityChange',
          layer: '6',
          removeAll: false,
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [
            {
              kind: 'static',
              scope: 'self',
              subtype: null,
              modification: { kind: 'cantBeBlockedByFilter', blocker: blockerFilter },
            },
          ],
          prohibitActivation: false,
        }),
      ]);
    },
  },

  animateNoncreatureArtifactUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj === undefined || obj.zone !== 'battlefield') return ctx.trace;
      const mv = cardManaValue(obj.card);
      const power = effect.power === 'manaValue' ? mv : effect.power;
      const toughness = effect.toughness === 'manaValue' ? mv : effect.toughness;
      return appendContinuousEffects(ctx.trace, [
        (id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'endOfTurn',
          enabledWhile: null,
          affects: onlyObject(oid),
          kind: 'typeChange',
          layer: '4',
          addTypes: ['creature'],
          removeTypes: [],
          addSubtypes: [],
          removeAllSubtypes: false,
        }),
        (id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'endOfTurn',
          enabledWhile: null,
          affects: onlyObject(oid),
          kind: 'ptSet',
          layer: '7b',
          power,
          toughness,
        }),
      ]);
    },
  },

  drawCardRevealDiscardUnlessLand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const before = ctx.trace.state.players[ctx.controller].hand.length;
      const drawn = drawCards(ctx.trace, ctx.controller, 1);
      const hand = drawn.state.players[ctx.controller].hand;
      if (hand.length <= before) return drawn;
      const cardOid = hand.at(-1);
      if (cardOid === undefined) return drawn;
      const obj = getObject(drawn.state, cardOid);
      if (printedCardTypes(obj.card).includes('land')) return drawn;
      return moveObject(drawn, cardOid, 'graveyard');
    },
  },

  phaseOutSelf: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source === undefined || source.zone !== 'battlefield') return ctx.trace;
      // Approximate phasing out cleanly via exile + return at controller's next upkeep (without triggering ETB).
      const moved = moveObject(ctx.trace, ctx.sourceOid, 'exile');
      const exiled = tryObject(moved.state, ctx.sourceOid);
      if (exiled === undefined || exiled.zone !== 'exile') return moved;
      const existing = moved.state.delayedReturnFromExileAtEndStep ?? [];
      return withState(moved, {
        ...moved.state,
        delayedReturnFromExileAtEndStep: [
          ...existing,
          { oid: ctx.sourceOid, incarnation: exiled.incarnation ?? 0 },
        ],
      });
    },
  },

  exileTopOfTargetLibraryGainLifeIfLand: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const top = ctx.trace.state.players[ctx.target.player].library[0];
      if (top === undefined) return ctx.trace;
      const isLand = printedCardTypes(getObject(ctx.trace.state, top).card).includes('land');
      const moved = moveObject(ctx.trace, top, 'exile');
      return isLand ? gainLife(moved, ctx.controller, effect.life, false) : moved;
    },
  },

  dealDamageHalfLifeRoundedDownEachPlayer: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const instances: DamageInstance[] = [];
      for (const player of [ctx.controller, opponentOf(ctx.controller)] as const) {
        const amt = Math.floor(Math.max(0, ctx.trace.state.players[player].life) / 2);
        if (amt > 0) {
          instances.push(
            mkDamage(ctx.trace.state, ctx.sourceOid, ctx.controller, { kind: 'player', player }, amt),
          );
        }
      }
      return instances.length > 0 ? applyDamage(ctx.trace, instances) : ctx.trace;
    },
  },

  opponentLosesLifeOrMoreIfPlaneswalker: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const hasPw = ctx.trace.state.battlefield.some(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, 'planeswalker') &&
          hasSubtype(ctx.trace.state, oid, effect.planeswalkerSubtype),
      );
      return loseLife(ctx.trace, ctx.target.player, hasPw ? effect.bonusAmount : effect.baseAmount);
    },
  },

  mayReturnAnotherCreatureGrantIndestructible: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const other = ctx.trace.state.battlefield.find(
        (oid) =>
          oid !== ctx.sourceOid &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          isCreatureObject(ctx.trace.state, oid),
      );
      if (other === undefined) return ctx.trace;
      const bounced = moveObject(ctx.trace, other, 'hand');
      const source = tryObject(bounced.state, ctx.sourceOid);
      if (source === undefined || source.zone !== 'battlefield') return bounced;
      return appendContinuousEffects(bounced, [
        (id, timestamp) => ({
          id,
          sourceOid: ctx.sourceOid,
          timestamp,
          duration: 'endOfTurn',
          enabledWhile: null,
          affects: onlyObject(ctx.sourceOid),
          kind: 'abilityChange',
          layer: '6',
          removeAll: false,
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [{ kind: 'indestructible' }],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
        }),
      ]);
    },
  },

  attachAllControlledEquipmentToSelf: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (
        source === undefined ||
        source.zone !== 'battlefield' ||
        !isCreatureObject(ctx.trace.state, ctx.sourceOid)
      ) {
        return ctx.trace;
      }
      const equipments = ctx.trace.state.battlefield.filter(
        (oid) =>
          oid !== ctx.sourceOid &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, 'artifact') &&
          hasSubtype(ctx.trace.state, oid, 'Equipment'),
      );
      return equipments.reduce(
        (current, eqOid) => attachEquipmentByEffect(current, eqOid, ctx.sourceOid),
        ctx.trace,
      );
    },
  },

  dealXDamageToCreatureControllerDrawsX: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const x = ctx.x ?? 0;
      if (x <= 0) return ctx.trace;
      const oid = ctx.target.oid;
      const targetObj = lookupObject(ctx.trace.state.objects, oid);
      if (targetObj === undefined || targetObj.zone !== 'battlefield') return ctx.trace;
      const targetController = controllerOf(ctx.trace.state, oid);
      const damaged = applyDamage(ctx.trace, [
        mkDamage(ctx.trace.state, ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, x),
      ]);
      return drawCards(damaged, targetController, x);
    },
  },
} satisfies {
  readonly adaptSelf: EffectExecution<'adaptSelf'>;
  readonly upgradeSelfCharacteristics: EffectExecution<'upgradeSelfCharacteristics'>;
  readonly pumpSelfEitherWayUntilEndOfTurn: EffectExecution<'pumpSelfEitherWayUntilEndOfTurn'>;
  readonly becomeChosenCreatureTypeUntilEndOfTurn: EffectExecution<'becomeChosenCreatureTypeUntilEndOfTurn'>;
  readonly becomeColorOrColorlessUntilEndOfTurn: EffectExecution<'becomeColorOrColorlessUntilEndOfTurn'>;
  readonly eachControlledLandBecomesChosenBasicTypeUntilEndOfTurn: EffectExecution<'eachControlledLandBecomesChosenBasicTypeUntilEndOfTurn'>;
  readonly lookAtTopCardsOfLibrary: EffectExecution<'lookAtTopCardsOfLibrary'>;
  readonly addManaBasePlusRemovedCounters: EffectExecution<'addManaBasePlusRemovedCounters'>;
  readonly addManaEqualSacrificedArtifactMv: EffectExecution<'addManaEqualSacrificedArtifactMv'>;
  readonly cantBeBlockedExceptByTraitThisTurn: EffectExecution<'cantBeBlockedExceptByTraitThisTurn'>;
  readonly animateNoncreatureArtifactUntilEndOfTurn: EffectExecution<'animateNoncreatureArtifactUntilEndOfTurn'>;
  readonly drawCardRevealDiscardUnlessLand: EffectExecution<'drawCardRevealDiscardUnlessLand'>;
  readonly phaseOutSelf: EffectExecution<'phaseOutSelf'>;
  readonly exileTopOfTargetLibraryGainLifeIfLand: EffectExecution<'exileTopOfTargetLibraryGainLifeIfLand'>;
  readonly dealDamageHalfLifeRoundedDownEachPlayer: EffectExecution<'dealDamageHalfLifeRoundedDownEachPlayer'>;
  readonly opponentLosesLifeOrMoreIfPlaneswalker: EffectExecution<'opponentLosesLifeOrMoreIfPlaneswalker'>;
  readonly mayReturnAnotherCreatureGrantIndestructible: EffectExecution<'mayReturnAnotherCreatureGrantIndestructible'>;
  readonly attachAllControlledEquipmentToSelf: EffectExecution<'attachAllControlledEquipmentToSelf'>;
  readonly dealXDamageToCreatureControllerDrawsX: EffectExecution<'dealXDamageToCreatureControllerDrawsX'>;
};
