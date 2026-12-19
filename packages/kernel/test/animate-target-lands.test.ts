import { parseCard } from '@mtg/dsl';
import type { CardInput } from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  cleanupTurnEffects,
  legalActions,
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, MOUNTAIN } from './cards';
import { apply, oidsOf } from './helpers';

const SEVEN = {
  kind: 'animateTargetLands',
  untap: true,
  duration: 'indefinitely',
  power: 6,
  toughness: 6,
  subtypes: ['Elemental'],
  keywords: [],
  target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] }, count: 6 },
} as const;

const KOTH_PLUS = {
  kind: 'animateTargetLands',
  untap: true,
  duration: 'endOfTurn',
  power: 4,
  toughness: 4,
  colors: ['R'],
  subtypes: ['Elemental'],
  keywords: [],
  target: { kind: 'targetPermanent', filter: { subtypes: ['Mountain'] } },
} as const;

function walker(name: string, loyaltyCost: number, effect: unknown) {
  return parseCard({
    kind: 'planeswalker',
    id: `animate-${name.toLowerCase().replaceAll(/[^a-z]+/g, '-')}`,
    name,
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 800 },
    manaCost: { generic: 3, G: 1 },
    colors: ['G'],
    supertypes: ['legendary'],
    subtypes: ['Nissa'],
    startingLoyalty: 7,
    printedLoyaltyUnbracketed: true,
    abilities: [{ kind: 'activated', cost: { mana: {} }, loyaltyCost, effects: [effect] }],
  } as CardInput);
}

function begin(start: ReduceResult, name: string): ReduceResult {
  const source = oidsOf(start.state, name)[0]!;
  const action = legalActions(start.state).find(
    (candidate) => candidate.type === 'activateAbility' && candidate.oid === source,
  );
  if (action === undefined) throw new Error('the loyalty ability was not offered');
  return reduce(start.state, action);
}

function pick(current: ReduceResult, oid: string): ReduceResult {
  const choose = pendingDecision(current.state)?.options.find(
    (option) =>
      option.type === 'choosePluralTarget' &&
      option.target?.kind === 'permanent' &&
      option.target.oid === oid,
  );
  if (choose === undefined) throw new Error('the land was not offered as a target');
  return reduce(current.state, choose);
}

function finish(current: ReduceResult): ReduceResult {
  if (current.state.pendingPluralTargets === undefined) return current;
  const done = pendingDecision(current.state)?.options.find(
    (option) => option.type === 'choosePluralTarget' && option.target === null,
  );
  if (done === undefined) throw new Error('the target choice could not finish');
  return reduce(current.state, done);
}

function resolve(current: ReduceResult): ReduceResult {
  return apply(apply(current, { type: 'passPriority', player: 0 }), { type: 'passPriority', player: 1 });
}

describe('target lands become creatures (CR 205.1b, 613.1d, 611.2a)', () => {
  it('untaps up to six lands and leaves them 6/6 Elemental creatures that are still lands', () => {
    const nissa = walker('Sage Animist', -7, SEVEN);
    const start = scenario({
      battlefield: [
        { card: nissa, controller: 0 },
        ...Array.from({ length: 7 }, () => ({ card: FOREST, controller: 0 as const, tapped: true })),
      ],
    });
    const forests = oidsOf(start.state, 'Forest');
    let current = begin(start, 'Sage Animist');
    for (const oid of forests.slice(0, 2)) current = pick(current, oid);
    const done = resolve(finish(current));
    for (const oid of forests.slice(0, 2)) {
      const face = characteristicsOf(done.state, oid);
      expect(face.cardTypes).toEqual(expect.arrayContaining(['land', 'creature']));
      expect(face.subtypes).toEqual(expect.arrayContaining(['Forest', 'Elemental']));
      expect([face.power, face.toughness]).toEqual([6, 6]);
      expect(lookupObject(done.state.objects, oid)!.tapped).toBe(false);
    }
    const untouched = characteristicsOf(done.state, forests[2]!);
    expect(untouched.cardTypes).toEqual(['land']);
    expect(lookupObject(done.state.objects, forests[2]!)!.tapped).toBe(true);
  });

  it('keeps the animation past the end of turn when the card names no end', () => {
    const nissa = walker('Sage Animist', -7, SEVEN);
    const start = scenario({
      battlefield: [
        { card: nissa, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    });
    const forest = oidsOf(start.state, 'Forest')[0]!;
    const done = resolve(finish(pick(begin(start, 'Sage Animist'), forest)));
    const cleaned = cleanupTurnEffects(beginTrace(done.state)).state;
    expect(characteristicsOf(cleaned, forest).cardTypes).toEqual(
      expect.arrayContaining(['land', 'creature']),
    );
  });

  it('ends at cleanup when the card says until end of turn, and sets the color it names', () => {
    const koth = walker('Koth', 1, KOTH_PLUS);
    const start = scenario({
      battlefield: [
        { card: koth, controller: 0 },
        { card: MOUNTAIN, controller: 0, tapped: true },
        { card: FOREST, controller: 0 },
      ],
    });
    const mountain = oidsOf(start.state, 'Mountain')[0]!;
    const forest = oidsOf(start.state, 'Forest')[0]!;
    const source = oidsOf(start.state, 'Koth')[0]!;
    const offered = legalActions(start.state).filter(
      (option) => option.type === 'activateAbility' && option.oid === source,
    );
    const aimedAt = (oid: string) =>
      offered.find(
        (option) =>
          option.type === 'activateAbility' &&
          option.targets[0]?.kind === 'permanent' &&
          option.targets[0].oid === oid,
      );
    expect(aimedAt(forest)).toBeUndefined();
    const activation = aimedAt(mountain);
    if (activation === undefined) throw new Error('the Mountain was not offered as a target');
    const done = resolve(reduce(start.state, activation));
    const face = characteristicsOf(done.state, mountain);
    expect(face.cardTypes).toEqual(expect.arrayContaining(['land', 'creature']));
    expect(face.colors).toEqual(['R']);
    expect([face.power, face.toughness]).toEqual([4, 4]);
    expect(lookupObject(done.state.objects, mountain)!.tapped).toBe(false);
    const cleaned = cleanupTurnEffects(beginTrace(done.state)).state;
    expect(characteristicsOf(cleaned, mountain).cardTypes).toEqual(['land']);
  });
});
