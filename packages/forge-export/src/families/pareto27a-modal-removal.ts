import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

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

export const pareto27aModalRemovalForge = {
  fields: {
    addManaForOpponentHandSize: { '': 'color kind target' },
    returnCommanderToHand: { '': 'kind' },
    sacrificeAnyNumberGainLife: { '': 'cardType kind lifePerSacrifice' },
    payAnyLifeLookTopOneToHandRestExile: { '': 'kind' },
    opponentsSacrificeGreatestPowerAndLoseLife: { '': 'kind lifeLoss target' },
    createTokenEqualToTargetHandSize: { '': 'colors kind subtypes target' },
    extractNamedCards: { '': 'damagePerCard followup kind maxCount nameConstraint target' },
    chooseCardNameAction: { '': 'action kind nameConstraint target' },
    copyTargetsWithHasteExileAtEndStep: {
      '': 'animateAs changeling countPerTarget exileAtEndStep haste kind target',
    },
    targetsBecomeCopyOfChosenCreature: {
      '': 'copyMode kind nonlegendaryCopy nonlegendarySource permanentType target',
    },
    masterOfPredicamentsGuess: { '': 'kind threshold' },
    arcbondRadiateDamage: { '': 'kind target variant' },
    chooseQualitySweep: { '': 'kind mode target' },
    chooseTargetAction: { '': 'action kind target' },
    pareto27aRemoval: { '': 'action kind noRegenerate rule target' },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    addManaForOpponentHandSize: unmappedEffect('addManaForOpponentHandSize'),
    returnCommanderToHand: unmappedEffect('returnCommanderToHand'),
    sacrificeAnyNumberGainLife: unmappedEffect('sacrificeAnyNumberGainLife'),
    payAnyLifeLookTopOneToHandRestExile: unmappedEffect('payAnyLifeLookTopOneToHandRestExile'),
    opponentsSacrificeGreatestPowerAndLoseLife: unmappedEffect('opponentsSacrificeGreatestPowerAndLoseLife'),
    createTokenEqualToTargetHandSize: unmappedEffect('createTokenEqualToTargetHandSize'),
    extractNamedCards: unmappedEffect('extractNamedCards'),
    chooseCardNameAction: unmappedEffect('chooseCardNameAction'),
    copyTargetsWithHasteExileAtEndStep: unmappedEffect('copyTargetsWithHasteExileAtEndStep'),
    targetsBecomeCopyOfChosenCreature: unmappedEffect('targetsBecomeCopyOfChosenCreature'),
    masterOfPredicamentsGuess: unmappedEffect('masterOfPredicamentsGuess'),
    arcbondRadiateDamage: unmappedEffect('arcbondRadiateDamage'),
    chooseQualitySweep: unmappedEffect('chooseQualitySweep'),
    chooseTargetAction: unmappedEffect('chooseTargetAction'),
    pareto27aRemoval: unmappedEffect('pareto27aRemoval'),
  },
} as const;
