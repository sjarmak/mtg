import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const putCreatureFromHandForge = {
  fields: {
    putCreatureFromHand: {
      '': 'grantHaste grantHasteUntilEndOfTurn kind optional printedSacrificeThatCreature sacrificeAtNextEndStep subtype',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    putCreatureFromHand: {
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
            'putCreatureFromHand has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'putCreatureFromHand'>,
  },
} as const;
