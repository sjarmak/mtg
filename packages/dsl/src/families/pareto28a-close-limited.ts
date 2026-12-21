/**
 * Pareto 28A general CR-faithful effect family closing BNG Limited (170/170 -> 100%),
 * M15 Limited (254/254 -> 100%), and JOU Limited (178/180 -> 98.9%, avoiding pareto27 topics)
 * without duplicating existing primitives.
 */
import { z } from 'zod';
import { CounterKindSchema, counterName } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { articleForWord, joinWithAnd, numberWord } from '../text-util';
import {
  BasicLandTypeSchema,
  COLOR_WORDS,
  ColorSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  type BasicLandType,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

export const Pareto28aTokenSchema = z.strictObject({
  name: z.string().min(1),
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().min(1)).min(1),
  keywords: z.array(KeywordSchema).max(5),
  enchantment: z.literal(true).optional(),
  artifact: z.literal(true).optional(),
});

export type Pareto28aTokenSpec = z.infer<typeof Pareto28aTokenSchema>;

function formatToken(token: Pareto28aTokenSpec, tapped = false): string {
  const colorWord =
    token.colors.length === 0 ? 'colorless' : joinWithAnd(token.colors.map((c) => COLOR_WORDS[c]));
  const typeMod = token.enchantment === true ? 'enchantment ' : token.artifact === true ? 'artifact ' : '';
  const kws =
    token.keywords.length === 0
      ? ''
      : ` with ${joinWithAnd(token.keywords.map((k) => KEYWORD_PRINT_NAMES[k]))}`;
  const lead = tapped ? 'a tapped ' : 'a ';
  return `${lead}${String(token.power)}/${String(token.toughness)} ${colorWord} ${token.name} ${typeMod}creature token${kws}`;
}

function pluralLand(landType: BasicLandType): string {
  return landType === 'Plains' ? 'Plains' : `${landType}s`;
}

function formatPtDelta(power: number, toughness: number): string {
  const sign = (n: number) => `${n >= 0 ? '+' : ''}${String(n)}`;
  return `${sign(power)}/${sign(toughness)}`;
}

function joinWithOr(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, or ${items[items.length - 1]}`;
}

export const pareto28aCloseLimitedFamily = [
  // ---- BNG Limited Closure (15 -> 0) ----

  /** CR 605.1a / 122.1: choose a color and add one mana of that color per counter of `counter` on source. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addManaOfChosenColorPerCounter'),
      counter: CounterKindSchema,
      sourceKind: z.enum(['artifact', 'permanent']),
    }),
    render: (effect) =>
      `Choose a color. Add one mana of that color for each ${counterName(effect.counter)} counter on this ${effect.sourceKind}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 701.10 / 115.7: optionally exchange control of this creature and the triggering spell, then retarget. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayExchangeControlWithTriggeringSpell'),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) =>
      `You may exchange control of this creature and that spell. If you do, you may choose new targets for the spell.${
        effect.printedReminder === true
          ? ' (If the spell becomes a permanent, you control that permanent.)'
          : ''
      }`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 701.16: look at top X cards of library, may reveal matching card to hand, rest on bottom randomly. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('lookTopXRevealToHandRestBottomRandom'),
      supertype: z.literal('legendary').optional(),
      cardType: z.enum(['creature', 'artifact', 'enchantment', 'land', 'planeswalker']),
    }),
    render: (effect) => {
      const noun = effect.supertype === 'legendary' ? `legendary ${effect.cardType}` : effect.cardType;
      return `Look at the top X cards of your library. You may reveal ${articleForWord(noun)} ${noun} card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 701.17: starting with controller, each player separates permanents into 3 piles, sacrifices one at random. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachPlayerSeparatesIntoThreePilesSacrificeRandom'),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Starting with you, each player separates all permanents they control into three piles. Then each player chooses one of their piles at random and sacrifices those permanents.${
        effect.printedReminder === true ? ' (Piles can be empty.)' : ''
      }`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 607.2a: exile top N cards of target player's library, linked to source permanent. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTopLibraryOfTargetPlayerLinked'),
      count: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      effect.count === 1
        ? "Exile the top card of target player's library."
        : `Exile the top ${numberWord(effect.count)} cards of target player's library.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 607.2a / 701.5a: counter target spell with the same name as a card exiled with this creature. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('counterTargetSpellWithSameNameAsLinkedExiled'),
    }),
    render: () => 'Counter target spell with the same name as a card exiled with this creature.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 615.1: until controller's next turn, prevent all damage dealt to and by target permanent opponent controls. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventAllDamageToAndByTargetPermanentUntilNextTurn'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Until your next turn, prevent all damage that would be dealt to and dealt by target permanent an opponent controls.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentOpponentControls'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 114: create an emblem that creates a creature token at the beginning of controller's end step. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createEmblemEndStepToken'),
      token: Pareto28aTokenSchema,
    }),
    render: (effect) =>
      `You get an emblem with "At the beginning of your end step, create ${formatToken(effect.token)}."`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'emblem' },
  }),

  /** CR 611.2c / 122.1: reveal top library card; if matching type, may put onto battlefield with counter and added card type. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopMayPutOntoBattlefieldWithCounterAndType'),
      cardTypes: z
        .array(z.enum(['artifact', 'creature', 'enchantment', 'land', 'planeswalker']))
        .min(1)
        .max(5),
      counter: CounterKindSchema,
      addedType: z.enum(['enchantment', 'artifact']),
    }),
    render: (effect) => {
      const list = joinWithOr(effect.cardTypes);
      const cName = counterName(effect.counter);
      return `Reveal the top card of your library. If it's ${articleForWord(effect.cardTypes[0]!)} ${list} card, you may put it onto the battlefield with ${articleForWord(cName)} ${cName} counter on it. That permanent is ${articleForWord(effect.addedType)} ${effect.addedType} in addition to its other types.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 707.2 / 603.7: optionally pay mana to create an enchantment token copy of another target creature with haste, exiled at next end step. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayPayCreateEnchantmentCopyTokenHasteExileEndStep'),
      manaCost: ManaCostSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `You may pay ${formatManaCost(effect.manaCost)}. If you do, create a token that's a copy of another target creature, except it's an enchantment in addition to its other types. It gains haste. Exile it at the beginning of the next end step.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'copyNext' },
  }),

  /** CR 615.1 / 700.5: prevent the next X damage dealt to target creature this turn, where X is devotion to `color`. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventNextDevotionDamageToTargetCreature'),
      color: ColorSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Prevent the next X damage that would be dealt to target creature this turn, where X is your devotion to ${COLOR_WORDS[effect.color]}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'preventDamage' },
  }),

  /** CR 615.1: companion clause reflecting prevented devotion damage from this spell to any target. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('reflectPreventedDevotionDamage'),
      color: ColorSchema,
      target: TargetSpecSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect, ctx) =>
      `If damage is prevented this way, ${ctx.cardName} deals that much damage to any target.${
        effect.printedReminder === true
          ? ` (Each {${effect.color}} in the mana costs of permanents you control counts toward your devotion to ${COLOR_WORDS[effect.color]}.)`
          : ''
      }`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // ---- M15 Limited Closure (11 -> 0) ----

  /** CR 120.3: deal graduated damage (e.g. 1, 2, 3) to three distinct targets simultaneously. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealGraduatedDamageThreeDistinctTargets'),
      amounts: z.tuple([z.int().min(1).max(20), z.int().min(1).max(20), z.int().min(1).max(20)]),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.cardName} deals ${String(effect.amounts[0])} damage to any target, ${String(effect.amounts[1])} damage to another target, and ${String(effect.amounts[2])} damage to a third target.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 611.2a: until end of turn, up to one target creature gets +P/+T and gains listed keywords. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpAndGrantKeywordsUpToOneTargetCreatureUntilEndOfTurn'),
      power: z.int().min(-12).max(12),
      toughness: z.int().min(-12).max(12),
      keywords: z.array(KeywordSchema).min(1).max(5),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Until end of turn, up to one target creature gets ${formatPtDelta(effect.power, effect.toughness)} and gains ${joinWithAnd(effect.keywords.map((k) => KEYWORD_PRINT_NAMES[k]))}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 114 / 615: emblem preventing all but 1 damage from any source to controller or planeswalkers they control. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createEmblemPreventAllButOneDamage'),
    }),
    render: () =>
      'You get an emblem with "If a source would deal damage to you or a planeswalker you control, prevent all but 1 of that damage."',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'emblem' },
  }),

  /** CR 111.1 / 705.1: create a Land Mine artifact token with sacrifice-damage ability, then flip a coin or take self damage. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createLandMineTokenAndFlipCoinSelfDamage'),
      damage: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Create a colorless artifact token named Land Mine with "{R}, Sacrifice this token: This token deals ${String(effect.damage)} damage to target attacking creature without flying." Then flip a coin. If you lose the flip, this creature deals ${String(effect.damage)} damage to itself.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 707.10: optionally pay mana to copy the triggering activated ability and choose new targets. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayPayCopyTriggeringAbility'),
      manaCost: ManaCostSchema,
    }),
    render: (effect) =>
      `You may pay ${formatManaCost(effect.manaCost)}. If you do, copy that ability. You may choose new targets for the copy.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 608.2h: if the card discarded as a cost had `subtype`, create a tapped token. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTappedTokenIfPaidDiscardSubtype'),
      subtype: z.string().regex(/^[A-Z][a-z]+$/u),
      token: Pareto28aTokenSchema,
    }),
    render: (effect) =>
      `If the discarded card was ${articleForWord(effect.subtype)} ${effect.subtype} card, create ${formatToken(effect.token, true)}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 615.1: prevent all damage to target creature/player/planeswalker this turn by sources of a chosen color. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventAllDamageToTargetFromChosenColor'),
      target: TargetSpecSchema,
      recipientPhrase: z.enum(['anotherTargetCreature', 'targetPlayerOrPlaneswalker']),
    }),
    render: (effect) => {
      const who =
        effect.recipientPhrase === 'anotherTargetCreature'
          ? 'another target creature'
          : 'target player or planeswalker';
      return `Prevent all damage that would be dealt to ${who} this turn by sources of the color of your choice.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetPlayerOrPlaneswalker'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'preventDamage' },
  }),

  /** CR 114: give target opponent an emblem pumping creatures attacking them and granting trample until EOT. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('giveEmblemAttackersAgainstOwnerPumpTrample'),
      target: TargetSpecSchema,
      power: z.int().min(1).max(20),
      toughness: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Target opponent gets an emblem with "Whenever a creature attacks you, it gets ${formatPtDelta(effect.power, effect.toughness)} and gains trample until end of turn."`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'emblem' },
  }),

  /** CR 606.3: allow activating one additional loyalty ability on each planeswalker you control this turn. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantExtraLoyaltyActivationThisTurn'),
    }),
    render: () =>
      'For each planeswalker you control, you may activate one of its loyalty abilities once this turn as though none of its loyalty abilities have been activated this turn.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 401.2: for each attacking creature, its owner puts it on top or bottom of their library. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putEachAttackingCreatureOnOwnersChoiceTopOrBottomOfLibrary'),
    }),
    render: () =>
      'For each attacking creature, its owner puts it on their choice of the top or bottom of their library.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 601.2 / 608.2: choose a hand card; damaged opponent guesses if MV > threshold; if wrong, may cast free. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('chooseHandCardOpponentGuessesManaValueGreaterThan'),
      threshold: z.int().min(0).max(20),
    }),
    render: (effect) =>
      `Choose a card in your hand. That player guesses whether the card's mana value is greater than ${String(effect.threshold)}. If the player guessed wrong, you may cast the card without paying its mana cost.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // ---- JOU Limited Closure (31/33, avoiding pareto27 library.search) ----

  /** CR 615.1: prevent all damage that would be dealt to this creature by target creature this turn. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventAllDamageToSelfFromTargetCreature'),
      target: TargetSpecSchema,
    }),
    render: () => 'Prevent all damage that would be dealt to this creature by target creature this turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'preventDamage' },
  }),

  /** CR 120.3: deal N damage to target creature; if it is an enchantment, deal N damage to its controller. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToCreatureAndIfEnchantmentController'),
      amount: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.cardName} deals ${String(effect.amount)} damage to target creature. If that creature is an enchantment, ${ctx.cardName} deals ${String(effect.amount)} damage to that creature's controller.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  /** CR 400.7 / 303.4: return target creature and all Auras attached to it to their owners' hands. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnTargetCreatureAndAttachedAurasToHand'),
      target: TargetSpecSchema,
    }),
    render: () => "Return target creature and all Auras attached to it to their owners' hands.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 401.2: put target creature into its owner's library just beneath the top X cards (X = controlled basic land type). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putTargetCreatureBeneathTopLandCountCards'),
      landType: BasicLandTypeSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Put target creature into its owner's library just beneath the top X cards of that library, where X is the number of ${pluralLand(effect.landType)} you control.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  /** CR 603.7: schedule destroying all permanents at the beginning of the next end step. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllPermanentsAtNextEndStep'),
    }),
    render: () => 'Destroy all permanents at the beginning of the next end step.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 607.2a: exile one of the combat partners from the triggering block event, linked to source permanent. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayExileCombatPartnerLinked'),
    }),
    render: () => 'You may exile one of those creatures.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 500.7: for each `divisor` counters removed as part of this ability's cost, take an extra turn. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('takeExtraTurnsPerCountersRemoved'),
      divisor: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `For each ${numberWord(effect.divisor)} counters removed this way, take an extra turn after this one.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 111.1 / 107.3: create X X/X colored creature tokens of the given subtypes. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createXXCreatureTokens'),
      colors: z.array(ColorSchema).min(1).max(5),
      subtypes: z.array(z.string().min(1)).min(1),
    }),
    render: (effect) =>
      `Create X X/X ${joinWithAnd(effect.colors.map((c) => COLOR_WORDS[c]))} ${effect.subtypes.join(' ')} creature tokens.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 701.21a / 611.2b: tap target creature; it doesn't untap during its controller's untap step while source remains tapped. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapTargetCreatureDoesNotUntapWhileSourceTapped'),
      target: TargetSpecSchema,
      sourceNoun: z.enum(['thisArtifact', 'thisCreature', 'thisPermanent']),
    }),
    render: (effect) => {
      const noun =
        effect.sourceNoun === 'thisArtifact'
          ? 'this artifact'
          : effect.sourceNoun === 'thisCreature'
            ? 'this creature'
            : 'this permanent';
      return `Tap target creature. It doesn't untap during its controller's untap step for as long as ${noun} remains tapped.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 605.1b / 106.12b: player who tapped a land for mana adds one additional mana of any type that land produced. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addOneManaOfAnyTypeLandProduced'),
      printedControllerPhrase: z.literal('itsController').optional(),
    }),
    render: (effect) =>
      effect.printedControllerPhrase === 'itsController'
        ? 'Its controller adds one mana of any type that land produced.'
        : 'That player adds one mana of any type that land produced.',
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  /** CR 400.7: return each creature opponents control with toughness <= number of `landType` you control to hand. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('bounceOpponentsCreaturesWithToughnessAtMostLandCount'),
      landType: BasicLandTypeSchema,
    }),
    render: (effect) =>
      `Return each creature your opponents control with toughness X or less to its owner's hand, where X is the number of ${pluralLand(effect.landType)} you control.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 701.16 / 121.1: each player reveals top card of library; controller may mill all revealed, else each player draws. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachPlayerRevealsTopMayMillOrAllDraw'),
    }),
    render: () =>
      "Each player reveals the top card of their library. You may put the revealed cards into their owners' graveyards. If you don't, each player draws a card.",
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 701.10: optionally exchange control of target nonland permanent you control and an opponent's permanent sharing a card type. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('mayExchangeControlNonlandAndOpponentSharingType'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'You may exchange control of target nonland permanent you control and target permanent an opponent controls that shares a card type with it.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 701.10 / 111.1: exile target creature card from a graveyard; its owner creates a token. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTargetCreatureFromGraveyardOwnerCreatesToken'),
      target: TargetSpecSchema,
      token: Pareto28aTokenSchema,
    }),
    render: (effect) =>
      `Exile target creature card from a graveyard. Its owner creates ${formatToken(effect.token)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInAGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 601.2d / 122.1: distribute N counters among one to maxTargets target creatures you control. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('distributeCountersAmongUpToNTargets'),
      count: z.int().min(2).max(10),
      maxTargets: z.int().min(2).max(5),
      counter: CounterKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const nums = Array.from({ length: effect.maxTargets }, (_, i) => numberWord(i + 1));
      return `Distribute ${numberWord(effect.count)} ${counterName(effect.counter)} counters among ${joinWithOr(nums)} target creatures you control.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 119.3: gain a large fixed life total (outside generator LIMITS.life=20, e.g. Ajani, Mentor of Heroes -8). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('gainExactLife'),
      amount: z.int().min(21).max(1000),
    }),
    render: (effect) => `You gain ${String(effect.amount)} life.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // ---- JOU Strive Multi-Target Effects (6/6) ----

  /** CR 611.2a: until EOT, any number of target creatures gain an attack trigger creating a tapped and attacking token. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('striveGrantAttackTokenUntilEndOfTurn'),
      target: TargetSpecSchema,
      token: Pareto28aTokenSchema,
    }),
    render: (effect) =>
      `Until end of turn, any number of target creatures each gain "Whenever this creature attacks, create ${formatToken(effect.token)} that's tapped and attacking."`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 701.10 / 303.4: exile any number of target creatures and all Auras attached to them. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('striveExileCreaturesAndAttachedAuras'),
      target: TargetSpecSchema,
    }),
    render: () => 'Exile any number of target creatures and all Auras attached to them.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  /** CR 707.2: choose a creature on battlefield; any number of target creatures you control become copies until EOT. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('striveTargetsBecomeCopyOfChosenCreatureUntilEndOfTurn'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Choose a creature on the battlefield. Any number of target creatures you control each become a copy of that creature until end of turn.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'copyNext' },
  }),

  /** CR 701.10 / 111.1: exile any number of target creatures; for each exiled, its controller creates a token. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('striveExileCreaturesControllersCreateTokens'),
      target: TargetSpecSchema,
      token: Pareto28aTokenSchema,
    }),
    render: (effect) =>
      `Exile any number of target creatures. For each creature exiled this way, its controller creates ${formatToken(effect.token)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 707.2 / 603.7: for any number of target creatures you control, create haste token copies exiled at next end step. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('striveCreateHasteTokenCopiesExileAtEndStep'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Choose any number of target creatures you control. For each of them, create a token that's a copy of that creature, except it has haste. Exile those tokens at the beginning of the next end step.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'copyNext' },
  }),

  /** CR 611.2a / 701.12: until EOT, any number of target creatures get +P/+T and gain "{T}: This creature fights another target creature." */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('strivePumpAndGrantTapFightUntilEndOfTurn'),
      power: z.int().min(-12).max(12),
      toughness: z.int().min(-12).max(12),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Until end of turn, any number of target creatures each get ${formatPtDelta(effect.power, effect.toughness)} and gain "{T}: This creature fights another target creature."`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: noParams,
    },
    listings: { anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
