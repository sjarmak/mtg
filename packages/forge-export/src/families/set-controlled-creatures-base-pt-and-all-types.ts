import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const setControlledCreaturesBasePtAndAllTypesForge = {
  fields: {
    setControlledCreaturesBasePtAndAllTypesUntilEndOfTurn: {
      '': 'kind power toughness',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    setControlledCreaturesBasePtAndAllTypesUntilEndOfTurn: {
      api: 'AnimateAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'setControlledCreaturesBasePtAndAllTypesUntilEndOfTurn has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'setControlledCreaturesBasePtAndAllTypesUntilEndOfTurn'>,
  },
} as const;
