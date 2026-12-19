import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const returnRandomCreatureTemporaryForge = {
  fields: {
    returnRandomCreatureFromGraveyardExileEot: {
      '': 'grantKeywords kind',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    returnRandomCreatureFromGraveyardExileEot: {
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
            'returnRandomCreatureFromGraveyardExileEot has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'returnRandomCreatureFromGraveyardExileEot'>,
  },
} as const;
