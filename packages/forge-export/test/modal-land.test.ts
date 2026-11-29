import { expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { transpileCardScript } from '@mtg/forge-export';

it('exports each face with its own Forge types, mana ability and Oracle', () => {
  const card = parseCard({
    id: 'tst-ledge',
    name: 'Forked Trail',
    kind: 'land',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 7 },
    colors: [],
    producesMana: ['G'],
    modalLand: { name: 'Hidden Crossing', kind: 'land', colors: [], producesMana: ['U'] },
  });
  const result = transpileCardScript(card);
  if (!result.ok) throw new Error(JSON.stringify(result.rejections));
  const separator = result.value.lines.indexOf('ALTERNATE');
  expect(separator).toBeGreaterThan(0);
  const front = result.value.lines.slice(0, separator);
  const back = result.value.lines.slice(separator + 1);
  expect(front).toEqual(
    expect.arrayContaining([
      'Name:Forked Trail',
      'Types:Land',
      'AlternateMode:Modal',
      'Oracle:{T}: Add {G}.',
    ]),
  );
  expect(back).toEqual(
    expect.arrayContaining(['Name:Hidden Crossing', 'Types:Land', 'Oracle:{T}: Add {U}.']),
  );
  expect(back.some((line) => line.includes('Produced$ U'))).toBe(true);
});
