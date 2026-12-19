import { expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';

function walker(body?: { power: number; toughness: number; subtypes: string[] }) {
  return parseCard({
    kind: 'planeswalker',
    id: 'away-witness',
    name: 'Away Witness',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: {},
    startingLoyalty: 3,
    ...(body === undefined ? {} : { offBattlefieldCreature: body }),
  });
}

it('exports only the exact off-battlefield creature characteristic', () => {
  const exported = transpileCard(walker({ power: 1, toughness: 1, subtypes: ['Insect'] }));
  expect(exported.ok).toBe(true);
  if (!exported.ok) throw new Error('exact characteristic refused');
  expect(exported.script.text.split('\n')).toContain(
    "S:Mode$ Continuous | Affected$ Card.Self | ExcludeZone$ Battlefield | SetPower$ 1 | SetToughness$ 1 | AddType$ Creature & Insect | CharacteristicDefining$ True | Description$ As long as CARDNAME isn't on the battlefield, it's a 1/1 Insect creature in addition to its other types.",
  );
  const control = transpileCard(walker());
  expect(control.ok).toBe(true);
  if (!control.ok) throw new Error('ordinary planeswalker refused');
  expect(control.script.text).not.toContain('ExcludeZone$');
});

it('refuses near-neighbor characteristics instead of guessing a Forge line', () => {
  for (const body of [
    { power: 2, toughness: 1, subtypes: ['Insect'] },
    { power: 1, toughness: 2, subtypes: ['Insect'] },
    { power: 1, toughness: 1, subtypes: ['Scout'] },
    { power: 1, toughness: 1, subtypes: ['Insect', 'Scout'] },
  ]) {
    const exported = transpileCard(walker(body));
    expect(exported.ok).toBe(false);
    if (exported.ok) throw new Error('unsupported characteristic exported');
    expect(exported.rejections).toContainEqual(
      expect.objectContaining({
        code: 'UNMAPPED_CHARACTERISTIC_VALUE',
        path: 'offBattlefieldCreature',
      }),
    );
  }
});
