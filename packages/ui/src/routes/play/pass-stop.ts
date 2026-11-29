/**
 * Where the next press of the pass will stop, said on the pass itself.
 *
 * Magic Online labels the button with its destination, and the lab's pass said
 * `Pass` at every priority of every turn: a player who had set stops could not
 * tell from the control whether the press would take them to their second main
 * phase or hand the turn over. The issue asks for `Go to <step>` while the next
 * stop is in the current turn, `End turn` once it is past it, and plain `Pass`
 * while the stack holds an object.
 *
 * # The press is the predicate
 *
 * Where a pass lands is not a function of the stop set alone. `@mtg/kernel`'s
 * `autopass.ts` skips a stopped step the player cannot respond in (`canRespond`),
 * asks every priority under full control, and the session halts for a
 * declaration or a trigger whatever the stops say. A label derived from the stop
 * table would be a second reading of those rules and would disagree with the
 * press at exactly the moments it is consulted. So this runs the press: the same
 * `choose` on the same pass index with the same `SessionOptions` and the same
 * trigger-yield settling the hook spends, against a copy of the session that is
 * thrown away.
 *
 * # Only the viewer's half of the future
 *
 * Running the press honestly would also run the bot, and the label would then
 * say whether the bot is about to cast something — an `End turn` that turned into
 * `Go to Main 1` would be the opponent's hand, read off a button. So every other
 * seat is replaced by an agent that passes, declares nothing and otherwise takes
 * the first option: the label answers "where does this stop if nobody else does
 * anything", which is the question the player is asking and the one a stop set
 * describes. When the opponent does act, play halts earlier than the label said,
 * and that is the stack asking for an answer rather than the label being wrong.
 *
 * Combat and death beats are left off the look-ahead: a beat pauses the clock
 * and asks nothing (`beats.ts`), so the next question after it is still the one
 * named here.
 *
 * The look-ahead never runs past the end of the turn. The first time the
 * stand-in is asked anything in a later turn it throws `PastThisTurn`, which is
 * the whole answer (`End turn`) and keeps the cost to one turn of reduces.
 */
import type { Action, AgentView, GameSession, PlayerId, SessionOptions, Step } from '@mtg/kernel';
import { botSeat, choose, hasStop, NO_BEATS, passIndex, scoringAgent, sideFor, STEPS } from '@mtg/kernel';
import { stepAbbreviation } from './prompt';

/**
 * Where the press lands, a later step of this turn or past the turn, and the
 * viewer's own stops it goes through without asking on the way.
 *
 * `skips` is the answer to "I set a stop there, why did the game not stop":
 * `@mtg/kernel`'s `stopWantsAQuestion` passes a stopped step where the player
 * can do nothing but pass (`mtg-hmy`), and tapping the land an instant needed
 * is the ordinary way to turn a stop into one of those, because the pool
 * empties when the step ends. The skip itself is the kernel's rule and stays;
 * what this adds is that the button says so before the press, in kernel step
 * order.
 */
export type PassStop =
  | {
      readonly kind: 'step';
      readonly step: Step;
      readonly skips: readonly Step[];
      readonly ignored: readonly Step[];
    }
  | { readonly kind: 'endTurn'; readonly skips: readonly Step[]; readonly ignored: readonly Step[] };

/** Thrown by the stand-in seat once the look-ahead reaches another turn. */
class PastThisTurn extends Error {}

/**
 * A seat that does nothing it does not have to, and stops the look-ahead at the
 * turn's end. It also writes down every step it is asked in, which is every step
 * the look-ahead entered with priority: the viewer passed first in the ones of
 * the viewer's own turn, and in the opponent's turn the opponent is asked first.
 */
function standIn(turn: number, seen: Set<Step>): ReturnType<typeof scoringAgent> {
  return scoringAgent('Pass look-ahead', (action: Action, view: AgentView): number => {
    if (view.state.turn.number !== turn) throw new PastThisTurn();
    seen.add(view.state.turn.step);
    if (action.type === 'passPriority') return 1;
    if (action.type === 'declareAttackers' && action.attackers.length === 0) return 1;
    if (action.type === 'declareBlockers' && action.blocks.length === 0) return 1;
    return 0;
  });
}

/**
 * Where pressing the pass would next ask the viewer something, or null when the
 * button should say plain `Pass`: nothing to pass, the stack holds an object,
 * the game would end, or the press asks again in the step it is pressed in.
 *
 * `settle` is the settling the hook applies after every move (`./ignored-cards.ts`'s
 * `settlePlay`), so an optional trigger the player has already answered is
 * answered here too, and a stop whose only plays are ignored cards is passed
 * here as it is by the press. It reports each step it passed for an ignored
 * card, and those of the skipped stops are `ignored` (issue 333): the reason
 * the label gives for them is not "nothing to play".
 */
export function passStopOf(
  session: GameSession,
  viewer: PlayerId,
  options: SessionOptions,
  settle: (moved: GameSession, onIgnored: (step: Step) => void) => GameSession,
): PassStop | null {
  const decision = session.pending;
  if (decision === null || decision.kind !== 'priority' || decision.player !== viewer) return null;
  if (session.state.stack.length > 0) return null;
  const at = passIndex(decision);
  if (at === null) return null;
  const { number: turn, step } = session.state.turn;
  const seen = new Set<Step>();
  const stand = botSeat(standIn(turn, seen));
  const quiet: GameSession = {
    ...session,
    seats: [viewer === 0 ? session.seats[0] : stand, viewer === 1 ? session.seats[1] : stand],
  };
  // The viewer's own stops passed on the way, other than the step pressed in
  // and the step landed in. Under full control nothing is passed for the
  // player, so nothing is skipped.
  const settings = options.seatAutoPass?.[viewer] ?? options.autoPass;
  const side = sideFor(session.state, viewer);
  const ignoredAt = new Set<Step>();
  const passedFor = (landing: Step | null): { skips: readonly Step[]; ignored: readonly Step[] } => {
    const skips =
      settings === undefined || !settings.enabled
        ? []
        : STEPS.filter(
            (one) => one !== step && one !== landing && seen.has(one) && hasStop(settings.stops, side, one),
          );
    return { skips, ignored: skips.filter((one) => ignoredAt.has(one)) };
  };
  const onIgnored = (at: Step): void => {
    ignoredAt.add(at);
  };
  let landed: GameSession;
  try {
    landed = settle(choose(quiet, at, { ...options, watchBeats: NO_BEATS }), onIgnored);
  } catch (cause: unknown) {
    if (cause instanceof PastThisTurn) return { kind: 'endTurn', ...passedFor(null) };
    throw cause;
  }
  if (landed.result !== null || landed.pending === null) return null;
  if (landed.state.turn.number !== turn) return { kind: 'endTurn', ...passedFor(null) };
  if (landed.state.turn.step === step) return null;
  return { kind: 'step', step: landed.state.turn.step, ...passedFor(landed.state.turn.step) };
}

/**
 * What the pass says about where it stops: the destination and the skipped
 * stops as two lines to draw, `text` as one line for a test or a log, and a
 * sentence to hear.
 */
export interface PassStopLabel {
  readonly where: string;
  readonly skips: string | null;
  readonly text: string;
  readonly name: string;
}

/**
 * The sub-label the pass draws under its word, in the phase bar's own short
 * step names (`stepAbbreviation`), so the label and the node it points at say
 * the same thing. A skipped stop goes on a line of its own under the
 * destination: in the ask column the button is about 130px wide, and the two as
 * one line measured 175px at 1024x768, so an ellipsis would have eaten the
 * skip, which is the half the player needs. The accessible name carries the
 * same words and then says why.
 */
export function passStopLabel(stop: PassStop): PassStopLabel {
  const where = stop.kind === 'endTurn' ? 'End turn' : `Go to ${stepAbbreviation(stop.step)}`;
  if (stop.skips.length === 0) return { where, skips: null, text: where, name: where };
  const skips = `skips ${stop.skips.map(stepAbbreviation).join(', ')}`;
  return { where, skips, text: `${where} · ${skips}`, name: `${where}, ${skips}: ${skipReason(stop)}` };
}

/**
 * Why the skipped stops asked nothing: nothing to play, or only cards the
 * player ignored for stops (issue 333). Split by step when a press passes both
 * kinds, so neither reason is said of a stop it is not true of.
 */
function skipReason(stop: PassStop): string {
  const empty = stop.skips.filter((one) => !stop.ignored.includes(one));
  if (stop.ignored.length === 0)
    return `nothing to play ${stop.skips.length === 1 ? 'there' : 'at those stops'}`;
  if (empty.length === 0) {
    return `only ignored cards to play ${stop.ignored.length === 1 ? 'there' : 'at those stops'}`;
  }
  const at = (steps: readonly Step[]): string => steps.map(stepAbbreviation).join(', ');
  return `nothing to play at ${at(empty)}, only ignored cards at ${at(stop.ignored)}`;
}
