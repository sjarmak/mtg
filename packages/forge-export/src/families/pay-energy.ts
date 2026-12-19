import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const payEnergyForge = {
  fields: {
    payEnergy: {
      '': 'cost fallbackEnergy grantEnergyFirst kind mode onPay powerPerEnergy printedReminder printedSourceReference target toughnessPerEnergy',
      onPay: 'count counter draw keyword kind life power printedPronoun token toughness',
      'onPay.token': 'artifact colors keywords name power subtypes toughness',
      target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
      'target.filter':
        'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
      'target.restriction': 'counter keyword kind power printedThatHas toughness',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    payEnergy: {
      api: 'Pump',
      targets: ['targetCreature', 'targetPermanent', 'targetCreatureDefendingPlayerControls'],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, 'payEnergy has no exact Forge mapping yet'),
        ],
      }),
    } satisfies ForgeEffectMapping<'payEnergy'>,
  },
} as const;
