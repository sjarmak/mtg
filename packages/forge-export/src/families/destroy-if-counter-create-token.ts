import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS =
  'anyNumber count countChosenX countDevotion distinct excludeSource filter kind minimum printedDevotionReminder restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes faceDown keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf plusOneCounter subtypes supertypes tapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

export const destroyIfCounterCreateTokenForge = {
  fields: {
    destroyTargetIfCounterCreateToken: {
      '': 'counter kind target token',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
      'target.restriction': TARGET_RESTRICTION_FIELDS,
      token: 'colors keywords name power subtypes toughness',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    destroyTargetIfCounterCreateToken: {
      api: 'Destroy',
      targets: ['targetCreature'],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'destroyTargetIfCounterCreateToken has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'destroyTargetIfCounterCreateToken'>,
  },
} as const;
