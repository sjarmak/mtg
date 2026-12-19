/**
 * CR 702.94: miracle.
 *
 * "Miracle [cost]" lets a player reveal the card as they draw it when it is the
 * first card they drew this turn; revealing creates a linked reflexive trigger,
 * and as that trigger resolves they may cast the card for the miracle cost
 * (702.94a). Three moments, so three pieces:
 *
 *  - `zones.ts`'s `performDraw` notes the card in `pendingMiracles` when it is a
 *    first draw of a card with a miracle cost, whatever drew it. Nothing is
 *    public yet.
 *  - `askForMiracleReveal` raises the reveal question once the effect or step
 *    that drew has finished (`settle`), and `answerMiracleReveal` records the
 *    answer. Declining reveals nothing and puts nothing on the stack; revealing
 *    shows the card (`handRevealed`) and stacks the trigger.
 *  - `resolveMiracle` (`scry.ts`) opens an optional cast at the miracle cost
 *    only if the same card is still in the same hand when the trigger resolves
 *    (the rulings: leaving the hand loses the chance, and the chance is gone
 *    after this one resolution).
 *
 * The reveal is asked after the whole drawing effect rather than between its
 * individual draws; only the first card drawn is eligible either way, so the
 * only thing the later cards change is what the player already knows when
 * answering.
 */
import type { GameState, PendingMiracle } from './state';
import { putTriggersOnStack } from './triggers';
import type { PendingTrigger } from './triggers';
import type { Trace } from './trace';
import { emit, withState } from './trace';
import { givePriority, withTurn } from './turn';
import { tryObject } from './zones';

function stillInHand(state: GameState, miracle: PendingMiracle): boolean {
  const object = tryObject(state, miracle.oid);
  return (
    state.turn.number === miracle.turn &&
    object?.zone === 'hand' &&
    object.owner === miracle.player &&
    (object.incarnation ?? 0) === miracle.incarnation
  );
}

/**
 * Asks about the first drawn miracle card that is still in hand, dropping any
 * that have left it. The active player is asked first (CR 101.4).
 */
export function askForMiracleReveal(trace: Trace): Trace {
  const pending = trace.state.pendingMiracles;
  if (pending === undefined) return trace;
  const live = pending
    .filter((miracle) => stillInHand(trace.state, miracle))
    .sort(
      (a, b) => Number(b.player === trace.state.turn.active) - Number(a.player === trace.state.turn.active),
    );
  const { pendingMiracles: _stale, ...without } = trace.state;
  if (live.length === 0) return withState(trace, without);
  const first = live[0]!;
  const kept = { ...without, pendingMiracles: live };
  if (trace.state.turn.awaiting !== null) return withState(trace, kept);
  return withState(trace, withTurn(kept, { awaiting: 'miracleReveal', awaitingPlayer: first.player }));
}

/** The answer to the reveal question: stack the linked trigger, or leave the card hidden. */
export function answerMiracleReveal(trace: Trace, reveal: boolean): Trace {
  const [first, ...rest] = trace.state.pendingMiracles ?? [];
  if (first === undefined) throw new Error('answerMiracleReveal: no miracle card awaits a reveal');
  const { pendingMiracles: _answered, ...without } = trace.state;
  const cleared = withState(
    trace,
    withTurn(rest.length === 0 ? without : { ...without, pendingMiracles: rest }, {
      awaiting: null,
      awaitingPlayer: null,
    }),
  );
  if (!reveal) return cleared;
  const object = tryObject(cleared.state, first.oid);
  if (object === undefined) throw new Error('answerMiracleReveal: the drawn card is gone');
  const card = object.card;
  const revealed = emit(cleared, { type: 'handRevealed', player: first.player, oids: [first.oid] });
  const trigger: PendingTrigger = {
    sourceOid: first.oid,
    sourceCard: card,
    index: card.abilities.length,
    condition: 'miracle',
    controller: first.player,
    sourceCharacteristics: { colors: card.colors, subtypes: card.subtypes, keywords: card.keywords },
    miracle: first,
  };
  // CR 117.3b: the new trigger on the stack gives the active player priority.
  return givePriority(putTriggersOnStack(revealed, [trigger]), revealed.state.turn.active);
}
