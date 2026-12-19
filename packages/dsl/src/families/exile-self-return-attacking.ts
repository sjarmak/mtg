import { z } from 'zod';
import { defineEffectKind } from './family';

export const exileSelfReturnAttackingFamily = [
  defineEffectKind({
    /**
     * CR 508.4 / 603.7: exile this permanent, then return it to the battlefield under your control
     * tapped and attacking at the beginning of the declare attackers step on your next turn
     * (Meandering Towershell).
     */
    schema: z.strictObject({
      kind: z.literal('exileSelfReturnAttackingNextTurn'),
    }),
    render: () =>
      'Exile it. Return it to the battlefield under your control tapped and attacking at the beginning of the declare attackers step on your next turn.',
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
