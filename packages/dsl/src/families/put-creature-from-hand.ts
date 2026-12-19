import { z } from 'zod';
import { defineEffectKind } from './family';

function articleFor(word: string): string {
  return /^[AEIOUaeiou]/u.test(word) ? 'an' : 'a';
}

export const putCreatureFromHandFamily = [
  defineEffectKind({
    /**
     * Put a creature card of a named subtype from your hand onto the battlefield,
     * optionally granting haste until end of turn and sacrificing it at the
     * beginning of the next end step (Incandescent Soulstoke).
     */
    schema: z.strictObject({
      kind: z.literal('putCreatureFromHand'),
      subtype: z.string().min(1).max(40).optional(),
      optional: z.literal(true).optional(),
      grantHasteUntilEndOfTurn: z.literal(true).optional(),
      grantHaste: z.literal(true).optional(),
      sacrificeAtNextEndStep: z.literal(true).optional(),
      printedSacrificeThatCreature: z.literal(true).optional(),
    }),
    render: (effect) => {
      const lead = effect.optional === true ? 'You may put' : 'Put';
      const creatureNoun =
        effect.subtype !== undefined
          ? `${articleFor(effect.subtype)} ${effect.subtype} creature card`
          : 'a creature card';
      const base = `${lead} ${creatureNoun} from your hand onto the battlefield.`;
      const parts = [base];
      if (effect.grantHaste === true) {
        parts.push('That creature gains haste.');
      } else if (effect.grantHasteUntilEndOfTurn === true) {
        parts.push('That creature gains haste until end of turn.');
      }
      if (effect.sacrificeAtNextEndStep === true) {
        parts.push(
          effect.printedSacrificeThatCreature === true
            ? 'Sacrifice that creature at the beginning of the next end step.'
            : 'Sacrifice it at the beginning of the next end step.',
        );
      }
      return parts.join(' ');
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
