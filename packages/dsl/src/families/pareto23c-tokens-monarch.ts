/**
 * Pareto 23C general CR-faithful effect families:
 * - The Monarch (CR 724): `becomeMonarch`, `exileUntilOpponentBecomesMonarch`,
 *   `monarchConditionalUpkeepToken`, `monarchConditionalDamage`
 * - Predefined Artifact Tokens & Team/Food Payoffs: `putCountersAndGrantKeywordTeam`,
 *   `optionalPayManaLookTopRevealCardToHandRestBottom`, `createFoodOrTreasureToken`,
 *   `createPredefinedTokenPerOpponent`
 */
import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord, withArticle } from '../text-util';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

const SimpleTokenProfileSchema = z.strictObject({
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(3),
});

function renderSimpleToken(spec: z.infer<typeof SimpleTokenProfileSchema>): string {
  const colorText =
    spec.colors.length === 0 ? 'colorless' : spec.colors.map((c) => COLOR_WORDS[c]).join(' and ');
  const keywordText =
    spec.keywords.length === 0
      ? ''
      : ` with ${spec.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`;
  return `a ${spec.power}/${spec.toughness} ${colorText} ${spec.subtypes.join(' ')} creature token${keywordText}`;
}

export const pareto23cTokensMonarchFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('becomeMonarch'),
    }),
    render: () => 'You become the monarch.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('exileUntilOpponentBecomesMonarch'),
      target: TargetSpecSchema,
    }),
    render: () => 'Exile target creature an opponent controls until an opponent becomes the monarch.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureOpponentControls'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'destroy' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCountersAndGrantKeywordTeam'),
      counter: z.literal('plusOnePlusOne'),
      count: z.int().min(1).max(10),
      keyword: GrantableKeywordSchema,
    }),
    render: (effect) => {
      const counterPhrase =
        effect.count === 1 ? 'a +1/+1 counter' : `${numberWord(effect.count)} +1/+1 counters`;
      return `Put ${counterPhrase} on each creature you control. Those creatures gain ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('optionalPayManaLookTopRevealCardToHandRestBottom'),
      manaCost: ManaCostSchema,
      lookCount: z.int().min(1).max(7),
      cardFilter: CardFilterSchema,
      printedCardNoun: z.string().min(1).max(40),
    }),
    render: (effect) =>
      `You may pay ${formatManaCost(effect.manaCost)}. If you do, look at the top ${numberWord(effect.lookCount)} cards of your library. You may reveal ${withArticle(effect.printedCardNoun)} card from among them and put it into your hand. Put the rest on the bottom of your library in any order.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createFoodOrTreasureToken'),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) =>
      effect.printedReminder === true
        ? 'Create a Food token or a Treasure token. (Food is an artifact with "{2}, {T}, Sacrifice this token: You gain 3 life." Treasure is an artifact with "{T}, Sacrifice this token: Add one mana of any color.")'
        : 'Create a Food token or a Treasure token.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('createPredefinedTokenPerOpponent'),
      tokenKind: z.enum(['Food', 'Treasure', 'Clue', 'Blood']),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const base = `Create a number of ${effect.tokenKind} tokens equal to the number of opponents you have.`;
      if (effect.printedReminder !== true) return base;
      const reminderByKind: Record<'Food' | 'Treasure' | 'Clue' | 'Blood', string> = {
        Food: '(They\'re artifacts with "{2}, {T}, Sacrifice this token: You gain 3 life.")',
        Treasure: '(They\'re artifacts with "{T}, Sacrifice this token: Add one mana of any color.")',
        Clue: '(They\'re artifacts with "{2}, Sacrifice this token: Draw a card.")',
        Blood: '(They\'re artifacts with "{1}, {T}, Discard a card, Sacrifice this token: Draw a card.")',
      };
      return `${base} ${reminderByKind[effect.tokenKind]}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('monarchConditionalUpkeepToken'),
      baseToken: SimpleTokenProfileSchema,
      monarchToken: SimpleTokenProfileSchema,
    }),
    render: (effect) =>
      `Create ${renderSimpleToken(effect.baseToken)}. If you're the monarch, create ${renderSimpleToken(effect.monarchToken)} instead.`,
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('monarchConditionalDamage'),
      baseAmount: z.int().min(1).max(20),
      monarchAmount: z.int().min(1).max(20),
      target: TargetSpecSchema,
      sourceNoun: z.enum(['enchantment', 'creature', 'artifact']).optional(),
    }),
    render: (effect, ctx) =>
      `This ${effect.sourceNoun ?? 'enchantment'} deals ${effect.baseAmount} damage to ${ctx.who(effect.target)}. If you're the monarch, it deals ${effect.monarchAmount} damage instead.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget', 'targetCreature', 'targetOpponent', 'targetPlayerOrPlaneswalker'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),
] as const;
