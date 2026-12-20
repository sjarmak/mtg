/**
 * Pareto 37A general CR-faithful effect families for top post-Pareto-36
 * single-blocker clusters across `trigger.event`, `token.create`,
 * `ability.activated`, and `choice.modal`:
 *
 * 1. `pareto37aTriggerCombatAndDamage` — CR 120 / 508 / 509 / 510 / 603 / 613
 *    combat, damage, dealt-damage, attack, block, and combat-damage trigger
 *    payoffs (damage reflection/redirection, destroy/exile damaged/blocking,
 *    damage-scaled life/counters, untap-group + extra combat phase, tap/freeze,
 *    combat restrictions & assigns-no-combat-damage, dynamic P/T pumps,
 *    base P/T setting, connive, suspect, blight, fight, sacrifice-half,
 *    put-from-hand-attacking/blocking, copy, animate, face-up flip, reflexive
 *    energy/mana/life/sacrifice combat buffs, and proliferate/poison/rad).
 * 2. `pareto37aTriggerZoneCardAndStack` — CR 400–406 / 601 / 603 / 701 / 707
 *    card-flow, impulse/free-cast exile, top-of-library look/reveal/discover,
 *    library search-to-top, conditional draw/loot/scry, graveyard recursion &
 *    reanimation, delayed blink & exile-until-leaves, bounce-sharing-type,
 *    equipment attachment, counter placement/movement, spell-copy-for-each,
 *    spell-counter payoffs, random-opponent MV damage, double-X, land
 *    animation, and turn-scoped delayed triggers.
 * 3. `pareto37aTokenAndReplacement` — CR 111 / 603 / 614 / 701 / 707
 *    generalized predefined & custom quoted-ability token creation with
 *    dynamic counts and compound pre-actions, CR 707.9 token copies, token
 *    creation trigger payoffs, and static/emblem/replacement token effects.
 * 4. `pareto37aActivatedAndChoice` — CR 602 / 608.2d / 700.2 / 702.124k
 *    multi-color sacrifice tutor (Alara Herald cycle), remove-counter-from-
 *    controlled activations, library/graveyard/processor exile activations,
 *    reveal-X-colored-cards Martyr cycle, pay-half-life, blight activations,
 *    combat/board/stack activations (incl. Brutal Hordechief), and modal /
 *    Choose a Background / Choose target actions.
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

function withArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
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

const ALL_PARETO37A_TARGETS = [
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

const Pareto37aDynamicCountSchema = z.enum([
  'selfPower',
  'selfToughness',
  'triggeringDamage',
  'triggeringPower',
  'triggeringToughness',
  'attackingCreatures',
  'attackingArtifactCreatures',
  'attackingNonSubtype',
  'attackingSubtype',
  'equippedCreatures',
  'controlledCreatures',
  'controlledSubtype',
  'controlledLowPowerCreatures',
  'controlledArtifacts',
  'controlledLegendaryCreatures',
  'differentCounterKinds',
  'opponents',
  'opponentsDealtDamage',
  'experienceCounters',
  'commandZoneCasts',
  'cardsDiscardedThisTurn',
  'differentlyNamedTokens',
  'greatestControlledPower',
  'spellTargets',
  'attachedAuras',
  'creaturesWithNegativePower',
  'differentKeywordsControlled',
  'chosenX',
]);

// ============================================================================
// 1. pareto37aTriggerCombatAndDamage
// ============================================================================

export const pareto37aTopBlockersFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto37aTriggerCombatAndDamage'),
      mode: z.enum([
        'destroyDamagedOrBlocking',
        'reflectTriggeringDamage',
        'gainTriggeringDamageLife',
        'putCountersEqualToDamage',
        'preventLifeGainRestOfGame',
        'delayedEndOfCombatDamage',
        'combatDamageDrainAndLibrary',
        'givePoisonOrRadCounters',
        'untapGroupAndExtraCombat',
        'tapAndOptionalFreeze',
        'combatRestrictionOrNoDamage',
        'pumpOrGrantCombatantsUntilEot',
        'setBasePtOrAnimateUntilEot',
        'destroyAllAurasOnTriggering',
        'sacrificeHalfNonSubtypeRoundedUp',
        'putFromHandTappedAttackingOrBlocking',
        'becomeCopyOfTargetOrTriggering',
        'giveControlOfSelfToTriggeringOrOpponent',
        'removeCounterFromSelf',
        'conniveSelfOrTarget',
        'suspectOrExileIfSuspected',
        'blightAndPayoff',
        'fightTargetCreatures',
        'turnFaceDownCreatureFaceUp',
        'payCostForCombatBuff',
        'putCountersAndDrawPerSubtype',
        'damageTriggeringAndPumpIfSubtype',
        'destroyArtifactAndDealSubtypeCountDamage',
        'putCounterOnControlledScope',
        'proliferateAndOptionalDrain',
      ]),
      target: TargetSpecSchema.optional(),
      secondaryTarget: TargetSpecSchema.optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      amount: z.int().min(0).max(20).optional(),
      secondaryAmount: z.int().min(0).max(20).optional(),
      power: z.int().min(-20).max(20).optional(),
      toughness: z.int().min(-20).max(20).optional(),
      basePower: z.int().min(0).max(20).optional(),
      baseToughness: z.int().min(0).max(20).optional(),
      life: z.int().min(0).max(20).optional(),
      millCount: z.int().min(1).max(10).optional(),
      scryCount: z.int().min(1).max(10).optional(),
      surveilCount: z.int().min(1).max(10).optional(),
      drawCards: z.int().min(1).max(10).optional(),
      counter: CounterKindSchema.optional(),
      extraCounter: CounterKindSchema.optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(6).optional(),
      loseKeyword: z.string().min(1).max(40).optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      secondarySubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(5).optional(),
      excludeSubtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      permanentKind: CardKindSchema.optional(),
      recipient: z
        .enum([
          'target',
          'self',
          'triggeringCreature',
          'triggeringPlayer',
          'triggeringSource',
          'damagedController',
          'eachOpponent',
          'eachOtherOpponent',
          'eachPlayer',
          'defendingPlayer',
          'defendingPlayerPlaneswalker',
          'selfController',
          'eachBlockingCreature',
          'bothControllers',
        ])
        .optional(),
      combatScope: z
        .enum([
          'self',
          'target',
          'triggeringCreature',
          'attackingCreatures',
          'otherAttackingCreatures',
          'attackingWithKeyword',
          'allBlockingCreatures',
          'allControlledCreatures',
          'selfAndControlledSubtype',
          'allControlledSnowPermanents',
          'landsUpToGreatestPower',
          'controlledSubtype',
          'controlledEquipment',
          'eachPlayerOneNonland',
        ])
        .optional(),
      countSource: Pareto37aDynamicCountSchema.optional(),
      dynamicPt: z.enum(['plusXPlusZero', 'plusXPlusX', 'minusXMinusZero']).optional(),
      restriction: z
        .enum([
          'cantAttackNextTurn',
          'cantBeBlockedThisCombat',
          'cantBeBlockedThisTurn',
          'assignsNoCombatDamage',
          'toughnessAssignsCombatDamage',
        ])
        .optional(),
      costKind: z
        .enum(['energy', 'mana', 'life', 'sacrificeAnotherCreature', 'sacrificeTreasure', 'sacrificeSelf'])
        .optional(),
      manaCost: ManaCostSchema.optional(),
      energyCost: z.int().min(1).max(10).optional(),
      exileInstead: z.literal(true).optional(),
      scaleByDamage: z.literal(true).optional(),
      addExtraCombat: z.literal(true).optional(),
      onlyFirstCombat: z.literal(true).optional(),
      doesntUntapNextUntap: z.literal(true).optional(),
      doublePower: z.literal(true).optional(),
      untilYourNextTurn: z.literal(true).optional(),
      sacrificeAtNextEndStep: z.literal(true).optional(),
      counterIfAttackingBattle: z.literal(true).optional(),
      deathtouchIfToken: z.literal(true).optional(),
      drawIfPowerAtLeast: z.int().min(1).max(20).optional(),
      copySelfPt: z.literal(true).optional(),
      untapTarget: z.literal(true).optional(),
      makeLegendary: z.literal(true).optional(),
      stillEnchantment: z.literal(true).optional(),
      lesserPowerThanSelf: z.literal(true).optional(),
      bounceSelfAndBlock: z.literal(true).optional(),
      keepSelfName: z.literal(true).optional(),
      keepAbility: z.literal(true).optional(),
      goadAllSuspected: z.literal(true).optional(),
      exileIfAlreadySuspected: z.literal(true).optional(),
      radCounter: z.literal(true).optional(),
      gainControlTarget: z.literal(true).optional(),
      destroyTargetArtifact: z.literal(true).optional(),
      destroyCreatureAndLand: z.literal(true).optional(),
      may: z.literal(true).optional(),
      proliferateAfter: z.literal(true).optional(),
      drainMode: z.literal(true).optional(),
      surveilOnDeath: z.literal(true).optional(),
      keepCountersOnSelf: z.literal(true).optional(),
    }),
    render(effect, ctx) {
      const src = sourceLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'that permanent';
      const n = effect.amount ?? 1;
      switch (effect.mode) {
        case 'destroyDamagedOrBlocking':
          return effect.exileInstead ? `Exile ${who}.` : `Destroy ${who}.`;
        case 'reflectTriggeringDamage': {
          const dmgText = effect.scaleByDamage
            ? 'that much damage'
            : effect.amount !== undefined
              ? `${String(effect.amount)} damage`
              : `damage equal to ${src}'s power`;
          if (effect.recipient === 'eachOtherOpponent') {
            return `It deals ${dmgText} to each other opponent.`;
          }
          if (effect.recipient === 'damagedController') {
            return `${srcCap} deals ${dmgText} to that creature's controller.`;
          }
          if (effect.recipient === 'eachBlockingCreature') {
            return `It deals ${dmgText} to each blocking creature.`;
          }
          if (effect.recipient === 'selfController') {
            return `${srcCap} deals ${dmgText} to you.`;
          }
          if (effect.recipient === 'bothControllers') {
            return `${srcCap} deals ${dmgText} to that creature's controller and ${dmgText} to you.`;
          }
          return `${srcCap} deals ${dmgText} to ${who}.`;
        }
        case 'gainTriggeringDamageLife':
          return 'You gain that much life.';
        case 'putCountersEqualToDamage': {
          const cn = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
          const dest = effect.recipient === 'triggeringCreature' ? 'that creature' : src;
          return effect.scaleByDamage
            ? `Put that many ${cn} counters on ${dest}.`
            : `Put ${numberWord(n)} ${cn} ${n === 1 ? 'counter' : 'counters'} on ${dest}.`;
        }
        case 'preventLifeGainRestOfGame':
          return "That player can't gain life for the rest of the game.";
        case 'delayedEndOfCombatDamage':
          return `${srcCap} deals ${String(n)} damage to that creature at end of combat.`;
        case 'combatDamageDrainAndLibrary': {
          const parts: string[] = [];
          const loss = effect.life ?? 1;
          if (loss > 0) parts.push(`that player loses ${String(loss)} life`);
          if (effect.millCount !== undefined) parts.push(`mills ${numberWord(effect.millCount)} cards`);
          if (effect.secondaryAmount !== undefined && effect.secondaryAmount > 0) {
            parts.push(`you gain ${String(effect.secondaryAmount)} life`);
          }
          if (effect.scryCount !== undefined) parts.push(`scry ${String(effect.scryCount)}`);
          return `${cap(parts.join(' and '))}.`;
        }
        case 'givePoisonOrRadCounters': {
          const kind = effect.radCounter ? 'rad' : 'poison';
          const whoText =
            effect.recipient === 'eachPlayer'
              ? 'Each player gets'
              : effect.recipient === 'eachOpponent'
                ? 'Each opponent gets'
                : 'That player gets';
          return `${whoText} ${numberWord(n)} ${kind} ${n === 1 ? 'counter' : 'counters'}.`;
        }
        case 'untapGroupAndExtraCombat': {
          const group =
            effect.combatScope === 'selfAndControlledSubtype'
              ? `it and all ${effect.subtype ?? 'Samurai'} you control`
              : effect.combatScope === 'allControlledCreatures'
                ? 'all creatures you control'
                : effect.combatScope === 'allControlledSnowPermanents'
                  ? 'each snow permanent you control'
                  : effect.combatScope === 'landsUpToGreatestPower'
                    ? 'up to X lands'
                    : 'all attacking creatures';
          return effect.addExtraCombat
            ? `Untap ${group}. After this phase, there is an additional combat phase.`
            : `Untap ${group}.`;
        }
        case 'tapAndOptionalFreeze':
          return effect.doesntUntapNextUntap
            ? `Tap ${who}. That permanent doesn't untap during its controller's next untap step.`
            : `${effect.may ? 'You may tap' : 'Tap'} ${who}.`;
        case 'combatRestrictionOrNoDamage':
          if (effect.restriction === 'cantAttackNextTurn') {
            return "That creature can't attack during its controller's next turn.";
          }
          if (effect.restriction === 'cantBeBlockedThisCombat') {
            return "It can't be blocked this combat.";
          }
          if (effect.restriction === 'cantBeBlockedThisTurn') {
            return `${cap(who)} can't be blocked this turn.`;
          }
          return `${srcCap} assigns no combat damage this turn.`;
        case 'pumpOrGrantCombatantsUntilEot': {
          const subj =
            effect.combatScope === 'self'
              ? srcCap
              : effect.combatScope === 'allBlockingCreatures'
                ? 'Each blocking creature'
                : effect.combatScope === 'controlledSubtype'
                  ? `${effect.subtype ?? 'Creature'}s you control`
                  : cap(who);
          if (effect.doublePower) return `Double ${src}'s power until end of turn.`;
          if (effect.loseKeyword !== undefined)
            return `${subj} loses ${effect.loseKeyword} until end of turn.`;
          const pt =
            effect.dynamicPt === 'plusXPlusX'
              ? '+X/+X'
              : effect.dynamicPt === 'plusXPlusZero'
                ? '+X/+0'
                : effect.power !== undefined || effect.toughness !== undefined
                  ? `${formatSigned(effect.power ?? 0)}/${formatSigned(effect.toughness ?? 0)}`
                  : '';
          const kws = effect.keywords?.map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k]).join(' and ') ?? '';
          const dur = effect.untilYourNextTurn ? 'until your next turn' : 'until end of turn';
          if (pt && kws) return `${subj} gets ${pt} and gains ${kws} ${dur}.`;
          if (pt) return `${subj} gets ${pt} ${dur}.`;
          return `${subj} gains ${kws || 'haste'} ${dur}.`;
        }
        case 'setBasePtOrAnimateUntilEot': {
          const pt = effect.copySelfPt
            ? `${src}'s power and toughness`
            : `${String(effect.basePower ?? 4)}/${String(effect.baseToughness ?? 4)}`;
          return effect.combatScope === 'self'
            ? `Until end of turn, ${src} becomes a ${pt} creature.`
            : `Until end of turn, ${who} has base power and toughness ${pt}.`;
        }
        case 'destroyAllAurasOnTriggering':
          return 'Destroy all Auras attached to that creature.';
        case 'sacrificeHalfNonSubtypeRoundedUp':
          return `Sacrifice half the non-${effect.subtype ?? 'Demon'} permanents you control, rounded up.`;
        case 'putFromHandTappedAttackingOrBlocking':
          return effect.bounceSelfAndBlock
            ? `You may return ${src} to its owner's hand. If you do, you may put a creature card from your hand onto the battlefield blocking that creature.`
            : 'You may put a creature card from your hand onto the battlefield tapped and attacking.';
        case 'becomeCopyOfTargetOrTriggering':
          return `${effect.may ? 'You may have ' : ''}${src} become a copy of ${who}.`;
        case 'giveControlOfSelfToTriggeringOrOpponent':
          return `${cap(who)} gains control of ${src}.`;
        case 'removeCounterFromSelf': {
          const cn = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
          return `Remove ${withArticle(cn)} counter from ${src}.`;
        }
        case 'conniveSelfOrTarget':
          return effect.combatScope === 'target' ? `${cap(who)} connives X.` : `${srcCap} connives.`;
        case 'suspectOrExileIfSuspected':
          return effect.exileIfAlreadySuspected
            ? `Choose ${who}. If it's suspected, exile it. Otherwise, suspect it.`
            : `Suspect ${who}.`;
        case 'blightAndPayoff':
          return `You may blight ${String(n)}. If you do, you draw ${numberWord(effect.drawCards ?? 1)} ${effect.drawCards === 1 ? 'card' : 'cards'}.`;
        case 'fightTargetCreatures':
          return `${cap(who)} fights target creature defending player controls.`;
        case 'turnFaceDownCreatureFaceUp':
          return 'You may turn a face-down creature you control face up.';
        case 'payCostForCombatBuff': {
          const costText =
            effect.costKind === 'energy'
              ? `pay ${'{E}'.repeat(effect.energyCost ?? 1)}`
              : effect.costKind === 'mana' && effect.manaCost !== undefined
                ? `pay ${formatManaCost(effect.manaCost)}`
                : effect.costKind === 'life'
                  ? `pay ${String(effect.life ?? 2)} life`
                  : effect.costKind === 'sacrificeTreasure'
                    ? 'sacrifice one or more Treasures'
                    : effect.costKind === 'sacrificeSelf'
                      ? `sacrifice ${src}`
                      : 'sacrifice another creature';
          return `You may ${costText}. When you do, ${who} gains the combat bonus until end of turn.`;
        }
        case 'putCountersAndDrawPerSubtype':
          return effect.drainMode
            ? `${srcCap} deals X damage to each opponent and you gain X life.`
            : `Put X +1/+1 counters on each creature you control, where X is the number of ${effect.subtype ?? 'Elf'}s you control.`;
        case 'damageTriggeringAndPumpIfSubtype':
          return `${srcCap} deals ${String(n)} damage to it. If ${withArticle(effect.subtype ?? 'Dinosaur')} is dealt damage this way, ${src} gets ${formatSigned(effect.power ?? 2)}/${formatSigned(effect.toughness ?? 0)} until end of turn.`;
        case 'destroyArtifactAndDealSubtypeCountDamage':
          return `You may destroy ${who}. If that artifact is put into a graveyard this way, ${src} deals damage to that artifact's controller equal to the number of ${effect.subtype ?? 'Ally'}s you control.`;
        case 'putCounterOnControlledScope': {
          const cn = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
          return `Put ${withArticle(cn)} counter on each ${effect.subtype ?? effect.permanentKind ?? 'permanent'} you control.`;
        }
        case 'proliferateAndOptionalDrain':
          return effect.life !== undefined
            ? `Proliferate. Each opponent loses ${String(effect.life)} life and you gain ${String(effect.life)} life.`
            : 'Proliferate.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_PARETO37A_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // ==========================================================================
  // 2. pareto37aTriggerZoneCardAndStack
  // ==========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto37aTriggerZoneCardAndStack'),
      mode: z.enum([
        'exileTopAndCastOrPlay',
        'revealTopCastFreeOrDrawOrPut',
        'lookTopCastOrReorder',
        'revealUntilMatchingToHandOrCast',
        'discoverByStat',
        'searchLibraryPutOnTop',
        'conditionalDrawLootOrScry',
        'reanimateOrReturnFromGraveyard',
        'returnSelfFromGraveyard',
        'castFromOpponentGraveyardOrHand',
        'blinkOrExileUntilLeaves',
        'bounceMatchingPermanent',
        'attachEquipmentToTargetOrSelf',
        'payXOrDynamicCounters',
        'copySpellForEachOtherCreature',
        'counterTriggeringSpellWithPayoff',
        'randomOpponentSpellMvDamage',
        'doubleSpellXValue',
        'exileTriggeringSpellAndCastCopies',
        'animateTargetLandUntilEot',
        'destroyAndDrawOrPunish',
        'grantTurnTriggeredAbility',
        'playExiledWithSelfThisTurn',
      ]),
      target: TargetSpecSchema.optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      amount: z.int().min(0).max(20).optional(),
      secondaryAmount: z.int().min(0).max(20).optional(),
      life: z.int().min(0).max(20).optional(),
      manaCost: ManaCostSchema.optional(),
      counter: CounterKindSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      cardKind: CardKindSchema.optional(),
      countSource: Pareto37aDynamicCountSchema.optional(),
      libraryScope: z.enum(['yourLibrary', 'eachPlayersLibrary', 'triggeringPlayersLibrary']).optional(),
      duration: z.enum(['thisTurn', 'whileExiled', 'attackedWithCommander']).optional(),
      destination: z
        .enum([
          'hand',
          'battlefield',
          'battlefieldTapped',
          'battlefieldTappedAndAttacking',
          'battlefieldFaceDownForest',
          'topOfLibrary',
          'bottomOfLibrary',
        ])
        .optional(),
      filterKind: z
        .enum([
          'any',
          'creature',
          'instantOrSorcery',
          'artifact',
          'land',
          'nonland',
          'permanent',
          'creatureOrPlaneswalker',
          'oddManaValue',
          'sameCardTypeAsTriggeringSpell',
        ])
        .optional(),
      turnTriggerKind: z
        .enum([
          'castCreatureDraw',
          'creatureBlocksLoseLife',
          'creatureBlocksPoison',
          'creatureEntersDrain',
          'castNoncreatureDoubleStrike',
          'combatDamageBecomeMonarch',
          'damagedCreatureDiesAddRed',
          'creatureAttacksPumpPerMilled',
          'combatDamageExileTarget',
        ])
        .optional(),
      condKind: z
        .enum([
          'none',
          'controlAnotherArtifactCreature',
          'castMvFourOrGreater',
          'controlThreeArtifactsElseSixPump',
          'lessThanThreeLessonsInGy',
          'secondResolutionThisTurn',
          'sevenOrMoreCardsInGy',
          'pirateAndVehicleAttacked',
          'powerGreaterThanBase',
        ])
        .optional(),
      freeCast: z.literal(true).optional(),
      anyColorMana: z.literal(true).optional(),
      shuffleFirst: z.literal(true).optional(),
      scryBefore: z.int().min(1).max(5).optional(),
      putRestIntoGraveyard: z.literal(true).optional(),
      randomBottom: z.literal(true).optional(),
      maxMvBySelfPower: z.literal(true).optional(),
      maxMvByGreatestPower: z.literal(true).optional(),
      maxMvFixed: z.int().min(0).max(15).optional(),
      maxPowerFixed: z.int().min(0).max(15).optional(),
      lesserMvThanTriggering: z.literal(true).optional(),
      putIntoGyThisTurn: z.literal(true).optional(),
      delayedNextEndStep: z.literal(true).optional(),
      untilSelfLeaves: z.literal(true).optional(),
      counterIfReturnedUnderYourControl: z.literal(true).optional(),
      withCorpseOrFinalityCounter: z.literal(true).optional(),
      unlessOpponentPaysLife: z.int().min(1).max(10).optional(),
      underYourControl: z.literal(true).optional(),
      underOwnersControlAndDraw: z.literal(true).optional(),
      allSameNameEachPlayer: z.literal(true).optional(),
      exileRandomFromGy: z.literal(true).optional(),
      fromOpponentHand: z.literal(true).optional(),
      ownerMayCastWhileExiled: z.literal(true).optional(),
      foretoldFaceDown: z.literal(true).optional(),
      suspendCounters: z.int().min(1).max(6).optional(),
      allControlledOnly: z.literal(true).optional(),
      coinFlipToCounter: z.literal(true).optional(),
      createBirdsEqualToMv: z.literal(true).optional(),
      noncreatureCounterOnSelf: z.literal(true).optional(),
      ringTempts: z.literal(true).optional(),
      chorusCastThreshold: z.int().min(2).max(10).optional(),
      eachOpponentDiscardsElseDraw: z.literal(true).optional(),
      eachPlayerDiscardsDrawPerType: z.literal(true).optional(),
      putCounterOnSubtypeOnDiscard: z.literal(true).optional(),
      drawIfControlledDestroyed: z.literal(true).optional(),
      unlessControllerTakesSelfPowerDamage: z.literal(true).optional(),
      attachAllFromTriggering: z.literal(true).optional(),
      pumpOtherAttackerAfterAttach: z.literal(true).optional(),
      moveCountersFromTriggering: z.literal(true).optional(),
      removeLoreCountersFromSagas: z.literal(true).optional(),
      returnManifestedFromGy: z.literal(true).optional(),
      may: z.literal(true).optional(),
      drawIfNotCast: z.literal(true).optional(),
      putBottomIfNotCreature: z.literal(true).optional(),
      putGyIfNotHand: z.literal(true).optional(),
      payX: z.literal(true).optional(),
      paySelfPowerCounters: z.literal(true).optional(),
      eachPlayerExilesUntilMatching: z.literal(true).optional(),
      scryThenDraw: z.literal(true).optional(),
      lootOptional: z.literal(true).optional(),
      alsoLoseLife: z.int().min(1).max(10).optional(),
      alsoGainLifePerCount: z.literal(true).optional(),
      returnSelfToHand: z.literal(true).optional(),
    }),
    render(effect, ctx) {
      const src = sourceLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'that permanent';
      const n = effect.amount ?? 1;
      switch (effect.mode) {
        case 'exileTopAndCastOrPlay': {
          const lib =
            effect.libraryScope === 'eachPlayersLibrary'
              ? "each player's library"
              : effect.libraryScope === 'triggeringPlayersLibrary'
                ? "that player's library"
                : 'your library';
          return `Exile the top ${n === 1 ? 'card' : `${numberWord(n)} cards`} of ${lib}. You may play ${n === 1 ? 'that card' : 'those cards'}${effect.freeCast ? ' without paying their mana costs' : ''}.`;
        }
        case 'revealTopCastFreeOrDrawOrPut':
          return `Reveal the top card of your library. You may cast or put it onto the battlefield if it matches${effect.drawIfNotCast ? '; otherwise, draw a card' : ''}.`;
        case 'lookTopCastOrReorder':
          return `Look at the top ${numberWord(n)} cards of your library and choose a matching card; put the rest on the bottom of your library.`;
        case 'revealUntilMatchingToHandOrCast':
          return 'Reveal cards from the top of your library until you reveal a matching card, put it into your hand, and put the rest into your graveyard.';
        case 'discoverByStat':
          return 'You may discover X.';
        case 'searchLibraryPutOnTop':
          return `You may search your library for ${withArticle(effect.cardKind ?? 'creature')} card, reveal it, then shuffle and put that card on top.`;
        case 'conditionalDrawLootOrScry':
          if (effect.eachOpponentDiscardsElseDraw) {
            return "Each opponent discards a card. For each opponent who can't, you draw a card.";
          }
          if (effect.eachPlayerDiscardsDrawPerType) {
            return 'Each player discards a card. Then you draw a card for each card type among cards discarded this way.';
          }
          if (effect.scryThenDraw) {
            return `Scry ${String(effect.scryBefore ?? 2)}, then draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
          }
          return `Draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}${effect.secondaryAmount ? `, then discard ${numberWord(effect.secondaryAmount)} cards` : ''}.`;
        case 'reanimateOrReturnFromGraveyard': {
          const dest =
            effect.destination === 'hand'
              ? 'to your hand'
              : effect.destination === 'battlefieldTappedAndAttacking'
                ? 'to the battlefield tapped and attacking'
                : effect.destination === 'battlefieldFaceDownForest'
                  ? "to the battlefield face down under its owner's control as a Forest land"
                  : 'to the battlefield';
          return `Return ${who} from the graveyard ${dest}.`;
        }
        case 'returnSelfFromGraveyard':
          return effect.destination === 'battlefieldTappedAndAttacking'
            ? 'You may return this card from your graveyard to the battlefield tapped and attacking.'
            : 'You may return this card from your graveyard to your hand.';
        case 'castFromOpponentGraveyardOrHand':
          return effect.fromOpponentHand
            ? "You may look at that player's hand and cast a spell from among those cards without paying its mana cost."
            : "You may cast target nonland permanent card from that player's graveyard.";
        case 'blinkOrExileUntilLeaves':
          if (effect.foretoldFaceDown) return `Exile ${src} face down. It becomes foretold.`;
          if (effect.untilSelfLeaves) return `Exile ${who} until ${src} leaves the battlefield.`;
          if (effect.ownerMayCastWhileExiled) {
            return `Exile ${who}. For as long as that card remains exiled, its owner may cast it.`;
          }
          return `Exile ${who}, then return that card to the battlefield under its owner's control.`;
        case 'bounceMatchingPermanent':
          return effect.returnSelfToHand
            ? `You may return ${src} to its owner's hand.`
            : "You may return another permanent you control that shares a permanent type with it to its owner's hand.";
        case 'attachEquipmentToTargetOrSelf':
          return effect.attachAllFromTriggering
            ? `You may attach all Equipment attached to that creature to ${src}.`
            : `Attach ${who} to ${src}.`;
        case 'payXOrDynamicCounters':
          if (effect.removeLoreCountersFromSagas) {
            return `You may remove a lore counter from each of any number of Sagas you control. Put a +1/+1 counter on ${src} for each lore counter removed this way.`;
          }
          if (effect.moveCountersFromTriggering) {
            return `Put its counters on ${who}.`;
          }
          return `Put X +1/+1 counters on ${who}.`;
        case 'copySpellForEachOtherCreature':
          return 'Copy that spell for each other creature that the spell could target. Each copy targets a different one of those creatures.';
        case 'counterTriggeringSpellWithPayoff':
          if (effect.coinFlipToCounter)
            return 'That player flips a coin. If they lose the flip, counter that spell.';
          if (effect.createBirdsEqualToMv) {
            return "Counter that spell. That player creates X 1/1 white and blue Bird creature tokens with flying, where X is the spell's mana value.";
          }
          return 'Counter that spell.';
        case 'randomOpponentSpellMvDamage':
          return `Choose an opponent at random. ${srcCap} deals damage equal to that spell's mana value to that player or a planeswalker that player controls.`;
        case 'doubleSpellXValue':
          return 'Double the value of X.';
        case 'exileTriggeringSpellAndCastCopies':
          return 'Exile that spell, then cast copies from exile without paying their mana costs.';
        case 'animateTargetLandUntilEot':
          return `${cap(who)} becomes a ${String(n)}/${String(n)} creature until end of turn. It's still a land.`;
        case 'destroyAndDrawOrPunish':
          return effect.unlessControllerTakesSelfPowerDamage
            ? `Destroy ${who} unless its controller has ${src} deal damage to them equal to its power.`
            : `Destroy ${who}. If you controlled that permanent, draw a card.`;
        case 'grantTurnTriggeredAbility':
          return 'Create a delayed triggered ability for the rest of this turn.';
        case 'playExiledWithSelfThisTurn':
          return effect.returnManifestedFromGy
            ? 'Put a card you put into your graveyard this way into your hand.'
            : `Until end of turn, you may play a card exiled with ${src}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_PARETO37A_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // ==========================================================================
  // 3. pareto37aTokenAndReplacement
  // ==========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto37aTokenAndReplacement'),
      mode: z.enum([
        'createTokensCompound',
        'createTokenCopyWithExceptions',
        'tokenTriggerPayoff',
        'grantStaticTokenOrReplacement',
      ]),
      target: TargetSpecSchema.optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      predefined: z
        .enum([
          'Treasure',
          'Food',
          'Clue',
          'Blood',
          'Map',
          'Powerstone',
          'Walker',
          'Lander',
          'EldraziSpawn',
          'PhyrexianMite',
          'Incubator',
        ])
        .optional(),
      secondaryPredefined: z.enum(['Treasure', 'Food', 'Clue', 'Blood', 'Map', 'Powerstone']).optional(),
      tokenName: z.string().min(1).max(60).optional(),
      legendaryToken: z.literal(true).optional(),
      colors: z.array(ColorSchema).max(5).optional(),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(4).optional(),
      artifactCreature: z.literal(true).optional(),
      equipmentToken: z.literal(true).optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(6).optional(),
      quotedAbility: z
        .enum([
          'cantBlockOrBeBlockedByNonSpirit',
          'canBlockOnlyFlying',
          'sacForColorless',
          'upkeepSacReturnNamed',
          'equippedBuffVigilanceTrampleHaste',
          'cantBlock',
          'foodSacGain3',
        ])
        .optional(),
      returnNamedCard: z.string().min(1).max(80).optional(),
      count: z.int().min(1).max(20).optional(),
      countSource: Pareto37aDynamicCountSchema.optional(),
      tapped: z.literal(true).optional(),
      tappedAndAttacking: z.literal(true).optional(),
      sacrificeAtEndStep: z.literal(true).optional(),
      exileAtEndOfCombat: z.literal(true).optional(),
      exileWhenSelfLeaves: z.literal(true).optional(),
      forTriggeringPlayer: z.literal(true).optional(),
      loseLife: z.int().min(1).max(10).optional(),
      getEnergy: z.int().min(1).max(10).optional(),
      millCount: z.int().min(1).max(10).optional(),
      preAction: z
        .enum([
          'none',
          'maySacrificeAnotherCreature',
          'mayReturnAnotherPermanent',
          'millThenBranchCardType',
          'exileTopLandElseCast',
          'lookTopLandElseToken',
          'millAndAmassInstantsSorceries',
          'payManaX',
          'opponentMayLetYouCreate',
          'eachOpponentMayDrawAndCreate',
          'ifPermanentLeftThisTurn',
          'ifControlArtifactAndEnchantment',
          'ifColorlessSpent',
          'drawDiscardNonlandToken',
        ])
        .optional(),
      copySource: z.enum(['self', 'otherTargetNontokenCreature', 'targetGraveyardCreature']).optional(),
      nonlegendaryCopy: z.literal(true).optional(),
      payoffKind: z.enum(['plusCounterOnOtherCreature', 'transformIfAtLeastTokens']).optional(),
      threshold: z.int().min(1).max(10).optional(),
      staticKind: z
        .enum([
          'creaturesYouControlHaveMyriad',
          'landsHaveTapCreateTreasure',
          'opponentExtraDrawCreatesTreasure',
          'opponentNontokenDiesExileCreateZombie',
          'tokenCreationBonusTreasure',
          'tokenCreationFoodAddsTreasure',
          'tokenCreationClueFoodTreasureTrio',
          'emblemEndStepCreateTokens',
          'creaturesHaveRemoveSporeCreateSaproling',
        ])
        .optional(),
      alsoSecondaryWurmcoil: z.literal(true).optional(),
    }),
    render(effect, ctx) {
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'target creature';
      const n = effect.count ?? 1;
      switch (effect.mode) {
        case 'createTokensCompound': {
          if (effect.predefined !== undefined) {
            return `Create ${n === 1 ? withArticle(effect.predefined) : `${numberWord(n)} ${effect.predefined}`} ${n === 1 ? 'token' : 'tokens'}${effect.tapped ? ' tapped' : ''}.`;
          }
          const colorText =
            effect.colors && effect.colors.length > 0
              ? effect.colors.map((c) => COLOR_WORDS[c]).join(' and ')
              : 'colorless';
          const subs = effect.subtypes?.join(' ') ?? 'Creature';
          const pt = `${String(effect.power ?? 1)}/${String(effect.toughness ?? 1)}`;
          return `Create ${numberWord(n)} ${pt} ${colorText} ${subs} ${effect.artifactCreature ? 'artifact ' : ''}creature ${n === 1 ? 'token' : 'tokens'}.`;
        }
        case 'createTokenCopyWithExceptions':
          return `Create ${n === 1 ? 'a token' : `${numberWord(n)} tokens`} that's a copy of ${effect.copySource === 'self' ? ctx.cardName : who}${effect.tappedAndAttacking ? ', tapped and attacking' : ''}.`;
        case 'tokenTriggerPayoff':
          return effect.payoffKind === 'transformIfAtLeastTokens'
            ? `If you control ${numberWord(effect.threshold ?? 5)} or more ${effect.predefined ?? 'Blood'} tokens, transform ${ctx.cardName}.`
            : `Put a +1/+1 counter on ${who}.`;
        case 'grantStaticTokenOrReplacement':
          switch (effect.staticKind) {
            case 'creaturesYouControlHaveMyriad':
              return 'Creatures you control have myriad.';
            case 'landsHaveTapCreateTreasure':
              return 'Lands you control have "{T}: Create a Treasure token."';
            case 'opponentExtraDrawCreatesTreasure':
              return 'If an opponent would draw a card except the first one they draw in each of their draw steps, instead you create a Treasure token.';
            case 'opponentNontokenDiesExileCreateZombie':
              return 'If a nontoken creature an opponent controls would die, instead exile that card and create a 2/2 black Zombie creature token.';
            case 'tokenCreationBonusTreasure':
              return 'If you would create one or more Treasure tokens, instead create those tokens plus an additional Treasure token.';
            case 'tokenCreationFoodAddsTreasure':
              return 'If you would create a Food token, instead create a Food token and a Treasure token.';
            case 'tokenCreationClueFoodTreasureTrio':
              return 'If you would create a Clue, Food, or Treasure token, instead create one of each.';
            case 'emblemEndStepCreateTokens':
              return 'You get an emblem with "At the beginning of your end step, create three 1/1 white Cat creature tokens with lifelink."';
            default:
              return 'Creatures you control have "Remove two spore counters from this creature: Create a 1/1 green Saproling creature token."';
          }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_PARETO37A_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // ==========================================================================
  // 4. pareto37aActivatedAndChoice
  // ==========================================================================
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto37aActivatedAndChoice'),
      mode: z.enum([
        'sacrificeColorTrioAndTutorToBattlefield',
        'removeCounterFromControlledForEffect',
        'exileLibraryOrProcessorCostAction',
        'revealColoredCardsMartyrAction',
        'payHalfLifeDestroyNonblack',
        'blightOrMinusCounterAction',
        'combatOrBoardActivatedAction',
        'modalOrChooseAction',
      ]),
      target: TargetSpecSchema.optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
      amount: z.int().min(0).max(20).optional(),
      secondaryAmount: z.int().min(0).max(20).optional(),
      colors: z.array(ColorSchema).min(1).max(5).optional(),
      color: ColorSchema.optional(),
      namedCard: z.string().min(1).max(80).optional(),
      counter: CounterKindSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(4).optional(),
      counterSource: z
        .enum([
          'self',
          'otherControlledCreature',
          'controlledNonlandPermanent',
          'amongControlledCreatures',
          'amongControlledArtifacts',
          'controlledArtifactCreatureLandOrPlaneswalker',
        ])
        .optional(),
      costKind: z
        .enum([
          'exileTopLibrary',
          'exileTopGraveyard',
          'processorOpponentExileToGy',
          'putExiledWithSelfToGy',
          'exileTwoGyAndSelf',
          'tuckTargetSubtypeFromGy',
          'sacrificeChosenTypeCreature',
          'sacrificeAttachedEquipment',
        ])
        .optional(),
      outcome: z
        .enum([
          'drawCards',
          'putPlusCounterOnSelf',
          'counterNoncreatureAndOwnerDraws',
          'targetCantBlockThisTurn',
          'gainLife',
          'dealDamage',
          'tapTargetCreature',
          'loot',
          'preventDamage',
          'putTwoPlusCountersAndDraw',
          'destroyNonblackCantRegenerate',
          'gainThreeTimesXLife',
          'pumpTargetPlusXPlusX',
          'counterUnlessPayX',
          'exileUpToXFromGraveyard',
          'discardToDraw',
          'tuckToBottom',
          'debuffMinusFour',
          'none',
        ])
        .optional(),
      boardAction: z
        .enum([
          'opponentsBlockAndYouChoose',
          'shadowSplitPump',
          'evolveCreatureStep',
          'moveCountersAndDraw',
          'putPlusCounterAndDealDamage',
          'becomeMonarchAndDealDamage',
          'pumpSelfAndSkipNextUntap',
          'copyTargetInstantOrSorcery',
          'grantTurnCastTriggerCounter',
          'grantTurnCombatDamageHalfLife',
          'loseLifeAndAmassIfLegendary',
          'exileWithAegisCounter',
          'regenerateAndOpponentMayDraw',
          'tapWithPowerDiscount',
          'revealTwoSameColorDraw',
          'discardSameNameLegendaryDrawTwo',
          'surveilOrDrawIfCommandersRevealed',
          'gainLifeIfOpponentHasMoreLife',
          'putTwoTwoCounterIfEnteredThisTurn',
          'regenerateIfBlockedColor',
        ])
        .optional(),
      choiceAction: z
        .enum([
          'chooseABackground',
          'exileUpToTwiceXGraveyardCards',
          'opportunisticDragonSteal',
          'exchangeControlOrTextTwoCreatures',
          'chooseUpToFourOpponentsCreatures',
          'chooseTargetCreaturePumpOrBuff',
          'chooseCounterProliferate',
          'choosePlayerSorceryDamage',
        ])
        .optional(),
      basePower: z.int().min(0).max(20).optional(),
      baseToughness: z.int().min(0).max(20).optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(4).optional(),
    }),
    render(effect, ctx) {
      const src = sourceLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const who = effect.target !== undefined ? ctx.who(effect.target) : 'target permanent';
      const n = effect.amount ?? 1;
      switch (effect.mode) {
        case 'sacrificeColorTrioAndTutorToBattlefield': {
          const cols = (effect.colors ?? ['W', 'U', 'B'])
            .map((c) => `${withArticle(COLOR_WORDS[c])} creature`)
            .join(', ');
          return `Sacrifice ${cols}: Search your library for a card named ${effect.namedCard ?? 'a card'}, put it onto the battlefield, then shuffle.`;
        }
        case 'removeCounterFromControlledForEffect':
          return `Remove ${numberWord(n)} ${n === 1 ? 'counter' : 'counters'} from a permanent you control: ${
            effect.outcome === 'putPlusCounterOnSelf'
              ? `Put a +1/+1 counter on ${src}.`
              : effect.outcome === 'counterNoncreatureAndOwnerDraws'
                ? 'Counter target noncreature spell. Its controller draws a card.'
                : effect.outcome === 'targetCantBlockThisTurn'
                  ? "Target creature can't block this turn."
                  : `Draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`
          }`;
        case 'exileLibraryOrProcessorCostAction':
          if (effect.outcome === 'dealDamage') return `${srcCap} deals ${String(n)} damage to ${who}.`;
          if (effect.outcome === 'gainLife') return `You gain ${String(n)} life.`;
          if (effect.outcome === 'tapTargetCreature') return `Tap ${who}.`;
          if (effect.outcome === 'loot') return 'Draw a card, then discard a card.';
          if (effect.outcome === 'preventDamage')
            return `Prevent the next ${String(n)} damage that would be dealt to ${who} this turn.`;
          if (effect.outcome === 'destroyNonblackCantRegenerate')
            return `Destroy ${who}. It can't be regenerated.`;
          if (effect.outcome === 'debuffMinusFour') return `${cap(who)} gets -4/-4 until end of turn.`;
          if (effect.outcome === 'tuckToBottom') return `Put ${who} on the bottom of your library.`;
          return `Put two +1/+1 counters on ${src}. Draw a card.`;
        case 'revealColoredCardsMartyrAction':
          if (effect.outcome === 'gainThreeTimesXLife') return 'You gain three times X life.';
          if (effect.outcome === 'pumpTargetPlusXPlusX') return `${cap(who)} gets +X/+X until end of turn.`;
          if (effect.outcome === 'counterUnlessPayX')
            return 'Counter target spell unless its controller pays {X}.';
          return 'Exile up to X target cards from a single graveyard.';
        case 'payHalfLifeDestroyNonblack':
          return `Pay half your life, rounded up: Destroy ${who}. It can't be regenerated.`;
        case 'blightOrMinusCounterAction':
          return effect.outcome === 'discardToDraw'
            ? 'Discard a card. If you do, draw a card.'
            : `${srcCap} deals ${String(n)} damage to ${who}.`;
        case 'combatOrBoardActivatedAction':
          switch (effect.boardAction) {
            case 'opponentsBlockAndYouChoose':
              return 'Creatures your opponents control block this turn if able, and you choose how those creatures block.';
            case 'shadowSplitPump':
              return 'Creatures with shadow get +1/+0 until end of turn and creatures without shadow get -1/-0 until end of turn.';
            case 'evolveCreatureStep':
              return `Put a counter on ${src} and it becomes a ${String(effect.basePower ?? 3)}/${String(effect.baseToughness ?? 3)} creature.`;
            case 'moveCountersAndDraw':
              return `Move one or more counters from ${src} onto ${who}. If you do, draw a card.`;
            case 'putPlusCounterAndDealDamage':
              return `Put a +1/+1 counter on ${who}, then ${src} deals ${String(n)} damage to that creature.`;
            case 'becomeMonarchAndDealDamage':
              return `Target player becomes the monarch. ${srcCap} deals ${String(n)} damage to any target.`;
            case 'pumpSelfAndSkipNextUntap':
              return `${srcCap} gets +2/+2 until end of turn. You skip your next untap step.`;
            case 'copyTargetInstantOrSorcery':
              return 'Copy target instant or sorcery spell you control.';
            case 'grantTurnCastTriggerCounter':
              return `Until end of turn, whenever you cast a ${COLOR_WORDS[effect.color ?? 'B']} spell, put a +1/+1 counter on ${src}.`;
            case 'grantTurnCombatDamageHalfLife':
              return 'Until end of turn, whenever one or more Gorgons and/or Snakes you control deal combat damage to a player, that player loses half their life, rounded up.';
            case 'loseLifeAndAmassIfLegendary':
              return 'Target player loses 1 life. If the sacrificed creature was legendary, amass Orcs 2.';
            case 'exileWithAegisCounter':
              return `Choose ${who}. Its controller may exile it with an aegis counter on it.`;
            case 'regenerateAndOpponentMayDraw':
              return `Choose target opponent. Regenerate ${src}. When it regenerates this way, that player may draw a card.`;
            case 'tapWithPowerDiscount':
              return `Tap ${who}.`;
            case 'revealTwoSameColorDraw':
              return 'Draw a card.';
            case 'discardSameNameLegendaryDrawTwo':
              return 'Draw two cards.';
            case 'surveilOrDrawIfCommandersRevealed':
              return 'Surveil 1. If all your commanders have been revealed, draw a card instead.';
            case 'gainLifeIfOpponentHasMoreLife':
              return `You gain ${String(n)} life.`;
            case 'putTwoTwoCounterIfEnteredThisTurn':
              return `Put a +2/+2 counter on ${src}.`;
            default:
              return `Regenerate ${src}.`;
          }
        case 'modalOrChooseAction':
          switch (effect.choiceAction) {
            case 'chooseABackground':
              return 'Choose a Background (You can have a Background as a second commander.)';
            case 'exileUpToTwiceXGraveyardCards':
              return 'Exile up to twice X target cards from graveyards.';
            case 'opportunisticDragonSteal':
              return 'Choose target Human or artifact an opponent controls.';
            case 'exchangeControlOrTextTwoCreatures':
              return 'Choose two target creatures.';
            case 'chooseUpToFourOpponentsCreatures':
              return "Choose up to four target creatures you don't control.";
            case 'chooseTargetCreaturePumpOrBuff':
              return `Choose ${who}.`;
            case 'chooseCounterProliferate':
              return 'Choose a counter on a permanent you control.';
            default:
              return 'Choose a player who cast one or more sorcery spells this turn.';
          }
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [...ALL_PARETO37A_TARGETS],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
