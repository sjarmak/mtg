import {
  BASIC_LAND_TYPES,
  COLORS,
  ZERO_MANA_COST,
  cardManaValue,
  isPermanentCard,
  type Card,
  type Keyword,
  type KeywordAbility,
} from '@mtg/dsl';
import { attachEquipmentByEffect } from '../attach';
import { counterCount, objectFilter, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  powerOf,
  toughnessOf,
} from '../layers';
import { setLife } from '../life';
import { addManaToPool } from '../mana';
import { nextBelow } from '../rng';
import { satisfiesTargetFilter } from '../target-filter';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, withState } from '../trace';
import { selectPrintedByCardFilter } from '../zone-filter';
import {
  createCopiedToken,
  drawCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tryObject,
  updateObject,
} from '../zones';
import { pausePutHandCardOntoBattlefield, uninterruptibleResolutionError } from './interactive-choice-pauses';
import type { ResolutionPause } from './pause';

function makeDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient:
    | { readonly kind: 'player'; readonly player: PlayerId }
    | { readonly kind: 'permanent'; readonly oid: ObjectId },
  amount: number,
) {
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

export const domMechanicsExecution = {
  doublePowerAndToughness: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid =
        effect.target.kind === 'selfCreature'
          ? ctx.sourceOid
          : ctx.target?.kind === 'permanent'
            ? ctx.target.oid
            : undefined;
      if (targetOid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const power = powerOf(ctx.trace.state, targetOid);
      const toughness = toughnessOf(ctx.trace.state, targetOid);
      const id = continuousEffectId(ctx.trace.state.nextId);
      const bonus: ContinuousEffect = {
        id,
        sourceOid: ctx.sourceOid,
        timestamp: ctx.trace.state.nextId,
        duration: 'endOfTurn',
        enabledWhile: null,
        affects: onlyObject(targetOid),
        kind: 'ptMod',
        layer: '7c',
        power,
        toughness,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, bonus],
      });
    },
  },
  exchangeLifeWithSourcePower: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const currentLife = playerOf(ctx.trace.state, ctx.controller).life;
      const currentPower = powerOf(ctx.trace.state, ctx.sourceOid);
      const currentToughness = toughnessOf(ctx.trace.state, ctx.sourceOid);
      const afterLife = setLife(ctx.trace, ctx.controller, currentPower);
      const id = continuousEffectId(afterLife.state.nextId);
      const setPower: ContinuousEffect = {
        id,
        sourceOid: ctx.sourceOid,
        timestamp: afterLife.state.nextId,
        duration: 'permanent',
        enabledWhile: null,
        affects: onlyObject(ctx.sourceOid),
        kind: 'ptSet',
        layer: '7b',
        power: Math.max(0, currentLife),
        toughness: currentToughness,
      };
      return withState(afterLife, {
        ...afterLife.state,
        nextId: afterLife.state.nextId + 1,
        continuous: [...afterLife.state.continuous, setPower],
      });
    },
  },
  damageBonusFromColorThisTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          damageBonusByColor: [
            ...(ctx.trace.state.turn.damageBonusByColor ?? []),
            { controller: ctx.controller, color: effect.color, amount: effect.amount },
          ],
        },
      }),
  },
  returnAllMatchingFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const graveyard = playerOf(ctx.trace.state, ctx.controller).graveyard;
      let candidates = selectPrintedByCardFilter(ctx.trace.state, graveyard, effect.filter);
      if (effect.putThereThisTurn === true) {
        const enteredThisTurn = ctx.trace.state.turn.graveyardEntriesThisTurn ?? [];
        candidates = candidates.filter((oid) => {
          const obj = tryObject(ctx.trace.state, oid);
          return (
            obj !== undefined &&
            enteredThisTurn.some((e) => e.oid === oid && e.incarnation === (obj.incarnation ?? 0))
          );
        });
      }
      let current = ctx.trace;
      for (const oid of candidates) {
        current =
          effect.destination === 'battlefield'
            ? moveObject(current, oid, 'battlefield', { controller: ctx.controller })
            : moveObject(current, oid, 'hand');
      }
      return current;
    },
  },
  animateControlledPermanents: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const cardType = effect.filter === 'artifacts' ? 'artifact' : 'land';
      const targets = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, cardType),
      );
      if (targets.length === 0) return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const duration =
        effect.duration === 'untilYourNextTurn'
          ? ({ untilNextTurnOf: ctx.controller } as const)
          : ('endOfTurn' as const);
      const affects = objectFilter({ oids: targets });
      const added: ContinuousEffect[] = [
        {
          id: continuousEffectId(nextId++),
          sourceOid: ctx.sourceOid,
          timestamp: nextId,
          duration,
          enabledWhile: null,
          affects,
          kind: 'typeChange',
          layer: '4',
          addTypes: ['creature'],
          removeTypes: [],
          addSubtypes: effect.addSubtypes ?? [],
          removeAllSubtypes: false,
        },
        {
          id: continuousEffectId(nextId++),
          sourceOid: ctx.sourceOid,
          timestamp: nextId,
          duration,
          enabledWhile: null,
          affects,
          kind: 'ptSet',
          layer: '7b',
          power: effect.power,
          toughness: effect.toughness,
        },
      ];
      if ((effect.addKeywords?.length ?? 0) > 0 || (effect.addKeywordAbilities?.length ?? 0) > 0) {
        added.push({
          id: continuousEffectId(nextId++),
          sourceOid: ctx.sourceOid,
          timestamp: nextId,
          duration,
          enabledWhile: null,
          affects,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: effect.addKeywords ?? [],
          removeKeywords: [],
          addKeywordAbilities: effect.addKeywordAbilities ?? [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        });
      }
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId,
        continuous: [...ctx.trace.state.continuous, ...added],
      });
    },
  },
  addBasicLandTypeUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const existing = characteristicsOf(ctx.trace.state, targetOid).subtypes;
      const chosen = BASIC_LAND_TYPES.find((t) => !existing.includes(t)) ?? 'Plains';
      const id = continuousEffectId(ctx.trace.state.nextId);
      const effectRecord: ContinuousEffect = {
        id,
        sourceOid: ctx.sourceOid,
        timestamp: ctx.trace.state.nextId,
        duration: 'endOfTurn',
        enabledWhile: null,
        affects: onlyObject(targetOid),
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [chosen],
        removeAllSubtypes: false,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, effectRecord],
      });
    },
  },
  copyInstantOrSorcerySpellsThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const sourceCard = ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        turn: {
          ...ctx.trace.state.turn,
          copyInstantOrSorceryThisTurn: [
            ...(ctx.trace.state.turn.copyInstantOrSorceryThisTurn ?? []),
            {
              id: ctx.trace.state.nextId,
              controller: ctx.controller,
              sourceOid: ctx.sourceOid,
              sourceCard,
            },
          ],
        },
      });
    },
  },
  searchLibrarySplitHandAndGraveyard: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const library = playerOf(ctx.trace.state, ctx.controller).library;
      let current = ctx.trace;
      if (library.length >= 1) {
        current = moveObject(current, library[0]!, 'hand');
      }
      const nextLib = playerOf(current.state, ctx.controller).library;
      if (nextLib.length >= 1) {
        current = moveObject(current, nextLib[0]!, 'graveyard');
      }
      return shuffleLibrary(current, ctx.controller);
    },
  },
  eachPlayerReturnsFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const seats: readonly PlayerId[] = [ctx.controller, ctx.controller === 0 ? 1 : 0];
      for (const seat of seats) {
        const gy = playerOf(current.state, seat).graveyard;
        const matching = selectPrintedByCardFilter(current.state, gy, effect.filter).slice(0, effect.count);
        for (const oid of matching) {
          current =
            effect.destination === 'battlefield'
              ? moveObject(current, oid, 'battlefield', { controller: seat })
              : moveObject(current, oid, 'hand');
        }
      }
      return current;
    },
  },
  addCardTypePermanently: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      const record: ContinuousEffect = {
        id,
        sourceOid: ctx.sourceOid,
        timestamp: ctx.trace.state.nextId,
        duration: 'permanent',
        enabledWhile: null,
        affects: onlyObject(targetOid),
        kind: 'typeChange',
        layer: '4',
        addTypes: [effect.cardType],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, record],
      });
    },
  },
  sacrificeMatchingThenEffects: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const candidate = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          satisfiesTargetFilter(ctx.trace.state, oid, effect.filter),
      );
      if (candidate === undefined) return ctx.trace;
      const afterSac = sacrificePermanent(ctx.trace, candidate, ctx.controller);
      const creatures = afterSac.state.battlefield.filter((oid) =>
        hasCardType(afterSac.state, oid, 'creature'),
      );
      if (creatures.length === 0) return afterSac;
      return applyDamage(
        afterSac,
        creatures.map((oid) =>
          makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, effect.damageEachCreature),
        ),
      );
    },
  },
  grantManaAbilityUntilNextTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const id = continuousEffectId(ctx.trace.state.nextId);
      const record: ContinuousEffect = {
        id,
        sourceOid: ctx.sourceOid,
        timestamp: ctx.trace.state.nextId,
        duration: { untilNextTurnOf: ctx.controller },
        enabledWhile: null,
        affects: objectFilter({ controller: ctx.controller, cardTypes: ['creature'] }),
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'addMana', produces: [...COLORS], amount: 1 }],
          },
        ],
        prohibitActivation: false,
        removeAll: false,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, record],
      });
    },
  },
  mayReturnCardFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const gy = playerOf(ctx.trace.state, ctx.controller).graveyard;
      const matching = selectPrintedByCardFilter(ctx.trace.state, gy, effect.filter);
      const chosen = matching[matching.length - 1];
      if (chosen === undefined) return ctx.trace;
      return effect.destination === 'battlefield'
        ? moveObject(ctx.trace, chosen, 'battlefield', { controller: ctx.controller })
        : moveObject(ctx.trace, chosen, 'hand');
    },
  },
  sacrificeAnotherCreatureOrDamage: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const other = ctx.trace.state.battlefield.find(
        (oid) =>
          oid !== ctx.sourceOid &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, 'creature'),
      );
      if (other !== undefined) {
        return sacrificePermanent(ctx.trace, other, ctx.controller);
      }
      return applyDamage(ctx.trace, [
        makeDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: ctx.controller }, effect.amount),
      ]);
    },
  },
  createTokenWithRules: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const life = playerOf(ctx.trace.state, ctx.controller).life;
      const computedPt =
        effect.computedSize === 'halfLifeRoundedUp' ? Math.max(0, Math.ceil(life / 2)) : undefined;
      const power = computedPt ?? effect.power ?? 0;
      const toughness = computedPt ?? effect.toughness ?? 0;
      const count =
        effect.countFrom === 'attachedAurasAndEquipment'
          ? ctx.trace.state.battlefield.filter((oid) => {
              const obj = tryObject(ctx.trace.state, oid);
              if (obj?.attachedTo !== ctx.sourceOid) return false;
              const subs = characteristicsOf(ctx.trace.state, oid).subtypes;
              return subs.includes('Aura') || subs.includes('Equipment');
            }).length
          : 1;
      if (count <= 0) return ctx.trace;

      const abilities: Card['abilities'][number][] = [];
      if (effect.upkeepSacrificeAnotherOrDamage !== undefined) {
        abilities.push({
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'sacrificeAnotherCreatureOrDamage',
              amount: effect.upkeepSacrificeAnotherOrDamage,
            },
          ],
        });
      }
      if (effect.statBonusPerControlledArtifacts === true) {
        abilities.push({
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: {
            kind: 'statBonusPer',
            power: 1,
            toughness: 1,
            each: {
              kind: 'filteredCount',
              zone: 'battlefield',
              whose: 'you',
              filter: { cardTypes: ['artifact'] },
            },
          },
        });
      }

      const tokenCard: Card = {
        id: `token-${effect.name.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
        name: effect.name,
        kind: 'creature',
        rarity: 'common',
        set: { code: 'TKN', collectorNumber: 1 },
        manaCost: ZERO_MANA_COST,
        colors: [...effect.colors],
        supertypes: [],
        subtypes: [...effect.subtypes],
        artifact: effect.artifact === true,
        power,
        toughness,
        keywords: [...(effect.keywords ?? [])],
        effects: [],
        abilities,
        costReduction: null,
      };

      let current = ctx.trace;
      const createdOids: ObjectId[] = [];
      for (let i = 0; i < count; i += 1) {
        const beforeBf = new Set(current.state.battlefield);
        current = createCopiedToken(current, ctx.controller, tokenCard);
        for (const oid of current.state.battlefield) {
          if (!beforeBf.has(oid)) createdOids.push(oid);
        }
      }

      if (effect.dealsDamageEqualToPowerToController === true && power > 0 && createdOids[0] !== undefined) {
        current = applyDamage(current, [
          makeDamage(createdOids[0], ctx.controller, { kind: 'player', player: ctx.controller }, power),
        ]);
      }

      if (effect.exileAtEndStep === true && createdOids.length > 0) {
        const sourceCard = ctx.sourceCard ?? tryObject(current.state, ctx.sourceOid)?.card;
        current = scheduleTokenDeparture(
          current,
          {
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
          },
          { action: 'exile', when: 'nextEndStep' },
          createdOids,
        );
      }
      return current;
    },
  },
  attachSourceToTarget: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      return attachEquipmentByEffect(ctx.trace, ctx.sourceOid, ctx.target.oid);
    },
  },
  createTokenCopyOfSubject: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid =
        effect.target.kind === 'selfCreature'
          ? ctx.sourceOid
          : effect.target.kind === 'equippedCreature'
            ? tryObject(ctx.trace.state, ctx.sourceOid)?.attachedTo
            : ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : undefined;
      if (targetOid === undefined) return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, targetOid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      const base = copiableValuesOf(ctx.trace.state, targetOid);
      const copied: Card = {
        ...base,
        supertypes:
          effect.nonlegendary === true
            ? base.supertypes.filter((s) => s !== 'legendary')
            : [...base.supertypes],
      };
      const beforeBf = new Set(ctx.trace.state.battlefield);
      let current = createCopiedToken(ctx.trace, ctx.controller, copied);
      if (effect.grantHaste === true) {
        const created = current.state.battlefield.find((oid) => !beforeBf.has(oid));
        if (created !== undefined) {
          const id = continuousEffectId(current.state.nextId);
          current = withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [
              ...current.state.continuous,
              {
                id,
                sourceOid: ctx.sourceOid,
                timestamp: current.state.nextId,
                duration: 'permanent',
                enabledWhile: null,
                affects: onlyObject(created),
                kind: 'abilityChange',
                layer: '6',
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
  putCardFromHandOntoBattlefield: {
    recheck: 'untargeted',
    apply: uninterruptibleResolutionError('putCardFromHandOntoBattlefield'),
  },
  discardUnlessExileFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const gy = playerOf(ctx.trace.state, ctx.controller).graveyard;
      const historicGy = selectPrintedByCardFilter(ctx.trace.state, gy, effect.filter);
      if (historicGy.length > 0) {
        return moveObject(ctx.trace, historicGy[0]!, 'exile');
      }
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      if (hand.length === 0) return ctx.trace;
      return moveObject(ctx.trace, hand[hand.length - 1]!, 'graveyard');
    },
  },
  conditionalGrantKeywordIfLegendary: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      if (!characteristicsOf(ctx.trace.state, targetOid).supertypes.includes('legendary')) {
        return ctx.trace;
      }
      const id = continuousEffectId(ctx.trace.state.nextId);
      const addKeywords: Keyword[] = [];
      const addKeywordAbilities: KeywordAbility[] = [];
      switch (effect.keyword) {
        case 'indestructible':
        case 'hexproof':
        case 'doubleStrike':
        case 'shroud':
        case 'intimidate':
        case 'infect':
        case 'undying':
        case 'fear':
        case 'shadow':
        case 'skulk':
        case 'horsemanship':
          addKeywordAbilities.push({ kind: effect.keyword });
          break;
        default:
          addKeywords.push(effect.keyword);
          break;
      }
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [
          ...ctx.trace.state.continuous,
          {
            id,
            sourceOid: ctx.sourceOid,
            timestamp: ctx.trace.state.nextId,
            duration: 'endOfTurn',
            enabledWhile: null,
            affects: onlyObject(targetOid),
            kind: 'abilityChange',
            layer: '6',
            addKeywords,
            removeKeywords: [],
            addKeywordAbilities,
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          },
        ],
      });
    },
  },
  conditionalPutCounterIfLegendary: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      if (!characteristicsOf(ctx.trace.state, targetOid).supertypes.includes('legendary')) {
        return ctx.trace;
      }
      return placeCounters(ctx.trace, targetOid, effect.counter, effect.count, ctx.controller);
    },
  },
  discardAtRandomOrControllerDraws: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : undefined;
      if (targetPlayer === undefined) return ctx.trace;
      const hand = playerOf(ctx.trace.state, targetPlayer).hand;
      if (hand.length === 0) {
        return drawCards(ctx.trace, ctx.controller, 1);
      }
      const [pick, nextRng] = nextBelow(ctx.trace.state.rng, hand.length);
      const updated = withState(ctx.trace, { ...ctx.trace.state, rng: nextRng });
      return moveObject(updated, hand[pick]!, 'graveyard');
    },
  },
  flipTwoCoinsAttackBonus: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const [c1, r1] = nextBelow(ctx.trace.state.rng, 2);
      const [c2, r2] = nextBelow(r1, 2);
      const current = withState(ctx.trace, { ...ctx.trace.state, rng: r2 });
      if (c1 === 1 && c2 === 1) {
        const id = continuousEffectId(current.state.nextId);
        return withState(current, {
          ...current.state,
          nextId: current.state.nextId + 1,
          continuous: [
            ...current.state.continuous,
            {
              id,
              sourceOid: ctx.sourceOid,
              timestamp: current.state.nextId,
              duration: 'endOfTurn',
              enabledWhile: null,
              affects: onlyObject(ctx.sourceOid),
              kind: 'abilityChange',
              layer: '6',
              addKeywords: [],
              removeKeywords: [],
              addKeywordAbilities: [{ kind: 'doubleStrike' }],
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: false,
            },
          ],
        });
      }
      if (c1 === 0 && c2 === 0) {
        const id = continuousEffectId(current.state.nextId);
        return withState(current, {
          ...current.state,
          nextId: current.state.nextId + 1,
          continuous: [
            ...current.state.continuous,
            {
              id,
              sourceOid: ctx.sourceOid,
              timestamp: current.state.nextId,
              duration: 'endOfTurn',
              enabledWhile: null,
              affects: onlyObject(ctx.sourceOid),
              kind: 'abilityChange',
              layer: '6',
              addKeywords: ['menace'],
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
  exileTopUntilNonlandRepeatAtManaValue: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      let cardsPutInHand = 0;
      let keepGoing = true;
      while (keepGoing) {
        keepGoing = false;
        while (playerOf(current.state, ctx.controller).library.length > 0) {
          const top = playerOf(current.state, ctx.controller).library[0]!;
          const topCard = tryObject(current.state, top)?.card;
          current = moveObject(current, top, 'exile');
          if (topCard !== undefined && topCard.kind !== 'land') {
            current = moveObject(current, top, 'hand');
            cardsPutInHand += 1;
            if (cardManaValue(topCard) >= effect.threshold) {
              keepGoing = true;
            }
            break;
          }
        }
      }
      if (cardsPutInHand > 0 && effect.damagePerCard > 0) {
        current = applyDamage(current, [
          makeDamage(
            ctx.sourceOid,
            ctx.controller,
            { kind: 'player', player: ctx.controller },
            cardsPutInHand * effect.damagePerCard,
          ),
        ]);
      }
      return current;
    },
  },
  lookTopPutMatchingOntoBattlefield: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const count = ctx.number(effect.count);
      if (count <= 0) return ctx.trace;
      const library = playerOf(ctx.trace.state, ctx.controller).library;
      const top = library.slice(0, count);
      let current = ctx.trace;
      for (const oid of top) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        const card = obj.card;
        const isLand = card.kind === 'land';
        const isLegPerm = isPermanentCard(card) && card.supertypes.includes('legendary');
        const mvOk = effect.maxManaValueEqualsX !== true || cardManaValue(card) <= count;
        const matches =
          mvOk &&
          ((effect.includeLands === true && isLand) ||
            (effect.includeLegendaryPermanents === true && isLegPerm));
        if (matches) {
          current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
        } else if (effect.rest === 'graveyard') {
          current = moveObject(current, oid, 'graveyard');
        } else {
          current = putOnLibrary(current, oid, 'bottom');
        }
      }
      return current;
    },
  },
  addManaPerAttackingCreature: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const attackingCount = ctx.trace.state.combat.attacks.filter(
        (atk) => controllerOf(ctx.trace.state, atk.oid) === ctx.controller,
      ).length;
      if (attackingCount <= 0) return ctx.trace;
      let current = ctx.trace;
      for (let i = 0; i < attackingCount; i += 1) {
        const color = effect.colors[i % effect.colors.length]!;
        current = addManaToPool(current, ctx.controller, ctx.sourceOid, color, 1);
      }
      return current;
    },
  },
  untapLandsAtNextEndStep: {
    recheck: 'untargeted',
    apply: (effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          delayedUntapLandsAtEndStep: [
            ...(ctx.trace.state.turn.delayedUntapLandsAtEndStep ?? []),
            { controller: ctx.controller, count: effect.count },
          ],
        },
      }),
  },
  discardUpToThenDrawThatMany: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const toDiscard = hand.slice(-Math.min(effect.max, hand.length));
      let current = ctx.trace;
      for (const oid of toDiscard) {
        current = moveObject(current, oid, 'graveyard');
      }
      return toDiscard.length > 0 ? drawCards(current, ctx.controller, toDiscard.length) : current;
    },
  },
  revealTopOpponentPicksHandExileWithCounter: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const top = lib.slice(0, effect.count);
      if (top.length === 0) return ctx.trace;
      // Opponent picks lowest-mana-value card for you to put into hand; exile the rest with counter.
      let pickIdx = 0;
      let pickMv = cardManaValue(tryObject(ctx.trace.state, top[0]!)!.card);
      for (let i = 1; i < top.length; i += 1) {
        const mv = cardManaValue(tryObject(ctx.trace.state, top[i]!)!.card);
        if (mv < pickMv) {
          pickIdx = i;
          pickMv = mv;
        }
      }
      let current = ctx.trace;
      for (let i = 0; i < top.length; i += 1) {
        const oid = top[i]!;
        if (i === pickIdx) {
          current = moveObject(current, oid, 'hand');
        } else {
          current = moveObject(current, oid, 'exile');
          const exiled = tryObject(current.state, oid);
          if (exiled !== undefined) {
            current = withState(
              current,
              updateObject(current.state, oid, (obj) => ({
                ...obj,
                counters: {
                  ...obj.counters,
                  [effect.counter]: (obj.counters[effect.counter] ?? 0) + 1,
                },
              })),
            );
          }
        }
      }
      return current;
    },
  },
  returnExiledWithCounterToHand: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const exiled = ctx.trace.state.exile.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return (
          obj !== undefined && obj.owner === ctx.controller && counterCount(obj.counters, effect.counter) > 0
        );
      });
      return exiled === undefined ? ctx.trace : moveObject(ctx.trace, exiled, 'hand');
    },
  },
  shuffleUpToCardsFromGraveyardIntoLibrary: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
      const gy = playerOf(ctx.trace.state, targetPlayer).graveyard;
      const chosen = gy.slice(0, effect.max);
      let current = ctx.trace;
      for (const oid of chosen) {
        current = putOnLibrary(current, oid, 'top');
      }
      return shuffleLibrary(current, targetPlayer);
    },
  },
  putCountersOnOpponentsNonenchantments: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const candidates = ctx.trace.state.battlefield
        .filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) !== ctx.controller &&
            !hasCardType(ctx.trace.state, oid, 'enchantment'),
        )
        .slice(0, effect.count);
      let current = ctx.trace;
      for (const oid of candidates) {
        current = placeCounters(current, oid, effect.counter, 1, ctx.controller);
      }
      return current;
    },
  },
  destroyRandomOpponentPermanentWithCounter: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const candidates = ctx.trace.state.battlefield.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return (
          obj !== undefined &&
          controllerOf(ctx.trace.state, oid) !== ctx.controller &&
          counterCount(obj.counters, effect.counter) > 0
        );
      });
      if (candidates.length < effect.minCount) return ctx.trace;
      const [pick, nextRng] = nextBelow(ctx.trace.state.rng, candidates.length);
      const updated = withState(ctx.trace, { ...ctx.trace.state, rng: nextRng });
      return destroyPermanent(updated, candidates[pick]!, 'destroyEffect');
    },
  },
} satisfies {
  readonly doublePowerAndToughness: EffectExecution<'doublePowerAndToughness'>;
  readonly exchangeLifeWithSourcePower: EffectExecution<'exchangeLifeWithSourcePower'>;
  readonly damageBonusFromColorThisTurn: EffectExecution<'damageBonusFromColorThisTurn'>;
  readonly returnAllMatchingFromGraveyard: EffectExecution<'returnAllMatchingFromGraveyard'>;
  readonly animateControlledPermanents: EffectExecution<'animateControlledPermanents'>;
  readonly addBasicLandTypeUntilEndOfTurn: EffectExecution<'addBasicLandTypeUntilEndOfTurn'>;
  readonly copyInstantOrSorcerySpellsThisTurn: EffectExecution<'copyInstantOrSorcerySpellsThisTurn'>;
  readonly searchLibrarySplitHandAndGraveyard: EffectExecution<'searchLibrarySplitHandAndGraveyard'>;
  readonly eachPlayerReturnsFromGraveyard: EffectExecution<'eachPlayerReturnsFromGraveyard'>;
  readonly addCardTypePermanently: EffectExecution<'addCardTypePermanently'>;
  readonly sacrificeMatchingThenEffects: EffectExecution<'sacrificeMatchingThenEffects'>;
  readonly grantManaAbilityUntilNextTurn: EffectExecution<'grantManaAbilityUntilNextTurn'>;
  readonly mayReturnCardFromGraveyard: EffectExecution<'mayReturnCardFromGraveyard'>;
  readonly sacrificeAnotherCreatureOrDamage: EffectExecution<'sacrificeAnotherCreatureOrDamage'>;
  readonly createTokenWithRules: EffectExecution<'createTokenWithRules'>;
  readonly attachSourceToTarget: EffectExecution<'attachSourceToTarget'>;
  readonly createTokenCopyOfSubject: EffectExecution<'createTokenCopyOfSubject'>;
  readonly putCardFromHandOntoBattlefield: EffectExecution<'putCardFromHandOntoBattlefield'>;
  readonly discardUnlessExileFromGraveyard: EffectExecution<'discardUnlessExileFromGraveyard'>;
  readonly conditionalGrantKeywordIfLegendary: EffectExecution<'conditionalGrantKeywordIfLegendary'>;
  readonly conditionalPutCounterIfLegendary: EffectExecution<'conditionalPutCounterIfLegendary'>;
  readonly discardAtRandomOrControllerDraws: EffectExecution<'discardAtRandomOrControllerDraws'>;
  readonly flipTwoCoinsAttackBonus: EffectExecution<'flipTwoCoinsAttackBonus'>;
  readonly exileTopUntilNonlandRepeatAtManaValue: EffectExecution<'exileTopUntilNonlandRepeatAtManaValue'>;
  readonly lookTopPutMatchingOntoBattlefield: EffectExecution<'lookTopPutMatchingOntoBattlefield'>;
  readonly addManaPerAttackingCreature: EffectExecution<'addManaPerAttackingCreature'>;
  readonly untapLandsAtNextEndStep: EffectExecution<'untapLandsAtNextEndStep'>;
  readonly discardUpToThenDrawThatMany: EffectExecution<'discardUpToThenDrawThatMany'>;
  readonly revealTopOpponentPicksHandExileWithCounter: EffectExecution<'revealTopOpponentPicksHandExileWithCounter'>;
  readonly returnExiledWithCounterToHand: EffectExecution<'returnExiledWithCounterToHand'>;
  readonly shuffleUpToCardsFromGraveyardIntoLibrary: EffectExecution<'shuffleUpToCardsFromGraveyardIntoLibrary'>;
  readonly putCountersOnOpponentsNonenchantments: EffectExecution<'putCountersOnOpponentsNonenchantments'>;
  readonly destroyRandomOpponentPermanentWithCounter: EffectExecution<'destroyRandomOpponentPermanentWithCounter'>;
};

export const domMechanicsPause = {
  putCardFromHandOntoBattlefield: (ctx) => {
    if (ctx.step.effect.kind !== 'putCardFromHandOntoBattlefield') return 'continue';
    const hand = playerOf(ctx.current.state, ctx.controller).hand;
    const matching = selectPrintedByCardFilter(ctx.current.state, hand, ctx.step.effect.filter).filter(
      (oid) => {
        const obj = tryObject(ctx.current.state, oid);
        return obj !== undefined && isPermanentCard(obj.card);
      },
    );
    const optional = ctx.step.effect.optional === true;
    return pausePutHandCardOntoBattlefield(ctx, matching, {
      optional,
      prompt: optional
        ? 'You may put a matching card from your hand onto the battlefield'
        : 'Choose a matching card from your hand to put onto the battlefield',
    });
  },
} satisfies { readonly putCardFromHandOntoBattlefield: ResolutionPause };
