import type { EffectExecution } from '../effects';
import { linkExileToSource, moveLinkedExile } from '../source-linked-exile';
import { putObject, withState } from '../trace';
import { moveObject, tryObject } from '../zones';

export const exileTopFaceDownExecution = {
  exileTopCardFaceDownLinked: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const topOid = ctx.trace.state.players[ctx.controller].library[0];
      if (topOid === undefined) return ctx.trace;
      const moved = moveObject(ctx.trace, topOid, 'exile');
      const exiled = tryObject(moved.state, topOid);
      if (exiled?.zone !== 'exile') return moved;
      const hidden = withState(moved, putObject(moved.state, { ...exiled, faceDown: true }));
      return linkExileToSource(hidden, ctx.sourceOid, ctx.sourceBattlefieldIncarnation, [topOid]);
    },
  },
  returnLinkedExileToOwnersHands: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const live = tryObject(ctx.trace.state, ctx.sourceOid);
      const refs =
        ctx.sourceLinkedExile ??
        (live?.zone === 'battlefield' &&
        (ctx.sourceBattlefieldIncarnation === undefined ||
          (live.incarnation ?? 0) === ctx.sourceBattlefieldIncarnation)
          ? live.linkedExile
          : live?.lastKnownLinkedExile) ??
        [];
      if (refs.length === 0) return ctx.trace;
      return moveLinkedExile(ctx.trace, refs, 'hand');
    },
  },
} satisfies {
  readonly exileTopCardFaceDownLinked: EffectExecution<'exileTopCardFaceDownLinked'>;
  readonly returnLinkedExileToOwnersHands: EffectExecution<'returnLinkedExileToOwnersHands'>;
};
