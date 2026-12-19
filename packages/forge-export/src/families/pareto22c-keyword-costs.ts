import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const pareto22cKeywordCostsForge = {
  fields: {
    unearthSelf: {
      '': 'kind',
    },
    encoreSelf: {
      '': 'kind',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    unearthSelf: {
      api: 'Effect',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'unearthSelf has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'unearthSelf'>,
    encoreSelf: {
      api: 'Effect',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'encoreSelf has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'encoreSelf'>,
  },
} as const;
