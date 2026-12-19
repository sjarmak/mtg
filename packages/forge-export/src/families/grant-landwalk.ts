import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const grantLandwalkForge = {
  fields: {
    grantLandwalkUntilEndOfTurn: {
      '': 'kind landType power printedReminder target toughness',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    grantLandwalkUntilEndOfTurn: {
      api: 'Pump',
      targets: ['selfPermanent', 'selfCreature', 'noTarget', 'targetCreature', 'targetCreatureYouControl'],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'grantLandwalkUntilEndOfTurn has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'grantLandwalkUntilEndOfTurn'>,
  },
} as const;
