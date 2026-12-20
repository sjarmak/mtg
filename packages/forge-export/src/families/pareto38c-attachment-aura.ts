import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const MANA_FIELDS = 'colored colorless generic hasX hybrid phyrexian snow twobrid';

function unmappedFields(
  rootKeys: string,
  opts: { target?: boolean; manaKey?: string } = {},
): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(opts.target
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...(opts.manaKey !== undefined ? { [opts.manaKey]: MANA_FIELDS } : {}),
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

export const pareto38cAttachmentAuraForge = {
  fields: {
    pareto38cAuraHostCombatAndStat: unmappedFields(
      'amount buffScope clearSuspected colors counter counterOp createTokenKind damageSource dealHostPowerDamageToController extraCombatIfMainPhase keywords kind landGrantedAbility landKeywords markUnprepared maxPower mode onlyIfCastMainPhase onlyIfHostHasToxic optional optionalManaCost power putMinusZeroMinusOneOnHost putStunCountersIfNoGift recipient removalOp scaleBy stackOp subtypes switchPlusMinusOne target toughness',
      { target: true, manaKey: 'optionalManaCost' },
    ),
    pareto38cAuraZoneAndRecursion: unmappedFields(
      'altCastManaCost amount delayedAtNextUpkeep discardExtraCost eachPlayer kind loseLife mode optional payLifeExtraCost payXToDrawX target youAndEnchantedOpponent',
      { target: true, manaKey: 'altCastManaCost' },
    ),
    pareto38cAuraTokenAndMechanic: unmappedFields(
      'colors count keywords kind mode plusOneCountersPerOtherAttachment power subtypes target tokenAbility toughness',
      { target: true },
    ),
    pareto38cAuraStaticAndRule: unmappedFields(
      'amount discountKind kind lockKind mode polyKind protKind restrictionKind scaleKind',
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto38cAuraHostCombatAndStat: unmappedEffect('pareto38cAuraHostCombatAndStat'),
    pareto38cAuraZoneAndRecursion: unmappedEffect('pareto38cAuraZoneAndRecursion'),
    pareto38cAuraTokenAndMechanic: unmappedEffect('pareto38cAuraTokenAndMechanic'),
    pareto38cAuraStaticAndRule: unmappedEffect('pareto38cAuraStaticAndRule'),
  },
} as const;
