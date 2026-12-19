import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const becomeChosenBasicLandTypeForge = {
  fields: {
    becomeChosenBasicLandTypeUntilEndOfTurn: {
      '': 'kind target',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    becomeChosenBasicLandTypeUntilEndOfTurn: {
      api: 'Animate',
      targets: ['targetPermanent'],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'becomeChosenBasicLandTypeUntilEndOfTurn has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'becomeChosenBasicLandTypeUntilEndOfTurn'>,
  },
} as const;
