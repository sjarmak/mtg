import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

function unmapped(kind: string) {
  return {
    api: 'Generic' as const,
    targets: [] as const,
    deckHas: null,
    script: (_effect: unknown, ctx: { readonly cardId: string; readonly path: string }) => ({
      ok: false as const,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  };
}

export const combatAndStackActionsForge = {
  fields: {
    tormentChoice: { '': 'excludeTargetPermanent kind lifeLoss recipient repeat target' },
    grantCombatDamagePlayerTriggerUntilEndOfTurn: { '': 'action alsoKeyword kind selection target' },
    counterAbility: { '': 'kind opponentsOnly printedReminder' },
    returnSpellToHand: { '': 'kind' },
    dealDamageToSpellControllerEqualToManaValue: { '': 'kind' },
    eachOpponentChoosesCreatureGainControl: { '': 'kind' },
    exileOpponentsGraveyardExceptTwo: { '': 'kind' },
    counterSpellUnlessPayGraveyardCount: { '': 'kind' },
    allCreaturesLoseKeywordUntilEndOfTurn: { '': 'keyword kind' },
    dealDamageToCreaturesAndPlaneswalkers: { '': 'amount excludePlaneswalkerSubtype kind' },
    targetPlayerDiscardsEqualToDamage: { '': 'kind' },
    putCountersEqualToSourceCounters: { '': 'counter kind target' },
    enchantedCreatureFightsTarget: { '': 'kind target' },
    moveCounterBetweenCreatures: { '': 'counter kind target' },
    forceOpponentsCreaturesToAttackAndSkipUntap: { '': 'kind target' },
    targetedColorHoser: { '': 'action amount bonus bonusSubtype color kind target' },
    exileTargetAndHandCopiesIfSubtype: { '': 'kind subtype target' },
    optionalSacrificeOtherCreatureDealPowerDamage: { '': 'kind target' },
    untapUpToAndPumpAll: { '': 'kind power target toughness' },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    tormentChoice: {
      ...unmapped('tormentChoice'),
      targets: ['noTarget', 'thatCreaturesController'] as const,
    } satisfies ForgeEffectMapping<'tormentChoice'>,
    grantCombatDamagePlayerTriggerUntilEndOfTurn: {
      ...unmapped('grantCombatDamagePlayerTriggerUntilEndOfTurn'),
      targets: ['noTarget', 'targetCreature'] as const,
    } satisfies ForgeEffectMapping<'grantCombatDamagePlayerTriggerUntilEndOfTurn'>,
    counterAbility: unmapped('counterAbility') satisfies ForgeEffectMapping<'counterAbility'>,
    returnSpellToHand: unmapped('returnSpellToHand') satisfies ForgeEffectMapping<'returnSpellToHand'>,
    dealDamageToSpellControllerEqualToManaValue: unmapped(
      'dealDamageToSpellControllerEqualToManaValue',
    ) satisfies ForgeEffectMapping<'dealDamageToSpellControllerEqualToManaValue'>,
    eachOpponentChoosesCreatureGainControl: unmapped(
      'eachOpponentChoosesCreatureGainControl',
    ) satisfies ForgeEffectMapping<'eachOpponentChoosesCreatureGainControl'>,
    exileOpponentsGraveyardExceptTwo: unmapped(
      'exileOpponentsGraveyardExceptTwo',
    ) satisfies ForgeEffectMapping<'exileOpponentsGraveyardExceptTwo'>,
    counterSpellUnlessPayGraveyardCount: unmapped(
      'counterSpellUnlessPayGraveyardCount',
    ) satisfies ForgeEffectMapping<'counterSpellUnlessPayGraveyardCount'>,
    allCreaturesLoseKeywordUntilEndOfTurn: unmapped(
      'allCreaturesLoseKeywordUntilEndOfTurn',
    ) satisfies ForgeEffectMapping<'allCreaturesLoseKeywordUntilEndOfTurn'>,
    dealDamageToCreaturesAndPlaneswalkers: unmapped(
      'dealDamageToCreaturesAndPlaneswalkers',
    ) satisfies ForgeEffectMapping<'dealDamageToCreaturesAndPlaneswalkers'>,
    targetPlayerDiscardsEqualToDamage: unmapped(
      'targetPlayerDiscardsEqualToDamage',
    ) satisfies ForgeEffectMapping<'targetPlayerDiscardsEqualToDamage'>,
    putCountersEqualToSourceCounters: {
      ...unmapped('putCountersEqualToSourceCounters'),
      targets: ['targetCreature'] as const,
    } satisfies ForgeEffectMapping<'putCountersEqualToSourceCounters'>,
    enchantedCreatureFightsTarget: {
      ...unmapped('enchantedCreatureFightsTarget'),
      targets: ['targetCreatureOpponentControls'] as const,
    } satisfies ForgeEffectMapping<'enchantedCreatureFightsTarget'>,
    moveCounterBetweenCreatures: {
      ...unmapped('moveCounterBetweenCreatures'),
      targets: ['targetCreatureYouControl'] as const,
    } satisfies ForgeEffectMapping<'moveCounterBetweenCreatures'>,
    forceOpponentsCreaturesToAttackAndSkipUntap: {
      ...unmapped('forceOpponentsCreaturesToAttackAndSkipUntap'),
      targets: ['targetOpponent'] as const,
    } satisfies ForgeEffectMapping<'forceOpponentsCreaturesToAttackAndSkipUntap'>,
    targetedColorHoser: {
      ...unmapped('targetedColorHoser'),
      targets: ['noTarget', 'targetPermanent', 'targetCreature'] as const,
    } satisfies ForgeEffectMapping<'targetedColorHoser'>,
    exileTargetAndHandCopiesIfSubtype: {
      ...unmapped('exileTargetAndHandCopiesIfSubtype'),
      targets: ['targetCreature'] as const,
    } satisfies ForgeEffectMapping<'exileTargetAndHandCopiesIfSubtype'>,
    optionalSacrificeOtherCreatureDealPowerDamage: {
      ...unmapped('optionalSacrificeOtherCreatureDealPowerDamage'),
      targets: ['anyTarget'] as const,
    } satisfies ForgeEffectMapping<'optionalSacrificeOtherCreatureDealPowerDamage'>,
    untapUpToAndPumpAll: {
      ...unmapped('untapUpToAndPumpAll'),
      targets: ['targetCreature'] as const,
    } satisfies ForgeEffectMapping<'untapUpToAndPumpAll'>,
  },
} as const;
