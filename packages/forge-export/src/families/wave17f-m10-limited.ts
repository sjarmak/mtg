import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = {
  target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  'target.filter':
    'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
  'target.restriction': 'counter keyword kind power printedThatHas toughness',
} as const;

const unmapped = (kind: string, cardId: string, path: string) => ({
  ok: false as const,
  rejections: [rejection('UNMAPPED_EFFECT_KIND', cardId, path, `${kind} has no exact Forge mapping yet`)],
});

export const wave17fM10LimitedForge = {
  fields: {
    revealTopPlayFreeOrExile: { '': 'kind' },
    revealTopCreatureToBattlefieldOrMayBottom: { '': 'kind' },
    sacrificeSelfAtEndStepIfActivatedAtLeast: { '': 'atLeast kind' },
    destroyTargetAtNextEndStep: { '': 'kind target', ...TARGET_FIELDS },
    destroyOneOfTargetsAtRandom: {
      '': 'kind secondaryTarget target',
      ...TARGET_FIELDS,
      secondaryTarget: TARGET_FIELDS.target,
      'secondaryTarget.filter': TARGET_FIELDS['target.filter'],
      'secondaryTarget.restriction': TARGET_FIELDS['target.restriction'],
    },
    tapSubtypeDealDamageAndBacklash: { '': 'kind subtype target', ...TARGET_FIELDS },
    exileLibraryPutExiledOnTop: { '': 'kind maxCards' },
    eachOtherPlayerCopiesSpell: { '': 'kind' },
    shuffleOwnedPermanentsRevealToBattlefield: { '': 'kind' },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    revealTopPlayFreeOrExile: {
      api: 'DigUntil',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('revealTopPlayFreeOrExile', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'revealTopPlayFreeOrExile'>,
    revealTopCreatureToBattlefieldOrMayBottom: {
      api: 'DigUntil',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('revealTopCreatureToBattlefieldOrMayBottom', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'revealTopCreatureToBattlefieldOrMayBottom'>,
    sacrificeSelfAtEndStepIfActivatedAtLeast: {
      api: 'DelayedTrigger',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('sacrificeSelfAtEndStepIfActivatedAtLeast', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'sacrificeSelfAtEndStepIfActivatedAtLeast'>,
    destroyTargetAtNextEndStep: {
      api: 'DelayedTrigger',
      targets: ['thatCreature', 'targetCreature'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('destroyTargetAtNextEndStep', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'destroyTargetAtNextEndStep'>,
    destroyOneOfTargetsAtRandom: {
      api: 'Destroy',
      targets: ['targetPermanentYouControl', 'targetPermanent', 'targetCreature'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('destroyOneOfTargetsAtRandom', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'destroyOneOfTargetsAtRandom'>,
    tapSubtypeDealDamageAndBacklash: {
      api: 'TapAll',
      targets: ['targetCreature'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('tapSubtypeDealDamageAndBacklash', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'tapSubtypeDealDamageAndBacklash'>,
    exileLibraryPutExiledOnTop: {
      api: 'ChangeZoneAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('exileLibraryPutExiledOnTop', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'exileLibraryPutExiledOnTop'>,
    eachOtherPlayerCopiesSpell: {
      api: 'CopySpellAbility',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('eachOtherPlayerCopiesSpell', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'eachOtherPlayerCopiesSpell'>,
    shuffleOwnedPermanentsRevealToBattlefield: {
      api: 'ChangeZoneAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('shuffleOwnedPermanentsRevealToBattlefield', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'shuffleOwnedPermanentsRevealToBattlefield'>,
  },
} as const;
