import { parseCard, type Card, type Effect } from '@mtg/dsl';
import { legalActions, lookupObject, pendingDecision, scenario, type ReduceResult } from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST, sorcery } from './cards';
import { apply, oidOf } from './helpers';

function finish(start: ReduceResult): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 40; guard += 1) {
    if (current.state.stack.length === 0 && current.state.pendingScry === undefined) return current;
    const decision = pendingDecision(current.state);
    if (decision === null) throw new Error('resolution lost its decision');
    const action =
      decision.kind === 'priority'
        ? ({ type: 'passPriority', player: decision.player } as const)
        : decision.options[0];
    if (action === undefined) throw new Error('resolution offered no answer');
    current = apply(current, action);
  }
  throw new Error('resolution did not finish');
}

function zoneSpell(pause: boolean): Card {
  const first: Effect[] = [{ kind: 'putOnLibrary', position: 'top', target: { kind: 'targetCreature' } }];
  if (pause) first.push({ kind: 'scry', count: 1 });
  return parseCard({
    ...sorcery('Changing Current', [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }]),
    effects: [],
    modeRange: { min: 1, max: 2 },
    modes: [{ effects: first }, { effects: [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }] }],
  });
}

describe('object targets across instructions of a resolution', () => {
  it.each([false, true])(
    'bounded model: a moved target is not followed by another mode, including across a scry pause=%s',
    (pause) => {
      const spell = zoneSpell(pause);
      const bodies = Array.from({ length: 4 }, (_, index) => creature(`Current Body ${index}`, 2, 3));
      const observed: string[][] = [];
      const expected: string[][] = [];
      for (const seat of [0, 1] as const) {
        const start = scenario({
          active: seat,
          hands: seat === 0 ? [[spell], []] : [[], [spell]],
          libraries: [[FOREST], [FOREST]],
          battlefield: [
            { card: FOREST, controller: seat },
            ...bodies.map((card, index) => ({ card, controller: index < 2 ? seat : ((1 - seat) as 0 | 1) })),
          ],
        });
        const ids = bodies.map((body) => oidOf(start.state, body.name));
        const casts = legalActions(start.state).filter((action) => action.type === 'castSpell');
        expect(casts).toHaveLength(24);
        for (const cast of casts) {
          const chosen = cast.targets.flatMap((target) => (target?.kind === 'permanent' ? [target.oid] : []));
          const done = finish(apply(start, cast));
          observed.push(ids.map((oid) => lookupObject(done.state.objects, oid)!.zone));
          expected.push(
            ids.map((oid) =>
              cast.mode !== 2 && oid === chosen[0]
                ? 'library'
                : cast.mode !== 1 && oid === chosen.at(-1)
                  ? 'hand'
                  : 'battlefield',
            ),
          );
        }
      }
      expect(observed).toEqual(expected);
      expect(observed).toHaveLength(48);
    },
  );
});
