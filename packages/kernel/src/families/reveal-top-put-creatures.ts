import type { EffectExecution } from '../effects';
import { conditionHolds } from '../characteristics';
import { derivedCharacteristics } from '../layers';
import { emit } from '../trace';
import { getObject, moveObject } from '../zones';
import { cardManaValue, printedCardTypes } from '@mtg/dsl';

export const revealTopPutCreaturesExecution = {
  revealTopPutCreaturesOntoBattlefieldRestGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const library = ctx.trace.state.players[ctx.controller].library;
      const top = library.slice(0, effect.count);
      if (top.length === 0) return ctx.trace;
      let current = emit(ctx.trace, {
        type: 'libraryCardsRevealed',
        player: ctx.controller,
        oids: [...top],
      });
      const holds =
        effect.insteadIf !== undefined &&
        conditionHolds(
          {
            state: current.state,
            battlefield: current.state.battlefield,
            map: derivedCharacteristics(current.state),
          },
          effect.insteadIf.condition,
          ctx.sourceOid,
          ctx.controller,
        );
      const limit =
        holds && effect.insteadIf !== undefined ? effect.insteadIf.maxCreatures : effect.maxCreatures;
      const creatures = top
        .filter((oid) => printedCardTypes(getObject(current.state, oid).card).includes('creature'))
        .sort(
          (a, b) =>
            cardManaValue(getObject(current.state, b).card) - cardManaValue(getObject(current.state, a).card),
        );
      const chosen = new Set(creatures.slice(0, limit));
      for (const oid of top) {
        if (chosen.has(oid)) {
          current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
        } else {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      return current;
    },
  },
} satisfies {
  readonly revealTopPutCreaturesOntoBattlefieldRestGraveyard: EffectExecution<'revealTopPutCreaturesOntoBattlefieldRestGraveyard'>;
};
