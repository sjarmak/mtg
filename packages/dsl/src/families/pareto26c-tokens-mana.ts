/**
 * Pareto 26C — General, CR-faithful token creation & mana dork effect families:
 * - Conditional bonus mana (Leafkin Druid, Ilysian Caryatid, Incubation Druid, Tower Worker)
 * - Multi-different-color mana (Firemind Vessel)
 * - Land copy of nontoken artifact with MV X (The Mycosynth Gardens)
 * - Role Aura tokens (CR 111.10s: Witch's Mark, Monstrous Rage, Charmed Clothier, Redtooth Genealogist)
 * - Asymmetric optional rummage (Witch's Mark)
 * - Incubate (CR 701.53) & Endure (CR 701.63)
 * - Predefined Lander / Mutagen / Junk artifact tokens (CR 111.10)
 * - Taxed token creation (Kazuul, Tyrant of the Cliffs; Smothering Tithe)
 * - Ownership reset (Trostani Discordant)
 * - Counter-seeded creature tokens (Fractals: Wild Hypothesis, Fractal Summoning)
 * - Delayed dies-this-turn token creation (Make Your Mark, Otherworldly Outburst, Blessed Defiance, Skeletonize)
 */
import { z } from 'zod';
import { AmountSchema, isLiteralAmount } from '../amount';
import { ConditionSchema, type Condition } from '../condition';
import { formatManaCost, ManaCostSchema } from '../mana';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import {
  COLOR_WORDS,
  COLORS,
  ColorSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
  ManaColorSchema,
  SUBTYPE_PATTERN,
} from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

export const Pareto26cTokenProfileSchema = z.strictObject({
  power: z.int().min(0).max(20),
  toughness: z.int().min(0).max(20),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().regex(SUBTYPE_PATTERN)).min(1).max(3),
  keywords: z.array(KeywordSchema).max(3),
  artifact: z.literal(true).optional(),
  tapped: z.literal(true).optional(),
  regenerateCost: ManaCostSchema.optional(),
});

export type Pareto26cTokenProfile = z.infer<typeof Pareto26cTokenProfileSchema>;

function renderColorWords(colors: readonly z.infer<typeof ColorSchema>[]): string {
  if (colors.length === 0) return 'colorless';
  if (colors.length === 1) return COLOR_WORDS[colors[0]!];
  if (colors.length === 2) return `${COLOR_WORDS[colors[0]!]} and ${COLOR_WORDS[colors[1]!]}`;
  const head = colors.slice(0, -1).map((c) => COLOR_WORDS[c]);
  return `${head.join(', ')}, and ${COLOR_WORDS[colors.at(-1)!]}`;
}

function renderProfileToken(spec: Pareto26cTokenProfile, count: number): string {
  const qty =
    count === 1
      ? spec.power === 8 || spec.power === 11 || spec.power === 18
        ? 'an'
        : 'a'
      : numberWord(count);
  const noun = count === 1 ? 'token' : 'tokens';
  const tapped = spec.tapped === true ? 'tapped ' : '';
  const artifact = spec.artifact === true ? 'artifact ' : '';
  const kw =
    spec.keywords.length === 0
      ? ''
      : ` with ${spec.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`;
  const regen =
    spec.regenerateCost !== undefined
      ? `${spec.keywords.length === 0 ? ' with' : ' and'} "${formatManaCost(spec.regenerateCost)}: Regenerate this token."`
      : '';
  return `${qty} ${tapped}${String(spec.power)}/${String(spec.toughness)} ${renderColorWords(spec.colors)} ${spec.subtypes.join(' ')} ${artifact}creature ${noun}${kw}${regen}`;
}

function renderManaAdd(produces: readonly z.infer<typeof ManaColorSchema>[], amount: number): string {
  if (produces.length === 1) {
    return `{${produces[0]!}}`.repeat(amount);
  }
  if (produces.length === COLORS.length && COLORS.every((c) => produces.includes(c))) {
    return amount === 1 ? 'one mana of any color' : `${numberWord(amount)} mana of any one color`;
  }
  return produces.map((c) => `{${c}}`).join(' or ');
}

function renderSimpleCondition(condition: Condition): string {
  switch (condition.kind) {
    case 'countComparison':
      if (
        condition.count.kind === 'filteredCount' &&
        condition.count.zone === 'battlefield' &&
        condition.count.whose === 'you' &&
        condition.count.filter.cardTypes?.length === 1 &&
        condition.count.filter.cardTypes[0] === 'creature' &&
        condition.comparison === 'GE'
      ) {
        return `you control ${numberWord(condition.threshold)} or more creatures`;
      }
      return 'that condition is met';
    case 'controlsCreaturePowerAtLeast':
      return `you control a creature with power ${String(condition.power)} or greater`;
    case 'selfCounterCountAtLeast':
      return condition.atLeast === 1 && condition.counter === 'plusOnePlusOne'
        ? 'this creature has a +1/+1 counter on it'
        : `this permanent has ${numberWord(condition.atLeast)} or more ${condition.counter} counters on it`;
    case 'controlsNamedPermanents':
      return `you control creatures named ${condition.names.join(' and ')}`;
    case 'playedLandThisTurn':
      return 'you played a land this turn';
    default:
      return 'that condition is met';
  }
}

export const ROLE_TOKEN_KINDS = ['wicked', 'monster', 'royal', 'sorcerer', 'youngHero', 'cursed'] as const;
export type RoleTokenKind = (typeof ROLE_TOKEN_KINDS)[number];

export const ROLE_TOKEN_DISPLAY: Readonly<
  Record<RoleTokenKind, { readonly name: string; readonly reminder: string }>
> = {
  wicked: {
    name: 'Wicked',
    reminder:
      '(If you control another Role on it, put that one into the graveyard. Enchanted creature gets +1/+1. When this token is put into a graveyard, each opponent loses 1 life.)',
  },
  monster: {
    name: 'Monster',
    reminder:
      '(If you control another Role on it, put that one into the graveyard. Enchanted creature gets +1/+1 and has trample.)',
  },
  royal: {
    name: 'Royal',
    reminder:
      '(If you control another Role on it, put that one into the graveyard. Enchanted creature gets +1/+1 and has ward {1}.)',
  },
  sorcerer: {
    name: 'Sorcerer',
    reminder:
      '(If you control another Role on it, put that one into the graveyard. Enchanted creature gets +1/+1 and has "Whenever this creature attacks, scry 1.")',
  },
  youngHero: {
    name: 'Young Hero',
    reminder:
      '(If you control another Role on it, put that one into the graveyard. Enchanted creature has "Whenever this creature attacks, if its toughness is 3 or less, put a +1/+1 counter on it.")',
  },
  cursed: {
    name: 'Cursed',
    reminder:
      '(If you control another Role on it, put that one into the graveyard. Enchanted creature is 1/1.)',
  },
};

export const EXTENDED_ARTIFACT_TOKEN_DISPLAY: Readonly<
  Record<'lander' | 'mutagen' | 'junk', { readonly name: string; readonly abilityText: string }>
> = {
  lander: {
    name: 'Lander',
    abilityText:
      '"{2}, {T}, Sacrifice this token: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle."',
  },
  mutagen: {
    name: 'Mutagen',
    abilityText:
      '"{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery."',
  },
  junk: {
    name: 'Junk',
    abilityText:
      '"{T}, Sacrifice this token: Exile the top card of your library. You may play that card this turn. Activate only as a sorcery."',
  },
};

export const pareto26cTokensManaFamily = [
  defineEffectKind({
    /**
     * Conditional upgraded mana ability: Leafkin Druid, Ilysian Caryatid, Incubation Druid,
     * Whisperer of the Wilds, Tower Worker.
     */
    schema: z.strictObject({
      kind: z.literal('addManaConditional'),
      baseProduces: z.array(ManaColorSchema).min(1).max(6),
      baseAmount: z.int().min(1).max(6),
      bonusProduces: z.array(ManaColorSchema).min(1).max(6),
      bonusAmount: z.int().min(1).max(6),
      condition: ConditionSchema,
      landCouldProduce: z.literal(true).optional(),
    }),
    render: (effect) => {
      if (effect.landCouldProduce === true) {
        return `Add one mana of any type that a land you control could produce. If ${renderSimpleCondition(effect.condition)}, add ${numberWord(effect.bonusAmount)} mana of that type instead.`;
      }
      return `Add ${renderManaAdd(effect.baseProduces, effect.baseAmount)}. If ${renderSimpleCondition(effect.condition)}, add ${renderManaAdd(effect.bonusProduces, effect.bonusAmount)} instead.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** CR 106: Firemind Vessel / Interplanar Beacon — "Add two mana of different colors." */
    schema: z.strictObject({
      kind: z.literal('addManaDifferentColors'),
      amount: z.int().min(2).max(5),
      spendRestriction: z.literal('planeswalkerSpells').optional(),
    }),
    render: (effect) =>
      effect.spendRestriction === 'planeswalkerSpells'
        ? `Add ${numberWord(effect.amount)} mana of different colors. Spend this mana only to cast planeswalker spells.`
        : `Add ${numberWord(effect.amount)} mana of different colors.`,
    rules: { generatableTargets: [], checkParams: noParams },
    listings: { mana: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'mana' },
  }),

  defineEffectKind({
    /** The Mycosynth Gardens: permanently become a copy of target nontoken artifact you control with MV X. */
    schema: z.strictObject({
      kind: z.literal('becomeCopyOfTargetNontokenArtifactMvX'),
      target: TargetSpecSchema,
    }),
    render: () => 'This land becomes a copy of target nontoken artifact you control with mana value X.',
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 111.10s: Create a Role Aura token attached to target/up-to-one-target/that creature. */
    schema: z.strictObject({
      kind: z.literal('createRoleToken'),
      role: z.enum(ROLE_TOKEN_KINDS),
      target: TargetSpecSchema,
      upToOne: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const info = ROLE_TOKEN_DISPLAY[effect.role];
      const who = effect.upToOne === true ? `up to one ${ctx.who(effect.target)}` : ctx.who(effect.target);
      const base = `Create a ${info.name} Role token attached to ${who}.`;
      return effect.printedReminder === true ? `${base} ${info.reminder}` : base;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl', 'thatCreature'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    /** Optional asymmetric rummage ("You may discard a card. If you do, draw two cards." — Witch's Mark). */
    schema: z.strictObject({
      kind: z.literal('mayDiscardDrawCards'),
      discardCount: z.int().min(1).max(4),
      drawCount: z.int().min(1).max(4),
    }),
    render: (effect) => {
      const disc = effect.discardCount === 1 ? 'a card' : `${numberWord(effect.discardCount)} cards`;
      const draw = effect.drawCount === 1 ? 'a card' : `${numberWord(effect.drawCount)} cards`;
      return `You may discard ${disc}. If you do, draw ${draw}.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 701.53: Incubate N / Incubate X (creates an Incubator token with N +1/+1 counters). */
    schema: z.strictObject({
      kind: z.literal('incubate'),
      count: z.union([z.int().min(1).max(20), z.literal('sourcePower'), z.literal('chosenX')]),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      if (effect.count === 'sourcePower') {
        const base = 'Incubate X, where X is its power.';
        return effect.printedReminder === true
          ? `${base} (Create an Incubator token with X +1/+1 counters on it and "{2}: Transform this token." It transforms into a 0/0 Phyrexian artifact creature.)`
          : base;
      }
      if (effect.count === 'chosenX') {
        const base = 'Incubate X.';
        return effect.printedReminder === true
          ? `${base} (Create an Incubator token with X +1/+1 counters on it and "{2}: Transform this token." It transforms into a 0/0 Phyrexian artifact creature.)`
          : base;
      }
      const base = `Incubate ${String(effect.count)}.`;
      const counters = effect.count === 1 ? 'a +1/+1 counter' : `${numberWord(effect.count)} +1/+1 counters`;
      return effect.printedReminder === true
        ? `${base} (Create an Incubator token with ${counters} on it and "{2}: Transform this token." It transforms into a 0/0 Phyrexian artifact creature.)`
        : base;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 701.63: Endure N — put N +1/+1 counters on this creature or create an N/N white Spirit creature token. */
    schema: z.strictObject({
      kind: z.literal('endure'),
      count: z.int().min(1).max(20),
      printedSubjectIt: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const base =
        effect.printedSubjectIt === true
          ? `It endures ${String(effect.count)}.`
          : `Endure ${String(effect.count)}.`;
      const counters = effect.count === 1 ? 'a +1/+1 counter' : `${numberWord(effect.count)} +1/+1 counters`;
      const article = effect.count === 8 || effect.count === 11 || effect.count === 18 ? 'an' : 'a';
      return effect.printedReminder === true
        ? `${base} (Put ${counters} on it or create ${article} ${String(effect.count)}/${String(effect.count)} white Spirit creature token.)`
        : base;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 111.10 predefined Lander, Mutagen, and Junk artifact tokens. */
    schema: z.strictObject({
      kind: z.literal('createPredefinedArtifactToken'),
      tokenKind: z.enum(['lander', 'mutagen', 'junk']),
      count: z.int().min(1).max(6),
      tapped: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const info = EXTENDED_ARTIFACT_TOKEN_DISPLAY[effect.tokenKind];
      const qty = effect.count === 1 ? 'a' : numberWord(effect.count);
      const noun = effect.count === 1 ? 'token' : 'tokens';
      const tapped = effect.tapped === true ? 'tapped ' : '';
      const base = `Create ${qty} ${tapped}${info.name} ${noun}.`;
      if (effect.printedReminder !== true) return base;
      const subject = effect.count === 1 ? "It's an artifact" : "They're artifacts";
      return `${base} (${subject} with ${info.abilityText})`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /**
     * Taxed token creation:
     * - Kazuul, Tyrant of the Cliffs: create a 3/3 red Ogre creature token unless that creature's controller pays {3}.
     * - Smothering Tithe: that player may pay {2}. If the player doesn't, you create a Treasure token.
     */
    schema: z.strictObject({
      kind: z.literal('createTokenUnlessControllerPays'),
      token: z.union([z.literal('Treasure'), Pareto26cTokenProfileSchema]),
      count: z.int().min(1).max(6),
      unlessMana: ManaCostSchema,
      whoPays: z.enum(['attackingCreatureController', 'triggeringOpponent']),
      printedYouCreate: z.literal(true).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const fee = formatManaCost(effect.unlessMana);
      const tokenText =
        effect.token === 'Treasure'
          ? effect.count === 1
            ? 'a Treasure token'
            : `${numberWord(effect.count)} Treasure tokens`
          : renderProfileToken(effect.token, effect.count);
      const reminder =
        effect.token === 'Treasure' && effect.printedReminder === true
          ? ' (It\'s an artifact with "{T}, Sacrifice this token: Add one mana of any color.")'
          : '';
      if (effect.whoPays === 'triggeringOpponent') {
        const subject = effect.printedYouCreate === true ? 'you create' : 'create';
        return `That player may pay ${fee}. If the player doesn't, ${subject} ${tokenText}.${reminder}`;
      }
      return `Create ${tokenText} unless that creature's controller pays ${fee}.${reminder}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** Create a creature token and immediately put N / X +1/+1 counters on it (Fractal tokens). */
    schema: z.strictObject({
      kind: z.literal('createTokenWithCounters'),
      token: Pareto26cTokenProfileSchema,
      counter: z.literal('plusOnePlusOne'),
      counterCount: AmountSchema,
    }),
    render: (effect) => {
      const counterText = isLiteralAmount(effect.counterCount)
        ? effect.counterCount === 1
          ? 'a +1/+1 counter'
          : `${numberWord(effect.counterCount)} +1/+1 counters`
        : 'X +1/+1 counters';
      return `Create ${renderProfileToken(effect.token, 1)}. Put ${counterText} on it.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    /** CR 603.7: When the previously targeted creature dies this turn, create N tokens (Make Your Mark, Otherworldly Outburst, Blessed Defiance, Skeletonize). */
    schema: z.strictObject({
      kind: z.literal('whenTargetDiesThisTurnCreateToken'),
      token: Pareto26cTokenProfileSchema,
      count: z.int().min(1).max(6),
      printedDamagedClause: z.literal(true).optional(),
    }),
    render: (effect) => {
      const head =
        effect.printedDamagedClause === true
          ? 'When a creature dealt damage this way dies this turn'
          : 'When that creature dies this turn';
      const tokenText = renderProfileToken(effect.token, effect.count);
      return `${head}, create ${tokenText}${tokenText.endsWith('."') ? '' : '.'}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
