import { z } from 'zod';
import { ChosenXSchema } from '../amount';
import { TargetSpecSchema } from '../targets';
import { defineEffectKind } from './family';

export const revealUntilLandsAndMillFamily = [
  defineEffectKind({
    /**
     * CR 701.16a / 701.13: reveal cards from the top of a library until N (or X)
     * land cards are revealed, then put all revealed cards into that player's graveyard.
     */
    schema: z.strictObject({
      kind: z.literal('revealUntilLandsAndMill'),
      landCount: z.union([z.int().min(1).max(20), ChosenXSchema]),
      eachOpponent: z.literal(true).optional(),
      xCantBeZero: z.literal(true).optional(),
      target: TargetSpecSchema,
    }),
    render: (effect, ctx) => {
      const subject =
        effect.eachOpponent === true
          ? 'Each opponent'
          : `${ctx.who(effect.target).replace(/^./u, (c) => c.toUpperCase())}`;
      const landClause =
        typeof effect.landCount === 'number'
          ? effect.landCount === 1
            ? 'a land card'
            : `${String(effect.landCount)} land cards`
          : 'X land cards';
      const revealedWord =
        typeof effect.landCount === 'number' ? 'those cards' : 'all cards revealed this way';
      const xConstraint = effect.xCantBeZero === true ? " X can't be 0." : '';
      return `${subject} reveals cards from the top of their library until they reveal ${landClause}, then puts ${revealedWord} into their graveyard.${xConstraint}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['targetPlayer', 'noTarget'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'mill' },
  }),
] as const;
