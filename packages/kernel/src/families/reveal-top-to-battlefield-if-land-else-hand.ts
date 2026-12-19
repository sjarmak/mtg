import type { EffectExecution } from '../effects';
import { selectPrintedByCardFilter } from '../zone-filter';
import { moveObject, revealTopCards } from '../zones';

/**
 * Reveal the top card of the controller's library. If it is a land card, put
 * it onto the battlefield; otherwise, put it into the controller's hand.
 */
export const revealTopCardPutLandOntoBattlefieldOtherwiseHandExecution = {
  revealTopCardPutLandOntoBattlefieldOtherwiseHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library[0];
      if (top === undefined) return ctx.trace;
      const shown = revealTopCards(ctx.trace, ctx.controller, 1);
      const isLand = selectPrintedByCardFilter(shown.state, [top], { cardTypes: ['land'] }).length === 1;
      return moveObject(shown, top, isLand ? 'battlefield' : 'hand');
    },
  },
} satisfies {
  readonly revealTopCardPutLandOntoBattlefieldOtherwiseHand: EffectExecution<'revealTopCardPutLandOntoBattlefieldOtherwiseHand'>;
};
