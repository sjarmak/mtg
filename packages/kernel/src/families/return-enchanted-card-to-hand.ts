import { moveObject, tryObject } from '../zones';
import type { EffectExecution } from '../effects';

/** CR 603.10a / CR 400.3: returns the dying enchanted card from its owner's graveyard to hand. */
export const returnEnchantedCardToHandExecution = {
  returnEnchantedCardToOwnerHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const target = ctx.enchantedGraveyardCard;
      if (target === undefined) return ctx.trace;
      const object = tryObject(ctx.trace.state, target.oid);
      if (
        object === undefined ||
        object.zone !== 'graveyard' ||
        (object.incarnation ?? 0) !== target.incarnation
      ) {
        return ctx.trace;
      }
      return moveObject(ctx.trace, target.oid, 'hand');
    },
  },
} satisfies { readonly returnEnchantedCardToOwnerHand: EffectExecution<'returnEnchantedCardToOwnerHand'> };
