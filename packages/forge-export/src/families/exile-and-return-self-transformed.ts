import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const exileAndReturnSelfTransformedForge = {
  fields: {
    exileAndReturnSelfTransformed: {
      '': 'ifYouDoCreateToken kind onlyIf printedPronoun printedSourceReference underYourControl',
      ifYouDoCreateToken: 'colors keywords name power subtypes toughness',
      onlyIf: 'condition',
      'onlyIf.condition': 'kind count comparison threshold',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    exileAndReturnSelfTransformed: {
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
            'exileAndReturnSelfTransformed has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'exileAndReturnSelfTransformed'>,
  },
} as const;
