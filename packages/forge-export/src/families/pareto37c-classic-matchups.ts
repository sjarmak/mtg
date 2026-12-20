import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const CARD_FILTER_FIELDS =
  'cardTypes colorIdentity colors excludeCardTypes excludeColors excludeSupertypes historic maxManaValue minManaValue multicolored names subtypes supertypes';

function unmappedFields(
  rootKeys: string,
  hasTarget: boolean,
  extra?: Readonly<Record<string, string>>,
): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(hasTarget
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...(extra ?? {}),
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

export const pareto37cClassicMatchupsForge = {
  fields: {
    pareto37cClassicControlAndCombat: unmappedFields(
      'abilityWord altPowerDelta altToughnessDelta bonusKeywords bonusPowerDelta bonusToughnessDelta condition counter grantHaste grantKeywords groupScope kind mode plusOneCounters powerDelta sacrificeAtEndStep subtype target toughnessDelta untap',
      true,
    ),
    pareto37cClassicDamageAndDiscard: unmappedFields(
      'alsoDamageSameName amount countBy exileIfDiesThisTurn ifNonColorSacrificeLand kind mode opponentOnly target targetControllerDiscards unpreventable useX',
      true,
    ),
    pareto37cClassicLandAndManaFlow: unmappedFields(
      'abilityWord baseFilter colors condition count drawCount enhancedFilter kind mode sacrificeCardTypes searchDestination tapped target',
      true,
      {
        baseFilter: CARD_FILTER_FIELDS,
        enhancedFilter: CARD_FILTER_FIELDS,
      },
    ),
    pareto37cClassicZoneAndCardFlow: unmappedFields(
      'amount count delayedExileStep drawCount exileSourceSpell loseLife maxManaValue millOutcome minPower mode optional plusOneCounters repeatable scaleBy scryCount target useX',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto37cClassicControlAndCombat: unmappedEffect('pareto37cClassicControlAndCombat'),
    pareto37cClassicDamageAndDiscard: unmappedEffect('pareto37cClassicDamageAndDiscard'),
    pareto37cClassicLandAndManaFlow: unmappedEffect('pareto37cClassicLandAndManaFlow'),
    pareto37cClassicZoneAndCardFlow: unmappedEffect('pareto37cClassicZoneAndCardFlow'),
  },
} as const;
