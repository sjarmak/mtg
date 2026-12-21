/** General effect primitives introduced by Wave 19B (New Phyrexia Limited closure). */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { CardKindSchema, ManaColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

function numberWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

const noParams = () => [];

export const wave19bNphLimitedFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantProtectionFromArtifactOrChosenColorUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: (_effect, ctx) =>
      `${ctx.who(_effect.target).replace(/^t/u, 'T')} you control gains protection from artifacts or from the color of your choice until end of turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'grantKeyword' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnEquipmentFromGraveyardMayAttachToSelf'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'you may return target Equipment card from your graveyard to the battlefield. If you do, you may attach it to this creature.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'reanimate' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToBlockedCreaturesThisCombat'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) => `it deals ${effect.amount} damage to each creature it blocked this combat.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('permanentsEnterTappedThisTurn'),
    }),
    render: () => 'Permanents enter tapped this turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('becomesArtifactInAdditionUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: () => 'Target permanent becomes an artifact in addition to its other types until end of turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'animate' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('creaturesGainBounceOnDamageToOpponentUntilEndOfTurn'),
    }),
    render: () =>
      'Until end of turn, creatures you control gain "Whenever this creature deals damage to an opponent, you may return target creature that player controls to its owner\'s hand."',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'grantKeyword' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('castOpponentGraveyardInstantOrSorceryFree'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "you may cast target instant or sorcery card from an opponent's graveyard without paying its mana cost.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInOpponentsGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'reanimate' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookAtTopXPutOneHandRestBottom'),
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Look at the top X cards of your library, where X is the number of ${effect.counter} counters on this artifact. Put one of those cards into your hand and the rest on the bottom of your library in any order.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookAtTopTwoOpponentMayExileOneRestTop'),
    }),
    render: () =>
      'you may look at the top two cards of that library. You may exile one of those cards. Then put the rest on top of that library in any order.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileCardFromHandLinked'),
      target: TargetSpecSchema,
    }),
    render: () => 'Target player exiles a card from their hand.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'discard' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('restartGameLeavingLinkedExile'),
      printedShortName: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const name =
        effect.printedShortName === true ? (ctx.cardName.split(' ')[0] ?? ctx.cardName) : ctx.cardName;
      return `Restart the game, leaving in exile all non-Aura permanent cards exiled with ${name}. Then put those cards onto the battlefield under your control.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchOpponentLibraryPutIntoGraveyard'),
      target: TargetSpecSchema,
      cardType: CardKindSchema,
      upTo: z.int().min(1).max(6),
    }),
    render: (effect) =>
      `Search target opponent's library for up to ${numberWord(effect.upTo)} ${effect.cardType} cards and put them into their graveyard. Then that player shuffles.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'mill' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchOpponentLibraryExileFaceDownPlayable'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Search target opponent's library for a card and exile it face down. Then that player shuffles. You may play that card for as long as it remains exiled.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'exile' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileMatchingNameFromOwnerZones'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Choose target card in a graveyard other than a basic land card. Search its owner's graveyard, hand, and library for any number of cards with the same name as that card and exile them. Then that player shuffles.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'graveyardExile' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryBySacrificedManaValuePlusOne'),
    }),
    render: () =>
      "Search your library for a creature card with mana value equal to 1 plus the sacrificed creature's mana value, put that card onto the battlefield, then shuffle.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryPutOnTopAfterShuffle'),
      cardType: CardKindSchema,
    }),
    render: (effect) =>
      `Search your library for a ${effect.cardType} card, reveal it, then shuffle and put that card on top.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putOnBottomOfOwnersLibrary'),
      target: TargetSpecSchema,
    }),
    render: (_effect, ctx) => `Put ${ctx.who(_effect.target)} on the bottom of its owner's library.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'bounce' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopCardLandToBattlefieldOrCastFree'),
    }),
    render: () =>
      "that player exiles the top card of their library. If it's a land card, the player puts it onto the battlefield. Otherwise, the player casts it without paying its mana cost if able.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaMatchingTappedLand'),
    }),
    render: () => 'add one mana of any type that land produced.',
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaOfChosenColor'),
    }),
    render: () => 'add an additional one mana of that color.',
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaSpendOnlyCardTypes'),
      produces: z.array(ManaColorSchema).min(1).max(7),
      cardTypes: z.array(CardKindSchema).min(1).max(4),
    }),
    render: (effect) => {
      const pips = effect.produces.map((c) => `{${c}}`).join('');
      const types = effect.cardTypes.join(' or ');
      return `Add ${pips}. Spend this mana only to cast ${types} spells.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('nonartifactCreaturesCantBlockThisTurn'),
    }),
    render: () => "Nonartifact creatures can't block this turn.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'unblockable' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('removeUpToXCountersAndPumpSelf'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Remove up to X counters from target permanent. For each counter removed this way, this creature gets +1/+0 until end of turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'removeCounters' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('removeUpToNCountersFromNoncreatureArtifact'),
      counter: CounterKindSchema,
      max: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Remove up to ${numberWord(effect.max)} ${effect.counter} counters from target noncreature artifact.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'removeCounters' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapCreatureAndExileIfMetalcraft'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Tap target creature.\nMetalcraft — If you control three or more artifacts, exile that creature.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'tap' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnCreatureWithManaValueXHasteExileEndStep'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Return target creature card with mana value X from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'reanimate' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeEnchantedPermanent'),
    }),
    render: () => "enchanted creature's controller sacrifices it",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'sacrifice' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('enchantedPermanentDealsDamageToOwner'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) => `enchanted creature deals ${effect.amount} damage to its owner.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('thatLandDoesNotUntapNextStep'),
    }),
    render: () => "that land doesn't untap during its controller's next untap step.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('counterTriggeringSpellUnlessPays'),
      generic: z.int().min(1).max(10),
    }),
    render: (effect) => `counter it unless that player pays {${effect.generic}}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'counterSpell' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggeringPlayerLosesLifeUnlessPays'),
      amount: z.int().min(1).max(20),
      generic: z.int().min(1).max(10),
    }),
    render: (effect) => `that player loses ${effect.amount} life unless they pay {${effect.generic}}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'loseLife' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificePermanentsEqualToTriggeringDamage'),
    }),
    render: () => "that source's controller sacrifices that many permanents of their choice.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'sacrifice' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookAtTargetPlayerHand'),
      target: TargetSpecSchema,
    }),
    render: () => "Look at target player's hand.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyTargetPermanentControllerLosesLife'),
      target: TargetSpecSchema,
      lifeLoss: z.int().min(1).max(10),
    }),
    render: (effect, ctx) =>
      `Destroy ${ctx.who(effect.target)}. Its controller loses ${effect.lifeLoss} life.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyTargetCreatureTriggeringPlayerControls'),
      target: TargetSpecSchema,
    }),
    render: () => 'destroy target creature that player controls.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggeringPlayerDiscardsPerPoison'),
    }),
    render: () => 'that player discards a card for each poison counter they have.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'discard' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToTriggeringPlayer'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) => `this creature deals ${effect.amount} damage to that player.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaForEachSourceCounter'),
      produces: ManaColorSchema,
      counter: CounterKindSchema,
    }),
    render: (effect) => `Add {${effect.produces}} for each ${effect.counter} counter on this artifact.`,
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageEqualToSourceCounters'),
      counter: CounterKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `It deals damage equal to the number of ${effect.counter} counters on it to any target.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('discardPerSourceCounter'),
      counter: CounterKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) => `Target player discards a card for each ${effect.counter} counter on this artifact.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'discard' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createMyrTokensPerSourceCounter'),
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Create a 1/1 colorless Phyrexian Myr artifact creature token for each ${effect.counter} counter on this artifact.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'token' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggeringPlayerMillsEqualToLifeLost'),
    }),
    render: () => 'that player mills that many cards.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'mill' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageEqualToTriggeringSpellManaValue'),
      target: TargetSpecSchema,
    }),
    render: () => "this artifact deals damage equal to that spell's mana value to any target.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetPlayerLosesLifeEqualToSourcePower'),
      target: TargetSpecSchema,
    }),
    render: () => 'Target player loses life equal to its power.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'loseLife' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('gainLifeEqualToCreaturesPlusArtifacts'),
    }),
    render: () =>
      'You gain life equal to the number of creatures on the battlefield plus the number of artifacts on the battlefield.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'gainLife' },
  }),
] as const;
