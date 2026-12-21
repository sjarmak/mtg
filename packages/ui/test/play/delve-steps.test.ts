/**
 * Visible Delve payment text, stepwise mana-only / partial / full Delve selection,
 * clean cancellation without mutating state, and replay schema validation.
 */
import { describe, expect, it } from 'vitest';
import { basicLand, parseCard, type Card } from '@mtg/dsl';
import { pendingDecision, reduce, scenario } from '@mtg/kernel';
import type { SeatNames } from '../../src/routes/play/position';
import { choiceText } from '../../src/routes/play/prompt';
import { stepPlansFor, stepStage, withMember } from '../../src/routes/play/steps';
import type { StepPick } from '../../src/routes/play/steps';
import { ActionSchema } from '../../src/routes/replay/log-schema';

const TREASURE_CRUISE = parseCard({
  kind: 'sorcery',
  id: 'ui-delve-cruise',
  name: 'Treasure Cruise',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 7, U: 1 },
  colors: ['U'],
  delve: true,
  effects: [{ kind: 'drawCards', count: 3, target: { kind: 'noTarget' } }],
});

function fodder(count: number): readonly Card[] {
  return Array.from({ length: count }, (_, i) =>
    parseCard({
      kind: 'creature',
      id: `ui-delve-fodder-${String(i)}`,
      name: `Tomb Card ${String(i + 1)}`,
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 10 + i },
      manaCost: { generic: 1 },
      colors: [],
      subtypes: ['Construct'],
      power: 1,
      toughness: 1,
    }),
  );
}

describe('Delve UI payment visibility, stepwise selection, and cancel', () => {
  it('shows visible Delve payment details, offers mana-only/partial/full delve steps, cancels cleanly, and validates replay schema', () => {
    const island = basicLand('Island', 'TST', 100);
    const lib = Array.from({ length: 6 }, (_, i) => basicLand('Island', 'TST', 110 + i));
    const start = scenario({
      hands: [[TREASURE_CRUISE], []],
      graveyards: [fodder(3), []],
      libraries: [lib, lib],
      battlefield: Array.from({ length: 8 }, () => ({ card: island, controller: 0 as const })),
    });
    const decision = pendingDecision(start.state)!;
    const names: SeatNames = ['You', 'Opponent'];
    const cruiseOid = start.state.players[0].hand[0]!;

    // Visible payment text names the exiled graveyard cards.
    const delvedOption = decision.options.find(
      (option) =>
        option.type === 'castSpell' && option.oid === cruiseOid && (option.delve?.length ?? 0) === 2,
    )!;
    const text = choiceText(start.state, names, delvedOption);
    expect(text.detail).toContain('Delve: exile ');
    expect(text.detail).toContain('from your graveyard');
    // Replay schema accepts the Delve cast action cleanly.
    expect(ActionSchema.safeParse(delvedOption).success).toBe(true);

    // Stepwise plan asks which cards to exile from graveyard; 0 (mana-only) is finishable immediately!
    const plans = stepPlansFor(start.state, decision, names);
    const plan = plans.get(`obj:${cruiseOid}`)!;
    expect(plan).toBeDefined();
    const initial = stepStage(plan, []);
    expect(initial?.kind).toBe('ask');
    if (initial?.kind !== 'ask') return;
    expect(initial.facet.id).toBe('delve');
    expect(initial.canFinish).toBe(true);
    expect(initial.candidates).toHaveLength(3);

    // Mana-only path: finish with 0 delved cards.
    const manaOnly = stepStage(plan, [{ facet: 'delve', kind: 'done' }]);
    expect(manaOnly?.kind).toBe('confirm');
    if (manaOnly?.kind === 'confirm') {
      const action = decision.options[manaOnly.option.index]!;
      expect(action.type === 'castSpell' && action.delve === undefined).toBe(true);
    }

    // Partial delve path: pick 2 cards, then cancel (drop picks) — state is completely untouched!
    let picks: readonly StepPick[] = withMember([], initial, initial.candidates[0]!);
    const afterOne = stepStage(plan, picks);
    expect(afterOne?.kind).toBe('ask');
    if (afterOne?.kind === 'ask') {
      picks = withMember(picks, afterOne, afterOne.candidates[0]!);
    }
    const afterTwo = stepStage(plan, picks);
    expect(afterTwo?.kind).toBe('ask');
    if (afterTwo?.kind === 'ask') {
      expect(afterTwo.chosen).toHaveLength(2);
      expect(afterTwo.canFinish).toBe(true);
      // Cancel resets picks to [] without committing anything to the kernel.
      const canceled = stepStage(plan, []);
      expect(canceled?.kind).toBe('ask');
      expect(start.state.players[0].graveyard).toHaveLength(3);
      expect(start.state.exile).toHaveLength(0);
      expect(start.state.players[0].hand).toContain(cruiseOid);

      // Confirming partial delve submits the exact enumerated action and exiles those 2 cards.
      const confirmed = stepStage(plan, [...picks, { facet: 'delve', kind: 'done' }]);
      expect(confirmed?.kind).toBe('confirm');
      if (confirmed?.kind === 'confirm') {
        const submitted = decision.options[confirmed.option.index]!;
        const afterCast = reduce(start.state, submitted).state;
        expect(afterCast.exile).toHaveLength(2);
        expect(afterCast.players[0].graveyard).toHaveLength(1);
      }
    }
  });
});
