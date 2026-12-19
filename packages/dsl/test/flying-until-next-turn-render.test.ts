import { describe, expect, it } from 'vitest';
import { CardEffectSchema, renderEffect } from '../src';

const put = (extra: object = {}) =>
  CardEffectSchema.parse({
    kind: 'putCounters',
    counter: 'plusOnePlusOne',
    count: 1,
    scope: 'permanentsYouControl',
    scopeFilter: { cardTypes: ['creature'] },
    target: { kind: 'noTarget' },
    ...extra,
  });

describe('a counter placement that grants flying until your next turn', () => {
  it('appends the grant sentence only when the flag is set', () => {
    expect(renderEffect(put({ grantFlyingUntilYourNextTurn: true }), 'Probe')).toBe(
      'Put a +1/+1 counter on each creature you control. Those creatures gain flying until your next turn.',
    );
    expect(renderEffect(put(), 'Probe')).toBe('Put a +1/+1 counter on each creature you control.');
  });

  it('keeps the end-of-turn keyword sentence for the existing keyword field', () => {
    expect(renderEffect(put({ keyword: 'flying' }), 'Probe')).toBe(
      'Put a +1/+1 counter on each creature you control. Those creatures gain flying until end of turn.',
    );
  });
});
