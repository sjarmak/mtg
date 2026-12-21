import type { AnyEffectKind, TargetKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FILTER_KEYS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_KEYS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const RESTRICTION_KEYS = 'counter keyword kind power printedThatHas toughness';

function unmapped<K extends AnyEffectKind>(
  kind: K,
  api: string,
  targets: readonly TargetKind[],
): ForgeEffectMapping<K> {
  return {
    api,
    targets: [...targets],
    deckHas: null,
    script: (_effect, ctx) => ({
      ok: false as const,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  };
}

const TOKEN_FIELDS = 'colors entersTapped keywords name power subtypes toughness';

export const wave18dM14LimitedForge = {
  fields: {
    doublePlusOnePlusOneCountersOnEachControlledCreature: { '': 'kind' },
    destroyNonlandPermanentsManaValueSourceChargeCounters: { '': 'kind printedSourceNoun' },
    returnResolvingSpellToOwnerHand: { '': 'kind' },
    redirectAndCopyInstantOrSorcerySpell: { '': 'kind' },
    loseDefenderAndGainTrample: { '': 'kind' },
    damageTargetAndControlledCreatureCantBlock: { '': 'amount kind' },
    exileTopChooseInstantOrSorceryCopyAndCast: { '': 'copies count kind' },
    preventAllDamageFromChosenSourceThisTurn: { '': 'kind' },
    lookAtTopMayPutLandOntoBattlefield: { '': 'kind' },
    exileGraveyardCardIfCreatureCounterAndGainLife: {
      '': 'kind life target',
      target: TARGET_KEYS,
      'target.filter': TARGET_FILTER_KEYS,
      'target.restriction': RESTRICTION_KEYS,
    },
    millAndMayCastInstantOrSorceryWithoutPaying: {
      '': 'count kind target',
      target: TARGET_KEYS,
      'target.filter': TARGET_FILTER_KEYS,
      'target.restriction': RESTRICTION_KEYS,
    },
    tapAnyNumberCreaturesCreateTokens: { '': 'kind token', token: TOKEN_FIELDS },
    createTokenWithOptionalAuraAttach: { '': 'kind token', token: TOKEN_FIELDS },
    nextCreatureSpellFlashUncounterableCounter: { '': 'kind' },
    exileInstantFromHandLinked: { '': 'kind' },
    copyAndCastLinkedExiledCard: { '': 'kind' },
    copyTargetTriggeredAbility: { '': 'kind printedReminder' },
    distributeLastKnownCounters: { '': 'kind' },
    destroyAttachedEquipmentCreature: { '': 'kind' },
    returnDepartedSourceToOwnerBattlefieldTapped: { '': 'kind' },
    grantColorCreaturesProtectionFromChosenColorUntilEndOfTurn: { '': 'color kind' },
    allCreaturesAttackThisTurnIfAble: { '': 'kind' },
    returnCreatureCardDiedThisTurnFromGraveyard: {
      '': 'kind target',
      target: TARGET_KEYS,
      'target.filter': TARGET_FILTER_KEYS,
      'target.restriction': RESTRICTION_KEYS,
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    doublePlusOnePlusOneCountersOnEachControlledCreature: unmapped(
      'doublePlusOnePlusOneCountersOnEachControlledCreature',
      'PutCounterAll',
      [],
    ),
    destroyNonlandPermanentsManaValueSourceChargeCounters: unmapped(
      'destroyNonlandPermanentsManaValueSourceChargeCounters',
      'DestroyAll',
      [],
    ),
    returnResolvingSpellToOwnerHand: unmapped('returnResolvingSpellToOwnerHand', 'ChangeZone', []),
    redirectAndCopyInstantOrSorcerySpell: unmapped(
      'redirectAndCopyInstantOrSorcerySpell',
      'ChangeTargets',
      [],
    ),
    loseDefenderAndGainTrample: unmapped('loseDefenderAndGainTrample', 'Pump', []),
    damageTargetAndControlledCreatureCantBlock: unmapped(
      'damageTargetAndControlledCreatureCantBlock',
      'DealDamage',
      ['anyTarget'],
    ),
    exileTopChooseInstantOrSorceryCopyAndCast: unmapped(
      'exileTopChooseInstantOrSorceryCopyAndCast',
      'ChangeZone',
      [],
    ),
    preventAllDamageFromChosenSourceThisTurn: unmapped(
      'preventAllDamageFromChosenSourceThisTurn',
      'PreventDamage',
      [],
    ),
    lookAtTopMayPutLandOntoBattlefield: unmapped('lookAtTopMayPutLandOntoBattlefield', 'Dig', []),
    exileGraveyardCardIfCreatureCounterAndGainLife: unmapped(
      'exileGraveyardCardIfCreatureCounterAndGainLife',
      'ChangeZone',
      ['targetCardInAGraveyard'],
    ),
    millAndMayCastInstantOrSorceryWithoutPaying: unmapped(
      'millAndMayCastInstantOrSorceryWithoutPaying',
      'Mill',
      ['targetOpponent'],
    ),
    tapAnyNumberCreaturesCreateTokens: unmapped('tapAnyNumberCreaturesCreateTokens', 'Tap', []),
    createTokenWithOptionalAuraAttach: unmapped('createTokenWithOptionalAuraAttach', 'Token', []),
    nextCreatureSpellFlashUncounterableCounter: unmapped(
      'nextCreatureSpellFlashUncounterableCounter',
      'Effect',
      [],
    ),
    exileInstantFromHandLinked: unmapped('exileInstantFromHandLinked', 'ChangeZone', []),
    copyAndCastLinkedExiledCard: unmapped('copyAndCastLinkedExiledCard', 'CopyPermanent', []),
    copyTargetTriggeredAbility: unmapped('copyTargetTriggeredAbility', 'CopyStackAbility', []),
    distributeLastKnownCounters: unmapped('distributeLastKnownCounters', 'PutCounter', []),
    destroyAttachedEquipmentCreature: unmapped('destroyAttachedEquipmentCreature', 'Destroy', []),
    returnDepartedSourceToOwnerBattlefieldTapped: unmapped(
      'returnDepartedSourceToOwnerBattlefieldTapped',
      'ChangeZone',
      [],
    ),
    grantColorCreaturesProtectionFromChosenColorUntilEndOfTurn: unmapped(
      'grantColorCreaturesProtectionFromChosenColorUntilEndOfTurn',
      'ChooseColor',
      [],
    ),
    allCreaturesAttackThisTurnIfAble: unmapped('allCreaturesAttackThisTurnIfAble', 'PumpAll', []),
    returnCreatureCardDiedThisTurnFromGraveyard: unmapped(
      'returnCreatureCardDiedThisTurnFromGraveyard',
      'ChangeZone',
      ['targetCardInAGraveyard'],
    ),
  },
} as const;
