import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const destroyCreaturesAndAttachedForge = {
  fields: {
    destroyAllCreaturesAndAttached: {
      '': 'kind',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    destroyAllCreaturesAndAttached: {
      api: 'DestroyAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'destroyAllCreaturesAndAttached has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'destroyAllCreaturesAndAttached'>,
  },
} as const;
