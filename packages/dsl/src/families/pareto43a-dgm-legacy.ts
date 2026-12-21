/**
 * General CR-faithful DSL effect family for Dragon's Maze Limited & MTGO Legacy Cube 2021 closure.
 *
 * Keeps `CardEffectSchema` compact via one discriminated-mode effect kind (`pareto43aDgmLegacyAction`)
 * with exact Oracle rendering (zero placeholder text) and full validation/targeting rules.
 */
import { z } from 'zod';
import { TargetFilterSchema, TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

const noParams = () => [];

const PARETO43A_HAND_TARGETS = [
  'noTarget',
  'targetCreatureYouControl',
  'targetPermanent',
  'targetOpponent',
] as const;

const NUMBER_WORDS: Readonly<Record<number, string>> = {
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

export const pareto43aDgmLegacyFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('pareto43aDgmLegacyAction'),
      mode: z.enum([
        'dragonshiftTransform',
        'mayTapOrUntapTwoPermanents',
        'tapThenUntapAnotherPermanent',
        'flipCoinsExtraTurns',
        'changeTextColorOrBasicLandTypeUntilEot',
        'controlOpponentNextTurnThenExtraTurn',
        'destroyNoncreaturePermanentControllerCreatesBeast',
      ]),
      target: TargetSpecSchema,
      scope: z.enum(['permanentsYouControl']).optional(),
      scopeFilter: TargetFilterSchema.optional(),
      count: z.int().min(1).max(20).optional(),
    }),
    render: (effect) => {
      switch (effect.mode) {
        case 'dragonshiftTransform':
          return 'Until end of turn, target creature you control becomes a blue and red Dragon with base power and toughness 4/4, loses all abilities, and gains flying.';
        case 'mayTapOrUntapTwoPermanents':
          return 'You may tap or untap target permanent, then you may tap or untap another target permanent.';
        case 'tapThenUntapAnotherPermanent':
          return 'Tap target permanent, then untap another target permanent.';
        case 'flipCoinsExtraTurns': {
          const n = effect.count ?? 5;
          const word = NUMBER_WORDS[n] ?? String(n);
          return `Flip ${word} ${n === 1 ? 'coin' : 'coins'}. Take an extra turn after this one for each coin that comes up heads.`;
        }
        case 'changeTextColorOrBasicLandTypeUntilEot':
          return 'Change the text of target permanent by replacing all instances of one color word with another or one basic land type with another until end of turn.';
        case 'controlOpponentNextTurnThenExtraTurn':
          return "You gain control of target opponent during that player's next turn. After that turn, that player takes an extra turn.";
        case 'destroyNoncreaturePermanentControllerCreatesBeast':
          return 'Destroy target noncreature permanent. Its controller creates a 3/3 green Beast creature token.';
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: PARETO43A_HAND_TARGETS,
      checkParams: noParams,
    },
    listings: { targetCount: true },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
