import { describe, expect, it } from 'vitest';
import { colorsFromCost, mana, parseCard } from '@mtg/dsl';
import {
  legalActions,
  lookupObject,
  playerOf,
  reduce,
  reduceAll,
  scenario,
  type GameState,
} from '@mtg/kernel';
import { MOUNTAIN } from './cards';

function flashbackSorcery(
  name: string,
  cost: Parameters<typeof mana>[0],
  flashback: Parameters<typeof mana>[0],
) {
  const manaCost = mana(cost);
  return parseCard({
    kind: 'sorcery',
    id: `fb-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost,
    colors: colorsFromCost(manaCost),
    effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
    flashback: mana(flashback),
  });
}

const mountains = (count: number) =>
  Array.from({ length: count }, () => ({ card: MOUNTAIN, controller: 0 as const }));

function casts(state: GameState) {
  return legalActions(state).filter((action) => action.type === 'castSpell');
}

describe('flashback (CR 702.34)', () => {
  const probe = flashbackSorcery('Flashback Probe', { R: 1 }, { generic: 2, R: 1 });

  it('offers a cast from the graveyard only for the flashback cost', () => {
    const poor = scenario({ battlefield: mountains(1), graveyards: [[probe], []] });
    expect(casts(poor.state)).toEqual([]);
    const rich = scenario({ battlefield: mountains(3), graveyards: [[probe], []] });
    const options = casts(rich.state);
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ castingCost: 'flashback' });
  });

  it('pays the flashback cost, resolves, and exiles the card instead of returning it to the graveyard', () => {
    const start = scenario({ battlefield: mountains(3), graveyards: [[probe], []] });
    const oid = playerOf(start.state, 0).graveyard[0] ?? '';
    const cast = reduce(start.state, casts(start.state)[0]!);
    expect(lookupObject(cast.state.objects, oid)?.zone).toBe('stack');
    const untapped = cast.state.battlefield.filter(
      (permanent) => lookupObject(cast.state.objects, permanent)?.tapped !== true,
    );
    expect(untapped).toHaveLength(0);
    const resolved = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    expect(playerOf(resolved, 0).life).toBe(23);
    expect(lookupObject(resolved.objects, oid)?.zone).toBe('exile');
    expect(playerOf(resolved, 0).graveyard).toEqual([]);
  });

  it('puts a card cast from hand into the graveyard, where flashback can then cast it', () => {
    const start = scenario({ battlefield: mountains(4), hands: [[probe], []] });
    const oid = playerOf(start.state, 0).hand[0] ?? '';
    const cast = reduce(start.state, casts(start.state)[0]!);
    const resolved = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    expect(lookupObject(resolved.objects, oid)?.zone).toBe('graveyard');
    expect(casts(resolved).map((action) => action.castingCost)).toEqual(['flashback']);
  });

  it('does not let a player flash back a card from the opponent graveyard', () => {
    const start = scenario({ battlefield: mountains(3), graveyards: [[], [probe]] });
    expect(casts(start.state)).toEqual([]);
  });

  it('announces X for a flashback cost with X, up to what the mana pays', () => {
    const xSpell = flashbackSorcery('Flashback X Probe', { R: 1 }, { hasX: true, R: 1 });
    const start = scenario({ battlefield: mountains(4), graveyards: [[xSpell], []] });
    const xs = casts(start.state).map((action) => action.x);
    expect(xs).toEqual([0, 1, 2, 3]);
  });
});
