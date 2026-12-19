import { describe, expect, it } from 'vitest';
import { mana, parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import { availableMana, canPay, scenario } from '@mtg/kernel';

const chalice = parseCard({
  kind: 'artifact',
  id: 'tst-counter-chalice',
  name: 'Counter Chalice',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: mana({}),
  printedEntryReference: 'thisArtifact',
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [
        {
          kind: 'addMana',
          produces: ['C'],
          amount: { kind: 'sourceCounterCount', counter: 'charge', sourceNoun: 'artifact' },
        },
      ],
    },
  ],
} as unknown as CardInput);

describe('mana scaled by counters on the source (CR 605.1, 106.1)', () => {
  it('adds one colorless per charge counter, so three counters pay {2}{C}', () => {
    const start = scenario({ battlefield: [{ card: chalice, controller: 0, charge: 3 }] }).state;
    expect(availableMana(start, 0)).toBe(3);
    expect(canPay(start, 0, mana({ generic: 3 }))).toBe(true);
    expect(canPay(start, 0, mana({ generic: 4 }))).toBe(false);
  });

  it('adds nothing with no counters', () => {
    const start = scenario({ battlefield: [{ card: chalice, controller: 0 }] }).state;
    expect(canPay(start, 0, mana({ generic: 1 }))).toBe(false);
  });

  it('prints the pinned Oracle line', () => {
    expect(renderOracleText(chalice)).toContain('{T}: Add {C} for each charge counter on this artifact.');
  });
});
