import { z } from 'zod';
import { TargetSpecSchema } from '../targets';
import { numberWord } from '../text-util';
import { defineEffectKind } from './family';

/**
 * General, CR-faithful DSL effect family for imprint hand-exile mana, face-down
 * hand-to-library exchange, shared-color repeated mill, basic-land-type
 * destruction, and chosen-opponent upkeep excess-hand damage.
 */
export const wave21KldAerFamily = [
  defineEffectKind({
    schema: z.strictObject({
      kind: z.literal('wave21ArtifactAndImprintAction'),
      mode: z.enum([
        'mayExileNonartifactNonlandFromHandLinked',
        'scrollRack',
        'grindstoneMillRepeat',
        'sunderingTitanDestroyLands',
        'blackViseUpkeepDamage',
      ]),
      target: TargetSpecSchema,
      count: z.int().min(1).max(20).optional(),
      threshold: z.int().min(0).max(20).optional(),
    }),
    render(effect) {
      switch (effect.mode) {
        case 'mayExileNonartifactNonlandFromHandLinked':
          return 'You may exile a nonartifact, nonland card from your hand.';
        case 'scrollRack':
          return 'Exile any number of cards from your hand face down. Put that many cards from the top of your library into your hand. Then look at the exiled cards and put them on top of your library in any order.';
        case 'grindstoneMillRepeat':
          return `Target player mills ${numberWord(effect.count ?? 2)} cards. If two cards that share a color were milled this way, repeat this process.`;
        case 'sunderingTitanDestroyLands':
          return 'Choose a land of each basic land type, then destroy those lands.';
        case 'blackViseUpkeepDamage':
          return `This artifact deals X damage to that player, where X is the number of cards in their hand minus ${String(effect.threshold ?? 4)}.`;
      }
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: ['noTarget', 'targetPlayer'],
      checkParams: () => [],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'zero' },
  }),
] as const;
