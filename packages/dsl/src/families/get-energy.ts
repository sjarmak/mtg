import { z } from 'zod';
import { AmountSchema, isLiteralAmount } from '../amount';
import { numberWord } from '../text-util';
import { defineEffectKind } from './family';

function renderEnergySymbols(count: number): string {
  return count <= 5 ? '{E}'.repeat(count) : `${numberWord(count)} {E}`;
}

function renderEnergyReminder(count: number): string {
  if (count === 1) return ' (an energy counter)';
  return count <= 5 ? ` (${numberWord(count)} energy counters)` : ' (energy counters)';
}

export const getEnergyFamily = [
  defineEffectKind({
    /**
     * CR 107.14 / CR 122.1f: the controller gets energy counters (`{E}`).
     * Supports fixed counts and live board/event counts such as `greatestPowerAmong`,
     * `countMatching` / `filteredCount`, and `triggeringDamageAmount`.
     */
    schema: z.strictObject({
      kind: z.literal('getEnergy'),
      amount: AmountSchema,
      printedReminder: z.literal(true).optional(),
      printedJoinedWithPrevious: z.literal(true).optional(),
    }),
    render: (effect) => {
      if (isLiteralAmount(effect.amount)) {
        const reminder = effect.printedReminder === true ? renderEnergyReminder(effect.amount) : '';
        return `You get ${renderEnergySymbols(effect.amount)}${reminder}.`;
      }
      if (effect.amount.kind === 'greatestPowerAmong') {
        const reminder = effect.printedReminder === true ? ' (energy counters)' : '';
        return `You get an amount of {E}${reminder} equal to the greatest power among creatures you control.`;
      }
      if (effect.amount.kind === 'triggeringDamageAmount') {
        const reminder = effect.printedReminder === true ? ' (energy counters)' : '';
        return `You get that many {E}${reminder}.`;
      }
      if (effect.amount.kind === 'filteredCount' || effect.amount.kind === 'countMatching') {
        const reminder = effect.printedReminder === true ? ' (an energy counter)' : '';
        return `You get {E}${reminder} for each creature you control.`;
      }
      return 'You get {E}.';
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
