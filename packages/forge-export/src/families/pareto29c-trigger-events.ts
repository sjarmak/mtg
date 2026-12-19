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

export const pareto29cTriggerEventsForge = {
  fields: {
    endOfCombatTriggeringCreatureAction: unmappedFields('kind mode', false),
    triggeringPlayerAction: unmappedFields(
      'alsoYouGain amount cardType kind mode permanentKind sourceNoun subjectPhrase',
      false,
    ),
    unlessTriggeringPlayerPays: unmappedFields('action amount cost kind subjectPhrase', false),
    triggeringCombatAction: unmappedFields(
      'amount cardType kind mode power spellsOnly target toughness',
      true,
    ),
    bottomHandAndDrawThatMany: unmappedFields('kind', false),
    reflexiveTriggerCostAction: unmappedFields('cost kind outcome reflexiveWord target', true),
    selfAnimateUntilEot: unmappedFields(
      'alsoArtifact inAdditionToOtherTypes keywords kind power sourceNoun subtypes toughness',
      false,
    ),
    selfGainProtectionFromChosenColorUntilEot: unmappedFields('kind', false),
    revealTopCardTypeToHandRestBottom: unmappedFields('cardType count kind', false),
    millCardIfLandGainLifeElseDamageEachOpponent: unmappedFields('damage kind life sourceNoun', false),
    tapOrPutStunCounterOnTarget: unmappedFields('kind printedReminder target', true),
    exileTopUntilNonlandMayCastFree: unmappedFields('kind', false),
    exileTopIfSubtypeMayCastUntilNextTurn: unmappedFields('kind subtype', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    endOfCombatTriggeringCreatureAction: unmappedEffect('endOfCombatTriggeringCreatureAction'),
    triggeringPlayerAction: unmappedEffect('triggeringPlayerAction'),
    unlessTriggeringPlayerPays: unmappedEffect('unlessTriggeringPlayerPays'),
    triggeringCombatAction: unmappedEffect('triggeringCombatAction'),
    bottomHandAndDrawThatMany: unmappedEffect('bottomHandAndDrawThatMany'),
    reflexiveTriggerCostAction: unmappedEffect('reflexiveTriggerCostAction'),
    selfAnimateUntilEot: unmappedEffect('selfAnimateUntilEot'),
    selfGainProtectionFromChosenColorUntilEot: unmappedEffect('selfGainProtectionFromChosenColorUntilEot'),
    revealTopCardTypeToHandRestBottom: unmappedEffect('revealTopCardTypeToHandRestBottom'),
    millCardIfLandGainLifeElseDamageEachOpponent: unmappedEffect(
      'millCardIfLandGainLifeElseDamageEachOpponent',
    ),
    tapOrPutStunCounterOnTarget: unmappedEffect('tapOrPutStunCounterOnTarget'),
    exileTopUntilNonlandMayCastFree: unmappedEffect('exileTopUntilNonlandMayCastFree'),
    exileTopIfSubtypeMayCastUntilNextTurn: unmappedEffect('exileTopIfSubtypeMayCastUntilNextTurn'),
  },
} as const;
