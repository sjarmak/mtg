/**
 * Kernel execution rows & step hooks for Pareto 22A (Ben Stark Battle Box & Scryfall Pareto closure).
 */
import { BASIC_LAND_TYPES, cardManaValue, ZERO_MANA_COST, type Color } from '@mtg/dsl';
import { onlyObject } from '../continuous';
import { sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { opponentOf, type ObjectId, type PlayerId } from '../ids';
import { controllerOf, hasCardType, hasSubtype, powerOf, toughnessOf } from '../layers';
import { setLife } from '../life';
import { executePayment, planPayment } from '../mana';
import { discardFromHand } from '../scry';
import type { GameState, Target } from '../state';
import { emit, playerOf, putObject, withState, type Trace } from '../trace';
import { drawCards, getObject, moveObject, tryObject, untapObject } from '../zones';
import type { StepEntryHooks } from './step-hooks';
import { pauseTellingTimePick, uninterruptibleResolutionError } from './interactive-choice-pauses';
import type { ResolutionPause } from './pause';

function basicLandTypesControlledCount(state: GameState, player: PlayerId): number {
  let count = 0;
  for (const landType of BASIC_LAND_TYPES) {
    const has = state.battlefield.some(
      (oid) =>
        controllerOf(state, oid) === player &&
        hasCardType(state, oid, 'land') &&
        hasSubtype(state, oid, landType),
    );
    if (has) count += 1;
  }
  return count;
}

function addPtModUntilEndOfTurn(
  state: GameState,
  sourceOid: ObjectId,
  oid: ObjectId,
  power: number,
  toughness: number,
): GameState {
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [
      ...state.continuous,
      {
        id: `pareto22a:pt:${sourceOid}:${String(state.nextId)}`,
        kind: 'ptMod',
        layer: '7c',
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        timestamp: state.nextId,
        sourceOid,
        enabledWhile: null,
        power,
        toughness,
      },
    ],
  };
}

function addColorChangeUntilEndOfTurn(
  state: GameState,
  sourceOid: ObjectId,
  oid: ObjectId,
  color: Color,
): GameState {
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [
      ...state.continuous,
      {
        id: `pareto22a:color:${sourceOid}:${String(state.nextId)}`,
        kind: 'colorChange',
        layer: '5',
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        timestamp: state.nextId,
        sourceOid,
        enabledWhile: null,
        setColors: [color],
        addColors: [],
      },
    ],
  };
}

export const pareto22aBattleboxStepHooks = {
  upkeep: [
    (trace: Trace): Trace => {
      const pending = trace.state.delayedUpkeepDraws;
      if (pending === undefined || pending.length === 0) return trace;
      const cleared = withState(trace, {
        ...trace.state,
        delayedUpkeepDraws: [],
      });
      return pending.reduce((acc, entry) => drawCards(acc, entry.player, entry.count), cleared);
    },
  ],
  end: [
    (trace: Trace): Trace => {
      const pending = trace.state.delayedEndStepReturnsTransformed;
      if (pending === undefined || pending.length === 0) return trace;
      const cleared = withState(trace, {
        ...trace.state,
        delayedEndStepReturnsTransformed: [],
      });
      return pending.reduce((acc, entry) => {
        const obj = tryObject(acc.state, entry.oid);
        if (obj === undefined || obj.zone !== 'graveyard' || (obj.incarnation ?? 0) !== entry.incarnation) {
          return acc;
        }
        return moveObject(acc, entry.oid, 'battlefield', {
          controller: entry.controller,
          transformed: true,
        });
      }, cleared);
    },
  ],
} satisfies StepEntryHooks;

export const pareto22aBattleboxExecution = {
  pumpPerBasicLandTypeControlled: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      const oid =
        effect.target.kind === 'selfCreature'
          ? ctx.sourceOid
          : ctx.target?.kind === 'permanent'
            ? ctx.target.oid
            : undefined;
      if (oid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const domain = basicLandTypesControlledCount(ctx.trace.state, ctx.controller);
      if (domain === 0) return ctx.trace;
      return withState(
        ctx.trace,
        addPtModUntilEndOfTurn(
          ctx.trace.state,
          ctx.sourceOid,
          oid,
          effect.powerPer * domain,
          effect.toughnessPer * domain,
        ),
      );
    },
  },

  drawCardsAtNextUpkeep: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const existing = ctx.trace.state.delayedUpkeepDraws ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        delayedUpkeepDraws: [...existing, { player: ctx.controller, count: effect.count }],
      });
    },
  },

  sacrificeSelfUnlessManaColorSpent: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      if (source.manaColorsSpent?.includes(effect.color) === true) return ctx.trace;
      return sacrificePermanent(ctx.trace, ctx.sourceOid, controllerOf(ctx.trace.state, ctx.sourceOid));
    },
  },

  returnTargetCreatureDamagedPlayerControlsToHand: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      return moveObject(ctx.trace, ctx.target.oid, 'hand');
    },
  },

  returnTargetCreatureYouOwnToHand: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield' || obj.owner !== ctx.controller) return ctx.trace;
      return moveObject(ctx.trace, ctx.target.oid, 'hand');
    },
  },

  lookAtTopThreeOneHandOneTopOneBottom: {
    recheck: 'untargeted' as const,
    apply: uninterruptibleResolutionError('lookAtTopThreeOneHandOneTopOneBottom'),
  },

  reorderTopCardsOfTargetPlayerLibrary: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      // Looking at the top N cards and putting them back in any order preserves their zone & order by default.
      return ctx.trace;
    },
  },

  returnTargetCreatureUnlessPays: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      if (tryObject(ctx.trace.state, ctx.target.oid)?.zone !== 'battlefield') return ctx.trace;
      const payer = controllerOf(ctx.trace.state, ctx.target.oid);
      const toll = { ...ZERO_MANA_COST, generic: effect.generic };
      const plan = planPayment(ctx.trace.state, payer, toll);
      if (plan !== null) {
        return executePayment(ctx.trace, payer, toll, plan);
      }
      return moveObject(ctx.trace, ctx.target.oid, 'hand');
    },
  },

  targetPlayerDiscardsOrMorbidChooseDiscard: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const victim = ctx.target.player;
      const hand = [...playerOf(ctx.trace.state, victim).hand];
      if (hand.length === 0) return ctx.trace;
      const morbid = (ctx.trace.state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (departure) => departure.creature && departure.died,
      );
      let current = ctx.trace;
      if (morbid) {
        current = emit(current, { type: 'handRevealed', player: victim, oids: hand });
      }
      // Choose highest mana value nonland cards when morbid, otherwise lowest impact cards.
      const sorted = [...hand].sort((a, b) => {
        const ca = getObject(current.state, a).card;
        const cb = getObject(current.state, b).card;
        const sa = ca.kind === 'land' ? -1 : cardManaValue(ca);
        const sb = cb.kind === 'land' ? -1 : cardManaValue(cb);
        return morbid ? sb - sa : sa - sb;
      });
      const toDiscard = sorted.slice(0, Math.min(effect.count, sorted.length));
      return discardFromHand(current, victim, toDiscard, null);
    },
  },

  exchangeLifeTotalWithSourceToughness: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const currentLife = playerOf(ctx.trace.state, ctx.controller).life;
      const currentToughness = toughnessOf(ctx.trace.state, ctx.sourceOid);
      const currentPower = powerOf(ctx.trace.state, ctx.sourceOid);
      if (currentToughness < 0) return ctx.trace;
      const lifeUpdated = setLife(ctx.trace, ctx.controller, currentToughness);
      return withState(lifeUpdated, {
        ...lifeUpdated.state,
        nextId: lifeUpdated.state.nextId + 1,
        continuous: [
          ...lifeUpdated.state.continuous,
          {
            id: `pareto22a:exchangeToughness:${ctx.sourceOid}:${String(lifeUpdated.state.nextId)}`,
            kind: 'ptSet',
            layer: '7b',
            duration: 'whileOnBattlefield',
            affects: onlyObject(ctx.sourceOid),
            timestamp: lifeUpdated.state.nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
            power: currentPower,
            toughness: currentLife,
          },
        ],
      });
    },
  },

  pumpSelfAndBecomeChosenColorUntilEndOfTurn: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return ctx.trace;
      const pumped = addPtModUntilEndOfTurn(
        ctx.trace.state,
        ctx.sourceOid,
        ctx.sourceOid,
        effect.power,
        effect.toughness,
      );
      // Choose black by default (dodges Doom Blade / Terror) or green if already black.
      const chosenColor: Color = source.card.colors.includes('B') ? 'G' : 'B';
      return withState(
        ctx.trace,
        addColorChangeUntilEndOfTurn(pumped, ctx.sourceOid, ctx.sourceOid, chosenColor),
      );
    },
  },

  untapTargetAttackingAndPreventCombatDamage: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const untapped = untapObject(ctx.trace, oid);
      const inc = obj.incarnation ?? 0;
      const id1 = `pareto22a:ith:to:${oid}:${String(untapped.state.nextId)}`;
      const id2 = `pareto22a:ith:from:${oid}:${String(untapped.state.nextId + 1)}`;
      return withState(untapped, {
        ...untapped.state,
        nextId: untapped.state.nextId + 2,
        replacements: [
          ...untapped.state.replacements,
          {
            id: id1,
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: untapped.state.nextId,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: oid,
              toController: null,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: true,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          },
          {
            id: id2,
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: untapped.state.nextId + 1,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: oid,
              fromSourceIncarnation: inc,
              fromSpellSource: null,
              combatOnly: true,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          },
        ],
      });
    },
  },

  returnSelfTransformedAtNextEndStep: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj === undefined || obj.zone !== 'graveyard') return ctx.trace;
      const existing = ctx.trace.state.delayedEndStepReturnsTransformed ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        delayedEndStepReturnsTransformed: [
          ...existing,
          { oid: ctx.sourceOid, incarnation: obj.incarnation ?? 0, controller: ctx.controller },
        ],
      });
    },
  },

  exileGraveyardCreatureBecomeCopyKeepingAbility: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, ctx.target.oid);
      if (targetObj === undefined || targetObj.zone !== 'graveyard') return ctx.trace;
      const exiled = moveObject(ctx.trace, ctx.target.oid, 'exile');
      const source = tryObject(exiled.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield') return exiled;
      const copyAbility = source.card.abilities.find(
        (ab) =>
          ab.kind === 'activated' &&
          ab.effects.some((e) => e.kind === 'exileGraveyardCreatureBecomeCopyKeepingAbility'),
      );
      const copied = targetObj.card;
      const mergedCard =
        copyAbility !== undefined ? { ...copied, abilities: [...copied.abilities, copyAbility] } : copied;
      return withState(exiled, putObject(exiled.state, { ...source, copiableCard: mergedCard }));
    },
  },

  counterTargetSpellExileWithSuspend: {
    recheck: 'spellOnStack' as const,
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'spell') return ctx.trace;
      const spellOid = ctx.target.oid;
      const stackIdx = ctx.trace.state.stack.findIndex(
        (entry) => entry.oid === spellOid && entry.ability === null,
      );
      if (stackIdx < 0) return ctx.trace;
      const spellObj = tryObject(ctx.trace.state, spellOid);
      const withoutSpell = withState(ctx.trace, {
        ...ctx.trace.state,
        stack: ctx.trace.state.stack.filter((_, i) => i !== stackIdx),
      });
      if (spellObj === undefined) return withoutSpell;
      const exiled = moveObject(withoutSpell, spellOid, 'exile');
      const exiledObj = getObject(exiled.state, spellOid);
      const hasSuspend = exiledObj.card.keywordAbilities?.some((k) => k.kind === 'suspend') === true;
      const updatedCard = hasSuspend
        ? exiledObj.card
        : {
            ...exiledObj.card,
            keywordAbilities: [
              ...(exiledObj.card.keywordAbilities ?? []),
              { kind: 'suspend' as const, time: effect.timeCounters, cost: ZERO_MANA_COST },
            ],
          };
      return withState(
        exiled,
        putObject(exiled.state, {
          ...exiledObj,
          card: updatedCard,
          timeCounters: effect.timeCounters,
        }),
      );
    },
  },

  changeSingleTargetSpellTarget: {
    recheck: 'spellOnStack' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'spell') return ctx.trace;
      const spellOid = ctx.target.oid;
      const entry = ctx.trace.state.stack.find((e) => e.oid === spellOid && e.ability === null);
      if (entry === undefined) return ctx.trace;
      const slotIdx = entry.targets.findIndex((t) => t !== null);
      if (slotIdx < 0) return ctx.trace;
      const oldTarget = entry.targets[slotIdx]!;
      let newTarget = oldTarget;
      if (oldTarget.kind === 'player') {
        newTarget = { kind: 'player', player: opponentOf(oldTarget.player) };
      } else if (oldTarget.kind === 'permanent') {
        const alt = ctx.trace.state.battlefield.find(
          (oid) => oid !== oldTarget.oid && hasCardType(ctx.trace.state, oid, 'creature'),
        );
        if (alt !== undefined) newTarget = { kind: 'permanent', oid: alt };
      }
      if (newTarget === oldTarget) return ctx.trace;
      const nextTargets = entry.targets.map((t, i) => (i === slotIdx ? newTarget : t));
      const updated = withState(ctx.trace, {
        ...ctx.trace.state,
        stack: ctx.trace.state.stack.map((e) =>
          e.oid === spellOid && e.ability === null ? { ...e, targets: nextTargets } : e,
        ),
      });
      return emit(updated, {
        type: 'spellTargetsChanged',
        player: ctx.controller,
        oid: spellOid,
        targets: nextTargets.filter((t): t is Target => t !== null),
      });
    },
  },
} satisfies {
  readonly pumpPerBasicLandTypeControlled: EffectExecution<'pumpPerBasicLandTypeControlled'>;
  readonly drawCardsAtNextUpkeep: EffectExecution<'drawCardsAtNextUpkeep'>;
  readonly sacrificeSelfUnlessManaColorSpent: EffectExecution<'sacrificeSelfUnlessManaColorSpent'>;
  readonly returnTargetCreatureDamagedPlayerControlsToHand: EffectExecution<'returnTargetCreatureDamagedPlayerControlsToHand'>;
  readonly returnTargetCreatureYouOwnToHand: EffectExecution<'returnTargetCreatureYouOwnToHand'>;
  readonly lookAtTopThreeOneHandOneTopOneBottom: EffectExecution<'lookAtTopThreeOneHandOneTopOneBottom'>;
  readonly reorderTopCardsOfTargetPlayerLibrary: EffectExecution<'reorderTopCardsOfTargetPlayerLibrary'>;
  readonly returnTargetCreatureUnlessPays: EffectExecution<'returnTargetCreatureUnlessPays'>;
  readonly targetPlayerDiscardsOrMorbidChooseDiscard: EffectExecution<'targetPlayerDiscardsOrMorbidChooseDiscard'>;
  readonly exchangeLifeTotalWithSourceToughness: EffectExecution<'exchangeLifeTotalWithSourceToughness'>;
  readonly pumpSelfAndBecomeChosenColorUntilEndOfTurn: EffectExecution<'pumpSelfAndBecomeChosenColorUntilEndOfTurn'>;
  readonly untapTargetAttackingAndPreventCombatDamage: EffectExecution<'untapTargetAttackingAndPreventCombatDamage'>;
  readonly returnSelfTransformedAtNextEndStep: EffectExecution<'returnSelfTransformedAtNextEndStep'>;
  readonly exileGraveyardCreatureBecomeCopyKeepingAbility: EffectExecution<'exileGraveyardCreatureBecomeCopyKeepingAbility'>;
  readonly counterTargetSpellExileWithSuspend: EffectExecution<'counterTargetSpellExileWithSuspend'>;
  readonly changeSingleTargetSpellTarget: EffectExecution<'changeSingleTargetSpellTarget'>;
};

export const pareto22aBattleboxPause = {
  lookAtTopThreeOneHandOneTopOneBottom: (ctx) => {
    const lib = playerOf(ctx.current.state, ctx.controller).library;
    const looked = lib.slice(0, Math.min(3, lib.length));
    return pauseTellingTimePick(ctx, looked);
  },
} satisfies { readonly lookAtTopThreeOneHandOneTopOneBottom: ResolutionPause };
