/**
 * Pareto 34D — Generalized CR-faithful effect family for `choice.modal` and
 * `attachment.equipment` coverage:
 *
 * 1. `budgetedModalAction`: CR 700.2h pawprint / budgeted repeatable modal spells
 *    (Season of Loss, Season of Gathering, Season of Weaving, Season of the Bold,
 *    Season of the Burrow, Hela's Arcanum, Pick Your Poison).
 * 2. `equipmentTokenAndAttach`: CR 701.3 / 301.5 create token / amass / cloak /
 *    roll-d20-Goblin and attach this Equipment to it (Auxiliary Boosters,
 *    Wolfrider's Saddle, Goblin Plate Mail, Cryptic Coat, Cori-Steel Cutter,
 *    Goblin Morningstar, Ancestral Katana, Dredging Claw, Sword of the Squeak,
 *    Quintessential Katana, Bespoke Battlegarb, Hylderblade, Grifter's Blade).
 * 3. `equipmentHostAction`: CR 301.5 / 603.2 / 702.6 generalized equipment actions
 *    (phase out equipped creature, pump equipped +X/+0 via chosenX, animate
 *    Equipment until EOT, sacrifice Equipment for unblockable + EOT sacrifice,
 *    grant combat-damage player-loses trigger, tap/untap equipped, pay-on-ETB
 *    opponent permanent destruction, return equipped at next end step, reveal
 *    until shared creature type, become creature on host death, double +1/+1
 *    counters on die roll, exile until source leaves, become copy of exiled card,
 *    search named/subtype card, unattach tutor-cast instant, combat blocker
 *    ability-loss/damage, grant keyword until EOT, put counter on self, untap
 *    and add counter choice, tap-lock damaged creature, return damaged dying
 *    creature & attach, sacrifice self for copy token, destroy deathtouch partner,
 *    return self to hand, attach to opponent's creature, airbend/learn/initiative).
 * 4. `equipmentCombatPayoff`: CR 508.1m / 510.3a generalized equipped-creature
 *    attack & combat-damage triggers (Sword of Truth and Justice / Sinew and Steel
 *    / Forge and Frontier / Once and Future / Wealth and Power / Fire and Ice and
 *    War and Peace, Mask of the Schemer, Buster Sword, Dream-Thief's Bandana,
 *    Arm-Mounted Anchor, Fishing Gear, Whispersteel Dagger, Goggles of Night,
 *    Skeleton Key, Giant's Skewer, Ceremonial Knife, Diamond Pick-Axe,
 *    Quintessential Katana, Holy Avenger, Captain's Claws, Inquisitorial Rosette,
 *    Staff of Titania, S.H.I.E.L.D. Spy Kit, Reaper's Talisman, Saw, Conjurer's
 *    Mantle, Pact Weapon, Strength-Testing Hammer, Iconic Shield, Delver's Torch,
 *    Nuka-Nuke Launcher).
 * 5. `modalBodyAction`: CR 700.2 / 700.2d generalized modal spell & permanent mode
 *    bodies (Timecrafting, Confront the Past, Erebos's/Heliod's/Thassa's
 *    Intervention, Confluences, Commander Wills, Inscription of Abundance,
 *    Wild Shape, Common Black Removal, Emergency Holographic Crew, Seedpod
 *    Caretaker, Blade of the Swarm, Thornmantle Striker, Shivan Sand-Mage,
 *    Suncleanser, Lord Skitter's Butcher, Ransom Note, Mister Hyde, Tax Collector,
 *    Brotherhood Outcast, Etched Host Doombringer, Avengers Quinjet, Glissa
 *    Herald of Predation, Blizzard Specter, Judith Carnage Connoisseur, Vannifar
 *    Evolved Enigma, Oracle of Tragedy, Catch-Up Mechanic, Dreamshackle Geist,
 *    Hullbreaker Horror, Biblioplex Tomekeeper, Henrika Domnathi, Survivor's Med Kit).
 * 6. `chooseTargetSpellAction`: CR 601.2c generalized "Choose target ..." /
 *    "Choose two ..." / "Choose a ..." spells (Heroic Sacrifice, Stolen Uniform,
 *    Fatal Fissure, You're in Command, Mystic Reflection, Practiced Tactics,
 *    Invert Polarity, Radiate, Spry and Mighty, Last Night Together, Soulfire
 *    Eruption, Guild Pact, Sinister Waltz, Nissa's Judgment, Waking the Trolls,
 *    Teferi's Reproach, Six-Sided Die, Power of Persuasion, Strength of
 *    Solidarity, March from Velis Vel).
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import {
  COLOR_WORDS,
  ColorSchema,
  GrantableKeywordSchema,
  KeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const ALL_HAND_TARGETS = [
  'anyTarget',
  'targetCreature',
  'targetPlayer',
  'targetCreatureYouControl',
  'targetOpponent',
  'targetArtifactOrEnchantment',
  'targetArtifactYouControl',
  'targetArtifactYouDontControl',
  'targetCreatureYouDontControl',
  'targetPermanent',
  'targetPlayerOrPlaneswalker',
  'targetCreatureOpponentControls',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
  'targetPermanentOpponentControls',
  'targetNonlandPermanentOpponentControls',
  'targetNonlandPermanentYouDontControl',
  'targetPermanentYouControl',
  'targetPermanentYouDontControl',
  'targetPermanentYouOwn',
] as const;

export const BudgetedModalOptionActionSchema = z.enum([
  'eachPlayerSacrificesCreature',
  'drawPerCreatureDiedUnderYourControl',
  'eachOpponentLosesLifePerGyCreature',
  'putCounterVigilanceTrample',
  'destroyAllArtifactsOrEnchantments',
  'drawEqualGreatestPower',
  'drawCard',
  'createTokenCopyOfControlledArtifactOrCreature',
  'bounceAllNonlandNontoken',
  'createTappedTreasure',
  'exileTopTwoPlayableNextTurn',
  'castSpellDealsTwoDamageNextTurn',
  'createRabbitToken',
  'exileNonlandControllerDraws',
  'reanimateMv3Indestructible',
  'pumpDeathtouch',
  'grantReturnOnDeathUntilEot',
  'destroyNonZombiePowerLeq3',
  'putCounterOnTarget',
  'millCards',
  'gainLife',
]);

export const pareto34dModalEquipmentFamily = [
  /** 1. CR 700.2h: Budgeted / pawprint repeatable modal spell action. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('budgetedModalAction'),
      budget: z.int().min(1).max(10),
      exactBudget: z.literal(true).optional(),
      allowRepeat: z.literal(true).optional(),
      options: z
        .array(
          z.strictObject({
            cost: z.int().min(1).max(5),
            action: BudgetedModalOptionActionSchema,
            amount: z.int().min(0).max(20).optional(),
          }),
        )
        .min(2)
        .max(6),
    }),
    render: (effect) => {
      const header =
        effect.exactBudget === true
          ? `Choose any number of modes that total exactly ${String(effect.budget)}.`
          : `Choose up to ${String(effect.budget)} {P} worth of modes.`;
      const repeat = effect.allowRepeat === true ? ' You may choose the same mode more than once.' : '';
      return `${header}${repeat} (${String(effect.options.length)} modes)`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 2. CR 701.3 / 301.5: Create token / amass / cloak / attach this Equipment. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('equipmentTokenAndAttach'),
      mode: z.enum([
        'createTokenAndAttach',
        'amassAndAttach',
        'cloakTopAndAttach',
        'rollD20GoblinAndAttach',
        'attachSelfToTriggeringOrTarget',
      ]),
      power: z.int().min(0).max(10).optional(),
      toughness: z.int().min(0).max(10).optional(),
      colors: z.array(ColorSchema).max(5).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).max(3).optional(),
      keywords: z.array(KeywordSchema).max(3).optional(),
      artifact: z.literal(true).optional(),
      amount: z.int().min(1).max(10).optional(),
      may: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
    }),
    render: (effect, ctx) => {
      switch (effect.mode) {
        case 'createTokenAndAttach': {
          const cols =
            effect.colors === undefined || effect.colors.length === 0
              ? 'colorless'
              : effect.colors.map((c) => COLOR_WORDS[c]).join(' and ');
          const sub = (effect.subtypes ?? ['Creature']).join(' ');
          const art = effect.artifact === true ? ' artifact' : '';
          return `Create a ${String(effect.power ?? 1)}/${String(effect.toughness ?? 1)} ${cols} ${sub}${art} creature token, then attach this Equipment to it.`;
        }
        case 'amassAndAttach':
          return `Amass ${(effect.subtypes ?? ['Orcs']).join(' ')} ${String(effect.amount ?? 1)}, then attach this Equipment to the amassed Army.`;
        case 'cloakTopAndAttach':
          return 'Cloak the top card of your library, then attach this Equipment to it.';
        case 'rollD20GoblinAndAttach':
          return 'Roll a d20. Create a 1/1 red Goblin creature token; on 10-20, attach this Equipment to it.';
        case 'attachSelfToTriggeringOrTarget': {
          const prefix = effect.may === true ? 'You may attach' : 'Attach';
          const dest = effect.target !== undefined ? ctx.who(effect.target) : 'that creature';
          return `${prefix} this Equipment to ${dest}.`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_HAND_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 3. CR 301.5 / 603.2 / 702.6: Generalized equipment actions on host or self. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('equipmentHostAction'),
      action: z.enum([
        'phaseOutEquipped',
        'pumpEquippedChosenX',
        'animateEquipmentUntilEot',
        'sacrificeSelfUnblockableAndSacrificeHostEot',
        'grantCombatDamagePlayerLosesUntilEot',
        'mayTapOrUntapEquipped',
        'payManaDestroyOpponentsPermanent',
        'returnEquippedAtNextEndStep',
        'revealUntilSharedTypeToHand',
        'becomeCreatureOnHostDeath',
        'doubleCountersOnDieRoll',
        'exileTargetUntilSourceLeaves',
        'becomeCopyOfExiledCard',
        'searchNamedOrSubtypeToHandOrAttach',
        'unattachTutorCastInstant',
        'blockingCreatureLosesAbilitiesUntilEot',
        'damageBlockingCreatures',
        'gainKeywordUntilEot',
        'putCounterOnSelf',
        'untapAndAddCounterChoice',
        'tapAndLockDamagedCreature',
        'returnCreatureDamagedByHostAndAttach',
        'createCopyTokenOnSacrificeSelf',
        'destroyDeathtouchCombatPartner',
        'returnSelfToHand',
        'attachToTargetOpponentCreature',
        'airbendOrLearnOrInitiative',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(0).max(20).optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      counter: CounterKindSchema.optional(),
      keyword: GrantableKeywordSchema.optional(),
      cardName: z.string().min(1).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      countFrom: z.literal('chosenX').optional(),
      may: z.literal(true).optional(),
    }),
    render: (effect) => `Execute equipment host action (${effect.action}).`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_HAND_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 4. CR 508.1m / 510.3a: Generalized equipped-creature combat/attack trigger payoffs. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('equipmentCombatPayoff'),
      payoff: z.enum([
        'putCounterAndProliferate',
        'destroyPlaneswalkerAndArtifact',
        'exileTopTwoPlayAndExtraLand',
        'surveilAndCastSmallInstantSorceryFromGy',
        'createTreasureAndCopyNextSpell',
        'fireIceWarPeace',
        'conniveXEqualDamage',
        'drawAndCastHandSpellLeqDamage',
        'exileOpponentTopPlayAnyColor',
        'drawTwoDiscardTwoUnlessSubtype',
        'exileOpponentTopPermanentOrFish',
        'castCreatureFromOpponentGy',
        'scryAndDraw',
        'mayDrawDiscard',
        'createFoodOrBloodOrTreasure',
        'untapHostAndGainLife',
        'putAuraFromHandAttached',
        'createAttackingToken',
        'untapAndScry',
        'attacksAloneDrain',
        'maySacrificeOtherDraw',
        'lookTopSixSharedType',
        'drawRevealPumpLoseMvLife',
        'rollD6PumpAndDrawIfGreatest',
        'anotherAttackerIndestructible',
        'ventureIntoDungeon',
        'opponentRadOnCast',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(0).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      tokenKind: z.enum(['Food', 'Blood', 'Treasure', 'Kor', 'Astartes', 'ForestDryad']).optional(),
    }),
    render: (effect) => `Execute equipped combat payoff (${effect.payoff}).`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_HAND_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 5. CR 700.2 / 700.2d: Generalized modal spell & permanent mode bodies. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('modalBodyAction'),
      action: z.enum([
        'removeCountersFromPermanentOrSuspended',
        'putCountersOnPermanentOrSuspended',
        'removeAllCountersAndPrevent',
        'transformIncubatorTokens',
        'incubateTwice',
        'cloakTopOrHand',
        'goadTargetOrAllPlayerCreatures',
        'detainTargetCreature',
        'taxOpponentsSpellsUntilNextTurn',
        'removeCounterFromControlledDraw',
        'putCardFromHandSubtypeOntoBattlefield',
        'returnCardFromGraveyardFiltered',
        'exileUpToTwiceXGraveyardCards',
        'destroyXTargetArtifactsOrEnchantments',
        'gainTwiceXLife',
        'lookTopXPutUpToTwoToHand',
        'counterUnlessPayTwiceX',
        'removeTwiceXLoyaltyCounters',
        'shuffleUpToFourMv3FromGy',
        'loseAllAbilitiesBase11UntilEot',
        'targetCreatureConnives',
        'searchSubtypeLandTapped',
        'animateLandWithCounters',
        'createHasteTokenCopySacrificeEot',
        'putLandFromHandOrGyTapped',
        'phaseOutTargetCreature',
        'counterActivatedOrTriggeredAbility',
        'createTokenCopyOfToken',
        'createTokensPerAttackingCreature',
        'drawPerAttackingCreature',
        'putCountersEqualControlledLandsAndTrample',
        'animateLandsIndestructibleHaste',
        'controlledCreaturesDealPowerDamageToTarget',
        'gainLifeEqualGreatestPower',
        'create44DragonCopyOfPermanent',
        'drawEqualGreatestMvControlled',
        'exileOpponentsGyCreateThrullsGreatestPower',
        'destroyAndBonus',
        'wildShapeTransformUntilEot',
        'putExiledCardOnBottom',
        'sacrificeAnotherScryDraw',
        'creatureGetsMinusXPerSubtype',
        'grantSpellDeathtouchLifelink',
        'createImpDeathTriggerToken',
        'exileGyCreateSpiritOrCounter',
        'targetBecomesPreparedOrUnprepared',
        'bounceTargetSpellOrNonland',
        'transformSelf',
        'putSelfOnTopOfLibrary',
        'copyTargetInstantOrSorcery',
        'removeAllRadCountersSacrificeSelf',
        'returnPermanentOpponentControls',
        'createRatCantBlock',
        'putShieldCounterOnTarget',
        'pumpOtherCreatureOrVehicleCounters',
        'lookTopFiveArtifactToHand',
        'targetDoesNotUntapNextUntap',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(0).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      counter: CounterKindSchema.optional(),
      keyword: GrantableKeywordSchema.optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      countFrom: z.literal('chosenX').optional(),
      twiceX: z.literal(true).optional(),
    }),
    render: (effect) => `Execute modal action (${effect.action}).`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_HAND_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** 6. CR 601.2c: Generalized "Choose target ..." / "Choose two ..." / "Choose a ..." spells. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('chooseTargetSpellAction'),
      action: z.enum([
        'redirectAllDamageToChosenAndDiePayoff',
        'stealAndAttachEquipmentUntilEot',
        'delayedDeathEarthbend',
        'becomeCommander',
        'nextEntersAsCopyOfChosen',
        'dealDamageEqualTwiceParty',
        'flipCoinStealOrCounterSpell',
        'radiateCopySingleTargetSpell',
        'chooseTwoCreaturesDrawAndPumpDiff',
        'chooseTwoCreaturesUntapCountersKeywords',
        'soulfireEruptionExileDamage',
        'guildPactTwoColorsMana',
        'sinisterWaltzRandomReanimateTwo',
        'supportAndFightOpposingCreature',
        'chooseOpponentLandDestroyAndTokens',
        'rollD6TargetCreature',
        'rollD20BounceOrSteal',
        'chooseTwoTargetCountersAndPump',
        'marchFromVelisVelLandsBecomeCopy',
      ]),
      target: TargetSpecSchema.optional(),
      amount: z.int().min(0).max(20).optional(),
    }),
    render: (effect) => `Execute chosen-target spell action (${effect.action}).`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_HAND_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
