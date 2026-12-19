import { describe, expect, it } from 'vitest';
import type { Effect } from '@mtg/dsl';
import { transpileEffect } from '../src/effect-script';
import { unlistedFields } from '../src/unlisted-fields';

describe('Wave 16A forge effect fields', () => {
  it('recognizes removeCounters and adjustEachCounterKind without unlisted fields and refuses unmapped export cleanly', () => {
    const removeOne = {
      kind: 'removeCounters',
      counter: 'minusOneMinusOne',
      count: 1,
      target: { kind: 'selfCreature' },
      printedPronoun: 'it',
    } as unknown as Effect;
    const adjust = {
      kind: 'adjustEachCounterKind',
      target: { kind: 'targetPermanent' },
    } as unknown as Effect;
    expect(unlistedFields(removeOne)).toEqual([]);
    expect(unlistedFields(adjust)).toEqual([]);
    expect(transpileEffect(removeOne, 'c1', 'effects[0]').ok).toBe(false);
    expect(transpileEffect(adjust, 'c2', 'effects[0]').ok).toBe(false);
  });

  it('tracks widened counter fields on gainLife, putCounters, and removeAllCounters', () => {
    const conditionalGain = {
      kind: 'gainLife',
      amount: 1,
      target: { kind: 'noTarget' },
      onlyIfCounterRemovedThisResolution: true,
    } as unknown as Effect;
    const dividedCounters = {
      kind: 'putCounters',
      counter: 'minusOneMinusOne',
      count: 2,
      target: { kind: 'targetCreature', minimum: 1, count: 2 },
      division: { kind: 'asYouChoose' },
    } as unknown as Effect;
    const removeAllMinus = {
      kind: 'removeAllCounters',
      counter: 'minusOneMinusOne',
      target: { kind: 'selfCreature' },
      printedPronoun: 'it',
    } as unknown as Effect;

    for (const effect of [conditionalGain, dividedCounters, removeAllMinus]) {
      expect(unlistedFields(effect)).toEqual([]);
      const res = transpileEffect(effect, 'c3', 'effects[0]');
      expect(res.ok).toBe(false);
    }
  });
});
