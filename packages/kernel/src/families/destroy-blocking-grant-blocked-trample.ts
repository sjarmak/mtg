import type { EffectExecution } from '../effects';
import { onlyObject } from '../continuous';
import { destroyPermanent } from '../destruction';
import { continuousEffectId } from '../ids';
import { withState } from '../trace';

/** CR 509.1h / 608.2h: destroy target blocking creature; attackers it blocked gain trample until EOT (Ride Down). */
export const destroyBlockingGrantBlockedTrampleExecution = {
  destroyBlockingAndGrantBlockedTrample: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const blockerOid = ctx.target.oid;
      const blockedAttackers = ctx.trace.state.combat.blocks
        .filter((block) => block.blockers.includes(blockerOid))
        .map((block) => block.attacker);
      let current = destroyPermanent(ctx.trace, blockerOid, 'destroyEffect');
      for (const attacker of blockedAttackers) {
        const id = continuousEffectId(current.state.nextId);
        current = withState(current, {
          ...current.state,
          nextId: current.state.nextId + 1,
          continuous: [
            ...current.state.continuous,
            {
              id,
              kind: 'abilityChange',
              layer: '6',
              timestamp: current.state.nextId,
              sourceOid: ctx.sourceOid,
              duration: 'endOfTurn',
              affects: onlyObject(attacker),
              enabledWhile: null,
              addKeywords: ['trample'],
              addKeywordAbilities: [],
              removeKeywords: [],
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: false,
            },
          ],
        });
      }
      return current;
    },
  },
} satisfies {
  readonly destroyBlockingAndGrantBlockedTrample: EffectExecution<'destroyBlockingAndGrantBlockedTrample'>;
};
