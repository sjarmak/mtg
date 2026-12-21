/**
 * General CR-faithful DSL effect family for Wave 6 Commander Precon mechanics
 * (`heavenly-inferno` — Kaalia of the Vast, `world-shaper` — Hearthhull, the Worldseed,
 * and `explorers-of-the-deep` — Hakbal of the Surging Soul):
 * - Each player other than target player creates a 5/5 red Dragon token with flying (Death by Dragons)
 * - If cast from hand, destroy all opponents' creatures and tap all other controlled creatures (Dread Cacodemon)
 * - If control two or more Mountains/Plains, may destroy target artifact/enchantment (Duergar Hedge-Mage)
 * - Destroy target artifact or enchantment; if kicked, deal its mana value damage to target creature (Orim's Thunder)
 * - Station: put charge counters equal to tapped creature's power on this Spacecraft (Hearthhull / Exploration Broodship)
 * - Draw two cards and play an additional land this turn (Hearthhull, the Worldseed)
 * - You and defending player each discard a card or sacrifice a permanent; draw per land put into graveyard (Eumidian Wastewaker)
 * - Exile top card of library linked to source (Evendo Brushrazer)
 * - Create a tapped 4/4 green Beast token and untap this creature (Baloth Prime)
 * - Create a Lander token with reminder (Horizon Explorer)
 * - Sacrifice any number of other permanents, then draw that many cards (God-Eternal Bontu)
 * - May put source third from top of owner's library (God-Eternal Bontu)
 * - If main phase, add an additional combat phase and untap all controlled creatures at its beginning (Moraug, Fury of Akoum)
 * - Source deals damage equal to its power to any target on death (Juri, Master of the Revue)
 * - Each player chooses six lands and sacrifices the rest; deal 6 damage to each creature (Planetary Annihilation)
 * - Deal X damage to any target and put up to X lands from hand/graveyard onto battlefield tapped (Worldsoul's Rage)
 * - For any number of opponents, destroy target nonland permanent that player controls (Windgrace's Judgment)
 * - Each Merfolk creature you control explores (Hakbal of the Surging Soul)
 * - May put a land card from hand onto battlefield; if you don't, draw a card (Hakbal of the Surging Soul)
 * - Descend 8 cast trigger copying spell twice (Bygone Marvels)
 * - Return target permanent card from graveyard to hand and exile self (Bygone Marvels)
 * - May pay {1}; if you do, create a 1/1 blue Merfolk creature token (Emperor Mihail II)
 * - Draw a card per controlled creature with a +1/+1 counter and grant them indestructible until EOT (Inspiring Call)
 * - Proliferate, then phase out any number of controlled permanents that received a counter (Ripples of Potential)
 * - Exile target artifact or enchantment and put X +1/+1 counters equal to its MV on controlled creature (Ruinous Intrusion)
 * - Put a shield counter on another target creature you control (Singer of Swift Rivers)
 * - Gain control of target artifact with MV X or less; if Equipment, attach to self (Thieving Skydiver)
 * - Create a Map token with reminder (Topography Tracker)
 * - Return each creature without a +1/+1 counter on it to its owner's hand (Wave Goodbye)
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

const noParams = () => [];

const WAVE6_HAND_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetPlayer',
  'targetCreature',
  'targetCreatureYouControl',
  'targetPermanent',
  'targetArtifactOrEnchantment',
  'targetNonlandPermanentOpponentControls',
  'targetCardInYourGraveyard',
] as const;

export const pareto45cCommanderWave6Family = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto45cCommanderWave6Action'),
      mode: z.enum([
        'eachOtherPlayerCreatesDragonToken',
        'ifCastFromHandDestroyOpponentsCreaturesThenTapOtherControlled',
        'ifControlTwoMountainsMayDestroyArtifact',
        'ifControlTwoPlainsMayDestroyEnchantment',
        'destroyArtifactOrEnchantmentIfKickedDealMvDamageToCreature',
        'stationPutChargeCountersEqualToTappedPower',
        'drawTwoAndPlayAdditionalLandThisTurn',
        'youAndDefenderDiscardOrSacrificeDrawPerLand',
        'exileTopCardLinkedToSource',
        'createTappedBeastAndUntapSelf',
        'createLanderTokenWithReminder',
        'sacrificeAnyNumberOtherPermanentsThenDrawThatMany',
        'mayPutSelfThirdFromTopOfOwnersLibrary',
        'ifMainPhaseAdditionalCombatUntapCreaturesAtBegin',
        'dealSourcePowerDamageToAnyTarget',
        'eachPlayerChoosesSixLandsSacrificesRestDealSixToEachCreature',
        'dealXDamageAnyTargetPutUpToXLandsFromHandOrGraveyardTapped',
        'forAnyNumberOfOpponentsDestroyTargetNonlandPermanent',
        'eachMerfolkYouControlExplores',
        'mayPutLandFromHandElseDraw',
        'descendEightCopyThisSpellTwice',
        'returnTargetPermanentFromGraveyardToHandAndExileSelf',
        'mayPayOneCreateMerfolkToken',
        'drawPerCreatureWithPlusOneCounterAndGrantIndestructible',
        'proliferateThenPhaseOutChosenControlledWithNewCounter',
        'exileTargetArtifactOrEnchantmentRecordMv',
        'putRecordedMvCountersOnControlledCreature',
        'putShieldCounterOnAnotherControlledCreature',
        'gainControlArtifactMvXOrLessAttachIfEquipment',
        'createMapTokenWithReminder',
        'returnEachCreatureWithoutPlusOneCounterToHand',
      ]),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'eachOtherPlayerCreatesDragonToken':
          return 'Each player other than target player creates a 5/5 red Dragon creature token with flying.';
        case 'ifCastFromHandDestroyOpponentsCreaturesThenTapOtherControlled':
          return 'If you cast it from your hand, destroy all creatures your opponents control, then tap all other creatures you control.';
        case 'ifControlTwoMountainsMayDestroyArtifact':
          return 'If you control two or more Mountains, you may destroy target artifact.';
        case 'ifControlTwoPlainsMayDestroyEnchantment':
          return 'If you control two or more Plains, you may destroy target enchantment.';
        case 'destroyArtifactOrEnchantmentIfKickedDealMvDamageToCreature':
          return "Destroy target artifact or enchantment. If this spell was kicked, it deals damage equal to that permanent's mana value to target creature.";
        case 'stationPutChargeCountersEqualToTappedPower':
          return 'Put charge counters equal to the tapped creature power on this Spacecraft.';
        case 'drawTwoAndPlayAdditionalLandThisTurn':
          return 'Draw two cards. You may play an additional land this turn.';
        case 'youAndDefenderDiscardOrSacrificeDrawPerLand':
          return 'You and defending player each discard a card or sacrifice a permanent. You draw a card for each land card put into a graveyard this way.';
        case 'exileTopCardLinkedToSource':
          return 'Exile the top card of your library.';
        case 'createTappedBeastAndUntapSelf':
          return 'Create a tapped 4/4 green Beast creature token and untap this creature.';
        case 'createLanderTokenWithReminder':
          return 'Create a Lander token. (It\'s an artifact with "{2}, {T}, Sacrifice this token: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.")';
        case 'sacrificeAnyNumberOtherPermanentsThenDrawThatMany':
          return 'Sacrifice any number of other permanents, then draw that many cards.';
        case 'mayPutSelfThirdFromTopOfOwnersLibrary':
          return "You may put her into her owner's library third from the top.";
        case 'ifMainPhaseAdditionalCombatUntapCreaturesAtBegin':
          return "If it's your main phase, there's an additional combat phase after this phase. At the beginning of that combat, untap all creatures you control.";
        case 'dealSourcePowerDamageToAnyTarget':
          return 'It deals damage equal to its power to any target.';
        case 'eachPlayerChoosesSixLandsSacrificesRestDealSixToEachCreature':
          return `Each player chooses six lands they control, then sacrifices the rest. ${ctx.cardName} deals 6 damage to each creature.`;
        case 'dealXDamageAnyTargetPutUpToXLandsFromHandOrGraveyardTapped':
          return `${ctx.cardName} deals X damage to any target. Put up to X land cards from your hand and/or graveyard onto the battlefield tapped.`;
        case 'forAnyNumberOfOpponentsDestroyTargetNonlandPermanent':
          return 'For any number of opponents, destroy target nonland permanent that player controls.';
        case 'eachMerfolkYouControlExplores':
          return "Each Merfolk creature you control explores. (Reveal the top card of your library. Put that card into your hand if it's a land. Otherwise, put a +1/+1 counter on the exploring creature, then put the card back or put it into your graveyard.)";
        case 'mayPutLandFromHandElseDraw':
          return "You may put a land card from your hand onto the battlefield. If you don't, draw a card.";
        case 'descendEightCopyThisSpellTwice':
          return 'If there are eight or more permanent cards in your graveyard, copy this spell twice. You may choose new targets for the copies.';
        case 'returnTargetPermanentFromGraveyardToHandAndExileSelf':
          return `Return target permanent card from your graveyard to your hand. Exile ${ctx.cardName}.`;
        case 'mayPayOneCreateMerfolkToken':
          return 'You may pay {1}. If you do, create a 1/1 blue Merfolk creature token.';
        case 'drawPerCreatureWithPlusOneCounterAndGrantIndestructible':
          return 'Draw a card for each creature you control with a +1/+1 counter on it. Those creatures gain indestructible until end of turn. (Damage and effects that say "destroy" don\'t destroy them.)';
        case 'proliferateThenPhaseOutChosenControlledWithNewCounter':
          return "Proliferate, then choose any number of permanents you control that had a counter put on them this way. Those permanents phase out. (To proliferate, choose any number of permanents and/or players, then give each another counter of each kind already there. Treat phased-out permanents and anything attached to them as though they don't exist until their controller's next turn.)";
        case 'exileTargetArtifactOrEnchantmentRecordMv':
          return 'Exile target artifact or enchantment.';
        case 'putRecordedMvCountersOnControlledCreature':
          return 'Put X +1/+1 counters on target creature you control, where X is the mana value of the permanent exiled this way.';
        case 'putShieldCounterOnAnotherControlledCreature':
          return 'Put a shield counter on another target creature you control. (If it would be dealt damage or destroyed, remove a shield counter from it instead.)';
        case 'gainControlArtifactMvXOrLessAttachIfEquipment':
          return 'Gain control of target artifact with mana value X or less. If that artifact is an Equipment, attach it to this creature.';
        case 'createMapTokenWithReminder':
          return 'Create a Map token. (It\'s an artifact with "{1}, {T}, Sacrifice this token: Target creature you control explores. Activate only as a sorcery.")';
        case 'returnEachCreatureWithoutPlusOneCounterToHand':
          return "Return each creature without a +1/+1 counter on it to its owner's hand.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: WAVE6_HAND_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { targetCount: true },
  }),
] as const;
