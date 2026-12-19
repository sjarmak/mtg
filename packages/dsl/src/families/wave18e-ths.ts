import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { BasicLandTypeSchema, COLOR_WORDS, ColorSchema } from '../vocabulary';
import { capitalize, numberWord } from '../text-util';
import { defineEffectKind } from './family';

/**
 * General, CR-faithful Theros-block effect primitives declared as self-contained
 * families (none of these enter any model-facing schema).
 */
export const wave18eThsFamily = [
  defineEffectKind({
    schema: z.strictObject({ kind: z.literal('preventCombatDamageToPlayers') }),
    render: () => 'Prevent all combat damage that would be dealt to players this turn.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventNextCombatDamageToYou'),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Prevent the next ${String(effect.amount)} combat damage that would be dealt to you this turn.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('creaturesAttackThisTurnIfAble'),
      players: z.enum(['opponents']),
    }),
    render: () => 'Creatures your opponents control attack this turn if able.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnCreatureFromGraveyardHasteExile'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Return ${ctx.who(effect.target)} to the battlefield. It gains haste. Exile it at the beginning of the next end step. If it would leave the battlefield, exile it instead of putting it anywhere else.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putTargetGraveyardCardsOnBottomOfLibrary'),
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const count = 'count' in effect.target ? effect.target.count : undefined;
      if (count !== undefined && count > 1) {
        return `Put up to ${numberWord(count)} target cards from your graveyard on the bottom of your library in any order.`;
      }
      return 'Put target card from your graveyard on the bottom of your library.';
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaDevotionChosenColor'),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Choose a color. Add an amount of mana of that color equal to your devotion to that color.${
        effect.printedReminder === true
          ? ' (Your devotion to a color is the number of mana symbols of that color in the mana costs of permanents you control.)'
          : ''
      }`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { mana: true },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealHandDevotionChooseDiscard'),
      target: TargetSpecSchema,
      color: ColorSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const word = COLOR_WORDS[effect.color];
      const reminder =
        effect.printedReminder === true
          ? ` (Each {${effect.color}} in the mana costs of permanents you control counts toward your devotion to ${word}.)`
          : '';
      return `${capitalize(ctx.who(effect.target))} reveals a number of cards from their hand equal to your devotion to ${word}. You choose one of them. That player discards that card.${reminder}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapBlockedByAtEndOfCombat'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "At this turn's next end of combat, tap each creature that was blocked by one of those creatures this turn and it doesn't untap during its controller's next untap step.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['thatCreature', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantTriggeredAbilityUntilEndOfTurn'),
      target: TargetSpecSchema,
      trigger: z.literal('combatDamageToPlayerDrawCard'),
    }),
    render: (effect, ctx) =>
      `Until end of turn, ${ctx.who(effect.target)} each gain "Whenever this creature deals combat damage to a player, draw a card."`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('becomeBasicLandType'),
      target: TargetSpecSchema,
      landType: BasicLandTypeSchema,
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} becomes ${effect.landType === 'Island' ? 'an' : 'a'} ${effect.landType} in addition to its other types.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('becomeCopyOfTargetCreature'),
      target: TargetSpecSchema,
      optional: z.literal(true).optional(),
    }),
    render: (effect, ctx) =>
      effect.optional === true
        ? `you may have this creature become a copy of ${ctx.who(effect.target)}, except it has this ability.`
        : `This creature becomes a copy of ${ctx.who(effect.target)}, except it has this ability.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({ kind: z.literal('dealDamageToEachOpponentEqualToHandSize') }),
    render: () =>
      "This creature deals damage to each opponent equal to the number of cards in that player's hand.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTargetAndControllerDraws'),
      target: TargetSpecSchema,
      count: z.int().min(1).max(6),
    }),
    render: (effect, ctx) =>
      `Exile ${ctx.who(effect.target)}. Its controller draws ${numberWord(effect.count)} ${effect.count === 1 ? 'card' : 'cards'}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('giveControlToOpponent'),
      target: TargetSpecSchema,
    }),
    render: () => 'an opponent gains control of it.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['selfPermanent', 'selfCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({ kind: z.literal('exileTopLibraryFaceDownLinked') }),
    render: () => 'Each player exiles the top card of their library face down.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({ kind: z.literal('turnFaceUpPutPermanentsFromLinkedExile') }),
    render: () =>
      'Each player turns face up all cards they own exiled with this artifact, then puts all permanent cards among them onto the battlefield.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putLinkedExiledCreatureOntoBattlefield'),
      subtype: z.string().min(1),
    }),
    render: (effect, ctx) => {
      const short = ctx.cardName.includes(',')
        ? ctx.cardName.slice(0, ctx.cardName.indexOf(','))
        : ctx.cardName;
      return `Put a creature card with mana value X exiled with ${short} onto the battlefield under your control. That creature is a ${effect.subtype} in addition to its other types.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopAndCastAnyColorGainLife'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "exile the top card of that player's library. You gain life equal to that card's mana value. Until end of turn, you may cast that card and you may spend mana as though it were mana of any color to cast that spell.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['triggeringPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('chooseNonlandFromOpponentGraveyardOrHandExileCastAnyColor'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${capitalize(ctx.who(effect.target))} reveals their hand. You choose a nonland card from that player's graveyard or hand and exile it. You may cast that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast that spell.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({ kind: z.literal('returnEnchantedAndSelfAtEndStep') }),
    render: () =>
      "return that card to the battlefield under its owner's control. Return this card to the battlefield attached to that creature at the beginning of the next end step.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({ kind: z.literal('returnAllCreatureCardsFromEachGraveyardToHand') }),
    render: () => 'exile it and each player returns all creature cards from their graveyard to their hand.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpSelfOrEnchantedUntilEndOfTurn'),
      power: z.int(),
      toughness: z.int(),
      printedIt: z.literal(true).optional(),
    }),
    render: (effect) => {
      const sign = (n: number) => `${n >= 0 ? '+' : ''}${String(n)}`;
      const delta = `${sign(effect.power)}/${sign(effect.toughness)}`;
      const cond = effect.printedIt === true ? "If it's an Aura" : 'If this permanent is an Aura';
      return `This creature gets ${delta} until end of turn. ${cond}, enchanted creature gets ${delta} until end of turn instead.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
