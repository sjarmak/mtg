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

export const pareto39bTriggerStepForge = {
  fields: {
    pareto39bStepCombatCountersAndBoard: unmappedFields(
      'basePower baseToughness boardOp color combatOp counter counterCount counterName counterOp excludeColor interveningCheck keywords kind may mode namedCard onceOnly optionalEnergyCost optionalManaCost optionalSacrificeToken permanentDuration powerDelta scaleBy secondSubtype sourceNoun stepScope subtype target thresholdCount toughnessDelta untilNextTurn upToOne',
      true,
    ),
    pareto39bStepLibraryCardFlowAndKinship: unmappedFields(
      'amount cardFlowOp counter counterName interveningCheck keywords kind kinshipOutcome libraryOp may mode optionalLifeCost optionalManaCost powerDelta scaleBy searchOp secondAmount sourceNoun subtype target thresholdCount toughnessDelta',
      true,
    ),
    pareto39bStepGraveyardRemovalAndBlink: unmappedFields(
      'amount boardOp chosenCreatureType color gyOp interveningCheck kind may mode optionalDiscardCount optionalEnergyCost optionalExileColorCreatureFromGy optionalLifeCost optionalManaCost optionalSacrificeSubtype scaleBy secondAmount sourceNoun subtype target unlessOp upToOne',
      true,
    ),
    pareto39bStepDamageLifeManaAndDelayed: unmappedFields(
      'amount counter counterName damageLifeOp delayedOp interveningCheck kind manaCost manaOp may mode multiplier namedCard powerDelta recipient scaleBy secondAmount sourceNoun subtype target toughnessDelta',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto39bStepCombatCountersAndBoard: unmappedEffect('pareto39bStepCombatCountersAndBoard'),
    pareto39bStepLibraryCardFlowAndKinship: unmappedEffect('pareto39bStepLibraryCardFlowAndKinship'),
    pareto39bStepGraveyardRemovalAndBlink: unmappedEffect('pareto39bStepGraveyardRemovalAndBlink'),
    pareto39bStepDamageLifeManaAndDelayed: unmappedEffect('pareto39bStepDamageLifeManaAndDelayed'),
  },
} as const;
