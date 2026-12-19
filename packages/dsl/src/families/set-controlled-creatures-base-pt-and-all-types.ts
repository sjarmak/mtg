import { z } from 'zod';
import { ChosenXSchema } from '../amount';
import { defineEffectKind } from './family';

const BaseStatSchema = z.union([z.int().min(0).max(20), ChosenXSchema]);

function formatBaseStat(value: z.infer<typeof BaseStatSchema>): string {
  return typeof value === 'number' ? String(value) : 'X';
}

export const setControlledCreaturesBasePtAndAllTypesFamily = [
  defineEffectKind({
    /**
     * CR 611.2c / Layer 4 + Layer 7b: locks in the creatures controlled by the
     * resolving controller at resolution; until end of turn they have base
     * power and toughness P/T and gain all creature types.
     */
    schema: z.strictObject({
      kind: z.literal('setControlledCreaturesBasePtAndAllTypesUntilEndOfTurn'),
      power: BaseStatSchema,
      toughness: BaseStatSchema,
    }),
    render: (effect) =>
      `Until end of turn, creatures you control have base power and toughness ${formatBaseStat(effect.power)}/${formatBaseStat(effect.toughness)} and gain all creature types.`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
