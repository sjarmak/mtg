/**
 * General effect primitives introduced by Pareto 23B (Ben Stark Battle Box 100% closure & Shoal cycle).
 */
import { z } from 'zod';
import { defineEffectKind } from './family';

const noParams = () => [];

export const pareto23bBattleboxFamily = [
  defineEffectKind({
    /**
     * CR 608.2b / 202.3e: targets any spell on the stack and checks on resolution
     * whether that spell's mana value equals the chosen value of X (Disrupting Shoal).
     */
    schema: z.strictObject({
      kind: z.literal('counterSpellIfManaValueEqualsX'),
    }),
    render: () => 'Counter target spell if its mana value is X.',
    rules: {
      generatableTargets: [],
      checkParams: noParams,
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
