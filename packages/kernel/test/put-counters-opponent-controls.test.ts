import { describe, expect, it } from 'vitest';
import { parseCard, safeParseCard, type CardInput } from '@mtg/dsl';
import {
  getObject,
  legalActions,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
  validateAction,
  type PlayerId,
} from '@mtg/kernel';
import { creature, FOREST, lands } from './cards';
import { ForgeEffects } from '../../dsl-coverage/src/forge-import-effects';
import { fields } from '../../dsl-coverage/src/forge-import-syntax';

const source = (target: string): CardInput =>
  ({
    kind: 'artifact',
    id: 'tst-opponent-counters',
    name: 'Source',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1 },
    colors: [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true },
        effects: [{ kind: 'putCounters', counter: 'plusOnePlusOne', count: 2, target: { kind: target } }],
      },
    ],
  }) as unknown as CardInput;

const other = (seat: PlayerId): PlayerId => (seat === 0 ? 1 : 0);
const lower = (text: string) => new ForgeEffects({}, {}, false).effects(fields(text));

describe('put counters on target creature an opponent controls', () => {
  it('validates and keeps the other creature spellings on their own kinds', () => {
    expect(safeParseCard(source('targetCreatureOpponentControls')).ok).toBe(true);
    expect(safeParseCard(source('targetCreatureYouDontControl')).ok).toBe(true);
    expect(safeParseCard(source('targetArtifactOrEnchantment')).ok).toBe(false);
  });

  it('lowers Creature.OppCtrl to the opponent kind and leaves Creature.YouDontCtrl alone', () => {
    const counters = 'CounterType$ P1P1 | CounterNum$ 2';
    expect(lower(`DB$ PutCounter | ValidTgts$ Creature.OppCtrl | ${counters}`)).toEqual([
      {
        kind: 'putCounters',
        counter: 'plusOnePlusOne',
        count: 2,
        target: { kind: 'targetCreatureOpponentControls' },
      },
    ]);
    expect(lower(`DB$ PutCounter | ValidTgts$ Creature.YouDontCtrl | ${counters}`)).toEqual([
      {
        kind: 'putCounters',
        counter: 'plusOnePlusOne',
        count: 2,
        target: { kind: 'targetCreatureYouDontControl' },
      },
    ]);
  });

  it.each([0, 1] as const)(
    'offers only opposing creatures and counters exactly the chosen one (seat %i)',
    (seat) => {
      const card = parseCard(source('targetCreatureOpponentControls'));
      const state = scenario({
        active: seat,
        battlefield: [
          { card, controller: seat },
          { card: creature('Grizzly Bears', 3, 3), controller: seat },
          { card: creature('Hill Giant', 3, 3), controller: other(seat) },
          { card: creature('Serra Angel', 4, 4), controller: other(seat) },
          ...lands(FOREST, 1).map((land) => ({ card: land, controller: seat })),
        ],
      }).state;
      const find = (name: string) => state.battlefield.find((id) => getObject(state, id).card.name === name)!;
      const oid = find('Source');
      const targets = legalActions(state)
        .filter((a) => a.type === 'activateAbility' && a.oid === oid)
        .map((a) => (a.type === 'activateAbility' ? a.targets[0] : null));
      expect(targets).toHaveLength(2);
      expect(targets).toEqual(
        expect.arrayContaining([
          { kind: 'permanent', oid: find('Hill Giant') },
          { kind: 'permanent', oid: find('Serra Angel') },
        ]),
      );
      const own = {
        type: 'activateAbility',
        player: seat,
        oid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: find('Grizzly Bears') }],
        sacrifices: [],
      } as const;
      expect(validateAction(state, own)).not.toBeNull();
      const chosen = { ...own, targets: [{ kind: 'permanent', oid: find('Hill Giant') }] } as const;
      expect(validateAction(state, chosen)).toBeNull();
      let current = reduce(state, chosen).state;
      for (let guard = 0; guard < 4 && current.stack.length > 0; guard += 1) {
        const decision = pendingDecision(current);
        if (decision?.kind !== 'priority') break;
        current = reduceAll(current, [{ type: 'passPriority', player: decision.player }]).state;
      }
      expect(getObject(current, find('Hill Giant')).counters.plusOnePlusOne).toBe(2);
      expect(getObject(current, find('Serra Angel')).counters.plusOnePlusOne).toBe(0);
      expect(getObject(current, find('Grizzly Bears')).counters.plusOnePlusOne).toBe(0);
    },
  );
});
