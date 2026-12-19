import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes historic keywordAbilities keywords levelUp manaValue manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored nontoken orSelf subtypes supertypes tapped untapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedFields(rootKeys: string, withTarget = false, withFighter = false): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(withTarget
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...(withFighter ? { fighter: 'kind' } : {}),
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

export const pareto33bCombatStaticForge = {
  fields: {
    untapAndRemoveSelfFromCombat: unmappedFields('kind'),
    preventAllDamageByCreaturesThisTurn: unmappedFields('kind'),
    meleeAttackBonus: unmappedFields('kind'),
    dethroneCounter: unmappedFields('kind'),
    ingestExileTop: unmappedFields('kind'),
    fadingUpkeep: unmappedFields('kind'),
    preventCombatDamageByTargetCreature: unmappedFields('kind target', true),
    targetCreatureCantAttackThisTurn: unmappedFields('kind target', true),
    modularMoveCounters: unmappedFields('kind target', true),
    bolster: unmappedFields('amount kind printedReminder'),
    support: unmappedFields('amount excludeSource kind printedReminder target', true),
    biteDamage: unmappedFields('fighter kind target trampleExcessToController', true, true),
    pumpSelfPerBlockingCreature: unmappedFields('beyondFirst kind power toughness'),
    dealDamageToEachCreatureAndPlaneswalker: unmappedFields('amount exileIfDiesThisTurn kind sourceName'),
    dealDamageToEachCreatureAndPlayer: unmappedFields('amount kind mainPhaseAmount sourceName'),
  },
  effects: {
    untapAndRemoveSelfFromCombat: unmappedEffect('untapAndRemoveSelfFromCombat'),
    preventAllDamageByCreaturesThisTurn: unmappedEffect('preventAllDamageByCreaturesThisTurn'),
    meleeAttackBonus: unmappedEffect('meleeAttackBonus'),
    dethroneCounter: unmappedEffect('dethroneCounter'),
    ingestExileTop: unmappedEffect('ingestExileTop'),
    fadingUpkeep: unmappedEffect('fadingUpkeep'),
    preventCombatDamageByTargetCreature: unmappedEffect('preventCombatDamageByTargetCreature'),
    targetCreatureCantAttackThisTurn: unmappedEffect('targetCreatureCantAttackThisTurn'),
    modularMoveCounters: unmappedEffect('modularMoveCounters'),
    bolster: unmappedEffect('bolster'),
    support: unmappedEffect('support'),
    biteDamage: unmappedEffect('biteDamage'),
    pumpSelfPerBlockingCreature: unmappedEffect('pumpSelfPerBlockingCreature'),
    dealDamageToEachCreatureAndPlaneswalker: unmappedEffect('dealDamageToEachCreatureAndPlaneswalker'),
    dealDamageToEachCreatureAndPlayer: unmappedEffect('dealDamageToEachCreatureAndPlayer'),
  },
} as const;
