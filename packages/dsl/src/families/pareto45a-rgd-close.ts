/**
 * General CR-faithful DSL effect family for Original Ravnica block (`RAV`/`GPT`/`DIS`)
 * completion: closing Guildpact (`gpt`, 167/167) and Dissension (`dis`, 180/180).
 *
 * Keeps `CardEffectSchema` compact via one discriminated-mode effect kind
 * (`pareto45aRgdCloseAction`) with verbatim MTG Oracle rendering (zero placeholder prose).
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO45A_HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetPlayer',
  'targetOpponent',
  'targetCardInYourGraveyard',
  'targetCardInOpponentsGraveyard',
  'targetCardInAGraveyard',
] as const;

export const pareto45aRgdCloseFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto45aRgdCloseAction'),
      mode: z.enum([
        // Guildpact (GPT) modes
        'gainOneLifePerPlayer',
        'eachOtherCreatureBasePt11UntilEot',
        'targetOpponentGainsControlOfAllOtherPermanentsYouControl',
        'exchangeControlOfYourLandAndOpponentLand',
        'eachOtherAttackingCreatureGainsFearUntilEot',
        'livingInfernoDividedFight',
        'enchantedBlockedCreatureGetsPlusOnePerBlocker',
        'bioplasmExileTopPump',
        'crashLandingLoseFlyingAndDamageByForests',
        'regenerateSelf',
        'gainLifeEqualToSourcePower',
        'creaturesAssignCombatDamageAsUnblockedThisTurn',
        'cerebralVortexDrawAndDamage',
        'destroyEachCreatureMv3OrLess',
        'changeTargetsOfTargetInstantOrSorcerySpell',
        'gainTrampleUntilEotIfPower10OrGreater',
        'becomeCopyOfTargetArtifactUntilEot',
        'becomeCopyOfTargetArtifactKeepingAbility',
        // Dissension (DIS) modes
        'braceForImpact',
        'caromRedirectOneDamage',
        'paladinOfPrahvForecastGrant',
        'proclamationReturnUpToThreeMv1',
        'proclamationReturnOneMv1',
        'sacrificeSelfAtEndOfCombat',
        'targetCreatureCanBlockAnyNumberThisTurn',
        'defendersYouControlCanAttackThisTurn',
        'gainControlOfTargetMonocoloredCreature',
        'becomeColorsOfChoiceUntilEot',
        'eachPlayerDrawsXCards',
        'eachOtherPlayerLosesXLife',
        'eachPlayerReanimatesMv3OrLess',
        'sacrificeSelfUnlessDiscardNoncreature',
        'nightcreepBlackAndSwampsUntilEot',
        'cacklingFlamesDamage',
        'demonfireDamage',
        'ignorantBlissExileHandReturnAtEndStep',
        'killSuitCultistNextDamageDestroys',
        'kindleTheCarnage',
        'targetMulticoloredGainsDoubleStrikeUntilEot',
        'squealingDevilPayXPump',
        'tapAllLandsOpponentControls',
        'weightOfSpiresDamage',
        'dealThreeDamageToTargetCreatureYouControl',
        'flashFoliageCreateBlockingSaproling',
        'thrivePutPlusOneCounterOnXTargets',
        'aethermagesTouchRevealFourPutCreature',
        'anthemOfRakdosAttackPumpAndPing',
        'azoriusPloyPreventCombatDamage',
        'hellholeRatsDiscardAndDamageMv',
        'discardTriggeringDamageCards',
        'hellbentDamagedPlayerDiscardsEqualCards',
        'omnibianBecomeFrog33UntilEot',
        'preventNextOneDamageToYou',
        'rakdosAugermageMutualDiscard',
        'rakdosIckspitterPingAndLoseLife',
        'swiftSilenceCounterAllOtherSpellsAndDraw',
        'twinstrikeTwoTargetsOrHellbentDestroy',
        'sacrificeSelfUnlessDiscardTwoCards',
        'biomanticMasteryDrawForTwoPlayersCreatures',
        'boundSacrificeAndReturnUpToXColors',
        'determinedOtherSpellsCantBeCountered',
        'crimeReanimateOpponentCreatureOrEnchantment',
        'punishmentDestroyMvX',
        'researchShuffleUpToFourFromOutsideGame',
        'developmentThreeElementalOrDrawChoices',
        'riseReturnGraveyardCreatureAndBattlefieldCreature',
        'fallRevealTwoRandomDiscardNonlands',
        'bronzeBombshellSacrificeAndDealSeven',
        'magewrightsStoneUntapTapAbilityCreature',
        'tapSelfPingAttackingOrBlockingTwo',
      ]),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20).optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'gainOneLifePerPlayer':
          return 'You gain 1 life for each player.';
        case 'eachOtherCreatureBasePt11UntilEot':
          return 'Each other creature has base power and toughness 1/1 until end of turn.';
        case 'targetOpponentGainsControlOfAllOtherPermanentsYouControl':
          return 'Target opponent gains control of all other permanents you control.';
        case 'exchangeControlOfYourLandAndOpponentLand':
          return 'Exchange control of target land you control and target land an opponent controls.';
        case 'eachOtherAttackingCreatureGainsFearUntilEot':
          return "Each other attacking creature gains fear until end of turn. (They can't be blocked except by artifact creatures and/or black creatures.)";
        case 'livingInfernoDividedFight':
          return 'This creature deals damage equal to its power divided as you choose among any number of target creatures. Each of those creatures deals damage equal to its power to this creature.';
        case 'enchantedBlockedCreatureGetsPlusOnePerBlocker':
          return 'It gets +1/+1 until end of turn for each creature blocking it.';
        case 'bioplasmExileTopPump':
          return "Exile the top card of your library. If it's a creature card, this creature gets +X/+Y until end of turn, where X is the exiled creature card's power and Y is its toughness.";
        case 'crashLandingLoseFlyingAndDamageByForests':
          return `Target creature with flying loses flying until end of turn. ${ctx.cardName} deals damage to that creature equal to the number of Forests you control.`;
        case 'regenerateSelf':
          return 'Regenerate this creature.';
        case 'gainLifeEqualToSourcePower':
          return "You gain life equal to this creature's power.";
        case 'creaturesAssignCombatDamageAsUnblockedThisTurn':
          return "You may have creatures you control assign their combat damage this turn as though they weren't blocked.";
        case 'cerebralVortexDrawAndDamage':
          return `Target player draws two cards, then ${ctx.cardName} deals damage to that player equal to the number of cards they've drawn this turn.`;
        case 'destroyEachCreatureMv3OrLess':
          return 'Destroy each creature with mana value 3 or less.';
        case 'changeTargetsOfTargetInstantOrSorcerySpell':
          return 'You may change the targets of target instant or sorcery spell.';
        case 'gainTrampleUntilEotIfPower10OrGreater':
          return 'It gains trample until end of turn if its power is 10 or greater.';
        case 'becomeCopyOfTargetArtifactUntilEot':
          return 'This artifact becomes a copy of target artifact until end of turn.';
        case 'becomeCopyOfTargetArtifactKeepingAbility':
          return 'This artifact becomes a copy of target artifact, except it has this ability.';
        case 'braceForImpact':
          return 'Prevent all damage that would be dealt to target multicolored creature this turn. For each 1 damage prevented this way, put a +1/+1 counter on that creature.';
        case 'caromRedirectOneDamage':
          return 'The next 1 damage that would be dealt to target creature this turn is dealt to another target creature instead.';
        case 'paladinOfPrahvForecastGrant':
          return 'Whenever target creature deals damage this turn, you gain that much life.';
        case 'proclamationReturnUpToThreeMv1':
          return 'Return up to three target creature cards with mana value 1 or less from your graveyard to the battlefield.';
        case 'proclamationReturnOneMv1':
          return 'Return target creature card with mana value 1 or less from your graveyard to the battlefield.';
        case 'sacrificeSelfAtEndOfCombat':
          return 'Sacrifice it at end of combat.';
        case 'targetCreatureCanBlockAnyNumberThisTurn':
          return 'Target creature can block any number of creatures this turn.';
        case 'defendersYouControlCanAttackThisTurn':
          return "Creatures you control with defender can attack this turn as though they didn't have defender.";
        case 'gainControlOfTargetMonocoloredCreature':
          return 'Gain control of target monocolored creature.';
        case 'becomeColorsOfChoiceUntilEot':
          return 'Target creature becomes the color or colors of your choice until end of turn.';
        case 'eachPlayerDrawsXCards':
          return 'Each player draws X cards.';
        case 'eachOtherPlayerLosesXLife':
          return 'Each other player loses X life.';
        case 'eachPlayerReanimatesMv3OrLess':
          return 'Each player puts a creature card with mana value 3 or less from their graveyard onto the battlefield.';
        case 'sacrificeSelfUnlessDiscardNoncreature':
          return 'Sacrifice it unless you discard a noncreature card.';
        case 'nightcreepBlackAndSwampsUntilEot':
          return 'Until end of turn, all creatures become black and all lands become Swamps.';
        case 'cacklingFlamesDamage':
          return `${ctx.cardName} deals 3 damage to any target.\nHellbent — ${ctx.cardName} deals 5 damage instead if you have no cards in hand.`;
        case 'demonfireDamage':
          return `${ctx.cardName} deals X damage to any target. If a creature dealt damage this way would die this turn, exile it instead.\nHellbent — If you have no cards in hand, this spell can't be countered and the damage can't be prevented.`;
        case 'ignorantBlissExileHandReturnAtEndStep':
          return 'Exile all cards from your hand face down. At the beginning of the next end step, return those cards to your hand, then draw a card.';
        case 'killSuitCultistNextDamageDestroys':
          return 'The next time damage would be dealt to target creature this turn, destroy that creature instead.';
        case 'kindleTheCarnage':
          return `Discard a card at random. If you do, ${ctx.cardName} deals damage equal to that card's mana value to each creature. You may repeat this process any number of times.`;
        case 'targetMulticoloredGainsDoubleStrikeUntilEot':
          return 'Target multicolored creature gains double strike until end of turn.';
        case 'squealingDevilPayXPump':
          return 'You may pay {X}. If you do, target creature gets +X/+0 until end of turn.';
        case 'tapAllLandsOpponentControls':
          return 'Tap all lands that player controls.';
        case 'weightOfSpiresDamage':
          return `${ctx.cardName} deals damage to target creature equal to the number of nonbasic lands that creature's controller controls.`;
        case 'dealThreeDamageToTargetCreatureYouControl':
          return 'It deals 3 damage to target creature you control.';
        case 'flashFoliageCreateBlockingSaproling':
          return "Create a 1/1 green Saproling creature token that's blocking target creature attacking you.";
        case 'thrivePutPlusOneCounterOnXTargets':
          return 'Put a +1/+1 counter on each of X target creatures.';
        case 'aethermagesTouchRevealFourPutCreature':
          return 'Reveal the top four cards of your library. You may put a creature card from among them onto the battlefield. It gains "At the beginning of your end step, return this creature to its owner\'s hand." Then put the rest of the cards revealed this way on the bottom of your library in any order.';
        case 'anthemOfRakdosAttackPumpAndPing':
          return 'It gets +2/+0 until end of turn and this enchantment deals 1 damage to you.';
        case 'azoriusPloyPreventCombatDamage':
          return 'Prevent all combat damage target creature would deal this turn.\nPrevent all combat damage that would be dealt to target creature this turn.';
        case 'hellholeRatsDiscardAndDamageMv':
          return "Target player discards a card. This creature deals damage to that player equal to that card's mana value.";
        case 'discardTriggeringDamageCards':
          return 'Discard that many cards.';
        case 'hellbentDamagedPlayerDiscardsEqualCards':
          return 'That player discards cards equal to the damage.';
        case 'omnibianBecomeFrog33UntilEot':
          return 'Target creature becomes a Frog with base power and toughness 3/3 until end of turn.';
        case 'preventNextOneDamageToYou':
          return 'Prevent the next 1 damage that would be dealt to you this turn.';
        case 'rakdosAugermageMutualDiscard':
          return "Reveal your hand and discard a card of target opponent's choice. Then that player reveals their hand and discards a card of your choice.";
        case 'rakdosIckspitterPingAndLoseLife':
          return "This creature deals 1 damage to target creature and that creature's controller loses 1 life.";
        case 'swiftSilenceCounterAllOtherSpellsAndDraw':
          return 'Counter all other spells. Draw a card for each spell countered this way.';
        case 'twinstrikeTwoTargetsOrHellbentDestroy':
          return `${ctx.cardName} deals 2 damage to each of two target creatures.\nHellbent — Destroy those creatures instead if you have no cards in hand.`;
        case 'sacrificeSelfUnlessDiscardTwoCards':
          return 'Sacrifice it unless you discard two cards.';
        case 'biomanticMasteryDrawForTwoPlayersCreatures':
          return 'Draw a card for each creature target player controls, then draw a card for each creature another target player controls.';
        case 'boundSacrificeAndReturnUpToXColors':
          return 'Sacrifice a creature. Return up to X cards from your graveyard to your hand, where X is the number of colors that creature was. Exile this card.';
        case 'determinedOtherSpellsCantBeCountered':
          return "Other spells you control can't be countered this turn.";
        case 'crimeReanimateOpponentCreatureOrEnchantment':
          return "Put target creature or enchantment card from an opponent's graveyard onto the battlefield under your control.";
        case 'punishmentDestroyMvX':
          return 'Destroy each artifact, creature, and enchantment with mana value X.';
        case 'researchShuffleUpToFourFromOutsideGame':
          return 'Shuffle up to four cards you own from outside the game into your library.';
        case 'developmentThreeElementalOrDrawChoices':
          return 'Create a 3/1 red Elemental creature token unless any opponent has you draw a card. Repeat this process two more times.';
        case 'riseReturnGraveyardCreatureAndBattlefieldCreature':
          return "Return target creature card from a graveyard and target creature on the battlefield to their owners' hands.";
        case 'fallRevealTwoRandomDiscardNonlands':
          return 'Target player reveals two cards at random from their hand, then discards each nonland card revealed this way.';
        case 'bronzeBombshellSacrificeAndDealSeven':
          return 'That player sacrifices it. If the player does, this creature deals 7 damage to the player.';
        case 'magewrightsStoneUntapTapAbilityCreature':
          return 'Untap target creature that has an activated ability with {T} in its cost.';
        case 'tapSelfPingAttackingOrBlockingTwo':
          return 'This creature deals 2 damage to target attacking or blocking creature.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO45A_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
