import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const returnEnchantedCardToHandForge = {
  fields: {
    returnEnchantedCardToOwnerHand: {
      '': 'kind',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    returnEnchantedCardToOwnerHand: {
      api: 'ChangeZone',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'returnEnchantedCardToOwnerHand has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'returnEnchantedCardToOwnerHand'>,
  },
} as const;
