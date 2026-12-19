import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const becomeArtifactCreatureForge = {
  fields: {
    becomeArtifactCreatureUntilEndOfTurn: {
      '': 'allVehiclesYouControl kind printedSourceReference target',
      target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
      'target.filter':
        'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
      'target.restriction': 'counter keyword kind power printedThatHas toughness',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    becomeArtifactCreatureUntilEndOfTurn: {
      api: 'Animate',
      targets: ['targetPermanentYouControl', 'targetPermanent'],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'becomeArtifactCreatureUntilEndOfTurn has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'becomeArtifactCreatureUntilEndOfTurn'>,
  },
} as const;
