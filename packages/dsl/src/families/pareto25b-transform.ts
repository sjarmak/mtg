/**
 * Pareto 25B general CR-faithful effect family for transforming DFCs,
 * transforming Sagas, and Daybound/Nightbound Werewolves:
 * - `putCounterAndGrantKeywordToCreatureOrVehicle` (Tales of Master Seshiro)
 * - `eachPlayerGainsControlOfOwnedPermanents` (The Fall of Lord Konda)
 * - `putUpToOneTargetCardFromGraveyardOnTopOfLibrary` (Boseiju Reaches Skyward)
 * - `pumpTargetPerControlledTypesUntilEndOfTurn` (Michiko's Reign of Truth)
 * - `pumpAndGrantTwoKeywordsUntilEndOfTurn` (Reckless Stormseeker // Storm-Charged Slasher)
 * - `putCounterOnTargetThenTransformIfToughnessAtLeast` (Dormant Grove)
 * - `returnSelfTransformedFromGraveyard` (Skin Invasion, Edgar Charmed Groom)
 * - `dealDamageAndDamagedCreatureCantBlockThisTurn` (Ballista Watcher // Ballista Wielder)
 * - `millAndTransformIfMilledMatches` (Aberrant Researcher)
 */
import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { CardKindSchema, GRANTABLE_KEYWORD_PRINT_NAMES, GrantableKeywordSchema } from '../vocabulary';
import { defineEffectKind } from './family';

const noParams = () => [];

function signedStat(n: number): string {
  return n >= 0 ? `+${String(n)}` : String(n);
}

export const pareto25bTransformFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCounterAndGrantKeywordToCreatureOrVehicle'),
      count: z.int().min(1).max(4),
      keyword: GrantableKeywordSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const counters = effect.count === 1 ? 'a +1/+1 counter' : `${numberWord(effect.count)} +1/+1 counters`;
      return `Put ${counters} on target creature or Vehicle you control. It gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.keyword]} until end of turn.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPermanentYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'counters' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('eachPlayerGainsControlOfOwnedPermanents'),
    }),
    render: () => 'Each player gains control of all permanents they own.',
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putUpToOneTargetCardFromGraveyardOnTopOfLibrary'),
      cardType: CardKindSchema,
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `Put up to one target ${effect.cardType} card from your graveyard on top of your library.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCardInYourGraveyard'],
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpTargetPerControlledTypesUntilEndOfTurn'),
      power: z.int().min(0).max(5),
      toughness: z.int().min(0).max(5),
      cardTypes: z.array(CardKindSchema).min(1).max(3),
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const noun = effect.cardTypes.join(' and/or ');
      const subject =
        effect.target.kind === 'targetCreatureYouControl' ? 'Target creature you control' : 'Target creature';
      return `${subject} gets ${signedStat(effect.power)}/${signedStat(effect.toughness)} until end of turn for each ${noun} you control.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pumpAndGrantTwoKeywordsUntilEndOfTurn'),
      power: z.int().min(-10).max(10),
      toughness: z.int().min(-10).max(10),
      keywords: z.tuple([GrantableKeywordSchema, GrantableKeywordSchema]),
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const subject =
        effect.target.kind === 'targetCreatureYouControl' ? 'Target creature you control' : 'Target creature';
      const [first, second] = effect.keywords;
      return `${subject} gets ${signedStat(effect.power)}/${signedStat(effect.toughness)} and gains ${GRANTABLE_KEYWORD_PRINT_NAMES[first]} and ${GRANTABLE_KEYWORD_PRINT_NAMES[second]} until end of turn.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreature', 'targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'pump' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('putCounterOnTargetThenTransformIfToughnessAtLeast'),
      count: z.int().min(1).max(4),
      minToughness: z.int().min(1).max(20),
      printedSourceReference: z.enum(['thisEnchantment', 'thisCreature', 'thisArtifact']),
      target: TargetSpecSchema,
    }),
    render: (effect) => {
      const counters = effect.count === 1 ? 'a +1/+1 counter' : `${numberWord(effect.count)} +1/+1 counters`;
      const source =
        effect.printedSourceReference === 'thisEnchantment'
          ? 'this enchantment'
          : effect.printedSourceReference === 'thisArtifact'
            ? 'this artifact'
            : 'this creature';
      return `Put ${counters} on target creature you control. Then if that creature has toughness ${String(effect.minToughness)} or greater, transform ${source}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetCreatureYouControl'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'counters' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('returnSelfTransformedFromGraveyard'),
      printedSubject: z.enum(['thisCard', 'it']),
      underYourControl: z.literal(true).optional(),
    }),
    render: (effect) => {
      const subj = effect.printedSubject === 'thisCard' ? 'this card' : 'it';
      const control = effect.underYourControl === true ? 'under your control' : "under its owner's control";
      return `Return ${subj} to the battlefield transformed ${control}.`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('dealDamageAndDamagedCreatureCantBlockThisTurn'),
      amount: z.int().min(1).max(20),
      target: TargetSpecSchema,
    }),
    render: (effect) =>
      `This creature deals ${String(effect.amount)} damage to any target. A creature dealt damage this way can't block this turn.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['anyTarget'],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'damage' },
  }),

  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('millAndTransformIfMilledMatches'),
      count: z.int().min(1).max(10),
      cardTypes: z.array(CardKindSchema).min(1).max(3),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) => {
      const millPhrase = effect.count === 1 ? 'a card' : `${numberWord(effect.count)} cards`;
      const typePhrase = effect.cardTypes.join(' or ');
      const article = /^[aeiou]/u.test(typePhrase) ? 'an' : 'a';
      const rem =
        effect.printedReminder === true
          ? ` (To mill ${millPhrase}, put the top ${effect.count === 1 ? 'card' : `${numberWord(effect.count)} cards`} of your library into your graveyard.)`
          : '';
      return `Mill ${millPhrase}. If ${article} ${typePhrase} card was milled this way, transform this creature.${rem}`;
    },
    rules: { generatableTargets: [], checkParams: noParams },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
