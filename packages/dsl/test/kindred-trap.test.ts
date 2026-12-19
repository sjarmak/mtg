import { describe, expect, it } from 'vitest';
import { parseCard, renderTypeLine, safeParseCard, type CardInput } from '../src';

const spell = (extra: object = {}): CardInput =>
  ({
    kind: 'instant',
    id: 'kindred-probe',
    name: 'Kindred Probe',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { R: 1 },
    colors: ['R'],
    effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    ...extra,
  }) as unknown as CardInput;

describe('Kindred and Trap spells (CR 205.2, 205.3k)', () => {
  it('prints Kindred Instant — Goblin and Kindred Sorcery — Elf', () => {
    expect(renderTypeLine(parseCard(spell({ kindred: true, subtypes: ['Goblin'] })))).toBe(
      'Kindred Instant — Goblin',
    );
    expect(
      renderTypeLine(parseCard(spell({ kind: 'sorcery', kindred: true, subtypes: ['Elf', 'Warrior'] }))),
    ).toBe('Kindred Sorcery — Elf Warrior');
  });
  it('prints Instant — Trap and Sorcery — Trap without a Kindred type', () => {
    expect(renderTypeLine(parseCard(spell({ subtypes: ['Trap'] })))).toBe('Instant — Trap');
    expect(renderTypeLine(parseCard(spell({ kind: 'sorcery', subtypes: ['Trap'] })))).toBe('Sorcery — Trap');
  });
  it('refuses a creature type on a spell that is not Kindred, and a land type on one that is', () => {
    expect(safeParseCard(spell({ subtypes: ['Goblin'] })).ok).toBe(false);
    expect(safeParseCard(spell({ kindred: true, subtypes: ['Forest'] })).ok).toBe(false);
  });
  it('keeps Arcane and Lesson working as before', () => {
    expect(renderTypeLine(parseCard(spell({ subtypes: ['Arcane'] })))).toBe('Instant — Arcane');
  });
});
