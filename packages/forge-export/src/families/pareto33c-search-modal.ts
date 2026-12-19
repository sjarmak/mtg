import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes historic keywordAbilities keywords levelUp manaValue manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored nontoken orSelf subtypes supertypes tapped untapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const TOKEN_FIELDS = 'artifact colors keywords name power subtypes toughness';

function unmappedFields(rootKeys: string, withTarget = false, withToken = false): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(withTarget
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...(withToken ? { token: TOKEN_FIELDS } : {}),
  };
}

function unmappedEffect<K extends AnyEffectKind>(kind: K): ForgeEffectMapping<K> {
  return {
    api: 'Effect',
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

export const pareto33cSearchModalForge = {
  fields: {
    searchLibrarySameManaValueAsSource: unmappedFields('kind'),
    discardToSearchSameManaValue: unmappedFields('kind'),
    searchLibraryAndGiveControlToOpponent: unmappedFields('kind'),
    searchLibrarySameNameFromHandOrHellbent: unmappedFields('kind'),
    eachOpponentLosesLifePerCreatureTheyControl: unmappedFields('kind'),
    returnAllOtherNonlandPermanentsToHands: unmappedFields('kind'),
    counterSpellToLibraryTop: unmappedFields('kind'),
    targetPlayerDiscardsHandDrawsSame: unmappedFields('kind target', true),
    targetOpponentSacrificesAttackingCreature: unmappedFields('kind target', true),
    ownerPutsTargetOnTopOrBottomOfLibrary: unmappedFields('kind target', true),
    tapPermanentLockActivatedAbilitiesThisTurn: unmappedFields('kind target', true),
    sacrificeLandThenSearchBasicLands: unmappedFields('count enhancedCondition enhancedCount kind tapped'),
    thresholdSearchBasicLands: unmappedFields('baseCount kind tapped thresholdCount'),
    eachPlayerMaySearchBasicLands: unmappedFields('count kind tapped upTo'),
    replaceNonbasicsWithBasicLands: unmappedFields('kind mode tapped'),
    temptingOfferSearchOrReanimate: unmappedFields('kind mode'),
    searchLibraryAndCastFree: unmappedFields('filter kind maxManaValue unattachSource'),
    searchLibraryExileAndPlayUntilEot: unmappedFields(
      'anyNumber filter kind libraryScope withoutPayingManaCost',
    ),
    searchLibrarySubtypeOrNamedToBattlefield: unmappedFields('cardName kind subtype'),
    exileFromGraveyardAdvanced: unmappedFields(
      'count drainIfCreature filter kind lifePerCard manaColors mode sourceName target',
      true,
    ),
    returnGraveyardCreaturesBatch: unmappedFields('kind mode'),
    reanimateWithRiders: unmappedFields(
      'cardFilter counterIfColorSpent delayedLeave distinctManaValueUpToX extraColor extraSubtype graveyardScope haste kind lifelinkCounter loseLifeEqualToMv printedClause shuffleSelfIntoLibrary tappedAndAttacking target topOfGraveyard xTargets',
      true,
    ),
    returnGraveyardCardWithPayoff: unmappedFields(
      'destination kind millCount mode nonlandOnly sourceName target',
      true,
    ),
    shuffleGraveyardCardsIntoLibrary: unmappedFields('count exileSelf kind mode target untapLands', true),
    castTargetSpellFromGraveyardFree: unmappedFields(
      'exileIfWouldGoToGraveyard exileSelf graveyardScope kind target',
      true,
    ),
    discardAndDrawCreateTokensPerNonland: unmappedFields('discardCount drawCount kind token', false, true),
    exileTopChooseOnePlayThisTurn: unmappedFields('count kind'),
    thresholdAddMana: unmappedFields('baseMana kind thresholdMana'),
    destroyAllBySubtype: unmappedFields('cantRegenerate kind negated subtype'),
    targetOpponentExilesFromHand: unmappedFields('count kind target', true),
    dealDamageEachCreatureAndPlaneswalker: unmappedFields('amount kind sourceName'),
    dealDamageEqualToControlledCreatures: unmappedFields('kind sourceName target', true),
    bounceTargetAndControllerLosesLife: unmappedFields('kind lifeLoss target', true),
  },
  effects: {
    searchLibrarySameManaValueAsSource: unmappedEffect('searchLibrarySameManaValueAsSource'),
    discardToSearchSameManaValue: unmappedEffect('discardToSearchSameManaValue'),
    searchLibraryAndGiveControlToOpponent: unmappedEffect('searchLibraryAndGiveControlToOpponent'),
    searchLibrarySameNameFromHandOrHellbent: unmappedEffect('searchLibrarySameNameFromHandOrHellbent'),
    eachOpponentLosesLifePerCreatureTheyControl: unmappedEffect(
      'eachOpponentLosesLifePerCreatureTheyControl',
    ),
    returnAllOtherNonlandPermanentsToHands: unmappedEffect('returnAllOtherNonlandPermanentsToHands'),
    counterSpellToLibraryTop: unmappedEffect('counterSpellToLibraryTop'),
    targetPlayerDiscardsHandDrawsSame: unmappedEffect('targetPlayerDiscardsHandDrawsSame'),
    targetOpponentSacrificesAttackingCreature: unmappedEffect('targetOpponentSacrificesAttackingCreature'),
    ownerPutsTargetOnTopOrBottomOfLibrary: unmappedEffect('ownerPutsTargetOnTopOrBottomOfLibrary'),
    tapPermanentLockActivatedAbilitiesThisTurn: unmappedEffect('tapPermanentLockActivatedAbilitiesThisTurn'),
    sacrificeLandThenSearchBasicLands: unmappedEffect('sacrificeLandThenSearchBasicLands'),
    thresholdSearchBasicLands: unmappedEffect('thresholdSearchBasicLands'),
    eachPlayerMaySearchBasicLands: unmappedEffect('eachPlayerMaySearchBasicLands'),
    replaceNonbasicsWithBasicLands: unmappedEffect('replaceNonbasicsWithBasicLands'),
    temptingOfferSearchOrReanimate: unmappedEffect('temptingOfferSearchOrReanimate'),
    searchLibraryAndCastFree: unmappedEffect('searchLibraryAndCastFree'),
    searchLibraryExileAndPlayUntilEot: unmappedEffect('searchLibraryExileAndPlayUntilEot'),
    searchLibrarySubtypeOrNamedToBattlefield: unmappedEffect('searchLibrarySubtypeOrNamedToBattlefield'),
    exileFromGraveyardAdvanced: unmappedEffect('exileFromGraveyardAdvanced'),
    returnGraveyardCreaturesBatch: unmappedEffect('returnGraveyardCreaturesBatch'),
    reanimateWithRiders: unmappedEffect('reanimateWithRiders'),
    returnGraveyardCardWithPayoff: unmappedEffect('returnGraveyardCardWithPayoff'),
    shuffleGraveyardCardsIntoLibrary: unmappedEffect('shuffleGraveyardCardsIntoLibrary'),
    castTargetSpellFromGraveyardFree: unmappedEffect('castTargetSpellFromGraveyardFree'),
    discardAndDrawCreateTokensPerNonland: unmappedEffect('discardAndDrawCreateTokensPerNonland'),
    exileTopChooseOnePlayThisTurn: unmappedEffect('exileTopChooseOnePlayThisTurn'),
    thresholdAddMana: unmappedEffect('thresholdAddMana'),
    destroyAllBySubtype: unmappedEffect('destroyAllBySubtype'),
    targetOpponentExilesFromHand: unmappedEffect('targetOpponentExilesFromHand'),
    dealDamageEachCreatureAndPlaneswalker: unmappedEffect('dealDamageEachCreatureAndPlaneswalker'),
    dealDamageEqualToControlledCreatures: unmappedEffect('dealDamageEqualToControlledCreatures'),
    bounceTargetAndControllerLosesLife: unmappedEffect('bounceTargetAndControllerLosesLife'),
  },
};
