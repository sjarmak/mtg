/**
 * Pareto 25C kernel execution for:
 * - Ascend / City's Blessing conditional replacement & payoff effects
 * - Reusable creature modifier effects (pumpChooseKeywordUntilEndOfTurn, pumpWhileSourceTapped,
 *   pumpNegativeXWithSubtypeBonus, pumpNegativeXAndCreateDemonIfThreshold,
 *   returnGraveyardCreatureAndShrinkByToughness)
 * - Reusable modal / Entwine / Disguise / Morph effects
 */
import {
  cardManaValue,
  isGrantableKeywordAbilityKind,
  type Color,
  type EffectOf,
  type TokenSpec,
} from '@mtg/dsl';
import { objectFilter, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { gainLife } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf, copiableValuesOf, hasCardType, isCreatureObject } from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { apnapOrder, hasCitysBlessing } from '../state';
import { withState } from '../trace';
import { createToken, drawCards, moveObject, tryObject } from '../zones';

const DEMON_7_7_TOKEN: TokenSpec = {
  name: 'Demon',
  power: 7,
  toughness: 7,
  colors: ['B', 'R'],
  subtypes: ['Demon'],
  keywords: [],
};

const DETECTIVE_2_2_TOKEN: TokenSpec = {
  name: 'Detective',
  power: 2,
  toughness: 2,
  colors: ['W', 'U'],
  subtypes: ['Detective'],
  keywords: [],
};

export const pareto25cModalModifiersExecution = {
  ascendSweepPump: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'ascendSweepPump'>, ctx) => {
      const blessed = hasCitysBlessing(ctx.trace.state, ctx.controller);
      const group = ctx.trace.state.battlefield.filter((oid) => {
        if (!isCreatureObject(ctx.trace.state, oid)) return false;
        return blessed ? controllerOf(ctx.trace.state, oid) !== ctx.controller : true;
      });
      if (group.length === 0) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      const mod: ContinuousEffect = {
        id,
        kind: 'ptMod',
        layer: '7c',
        affects: objectFilter({ oids: [...group] }),
        power: effect.power,
        toughness: effect.toughness,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, mod],
      });
    },
  } satisfies EffectExecution<'ascendSweepPump'>,

  ascendEachOpponentSacrifices: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'ascendEachOpponentSacrifices'>, ctx) => {
      const blessed = hasCitysBlessing(ctx.trace.state, ctx.controller);
      const opp = opponentOf(ctx.controller);
      const creatures = ctx.trace.state.battlefield.filter(
        (oid) => controllerOf(ctx.trace.state, oid) === opp && isCreatureObject(ctx.trace.state, oid),
      );
      if (creatures.length === 0) return ctx.trace;
      const count = blessed ? Math.ceil(creatures.length / 2) : 1;
      let current = ctx.trace;
      for (const oid of creatures.slice(0, count)) {
        current = sacrificePermanent(current, oid, opp);
      }
      return current;
    },
  } satisfies EffectExecution<'ascendEachOpponentSacrifices'>,

  ascendBounceOrTopOfLibrary: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'ascendBounceOrTopOfLibrary'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      if (hasCitysBlessing(ctx.trace.state, ctx.controller)) {
        return moveObject(ctx.trace, ctx.target.oid, 'library');
      }
      return moveObject(ctx.trace, ctx.target.oid, 'hand');
    },
  } satisfies EffectExecution<'ascendBounceOrTopOfLibrary'>,

  ascendUpkeepDraw: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'ascendUpkeepDraw'>, ctx) => {
      if (hasCitysBlessing(ctx.trace.state, ctx.controller)) {
        return drawCards(ctx.trace, ctx.controller, 1);
      }
      return apnapOrder(ctx.trace.state).reduce((acc, player) => drawCards(acc, player, 1), ctx.trace);
    },
  } satisfies EffectExecution<'ascendUpkeepDraw'>,

  ascendPutCountersOnTeam: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'ascendPutCountersOnTeam'>, ctx) => {
      const count = hasCitysBlessing(ctx.trace.state, ctx.controller)
        ? effect.blessingCount
        : effect.baseCount;
      const creatures = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && isCreatureObject(ctx.trace.state, oid),
      );
      let current = ctx.trace;
      for (const oid of creatures) {
        current = placeCounters(current, oid, 'plusOnePlusOne', count);
      }
      return current;
    },
  } satisfies EffectExecution<'ascendPutCountersOnTeam'>,

  revealTopToHandAndDrainByManaValue: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'revealTopToHandAndDrainByManaValue'>, ctx) => {
      const lib = ctx.trace.state.players[ctx.controller].library;
      const topOid = lib[0];
      if (topOid === undefined) return ctx.trace;
      const topObj = tryObject(ctx.trace.state, topOid);
      if (topObj === undefined) return ctx.trace;
      const mv = cardManaValue(topObj.card);
      let current = moveObject(ctx.trace, topOid, 'hand');
      if (mv > 0) {
        current = loseLife(current, opponentOf(ctx.controller), mv);
        current = gainLife(current, ctx.controller, mv, false);
      }
      return current;
    },
  } satisfies EffectExecution<'revealTopToHandAndDrainByManaValue'>,

  addManaLoseLifeUnlessCitysBlessing: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'addManaLoseLifeUnlessCitysBlessing'>, ctx) => {
      const color = effect.produces[0]!;
      let current = addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, 1);
      if (!hasCitysBlessing(current.state, ctx.controller)) {
        current = loseLife(current, ctx.controller, effect.lifeLoss);
      }
      return current;
    },
  } satisfies EffectExecution<'addManaLoseLifeUnlessCitysBlessing'>,

  pumpChooseKeywordUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'pumpChooseKeywordUntilEndOfTurn'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const ptId = continuousEffectId(ctx.trace.state.nextId);
      const kwId = continuousEffectId(ctx.trace.state.nextId + 1);
      const chosen = effect.firstKeyword;
      const ptMod: ContinuousEffect = {
        id: ptId,
        kind: 'ptMod',
        layer: '7c',
        affects: onlyObject(oid),
        power: effect.power,
        toughness: effect.toughness,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const kwMod: ContinuousEffect = {
        id: kwId,
        kind: 'abilityChange',
        layer: '6',
        affects: onlyObject(oid),
        addKeywords: isGrantableKeywordAbilityKind(chosen) ? [] : [chosen],
        addKeywordAbilities: isGrantableKeywordAbilityKind(chosen) ? [{ kind: chosen }] : [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId + 1,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 2,
        continuous: [...ctx.trace.state.continuous, ptMod, kwMod],
      });
    },
  } satisfies EffectExecution<'pumpChooseKeywordUntilEndOfTurn'>,

  pumpWhileSourceTapped: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'pumpWhileSourceTapped'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield' || !src.tapped) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      const mod: ContinuousEffect = {
        id,
        kind: 'ptMod',
        layer: '7c',
        affects: onlyObject(ctx.target.oid),
        power: effect.power,
        toughness: effect.toughness,
        duration: 'whileSourceRemainsTapped',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, mod],
      });
    },
  } satisfies EffectExecution<'pumpWhileSourceTapped'>,

  pumpNegativeXWithSubtypeBonus: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'pumpNegativeXWithSubtypeBonus'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const xVal = ctx.x ?? 0;
      const controlsSubtype = ctx.trace.state.battlefield.some(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          characteristicsOf(ctx.trace.state, oid).subtypes.includes(effect.subtype),
      );
      const power = -xVal + (controlsSubtype ? effect.bonusPower : 0);
      const toughness = -xVal + (controlsSubtype ? effect.bonusToughness : 0);
      const id = continuousEffectId(ctx.trace.state.nextId);
      const mod: ContinuousEffect = {
        id,
        kind: 'ptMod',
        layer: '7c',
        affects: onlyObject(ctx.target.oid),
        power,
        toughness,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, mod],
      });
    },
  } satisfies EffectExecution<'pumpNegativeXWithSubtypeBonus'>,

  pumpNegativeXAndCreateDemonIfThreshold: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'pumpNegativeXAndCreateDemonIfThreshold'>, ctx) => {
      const xVal = ctx.x ?? 0;
      let current = ctx.trace;
      if (ctx.target?.kind === 'permanent') {
        const id = continuousEffectId(current.state.nextId);
        const mod: ContinuousEffect = {
          id,
          kind: 'ptMod',
          layer: '7c',
          affects: onlyObject(ctx.target.oid),
          power: -xVal,
          toughness: -xVal,
          duration: 'endOfTurn',
          timestamp: current.state.nextId,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        };
        current = withState(current, {
          ...current.state,
          nextId: current.state.nextId + 1,
          continuous: [...current.state.continuous, mod],
        });
      }
      if (xVal >= effect.threshold) {
        current = createToken(current, ctx.controller, DEMON_7_7_TOKEN);
      }
      return current;
    },
  } satisfies EffectExecution<'pumpNegativeXAndCreateDemonIfThreshold'>,

  returnGraveyardCreatureAndShrinkByToughness: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'returnGraveyardCreatureAndShrinkByToughness'>, ctx) => {
      const gyCreatures = ctx.trace.state.players[ctx.controller].graveyard.filter(
        (oid) => tryObject(ctx.trace.state, oid)?.card.kind === 'creature',
      );
      let current = ctx.trace;
      let returnedToughness = 0;
      const gyOid = gyCreatures[0];
      if (gyOid !== undefined) {
        const card = tryObject(current.state, gyOid)?.card;
        if (card?.kind === 'creature') returnedToughness = card.toughness;
        current = moveObject(current, gyOid, 'hand');
      }
      if (ctx.target?.kind === 'permanent' && returnedToughness > 0) {
        const id = continuousEffectId(current.state.nextId);
        const mod: ContinuousEffect = {
          id,
          kind: 'ptMod',
          layer: '7c',
          affects: onlyObject(ctx.target.oid),
          power: -returnedToughness,
          toughness: -returnedToughness,
          duration: 'endOfTurn',
          timestamp: current.state.nextId,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        };
        current = withState(current, {
          ...current.state,
          nextId: current.state.nextId + 1,
          continuous: [...current.state.continuous, mod],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'returnGraveyardCreatureAndShrinkByToughness'>,

  opponentSkipsNextUntapStep: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'opponentSkipsNextUntapStep'>, ctx) => {
      const opp = opponentOf(ctx.controller);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        skipNextUntapStep: [...(ctx.trace.state.skipNextUntapStep ?? []), opp],
      });
    },
  } satisfies EffectExecution<'opponentSkipsNextUntapStep'>,

  creaturesDontUntapNextUntapStep: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'creaturesDontUntapNextUntapStep'>, ctx) => {
      const player: PlayerId = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      return withState(ctx.trace, {
        ...ctx.trace.state,
        creaturesSkipNextUntapStep: [...(ctx.trace.state.creaturesSkipNextUntapStep ?? []), player],
      });
    },
  } satisfies EffectExecution<'creaturesDontUntapNextUntapStep'>,

  opponentLosesLifeEqualToLifeLostThisTurn: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'opponentLosesLifeEqualToLifeLostThisTurn'>, ctx) => {
      const opp: PlayerId = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const lost = ctx.trace.state.turn.lifeLostThisTurn[opp] ?? 0;
      return lost > 0 ? loseLife(ctx.trace, opp, lost) : ctx.trace;
    },
  } satisfies EffectExecution<'opponentLosesLifeEqualToLifeLostThisTurn'>,

  sacrificeArtifactForCounters: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'sacrificeArtifactForCounters'>, ctx) => {
      const artifact = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          hasCardType(ctx.trace.state, oid, 'artifact'),
      );
      if (artifact === undefined) return ctx.trace;
      const afterSac = sacrificePermanent(ctx.trace, artifact, ctx.controller);
      const src = tryObject(afterSac.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield') return afterSac;
      return placeCounters(afterSac, ctx.sourceOid, 'plusOnePlusOne', effect.count);
    },
  } satisfies EffectExecution<'sacrificeArtifactForCounters'>,

  exileReturnIfControlledElseDetective: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'exileReturnIfControlledElseDetective'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const before = tryObject(ctx.trace.state, oid);
      if (before?.zone !== 'battlefield') return ctx.trace;
      const beforeCtrl = controllerOf(ctx.trace.state, oid);
      const exiled = moveObject(ctx.trace, oid, 'exile');
      if (beforeCtrl === ctx.controller) {
        const after = tryObject(exiled.state, oid);
        if (after === undefined || after.zone !== 'exile' || after.token) return exiled;
        return moveObject(exiled, oid, 'battlefield', { controller: before.owner, tapped: true });
      }
      return createToken(exiled, beforeCtrl, DETECTIVE_2_2_TOKEN);
    },
  } satisfies EffectExecution<'exileReturnIfControlledElseDetective'>,

  maxTribalCountLifeEffect: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'maxTribalCountLifeEffect'>, ctx) => {
      const counts = new Map<string, number>();
      let maxCount = 0;
      for (const oid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
        if (!isCreatureObject(ctx.trace.state, oid)) continue;
        for (const sub of new Set(characteristicsOf(ctx.trace.state, oid).subtypes)) {
          const next = (counts.get(sub) ?? 0) + 1;
          counts.set(sub, next);
          if (next > maxCount) maxCount = next;
        }
      }
      if (maxCount === 0) return ctx.trace;
      return effect.mode === 'eachOpponentLoses'
        ? loseLife(ctx.trace, opponentOf(ctx.controller), maxCount)
        : gainLife(ctx.trace, ctx.controller, maxCount, false);
    },
  } satisfies EffectExecution<'maxTribalCountLifeEffect'>,

  destroyEnchantmentAndLoseManaValueLife: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'destroyEnchantmentAndLoseManaValueLife'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const mv = cardManaValue(copiableValuesOf(ctx.trace.state, oid));
      const destroyed = destroyPermanent(ctx.trace, oid, 'destroyEffect');
      return mv > 0 ? loseLife(destroyed, ctx.controller, mv) : destroyed;
    },
  } satisfies EffectExecution<'destroyEnchantmentAndLoseManaValueLife'>,

  eachOpponentSacrificesPermanentKind: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'eachOpponentSacrificesPermanentKind'>, ctx) => {
      const players: readonly PlayerId[] =
        effect.who === 'eachOpponent' ? [opponentOf(ctx.controller)] : apnapOrder(ctx.trace.state);
      let current = ctx.trace;
      for (const player of players) {
        const cand = current.state.battlefield.find(
          (oid) =>
            controllerOf(current.state, oid) === player &&
            hasCardType(current.state, oid, effect.permanentKind),
        );
        if (cand !== undefined) {
          current = sacrificePermanent(current, cand, player);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'eachOpponentSacrificesPermanentKind'>,

  putUpToNCreaturesFromHandOntoBattlefield: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'putUpToNCreaturesFromHandOntoBattlefield'>, ctx) => {
      const handCreatures: ObjectId[] = ctx.trace.state.players[ctx.controller].hand
        .filter((oid) => tryObject(ctx.trace.state, oid)?.card.kind === 'creature')
        .slice(0, effect.maxCount);
      let current = ctx.trace;
      for (const oid of handCreatures) {
        current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
      }
      return current;
    },
  } satisfies EffectExecution<'putUpToNCreaturesFromHandOntoBattlefield'>,

  combatDamageTriggersInvestigateUntilEot: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'combatDamageTriggersInvestigateUntilEot'>, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        combatDamageInvestigatesUntilEot: [
          ...(ctx.trace.state.combatDamageInvestigatesUntilEot ?? []),
          ctx.controller,
        ],
      }),
  } satisfies EffectExecution<'combatDamageTriggersInvestigateUntilEot'>,

  addTwoManaAnyOneColorKeepUntilEot: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'addTwoManaAnyOneColorKeepUntilEot'>, ctx) => {
      const color: Color = 'G';
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, 2);
    },
  } satisfies EffectExecution<'addTwoManaAnyOneColorKeepUntilEot'>,
} as const;
