import { expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { transpileCardScript } from '@mtg/forge-export';

it('exports an Adventure as two separate Forge spell sections', () => {
  const card = parseCard({
    id: 'tst-journey',
    name: 'Returning Scout',
    kind: 'creature',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['G'],
    manaCost: { generic: 2, G: 1 },
    power: 2,
    toughness: 3,
    adventure: {
      name: 'Take the Shortcut',
      kind: 'instant',
      colors: ['U'],
      manaCost: { U: 1 },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  });
  const result = transpileCardScript(card);
  if (!result.ok) throw new Error(JSON.stringify(result.rejections));
  const separator = result.value.lines.indexOf('ALTERNATE');
  expect(separator).toBeGreaterThan(0);
  const front = result.value.lines.slice(0, separator);
  const back = result.value.lines.slice(separator + 1);
  expect(front).toEqual(
    expect.arrayContaining(['Name:Returning Scout', 'ManaCost:2 G', 'AlternateMode:Adventure']),
  );
  expect(front).not.toContain('Oracle:Draw a card.');
  expect(back).toEqual(
    expect.arrayContaining([
      'Name:Take the Shortcut',
      'ManaCost:U',
      'Types:Instant Adventure',
      'Oracle:Draw a card.',
    ]),
  );
  expect(back.find((line) => line.startsWith('A:SP$ Draw'))).toContain('NumCards$ 1');
});

it('exports Aftermath on the second section of a split spell only', () => {
  const card = parseCard({
    id: 'tst-split',
    name: 'Take the Shortcut // Returning Scout',
    kind: 'instant',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['U', 'G'],
    manaCost: { U: 1, generic: 2, G: 1 },
    splitSpell: {
      aftermath: true,
      faces: [
        {
          name: 'Take the Shortcut',
          kind: 'instant',
          colors: ['U'],
          manaCost: { U: 1 },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
        {
          name: 'Returning Scout',
          kind: 'sorcery',
          colors: ['G'],
          manaCost: { generic: 2, G: 1 },
          effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
        },
      ],
    },
  });
  const result = transpileCardScript(card);
  if (!result.ok) throw new Error(JSON.stringify(result.rejections));
  const separator = result.value.lines.indexOf('ALTERNATE');
  expect(separator).toBeGreaterThan(0);
  const front = result.value.lines.slice(0, separator);
  const back = result.value.lines.slice(separator + 1);
  expect(front).toEqual(
    expect.arrayContaining(['Name:Take the Shortcut', 'ManaCost:U', 'AlternateMode:Split']),
  );
  expect(front).not.toContain('K:Aftermath');
  expect(back).toEqual(
    expect.arrayContaining(['Name:Returning Scout', 'ManaCost:2 G', 'Types:Sorcery', 'K:Aftermath']),
  );
  expect(back.find((line) => line.startsWith('A:SP$ GainLife'))).toContain('LifeAmount$ 3');
});
