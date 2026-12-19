import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const revealTopCardPutLandOntoBattlefieldOtherwiseHandForge = {
  fields: {
    revealTopCardPutLandOntoBattlefieldOtherwiseHand: {
      '': 'kind',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    revealTopCardPutLandOntoBattlefieldOtherwiseHand: {
      api: 'Reveal',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'revealTopCardPutLandOntoBattlefieldOtherwiseHand has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'revealTopCardPutLandOntoBattlefieldOtherwiseHand'>,
  },
} as const;
