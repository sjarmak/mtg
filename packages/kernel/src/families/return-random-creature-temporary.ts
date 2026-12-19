import { printedCardTypes, type Keyword } from '@mtg/dsl';
import { onlyObject } from '../continuous';
import type { EffectExecution } from '../effects';
import { continuousEffectId } from '../ids';
import { nextBelow } from '../rng';
import { putObject, withState } from '../trace';
import { getObject, moveObject, tryObject } from '../zones';

/** Kheru Lich Lord: return a random creature card from your graveyard with keywords + EOT exile + leave-exile replacement. */
export const returnRandomCreatureTemporaryExecution = {
  returnRandomCreatureFromGraveyardExileEot: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const graveyard = ctx.trace.state.players[ctx.controller].graveyard;
      const creatures = graveyard.filter((oid) =>
        printedCardTypes(getObject(ctx.trace.state, oid).card).includes('creature'),
      );
      if (creatures.length === 0) return ctx.trace;
      const [pickIndex, nextRng] = nextBelow(ctx.trace.state.rng, creatures.length);
      const chosenOid = creatures[pickIndex]!;
      let current = withState(ctx.trace, { ...ctx.trace.state, rng: nextRng });
      current = moveObject(current, chosenOid, 'battlefield', { controller: ctx.controller });
      const arrived = tryObject(current.state, chosenOid);
      if (arrived === undefined || arrived.zone !== 'battlefield') return current;
      const stateWithFlag = putObject(current.state, {
        ...arrived,
        exileInsteadOfLeavingBattlefield: true,
      });
      const timestamp = stateWithFlag.nextId;
      const granted = {
        id: continuousEffectId(timestamp),
        kind: 'abilityChange' as const,
        layer: '6' as const,
        timestamp,
        sourceOid: ctx.sourceOid,
        duration: 'permanent' as const,
        affects: onlyObject(chosenOid),
        enabledWhile: null,
        addKeywords: [...(effect.grantKeywords as readonly Keyword[])],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      return withState(current, {
        ...stateWithFlag,
        nextId: timestamp + 1,
        continuous: [...stateWithFlag.continuous, granted],
        delayedEndOfTurnExiles: [
          ...(stateWithFlag.delayedEndOfTurnExiles ?? []),
          {
            oid: chosenOid,
            incarnation: arrived.incarnation ?? 0,
            controller: ctx.controller,
          },
        ],
      });
    },
  },
} satisfies {
  readonly returnRandomCreatureFromGraveyardExileEot: EffectExecution<'returnRandomCreatureFromGraveyardExileEot'>;
};
