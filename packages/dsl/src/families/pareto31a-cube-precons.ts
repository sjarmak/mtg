/**
 * Pareto 31A general CR-faithful effect family for Legacy Cube and Commander precons:
 * - Hand/library manipulation (`drawAndPutFromHandOnTopOfLibrary` — Brainstorm / Jace TMS,
 *   `lookAtTopOfTargetPlayersLibraryMayPutOnBottom` — Fateseal / Jace +2,
 *   `exileTargetPlayersLibraryAndShuffleHandIn` — Jace -12,
 *   `mayPutCardFromHandOnBottomThenDraw` — Fire Prophecy,
 *   `putTargetsOnTopOfOwnersLibraries` — Plow Under / Unexpectedly Absent,
 *   `exileTopAndPlayUntilEndOfNextTurn` — Escape to the Wilds / Showdown of the Skalds)
 * - Graveyard hate, reanimation & symmetric swaps (`targetPlayerExilesCardFromGraveyard` — Relic,
 *   `reanimateFromAnyGraveyardAndLoseLifeEqualToMv` — Reanimate,
 *   `eachPlayerReturnsCreatureFromGraveyardToBattlefield` — Exhume,
 *   `livingDeathSwapGraveyardsAndBattlefield` — Living Death,
 *   `eachPlayerMayPutCardFromHandOntoBattlefield` — Show and Tell,
 *   `putPermanentFromHandOrGraveyardOntoBattlefield` — Dakkon -6)
 * - Planeswalker & emblem mechanics (`grantCastSorceriesAsThoughFlashUntilNextTurn` — Teferi +1,
 *   `destroyAllPermanentsTargetPlayerControls` — Ajani -7,
 *   `eachOpponentGetsUpkeepDamageEmblem` — Chandra Awakened Inferno +2,
 *   `dealDamageExileIfDiesThisTurn` — Chandra -X / exile burn,
 *   `putLoyaltyCounterOnEachMatchingPlaneswalker` — Chandra Acolyte 0,
 *   `createHastySacEndStepTokens` — Chandra Acolyte 0,
 *   `castTargetInstantOrSorceryFromGraveyardExileInstead` — Chandra Acolyte -2,
 *   `createEndStepDynamicZombieEmblem` — Liliana Last Hope -7,
 *   `createSpellTargetStealEmblem` — Dack Fayden -6,
 *   `searchLibraryPutOntoBattlefieldHasteReturnToHandEndStep` — Nahiri -8,
 *   `maySacrificeMatchingIfYouDoDestroyTarget` — Daretti -1 / Grist -2,
 *   `createMultipleTokenCopiesOfTargetArtifactOrGraveyardArtifact` — Daretti -6,
 *   `turnTargetIntoBaseCreatureLosingAbilities` — Oko +1,
 *   `animateLandWithCountersAndKeywordsPermanently` — Nissa +1,
 *   `createLandsIndestructibleEmblemAndSearchSubtypesTapped` — Nissa -8,
 *   `createCombatDamageLifeFloorEmblem` — Lolth -8,
 *   `artifactBecomesCopyOfAnotherControlledUntilEot` — Saheeli -2)
 * - High-leverage cube & precon spells/triggers/equipment
 *   (`putFromHandOntoBattlefieldWithHasteAndDelayedLeave` — Sneak Attack / Ilharg,
 *   `targetPlayerCreatesToken` — Prismari Command,
 *   `exileNonlandAndOtherPlayersCreateTokenCopy` — Fractured Identity,
 *   `destroyAllExceptCommanders` — Slash the Ranks,
 *   `swordBlinkAndRampBasicLand` — Sword of Hearth and Home,
 *   `exileTargetAndControllerGainsLifeEqualToPower` — Solitude,
 *   `targetPlayerDrawsAndDiscardsEnhancedIfMainPhase` — Careful Consideration,
 *   `exileTargetAndOptionalSecondIfMainPhase` — Return to Dust,
 *   `dealDamageEnhancedIfDelirium` — Unholy Heat,
 *   `drawEqualToGreatestPowerNonSubtype` — Return of the Wildspeaker,
 *   `eachOtherPlayerSacrificesAndCreateTokensPerSacrificed` — Syphon Flesh,
 *   `monarchUpkeepPutLandOrCreatureFromHand` — Court of Bounty,
 *   `banefireVariableDamage` — Banefire,
 *   `nonSubtypeCreaturesGainIndestructibleUntilNextTurn` — Emeria's Call,
 *   `createTokenWithHasteAttacksIfAble` — Legion Warboss)
 */
import { z } from 'zod';
import { TargetFilterSchema, TargetSpecSchema } from '../targets';
import { numberWord, withArticle } from '../text-util';
import { COLOR_WORDS, ColorSchema, KEYWORD_PRINT_NAMES, KeywordSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const SimpleTokenSchema = z.strictObject({
  name: z.string().min(1).max(40),
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(3),
  artifact: z.literal(true).optional(),
  predefined: z.enum(['Treasure', 'Food', 'Clue']).optional(),
});

function renderSimpleTokenPhrase(spec: z.infer<typeof SimpleTokenSchema>, plural: boolean): string {
  if (spec.predefined !== undefined) {
    return plural ? `${spec.predefined} tokens` : `a ${spec.predefined} token`;
  }
  const colorText =
    spec.colors.length === 0 ? 'colorless' : spec.colors.map((c) => COLOR_WORDS[c]).join(' and ');
  const artText = spec.artifact === true ? ' artifact' : '';
  const kwText =
    spec.keywords.length === 0
      ? ''
      : ` with ${spec.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`;
  const noun = plural ? 'tokens' : 'token';
  const body = `${String(spec.power)}/${String(spec.toughness)} ${colorText} ${spec.subtypes.join(' ')}${artText} creature ${noun}${kwText}`;
  return plural ? body : `a ${body}`;
}

export const pareto31aCubePreconsFamily = [
  // 1. Brainstorm / Jace TMS 0: Draw N cards, then put M cards from your hand on top of your library in any order.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawAndPutFromHandOnTopOfLibrary'),
      drawCount: z.int().min(1).max(10),
      putCount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Draw ${numberWord(effect.drawCount)} ${effect.drawCount === 1 ? 'card' : 'cards'}, then put ${numberWord(effect.putCount)} ${effect.putCount === 1 ? 'card' : 'cards'} from your hand on top of your library in any order.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 2. Fateseal 1 (Jace TMS +2): Look at the top card of target player's library; may put on bottom.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookAtTopOfTargetPlayersLibraryMayPutOnBottom'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Look at the top card of ${ctx.who(effect.target)}'s library. You may put that card on the bottom of that player's library.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 3. Jace TMS -12: Exile all cards from target player's library, then that player shuffles their hand into their library.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTargetPlayersLibraryAndShuffleHandIn'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Exile all cards from target player's library, then that player shuffles their hand into their library.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 4. Relic of Progenitus ability 1: Target player exiles a card from their graveyard.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetPlayerExilesCardFromGraveyard'),
      target: TargetSpecSchema,
      count: z.int().min(1).max(10).optional(),
    }),
    render: (effect) => {
      const n = effect.count ?? 1;
      return `Target player exiles ${n === 1 ? 'a card' : `${numberWord(n)} cards`} from their graveyard.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 5. Ajani Vengeant -7: Destroy all lands (or matching permanents) target player controls.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllPermanentsTargetPlayerControls'),
      target: TargetSpecSchema,
      filter: TargetFilterSchema,
    }),
    render: (effect) => {
      const noun = effect.filter.cardTypes?.length === 1 ? `${effect.filter.cardTypes[0]!}s` : 'permanents';
      return `Destroy all ${noun} target player controls.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 6. Teferi, Time Raveler +1: Until your next turn, you may cast sorcery spells as though they had flash.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantCastSorceriesAsThoughFlashUntilNextTurn'),
    }),
    render: () => 'Until your next turn, you may cast sorcery spells as though they had flash.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 7. Sneak Attack / Ilharg / Through the Breach: Put a creature card from hand onto battlefield with haste, sac/return at next end step.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putFromHandOntoBattlefieldWithHasteAndDelayedLeave'),
      delayedAction: z.enum(['sacrifice', 'returnToHand']),
      tappedAndAttacking: z.literal(true).optional(),
      optional: z.literal(true).optional(),
    }),
    render: (effect) => {
      const lead = effect.optional === true ? 'You may put' : 'Put';
      if (effect.tappedAndAttacking === true) {
        const tail =
          effect.delayedAction === 'returnToHand'
            ? 'Return that creature to your hand at the beginning of the next end step.'
            : 'Sacrifice that creature at the beginning of the next end step.';
        return `${lead} a creature card from your hand onto the battlefield tapped and attacking. ${tail}`;
      }
      const tail =
        effect.delayedAction === 'returnToHand'
          ? 'Return that creature to your hand at the beginning of the next end step.'
          : 'Sacrifice the creature at the beginning of the next end step.';
      return `${lead} a creature card from your hand onto the battlefield. That creature gains haste. ${tail}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 8. Reanimate: Put target creature card from a graveyard onto the battlefield under your control. You lose life equal to its MV.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('reanimateFromAnyGraveyardAndLoseLifeEqualToMv'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Put target creature card from a graveyard onto the battlefield under your control. You lose life equal to that card's mana value.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard', 'targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 9. Exhume: Each player puts a creature card from their graveyard onto the battlefield.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachPlayerReturnsCreatureFromGraveyardToBattlefield'),
    }),
    render: () => 'Each player puts a creature card from their graveyard onto the battlefield.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 10. Living Death: Each player exiles all creature cards from their graveyard, sacrifices all creatures, puts exiled onto battlefield.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('livingDeathSwapGraveyardsAndBattlefield'),
    }),
    render: () =>
      'Each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they exiled this way onto the battlefield.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 11. Show and Tell: Each player may put an artifact, creature, enchantment, or land card from hand onto battlefield.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachPlayerMayPutCardFromHandOntoBattlefield'),
      cardTypes: z
        .array(z.enum(['artifact', 'creature', 'enchantment', 'land']))
        .min(1)
        .max(4),
    }),
    render: () =>
      'Each player may put an artifact, creature, enchantment, or land card from their hand onto the battlefield.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 12. Prismari Command: Target player creates N tokens (e.g. Treasure).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetPlayerCreatesToken'),
      target: TargetSpecSchema,
      token: SimpleTokenSchema,
      count: z.int().min(1).max(10),
    }),
    render: (effect) => {
      const phrase =
        effect.count === 1
          ? renderSimpleTokenPhrase(effect.token, false)
          : `${numberWord(effect.count)} ${renderSimpleTokenPhrase(effect.token, true)}`;
      return `Target player creates ${phrase}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 13. Plow Under / Unexpectedly Absent: Put target(s) on top of (or beneath top X of) their owners' libraries.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putTargetsOnTopOfOwnersLibraries'),
      target: TargetSpecSchema,
      beneathTopX: z.literal(true).optional(),
    }),
    render: (effect) => {
      if (effect.beneathTopX === true) {
        return "Put target nonland permanent into its owner's library just beneath the top X cards of that library.";
      }
      const count = effect.target.count ?? 1;
      if (count === 2) return "Put two target lands on top of their owners' libraries.";
      return "Put target permanent on top of its owner's library.";
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetCreature'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'harmful', targetScoring: 'exile' },
  }),

  // 14. Escape to the Wilds / Showdown of the Skalds: Exile top N cards; play them until end of your next turn.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopAndPlayUntilEndOfNextTurn'),
      count: z.int().min(1).max(10),
      untilEndOfNextTurnLead: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.untilEndOfNextTurnLead === true
        ? `Exile the top ${numberWord(effect.count)} cards of your library. Until the end of your next turn, you may play those cards.`
        : `Exile the top ${numberWord(effect.count)} cards of your library. You may play cards exiled this way until the end of your next turn.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 15. Fractured Identity: Exile target nonland permanent. Each player other than its controller creates a token copy.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileNonlandAndOtherPlayersCreateTokenCopy'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Exile target nonland permanent. Each player other than its controller creates a token that's a copy of it.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'exile' },
  }),

  // 16. Slash the Ranks: Destroy all creatures and planeswalkers except for commanders.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllExceptCommanders'),
      cardTypes: z
        .array(z.enum(['creature', 'planeswalker', 'artifact', 'enchantment']))
        .min(1)
        .max(4),
    }),
    render: (effect) =>
      `Destroy all ${effect.cardTypes.map((t) => `${t}s`).join(' and ')} except for commanders.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 17. Fire Prophecy: You may put a card from your hand on the bottom of your library. If you do, draw a card.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayPutCardFromHandOnBottomThenDraw'),
      count: z.int().min(1).max(5).optional(),
    }),
    render: () => 'You may put a card from your hand on the bottom of your library. If you do, draw a card.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 18. Chandra, Awakened Inferno +2: Each opponent gets an upkeep damage emblem.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentGetsUpkeepDamageEmblem'),
      amount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Each opponent gets an emblem with "At the beginning of your upkeep, this emblem deals ${String(effect.amount)} damage to you."`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 19. Chandra, Awakened Inferno -X / exile burn: Deal N or X damage to target; if permanent dealt damage would die this turn, exile it instead.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageExileIfDiesThisTurn'),
      amount: z.union([z.int().min(1).max(20), z.literal('chosenX')]),
      target: TargetSpecSchema,
      sourceName: z.string().min(1).max(40).optional(),
    }),
    render: (effect, ctx) => {
      const amt = effect.amount === 'chosenX' ? 'X' : String(effect.amount);
      const src = effect.sourceName ?? 'This spell';
      return `${src} deals ${amt} damage to ${ctx.who(effect.target)}. If a permanent dealt damage this way would die this turn, exile it instead.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget', 'targetCreature', 'targetPermanent', 'targetPlayerOrPlaneswalker'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  // 20. Chandra, Acolyte of Flame 0: Put a loyalty counter on each (colored) planeswalker you control.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putLoyaltyCounterOnEachMatchingPlaneswalker'),
      color: ColorSchema.optional(),
      count: z.int().min(1).max(5),
    }),
    render: (effect) => {
      const col = effect.color !== undefined ? `${COLOR_WORDS[effect.color]} ` : '';
      const cnt = effect.count === 1 ? 'a loyalty counter' : `${numberWord(effect.count)} loyalty counters`;
      return `Put ${cnt} on each ${col}planeswalker you control.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 21. Chandra, Acolyte of Flame 0: Create N tokens with haste, sacrifice them at next end step.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createHastySacEndStepTokens'),
      count: z.int().min(1).max(10),
      token: SimpleTokenSchema,
    }),
    render: (effect) => {
      const phrase =
        effect.count === 1
          ? renderSimpleTokenPhrase(effect.token, false)
          : `${numberWord(effect.count)} ${renderSimpleTokenPhrase(effect.token, true)}`;
      const pron = effect.count === 1 ? 'It gains' : 'They gain';
      const obj = effect.count === 1 ? 'it' : 'them';
      return `Create ${phrase}. ${pron} haste. Sacrifice ${obj} at the beginning of the next end step.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 22. Chandra, Acolyte of Flame -2: Cast target instant/sorcery MV<=N from graveyard; exile instead.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('castTargetInstantOrSorceryFromGraveyardExileInstead'),
      maxManaValue: z.int().min(1).max(10),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `You may cast target instant or sorcery card with mana value ${String(effect.maxManaValue)} or less from your graveyard. If that spell would be put into your graveyard, exile it instead.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 23. Liliana, the Last Hope -7: End-step Zombie emblem.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createEndStepDynamicZombieEmblem'),
      baseCount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `You get an emblem with "At the beginning of your end step, create X 2/2 black Zombie creature tokens, where X is ${numberWord(effect.baseCount)} plus the number of Zombies you control."`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 24. Dack Fayden -6: Emblem stealing permanents targeted by your spells.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createSpellTargetStealEmblem'),
    }),
    render: () =>
      'You get an emblem with "Whenever you cast a spell that targets one or more permanents, gain control of those permanents."',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 25. Nahiri, the Harbinger -8: Search artifact or creature onto battlefield with haste, return to hand at next end step.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('searchLibraryPutOntoBattlefieldHasteReturnToHandEndStep'),
      cardTypes: z
        .array(z.enum(['artifact', 'creature']))
        .min(1)
        .max(2),
    }),
    render: (effect) => {
      const types = effect.cardTypes.join(' or ');
      return `Search your library for ${withArticle(types)} card, put it onto the battlefield, then shuffle. It gains haste. Return it to your hand at the beginning of the next end step.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 26. Daretti -1 / Grist -2: You may sacrifice a matching permanent. If/When you do, destroy target.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('maySacrificeMatchingIfYouDoDestroyTarget'),
      sacrificeType: z.enum(['artifact', 'creature']),
      target: TargetSpecSchema,
      reflexiveWhen: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const conn = effect.reflexiveWhen === true ? 'When you do' : 'If you do';
      return `You may sacrifice ${withArticle(effect.sacrificeType)}. ${conn}, destroy ${ctx.who(effect.target)}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetCreature', 'targetArtifactOrEnchantment'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'exile' },
  }),

  // 27. Daretti -6: Choose target artifact card in a graveyard or artifact on the battlefield. Create N token copies.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createMultipleTokenCopiesOfTargetArtifactOrGraveyardArtifact'),
      count: z.int().min(1).max(6),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Choose target artifact card in a graveyard or artifact on the battlefield. Create ${numberWord(effect.count)} tokens that are copies of it.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetCardInAGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 28. Oko, Thief of Crowns +1: Target loses all abilities and becomes a color Subtype creature with base P/T.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('turnTargetIntoBaseCreatureLosingAbilities'),
      target: TargetSpecSchema,
      power: z.int().min(0).max(20),
      toughness: z.int().min(1).max(20),
      color: ColorSchema,
      subtype: z.string().regex(SUBTYPE_PATTERN),
    }),
    render: (effect, ctx) =>
      `${ctx.who(effect.target)[0]!.toUpperCase()}${ctx.who(effect.target).slice(1)} loses all abilities and becomes a ${COLOR_WORDS[effect.color]} ${effect.subtype} creature with base power and toughness ${String(effect.power)}/${String(effect.toughness)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetCreature'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'harmful', targetScoring: 'exile' },
  }),

  // 29. Dakkon -6: You may put an artifact/creature card from your hand or graveyard onto the battlefield.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putPermanentFromHandOrGraveyardOntoBattlefield'),
      cardType: z.enum(['artifact', 'creature']),
    }),
    render: (effect) =>
      `You may put ${withArticle(effect.cardType)} card from your hand or graveyard onto the battlefield.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 30. Sword of Hearth and Home: Blink owned creature + search basic land onto battlefield under your control.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('swordBlinkAndRampBasicLand'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Exile up to one target creature you own, then search your library for a basic land card. Put both cards onto the battlefield under your control, then shuffle.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouOwn', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 31. Solitude ETB: Exile up to one other target creature. Its controller gains life equal to its power.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTargetAndControllerGainsLifeEqualToPower'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => `Exile ${ctx.who(effect.target)}. Its controller gains life equal to its power.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'exile' },
  }),

  // 32. Careful Consideration: Target player draws N, discards M (or M2 if cast during your main phase).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetPlayerDrawsAndDiscardsEnhancedIfMainPhase'),
      drawCount: z.int().min(1).max(10),
      discardCount: z.int().min(1).max(10),
      mainPhaseDiscardCount: z.int().min(0).max(10),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Target player draws ${numberWord(effect.drawCount)} cards, then discards ${numberWord(effect.discardCount)} cards. If you cast this spell during your main phase, instead that player draws ${numberWord(effect.drawCount)} cards, then discards ${numberWord(effect.mainPhaseDiscardCount)} cards.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 33. Return to Dust: Exile target artifact or enchantment; if cast during your main phase, may exile up to one other.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTargetAndOptionalSecondIfMainPhase'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Exile target artifact or enchantment. If you cast this spell during your main phase, you may exile up to one other target artifact or enchantment.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetArtifactOrEnchantment'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'exile' },
  }),

  // 34. Unholy Heat (Delirium): Deal N damage (or M instead if delirium).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageEnhancedIfDelirium'),
      amount: z.int().min(1).max(20),
      enhancedAmount: z.int().min(1).max(20),
      target: TargetSpecSchema,
      sourceName: z.string().min(1).max(40),
    }),
    render: (effect, ctx) =>
      `${effect.sourceName} deals ${String(effect.amount)} damage to ${ctx.who(effect.target)}.\nDelirium — ${effect.sourceName} deals ${String(effect.enhancedAmount)} damage instead if there are four or more card types among cards in your graveyard.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget', 'targetCreature', 'targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  // 35. Nissa, Who Shakes the World +1: Put N +1/+1 counters on up to one target noncreature land you control, untap it, animate permanently.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('animateLandWithCountersAndKeywordsPermanently'),
      counters: z.int().min(1).max(10),
      subtype: z.string().regex(SUBTYPE_PATTERN),
      keywords: z.array(KeywordSchema).min(1).max(3),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Put ${numberWord(effect.counters)} +1/+1 counters on up to one target noncreature land you control. Untap it. It becomes a 0/0 ${effect.subtype} creature with ${effect.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')} that's still a land.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl', 'targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 36. Nissa, Who Shakes the World -8: Lands indestructible emblem + search any number of subtype lands tapped.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createLandsIndestructibleEmblemAndSearchSubtypesTapped'),
      subtype: z.string().regex(SUBTYPE_PATTERN),
    }),
    render: (effect) =>
      `You get an emblem with "Lands you control have indestructible." Search your library for any number of ${effect.subtype} cards, put them onto the battlefield tapped, then shuffle.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 37. Lolth, Spider Queen -8: Combat damage life-loss floor emblem.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createCombatDamageLifeFloorEmblem'),
      floor: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `You get an emblem with "Whenever an opponent is dealt combat damage by one or more creatures you control, if that player lost less than ${String(effect.floor)} life this turn, they lose life equal to the difference."`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 38. Saheeli, Sublime Artificer -2: Target artifact you control becomes copy of another artifact or creature you control until EOT, still artifact.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('artifactBecomesCopyOfAnotherControlledUntilEot'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Target artifact you control becomes a copy of another target artifact or creature you control until end of turn, except it's an artifact in addition to its other types.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetArtifactYouControl', 'targetPermanentYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 39. Return of the Wildspeaker (mode 1): Draw cards equal to the greatest power among non-<Subtype> creatures you control.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawEqualToGreatestPowerNonSubtype'),
      excludedSubtype: z.string().regex(SUBTYPE_PATTERN),
    }),
    render: (effect) =>
      `Draw cards equal to the greatest power among non-${effect.excludedSubtype} creatures you control.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 40. Syphon Flesh: Each other player sacrifices a creature; create a token for each creature sacrificed this way.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOtherPlayerSacrificesAndCreateTokensPerSacrificed'),
      token: SimpleTokenSchema,
    }),
    render: (effect) =>
      `Each other player sacrifices a creature of their choice. You create ${renderSimpleTokenPhrase(effect.token, false)} for each creature sacrificed this way.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // 41. Court of Bounty: Put a land (or creature/land if monarch) from hand onto battlefield.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('monarchUpkeepPutLandOrCreatureFromHand'),
    }),
    render: () =>
      "You may put a land card from your hand onto the battlefield. If you're the monarch, instead you may put a creature or land card from your hand onto the battlefield.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 42. Banefire: Deals X damage to any target. If X >= threshold, can't be countered and damage can't be prevented.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('banefireVariableDamage'),
      threshold: z.int().min(1).max(20),
      target: TargetSpecSchema,
      sourceName: z.string().min(1).max(40),
    }),
    render: (effect, ctx) =>
      `${effect.sourceName} deals X damage to ${ctx.who(effect.target)}.\nIf X is ${String(effect.threshold)} or more, this spell can't be countered and the damage can't be prevented.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget', 'targetCreature', 'targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  // 43. Emeria's Call: Non-<Subtype> creatures you control gain indestructible until your next turn.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('nonSubtypeCreaturesGainIndestructibleUntilNextTurn'),
      excludedSubtype: z.string().regex(SUBTYPE_PATTERN),
    }),
    render: (effect) =>
      `Non-${effect.excludedSubtype} creatures you control gain indestructible until your next turn.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 44. Legion Warboss: Create a token that gains haste until EOT and attacks this combat if able.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokenWithHasteAttacksIfAble'),
      token: SimpleTokenSchema,
    }),
    render: (effect) =>
      `Create ${renderSimpleTokenPhrase(effect.token, false)}. That token gains haste until end of turn and attacks this combat if able.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 45. Liliana, the Last Hope -2: Mill N cards, then you may return a creature card from your graveyard to your hand.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('millAndMayReturnCreatureFromGraveyardToHand'),
      count: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Mill ${numberWord(effect.count)} ${effect.count === 1 ? 'card' : 'cards'}, then you may return a creature card from your graveyard to your hand.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 46. Nahiri, the Harbinger -2: Exile target enchantment, tapped artifact, or tapped creature.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileEnchantmentOrTappedArtifactOrCreature'),
      target: TargetSpecSchema,
    }),
    render: () => 'Exile target enchantment, tapped artifact, or tapped creature.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'exile' },
  }),

  // 47. Oko, Thief of Crowns -5: Exchange control of target artifact or creature you control and target opponent creature with power <= N.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exchangeControlOfOwnPermanentAndOpponentSmallCreature'),
      maxPower: z.int().min(1).max(10),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Exchange control of target artifact or creature you control and target creature an opponent controls with power ${String(effect.maxPower)} or less.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'control' },
  }),

  // 48. Ilharg / WAR God-Eternals: Put departed source into owner's library third from the top.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putDepartedSourceIntoOwnerLibraryThirdFromTop'),
    }),
    render: () => "You may put it into its owner's library third from the top.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 49. Allosaurus Shepherd: Until EOT, each <Subtype> creature you control has base P/T and becomes <AddedSubtype> in addition.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('setSubtypeCreaturesBasePtAndAddSubtypeUntilEot'),
      subtype: z.string().regex(SUBTYPE_PATTERN),
      addedSubtype: z.string().regex(SUBTYPE_PATTERN),
      power: z.int().min(1).max(20),
      toughness: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Until end of turn, each ${effect.subtype} creature you control has base power and toughness ${String(effect.power)}/${String(effect.toughness)} and becomes a ${effect.addedSubtype} in addition to its other creature types.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 50. Earthshaker Giant: Other creatures you control get +P/+T and gain <keyword> until EOT.
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpOtherControlledCreaturesAndGrantKeywordUntilEot'),
      power: z.int().min(0).max(20),
      toughness: z.int().min(0).max(20),
      keyword: KeywordSchema,
    }),
    render: (effect) =>
      `Other creatures you control get +${String(effect.power)}/+${String(effect.toughness)} and gain ${KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
