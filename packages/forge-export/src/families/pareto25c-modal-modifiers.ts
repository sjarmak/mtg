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

export const pareto25cModalModifiersForge = {
  fields: {
    ascendSweepPump: unmappedFields('kind power toughness', false),
    ascendEachOpponentSacrifices: unmappedFields('kind', false),
    ascendBounceOrTopOfLibrary: unmappedFields('kind target', true),
    ascendUpkeepDraw: unmappedFields('kind', false),
    ascendPutCountersOnTeam: unmappedFields('baseCount blessingCount kind', false),
    revealTopToHandAndDrainByManaValue: unmappedFields('kind', false),
    addManaLoseLifeUnlessCitysBlessing: unmappedFields('kind lifeLoss produces', false),
    pumpChooseKeywordUntilEndOfTurn: unmappedFields(
      'firstKeyword kind power printedReminder secondKeyword target toughness',
      true,
    ),
    pumpWhileSourceTapped: unmappedFields('kind power target toughness', true),
    pumpNegativeXWithSubtypeBonus: unmappedFields('bonusPower bonusToughness kind subtype target', true),
    pumpNegativeXAndCreateDemonIfThreshold: unmappedFields('kind target threshold', true),
    returnGraveyardCreatureAndShrinkByToughness: unmappedFields('graveyardTarget kind target', true),
    opponentSkipsNextUntapStep: unmappedFields('kind', false),
    creaturesDontUntapNextUntapStep: unmappedFields('kind target', true),
    opponentLosesLifeEqualToLifeLostThisTurn: unmappedFields('kind target', true),
    sacrificeArtifactForCounters: unmappedFields('count kind', false),
    exileReturnIfControlledElseDetective: unmappedFields('kind target', true),
    maxTribalCountLifeEffect: unmappedFields('kind mode', false),
    destroyEnchantmentAndLoseManaValueLife: unmappedFields('kind target', true),
    eachOpponentSacrificesPermanentKind: unmappedFields('kind permanentKind who', false),
    putUpToNCreaturesFromHandOntoBattlefield: unmappedFields('kind maxCount', false),
    combatDamageTriggersInvestigateUntilEot: unmappedFields('kind', false),
    addTwoManaAnyOneColorKeepUntilEot: unmappedFields('kind', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    ascendSweepPump: unmappedEffect('ascendSweepPump'),
    ascendEachOpponentSacrifices: unmappedEffect('ascendEachOpponentSacrifices'),
    ascendBounceOrTopOfLibrary: unmappedEffect('ascendBounceOrTopOfLibrary'),
    ascendUpkeepDraw: unmappedEffect('ascendUpkeepDraw'),
    ascendPutCountersOnTeam: unmappedEffect('ascendPutCountersOnTeam'),
    revealTopToHandAndDrainByManaValue: unmappedEffect('revealTopToHandAndDrainByManaValue'),
    addManaLoseLifeUnlessCitysBlessing: unmappedEffect('addManaLoseLifeUnlessCitysBlessing'),
    pumpChooseKeywordUntilEndOfTurn: unmappedEffect('pumpChooseKeywordUntilEndOfTurn'),
    pumpWhileSourceTapped: unmappedEffect('pumpWhileSourceTapped'),
    pumpNegativeXWithSubtypeBonus: unmappedEffect('pumpNegativeXWithSubtypeBonus'),
    pumpNegativeXAndCreateDemonIfThreshold: unmappedEffect('pumpNegativeXAndCreateDemonIfThreshold'),
    returnGraveyardCreatureAndShrinkByToughness: unmappedEffect(
      'returnGraveyardCreatureAndShrinkByToughness',
    ),
    opponentSkipsNextUntapStep: unmappedEffect('opponentSkipsNextUntapStep'),
    creaturesDontUntapNextUntapStep: unmappedEffect('creaturesDontUntapNextUntapStep'),
    opponentLosesLifeEqualToLifeLostThisTurn: unmappedEffect('opponentLosesLifeEqualToLifeLostThisTurn'),
    sacrificeArtifactForCounters: unmappedEffect('sacrificeArtifactForCounters'),
    exileReturnIfControlledElseDetective: unmappedEffect('exileReturnIfControlledElseDetective'),
    maxTribalCountLifeEffect: unmappedEffect('maxTribalCountLifeEffect'),
    destroyEnchantmentAndLoseManaValueLife: unmappedEffect('destroyEnchantmentAndLoseManaValueLife'),
    eachOpponentSacrificesPermanentKind: unmappedEffect('eachOpponentSacrificesPermanentKind'),
    putUpToNCreaturesFromHandOntoBattlefield: unmappedEffect('putUpToNCreaturesFromHandOntoBattlefield'),
    combatDamageTriggersInvestigateUntilEot: unmappedEffect('combatDamageTriggersInvestigateUntilEot'),
    addTwoManaAnyOneColorKeepUntilEot: unmappedEffect('addTwoManaAnyOneColorKeepUntilEot'),
  },
} as const;
