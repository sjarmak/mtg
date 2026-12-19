import type { PlayInteraction, PlayDefender } from '@mtg/engine';
import { seatEvents, seatState } from '@mtg/kernel';
import type { Decision, GameSession, PlayerId } from '@mtg/kernel';

type LegalAction = Decision['options'][number];

function objectAction(action: LegalAction, move: string): PlayInteraction['objectActions'][number][] {
  switch (action.type) {
    case 'playLand':
      return [{ oid: action.oid, move, category: 'play' }];
    case 'castSpell':
    case 'beginCastSpell':
      return [{ oid: action.oid, move, category: 'cast' }];
    case 'activateAbility':
      return [{ oid: action.oid, move, category: 'ability' }];
    case 'activateManaAbility':
      return [{ oid: action.oid, move, category: 'mana' }];
    case 'declareAttackers':
      return action.attackers.map(({ oid }) => ({ oid, move, category: 'combat' }));
    case 'declareBlockers':
      return action.blocks.map(({ blocker }) => ({ oid: blocker, move, category: 'combat' }));
    default:
      return [];
  }
}

function exactTargets(action: LegalAction): readonly PlayDefender[] {
  if (action.type === 'choosePluralTarget') {
    return action.target === null ? [] : [targetRef(action.target)];
  }
  if (!('targets' in action)) return [];
  const all = [
    ...action.targets,
    ...('multiTargets' in action ? Object.values(action.multiTargets ?? {}).flat() : []),
  ];
  return all.flatMap((target) => (target === null ? [] : [targetRef(target)]));
}

function targetRef(
  target: NonNullable<Extract<LegalAction, { type: 'choosePluralTarget' }>['target']>,
): PlayDefender {
  return target.kind === 'player' ? { seat: target.player } : { oid: target.oid };
}

/** Actor-only product projection. Exact targets never include the source or cost payments. */
export function nativeConstructedView(session: GameSession, viewer: PlayerId) {
  const key = `constructed:${String(viewer)}:${String(session.decisions)}`;
  const state = seatState(session.state, viewer, key);
  const pending = session.pending?.player === viewer ? session.pending : null;
  const options = (pending?.options ?? []).map((action, index) => ({
    id: String(index),
    targets: exactTargets(action),
  }));
  const moveOf = (type: LegalAction['type']): string | null => {
    const index = pending?.options.findIndex((action) => action.type === type) ?? -1;
    return index < 0 ? null : String(index);
  };
  const play: PlayInteraction = {
    turnStep: state.turn.step,
    passPriority: moveOf('passPriority'),
    concede: moveOf('concede'),
    objectActions: (pending?.options ?? []).flatMap((action, index) => objectAction(action, String(index))),
    seatActions: options.flatMap(({ id, targets }) =>
      [...new Set(targets.flatMap((target) => ('seat' in target ? [target.seat] : [])))].map((seat) => ({
        seat,
        move: id,
      })),
    ),
    ...(pending?.kind === 'mulligan' ? { promptRole: 'opening-hand' } : {}),
  };
  return {
    viewer,
    state,
    events: seatEvents(session.events, viewer, key),
    decision: pending === null ? null : { options, complete: pending.complete },
    play,
  };
}
