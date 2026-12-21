import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = {
  target:
    'anyNumber count countChosenX countDevotion distinct excludeSource filter kind minimum printedDevotionReminder restriction',
  'target.filter':
    'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf powerAtMostChosenX subtypes supertypes wasDealtDamageThisTurn',
  'target.restriction': 'counter keyword kind power printedThatHas toughness',
} as const;

export const revealUntilLandsAndMillForge = {
  fields: {
    revealUntilLandsAndMill: {
      '': 'eachOpponent kind landCount target xCantBeZero',
      ...TARGET_FIELDS,
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    revealUntilLandsAndMill: {
      api: 'DigUntil',
      targets: ['targetPlayer', 'noTarget'],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'revealUntilLandsAndMill has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'revealUntilLandsAndMill'>,
  },
} as const;
