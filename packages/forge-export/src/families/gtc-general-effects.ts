import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = {
  target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  'target.filter':
    'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
  'target.restriction': 'counter keyword kind power printedThatHas toughness',
} as const;

function unmapped<K extends string>(
  api: ForgeEffectMapping<never>['api'],
  targets: readonly string[],
  kind: K,
) {
  return {
    api,
    targets,
    deckHas: null,
    script: (_effect: unknown, ctx: { readonly cardId: string; readonly path: string }) => ({
      ok: false as const,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  };
}

export const gtcGeneralEffectsForge = {
  fields: {
    setTeamBasePtUntilEndOfTurn: { '': 'kind power toughness' },
    returnCreaturesWithManaValue: { '': 'kind manaValue' },
    createDynamicPtToken: { '': 'colors kind ptSource subtype' },
    turnLifeAndPreventionLock: { '': 'kind' },
    preventCombatDamageByCreaturesWithoutCounter: { '': 'counter kind' },
    returnPermanentAndOwnerDiscards: { '': 'kind target', ...TARGET_FIELDS },
    gainLifeEqualToTargetPowerPlusToughness: { '': 'kind target', ...TARGET_FIELDS },
    sacrificeMultipleTypesAndDamage: { '': 'cardTypes damage kind target', ...TARGET_FIELDS },
    millAndDrawPerMatching: { '': 'kind matchCardType millCount target', ...TARGET_FIELDS },
    forceBlockUntapOthersCantBlock: { '': 'kind target', ...TARGET_FIELDS },
    gainControlOfAllPermanentsYouOwn: { '': 'kind' },
    exileSelfReturnAtNextUpkeepWithHaste: { '': 'kind printedNameBeforeComma' },
    shuffleSelfAndTargetGraveyardCards: { '': 'kind upTo' },
    pumpSelfPerBlockedCreature: { '': 'kind powerPer toughnessPer' },
    creaturesYouControlEnterWithAdditionalCounterThisTurn: { '': 'count counter kind' },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    setTeamBasePtUntilEndOfTurn: unmapped(
      'AnimateAll',
      [],
      'setTeamBasePtUntilEndOfTurn',
    ) as ForgeEffectMapping<'setTeamBasePtUntilEndOfTurn'>,
    returnCreaturesWithManaValue: unmapped(
      'ChangeZoneAll',
      [],
      'returnCreaturesWithManaValue',
    ) as ForgeEffectMapping<'returnCreaturesWithManaValue'>,
    createDynamicPtToken: unmapped(
      'Token',
      [],
      'createDynamicPtToken',
    ) as ForgeEffectMapping<'createDynamicPtToken'>,
    turnLifeAndPreventionLock: unmapped(
      'Effect',
      [],
      'turnLifeAndPreventionLock',
    ) as ForgeEffectMapping<'turnLifeAndPreventionLock'>,
    preventCombatDamageByCreaturesWithoutCounter: unmapped(
      'Fog',
      [],
      'preventCombatDamageByCreaturesWithoutCounter',
    ) as ForgeEffectMapping<'preventCombatDamageByCreaturesWithoutCounter'>,
    returnPermanentAndOwnerDiscards: unmapped(
      'ChangeZone',
      ['targetPermanent'],
      'returnPermanentAndOwnerDiscards',
    ) as ForgeEffectMapping<'returnPermanentAndOwnerDiscards'>,
    gainLifeEqualToTargetPowerPlusToughness: unmapped(
      'GainLife',
      ['targetCreatureYouControl'],
      'gainLifeEqualToTargetPowerPlusToughness',
    ) as ForgeEffectMapping<'gainLifeEqualToTargetPowerPlusToughness'>,
    sacrificeMultipleTypesAndDamage: unmapped(
      'Sacrifice',
      ['targetPlayer'],
      'sacrificeMultipleTypesAndDamage',
    ) as ForgeEffectMapping<'sacrificeMultipleTypesAndDamage'>,
    millAndDrawPerMatching: unmapped(
      'Mill',
      ['targetPlayer'],
      'millAndDrawPerMatching',
    ) as ForgeEffectMapping<'millAndDrawPerMatching'>,
    forceBlockUntapOthersCantBlock: unmapped(
      'MustBlock',
      ['targetCreatureOpponentControls'],
      'forceBlockUntapOthersCantBlock',
    ) as ForgeEffectMapping<'forceBlockUntapOthersCantBlock'>,
    gainControlOfAllPermanentsYouOwn: unmapped(
      'GainControl',
      [],
      'gainControlOfAllPermanentsYouOwn',
    ) as ForgeEffectMapping<'gainControlOfAllPermanentsYouOwn'>,
    exileSelfReturnAtNextUpkeepWithHaste: unmapped(
      'ChangeZone',
      [],
      'exileSelfReturnAtNextUpkeepWithHaste',
    ) as ForgeEffectMapping<'exileSelfReturnAtNextUpkeepWithHaste'>,
    shuffleSelfAndTargetGraveyardCards: unmapped(
      'ChangeZone',
      [],
      'shuffleSelfAndTargetGraveyardCards',
    ) as ForgeEffectMapping<'shuffleSelfAndTargetGraveyardCards'>,
    pumpSelfPerBlockedCreature: unmapped(
      'Pump',
      [],
      'pumpSelfPerBlockedCreature',
    ) as ForgeEffectMapping<'pumpSelfPerBlockedCreature'>,
    creaturesYouControlEnterWithAdditionalCounterThisTurn: unmapped(
      'Effect',
      [],
      'creaturesYouControlEnterWithAdditionalCounterThisTurn',
    ) as ForgeEffectMapping<'creaturesYouControlEnterWithAdditionalCounterThisTurn'>,
  },
} as const;
