import { expect, it } from 'vitest';
import type { EffectInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';
import { spell } from './helpers';

it.each([5, 7])('exports only the source-attested %i-card random-bottom subtype union', (count) => {
  const effect: EffectInput = {
    kind: 'selectFromTopLibrary',
    count,
    filter: { anyOf: ['Elf', 'Warrior', 'Tyvar'].map((subtype) => ({ subtypes: [subtype] })) },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };
  const result = transpileCard(spell('Other Selection', [effect]));
  if (!result.ok) throw new Error(JSON.stringify(result.rejections));
  expect(result.script.text).toContain(
    `SP$ Dig | DigNum$ ${count} | ChangeNum$ 1 | Optional$ True | ForceRevealToController$ True | ChangeValid$ Elf,Warrior,Tyvar | RestRandomOrder$ True`,
  );
  for (const patch of [
    { count: 4 },
    { count: 6 },
    { rest: 'bottom' },
    { rest: 'graveyard', revealAll: true },
    { filter: { subtypes: ['Elf', 'Warrior', 'Tyvar'] } },
    { filter: { anyOf: [{ subtypes: ['Elf'] }, { subtypes: ['Warrior'] }] } },
    {
      filter: {
        anyOf: [
          { cardTypes: ['creature'], subtypes: ['Elf'] },
          { cardTypes: ['creature'], subtypes: ['Tyvar'] },
        ],
      },
    },
  ])
    expect(
      transpileCard(spell('Other Selection', [{ ...effect, count: 5, ...patch } as EffectInput])).ok,
    ).toBe(false);
});
