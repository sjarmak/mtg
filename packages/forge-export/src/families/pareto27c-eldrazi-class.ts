import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes historic keywordAbilities keywords levelUp manaValue manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored nontoken orSelf subtypes supertypes tapped untapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const CARD_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors excludeCardTypes excludeColors excludeSubtypes excludeSupertypes hasKeyword manaValue maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored subtypes supertypes';

function unmappedFields(
  rootKeys: string,
  options: { readonly target?: boolean; readonly filter?: boolean; readonly altFilter?: boolean } = {},
): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(options.target
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...(options.filter ? { filter: CARD_FILTER_FIELDS } : {}),
    ...(options.altFilter ? { altFilter: CARD_FILTER_FIELDS } : {}),
  };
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

export const pareto27cEldraziClassForge = {
  fields: {
    advanceClassLevel: unmappedFields('kind toLevel'),
    drawToHandSize: unmappedFields('kind targetSize'),
    exilePermanentsBelowRevealedManaValue: unmappedFields('cardTypes kind'),
    gainControlUntapSetBasePtAndKeywords: unmappedFields(
      'annihilator basePower baseToughness keywords kind target',
      { target: true },
    ),
    revealTopPutPermanentIfMaxMvElseHand: unmappedFields('kind maxManaValue'),
    revealTopCopyCreaturesIfCreature: unmappedFields('kind'),
    switchPtAnyNumberOfTargetsUntilEot: unmappedFields('kind target', { target: true }),
    selectiveObliteration: unmappedFields('kind'),
    eldraziExileAndGainLtbDraw: unmappedFields('cardName kind maxManaValue target', { target: true }),
    eldraziGrantProtectionFromEachColor: unmappedFields('kind scope scopeFilter target', { target: true }),
    eldraziLinebreakerCombatPump: unmappedFields('kind subtype target', { target: true }),
    eldraziConfluenceModes: unmappedFields('kind'),
    animateTargetLandWithLandCountPt: unmappedFields('kind target', { target: true }),
    putCountersAndAnimateArtifact: unmappedFields('counters kind subtype target', { target: true }),
    eachOpponentDiscardsTwoUnlessNonland: unmappedFields('kind'),
    drawPerLowHandOpponent: unmappedFields('kind maxHandSize'),
    reanimateAndGainToughnessLife: unmappedFields('kind target', { target: true }),
    attackingCreaturePumpPerOtherAttackerAndDoubleStrike: unmappedFields('kind target', { target: true }),
    revealTopUntilCardTypeToHand: unmappedFields('cardType kind'),
    sacrificeOthersReanimateWithFinality: unmappedFields('count kind'),
    revealTopLandCreateTokenThenDraw: unmappedFields(
      'kind tokenColor tokenPower tokenSubtype tokenToughness',
    ),
    millAndExileGraveyardRandomPlayable: unmappedFields('kind'),
    exileTopImpulsePlayThisTurn: unmappedFields('count kind pumpPowerByMv'),
    classSorcererSpellDamage: unmappedFields('kind'),
    backgroundAttackHighestLifeEffect: unmappedFields('kind mode target', { target: true }),
    backgroundHauntedOneBoost: unmappedFields('kind'),
    goadTargetCreature: unmappedFields('kind target', { target: true }),
    doomsdaySearch: unmappedFields('count kind'),
    searchLibraryAttachAura: unmappedFields('kind'),
    searchLibraryGraveyardAndCopy: unmappedFields('cardName kind subtype'),
    searchLibraryExileFaceDownCastOrHand: unmappedFields('kind maxFreeManaValue requireBargain'),
    searchLibraryOpponentSplit: unmappedFields(
      'chosenTo constraint count exileSelf filter kind maxManaValueFromChosenX opponentChooseCount printedClause restTo target zones',
      { target: true, filter: true },
    ),
    searchLibraryBySacrificedManaValue: unmappedFields(
      'exileSelf filter kind mvBonus mvMode printedClause shareCreatureType withPlusOneCounter',
      { filter: true },
    ),
    searchLibraryConditional: unmappedFields(
      'altCount altFilter count filter kind mode printedClause target',
      { target: true, filter: true, altFilter: true },
    ),
  },
  effects: {
    advanceClassLevel: unmappedEffect('advanceClassLevel'),
    drawToHandSize: unmappedEffect('drawToHandSize'),
    exilePermanentsBelowRevealedManaValue: unmappedEffect('exilePermanentsBelowRevealedManaValue'),
    gainControlUntapSetBasePtAndKeywords: unmappedEffect('gainControlUntapSetBasePtAndKeywords'),
    revealTopPutPermanentIfMaxMvElseHand: unmappedEffect('revealTopPutPermanentIfMaxMvElseHand'),
    revealTopCopyCreaturesIfCreature: unmappedEffect('revealTopCopyCreaturesIfCreature'),
    switchPtAnyNumberOfTargetsUntilEot: unmappedEffect('switchPtAnyNumberOfTargetsUntilEot'),
    selectiveObliteration: unmappedEffect('selectiveObliteration'),
    eldraziExileAndGainLtbDraw: unmappedEffect('eldraziExileAndGainLtbDraw'),
    eldraziGrantProtectionFromEachColor: unmappedEffect('eldraziGrantProtectionFromEachColor'),
    eldraziLinebreakerCombatPump: unmappedEffect('eldraziLinebreakerCombatPump'),
    eldraziConfluenceModes: unmappedEffect('eldraziConfluenceModes'),
    animateTargetLandWithLandCountPt: unmappedEffect('animateTargetLandWithLandCountPt'),
    putCountersAndAnimateArtifact: unmappedEffect('putCountersAndAnimateArtifact'),
    eachOpponentDiscardsTwoUnlessNonland: unmappedEffect('eachOpponentDiscardsTwoUnlessNonland'),
    drawPerLowHandOpponent: unmappedEffect('drawPerLowHandOpponent'),
    reanimateAndGainToughnessLife: unmappedEffect('reanimateAndGainToughnessLife'),
    attackingCreaturePumpPerOtherAttackerAndDoubleStrike: unmappedEffect(
      'attackingCreaturePumpPerOtherAttackerAndDoubleStrike',
    ),
    revealTopUntilCardTypeToHand: unmappedEffect('revealTopUntilCardTypeToHand'),
    sacrificeOthersReanimateWithFinality: unmappedEffect('sacrificeOthersReanimateWithFinality'),
    revealTopLandCreateTokenThenDraw: unmappedEffect('revealTopLandCreateTokenThenDraw'),
    millAndExileGraveyardRandomPlayable: unmappedEffect('millAndExileGraveyardRandomPlayable'),
    exileTopImpulsePlayThisTurn: unmappedEffect('exileTopImpulsePlayThisTurn'),
    classSorcererSpellDamage: unmappedEffect('classSorcererSpellDamage'),
    backgroundAttackHighestLifeEffect: unmappedEffect('backgroundAttackHighestLifeEffect'),
    backgroundHauntedOneBoost: unmappedEffect('backgroundHauntedOneBoost'),
    goadTargetCreature: unmappedEffect('goadTargetCreature'),
    doomsdaySearch: unmappedEffect('doomsdaySearch'),
    searchLibraryAttachAura: unmappedEffect('searchLibraryAttachAura'),
    searchLibraryGraveyardAndCopy: unmappedEffect('searchLibraryGraveyardAndCopy'),
    searchLibraryExileFaceDownCastOrHand: unmappedEffect('searchLibraryExileFaceDownCastOrHand'),
    searchLibraryOpponentSplit: unmappedEffect('searchLibraryOpponentSplit'),
    searchLibraryBySacrificedManaValue: unmappedEffect('searchLibraryBySacrificedManaValue'),
    searchLibraryConditional: unmappedEffect('searchLibraryConditional'),
  },
} as const;
