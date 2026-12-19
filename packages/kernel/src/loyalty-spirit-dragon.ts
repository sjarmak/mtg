import { cardManaValue, isPermanentCard } from '@mtg/dsl';
import type { ObjectId } from './ids';
import { tallyThrough } from './effects';
import { characteristicsOf, copiableValuesOf } from './layers';
import { applyResolutionEffects } from './scry';
import type { PendingRevealedHandChoice } from './state';
import { withTurn } from './turn';
import type { Trace } from './trace';
import { withState } from './trace';
import { departTogether, moveObject, moveObjectsToBattlefieldSimultaneously, tryObject } from './zones';

export function exileColoredPermanentsManaValueChosenX(trace: Trace, x: number | null): Trace {
  if (x === null) throw new Error('colored-permanent exile needs an announced loyalty X');
  const members = trace.state.battlefield.filter(
    (oid) =>
      characteristicsOf(trace.state, oid).colors.length > 0 &&
      cardManaValue(copiableValuesOf(trace.state, oid)) <= x,
  );
  return departTogether(trace, (start) =>
    members.reduce((current, oid) => moveObject(current, oid, 'exile'), start),
  );
}

export function answerSevenPermanentsChoice(
  trace: Trace,
  pending: PendingRevealedHandChoice,
  chosen: ObjectId | null,
): Trace {
  if (pending.outcome.kind !== 'putUpToSevenPermanentsOntoBattlefield')
    throw new Error('not a seven-permanent hand choice');
  const selected = chosen === null ? pending.outcome.chosen : [...pending.outcome.chosen, chosen];
  if (chosen !== null && selected.length < 7) {
    return withState(trace, {
      ...trace.state,
      pendingRevealedHandChoice: {
        ...pending,
        choosable: pending.choosable.filter((oid) => oid !== chosen),
        outcome: { ...pending.outcome, chosen: selected },
      },
    });
  }
  return finishSevenPermanentsChoice(trace, pending, selected);
}

function finishSevenPermanentsChoice(
  trace: Trace,
  pending: PendingRevealedHandChoice,
  selected: readonly ObjectId[],
): Trace {
  const { pendingRevealedHandChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, withTurn(withoutPending, { awaiting: null, awaitingPlayer: null }));
  const {
    player: _player,
    owner: _owner,
    cards: _cards,
    choosable: _choosable,
    outcome: _outcome,
    ...resolution
  } = pending;
  const entries = selected.flatMap((oid) => {
    const object = tryObject(cleared.state, oid);
    return object?.zone === 'hand' && object.owner === pending.owner && isPermanentCard(object.card)
      ? [{ oid, entry: { controller: pending.player } }]
      : [];
  });
  const entered = moveObjectsToBattlefieldSimultaneously(cleared, entries);
  const batch = entered.state.pendingBattlefieldEntryBatch;
  if (batch !== undefined)
    return withState(entered, {
      ...entered.state,
      pendingBattlefieldEntryBatch: { ...batch, resolution },
    });
  return applyResolutionEffects(
    entered,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    tallyThrough(entered, 0, pending.tally),
    pending.deferredTriggers,
    pending.sourceCard,
    0,
  );
}
