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

export const pareto42CoverageForge = {
  fields: {
    pareto42KeywordAndBoardAction: unmappedFields(
      'amount kind mode printedReminder sourceNoun subtype target',
      true,
    ),
    pareto42SpellAndRemovalAction: unmappedFields(
      'alsoExileTopTwoPlayOneNextTurn alsoSameNameExile alsoScry amount color copiesBecomeTokens counterKind damageSource flipKind gainToughnessLife handDest handFilter joinKind kickerRedDamagePower keywords kind lookMode mana may mode nonblackOnly nonlandOnly power printedReminder secondTarget stormOp subtype sweepFilter target toughness untapLandsUpTo',
      true,
    ),
    pareto42CreatureAndTriggerAction: unmappedFields(
      'amount cardType color count kind keywords mana maxManaValue mode power printedReminder subtype target targets toughness',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto42KeywordAndBoardAction: unmappedEffect('pareto42KeywordAndBoardAction'),
    pareto42SpellAndRemovalAction: unmappedEffect('pareto42SpellAndRemovalAction'),
    pareto42CreatureAndTriggerAction: unmappedEffect('pareto42CreatureAndTriggerAction'),
  },
} as const;
