import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const grantCastFromGraveyardThisTurnForge = {
  fields: {
    grantCastFromGraveyardThisTurn: {
      '': 'exileIfWouldGoToGraveyard kind printedChooseLead target',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    grantCastFromGraveyardThisTurn: {
      api: 'Effect',
      targets: ['targetCardInYourGraveyard'],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'grantCastFromGraveyardThisTurn has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'grantCastFromGraveyardThisTurn'>,
  },
} as const;
