import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const revealTopPutCreaturesForge = {
  fields: {
    revealTopPutCreaturesOntoBattlefieldRestGraveyard: {
      '': 'count insteadIf kind maxCreatures',
      insteadIf: 'abilityWord condition maxCreatures',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    revealTopPutCreaturesOntoBattlefieldRestGraveyard: {
      api: 'Dig',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'revealTopPutCreaturesOntoBattlefieldRestGraveyard has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'revealTopPutCreaturesOntoBattlefieldRestGraveyard'>,
  },
} as const;
