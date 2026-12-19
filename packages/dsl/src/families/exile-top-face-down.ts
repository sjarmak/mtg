import { z } from 'zod';
import { defineEffectKind } from './family';

export const exileTopFaceDownFamily = [
  defineEffectKind({
    /**
     * CR 406.3 / CR 607.2a: exile the top card of controller's library face down,
     * linked to the source permanent's current battlefield incarnation.
     */
    schema: z.strictObject({
      kind: z.literal('exileTopCardFaceDownLinked'),
      printedReminder: z.literal(true).optional(),
    }),
    render: (effect) =>
      `Exile the top card of your library face down.${
        effect.printedReminder === true ? " (You can't look at it.)" : ''
      }`,
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
  defineEffectKind({
    /**
     * CR 607.2a: return all cards exiled with the source incarnation to their
     * owners' hands, turning face-down exiled cards face up on zone change.
     */
    schema: z.strictObject({
      kind: z.literal('returnLinkedExileToOwnersHands'),
      printedSourceReference: z.enum(['thisCreature', 'thisArtifact', 'thisPermanent']).optional(),
    }),
    render: (effect) => {
      const noun =
        effect.printedSourceReference === 'thisArtifact'
          ? 'this artifact'
          : effect.printedSourceReference === 'thisPermanent'
            ? 'this permanent'
            : 'this creature';
      return `Put all cards exiled with ${noun} into their owners' hands.`;
    },
    rules: {
      generatableTargets: [],
      handAuthoredTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'zero' },
  }),
] as const;
