/**
 * General CR-faithful DSL effect family for Wave 22 MTGO Legacy Cube 2021 closure mechanics.
 *
 * Keeps `CardEffectSchema` compact via one discriminated-mode effect kind (`wave22LegacyAction`)
 * with exact Oracle rendering (zero placeholder text) and full validation/targeting rules.
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const WAVE22_HAND_TARGETS = [
  'noTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetPermanent',
  'targetPermanentYouDontControl',
  'targetPermanentOpponentControls',
  'targetPermanentTriggeringPlayerControls',
  'targetOpponent',
  'targetPlayer',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
] as const;

export const wave22LegacyCubeFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('wave22LegacyAction'),
      mode: z.enum([
        'exileUpToOneTargetPermanentLinked',
        'exiledCardOwnerCreatesIllusionEqualToMv',
        'grantChosenFromVigilanceLifelinkIndestructible',
        'opponentsCantCastNoncreatureSpellsThisTurn',
        'putCounterOnConvokingCreatures',
        'transformSelfAtBeginningOfNextUpkeep',
        'dealDamageToEachOtherCreatureAndEachOpponent',
        'willOfTheCouncilExileMostVotes',
        'exileTargetCreatureLinked',
        'returnAllLinkedExiledToOwnersBattlefield',
        'opponentsNoncreatureSpellsCostMoreUntilYourNextTurn',
        'reanimateCreatureOrPlaneswalkerWithCounter',
        'convergeExileTargetNonlandPermanent',
        'removeCounterAndTransformIfZero',
        'returnAllNonSubtypeCreaturesToOwnersHands',
        'drawExileHandCreateTokenCopyIfCreature',
        'exileCreatedTokensAtNextEndStep',
        'shuffleSelfIntoOwnersLibrary',
        'createXBlueSharkToken',
        'putMinusCounterOnUpToOneTargetAndDraw',
        'archonOfCrueltyTrigger',
        'becomeCopyOfLinkedExileVehicleUntilEot',
        'necromancyEnterAnimate',
        'necromancyLeavesSacrificeAttached',
        'copySourceSpellWithNewTarget',
        'addRedManaUntilEndOfTurn',
        'dealTriggeringDamageToTargetPlaneswalkerThatPlayerControls',
        'createBeastWithChosenKeywordCounter',
        'delayedNextCreatureCastSearchLesserMv',
        'manifestTopOfYourLibrary',
        'grantFaceUpNontokenCreaturesDiesManifestUntilEot',
        'reanimateTargetPermanentFromThatPlayersGraveyard',
        'triggeringPlayerExilesTopTwoPlayFreeUntilEot',
        'gain3LifeDrawCardMayPutLandFromHand',
        'eachOpponentDiscardsOrLoses3LifeIfNoNonland',
        'maySacrificeCreatureThenDestroyCreatureOrPlaneswalker',
        'eachOpponentLosesLifeEqualToYourGraveyardCreatures',
        'omnathLandfallCountedResolution',
        'sunderingTitanChooseAndDestroyLands',
        'upkeepPlayerTapsArtifactCreatureOrLandPerFadeCounter',
        'imprintExileTargetNontokenCreature',
        'grantSelfTapAddColorless',
        'grantSelfTapCreateConstruct',
        'searchArtifactManaCostZeroOrOne',
        'grantSelfCastFromGraveyardThisTurn',
        'exileTopCardOfEachPlayersLibraryLinked',
      ]),
      target: TargetSpecSchema,
      amount: z.int().min(1).max(20).optional(),
      count: z.int().min(1).max(20).optional(),
      counter: CounterKindSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      printedReminder: z.literal(true).optional(),
      printedShortName: z.string().min(1).max(60).optional(),
    }),
    render: (effect, ctx) => {
      const shortName = effect.printedShortName ?? ctx.cardName.split(',')[0] ?? ctx.cardName;
      switch (effect.mode) {
        case 'exileUpToOneTargetPermanentLinked':
          return `Exile up to one target nonland, nontoken permanent you don't control with mana value ${String(effect.count ?? 4)} or less.`;
        case 'exiledCardOwnerCreatesIllusionEqualToMv':
          return "The exiled card's owner creates an X/X blue Illusion creature token, where X is the mana value of the exiled card.";
        case 'grantChosenFromVigilanceLifelinkIndestructible':
          return 'Up to one other target creature you control gains your choice of vigilance, lifelink, or indestructible until end of turn.';
        case 'opponentsCantCastNoncreatureSpellsThisTurn':
          return "Your opponents can't cast noncreature spells this turn.";
        case 'putCounterOnConvokingCreatures':
          return 'Put a +1/+1 counter on each creature that convoked it.';
        case 'transformSelfAtBeginningOfNextUpkeep':
          return `Transform ${shortName} at the beginning of the next upkeep.`;
        case 'dealDamageToEachOtherCreatureAndEachOpponent':
          return `It deals ${String(effect.amount ?? 3)} damage to each other creature and each opponent.`;
        case 'willOfTheCouncilExileMostVotes':
          return "Will of the council \u2014 Starting with you, each player votes for a nonland permanent you don't control. Exile each permanent with the most votes or tied for most votes.";
        case 'exileTargetCreatureLinked':
          return 'Exile target creature.';
        case 'returnAllLinkedExiledToOwnersBattlefield':
          return 'Each player returns to the battlefield all cards they own exiled with it.';
        case 'opponentsNoncreatureSpellsCostMoreUntilYourNextTurn':
          return `Noncreature spells your opponents cast cost {${String(effect.count ?? 2)}} more to cast until your next turn.`;
        case 'reanimateCreatureOrPlaneswalkerWithCounter':
          return 'Return target creature or planeswalker card from your graveyard to the battlefield. Put a +1/+1 counter or a loyalty counter on it.';
        case 'convergeExileTargetNonlandPermanent':
          return 'Converge \u2014 Exile target nonland permanent if its mana value is less than or equal to the number of colors of mana spent to cast this spell.';
        case 'removeCounterAndTransformIfZero': {
          const counter = effect.counter ?? 'ice';
          return `Remove ${counter === 'ice' ? 'an ice' : `a ${counter}`} counter from this creature. Then if it has no ${counter} counters on it, transform it.`;
        }
        case 'returnAllNonSubtypeCreaturesToOwnersHands':
          return `Return all non-${effect.subtype ?? 'Horror'} creatures to their owners' hands.`;
        case 'drawExileHandCreateTokenCopyIfCreature':
          return "Target player draws a card, then exiles a card from their hand. If a creature card is exiled this way, that player creates a token that's a copy of that card.";
        case 'exileCreatedTokensAtNextEndStep':
          return 'Exile all tokens created with it at the beginning of the next end step.';
        case 'shuffleSelfIntoOwnersLibrary':
          return `Shuffle ${shortName} into its owner's library.`;
        case 'createXBlueSharkToken':
          return 'Create an X/X blue Shark creature token with flying.';
        case 'putMinusCounterOnUpToOneTargetAndDraw':
          return 'Put a -1/-1 counter on up to one target creature and draw a card.';
        case 'archonOfCrueltyTrigger': {
          const amt = String(effect.amount ?? 3);
          return `Target opponent sacrifices a creature or planeswalker of their choice, discards a card, and loses ${amt} life. You draw a card and gain ${amt} life.`;
        }
        case 'becomeCopyOfLinkedExileVehicleUntilEot':
          return "Until end of turn, this Vehicle becomes a copy of the exiled card, except it's a Vehicle artifact in addition to its other types.";
        case 'necromancyEnterAnimate':
          return `If it's on the battlefield, it becomes an Aura with "enchant creature put onto the battlefield with ${ctx.cardName}." Put target creature card from a graveyard onto the battlefield under your control and attach this enchantment to it.`;
        case 'necromancyLeavesSacrificeAttached':
          return "That creature's controller sacrifices it.";
        case 'copySourceSpellWithNewTarget':
          return `Copy ${ctx.cardName} and may choose a new target for the copy.`;
        case 'addRedManaUntilEndOfTurn':
          return "Add {R}. Until end of turn, you don't lose this mana as steps and phases end.";
        case 'dealTriggeringDamageToTargetPlaneswalkerThatPlayerControls':
          return 'It deals that much damage to target planeswalker that player controls.';
        case 'createBeastWithChosenKeywordCounter':
          return 'Create a 3/3 green Beast creature token. Put your choice of a vigilance counter, a reach counter, or a trample counter on it.';
        case 'delayedNextCreatureCastSearchLesserMv':
          return 'When you next cast a creature spell this turn, search your library for a creature card with lesser mana value, put it onto the battlefield, then shuffle.';
        case 'manifestTopOfYourLibrary':
          return effect.printedReminder === true
            ? "Manifest the top card of your library. (Put it onto the battlefield face down as a 2/2 creature. Turn it face up any time for its mana cost if it's a creature card.)"
            : 'Manifest the top card of your library.';
        case 'grantFaceUpNontokenCreaturesDiesManifestUntilEot':
          return 'Until end of turn, face-up nontoken creatures you control gain "When this creature dies, manifest the top card of your library."';
        case 'reanimateTargetPermanentFromThatPlayersGraveyard':
          return "Put target permanent card from that player's graveyard onto the battlefield under your control.";
        case 'triggeringPlayerExilesTopTwoPlayFreeUntilEot':
          return 'That player exiles the top two cards of their library. Until end of turn, you may play those cards without paying their mana costs.';
        case 'gain3LifeDrawCardMayPutLandFromHand':
          return 'You gain 3 life and draw a card, then you may put a land card from your hand onto the battlefield.';
        case 'eachOpponentDiscardsOrLoses3LifeIfNoNonland':
          return `Each opponent discards a card, then each opponent who didn't discard a nonland card this way loses ${String(effect.amount ?? 3)} life.`;
        case 'maySacrificeCreatureThenDestroyCreatureOrPlaneswalker':
          return 'You may sacrifice a creature. When you do, destroy target creature or planeswalker.';
        case 'eachOpponentLosesLifeEqualToYourGraveyardCreatures':
          return 'Each opponent loses life equal to the number of creature cards in your graveyard.';
        case 'omnathLandfallCountedResolution':
          return `You gain 4 life if this is the first time this ability has resolved this turn. If it's the second time, add {R}{G}{W}{U}. If it's the third time, ${shortName} deals 4 damage to each opponent and each planeswalker you don't control.`;
        case 'sunderingTitanChooseAndDestroyLands':
          return 'Choose a land of each basic land type, then destroy those lands.';
        case 'upkeepPlayerTapsArtifactCreatureOrLandPerFadeCounter':
          return 'That player taps an untapped artifact, creature, or land they control for each fade counter on this artifact.';
        case 'imprintExileTargetNontokenCreature':
          return 'Exile target nontoken creature.';
        case 'grantSelfTapAddColorless':
          return 'This Saga gains "{T}: Add {C}."';
        case 'grantSelfTapCreateConstruct':
          return 'This Saga gains "{2}, {T}: Create a 0/0 colorless Construct artifact creature token with \'This token gets +1/+1 for each artifact you control.\'"';
        case 'searchArtifactManaCostZeroOrOne':
          return 'Search your library for an artifact card with mana cost {0} or {1}, put it onto the battlefield, then shuffle.';
        case 'grantSelfCastFromGraveyardThisTurn':
          return 'you may cast it from your graveyard this turn.';
        case 'exileTopCardOfEachPlayersLibraryLinked':
          return "Exile the top card of each player's library.";
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: WAVE22_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
