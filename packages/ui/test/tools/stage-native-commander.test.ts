import { describe, expect, it } from 'vitest';
import { stageNativeCommander } from '../../tools/stage-native-commander';

describe('offline Commander staging', () => {
  it('compiles all 5 Starter Commander Decks 2022 natively with card art', async () => {
    const scd = await stageNativeCommander('scd');
    expect(scd.table.setCode).toBe('SCD');
    expect(scd.table.decks.map((d) => d.id)).toEqual([
      'chaos-incarnate',
      'draconic-destruction',
      'first-flight',
      'grave-danger',
      'token-triumph',
    ]);
    for (const deck of scd.table.decks) {
      expect(deck.cards).toHaveLength(99);
      expect(scd.table.art?.[deck.commander.id]).toMatch(/^https:\/\//);
      expect(scd.art.art[deck.commander.id]?.[0]?.href).toMatch(/^https:\/\//);
    }
  }, 120_000);
});
