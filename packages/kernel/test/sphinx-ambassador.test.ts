import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { Action, ReduceResult } from '@mtg/kernel';
import { eventsOfType, lookupObject, pendingDecision, scenario, validateAction } from '@mtg/kernel';
import { creature, instant } from './cards';
import { apply, oidOf } from './helpers';

const SPHINX_AMBASSADOR = parseCard({
  kind: 'creature',
  id: 'm10-sphinx-ambassador',
  name: 'Sphinx Ambassador',
  rarity: 'mythic',
  set: { code: 'M10', collectorNumber: 73 },
  colors: ['U'],
  manaCost: { generic: 5, U: 2 },
  subtypes: ['Sphinx'],
  keywords: ['flying'],
  power: 5,
  toughness: 5,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfDealsCombatDamageToPlayer',
      printedSourceReference: 'thisCreature',
      effects: [{ kind: 'searchLibraryThenOwnerNamesCard', target: { kind: 'triggeringPlayer' } }],
    },
  ],
} as unknown as CardInput);

const WURM = creature('Library Wurm', 3, 3);
const BEAR = creature('Library Bear', 2, 2);
const SPELL = instant('Library Spell', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }]);

function toSearch(library: readonly Card[]): ReduceResult {
  const start = scenario({
    battlefield: [{ card: SPHINX_AMBASSADOR, controller: 0 }],
    libraries: [[], library],
    step: 'declareAttackers',
  });
  let current = apply(start, {
    type: 'declareAttackers',
    player: 0,
    attackers: [{ oid: oidOf(start.state, 'Sphinx Ambassador'), defender: 1 }],
  });
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind === 'searchLibrary') return current;
    current =
      decision.kind === 'declareBlockers'
        ? apply(current, { type: 'declareBlockers', player: decision.player, blocks: [] })
        : apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('the combat-damage trigger never reached its search');
}

function foundCard(result: ReduceResult, name: string): Action {
  const decision = pendingDecision(result.state);
  if (decision?.kind !== 'searchLibrary') throw new Error('no search is pending');
  const action = decision.options.find(
    (option) =>
      option.type === 'searchLibrary' &&
      option.found !== null &&
      lookupObject(result.state.objects, option.found)?.card.name === name,
  );
  if (action === undefined) throw new Error(`${name} was not offered`);
  return action;
}

function names(result: ReduceResult, oids: readonly string[]): string[] {
  return oids.map((oid) => lookupObject(result.state.objects, oid)?.card.name ?? '?');
}

function searchAndName(library: readonly Card[], found: string, named: string): ReduceResult {
  const searching = toSearch(library);
  const searched = apply(searching, foundCard(searching, found));
  return apply(searched, { type: 'chooseCardName', player: 1, name: named });
}

describe('Sphinx Ambassador', () => {
  it('has its controller search the damaged player library, offering every card in it', () => {
    const searching = toSearch([WURM, BEAR, SPELL]);
    const decision = pendingDecision(searching.state);
    if (decision?.kind !== 'searchLibrary') throw new Error('no search is pending');
    expect(decision.player).toBe(0);
    expect(names(searching, decision.cards)).toEqual(['Library Wurm', 'Library Bear', 'Library Spell']);
    expect(decision.options.some((option) => option.type === 'searchLibrary' && option.found === null)).toBe(
      false,
    );
  });

  it('then has the searched player, not the controller, choose the card name', () => {
    const searching = toSearch([WURM, BEAR]);
    const searched = apply(searching, foundCard(searching, 'Library Wurm'));
    expect(pendingDecision(searched.state)).toMatchObject({ kind: 'cardName', player: 1 });
    expect(
      validateAction(searched.state, { type: 'chooseCardName', player: 0, name: 'Library Bear' }),
    ).not.toBeNull();
  });

  it('offers the controller the creature when its name differs from the chosen one', () => {
    const named = searchAndName([WURM, BEAR], 'Library Wurm', 'Library Bear');
    const decision = pendingDecision(named.state);
    expect(decision).toMatchObject({ kind: 'searchLibrary', player: 0 });
    const put = foundCard(named, 'Library Wurm');
    const done = apply(named, put);
    const wurm = oidOf(done.state, 'Library Wurm');
    expect(lookupObject(done.state.objects, wurm)?.controller).toBe(0);
    expect(done.state.battlefield).toContain(wurm);
    expect(names(done, done.state.players[1].library)).toEqual(['Library Bear']);
    expect(eventsOfType(done.events, 'libraryShuffled').map((event) => event.player)).toEqual([1]);
  });

  it('lets the controller decline the put, leaving the card in the library', () => {
    const named = searchAndName([WURM, BEAR], 'Library Wurm', 'Library Bear');
    const done = apply(named, { type: 'searchLibrary', player: 0, found: null });
    expect(done.state.battlefield).not.toContain(
      done.state.players[1].library.find(
        (oid) => lookupObject(done.state.objects, oid)?.card.name === 'Library Wurm',
      ),
    );
    expect(names(done, done.state.players[1].library).sort()).toEqual(['Library Bear', 'Library Wurm']);
    expect(eventsOfType(done.events, 'libraryShuffled').map((event) => event.player)).toEqual([1]);
  });

  it('puts nothing onto the battlefield when the creature has the chosen name', () => {
    const done = searchAndName([WURM, BEAR], 'Library Wurm', 'Library Wurm');
    expect(pendingDecision(done.state)?.kind).not.toBe('searchLibrary');
    expect(names(done, done.state.players[1].library).sort()).toEqual(['Library Bear', 'Library Wurm']);
    expect(done.state.battlefield).toHaveLength(1);
    expect(eventsOfType(done.events, 'libraryShuffled').map((event) => event.player)).toEqual([1]);
  });

  it('puts nothing onto the battlefield when the card found is not a creature card', () => {
    const done = searchAndName([SPELL, BEAR], 'Library Spell', 'Library Bear');
    expect(pendingDecision(done.state)?.kind).not.toBe('searchLibrary');
    expect(names(done, done.state.players[1].library).sort()).toEqual(['Library Bear', 'Library Spell']);
    expect(done.state.battlefield).toHaveLength(1);
    expect(eventsOfType(done.events, 'libraryShuffled').map((event) => event.player)).toEqual([1]);
  });

  it('still shuffles and resolves when the library is empty', () => {
    const done = toSearch([]);
    expect(pendingDecision(done.state)?.kind).not.toBe('searchLibrary');
    expect(pendingDecision(done.state)?.kind).not.toBe('cardName');
    expect(eventsOfType(done.events, 'libraryShuffled').map((event) => event.player)).toEqual([1]);
  });
});
