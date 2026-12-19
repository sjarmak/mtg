import { expect, it } from 'vitest';
import { compileCatalogs } from '../../../dsl-coverage/tools/native-catalog';
import { compiledMomirPool, momirCoverage, playMomirGames } from '../../tools/momir-check';

const rows = compileCatalogs('packages/data/data').rows;

it('measures the share of creatures the compiler defines, with the empty Momir buckets', () => {
  const coverage = momirCoverage(rows);
  expect(coverage.compiled).toBeGreaterThan(0);
  expect(coverage.compiled).toBeLessThan(coverage.creatures);
  expect(coverage.emptyBuckets.every((x) => (coverage.byManaValue[String(x)]?.compiled ?? 0) === 0)).toBe(true);
});

it('plays seeded Momir games on the compiled creature pool and replays each from its seed', () => {
  const result = playMomirGames('compiled', compiledMomirPool(rows), 4);
  expect(result.failures).toEqual([]);
  expect(result.games).toBe(4);
}, 120_000);
