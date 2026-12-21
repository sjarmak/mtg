import { describe, expect, it } from 'vitest';
import { lookupObject, validateAction } from '@mtg/kernel';
import {
  DECISION_BENCHMARK_DEFINITIONS,
  materializeDecisionBenchmark,
  runDecisionBenchmark,
  STRONG_BOT_CONFIG,
} from '@mtg/sim';

describe('native decision benchmark', { timeout: 60_000 }, () => {
  it('materializes 12 reproducible positions across all 4 tactical categories with zero hidden info', () => {
    expect(DECISION_BENCHMARK_DEFINITIONS).toHaveLength(12);
    const materialized = materializeDecisionBenchmark();
    expect(materialized).toHaveLength(12);

    const categories = new Set(materialized.map((position) => position.category));
    expect(categories).toEqual(new Set(['combat-math', 'instant-interaction', 'sequencing', 'wide-board']));

    const main = materialized.filter((position) => position.split === 'main');
    const confirmation = materialized.filter((position) => position.split === 'confirmation');
    expect(main).toHaveLength(9);
    expect(confirmation).toHaveLength(3);

    for (const position of materialized) {
      expect(position.legalChoices.length).toBeGreaterThan(0);
      for (const action of position.legalChoices) {
        expect(validateAction(position.privilegedState, action)).toBeNull();
      }
      // Safe seat projection must conceal both libraries, opponent hand, rng, and seed.
      const obs = position.visibleState;
      expect(obs.config.seed).toBe('');
      expect(obs.rng).toEqual({ a: 0, b: 0, c: 0, d: 0 });
      const oppSeat = position.actingSeat === 0 ? 1 : 0;
      for (const oid of obs.players[oppSeat].hand) {
        expect(lookupObject(obs.objects, oid)).toBeUndefined();
      }
      for (const seat of [0, 1] as const) {
        for (const oid of obs.players[seat].library) {
          expect(lookupObject(obs.objects, oid)).toBeUndefined();
        }
      }
    }
  });

  it('keeps strong-bot wins and known misses as explicit regression assertions on main positions', () => {
    const report = runDecisionBenchmark(STRONG_BOT_CONFIG);
    const byId = new Map(report.rows.map((row) => [row.id, row]));

    // Positions where greedy fails and strong must continue to pass:
    for (const id of [
      'combat-pump-lethal',
      'combat-survival-chump',
      'combat-ambush-block-with-pump',
      'seq-equip-over-creature-lethal',
      'seq-sorcery-pump-over-creature-lethal',
    ]) {
      const row = byId.get(id)!;
      expect(row.greedy.legal).toBe(true);
      expect(row.greedy.passed).toBe(false);
      expect(row.strong.legal).toBe(true);
      expect(row.strong.passed).toBe(true);
    }

    // Interaction & wide-board lethal positions where strong must pass:
    for (const id of [
      'instant-counter-lethal-flier',
      'instant-removal-lethal-attacker',
      'wide-priority-lethal-burn',
    ]) {
      const row = byId.get(id)!;
      expect(row.strong.legal).toBe(true);
      expect(row.strong.passed).toBe(true);
    }

    // Explicit known miss: legal.ts only enumerates single-blocker options on 6v5, so neither bot spreads 5 chumps.
    const wideSpread = byId.get('wide-survival-spread-block')!;
    expect(wideSpread.greedy.legal).toBe(true);
    expect(wideSpread.strong.legal).toBe(true);
    expect(wideSpread.greedy.passed).toBe(false);
    expect(wideSpread.strong.passed).toBe(false);

    expect(report.mainSummary).toEqual({ total: 9, greedyPassed: 3, strongPassed: 8 });
  });

  it('evaluates the 3 untouched confirmation positions separately', () => {
    const report = runDecisionBenchmark(STRONG_BOT_CONFIG);
    const confirmation = report.rows.filter((row) => row.split === 'confirmation');
    expect(confirmation).toHaveLength(3);
    for (const row of confirmation) {
      expect(row.greedy.legal).toBe(true);
      expect(row.strong.legal).toBe(true);
      expect(row.strong.passed).toBe(true);
    }
    expect(report.confirmationSummary).toEqual({ total: 3, greedyPassed: 3, strongPassed: 3 });
  });
});
