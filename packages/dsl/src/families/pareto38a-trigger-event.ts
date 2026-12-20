/**
 * Pareto 38A general CR-faithful effect families for top post-Pareto-37
 * `trigger.event` clusters across attack, combat-damage, cast, enters, dies,
 * graveyard, blocks/blocked, noncombat-damage, tap/untap, target, counter,
 * life, scry/discard, and player-action triggers:
 *
 * 1. `pareto38aTriggerCombatAndCounters` — CR 122 / 508 / 509 / 510 / 613
 *    dynamic and fixed P/T pumps, base P/T setting (Mimic cycle, Belligerent
 *    Yearling, Shadow Puppeteers, Eye of Malcator, Hidden Stag, Shape Stealer),
 *    keyword/color/type grants and losses (Duelist's Heritage, Ardbert,
 *    Rattleback Apothecary, Witherscale Wurm), counter placement/transfer/
 *    removal and threshold triggers (Crowded Crypt, Renegade Krasis, Sovereign
 *    Okinec Ahau, Host of the Hereafter, Master's Guidance, Charitable Levy,
 *    Cursed Recording, Strixhaven Stadium), and combat control / extra combat
 *    phases / tap-freeze / untap (Karlach, Tolsimir, Firkraag, Suppressor
 *    Skyguard, Matsu-Tribe Sniper, Somnophore, Captain America).
 * 2. `pareto38aTriggerLibraryAndCardFlow` — CR 121 / 401 / 701.18 / 701.19 / 701.20
 *    top-of-library look/reveal/exile-until/free-cast/battlefield-put (Winota,
 *    Momir Vig, Foster, Sapling of Colfenor, Intet, Black Widow, Descendants'
 *    Fury, Ojer Kaslem, Nine-Fingers Keene, The Infamous Cruelclaw, Kiora,
 *    Powerbalance, The Regalia, Nashi, Syr Carah, Discover, Manifest), library
 *    search (Threats Around Every Corner, Isperia, Remembrance, Tallowisp,
 *    Light-Paws, Wild Pair), conditional/dynamic draw, discard, mill, loot,
 *    scry, and put-from-hand onto battlefield (Kaalia of the Vast, Well of
 *    Lost Dreams, Verity Circle, Symmetry Matrix, Guardian Project, Rayne,
 *    Braulios, Neheb, Krydle, Hollow Specter, Leshrac's Sigil).
 * 3. `pareto38aTriggerGraveyardAndRemoval` — CR 400 / 404 / 406 / 601 / 701
 *    graveyard recursion, reanimation, linked-exile return, graveyard/command-
 *    zone casting, and graveyard exile (Isareth, Emperor of Bones, Geode Golem,
 *    Efreet Flamepainter, Ogre Battlecaster, Bone Dancer, Orah, Moira and
 *    Teshar, Norika Yamazaki, Katilda and Lier, Harness the Storm, Sosuke's
 *    Summons, Mardu Woe-Reaper), plus triggered destroy, exile, delayed blink,
 *    exile-until-leaves, bounce, sacrifice-half rounded up, control change /
 *    exchange, phase out, and transform (O-Kagachi, Scalelord Reckoner, Rakdos
 *    the Defiler, Hikari, Salvation Swan, Grasping Giant, Swooping Pteranodon,
 *    Skyfire Kirin, Eriette, Kitsune, Blim, Overburden, Dream Fighter).
 * 4. `pareto38aTriggerDamageLifeManaAndCopy` — CR 106 / 119 / 120 / 601 / 707.10
 *    triggered direct, scaled, random-opponent, reflected, and unless-pay
 *    damage and life drain/gain/loss (Vial Smasher, Rumbling Aftershocks, Ian
 *    the Reckless, Aurelia, Justice, Elesh Norn, Archfiend of Spite, Circle of
 *    Affliction, Darigaaz, Incinerator of the Guilty, Greatbow Doyen, Ingenious
 *    Artillerist, Palazzo Archers, Emberwilde Captain, Jaws of Defeat, Aven
 *    Shrine), mana-on-tap/entry and cast grants like cascade/affinity/rebound
 *    (Keeper of Progenitus, Extraplanar Lens, Mana Echoes, Yidris, Don & Raph,
 *    Ojer Pakpatiq), and spell/ability copying and countering (Cosmic Crucible,
 *    Double Down, Volo, Nalfeshnee, Mizzix, Salinae, Donal, Tawnos, Mirrorwing
 *    Dragon, Feather, Ertha Jo, Verrak, Leori, Cephalid Shrine).
 */
import { z } from 'zod';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  CardKindSchema,
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function cap(s: string): string {
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1);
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

const ALL_PARETO38A_TARGETS = [
  'noTarget',
  'anyTarget',
  'targetCreature',
  'targetCreatureYouControl',
  'targetCreatureOpponentControls',
  'targetCreatureYouDontControl',
  'targetCreatureDefendingPlayerControls',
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

const DynamicScaleSchema = z.enum([
  'selfPower',
  'selfToughness',
  'triggeringPower',
  'triggeringToughness',
  'triggeringManaValue',
  'triggeringDamage',
  'triggeringLifeGained',
  'triggeringCount',
  'blockingCount',
  'attackingCount',
  'controlledSubtype',
  'controlledArtifacts',
  'controlledCreatures',
  'controlledMounts',
  'greatestOtherSubtypePower',
  'halfTriggeringPowerRoundedUp',
  'opponentHandSize',
  'instantSorceryCastBeforePlusOne',
  'sameNameInGraveyards',
  'sharedSubtypeCount',
  'kickedCount',
  'payX',
  'payLifeEqualToTriggeringPower',
  'powerAboveBase',
  'powerToughnessDiff',
  'scryLookedCount',
  'discardedCount',
  'opponentControlledNotOwnedCount',
  'revealedColorCards',
  'collectEvidenceX',
]);

const FilterCardCategorySchema = z.enum([
  'any',
  'creature',
  'nonland',
  'land',
  'basicLand',
  'instantOrSorcery',
  'enchantment',
  'artifact',
  'aura',
  'equipment',
  'permanent',
  'nonlandPermanent',
  'legendaryOrEnchantment',
  'creatureOrLand',
  'heroOrNoncreature',
  'subtype',
  'sameNameAsTriggering',
  'sharesCreatureTypeWithSacrificed',
]);

export const pareto38aTriggerEventFamily = [
  /**
   * 1. CR 122 / 508 / 509 / 510 / 613: Combat buffs, base P/T, keywords,
   *    counters (incl. marker counters & threshold payoffs), tap/freeze,
   *    combat restrictions, and extra combat phases.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto38aTriggerCombatAndCounters'),
      mode: z.enum([
        'pumpOrBasePtAndKeywords',
        'putOrMoveCounters',
        'removeCounter',
        'combatControlAndExtraCombat',
      ]),
      combatScope: z
        .enum([
          'self',
          'target',
          'triggering',
          'selfAndTriggering',
          'eachControlledCreature',
          'eachOtherControlledCreature',
          'eachOtherControlledWithPlusOneCounter',
          'eachControlledLegendary',
          'eachControlledPowerAboveBase',
          'eachAttackingCreature',
          'eachOtherAttackingCreature',
          'eachBlockingCreature',
          'upToNControlledCreatures',
          'upToNAttackingCreatures',
          'triggeringSourceController',
        ])
        .optional(),
      powerDelta: z.int().min(-20).max(20).optional(),
      toughnessDelta: z.int().min(-20).max(20).optional(),
      basePower: z.int().min(0).max(20).optional(),
      baseToughness: z.int().min(0).max(20).optional(),
      copyTriggeringPt: z.enum(['power', 'powerAndToughness']).optional(),
      scaleBy: DynamicScaleSchema.optional(),
      scaleSign: z.enum(['plus', 'minus']).optional(),
      scalePowerOnly: z.literal(true).optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
      loseKeyword: GrantableKeywordSchema.optional(),
      chooseOneKeyword: z.array(GrantableKeywordSchema).min(2).max(4).optional(),
      addColors: z.array(ColorSchema).min(1).max(5).optional(),
      setColor: ColorSchema.optional(),
      addSubtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
      addCardTypes: z.array(CardKindSchema).min(1).max(2).optional(),
      permanentAnimation: z.literal(true).optional(),
      cantBeBlocked: z.literal(true).optional(),
      cantBeBlockedExceptKeyword: GrantableKeywordSchema.optional(),
      cantBlock: z.literal(true).optional(),
      counter: CounterKindSchema.optional(),
      counterName: z
        .string()
        .regex(/^[a-z0-9+/-]{1,24}$/u)
        .optional(),
      counterCount: z.int().min(1).max(20).optional(),
      chooseCounterKind: z.array(CounterKindSchema).min(2).max(4).optional(),
      moveAllCountersFromTriggering: z.literal(true).optional(),
      copySameCountersAsTriggering: z.literal(true).optional(),
      upToCount: z.int().min(1).max(6).optional(),
      thresholdCount: z.int().min(1).max(20).optional(),
      thresholdAction: z
        .enum([
          'sacrificeDrawAndSearchPlains',
          'removeCountersAndDeal20ToYou',
          'sacrificeAndTransform',
          'sacrificeAndDrawOrSearch',
          'transformSelf',
          'sacrificeAndMill',
        ])
        .optional(),
      combatOp: z
        .enum([
          'untapAttackingGrantAndExtraCombat',
          'forceBlockTriggering',
          'forceAttackPlayerEachCombat',
          'goad',
          'preventCombatDamageToYou',
          'tapAndFreezeNextUntap',
          'tapAndFreezeWhileSelfTapped',
          'untapTargetOrTriggering',
          'cantBlockThisTurn',
          'flipDoubleOrPreventCombatDamage',
          'grantDelayedCombatDamageDraw',
          'additionalUpkeepSteps',
          'skipCombatDamage',
          'winGame',
        ])
        .optional(),
      optionalManaCost: ManaCostSchema.optional(),
      optionalEnergyCost: z.int().min(1).max(10).optional(),
      optionalDiscard: z.literal(true).optional(),
      interveningCheck: z
        .enum([
          'firstCombatPhase',
          'triggeringModified',
          'triggeringPowerOrToughnessGreaterThanSelf',
          'triggeringWasNotCast',
          'triggeringIsOneOne',
          'selfAttackedThisCombat',
          'firstTimeTappedThisTurn',
          'selfIsEnchantment',
          'opponentHasAnotherUnattackedOpponent',
        ])
        .optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3).optional(),
      grantDelayedTriggerNote: z.string().min(1).max(120).optional(),
      may: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : self;
      const prefix =
        effect.optionalManaCost !== undefined
          ? `You may pay ${formatManaCost(effect.optionalManaCost)}. If you do, `
          : effect.optionalEnergyCost !== undefined
            ? `You may pay ${'{E}'.repeat(effect.optionalEnergyCost)}. If you do, `
            : effect.optionalDiscard === true
              ? 'You may discard a card. If you do, '
              : effect.may === true
                ? 'You may have '
                : '';

      if (effect.mode === 'pumpOrBasePtAndKeywords') {
        const parts: string[] = [];
        if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
          const typeDesc =
            effect.addSubtypes !== undefined
              ? ` a ${String(effect.basePower)}/${String(effect.baseToughness)} ${effect.addSubtypes.join(' ')} creature`
              : ` base power and toughness ${String(effect.basePower)}/${String(effect.baseToughness)}`;
          parts.push(
            `${who} becomes${typeDesc}${effect.permanentAnimation === true ? '' : ' until end of turn'}`,
          );
        } else if (effect.copyTriggeringPt !== undefined) {
          parts.push(
            `${who}'s base ${effect.copyTriggeringPt === 'power' ? 'power' : 'power and toughness'} becomes equal to that creature's until end of turn`,
          );
        } else if (effect.scaleBy !== undefined) {
          const sign = effect.scaleSign === 'minus' ? '-' : '+';
          const pt = effect.scalePowerOnly === true ? `${sign}X/+0` : `${sign}X/${sign}X`;
          parts.push(`${who} gets ${pt} until end of turn`);
        } else if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
          const p = formatSigned(effect.powerDelta ?? 0);
          const t = formatSigned(effect.toughnessDelta ?? 0);
          parts.push(`${who} gets ${p}/${t} until end of turn`);
        }
        if (effect.keywords !== undefined && effect.keywords.length > 0) {
          const kws = effect.keywords.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]).join(' and ');
          parts.push(`${who} gains ${kws} until end of turn`);
        }
        if (effect.chooseOneKeyword !== undefined) {
          const kws = effect.chooseOneKeyword.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]).join(' or ');
          parts.push(`${who} gains your choice of ${kws} until end of turn`);
        }
        if (effect.loseKeyword !== undefined) {
          parts.push(`${who} loses ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.loseKeyword]} until end of turn`);
        }
        if (effect.setColor !== undefined) {
          parts.push(`${who} becomes ${COLOR_WORDS[effect.setColor]}`);
        }
        if (effect.cantBeBlocked === true) {
          parts.push(`${who} can't be blocked this turn`);
        }
        if (effect.cantBlock === true) {
          parts.push(`${who} can't block this turn`);
        }
        const body = parts.length > 0 ? parts.join(', and ') : `${who} gets +1/+1 until end of turn`;
        return `${cap(prefix + body)}.`;
      }

      if (effect.mode === 'putOrMoveCounters') {
        const cLabel =
          effect.counterName ??
          (effect.counter !== undefined ? COUNTER_DECLARATIONS[effect.counter].printName : '+1/+1');
        if (effect.moveAllCountersFromTriggering === true) {
          return `Put its counters on ${who}.`;
        }
        if (effect.copySameCountersAsTriggering === true) {
          return `You may put the same number and kind of counters on ${self}.`;
        }
        const n = effect.counterCount ?? 1;
        const countPhrase =
          effect.scaleBy !== undefined
            ? `X ${cLabel} counters`
            : n === 1
              ? `a ${cLabel} counter`
              : `${numberWord(n)} ${cLabel} counters`;
        const dest =
          effect.combatScope === 'eachOtherControlledWithPlusOneCounter'
            ? 'each other creature you control with a +1/+1 counter on it'
            : effect.combatScope === 'eachControlledLegendary'
              ? 'each legendary creature you control'
              : effect.combatScope === 'eachControlledPowerAboveBase'
                ? 'each creature you control with power greater than its base power'
                : effect.combatScope === 'eachControlledCreature'
                  ? 'each creature you control'
                  : effect.combatScope === 'selfAndTriggering'
                    ? `that permanent and ${self}`
                    : who;
        const tail =
          effect.thresholdCount !== undefined
            ? ` Then if there are ${numberWord(effect.thresholdCount)} or more ${cLabel} counters on ${self}, trigger its threshold effect.`
            : '';
        return `${cap(`${prefix}put ${countPhrase} on ${dest}`)}.${tail}`;
      }

      if (effect.mode === 'removeCounter') {
        const cLabel =
          effect.counterName ??
          (effect.counter !== undefined ? COUNTER_DECLARATIONS[effect.counter].printName : 'charge');
        const n = effect.counterCount ?? 1;
        return `Remove ${n === 1 ? 'a' : numberWord(n)} ${cLabel} counter${n === 1 ? '' : 's'} from ${who}.`;
      }

      switch (effect.combatOp) {
        case 'untapAttackingGrantAndExtraCombat':
          return 'Untap all attacking creatures. After this phase, there is an additional combat phase.';
        case 'forceBlockTriggering':
          return `${cap(who)} blocks that creature this combat if able.`;
        case 'forceAttackPlayerEachCombat':
          return `Until the end of your next turn, ${who} attacks that player each combat if able.`;
        case 'goad':
          return `Goad ${who}.`;
        case 'preventCombatDamageToYou':
          return 'Prevent all combat damage that would be dealt to you this combat.';
        case 'tapAndFreezeNextUntap':
          return `Tap ${who}. It doesn't untap during its controller's next untap step.`;
        case 'tapAndFreezeWhileSelfTapped':
          return `Tap ${who}. It doesn't untap during its controller's untap step for as long as ${self} remains tapped.`;
        case 'untapTargetOrTriggering':
          return `Untap ${who}.`;
        case 'cantBlockThisTurn':
          return `${cap(who)} can't block this turn.`;
        case 'flipDoubleOrPreventCombatDamage':
          return 'Flip a coin. If you win, double combat damage; otherwise prevent it.';
        case 'additionalUpkeepSteps':
          return 'You get that many additional upkeep steps after this phase.';
        case 'winGame':
          return 'You win the game.';
        default:
          return `Untap ${who}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO38A_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * 2. CR 121 / 401 / 701.18 / 701.19 / 701.20: Top-of-library look/reveal/
   *    exile-until/free-cast/put, library search, conditional/dynamic draw,
   *    discard, mill, loot, scry, manifest, discover, and hand-to-battlefield.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto38aTriggerLibraryAndCardFlow'),
      mode: z.enum([
        'topLibraryLookRevealOrExile',
        'librarySearch',
        'drawDiscardMillScry',
        'putFromHandOntoBattlefield',
      ]),
      lookCount: z.int().min(1).max(20).optional(),
      scaleBy: DynamicScaleSchema.optional(),
      revealUntilMatch: z.literal(true).optional(),
      exileUntilMatch: z.literal(true).optional(),
      libraryOwner: z.enum(['you', 'eachPlayer', 'defendingPlayer', 'triggeringPlayer']).optional(),
      cardCategory: FilterCardCategorySchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(4).optional(),
      withKeyword: GrantableKeywordSchema.optional(),
      maxManaValueEqualsTriggering: z.literal(true).optional(),
      lessThanX: z.literal(true).optional(),
      sameManaValueAsTriggering: z.literal(true).optional(),
      sameTotalPtAsTriggering: z.literal(true).optional(),
      destination: z
        .enum([
          'hand',
          'battlefield',
          'battlefieldTapped',
          'battlefieldTappedAndAttacking',
          'exilePlayThisTurn',
          'exilePlayNextEndStep',
          'exilePlayNextTurn',
          'exilePlayWhileExiled',
          'exilePlayWhileSelfOnBattlefield',
          'exilePlayUntilAnotherExiled',
          'exileCastFree',
          'exileCastPayLife',
          'exileCastDiscardCost',
          'topOrBottom',
        ])
        .optional(),
      faceDown: z.literal(true).optional(),
      anyColorMana: z.literal(true).optional(),
      freeCast: z.literal(true).optional(),
      grantKeywordUntilEot: GrantableKeywordSchema.optional(),
      restTo: z.enum(['bottomRandom', 'bottomAny', 'graveyard', 'handIfThreshold']).optional(),
      thresholdSubtypeCount: z.int().min(1).max(15).optional(),
      gainToughnessLosePower: z.literal(true).optional(),
      fallbackCounterOnSelf: z.literal(true).optional(),
      fallbackScry: z.int().min(1).max(5).optional(),
      alsoPutCounterOnTriggering: z.literal(true).optional(),
      alsoPutCounterOnSelfOrCast: z.literal(true).optional(),
      cardFlowOp: z
        .enum([
          'draw',
          'drawPayX',
          'drawIfCondition',
          'drawAndExtraIfSelfEnchanted',
          'drawAndDiscard',
          'drawAndPutLandFromHand',
          'discardAnyDrawAndAddRed',
          'millAndReturnMatchingToHand',
          'millAndReanimate',
          'scry',
          'surveil',
          'manifestTop',
          'discover',
          'discoverSameValue',
          'exploreTriggering',
          'opponentDiscardsChosenFromRevealed',
          'playerDiscardsEqualToScale',
          'eachDrawsAndLosesLife',
          'resolvingCountTiers',
          'flipCoinsDrawOrDamage',
          'chooseNameRevealHandSearch',
          'payManaOrSacrificeToCastExiled',
          'triggeringPlayerLosesLifeMillsYouGainScry',
          'youAndDefendingDrawDiscard',
        ])
        .optional(),
      amount: z.int().min(1).max(20).optional(),
      secondAmount: z.int().min(1).max(20).optional(),
      optionalManaCost: ManaCostSchema.optional(),
      optionalSacrificeOther: z.enum(['creature', 'creatureOrArtifact', 'triggering']).optional(),
      optionalBottomGraveyardCard: z.enum(['instantOrSorcery', 'creature']).optional(),
      interveningCheck: z
        .enum([
          'selfUntapped',
          'notDeclaredAttacker',
          'powerEqualsToughness',
          'uniqueName',
          'noneWereCastOrNoManaSpent',
          'secondResolutionThisTurn',
          'youControlIsland',
        ])
        .optional(),
      may: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const prefix =
        effect.optionalManaCost !== undefined
          ? `You may pay ${formatManaCost(effect.optionalManaCost)}. If you do, `
          : '';
      if (effect.mode === 'topLibraryLookRevealOrExile') {
        if (effect.revealUntilMatch === true) {
          return `${cap(`${prefix}reveal cards from the top of your library until you reveal a matching card, put it into ${effect.destination === 'hand' ? 'your hand' : 'the battlefield'}, and put the rest on the bottom of your library`)}.`;
        }
        if (effect.exileUntilMatch === true) {
          return `${cap(`${prefix}exile cards from the top of your library until you exile a nonland card`)}. You may cast it.`;
        }
        const n = effect.lookCount ?? 1;
        const verb =
          effect.destination?.startsWith('exile') === true
            ? `exile the top ${n === 1 ? 'card' : `${numberWord(n)} cards`} of your library`
            : `look at the top ${n === 1 ? 'card' : `${numberWord(n)} cards`} of your library`;
        return `${cap(prefix + verb)}.`;
      }
      if (effect.mode === 'librarySearch') {
        const dest =
          effect.destination === 'battlefieldTapped' ? 'onto the battlefield tapped' : 'into your hand';
        return `${cap(`${prefix}search your library for a matching card, put it ${dest}, then shuffle`)}.`;
      }
      if (effect.mode === 'putFromHandOntoBattlefield') {
        const types = effect.subtypes?.join(', ') ?? effect.cardCategory ?? 'creature';
        const suffix =
          effect.destination === 'battlefieldTappedAndAttacking'
            ? ' tapped and attacking'
            : effect.destination === 'battlefieldTapped'
              ? ' tapped'
              : '';
        return `You may put a ${types} card from your hand onto the battlefield${suffix}.`;
      }
      switch (effect.cardFlowOp) {
        case 'drawPayX':
          return 'You may pay {X}. If you do, draw X cards.';
        case 'drawAndDiscard':
          return 'Draw a card, then discard a card.';
        case 'drawAndPutLandFromHand':
          return 'Draw a card, then you may put a land card from your hand onto the battlefield.';
        case 'discardAnyDrawAndAddRed':
          return 'You may discard any number of cards. If you do, draw that many cards and add that much {R}.';
        case 'scry':
          return `Scry ${String(effect.amount ?? 1)}.`;
        case 'surveil':
          return `Surveil ${String(effect.amount ?? 1)}.`;
        case 'manifestTop':
          return 'Manifest the top card of your library.';
        case 'discover':
        case 'discoverSameValue':
          return 'Discover X.';
        case 'exploreTriggering':
          return 'That creature explores.';
        case 'opponentDiscardsChosenFromRevealed':
          return `${cap(`${prefix}look at that player's hand and choose a card from it`)}. That player discards that card.`;
        case 'playerDiscardsEqualToScale':
          return 'That player discards X cards.';
        case 'triggeringPlayerLosesLifeMillsYouGainScry':
          return 'That player loses 1 life and mills a card, then you gain 1 life and scry 1.';
        case 'resolvingCountTiers':
          return 'Gain 1 life if this is the first time this resolved this turn, draw a card if the second, or put a +1/+1 counter on each creature you control if the third.';
        case 'flipCoinsDrawOrDamage':
          return `Flip up to five coins; draw for each win and ${self} deals 2 damage to you for each loss.`;
        default: {
          const n = effect.amount ?? 1;
          return `${cap(`${prefix}${effect.may === true ? 'you may ' : ''}draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}`)}.`;
        }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO38A_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * 3. CR 400 / 404 / 406 / 601 / 701: Graveyard recursion, reanimation,
   *    linked-exile return, graveyard/command-zone casting, removal, blink,
   *    exile-until-leaves, bounce, sacrifice-half, control change, phase out,
   *    and transform.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto38aTriggerGraveyardAndRemoval'),
      mode: z.enum([
        'graveyardRecursionOrCast',
        'exileOrBlinkOrPlot',
        'destroyBounceSacrificeOrControl',
        'phaseOutOrTransform',
      ]),
      gyOp: z
        .enum([
          'returnSelfToHand',
          'returnSelfToBattlefield',
          'returnTargetToHand',
          'returnTargetToBattlefield',
          'returnTopCreatureFromDefendingGy',
          'returnLinkedExiledCreature',
          'returnAttachedAurasToHandOrBattlefield',
          'castTargetFromGraveyardFree',
          'castTargetFromGraveyardWithExtraCost',
          'castTargetFromGraveyardThisTurn',
          'grantFlashbackUntilEot',
          'castCommanderFree',
          'exileTargetFromGraveyardGainLife',
          'exileSelfFromGraveyard',
          'exileRandomInstantOrSorceryAndCopyAll',
          'castSameNameFromGraveyard',
        ])
        .optional(),
      exileOp: z
        .enum([
          'exileTarget',
          'exileSelfReturnNextEndStep',
          'exileTargetReturnNextEndStep',
          'exileTriggeringUntilSelfLeaves',
          'exileTriggeringReturnPreviousLinked',
          'exileSelfReturnTransformed',
          'exileSpellBecomesPlotted',
        ])
        .optional(),
      boardOp: z
        .enum([
          'destroyTarget',
          'destroyAttackingCreature',
          'destroyNonAttackingUntapped',
          'returnLandToHand',
          'sacrificeHalfRoundedUp',
          'sacrificeTriggeringDealDamageToBlockers',
          'gainControlUntilEotUntapKeywords',
          'gainControlWhileAuraAttached',
          'exchangeControlTwoCreatures',
          'giveControlAndDrainPerNotOwned',
        ])
        .optional(),
      phaseTransformOp: z.enum(['phaseOutSelfAndTriggering', 'transformSelf', 'transformTarget']).optional(),
      cardCategory: FilterCardCategorySchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      excludeSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      affectedPlayer: z.enum(['you', 'triggeringPlayer', 'defendingPlayer', 'opponent']).optional(),
      withCounter: CounterKindSchema.optional(),
      withHaste: z.literal(true).optional(),
      delayedDeparture: z.enum(['sacrificeNextEndStep', 'exileNextEndStep']).optional(),
      exileInsteadOfGraveyard: z.literal(true).optional(),
      assignsNoCombatDamage: z.literal(true).optional(),
      optionalManaCost: ManaCostSchema.optional(),
      payXEqualsManaValue: z.literal(true).optional(),
      extraCastCost: ManaCostSchema.optional(),
      pumpSelfPowerBySpellMv: z.literal(true).optional(),
      lesserManaValueThanTriggering: z.literal(true).optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(3).optional(),
      amount: z.int().min(1).max(20).optional(),
      interveningCheck: z
        .enum([
          'attackedYouLastTurn',
          'youControlIsland',
          'wasEnchantedOrEquipped',
          'enteredFromGraveyard',
          'wasCast',
        ])
        .optional(),
      may: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : self;
      const prefix =
        effect.optionalManaCost !== undefined
          ? `You may pay ${formatManaCost(effect.optionalManaCost)}. If you do, `
          : effect.payXEqualsManaValue === true
            ? 'You may pay {X}. When you do, '
            : '';

      if (effect.mode === 'graveyardRecursionOrCast') {
        switch (effect.gyOp) {
          case 'returnSelfToHand':
            return `${cap(`${prefix}${effect.may === true ? 'you may ' : ''}return this card from your graveyard to your hand`)}.`;
          case 'returnSelfToBattlefield':
            return `${cap(`${prefix}${effect.may === true ? 'you may ' : ''}return this card from your graveyard to the battlefield`)}.`;
          case 'returnTargetToHand':
            return `${cap(`${prefix}return ${who} to your hand`)}.`;
          case 'returnTargetToBattlefield':
            return `${cap(`${prefix}return ${who} to the battlefield`)}.`;
          case 'returnTopCreatureFromDefendingGy':
            return "You may put the top creature card of defending player's graveyard onto the battlefield under your control. If you do, this creature assigns no combat damage this turn.";
          case 'returnLinkedExiledCreature':
            return `Put a creature card exiled with ${self} onto the battlefield under your control with a finality counter on it. It gains haste. Sacrifice it at the beginning of the next end step.`;
          case 'castTargetFromGraveyardFree':
            return `You may cast ${who} without paying its mana cost.`;
          case 'castTargetFromGraveyardWithExtraCost':
            return `You may cast ${who} by paying ${effect.extraCastCost !== undefined ? formatManaCost(effect.extraCastCost) : '{1}'} in addition to its other costs.`;
          case 'castTargetFromGraveyardThisTurn':
            return `You may cast ${who} this turn.`;
          case 'grantFlashbackUntilEot':
            return `${cap(who)} gains flashback until end of turn.`;
          case 'castCommanderFree':
            return 'You may cast your commander from the command zone without paying its mana cost.';
          case 'exileTargetFromGraveyardGainLife':
            return `You may exile ${who}. If you do, you gain ${String(effect.amount ?? 1)} life.`;
          case 'exileSelfFromGraveyard':
            return 'You may exile this card from your graveyard.';
          default:
            return `${cap(`${prefix}return ${who} from your graveyard to your hand`)}.`;
        }
      }

      if (effect.mode === 'exileOrBlinkOrPlot') {
        switch (effect.exileOp) {
          case 'exileSelfReturnNextEndStep':
            return `You may exile ${self}. If you do, return it to the battlefield under its owner's control at the beginning of the next end step.`;
          case 'exileTargetReturnNextEndStep':
            return `Exile ${who}. Return it to the battlefield under its owner's control at the beginning of the next end step.`;
          case 'exileTriggeringUntilSelfLeaves':
            return `Exile that creature until ${self} leaves the battlefield.`;
          case 'exileSelfReturnTransformed':
            return `${cap(`${prefix}exile ${self}, then return it to the battlefield transformed`)}.`;
          case 'exileSpellBecomesPlotted':
            return 'Exile that spell instead of putting it into your graveyard as it resolves. If you do, it becomes plotted.';
          default:
            return `Exile ${who}.`;
        }
      }

      if (effect.mode === 'destroyBounceSacrificeOrControl') {
        switch (effect.boardOp) {
          case 'destroyTarget':
            return `${effect.may === true ? 'You may destroy' : 'Destroy'} ${who}.`;
          case 'destroyAttackingCreature':
            return 'Destroy the attacking creature.';
          case 'destroyNonAttackingUntapped':
            return "Destroy all untapped non-Wall creatures that player controls that didn't attack.";
          case 'returnLandToHand':
            return "That player returns a land they control to its owner's hand.";
          case 'sacrificeHalfRoundedUp':
            return `${effect.affectedPlayer === 'triggeringPlayer' ? 'That player sacrifices' : 'Sacrifice'} half the ${effect.excludeSubtype !== undefined ? `non-${effect.excludeSubtype} ` : ''}permanents ${effect.affectedPlayer === 'triggeringPlayer' ? 'they control' : 'you control'}, rounded up.`;
          case 'sacrificeTriggeringDealDamageToBlockers':
            return `Sacrifice it. If you do, it deals ${String(effect.amount ?? 4)} damage to each creature blocking it.`;
          case 'gainControlUntilEotUntapKeywords':
            return `${effect.may === true ? 'You may gain' : 'Gain'} control of ${who} until end of turn.`;
          case 'gainControlWhileAuraAttached':
            return 'Gain control of that permanent for as long as that Aura is attached to it.';
          case 'exchangeControlTwoCreatures':
            return 'You may exchange control of two other target creatures controlled by different players.';
          case 'giveControlAndDrainPerNotOwned':
            return `That player gains control of ${who}. Then each player loses life and discards cards equal to the number of permanents they control but don't own.`;
          default:
            return `Destroy ${who}.`;
        }
      }

      if (effect.phaseTransformOp === 'phaseOutSelfAndTriggering') {
        return `${cap(self)} and that creature phase out.`;
      }
      return `Transform ${who}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO38A_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /**
   * 4. CR 106 / 119 / 120 / 601 / 707.10: Triggered damage (fixed, dynamic,
   *    random-opponent, reflected, unless-pay), life gain/loss/drain, mana
   *    production & cast grants (cascade, affinity, rebound), and spell /
   *    ability copying & countering.
   */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto38aTriggerDamageLifeManaAndCopy'),
      mode: z.enum(['dealDamage', 'lifeGainLossOrDrain', 'manaOrCastGrant', 'copyOrCounterSpellOrAbility']),
      amount: z.int().min(1).max(30).optional(),
      secondAmount: z.int().min(1).max(30).optional(),
      scaleBy: DynamicScaleSchema.optional(),
      recipient: z
        .enum([
          'target',
          'eachOpponent',
          'triggeringPlayer',
          'triggeringCreature',
          'triggeringSourceController',
          'triggeringCreatureController',
          'randomOpponent',
          'you',
          'youAndTarget',
          'eachCreatureAndPlaneswalkerDefendingControls',
        ])
        .optional(),
      alsoGainLife: z.int().min(1).max(20).optional(),
      lifeOp: z
        .enum([
          'gain',
          'lose',
          'eachOpponentLoses',
          'eachOpponentLosesYouGain',
          'triggeringPlayerLosesYouGain',
          'targetPlayerLosesYouGain',
          'triggeringPlayerGains',
          'sourceControllerLosesUnlessPay',
          'sourceControllerLosesUnlessSacrifice',
          'gainLifeAndCounterOnTriggering',
        ])
        .optional(),
      manaOp: z
        .enum([
          'addOneOfProduced',
          'addColorlessPerSharedSubtype',
          'grantCascadeFromHandThisTurn',
          'grantNextNoncreatureAffinityForArtifacts',
          'grantReboundToTriggeringSpell',
          'setXToFive',
        ])
        .optional(),
      copyOp: z
        .enum([
          'copyTriggeringSpell',
          'copyTriggeringSpellAsCreatureToken',
          'copyTriggeringSpellAsArtifact',
          'copyTriggeringSpellForEachOtherCreature',
          'copyTriggeringAbility',
          'copyPlaneswalkerAbilitiesThisTurn',
          'counterSpellUnlessPayX',
        ])
        .optional(),
      copyTokenPt: z.tuple([z.int().min(0).max(10), z.int().min(0).max(10)]).optional(),
      copyTokenSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      copyGrantsHasteAndEndStepSac: z.literal(true).optional(),
      optionalManaCost: ManaCostSchema.optional(),
      unlessPayMana: ManaCostSchema.optional(),
      optionalPaySameLife: z.literal(true).optional(),
      interveningCheck: z.enum(['youWereMonarchAsTurnBegan', 'triggeringModified']).optional(),
      may: z.literal(true).optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: SourceNounSchema.optional(),
    }),
    render(effect, ctx) {
      const self = sourceLabel(effect.sourceNoun, ctx.cardName);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'each opponent';
      const prefix =
        effect.optionalManaCost !== undefined
          ? `You may pay ${formatManaCost(effect.optionalManaCost)}. If you do, `
          : '';

      if (effect.mode === 'dealDamage') {
        const dmg = effect.scaleBy !== undefined ? 'X' : String(effect.amount ?? 1);
        const dest =
          effect.recipient === 'randomOpponent'
            ? 'an opponent chosen at random'
            : effect.recipient === 'eachOpponent'
              ? 'each opponent'
              : effect.recipient === 'triggeringPlayer'
                ? 'that player'
                : effect.recipient === 'triggeringCreature'
                  ? 'that creature'
                  : effect.recipient === 'triggeringSourceController' ||
                      effect.recipient === 'triggeringCreatureController'
                    ? "that creature's or spell's controller"
                    : effect.recipient === 'youAndTarget'
                      ? `you and ${who}`
                      : effect.recipient === 'eachCreatureAndPlaneswalkerDefendingControls'
                        ? 'each creature and planeswalker that player controls'
                        : effect.recipient === 'you'
                          ? 'you'
                          : who;
        const gainTail =
          effect.alsoGainLife !== undefined ? ` and you gain ${String(effect.alsoGainLife)} life` : '';
        return `${cap(`${prefix}${self} deals ${dmg} damage to ${dest}${gainTail}`)}.`;
      }

      if (effect.mode === 'lifeGainLossOrDrain') {
        const amt = effect.scaleBy !== undefined ? 'X' : String(effect.amount ?? 1);
        switch (effect.lifeOp) {
          case 'eachOpponentLosesYouGain':
            return `Each opponent loses ${amt} life and you gain ${String(effect.secondAmount ?? effect.amount ?? 1)} life.`;
          case 'eachOpponentLoses':
            return `Each opponent loses ${amt} life.`;
          case 'triggeringPlayerLosesYouGain':
            return `That player loses ${amt} life and you gain ${String(effect.secondAmount ?? effect.amount ?? 1)} life.`;
          case 'targetPlayerLosesYouGain':
            return `${cap(`${prefix}${who} loses ${amt} life and you gain ${String(effect.secondAmount ?? effect.amount ?? 1)} life`)}.`;
          case 'triggeringPlayerGains':
            return `That player gains ${amt} life.`;
          case 'sourceControllerLosesUnlessPay':
            return `That source's controller loses ${amt} life unless they pay ${effect.unlessPayMana !== undefined ? formatManaCost(effect.unlessPayMana) : '{1}'}.`;
          case 'sourceControllerLosesUnlessSacrifice':
            return "That source's controller loses that much life unless they sacrifice that many permanents of their choice.";
          case 'lose':
            return `${cap(who)} loses ${amt} life.`;
          default:
            return `You gain ${amt} life.`;
        }
      }

      if (effect.mode === 'manaOrCastGrant') {
        switch (effect.manaOp) {
          case 'addOneOfProduced':
            return 'That player adds one mana of any type that land produced.';
          case 'addColorlessPerSharedSubtype':
            return 'You may add an amount of {C} equal to the number of creatures you control that share a creature type with it.';
          case 'grantCascadeFromHandThisTurn':
            return 'As you cast spells from your hand this turn, they gain cascade.';
          case 'grantNextNoncreatureAffinityForArtifacts':
            return 'The next noncreature spell you cast this turn has affinity for artifacts.';
          case 'grantReboundToTriggeringSpell':
            return 'It gains rebound.';
          case 'setXToFive':
            return 'You may have the value of X become 5.';
          default:
            return 'Add {C}.';
        }
      }

      switch (effect.copyOp) {
        case 'copyTriggeringSpell':
          return `${cap(`${prefix}${effect.may === true ? 'you may ' : ''}copy that spell`)}. You may choose new targets for the copy.`;
        case 'copyTriggeringSpellAsCreatureToken':
          return `${effect.may === true ? 'You may copy' : 'Copy'} it, except the copy is a 1/1 ${effect.copyTokenSubtype ?? 'Creature'} in addition to its other types.`;
        case 'copyTriggeringSpellAsArtifact':
          return `${effect.may === true ? 'You may copy' : 'Copy'} it, except the copy is an artifact in addition to its other types.`;
        case 'copyTriggeringSpellForEachOtherCreature':
          return 'Copy that spell for each other creature it could target.';
        case 'copyTriggeringAbility':
          return 'Copy that ability. You may choose new targets for the copy.';
        case 'copyPlaneswalkerAbilitiesThisTurn':
          return 'Choose a planeswalker type. Until end of turn, whenever you activate an ability of a planeswalker of that type, copy that ability.';
        case 'counterSpellUnlessPayX':
          return 'Counter that spell unless that player pays {X}.';
        default:
          return 'Copy that spell.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ALL_PARETO38A_TARGETS,
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
