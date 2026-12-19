import { describe, expect, it } from 'vitest';
import { CardEffectSchema, parseCard, renderEffectList, renderOracleText } from '../src';

const REMINDER =
  '(It\'s an artifact with "{T}: Add {C}. This mana can\'t be spent to cast a nonartifact spell.")';

const powerstone = (overrides: Record<string, unknown> = {}, restriction: boolean = true) => ({
  name: 'Powerstone',
  subtypes: ['Powerstone'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [
        {
          kind: 'addMana',
          produces: ['C'],
          amount: 1,
          ...(restriction ? { spendRestriction: 'notForNonartifactSpells' } : {}),
        },
      ],
    },
  ],
  ...overrides,
});

const create = (token: Record<string, unknown>, extra: Record<string, unknown> = {}, count = 1) =>
  renderEffectList(
    [CardEffectSchema.parse({ kind: 'createToken', count, token, ...extra })],
    'Probe Archive',
  );

describe('the Powerstone token creator line', () => {
  it('prints the tapped token and its printed reminder as one line', () => {
    expect(create(powerstone({ entersTapped: true }), { printedReminder: true })).toEqual([
      `Create a tapped Powerstone token. ${REMINDER}`,
    ]);
  });

  it('prints an untapped Powerstone the same way without the tapped word', () => {
    expect(create(powerstone(), { printedReminder: true })).toEqual([
      `Create a Powerstone token. ${REMINDER}`,
    ]);
  });

  it('omits the reminder unless the card prints it, and for more than one token', () => {
    expect(create(powerstone({ entersTapped: true }))).toEqual(['Create a tapped Powerstone token.']);
    expect(create(powerstone({ entersTapped: true }), { printedReminder: true }, 2)).toEqual([
      'Create two tapped Powerstone tokens.',
    ]);
  });

  it('gives no Powerstone shortcut to a look-alike token', () => {
    const lookalike = create(powerstone({ entersTapped: true }, false), { printedReminder: true });
    expect(lookalike[0]).toContain("It's an artifact.");
    expect(lookalike[0]).not.toContain(REMINDER);
    const renamed = create(powerstone({ name: 'Moonstone', subtypes: ['Moonstone'] }), {
      printedReminder: true,
    });
    expect(renamed[0]).toContain("It's an artifact.");
    expect(renamed[0]).not.toContain(REMINDER);
  });

  it('prints the whole land ability line the way Oracle does', () => {
    const land = parseCard({
      kind: 'land',
      id: 'tst-powerstone-land',
      name: 'Probe Archive',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 1 },
      colors: [],
      producesMana: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { generic: 3 }, tapSelf: true },
          effects: [
            {
              kind: 'createToken',
              count: 1,
              printedReminder: true,
              token: powerstone({ entersTapped: true }),
            },
          ],
        },
      ],
    });
    expect(renderOracleText(land)).toBe(`{3}, {T}: Create a tapped Powerstone token. ${REMINDER}`);
  });
});
