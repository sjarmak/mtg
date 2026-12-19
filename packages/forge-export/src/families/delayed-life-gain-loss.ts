import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const delayedLifeGainLossForge = {
  fields: {
    thisTurnOnLifeGainOpponentsLose: {
      '': 'kind',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    thisTurnOnLifeGainOpponentsLose: {
      api: 'DelayedTrigger',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'thisTurnOnLifeGainOpponentsLose has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'thisTurnOnLifeGainOpponentsLose'>,
  },
} as const;
