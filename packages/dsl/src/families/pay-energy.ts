import { z } from 'zod';
import { CounterKindSchema } from '../counters';
import { TargetSpecSchema } from '../targets';
import { formatPtDelta, numberWord, pluralize, withArticle } from '../text-util';
import { violation } from '../violations';
import {
  COLOR_WORDS,
  ColorSchema,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  GrantableKeywordSchema,
  KEYWORD_PRINT_NAMES,
  KeywordSchema,
} from '../vocabulary';
import { defineEffectKind } from './family';

function energySymbols(count: number): string {
  return count <= 5 ? '{E}'.repeat(count) : `${numberWord(count)} {E}`;
}

function energyReminder(count: number): string {
  if (count === 1) return ' (an energy counter)';
  return count <= 5 ? ` (${numberWord(count)} energy counters)` : ' (energy counters)';
}

function counterPhrase(counter: z.infer<typeof CounterKindSchema>, count: number): string {
  const printed =
    counter === 'plusOnePlusOne' ? '+1/+1' : counter === 'minusOneMinusOne' ? '-1/-1' : counter;
  return count === 1
    ? `${withArticle(printed)} counter`
    : `${numberWord(count)} ${pluralize(printed, count)} counters`;
}

const EnergyTokenSpecSchema = z.strictObject({
  name: z.string().min(1),
  power: z.int().min(0),
  toughness: z.int().min(0),
  colors: z.array(ColorSchema),
  subtypes: z.array(z.string().min(1)).min(1),
  keywords: z.array(KeywordSchema).optional(),
  artifact: z.literal(true).optional(),
});

function renderEnergyToken(token: z.infer<typeof EnergyTokenSpecSchema>): string {
  const colorText =
    token.colors.length === 0 ? 'colorless' : token.colors.map((c) => COLOR_WORDS[c]).join(' and ');
  const typeText = token.artifact === true ? 'artifact creature' : 'creature';
  const kws =
    token.keywords && token.keywords.length > 0
      ? ` with ${token.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`
      : '';
  return `a ${String(token.power)}/${String(token.toughness)} ${colorText} ${token.subtypes.join(' ')} ${typeText} token${kws}`;
}

const OptionalEnergyOutcomeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('drawAndLoseLife'),
    draw: z.int().min(1),
    life: z.int().min(1),
  }),
  z.strictObject({
    kind: z.literal('putCountersOnSelf'),
    counter: CounterKindSchema,
    count: z.int().min(1),
    printedPronoun: z.enum(['it', 'thisCreature']).optional(),
  }),
  z.strictObject({
    kind: z.literal('createToken'),
    token: EnergyTokenSpecSchema,
  }),
  z.strictObject({
    kind: z.literal('pumpSelf'),
    power: z.int(),
    toughness: z.int(),
    keyword: KeywordSchema.optional(),
    printedPronoun: z.enum(['it', 'thisCreature']).optional(),
  }),
  z.strictObject({
    kind: z.literal('grantKeywordTarget'),
    keyword: GrantableKeywordSchema,
  }),
  z.strictObject({
    kind: z.literal('cantBlockTarget'),
  }),
  z.strictObject({
    kind: z.literal('putCounterOnSelfAndTapTarget'),
    counter: CounterKindSchema,
    count: z.int().min(1),
  }),
  z.strictObject({
    kind: z.literal('untapCreaturesAndExtraCombat'),
  }),
]);

export const payEnergyFamily = [
  defineEffectKind({
    /**
     * CR 107.14 / CR 118.12: optional fixed energy payment ("you may pay {E}{E}. If you do, ..."),
     * sacrifice-unless-paid energy toll, variable energy payment for P/T or damage,
     * mana-value energy payment to gain control, or mandatory pay-or-bounce with fallback energy.
     */
    schema: z.strictObject({
      kind: z.literal('payEnergy'),
      mode: z.enum([
        'optional',
        'unlessSacrificeSelf',
        'anyAmountTargetStat',
        'anyAmountTargetDamage',
        'targetManaValueGainControl',
        'payOrBounceAndGetEnergy',
      ]),
      cost: z.int().min(1).optional(),
      onPay: OptionalEnergyOutcomeSchema.optional(),
      printedSourceReference: z.enum(['thisCreature', 'thisPermanent', 'thisArtifact']).optional(),
      target: TargetSpecSchema.optional(),
      powerPerEnergy: z.int().optional(),
      toughnessPerEnergy: z.int().optional(),
      grantEnergyFirst: z.int().min(1).optional(),
      fallbackEnergy: z.int().min(1).optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      if (effect.mode === 'optional') {
        const grantPrefix =
          effect.grantEnergyFirst === undefined
            ? ''
            : `you get ${energySymbols(effect.grantEnergyFirst)}${
                effect.printedReminder === true ? energyReminder(effect.grantEnergyFirst) : ''
              }, then `;
        const ifPhrase = effect.onPay?.kind === 'untapCreaturesAndExtraCombat' ? 'If you pay,' : 'If you do,';
        const pay = `${grantPrefix}you may pay ${energySymbols(effect.cost ?? 1)}. ${ifPhrase}`;
        if (effect.onPay?.kind === 'drawAndLoseLife') {
          const cards = effect.onPay.draw === 1 ? 'a card' : `${numberWord(effect.onPay.draw)} cards`;
          return `${pay} you draw ${cards} and you lose ${effect.onPay.life} life.`;
        }
        if (effect.onPay?.kind === 'putCountersOnSelf') {
          const pronoun = effect.onPay.printedPronoun === 'it' ? 'it' : 'this creature';
          return `${pay} put ${counterPhrase(effect.onPay.counter, effect.onPay.count)} on ${pronoun}.`;
        }
        if (effect.onPay?.kind === 'createToken') {
          return `${pay} create ${renderEnergyToken(effect.onPay.token)}.`;
        }
        if (effect.onPay?.kind === 'pumpSelf') {
          const pronoun = effect.onPay.printedPronoun === 'it' ? 'it' : 'this creature';
          const delta = formatPtDelta(effect.onPay.power, effect.onPay.toughness);
          const kw =
            effect.onPay.keyword === undefined
              ? ''
              : ` and gains ${KEYWORD_PRINT_NAMES[effect.onPay.keyword]}`;
          return `${pay} ${pronoun} gets ${delta}${kw} until end of turn.`;
        }
        if (effect.onPay?.kind === 'grantKeywordTarget') {
          const who = ctx.who(effect.target ?? { kind: 'targetCreature' });
          return `${pay} ${who} gains ${GRANTABLE_KEYWORD_PRINT_NAMES[effect.onPay.keyword]} until end of turn.`;
        }
        if (effect.onPay?.kind === 'cantBlockTarget') {
          const who = ctx.who(effect.target ?? { kind: 'targetCreature' });
          return `${pay} ${who} can't block this turn.`;
        }
        if (effect.onPay?.kind === 'putCounterOnSelfAndTapTarget') {
          const who = ctx.who(effect.target ?? { kind: 'targetCreatureDefendingPlayerControls' });
          return `${pay} put ${counterPhrase(effect.onPay.counter, effect.onPay.count)} on it and tap ${who}.`;
        }
        if (effect.onPay?.kind === 'untapCreaturesAndExtraCombat') {
          return `${pay} untap all creatures you control, and after this phase, there is an additional combat phase.`;
        }
        return `${pay} do nothing.`;
      }
      if (effect.mode === 'unlessSacrificeSelf') {
        const noun =
          effect.printedSourceReference === 'thisArtifact'
            ? 'this artifact'
            : effect.printedSourceReference === 'thisPermanent'
              ? 'this permanent'
              : 'this creature';
        return `Sacrifice ${noun} unless you pay ${energySymbols(effect.cost ?? 1)}.`;
      }
      if (effect.mode === 'payOrBounceAndGetEnergy') {
        const cost = effect.cost ?? 2;
        const rem = effect.printedReminder === true ? energyReminder(cost) : '';
        const fallback = effect.fallbackEnergy ?? 1;
        return `Pay ${energySymbols(cost)}${rem}. If you can't, return this creature to its owner's hand and you get ${energySymbols(fallback)}.`;
      }
      const grant =
        effect.grantEnergyFirst === undefined
          ? ''
          : ` You get ${energySymbols(effect.grantEnergyFirst)}${
              effect.printedReminder === true ? energyReminder(effect.grantEnergyFirst) : ''
            }, then`;
      const lead = effect.grantEnergyFirst === undefined ? ' You' : `${grant} you`;
      if (effect.mode === 'anyAmountTargetDamage') {
        return `Choose ${ctx.who(effect.target ?? { kind: 'targetCreature' })}.${lead} may pay any amount of {E}. ${ctx.cardName} deals that much damage to that creature.`;
      }
      if (effect.mode === 'targetManaValueGainControl') {
        return `Choose ${ctx.who(effect.target ?? { kind: 'targetPermanent' })}.${lead} may pay an amount of {E} equal to that permanent's mana value. If you do, gain control of it.`;
      }
      const delta = formatPtDelta(effect.powerPerEnergy ?? 0, effect.toughnessPerEnergy ?? 0);
      return `Choose ${ctx.who(effect.target ?? { kind: 'targetCreature' })}.${lead} may pay any amount of {E}. The creature gets ${delta} until end of turn for each {E} paid this way.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'targetCreature',
        'targetPermanent',
        'targetCreatureDefendingPlayerControls',
      ],
      checkParams: (effect, path) => {
        if (effect.mode === 'optional' && (effect.cost === undefined || effect.onPay === undefined)) {
          return [
            violation(
              'EFFECT_CONDITION_INVALID',
              path,
              'payEnergy optional mode requires cost and onPay',
            ),
          ];
        }
        if (effect.mode === 'unlessSacrificeSelf' && effect.cost === undefined) {
          return [
            violation(
              'EFFECT_CONDITION_INVALID',
              path,
              'payEnergy unlessSacrificeSelf mode requires cost',
            ),
          ];
        }
        if (
          effect.mode === 'anyAmountTargetStat' &&
          (effect.target === undefined ||
            effect.powerPerEnergy === undefined ||
            effect.toughnessPerEnergy === undefined)
        ) {
          return [
            violation(
              'EFFECT_CONDITION_INVALID',
              path,
              'payEnergy anyAmountTargetStat mode requires target, powerPerEnergy, and toughnessPerEnergy',
            ),
          ];
        }
        if (effect.mode === 'anyAmountTargetDamage' && effect.target === undefined) {
          return [
            violation(
              'EFFECT_CONDITION_INVALID',
              path,
              'payEnergy anyAmountTargetDamage mode requires target',
            ),
          ];
        }
        if (effect.mode === 'targetManaValueGainControl' && effect.target === undefined) {
          return [
            violation(
              'EFFECT_CONDITION_INVALID',
              path,
              'payEnergy targetManaValueGainControl mode requires target',
            ),
          ];
        }
        if (
          effect.mode === 'payOrBounceAndGetEnergy' &&
          (effect.cost === undefined || effect.fallbackEnergy === undefined)
        ) {
          return [
            violation(
              'EFFECT_CONDITION_INVALID',
              path,
              'payEnergy payOrBounceAndGetEnergy mode requires cost and fallbackEnergy',
            ),
          ];
        }
        return [];
      },
    },
    capability: { harmfulness: 'harmful', targetScoring: 'pump' },
    listings: { targetCount: true },
  }),
] as const;
