/**
 * General CR-faithful effect family for Commander precon patterns (Elven Empire
 * & Plunder the Graves):
 * - Experience counters & graveyard mana-value threshold reanimation
 *   (`getExperienceCounters`, `returnTargetGraveyardCreatureByExperienceCounters` — Meren of Clan Nel Toth, CR 122.1)
 * - Beginning-of-combat `{X}{X}` payment & counter distribution
 *   (`payXXDistributeCountersAmongSubtype` — Numa, Joraga Chieftain)
 * - Mill + disjunctive graveyard return with fallback draw
 *   (`millThenReturnCardOrSubtypeFromGraveyardOrDraw` — Roots of Wisdom)
 * - Linked-exile death capture & turn-scoped single cast from linked exile
 *   (`exileTriggeringCardLinkedToSource`, `grantCastOneFromLinkedExileThisTurn` — Serpent's Soul-Jar)
 * - Mutual graveyard regrowth with chosen opponent
 *   (`returnTargetGraveyardCardAndChosenOpponentReturnsOne` — Skullwinder)
 * - Target-player graveyard card-type count draw & life loss
 *   (`drawAndLoseLifeEqualToTargetPlayerGraveyardCardType` — Corpse Augur)
 * - Mass X mill creating tapped tokens per milled card of a type
 *   (`eachPlayerMillsXCreateTokensPerMilledCardType` — Dread Summons)
 * - Linked permanent reanimation lifecycle (enter-link, death-exile+bounce, LTB-exile)
 *   (`returnTargetCreatureFromGraveyardLinkedToSource`,
 *    `exileTriggeringCardAndReturnSourceToOwnersHand`,
 *    `exileLinkedReanimatedCreature` — Diabolic Servitude)
 */
import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { englishPlural, numberWord, withArticle } from '../text-util';
import { CardKindSchema, COLOR_WORDS, ColorSchema, SUBTYPE_PATTERN } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

export const cmdElvenPlunderFamily = [
  // 1. Pay {X}{X}; distribute X counters among any number of target <Subtypes> (Numa, Joraga Chieftain).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('payXXDistributeCountersAmongSubtype'),
      counter: CounterKindSchema,
      subtype: z.string().regex(SUBTYPE_PATTERN),
    }),
    render: (effect) => {
      const label = effect.counter === 'plusOnePlusOne' ? '+1/+1' : effect.counter;
      return `You may pay {X}{X}. When you do, distribute X ${label} counters among any number of target ${englishPlural(effect.subtype)}.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 2. Mill N cards, then return a <cardType> card or <Subtype> card from your graveyard to your hand; if you can't, draw M (Roots of Wisdom).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('millThenReturnCardOrSubtypeFromGraveyardOrDraw'),
      millCount: z.int().min(1).max(20),
      cardType: CardKindSchema,
      subtype: z.string().regex(SUBTYPE_PATTERN),
      fallbackDraw: z.int().min(1).max(10),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const drawText = effect.fallbackDraw === 1 ? 'a card' : `${numberWord(effect.fallbackDraw)} cards`;
      const rem =
        effect.printedReminder === true
          ? ' (To mill a card, put the top card of your library into your graveyard.)'
          : '';
      return `Mill ${numberWord(effect.millCount)} ${effect.millCount === 1 ? 'card' : 'cards'}, then return ${withArticle(effect.cardType)} card or ${effect.subtype} card from your graveyard to your hand. If you can't, draw ${drawText}.${rem}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 3. Exile the triggering card from its graveyard and link it to this source permanent (Serpent's Soul-Jar).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTriggeringCardLinkedToSource'),
    }),
    render: () => 'Exile it.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 4. Until end of turn, you may cast one <cardType> spell from among cards exiled with this source permanent (Serpent's Soul-Jar).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('grantCastOneFromLinkedExileThisTurn'),
      cardType: z.enum(['creature', 'instant', 'sorcery', 'artifact', 'enchantment']),
      sourceNoun: z.enum(['artifact', 'enchantment', 'creature', 'permanent']).optional(),
    }),
    render: (effect) =>
      `Until end of turn, you may cast ${withArticle(effect.cardType)} spell from among cards exiled with this ${effect.sourceNoun ?? 'artifact'}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 5. CR 122.1: Controller gets N experience counters (Meren of Clan Nel Toth, etc.).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('getExperienceCounters'),
      count: z.int().min(1).max(10),
    }),
    render: (effect) =>
      `You get ${effect.count === 1 ? 'an experience counter' : `${numberWord(effect.count)} experience counters`}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 6. Choose target creature card in your graveyard; if MV <= experience counters return to battlefield, else to hand (Meren of Clan Nel Toth).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnTargetGraveyardCreatureByExperienceCounters'),
      target: TargetSpecSchema,
    }),
    render: () =>
      "Choose target creature card in your graveyard. If that card's mana value is less than or equal to the number of experience counters you have, return it to the battlefield. Otherwise, put it into your hand.",
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 7. Return target card from your graveyard to your hand, then choose an opponent; they return a card from their graveyard to their hand (Skullwinder).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnTargetGraveyardCardAndChosenOpponentReturnsOne'),
      target: TargetSpecSchema,
    }),
    render: () =>
      'Return target card from your graveyard to your hand, then choose an opponent. That player returns a card from their graveyard to their hand.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 8. Draw X cards and lose X life, where X is the number of <cardType> cards in target player's graveyard (Corpse Augur).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('drawAndLoseLifeEqualToTargetPlayerGraveyardCardType'),
      target: TargetSpecSchema,
      cardType: CardKindSchema,
    }),
    render: (effect) =>
      `You draw X cards and you lose X life, where X is the number of ${effect.cardType} cards in target player's graveyard.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 9. Each player mills X cards; for each <cardType> card put into a graveyard this way, create a [tapped] P/T color Subtypes creature token (Dread Summons).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachPlayerMillsXCreateTokensPerMilledCardType'),
      cardType: CardKindSchema,
      tokenName: z.string().min(1).max(40),
      power: z.int().min(0).max(20),
      toughness: z.int().min(0).max(20),
      color: ColorSchema,
      subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
      tapped: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const lead = effect.tapped === true ? 'a tapped' : 'a';
      const rem =
        effect.printedReminder === true
          ? ' (To mill a card, a player puts the top card of their library into their graveyard.)'
          : '';
      return `Each player mills X cards. For each ${effect.cardType} card put into a graveyard this way, you create ${lead} ${String(effect.power)}/${String(effect.toughness)} ${COLOR_WORDS[effect.color]} ${effect.subtypes.join(' ')} creature token.${rem}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 10. Return target creature card from your graveyard to the battlefield and link it to this source permanent (Diabolic Servitude).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnTargetCreatureFromGraveyardLinkedToSource'),
      target: TargetSpecSchema,
    }),
    render: () => 'Return target creature card from your graveyard to the battlefield.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 11. Exile the triggering card and return this source permanent to its owner's hand (Diabolic Servitude).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileTriggeringCardAndReturnSourceToOwnersHand'),
      sourceNoun: z.enum(['enchantment', 'artifact', 'creature', 'permanent']).optional(),
    }),
    render: (effect) => `Exile it and return this ${effect.sourceNoun ?? 'enchantment'} to its owner's hand.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  // 12. Exile the creature put onto the battlefield with this source permanent (Diabolic Servitude).
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileLinkedReanimatedCreature'),
      sourceNoun: z.enum(['enchantment', 'artifact', 'creature', 'permanent']).optional(),
    }),
    render: (effect) =>
      `Exile the creature put onto the battlefield with this ${effect.sourceNoun ?? 'enchantment'}.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
