import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const delayedDeathLifeGainForge = {
  fields: {
    thisTurnOnCreatureDeathGainLife: {
      '': 'amount kind',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    thisTurnOnCreatureDeathGainLife: {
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
            'thisTurnOnCreatureDeathGainLife has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'thisTurnOnCreatureDeathGainLife'>,
  },
} as const;
