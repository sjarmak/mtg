import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const putLinkedExileCreatureForge = {
  fields: {
    putLinkedExileCreature: {
      '': 'addSubtype kind manaValue',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    putLinkedExileCreature: {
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
            'putLinkedExileCreature has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'putLinkedExileCreature'>,
  },
} as const;
