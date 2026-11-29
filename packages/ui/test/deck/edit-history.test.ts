/**
 * The deck history and the card-by-card difference behind undo, redo and
 * *changes since saved* (issue 328).
 *
 * Decks here are plain tallies, because the history knows nothing about a
 * deck's shape and the difference is defined over names. Every expected list
 * is written out by hand rather than computed, so a sort or a sign that goes
 * wrong in `deckChanges` cannot also go wrong in the expectation.
 */
import { describe, expect, it } from 'vitest';
import {
  changePhrase,
  changesSentence,
  deckChanges,
  limitedTally,
  tallyNames,
} from '../../src/routes/deck/deck-diff';
import type { Tally } from '../../src/routes/deck/deck-diff';
import {
  HISTORY_DEPTH,
  historyKey,
  recordEdit,
  redoEdit,
  rewriteHistory,
  startHistory,
  undoEdit,
} from '../../src/routes/deck/edit-history';

const asTally = (value: Tally): Tally => value;
const deck = (entries: Record<string, number>): Tally => new Map(Object.entries(entries));

describe('the difference between two decks', () => {
  it('lists other cards before basics, additions before cuts, and leaves unmoved cards out', () => {
    const before = deck({ Ember: 2, Tide: 4, Mountain: 8, Swamp: 1 });
    const after = deck({ Ember: 3, Tide: 1, Island: 2, Mountain: 8, Grove: 1 });
    expect(deckChanges(before, after)).toEqual([
      { name: 'Ember', delta: 1 },
      { name: 'Grove', delta: 1 },
      { name: 'Tide', delta: -3 },
      { name: 'Island', delta: 2 },
      { name: 'Swamp', delta: -1 },
    ]);
  });

  it('reads a card cut to nothing and a card new to the deck', () => {
    expect(deckChanges(deck({ Ember: 2 }), deck({ Tide: 1 }))).toEqual([
      { name: 'Tide', delta: 1 },
      { name: 'Ember', delta: -2 },
    ]);
  });

  it('says a swap of two copies of one card is no change at all', () => {
    expect(deckChanges(tallyNames(['Ember', 'Tide']), tallyNames(['Tide', 'Ember']))).toEqual([]);
  });

  it('counts a printed deck by name, basics included, so twin printings are one card', () => {
    const card = (physicalId: string, name: string) => ({ physicalId, facts: { name } });
    const tally = limitedTally({
      pool: [card('a', 'Ember'), card('b', 'Ember'), card('c', 'Tide')],
      selectedPhysicalIds: ['a', 'b'],
      basics: { Plains: 0, Island: 0, Swamp: 0, Mountain: 3, Forest: 0 },
      minimumDeckSize: 40,
      suggestedBasicLands: 17,
    } as unknown as Parameters<typeof limitedTally>[0]);
    expect([...tally.entries()]).toEqual([
      ['Ember', 2],
      ['Mountain', 3],
    ]);
  });

  it('phrases a change with a sign and caps a long sentence', () => {
    expect(changePhrase({ name: 'Ember', delta: 2 })).toBe('+2 Ember');
    expect(changePhrase({ name: 'Tide', delta: -1 })).toBe('\u22121 Tide');
    const many = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, delta: -1 }));
    expect(changesSentence(many)).toBe('\u22121 A, \u22121 B, \u22121 C and 2 more');
  });
});

describe('the edit history', () => {
  const tally = (value: Tally): Tally => value;

  it('undoes and redoes one step at a time', () => {
    const a = deck({ Ember: 1 });
    const b = deck({ Ember: 2 });
    const c = deck({ Ember: 2, Tide: 1 });
    let history = recordEdit(recordEdit(startHistory(a), b, tally), c, tally);
    history = undoEdit(history);
    expect(history.present).toBe(b);
    history = undoEdit(history);
    expect(history.present).toBe(a);
    expect(undoEdit(history)).toBe(history);
    history = redoEdit(redoEdit(history));
    expect(history.present).toBe(c);
    expect(redoEdit(history)).toBe(history);
  });

  it('drops the redo branch when a different edit follows an undo', () => {
    const a = deck({ Ember: 1 });
    const b = deck({ Ember: 2 });
    const other = deck({ Tide: 1 });
    const history = recordEdit(undoEdit(recordEdit(startHistory(a), b, tally)), other, tally);
    expect(history.future).toEqual([]);
    expect(history.past).toEqual([a]);
  });

  it('records nothing for an edit that leaves every card where it was', () => {
    const a = deck({ Ember: 1 });
    const same = deck({ Ember: 1 });
    const history = recordEdit(startHistory(a), same, tally);
    expect(history.past).toEqual([]);
    expect(history.present).toBe(same);
  });

  it('keeps no more than the stated depth behind the present', () => {
    let history = startHistory(asTally(deck({ Ember: 0 })));
    for (let count = 1; count <= HISTORY_DEPTH + 5; count += 1) {
      history = recordEdit(history, deck({ Ember: count }), tally);
    }
    expect(history.past).toHaveLength(HISTORY_DEPTH);
    expect(history.past[0]?.get('Ember')).toBe(5);
  });

  it('rewrites every step at once and leaves the steps where they were', () => {
    const widen = (value: Tally): Tally => new Map([...value, ['Pool', 1]]);
    let history = recordEdit(startHistory(deck({ Ember: 1 })), deck({ Ember: 2 }), tally);
    history = undoEdit(history);
    const rewritten = rewriteHistory(history, widen);
    expect(rewritten.past).toHaveLength(0);
    expect(rewritten.future).toHaveLength(1);
    expect(rewritten.present.get('Pool')).toBe(1);
    expect(rewritten.future[0]?.get('Pool')).toBe(1);
    expect(rewriteHistory(history, (value) => value)).toBe(history);
  });
});

describe('the history keys', () => {
  it('reads Ctrl or Cmd with Z as undo and with Shift, or Ctrl+Y, as redo', () => {
    expect(historyKey({ key: 'z', ctrlKey: true })).toBe('undo');
    expect(historyKey({ key: 'z', metaKey: true })).toBe('undo');
    expect(historyKey({ key: 'Z', metaKey: true, shiftKey: true })).toBe('redo');
    expect(historyKey({ key: 'y', ctrlKey: true })).toBe('redo');
    expect(historyKey({ key: 'y', metaKey: true })).toBeNull();
    expect(historyKey({ key: 'z' })).toBeNull();
    expect(historyKey({ key: 'z', ctrlKey: true, altKey: true })).toBeNull();
  });

  it('leaves a text field its own undo', () => {
    expect(historyKey({ key: 'z', ctrlKey: true, target: { tagName: 'INPUT' } })).toBeNull();
    expect(historyKey({ key: 'z', ctrlKey: true, target: { tagName: 'textarea' } })).toBeNull();
    expect(
      historyKey({ key: 'z', ctrlKey: true, target: { tagName: 'DIV', isContentEditable: true } }),
    ).toBeNull();
    expect(historyKey({ key: 'z', ctrlKey: true, target: { tagName: 'BUTTON' } })).toBe('undo');
  });
});
