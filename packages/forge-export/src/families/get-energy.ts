import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const getEnergyForge = {
  fields: {
    getEnergy: {
      '': 'amount kind printedJoinedWithPrevious printedReminder',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    getEnergy: {
      api: 'PutCounter',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, 'getEnergy has no exact Forge mapping yet'),
        ],
      }),
    } satisfies ForgeEffectMapping<'getEnergy'>,
  },
} as const;
