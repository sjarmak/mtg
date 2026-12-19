import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '../src';

const creature = (extra: Record<string, unknown> = {}, name = 'Probe Wisp') =>
  parseCard({
    kind: 'creature',
    id: 'tst-devoid',
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, R: 1 },
    colors: extra.devoid === true ? [] : ['R'],
    power: 2,
    toughness: 1,
    ...extra,
  });

const LINE = 'Devoid (This card has no color.)';

describe('the devoid marker', () => {
  it('prints the exact paragraph on the marker alone', () => {
    expect(renderOracleText(creature({ devoid: true }))).toBe(LINE);
  });

  it('prints the paragraph above the card’s keywords', () => {
    const text = renderOracleText(creature({ devoid: true, keywords: ['flying'] }));
    expect(text.split('\n')[0]).toBe(LINE);
    expect(text).toContain('Flying');
  });

  it('prints nothing without the marker, whatever the name or colors say', () => {
    expect(renderOracleText(creature())).toBe('');
    expect(renderOracleText(creature({}, 'Devoid Wisp'))).toBe('');
  });

  it('renders Devoid on instants, sorceries, and enchantments above their rules text', () => {
    const instant = parseCard({
      kind: 'instant',
      id: 'tst-devoid-instant',
      name: 'Void Bolt',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 1, R: 1 },
      colors: [],
      devoid: true,
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    });
    expect(renderOracleText(instant)).toBe(`${LINE}\nVoid Bolt deals 3 damage to any target.`);

    const sorcery = parseCard({
      kind: 'sorcery',
      id: 'tst-devoid-sorcery',
      name: 'Void Draw',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: { generic: 2, U: 1 },
      colors: [],
      devoid: true,
      effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
    });
    expect(renderOracleText(sorcery)).toBe(`${LINE}\nDraw two cards.`);

    const enchantment = parseCard({
      kind: 'enchantment',
      id: 'tst-devoid-enchantment',
      name: 'Void Aura',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 4 },
      manaCost: { generic: 1, B: 1 },
      colors: [],
      devoid: true,
      subtypes: ['Aura'],
      aura: { enchant: 'creature', modifications: [{ kind: 'cantBlock' }] },
    });
    expect(renderOracleText(enchantment).split('\n')[0]).toBe(LINE);
  });

  it('keeps the colored cost with the marker and refuses what the marker does not allow', () => {
    expect(creature({ devoid: true })).toEqual(
      expect.objectContaining({ manaCost: expect.objectContaining({ R: 1 }) }),
    );
    expect(() => creature({ devoid: true, colors: ['R'] })).toThrow();
    expect(() => creature({ colors: [] })).toThrow();
    expect(() => creature({ devoid: false })).toThrow();
    expect(() => creature({ devoid: 'yes' })).toThrow();
  });
});
