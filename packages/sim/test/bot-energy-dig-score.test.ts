/**
 * Two effect kinds whose capability rows point at a scoring arm that did not
 * know them.
 *
 * `payEnergy` carries `targetScoring: 'pump'` because its any-amount mode
 * scales a target creature's P/T (Die Young), but the pump arm only read
 * `pumpUntilEndOfTurn` and threw. The reveal-top-land-or-hand effect carries
 * `targetScoring: 'libraryDig'`, but the library-dig arm only read the search
 * and exile-top kinds and threw. A deck that plays either (KLD/AER's
 * black-green-counters, ORI's red-green-creature-ramp) crashed the sweep on
 * the first target scored, so both are scored through the exported
 * `scoreTargets` here — the same whole-path shape `count-matching-score.test.ts`
 * uses.
 */
import { describe, expect, it } from 'vitest';
import type { Effect } from '@mtg/dsl';
import type { GameState, ObjectId } from '@mtg/kernel';
import { lookupObject, scenario } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG } from '@mtg/sim';
import { scoreTargets } from '../src/policies/target';
import { creature, sorcery } from './cards';

const config = DEFAULT_GREEDY_CONFIG;

const DIE_YOUNG: Effect = {
  kind: 'payEnergy',
  mode: 'anyAmountTargetStat',
  target: { kind: 'targetCreature' },
  powerPerEnergy: -1,
  toughnessPerEnergy: -1,
  grantEnergyFirst: 2,
};

const REVEAL_TOP: Effect = { kind: 'revealTopCardPutLandOntoBattlefieldOtherwiseHand' };

function board(energy: number, librarySize = 3): { state: GameState; bear: ObjectId } {
  const state = scenario({
    life: [20, 20],
    battlefield: [{ card: creature('Hill Giant', 3, 3), controller: 1 as const }],
    libraries: [Array.from({ length: librarySize }, (_, i) => creature(`Top ${String(i)}`, 1, 1)), []],
  }).state;
  const bear = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.name === 'Hill Giant')!;
  const seats = state.players.map((seat, index) => (index === 0 ? { ...seat, energy } : seat));
  return {
    state: { ...state, players: [seats[0]!, seats[1]!] },
    bear,
  };
}

function scoreDieYoung(energy: number): number {
  const { state, bear } = board(energy);
  return scoreTargets(
    state,
    0,
    sorcery('Die Young', [DIE_YOUNG], { generic: 1, B: 1 }, ['B']),
    [{ kind: 'permanent', oid: bear }],
    config.cast,
    config.target,
    config.race,
  );
}

describe('a payEnergy any-amount pump reaching the targeting policy', () => {
  it('prices the seat energy it already holds plus the grant: -2/-2 does not kill a 3/3, -4/-4 does', () => {
    expect(scoreDieYoung(2)).toBeGreaterThan(scoreDieYoung(0));
    expect(scoreDieYoung(2)).toBeGreaterThan(0);
  });
});

describe('the reveal-top-land-or-hand dig reaching the targeting policy', () => {
  it('is worth a card with a library to draw from and nothing with an empty one', () => {
    const full = board(0, 3).state;
    const empty = board(0, 0).state;
    const card = sorcery('Courser Reveal', [REVEAL_TOP], { generic: 2, G: 1 }, ['G']);
    expect(scoreTargets(full, 0, card, [], config.cast, config.target, config.race)).toBeCloseTo(
      config.target.cardDrawValue,
    );
    expect(scoreTargets(empty, 0, card, [], config.cast, config.target, config.race)).toBe(0);
  });
});
