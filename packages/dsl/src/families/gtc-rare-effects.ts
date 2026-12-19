import { z } from 'zod';
import { ChosenXSchema } from '../amount';
import { ManaCostSchema, formatManaCost } from '../mana';
import { TargetSpecSchema } from '../targets';
import { COLOR_WORDS, CardKindSchema, ColorSchema, KEYWORD_PRINT_NAMES, KeywordSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'] as const;
function wordCount(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

export const gtcRareEffectsFamily = [
  defineEffectKind({
    /** CR 101.4: for each opponent, perform one Primordial-class per-opponent action. */
    schema: z.strictObject({
      kind: z.literal('forEachOpponentPrimordial'),
      action: z.enum([
        'castInstantOrSorceryFromGraveyard',
        'reanimateCreatureFromGraveyard',
        'exileCreatureOwnerGainsPowerLife',
        'threatenCreatureUntapHaste',
        'destroyNoncreatureSearchForestTapped',
      ]),
    }),
    render: (effect) => {
      switch (effect.action) {
        case 'castInstantOrSorceryFromGraveyard':
          return "For each opponent, you may cast up to one target instant or sorcery card from that player's graveyard without paying its mana cost. If a spell cast this way would be put into a graveyard, exile it instead.";
        case 'reanimateCreatureFromGraveyard':
          return "For each opponent, you may put up to one target creature card from that player's graveyard onto the battlefield under your control.";
        case 'exileCreatureOwnerGainsPowerLife':
          return 'For each opponent, exile up to one target creature that player controls and that player gains life equal to its power.';
        case 'threatenCreatureUntapHaste':
          return 'For each opponent, gain control of up to one target creature that player controls until end of turn. Untap those creatures. They gain haste until end of turn.';
        case 'destroyNoncreatureSearchForestTapped':
          return 'For each opponent, destroy target noncreature permanent that player controls. For each permanent destroyed this way, search your library for a Forest card and put that card onto the battlefield tapped. Then shuffle.';
      }
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 707.9: this land becomes a copy of target land, except it keeps this activated ability. */
    schema: z.strictObject({
      kind: z.literal('becomeCopyOfTargetLandKeepingAbility'),
      target: TargetSpecSchema,
    }),
    render: () => 'This land becomes a copy of target land, except it has this ability.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 707.9: this creature may become a copy of the triggering graveyard creature card, keeping name, legendary, hexproof, and this ability. */
    schema: z.strictObject({
      kind: z.literal('becomeCopyOfTriggeringCreatureCardKeepingTraits'),
      keepHexproof: z.literal(true),
    }),
    render: (_effect, ctx) => {
      const shortName = ctx.cardName.split(',')[0] ?? ctx.cardName;
      return `You may have ${shortName} become a copy of that card, except its name is ${ctx.cardName}, it's legendary in addition to its other types, and it has hexproof and this ability.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 306.5: put a loyalty counter on this planeswalker for each creature target opponent controls. */
    schema: z.strictObject({
      kind: z.literal('putLoyaltyPerTargetOpponentCreature'),
      target: TargetSpecSchema,
    }),
    render: (_effect, ctx) => {
      const shortName = ctx.cardName.split(',')[0] ?? ctx.cardName;
      return `Put a loyalty counter on ${shortName} for each creature target opponent controls.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 306 / 613: until end of turn, this planeswalker becomes a creature with P/T equal to its loyalty counters, gains indestructible, stays a planeswalker, and prevents all damage to it this turn. */
    schema: z.strictObject({
      kind: z.literal('animatePlaneswalkerEqualToLoyalty'),
      subtypes: z.array(z.string().min(1)).min(1).max(4),
    }),
    render: (effect, ctx) => {
      const shortName = ctx.cardName.split(',')[0] ?? ctx.cardName;
      return `Until end of turn, ${shortName} becomes a ${effect.subtypes.join(' ')} creature with power and toughness each equal to the number of loyalty counters on him and gains indestructible. He's still a planeswalker. Prevent all damage that would be dealt to him this turn.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.10: exile all other permanents on the battlefield. */
    schema: z.strictObject({
      kind: z.literal('exileAllOtherPermanents'),
    }),
    render: () => 'Exile all other permanents.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.16: look at the top card of your library; if it matches cardType, you may reveal it and put it into your hand. */
    schema: z.strictObject({
      kind: z.literal('lookAtTopMayRevealCardTypeToHand'),
      cardType: CardKindSchema,
    }),
    render: (effect) =>
      `Look at the top card of your library. If it's a ${effect.cardType} card, you may reveal it and put it into your hand.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.5: counter target spell unless its controller pays {X}, where X is the greatest power among creatures you control. */
    schema: z.strictObject({
      kind: z.literal('counterSpellUnlessPaysGreatestPower'),
    }),
    render: () =>
      'Counter target spell unless its controller pays {X}, where X is the greatest power among creatures you control.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'counters' },
  }),
  defineEffectKind({
    /** CR 613.1f: choose one of the listed keywords; creatures you control gain that ability until end of turn. */
    schema: z.strictObject({
      kind: z.literal('chooseCombatKeywordForTeam'),
      keywords: z.array(KeywordSchema).min(2).max(5),
    }),
    render: (effect) => {
      const names = effect.keywords.map((k) => KEYWORD_PRINT_NAMES[k]);
      const list =
        names.length === 2
          ? `${names[0]} or ${names[1]}`
          : `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]}`;
      return `Choose ${list}. Creatures you control gain that ability until end of turn.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 121 / 402.3: draw cards equal to library size, put one from hand on top, no max hand size until your next turn. */
    schema: z.strictObject({
      kind: z.literal('drawLibraryPutOneOnTopNoMaxHandSize'),
    }),
    render: () =>
      'Draw cards equal to the number of cards in your library, then put a card from your hand on top of your library. You have no maximum hand size until your next turn.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.10: exile top N cards of that player's library, then put a creature card from among them onto the battlefield under your control. */
    schema: z.strictObject({
      kind: z.literal('exileTopAndPutCreatureOntoBattlefield'),
      count: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Exile the top ${wordCount(effect.count)} cards of that player's library, then put a creature card from among them onto the battlefield under your control.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 613.1b: gain control of all artifacts that player controls. */
    schema: z.strictObject({
      kind: z.literal('gainControlOfAllArtifactsPlayerControls'),
    }),
    render: () => 'Gain control of all artifacts that player controls.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 601.2d / 101.2: deal X damage divided as you choose among any number of targets; tap damaged creatures; damaged players can't cast noncreature spells this turn. */
    schema: z.strictObject({
      kind: z.literal('dividedXDamageTapAndLockNoncreature'),
      amount: ChosenXSchema,
    }),
    render: (_effect, ctx) =>
      `${ctx.cardName} deals X damage divided as you choose among any number of targets. Tap each creature dealt damage this way. Players dealt damage this way can't cast noncreature spells this turn.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
  defineEffectKind({
    /** CR 607.2a: draw a card, then exile a card from your hand face down linked to this permanent. */
    schema: z.strictObject({
      kind: z.literal('drawThenExileFromHandLinked'),
    }),
    render: () => 'Draw a card, then exile a card from your hand face down.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 607.2a: return a card exiled with this creature to its owner's hand. */
    schema: z.strictObject({
      kind: z.literal('returnLinkedExiledToHand'),
    }),
    render: () => "Return a card exiled with this creature to its owner's hand.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.16: reveal the top N cards of your library, put matching cards into hand and the rest into graveyard. */
    schema: z.strictObject({
      kind: z.literal('revealTopPutMatchingToHandRestGraveyard'),
      count: z.int().min(1).max(10),
      cardType: CardKindSchema,
    }),
    render: (effect) =>
      `Reveal the top ${wordCount(effect.count)} cards of your library. Put all ${effect.cardType} cards revealed this way into your hand and the rest into your graveyard.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 111.3: create a creature token with an activated ability that returns a card with this card's name from your graveyard to the battlefield. */
    schema: z.strictObject({
      kind: z.literal('createTokenWithReanimateNamedAbility'),
      colors: z.array(ColorSchema).min(1).max(5),
      subtype: z.string().min(1),
      power: z.int().min(0).max(12),
      toughness: z.int().min(1).max(12),
      cost: ManaCostSchema,
    }),
    render: (effect, ctx) => {
      const colorText = effect.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      return `Create a ${String(effect.power)}/${String(effect.toughness)} ${colorText} ${effect.subtype} creature token. It has "${formatManaCost(effect.cost)}, {T}, Sacrifice this token: Return a card named ${ctx.cardName} from your graveyard to the battlefield."`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 603.7: create a delayed trigger for this turn causing opponents to lose life whenever a card enters their graveyard. */
    schema: z.strictObject({
      kind: z.literal('createDelayedOpponentGraveyardLifeLoss'),
      amount: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `Whenever a card is put into an opponent's graveyard from anywhere this turn, that player loses ${String(effect.amount)} life.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.16: each player reveals the top card of their library, loses life equal to its mana value, then puts it into their hand. */
    schema: z.strictObject({
      kind: z.literal('eachPlayerRevealTopLoseLifeAndDraw'),
    }),
    render: () =>
      "Each player reveals the top card of their library, loses life equal to that card's mana value, then puts it into their hand.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.19: search your library for N creature cards; if all have different names, put one at random into hand and shuffle the rest. */
    schema: z.strictObject({
      kind: z.literal('searchDistinctCreaturesRandomToHand'),
      count: z.int().min(2).max(5),
    }),
    render: (effect) =>
      `Search your library for ${wordCount(effect.count)} creature cards and reveal them. If you reveal ${wordCount(effect.count)} cards with different names, choose one of them at random and put that card into your hand. Shuffle the rest into your library.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.20 / 601.2: shuffle library, reveal top card; if nonland may cast free, if land put onto battlefield and return this spell to hand. */
    schema: z.strictObject({
      kind: z.literal('shuffleRevealTopCastOrPutLandAndBounce'),
    }),
    render: (_effect, ctx) =>
      `Shuffle your library, then reveal the top card. If it's a nonland card, you may cast it without paying its mana cost. If it's a land card, you may put it onto the battlefield and return ${ctx.cardName} to its owner's hand.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 119.4 / 701.16: pay any amount of life; target opponent reveals that many cards from hand, choose one and exile it. */
    schema: z.strictObject({
      kind: z.literal('payAnyLifeRevealHandExileOne'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Pay any amount of life. Target opponent reveals that many cards from their hand. You choose one of them and exile it.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'discard' },
  }),
  defineEffectKind({
    /** CR 509 / 701.8: defending player discards N cards. */
    schema: z.strictObject({
      kind: z.literal('defendingPlayerDiscards'),
      count: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `Defending player discards ${effect.count === 1 ? 'a card' : `${wordCount(effect.count)} cards`}.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'discard' },
  }),
  defineEffectKind({
    /** CR 509 / 701.7: destroy an artifact or enchantment defending player controls. */
    schema: z.strictObject({
      kind: z.literal('destroyArtifactOrEnchantmentDefendingPlayerControls'),
    }),
    render: () => 'Destroy target artifact or enchantment defending player controls.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),
  defineEffectKind({
    /** CR 701.17: this permanent's controller sacrifices it, then draws N cards. */
    schema: z.strictObject({
      kind: z.literal('controllerSacrificesSourceAndDraws'),
      drawCount: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `This Aura's controller sacrifices it, then draws ${effect.drawCount === 1 ? 'a card' : `${wordCount(effect.drawCount)} cards`}.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 605.1b: enchanted land's controller adds an additional one mana of any color. */
    schema: z.strictObject({
      kind: z.literal('enchantedLandControllerAddsAnyColorMana'),
    }),
    render: () => 'Its controller adds an additional one mana of any color.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
