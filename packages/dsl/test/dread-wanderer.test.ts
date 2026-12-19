import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

const wanderer = (extra: Record<string, unknown> = {}): CardInput =>
  ({
    kind: 'creature',
    id: 'dread-wanderer-probe',
    name: 'Dread Wanderer',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { B: 1 },
    colors: ['B'],
    subtypes: ['Zombie', 'Knight'],
    power: 2,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        activationZone: 'graveyard',
        cost: { mana: { generic: 2, B: 1 } },
        effects: [{ kind: 'returnSourceFromGraveyard', destination: 'battlefield' }],
        printedSourceReference: 'thisCard',
        activateOnlyAsSorcery: true,
        activateOnlyIfHandSizeAtMost: 1,
        ...extra,
      },
    ],
  }) as unknown as CardInput;

describe('Dread Wanderer', () => {
  it('prints its graveyard activation with the hand-size restriction', () => {
    expect(renderOracleText(parseCard(wanderer()))).toContain(
      'Return this card from your graveyard to the battlefield. Activate only as a sorcery and only if you have one or fewer cards in hand.',
    );
  });

  it('prints an empty-hand restriction as "no cards in hand"', () => {
    expect(
      renderOracleText(
        parseCard(wanderer({ activateOnlyAsSorcery: undefined, activateOnlyIfHandSizeAtMost: 0 })),
      ),
    ).toContain('Activate only if you have no cards in hand.');
  });
});
