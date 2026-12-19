import { describe, expect, it } from 'vitest';
import { parseCard, renderTypeLine, type CardInput } from '../src';

const card = (extra: object = {}): CardInput =>
  ({
    kind: 'enchantment',
    id: 'enchantment-artifact-probe',
    name: 'Probe Totem',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, W: 1 },
    colors: ['W'],
    supertypes: ['legendary'],
    artifact: true,
    ...extra,
  }) as unknown as CardInput;

describe('Legendary Enchantment Artifact (CR 205.2)', () => {
  it('prints the type line in Oracle order', () => {
    expect(renderTypeLine(parseCard(card()))).toBe('Legendary Enchantment Artifact');
  });

  it('prints a plain enchantment as before', () => {
    expect(renderTypeLine(parseCard(card({ artifact: undefined, supertypes: [] })))).toBe('Enchantment');
  });
});
