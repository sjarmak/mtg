import { expect, it } from 'vitest';
import type { EffectInput } from '@mtg/dsl';
import { transpileCard } from '@mtg/forge-export';
import { spell } from './helpers';

it('exports only the frozen four-card artifact-or-enchantment random-bottom row', () => {
  const effect: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
    kind: 'selectFromTopLibrary',
    count: 4,
    filter: { cardTypes: ['artifact', 'enchantment'] },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };
  const result = transpileCard(spell('Other Selection', [effect]));
  if (!result.ok) throw new Error(JSON.stringify(result.rejections));
  expect(result.script.text).toContain(
    'SP$ Dig | DigNum$ 4 | ChangeNum$ 1 | Optional$ True | ForceRevealToController$ True | ChangeValid$ Artifact,Enchantment | RestRandomOrder$ True',
  );
  for (const patch of [
    { count: 3 },
    { count: 5 },
    { rest: 'bottom' },
    { filter: { cardTypes: ['artifact', 'enchantment'], supertypes: ['legendary'] } },
  ])
    expect(transpileCard(spell('Other Selection', [{ ...effect, ...patch } as EffectInput])).ok).toBe(false);
});

it('exports only the frozen four- and five-card artifact-only random-bottom rows', () => {
  const effect: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
    kind: 'selectFromTopLibrary',
    count: 4,
    filter: { cardTypes: ['artifact'] },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };
  const result = transpileCard(spell('Other Selection', [effect]));
  if (!result.ok) throw new Error(JSON.stringify(result.rejections));
  expect(result.script.text).toContain(
    'SP$ Dig | DigNum$ 4 | ChangeNum$ 1 | Optional$ True | ForceRevealToController$ True | ChangeValid$ Artifact | RestRandomOrder$ True',
  );
  const five = transpileCard(spell('Other Selection', [{ ...effect, count: 5 }]));
  if (!five.ok) throw new Error(JSON.stringify(five.rejections));
  expect(five.script.text).toContain(
    'SP$ Dig | DigNum$ 5 | ChangeNum$ 1 | Optional$ True | ForceRevealToController$ True | ChangeValid$ Artifact | RestRandomOrder$ True',
  );
  for (const patch of [
    { count: 3 },
    { count: 6 },
    { rest: 'bottom' },
    { filter: { cardTypes: ['artifact'], supertypes: ['legendary'] } },
  ])
    expect(transpileCard(spell('Other Selection', [{ ...effect, ...patch } as EffectInput])).ok).toBe(false);
});

it('exports only the frozen four-card artifact-or-Pirate random-bottom row', () => {
  const effect: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
    kind: 'selectFromTopLibrary',
    count: 4,
    filter: { anyOf: [{ cardTypes: ['artifact'] }, { subtypes: ['Pirate'] }] },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };
  const result = transpileCard(spell('Other Selection', [effect]));
  if (!result.ok) throw new Error(JSON.stringify(result.rejections));
  expect(result.script.text).toContain(
    'SP$ Dig | DigNum$ 4 | ChangeNum$ 1 | Optional$ True | ForceRevealToController$ True | ChangeValid$ Pirate,Artifact | RestRandomOrder$ True',
  );
  for (const patch of [
    { count: 3 },
    { count: 5 },
    { rest: 'bottom' },
    { filter: { anyOf: [{ cardTypes: ['artifact'] }, { subtypes: ['Pirate'], cardTypes: ['creature'] }] } },
  ])
    expect(transpileCard(spell('Other Selection', [{ ...effect, ...patch } as EffectInput])).ok).toBe(false);
});

it('exports only the frozen five-card Mount creature or Plains random-bottom row', () => {
  const effect: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
    kind: 'selectFromTopLibrary',
    count: 5,
    filter: { anyOf: [{ cardTypes: ['creature'], subtypes: ['Mount'] }, { subtypes: ['Plains'] }] },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };
  const result = transpileCard(spell('Other Selection', [effect]));
  if (!result.ok) throw new Error(JSON.stringify(result.rejections));
  expect(result.script.text).toContain(
    'SP$ Dig | DigNum$ 5 | ChangeNum$ 1 | Optional$ True | ForceRevealToController$ True | ChangeValid$ Creature.Mount,Plains | RestRandomOrder$ True',
  );
  for (const patch of [
    { count: 4 },
    { count: 6 },
    { rest: 'bottom' },
    { filter: { subtypes: ['Mount', 'Plains'] } },
    {
      filter: {
        anyOf: [
          { cardTypes: ['creature'], subtypes: ['Mount'] },
          { subtypes: ['Plains'], supertypes: ['basic'] },
        ],
      },
    },
  ])
    expect(transpileCard(spell('Other Selection', [{ ...effect, ...patch } as EffectInput])).ok).toBe(false);
});

it('exports only the frozen four-card creature-or-enchantment random-bottom row', () => {
  const effect: Extract<EffectInput, { kind: 'selectFromTopLibrary' }> = {
    kind: 'selectFromTopLibrary',
    count: 4,
    filter: { cardTypes: ['creature', 'enchantment'] },
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
  };
  const result = transpileCard(spell('Other Selection', [effect]));
  if (!result.ok) throw new Error(JSON.stringify(result.rejections));
  expect(result.script.text).toContain(
    'SP$ Dig | DigNum$ 4 | ChangeNum$ 1 | Optional$ True | ForceRevealToController$ True | ChangeValid$ Creature,Enchantment | RestRandomOrder$ True',
  );
  for (const patch of [
    { count: 3 },
    { count: 5 },
    { rest: 'bottom' },
    { filter: { cardTypes: ['creature', 'enchantment'], supertypes: ['legendary'] } },
    { filter: { cardTypes: ['creature', 'enchantment', 'land'] } },
  ])
    expect(transpileCard(spell('Other Selection', [{ ...effect, ...patch } as EffectInput])).ok).toBe(false);
});
