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

export const pareto27bTriggersSplitForge = {
  fields: {
    manifestDread: unmappedFields('kind plusOneCounters trampleCounter', false),
    dealDamageGainExcessLife: unmappedFields('amount kind target', true),
    exileTopPlayUntilEndOfNextTurn: unmappedFields('count kind', false),
    tapAndPutStunCounters: unmappedFields('count kind printedReminder target', true),
    createSpiritTokenPerUnlockedDoor: unmappedFields('kind', false),
    millAndReturnCards: unmappedFields('filter fromMilledOnly kind maxReturn millCount toZone', false),
    surveilAndWinIfUnlockedDoors: unmappedFields('kind surveilCount threshold', false),
    connive: unmappedFields('count kind printedReminder', false),
    goadOpponentsCreaturesUntilNextTurn: unmappedFields('kind', false),
    detainOpponentNonlandsMaxMv: unmappedFields('kind maxManaValue printedReminder', false),
    destroyUpToNAndCreateControllerTokens: unmappedFields(
      'kind maxTargets target tokenColor tokenPower tokenSubtype tokenToughness',
      true,
    ),
    exchangeControlByMaxPower: unmappedFields('kind target', true),
    sacrificeSelfAndEffectTriggeringCreature: unmappedFields('damage kind mode sourceNoun', false),
    mayCostThenEffect: unmappedFields('cost kind outcome reflexiveWord target', true),
    attachSelfOrEquipmentToCreature: unmappedFields('kind mode target', true),
    castInstantOrSorceryFromGraveyardFreeExile: unmappedFields('graveyardScope kind maxManaValue', false),
    sacrificeSelfUnlessEscaped: unmappedFields('kind', false),
    suspectAndGoadTargetCreature: unmappedFields('goadWhileSourceOnBattlefield kind target', true),
    removeAllChargeCountersAddAnyColorMana: unmappedFields('kind', false),
    shareControlledKeywordsUntilEot: unmappedFields('keywords kind recipient', false),
    triggeringPlayerStepAction: unmappedFields(
      'amount color fallback kind mode orDiscard permanentFilter secondaryAmount sourceNoun',
      false,
    ),
    stepBoardAction: unmappedFields('amount kind mode target', true),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    manifestDread: unmappedEffect('manifestDread'),
    dealDamageGainExcessLife: unmappedEffect('dealDamageGainExcessLife'),
    exileTopPlayUntilEndOfNextTurn: unmappedEffect('exileTopPlayUntilEndOfNextTurn'),
    tapAndPutStunCounters: unmappedEffect('tapAndPutStunCounters'),
    createSpiritTokenPerUnlockedDoor: unmappedEffect('createSpiritTokenPerUnlockedDoor'),
    millAndReturnCards: unmappedEffect('millAndReturnCards'),
    surveilAndWinIfUnlockedDoors: unmappedEffect('surveilAndWinIfUnlockedDoors'),
    connive: unmappedEffect('connive'),
    goadOpponentsCreaturesUntilNextTurn: unmappedEffect('goadOpponentsCreaturesUntilNextTurn'),
    detainOpponentNonlandsMaxMv: unmappedEffect('detainOpponentNonlandsMaxMv'),
    destroyUpToNAndCreateControllerTokens: unmappedEffect('destroyUpToNAndCreateControllerTokens'),
    exchangeControlByMaxPower: unmappedEffect('exchangeControlByMaxPower'),
    sacrificeSelfAndEffectTriggeringCreature: unmappedEffect('sacrificeSelfAndEffectTriggeringCreature'),
    mayCostThenEffect: unmappedEffect('mayCostThenEffect'),
    attachSelfOrEquipmentToCreature: unmappedEffect('attachSelfOrEquipmentToCreature'),
    castInstantOrSorceryFromGraveyardFreeExile: unmappedEffect('castInstantOrSorceryFromGraveyardFreeExile'),
    sacrificeSelfUnlessEscaped: unmappedEffect('sacrificeSelfUnlessEscaped'),
    suspectAndGoadTargetCreature: unmappedEffect('suspectAndGoadTargetCreature'),
    removeAllChargeCountersAddAnyColorMana: unmappedEffect('removeAllChargeCountersAddAnyColorMana'),
    shareControlledKeywordsUntilEot: unmappedEffect('shareControlledKeywordsUntilEot'),
    triggeringPlayerStepAction: unmappedEffect('triggeringPlayerStepAction'),
    stepBoardAction: unmappedEffect('stepBoardAction'),
  },
} as const;
