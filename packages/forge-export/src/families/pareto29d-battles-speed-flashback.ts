import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes hasCounter hasFlashback historic keywordAbilities keywords levelUp manaValue manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored nontoken orSelf putIntoGraveyardFromBattlefieldThisTurn subtypeOrCardType subtypes supertypes tapped untapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedFields(rootKeys: string, options: { readonly target?: boolean } = {}): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(options.target
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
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

export const pareto29dBattlesSpeedFlashbackForge = {
  fields: {
    speedEngineAction: unmappedFields('kind mode target', { target: true }),
    siegeFrontAction: unmappedFields('kind mode target', { target: true }),
    siegeBackAction: unmappedFields('kind mode target', { target: true }),
    commanderWalkerAction: unmappedFields('kind mode target', { target: true }),
    visionsSpellAction: unmappedFields('kind mode target', { target: true }),
    flashbackGraveyardBonusAction: unmappedFields('kind mode target', { target: true }),
    flashbackBoardSpellAction: unmappedFields('kind mode target', { target: true }),
    flashbackLibraryAndCombatAction: unmappedFields('kind mode target', { target: true }),
  },
  effects: {
    speedEngineAction: unmappedEffect('speedEngineAction'),
    siegeFrontAction: unmappedEffect('siegeFrontAction'),
    siegeBackAction: unmappedEffect('siegeBackAction'),
    commanderWalkerAction: unmappedEffect('commanderWalkerAction'),
    visionsSpellAction: unmappedEffect('visionsSpellAction'),
    flashbackGraveyardBonusAction: unmappedEffect('flashbackGraveyardBonusAction'),
    flashbackBoardSpellAction: unmappedEffect('flashbackBoardSpellAction'),
    flashbackLibraryAndCombatAction: unmappedEffect('flashbackLibraryAndCombatAction'),
  },
} as const;
