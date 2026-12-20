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

export const pareto36cAbilityActivatedForge = {
  fields: {
    pareto36cActivatedBuffAndCombat: unmappedFields(
      'altPowerDelta altToughnessDelta basePower baseToughness becomesBlocked buffScope cantBeBlocked cantBeBlockedExceptByDefender cantBeBlockedExceptBySubtype cantBlock cantBlockSelf chooseOneKeyword delayedSacrificeSelfWhenTargetLeaves duration excludeSourceTarget filterKeyword goad grantBanding grantPersist grantQuotedAbility grantToxic grantWither keywords kind landwalk loseKeywords mustAttack mustBlockSelf opponentGainsLife opponentMayDraw powerDelta protectionColors protectionFromTargetColors putPlusOneCounter revealHandColor scaleBy skipNextUntapStep subtype tapTarget target toughnessDelta unlessAnyPlayerPaysGeneric',
      true,
    ),
    pareto36cActivatedAnimateAndTransform: unmappedFields(
      'addCardTypes allCreatureTypes animateScope basePower baseToughness basicLandTypes colorChangeKind colors copySource counter counterCount drawCount duration exceptLegendary exceptName excludeSourceTarget ifSelfSubtype inAddition keywords kind manaValueEqualsChosenX millCount mode scaleBy stillLand subtypes target transformKind untapFirst xTargets',
      true,
    ),
    pareto36cActivatedDamageLifeAndStack: unmappedFields(
      'amount amountSource cantRegenerate choosePlayerAddsMana controllerDraws countFrom damageScope drawIfExcessDamage excludeSourceTarget exileIfDiesThisTurn fightMode gainLifeEqual goadTarget kind lifeMode manaColors manaCount manaKind mode multiplier preventMode putPlusOneCounters returnOppGyToHandFirst returnTransformedIfSourceDies revealHandColor secondTarget spellFilter stackMode subtype tapTargetFirst target unlessPaysGeneric unlessPaysLife',
      true,
    ),
    pareto36cActivatedZoneTapAndCounters: unmappedFields(
      'alsoDraw alsoGrantKeyword bonusMode bounceOp cantRegenerate cardFilter count countFrom counter counterOp excludeSourceTarget exileOp filterColors finalityCounter freezeWhileSourceTapped gainHaste ifSubtypeGrantKeyword kind libraryOp manaValueEqualsChosenX massTapFilter matchingSubtypes matchingTypes maxManaValueFromChosenX maxToughness millTargetX mode plusOneCounters reanimateOp returnOppGyToHandFirst sacrificeAtEndStep sacrificeCreatureAfter searchCardName searchDestination searchFilter secondTarget skipNextTurn stunCounterOnBoth tapOp tapped tappedAndAttacking target targetEnteredThisTurn targetHasAnyCounter xTargets',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto36cActivatedBuffAndCombat: unmappedEffect('pareto36cActivatedBuffAndCombat'),
    pareto36cActivatedAnimateAndTransform: unmappedEffect('pareto36cActivatedAnimateAndTransform'),
    pareto36cActivatedDamageLifeAndStack: unmappedEffect('pareto36cActivatedDamageLifeAndStack'),
    pareto36cActivatedZoneTapAndCounters: unmappedEffect('pareto36cActivatedZoneTapAndCounters'),
  },
} as const;
