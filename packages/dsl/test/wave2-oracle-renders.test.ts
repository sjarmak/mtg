import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src/index';

function sorceryWith(effect: Record<string, unknown>): CardInput {
  return {
    kind: 'sorcery',
    id: 'tst-w2-sorc',
    name: 'Test Sorcery',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['U'],
    manaCost: { generic: 1, U: 1 },
    effects: [effect],
  } as CardInput;
}

describe('Wave 2 Oracle text renderers describe filters and actions without matching placeholders', () => {
  it('renders lookTopSelect without printedClause (Narset -2 and multi-card filters)', () => {
    const narsetText = renderOracleText(
      parseCard({
        kind: 'planeswalker',
        id: 'tst-w2-narset',
        name: 'Narset, Parter of Veils',
        supertypes: ['legendary'],
        subtypes: ['Narset'],
        manaCost: { generic: 1, U: 2 },
        colors: ['U'],
        startingLoyalty: 5,
        rarity: 'uncommon',
        set: { code: 'TST', collectorNumber: 2 },
        abilities: [
          {
            kind: 'activated',
            loyaltyCost: -2,
            cost: { mana: {} },
            effects: [
              {
                kind: 'lookTopSelect',
                count: 4,
                take: 1,
                filter: { excludeCardTypes: ['creature', 'land'] },
                destination: 'hand',
                rest: 'randomBottom',
              },
            ],
          },
        ],
      }),
    );
    expect(narsetText).toContain('noncreature, nonland card');
    expect(narsetText).toContain('into your hand');
    expect(narsetText).not.toContain('matching');

    const cocoText = renderOracleText(
      parseCard(
        sorceryWith({
          kind: 'lookTopSelect',
          count: 6,
          take: 2,
          filter: { cardTypes: ['creature'], maxManaValue: 3 },
          destination: 'battlefield',
          rest: 'bottom',
        }),
      ),
    );
    expect(cocoText).toContain('up to two creature cards with mana value 3 or less');
    expect(cocoText).toContain('onto the battlefield');
    expect(cocoText).not.toContain('matching');
  });

  it('renders pareto35c lookTopPick non-filtered and multi-pick clauses cleanly', () => {
    const forbiddenText = renderOracleText(
      parseCard(
        sorceryWith({
          kind: 'pareto35cActivatedZoneAction',
          mode: 'lookTopPick',
          lookCount: 4,
          pickCount: 1,
          destination: 'hand',
          restDestination: 'graveyard',
        }),
      ),
    );
    expect(forbiddenText).toBe(
      'Look at the top four cards of your library. Put one of them into your hand and the rest into your graveyard.',
    );
    expect(forbiddenText).not.toContain('matching');
  });

  it('renders target-player top-library look effects cleanly for targetOpponent and targetPlayer', () => {
    const jacePlusTwo = renderOracleText(
      parseCard(
        sorceryWith({
          kind: 'lookAtTopOfTargetPlayersLibraryMayPutOnBottom',
          target: { kind: 'targetPlayer' },
        }),
      ),
    );
    expect(jacePlusTwo).toBe(
      "Look at the top card of target player's library. You may put that card on the bottom of that player's library.",
    );

    const witchText = renderOracleText(
      parseCard(
        sorceryWith({
          kind: 'lookAtTopOfTargetOpponentsLibraryExileOne',
          count: 2,
          target: { kind: 'targetOpponent' },
        }),
      ),
    );
    expect(witchText).toBe("Look at the top two cards of target opponent's library, then exile one of them.");
    expect(witchText).not.toContain('matching');
  });
});
