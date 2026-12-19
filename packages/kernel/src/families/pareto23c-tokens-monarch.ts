/**
 * Kernel execution rows and step hooks for Pareto 23C:
 * - The Monarch (CR 724): end-step draw trigger, `becomeMonarch`,
 *   `exileUntilOpponentBecomesMonarch`, `monarchConditionalUpkeepToken`,
 *   `monarchConditionalDamage`.
 * - Predefined Artifact Tokens & Team/Food Payoffs.
 */
import {
  isGrantableKeywordAbilityKind,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_TREASURE_TOKEN,
  type Effect,
  type TokenSpec,
} from '@mtg/dsl';
import { onlyObject } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage } from '../damage';
import type { EffectExecution } from '../effects';
import { opponentOf, type ObjectId } from '../ids';
import { controllerOf, hasCardType, hasKeyword } from '../layers';
import { executePayment, planPayment } from '../mana';
import { becomeMonarch, isMonarch, monarchOf } from '../monarch';
import type { GameState } from '../state';
import { emit, playerOf, withState, type Trace } from '../trace';
import { cardMatchesCardFilter } from '../zone-filter';
import { createToken, drawCards, moveObject, putOnLibrary, tryObject } from '../zones';
import type { StepEntryHooks } from './step-hooks';

export { becomeMonarch, isMonarch, monarchOf };

const PREDEFINED_TOKEN_BY_KIND: Readonly<Record<'Food' | 'Treasure' | 'Clue' | 'Blood', TokenSpec>> = {
  Food: STANDARD_FOOD_TOKEN,
  Treasure: STANDARD_TREASURE_TOKEN,
  Clue: STANDARD_CLUE_TOKEN,
  Blood: STANDARD_BLOOD_TOKEN,
};

/**
 * CR 724.2: "At the beginning of the monarch's end step, that player draws a card."
 */
export const pareto23cTokensMonarchStepHooks = {
  end: [
    (trace: Trace): Trace => {
      const active = trace.state.turn.active;
      if (trace.state.monarch !== active) return trace;
      return drawCards(trace, active, 1);
    },
  ],
} satisfies StepEntryHooks;

function addKeywordGrantUntilEndOfTurn(
  state: GameState,
  sourceOid: ObjectId,
  oid: ObjectId,
  keyword: Extract<Effect, { readonly kind: 'putCountersAndGrantKeywordTeam' }>['keyword'],
): GameState {
  const abilityGranted = isGrantableKeywordAbilityKind(keyword);
  return {
    ...state,
    nextId: state.nextId + 1,
    continuous: [
      ...state.continuous,
      {
        id: `pareto23c:kw:${sourceOid}:${String(state.nextId)}`,
        kind: 'abilityChange',
        layer: '6',
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        timestamp: state.nextId,
        sourceOid,
        enabledWhile: null,
        addKeywords: abilityGranted ? [] : [keyword],
        removeKeywords: [],
        addKeywordAbilities: abilityGranted ? [{ kind: keyword }] : [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      },
    ],
  };
}

export const pareto23cTokensMonarchExecution = {
  becomeMonarch: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => becomeMonarch(ctx.trace, ctx.controller),
  },

  exileUntilOpponentBecomesMonarch: {
    recheck: 'printedMode' as const,
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const exiled = moveObject(ctx.trace, ctx.target.oid, 'exile');
      const after = tryObject(exiled.state, ctx.target.oid);
      if (after?.zone !== 'exile') return exiled;
      const existing = exiled.state.exiledUntilOpponentBecomesMonarch ?? [];
      return withState(exiled, {
        ...exiled.state,
        exiledUntilOpponentBecomesMonarch: [
          ...existing,
          {
            oid: ctx.target.oid,
            incarnation: after.incarnation ?? 0,
            controller: ctx.controller,
          },
        ],
      });
    },
  },

  putCountersAndGrantKeywordTeam: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const creatures = current.state.battlefield.filter(
        (oid) =>
          controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'creature'),
      );
      for (const oid of creatures) {
        current = placeCounters(current, oid, effect.counter, effect.count, ctx.controller);
        current = withState(
          current,
          addKeywordGrantUntilEndOfTurn(current.state, ctx.sourceOid, oid, effect.keyword),
        );
      }
      return current;
    },
  },

  optionalPayManaLookTopRevealCardToHandRestBottom: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const plan = planPayment(ctx.trace.state, ctx.controller, effect.manaCost);
      if (plan === null) return ctx.trace;
      let current = executePayment(ctx.trace, ctx.controller, effect.manaCost, plan);
      const lib = playerOf(current.state, ctx.controller).library;
      const topOids = lib.slice(0, effect.lookCount);
      if (topOids.length === 0) return current;
      const chosen = topOids.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && cardMatchesCardFilter(obj.card, ctx.controller, effect.cardFilter);
      });
      if (chosen !== undefined) {
        current = emit(current, {
          type: 'libraryCardsRevealed',
          player: ctx.controller,
          oids: [chosen],
        });
        current = moveObject(current, chosen, 'hand');
      }
      for (const oid of topOids) {
        if (oid !== chosen) {
          current = putOnLibrary(current, oid, 'bottom');
        }
      }
      return current;
    },
  },

  createFoodOrTreasureToken: {
    recheck: 'untargeted' as const,
    apply: (_effect, ctx) => {
      const setCode = tryObject(ctx.trace.state, ctx.sourceOid)?.card.set.code;
      const life = playerOf(ctx.trace.state, ctx.controller).life;
      const token = life <= 8 ? STANDARD_FOOD_TOKEN : STANDARD_TREASURE_TOKEN;
      return createToken(ctx.trace, ctx.controller, token, setCode);
    },
  },

  createPredefinedTokenPerOpponent: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const setCode = tryObject(ctx.trace.state, ctx.sourceOid)?.card.set.code;
      const opp = opponentOf(ctx.controller);
      const count = playerOf(ctx.trace.state, opp).lost ? 0 : 1;
      const token = PREDEFINED_TOKEN_BY_KIND[effect.tokenKind];
      let current = ctx.trace;
      for (let i = 0; i < count; i += 1) {
        current = createToken(current, ctx.controller, token, setCode);
      }
      return current;
    },
  },

  monarchConditionalUpkeepToken: {
    recheck: 'untargeted' as const,
    apply: (effect, ctx) => {
      const profile = ctx.trace.state.monarch === ctx.controller ? effect.monarchToken : effect.baseToken;
      const setCode = tryObject(ctx.trace.state, ctx.sourceOid)?.card.set.code;
      const token: TokenSpec = {
        name: profile.subtypes.join(' '),
        subtypes: [...profile.subtypes],
        power: profile.power,
        toughness: profile.toughness,
        colors: [...profile.colors],
        keywords: [...profile.keywords],
      };
      return createToken(ctx.trace, ctx.controller, token, setCode);
    },
  },

  monarchConditionalDamage: {
    recheck: 'printedMode' as const,
    apply: (effect, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const amount = ctx.trace.state.monarch === ctx.controller ? effect.monarchAmount : effect.baseAmount;
      const recipient =
        ctx.target.kind === 'player'
          ? { kind: 'player' as const, player: ctx.target.player }
          : ctx.target.kind === 'permanent'
            ? { kind: 'permanent' as const, oid: ctx.target.oid }
            : null;
      if (recipient === null) return ctx.trace;
      return applyDamage(ctx.trace, [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient,
          amount,
          combat: false,
          deathtouch: hasKeyword(ctx.trace.state, ctx.sourceOid, 'deathtouch'),
          lifelink: hasKeyword(ctx.trace.state, ctx.sourceOid, 'lifelink'),
          preventable: true,
        },
      ]);
    },
  },
} satisfies {
  readonly becomeMonarch: EffectExecution<'becomeMonarch'>;
  readonly exileUntilOpponentBecomesMonarch: EffectExecution<'exileUntilOpponentBecomesMonarch'>;
  readonly putCountersAndGrantKeywordTeam: EffectExecution<'putCountersAndGrantKeywordTeam'>;
  readonly optionalPayManaLookTopRevealCardToHandRestBottom: EffectExecution<'optionalPayManaLookTopRevealCardToHandRestBottom'>;
  readonly createFoodOrTreasureToken: EffectExecution<'createFoodOrTreasureToken'>;
  readonly createPredefinedTokenPerOpponent: EffectExecution<'createPredefinedTokenPerOpponent'>;
  readonly monarchConditionalUpkeepToken: EffectExecution<'monarchConditionalUpkeepToken'>;
  readonly monarchConditionalDamage: EffectExecution<'monarchConditionalDamage'>;
};
