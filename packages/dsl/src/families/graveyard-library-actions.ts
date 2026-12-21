import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { CardKindSchema, ColorSchema } from '../vocabulary';
import { defineEffectKind } from './family';

function positionWord(position: number): string {
  const words: Readonly<Record<number, string>> = {
    2: 'second',
    3: 'third',
    4: 'fourth',
    5: 'fifth',
    6: 'sixth',
    7: 'seventh',
  };
  return words[position] ?? `${String(position)}th`;
}

export const graveyardLibraryActionsFamily = [
  defineEffectKind({
    /**
     * Return all cards matching a graveyard predicate from your graveyard to your
     * hand (Dawn: creatures with power 2 or less; Shadow of the Grave: cycled or
     * discarded this turn).
     */
    schema: z.strictObject({
      kind: z.literal('returnMatchingGraveyardToHand'),
      mode: z.enum(['creaturesPowerAtMost', 'discardedThisTurn']),
      maxPower: z.int().min(0).max(20).optional(),
    }),
    render: (effect) =>
      effect.mode === 'discardedThisTurn'
        ? 'Return to your hand all cards in your graveyard that you cycled or discarded this turn.'
        : `Return all creature cards with power ${String(effect.maxPower ?? 2)} or less from your graveyard to your hand.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * CR 701.8 / 121.1: discard any number of cards from hand, then draw that many
     * cards (Chance).
     */
    schema: z.strictObject({
      kind: z.literal('discardAnyNumberThenDraw'),
    }),
    render: () => 'Discard any number of cards, then draw that many cards.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Look at the top card of your library; you may put it onto the battlefield if
     * it's a creature card, otherwise put it into your hand (Believe).
     */
    schema: z.strictObject({
      kind: z.literal('lookTopMayPutCreatureElseHand'),
    }),
    render: () =>
      "Look at the top card of your library. You may put it onto the battlefield if it's a creature card. If you don't, put it into your hand.",
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Exile top N card(s) of your library; until end of turn you may play/cast
     * them (optionally without paying mana costs, optionally capped by mana value,
     * optionally shuffling first; Oracle's Vault, Hazoret's Undying Fury).
     */
    schema: z.strictObject({
      kind: z.literal('exileTopPlayableUntilEndOfTurn'),
      count: z.int().min(1).max(10),
      withoutPayingManaCost: z.literal(true).optional(),
      maxManaValue: z.int().min(0).max(20).optional(),
      shuffleFirst: z.literal(true).optional(),
      nonlandOnly: z.literal(true).optional(),
    }),
    render: (effect) => {
      if (effect.shuffleFirst === true && effect.maxManaValue !== undefined) {
        return `Shuffle your library, then exile the top ${numberWord(effect.count)} cards. You may cast any number of spells with mana value ${String(effect.maxManaValue)} or less from among them without paying their mana costs.`;
      }
      const free = effect.withoutPayingManaCost === true ? ' without paying its mana cost' : '';
      if (effect.count === 1) {
        return `Exile the top card of your library. Until end of turn, you may play that card${free}.`;
      }
      return `Exile the top ${numberWord(effect.count)} cards of your library. Until end of turn, you may play those cards${free}.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Each player shuffles their graveyard into their library (Survive). */
    schema: z.strictObject({
      kind: z.literal('shuffleAllGraveyardsIntoLibraries'),
    }),
    render: () => 'Each player shuffles their graveyard into their library.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Return up to N target cards with cycling from your graveyard to your hand (Sacred Excavation). */
    schema: z.strictObject({
      kind: z.literal('returnUpToCyclingCardsFromGraveyard'),
      count: z.int().min(1).max(4),
    }),
    render: (effect) =>
      `Return up to ${numberWord(effect.count)} target cards with cycling from your graveyard to your hand.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Exile up to N target cards from a single graveyard (Scarab Feast). */
    schema: z.strictObject({
      kind: z.literal('exileUpToFromSingleGraveyard'),
      count: z.int().min(1).max(10),
    }),
    render: (effect) => `Exile up to ${numberWord(effect.count)} target cards from a single graveyard.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Draw N cards, then discard a card unless you return a land you control to its owner's hand (Tragic Lesson). */
    schema: z.strictObject({
      kind: z.literal('drawThenDiscardUnlessReturnLand'),
      drawCount: z.int().min(1).max(4),
    }),
    render: (effect) =>
      `Draw ${numberWord(effect.drawCount)} cards. Then discard a card unless you return a land you control to its owner's hand.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * Put a target spell or nonland permanent into its owner's library Nth from the
     * top (Commit: 2nd from top).
     */
    schema: z.strictObject({
      kind: z.literal('putOnLibraryFromTop'),
      target: TargetSpecSchema,
      positionFromTop: z.int().min(2).max(10),
      spellOrNonlandPermanent: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const subject =
        effect.spellOrNonlandPermanent === true
          ? 'target spell or nonland permanent'
          : ctx.who(effect.target);
      return `Put ${subject} into its owner's library ${positionWord(effect.positionFromTop)} from the top.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'targetPermanent'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * You may cast an instant or sorcery spell from your hand without paying its
     * mana cost (Wildfire Eternal).
     */
    schema: z.strictObject({
      kind: z.literal('castInstantOrSorceryFromHandFree'),
    }),
    render: () => 'You may cast an instant or sorcery spell from your hand without paying its mana cost.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /** Add {color} for each 1 life your opponents have lost this turn (Neheb, the Eternal). */
    schema: z.strictObject({
      kind: z.literal('addManaForOpponentLifeLostThisTurn'),
      color: ColorSchema,
    }),
    render: (effect) => `Add {${effect.color}} for each 1 life your opponents have lost this turn.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { mana: true },
  }),
  defineEffectKind({
    /**
     * Remove all counters of one kind from this enchantment; if none were removed,
     * put one on it and draw a card; otherwise add fixed mana (Bounty of the Luxa).
     */
    schema: z.strictObject({
      kind: z.literal('removeAllCountersOrPutAndDrawElseAddMana'),
      counter: CounterKindSchema,
      mana: ManaCostSchema,
    }),
    render: (effect) =>
      `Remove all ${effect.counter} counters from this enchantment. If no counters were removed this way, put a ${effect.counter} counter on this enchantment and draw a card. Otherwise, add ${formatManaCost(effect.mana)}.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
    listings: { mana: true },
  }),
  defineEffectKind({
    /**
     * Reveal the top N cards of your library; put up to one card of each of two
     * card types into your hand and the rest into your graveyard (Benefaction of Rhonas).
     */
    schema: z.strictObject({
      kind: z.literal('revealTopTakeTwoTypesToHandRestGraveyard'),
      count: z.int().min(1).max(10),
      firstType: CardKindSchema,
      secondType: CardKindSchema,
    }),
    render: (effect) =>
      `Reveal the top ${String(effect.count)} cards of your library. You may put a ${effect.firstType} card and/or an ${effect.secondType} card from among them into your hand. Put the rest into your graveyard.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),
  defineEffectKind({
    /**
     * Search your graveyard, hand, and/or library for a card with a specific name
     * and put it onto the battlefield, shuffling if the library was searched (Gate to the Afterlife).
     */
    schema: z.strictObject({
      kind: z.literal('searchZonesForNamedCardToBattlefield'),
      cardName: z.string().min(1),
    }),
    render: (effect) =>
      `Search your graveyard, hand, and/or library for a card named ${effect.cardName} and put it onto the battlefield. If you search your library this way, shuffle.`,
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),
] as const;
