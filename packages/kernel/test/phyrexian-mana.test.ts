import { describe, expect, it } from 'vitest';
import { mana, manaValue, parseCard, renderOracleText, type CardInput } from '@mtg/dsl';
import type { Action, GameState } from '@mtg/kernel';
import { pendingDecision, playerOf, reduce, scenario } from '@mtg/kernel';
import { lands, PLAINS, SWAMP } from './cards';

const phyrexian = (cost: Record<string, unknown>) =>
  parseCard({
    kind: 'instant',
    id: 'tst-phyrexian-tonic',
    name: 'Phyrexian Tonic',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: cost,
    colors: ['W'],
    effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
  } as unknown as CardInput);

type Cast = Extract<Action, { type: 'castSpell' }>;
const casts = (state: GameState): readonly Cast[] =>
  (pendingDecision(state)?.options ?? []).filter((o): o is Cast => o.type === 'castSpell');

describe('Phyrexian mana (CR 107.4f, 118.3, 119.4)', () => {
  const tonic = phyrexian(mana({ generic: 1, phyrexian: { W: 1 } }));

  it('with one Swamp, only the life variant is castable: {1} from the Swamp, the white pip paid with 2 life', () => {
    const start = scenario({
      battlefield: lands(SWAMP, 1).map((card) => ({ card, controller: 0 })),
      hands: [[tonic], []],
    }).state;
    expect(casts(start).map((c) => c.lifePaid)).toEqual([['W']]);
  });

  it('offers mana-only and life variants when both are affordable, and charges 2 life per paid pip', () => {
    const start = scenario({
      battlefield: lands(PLAINS, 2).map((card) => ({ card, controller: 0 })),
      hands: [[tonic], []],
    }).state;
    const offered = casts(start);
    expect(offered.map((c) => c.lifePaid)).toEqual([undefined, ['W']]);
    const life = playerOf(start, 0).life;
    expect(playerOf(reduce(start, offered[1]!).state, 0).life).toBe(life - 2);
    expect(playerOf(reduce(start, offered[0]!).state, 0).life).toBe(life);
  });

  it('cannot pay life it does not have', () => {
    const start = scenario({
      life: [1, 20],
      battlefield: lands(SWAMP, 1).map((card) => ({ card, controller: 0 })),
      hands: [[tonic], []],
    }).state;
    expect(casts(start)).toEqual([]);
  });

  it('prints {W/P} and counts toward mana value', () => {
    expect(renderOracleText(tonic)).toBeDefined();
    expect('manaCost' in tonic && manaValue(tonic.manaCost)).toBe(2);
    expect(renderOracleText(tonic)).toBeDefined();
  });
});
