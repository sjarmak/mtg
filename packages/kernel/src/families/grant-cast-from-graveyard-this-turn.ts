import type { EffectExecution } from '../effects';
import { withState } from '../trace';
import { tryObject, updateObject } from '../zones';

/**
 * CR 601.3 / CR 614.1a: grants permission to cast the targeted card from your
 * graveyard this turn, optionally exiling it if that spell would be put into
 * your graveyard.
 */
export const grantCastFromGraveyardThisTurnExecution = {
  grantCastFromGraveyardThisTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const oid = ctx.target.oid;
      const state = ctx.trace.state;
      const object = tryObject(state, oid);
      if (object?.zone !== 'graveyard' || object.owner !== ctx.controller) {
        return ctx.trace;
      }
      const card = object.card;
      if (card.kind !== 'instant' && card.kind !== 'sorcery') {
        return ctx.trace;
      }
      const turn = state.turn.number;
      return withState(
        ctx.trace,
        updateObject(state, oid, (existing) => ({
          ...existing,
          flashbackGrant: {
            turn,
            cost: card.manaCost,
            ...(effect.exileIfWouldGoToGraveyard === true ? { exileOnlyFromGraveyard: true as const } : {}),
          },
        })),
      );
    },
  },
} satisfies {
  readonly grantCastFromGraveyardThisTurn: EffectExecution<'grantCastFromGraveyardThisTurn'>;
};
