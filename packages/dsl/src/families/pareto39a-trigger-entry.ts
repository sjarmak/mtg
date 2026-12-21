/**
 * Pareto 39A general CR-faithful effect families for top post-Pareto-38
 * `trigger.entry` and ability-worded ETB clusters across Scryfall Paper 30k
 * and pinned catalogs:
 *
 * 1. `pareto39aEntryRemovalAndControl` — CR 115.7 / 400 / 406 / 610.3 / 611 /
 *    701.7 / 701.17 / 701.21 / 701.38 ETB airbend, exile-until-leaves / delayed
 *    end-step blink / immediate flicker (Appa, Aang, Out of Town, Lagrella,
 *    Yannik, Sigrid, Haytham Kenway, Koya, Yorion, Ennis, Icewind Stalwart,
 *    Gandalf Shadow's Foe), destroy/exile with dynamic/conditional riders
 *    (Vivisection Evangelist, Rites of Banishment, Necron Deathmark, Sundering
 *    Archaic, Rhino, Eowyn, Anthropede, Splinter, Tetzimoc, Puresteel Angel,
 *    Koh, Commander Sofia Daguerre, The Spot, Killmonger), bounce & edict
 *    (Tidecaller Mentor, Deadeye Rig-Hauler, Justice, Llawan, Metalhead,
 *    Barrin, Sheoldred, Legate Lanius, Ravenous Necrotitan, Malik,
 *    Tresserhorn's Lord, Azula, Winter), and tap/stun/freeze/goad/control/
 *    face-down/redirect/counter/restriction (Githzerai Monk, Dragon Turtle,
 *    Juvenile Mist Dragon, Omega, The Wondrous Wasp, Insufferable Balladeer,
 *    Kang, Grishnakh, Zidane, Nihiloor, Illithid Harvester, Sister of Silence,
 *    Hydroelectric Specimen, Azor, Mournwillow, Lizard).
 * 2. `pareto39aEntryDamageLifeAndStats` — CR 104 / 118 / 119 / 120 / 122 /
 *    603.7 / 613 / 701.12 / 701.27 ETB direct, scaled, divided, reflexive, and
 *    fight damage (Ureni, Gandalf Spark Starter, Jet, Munitions Expert, Khan,
 *    Outrage Shaman, Noise Marine, Explosive Prodigy, Saavik, Meria's Outrider,
 *    Themberchaud, Morlun, Mjolnir, The Black Arrow, Bullseye, Eomer, Bartz and
 *    Boko, Batroc, Kraul Harpooner, T'Pring, Wolverine, Kogla, Yoshimaru,
 *    Thorin), scaled life drain/gain/exchange/set/loss-prevention/choice
 *    (Luminollusk, Shimmercreep, Radiant Epicure, Christine Chapel, Shard of
 *    the Nightbringer, Mister Negative, Loxodon Lifechanter, Nira, Phage,
 *    Malboro, Lord Xander, Sycorax Commander, Mutalith Vortex Beast), scaled
 *    P/T buffs/debuffs & delayed combat/death/prevention triggers (Heartlash
 *    Cinder, Vigorspore Wurm, Moodmark Painter, Prismabasher, Cloud of
 *    Darkness, Chupacabra Echo, Nightshade Assassin, Tragic Banshee, Poisoner's
 *    Apprentice, Zenos yae Galvus, Blue Dragon, Leonardo, Massacre Girl, Green
 *    Dragon, Gatta and Luzzu, Thancred Waters, Rhys), and ETB counters,
 *    proliferate, animation, attach, monarch/earthbend/rad/energy (Old-Growth
 *    Educator, Scarlet Spider, Tanazir Quandrix, Ezuri, Wan Shi Tong, The
 *    Master of Keys, Kangee, Sting, Cloud, Intrepid Adversary, Kathril, Kenku
 *    Artificer, Garland, Jared Carthalion, The Spear of Bashenga, Crown of
 *    Gondor, Bumi, Toph, The Master Transcendent, The Motherlode, Rilsa Rael,
 *    Barrowin).
 * 3. `pareto39aEntryLibraryAndCardFlow` — CR 121 / 401 / 406 / 701.8 / 701.13 /
 *    701.19 / 701.20 ETB top-of-library look/reveal/exile-until/impulse/suspend
 *    and Parley/pile-split (Voda Sea Scavenger, Hoshi Sato, Black Cat, Lobelia,
 *    Muxus, Marina Vendrell, The Brewing Chef, Aurora Awakener, Hei Bai,
 *    Sibylline Soothsayer, Atris, Jeleva, Hugs, Ensign Pavel Chekov, Selvala's
 *    Enforcer), library & multi-zone search (Prismatic Undercurrents, Scouting
 *    Hawk, Space Marine Scout, Moon-Blessed Cleric, Sazh Katzroy, Iname as One,
 *    Burning-Rune Demon, Trench Gorger, Agency Outfitter, Kassandra, Shaun &
 *    Rebecca), mill-and-pick (Lluwen, T'Chaka, Rosheen, Dogmeat, Lumra, Gyruda,
 *    The Cyber-Controller, Lasyd Prowler), and conditional/scaled draw, hand
 *    disruption, and hand-to-battlefield land drops (Shinestriker, Transcendent
 *    Archaic, Clockwork Servant, Fblthp, Plagon, Duskana, Indominus Rex,
 *    Keruga, Imskir, Tataru Taru, Celes, Katara, Klaw, Cultivator Colossus,
 *    Lt. Arex).
 * 4. `pareto39aEntryGraveyardAndExile` — CR 400 / 404 / 406 / 601 / 701.32 ETB
 *    reanimation, assimilate, and graveyard-return triggers (Sister Hospitaller,
 *    Annie Flash, Bortuk Bonerattle, Anti-Venom, Carnage, Borg Queen,
 *    Bladewing's Thrall), graveyard/exile free or alternate casting (Halo
 *    Forager, Quistis Trepe, Roving Actuator, Thor, Uldaros Theorix, Hama),
 *    graveyard exile/extract/shuffle/evidence/processor (Malanthrope, Kotose,
 *    Gollum, Zethi, Mairsil, Surveillance Monitor, Ulamog's Nullifier,
 *    Covetous Castaway, Bazaar of Wonders), and Will of the council / Council's
 *    dilemma / Secret council ETB votes (Magister of Worth, Custodi Squire,
 *    Orchard Elemental, Council Guardian, Messenger Jays, Elrond).
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function cap(s: string): string {
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1);
}

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function sourceLabel(
  noun: 'creature' | 'artifact' | 'enchantment' | 'permanent' | 'cardName' | undefined,
  cardName: string,
): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  if (noun === 'permanent') return 'this permanent';
  return 'this creature';
}

const ALL_PARETO39A_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetCreatureYouDontControl',
  'targetPermanent',
  'targetPermanentYouControl',
  'targetPermanentOpponentControls',
  'targetPermanentYouDontControl',
  'targetNonlandPermanentOpponentControls',
  'targetNonlandPermanentYouDontControl',
  'targetPermanentYouOwn',
  'targetArtifactOrEnchantment',
  'targetArtifactYouControl',
  'targetArtifactYouDontControl',
  'targetPlayer',
  'targetOpponent',
  'targetPlayerOrPlaneswalker',
  'targetCardInYourGraveyard',
  'targetCardInAGraveyard',
  'targetCardInOpponentsGraveyard',
] as const;

const SourceNounSchema = z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']);

const EntryScaleSchema = z.enum([
  'colorsAmongPermanents',
  'basicLandTypesAmongLands',
  'creatureCardsInYourGraveyard',
  'permanentCardsInYourGraveyard',
  'redManaSymbolsAmongPermanents',
  'colorsOfManaSpent',
  'manaSpentToCast',
  'landsYouControl',
  'nonbasicLandsYouControl',
  'differentlyNamedLandsYouControl',
  'mountainsYouControl',
  'creaturesYouControl',
  'subtypeYouControl',
  'artifactsYouControlHalfRoundedDown',
  'spellsCastThisTurn',
  'creatureTypesAmongNonBorgCreatures',
  'nonbasicLandsTargetOpponentControls',
  'creaturesTargetOpponentControls',
  'toughnessGreaterThanPowerCreatures',
  'baseTwoTwoCreatures',
  'countersOnSelf',
  'otherPermanentsMvThreeOrMore',
  'selfPower',
  'announcedX',
  'announcedXHalfRoundedDown',
  'timesKicked',
  'opponentsCount',
  'targetHandSize',
]);

const EntryConditionSchema = z.enum([
  'corrupted',
  'gainedLifeThisTurn',
  'threshold',
  'delirium',
  'morbid',
  'adamant',
  'voidThisTurn',
  'opponentMoreLands',
  'attackedThisTurn',
  'wasCast',
  'wasCastFromHand',
  'notCastFromHand',
  'wasKicked',
  'enteredOrCastFromLibrary',
  'noMonarch',
  'additionalCostPaid',
  'sneakCostPaid',
]);

export const pareto39aTriggerEntryFamily = [
  // -------------------------------------------------------------------------
  // 1. ETB Removal, Exile/Blink/Airbend, Bounce/Edict, Tap/Stun/Goad/Control
  // -------------------------------------------------------------------------
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39aEntryRemovalAndControl'),
      mode: z.enum([
        'airbend',
        'exileUntilLeavesOrBlink',
        'destroyOrExile',
        'bounceOrEdict',
        'tapStunGoadControlOrRedirect',
      ]),
      op: z
        .enum([
          // airbend
          'airbendAnyOtherOwnedNonland',
          'airbendUpToOneOtherNonland',
          'airbendAnotherCreature',
          // exileUntilLeavesOrBlink
          'exileUntilLeaves',
          'exileUntilLeavesDifferentPlayersWithReturnCounters',
          'exileAnotherControlledUntilLeavesDistributePowerCounters',
          'exileUntilLeavesPerOpponent',
          'exileReturnAtEndStep',
          'exileReturnAtEndStepUnlessPay',
          'exileAnyOtherOwnedNonlandsReturnAtEndStep',
          'flickerImmediate',
          'flickerLandsTapped',
          // destroyOrExile
          'destroyTarget',
          'destroyAttackingExileIfSubtype',
          'destroyAndMill',
          'destroyArtifactOrLandAndDistributeCountersTrample',
          'destroyLegendaryControllerCreatesJunk',
          'destroyOpponentsWithCounter',
          'exileTarget',
          'exileGreaterPowerGrantLegendaryProtection',
          'exileNonlandAndGraveyardNonland',
          'exileAllNonColorlessArtifacts',
          'exileTargetConverge',
          'optionalCostDestroyTarget',
          // bounceOrEdict
          'bounceTarget',
          'bounceAllOpponentsColorCreatures',
          'eachOpponentSacrificesNontokenCreatureOrPlaneswalker',
          'eachOpponentSacrificesTenthRoundedUp',
          'sacrificeCreatureUnlessCondition',
          'secretDualChoiceSacrifice',
          'sacrificeSelfUnlessTripleCost',
          'opponentExilesNontokenCreatureAndGraveyardNonland',
          'optionalSacrificeEachOpponentSacrificesCreature',
          // tapStunGoadControlOrRedirect
          'tapAllCreaturesYouDontControl',
          'tapSelfAndTargetFreeze',
          'tapPerOpponentFreeze',
          'tapPerOpponentStunAndGainLifeScaled',
          'tapAndLoseAbilitiesWhileOnBattlefield',
          'tapEnchantedCreature',
          'cantBlockAndGoad',
          'goadSelfAndTargetWhileControlled',
          'amassAndThreaten',
          'threatenWithLifelinkHaste',
          'tapPerOpponentControlSmallerWhileControlled',
          'turnTappedNontokenCreaturesFaceDownHorrors',
          'counterSpellOrAbility',
          'redirectSingleTargetInstantOrSorceryToSelf',
          'opponentsCantCastInstantOrSorceryNextTurn',
          'creaturesSmallPowerCantBlockThisTurn',
          'loseAbilitiesBecomeBasePtCreature',
        ])
        .optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
      condition: EntryConditionSchema.optional(),
      scaleBy: EntryScaleSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      thirdAmount: z.int().min(1).max(20).optional(),
      basePower: z.int().min(0).max(20).optional(),
      baseToughness: z.int().min(0).max(20).optional(),
      color: ColorSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      counter: CounterKindSchema.optional(),
      counterName: z.string().min(1).max(30).optional(),
      manaCost: ManaCostSchema.optional(),
      optionalCost: z
        .enum(['discardOrPayMana', 'sacrificeAnotherCreature', 'sacrificeCreatureOrPlaneswalker'])
        .optional(),
      may: z.literal(true).optional(),
      upToCount: z.int().min(1).max(8).optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'target permanent';
      if (effect.mode === 'airbend') {
        if (effect.op === 'airbendAnyOtherOwnedNonland') {
          return 'Airbend any number of other target nonland permanents you control.';
        }
        if (effect.op === 'airbendAnotherCreature') {
          return 'Airbend another target creature.';
        }
        return 'Airbend up to one other target nonland permanent.';
      }
      if (effect.mode === 'exileUntilLeavesOrBlink') {
        switch (effect.op) {
          case 'exileUntilLeavesDifferentPlayersWithReturnCounters':
            return `Exile any number of other target creatures controlled by different players until ${self} leaves the battlefield. When an exiled card enters under your control this way, put ${numberWord(effect.amount ?? 2)} +1/+1 counters on it.`;
          case 'exileAnotherControlledUntilLeavesDistributePowerCounters':
            return `Exile another creature you control until ${self} leaves the battlefield. When you do, distribute X +1/+1 counters among any number of target creatures, where X is the exiled creature's power.`;
          case 'exileUntilLeavesPerOpponent':
            return `For each opponent, exile up to one target creature that player controls until ${self} leaves the battlefield.`;
          case 'exileReturnAtEndStep':
            return `Exile ${who}. Return that card to the battlefield under its owner's control at the beginning of the next end step.`;
          case 'exileReturnAtEndStepUnlessPay':
            return `Exile ${who}. At the beginning of the next end step, you may pay ${effect.manaCost !== undefined ? formatManaCost(effect.manaCost) : '{3}{B}'}. If you don't, return that card to the battlefield under its owner's control.`;
          case 'exileAnyOtherOwnedNonlandsReturnAtEndStep':
            return 'Exile any number of other nonland permanents you own and control. Return those cards to the battlefield at the beginning of the next end step.';
          case 'flickerImmediate':
            return `Exile ${who}, then return it to the battlefield under its owner's control.`;
          case 'flickerLandsTapped':
            return `Exile up to ${numberWord(effect.upToCount ?? 3)} target lands you control, then return them to the battlefield tapped under their owner's control.`;
          default:
            return `Exile ${who} until ${self} leaves the battlefield.`;
        }
      }
      if (effect.mode === 'destroyOrExile') {
        switch (effect.op) {
          case 'destroyAttackingExileIfSubtype':
            return `Destroy target attacking creature. If that creature is a ${effect.subtype ?? 'Demon'}, exile it instead.`;
          case 'destroyAndMill':
            return `Destroy up to one target creature and target player mills ${numberWord(effect.amount ?? 3)} cards.`;
          case 'destroyArtifactOrLandAndDistributeCountersTrample':
            return `Destroy target artifact or land. Distribute ${numberWord(effect.amount ?? 3)} +1/+1 counters among up to ${numberWord(effect.secondAmount ?? 3)} other target creatures. They gain trample until end of turn.`;
          case 'destroyLegendaryControllerCreatesJunk':
            return "Destroy up to one target legendary permanent. That permanent's controller creates a Junk token.";
          case 'destroyOpponentsWithCounter':
            return `Destroy each creature your opponents control with a ${effect.counterName ?? 'prey'} counter on it.`;
          case 'exileGreaterPowerGrantLegendaryProtection':
            return "Exile target creature an opponent controls with greater power. Legendary creatures you control gain protection from each of that creature's colors until end of turn.";
          case 'exileNonlandAndGraveyardNonland':
            return 'Exile up to one target nonland permanent and up to one target nonland permanent card from a graveyard.';
          case 'exileAllNonColorlessArtifacts':
            return "Exile all artifacts that aren't colorless.";
          case 'exileTargetConverge':
            return `Exile target nonland permanent an opponent controls with mana value less than or equal to the number of colors of mana spent to cast ${self}.`;
          case 'optionalCostDestroyTarget':
            if (effect.optionalCost === 'sacrificeAnotherCreature') {
              return `You may sacrifice another creature. When you do, destroy ${who}.`;
            }
            return `You may discard a card or pay ${effect.manaCost !== undefined ? formatManaCost(effect.manaCost) : '{2}'}. When you do, destroy ${who}.`;
          case 'exileTarget':
            return `Exile ${who}.`;
          default:
            return `Destroy ${who}.`;
        }
      }
      if (effect.mode === 'bounceOrEdict') {
        switch (effect.op) {
          case 'bounceAllOpponentsColorCreatures':
            return `Return all ${effect.color !== undefined ? COLOR_WORDS[effect.color] : 'blue'} creatures your opponents control to their owners' hands.`;
          case 'eachOpponentSacrificesNontokenCreatureOrPlaneswalker':
            return 'Each opponent sacrifices a nontoken creature or planeswalker of their choice.';
          case 'eachOpponentSacrificesTenthRoundedUp':
            return 'Each opponent sacrifices a tenth of the creatures they control of their choice, rounded up.';
          case 'sacrificeCreatureUnlessCondition':
            return 'Sacrifice a creature unless an opponent has three or more poison counters.';
          case 'secretDualChoiceSacrifice':
            return 'You and target opponent each secretly choose a creature that player controls. Then those choices are revealed, and that player sacrifices those creatures.';
          case 'sacrificeSelfUnlessTripleCost':
            return `Sacrifice ${self} unless you sacrifice ${numberWord(effect.amount ?? 3)} creatures, pay ${String(effect.secondAmount ?? 3)} life, and have target opponent draw ${numberWord(effect.thirdAmount ?? 3)} cards.`;
          case 'opponentExilesNontokenCreatureAndGraveyardNonland':
            return 'Target opponent exiles a nontoken creature they control, then they exile a nonland card from their graveyard.';
          case 'optionalSacrificeEachOpponentSacrificesCreature':
            return 'You may sacrifice a creature or planeswalker. When you do, each opponent sacrifices a creature of their choice.';
          default:
            return `${effect.may === true ? 'You may return' : 'Return'} ${who} to its owner's hand.`;
        }
      }
      switch (effect.op) {
        case 'tapAllCreaturesYouDontControl':
          return "Tap all creatures you don't control.";
        case 'tapSelfAndTargetFreeze':
          return `Tap ${self} and ${who}. They don't untap during their controllers' next untap steps.`;
        case 'tapPerOpponentFreeze':
          return "For each opponent, tap up to one target creature that player controls. Each of those creatures doesn't untap during its controller's next untap step.";
        case 'tapPerOpponentStunAndGainLifeScaled':
          return 'For each opponent, tap up to one target nonland permanent that opponent controls. Put X stun counters on each of those permanents and you gain X life, where X is the number of nonbasic lands you control.';
        case 'tapAndLoseAbilitiesWhileOnBattlefield':
          return `Tap ${who}. It loses all abilities for as long as ${self} remains on the battlefield.`;
        case 'tapEnchantedCreature':
          return 'Tap enchanted creature.';
        case 'cantBlockAndGoad':
          return `${cap(who)} can't block this turn. Goad it.`;
        case 'goadSelfAndTargetWhileControlled':
          return `Choose ${who}. ${cap(self)} and that creature are goaded for as long as you control ${self}.`;
        case 'amassAndThreaten':
          return `Amass ${effect.subtype ?? 'Orcs'} ${String(effect.amount ?? 2)}. When you do, until end of turn, gain control of target nonlegendary creature an opponent controls with power less than or equal to the amassed Army's power. Untap that creature. It gains haste until end of turn.`;
        case 'threatenWithLifelinkHaste':
          return `Gain control of ${who} until end of turn. Untap it. It gains lifelink and haste until end of turn.`;
        case 'tapPerOpponentControlSmallerWhileControlled':
          return `For each opponent, tap up to one untapped creature you control. When you do, gain control of target creature that player controls with power less than or equal to the tapped creature's power for as long as you control ${self}.`;
        case 'turnTappedNontokenCreaturesFaceDownHorrors':
          return "Turn any number of target tapped nontoken creatures face down. They're 2/2 Horror creatures.";
        case 'counterSpellOrAbility':
          return 'Counter target instant spell, sorcery spell, activated ability, or triggered ability.';
        case 'redirectSingleTargetInstantOrSorceryToSelf':
          return `You may change the target of target instant or sorcery spell with a single target to ${self}.`;
        case 'opponentsCantCastInstantOrSorceryNextTurn':
          return "Each opponent can't cast instant or sorcery spells during that player's next turn.";
        case 'creaturesSmallPowerCantBlockThisTurn':
          return `Creatures with power ${String(effect.amount ?? 2)} or less can't block this turn.`;
        case 'loseAbilitiesBecomeBasePtCreature':
          return `${cap(who)} loses all abilities and becomes a ${effect.color !== undefined ? COLOR_WORDS[effect.color] : 'green'} ${effect.subtype ?? 'Lizard'} creature with base power and toughness ${String(effect.basePower ?? 4)}/${String(effect.baseToughness ?? 4)}.`;
        default:
          return `Tap ${who}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO39A_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  // -------------------------------------------------------------------------
  // 2. ETB Damage, Fight, Life, Scaled Pump/Debuff, Delayed Triggers, Counters
  // -------------------------------------------------------------------------
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39aEntryDamageLifeAndStats'),
      mode: z.enum([
        'dealDamageOrFight',
        'lifeAndLossPrevention',
        'pumpDebuffOrDelayedTrigger',
        'countersAndAnimation',
      ]),
      op: z
        .enum([
          // dealDamageOrFight
          'dealDamageTarget',
          'dealDamageDivided',
          'dealDamageEachOpponent',
          'dealDamageEachOpponentAndTheirCreatures',
          'dealDamageEachOtherNonFlyingAndEachPlayer',
          'dealDamageDestroyIfSubtype',
          'optionalSacOrDiscardDealDamage',
          'monarchAndSelfPowerDamage',
          'eachOtherSubtypeDealsPowerDamage',
          'selfPowerDamageUpToKickedTargets',
          'fightTarget',
          'pumpAndOptionalFight',
          'choosePairFightDrawOnDeath',
          'attachEquipmentReflexivePowerDamage',
          // lifeAndLossPrevention
          'gainLifeScaled',
          'drainEachOpponentScaled',
          'drainHalfLifeRoundedUp',
          'exchangeLifeAndDrawLost',
          'setLifeToTotalToughness',
          'preventNextLossDrawAndSetLife',
          'loseGameUnlessCastFromHand',
          'eachOpponentDiscardLoseLifeExileTop',
          'targetOpponentDiscardsHalfRoundedDown',
          'villainousWheelOrHandDamage',
          'flipCoinPerOpponentDrawOrDamage',
          // pumpDebuffOrDelayedTrigger
          'pumpTargetScaled',
          'pumpUpToXTargetsScaled',
          'revealHandColorPumpNegativeX',
          'morbidShrink',
          'conditionalShrink',
          'chooseCreatureOthersShrink',
          'staggeredDebuffUntilNextTurn',
          'teamPumpConditional',
          'massacreGirlChain',
          'delayedOpponentCreatureDamageDestroy',
          'preventDamageToTargetPutCounters',
          'grantIndestructibleWhileControlled',
          'grantPersistUntilEot',
          'becomeMonarchOrGiveMonarch',
          'earthbendOp',
          'radOrEnergyCounters',
          'takeInitiativeOrVenture',
          // countersAndAnimation
          'putCountersConditionalOrOptional',
          'doublePlusOneCounters',
          'optionalPayProliferate',
          'putXPlusOneCountersAndDrawHalf',
          'putXPlusOneCountersAndMillDouble',
          'putCountersPerKicked',
          'putCountersPerOpponentCreaturesAndAttach',
          'attachUpToOneEquipmentToSelf',
          'payManaAnyNumberForCounters',
          'kathrilKeywordCounters',
          'putCountersAndAnimateArtifact',
        ])
        .optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
      condition: EntryConditionSchema.optional(),
      scaleBy: EntryScaleSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      thirdAmount: z.int().min(1).max(20).optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      scalePowerOnly: z.literal(true).optional(),
      scaleSign: z.enum(['positive', 'negative']).optional(),
      color: ColorSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      keyword: GrantableKeywordSchema.optional(),
      counter: CounterKindSchema.optional(),
      counterName: z.string().min(1).max(30).optional(),
      manaCost: ManaCostSchema.optional(),
      may: z.literal(true).optional(),
      upToCount: z.int().min(1).max(8).optional(),
      cantBecomeMonarchThisTurn: z.literal(true).optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'any target';
      if (effect.mode === 'dealDamageOrFight') {
        const dmg = effect.scaleBy !== undefined ? 'X' : String(effect.amount ?? 1);
        switch (effect.op) {
          case 'dealDamageDivided':
            return `${cap(self)} deals ${dmg} damage divided as you choose among ${effect.upToCount !== undefined ? `up to ${numberWord(effect.upToCount)}` : 'any number of'} targets.`;
          case 'dealDamageEachOpponent':
            return `${cap(self)} deals ${dmg} damage to each opponent.`;
          case 'dealDamageEachOpponentAndTheirCreatures':
            return `${cap(self)} deals ${dmg} damage to each opponent and each creature your opponents control.`;
          case 'dealDamageEachOtherNonFlyingAndEachPlayer':
            return `${cap(self)} deals ${dmg} damage to each other creature without flying and each player.`;
          case 'dealDamageDestroyIfSubtype':
            return `${cap(self)} deals ${dmg} damage to ${who}. If a ${effect.subtype ?? 'Dragon'} is dealt damage this way, destroy it.`;
          case 'optionalSacOrDiscardDealDamage':
            return `You may sacrifice an artifact or discard a nonland card. When you do, ${self} deals ${dmg} damage to ${who}.`;
          case 'monarchAndSelfPowerDamage':
            return `Target player becomes the monarch. ${cap(self)} deals damage equal to its power to any target.`;
          case 'eachOtherSubtypeDealsPowerDamage':
            return `Each other ${effect.subtype ?? 'Bird'} you control deals damage equal to its power to ${who}.`;
          case 'selfPowerDamageUpToKickedTargets':
            return `${cap(self)} deals damage equal to its power to each of up to X targets, where X is the number of times it was kicked.`;
          case 'fightTarget':
            return `${cap(self)} fights ${who}.`;
          case 'pumpAndOptionalFight':
            return `Choose ${who}. ${cap(self)} gets +X/+0 until end of turn, then you may have ${self} fight that creature.`;
          case 'choosePairFightDrawOnDeath':
            return 'Choose another target creature you control and target creature an opponent controls. You may have the chosen creatures fight each other. Whenever a creature that fought this way dies this turn, you draw a card.';
          case 'attachEquipmentReflexivePowerDamage':
            return 'Attach any number of target Equipment you control to target creature you control. When one or more Equipment become attached to that creature this way, that creature deals damage equal to its power to up to one target creature.';
          default:
            return `${effect.may === true ? 'You may have ' : ''}${self} deal${effect.may === true ? '' : 's'} ${dmg} damage to ${who}.`;
        }
      }
      if (effect.mode === 'lifeAndLossPrevention') {
        switch (effect.op) {
          case 'drainEachOpponentScaled':
            return 'Each opponent loses X life and you gain X life.';
          case 'drainHalfLifeRoundedUp':
            return 'Target opponent loses half their life, rounded up. You gain life equal to the life lost this way.';
          case 'exchangeLifeAndDrawLost':
            return 'You may exchange life totals with target opponent. If you lost life this way, draw that many cards.';
          case 'setLifeToTotalToughness':
            return 'You may have your life total become the total toughness of creatures you control.';
          case 'preventNextLossDrawAndSetLife':
            return `The next time you would lose the game this turn, instead draw ${numberWord(effect.amount ?? 3)} cards and your life total becomes ${String(effect.secondAmount ?? 5)}.`;
          case 'loseGameUnlessCastFromHand':
            return "If you didn't cast it from your hand, you lose the game.";
          case 'eachOpponentDiscardLoseLifeExileTop':
            return `Each opponent discards ${numberWord(effect.amount ?? 1)} card, loses ${String(effect.secondAmount ?? 2)} life, and exiles the top ${numberWord(effect.thirdAmount ?? 3)} cards of their library.`;
          case 'targetOpponentDiscardsHalfRoundedDown':
            return 'Target opponent discards half the cards in their hand, rounded down.';
          case 'villainousWheelOrHandDamage':
            return `Each opponent faces a villainous choice — That opponent discards all the cards in their hand, then draws that many cards minus one, or ${self} deals damage to that player equal to the number of cards in their hand.`;
          case 'flipCoinPerOpponentDrawOrDamage':
            return `Flip a coin for each opponent you have. For each flip you win, draw a card. For each flip you lose, ${self} deals ${String(effect.amount ?? 3)} damage to that player.`;
          default:
            return 'You gain X life.';
        }
      }
      if (effect.mode === 'pumpDebuffOrDelayedTrigger') {
        switch (effect.op) {
          case 'pumpUpToXTargetsScaled':
            return 'Up to X target creatures you control get +X/+X until end of turn.';
          case 'revealHandColorPumpNegativeX':
            return `You may reveal X ${effect.color !== undefined ? COLOR_WORDS[effect.color] : 'black'} cards in your hand. If you do, ${who} gets -X/-X until end of turn.`;
          case 'morbidShrink':
            return `${cap(who)} gets -1/-1 until end of turn. If a creature died this turn, that creature gets -13/-13 until end of turn instead.`;
          case 'conditionalShrink':
            return `${cap(who)} gets ${formatSigned(effect.powerDelta ?? -4)}/${formatSigned(effect.toughnessDelta ?? -4)} until end of turn.`;
          case 'chooseCreatureOthersShrink':
            return `Choose a creature an opponent controls. Until end of turn, creatures other than ${self} and the chosen creature get ${formatSigned(effect.powerDelta ?? -2)}/${formatSigned(effect.toughnessDelta ?? -2)}.`;
          case 'staggeredDebuffUntilNextTurn':
            return 'Until your next turn, target creature an opponent controls gets -3/-0, up to one other target creature gets -2/-0, and up to one other target creature gets -1/-0.';
          case 'teamPumpConditional':
            return `Creatures you control get ${formatSigned(effect.powerDelta ?? 2)}/${formatSigned(effect.toughnessDelta ?? 0)} until end of turn.`;
          case 'massacreGirlChain':
            return `Each other creature gets -1/-1 until end of turn. Whenever a creature dies this turn, each creature other than ${self} gets -1/-1 until end of turn.`;
          case 'delayedOpponentCreatureDamageDestroy':
            return 'Until end of turn, whenever a creature an opponent controls is dealt damage, destroy it.';
          case 'preventDamageToTargetPutCounters':
            return `Choose ${who}. If damage would be dealt to that creature this turn, prevent that damage and put that many +1/+1 counters on it.`;
          case 'grantIndestructibleWhileControlled':
            return `${cap(who)} gains indestructible for as long as you control ${self}.`;
          case 'grantPersistUntilEot':
            return `${cap(who)} gains persist until end of turn.`;
          case 'becomeMonarchOrGiveMonarch':
            if (effect.target !== undefined && effect.target.kind === 'targetOpponent') {
              return `Target opponent becomes the monarch.${effect.cantBecomeMonarchThisTurn === true ? " You can't become the monarch this turn." : ''}`;
            }
            return 'If there is no monarch, you become the monarch.';
          case 'earthbendOp':
            return `Earthbend ${effect.scaleBy !== undefined ? 'X' : String(effect.amount ?? 1)}.`;
          case 'radOrEnergyCounters':
            if (effect.counterName === 'energy') {
              return 'Choose target opponent. You get an amount of {E} equal to the number of nonbasic lands that player controls.';
            }
            return `Target player gets ${numberWord(effect.amount ?? 2)} rad counters.`;
          case 'takeInitiativeOrVenture':
            return effect.counterName === 'initiative'
              ? 'You take the initiative.'
              : 'Venture into the dungeon.';
          default: {
            const sign = effect.scaleSign === 'negative' ? '-' : '+';
            const delta = effect.scalePowerOnly === true ? `${sign}X/+0` : `${sign}X/${sign}X`;
            const kw =
              effect.keyword !== undefined
                ? ` gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} and`
                : '';
            return `${cap(who)}${kw} gets ${delta} until end of turn.`;
          }
        }
      }
      switch (effect.op) {
        case 'doublePlusOneCounters':
          return `Double the number of +1/+1 counters on ${who}.`;
        case 'optionalPayProliferate':
          return `You may pay ${effect.manaCost !== undefined ? formatManaCost(effect.manaCost) : '{3}'}. If you do, proliferate${(effect.amount ?? 1) === 2 ? ' twice' : ''}.`;
        case 'putXPlusOneCountersAndDrawHalf':
          return `Put X +1/+1 counters on ${self}. Then draw half X cards, rounded down.`;
        case 'putXPlusOneCountersAndMillDouble':
          return `Put X +1/+1 counters on ${self} and mill twice X cards.`;
        case 'putCountersPerKicked':
          return `Put X ${effect.counterName ?? 'feather'} counters on ${self}.`;
        case 'putCountersPerOpponentCreaturesAndAttach':
          return `Put a ${effect.counterName ?? 'hone'} counter on ${self} for each creature target opponent controls. Attach ${self} to up to one target creature you control.`;
        case 'attachUpToOneEquipmentToSelf':
          return `Attach up to one target Equipment you control to ${self}.`;
        case 'payManaAnyNumberForCounters':
          return `You may pay ${effect.manaCost !== undefined ? formatManaCost(effect.manaCost) : '{1}{W}'} any number of times. When you pay this cost one or more times, put that many ${effect.counterName ?? 'valor'} counters on ${self}.`;
        case 'kathrilKeywordCounters':
          return `Put a keyword counter on any creature you control for each evergreen keyword among creature cards in your graveyard. Then put a +1/+1 counter on ${self} for each counter put on a creature this way.`;
        case 'putCountersAndAnimateArtifact':
          return `Put ${numberWord(effect.amount ?? 3)} +1/+1 counters on ${who}. That artifact becomes a 0/0 ${effect.subtype ?? 'Homunculus'} artifact creature with ${effect.keyword !== undefined ? GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword] : 'flying'}.`;
        default:
          return `Put ${numberWord(effect.amount ?? 1)} +1/+1 counter${(effect.amount ?? 1) === 1 ? '' : 's'} on ${self}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO39A_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // -------------------------------------------------------------------------
  // 3. ETB Library Look/Reveal/Exile, Search, Mill-and-Pick, Draw/Discard/Land
  // -------------------------------------------------------------------------
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39aEntryLibraryAndCardFlow'),
      mode: z.enum(['lookRevealOrExileTop', 'searchLibrary', 'millAndPick', 'drawDiscardOrHandPut']),
      op: z
        .enum([
          // lookRevealOrExileTop
          'lookTopScaledPickOne',
          'lookOpponentTopExileFaceDownPlayable',
          'lookEachOpponentTopExileFaceDown',
          'revealTopPutMatchingOntoBattlefield',
          'revealTopPutAllMatchingToHand',
          'lookTopRevealMatchingToHand',
          'revealUntilXPermToBattlefield',
          'revealUntilSubtypeToBattlefield',
          'revealUntilNonlandMinMvSuspend',
          'opponentSplitsTopThreePiles',
          'eachPlayerExilesTopScaled',
          'eachOpponentExilesTopScaledChooseLandPlayable',
          'exileTopXImpulseNextTurn',
          'parleyRevealCountersAndDraw',
          // searchLibrary
          'searchUpToXBasicLandsToHand',
          'searchPlainsToBattlefieldTappedIfOpponentMoreLands',
          'searchCardCategoryToTop',
          'searchSubtypeOrBasicLandToHand',
          'searchSubtypePermanentToBattlefield',
          'searchTwoDifferentNamesOpponentSplits',
          'searchAnyLandsExileSetBasePt',
          'searchMultiZoneNamedToBattlefield',
          // millAndPick
          'millAndReturnMatching',
          'millAndReturnAllLandsTapped',
          'eachPlayerMillsReanimateEvenMvCreature',
          'eachOpponentMillsReanimateFaceDownCybermen',
          'millScaled',
          // drawDiscardOrHandPut
          'drawScaled',
          'drawScaledThenDiscard',
          'drawConditional',
          'drawOneOrTwoIfFromLibrary',
          'drawScaledAndLoseLife',
          'drawAndOpponentMayDraw',
          'discardAnyNumberDrawPlusOne',
          'drawThenDiscardUnlessPaid',
          'revealHandScaledChooseDiscard',
          'repeatPutLandFromHandTappedAndDraw',
          'drawAndPutUpToNLandsTapped',
        ])
        .optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
      condition: EntryConditionSchema.optional(),
      scaleBy: EntryScaleSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      maxManaValue: z.int().min(0).max(20).optional(),
      minManaValue: z.int().min(0).max(20).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      cardCategory: z
        .enum([
          'any',
          'basicLand',
          'basicPlains',
          'plains',
          'land',
          'creature',
          'creatureOrLand',
          'artifactOrLand',
          'enchantment',
          'permanent',
          'auraOrEquipment',
          'hasXInManaCost',
          'createsToken',
          'nonland',
          'subtype',
        ])
        .optional(),
      destination: z.enum(['hand', 'top', 'battlefield', 'battlefieldTapped']).optional(),
      cardNameOne: z.string().min(1).max(60).optional(),
      cardNameTwo: z.string().min(1).max(60).optional(),
      may: z.literal(true).optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const categoryPhrase = (() => {
        if (effect.subtype !== undefined) return `${effect.subtype} `;
        switch (effect.cardCategory) {
          case 'basicLand':
            return 'basic land ';
          case 'basicPlains':
            return 'basic Plains ';
          case 'plains':
            return 'Plains ';
          case 'land':
            return 'land ';
          case 'creature':
            return 'creature ';
          case 'creatureOrLand':
            return 'creature or land ';
          case 'artifactOrLand':
            return 'artifact or land ';
          case 'enchantment':
            return 'enchantment ';
          case 'permanent':
            return 'permanent ';
          case 'auraOrEquipment':
            return 'Aura or Equipment ';
          case 'nonland':
            return 'nonland ';
          case 'hasXInManaCost':
            return '{X} ';
          case 'createsToken':
            return 'token-creating ';
          default:
            return '';
        }
      })();
      const mvSuffix =
        effect.maxManaValue !== undefined
          ? ` with mana value ${String(effect.maxManaValue)} or less`
          : effect.minManaValue !== undefined
            ? ` with mana value ${String(effect.minManaValue)} or greater`
            : '';
      if (effect.mode === 'lookRevealOrExileTop') {
        switch (effect.op) {
          case 'lookTopScaledPickOne':
            return `Look at the top X cards of your library. Put one of them ${effect.destination === 'top' ? 'on top of your library' : 'into your hand'} and the rest on the bottom of your library in a random order.`;
          case 'lookOpponentTopExileFaceDownPlayable':
            return `Look at the top ${numberWord(effect.amount ?? 9)} cards of target opponent's library, exile ${numberWord(effect.secondAmount ?? 2)} of them face down, then put the rest on the bottom of their library in a random order. You may play the exiled cards for as long as they remain exiled.`;
          case 'lookEachOpponentTopExileFaceDown':
            return "Look at the top card of each opponent's library and exile those cards face down.";
          case 'revealTopPutMatchingOntoBattlefield':
            return `Reveal the top ${numberWord(effect.amount ?? 6)} cards of your library. Put all ${categoryPhrase}cards${mvSuffix} from among them onto the battlefield and the rest on the bottom of your library in a random order.`;
          case 'revealTopPutAllMatchingToHand':
            return `Reveal the top ${numberWord(effect.amount ?? 7)} cards of your library. Put all ${categoryPhrase}cards${mvSuffix} from among them into your hand and the rest on the bottom of your library in a random order.`;
          case 'lookTopRevealMatchingToHand':
            return `Look at the top ${numberWord(effect.amount ?? 6)} cards of your library. You may reveal a ${categoryPhrase}card${mvSuffix} from among them and put it into your hand. Put the rest on the bottom of your library in a random order.`;
          case 'revealUntilXPermToBattlefield':
            return 'Reveal cards from the top of your library until you reveal X permanent cards. Put any number of those permanent cards onto the battlefield, then put the rest on the bottom of your library in a random order.';
          case 'revealUntilSubtypeToBattlefield':
            return `Reveal cards from the top of your library until you reveal a ${effect.subtype ?? 'Shrine'} card. You may put that card onto the battlefield. Then shuffle.`;
          case 'revealUntilNonlandMinMvSuspend':
            return `Reveal cards from the top of your library until you reveal a nonland card with mana value ${String(effect.minManaValue ?? 3)} or greater. Exile that card with ${numberWord(effect.amount ?? 3)} time counters on it and it gains suspend.`;
          case 'opponentSplitsTopThreePiles':
            return 'Target opponent looks at the top three cards of your library and separates them into a face-down pile and a face-up pile. Put one pile into your hand and the other into your graveyard.';
          case 'eachPlayerExilesTopScaled':
            return 'Each player exiles the top X cards of their library.';
          case 'eachOpponentExilesTopScaledChooseLandPlayable':
            return 'Each opponent exiles the top X cards of their library. For each opponent, choose a land card that player owns exiled this way. You may play the chosen cards for as long as they remain exiled.';
          case 'exileTopXImpulseNextTurn':
            return 'Exile the top X cards of your library. Until the end of your next turn, you may play those cards.';
          case 'parleyRevealCountersAndDraw':
            return `Each player reveals the top card of their library. For each nonland card revealed this way, put a +1/+1 counter on ${self}. Then each player draws a card.`;
          default:
            return 'Look at the top cards of your library.';
        }
      }
      if (effect.mode === 'searchLibrary') {
        switch (effect.op) {
          case 'searchUpToXBasicLandsToHand':
            return 'Search your library for up to X basic land cards, reveal them, put them into your hand, then shuffle.';
          case 'searchPlainsToBattlefieldTappedIfOpponentMoreLands':
            return `If an opponent controls more lands than you, ${effect.may === true ? 'you may ' : ''}search your library for a ${effect.cardCategory === 'basicPlains' ? 'basic ' : ''}Plains card, put it onto the battlefield tapped, then shuffle.`;
          case 'searchCardCategoryToTop':
            return 'You may search your library for an enchantment card, reveal it, then shuffle and put that card on top.';
          case 'searchSubtypeOrBasicLandToHand':
            return `You may search your library for a ${effect.subtype ?? 'Bird'} or basic land card, reveal it, put it into your hand, then shuffle.`;
          case 'searchSubtypePermanentToBattlefield':
            return `You may search your library for a ${effect.subtype ?? 'Spirit'} permanent card, put it onto the battlefield, then shuffle.`;
          case 'searchTwoDifferentNamesOpponentSplits':
            return 'You may search your library for exactly two cards with different names. Reveal those cards. An opponent chooses one of them. Put the chosen card into your hand and the other into your graveyard, then shuffle.';
          case 'searchAnyLandsExileSetBasePt':
            return `You may search your library for any number of land cards, exile them, then shuffle. If you do, ${self} has base power and base toughness each equal to the number of cards exiled this way.`;
          case 'searchMultiZoneNamedToBattlefield':
            return `Search your graveyard, hand, and library for ${effect.cardNameOne ?? 'a named card'}${effect.cardNameTwo !== undefined ? ` and/or ${effect.cardNameTwo}` : ''}, put them onto the battlefield, then shuffle.`;
          default:
            return 'Search your library for a card, then shuffle.';
        }
      }
      if (effect.mode === 'millAndPick') {
        switch (effect.op) {
          case 'millAndReturnAllLandsTapped':
            return `Mill ${numberWord(effect.amount ?? 4)} cards. Then return all land cards from your graveyard to the battlefield tapped.`;
          case 'eachPlayerMillsReanimateEvenMvCreature':
            return `Each player mills ${numberWord(effect.amount ?? 4)} cards. Put a creature card with an even mana value from among the milled cards onto the battlefield under your control.`;
          case 'eachOpponentMillsReanimateFaceDownCybermen':
            return "Each opponent mills X cards. Put all creature cards milled this way onto the battlefield face down under your control. They're 2/2 Cyberman artifact creatures.";
          case 'millScaled':
            return `${effect.may === true ? 'You may mill' : 'Mill'} cards equal to the number of lands you control.`;
          default:
            return `Mill ${numberWord(effect.amount ?? 4)} cards, then you may put a ${categoryPhrase}card${mvSuffix} from among them ${effect.destination === 'top' ? 'on top of your library' : 'into your hand'}.`;
        }
      }
      switch (effect.op) {
        case 'drawScaledThenDiscard':
          return `You may draw X cards. If you draw one or more cards this way, discard ${numberWord(effect.amount ?? 2)} cards.`;
        case 'drawConditional':
          return `Draw ${numberWord(effect.amount ?? 1)} card${(effect.amount ?? 1) === 1 ? '' : 's'}.`;
        case 'drawOneOrTwoIfFromLibrary':
          return 'Draw a card. If it entered from your library or was cast from your library, draw two cards instead.';
        case 'drawScaledAndLoseLife':
          return 'You draw X cards and you lose X life.';
        case 'drawAndOpponentMayDraw':
          return 'You draw a card and target opponent may draw a card.';
        case 'discardAnyNumberDrawPlusOne':
          return 'Discard any number of cards, then draw that many cards plus one.';
        case 'drawThenDiscardUnlessPaid':
          return 'Draw a card, then discard a card unless its additional cost was paid.';
        case 'revealHandScaledChooseDiscard':
          return 'Target player reveals cards from their hand equal to one plus the number of creature cards in your graveyard. You choose one of them. That player discards that card.';
        case 'repeatPutLandFromHandTappedAndDraw':
          return 'You may put a land card from your hand onto the battlefield tapped. If you do, draw a card and repeat this process.';
        case 'drawAndPutUpToNLandsTapped':
          return `Draw ${numberWord(effect.amount ?? 3)} cards. You may put up to ${numberWord(effect.secondAmount ?? 3)} land cards from your hand onto the battlefield tapped.`;
        default:
          return 'Draw cards equal to X.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO39A_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // -------------------------------------------------------------------------
  // 4. ETB Graveyard Reanimation/Casting/Exile/Shuffle & Council Votes
  // -------------------------------------------------------------------------
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto39aEntryGraveyardAndExile'),
      mode: z.enum(['reanimateOrReturn', 'castFromGraveyardOrExile', 'exileGraveyardOrShuffle', 'voteEtb']),
      op: z
        .enum([
          // reanimateOrReturn
          'reanimateAndGainMvLife',
          'reanimateToBattlefield',
          'reanimateDomainOrHand',
          'reanimateAttackAndCombatDamageSac',
          'assimilateOpponentGraveyardCreature',
          'returnSelfFromGraveyardToBattlefield',
          // castFromGraveyardOrExile
          'payXCastGraveyardInstantOrSorceryFreeExile',
          'castGraveyardInstantOrSorceryAnyColorExile',
          'voidExileCopyCastGraveyardSpellFree',
          'exileGraveyardCardPlayUntilNextTurn',
          'exileEachTypeCopyCastUpToTotalMvFree',
          'millOpponentExileNoncreaturePlayWhileControlled',
          // exileGraveyardOrShuffle
          'exilePlayerGraveyardCountersPerCreature',
          'exileExtractSameNamePlayOneWhileControlled',
          'exileOpponentGraveyardCardEachOpponentLosesLife',
          'exileUpToXKickedInstantsWithCounter',
          'exileHandOrGraveyardWithCageCounter',
          'collectEvidence',
          'eldraziProcessCounterSpell',
          'shuffleUpToNFromGraveyard',
          'exileAllGraveyards',
          // voteEtb
          'willOfTheCouncilGraceOrCondemnation',
          'willOfTheCouncilReturnGraveyardCard',
          'councilsDilemmaSproutOrHarvest',
          'willOfTheCouncilProtectionFromColor',
          'councilsDilemmaFeatherOrQuill',
          'secretCouncilFellowshipOrAid',
        ])
        .optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
      condition: EntryConditionSchema.optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      maxManaValue: z.int().min(0).max(20).optional(),
      tapped: z.literal(true).optional(),
      counterName: z.string().min(1).max(30).optional(),
      may: z.literal(true).optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'target card in your graveyard';
      if (effect.mode === 'reanimateOrReturn') {
        switch (effect.op) {
          case 'reanimateAndGainMvLife':
            return 'Return target creature card from your graveyard to the battlefield. You gain life equal to its mana value.';
          case 'reanimateDomainOrHand':
            return 'Choose target creature card in your graveyard. Return that card to the battlefield if its mana value is less than or equal to the number of basic land types among lands you control. Otherwise, put it into your hand.';
          case 'reanimateAttackAndCombatDamageSac':
            return 'Return target creature card with mana value 3 or less from your graveyard to the battlefield. It gains "This creature attacks each combat if able" and "When this creature deals combat damage to a player, sacrifice it."';
          case 'assimilateOpponentGraveyardCreature':
            return "Assimilate target creature card from an opponent's graveyard.";
          case 'returnSelfFromGraveyardToBattlefield':
            return 'You may return this card from your graveyard to the battlefield.';
          default:
            return `Return ${who} to the battlefield${effect.tapped === true ? ' tapped' : ''}.`;
        }
      }
      if (effect.mode === 'castFromGraveyardOrExile') {
        switch (effect.op) {
          case 'payXCastGraveyardInstantOrSorceryFreeExile':
            return 'You may pay {X}. When you do, you may cast target instant or sorcery card with mana value X from a graveyard without paying its mana cost. If that spell would be put into a graveyard, exile it instead.';
          case 'castGraveyardInstantOrSorceryAnyColorExile':
            return 'You may cast target instant or sorcery card from a graveyard, and mana of any type can be spent to cast that spell. If that spell would be put into a graveyard, exile it instead.';
          case 'voidExileCopyCastGraveyardSpellFree':
            return `Exile up to one target instant or sorcery card with mana value ${String(effect.maxManaValue ?? 2)} or less from your graveyard. Copy it. You may cast the copy without paying its mana cost.`;
          case 'exileGraveyardCardPlayUntilNextTurn':
            return 'Exile target Equipment, instant, or sorcery card from your graveyard. Until the end of your next turn, you may play that card.';
          case 'exileEachTypeCopyCastUpToTotalMvFree':
            return `Exile up to one target nonland card of each card type from your graveyard. Copy those cards. You may cast any number of spells with total mana value ${String(effect.maxManaValue ?? 6)} or less from among the copies without paying their mana costs.`;
          case 'millOpponentExileNoncreaturePlayWhileControlled':
            return `Target opponent mills ${numberWord(effect.amount ?? 3)} cards. Exile up to one noncreature, nonland card from that player's graveyard. For as long as you control ${self}, you may cast the exiled card during your turn.`;
          default:
            return 'You may cast target instant or sorcery card from a graveyard.';
        }
      }
      if (effect.mode === 'exileGraveyardOrShuffle') {
        switch (effect.op) {
          case 'exilePlayerGraveyardCountersPerCreature':
            return `Exile target player's graveyard. Put a +1/+1 counter on ${self} for each creature card exiled this way.`;
          case 'exileExtractSameNamePlayOneWhileControlled':
            return `Exile target card other than a basic land card from an opponent's graveyard. Search that player's graveyard, hand, and library for any number of cards with the same name as that card and exile them. Then that player shuffles. For as long as you control ${self}, you may play one of the exiled cards.`;
          case 'exileOpponentGraveyardCardEachOpponentLosesLife':
            return `Exile up to one target card from an opponent's graveyard. Each opponent loses ${String(effect.amount ?? 2)} life.`;
          case 'exileUpToXKickedInstantsWithCounter':
            return `Exile up to X target instant cards from your graveyard, where X is the number of times ${self} was kicked. Put a ${effect.counterName ?? 'kick'} counter on each of them.`;
          case 'exileHandOrGraveyardWithCageCounter':
            return `You may exile an artifact or creature card from your hand or graveyard and put a ${effect.counterName ?? 'cage'} counter on it.`;
          case 'collectEvidence':
            return `${effect.may === true ? 'You may collect' : 'Collect'} evidence ${String(effect.amount ?? 4)}.`;
          case 'eldraziProcessCounterSpell':
            return "You may put two cards your opponents own from exile into their owners' graveyards. If you do, counter target spell.";
          case 'shuffleUpToNFromGraveyard':
            return `You may shuffle up to ${numberWord(effect.amount ?? 3)} target cards from your graveyard into your library.`;
          default:
            return 'Exile all graveyards.';
        }
      }
      switch (effect.op) {
        case 'willOfTheCouncilGraceOrCondemnation':
          return `Starting with you, each player votes for grace or condemnation. If grace gets more votes, each player returns each creature card from their graveyard to the battlefield. If condemnation gets more votes or the vote is tied, destroy all creatures other than ${self}.`;
        case 'willOfTheCouncilReturnGraveyardCard':
          return 'Starting with you, each player votes for an artifact, creature, or enchantment card in your graveyard. Return each card with the most votes or tied for most votes to your hand.';
        case 'councilsDilemmaSproutOrHarvest':
          return `Starting with you, each player votes for sprout or harvest. Put two +1/+1 counters on ${self} for each sprout vote. You gain 3 life for each harvest vote.`;
        case 'willOfTheCouncilProtectionFromColor':
          return `Starting with you, each player votes for blue, black, red, or green. ${cap(self)} gains protection from each color with the most votes or tied for most votes.`;
        case 'councilsDilemmaFeatherOrQuill':
          return `Starting with you, each player votes for feather or quill. Put a +1/+1 counter on ${self} for each feather vote and draw a card for each quill vote. For each card drawn this way, discard a card.`;
        default:
          return 'Each player secretly votes for fellowship or aid, then those votes are revealed. For each fellowship vote, gain control of a creature that player controls. For each aid vote, put a +1/+1 counter on each creature you control.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO39A_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
