import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '../src/index';

const body = {
  id: 'land-source-departure',
  name: 'Departure Desert',
  kind: 'land',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  producesMana: ['C'],
  subtypes: ['Desert'],
};
const trigger = {
  kind: 'triggered',
  condition: 'selfPutIntoGraveyardFromBattlefield',
  printedSourceReference: 'thisLand',
  effects: [
    {
      kind: 'createToken',
      count: 1,
      token: { name: 'Zombie', power: 2, toughness: 2, colors: ['B'], subtypes: ['Zombie'], keywords: [] },
    },
  ],
};

describe('printed land departure source reference', () => {
  it('renders the exact existing battlefield-to-graveyard condition without changing entry references', () => {
    const card = parseCard({ ...body, printedManaAbilityFirst: true, abilities: [trigger] });
    expect(renderOracleText(card)).toBe(
      '{T}: Add {C}.\nWhen this land is put into a graveyard from the battlefield, create a 2/2 black Zombie creature token.',
    );
    expect(safeParseCard({ ...body, abilities: [{ ...trigger, condition: 'selfEnters' }] }).ok).toBe(true);
  });
  it('retains other land-condition, source-kind and entry-style refusals', () => {
    for (const condition of [
      'selfDies',
      'selfLeavesBattlefield',
      'selfPutIntoGraveyardFromAnywhere',
      'selfAttacks',
      'yourUpkeep',
    ])
      expect(safeParseCard({ ...body, abilities: [{ ...trigger, condition }] }).ok).toBe(false);
    expect(
      safeParseCard({ ...body, abilities: [{ ...trigger, printedLandEntryStyle: 'reminder' }] }).ok,
    ).toBe(false);
    expect(
      safeParseCard({
        id: body.id,
        name: body.name,
        set: body.set,
        rarity: body.rarity,
        kind: 'creature',
        manaCost: {},
        power: 1,
        toughness: 1,
        abilities: [trigger],
      }).ok,
    ).toBe(false);
    expect(
      safeParseCard({ ...body, abilities: [{ ...trigger, printedSourceReference: 'thisCreature' }] }).ok,
    ).toBe(false);
  });
});
