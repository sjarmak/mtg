import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const deflectNextDamageForge = {
  fields: {
    preventNextDamageFromChosenSourceToYouAndRetaliate: {
      '': 'kind',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    preventNextDamageFromChosenSourceToYouAndRetaliate: {
      api: 'PreventDamage',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'preventNextDamageFromChosenSourceToYouAndRetaliate has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'preventNextDamageFromChosenSourceToYouAndRetaliate'>,
  },
} as const;
