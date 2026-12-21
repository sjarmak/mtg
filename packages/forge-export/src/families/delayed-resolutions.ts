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

export const delayedResolutionsForge = {
  fields: {
    returnSelfToHandAtNextEndStep: { '': 'kind' },
    delayedLoseGame: { '': 'kind timing unlessPay' },
    skipControlledLandsNextUntap: { '': 'kind' },
    setLifeTotalToStarting: { '': 'kind' },
    doubleDamageAndCantPreventThisTurn: { '': 'kind' },
    chooseCardNameOpponentsCantCastUntilNextTurn: { '': 'kind' },
    grantDeathReturnTappedUntilEndOfTurn: { '': 'kind power target toughness' },
    pumpHasteAndDelayedSacrifice: { '': 'kind power target toughness' },
    exileAndReturnAtNextEndStep: { '': 'kind target' },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    returnSelfToHandAtNextEndStep: unmapped(
      'returnSelfToHandAtNextEndStep',
    ) satisfies ForgeEffectMapping<'returnSelfToHandAtNextEndStep'>,
    delayedLoseGame: unmapped('delayedLoseGame') satisfies ForgeEffectMapping<'delayedLoseGame'>,
    skipControlledLandsNextUntap: unmapped(
      'skipControlledLandsNextUntap',
    ) satisfies ForgeEffectMapping<'skipControlledLandsNextUntap'>,
    setLifeTotalToStarting: unmapped(
      'setLifeTotalToStarting',
    ) satisfies ForgeEffectMapping<'setLifeTotalToStarting'>,
    doubleDamageAndCantPreventThisTurn: unmapped(
      'doubleDamageAndCantPreventThisTurn',
    ) satisfies ForgeEffectMapping<'doubleDamageAndCantPreventThisTurn'>,
    chooseCardNameOpponentsCantCastUntilNextTurn: unmapped(
      'chooseCardNameOpponentsCantCastUntilNextTurn',
    ) satisfies ForgeEffectMapping<'chooseCardNameOpponentsCantCastUntilNextTurn'>,
    grantDeathReturnTappedUntilEndOfTurn: {
      ...unmapped('grantDeathReturnTappedUntilEndOfTurn'),
      targets: ['targetCreature'] as const,
    } satisfies ForgeEffectMapping<'grantDeathReturnTappedUntilEndOfTurn'>,
    pumpHasteAndDelayedSacrifice: {
      ...unmapped('pumpHasteAndDelayedSacrifice'),
      targets: ['targetCreatureYouControl'] as const,
    } satisfies ForgeEffectMapping<'pumpHasteAndDelayedSacrifice'>,
    exileAndReturnAtNextEndStep: {
      ...unmapped('exileAndReturnAtNextEndStep'),
      targets: ['targetCreature'] as const,
    } satisfies ForgeEffectMapping<'exileAndReturnAtNextEndStep'>,
  },
} as const;
