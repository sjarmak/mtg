import { parseCard, type Card } from '@mtg/dsl';
import {
  attachmentOf,
  characteristicsOf,
  eventsOfType,
  legalActions,
  lookupObject,
  pendingDecision,
  scenario,
  type Action,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST, lands } from './cards';
import { apply, playCombat } from './helpers';

function weapon(name: string, equipMana: number, modifications: unknown[], effects: unknown[]): Card {
  return parseCard({
    kind: 'artifact',
    id: `eq-${name.toLowerCase().replace(/\W+/g, '-')}`,
    name,
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 3 },
    subtypes: ['Equipment'],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: equipMana } },
        attach: { modifications, ...(equipMana === 0 ? { explicitZeroCost: true as const } : {}) },
        effects: [],
      },
      ...(effects.length === 0
        ? []
        : [{ kind: 'triggered', condition: 'equippedCreatureDealsCombatDamageToPlayer', effects }]),
    ],
  } as never);
}

const PROTECTION_RED = {
  kind: 'grantKeywordAbilities',
  grants: [{ kind: 'protection', quality: { kind: 'color', color: 'R' } }],
};
const BONUS = { kind: 'statBonus', power: 2, toughness: 2 };

const LIFEGAIN = weapon(
  'Sunblade',
  2,
  [BONUS, PROTECTION_RED],
  [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
);
const WOLFMILL = weapon(
  'Wolfblade',
  2,
  [BONUS],
  [
    {
      kind: 'createToken',
      count: 1,
      token: { name: 'Wolf', power: 2, toughness: 2, colors: ['G'], subtypes: ['Wolf'] },
    },
    { kind: 'millCards', count: 10, target: { kind: 'triggeringPlayer' } },
  ],
);
const GREAVES = weapon('Swiftboots', 0, [{ kind: 'grantKeyword', keyword: 'haste' }], []);

const KAELEN = creature('Kaelen', 2, 2);
const SERAPHINE = creature('Seraphine', 1, 3);
const WALL = creature('Stone Wall', 0, 6);

function board(cards: readonly Card[], extra: readonly Card[] = []): ReduceResult {
  return scenario({
    battlefield: [
      ...[KAELEN, SERAPHINE, ...cards].map((card) => ({ card, controller: 0 as const })),
      ...lands(FOREST, 6).map((card) => ({ card, controller: 0 as const })),
      ...extra.map((card) => ({ card, controller: 1 as const })),
    ],
  });
}

function oidNamed(state: GameState, name: string): ObjectId {
  const found = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.name === name);
  if (found === undefined) throw new Error(`no ${name} on the battlefield`);
  return found;
}

function equipOptions(state: GameState, source: ObjectId): readonly Action[] {
  return legalActions(state).filter((action) => action.type === 'activateAbility' && action.oid === source);
}

function equip(start: ReduceResult, sourceName: string, hostName: string): ReduceResult {
  const source = oidNamed(start.state, sourceName);
  const host = oidNamed(start.state, hostName);
  const action = equipOptions(start.state, source).find(
    (option) =>
      option.type === 'activateAbility' &&
      option.targets.some((target) => target?.kind === 'permanent' && target.oid === host),
  );
  if (action === undefined) throw new Error(`no equip of ${sourceName} onto ${hostName}`);
  let current = apply(start, action);
  while (current.state.stack.length > 0) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error(`stopped on ${decision?.kind}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function attack(
  start: ReduceResult,
  attackers: readonly string[],
  blocks: [string, string][] = [],
): ReduceResult {
  let ready = start;
  for (let guard = 0; guard < 10; guard += 1) {
    const decision = pendingDecision(ready.state);
    if (decision?.kind === 'declareAttackers') break;
    if (decision?.kind !== 'priority') throw new Error(`stopped on ${decision?.kind}`);
    ready = apply(ready, { type: 'passPriority', player: decision.player });
  }
  const trace = playCombat(ready, {
    attackers: attackers.map((name) => oidNamed(ready.state, name)),
    blocks: blocks.map(([blocker, attacker]) => ({
      blocker: oidNamed(ready.state, blocker),
      attacker: oidNamed(ready.state, attacker),
    })),
  });
  return trace;
}

function settleStack(start: ReduceResult): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 20 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error(`stopped on ${decision?.kind}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

describe('"Whenever equipped creature deals combat damage to a player"', () => {
  it('fires for the equipped creature, and the equipment applies its layers', () => {
    const start = equip(board([LIFEGAIN]), 'Sunblade', 'Kaelen');
    const link = oidNamed(start.state, 'Kaelen');
    expect(characteristicsOf(start.state, link)).toMatchObject({ power: 4, toughness: 4 });
    expect(characteristicsOf(start.state, link).keywordAbilities).toContainEqual({
      kind: 'protection',
      quality: { kind: 'color', color: 'R' },
    });
    const done = settleStack(attack(start, ['Kaelen']));
    expect(done.state.players[1].life).toBe(16);
    expect(done.state.players[0].life).toBe(23);
    expect(eventsOfType(done.events, 'abilityTriggered').map((event) => event.condition)).toEqual([
      'equippedCreatureDealsCombatDamageToPlayer',
    ]);
  });

  it('does not fire for an unequipped creature, a blocked attacker or an equipment attached elsewhere', () => {
    const start = equip(board([LIFEGAIN], [WALL]), 'Sunblade', 'Kaelen');
    const blocked = settleStack(attack(start, ['Kaelen'], [['Stone Wall', 'Kaelen']]));
    expect(blocked.state.players[0].life).toBe(20);
    expect(eventsOfType(blocked.events, 'abilityTriggered')).toEqual([]);

    const other = settleStack(attack(start, ['Seraphine']));
    expect(other.state.players[1].life).toBe(19);
    expect(other.state.players[0].life).toBe(20);
  });

  it('follows the equipment when it moves, and fires once per equipped attacker', () => {
    const second = parseCard({ ...LIFEGAIN, id: 'eq-second-sunblade', name: 'Second Sunblade' } as never);
    let current = equip(board([LIFEGAIN, second]), 'Sunblade', 'Kaelen');
    current = equip(current, 'Second Sunblade', 'Seraphine');
    const done = settleStack(attack(current, ['Kaelen', 'Seraphine']));
    expect(done.state.players[0].life).toBe(26);
    expect(done.state.players[1].life).toBe(20 - 4 - 3);
    const moved = equip(equip(board([LIFEGAIN]), 'Sunblade', 'Kaelen'), 'Sunblade', 'Seraphine');
    expect(attachmentOf(moved.state, oidNamed(moved.state, 'Sunblade'))).toBe(
      oidNamed(moved.state, 'Seraphine'),
    );
    const afterMove = settleStack(attack(moved, ['Kaelen']));
    expect(afterMove.state.players[0].life).toBe(20);
  });

  it('addresses the damaged player as "that player" and the controller as "you"', () => {
    const start = equip(board([WOLFMILL]), 'Wolfblade', 'Kaelen');
    const libraryBefore = start.state.players[1].library.length;
    const done = settleStack(attack(start, ['Kaelen']));
    expect(done.state.players[1].library).toHaveLength(libraryBefore - 10);
    expect(done.state.players[0].library).toHaveLength(start.state.players[0].library.length);
    expect(
      done.state.battlefield.some((oid) => lookupObject(done.state.objects, oid)?.card.name === 'Wolf'),
    ).toBe(true);
  });

  it('refuses the condition on a card that is not an Equipment', () => {
    expect(() =>
      parseCard({
        kind: 'artifact',
        id: 'eq-trinket',
        name: 'Trinket',
        rarity: 'rare',
        set: { code: 'TST', collectorNumber: 1 },
        manaCost: { generic: 1 },
        abilities: [
          {
            kind: 'triggered',
            condition: 'equippedCreatureDealsCombatDamageToPlayer',
            effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
          },
        ],
      } as never),
    ).toThrow(/only on an Equipment/);
  });
});

describe('Equip {0}', () => {
  it('costs nothing, moves between creatures and never offers the creature it is already on', () => {
    const start = board([GREAVES]);
    const greaves = oidNamed(start.state, 'Swiftboots');
    const hostsOf = (state: GameState) =>
      equipOptions(state, greaves).flatMap((option) =>
        option.type === 'activateAbility'
          ? option.targets.flatMap((target) => (target?.kind === 'permanent' ? [target.oid] : []))
          : [],
      );
    expect(hostsOf(start.state).sort()).toEqual(
      [oidNamed(start.state, 'Kaelen'), oidNamed(start.state, 'Seraphine')].sort(),
    );
    const onKaelen = equip(start, 'Swiftboots', 'Kaelen');
    expect(hostsOf(onKaelen.state)).toEqual([oidNamed(onKaelen.state, 'Seraphine')]);
    const tapped = onKaelen.state.battlefield.filter(
      (oid) => lookupObject(onKaelen.state.objects, oid)?.tapped,
    );
    expect(tapped).toEqual([]);
    const onSeraphine = equip(onKaelen, 'Swiftboots', 'Seraphine');
    expect(attachmentOf(onSeraphine.state, greaves)).toBe(oidNamed(onSeraphine.state, 'Seraphine'));
    expect(hostsOf(onSeraphine.state)).toEqual([oidNamed(onSeraphine.state, 'Kaelen')]);
  });
});
