import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src/index';

function creatureWithActivated(effect: Record<string, unknown>): CardInput {
  return {
    kind: 'creature',
    id: 'tst-w1-act',
    name: 'Test Activator',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['U'],
    manaCost: { generic: 1, U: 1 },
    subtypes: ['Wizard'],
    power: 1,
    toughness: 2,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: 1 }, tapSelf: true, sacrificeSelf: false },
        effects: [effect],
      },
    ],
  } as CardInput;
}

function creatureWithStepTrigger(effect: Record<string, unknown>): CardInput {
  return {
    kind: 'creature',
    id: 'tst-w1-step',
    name: 'Test Stepper',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 2 },
    colors: ['G'],
    manaCost: { generic: 2, G: 1 },
    subtypes: ['Elf'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'phase', step: 'upkeep', controller: 'you' },
        effects: [effect],
      },
    ],
  } as CardInput;
}

function creatureWithEntryTrigger(effect: Record<string, unknown>): CardInput {
  return {
    kind: 'creature',
    id: 'tst-w1-etb',
    name: 'Test Greeter',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 3 },
    colors: ['G'],
    manaCost: { generic: 2, G: 1 },
    subtypes: ['Elf'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [effect],
      },
    ],
  } as CardInput;
}

describe('Wave 1 Oracle text renderers avoid generic "matching" placeholders', () => {
  it('renders pareto35c lookTopPick with cardFilter and maxMvEqualsLands', () => {
    const text = renderOracleText(
      parseCard(
        creatureWithActivated({
          kind: 'pareto35cActivatedZoneAction',
          mode: 'lookTopPick',
          lookCount: 4,
          pickCount: 1,
          cardFilter: { cardTypes: ['instant', 'sorcery'] },
          destination: 'hand',
          restDestination: 'bottom',
        }),
      ),
    );
    expect(text).toContain('instant or sorcery card');
    expect(text).not.toContain('matching');

    const mvText = renderOracleText(
      parseCard(
        creatureWithActivated({
          kind: 'pareto35cActivatedZoneAction',
          mode: 'lookTopPick',
          lookCount: 3,
          pickCount: 1,
          cardFilter: { cardTypes: ['creature'] },
          maxMvEqualsLands: true,
          destination: 'battlefield',
          restDestination: 'graveyard',
        }),
      ),
    );
    expect(mvText).toContain('mana value less than or equal to the number of lands you control');
  });

  it('renders pareto35c returnFromGraveyard allMatching with colors and subtype', () => {
    const text = renderOracleText(
      parseCard(
        creatureWithActivated({
          kind: 'pareto35cActivatedZoneAction',
          mode: 'returnFromGraveyard',
          who: 'allMatching',
          colors: ['B'],
          subtype: 'Zombie',
          destination: 'battlefield',
        }),
      ),
    );
    expect(text).toContain('black Zombie creature cards');
    expect(text).not.toContain('matching');
  });

  it('renders pareto34a stepBoardAndResourceAction without generic matching', () => {
    const manaText = renderOracleText(
      parseCard(
        creatureWithStepTrigger({
          kind: 'stepBoardAndResourceAction',
          mode: 'addManaForCount',
          countKind: 'subtype',
          subtype: 'Goblin',
          mana: { R: 1 },
        }),
      ),
    );
    expect(manaText).toContain('add {R} for each Goblin you control.');
    expect(manaText).not.toContain('matching');

    const pumpText = renderOracleText(
      parseCard(
        creatureWithStepTrigger({
          kind: 'stepBoardAndResourceAction',
          mode: 'pumpSubtypesAndDebuffOpponents',
          subtypes: ['Soldier', 'Knight'],
          power: 1,
          toughness: 1,
        }),
      ),
    );
    expect(pumpText).toContain('other Soldier and Knight creatures you control get +1/+1 until end of turn.');
    expect(pumpText.toLowerCase()).not.toContain('matching');

    const gyText = renderOracleText(
      parseCard(
        creatureWithStepTrigger({
          kind: 'stepBoardAndResourceAction',
          mode: 'returnFromGraveyardFiltered',
          subtypes: ['Dwarf'],
          destination: 'hand',
        }),
      ),
    );
    expect(gyText).toContain('return a Dwarf card from your graveyard to your hand.');
    expect(gyText).not.toContain('matching');
  });

  it('renders pareto39a entry library-flow modes with actual cardCategory, subtype, and mana value', () => {
    const bfText = renderOracleText(
      parseCard(
        creatureWithEntryTrigger({
          kind: 'pareto39aEntryLibraryAndCardFlow',
          mode: 'lookRevealOrExileTop',
          op: 'revealTopPutMatchingOntoBattlefield',
          amount: 6,
          cardCategory: 'permanent',
          maxManaValue: 3,
        }),
      ),
    );
    expect(bfText).toContain('permanent cards with mana value 3 or less');
    expect(bfText).not.toContain('matching');

    const subText = renderOracleText(
      parseCard(
        creatureWithEntryTrigger({
          kind: 'pareto39aEntryLibraryAndCardFlow',
          mode: 'lookRevealOrExileTop',
          op: 'lookTopRevealMatchingToHand',
          amount: 5,
          subtype: 'Pirate',
        }),
      ),
    );
    expect(subText).toContain('Pirate card');
    expect(subText).not.toContain('matching');

    const millText = renderOracleText(
      parseCard(
        creatureWithEntryTrigger({
          kind: 'pareto39aEntryLibraryAndCardFlow',
          mode: 'millAndPick',
          op: 'millAndReturnMatching',
          amount: 4,
          cardCategory: 'land',
          destination: 'hand',
        }),
      ),
    );
    expect(millText).toContain('land card from among them into your hand');
    expect(millText).not.toContain('matching');
  });
});
