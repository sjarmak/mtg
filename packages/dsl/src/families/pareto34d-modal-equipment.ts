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
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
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
    render: (effect, ctx) => {
      const targetText = effect.target !== undefined ? ctx.who(effect.target) : 'target permanent';
      const n = effect.amount ?? 1;
      switch (effect.action) {
        case 'phaseOutEquipped':
          return 'Equipped creature phases out.';
        case 'pumpEquippedChosenX':
          return 'Equipped creature gets +X/+0 until end of turn.';
        case 'animateEquipmentUntilEot':
          return `Until end of turn, this Equipment becomes a ${String(effect.power ?? 4)}/${String(effect.toughness ?? 4)} creature.`;
        case 'sacrificeSelfUnblockableAndSacrificeHostEot':
          return "Sacrifice this Equipment: Equipped creature can't be blocked this turn. Sacrifice it at the beginning of the next end step.";
        case 'grantCombatDamagePlayerLosesUntilEot':
          return 'Until end of turn, equipped creature gains "Whenever this creature deals combat damage to a player, that player loses the game."';
        case 'mayTapOrUntapEquipped':
          return 'You may tap or untap equipped creature.';
        case 'payManaDestroyOpponentsPermanent':
          return `Destroy ${targetText}.`;
        case 'returnEquippedAtNextEndStep':
          return "Exile equipped creature. Return it to the battlefield under its owner's control at the beginning of the next end step.";
        case 'revealUntilSharedTypeToHand':
          return 'You may reveal cards from the top of your library until you reveal a creature card that shares a creature type with it. Put that card into your hand and the rest on the bottom of your library in a random order.';
        case 'becomeCreatureOnHostDeath':
          return `This Equipment becomes a ${String(effect.power ?? 2)}/${String(effect.toughness ?? 2)} creature.`;
        case 'doubleCountersOnDieRoll':
          return 'Roll a d20. Double the number of +1/+1 counters on equipped creature.';
        case 'exileTargetUntilSourceLeaves':
          return `Exile ${targetText} until this Equipment leaves the battlefield.`;
        case 'becomeCopyOfExiledCard':
          return 'Equipped creature becomes a copy of a card exiled with this Equipment until end of turn.';
        case 'searchNamedOrSubtypeToHandOrAttach':
          return effect.cardName !== undefined
            ? `Search your library for a card named ${effect.cardName}, reveal it, put it into your hand, then shuffle.`
            : `Search your library for a ${effect.subtype ?? 'Equipment'} card, reveal it, put it into your hand, then shuffle.`;
        case 'unattachTutorCastInstant':
          return 'Unattach this Equipment. Search your library for an instant card, reveal it, and cast it without paying its mana cost, then shuffle.';
        case 'blockingCreatureLosesAbilitiesUntilEot':
          return 'Each creature blocking equipped creature loses all abilities until end of turn.';
        case 'damageBlockingCreatures':
          return `This Equipment deals ${String(n)} damage to each creature blocking equipped creature.`;
        case 'gainKeywordUntilEot':
          return `Equipped creature gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword ?? 'indestructible']} until end of turn.`;
        case 'putCounterOnSelf': {
          const cName = COUNTER_DECLARATIONS[effect.counter ?? 'charge'].printName;
          return `Put ${n === 1 ? `${/^[aeiou]/iu.test(cName) ? 'an' : 'a'} ${cName} counter` : `${numberWord(n)} ${cName} counters`} on this Equipment.`;
        }
        case 'untapAndAddCounterChoice':
          return 'Untap equipped creature and put a +1/+1 counter on it.';
        case 'tapAndLockDamagedCreature':
          return "Tap that creature. It doesn't untap during its controller's next untap step.";
        case 'returnCreatureDamagedByHostAndAttach':
          return 'Return that creature to the battlefield under your control and attach this Equipment to it.';
        case 'createCopyTokenOnSacrificeSelf':
          return "Create a token that's a copy of equipped creature.";
        case 'destroyDeathtouchCombatPartner':
          return 'Destroy each creature dealt combat damage by equipped creature this turn.';
        case 'returnSelfToHand':
          return "Return this Equipment to its owner's hand.";
        case 'attachToTargetOpponentCreature':
          return `Attach this Equipment to ${targetText}.`;
        case 'airbendOrLearnOrInitiative':
          return 'You take the initiative.';
      }
    },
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
    render: (effect) => {
      const n = effect.amount ?? 1;
      switch (effect.payoff) {
        case 'putCounterAndProliferate':
          return 'Put a +1/+1 counter on equipped creature, then proliferate.';
        case 'destroyPlaneswalkerAndArtifact':
          return 'Destroy up to one target planeswalker and up to one target artifact.';
        case 'exileTopTwoPlayAndExtraLand':
          return 'Exile the top two cards of your library. You may play them this turn, and you may play an additional land this turn.';
        case 'surveilAndCastSmallInstantSorceryFromGy':
          return `Surveil ${String(n)}. You may cast an instant or sorcery spell with mana value ${String(n)} or less from your graveyard without paying its mana cost.`;
        case 'createTreasureAndCopyNextSpell':
          return 'Create a Treasure token. When you next cast an instant or sorcery spell this turn, copy it.';
        case 'fireIceWarPeace':
          return 'This Equipment deals 2 damage to any target and you draw a card, then deals damage to defending player equal to the number of cards in their hand and you gain 1 life for each card in your hand.';
        case 'conniveXEqualDamage':
          return 'Equipped creature connives X, where X is the amount of combat damage it dealt.';
        case 'drawAndCastHandSpellLeqDamage':
          return 'Draw a card, then you may cast a spell from your hand with mana value less than or equal to the damage dealt without paying its mana cost.';
        case 'exileOpponentTopPlayAnyColor':
          return "Exile the top card of that player's library. Until end of turn, you may cast that card using mana of any color.";
        case 'drawTwoDiscardTwoUnlessSubtype':
          return `Draw two cards, then discard two cards unless you discard a ${effect.subtype ?? 'Pirate'} card.`;
        case 'exileOpponentTopPermanentOrFish':
          return "Exile the top card of that player's library. If it's a permanent card, you may put it onto the battlefield under your control; otherwise create a 1/1 blue Fish creature token.";
        case 'castCreatureFromOpponentGy':
          return "You may cast a creature spell from that player's graveyard without paying its mana cost.";
        case 'scryAndDraw':
          return `Scry ${String(n)}, then draw a card.`;
        case 'mayDrawDiscard':
          return 'You may draw a card. If you do, discard a card.';
        case 'createFoodOrBloodOrTreasure':
          return `Create a ${effect.tokenKind ?? 'Treasure'} token.`;
        case 'untapHostAndGainLife':
          return `Untap equipped creature and you gain ${String(n)} life.`;
        case 'putAuraFromHandAttached':
          return 'You may put an Aura card from your hand onto the battlefield attached to equipped creature.';
        case 'createAttackingToken':
          return `Create a tapped and attacking ${effect.subtype ?? 'Warrior'} creature token.`;
        case 'untapAndScry':
          return `Untap equipped creature, then scry ${String(n)}.`;
        case 'attacksAloneDrain':
          return `Defending player loses ${String(n)} life and you gain ${String(n)} life.`;
        case 'maySacrificeOtherDraw':
          return 'You may sacrifice another creature. If you do, draw a card.';
        case 'lookTopSixSharedType':
          return 'Look at the top six cards of your library. You may reveal a creature card that shares a creature type with equipped creature and put it into your hand. Put the rest on the bottom of your library in a random order.';
        case 'drawRevealPumpLoseMvLife':
          return "Draw a card and reveal it. Equipped creature gets +X/+0 until end of turn and you lose X life, where X is that card's mana value.";
        case 'rollD6PumpAndDrawIfGreatest':
          return 'Roll a six-sided die. Equipped creature gets +X/+0 until end of turn, where X is the result. Draw a card if it has the greatest power among creatures on the battlefield.';
        case 'anotherAttackerIndestructible':
          return 'Another target attacking creature gains indestructible until end of turn.';
        case 'ventureIntoDungeon':
          return 'Venture into the dungeon.';
        case 'opponentRadOnCast':
          return `Target opponent gets ${numberWord(n)} rad counter${n === 1 ? '' : 's'}.`;
      }
    },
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
    render: (effect, ctx) => {
      const targetText = effect.target !== undefined ? ctx.who(effect.target) : 'target permanent';
      const n = effect.amount ?? 1;
      const cName = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
      switch (effect.action) {
        case 'removeCountersFromPermanentOrSuspended':
          return `Remove up to ${numberWord(n)} counters from ${targetText} or suspended card.`;
        case 'putCountersOnPermanentOrSuspended':
          return `Put ${numberWord(n)} ${cName} counter${n === 1 ? '' : 's'} on ${targetText} or suspended card.`;
        case 'removeAllCountersAndPrevent':
          return `Remove all counters from ${targetText}. Prevent all damage that would be dealt to it this turn.`;
        case 'transformIncubatorTokens':
          return 'Transform all Incubator tokens you control.';
        case 'incubateTwice':
          return `Incubate ${String(n)} twice.`;
        case 'cloakTopOrHand':
          return 'Cloak the top card of your library.';
        case 'goadTargetOrAllPlayerCreatures':
          return `Goad ${targetText}.`;
        case 'detainTargetCreature':
          return `Detain ${targetText}.`;
        case 'taxOpponentsSpellsUntilNextTurn':
          return `Until your next turn, spells your opponents cast cost {${String(n)}} more to cast.`;
        case 'removeCounterFromControlledDraw':
          return 'Remove a counter from a permanent you control. If you do, draw a card.';
        case 'putCardFromHandSubtypeOntoBattlefield':
          return `You may put a ${effect.subtype ?? 'creature'} card from your hand onto the battlefield.`;
        case 'returnCardFromGraveyardFiltered':
          return `Return ${targetText} from your graveyard to your hand.`;
        case 'exileUpToTwiceXGraveyardCards':
          return 'Exile up to twice X target cards from graveyards.';
        case 'destroyXTargetArtifactsOrEnchantments':
          return 'Destroy up to X target artifacts and/or enchantments.';
        case 'gainTwiceXLife':
          return 'You gain twice X life.';
        case 'lookTopXPutUpToTwoToHand':
          return 'Look at the top X cards of your library. Put up to two of them into your hand and the rest on the bottom of your library in a random order.';
        case 'counterUnlessPayTwiceX':
          return 'Counter target spell unless its controller pays twice {X}.';
        case 'removeTwiceXLoyaltyCounters':
          return 'Remove twice X loyalty counters from target planeswalker.';
        case 'shuffleUpToFourMv3FromGy':
          return 'Shuffle up to four target cards with mana value 3 or less from your graveyard into your library.';
        case 'loseAllAbilitiesBase11UntilEot':
          return `Until end of turn, ${targetText} loses all abilities and has base power and toughness 1/1.`;
        case 'targetCreatureConnives':
          return `${targetText[0]!.toUpperCase()}${targetText.slice(1)} connives.`;
        case 'searchSubtypeLandTapped':
          return `Search your library for a ${effect.subtype ?? 'basic land'} card, put it onto the battlefield tapped, then shuffle.`;
        case 'animateLandWithCounters':
          return `Put ${numberWord(n)} +1/+1 counters on target land you control. It becomes a 0/0 Elemental creature with haste that's still a land.`;
        case 'createHasteTokenCopySacrificeEot':
          return `Create a token that's a copy of ${targetText}. It gains haste. Sacrifice it at the beginning of the next end step.`;
        case 'putLandFromHandOrGyTapped':
          return 'Put a land card from your hand or graveyard onto the battlefield tapped.';
        case 'phaseOutTargetCreature':
          return `${targetText[0]!.toUpperCase()}${targetText.slice(1)} phases out.`;
        case 'counterActivatedOrTriggeredAbility':
          return 'Counter target activated or triggered ability.';
        case 'createTokenCopyOfToken':
          return `Create a token that's a copy of ${targetText}.`;
        case 'createTokensPerAttackingCreature':
          return 'Create a 1/1 creature token for each attacking creature.';
        case 'drawPerAttackingCreature':
          return 'Draw a card for each attacking creature.';
        case 'putCountersEqualControlledLandsAndTrample':
          return `Put X +1/+1 counters on ${targetText}, where X is the number of lands you control. It gains trample until end of turn.`;
        case 'animateLandsIndestructibleHaste':
          return "Until end of turn, lands you control become 3/3 Elemental creatures with indestructible and haste. They're still lands.";
        case 'controlledCreaturesDealPowerDamageToTarget':
          return `Each creature you control deals damage equal to its power to ${targetText}.`;
        case 'gainLifeEqualGreatestPower':
          return 'You gain life equal to the greatest power among creatures you control.';
        case 'create44DragonCopyOfPermanent':
          return `Create a token that's a copy of ${targetText}, except it's a 4/4 Dragon creature with flying.`;
        case 'drawEqualGreatestMvControlled':
          return 'Draw cards equal to the greatest mana value among permanents you control.';
        case 'exileOpponentsGyCreateThrullsGreatestPower':
          return "Exile target opponent's graveyard. Create a 1/1 black Thrull creature token for each creature card exiled this way.";
        case 'destroyAndBonus':
          return `Destroy ${targetText}.`;
        case 'wildShapeTransformUntilEot':
          return `Until end of turn, ${targetText} becomes a creature with base power and toughness ${String(effect.power ?? 1)}/${String(effect.toughness ?? 5)}.`;
        case 'putExiledCardOnBottom':
          return "Put target exiled card on the bottom of its owner's library.";
        case 'sacrificeAnotherScryDraw':
          return 'You may sacrifice another creature. If you do, scry 1, then draw a card.';
        case 'creatureGetsMinusXPerSubtype':
          return `${targetText[0]!.toUpperCase()}${targetText.slice(1)} gets -X/-X until end of turn, where X is the number of ${effect.subtype ?? 'creature'}s you control.`;
        case 'grantSpellDeathtouchLifelink':
          return 'Target spell gains deathtouch and lifelink until end of turn.';
        case 'createImpDeathTriggerToken':
          return 'Create a 1/1 black Imp creature token with "When this creature dies, each opponent loses 1 life."';
        case 'exileGyCreateSpiritOrCounter':
          return 'Exile target card from a graveyard. Create a 1/1 colorless Spirit creature token or put a +1/+1 counter on target creature you control.';
        case 'targetBecomesPreparedOrUnprepared':
          return `${targetText[0]!.toUpperCase()}${targetText.slice(1)} becomes prepared.`;
        case 'bounceTargetSpellOrNonland':
          return `Return ${targetText} to its owner's hand.`;
        case 'transformSelf':
          return 'Transform this permanent.';
        case 'putSelfOnTopOfLibrary':
          return "Put this permanent on top of its owner's library.";
        case 'copyTargetInstantOrSorcery':
          return 'Copy target instant or sorcery spell. You may choose new targets for the copy.';
        case 'removeAllRadCountersSacrificeSelf':
          return 'Remove all rad counters from you and sacrifice this permanent.';
        case 'returnPermanentOpponentControls':
          return "Return target permanent an opponent controls to its owner's hand.";
        case 'createRatCantBlock':
          return `Create ${n === 1 ? 'a 1/1 black Rat creature token' : `${numberWord(n)} 1/1 black Rat creature tokens`} with "This creature can't block."`;
        case 'putShieldCounterOnTarget':
          return `Put a shield counter on ${targetText}.`;
        case 'pumpOtherCreatureOrVehicleCounters':
          return `Put ${numberWord(n)} +1/+1 counter${n === 1 ? '' : 's'} on another target creature or Vehicle.`;
        case 'lookTopFiveArtifactToHand':
          return 'Look at the top five cards of your library. You may reveal an artifact card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.';
        case 'targetDoesNotUntapNextUntap':
          return `${targetText[0]!.toUpperCase()}${targetText.slice(1)} doesn't untap during its controller's next untap step.`;
      }
    },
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
    render: (effect, ctx) => {
      const targetText = effect.target !== undefined ? ctx.who(effect.target) : 'target creature';
      switch (effect.action) {
        case 'redirectAllDamageToChosenAndDiePayoff':
          return `Choose ${targetText}. All damage that would be dealt to you and permanents you control this turn is dealt to that creature instead.`;
        case 'stealAndAttachEquipmentUntilEot':
          return 'Gain control of target Equipment until end of turn and attach it to target creature you control.';
        case 'delayedDeathEarthbend':
          return `Choose ${targetText}. When it dies this turn, return it to the battlefield tapped under its owner's control.`;
        case 'becomeCommander':
          return `Choose ${targetText}. It becomes your commander for the rest of the game.`;
        case 'nextEntersAsCopyOfChosen':
          return `Choose ${targetText}. The next creature to enter under your control this turn enters as a copy of it.`;
        case 'dealDamageEqualTwiceParty':
          return `${ctx.cardName} deals damage to ${targetText} equal to twice the number of creatures in your party.`;
        case 'flipCoinStealOrCounterSpell':
          return 'Flip a coin. If you win the flip, gain control of target spell and you may choose new targets for it. If you lose the flip, counter that spell.';
        case 'radiateCopySingleTargetSpell':
          return 'Choose target instant or sorcery spell that targets only a single permanent or player. Copy that spell for each other permanent or player the spell could target.';
        case 'chooseTwoCreaturesDrawAndPumpDiff':
          return 'Choose two target creatures. Draw cards equal to the difference in their powers, and the creature with lesser power gets +X/+0 until end of turn, where X is that difference.';
        case 'chooseTwoCreaturesUntapCountersKeywords':
          return 'Choose up to two target creatures. Untap them, put a +1/+1 counter on each, and they gain vigilance and lifelink until end of turn.';
        case 'soulfireEruptionExileDamage':
          return "Choose any number of targets. For each of them, exile the top card of your library, then this spell deals damage equal to that card's mana value to that permanent or player. You may play those cards until the end of your next turn.";
        case 'guildPactTwoColorsMana':
          return 'Choose two colors. Add two mana of each of the chosen colors.';
        case 'sinisterWaltzRandomReanimateTwo':
          return 'Choose three target creature cards in your graveyard. Return two of them chosen at random to the battlefield and put the other on the bottom of your library.';
        case 'supportAndFightOpposingCreature':
          return "Put a +1/+1 counter on target creature you control, then it fights target creature you don't control.";
        case 'chooseOpponentLandDestroyAndTokens':
          return 'Destroy target nonbasic land an opponent controls, then create two 1/1 creature tokens.';
        case 'rollD6TargetCreature':
          return `Choose ${targetText} and roll a six-sided die. It gets +X/+X until end of turn, where X is the result.`;
        case 'rollD20BounceOrSteal':
          return `Choose ${targetText} and roll a d20. Return it to its owner's hand, or gain control of it on 20.`;
        case 'chooseTwoTargetCountersAndPump':
          return 'Choose up to two target creatures. Put a +1/+1 counter on each of them, and they get +2/+2 until end of turn.';
        case 'marchFromVelisVelLandsBecomeCopy':
          return 'Choose a nonbasic land type. Each land you control of that type becomes a copy of target creature you control until end of turn.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_HAND_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
