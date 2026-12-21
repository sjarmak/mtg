import { describe, expect, it } from 'vitest';
import { mana, parseCard, renderAbility, renderEffect, renderOracleText } from '../src';

const SET = { code: 'TST', collectorNumber: 1 };

function makeStoneforge(effect: Record<string, unknown>) {
  return parseCard({
    kind: 'creature',
    id: 'tst-sfm-render',
    name: 'Stoneforge Mystic',
    rarity: 'rare',
    set: SET,
    manaCost: mana({ generic: 1, W: 1 }),
    colors: ['W'],
    subtypes: ['Kor', 'Artificer'],
    power: 1,
    toughness: 2,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 1, W: 1 }), tapSelf: true, sacrificeSelf: false },
        effects: [effect],
      },
    ],
  });
}

describe('activatedCardZoneAction putCardFromHandOntoBattlefield oracle rendering', () => {
  it('renders Stoneforge Mystic ability text using the Equipment filter instead of "a matching card"', () => {
    const stoneforge = makeStoneforge({
      kind: 'activatedCardZoneAction',
      mode: 'putCardFromHandOntoBattlefield',
      cardFilter: { subtypes: ['Equipment'] },
    });
    const ability = stoneforge.abilities[0]!;
    const abilityText = renderAbility(ability, stoneforge.name);
    expect(abilityText).toBe(
      '{1}{W}, {T}: You may put an Equipment card from your hand onto the battlefield.',
    );
    expect(abilityText).not.toContain('a matching card');
    expect(renderOracleText(stoneforge)).toContain(
      '{1}{W}, {T}: You may put an Equipment card from your hand onto the battlefield.',
    );
  });

  it('renders cardTypes, a/an article, mvEqualsX, sacrificeNextEndStep, returnSelfToHandIfDo, and unfiltered fallback', () => {
    expect(
      renderEffect(
        {
          kind: 'activatedCardZoneAction',
          mode: 'putCardFromHandOntoBattlefield',
          cardFilter: { cardTypes: ['creature'] },
        },
        'Stoneforge Mystic',
      ),
    ).toBe('You may put a creature card from your hand onto the battlefield.');

    expect(
      renderEffect(
        {
          kind: 'activatedCardZoneAction',
          mode: 'putCardFromHandOntoBattlefield',
          cardFilter: { cardTypes: ['artifact'] },
        },
        'Artifact Probe',
      ),
    ).toBe('You may put an artifact card from your hand onto the battlefield.');

    expect(
      renderEffect(
        {
          kind: 'activatedCardZoneAction',
          mode: 'putCardFromHandOntoBattlefield',
          cardFilter: { cardTypes: ['planeswalker'] },
          mvEqualsX: true,
        },
        'Artifact Probe',
      ),
    ).toBe('You may put a planeswalker card with mana value X from your hand onto the battlefield.');

    expect(
      renderEffect(
        {
          kind: 'activatedCardZoneAction',
          mode: 'putCardFromHandOntoBattlefield',
          cardFilter: { cardTypes: ['creature'] },
          sacrificeNextEndStep: true,
        },
        'Artifact Probe',
      ),
    ).toBe(
      'You may put a creature card from your hand onto the battlefield. Sacrifice it at the beginning of the next end step.',
    );

    expect(
      renderEffect(
        {
          kind: 'activatedCardZoneAction',
          mode: 'putCardFromHandOntoBattlefield',
          cardFilter: { cardTypes: ['creature'] },
          returnSelfToHandIfDo: true,
        },
        'Stoneforge Mystic',
      ),
    ).toBe(
      "You may put a creature card from your hand onto the battlefield. If you do, return this creature to its owner's hand.",
    );

    expect(
      renderEffect(
        {
          kind: 'activatedCardZoneAction',
          mode: 'putCardFromHandOntoBattlefield',
        },
        'Artifact Probe',
      ),
    ).toBe('You may put a card from your hand onto the battlefield.');
  });
});
