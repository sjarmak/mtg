import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const removeCountersForge = {
  fields: {
    removeCounters: {
      '': 'anyCounter count counter kind printedPronoun target',
      target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
      'target.filter':
        'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
      'target.restriction': 'counter keyword kind power printedThatHas toughness',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    removeCounters: {
      api: 'RemoveCounter',
      targets: ['selfCreature', 'targetCreatureYouControl', 'targetCreature', 'targetPermanent'],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'removeCounters has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'removeCounters'>,
  },
} as const;
