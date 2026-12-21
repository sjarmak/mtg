import { z } from 'zod';
import { ConditionSchema } from '../condition';
import { defineEffectKind } from './family';

const COUNT_WORDS: Readonly<Record<number, string>> = {
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
  7: 'seven',
  8: 'eight',
  9: 'nine',
  10: 'ten',
};

export const revealTopPutCreaturesFamily = [
  defineEffectKind({
    /**
     * Reveal the top N cards of your library, put up to `maxCreatures` (or `insteadIf.maxCreatures`
     * when its condition holds) creature cards from among them onto the battlefield, and put the
     * rest into your graveyard (See the Unwritten).
     */
    schema: z.strictObject({
      kind: z.literal('revealTopPutCreaturesOntoBattlefieldRestGraveyard'),
      count: z.int().min(1).max(10),
      maxCreatures: z.int().min(1).max(4),
      insteadIf: z
        .strictObject({
          condition: ConditionSchema,
          abilityWord: z.string().min(1).optional(),
          maxCreatures: z.int().min(1).max(4),
        })
        .optional(),
    }),
    render: (effect, ctx) => {
      const top = COUNT_WORDS[effect.count] ?? String(effect.count);
      const baseCount =
        effect.maxCreatures === 1
          ? 'a creature card'
          : `${COUNT_WORDS[effect.maxCreatures] ?? String(effect.maxCreatures)} creature cards`;
      const base = `Reveal the top ${top} cards of your library. You may put ${baseCount} from among them onto the battlefield. Put the rest into your graveyard.`;
      if (effect.insteadIf === undefined) return base;
      const prefix = effect.insteadIf.abilityWord ? `${effect.insteadIf.abilityWord} — ` : '';
      const alt = COUNT_WORDS[effect.insteadIf.maxCreatures] ?? String(effect.insteadIf.maxCreatures);
      const orig = COUNT_WORDS[effect.maxCreatures] ?? String(effect.maxCreatures);
      return `${base}\n${prefix}If ${ctx.conditionPhrase(effect.insteadIf.condition)}, you may put ${alt} creature cards onto the battlefield instead of ${orig}.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  }),
] as const;
