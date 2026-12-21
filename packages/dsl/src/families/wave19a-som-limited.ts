/**
 * Wave 19A general effect families covering Scars of Mirrodin Limited mechanics.
 * Every effect kind here is card-name-free and parameterized by standard Magic concepts.
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { CounterKindSchema, counterName, counterPhrase } from '../counters';
import { ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { CardKindSchema, COLOR_WORDS, ColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

function formatMana(cost: z.infer<typeof ManaCostSchema>): string {
  const parts: string[] = [];
  if (cost.hasX) parts.push('{X}');
  if (cost.generic > 0 || parts.length === 0) {
    if (
      cost.generic > 0 ||
      (cost.W === 0 && cost.U === 0 && cost.B === 0 && cost.R === 0 && cost.G === 0 && !cost.hasX)
    ) {
      parts.push(`{${String(cost.generic)}}`);
    }
  }
  for (const c of ['W', 'U', 'B', 'R', 'G'] as const) {
    for (let i = 0; i < cost[c]; i += 1) parts.push(`{${c}}`);
  }
  return parts.join('');
}

function sourceNoun(
  ref: 'thisCreature' | 'thisArtifact' | 'thisEquipment' | 'thisEnchantment' | undefined,
  fallback: string,
): string {
  if (ref === 'thisCreature') return 'this creature';
  if (ref === 'thisArtifact') return 'this artifact';
  if (ref === 'thisEquipment') return 'this Equipment';
  if (ref === 'thisEnchantment') return 'this enchantment';
  return fallback;
}

export const wave19aSomLimitedFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyNonlandPermanentsMvXDamagedControllers'),
      printedSourceReference: z.literal('thisCreature').optional(),
    }),
    render: (effect, ctx) =>
      `Destroy each nonland permanent with mana value X whose controller was dealt combat damage by ${sourceNoun(effect.printedSourceReference, ctx.cardName)} this turn.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyNonlandPermanentsMvEqualsSourceCounters'),
      counter: CounterKindSchema,
      printedSourceReference: z.literal('thisArtifact').optional(),
    }),
    render: (effect, ctx) =>
      `Destroy each nonland permanent with mana value equal to the number of ${counterName(effect.counter)} counters on ${sourceNoun(effect.printedSourceReference, ctx.cardName)}.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllOtherPermanentsExcept'),
      excludeCardTypes: z.array(CardKindSchema).min(1),
      excludeTokens: z.literal(true),
    }),
    render: (effect) => {
      const types = effect.excludeCardTypes.map((t) => `${t}s`).join(' and ');
      return `Destroy all other permanents except for ${types} and tokens.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyAllTappedCreatures'),
    }),
    render: () => 'Destroy all tapped creatures.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('targetPlayerSacrificesAttackingCreatures'),
      target: TargetSpecSchema,
      count: z.int().min(1).max(5),
      metalcraftCount: z.int().min(2).max(5).optional(),
    }),
    render: (effect, ctx) => {
      const base = `${ctx.who(effect.target).replace(/^./u, (ch) => ch.toUpperCase())} sacrifices ${effect.count === 1 ? 'an attacking creature' : `${numberWord(effect.count)} attacking creatures`} of their choice.`;
      if (effect.metalcraftCount === undefined) return base;
      return `${base}\nMetalcraft — That player sacrifices ${numberWord(effect.metalcraftCount)} attacking creatures of their choice instead if you control three or more artifacts.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: ['targetPlayer'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapTargetsAndUnattachEquipment'),
      count: z.int().min(1).max(4),
    }),
    render: (effect) =>
      `Choose ${numberWord(effect.count)} target creatures. Tap those creatures, then unattach all Equipment from them.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileUntilNextEndStep'),
      target: TargetSpecSchema,
      returnController: z.enum(['owner', 'you']),
      printedSourceReference: z.literal('thisCreature').optional(),
    }),
    render: (effect, ctx) => {
      const t =
        effect.target.kind === 'selfCreature'
          ? sourceNoun(effect.printedSourceReference, ctx.cardName)
          : ctx.who(effect.target);
      const who = effect.returnController === 'owner' ? "its owner's" : 'your';
      const returnPronoun = effect.target.kind === 'selfCreature' ? 'it' : 'that card';
      return `Exile ${t}. Return ${returnPronoun} to the battlefield under ${who} control at the beginning of the next end step.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['selfCreature', 'targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfUnlessBounceControlled'),
      cardType: CardKindSchema,
    }),
    render: (effect) =>
      `Sacrifice it unless you return ${/^[aeiou]/iu.test(effect.cardType) ? 'an' : 'a'} ${effect.cardType} you control to its owner's hand.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfUnlessDiscardCard'),
      printedSourceReference: z.literal('thisCreature').optional(),
    }),
    render: (effect, ctx) =>
      `Sacrifice ${sourceNoun(effect.printedSourceReference, ctx.cardName)} unless you discard a card.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokensForEachAttachedEquipment'),
      power: z.int().nonnegative(),
      toughness: z.int().nonnegative(),
      color: ColorSchema,
      subtype: z.string().min(1),
      printedSourceShortName: z.string().min(1).optional(),
    }),
    render: (effect, ctx) =>
      `Create a ${String(effect.power)}/${String(effect.toughness)} ${COLOR_WORDS[effect.color]} ${effect.subtype} creature token for each Equipment attached to ${effect.printedSourceShortName ?? ctx.cardName}.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('preventAllDamageDealtByTargets'),
      minTargets: z.int().min(1).max(2),
      maxTargets: z.int().min(1).max(2),
    }),
    render: (effect) =>
      `Prevent all damage ${numberWord(effect.minTargets)} or ${numberWord(effect.maxTargets)} target creatures would deal this turn.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({ kind: z.literal('preventAllDamageFromChosenSourceToYou') }),
    render: () => 'Prevent all damage a source of your choice would deal to you this turn.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({ kind: z.literal('payXToGainXLife') }),
    render: () => 'you may pay {X}. If you do, you gain X life.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('payManaToDealDamage'),
      manaCost: ManaCostSchema,
      amount: z.int().positive(),
      target: TargetSpecSchema,
      printedSourceReference: z.enum(['thisEnchantment', 'thisArtifact', 'thisCreature']).optional(),
    }),
    render: (effect, ctx) =>
      `you may pay ${formatMana(effect.manaCost)}. If you do, ${sourceNoun(effect.printedSourceReference, ctx.cardName)} deals ${String(effect.amount)} damage to ${ctx.who(effect.target)}.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['anyTarget'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({ kind: z.literal('returnTriggeringPermanentToOwnersHand') }),
    render: () => "Return it to its owner's hand.",
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('loseLifeUnlessDiscard'),
      amount: z.int().positive(),
    }),
    render: (effect) => `That player loses ${String(effect.amount)} life unless they discard a card.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addCardTypeUntilEndOfTurn'),
      cardType: CardKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.who(effect.target).replace(/^./u, (ch) => ch.toUpperCase())} becomes ${/^[aeiou]/iu.test(effect.cardType) ? 'an' : 'a'} ${effect.cardType} in addition to its other types until end of turn.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['targetPermanent'], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantProtectionFromCardTypeUntilEndOfTurn'),
      cardType: CardKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.who(effect.target).replace(/^./u, (ch) => ch.toUpperCase())} gains protection from ${effect.cardType}s until end of turn.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['targetCreature'], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('creatureDealsPowerDamageToTargetWithKeyword'),
      keyword: z.literal('flying'),
    }),
    render: (effect) =>
      `Target creature you control deals damage equal to its power to target creature with ${effect.keyword}.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageToTwoDistinctTargets'),
      firstAmount: z.int().positive(),
      secondAmount: z.int().positive(),
    }),
    render: (effect, ctx) =>
      `${ctx.cardName} deals ${String(effect.firstAmount)} damage to any target and ${String(effect.secondAmount)} damage to any other target.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyLandAndDamageController'),
      amount: z.int().positive(),
    }),
    render: (effect, ctx) =>
      `Destroy target land. ${ctx.cardName} deals ${String(effect.amount)} damage to that land's controller.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyArtifactAndPumpSelfByManaValue'),
      printedSourceReference: z.literal('thisCreature').optional(),
    }),
    render: (effect, ctx) =>
      `Destroy target artifact. ${sourceNoun(effect.printedSourceReference, ctx.cardName).replace(/^./u, (ch) => ch.toUpperCase())} gets +X/+0 until end of turn, where X is that artifact's mana value.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnCardTypeFromGraveyardAndGainManaValueLife'),
      cardType: CardKindSchema,
    }),
    render: (effect) =>
      `Return target ${effect.cardType} card from your graveyard to your hand. You gain life equal to that card's mana value.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('destroyCreatureControllerLosesLifeCreaturesDiedThisTurn'),
    }),
    render: () =>
      'Destroy target creature. Its controller loses life equal to the number of creatures that died this turn.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachOpponentLosesXLifeYouGainLifeLost'),
    }),
    render: () => 'Each opponent loses X life. You gain life equal to the life lost this way.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('discardCardReturnSelfIfLand'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.who(effect.target).replace(/^./u, (ch) => ch.toUpperCase())} discards a card. If a land card is discarded this way, return ${ctx.cardName} to its owner's hand.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['targetPlayer'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopDealMvDamageAndReturnIfLand'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.who(effect.target).replace(/^./u, (ch) => ch.toUpperCase())} reveals the top card of their library. ${ctx.cardName} deals damage equal to the revealed card's mana value to that player and each creature that player controls. If a land card is revealed this way, return ${ctx.cardName} to its owner's hand.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['targetOpponent'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachPlayerShufflesHandDrawsSameMetalcraftDamage'),
    }),
    render: (_effect, ctx) =>
      `Each player shuffles the cards from their hand into their library, then draws that many cards.\nMetalcraft — If you control three or more artifacts, ${ctx.cardName} deals damage to each opponent equal to the number of cards that player has drawn this turn.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeTargetThenRevealUntilPutOntoBattlefield'),
      cardType: CardKindSchema,
    }),
    render: (effect) => {
      const article = /^[aeiou]/iu.test(effect.cardType) ? 'an' : 'a';
      return `The controller of target ${effect.cardType} sacrifices it, then reveals cards from the top of their library until they reveal ${article} ${effect.cardType} card. That player puts that card onto the battlefield, then shuffles all other cards revealed this way into their library.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('revealTopXPutPermanentsMvAtMostXRestGraveyard'),
    }),
    render: () =>
      "Reveal the top X cards of your library. You may put any number of permanent cards with mana value X or less from among them onto the battlefield. Then put all cards revealed this way that weren't put onto the battlefield into your graveyard.",
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('gainControlOfEquipmentAndAttachUntilEndOfTurn'),
      printedSourceReference: z.literal('thisCreature').optional(),
    }),
    render: (effect, ctx) => {
      const self = sourceNoun(effect.printedSourceReference, ctx.cardName);
      return `Gain control of target Equipment an opponent controls until end of turn. Attach it to ${self}. When you lose control of that Equipment, unattach it.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapXUntappedSubtypePumpAndDamage'),
      subtype: z.string().min(1),
      printedSourceReference: z.literal('thisCreature').optional(),
    }),
    render: (effect, ctx) => {
      const self = sourceNoun(effect.printedSourceReference, ctx.cardName);
      return `you may tap X untapped ${effect.subtype} you control. If you do, ${self} gets +X/+0 until end of turn and deals X damage to the player or planeswalker it's attacking.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnOpponentGraveyardCardMvXTappedAndMillX'),
      cardTypes: z.array(CardKindSchema).min(1),
    }),
    render: (effect) =>
      `Put target ${effect.cardTypes.join(' or ')} card with mana value X from an opponent's graveyard onto the battlefield under your control tapped. Then that player mills X cards.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCountersOnEachCreatureTargetPlayerControls'),
      counter: CounterKindSchema,
      count: z.int().min(1).max(5),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Put ${counterPhrase(effect.counter, effect.count)} on each creature ${ctx.who(effect.target)} controls.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['targetPlayer'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCountersOnEachOtherCreature'),
      counter: CounterKindSchema,
      count: z.int().min(1).max(5),
    }),
    render: (effect) => `Put ${counterPhrase(effect.counter, effect.count)} on each other creature.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCountersOnAnyNumberControlledLands'),
      counter: CounterKindSchema,
      count: z.int().min(1).max(5),
      power: z.int().nonnegative(),
      toughness: z.int().nonnegative(),
      color: ColorSchema,
      subtype: z.string().min(1),
    }),
    render: (effect) =>
      `you may choose any number of target lands you control and put ${counterPhrase(effect.counter, effect.count)} on each of them. Each of those lands is an ${String(effect.power)}/${String(effect.toughness)} ${COLOR_WORDS[effect.color]} ${effect.subtype} creature for as long as it has an ${counterName(effect.counter)} counter on it. They're still lands.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('becomeArtifactCreatureWithCounterPt'),
      counter: CounterKindSchema,
      subtype: z.string().min(1),
      printedSourceReference: z.literal('thisArtifact').optional(),
    }),
    render: (effect, ctx) => {
      const self = sourceNoun(effect.printedSourceReference, ctx.cardName);
      return `Until end of turn, ${self} becomes a ${effect.subtype} artifact creature with "This creature's power and toughness are each equal to the number of ${counterName(effect.counter)} counters on it."`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('imprintExileCardFromHand'),
      filter: CardFilterSchema,
    }),
    render: (effect, ctx) => `you may exile ${ctx.cardFilterPhrase(effect.filter)} from your hand.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('imprintLookTopExileFaceDownRestBottom'),
      count: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Look at the top ${numberWord(effect.count)} cards of your library, exile one face down, then put the rest on the bottom of your library in any order.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('turnLinkedExileFaceUpPutIfCreature'),
    }),
    render: () =>
      "Turn the exiled card face up. If it's a creature card, put it onto the battlefield under your control.",
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('imprintExileTriggeringCardReplacingPrevious'),
      printedSourceReference: z.literal('thisArtifact').optional(),
    }),
    render: (effect, ctx) =>
      `you may exile that card. If you do, return each other card exiled with ${sourceNoun(effect.printedSourceReference, ctx.cardName)} to its owner's graveyard.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createTokenCopyOfLinkedExile'),
      grantHaste: z.literal(true).optional(),
      exileAtNextEndStep: z.literal(true).optional(),
      printedXIsManaValue: z.literal(true).optional(),
      printedSourceReference: z.literal('thisArtifact').optional(),
    }),
    render: (effect, ctx) => {
      if (effect.printedXIsManaValue === true) {
        return "Create a token that's a copy of the exiled card. X is the mana value of that card.";
      }
      const base = `Create a token that's a copy of a card exiled with ${sourceNoun(effect.printedSourceReference, ctx.cardName)}.`;
      return `${base}${effect.grantHaste ? ' It gains haste.' : ''}${effect.exileAtNextEndStep ? ' Exile it at the beginning of the next end step.' : ''}`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('imprintSearchLibraryLand'),
    }),
    render: () => 'Search your library for a land card, exile it, then shuffle.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnTriggeringCardAndAttachSelfIfPaid'),
      manaCost: ManaCostSchema,
      printedSourceReference: z.literal('thisEquipment').optional(),
    }),
    render: (effect, ctx) =>
      `you may pay ${formatMana(effect.manaCost)}. If you do, return that card to the battlefield and attach ${sourceNoun(effect.printedSourceReference, ctx.cardName)} to it.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeUnattachedPermanent'),
    }),
    render: () => 'Sacrifice that permanent.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('copySpellTargetingOnlySingleSubtype'),
      subtype: z.string().min(1),
    }),
    render: (effect) =>
      `That player copies that spell for each other ${effect.subtype} that spell could target. Each copy targets a different one of those ${effect.subtype}s.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('tapTargetArtifactLockWhileSourceTapped'),
      printedSourceReference: z.literal('thisCreature').optional(),
    }),
    render: (effect, ctx) =>
      `Tap target artifact. It doesn't untap during its controller's untap step for as long as ${sourceNoun(effect.printedSourceReference, ctx.cardName)} remains tapped.`,
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('untapEachOtherMatchingYouControl'),
      cardType: CardKindSchema.optional(),
      subtype: z.string().min(1).optional(),
    }),
    render: (effect) => {
      const noun = effect.subtype ?? effect.cardType ?? 'permanent';
      return `Untap each other ${noun} you control.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('counterTargetSpellTargetingControlledPermanent'),
    }),
    render: () => 'Counter target spell that targets a permanent you control.',
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('nameNonlandCardAndExileAllPlayerZones'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Choose a nonland card name. Search ${ctx.who(effect.target)}'s graveyard, hand, and library for any number of cards with that name and exile them. Then that player shuffles.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['targetPlayer'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
