import { describe, expect, it } from 'vitest';
import { cardManaValue, parseCard } from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  copiableValuesOf,
  legalActions,
  lookupObject,
  moveObject,
  pendingDecision,
  scenario,
  stateFingerprint,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, MOUNTAIN } from './cards';
import { apply, oidOf } from './helpers';

const front = parseCard({
  kind: 'creature',
  id: 'copy-front',
  name: 'Copy Front',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 42 },
  manaCost: { G: 1 },
  colors: ['G'],
  power: 2,
  toughness: 2,
  abilities: [{ kind: 'activated', cost: { mana: { generic: 1 } }, transformSelf: true, effects: [] }],
  backFace: { kind: 'creature', name: 'Copy Back', colors: ['R'], power: 3, toughness: 4 },
});
const clone = parseCard({
  kind: 'creature',
  id: 'copy-shell',
  name: 'Copy Shell',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 43 },
  manaCost: {},
  power: 0,
  toughness: 0,
  entryReplacement: { kind: 'entersAsCopyOfCreature' },
});

function act(start: ReduceResult, wanted: (action: Action) => boolean): ReduceResult {
  const action = legalActions(start.state).find(wanted);
  if (action === undefined) throw new Error(`missing action at ${pendingDecision(start.state)?.kind}`);
  return apply(start, action);
}

function resolve(start: ReduceResult): ReduceResult {
  let current = start;
  while (current.state.stack.length > 0 && pendingDecision(current.state)?.kind === 'priority')
    current = act(current, (action) => action.type === 'passPriority');
  return current;
}

function copy(start: ReduceResult, source: string): ReduceResult {
  const cast = act(
    start,
    (action) => action.type === 'castSpell' && action.oid === start.state.players[0].hand[0],
  );
  const pending = resolve(cast);
  return act(pending, (action) => action.type === 'chooseEntryCopy' && action.copyOf === source);
}

describe('transformed back-face copy snapshots', () => {
  it('normalizes only copied back-face cost, including copy-of-copy, and resets on reentry', () => {
    const start = scenario({
      battlefield: [
        { card: front, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[clone, clone], []],
    });
    const source = oidOf(start.state, front.name);
    const [first, second] = start.state.players[0].hand;
    const transformed = resolve(
      act(start, (action) => action.type === 'activateAbility' && action.oid === source),
    );
    const one = copy(transformed, source);
    expect(cardManaValue(copiableValuesOf(one.state, source))).toBe(1);
    expect(cardManaValue(copiableValuesOf(one.state, first!))).toBe(0);
    const two = copy(one, first!);
    expect(cardManaValue(copiableValuesOf(two.state, second!))).toBe(0);
    for (const oid of [source, first!, second!]) {
      expect(characteristicsOf(two.state, oid)).toMatchObject({ colors: ['R'], power: 3, toughness: 4 });
    }
    const replayed = copy(copy(transformed, source), first!);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(two.state));
    const left = moveObject(beginTrace(two.state), first!, 'exile');
    expect(lookupObject(left.state.objects, first!)?.copiableCard).toBeUndefined();
    const returned = moveObject(left, first!, 'battlefield');
    const declined = act(returned, (action) => action.type === 'chooseEntryCopy' && action.copyOf === null);
    expect(lookupObject(declined.state.objects, first!)?.zone).toBe('graveyard');
    expect(cardManaValue(lookupObject(declined.state.objects, first!)!.card)).toBe(0);
  });

  it('keeps a non-DFC copied mana value and other characteristics unchanged', () => {
    const ordinary = creature('Ordinary Copy Source', 5, 6, { cost: { generic: 3, G: 1 } });
    const start = scenario({ battlefield: [{ card: ordinary, controller: 0 }], hands: [[clone], []] });
    const oid = start.state.players[0].hand[0]!;
    const result = copy(start, oidOf(start.state, ordinary.name));
    expect(cardManaValue(copiableValuesOf(result.state, oid))).toBe(4);
    expect(characteristicsOf(result.state, oid)).toMatchObject({ colors: ['G'], power: 5, toughness: 6 });
  });
});
