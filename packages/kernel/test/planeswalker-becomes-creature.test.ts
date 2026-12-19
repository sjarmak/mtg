import { parseCard } from '@mtg/dsl';
import type { CardInput } from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  legalActions,
  lookupObject,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const BECOMES = {
  kind: 'animateSourceUntilEndOfTurn',
  sourcePlaneswalker: true,
  printedDurationFirst: true,
  power: 5,
  toughness: 5,
  colors: ['W'],
  subtypes: ['Human', 'Soldier', 'Ally'],
  keywords: [],
  indestructible: true,
  target: { kind: 'selfPermanent' },
} as const;

const JURA_BECOMES = {
  kind: 'animateSourceUntilEndOfTurn',
  sourcePlaneswalker: true,
  printedDurationFirst: true,
  power: 6,
  toughness: 6,
  colors: ['W'],
  subtypes: ['Human', 'Soldier'],
  keywords: [],
  target: { kind: 'selfPermanent' },
} as const;

function walker(name: string, abilities: readonly unknown[]) {
  return parseCard({
    kind: 'planeswalker',
    id: `becomes-${name.toLowerCase().replaceAll(/[^a-z]+/g, '-')}`,
    name,
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 700 },
    manaCost: { generic: 4, W: 2 },
    colors: ['W'],
    supertypes: ['legendary'],
    subtypes: ['Gideon'],
    startingLoyalty: 4,
    printedLoyaltyUnbracketed: true,
    abilities,
  } as CardInput);
}

const BOLT = instant('Bolt', [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }], {});

function resolve(current: ReduceResult): ReduceResult {
  const first = apply(current, { type: 'passPriority', player: 0 });
  return apply(first, { type: 'passPriority', player: 1 });
}

function activate(state: GameState, oid: string): ReduceResult {
  const action = legalActions(state).find(
    (candidate) => candidate.type === 'activateAbility' && candidate.oid === oid,
  );
  if (!action) throw new Error('the loyalty ability was not offered');
  return resolve(apply({ state, events: [] }, action));
}

function bolt(current: ReduceResult, target: string): ReduceResult {
  const spell = handOidOf(current.state, 0, 'Bolt');
  return resolve(
    apply(current, {
      type: 'castSpell',
      player: 0,
      oid: spell,
      targets: [{ kind: 'permanent', oid: target }],
    }),
  );
}

describe('a planeswalker that becomes a creature until end of turn (CR 205.1b, 613.1d, 306.5c, 120.3)', () => {
  const ALLY = walker('Gideon Ally', [
    { kind: 'activated', cost: { mana: {} }, loyaltyCost: 1, effects: [BECOMES] },
  ]);
  const start = () => scenario({ battlefield: [{ card: ALLY, controller: 0 }], hands: [[BOLT], []] });

  it('is a creature and still a planeswalker with the stated stats, subtypes and keyword', () => {
    const begun = start();
    const oid = oidOf(begun.state, 'Gideon Ally');
    const done = activate(begun.state, oid);
    const face = characteristicsOf(done.state, oid);
    expect(face.cardTypes).toEqual(expect.arrayContaining(['creature', 'planeswalker']));
    expect(face.subtypes).toEqual(expect.arrayContaining(['Gideon', 'Human', 'Soldier', 'Ally']));
    expect([face.power, face.toughness]).toEqual([5, 5]);
    expect(face.keywordAbilities.some((ability) => ability.kind === 'indestructible')).toBe(true);
    expect(counterCount(lookupObject(done.state.objects, oid)!.counters, 'loyalty')).toBe(5);
  });

  it('takes damage as both: it marks damage and removes loyalty, and indestructible keeps it alive (CR 120.3c, 120.3e)', () => {
    const begun = start();
    const oid = oidOf(begun.state, 'Gideon Ally');
    const hit = bolt(activate(begun.state, oid), oid);
    const object = lookupObject(hit.state.objects, oid)!;
    expect(object.zone).toBe('battlefield');
    expect(object.damage).toBe(3);
    expect(counterCount(object.counters, 'loyalty')).toBe(2);
  });

  it('stops being a creature when the turn ends (CR 514.2)', () => {
    const begun = start();
    const oid = oidOf(begun.state, 'Gideon Ally');
    let current = activate(begun.state, oid);
    for (let guard = 0; guard < 60 && current.state.turn.number === begun.state.turn.number; guard += 1) {
      const action = legalActions(current.state).find(
        (candidate) =>
          candidate.type === 'passPriority' ||
          (candidate.type === 'declareAttackers' && candidate.attackers.length === 0),
      );
      if (!action) break;
      current = apply(current, action);
    }
    expect(current.state.turn.number).toBeGreaterThan(begun.state.turn.number);
    expect(characteristicsOf(current.state, oid).cardTypes).toEqual(['planeswalker']);
  });

  it('prevents all damage dealt to it this turn when the same ability says so (CR 615.1)', () => {
    const jura = walker('Gideon Jura', [
      {
        kind: 'activated',
        cost: { mana: {} },
        loyaltyCost: 0,
        effects: [
          JURA_BECOMES,
          { kind: 'preventAllDamageToTarget', printedPronoun: 'him', target: { kind: 'selfPermanent' } },
        ],
      },
    ]);
    const begun = scenario({ battlefield: [{ card: jura, controller: 0 }], hands: [[BOLT], []] });
    const oid = oidOf(begun.state, 'Gideon Jura');
    const hit = bolt(activate(begun.state, oid), oid);
    const object = lookupObject(hit.state.objects, oid)!;
    expect(object.damage).toBe(0);
    expect(counterCount(object.counters, 'loyalty')).toBe(4);
  });
});
