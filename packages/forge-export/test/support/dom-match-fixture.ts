/** Dominaria whole-game probe fixture: one basic, one audited creature, the seeds its receipts bind. */
import type { PrintedMatchFixture } from './printed-match-probes';

export const DOM_MATCH_FIXTURE: PrintedMatchFixture = {
  format: 'dom',
  title: 'DOM',
  land: 'Forest',
  creature: 'Llanowar Elves',
  creatureManaValue: 1,
  seeds: {
    engineStarts: 'dom-local-pregame-v2',
    localToss: '1514',
    nativePriority: 'dom-native-priority-v1',
  },
};
