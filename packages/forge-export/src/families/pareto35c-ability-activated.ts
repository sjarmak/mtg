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

export const pareto35cAbilityActivatedForge = {
  fields: {
    pareto35cActivatedBuff: unmappedFields(
      'basePower baseToughness becomesSubtypes buffScope canAttackAsThoughNoDefender cantBeBlocked cantBlock delayedEndStep doesntUntapNextUntap keywords kind landwalk maxPower powerDelta protectionFrom putPlusOneCounter scaleBy selfDamage subtype tapAffected target toughnessDelta untapAffected untilEndOfTurn',
      true,
    ),
    pareto35cActivatedDamageShield: unmappedFields(
      'alsoPreventToTarget amount colors countSource gainLife ifGreenBonus kind mode secondTarget selfDamage tapBoth target targetOpponentMayDraw untapTarget',
      true,
    ),
    pareto35cActivatedZoneAction: unmappedFields(
      'amount baseDraw bonusDraw cardFilter cardName colors counterCount destination exileInstead finalityCounter gainHaste keyword kind landThreshold lookCount maxMvEqualsLands mode pickCount plusOneCounters powerDelta restDestination secondTarget subtype tapped tappedAndAttacking target toughnessDelta untapSelf who',
      true,
    ),
    pareto35cActivatedControlAndCounter: unmappedFields(
      'allEnteredThisTurn cantRegenerate controllerDraws count counter damage drawCard exile gainLife gainLifePerCreatureExiled grantKeyword kind maxPower mode plusOneOnSelf secondTarget tapTarget target unlessPaysGeneric',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto35cActivatedBuff: unmappedEffect('pareto35cActivatedBuff'),
    pareto35cActivatedDamageShield: unmappedEffect('pareto35cActivatedDamageShield'),
    pareto35cActivatedZoneAction: unmappedEffect('pareto35cActivatedZoneAction'),
    pareto35cActivatedControlAndCounter: unmappedEffect('pareto35cActivatedControlAndCounter'),
  },
} as const;
