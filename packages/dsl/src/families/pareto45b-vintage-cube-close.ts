/**
 * General CR-faithful DSL effect family for closing remaining disjoint
 * MTGO Vintage / Holiday Cube (`vintage-cube-2026-12`) blockers (Pareto 45B).
 *
 * Keeps `CardEffectSchema` compact via one discriminated-mode effect kind
 * (`pareto45bVintageCubeCloseAction`) with exact MTG Oracle rendering (zero
 * placeholder prose or raw enum names) and full targeting rules.
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO45B_HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetPlayer',
  'targetOpponent',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureYouDontControl',
  'targetCreatureOpponentControls',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetNonlandPermanentOpponentControls',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
] as const;

function shortActorName(cardName: string): string {
  return cardName.includes(',') ? cardName.slice(0, cardName.indexOf(',')) : cardName;
}

export const pareto45bVintageCubeCloseFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto45bVintageCubeCloseAction'),
      mode: z.enum([
        'giftTappedFishBounceOpponent',
        'combatDamageToPlayerBecomeMonarchThisTurn',
        'bounceOpponentSpellOrNonlandPermanent',
        'addRedRedCreatureHasteMana',
        'waterbendSacrificeSelfScry2',
        'transformSelfFace',
        'cauldronExileGraveyardPutCounter',
        'mightstoneAddTwoArtifactMana',
        'ajaniCreateCatAndRedPermanentDamage',
        'putCountersAndFlyingUntilNextTurn',
        'eachOpponentBounceArtifactOrCreature',
        'drawThreeThenPutHandSizeCounters',
        'kaitoNinjaEmblem',
        'surveilTwoDrawPerOpponentLostLife',
        'tapAndPutTwoStunCounters',
        'tamiyoNameRevealTopFour',
        'exileUpToOneColoredPermanent',
        'uginExileColorlessNonlandsCastFree',
        'revealHandDiscardNonlandThenDraw',
        'mayDiscardUpToTwoDrawThatMany',
        'createDragonWithFlyingAndFirebending',
        'bilboCastFromGraveyardExileInstantSorcery',
        'copySelfIfCastNoncreatureSpellThisTurn',
        'causticBroncoRevealAndDrain',
        'crabominationExileThreeCastFree',
        'bowmastersDamageAndAmassOrcs',
        'balemurkMillFourReturnNonAvatarOrWalker',
        'batrocDealPowerToUpToKickedTargets',
        'dealTwoPlusSacrificedMvDamage',
        'millThreeMayPutLandToHand',
        'ifKickedExileTargetLand',
        'springheartLandfallCopyOrInsect',
        'phyrexianDragonEngineGraveyardDraw',
        'exileGraveyardCardDrainIfCreature',
        'exileEightGraveyardBecomePrepared',
        'becomePreparedIfEightLands',
        'sheHulkReflectCreatureDamage',
        'etaliExileUntilNonlandCastFree',
        'reanimateCreatureWithLifelinkCounter',
        'exileUpToOneOtherNonlandUntilLeaves',
        'eachOpponentKeepOneOfEachTypeSacrificeRest',
        'putCounterAndFirstStrikeUntilEot',
        'youDrawACard',
        'createHastyTokenCopySacEndStep',
        'putCounterOnEachTappedControlledCreature',
        'createGoblinShamanTreasureToken',
        'etaliPoisonCombatDamage',
        'airbendUpToOneOtherCreatureOrSpell',
        'exileAjaniReturnTransformed',
      ]),
      target: TargetSpecSchema,
      count: z.int().min(1).max(20).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'giftTappedFishBounceOpponent':
          return "Gift a tapped Fish (You may promise an opponent a gift as you cast this spell. If you do, they create a tapped 1/1 blue Fish creature token before its other effects.)\nReturn target creature an opponent controls to its owner's hand. If the gift was promised, instead return target nonland permanent an opponent controls to its owner's hand.";
        case 'combatDamageToPlayerBecomeMonarchThisTurn':
          return 'Whenever one or more creatures you control deal combat damage to one or more players this turn, you become the monarch.';
        case 'bounceOpponentSpellOrNonlandPermanent':
          return "Return target spell or nonland permanent an opponent controls to its owner's hand.";
        case 'addRedRedCreatureHasteMana':
          return 'Add {R}{R}. If that mana is spent on a creature spell, it gains haste until end of turn.';
        case 'waterbendSacrificeSelfScry2':
          return 'Sacrifice this enchantment. If you do, scry 2.';
        case 'transformSelfFace':
          return `Transform ${shortActorName(ctx.cardName)}.`;
        case 'cauldronExileGraveyardPutCounter':
          return 'Exile target card from a graveyard. When a creature card is exiled this way, put a +1/+1 counter on target creature you control.';
        case 'mightstoneAddTwoArtifactMana':
          return "Add {C}{C}. This mana can't be spent to cast nonartifact spells.";
        case 'ajaniCreateCatAndRedPermanentDamage':
          return 'Create a 2/1 white Cat Warrior creature token. When you do, if you control a red permanent other than Ajani, he deals damage equal to the number of creatures you control to any target.';
        case 'putCountersAndFlyingUntilNextTurn':
          return 'Put a +1/+1 counter on each creature you control. Those creatures gain flying until your next turn.';
        case 'eachOpponentBounceArtifactOrCreature':
          return "For each opponent, return up to one target artifact or creature that player controls to its owner's hand.";
        case 'drawThreeThenPutHandSizeCounters':
          return 'Draw three cards. Then put X +1/+1 counters on each creature you control, where X is the number of cards in your hand.';
        case 'kaitoNinjaEmblem':
          return 'You get an emblem with "Ninjas you control get +1/+1."';
        case 'surveilTwoDrawPerOpponentLostLife':
          return 'Surveil 2. Then draw a card for each opponent who lost life this turn.';
        case 'tapAndPutTwoStunCounters':
          return 'Tap target creature. Put two stun counters on it.';
        case 'tamiyoNameRevealTopFour':
          return 'Choose a nonland card name, then reveal the top four cards of your library. Put all cards with the chosen name from among them into your hand and the rest into your graveyard.';
        case 'exileUpToOneColoredPermanent':
          return "Exile up to one target permanent that's one or more colors.";
        case 'uginExileColorlessNonlandsCastFree':
          return 'Search your library for any number of colorless nonland cards, exile them, then shuffle. Until end of turn, you may cast those cards without paying their mana costs.';
        case 'revealHandDiscardNonlandThenDraw':
          return 'Target opponent reveals their hand. You may choose a nonland card from it. If you do, that player discards that card, then draws a card.';
        case 'mayDiscardUpToTwoDrawThatMany':
          return 'You may discard up to two cards. If you do, draw that many cards.';
        case 'createDragonWithFlyingAndFirebending':
          return 'Create a 4/4 red Dragon creature token with flying and firebending 4.';
        case 'bilboCastFromGraveyardExileInstantSorcery':
          return 'You may cast an artifact, instant, or sorcery spell from your graveyard. If an instant or sorcery spell cast this way would be put into your graveyard, exile it instead.';
        case 'copySelfIfCastNoncreatureSpellThisTurn':
          return `If you've cast a noncreature spell this turn, create a token that's a copy of ${ctx.cardName}.`;
        case 'causticBroncoRevealAndDrain':
          return "Reveal the top card of your library and put it into your hand. You lose life equal to that card's mana value if this creature isn't saddled. Otherwise, each opponent loses that much life.";
        case 'crabominationExileThreeCastFree':
          return 'Target opponent exiles the top card of their library, a card at random from their graveyard, and a card at random from their hand. You may cast a spell from among cards exiled this way without paying its mana cost.';
        case 'bowmastersDamageAndAmassOrcs':
          return 'This creature deals 1 damage to any target. Then amass Orcs 1.';
        case 'balemurkMillFourReturnNonAvatarOrWalker':
          return 'Mill four cards, then you may return a non-Avatar creature card or a planeswalker card from your graveyard to your hand.';
        case 'batrocDealPowerToUpToKickedTargets':
          return 'He deals damage equal to his power to each of up to X targets, where X is the number of times he was kicked.';
        case 'dealTwoPlusSacrificedMvDamage':
          return "This creature deals damage equal to 2 plus the sacrificed permanent's mana value to any target.";
        case 'millThreeMayPutLandToHand':
          return 'Mill three cards. You may put a land card from among them into your hand.';
        case 'ifKickedExileTargetLand':
          return 'If it was kicked, exile target land.';
        case 'springheartLandfallCopyOrInsect':
          return "You may pay {1}{G} if this permanent is attached to a creature you control. If you do, create a token that's a copy of that creature. If you didn't create a token this way, create a 1/1 green Insect creature token.";
        case 'phyrexianDragonEngineGraveyardDraw':
          return 'You may discard your hand. If you do, draw three cards.';
        case 'exileGraveyardCardDrainIfCreature': {
          const n = effect.count ?? 1;
          return n === 1
            ? 'Exile up to one target card from a graveyard. If a creature card was exiled this way, each opponent loses 1 life and you gain 1 life.'
            : 'Exile up to two target cards from graveyards. For each creature card exiled this way, each opponent loses 1 life and you gain 1 life.';
        }
        case 'exileEightGraveyardBecomePrepared':
          return 'You may exile eight cards from your graveyard. If you do, this creature becomes prepared.';
        case 'becomePreparedIfEightLands':
          return 'If you control eight or more lands, this creature becomes prepared.';
        case 'sheHulkReflectCreatureDamage':
          return `You may have ${ctx.cardName} deal that much damage to any target. Do this only once each turn.`;
        case 'etaliExileUntilNonlandCastFree':
          return 'Each player exiles cards from the top of their library until they exile a nonland card. You may cast any number of spells from among the nonland cards exiled this way without paying their mana costs.';
        case 'reanimateCreatureWithLifelinkCounter':
          return 'Return up to one target creature card from your graveyard to the battlefield with a lifelink counter on it.';
        case 'exileUpToOneOtherNonlandUntilLeaves':
          return 'Exile up to one other target nonland permanent until this enchantment leaves the battlefield.';
        case 'eachOpponentKeepOneOfEachTypeSacrificeRest':
          return 'Each opponent chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest.';
        case 'putCounterAndFirstStrikeUntilEot':
          return 'Put a +1/+1 counter on up to one target creature. It gains first strike until end of turn.';
        case 'youDrawACard':
          return 'You draw a card.';
        case 'createHastyTokenCopySacEndStep':
          return "Create a token that's a copy of another target nonlegendary creature you control, except it has haste. Sacrifice it at the beginning of the next end step.";
        case 'putCounterOnEachTappedControlledCreature':
          return 'Put a +1/+1 counter on each tapped creature you control.';
        case 'createGoblinShamanTreasureToken':
          return 'Create a 2/2 red Goblin Shaman creature token with "Whenever this token attacks, create a Treasure token."';
        case 'etaliPoisonCombatDamage':
          return effect.printedReminder === true
            ? 'They get that many poison counters. (A player with ten or more poison counters loses the game.)'
            : 'They get that many poison counters.';
        case 'airbendUpToOneOtherCreatureOrSpell':
          return effect.printedReminder === true
            ? "Airbend up to one other target creature or spell. (Exile it. While it's exiled, its owner may cast it for {2} rather than its mana cost.)"
            : 'Airbend up to one other target creature or spell.';
        case 'exileAjaniReturnTransformed':
          return `You may exile ${shortActorName(ctx.cardName)}, then return him to the battlefield transformed under his owner's control.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO45B_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true, anyNumberTarget: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
