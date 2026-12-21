import type { ObjectId, PlayerId } from './ids';
import { opponentOf } from './ids';
import type { Trace } from './trace';
import { withState } from './trace';
import { tryObject } from './zones';

const COMBAT_STEPS: readonly string[] = [
  'declareAttackers',
  'declareBlockers',
  'firstStrikeDamage',
  'combatDamage',
];

export function putAttackingTokens(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  tokens: readonly ObjectId[],
): Trace {
  const inCombat = trace.state.combat.attacks;
  const sourceAttack = inCombat.find((attack) => attack.oid === sourceOid);
  const defender = sourceAttack?.defender ?? opponentOf(controller);
  const joining = tokens.filter((oid) => tryObject(trace.state, oid)?.zone === 'battlefield');
  if (
    joining.length === 0 ||
    trace.state.turn.active !== controller ||
    !COMBAT_STEPS.includes(trace.state.turn.step)
  )
    return trace;
  return withState(trace, {
    ...trace.state,
    combat: {
      ...trace.state.combat,
      attacks: [...inCombat, ...joining.map((oid) => ({ oid, defender }))],
    },
  });
}
