import { z } from 'zod';
import { CardFilterSchema } from '../card-filter';
import { TargetSpecSchema } from '../targets';
import { checkCardFilterLists } from '../validate/card-filter-lists';
import { defineEffectKind } from './family';
import { capitalize } from '../text-util';
import { violation } from '../violations';

export const chooseFromRevealedHandFamily = [
  defineEffectKind({
    /**
     * Reveal one player's hand, let the resolving controller choose from a printed
     * subset, and keep that exact choice linked to one of the two operations that
     * consume it in M13.
     *
     * The choice is not a CR 115 target. It happens during resolution, after the
     * hand is revealed, so the candidate object belongs in the pending decision
     * rather than in `TargetSpec`. Keeping reveal, choice, and outcome in one
     * primitive also prevents an unrelated effect from observing a generic
     * remembered-card register after its rules lifetime.
     *
     * The outcome discriminant carries the rules difference rather than an
     * optional flag that could be paired with the wrong operation. Mindclaw's
     * outcome offers declining as one answer and retains the chosen object for the
     * existing free-cast pipeline. Shimian's mandatory outcome retains only the
     * printed name needed by its same-name cross-zone move.
     */
    schema: z.strictObject({
      kind: z.literal('chooseFromRevealedHand'),
      target: TargetSpecSchema,
      filter: CardFilterSchema,
      outcome: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('mayCastWithoutPayingManaCost') }),
        z.strictObject({ kind: z.literal('exileAllCardsWithSameNameThenShuffle') }),
        z.strictObject({ kind: z.literal('exileChosen') }),
        z.strictObject({ kind: z.literal('exileChosenUntilSourceLeaves') }),
        z.strictObject({ kind: z.literal('discardChosen') }),
      ]),
      linkToSource: z.literal(true).optional(),
      printedJoinedChoose: z.literal(true).optional(),
    }),
    render: (effect, ctx) => {
      const subject = capitalize(ctx.who(effect.target));
      if (effect.outcome.kind === 'mayCastWithoutPayingManaCost') {
        const noun = ctx.cardFilterPhrase(effect.filter).replace(' card', ' spell');
        return `${subject} reveals their hand. You may cast ${noun} from among those cards without paying its mana cost.`;
      }
      const noun = ctx.cardFilterPhrase(effect.filter);
      const choose = effect.printedJoinedChoose === true ? ' and you choose ' : '. You choose ';
      if (effect.outcome.kind === 'exileChosenUntilSourceLeaves') {
        return `${subject} reveals their hand${choose}${noun} from it. Exile that card until ${ctx.cardName} leaves the battlefield.`;
      }
      if (effect.outcome.kind === 'exileChosen') {
        return `${subject} reveals their hand${choose}${noun} from it. Exile that card.`;
      }
      if (effect.outcome.kind === 'discardChosen') {
        return `${subject} reveals their hand${choose}${noun} from it. That player discards that card.`;
      }
      return `${subject} reveals their hand${choose}${noun} from it. Search that player's graveyard, hand, and library for all cards with the same name as that card and exile them. Then that player shuffles.`;
    },
    rules: {
      // Mindclaw chooses a target opponent when its trigger is stacked; Shimian
      // reads the damaged player retained by its combat-damage trigger. Those are
      // the two source-attested player slots and no permanent-shaped slot is
      // admitted merely because every object has an owner.
      generatableTargets: ['targetOpponent'],
      handAuthoredTargets: ['triggeringPlayer', 'targetPlayer'],
      checkParams: (effect, path) => [
        ...checkCardFilterLists(effect.filter, `${path}.filter`),
        ...(effect.linkToSource === true && effect.outcome.kind !== 'exileChosen'
          ? [
              violation(
                'SOURCE_LINKED_EXILE_INVALID',
                `${path}.linkToSource`,
                'linkToSource on chooseFromRevealedHand requires outcome exileChosen',
              ),
            ]
          : []),
        ...(effect.outcome.kind === 'exileChosenUntilSourceLeaves' && effect.target.kind !== 'targetOpponent'
          ? [
              violation(
                'SOURCE_LINKED_EXILE_INVALID',
                `${path}.target`,
                'source-duration revealed-hand exile targets an opponent',
              ),
            ]
          : []),
        ...(effect.printedJoinedChoose === true &&
        effect.outcome.kind !== 'exileChosen' &&
        effect.outcome.kind !== 'exileChosenUntilSourceLeaves'
          ? [
              violation(
                'SOURCE_LINKED_EXILE_INVALID',
                `${path}.printedJoinedChoose`,
                'printedJoinedChoose applies only to revealed-hand exile outcomes',
              ),
            ]
          : []),
      ],
    },
    capability: { harmfulness: 'harmful', targetScoring: 'chooseFromRevealedHand' },
  }),
] as const;
