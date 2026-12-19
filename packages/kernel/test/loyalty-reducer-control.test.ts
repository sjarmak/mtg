import { isCastable, parseCard } from '@mtg/dsl';
import { beginTrace, effectiveManaCost, loseLife, moveObject, scenario } from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { costReducer, creature } from './cards';
import { controlledBy, onlyObject, withContinuous } from './continuous-helpers';
import { oidOf } from './helpers';

describe('cost reducers follow their source controller', () => {
  it('transfers fixed creature and artifact reductions without changing their filters or lifetime', () => {
    for (const original of [0, 1] as const)
      for (const cardType of ['creature', 'artifact'] as const) {
        const next = original === 0 ? 1 : 0;
        const source = costReducer('Transferred Discount', { amount: 2, cardType });
        const start = scenario({ battlefield: [{ card: source, controller: original }] });
        const oid = oidOf(start.state, source.name);
        const transferred = withContinuous(start.state, [controlledBy(onlyObject(oid), next)]);
        for (const artifact of [false, true]) {
          const spell = creature('Transfer Subject', 1, 1, { artifact, cost: { generic: 5, R: 1 } });
          if (!isCastable(spell)) throw new Error('uncastable fixture');
          const reduced = cardType === 'creature' || artifact;
          expect(effectiveManaCost(start.state, original, spell)).toMatchObject({
            generic: reduced ? 3 : 5,
            R: 1,
          });
          expect(effectiveManaCost(transferred, original, spell)).toMatchObject({ generic: 5, R: 1 });
          expect(effectiveManaCost(transferred, next, spell)).toMatchObject({
            generic: reduced ? 3 : 5,
            R: 1,
          });
          const departed = moveObject(beginTrace(transferred), oid, 'graveyard');
          expect(effectiveManaCost(departed.state, next, spell)).toMatchObject({ generic: 5, R: 1 });
        }
      }
  });

  it('uses the new controller opponent for a transferred dynamic life-loss reducer', () => {
    const source = parseCard({
      kind: 'creature',
      id: 'transferred-dynamic-reducer',
      name: 'Transferred Dynamic Reducer',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { B: 2, R: 2 },
      colors: ['B', 'R'],
      power: 6,
      toughness: 6,
      opponentsLifeLostThisTurnCasting: true,
    });
    const spell = creature('Dynamic Transfer Subject', 1, 1, { cost: { generic: 9, R: 1 } });
    if (!isCastable(spell)) throw new Error('uncastable fixture');
    for (const original of [0, 1] as const) {
      const next = original === 0 ? 1 : 0;
      const start = scenario({ battlefield: [{ card: source, controller: original }] });
      const losses = loseLife(loseLife(beginTrace(start.state), original, 5), next, 2);
      expect(effectiveManaCost(losses.state, original, spell)).toMatchObject({ generic: 7, R: 1 });
      const oid = oidOf(start.state, source.name);
      const transferred = withContinuous(losses.state, [controlledBy(onlyObject(oid), next)]);
      expect(effectiveManaCost(transferred, original, spell)).toMatchObject({ generic: 9, R: 1 });
      expect(effectiveManaCost(transferred, next, spell)).toMatchObject({ generic: 4, R: 1 });
      const departed = moveObject(beginTrace(transferred), oid, 'graveyard');
      expect(effectiveManaCost(departed.state, next, spell)).toMatchObject({ generic: 9, R: 1 });
    }
  });
});
