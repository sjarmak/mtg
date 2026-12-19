import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedFields(rootKeys: string, hasTarget: boolean): ForgeEffectShape {
  return hasTarget
    ? {
        '': rootKeys,
        target: TARGET_FIELDS,
        'target.filter': TARGET_FILTER_FIELDS,
        'target.restriction': TARGET_RESTRICTION_FIELDS,
      }
    : { '': rootKeys };
}

function unmappedEffect<K extends AnyEffectKind>(kind: K): ForgeEffectMapping<K> {
  return {
    api: 'Pump',
    targets: [],
    deckHas: null,
    script: (_effect, ctx) => ({
      ok: false,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  } as ForgeEffectMapping<K>;
}

export const pareto32bTokenActivatedForge = {
  fields: {
    createTokenExtended: unmappedFields(
      'attachToSource attachToTarget count countColor countSubtype delayedDeparture dynamicPt gainHasteUntilEot ifXAtLeast5DestroyOtherCreatures kind optional orToken printedReminder putCounterCount putCounterOnTokens recipient tapped tappedAndAttacking target thenEachOpponentLosesLifePerSubtype thenSourcePlusOneCounter token tokenCondition',
      true,
    ),
    createTokenCopyAction: unmappedFields(
      'alsoArtifact alsoCreature count delayedDeparture drawCardFirst extraKeywords gainHaste kind notLegendary onlyIfXAtLeast5 optionalPayMana overrideColors overridePower overrideSubtypes overrideToughness repeatIfLand source tapped tappedAndAttacking target',
      true,
    ),
    spellCompositeTokenAction: unmappedFields('amount asCopyZombie33 colors kind mode target token', true),
    tokenKeywordAction: unmappedFields(
      'action amassSubtype count gainHaste kind millFirst onlyIfCreatureDiedThisTurn sacrificeAtEndStep tappedAndAttacking target',
      true,
    ),
    activatedCombatEvasion: unmappedFields(
      'chosenBasicLandTypeNextUpkeep keyword kind landType maxPower mode orWalls power sacrificedLandTypes subtype target toughness',
      true,
    ),
    activatedDamageShield: unmappedFields('amount kind mode secondTarget target', true),
    activatedDynamicPumpOrBurn: unmappedFields(
      'altAmount amount attackingOnly color countSource kind mode power requiredNames revealRandomCard subtype target toughness youControlOnly',
      true,
    ),
    activatedPermanentManipulation: unmappedFields(
      'basicLandType chosenCardType chosenColor color counter fromPermanentColors grantedAbilityPreset inAddition keywords kind lifeAmount mode power secondTarget subtype subtypes tappedReturn target toughness untilEndOfTurn',
      true,
    ),
    activatedCardZoneAction: unmappedFields(
      'bonus cardFilter cardName count destination exileOne finalityCounter kind manaColors mode mvEqualsX plusOneCounters returnSelfToHandIfDo sacrificeNextEndStep secondCount secondTarget snowOnly subtype tapped target toBattlefield',
      true,
    ),
    activatedManaExtended: unmappedFields('colors kind maxActivations mode', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    createTokenExtended: unmappedEffect('createTokenExtended'),
    createTokenCopyAction: unmappedEffect('createTokenCopyAction'),
    spellCompositeTokenAction: unmappedEffect('spellCompositeTokenAction'),
    tokenKeywordAction: unmappedEffect('tokenKeywordAction'),
    activatedCombatEvasion: unmappedEffect('activatedCombatEvasion'),
    activatedDamageShield: unmappedEffect('activatedDamageShield'),
    activatedDynamicPumpOrBurn: unmappedEffect('activatedDynamicPumpOrBurn'),
    activatedPermanentManipulation: unmappedEffect('activatedPermanentManipulation'),
    activatedCardZoneAction: unmappedEffect('activatedCardZoneAction'),
    activatedManaExtended: unmappedEffect('activatedManaExtended'),
  },
} as const;
