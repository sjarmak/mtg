import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored nontoken orSelf subtypes supertypes token wasDealtDamageThisTurn';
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

export const pareto29aTokensManaForge = {
  fields: {
    addManaWithSpendRule: unmappedFields(
      'activateCondition amount commanderColorIdentity distribution kind landCouldProduceBasic orProduce produces sideEffect spendRule spentRider swapProduces',
      false,
    ),
    createDecayedToken: unmappedFields('count kind printedReminder printedYouCreate', false),
    scheduleSelfSacrificeAtEndOfCombat: unmappedFields('kind', false),
    createDynamicToken: unmappedFields(
      'atNextEndStep count delayedDeparture grantHasteUntilEndOfTurn kind printedReminder tapped target token tokenGate who',
      true,
    ),
    investigateDynamic: unmappedFields('count investigateGate kind printedReminder who', false),
    createTokenCopyExtended: unmappedFields(
      'addArtifact addEnchantment addKeyword addSubtypes copySelfPlusOneCounters count delayedDeparture exileOtherCreatedTokens grantHaste hasteUntilEndOfTurn kind mayPayMana notLegendary onlyIfXAtLeast overridePower overrideToughness subject tappedAndAttacking target',
      true,
    ),
    incubateDynamic: unmappedFields('count kind printedReminder times', false),
    amassDynamic: unmappedFields('count kind printedReminder subtype who', false),
    mayPayCreateToken: unmappedFields(
      'count kind manaCost role roleTarget sacrificeKind tapped token',
      false,
    ),
    parleyCreateTokenAndDraw: unmappedFields('kind tapped token', false),
    temptWithToken: unmappedFields('kind token', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    addManaWithSpendRule: unmappedEffect('addManaWithSpendRule'),
    createDecayedToken: unmappedEffect('createDecayedToken'),
    scheduleSelfSacrificeAtEndOfCombat: unmappedEffect('scheduleSelfSacrificeAtEndOfCombat'),
    createDynamicToken: unmappedEffect('createDynamicToken'),
    investigateDynamic: unmappedEffect('investigateDynamic'),
    createTokenCopyExtended: unmappedEffect('createTokenCopyExtended'),
    incubateDynamic: unmappedEffect('incubateDynamic'),
    amassDynamic: unmappedEffect('amassDynamic'),
    mayPayCreateToken: unmappedEffect('mayPayCreateToken'),
    parleyCreateTokenAndDraw: unmappedEffect('parleyCreateTokenAndDraw'),
    temptWithToken: unmappedEffect('temptWithToken'),
  },
} as const;
