import { cardManaValue } from '@mtg/dsl';
import { counterStackEntry } from '../counter';
import type { EffectExecution } from '../effects';
import { spellCard } from '../stack-spell';

export const pareto23bBattleboxExecution = {
  counterSpellIfManaValueEqualsX: {
    recheck: 'spellOnStack' as const,
    apply: (_effect, ctx) => {
      const { target, trace } = ctx;
      if (target === null || target.kind !== 'spell') return trace;
      const entry = trace.state.stack.find((candidate) => candidate.oid === target.oid);
      if (entry === undefined || entry.ability !== null) return trace;
      const card = spellCard(trace.state, entry);
      if (card === null) return trace;
      // CR 202.3e: while a spell with {X} in its mana cost is on the stack, its mana value includes X.
      const xContribution =
        card.kind !== 'land' && card.manaCost.hasX ? (card.manaCost.xSymbols ?? 1) * (entry.x ?? 0) : 0;
      const mv = cardManaValue(card) + xContribution;
      if (mv !== (ctx.x ?? 0)) return trace;
      return counterStackEntry(
        trace,
        target.oid,
        ctx.sourceOid,
        ctx.sourceCard ?? ctx.sourceOid,
        'graveyard',
      );
    },
  },
} satisfies {
  readonly counterSpellIfManaValueEqualsX: EffectExecution<'counterSpellIfManaValueEqualsX'>;
};
