import { describe, expect, it } from 'vitest';
import type { Effect } from '@mtg/dsl';
import { transpileEffect } from '@mtg/forge-export';

describe('a keyword grant that lasts until your next turn, exported', () => {
  it('writes the corpus Pump line with Duration$ UntilYourNextTurn', () => {
    const effect = {
      kind: 'grantKeywordUntilEndOfTurn',
      keyword: 'indestructible',
      duration: 'untilYourNextTurn',
      target: { kind: 'targetCreature' },
    } as Effect;
    const result = transpileEffect(effect, 'tst-shield', 'abilities[0].effects[0]');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.ability.api).toBe('Pump');
    expect(result.value.ability.params).toContainEqual(['Duration', 'UntilYourNextTurn']);
    expect(result.value.ability.params).toContainEqual(['KW', 'Indestructible']);
  });
});
