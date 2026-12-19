import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { lookupObject, pendingDecision, reduce, scenario, type GameState } from '@mtg/kernel';
import { boardPosition } from '../../src/routes/play/position';

const MOUNTAIN = parseCard({
  kind: 'land',
  id: 'tst-mountain',
  name: 'Mountain',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  supertypes: ['basic'],
  basicLandType: 'Mountain',
  producesMana: ['R'],
});

const ISLAND = parseCard({
  kind: 'land',
  id: 'tst-island',
  name: 'Island',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  supertypes: ['basic'],
  basicLandType: 'Island',
  producesMana: ['U'],
});

const BEAR = parseCard({
  kind: 'creature',
  id: 'tst-bear',
  name: 'Runeclaw Bear',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 3 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  subtypes: ['Bear'],
  power: 2,
  toughness: 2,
});

const ACT_OF_TREASON = parseCard({
  kind: 'sorcery',
  id: 'tst-treason',
  name: 'Act of Treason',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 4 },
  manaCost: { generic: 2, R: 1 },
  colors: ['R'],
  effects: [
    { kind: 'gainControlUntilEndOfTurn', target: { kind: 'targetCreature' } },
    { kind: 'untapPermanent', target: { kind: 'thatCreature' } },
    { kind: 'grantKeywordUntilEndOfTurn', keyword: 'haste', target: { kind: 'thatCreature' } },
  ],
});

const MIND_CONTROL = parseCard({
  kind: 'enchantment',
  id: 'tst-mind-control',
  name: 'Mind Control',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 5 },
  manaCost: { generic: 3, U: 2 },
  colors: ['U'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [{ kind: 'gainControl' }],
  },
});

function castAndResolve(initial: GameState, targetOid: string): GameState {
  let state = initial;
  const decision = pendingDecision(state);
  const cast = decision?.options.find(
    (option) =>
      option.type === 'castSpell' &&
      option.targets?.some(
        (target) => target !== null && target.kind === 'permanent' && target.oid === targetOid,
      ),
  );
  if (cast === undefined) throw new Error('expected targeted cast option');
  state = reduce(state, cast).state;
  for (let step = 0; step < 6 && state.stack.length > 0; step += 1) {
    const pass = pendingDecision(state)?.options.find((option) => option.type === 'passPriority');
    if (pass === undefined) break;
    state = reduce(state, pass).state;
  }
  return state;
}

describe('control-changing effects move permanents to the new controller side', () => {
  it('moves a creature stolen with Act of Treason from opponent battlefield to your battlefield', () => {
    const start = scenario({
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: BEAR, controller: 1 },
      ],
      hands: [[ACT_OF_TREASON], []],
      libraries: [[MOUNTAIN], [MOUNTAIN]],
    }).state;
    const bearOid = start.battlefield.find(
      (oid) => lookupObject(start.objects, oid)?.card.name === 'Runeclaw Bear',
    )!;

    const before = boardPosition(start, 0, ['You', 'Bot'], null);
    expect(before.opponent.battlefield.permanents.map((permanent) => permanent.key)).toContain(bearOid);
    expect(before.you.battlefield.permanents.map((permanent) => permanent.key)).not.toContain(bearOid);

    const afterState = castAndResolve(start, bearOid);
    const after = boardPosition(afterState, 0, ['You', 'Bot'], null);
    expect(after.you.battlefield.permanents.map((permanent) => permanent.key)).toContain(bearOid);
    expect(after.opponent.battlefield.permanents.map((permanent) => permanent.key)).not.toContain(bearOid);
    expect(after.you.battlefield.permanents).toHaveLength(4);
    expect(after.opponent.battlefield.permanents).toHaveLength(0);
  });

  it('moves both the stolen creature and Mind Control aura to your battlefield', () => {
    const start = scenario({
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: BEAR, controller: 1 },
      ],
      hands: [[MIND_CONTROL], []],
      libraries: [[ISLAND], [ISLAND]],
    }).state;
    const bearOid = start.battlefield.find(
      (oid) => lookupObject(start.objects, oid)?.card.name === 'Runeclaw Bear',
    )!;

    const afterState = castAndResolve(start, bearOid);
    const after = boardPosition(afterState, 0, ['You', 'Bot'], null);
    const yourKeys = after.you.battlefield.permanents.map((permanent) => permanent.key);
    const aura = after.you.battlefield.permanents.find((permanent) => permanent.card.name === 'Mind Control');

    expect(yourKeys).toContain(bearOid);
    expect(aura).toBeDefined();
    expect(aura?.attachedToKey).toBe(bearOid);
    expect(aura?.controlledBy).toBeUndefined();
    expect(after.opponent.battlefield.permanents).toHaveLength(0);
    expect(after.you.battlefield.permanents).toHaveLength(7);
    expect(after.opponent.battlefield.permanents).toHaveLength(0);
  });
});
