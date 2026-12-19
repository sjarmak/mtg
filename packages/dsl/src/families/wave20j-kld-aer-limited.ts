import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { numberWord, withArticle } from '../text-util';
import {
  CardKindSchema,
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  KeywordSchema,
} from '../vocabulary';
import { defineEffectKind } from './family';

function counterDisplay(counter: z.infer<typeof CounterKindSchema>): string {
  if (counter === 'plusOnePlusOne') return '+1/+1';
  if (counter === 'minusOneMinusOne') return '-1/-1';
  return counter;
}

/**
 * General, CR-faithful effect primitives for Kaladesh / Aether Revolt Limited
 * (Improvise, Expertise free casts, Energy/Artifact synergies, Vehicles, Planeswalkers,
 * and Invention staples).
 */
export const wave20jKldAerLimitedFamily = [
  defineEffectKind({
    /** CR 601.2 / 118.9: optionally cast a spell with mana value <= maxManaValue from hand free. */
    schema: z.strictObject({
      kind: z.literal('mayCastFromHandWithoutPayingManaCost'),
      maxManaValue: z.int().min(0).max(20),
    }),
    render: (effect) =>
      `You may cast a spell with mana value ${String(effect.maxManaValue)} or less from your hand without paying its mana cost.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Look at top N cards of library; optionally cast one free, put rest on bottom in random order. */
    schema: z.strictObject({
      kind: z.literal('lookTopCastFreeRestBottom'),
      count: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Look at the top ${numberWord(effect.count)} cards of your library. You may cast a spell from among them without paying its mana cost. Put the rest on the bottom of your library in a random order.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal cards from top until a nonland card with MV <= maxManaValue; may cast free, rest bottom random. */
    schema: z.strictObject({
      kind: z.literal('revealUntilNonlandCastFreeRestBottom'),
      maxManaValue: z.int().min(0).max(20),
    }),
    render: (effect) =>
      `Reveal cards from the top of your library until you reveal a nonland card with mana value ${String(effect.maxManaValue)} or less. You may cast that card without paying its mana cost. Put all revealed cards not cast this way on the bottom of your library in a random order.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal until a card of cardType is revealed; put onto battlefield, rest bottom random, deal damage = revealed count to you. */
    schema: z.strictObject({
      kind: z.literal('revealUntilCardTypeToBattlefieldDamageSelf'),
      cardType: CardKindSchema,
    }),
    render: (effect, ctx) =>
      `Reveal cards from the top of your library until you reveal ${withArticle(effect.cardType)} card. Put that card onto the battlefield and the rest on the bottom of your library in a random order. ${ctx.cardName} deals damage to you equal to the number of cards revealed this way.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal top N cards; put all nonland permanent cards into hand, rest on bottom. */
    schema: z.strictObject({
      kind: z.literal('revealTopPutMatchingToHandRestBottom'),
      count: z.int().min(1).max(20),
      filter: z.literal('nonlandPermanent'),
    }),
    render: (effect) =>
      `Reveal the top ${numberWord(effect.count)} cards of your library. Put all nonland permanent cards revealed this way into your hand and the rest on the bottom of your library in any order.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Optionally put a matching card from your graveyard on top of your library. */
    schema: z.strictObject({
      kind: z.literal('putCardFromGraveyardOnTopOfLibrary'),
      cardTypes: z.array(CardKindSchema).min(1),
      optional: z.literal(true).optional(),
      printedThen: z.literal(true).optional(),
    }),
    render: (effect) => {
      const lead = effect.printedThen === true ? 'Then you' : 'You';
      const may = effect.optional === true ? ' may' : '';
      const kindPhrase = effect.cardTypes.join(' or ');
      return `${lead}${may} put ${withArticle(kindPhrase)} card from your graveyard on top of your library.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.10: exchange control of two targeted permanents. */
    schema: z.strictObject({
      kind: z.literal('exchangeControlOfTargets'),
      target: TargetSpecSchema,
      secondaryTarget: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Exchange control of ${ctx.who(effect.target)} and ${ctx.who(effect.secondaryTarget)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetArtifactYouControl', 'targetPermanentYouControl', 'targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    /** If the targeted artifact isn't a creature (or Vehicle), animate it into a P/T subtype artifact creature. */
    schema: z.strictObject({
      kind: z.literal('animateArtifactIfNotCreature'),
      power: z.int().min(0),
      toughness: z.int().min(0),
      subtype: z.string().min(1),
      excludeVehicles: z.literal(true).optional(),
    }),
    render: (effect) =>
      `If it isn't a creature${effect.excludeVehicles === true ? ' or Vehicle' : ''}, it becomes a ${String(effect.power)}/${String(effect.toughness)} ${effect.subtype} artifact creature.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 122.1: give another counter of each kind (or one chosen kind) on target permanent or player. */
    schema: z.strictObject({
      kind: z.literal('giveAnotherCounterOfEachKind'),
      target: TargetSpecSchema,
      includePlayers: z.literal(true).optional(),
      chooseOne: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const subject = effect.includePlayers === true ? 'target permanent or player' : ctx.who(effect.target);
      const ref = effect.includePlayers === true ? 'that permanent or player' : 'that permanent';
      if (effect.chooseOne === true) {
        return `Choose a counter on ${subject}. Give ${ref} another counter of that kind.`;
      }
      return `For each kind of counter on ${subject}, give ${ref} another counter of that kind.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'anyTarget'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 707.2: create a token that's a copy of a target permanent (or enchanted permanent). */
    schema: z.strictObject({
      kind: z.literal('createTokenCopyOfTarget'),
      target: TargetSpecSchema.optional(),
      ofEnchantedArtifact: z.literal(true).optional(),
      alsoArtifact: z.literal(true).optional(),
      haste: z.literal(true).optional(),
      exileAtNextEndStep: z.literal(true).optional(),
      winIfSameNameArtifactsAtLeast: z.int().min(2).optional(),
    }),
    render: (effect, ctx) => {
      const what =
        effect.ofEnchantedArtifact === true
          ? 'enchanted artifact'
          : ctx.who(effect.target ?? { kind: 'targetPermanent' });
      const except =
        effect.alsoArtifact === true ? ", except it's an artifact in addition to its other types" : '';
      const haste = effect.haste === true ? ' That token gains haste.' : '';
      const exile =
        effect.exileAtNextEndStep === true ? ' Exile it at the beginning of the next end step.' : '';
      const win =
        effect.winIfSameNameArtifactsAtLeast === undefined
          ? ''
          : ` Then if you control ${numberWord(effect.winIfSameNameArtifactsAtLeast)} or more artifacts with the same name as one another, you win the game.`;
      return `Create a token that's a copy of ${what}${except}.${haste}${exile}${win}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetPermanent',
        'targetPermanentYouControl',
        'targetArtifactYouControl',
        'targetCreature',
      ],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Discard all cards in your hand, then draw that many cards. */
    schema: z.strictObject({
      kind: z.literal('discardHandDrawSame'),
    }),
    render: () => 'Discard all the cards in your hand, then draw that many cards.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 615: prevent all combat damage that would be dealt to players this turn. */
    schema: z.strictObject({
      kind: z.literal('preventCombatDamageToPlayersThisTurn'),
    }),
    render: () => 'Prevent all combat damage that would be dealt to players this turn.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Each opponent sacrifices an artifact creature and a nonartifact creature of their choice. */
    schema: z.strictObject({
      kind: z.literal('eachOpponentSacrificesArtifactAndNonartifactCreature'),
    }),
    render: () => 'Each opponent sacrifices an artifact creature and a nonartifact creature of their choice.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Destroy each nonland permanent without the named counter, then remove all counters of that kind. */
    schema: z.strictObject({
      kind: z.literal('destroyEachWithoutCounterRemoveCounters'),
      counter: CounterKindSchema,
      nonlandOnly: z.literal(true).optional(),
    }),
    render: (effect) => {
      const noun = effect.nonlandOnly === true ? 'nonland permanent' : 'permanent';
      const cname = counterDisplay(effect.counter);
      return `Destroy each ${noun} without ${withArticle(cname)} counter on it, then remove all ${cname} counters from all permanents.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 705.1: flip a coin; if you lose the flip, source deals N damage to you. */
    schema: z.strictObject({
      kind: z.literal('flipCoinDamageOnLoss'),
      damage: z.int().min(1),
    }),
    render: (effect) =>
      `Flip a coin. If you lose the flip, this artifact deals ${String(effect.damage)} damage to you.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Gain N life for each creature destroyed earlier in this resolution (Fumigate). */
    schema: z.strictObject({
      kind: z.literal('gainLifePerDestroyedThisResolution'),
      lifePerPermanent: z.int().min(1),
    }),
    render: (effect) =>
      `You gain ${String(effect.lifePerPermanent)} life for each creature destroyed this way.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Draw a card for each card returned to your hand earlier in this resolution (Paradoxical Outcome). */
    schema: z.strictObject({
      kind: z.literal('drawCardPerReturnedThisResolution'),
    }),
    render: () => 'Draw a card for each card returned to your hand this way.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Move all counters of kind from other permanents you control onto this creature (Aetherborn Marauder). */
    schema: z.strictObject({
      kind: z.literal('moveAllCountersFromOtherPermanentsToSelf'),
      counter: CounterKindSchema,
    }),
    render: (effect) =>
      `Move any number of ${counterDisplay(effect.counter)} counters from other permanents you control onto this creature.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** If the previously targeted creature has all listed card types, grant it keyword until EOT. */
    schema: z.strictObject({
      kind: z.literal('conditionalTargetKeywordGrant'),
      cardTypes: z.array(CardKindSchema).min(1),
      keyword: GrantableKeywordSchema,
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const types = effect.cardTypes.join(' ');
      const kw = GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword];
      const rem =
        effect.printedReminder === true && effect.keyword === 'indestructible'
          ? ' (Damage and effects that say "destroy" don\'t destroy it.)'
          : '';
      return `If it's ${withArticle(types)}, it gains ${kw} until end of turn.${rem}`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** One-way bite: target creature you control deals damage equal to its power to secondary target creature. */
    schema: z.strictObject({
      kind: z.literal('targetCreatureDealsPowerDamageToOtherTarget'),
      target: TargetSpecSchema,
      secondaryTarget: TargetSpecSchema,
    }),
    render: (effect, ctx) => `It deals damage equal to its power to ${ctx.who(effect.secondaryTarget)}.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl', 'thatCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    /** Deal base + controlled artifact count damage to target creature (Welding Sparks). */
    schema: z.strictObject({
      kind: z.literal('damageTargetEqualToBasePlusArtifactCount'),
      base: z.int().min(1),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.cardName} deals X damage to ${ctx.who(effect.target)}, where X is ${String(effect.base)} plus the number of artifacts you control.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    /** Put a counter on target creature, then put one on each creature you control with that counter. */
    schema: z.strictObject({
      kind: z.literal('putCounterThenOnAllControlledWithCounter'),
      counter: CounterKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const c = counterDisplay(effect.counter);
      return `Put ${withArticle(c)} counter on ${ctx.who(effect.target)}, then put ${withArticle(c)} counter on each creature you control with ${withArticle(c)} counter on it.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),
  defineEffectKind({
    /** May cast target instant card from your graveyard without paying mana cost; exile if it would go to graveyard. */
    schema: z.strictObject({
      kind: z.literal('castTargetInstantFromGraveyardFreeExile'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'You may cast target instant card from your graveyard without paying its mana cost. If that spell would be put into your graveyard, exile it instead.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal top card of library; if permanent card, may put onto battlefield; else may put on bottom. */
    schema: z.strictObject({
      kind: z.literal('revealTopPermanentToBattlefieldOrMayBottom'),
    }),
    render: () =>
      "Reveal the top card of your library. If it's a permanent card, you may put it onto the battlefield. Otherwise, you may put it on the bottom of your library.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Each player may scry N. */
    schema: z.strictObject({
      kind: z.literal('eachPlayerMayScry'),
      count: z.int().min(1).max(10),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const rem =
        effect.printedReminder === true && effect.count === 1
          ? ' (To scry 1, look at the top card of your library, then you may put that card on the bottom.)'
          : '';
      return `Each player may scry ${String(effect.count)}.${rem}`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** If this Vehicle attacked or blocked this combat, put a counter on it; if >= threshold, sac & draw N. */
    schema: z.strictObject({
      kind: z.literal('velocityCounterOrSacrificeDraw'),
      counter: CounterKindSchema,
      threshold: z.int().min(1),
      draw: z.int().min(1),
    }),
    render: (effect) =>
      `If this Vehicle attacked or blocked this combat, put ${withArticle(counterDisplay(effect.counter))} counter on it. Then if it has ${numberWord(effect.threshold)} or more ${counterDisplay(effect.counter)} counters on it, sacrifice it and draw ${numberWord(effect.draw)} cards.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Destroy target creature; gain life equal to its toughness (Noxious Gearhulk, Garruk, Apex Predator). */
    schema: z.strictObject({
      kind: z.literal('destroyTargetCreatureGainLifeEqualToToughness'),
      target: TargetSpecSchema,
      optional: z.literal(true).optional(),
      unconditional: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const lead = effect.optional === true ? 'You may destroy' : 'Destroy';
      const tail =
        effect.unconditional === true
          ? 'You gain life equal to its toughness.'
          : 'If a creature is destroyed this way, you gain life equal to its toughness.';
      return `${lead} ${ctx.who(effect.target)}. ${tail}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    /** Target creature can't be blocked by creatures with power <= maxPower this turn (Ghirapur Guide). */
    schema: z.strictObject({
      kind: z.literal('targetCreatureCantBeBlockedByLowPower'),
      target: TargetSpecSchema,
      maxPower: z.int().min(0),
    }),
    render: (effect, ctx) => {
      const who = ctx.who(effect.target);
      return `${who.charAt(0).toUpperCase()}${who.slice(1)} can't be blocked by creatures with power ${String(effect.maxPower)} or less this turn.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'unblockable' },
  }),
  defineEffectKind({
    /** Look at top N of target opponent's library, exile 1 face down, rest bottom random; cast with any mana while exiled. */
    schema: z.strictObject({
      kind: z.literal('lookOpponentTopExileOneFaceDownCastAnyMana'),
      count: z.int().min(1).max(10),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `Look at the top ${numberWord(effect.count)} cards of ${ctx.who(effect.target)}'s library, exile one of them face down, then put the rest on the bottom of that library in a random order. You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Search your library for an artifact card with mana value X or less, put it onto the battlefield, then shuffle. */
    schema: z.strictObject({
      kind: z.literal('searchLibraryArtifactUpToXToBattlefield'),
    }),
    render: () =>
      'Search your library for an artifact card with mana value X or less, put it onto the battlefield, then shuffle.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Create a colorless artifact token with "{T}, Sacrifice this token: Add one mana of any color." */
    schema: z.strictObject({
      kind: z.literal('createNamedArtifactManaToken'),
      name: z.string().min(1),
    }),
    render: (effect) =>
      `Create a colorless artifact token named ${effect.name} with "{T}, Sacrifice this token: Add one mana of any color."`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Untap all nonland permanents you control (Paradox Engine). */
    schema: z.strictObject({
      kind: z.literal('untapAllNonlandPermanentsYouControl'),
    }),
    render: () => 'Untap all nonland permanents you control.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Create an X/X colorless artifact creature token where X is creatures you control or triggering spell MV. */
    schema: z.strictObject({
      kind: z.literal('createDynamicArtifactCreatureToken'),
      subtype: z.string().min(1),
      countSource: z.enum(['creaturesYouControl', 'triggeringSpellManaValue']),
    }),
    render: (effect) => {
      const where =
        effect.countSource === 'creaturesYouControl'
          ? 'the number of creatures you control'
          : "that spell's mana value";
      return `Create an X/X colorless ${effect.subtype} artifact creature token, where X is ${where}.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Create a named legendary token tapped and attacking; exile it at end of combat (Kari Zev). */
    schema: z.strictObject({
      kind: z.literal('createTappedAttackingLegendaryTokenExileEndOfCombat'),
      name: z.string().min(1),
      power: z.int().min(0),
      toughness: z.int().min(0),
      colors: z.array(ColorSchema),
      subtypes: z.array(z.string().min(1)).min(1),
    }),
    render: (effect) => {
      const colorPhrase =
        effect.colors.length === 0 ? 'colorless' : effect.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      return `Create ${effect.name}, a legendary ${String(effect.power)}/${String(effect.toughness)} ${colorPhrase} ${effect.subtypes.join(' ')} creature token. ${effect.name} enters tapped and attacking. Exile that token at end of combat.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Put N +1/+1 counters on each creature you control and M loyalty counters on each other planeswalker you control. */
    schema: z.strictObject({
      kind: z.literal('putCountersOnCreaturesAndOtherPlaneswalkers'),
      creatureCount: z.int().min(1),
      planeswalkerCount: z.int().min(1),
    }),
    render: (effect) => {
      const creaturePart =
        effect.creatureCount === 1 ? 'a +1/+1 counter' : `${numberWord(effect.creatureCount)} +1/+1 counters`;
      const walkerPart =
        effect.planeswalkerCount === 1
          ? 'a loyalty counter'
          : `${numberWord(effect.planeswalkerCount)} loyalty counters`;
      return `Put ${creaturePart} on each creature you control and ${walkerPart} on each other planeswalker you control.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Search your library for up to N artifact cards with different names, put them onto the battlefield, then shuffle. */
    schema: z.strictObject({
      kind: z.literal('searchLibraryUpToDifferentNamedArtifactsToBattlefield'),
      maxCount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Search your library for up to ${numberWord(effect.maxCount)} artifact cards with different names, put them onto the battlefield, then shuffle.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Counter target colorless spell, or target spell / activated / triggered ability. */
    schema: z.strictObject({
      kind: z.literal('counterSpellMatching'),
      colorlessOnly: z.literal(true).optional(),
      allowAbilities: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.allowAbilities === true
        ? "Counter target spell, activated ability, or triggered ability. (Mana abilities can't be targeted.)"
        : effect.colorlessOnly === true
          ? 'Counter target colorless spell.'
          : 'Counter target spell.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Destroy target creature or Vehicle (CR 701.7). */
    schema: z.strictObject({
      kind: z.literal('destroyTargetCreatureOrVehicle'),
      target: TargetSpecSchema,
    }),
    render: () => 'Destroy target creature or Vehicle.',
    rules: { generatableTargets: [], handAuthoredTargets: ['targetPermanent'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    /** Gain control of target artifact/creature or creature/Vehicle until end of turn, untap it, and grant haste. */
    schema: z.strictObject({
      kind: z.literal('gainControlPermanentUntapHasteUntilEndOfTurn'),
      scopeFilter: z.enum(['artifactOrCreature', 'creatureOrVehicle']),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      effect.scopeFilter === 'creatureOrVehicle'
        ? 'Gain control of target creature or Vehicle until end of turn. Untap it. It gains haste until end of turn.'
        : 'Gain control of target artifact or creature until end of turn. Untap it. It gains haste until end of turn.',
    rules: { generatableTargets: [], handAuthoredTargets: ['targetPermanent'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'control' },
  }),
  defineEffectKind({
    /** Return any number of target nonland, nontoken permanents you control to hand, then draw that many cards. */
    schema: z.strictObject({
      kind: z.literal('returnAnyNumberNonlandNontokenYouControlAndDraw'),
    }),
    render: () =>
      "Return any number of target nonland, nontoken permanents you control to their owners' hands. Draw a card for each card returned to your hand this way.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Shuffle any number of target cards from your graveyard into your library. */
    schema: z.strictObject({
      kind: z.literal('shuffleAnyNumberFromYourGraveyardIntoLibrary'),
    }),
    render: () => 'Shuffle any number of target cards from your graveyard into your library.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 702.3b: this creature can attack this turn as though it didn't have defender. */
    schema: z.strictObject({
      kind: z.literal('canAttackAsThoughNoDefenderThisTurn'),
    }),
    render: () => "This creature can attack this turn as though it didn't have defender.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Tap and/or debuff target permanent and prohibit its activated abilities for the turn or until your next turn. */
    schema: z.strictObject({
      kind: z.literal('tapAndLockAbilities'),
      tap: z.literal(true).optional(),
      untilYourNextTurn: z.literal(true).optional(),
      powerDelta: z.int().min(-10).max(0).optional(),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      effect.untilYourNextTurn === true && effect.powerDelta !== undefined
        ? `Until your next turn, up to one target creature gets ${String(effect.powerDelta)}/-0 and its activated abilities can't be activated.`
        : "Tap target creature or planeswalker. Its activated abilities can't be activated this turn.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'tap' },
  }),
  defineEffectKind({
    /** Prevent all damage that would be dealt to you this turn by a source of your choice. */
    schema: z.strictObject({
      kind: z.literal('preventDamageFromChosenSourceThisTurn'),
    }),
    render: () => 'Prevent all damage that would be dealt to you this turn by a source of your choice.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** You may sacrifice a matching permanent; if you do, put +1/+1 counters on self and/or drain opponents. */
    schema: z.strictObject({
      kind: z.literal('optionalSacrificeAndRewards'),
      sacrificeCardType: z.enum(['artifact', 'creature']),
      selfPlusOneCounters: z.int().min(0).max(10).optional(),
      eachOpponentLosesLife: z.int().min(0).max(10).optional(),
    }),
    render: (effect) => {
      const noun = withArticle(effect.sacrificeCardType);
      const parts: string[] = [];
      if (effect.selfPlusOneCounters !== undefined && effect.selfPlusOneCounters > 0) {
        parts.push(
          `put ${numberWord(effect.selfPlusOneCounters)} +1/+1 ${effect.selfPlusOneCounters === 1 ? 'counter' : 'counters'} on this creature`,
        );
      }
      if (effect.eachOpponentLosesLife !== undefined && effect.eachOpponentLosesLife > 0) {
        parts.push(`each opponent loses ${String(effect.eachOpponentLosesLife)} life`);
      }
      return `You may sacrifice ${noun}. If you do, ${parts.join(' and ')}.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Creatures with no counters on them get +P/+T until end of turn. */
    schema: z.strictObject({
      kind: z.literal('pumpCreaturesWithoutCountersUntilEndOfTurn'),
      power: z.int().min(-10).max(10),
      toughness: z.int().min(-10).max(10),
    }),
    render: (effect) => {
      const fmt = (n: number) => (n >= 0 ? `+${String(n)}` : String(n));
      return `Creatures with no counters on them get ${fmt(effect.power)}/${fmt(effect.toughness)} until end of turn.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Creatures without the named keyword can't block this turn. */
    schema: z.strictObject({
      kind: z.literal('creaturesWithoutKeywordCantBlockThisTurn'),
      keyword: KeywordSchema,
    }),
    render: (effect) => `Creatures without ${effect.keyword} can't block this turn.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return up to one card of each named card type from your graveyard to your hand. */
    schema: z.strictObject({
      kind: z.literal('returnUpToOneOfEachTypeFromGraveyard'),
      types: z
        .array(z.enum(['artifact', 'enchantment', 'creature', 'planeswalker', 'instant', 'sorcery']))
        .min(1)
        .max(3),
    }),
    render: (effect) => {
      const clauses = effect.types.map((t) => `up to one target ${t} card`);
      return `Return ${clauses.join(' and ')} from your graveyard to your hand.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Destroy X target artifacts and create X creature tokens. */
    schema: z.strictObject({
      kind: z.literal('destroyXArtifactsAndCreateTokens'),
      tokenPower: z.int().min(0).max(10),
      tokenToughness: z.int().min(0).max(10),
      tokenColor: ColorSchema,
      tokenSubtype: z.string().min(1),
    }),
    render: (effect) =>
      `Destroy X target artifacts. Create X ${String(effect.tokenPower)}/${String(effect.tokenToughness)} ${COLOR_WORDS[effect.tokenColor]} ${effect.tokenSubtype} creature tokens.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return X target cards from your graveyard to your hand and exile this spell. */
    schema: z.strictObject({
      kind: z.literal('returnXCardsFromGraveyardAndExileSelf'),
    }),
    render: (_effect, ctx) =>
      `Return X target cards from your graveyard to your hand. Exile ${ctx.cardName}.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Move any number of +1/+1 counters from this creature onto another target creature. */
    schema: z.strictObject({
      kind: z.literal('movePlusOneCountersFromSelfToTarget'),
      optional: z.literal(true).optional(),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      effect.optional === true
        ? 'You may move any number of +1/+1 counters from this creature onto another target creature.'
        : 'Move any number of +1/+1 counters from this creature onto another target creature.',
    rules: { generatableTargets: [], handAuthoredTargets: ['targetCreature'], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'counters' },
  }),
  defineEffectKind({
    /** Gain 1 life for each spell you've cast this turn. */
    schema: z.strictObject({
      kind: z.literal('gainLifePerSpellCastThisTurn'),
    }),
    render: () => "You gain 1 life for each spell you've cast this turn.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** This creature gains your choice of one of the listed keywords until end of turn. */
    schema: z.strictObject({
      kind: z.literal('grantChoiceOfKeywordsUntilEndOfTurn'),
      keywords: z.array(GrantableKeywordSchema).min(2).max(5),
    }),
    render: (effect) => {
      const names = effect.keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]);
      const joined = `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]!}`;
      return `This creature gains your choice of ${joined} until end of turn.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** This creature gets +A/+B or +C/+D until end of turn. */
    schema: z.strictObject({
      kind: z.literal('pumpChoiceUntilEndOfTurn'),
      powerA: z.int().min(-10).max(10),
      toughnessA: z.int().min(-10).max(10),
      powerB: z.int().min(-10).max(10),
      toughnessB: z.int().min(-10).max(10),
    }),
    render: (effect) => {
      const fmt = (n: number) => (n >= 0 ? `+${String(n)}` : String(n));
      return `This creature gets ${fmt(effect.powerA)}/${fmt(effect.toughnessA)} or ${fmt(effect.powerB)}/${fmt(effect.toughnessB)} until end of turn.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Deal N damage divided as you choose among up to M target attacking or blocking creatures. */
    schema: z.strictObject({
      kind: z.literal('dividedDamageToCombatCreatures'),
      amount: z.int().min(1).max(10),
      maxTargets: z.int().min(1).max(5),
    }),
    render: (effect, ctx) =>
      `${ctx.cardName} deals ${String(effect.amount)} damage divided as you choose among one, two, or three target attacking or blocking creatures.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Deal X damage divided among creatures where X is the greatest power among creatures you control. */
    schema: z.strictObject({
      kind: z.literal('dividedDamageByGreatestPower'),
    }),
    render: (_effect, ctx) =>
      `${ctx.cardName} deals X damage divided as you choose among any number of target creatures, where X is the greatest power among creatures you control as you cast this spell.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target opponent may have you draw N cards; otherwise mill N cards and deal total mana value damage to them. */
    schema: z.strictObject({
      kind: z.literal('punisherDrawOrMillDamage'),
      count: z.int().min(1).max(5),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Target opponent may have you draw ${numberWord(effect.count)} cards. If the player doesn't, you mill ${numberWord(effect.count)} cards, then this creature deals damage to that player equal to the total mana value of those cards.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['targetOpponent'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    /** Each player chooses an artifact, a creature, an enchantment, and a planeswalker from nonland permanents they control and sacrifices the rest. */
    schema: z.strictObject({
      kind: z.literal('eachPlayerKeepsOneOfEachType'),
    }),
    render: () =>
      'Each player chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Choose target creature, exile top card of library; deal MV damage to that creature or may play that card this turn. */
    schema: z.strictObject({
      kind: z.literal('exileTopDamageTargetOrPlayThisTurn'),
      target: TargetSpecSchema,
    }),
    render: (_effect, ctx) =>
      `Choose target creature. Exile the top card of your library. You may have ${ctx.cardName} deal damage to that creature equal to the exiled card's mana value. If you don't, you may play that card until end of turn.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['targetCreature'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    /** Target artifact you control gains an activated tap ability for as long as you control this creature. */
    schema: z.strictObject({
      kind: z.literal('grantActivatedAbilityWhileControlled'),
      grantKind: z.enum(['tapDraw', 'tapDeal2AnyTarget']),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      effect.grantKind === 'tapDraw'
        ? 'Target artifact you control gains "{T}: Draw a card" for as long as you control this creature.'
        : 'Target artifact you control gains "{T}: This artifact deals 2 damage to any target" for as long as you control this creature.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetArtifactYouControl', 'targetPermanentYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'animate' },
  }),
  defineEffectKind({
    /** Until your next turn, target player dealt combat damage by this creature this turn can't cast noncreature spells. */
    schema: z.strictObject({
      kind: z.literal('targetPlayerDamagedBySourceCantCastNoncreature'),
      target: TargetSpecSchema,
    }),
    render: (_effect, ctx) =>
      `Until your next turn, target player who was dealt combat damage by ${ctx.cardName} this turn can't cast noncreature spells.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return triggering artifact card to your hand unless target opponent takes N damage. */
    schema: z.strictObject({
      kind: z.literal('returnTriggeringArtifactUnlessOpponentTakesDamage'),
      damage: z.int().min(1).max(10),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Return that card to your hand unless target opponent has this enchantment deal ${String(effect.damage)} damage to them.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['targetOpponent'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    /** Put a creature card with mana value equal to the number of charge counters on this artifact from your hand onto the battlefield. */
    schema: z.strictObject({
      kind: z.literal('putCreatureFromHandMatchingChargeCounters'),
    }),
    render: () =>
      'You may put a creature card with mana value equal to the number of charge counters on this artifact from your hand onto the battlefield.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** If a +1/+1 counter was put on a permanent under your control this turn, put a +1/+1 counter on this creature. */
    schema: z.strictObject({
      kind: z.literal('putPlusOneCounterIfPutCounterThisTurn'),
    }),
    render: () =>
      'If a +1/+1 counter was put on a permanent under your control this turn, put a +1/+1 counter on this creature.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** If you control the artifact with the greatest mana value or tied for greatest, draw a card. */
    schema: z.strictObject({
      kind: z.literal('drawIfControlGreatestArtifactManaValue'),
    }),
    render: () =>
      'If you control the artifact with the greatest mana value or tied for the greatest mana value, draw a card.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return target artifact card from your graveyard with lesser mana value than the dying artifact to your hand. */
    schema: z.strictObject({
      kind: z.literal('returnLesserManaValueArtifactFromGraveyard'),
    }),
    render: () => 'Return to your hand target artifact card in your graveyard with lesser mana value.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target creature gets +X/-X until end of turn, where X is the number of artifacts you control. */
    schema: z.strictObject({
      kind: z.literal('pumpTargetByArtifactCountPlusMinus'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Target creature gets +X/-X until end of turn, where X is the number of artifacts you control.',
    rules: { generatableTargets: [], handAuthoredTargets: ['targetCreature'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'pump' },
  }),
  defineEffectKind({
    /** Create an emblem limiting opponents to untapping at most two permanents during their untap steps. */
    schema: z.strictObject({
      kind: z.literal('createEmblemOpponentsUntapAtMostTwo'),
    }),
    render: () =>
      'You get an emblem with "Your opponents can\'t untap more than two permanents during their untap steps."',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Create an emblem that animates an artifact you control into a 5/5 artifact creature at beginning of combat. */
    schema: z.strictObject({
      kind: z.literal('createEmblemAnimateArtifactAtCombat'),
    }),
    render: () =>
      'You get an emblem with "At the beginning of combat on your turn, target artifact you control becomes an artifact creature with base power and toughness 5/5."',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** You may attach this Equipment to the triggering creature. */
    schema: z.strictObject({
      kind: z.literal('mayAttachSelfToTriggeringCreature'),
    }),
    render: () => 'You may attach this Equipment to it.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Sacrifice an artifact or creature as cost and draw cards equal to its mana value. */
    schema: z.strictObject({
      kind: z.literal('sacrificeArtifactOrCreatureDrawManaValue'),
    }),
    render: () =>
      'As an additional cost to cast this spell, sacrifice an artifact or creature.\nDraw cards equal to the mana value of the sacrificed permanent.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return a permanent you control to hand as additional cost and counter target spell. */
    schema: z.strictObject({
      kind: z.literal('returnPermanentYouControlAndCounterSpell'),
    }),
    render: () =>
      "As an additional cost to cast this spell, return a permanent you control to its owner's hand.\nCounter target spell.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Sacrifice X creatures and destroy X target creatures. */
    schema: z.strictObject({
      kind: z.literal('sacrificeXCreaturesDestroyXCreatures'),
    }),
    render: () =>
      'As an additional cost to cast this spell, sacrifice X creatures.\nDestroy X target creatures.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Choose one or both: create a token copy of target artifact, and/or target creature (also an artifact). */
    schema: z.strictObject({
      kind: z.literal('copyArtifactAndOrCreature'),
    }),
    render: () =>
      "Choose one or both —\n• Create a token that's a copy of target artifact.\n• Create a token that's a copy of target creature, except it's an artifact in addition to its other types.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Tap X untapped artifacts you control, look at top X cards, put one into hand and rest on bottom. */
    schema: z.strictObject({
      kind: z.literal('tapXArtifactsLookTopXTakeOne'),
    }),
    render: () =>
      'Look at the top X cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal top card of library; if it's a spell with lesser mana value than the first spell cast, may cast it free; else put into hand. */
    schema: z.strictObject({
      kind: z.literal('exileTopCastIfLesserManaValueOrHand'),
    }),
    render: () =>
      "Reveal the top card of your library. You may cast it without paying its mana cost if it's a spell with lesser mana value. If you don't cast it, put it into your hand.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Look at top ten cards, exile up to two creatures, shuffle; opponent may put one onto battlefield, you put the rest onto battlefield. */
    schema: z.strictObject({
      kind: z.literal('dubiousChallengeSplit'),
    }),
    render: () =>
      'Look at the top ten cards of your library, exile up to two creature cards from among them, then shuffle. Target opponent may choose one of the exiled cards and put it onto the battlefield under their control. Put the rest onto the battlefield under your control.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Deal N damage to the controller of the enchanted permanent. */
    schema: z.strictObject({
      kind: z.literal('dealDamageToEnchantedPermanentController'),
      amount: z.int().min(1).max(10),
    }),
    render: (effect) => `This Aura deals ${String(effect.amount)} damage to enchanted artifact's controller.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return the enchanted permanent's card from graveyard to its owner's hand. */
    schema: z.strictObject({
      kind: z.literal('returnEnchantedCardToHand'),
    }),
    render: () => "Return that card to its owner's hand.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Deal large fixed damage (above the generator 12 cap, e.g. 50) to any target. */
    schema: z.strictObject({
      kind: z.literal('dealUnboundedDamage'),
      amount: z.int().min(1).max(100),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => `${ctx.cardName} deals ${String(effect.amount)} damage to any target.`,
    rules: { generatableTargets: [], handAuthoredTargets: ['anyTarget'], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
] as const;
