import { describe, expect, it } from 'vitest';
import { canBlock, scenario } from '@mtg/kernel';
import { creature } from './cards';
import { oidOf } from './helpers';

const FEARFUL = creature('Test Fearful', 2, 2, {
  cost: { generic: 1, B: 1 },
  keywordAbilities: [{ kind: 'fear' }],
});
const BLACK = creature('Test Black Blocker', 2, 2, { cost: { generic: 1, B: 1 } });
const ARTIFACT = creature('Test Artifact Blocker', 2, 2, { cost: { generic: 2 }, artifact: true });
const RED = creature('Test Red Blocker', 2, 2, { cost: { generic: 1, R: 1 } });
const GREEN = creature('Test Green Blocker', 2, 2, { cost: { generic: 1, G: 1 } });
const BLACK_ARTIFACT = creature('Test Black Artifact Blocker', 2, 2, {
  cost: { generic: 1, B: 1 },
  artifact: true,
});
const COLORLESS = creature('Test Colorless Blocker', 2, 2, { cost: { generic: 2 } });
const FEARLESS = creature('Test Plain Attacker', 2, 2, { cost: { generic: 1, B: 1 } });

function open(attacker: typeof FEARFUL, blockers: readonly (typeof RED)[]) {
  const state = scenario({
    battlefield: [
      { card: attacker, controller: 0 },
      ...blockers.map((card) => ({ card, controller: 1 as const })),
    ],
  }).state;
  return { state, attacker: oidOf(state, attacker.name) };
}

describe('fear (CR 702.36b): cannot be blocked except by artifact creatures and/or black creatures', () => {
  it('lets a black creature block, even one that shares no color with the attacker', () => {
    const attacker = creature('Test Green Fearful', 2, 2, {
      cost: { generic: 1, G: 1 },
      keywordAbilities: [{ kind: 'fear' }],
    });
    const { state, attacker: id } = open(attacker, [BLACK]);
    expect(canBlock(state, oidOf(state, BLACK.name), id)).toBe(true);
  });

  it('lets an artifact creature block, whatever its color', () => {
    const { state, attacker } = open(FEARFUL, [ARTIFACT, BLACK_ARTIFACT]);
    expect(canBlock(state, oidOf(state, ARTIFACT.name), attacker)).toBe(true);
    expect(canBlock(state, oidOf(state, BLACK_ARTIFACT.name), attacker)).toBe(true);
  });

  it('refuses blockers that are neither black nor artifact, including a colorless nonartifact', () => {
    const { state, attacker } = open(FEARFUL, [RED, GREEN, COLORLESS]);
    for (const blocker of [RED, GREEN, COLORLESS]) {
      expect(canBlock(state, oidOf(state, blocker.name), attacker), blocker.name).toBe(false);
    }
  });

  it('leaves a creature without fear blockable by the same red creature', () => {
    const { state, attacker } = open(FEARLESS, [RED]);
    expect(canBlock(state, oidOf(state, RED.name), attacker)).toBe(true);
  });
});
