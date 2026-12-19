import { z } from 'zod';
import { GrantableKeywordSchema } from '../vocabulary';
import { defineEffectKind } from './family';

export const returnRandomCreatureTemporaryFamily = [
  defineEffectKind({
    /**
     * Return a creature card at random from your graveyard to the battlefield; it gains the listed
     * keywords, is exiled at the beginning of your next end step, and if it would leave the
     * battlefield, exile it instead (Kheru Lich Lord).
     */
    schema: z.strictObject({
      kind: z.literal('returnRandomCreatureFromGraveyardExileEot'),
      grantKeywords: z.array(GrantableKeywordSchema).min(1).max(4),
    }),
    render: (effect) => {
      const kws = effect.grantKeywords;
      const kwText =
        kws.length <= 2 ? kws.join(' and ') : `${kws.slice(0, -1).join(', ')}, and ${kws.at(-1)!}`;
      return `Return a creature card at random from your graveyard to the battlefield. It gains ${kwText}. Exile that card at the beginning of your next end step. If it would leave the battlefield, exile it instead of putting it anywhere else.`;
    },
    rules: {
      generatableTargets: [],
      checkParams: () => [],
    },
    capability: { harmfulness: 'beneficial', targetScoring: 'reanimate' },
  }),
] as const;
