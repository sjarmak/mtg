import { describe, expect, it } from 'vitest';
import { AbilitySchema, renderAbility, STANDARD_TREASURE_TOKEN } from '@mtg/dsl';

const destroy = {
  kind: 'destroyPermanent',
  target: {
    kind: 'targetPermanentOpponentControls',
    filter: { cardTypes: ['land'], excludeSupertypes: ['basic'] },
  },
};
const search = (searcher: string, destination = 'battlefield') => ({
  kind: 'searchLibrary',
  filter: { cardTypes: ['land'], supertypes: ['basic'] },
  destination,
  searcher,
});
const treasure = { kind: 'createToken', count: 1, token: STANDARD_TREASURE_TOKEN };
const ability = (mana: object, effects: object[]) =>
  AbilitySchema.parse({
    kind: 'activated',
    printedSourceReference: 'thisLand',
    cost: { mana, tapSelf: true, sacrificeSelf: true },
    effects,
  });

describe('a land search by a player other than the resolution controller', () => {
  it('prints Field of Ruin for each player', () => {
    expect(renderAbility(ability({ generic: 2 }, [destroy, search('eachPlayer')]), 'Field of Ruin')).toBe(
      '{2}, {T}, Sacrifice this land: Destroy target nonbasic land an opponent controls. Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles.',
    );
  });

  it("prints Demolition Field's two searches", () => {
    expect(
      renderAbility(
        ability({ generic: 2 }, [destroy, search('thatPermanentsControllerThenYou')]),
        'Demolition Field',
      ),
    ).toBe(
      "{2}, {T}, Sacrifice this land: Destroy target nonbasic land an opponent controls. That land's controller may search their library for a basic land card, put it onto the battlefield, then shuffle. You may search your library for a basic land card, put it onto the battlefield, then shuffle.",
    );
  });

  it("prints Volatile Fault's player and Treasure", () => {
    expect(
      renderAbility(
        ability({ generic: 1 }, [destroy, search('thatPermanentsController'), treasure]),
        'Volatile Fault',
      ),
    ).toBe(
      '{1}, {T}, Sacrifice this land: Destroy target nonbasic land an opponent controls. That player may search their library for a basic land card, put it onto the battlefield, then shuffle. You create a Treasure token.',
    );
  });

  it('keeps the tapped arrival and the unchanged own-library search', () => {
    expect(
      renderAbility(ability({ generic: 2 }, [destroy, search('eachPlayer', 'battlefieldTapped')]), 'X'),
    ).toContain('puts it onto the battlefield tapped, then shuffles.');
    expect(
      renderAbility(ability({ generic: 2 }, [{ ...search('eachPlayer'), searcher: undefined }]), 'X'),
    ).toContain('Search your library for a basic land card, put it onto the battlefield, then shuffle.');
  });
});
