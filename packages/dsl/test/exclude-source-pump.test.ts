import { describe, expect, it } from 'vitest';
import type { CardInput } from '@mtg/dsl';
import { CardEffectSchema, parseCard, renderEffect, validateCard } from '@mtg/dsl';

const sweep = (extra: object = {}) => ({
  kind: 'pumpUntilEndOfTurn',
  power: 1,
  toughness: 1,
  scope: 'permanentsYouControl',
  scopeFilter: { cardTypes: ['creature'] },
  excludeSource: true,
  target: { kind: 'noTarget' },
  ...extra,
});

const creatureWith = (effect: object): CardInput =>
  ({
    kind: 'creature',
    id: 'exclude-source',
    name: 'Source',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2 },
    colors: [],
    power: 2,
    toughness: 2,
    abilities: [{ kind: 'activated', cost: { mana: {}, tapSelf: true }, effects: [effect] }],
  }) as unknown as CardInput;

const spellWith = (effect: object): CardInput =>
  ({
    kind: 'instant',
    id: 'exclude-source-spell',
    name: 'Source',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 2 },
    manaCost: { W: 1 },
    colors: ['W'],
    effects: [effect],
  }) as unknown as CardInput;

describe('excludeSource on an untargeted creature pump', () => {
  it('validates inside a permanent ability', () => {
    expect(validateCard(parseCard(creatureWith(sweep())))).toEqual([]);
  });

  it.each([
    ['a different scope', { scope: 'allPermanents' }],
    ['a non-creature filter', { scopeFilter: { cardTypes: ['artifact'] } }],
    ['a missing filter', { scopeFilter: undefined }],
    ['a targeted effect', { scope: undefined, scopeFilter: undefined, target: { kind: 'targetCreature' } }],
    ['both exclusions', { excludeReferent: true }],
  ])('refuses %s', (_label, extra) => {
    expect(() => validateCard(parseCard(creatureWith(sweep(extra))))).toThrow();
  });

  it('refuses a spell, which has no battlefield source', () => {
    expect(() => validateCard(parseCard(spellWith(sweep())))).toThrow(/EFFECT_ILLEGAL_ON_CARD_TYPE/);
  });
});

describe('excludeSource on an untargeted creature pump prints "other"', () => {
  const render = (extra: object = {}) => renderEffect(CardEffectSchema.parse(sweep(extra)), 'Probe');

  it('prints the excluded group with "other" and the unexcluded group without it', () => {
    expect(render()).toBe('Other creatures you control get +1/+1 until end of turn.');
    expect(render({ excludeSource: undefined })).toBe('Creatures you control get +1/+1 until end of turn.');
  });

  it('keeps "other" ahead of the filter adjectives and the pumped values', () => {
    expect(
      render({ power: 0, toughness: 1, scopeFilter: { cardTypes: ['creature'], excludeColors: ['B'] } }),
    ).toBe('Other nonblack creatures you control get +0/+1 until end of turn.');
  });

  it('prints "other" before a keyword grant that rides on the pump', () => {
    expect(render({ power: 1, toughness: 0, keyword: 'haste' })).toBe(
      'Other creatures you control get +1/+0 and gain haste until end of turn.',
    );
  });
});
