import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_SHAPE =
  'kind restriction filter excludeSource distinct count minimum anyNumber countDevotion printedDevotionReminder';

export const tokenCopyForge = {
  fields: {
    createTokenCopy: {
      '': 'addSubtypes colors count delayedDeparture fromPaidExile grantHaste hasteUntilEndOfTurn kind notLegendary power removeManaCost source target toughness',
      target: TARGET_SHAPE,
    },
    becomeCopyOfTargetUntilEndOfTurn: {
      '': 'kind target',
      target: TARGET_SHAPE,
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    createTokenCopy: {
      api: 'CopyPermanent',
      targets: [
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetPermanentYouControl',
        'targetCardInAGraveyard',
        'targetCardInYourGraveyard',
      ],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'createTokenCopy has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'createTokenCopy'>,
    becomeCopyOfTargetUntilEndOfTurn: {
      api: 'CopyPermanent',
      targets: ['targetCreature', 'targetPermanent'],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'becomeCopyOfTargetUntilEndOfTurn has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'becomeCopyOfTargetUntilEndOfTurn'>,
  },
} as const;
