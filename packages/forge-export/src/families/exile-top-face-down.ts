import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const exileTopFaceDownForge = {
  fields: {
    exileTopCardFaceDownLinked: {
      '': 'kind printedReminder',
    },
    returnLinkedExileToOwnersHands: {
      '': 'kind printedSourceReference',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    exileTopCardFaceDownLinked: {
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
            'exileTopCardFaceDownLinked has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'exileTopCardFaceDownLinked'>,
    returnLinkedExileToOwnersHands: {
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
            'returnLinkedExileToOwnersHands has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'returnLinkedExileToOwnersHands'>,
  },
} as const;
