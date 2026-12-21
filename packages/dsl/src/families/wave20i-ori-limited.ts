import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { ConditionSchema } from '../condition';
import { COUNTER_DECLARATIONS, CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { articleForWord, numberWord } from '../text-util';
import { ManaColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

/**
 * General, CR-faithful effect primitives unlocked for ORI Limited coverage.
 * Every effect is parameterized over general Magic mechanics with zero card-name hardcoding.
 */
export const wave20iOriLimitedFamily = [
  defineEffectKind({
    /** CR 614.1c: until end of turn, if a creature would enter and it wasn't cast, exile it instead. */
    schema: z.strictObject({
      kind: z.literal('exileUncastEnteringCreaturesUntilEndOfTurn'),
    }),
    render: () => "Until end of turn, if a creature would enter and it wasn't cast, exile it instead.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.13: target opponent mills N cards; if two nonland cards sharing a color were milled, repeat. */
    schema: z.strictObject({
      kind: z.literal('millCardsRepeatIfNonlandShareColor'),
      target: TargetSpecSchema,
      count: z.int().min(2).max(10),
    }),
    render: (effect, ctx) =>
      `${ctx.who(effect.target)[0]!.toUpperCase()}${ctx.who(effect.target).slice(1)} mills ${numberWord(effect.count)} cards. If two nonland cards that share a color were milled this way, repeat this process.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent', 'targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal top N cards of target opponent's library; may cast up to K matching spells free; rest to graveyard. */
    schema: z.strictObject({
      kind: z.literal('revealOpponentTopCastSpellsFree'),
      target: TargetSpecSchema,
      count: z.int().min(1).max(20),
      castCount: z.int().min(1).max(5),
      castCountIfSpellMastery: z.int().min(2).max(5).optional(),
      cardTypes: z
        .array(z.enum(['instant', 'sorcery']))
        .min(1)
        .max(2),
    }),
    render: (effect, ctx) => {
      const target = `${ctx.who(effect.target)[0]!.toUpperCase()}${ctx.who(effect.target).slice(1)}`;
      const typePhrase = effect.cardTypes.join(' or ');
      const masteryTypePhrase = effect.cardTypes.join(' and/or ');
      const base = `${target} reveals the top ${numberWord(effect.count)} cards of their library. You may cast ${effect.castCount === 1 ? `${articleForWord(typePhrase)} ${typePhrase} spell` : `up to ${numberWord(effect.castCount)} ${masteryTypePhrase} spells`} from among them without paying its mana cost. Then that player puts the rest into their graveyard.`;
      if (effect.castCountIfSpellMastery === undefined) return base;
      return `${base}\nSpell mastery — If there are two or more instant and/or sorcery cards in your graveyard, you may cast up to ${numberWord(effect.castCountIfSpellMastery)} ${masteryTypePhrase} spells from among the revealed cards instead of ${numberWord(effect.castCount)}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal top X cards; put all land cards onto battlefield tapped, rest bottom random; optional spell mastery untap. */
    schema: z.strictObject({
      kind: z.literal('revealTopXPutLandsOntoBattlefieldTapped'),
      untapIfSpellMastery: z.literal(true).optional(),
    }),
    render: (effect) => {
      const base =
        'Reveal the top X cards of your library. Put all land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order.';
      if (effect.untapIfSpellMastery !== true) return base;
      return `${base}\nSpell mastery — If there are two or more instant and/or sorcery cards in your graveyard, untap those lands.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal top N cards; may put up to K matching cards into hand (or M with spell mastery); rest to graveyard. */
    schema: z.strictObject({
      kind: z.literal('revealTopToHandRestGraveyard'),
      count: z.int().min(1).max(10),
      filter: CardFilterSchema,
      take: z.int().min(1).max(5),
      takeIfSpellMastery: z.int().min(2).max(5).optional(),
    }),
    render: (effect) => {
      const noun = effect.filter.cardTypes?.length === 1 ? effect.filter.cardTypes[0]! : 'matching';
      const base = `Reveal the top ${numberWord(effect.count)} cards of your library. You may put ${effect.take === 1 ? `${articleForWord(noun)} ${noun} card` : `up to ${numberWord(effect.take)} ${noun} cards`} from among them into your hand. Put the rest into your graveyard.`;
      if (effect.takeIfSpellMastery === undefined) return base;
      return `${base}\nSpell mastery — If there are two or more instant and/or sorcery cards in your graveyard, put up to ${numberWord(effect.takeIfSpellMastery)} ${noun} cards from among the revealed cards into your hand instead of ${numberWord(effect.take)}.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target opponent reveals hand; you may choose a matching card to discard, else they discard fallbackCount cards. */
    schema: z.strictObject({
      kind: z.literal('revealHandMayChooseCardDiscardElseDiscard'),
      target: TargetSpecSchema,
      filter: CardFilterSchema,
      fallbackCount: z.int().min(1).max(5),
    }),
    render: (effect, ctx) => {
      const target = `${ctx.who(effect.target)[0]!.toUpperCase()}${ctx.who(effect.target).slice(1)}`;
      const noun = effect.filter.excludeCardTypes?.includes('land') ? 'nonland card' : 'card';
      return `${target} reveals their hand. You may choose ${articleForWord(noun)} ${noun} from it. If you do, that player discards that card. If you don't, that player discards ${numberWord(effect.fallbackCount)} cards.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetOpponent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Each opponent who doesn't control a permanent of `subtype` loses `amount` life. */
    schema: z.strictObject({
      kind: z.literal('eachOpponentWithoutSubtypeLosesLife'),
      subtype: z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/u),
      amount: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Each opponent who doesn't control ${articleForWord(effect.subtype)} ${effect.subtype} loses ${effect.amount} life.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Target creature you control deals damage equal to its power to each other creature and each opponent. */
    schema: z.strictObject({
      kind: z.literal('targetCreatureDealsPowerDamageToEachOtherCreatureAndEachOpponent'),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) =>
      `${ctx.who(effect.target)[0]!.toUpperCase()}${ctx.who(effect.target).slice(1)} deals damage equal to its power to each other creature and each opponent.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Create a token copy of the triggering creature with haste; exile it at the beginning of the next end step. */
    schema: z.strictObject({
      kind: z.literal('createTokenCopyOfTriggeringCreatureHasteExileEndStep'),
    }),
    render: () =>
      "Create a token that's a copy of that creature. That token gains haste. Exile it at the beginning of the next end step.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 615: prevent all combat damage that would be dealt this turn by creatures with power maxPower or less. */
    schema: z.strictObject({
      kind: z.literal('preventCombatDamageByFilterThisTurn'),
      maxPower: z.int().min(0).max(20),
    }),
    render: (effect) =>
      `Prevent all combat damage that would be dealt this turn by creatures with power ${effect.maxPower} or less.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Each player shuffles hand and all owned permanents into library, draws that many, and may put any number of lands onto battlefield. */
    schema: z.strictObject({
      kind: z.literal('shuffleHandAndOwnedPermanentsDrawPutLands'),
    }),
    render: () =>
      'Each player shuffles all cards from their hand and all permanents they own into their library, then draws that many cards. Each player may put any number of land cards from their hand onto the battlefield.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Reveal top card of your library (optionally after scrying N); if creature card, draw cards equal to its power and gain life equal to its toughness. */
    schema: z.strictObject({
      kind: z.literal('revealTopIfCreatureDrawPowerGainToughness'),
      scryCount: z.int().min(1).max(10).optional(),
    }),
    render: (effect) =>
      effect.scryCount === undefined
        ? "Reveal the top card of your library. If it's a creature card, you draw cards equal to its power and you gain life equal to its toughness."
        : `Scry ${String(effect.scryCount)}, then reveal the top card of your library. If it's a creature card, you draw cards equal to its power and you gain life equal to its toughness.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 202.3: return all nonland permanents with mana value X or less to their owners' hands. */
    schema: z.strictObject({
      kind: z.literal('returnNonlandPermanentsManaValueChosenXOrLess'),
    }),
    render: () => "Return all nonland permanents with mana value X or less to their owners' hands.",
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Deal damage to each opponent; each player dealt damage this way gets an upkeep-damage emblem. */
    schema: z.strictObject({
      kind: z.literal('dealDamageToEachOpponentAndGiveUpkeepDamageEmblem'),
      damage: z.int().min(1).max(20),
      emblemDamage: z.int().min(1).max(20),
      printedSourceReference: z.literal('cardNameBeforeComma').optional(),
    }),
    render: (effect, ctx) => {
      const subject =
        effect.printedSourceReference === 'cardNameBeforeComma' ? ctx.cardName.split(',')[0]! : ctx.cardName;
      return `${subject} deals ${effect.damage} damage to each opponent. Each player dealt damage this way gets an emblem with "At the beginning of your upkeep, this emblem deals ${effect.emblemDamage} damage to you."`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 603.7: schedule a delayed trigger returning the dying creature to the battlefield under your control at next end step. */
    schema: z.strictObject({
      kind: z.literal('returnTriggeringCreatureAtNextEndStep'),
    }),
    render: () => 'Return it to the battlefield under your control at the beginning of the next end step.',
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 701.15: optionally gated by condition, regenerate each other creature you control. */
    schema: z.strictObject({
      kind: z.literal('regenerateAllOtherControlledCreatures'),
      onlyIf: z
        .strictObject({
          condition: ConditionSchema,
          abilityWord: z.string().min(1).optional(),
          printedAlso: z.literal(true).optional(),
        })
        .optional(),
    }),
    render: (effect, ctx) => {
      if (effect.onlyIf === undefined) return 'Regenerate each other creature you control.';
      const prefix = effect.onlyIf.abilityWord ? `${effect.onlyIf.abilityWord} — ` : '';
      const also = effect.onlyIf.printedAlso === true ? 'also ' : '';
      return `${prefix}If ${ctx.conditionPhrase(effect.onlyIf.condition)}, ${also}regenerate each other creature you control.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Triggering creature gets +P/+T until end of turn for each other creature you control. */
    schema: z.strictObject({
      kind: z.literal('pumpTriggeringCreaturePerOtherControlledCreature'),
      powerPer: z.int().min(1).max(5),
      toughnessPer: z.int().min(1).max(5),
    }),
    render: (effect) =>
      `It gets +${effect.powerPer}/+${effect.toughnessPer} until end of turn for each other creature you control.`,
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 702.112: if the target creature is renowned, untap it. */
    schema: z.strictObject({
      kind: z.literal('untapTargetIfRenowned'),
      target: TargetSpecSchema,
    }),
    render: () => "If it's renowned, untap it.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['thatCreature', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Add mana of `produces` for each counter of `counter` removed as part of activating this ability. */
    schema: z.strictObject({
      kind: z.literal('addManaPerRemovedCounter'),
      produces: z.array(ManaColorSchema).min(1).max(6),
      counter: CounterKindSchema,
    }),
    render: (effect) => {
      const sym = `{${effect.produces[0]!}}`;
      const counterName = COUNTER_DECLARATIONS[effect.counter].printName;
      return `Add ${sym} for each ${counterName} counter removed this way.`;
    },
    rules: { generatableTargets: [], checkParams: () => [] },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** CR 603.7: watch the target creature this turn; whenever a creature dealt damage by it dies this turn, its controller loses life. */
    schema: z.strictObject({
      kind: z.literal('watchTargetCreatureDamageDiesControllerLosesLife'),
      target: TargetSpecSchema,
      lifeLoss: z.int().min(1).max(20),
    }),
    render: (effect) =>
      `Whenever a creature dealt damage by that creature dies this turn, its controller loses ${effect.lifeLoss} life.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['thatCreature', 'targetCreatureYouControl', 'targetCreature'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
