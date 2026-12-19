/**
 * Pareto 32A general CR-faithful effect family for high-frequency `trigger.event`
 * and `trigger.step` templates:
 * - Upkeep/end-step maintenance costs (`sacrificeSelfUnlessCost`)
 * - Triggered mana-tap bonus & punishment (`addBonusManaFromTappedLand`)
 * - Event-quantity scaling actions (`triggeringEventScalingAction`)
 * - Retained triggering-permanent actions (`triggeringPermanentAction`)
 * - Graveyard-triggered self-return (`returnSelfFromGraveyardAction`)
 * - Retained triggering-player actions & taxes (`triggeringPlayerEventAction`)
 * - Reflexive / optional-cost trigger pairs (`triggerOptionalCostAction`)
 * - Alternate win/loss triggers (`winOrLoseGameAction`)
 * - Conditional step/event resolution actions (`conditionalStepOrEventAction`)
 * - Triggered self-transform / base-PT / defender updates (`selfTransformOrStatChangeAction`)
 */
import { z } from 'zod';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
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

function formatSigned(n: number): string {
  return n < 0 ? String(n) : `+${String(n)}`;
}

function withIndefiniteArticle(noun: string): string {
  return /^[aeiou]/iu.test(noun) ? `an ${noun}` : `a ${noun}`;
}

function sourceNounLabel(
  noun: 'creature' | 'artifact' | 'enchantment' | 'permanent' | 'cardName' | undefined,
  cardName: string,
): string {
  if (noun === 'cardName') return cardName;
  if (noun === 'artifact') return 'this artifact';
  if (noun === 'enchantment') return 'this enchantment';
  if (noun === 'permanent') return 'this permanent';
  return 'this creature';
}

function cap(s: string): string {
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1);
}

const MaintenanceCostSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('payMana'), mana: ManaCostSchema }),
  z.strictObject({ kind: z.literal('payLife'), life: z.int().min(1).max(20) }),
  z.strictObject({ kind: z.literal('sacrificeSubtype'), subtype: z.string().regex(SUBTYPE_PATTERN) }),
  z.strictObject({ kind: z.literal('sacrificeCreature') }),
  z.strictObject({ kind: z.literal('discardCard'), cardType: z.enum(['land', 'card']).optional() }),
]);

export const pareto32aTriggerEventsFamily = [
  /** CR 603 / 118.8: "Sacrifice this <permanent> unless you <cost>." */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('sacrificeSelfUnlessCost'),
      cost: MaintenanceCostSchema,
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'permanent', 'cardName']).optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      let unlessPhrase: string;
      switch (effect.cost.kind) {
        case 'payMana':
          unlessPhrase = `you pay ${formatManaCost(effect.cost.mana)}`;
          break;
        case 'payLife':
          unlessPhrase = `you pay ${String(effect.cost.life)} life`;
          break;
        case 'sacrificeSubtype':
          unlessPhrase = `you sacrifice ${withIndefiniteArticle(effect.cost.subtype)}`;
          break;
        case 'sacrificeCreature':
          unlessPhrase = 'you sacrifice a creature';
          break;
        case 'discardCard':
          unlessPhrase = effect.cost.cardType === 'land' ? 'you discard a land card' : 'you discard a card';
          break;
      }
      return `Sacrifice ${src} unless ${unlessPhrase}.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** CR 605.1b / 603.2: bonus mana and/or damage when a player taps a land for mana. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('addBonusManaFromTappedLand'),
      mode: z.enum(['sameTypeLandProduced', 'anyColor', 'fixedMana']),
      recipient: z.enum(['you', 'thatPlayer']),
      mana: ManaCostSchema.optional(),
      alsoDamagePlayer: z.int().min(1).max(10).optional(),
      damageSource: z.enum(['self', 'tappedLand']).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'cardName']).optional(),
    }),
    render: (effect, ctx) => {
      const who = effect.recipient === 'thatPlayer' ? 'that player adds' : 'add';
      const manaPhrase =
        effect.mode === 'sameTypeLandProduced'
          ? `${who} one mana of any type that land produced`
          : effect.mode === 'anyColor'
            ? `${who} an additional one mana of any color`
            : `${who} ${effect.mana ? formatManaCost(effect.mana) : '{G}'}`;
      const base = `${cap(manaPhrase)}`;
      if (effect.alsoDamagePlayer === undefined) return `${base}.`;
      const dmgSrc =
        effect.damageSource === 'tappedLand' ? 'that land' : sourceNounLabel(effect.sourceNoun, ctx.cardName);
      return `${base}, and ${dmgSrc} deals ${String(effect.alsoDamagePlayer)} damage to that player.`;
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Event-quantity scaling actions using retained damage/life/discard/counter/spell-MV/power amounts. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggeringEventScalingAction'),
      mode: z.enum([
        'putCountersEqualToEventAmountOnSelf',
        'putCountersEqualToEventAmountOnEachControlledCreature',
        'drawEqualToEventAmount',
        'exileTopPlayThisTurnEqualToEventAmount',
        'gainLifeEqualToEventAmount',
        'dealDamageEqualToEventAmount',
        'pumpSelfEqualToTriggeringSpellMv',
        'pumpTriggeringCreaturePerControlledSubtype',
        'pumpTriggeringCreaturePerControlledCreatures',
        'pumpSelfEqualToGreatestOtherPower',
        'triggeringCreatureDealsPowerDamage',
        'eachOpponentLosesLifeEqualToAttackers',
        'putCountersEqualToSelfPowerOnTarget',
        'millTargetEqualToSelfPower',
        'gainLifeAndDrainEqualToSagaMv',
        'putCountersEqualToTriggeringCreaturePowerOnSelf',
        'triggeringCreatureDealsPowerDamageToEachOpponent',
      ]),
      counter: CounterKindSchema.optional(),
      subtype: z.string().regex(SUBTYPE_PATTERN).optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      target: TargetSpecSchema.optional(),
      may: z.literal(true).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'cardName']).optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const counterName = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
      switch (effect.mode) {
        case 'putCountersEqualToEventAmountOnSelf':
          return `Put that many ${counterName} counters on ${src}.`;
        case 'putCountersEqualToEventAmountOnEachControlledCreature':
          return `${effect.may ? 'You may put' : 'Put'} that many ${counterName} counters on each creature you control.`;
        case 'drawEqualToEventAmount':
          return `${effect.may ? 'You may draw' : 'You draw'} that many cards.`;
        case 'exileTopPlayThisTurnEqualToEventAmount':
          return `${effect.may ? 'You may exile' : 'Exile'} that many cards from the top of your library. You may play those cards this turn.`;
        case 'gainLifeEqualToEventAmount':
          return 'You gain that much life.';
        case 'dealDamageEqualToEventAmount':
          return `${srcCap} deals that much damage to ${effect.target ? ctx.who(effect.target) : 'any target'}.`;
        case 'pumpSelfEqualToTriggeringSpellMv':
          return `${srcCap} gets +X/+X until end of turn, where X is that spell's mana value.`;
        case 'pumpTriggeringCreaturePerControlledSubtype':
          return `It gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 0)} until end of turn for each ${effect.subtype ?? 'Creature'} you control.`;
        case 'pumpTriggeringCreaturePerControlledCreatures':
          return 'It gets +X/+X until end of turn, where X is the number of creatures you control.';
        case 'pumpSelfEqualToGreatestOtherPower':
          return `${srcCap} gets +X/+X until end of turn, where X is the greatest power among other creatures you control.`;
        case 'triggeringCreatureDealsPowerDamage':
          return `That creature deals damage equal to its power to ${effect.target ? ctx.who(effect.target) : 'any target'}.`;
        case 'eachOpponentLosesLifeEqualToAttackers':
          return 'Each opponent loses life equal to the number of creatures attacking them.';
        case 'putCountersEqualToSelfPowerOnTarget':
          return `Put a number of ${counterName} counters equal to ${src}'s power on ${effect.target ? ctx.who(effect.target) : 'target creature'}.`;
        case 'millTargetEqualToSelfPower':
          return `${effect.target ? cap(ctx.who(effect.target)) : 'Target player'} mills cards equal to ${src}'s power.`;
        case 'gainLifeAndDrainEqualToSagaMv':
          return "Each opponent loses X life and you gain X life, where X is that Saga's mana value.";
        case 'putCountersEqualToTriggeringCreaturePowerOnSelf':
          return `Put ${counterName} counters on that creature equal to its power.`;
        case 'triggeringCreatureDealsPowerDamageToEachOpponent':
          return 'That creature deals damage equal to its power to each opponent.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'anyTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetOpponent',
        'targetPlayer',
        'targetPlayerOrPlaneswalker',
        'noTarget',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** General action acting on the retained triggering permanent (entering, attacking, dying, tapped, blocked, targeted). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggeringPermanentAction'),
      mode: z.enum([
        'putCounters',
        'putCounterOnItAndSelf',
        'putCounterAndGrantKeywordUntilEot',
        'destroy',
        'destroyUnlessControllerPays',
        'exile',
        'returnToHand',
        'untap',
        'tapAndFreeze',
        'pumpUntilEot',
        'pumpAndGrantKeywordsUntilEot',
        'grantKeywordsUntilEot',
        'explore',
        'putOnTopOfLibrary',
        'gainControlUntilNextTurn',
        'gainControlAtEndOfCombat',
        'dealDamage',
        'removeFromCombatAndUntap',
        'returnFromGraveyardToBattlefieldWithCounter',
        'transformIt',
      ]),
      amount: z.int().min(1).max(20).optional(),
      counter: CounterKindSchema.optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(3).optional(),
      cost: ManaCostSchema.optional(),
      may: z.literal(true).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'cardName']).optional(),
    }),
    render: (effect, ctx) => {
      const n = effect.amount ?? 1;
      const counterName = COUNTER_DECLARATIONS[effect.counter ?? 'plusOnePlusOne'].printName;
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      switch (effect.mode) {
        case 'putCounters':
          return `${effect.may ? 'You may put' : 'Put'} ${n === 1 ? withIndefiniteArticle(counterName) : numberWord(n)} ${n === 1 ? 'counter' : `${counterName} counters`} on that creature.`;
        case 'putCounterOnItAndSelf':
          return `Put ${withIndefiniteArticle(counterName)} counter on that creature and ${withIndefiniteArticle(counterName)} counter on ${src}.`;
        case 'putCounterAndGrantKeywordUntilEot': {
          const kw = effect.keywords?.[0] ? GRANTABLE_KEYWORD_PRINT_NAMES[effect.keywords[0]] : 'haste';
          return `Put ${withIndefiniteArticle(counterName)} counter on it. It gains ${kw} until end of turn.`;
        }
        case 'destroy':
          return 'Destroy that permanent.';
        case 'destroyUnlessControllerPays':
          return `Destroy that creature unless its controller pays ${effect.cost ? formatManaCost(effect.cost) : '{2}'}.`;
        case 'exile':
          return 'Exile it.';
        case 'returnToHand':
          return "Return that creature to its owner's hand.";
        case 'untap':
          return 'Untap it.';
        case 'tapAndFreeze':
          return "Tap that permanent. It doesn't untap during its controller's next untap step.";
        case 'pumpUntilEot':
          return `It gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)} until end of turn.`;
        case 'pumpAndGrantKeywordsUntilEot': {
          const kws = (effect.keywords ?? ['haste'])
            .map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k])
            .join(' and ');
          return `It gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 0)} and gains ${kws} until end of turn.`;
        }
        case 'grantKeywordsUntilEot': {
          const kws = (effect.keywords ?? ['trample'])
            .map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k])
            .join(' and ');
          return `It gains ${kws} until end of turn.`;
        }
        case 'explore':
          return 'It explores.';
        case 'putOnTopOfLibrary':
          return "Put that creature on top of its owner's library.";
        case 'gainControlUntilNextTurn':
          return 'Gain control of that permanent until the end of your next turn.';
        case 'gainControlAtEndOfCombat':
          return 'Gain control of that creature at end of combat.';
        case 'dealDamage':
          return `${srcCap} deals ${String(n)} damage to it.`;
        case 'removeFromCombatAndUntap':
          return `${effect.may ? 'You may untap' : 'Untap'} that creature and remove it from combat.`;
        case 'returnFromGraveyardToBattlefieldWithCounter':
          return `Return it to the battlefield under its owner's control with ${withIndefiniteArticle(counterName)} counter on it.`;
        case 'transformIt':
          return 'Transform it.';
      }
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 603.2 / GY trigger: return this card from your graveyard to hand or battlefield (optional mana/life cost). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnSelfFromGraveyardAction'),
      destination: z.enum(['hand', 'battlefield']),
      tappedAndAttacking: z.literal(true).optional(),
      withCounter: CounterKindSchema.optional(),
      payMana: ManaCostSchema.optional(),
      payLife: z.int().min(1).max(10).optional(),
      may: z.literal(true).optional(),
    }),
    render: (effect) => {
      const dest =
        effect.destination === 'hand'
          ? 'return this card from your graveyard to your hand.'
          : `return this card from your graveyard to the battlefield${effect.tappedAndAttacking ? ' tapped and attacking' : ''}${
              effect.withCounter
                ? ` with ${withIndefiniteArticle(COUNTER_DECLARATIONS[effect.withCounter].printName)} counter on it`
                : ''
            }.`;
      if (effect.payMana !== undefined) {
        return `You may pay ${formatManaCost(effect.payMana)}. If you do, ${dest}`;
      }
      if (effect.payLife !== undefined) {
        return `You may pay ${String(effect.payLife)} life. If you do, ${dest}`;
      }
      return effect.may ? `You may ${dest}` : cap(dest);
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Triggered player action (sheoldred drain, nekusar ping, poison, tax counter, land tap, hand-to-top, commander tax). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggeringPlayerEventAction'),
      mode: z.enum([
        'loseLife',
        'loseLifeAndYouGain',
        'mayDraw',
        'drawAdditional',
        'drawAdditionalThenDiscard',
        'dealDamage',
        'dealDamageUnlessControlsCommander',
        'addPoison',
        'tapAllLands',
        'counterUnlessPays',
        'counterUnlessPaysSelfPower',
        'loseLifeEqualToSpellMv',
        'addFixedMana',
        'youDrawAndLoseLife',
        'putCardFromHandOnTop',
        'youGainLifeUnlessPays',
        'creaturesDefendingPlayerControlsPumpUntilEot',
        'eachOpponentLosesLifeIfNotControlsCommander',
        'sacrificeFilteredPermanent',
        'gainLifeEqualToDamage',
      ]),
      amount: z.int().min(1).max(20).optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      cost: ManaCostSchema.optional(),
      mana: ManaCostSchema.optional(),
      permanentKind: z.enum(['artifact', 'nonbasicLand', 'monocoloredCreature', 'permanent']).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'cardName']).optional(),
      may: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const n = effect.amount ?? 1;
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      switch (effect.mode) {
        case 'loseLife':
          return `That player loses ${String(n)} life.`;
        case 'loseLifeAndYouGain':
          return `That player loses ${String(n)} life and you gain ${String(n)} life.`;
        case 'mayDraw':
          return `That player may draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}.`;
        case 'drawAdditional':
          return `That player draws ${n === 1 ? 'an additional card' : `${numberWord(n)} additional cards`}.`;
        case 'drawAdditionalThenDiscard':
          return 'That player draws an additional card, then discards a card.';
        case 'dealDamage':
          return `${srcCap} deals ${String(n)} damage to that player.`;
        case 'dealDamageUnlessControlsCommander':
          return `${srcCap} deals ${String(n)} damage to that player unless they control a commander.`;
        case 'addPoison':
          return `That player gets ${n === 1 ? 'a poison counter' : `${numberWord(n)} poison counters`}.`;
        case 'tapAllLands':
          return 'Tap all lands that player controls.';
        case 'counterUnlessPays':
          return `Counter that spell or ability unless its controller pays ${effect.cost ? formatManaCost(effect.cost) : '{1}'}.`;
        case 'counterUnlessPaysSelfPower':
          return "Draw a card unless that player pays {X}, where X is this creature's power.";
        case 'loseLifeEqualToSpellMv':
          return "That player loses life equal to that spell's mana value.";
        case 'addFixedMana':
          return `That player adds ${effect.mana ? formatManaCost(effect.mana) : '{G}'}.`;
        case 'youDrawAndLoseLife':
          return `You draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`} and you lose ${String(n)} life.`;
        case 'putCardFromHandOnTop':
          return 'That player puts a card from their hand on top of their library.';
        case 'youGainLifeUnlessPays':
          return `You gain ${String(n)} life unless that creature's controller pays ${effect.cost ? formatManaCost(effect.cost) : '{2}'}.`;
        case 'creaturesDefendingPlayerControlsPumpUntilEot':
          return `Creatures defending player controls get ${formatSigned(effect.power ?? -1)}/${formatSigned(effect.toughness ?? -1)} until end of turn.`;
        case 'eachOpponentLosesLifeIfNotControlsCommander':
          return `That player loses ${String(n)} life unless they control a commander.`;
        case 'sacrificeFilteredPermanent': {
          const lbl =
            effect.permanentKind === 'artifact'
              ? 'an artifact'
              : effect.permanentKind === 'nonbasicLand'
                ? 'a nonbasic land'
                : effect.permanentKind === 'monocoloredCreature'
                  ? 'a monocolored creature'
                  : 'a permanent';
          return `That player sacrifices ${lbl} of their choice.`;
        }
        case 'gainLifeEqualToDamage':
          return 'That player gains that much life.';
      }
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),

  /** General optional-cost / reflexive trigger action ("You may <cost>. If/When you do, <outcome>."). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('triggerOptionalCostAction'),
      cost: z.enum([
        'payMana',
        'payLife',
        'discardCard',
        'discardCardAtRandom',
        'discardHand',
        'sacrificeOtherCreatureOrArtifact',
        'returnSelfToHand',
        'none',
      ]),
      mana: ManaCostSchema.optional(),
      life: z.int().min(1).max(20).optional(),
      outcome: z.enum([
        'drawCards',
        'gainLife',
        'dealDamageAnyTarget',
        'dealDamageTargetCreatureAndGainLife',
        'putCounterOnSelf',
        'putCounterOnSelfAndDraw',
        'putCounterOnTargetAttackingAndGrantKeyword',
        'pumpSelfUntilEot',
        'selfGainKeywordUntilEot',
        'tapOrUntapTargetPermanent',
        'flickerTargetArtifactOrCreature',
        'lookTopTwoOneHandOneGy',
        'eachOpponentSacrificesCreature',
        'eachOpponentLosesLifeAndYouGain',
        'dealDamageEachNonColorCreature',
        'putLandFromHandOntoBattlefield',
        'returnTriggeringCardToHand',
        'returnTriggeringCreatureToBattlefieldUnderYourControl',
        'drawThenLoseLife',
        'transformSelf',
      ]),
      amount: z.int().min(1).max(20).optional(),
      power: z.int().min(-10).max(10).optional(),
      toughness: z.int().min(-10).max(10).optional(),
      keyword: GrantableKeywordSchema.optional(),
      color: ColorSchema.optional(),
      target: TargetSpecSchema.optional(),
      reflexiveWord: z.enum(['If', 'When']).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'cardName']).optional(),
      tapped: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const n = effect.amount ?? 1;
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const refWord = effect.reflexiveWord ?? 'If';
      let costText = '';
      switch (effect.cost) {
        case 'payMana':
          costText = `You may pay ${effect.mana ? formatManaCost(effect.mana) : '{1}'}`;
          break;
        case 'payLife':
          costText = `You may pay ${String(effect.life ?? 1)} life`;
          break;
        case 'discardCard':
          costText = 'You may discard a card';
          break;
        case 'discardCardAtRandom':
          costText = 'You may discard a card at random';
          break;
        case 'discardHand':
          costText = 'You may discard your hand';
          break;
        case 'sacrificeOtherCreatureOrArtifact':
          costText = 'You may sacrifice another creature or artifact';
          break;
        case 'returnSelfToHand':
          costText = `Return ${src} to its owner's hand`;
          break;
        case 'none':
          costText = '';
          break;
      }
      let outText: string;
      switch (effect.outcome) {
        case 'drawCards':
          outText = n === 1 ? 'draw a card.' : `draw ${numberWord(n)} cards.`;
          break;
        case 'gainLife':
          outText = `you gain ${String(n)} life.`;
          break;
        case 'dealDamageAnyTarget':
          outText = `${src} deals ${String(n)} damage to ${effect.target ? ctx.who(effect.target) : 'any target'}.`;
          break;
        case 'dealDamageTargetCreatureAndGainLife':
          outText = `${src} deals ${String(n)} damage to ${effect.target ? ctx.who(effect.target) : 'target creature'} and you gain ${String(n)} life.`;
          break;
        case 'putCounterOnSelf':
          outText = `put a +1/+1 counter on ${src}.`;
          break;
        case 'putCounterOnSelfAndDraw':
          outText = `put a +1/+1 counter on ${src} and draw a card.`;
          break;
        case 'putCounterOnTargetAttackingAndGrantKeyword':
          outText = `put a +1/+1 counter on ${effect.target ? ctx.who(effect.target) : 'target attacking creature'}. It gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword ?? 'trample']} until end of turn.`;
          break;
        case 'pumpSelfUntilEot':
          outText = `${src} gets ${formatSigned(effect.power ?? 1)}/${formatSigned(effect.toughness ?? 1)} until end of turn.`;
          break;
        case 'selfGainKeywordUntilEot':
          outText = `${src} gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword ?? 'firstStrike']} until end of turn.`;
          break;
        case 'tapOrUntapTargetPermanent':
          outText = `you may tap or untap ${effect.target ? ctx.who(effect.target) : 'target permanent'}.`;
          break;
        case 'flickerTargetArtifactOrCreature':
          outText = `exile ${effect.target ? ctx.who(effect.target) : 'target artifact or creature you control'}, then return it to the battlefield under its owner's control.`;
          break;
        case 'lookTopTwoOneHandOneGy':
          outText =
            'look at the top two cards of your library. Put one of them into your hand and the other into your graveyard.';
          break;
        case 'eachOpponentSacrificesCreature':
          outText = 'each other player sacrifices a creature of their choice.';
          break;
        case 'eachOpponentLosesLifeAndYouGain':
          outText = `each opponent loses ${String(n)} life and you gain ${String(n)} life.`;
          break;
        case 'dealDamageEachNonColorCreature':
          outText = `${srcCap} deals ${String(n)} damage to each non${COLOR_WORDS[effect.color ?? 'W']} creature.`;
          break;
        case 'putLandFromHandOntoBattlefield':
          outText = `you may put a land card from your hand onto the battlefield${effect.tapped ? ' tapped' : ''}.`;
          break;
        case 'returnTriggeringCardToHand':
          outText = 'return that card to your hand.';
          break;
        case 'returnTriggeringCreatureToBattlefieldUnderYourControl':
          outText = 'return that card to the battlefield under your control.';
          break;
        case 'drawThenLoseLife':
          outText = `you may draw ${n === 1 ? 'a card' : `${numberWord(n)} cards`}. If you do, you lose ${String(effect.life ?? n)} life.`;
          break;
        case 'transformSelf':
          outText = `transform ${src}.`;
          break;
      }
      if (costText === '') return cap(outText);
      return `${costText}. ${refWord} you do, ${outText}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'anyTarget',
        'targetCreature',
        'targetCreatureYouControl',
        'targetPermanent',
        'noTarget',
      ],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** CR 104.2b / 104.3b: triggered alternate win or loss ("you win the game" / "you lose the game"). */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('winOrLoseGameAction'),
      mode: z.enum(['youWin', 'youLose']),
    }),
    render: (effect) => (effect.mode === 'youWin' ? 'You win the game.' : 'You lose the game.'),
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Conditional / specialized step & event trigger resolution actions. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('conditionalStepOrEventAction'),
      mode: z.enum([
        'drawIfNoHandElseDamageSelf',
        'drawIfNoHandElseDiscard',
        'drawIfGreatestPowerElsePutCounter',
        'drawIfPowerAtLeast3ElseTwoCounters',
        'drawIfTriggeringHadCounterElsePutCounter',
        'drawIfAttackingElseEachOpponentLoses1',
        'exileTopPlayUntilNextExile',
        'exileTopTwoChooseOnePlayThisTurn',
        'revealTopIfCreaturePutOntoBattlefieldHasteSacEndStep',
        'revealTopIfCreaturePutCounter',
        'exileHandFaceDown',
        'untapAllCreaturesAndLands',
        'goadTargetControlledByTriggeringPlayer',
        'tapAndGoadTargetControlledByTriggeringPlayer',
        'putCounterAndDealCounterDamageToTriggeringPlayer',
        'addCounterAndDamageSelfOnNoCard',
        'gainLifeAndEnergy',
        'surveilThenIfPowerAtLeast4Draw',
        'bolster',
        'flipCoinLoseSacrificeSelf',
        'eachOpponentLosesLifeEqualToLifeLostThisTurn',
        'destroyAllArtifactsAndEnchantmentsNoRegen',
        'lifeTotalBecomesHalfStartingRoundedUp',
        'gainLifePerAttackingCreature',
        'sacrificeAnotherPermanent',
        'sacrificeLandAndDiscardHand',
        'sacrificeSelfAndLoseLife',
        'eachOpponentExilesTopCard',
        'loseLifeEqualToDamage',
        'putCounterOnSelfAndUntap',
        'loseLifeAndAddMana',
      ]),
      amount: z.int().min(1).max(20).optional(),
      counter: CounterKindSchema.optional(),
      mana: ManaCostSchema.optional(),
      target: TargetSpecSchema.optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'cardName']).optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const counterName = COUNTER_DECLARATIONS[effect.counter ?? 'quest'].printName;
      switch (effect.mode) {
        case 'drawIfNoHandElseDamageSelf':
          return `Draw a card if you have no cards in hand. Otherwise, ${src} deals ${String(effect.amount ?? 1)} damage to you.`;
        case 'drawIfNoHandElseDiscard':
          return 'Draw a card if you have no cards in hand. Otherwise, discard a card.';
        case 'drawIfGreatestPowerElsePutCounter':
          return 'Draw a card if you control a creature with the greatest power among creatures on the battlefield. Otherwise, put a +1/+1 counter on a creature you control.';
        case 'drawIfPowerAtLeast3ElseTwoCounters':
          return 'Draw a card if its power is 3 or greater. Otherwise, put two +1/+1 counters on it.';
        case 'drawIfTriggeringHadCounterElsePutCounter':
          return "Draw a card if that creature has a +1/+1 counter on it. If it doesn't, put a +1/+1 counter on it.";
        case 'drawIfAttackingElseEachOpponentLoses1':
          return 'Draw a card if it was attacking. Otherwise, each opponent loses 1 life.';
        case 'exileTopPlayUntilNextExile':
          return `Exile the top card of your library. You may play that card until you exile another card with ${src}.`;
        case 'exileTopTwoChooseOnePlayThisTurn':
          return 'Exile the top two cards of your library. Choose one of them. Until end of turn, you may play that card.';
        case 'revealTopIfCreaturePutOntoBattlefieldHasteSacEndStep':
          return 'Reveal the top card of your library. If it is a creature card, put it onto the battlefield. That creature gains haste until end of turn. Sacrifice it at the beginning of the next end step.';
        case 'revealTopIfCreaturePutCounter':
          return `You may look at the top card of your library. If it's a creature card, you may reveal it and put ${withIndefiniteArticle(counterName)} counter on ${src}.`;
        case 'exileHandFaceDown':
          return 'Exile all cards from your hand face down.';
        case 'untapAllCreaturesAndLands':
          return 'Untap all creatures and lands.';
        case 'goadTargetControlledByTriggeringPlayer':
          return `Goad ${effect.target ? ctx.who(effect.target) : 'target creature that player controls'}.`;
        case 'tapAndGoadTargetControlledByTriggeringPlayer':
          return `Tap ${effect.target ? ctx.who(effect.target) : 'target creature that player controls'} and goad it.`;
        case 'putCounterAndDealCounterDamageToTriggeringPlayer':
          return `Put ${withIndefiniteArticle(counterName)} counter on ${src}. Then ${src} deals damage equal to the number of ${counterName} counters on it to that player.`;
        case 'addCounterAndDamageSelfOnNoCard':
          return `Draw a card if you have no cards in hand. Otherwise, ${src} deals 1 damage to you.`;
        case 'gainLifeAndEnergy':
          return `You gain ${String(effect.amount ?? 1)} life and get {E}.`;
        case 'surveilThenIfPowerAtLeast4Draw':
          return "Surveil 1. If this creature's power is 4 or greater, instead draw a card.";
        case 'bolster':
          return `Bolster ${String(effect.amount ?? 1)}.`;
        case 'flipCoinLoseSacrificeSelf':
          return `Flip a coin. If you lose the flip, sacrifice ${src}.`;
        case 'eachOpponentLosesLifeEqualToLifeLostThisTurn':
          return 'Each opponent loses life equal to the life they lost this turn.';
        case 'destroyAllArtifactsAndEnchantmentsNoRegen':
          return "Destroy all artifacts and enchantments. They can't be regenerated.";
        case 'lifeTotalBecomesHalfStartingRoundedUp':
          return 'Your life total becomes half your starting life total, rounded up.';
        case 'gainLifePerAttackingCreature':
          return `You gain ${String(effect.amount ?? 1)} life for each attacking creature.`;
        case 'sacrificeAnotherPermanent':
          return 'Sacrifice another permanent.';
        case 'sacrificeLandAndDiscardHand':
          return 'Sacrifice a land and discard your hand.';
        case 'sacrificeSelfAndLoseLife':
          return `Sacrifice ${src} and you lose ${String(effect.amount ?? 1)} life.`;
        case 'eachOpponentExilesTopCard':
          return 'Each opponent exiles the top card of their library.';
        case 'loseLifeEqualToDamage':
          return 'You lose that much life.';
        case 'putCounterOnSelfAndUntap':
          return `Put a +1/+1 counter on ${src}. Untap it.`;
        case 'loseLifeAndAddMana':
          return `You lose ${String(effect.amount ?? 1)} life and add ${effect.mana ? formatManaCost(effect.mana) : '{B}'}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls', 'targetCreature', 'noTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  /** Triggered self-transform, exile-return-transformed, defender removal, or base-PT override until EOT. */
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('selfTransformOrStatChangeAction'),
      mode: z.enum([
        'transformSelf',
        'exileAndReturnTransformed',
        'loseDefenderAndGainKeywordUntilEot',
        'canAttackAsThoughNoDefenderUntilEot',
        'setBasePtAndGainKeywordsUntilEot',
      ]),
      power: z.int().min(0).max(20).optional(),
      toughness: z.int().min(0).max(20).optional(),
      keywords: z.array(GrantableKeywordSchema).min(1).max(3).optional(),
      sourceNoun: z.enum(['creature', 'artifact', 'enchantment', 'cardName']).optional(),
    }),
    render: (effect, ctx) => {
      const src = sourceNounLabel(effect.sourceNoun, ctx.cardName);
      const srcCap = cap(src);
      const kws = (effect.keywords ?? ['vigilance'])
        .map((k) => GRANTABLE_KEYWORD_PRINT_NAMES[k])
        .join(' and ');
      switch (effect.mode) {
        case 'transformSelf':
          return `Transform ${src}.`;
        case 'exileAndReturnTransformed':
          return `Exile ${src}, then return it to the battlefield transformed under its owner's control.`;
        case 'loseDefenderAndGainKeywordUntilEot':
          return `${srcCap} loses defender and gains ${kws} until end of turn.`;
        case 'canAttackAsThoughNoDefenderUntilEot':
          return `${srcCap} can attack this turn as though it didn't have defender.`;
        case 'setBasePtAndGainKeywordsUntilEot':
          return `Until end of turn, ${src}'s base power and toughness become ${String(effect.power ?? 6)}/${String(effect.toughness ?? 6)} and it gains ${kws}.`;
      }
    },
    rules: { generatableTargets: [], handAuthoredTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
