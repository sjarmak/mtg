import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

function unmapped<K extends AnyEffectKind>(kind: K): ForgeEffectMapping<K>['script'] {
  return (_effect, ctx) => ({
    ok: false,
    rejections: [
      rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
    ],
  });
}

export const pareto24bRemovalCounterForge = {
  fields: {
    removeDisjunctivePermanent: {
      '': 'action alternatives kind noRegenerate proliferateIfManaValueAtMost target',
    },
    removeTargetAndSameName: {
      '': 'action exileHandAndGraveyardCopies investigatePerNontoken kind matchFilter sameNameScope target tokensOnly untilSourceLeaves',
    },
    removeTargetWithFollowup: {
      '': 'action followup kind noRegenerate target untilSourceLeaves',
    },
    conditionalRemovePermanent: {
      '': 'action condition kind noRegenerate target targetControllerGainsLife',
    },
    destroyPermanentUnlessPenalty: {
      '': 'kind noRegenerate penalty target',
    },
    counterAbilityFiltered: {
      '': 'abilityKinds alsoSpell cantActivateSourceThisTurn controllerLosesLifePerCreatureYouControl destroySourcePermanent kind opponentsOnly printedReminder sourceFilter targetSubject',
    },
    counterSpellUnlessDynamicToll: {
      '': 'baseGeneric kind perUnitGeneric spellFilter tollSource',
    },
    conditionalCounterSpell: {
      '': 'condition controllerCreatesToken kind spellFilter',
    },
    counterSpellUnlessPenalty: {
      '': 'kind penalty spellFilter',
    },
    exileGraveyardWithFollowup: {
      '': 'followup kind target wholeGraveyard',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    removeDisjunctivePermanent: {
      api: 'Destroy',
      targets: [],
      deckHas: null,
      script: unmapped('removeDisjunctivePermanent'),
    } satisfies ForgeEffectMapping<'removeDisjunctivePermanent'>,
    removeTargetAndSameName: {
      api: 'Destroy',
      targets: [],
      deckHas: null,
      script: unmapped('removeTargetAndSameName'),
    } satisfies ForgeEffectMapping<'removeTargetAndSameName'>,
    removeTargetWithFollowup: {
      api: 'Destroy',
      targets: [],
      deckHas: null,
      script: unmapped('removeTargetWithFollowup'),
    } satisfies ForgeEffectMapping<'removeTargetWithFollowup'>,
    conditionalRemovePermanent: {
      api: 'Destroy',
      targets: [],
      deckHas: null,
      script: unmapped('conditionalRemovePermanent'),
    } satisfies ForgeEffectMapping<'conditionalRemovePermanent'>,
    destroyPermanentUnlessPenalty: {
      api: 'Destroy',
      targets: [],
      deckHas: null,
      script: unmapped('destroyPermanentUnlessPenalty'),
    } satisfies ForgeEffectMapping<'destroyPermanentUnlessPenalty'>,
    counterAbilityFiltered: {
      api: 'Counter',
      targets: [],
      deckHas: null,
      script: unmapped('counterAbilityFiltered'),
    } satisfies ForgeEffectMapping<'counterAbilityFiltered'>,
    counterSpellUnlessDynamicToll: {
      api: 'Counter',
      targets: [],
      deckHas: null,
      script: unmapped('counterSpellUnlessDynamicToll'),
    } satisfies ForgeEffectMapping<'counterSpellUnlessDynamicToll'>,
    conditionalCounterSpell: {
      api: 'Counter',
      targets: [],
      deckHas: null,
      script: unmapped('conditionalCounterSpell'),
    } satisfies ForgeEffectMapping<'conditionalCounterSpell'>,
    counterSpellUnlessPenalty: {
      api: 'Counter',
      targets: [],
      deckHas: null,
      script: unmapped('counterSpellUnlessPenalty'),
    } satisfies ForgeEffectMapping<'counterSpellUnlessPenalty'>,
    exileGraveyardWithFollowup: {
      api: 'ChangeZone',
      targets: [],
      deckHas: null,
      script: unmapped('exileGraveyardWithFollowup'),
    } satisfies ForgeEffectMapping<'exileGraveyardWithFollowup'>,
  },
} as const;
