import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

export const pareto23dLandsForge = {
  fields: {
    addManaAnyCombinationRemovedCounters: {
      '': 'counter kind produces',
    },
    returnSubtypeCreatureOrPlaneswalkerFromGraveyard: {
      '': 'creatureSubtype kind planeswalkerSubtype target',
    },
    searchBasicLandTappedUntapIfLandsAtLeast: {
      '': 'kind landCount',
    },
    searchBasicSubtypesTappedGainLife: {
      '': 'kind landTypes life',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    addManaAnyCombinationRemovedCounters: {
      api: 'Mana',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'addManaAnyCombinationRemovedCounters has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'addManaAnyCombinationRemovedCounters'>,
    returnSubtypeCreatureOrPlaneswalkerFromGraveyard: {
      api: 'ChangeZone',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'returnSubtypeCreatureOrPlaneswalkerFromGraveyard has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'returnSubtypeCreatureOrPlaneswalkerFromGraveyard'>,
    searchBasicLandTappedUntapIfLandsAtLeast: {
      api: 'ChangeZone',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'searchBasicLandTappedUntapIfLandsAtLeast has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'searchBasicLandTappedUntapIfLandsAtLeast'>,
    searchBasicSubtypesTappedGainLife: {
      api: 'Sacrifice',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => ({
        ok: false,
        rejections: [
          rejection(
            'UNMAPPED_EFFECT_KIND',
            ctx.cardId,
            ctx.path,
            'searchBasicSubtypesTappedGainLife has no exact Forge mapping yet',
          ),
        ],
      }),
    } satisfies ForgeEffectMapping<'searchBasicSubtypesTappedGainLife'>,
  },
} as const;
