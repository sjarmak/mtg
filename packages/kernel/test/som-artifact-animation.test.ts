import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  characteristicsOf,
  hasCardType,
  hasKeyword,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  reduce,
  reduceAll,
  scenario,
  toughnessOf,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { artifact, lands, MOUNTAIN } from './cards';
import { handOidOf, oidOf } from './helpers';

const RUSTED_RELIC = parseCard({
  kind: 'artifact',
  id: 'som-rusted-relic',
  name: 'Rusted Relic',
  rarity: 'uncommon',
  set: { code: 'SOM', collectorNumber: 204 },
  manaCost: { generic: 4 },
  colors: [],
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'thisArtifact',
      printedAbilityWord: 'Metalcraft',
      enabledWhile: {
        kind: 'countComparison',
        comparison: 'GE',
        threshold: 3,
        count: {
          kind: 'filteredCount',
          zone: 'battlefield',
          whose: 'you',
          filter: { cardTypes: ['artifact'] },
        },
      },
      modification: { kind: 'becomesArtifactCreature', power: 5, toughness: 5, subtype: 'Golem' },
    },
  ],
});

const GLINT_HAWK_IDOL = parseCard({
  kind: 'artifact',
  id: 'som-glint-hawk-idol',
  name: 'Glint Hawk Idol',
  rarity: 'uncommon',
  set: { code: 'SOM', collectorNumber: 166 },
  manaCost: { generic: 2 },
  colors: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: {
        kind: 'enters',
        subject: { controller: 'you', other: true, filter: { cardTypes: ['artifact'] } },
      },
      printedSourceReference: 'thisArtifact',
      optional: true,
      effects: [
        {
          kind: 'animateSourceUntilEndOfTurn',
          target: { kind: 'selfPermanent' },
          power: 2,
          toughness: 2,
          colors: [],
          subtypes: ['Bird'],
          keywords: ['flying'],
        },
      ],
    },
  ],
});

const TRINKET = artifact('Plain Trinket', { generic: 1 });

function isCreature(state: GameState, oid: ObjectId): boolean {
  return hasCardType(state, oid, 'creature');
}

describe('Rusted Relic: metalcraft makes it a 5/5 Golem artifact creature', () => {
  it('is a plain artifact with two artifacts and a creature with three', () => {
    const two = scenario({
      battlefield: [
        { card: RUSTED_RELIC, controller: 0 },
        { card: TRINKET, controller: 0 },
      ],
    }).state;
    const relic = oidOf(two, 'Rusted Relic');
    expect(isCreature(two, relic)).toBe(false);

    const three = scenario({
      battlefield: [
        { card: RUSTED_RELIC, controller: 0 },
        { card: TRINKET, controller: 0 },
        { card: artifact('Second Trinket', { generic: 1 }), controller: 0 },
      ],
    }).state;
    const active = oidOf(three, 'Rusted Relic');
    expect(isCreature(three, active)).toBe(true);
    expect(characteristicsOf(three, active).cardTypes).toEqual(['artifact', 'creature']);
    expect(characteristicsOf(three, active).subtypes).toEqual(['Golem']);
    expect(powerOf(three, active)).toBe(5);
    expect(toughnessOf(three, active)).toBe(5);
  });

  it('does not count an opponent’s artifacts', () => {
    const state = scenario({
      battlefield: [
        { card: RUSTED_RELIC, controller: 0 },
        { card: TRINKET, controller: 1 },
        { card: artifact('Second Trinket', { generic: 1 }), controller: 1 },
      ],
    }).state;
    expect(isCreature(state, oidOf(state, 'Rusted Relic'))).toBe(false);
  });
});

describe('Glint Hawk Idol: another artifact entering lets it become a 2/2 Bird with flying', () => {
  function castTrinket(withIdol: boolean): GameState {
    const start = scenario({
      battlefield: [
        ...(withIdol ? [{ card: GLINT_HAWK_IDOL, controller: 0 as const }] : []),
        ...lands(MOUNTAIN, 2).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[TRINKET], []],
    }).state;
    const cast = reduce(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Plain Trinket'),
      targets: [],
    });
    return cast.state;
  }

  function settle(initial: GameState, accept: boolean): GameState {
    let state = initial;
    for (let guard = 0; guard < 12; guard += 1) {
      const decision = pendingDecision(state);
      if (decision === null) break;
      if (decision.kind === 'optionalTrigger') {
        const answer = legalActions(state).find(
          (action: Action) => 'accept' in action && action.accept === accept,
        );
        if (answer === undefined) throw new Error('no optional answer offered');
        state = reduce(state, answer).state;
      } else if (decision.kind === 'priority') {
        state = reduce(state, { type: 'passPriority', player: decision.player }).state;
        if (state.stack.length === 0 && pendingDecision(state)?.kind === 'priority') break;
      } else break;
    }
    return state;
  }

  it('animates when accepted: 2/2 Bird artifact creature with flying', () => {
    const state = settle(castTrinket(true), true);
    const idol = oidOf(state, 'Glint Hawk Idol');
    expect(isCreature(state, idol)).toBe(true);
    expect(characteristicsOf(state, idol).subtypes).toEqual(['Bird']);
    expect(powerOf(state, idol)).toBe(2);
    expect(toughnessOf(state, idol)).toBe(2);
    expect(hasKeyword(state, idol, 'flying')).toBe(true);
  });

  it('stays an artifact when the may is declined', () => {
    const state = settle(castTrinket(true), false);
    expect(isCreature(state, oidOf(state, 'Glint Hawk Idol'))).toBe(false);
  });

  it('does not trigger on its own entry', () => {
    const start = scenario({
      battlefield: lands(MOUNTAIN, 2).map((card) => ({ card, controller: 0 as const })),
      hands: [[GLINT_HAWK_IDOL], []],
    }).state;
    const cast = reduce(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Glint Hawk Idol'),
      targets: [],
    });
    const state = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    expect(pendingDecision(state)?.kind).not.toBe('optionalTrigger');
    expect(isCreature(state, oidOf(state, 'Glint Hawk Idol'))).toBe(false);
    expect(lookupObject(state.objects, oidOf(state, 'Glint Hawk Idol'))?.zone).toBe('battlefield');
  });
});
