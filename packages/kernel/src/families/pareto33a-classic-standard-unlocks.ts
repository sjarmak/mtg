/**
 * Pareto 33A CR-faithful kernel executions for Classic Standard unlocks,
 * Traps, Commander free spells, and top `ability.activated` templates.
 */
import { cardManaValue, isPermanentCard, type Color, type EffectOf, type TokenSpec } from '@mtg/dsl';
import { conditionHolds } from '../characteristics';
import { onlyObject, type ContinuousEffect } from '../continuous';
import { applyDamage } from '../damage';
import type { DamageInstance } from '../damage-types';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { canBeTargetedBy } from '../keyword-abilities';
import {
  characteristicsOf,
  controllerOf,
  derivedCharacteristics,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { copiableCardOf } from '../state';
import { emit, playerOf, withState, type Trace } from '../trace';
import { selectPrintedByCardFilter } from '../zone-filter';
import { createCopiedToken, createToken, millCards, moveObject, tryObject, updateObject } from '../zones';
import type { StepEntryHooks } from './step-hooks';
import {
  pauseChooseFromRevealedZone,
  pausePutHandCardOntoBattlefield,
  uninterruptibleResolutionError,
} from './interactive-choice-pauses';
import type { ResolutionPause } from './pause';

function noncombatDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
  sourceCard?: DamageInstance['sourceCard'],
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
    ...(sourceCard === undefined ? {} : { sourceCard }),
  };
}

/**
 * Step entry hook for Stone Idol Trap's "Exile it at the beginning of your next end step."
 */
export const pareto33aClassicStandardUnlocksStepHooks: StepEntryHooks = {
  end: [
    (trace: Trace): Trace => {
      const pending = trace.state.delayedExileAtYourNextEndStep ?? [];
      if (pending.length === 0) return trace;
      const active = trace.state.turn.active;
      const due = pending.filter((entry) => entry.controller === active);
      if (due.length === 0) return trace;
      const remaining = pending.filter((entry) => entry.controller !== active);
      let current = withState(trace, {
        ...trace.state,
        ...(remaining.length > 0
          ? { delayedExileAtYourNextEndStep: remaining }
          : { delayedExileAtYourNextEndStep: [] }),
      });
      for (const entry of due) {
        const obj = tryObject(current.state, entry.oid);
        if (obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === entry.incarnation) {
          current = moveObject(current, entry.oid, 'exile');
        }
      }
      return current;
    },
  ],
};

function chooseProtectionQuality(
  trace: Trace,
  controller: PlayerId,
): { readonly kind: 'color'; readonly color: Color } | { readonly kind: 'colorless' } {
  const opp = opponentOf(controller);
  const colorCounts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  let colorlessCount = 0;
  for (const oid of trace.state.battlefield) {
    if (controllerOf(trace.state, oid) !== opp) continue;
    const chars = characteristicsOf(trace.state, oid);
    if (chars === undefined) continue;
    if (chars.cardTypes.includes('land') && !chars.cardTypes.includes('creature')) continue;
    if (chars.colors.length === 0) {
      colorlessCount += 1;
    } else {
      for (const c of chars.colors) colorCounts[c] += 1;
    }
  }
  let bestColor: Color = 'W';
  let bestCount = 0;
  for (const c of ['W', 'U', 'B', 'R', 'G'] as const) {
    if (colorCounts[c] > bestCount) {
      bestCount = colorCounts[c];
      bestColor = c;
    }
  }
  if (colorlessCount > bestCount) return { kind: 'colorless' };
  return { kind: 'color', color: bestColor };
}

export const pareto33aClassicStandardUnlocksExecution = {
  // 1. Searing Blaze & general Landfall/condition dual-target burn
  dealDamageToPlayerOrPlaneswalkerAndControlledCreature: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealDamageToPlayerOrPlaneswalkerAndControlledCreature'>, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const st = ctx.trace.state;
      const enhanced =
        effect.enhancedAmount !== undefined &&
        effect.enhancedCondition !== undefined &&
        conditionHolds(
          { state: st, battlefield: st.battlefield, map: derivedCharacteristics(st) },
          effect.enhancedCondition,
          ctx.sourceOid,
          ctx.controller,
        );
      const amount = enhanced ? effect.enhancedAmount! : effect.amount;
      const sourceCard = ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      const instances: DamageInstance[] = [];
      let defendingPlayer: PlayerId;
      if (ctx.target.kind === 'player') {
        defendingPlayer = ctx.target.player;
        instances.push(
          noncombatDamage(
            ctx.sourceOid,
            ctx.controller,
            { kind: 'player', player: ctx.target.player },
            amount,
            sourceCard,
          ),
        );
      } else if (ctx.target.kind === 'permanent') {
        const pw = tryObject(ctx.trace.state, ctx.target.oid);
        if (pw?.zone !== 'battlefield') return ctx.trace;
        defendingPlayer = controllerOf(ctx.trace.state, ctx.target.oid);
        instances.push(
          noncombatDamage(
            ctx.sourceOid,
            ctx.controller,
            { kind: 'permanent', oid: ctx.target.oid },
            amount,
            sourceCard,
          ),
        );
      } else {
        return ctx.trace;
      }
      const sourceRef = sourceCard ?? ctx.sourceOid;
      const creatures = ctx.trace.state.battlefield
        .filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === defendingPlayer &&
            isCreatureObject(ctx.trace.state, oid) &&
            canBeTargetedBy(ctx.trace.state, oid, sourceRef, ctx.controller),
        )
        .sort((a, b) => {
          const aKill = toughnessOf(ctx.trace.state, a) <= amount ? 1 : 0;
          const bKill = toughnessOf(ctx.trace.state, b) <= amount ? 1 : 0;
          if (bKill !== aKill) return bKill - aKill;
          return powerOf(ctx.trace.state, b) - powerOf(ctx.trace.state, a);
        });
      const creature = creatures[0];
      if (creature !== undefined) {
        instances.push(
          noncombatDamage(
            ctx.sourceOid,
            ctx.controller,
            { kind: 'permanent', oid: creature },
            amount,
            sourceCard,
          ),
        );
      }
      return applyDamage(ctx.trace, instances);
    },
  } satisfies EffectExecution<'dealDamageToPlayerOrPlaneswalkerAndControlledCreature'>,

  // 2. Refraction Trap: CR 615.1 / 615.7 chosen-source damage prevention & retaliation
  preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate'>, ctx) => {
      const sourceCard = ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined || ctx.target === null || ctx.target.kind === 'spell') {
        return ctx.trace;
      }
      const targetIncarnation =
        ctx.target.kind === 'permanent' ? tryObject(ctx.trace.state, ctx.target.oid)?.incarnation : undefined;
      const existing = ctx.trace.state.turn.chosenSourcePreventionShields ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          chosenSourcePreventionShields: [
            ...existing,
            {
              player: ctx.controller,
              sourceOid: ctx.sourceOid,
              sourceCard,
              remaining: effect.amount,
              boundDamageSourceOid: null,
              retaliateTarget: ctx.target,
              ...(targetIncarnation === undefined ? {} : { retaliateTargetIncarnation: targetIncarnation }),
            },
          ],
        },
      });
    },
  } satisfies EffectExecution<'preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate'>,

  // 3. Obscuring Haze: prevent all damage dealt by creatures opponents control this turn
  preventAllDamageByOpponentsCreaturesThisTurn: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'preventAllDamageByOpponentsCreaturesThisTurn'>, ctx) => {
      const existing = ctx.trace.state.turn.preventAllDamageByOpponentsCreatures ?? [];
      if (existing.includes(ctx.controller)) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          preventAllDamageByOpponentsCreatures: [...existing, ctx.controller],
        },
      });
    },
  } satisfies EffectExecution<'preventAllDamageByOpponentsCreaturesThisTurn'>,

  // 4. Nemesis Trap: exile target attacking creature, create token copy, exile at next end step
  exileTargetAndCreateDelayedExileTokenCopy: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'exileTargetAndCreateDelayedExileTokenCopy'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      // Copy uses last-known characteristics (CR 707.2 / 608.2h): create copy from copiable card before exiling.
      const before = new Set(ctx.trace.state.battlefield);
      let current = createCopiedToken(ctx.trace, ctx.controller, copiableCardOf(obj));
      const createdOids = current.state.battlefield.filter((oid) => !before.has(oid));
      current = moveObject(current, targetOid, 'exile');
      if (createdOids.length > 0) {
        const existing = current.state.delayedEndStepExiles ?? [];
        const entries = createdOids.map((oid) => ({
          oid,
          incarnation: tryObject(current.state, oid)?.incarnation ?? 0,
        }));
        current = withState(current, {
          ...current.state,
          delayedEndStepExiles: [...existing, ...entries],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'exileTargetAndCreateDelayedExileTokenCopy'>,

  // 5. Stone Idol Trap: create token and exile it at the beginning of your next end step
  createTokenExileAtYourNextEndStep: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createTokenExileAtYourNextEndStep'>, ctx) => {
      const spec: TokenSpec = {
        name: effect.token.name,
        power: effect.token.power,
        toughness: effect.token.toughness,
        colors: [...effect.token.colors],
        subtypes: [...effect.token.subtypes],
        keywords: [...effect.token.keywords],
        ...(effect.token.artifact === true ? { artifact: true as const } : {}),
      };
      const before = new Set(ctx.trace.state.battlefield);
      let current = createToken(ctx.trace, ctx.controller, spec);
      const createdOids = current.state.battlefield.filter((oid) => !before.has(oid));
      if (createdOids.length > 0) {
        const existing = current.state.delayedExileAtYourNextEndStep ?? [];
        const entries = createdOids.map((oid) => ({
          oid,
          incarnation: tryObject(current.state, oid)?.incarnation ?? 0,
          controller: ctx.controller,
        }));
        current = withState(current, {
          ...current.state,
          delayedExileAtYourNextEndStep: [...existing, ...entries],
        });
      }
      return current;
    },
  } satisfies EffectExecution<'createTokenExileAtYourNextEndStep'>,

  // 6. Planebound Accomplice: put matching card from hand onto battlefield, sacrifice at next end step
  putCardFromHandWithDelayedSacrifice: {
    recheck: 'untargeted',
    apply: uninterruptibleResolutionError('putCardFromHandWithDelayedSacrifice'),
  } satisfies EffectExecution<'putCardFromHandWithDelayedSacrifice'>,

  // 7. Jazal Goldmane / Rabble-Rouser: dynamic attacking-creature pump until end of turn
  pumpAttackingCreaturesDynamicUntilEot: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'pumpAttackingCreaturesDynamicUntilEot'>, ctx) => {
      const attackingOids = ctx.trace.state.combat.attacks
        .map((attack) => attack.oid)
        .filter(
          (oid) =>
            tryObject(ctx.trace.state, oid)?.zone === 'battlefield' &&
            (effect.whose === 'all' || controllerOf(ctx.trace.state, oid) === ctx.controller),
        );
      if (attackingOids.length === 0) return ctx.trace;
      const delta =
        effect.amountSource === 'attackingCreatures'
          ? ctx.trace.state.combat.attacks.length
          : Math.max(0, powerOf(ctx.trace.state, ctx.sourceOid));
      if (delta === 0) return ctx.trace;
      let state = ctx.trace.state;
      const added: ContinuousEffect[] = [];
      for (const oid of attackingOids) {
        const id = continuousEffectId(state.nextId);
        added.push({
          id,
          kind: 'ptMod',
          layer: '7c',
          affects: onlyObject(oid),
          power: delta,
          toughness: effect.pumpToughness ? delta : 0,
          duration: 'endOfTurn',
          timestamp: state.nextId,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        });
        state = { ...state, nextId: state.nextId + 1 };
      }
      return withState(ctx.trace, {
        ...state,
        continuous: [...state.continuous, ...added],
      });
    },
  } satisfies EffectExecution<'pumpAttackingCreaturesDynamicUntilEot'>,

  // 8. Giver of Runes: protection from colorless or chosen color until end of turn
  grantProtectionFromColorlessOrChosenColorUntilEot: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'grantProtectionFromColorlessOrChosenColorUntilEot'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      if (tryObject(ctx.trace.state, oid)?.zone !== 'battlefield') return ctx.trace;
      const quality = chooseProtectionQuality(ctx.trace, ctx.controller);
      const state = ctx.trace.state;
      const added: ContinuousEffect = {
        id: continuousEffectId(state.nextId),
        kind: 'abilityChange',
        layer: '6',
        affects: onlyObject(oid),
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'protection', quality }],
        removeKeywordAbilities: [],
        addAbilities: [],
        removeAll: false,
        prohibitActivation: false,
        duration: 'endOfTurn',
        timestamp: state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...state,
        nextId: state.nextId + 1,
        continuous: [...state.continuous, added],
      });
    },
  } satisfies EffectExecution<'grantProtectionFromColorlessOrChosenColorUntilEot'>,

  // 9. Emry, Lurker of the Loch: grant cast target card from your graveyard this turn
  grantCastTargetGraveyardCardThisTurn: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'grantCastTargetGraveyardCardThisTurn'>, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'graveyard' || obj.owner !== ctx.controller) return ctx.trace;
      return withState(
        ctx.trace,
        updateObject(ctx.trace.state, oid, (existing) => ({
          ...existing,
          graveyardCastPermission: {
            player: ctx.controller,
            turn: ctx.trace.state.turn.number,
          },
        })),
      );
    },
  } satisfies EffectExecution<'grantCastTargetGraveyardCardThisTurn'>,

  // 10. Jolrael, Mwonvuli Recluse: controlled creatures have base P/T X/X = hand size until EOT
  setControlledCreaturesBasePtEqualToHandSizeUntilEot: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'setControlledCreaturesBasePtEqualToHandSizeUntilEot'>, ctx) => {
      const x = playerOf(ctx.trace.state, ctx.controller).hand.length;
      const creatures = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && isCreatureObject(ctx.trace.state, oid),
      );
      if (creatures.length === 0) return ctx.trace;
      let state = ctx.trace.state;
      const added: ContinuousEffect[] = [];
      for (const oid of creatures) {
        added.push({
          id: continuousEffectId(state.nextId),
          kind: 'ptSet',
          layer: '7b',
          affects: onlyObject(oid),
          power: x,
          toughness: x,
          duration: 'endOfTurn',
          timestamp: state.nextId,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        });
        state = { ...state, nextId: state.nextId + 1 };
      }
      return withState(ctx.trace, {
        ...state,
        continuous: [...state.continuous, ...added],
      });
    },
  } satisfies EffectExecution<'setControlledCreaturesBasePtEqualToHandSizeUntilEot'>,

  // 11. Tasigur, the Golden Fang: mill N, then opponent chooses a nonland card from your graveyard to return to hand
  millThenOpponentReturnsNonlandFromYourGraveyardToHand: {
    recheck: 'untargeted',
    apply: uninterruptibleResolutionError('millThenOpponentReturnsNonlandFromYourGraveyardToHand'),
  } satisfies EffectExecution<'millThenOpponentReturnsNonlandFromYourGraveyardToHand'>,

  // 12. Mayael the Anima: look at top N, may put creature card with power >= M onto battlefield, rest bottom
  lookAtTopMayPutMatchingCreatureOntoBattlefield: {
    recheck: 'untargeted',
    apply: uninterruptibleResolutionError('lookAtTopMayPutMatchingCreatureOntoBattlefield'),
  } satisfies EffectExecution<'lookAtTopMayPutMatchingCreatureOntoBattlefield'>,

  // 13. Thoughtpicker Witch: look at top N of target opponent's library, exile one
  lookAtTopOfTargetOpponentsLibraryExileOne: {
    recheck: 'printedMode',
    apply: uninterruptibleResolutionError('lookAtTopOfTargetOpponentsLibraryExileOne'),
  } satisfies EffectExecution<'lookAtTopOfTargetOpponentsLibraryExileOne'>,

  // 14. Thoughtcutter Agent & Hired Torturer: target player/opponent loses N life and reveals hand / random card
  targetPlayerLosesLifeAndRevealsHand: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'targetPlayerLosesLifeAndRevealsHand'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const afterLife = loseLife(ctx.trace, targetPlayer, effect.amount);
      const hand = playerOf(afterLife.state, targetPlayer).hand;
      if (hand.length === 0) return afterLife;
      const oids =
        effect.randomCard === true
          ? [hand[(afterLife.state.turn.number + afterLife.state.nextId) % hand.length]!]
          : [...hand];
      return emit(afterLife, { type: 'handRevealed', player: targetPlayer, oids });
    },
  } satisfies EffectExecution<'targetPlayerLosesLifeAndRevealsHand'>,

  // 15. Droning Bureaucrats: each creature with mana value X can't attack or block this turn
  creaturesWithManaValueXCantAttackOrBlockThisTurn: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'creaturesWithManaValueXCantAttackOrBlockThisTurn'>, ctx) => {
      const x = ctx.x ?? 0;
      const matching = ctx.trace.state.battlefield.filter((oid) => {
        if (!isCreatureObject(ctx.trace.state, oid)) return false;
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && cardManaValue(copiableCardOf(obj)) === x;
      });
      if (matching.length === 0) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turnCombatRules: [
          ...ctx.trace.state.turnCombatRules,
          ...matching.flatMap((subject) => [
            { rule: 'cantAttackThisTurn' as const, sourceOid: ctx.sourceOid, subject },
            { rule: 'cantBlockThisTurn' as const, sourceOid: ctx.sourceOid, subject },
          ]),
        ],
      });
    },
  } satisfies EffectExecution<'creaturesWithManaValueXCantAttackOrBlockThisTurn'>,

  // 16. En-Kor cycle: redirect next N damage from this creature to target creature you control this turn
  redirectNextDamageFromSelfToTargetCreatureThisTurn: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'redirectNextDamageFromSelfToTargetCreatureThisTurn'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      const existing = ctx.trace.state.turn.enKorRedirectShields ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          enKorRedirectShields: [
            ...existing,
            {
              fromOid: ctx.sourceOid,
              toOid: ctx.target.oid,
              toIncarnation: targetObj.incarnation ?? 0,
              remaining: effect.amount,
            },
          ],
        },
      });
    },
  } satisfies EffectExecution<'redirectNextDamageFromSelfToTargetCreatureThisTurn'>,
} satisfies {
  readonly dealDamageToPlayerOrPlaneswalkerAndControlledCreature: EffectExecution<'dealDamageToPlayerOrPlaneswalkerAndControlledCreature'>;
  readonly preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate: EffectExecution<'preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate'>;
  readonly preventAllDamageByOpponentsCreaturesThisTurn: EffectExecution<'preventAllDamageByOpponentsCreaturesThisTurn'>;
  readonly exileTargetAndCreateDelayedExileTokenCopy: EffectExecution<'exileTargetAndCreateDelayedExileTokenCopy'>;
  readonly createTokenExileAtYourNextEndStep: EffectExecution<'createTokenExileAtYourNextEndStep'>;
  readonly putCardFromHandWithDelayedSacrifice: EffectExecution<'putCardFromHandWithDelayedSacrifice'>;
  readonly pumpAttackingCreaturesDynamicUntilEot: EffectExecution<'pumpAttackingCreaturesDynamicUntilEot'>;
  readonly grantProtectionFromColorlessOrChosenColorUntilEot: EffectExecution<'grantProtectionFromColorlessOrChosenColorUntilEot'>;
  readonly grantCastTargetGraveyardCardThisTurn: EffectExecution<'grantCastTargetGraveyardCardThisTurn'>;
  readonly setControlledCreaturesBasePtEqualToHandSizeUntilEot: EffectExecution<'setControlledCreaturesBasePtEqualToHandSizeUntilEot'>;
  readonly millThenOpponentReturnsNonlandFromYourGraveyardToHand: EffectExecution<'millThenOpponentReturnsNonlandFromYourGraveyardToHand'>;
  readonly lookAtTopMayPutMatchingCreatureOntoBattlefield: EffectExecution<'lookAtTopMayPutMatchingCreatureOntoBattlefield'>;
  readonly lookAtTopOfTargetOpponentsLibraryExileOne: EffectExecution<'lookAtTopOfTargetOpponentsLibraryExileOne'>;
  readonly targetPlayerLosesLifeAndRevealsHand: EffectExecution<'targetPlayerLosesLifeAndRevealsHand'>;
  readonly creaturesWithManaValueXCantAttackOrBlockThisTurn: EffectExecution<'creaturesWithManaValueXCantAttackOrBlockThisTurn'>;
  readonly redirectNextDamageFromSelfToTargetCreatureThisTurn: EffectExecution<'redirectNextDamageFromSelfToTargetCreatureThisTurn'>;
};

export const pareto33aClassicStandardUnlocksPause = {
  putCardFromHandWithDelayedSacrifice: (ctx) => {
    if (ctx.step.effect.kind !== 'putCardFromHandWithDelayedSacrifice') return 'continue';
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
        ? 'You may put a matching card from your hand onto the battlefield (sacrificed at end step)'
        : 'Choose a matching card from your hand to put onto the battlefield (sacrificed at end step)',
      delayedSacrifice: true,
    });
  },

  millThenOpponentReturnsNonlandFromYourGraveyardToHand: (ctx) => {
    if (ctx.step.effect.kind !== 'millThenOpponentReturnsNonlandFromYourGraveyardToHand') return 'continue';
    const afterMill = millCards(ctx.current, ctx.controller, ctx.step.effect.millCount);
    const gy = playerOf(afterMill.state, ctx.controller).graveyard;
    const nonlands = gy.filter((oid) => {
      const obj = tryObject(afterMill.state, oid);
      return obj !== undefined && obj.card.kind !== 'land';
    });
    return pauseChooseFromRevealedZone(ctx, afterMill, {
      player: opponentOf(ctx.controller),
      prompt: 'Choose a nonland card from that player’s graveyard to return to their hand',
      action: 'returnToHand',
      prefix: 'gy',
      candidates: nonlands,
      optional: false,
    });
  },

  lookAtTopMayPutMatchingCreatureOntoBattlefield: (ctx) => {
    if (ctx.step.effect.kind !== 'lookAtTopMayPutMatchingCreatureOntoBattlefield') return 'continue';
    const lib = playerOf(ctx.current.state, ctx.controller).library;
    const looked = lib.slice(0, Math.min(ctx.step.effect.count, lib.length));
    if (looked.length === 0) return 'continue';
    const minPower = ctx.step.effect.minPower;
    const eligible = looked.filter((oid) => {
      const obj = tryObject(ctx.current.state, oid);
      return obj?.card.kind === 'creature' && obj.card.power >= minPower;
    });
    return pauseChooseFromRevealedZone(ctx, ctx.current, {
      player: ctx.controller,
      prompt: `You may put a creature card with power ${minPower} or greater onto the battlefield`,
      action: 'putOnBattlefield',
      prefix: 'bf',
      candidates: eligible,
      optional: true,
      revealedOids: looked,
      allWindow: looked,
      restDestination: 'bottom',
    });
  },

  lookAtTopOfTargetOpponentsLibraryExileOne: (ctx) => {
    if (ctx.step.effect.kind !== 'lookAtTopOfTargetOpponentsLibraryExileOne') return 'continue';
    const targetPlayer =
      ctx.step.target?.kind === 'player' ? ctx.step.target.player : opponentOf(ctx.controller);
    const lib = playerOf(ctx.current.state, targetPlayer).library;
    const looked = lib.slice(0, Math.min(ctx.step.effect.count, lib.length));
    if (looked.length === 0) return 'continue';
    return pauseChooseFromRevealedZone(ctx, ctx.current, {
      player: ctx.controller,
      prompt: "Choose a card from the top of that opponent's library to exile",
      action: 'exile',
      prefix: 'exile',
      candidates: looked,
      optional: false,
      revealedOids: looked,
    });
  },
} satisfies {
  readonly putCardFromHandWithDelayedSacrifice: ResolutionPause;
  readonly millThenOpponentReturnsNonlandFromYourGraveyardToHand: ResolutionPause;
  readonly lookAtTopMayPutMatchingCreatureOntoBattlefield: ResolutionPause;
  readonly lookAtTopOfTargetOpponentsLibraryExileOne: ResolutionPause;
};
