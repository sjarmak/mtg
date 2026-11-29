/**
 * Cards the player has asked never to be stopped for.
 *
 * Issue 333. A permanent with an ability that can always be activated, such as
 * a pump or a loot, turns every stopped step into a question: `@mtg/kernel`'s
 * `stopWantsAQuestion` fires whenever `canRespond` finds an option besides the
 * pass and the mana abilities, and that ability is always one. Ignoring the card
 * takes its abilities out of that reading. The card stays fully playable: its
 * abilities are still enumerated, still on the rail, and still pressable.
 *
 * **Held here rather than in `AutoPassSettings`.** Both stay out of `GameState`,
 * so that is not the difference. The difference is lifetime: a stop set is a
 * seat's preference that means the same thing in every game and crosses the
 * wire to `@mtg/netplay`, while this is a set of object ids that mean nothing
 * outside the game that minted them. It is the same shape as
 * `./trigger-yields.ts`, and it is applied by the same settling pass after
 * every move, which is what lets `./pass-stop.ts` run it in its look-ahead and
 * keep the Pass label agreeing with the press.
 *
 * **The stack wins.** While anything is on the stack, ignoring does nothing.
 * The kernel's rule that a player is never passed over a spell they could
 * answer is not a setting, and a pump in response to removal is exactly the
 * answer it protects.
 *
 * **The kernel still decides.** With the ignored abilities removed, the
 * reduced decision is put to the kernel's own `unstoppedPassChoice` and
 * `settledChoice`, so full control, "Only my stops" and the mana-ability rule
 * all keep their one definition. The pass taken is the kernel's `passPriority`
 * index, recorded as the choice it is, so the game replays byte for byte.
 */
import type { Card as DslCard } from '@mtg/dsl';
import type { Decision, GameSession, ObjectId, SessionOptions, Step } from '@mtg/kernel';
import { choose as applyChoice, passIndex, settledChoice, unstoppedPassChoice } from '@mtg/kernel';
import type { BoardProps } from '../../board/Board';
import type { TriggerYields } from './trigger-yields';
import { SETTLE_MAX, yieldedAnswer } from './trigger-yields';

/** One ignored card: the permanent's object id, and its name for the panel. */
export interface IgnoredCard {
  readonly key: ObjectId;
  readonly label: string;
}

/** Every ignored card, keyed by object id. */
export type IgnoredCards = ReadonlyMap<ObjectId, IgnoredCard>;

export const NO_IGNORED_CARDS: IgnoredCards = new Map<ObjectId, IgnoredCard>();

/** The set with `card` added, or removed when it is already there. */
export function toggleIgnoredCard(ignored: IgnoredCards, card: IgnoredCard): IgnoredCards {
  const next = new Map(ignored);
  if (next.has(card.key)) next.delete(card.key);
  else next.set(card.key, card);
  return next;
}

export function withoutIgnoredCard(ignored: IgnoredCards, key: ObjectId): IgnoredCards {
  if (!ignored.has(key)) return ignored;
  const next = new Map(ignored);
  next.delete(key);
  return next;
}

/** The decision with every activation of an ignored card taken out. */
function withoutIgnored(
  decision: Extract<Decision, { readonly kind: 'priority' }>,
  ignored: IgnoredCards,
): Decision | null {
  const options = decision.options.filter(
    (option) => !(option.type === 'activateAbility' && ignored.has(option.oid)),
  );
  return options.length === decision.options.length ? null : { ...decision, options };
}

/**
 * The pass to take because the only plays here belong to ignored cards, or
 * null when the player has to be asked.
 */
export function ignoredPassChoice(
  session: GameSession,
  options: SessionOptions,
  ignored: IgnoredCards,
): number | null {
  const decision = session.pending;
  if (ignored.size === 0 || decision === null || decision.kind !== 'priority') return null;
  if (session.state.stack.length > 0) return null;
  const settings = options.seatAutoPass?.[decision.player] ?? options.autoPass;
  if (settings === undefined) return null;
  const reduced = withoutIgnored(decision, ignored);
  if (reduced === null) return null;
  const pass = unstoppedPassChoice(session.state, reduced, settings) ?? settledChoice(reduced, settings);
  return pass === null ? null : passIndex(decision);
}

/**
 * Everything the surface settles after a move: yielded triggers and ignored
 * cards, in one loop, until the game asks something neither covers.
 *
 * `onIgnored` hears the step of every pass taken because of an ignored card,
 * which is how the Pass label tells "only ignored cards to play there" from
 * "nothing to play there".
 */
export function settlePlay(
  session: GameSession,
  options: SessionOptions,
  yields: TriggerYields,
  ignored: IgnoredCards,
  onIgnored?: (step: Step) => void,
): GameSession {
  if (yields.size === 0 && ignored.size === 0) return session;
  let current = session;
  for (let settled = 0; settled < SETTLE_MAX; settled += 1) {
    const answer = yieldedAnswer(current, yields);
    if (answer !== null) {
      current = applyChoice(current, answer, options);
      continue;
    }
    const pass = ignoredPassChoice(current, options, ignored);
    if (pass === null) return current;
    onIgnored?.(current.state.turn.step);
    current = applyChoice(current, pass, options);
  }
  throw new Error(
    `play: ${String(SETTLE_MAX)} settled answers and passes ran without the game asking anything else, which is a loop rather than a turn`,
  );
}

/**
 * Whether a card has anything to ignore: an activated ability, which is the
 * only kind of option this rule takes out. A mana ability is already outside
 * `canRespond`, and a land or a vanilla creature never holds a stop.
 */
export function canIgnore(card: DslCard): boolean {
  return 'abilities' in card && card.abilities.some((ability) => ability.kind === 'activated');
}

/**
 * The position with the viewer's ignored permanents flagged, so the board dims
 * them and says so. Only the viewer's side: the opponent's cards are never in
 * the set.
 */
export function withIgnoredMarks(position: BoardProps, ignored: readonly IgnoredCard[]): BoardProps {
  if (ignored.length === 0) return position;
  const keys = new Set(ignored.map((card) => card.key));
  const battlefield = position.you.battlefield;
  return {
    ...position,
    you: {
      ...position.you,
      battlefield: {
        ...battlefield,
        permanents: battlefield.permanents.map((permanent) =>
          keys.has(permanent.key) ? { ...permanent, ignored: true } : permanent,
        ),
      },
    },
  };
}
