import { z } from 'zod';
import { ConditionSchema } from '../condition';
import { ColorSchema, COLOR_WORDS, KeywordSchema, KEYWORD_PRINT_NAMES } from '../vocabulary';
import { defineEffectKind } from './family';

const TransformedBonusTokenSchema = z.strictObject({
  name: z.string().min(1),
  power: z.int().min(0),
  toughness: z.int().min(0),
  colors: z.array(ColorSchema).max(5),
  subtypes: z.array(z.string().min(1)).min(1),
  keywords: z.array(KeywordSchema).max(6),
});

export const exileAndReturnSelfTransformedFamily = [
  defineEffectKind({
    /**
     * CR 712.14 / Magic Origins flip-walker resolution: exile the source
     * permanent if it is still the battlefield incarnation, then return it to
     * the battlefield transformed under its owner's control.
     */
    schema: z.strictObject({
      kind: z.literal('exileAndReturnSelfTransformed'),
      printedPronoun: z.enum(['it', 'her', 'him']).optional(),
      printedSourceReference: z
        .enum([
          'cardNameBeforeComma',
          'thisSaga',
          'thisCreature',
          'thisArtifact',
          'thisEquipment',
          'thisEnchantment',
          'thisPermanent',
        ])
        .optional(),
      underYourControl: z.literal(true).optional(),
      onlyIf: z.strictObject({ condition: ConditionSchema }).optional(),
      ifYouDoCreateToken: TransformedBonusTokenSchema.optional(),
    }),
    render: (effect, ctx) => {
      const pronoun = effect.printedPronoun ?? 'it';
      const possessive = pronoun === 'her' ? 'her' : pronoun === 'him' ? 'his' : 'its';
      const subject =
        effect.printedSourceReference === 'cardNameBeforeComma'
          ? ctx.cardName.split(',')[0]!
          : effect.printedSourceReference === 'thisSaga'
            ? 'this Saga'
            : effect.printedSourceReference === 'thisCreature'
              ? 'this creature'
              : effect.printedSourceReference === 'thisArtifact'
                ? 'this artifact'
                : effect.printedSourceReference === 'thisEquipment'
                  ? 'this Equipment'
                  : effect.printedSourceReference === 'thisEnchantment'
                    ? 'this enchantment'
                    : effect.printedSourceReference === 'thisPermanent'
                      ? 'this permanent'
                      : ctx.cardName;
      const exileSubject =
        effect.onlyIf?.condition.kind === 'selfDealtDamageAtLeastThisTurn' ? pronoun : subject;
      const controlClause =
        effect.underYourControl === true ? 'under your control' : `under ${possessive} owner's control`;
      const action = `exile ${exileSubject}, then return ${pronoun} to the battlefield transformed ${controlClause}.`;
      const base =
        effect.onlyIf !== undefined
          ? `If ${ctx.conditionPhrase(effect.onlyIf.condition)}, ${action}`
          : `${action[0]!.toUpperCase()}${action.slice(1)}`;
      if (effect.ifYouDoCreateToken === undefined) return base;
      const tok = effect.ifYouDoCreateToken;
      const colorText =
        tok.colors.length === 0 ? 'colorless' : tok.colors.map((c) => COLOR_WORDS[c]).join(' and ');
      const kwText =
        tok.keywords.length === 0
          ? ''
          : ` with ${tok.keywords.map((k) => KEYWORD_PRINT_NAMES[k]).join(' and ')}`;
      return `${base} If you do, create a ${tok.power}/${tok.toughness} ${colorText} ${tok.subtypes.join(' ')} creature token${kwText}.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
