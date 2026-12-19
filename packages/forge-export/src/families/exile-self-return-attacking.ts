import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const exileSelfReturnAttackingForge = {
  fields: {
    exileSelfReturnAttackingNextTurn: {
      '': 'kind',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    exileSelfReturnAttackingNextTurn: {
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
            'exileSelfReturnAttackingNextTurn has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'exileSelfReturnAttackingNextTurn'>,
  },
} as const;
