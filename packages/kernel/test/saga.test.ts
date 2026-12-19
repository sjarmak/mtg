import { describe, expect, it } from 'vitest';
import { parseCard, type Card } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  eventsOfType,
  legalActions,
  lookupObject,
  onlyObject,
  reduce,
  scenario,
  settle,
  type GameState,
} from '@mtg/kernel';
import { placeCounters, removeCounters } from '../src/counters';
import { PLAINS } from './cards';
import { withContinuous, withReplacements } from './continuous-helpers';
import { handOidOf, oidOf } from './helpers';

function historySaga(): Card {
  return parseCard({
    kind: 'enchantment',
    id: 'tst-history-saga',
    name: 'Chronicle of Knights',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, W: 2 },
    colors: ['W'],
    subtypes: ['Saga'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [1, 2] },
        effects: [
          {
            kind: 'createToken',
            count: 1,
            token: {
              name: 'Knight',
              colors: ['W'],
              subtypes: ['Knight'],
              power: 2,
              toughness: 2,
              keywords: ['vigilance'],
            },
          },
        ],
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [3] },
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: 2,
            toughness: 1,
            target: { kind: 'noTarget' },
            scope: 'permanentsYouControl',
            scopeFilter: { subtypes: ['Knight'] },
          },
        ],
      },
    ],
  });
}

function threeChapterSaga(): Card {
  return parseCard({
    kind: 'enchantment',
    id: 'tst-three-chapter',
    name: 'Three Acts',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 2 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    subtypes: ['Saga'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [1] },
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [2] },
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [3] },
        effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

function oneChapterSaga(): Card {
  return parseCard({
    kind: 'enchantment',
    id: 'tst-one-chapter',
    name: 'Brief Tale',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 3 },
    manaCost: { W: 1 },
    colors: ['W'],
    subtypes: ['Saga'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [1] },
        effects: [{ kind: 'gainLife', amount: 4, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

function targetedFinalSaga(): Card {
  return parseCard({
    kind: 'enchantment',
    id: 'tst-targeted-final',
    name: 'Targeted Finale',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 4 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    subtypes: ['Saga'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [1] },
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'chapter', chapters: [2] },
        effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      },
    ],
  });
}

function loreOf(state: GameState, oid: string): number {
  const obj = lookupObject(state.objects, oid);
  if (obj === undefined) throw new Error(`missing ${oid}`);
  return counterCount(obj.counters, 'lore');
}

function passBoth(state: GameState): ReturnType<typeof reduce> {
  const p1 = state.turn.priority;
  if (p1 === null) throw new Error('expected priority');
  const first = reduce(state, { type: 'passPriority', player: p1 });
  const p2 = first.state.turn.priority;
  if (p2 === null) return first;
  const second = reduce(first.state, { type: 'passPriority', player: p2 });
  return { state: second.state, events: [...first.events, ...second.events] };
}

function advanceToNextStep(
  initial: GameState,
  targetStep: GameState['turn']['step'],
  targetActive: 0 | 1,
): GameState {
  let state = initial;
  let leftStart = false;
  for (let guard = 0; guard < 200; guard += 1) {
    const actions = legalActions(state);
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass !== undefined) {
      state = reduce(state, pass).state;
    } else {
      const noAttack = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
      if (noAttack !== undefined) {
        state = reduce(state, noAttack).state;
      } else {
        throw new Error(`unexpected decision ${String(state.turn.awaiting)} at ${state.turn.step}`);
      }
    }
    if (state.turn.step !== initial.turn.step || state.turn.number !== initial.turn.number) {
      leftStart = true;
    }
    if (leftStart && state.turn.step === targetStep && state.turn.active === targetActive) {
      return state;
    }
  }
  throw new Error(`did not reach ${targetStep} for player ${String(targetActive)}`);
}

describe('Saga rules (CR 714)', () => {
  it('enters with one lore counter, advances only in controller precombat main, and sacrifices after final chapter resolves', () => {
    const saga = threeChapterSaga();
    const start = scenario({
      hands: [[saga], []],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const sagaOid = handOidOf(start.state, 0, saga.name);

    // Cast Saga and let it resolve (CR 714.3a + CR 714.2c).
    const cast = reduce(start.state, { type: 'castSpell', player: 0, oid: sagaOid, targets: [] }).state;
    const entered = passBoth(cast);
    expect(lookupObject(entered.state.objects, sagaOid)?.zone).toBe('battlefield');
    expect(loreOf(entered.state, sagaOid)).toBe(1);
    expect(entered.state.stack).toHaveLength(1);

    // Resolve Chapter I (+1 life).
    const afterI = passBoth(entered.state);
    expect(afterI.state.players[0].life).toBe(21);
    expect(lookupObject(afterI.state.objects, sagaOid)?.zone).toBe('battlefield');

    // Postcombat main phase does NOT add a lore counter.
    const postcombat = advanceToNextStep(afterI.state, 'postcombatMain', 0);
    expect(loreOf(postcombat, sagaOid)).toBe(1);
    expect(postcombat.stack).toHaveLength(0);

    // Opponent's precombat main phase does NOT add a lore counter.
    const oppMain = advanceToNextStep(postcombat, 'precombatMain', 1);
    expect(loreOf(oppMain, sagaOid)).toBe(1);
    expect(oppMain.stack).toHaveLength(0);

    // Controller's next precombat main phase adds lore counter #2 and triggers Chapter II (CR 714.3b).
    const turn2Main = advanceToNextStep(oppMain, 'precombatMain', 0);
    expect(loreOf(turn2Main, sagaOid)).toBe(2);
    expect(turn2Main.stack).toHaveLength(1);
    const afterII = passBoth(turn2Main);
    expect(afterII.state.players[0].life).toBe(23);
    expect(lookupObject(afterII.state.objects, sagaOid)?.zone).toBe('battlefield');

    // Controller's third precombat main phase adds lore counter #3 and triggers Chapter III.
    // CR 714.4: Saga MUST remain on the battlefield while Chapter III is on the stack!
    const turn3Main = advanceToNextStep(afterII.state, 'precombatMain', 0);
    expect(loreOf(turn3Main, sagaOid)).toBe(3);
    expect(turn3Main.stack).toHaveLength(1);
    expect(lookupObject(turn3Main.objects, sagaOid)?.zone).toBe('battlefield');

    // Once Chapter III resolves and leaves the stack, SBA sacrifices the Saga (CR 714.4).
    const afterIII = passBoth(turn3Main);
    expect(afterIII.state.players[0].life).toBe(26);
    expect(lookupObject(afterIII.state.objects, sagaOid)?.zone).toBe('graveyard');
    expect(eventsOfType(afterIII.events, 'permanentSacrificed')).toEqual(
      expect.arrayContaining([expect.objectContaining({ oid: sagaOid, player: 0 })]),
    );
  });

  it('keeps a 1-chapter Saga on the battlefield while chapter I is on the stack, then sacrifices it', () => {
    const saga = oneChapterSaga();
    const start = scenario({
      hands: [[saga], []],
      battlefield: [{ card: PLAINS, controller: 0 }],
    });
    const sagaOid = handOidOf(start.state, 0, saga.name);
    const cast = reduce(start.state, { type: 'castSpell', player: 0, oid: sagaOid, targets: [] }).state;
    const entered = passBoth(cast);
    expect(lookupObject(entered.state.objects, sagaOid)?.zone).toBe('battlefield');
    expect(loreOf(entered.state, sagaOid)).toBe(1);
    expect(entered.state.stack).toHaveLength(1);

    const resolved = passBoth(entered.state);
    expect(resolved.state.players[0].life).toBe(24);
    expect(lookupObject(resolved.state.objects, sagaOid)?.zone).toBe('graveyard');
  });

  it('triggers grouped chapter abilities for each chapter crossed when multiple lore counters are placed at once', () => {
    const saga = historySaga();
    const start = scenario({
      hands: [[saga], []],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const sagaOid = handOidOf(start.state, 0, saga.name);
    const plainsOid = start.state.battlefield[0]!;
    const doubled = withReplacements(start.state, [
      {
        id: 'rep-double-lore',
        sourceOid: plainsOid,
        controller: 0,
        timestamp: 100,
        duration: 'whileOnBattlefield',
        selfReplacement: false,
        trigger: { kind: 'counterPlacement', controller: 0, counter: 'lore', creatureOnly: false },
        modification: { kind: 'multiplyCounterPlacement', factor: 2 },
      },
    ]);
    const cast = reduce(doubled, { type: 'castSpell', player: 0, oid: sagaOid, targets: [] }).state;
    const entered = passBoth(cast);
    // Enters with 2 lore counters (0 -> 2 crosses both I and II on the grouped chapter!).
    expect(loreOf(entered.state, sagaOid)).toBe(2);
    expect(entered.state.stack).toHaveLength(2);

    const afterFirst = passBoth(entered.state);
    const afterSecond = passBoth(afterFirst.state);
    const knights = afterSecond.state.battlefield.filter(
      (oid) => lookupObject(afterSecond.state.objects, oid)?.card.name === 'Knight',
    );
    expect(knights).toHaveLength(2);
  });

  it('sacrifices immediately when final chapter trigger is removed for having no legal targets', () => {
    const saga = targetedFinalSaga();
    const start = scenario({
      battlefield: [{ card: saga, controller: 0, lore: 1 }],
      step: 'upkeep',
    });
    const sagaOid = oidOf(start.state, saga.name);
    // No creatures exist, so Chapter II has no legal targets and is removed from the stack (CR 603.3d).
    // CR 714.4 then sacrifices the Saga before anyone gets priority in precombatMain.
    const main = advanceToNextStep(start.state, 'precombatMain', 0);
    expect(main.stack).toHaveLength(0);
    expect(lookupObject(main.objects, sagaOid)?.zone).toBe('graveyard');
  });

  it('does not sacrifice if a lore counter is removed before the final chapter leaves the stack, and re-triggers when re-crossed', () => {
    const saga = threeChapterSaga();
    const start = scenario({
      battlefield: [{ card: saga, controller: 0, lore: 2 }],
      step: 'upkeep',
    });
    const sagaOid = oidOf(start.state, saga.name);
    // Enter precombatMain -> lore goes 2 -> 3, Chapter III on stack.
    const main = advanceToNextStep(start.state, 'precombatMain', 0);
    expect(loreOf(main, sagaOid)).toBe(3);
    expect(main.stack).toHaveLength(1);

    // Remove a lore counter while Chapter III is still on the stack (3 -> 2).
    const removed = removeCounters(beginTrace(main), sagaOid, 'lore', 1).trace.state;
    expect(loreOf(removed, sagaOid)).toBe(2);

    // Resolve Chapter III: lore is 2 < 3, so Saga survives!
    const afterFirstIII = passBoth(removed);
    expect(afterFirstIII.state.players[0].life).toBe(23);
    expect(lookupObject(afterFirstIII.state.objects, sagaOid)?.zone).toBe('battlefield');

    // Add a lore counter again (2 -> 3): Chapter III triggers a second time, then Saga is sacrificed.
    const addedAgain = settle(placeCounters(beginTrace(afterFirstIII.state), sagaOid, 'lore', 1, 0)).state;
    expect(loreOf(addedAgain, sagaOid)).toBe(3);
    expect(addedAgain.stack).toHaveLength(1);
    const afterSecondIII = passBoth(addedAgain);
    expect(afterSecondIII.state.players[0].life).toBe(26);
    expect(lookupObject(afterSecondIII.state.objects, sagaOid)?.zone).toBe('graveyard');
  });

  it('does not add lore counters or sacrifice a Saga that has lost all abilities (CR 714.3b / 714.4)', () => {
    const saga = threeChapterSaga();
    const start = scenario({
      battlefield: [
        { card: saga, controller: 0, lore: 2 },
        { card: PLAINS, controller: 0 },
      ],
      step: 'upkeep',
    });
    const sagaOid = oidOf(start.state, saga.name);
    const sourceOid = oidOf(start.state, PLAINS.name);
    const stripped = withContinuous(start.state, [
      {
        id: 'ce-lose-all',
        sourceOid,
        kind: 'abilityChange',
        layer: '6',
        timestamp: 100,
        duration: 'whileOnBattlefield',
        affects: onlyObject(sagaOid),
        enabledWhile: null,
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: true,
      },
    ]);
    const withThree = settle(placeCounters(beginTrace(stripped), sagaOid, 'lore', 1, 0)).state;
    expect(lookupObject(withThree.objects, sagaOid)?.zone).toBe('battlefield');
    expect(loreOf(withThree, sagaOid)).toBe(3);

    const main = advanceToNextStep(withThree, 'precombatMain', 0);
    // Still at 3 lore counters (did not add a 4th) and NOT sacrificed!
    expect(lookupObject(main.objects, sagaOid)?.zone).toBe('battlefield');
    expect(loreOf(main, sagaOid)).toBe(3);
  });
});
