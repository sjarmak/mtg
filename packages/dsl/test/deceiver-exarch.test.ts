import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

const exarch = {
  kind: 'creature',
  id: 'deceiver-exarch-probe',
  name: 'Deceiver Exarch',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  subtypes: ['Cleric'],
  keywords: ['flying'],
  power: 1,
  toughness: 4,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [],
      modes: [
        { effects: [{ kind: 'untapPermanent', target: { kind: 'targetPermanentYouControl' } }] },
        { effects: [{ kind: 'tapPermanent', target: { kind: 'targetPermanentOpponentControls' } }] },
      ],
    },
  ],
} as unknown as CardInput;

describe('Deceiver Exarch', () => {
  it('prints both modes with their controller-qualified permanent targets', () => {
    const text = renderOracleText(parseCard(exarch));
    expect(text).toContain('Untap target permanent you control.');
    expect(text).toContain('Tap target permanent an opponent controls.');
  });
});
