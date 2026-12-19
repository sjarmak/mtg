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

const SIMPLE_TOKEN_PROFILE_FIELDS = 'colors keywords power subtypes toughness';

export const pareto23cTokensMonarchForge = {
  fields: {
    becomeMonarch: unmappedFields('kind', false),
    exileUntilOpponentBecomesMonarch: unmappedFields('kind target', true),
    putCountersAndGrantKeywordTeam: unmappedFields('count counter keyword kind', false),
    optionalPayManaLookTopRevealCardToHandRestBottom: {
      '': 'cardFilter kind lookCount manaCost printedCardNoun',
      cardFilter: 'cardTypes colors excludeCardTypes excludeSupertypes maxManaValue subtypes supertypes',
      manaCost: 'B C G R U W generic hasX hybrid phyrexian snow',
    },
    createFoodOrTreasureToken: unmappedFields('kind printedReminder', false),
    createPredefinedTokenPerOpponent: unmappedFields('kind printedReminder tokenKind', false),
    monarchConditionalUpkeepToken: {
      '': 'baseToken kind monarchToken',
      baseToken: SIMPLE_TOKEN_PROFILE_FIELDS,
      monarchToken: SIMPLE_TOKEN_PROFILE_FIELDS,
    },
    monarchConditionalDamage: unmappedFields('baseAmount kind monarchAmount sourceNoun target', true),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    becomeMonarch: unmappedEffect('becomeMonarch'),
    exileUntilOpponentBecomesMonarch: unmappedEffect('exileUntilOpponentBecomesMonarch'),
    putCountersAndGrantKeywordTeam: unmappedEffect('putCountersAndGrantKeywordTeam'),
    optionalPayManaLookTopRevealCardToHandRestBottom: unmappedEffect(
      'optionalPayManaLookTopRevealCardToHandRestBottom',
    ),
    createFoodOrTreasureToken: unmappedEffect('createFoodOrTreasureToken'),
    createPredefinedTokenPerOpponent: unmappedEffect('createPredefinedTokenPerOpponent'),
    monarchConditionalUpkeepToken: unmappedEffect('monarchConditionalUpkeepToken'),
    monarchConditionalDamage: unmappedEffect('monarchConditionalDamage'),
  },
} as const;
