import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS =
  'anyNumber count countChosenX countDevotion distinct excludeSource filter kind minimum printedDevotionReminder restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes faceDown keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf plusOneCounter subtypes supertypes tapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

export const shuffleTargetGraveyardForge = {
  fields: {
    shuffleTargetGraveyardIntoLibrary: {
      '': 'kind target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
      'target.restriction': TARGET_RESTRICTION_FIELDS,
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    shuffleTargetGraveyardIntoLibrary: {
      api: 'ChangeZoneAll',
      targets: ['targetPlayer'],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'shuffleTargetGraveyardIntoLibrary has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'shuffleTargetGraveyardIntoLibrary'>,
  },
} as const;
