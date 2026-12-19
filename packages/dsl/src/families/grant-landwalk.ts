import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { capitalize, withArticle } from '../text-util';
import { BasicLandTypeSchema } from '../vocabulary';
import { defineEffectKind } from './family';

export const grantLandwalkFamily = [
  defineEffectKind({
    /**
     * CR 702.14 / Layer 6: grants a basic landwalk keyword ability to the
     * targeted permanent until end of turn.
     */
    schema: z.strictObject({
      kind: z.literal('grantLandwalkUntilEndOfTurn'),
      landType: BasicLandTypeSchema,
      target: TargetSpecSchema,
      power: z.int().optional(),
      toughness: z.int().optional(),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const walk = `${effect.landType.toLowerCase()}walk`;
      const reminder =
        effect.printedReminder === true
          ? ` (It can't be blocked as long as defending player controls ${withArticle(effect.landType)}.)`
          : '';
      if (effect.power !== undefined && effect.toughness !== undefined) {
        const dp = effect.power >= 0 ? `+${String(effect.power)}` : String(effect.power);
        const dt = effect.toughness >= 0 ? `+${String(effect.toughness)}` : String(effect.toughness);
        return `${capitalize(ctx.who(effect.target))} gets ${dp}/${dt} and gains ${walk} until end of turn.${reminder}`;
      }
      return effect.target.kind === 'noTarget'
        ? `This creature gains ${walk} until end of turn.${reminder}`
        : `${capitalize(ctx.who(effect.target))} gains ${walk} until end of turn.${reminder}`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [
        'selfPermanent',
        'selfCreature',
        'noTarget',
        'targetCreature',
        'targetCreatureYouControl',
      ],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'grantKeyword' },
  }),
] as const;
