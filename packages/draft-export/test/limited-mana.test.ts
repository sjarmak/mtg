import { expect, it } from 'vitest';
import { allocateMana, colorPips, drawAtLeast, manaSupport } from '../src/limited-evaluation/mana';
import type { Basics, EvaluationCard } from '../src/limited-evaluation/model';

const MONO_RED_BASICS: Basics = {
  Plains: 0,
  Island: 0,
  Swamp: 0,
  Mountain: 17,
  Forest: 0,
};

const TWO_COLOR_BASICS: Basics = {
  Plains: 0,
  Island: 0,
  Swamp: 8,
  Mountain: 9,
  Forest: 0,
};

function redSpell(manaValue: number, redPips = 1): EvaluationCard {
  return {
    id: `red-${String(manaValue)}-${String(redPips)}`,
    colors: ['R'],
    manaValue,
    type: 'creature',
    pips: { R: redPips },
    sources: [],
    quality: 4.5,
    roles: [],
    tags: [],
    payoffs: [],
  };
}

it('matches exhaustive two-card draws from a four-card deck', () => {
  // Of the six equally likely pairs, five contain a source and one contains both sources.
  expect(drawAtLeast(4, 2, 2, 1)).toBeCloseTo(5 / 6, 12);
  expect(drawAtLeast(4, 2, 2, 2)).toBeCloseTo(1 / 6, 12);
  expect(drawAtLeast(4, 2, 2, 3)).toBe(0);
  expect(drawAtLeast(0, 0, 0, 0)).toBe(1);
  expect(drawAtLeast(40, 17, 1, 1)).toBeCloseTo(17 / 40, 12);
  expect(drawAtLeast(40, 17, 1, 1)).toBeCloseTo(17 / 40, 12);
});

it('rejects impossible probability inputs and malformed mana syntax', () => {
  for (const args of [
    [41, 17, 7, 1],
    [40, 41, 7, 1],
    [40, 17, 41, 1],
    [40, 17, 7, -1],
    [40, 17.5, 7, 1],
  ])
    expect(() => drawAtLeast(...(args as [number, number, number, number]))).toThrow(/inputs/);
  expect(() => allocateMana([], [], -1)).toThrow(/target/);
  expect(() => colorPips('{W}junk')).toThrow(/cost/);
  expect(colorPips(null)).toEqual({});
  expect(colorPips('')).toEqual({});
  expect(colorPips('{X}{2}{G}')).toEqual({ G: 1 });
});

it('keeps MV 5-8 spells realistically castable while staying monotone in mana value', () => {
  const monoSupports = [1, 2, 3, 4, 5, 6, 7, 8].map((mv) =>
    manaSupport(redSpell(mv, mv >= 6 ? 2 : 1), [], MONO_RED_BASICS),
  );
  for (let i = 1; i < monoSupports.length; i += 1) {
    expect(monoSupports[i - 1]).toBeGreaterThan(monoSupports[i]!);
  }
  expect(monoSupports[4]).toBeGreaterThan(0.8); // MV 5
  expect(monoSupports[5]).toBeGreaterThan(0.75); // MV 6
  expect(monoSupports[7]).toBeGreaterThan(0.7); // MV 8

  // In a 9/8 two-color base, an MV 8 double-pip bomb remains castable while an off-color spell is 0.
  expect(manaSupport(redSpell(8, 2), [], TWO_COLOR_BASICS)).toBeGreaterThan(0.7);
  expect(manaSupport({ ...redSpell(6, 1), colors: ['U'], pips: { U: 1 } }, [], TWO_COLOR_BASICS)).toBe(0);
});

it('evaluates hybrid pips accurately and zeros support when no matching sources exist', () => {
  const frostburnWeird: EvaluationCard = {
    id: 'frostburn-weird',
    colors: ['U', 'R'],
    manaValue: 2,
    type: 'creature',
    pips: {},
    hybridPips: [
      ['U', 'R'],
      ['U', 'R'],
    ],
    sources: [],
    quality: 3.5,
    roles: [],
    tags: [],
    payoffs: [],
  };
  const wgBasics: Basics = { Plains: 9, Island: 0, Swamp: 0, Mountain: 0, Forest: 8 };
  const monoBlueBasics: Basics = { Plains: 0, Island: 17, Swamp: 0, Mountain: 0, Forest: 0 };
  expect(manaSupport(frostburnWeird, [], wgBasics)).toBe(0);
  expect(manaSupport(frostburnWeird, [], monoBlueBasics)).toBeGreaterThan(0.8);
});

it('gives double-pip MV 3 spells extra draw-turn slack', () => {
  const murder: EvaluationCard = {
    ...redSpell(3, 2),
    id: 'murder',
    colors: ['B'],
    pips: { B: 2 },
  };
  expect(manaSupport(murder, [], TWO_COLOR_BASICS)).toBeGreaterThan(0.6);
});
