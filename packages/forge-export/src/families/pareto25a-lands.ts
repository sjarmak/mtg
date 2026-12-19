import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

function unmapped<K extends AnyEffectKind>(api: string, kind: K): ForgeEffectMapping<K> {
  return {
    api,
    targets: [],
    deckHas: null,
    script: (_effect, ctx) => ({
      ok: false as const,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  };
}

export const pareto25aLandsForge = {
  fields: {
    animateLandSpecial: {
      '': 'allCreatureTypes colors grantedSpecial keywords kind permanent power printedDurationFirst putCountersBefore subtypes toughness xCantBeZero',
      putCountersBefore: 'count counter',
      grantedSpecial: 'colors generic kind mana name power subtypes toughness',
    },
    exileUpToCardsFromGraveyardsLinked: {
      '': 'kind maxCount target',
    },
    sacrificeUnlessLandEntry: {
      '': 'kind mode',
      mode: 'count excludeSubtype filter generic kind untappedBasic',
    },
    sacrificeSelfIfNoCounters: {
      '': 'counter kind',
    },
    skipSelfNextUntap: {
      '': 'kind',
    },
    putGraveyardCardOnLibrary: {
      '': 'cardTypes kind may position target',
    },
    destroyNonlandEqualSourceCounters: {
      '': 'counter kind',
    },
    mayExileHandCardToUntapSelf: {
      '': 'kind',
    },
    drawAndLoseLifeEqualHandSize: {
      '': 'kind',
    },
    searchGateAndWinIfTenDifferent: {
      '': 'kind',
    },
    nextSpellCantBeCounteredThisTurn: {
      '': 'kind',
    },
    millAndReturnCreatureFromGraveyard: {
      '': 'kind millCount tapped',
    },
    createMapToken: {
      '': 'count kind',
    },
    exileTargetGraveyardCard: {
      '': 'kind target',
    },
    addManaUrzaTron: {
      '': 'bonusAmount kind requiredSubtypes',
    },
    addManaChosenColorEqualChosenTypeCount: {
      '': 'kind',
    },
    exileTopCardPlayUntilNextEndStep: {
      '': 'kind',
    },
    mayDiscardThenDraw: {
      '': 'count kind',
    },
    preventCombatDamageByTarget: {
      '': 'kind target',
    },
    lookAtTopOfTargetLibrary: {
      '': 'kind target',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    animateLandSpecial: unmapped<'animateLandSpecial'>('Animate', 'animateLandSpecial'),
    exileUpToCardsFromGraveyardsLinked: unmapped<'exileUpToCardsFromGraveyardsLinked'>(
      'ChangeZone',
      'exileUpToCardsFromGraveyardsLinked',
    ),
    sacrificeUnlessLandEntry: unmapped<'sacrificeUnlessLandEntry'>('Sacrifice', 'sacrificeUnlessLandEntry'),
    sacrificeSelfIfNoCounters: unmapped<'sacrificeSelfIfNoCounters'>(
      'Sacrifice',
      'sacrificeSelfIfNoCounters',
    ),
    skipSelfNextUntap: unmapped<'skipSelfNextUntap'>('Tap', 'skipSelfNextUntap'),
    putGraveyardCardOnLibrary: unmapped<'putGraveyardCardOnLibrary'>(
      'ChangeZone',
      'putGraveyardCardOnLibrary',
    ),
    destroyNonlandEqualSourceCounters: unmapped<'destroyNonlandEqualSourceCounters'>(
      'DestroyAll',
      'destroyNonlandEqualSourceCounters',
    ),
    mayExileHandCardToUntapSelf: unmapped<'mayExileHandCardToUntapSelf'>(
      'Untap',
      'mayExileHandCardToUntapSelf',
    ),
    drawAndLoseLifeEqualHandSize: unmapped<'drawAndLoseLifeEqualHandSize'>(
      'Draw',
      'drawAndLoseLifeEqualHandSize',
    ),
    searchGateAndWinIfTenDifferent: unmapped<'searchGateAndWinIfTenDifferent'>(
      'ChangeZone',
      'searchGateAndWinIfTenDifferent',
    ),
    nextSpellCantBeCounteredThisTurn: unmapped<'nextSpellCantBeCounteredThisTurn'>(
      'Effect',
      'nextSpellCantBeCounteredThisTurn',
    ),
    millAndReturnCreatureFromGraveyard: unmapped<'millAndReturnCreatureFromGraveyard'>(
      'Mill',
      'millAndReturnCreatureFromGraveyard',
    ),
    createMapToken: unmapped<'createMapToken'>('Token', 'createMapToken'),
    exileTargetGraveyardCard: unmapped<'exileTargetGraveyardCard'>('ChangeZone', 'exileTargetGraveyardCard'),
    addManaUrzaTron: unmapped<'addManaUrzaTron'>('Mana', 'addManaUrzaTron'),
    addManaChosenColorEqualChosenTypeCount: unmapped<'addManaChosenColorEqualChosenTypeCount'>(
      'Mana',
      'addManaChosenColorEqualChosenTypeCount',
    ),
    exileTopCardPlayUntilNextEndStep: unmapped<'exileTopCardPlayUntilNextEndStep'>(
      'Dig',
      'exileTopCardPlayUntilNextEndStep',
    ),
    mayDiscardThenDraw: unmapped<'mayDiscardThenDraw'>('Draw', 'mayDiscardThenDraw'),
    preventCombatDamageByTarget: unmapped<'preventCombatDamageByTarget'>(
      'PreventDamage',
      'preventCombatDamageByTarget',
    ),
    lookAtTopOfTargetLibrary: unmapped<'lookAtTopOfTargetLibrary'>('Dig', 'lookAtTopOfTargetLibrary'),
  },
} as const;
