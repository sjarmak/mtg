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

export const pareto37dModernClassicsForge = {
  fields: {
    pareto37dManaSpentAndStorm: unmappedFields(
      'amount colorA colorB comparison counter drawCount filterA filterB kind loseLife mode nonlandOnly powerDelta stormAction target tokenColors tokenCount tokenName tokenPower tokenSubtypes tokenToughness toughnessDelta',
      true,
    ),
    pareto37dClassicRemovalAndBounce: unmappedFields(
      'amount cannotBeRegenerated cardTypes kind lifePerDestroyed mode ownerScope target',
      true,
    ),
    pareto37dClassicControlAndTutor: unmappedFields(
      'colorlessOnly destination drawCount kind landSubtype maxManaValue mode sacrificeSelfFirst searchFilter tapped target useX',
      true,
      {
        searchFilter: CARD_FILTER_FIELDS,
      },
    ),
    pareto37dClassicPermanentRules: unmappedFields(
      'count destroyCardTypes kind landwalk mode powerDelta subtype target taxCardType taxGenericMana tokenColors tokenName tokenPower tokenSubtypes tokenToughness toughnessDelta',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto37dManaSpentAndStorm: unmappedEffect('pareto37dManaSpentAndStorm'),
    pareto37dClassicRemovalAndBounce: unmappedEffect('pareto37dClassicRemovalAndBounce'),
    pareto37dClassicControlAndTutor: unmappedEffect('pareto37dClassicControlAndTutor'),
    pareto37dClassicPermanentRules: unmappedEffect('pareto37dClassicPermanentRules'),
  },
} as const;
