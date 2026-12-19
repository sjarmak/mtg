import { parseCard, type Card } from '@mtg/dsl';
import {
  attachmentOf,
  characteristicsOf,
  eventsOfType,
  lookupObject,
  pendingDecision,
  scenario,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST, instant, lands } from './cards';
import { apply, handOidOf } from './helpers';

const BONUS_FOUR = { kind: 'statBonus', power: 4, toughness: 4 };
const VIGILANCE = { kind: 'grantKeyword', keyword: 'vigilance' };

function equipment(name: string, abilities: unknown[], keywordAbilities: unknown[] = []): Card {
  return parseCard({
    kind: 'artifact',
    id: `lw-${name.toLowerCase().replace(/\W+/g, '-')}`,
    name,
    rarity: 'mythic',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2 },
    subtypes: ['Equipment'],
    keywordAbilities,
    abilities,
  } as never);
}

const EQUIP_FIVE = {
  kind: 'activated',
  cost: { mana: { generic: 5 } },
  attach: { modifications: [BONUS_FOUR, VIGILANCE] },
  effects: [],
};

const BONESKULL = equipment('Boneskull', [EQUIP_FIVE], [{ kind: 'livingWeapon' }]);

const MALLET = equipment('Mallet of the Sky', [
  {
    kind: 'triggered',
    condition: 'selfEnters',
    effects: [{ kind: 'attachSource', target: { kind: 'targetCreatureYouControl' } }],
  },
  {
    kind: 'activated',
    cost: { mana: { generic: 4 } },
    attach: { modifications: [{ kind: 'statBonus', power: 2, toughness: 2 }] },
    effects: [],
  },
]);

const SMASH = instant('Smash', [{ kind: 'destroyPermanent', target: { kind: 'targetPermanent' } }]);
const BOLT = instant('Lightning Strike', [
  { kind: 'dealDamage', amount: 5, target: { kind: 'targetCreature' } },
]);
const BEAR = creature('Bear', 2, 2);
const ENEMY = creature('Enemy Bear', 2, 2);

function cast(card: Card, battlefield: readonly Card[], enemy: readonly Card[] = []): ReduceResult {
  const start = scenario({
    hands: [[card], []],
    battlefield: [
      ...battlefield.map((permanent) => ({ card: permanent, controller: 0 as const })),
      ...lands(FOREST, 2).map((land) => ({ card: land, controller: 0 as const })),
      ...enemy.map((permanent) => ({ card: permanent, controller: 1 as const })),
    ],
  });
  return apply(start, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(start.state, 0, card.name),
    targets: [],
  });
}

function pass(start: ReduceResult, times: number): ReduceResult {
  let current = start;
  for (let step = 0; step < times; step += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function named(state: GameState, name: string): ObjectId[] {
  return state.battlefield.filter((oid) => lookupObject(state.objects, oid)?.card.name === name);
}

describe('Living weapon (CR 702.92a)', () => {
  it('creates a 0/0 black Phyrexian Germ and attaches the Equipment to it, which keeps it alive', () => {
    const onStack = cast(BONESKULL, []);
    const resolved = pass(onStack, 4);
    const [weapon] = named(resolved.state, 'Boneskull');
    const [germ] = named(resolved.state, 'Phyrexian Germ');
    expect(weapon).toBeDefined();
    expect(germ).toBeDefined();
    expect(attachmentOf(resolved.state, weapon as ObjectId)).toBe(germ);
    const traits = characteristicsOf(resolved.state, germ as ObjectId);
    expect(traits).toMatchObject({ power: 4, toughness: 4, colors: ['B'] });
    expect(traits.subtypes).toEqual(expect.arrayContaining(['Phyrexian', 'Germ']));
    expect(lookupObject(resolved.state.objects, germ as ObjectId)?.token).toBe(true);
    expect(eventsOfType(resolved.events, 'abilityTriggered').map((event) => event.condition)).toEqual([
      'livingWeapon',
    ]);
  });

  it('creates the Germ even if the Equipment was destroyed in response, and the 0/0 Germ then dies', () => {
    const start = scenario({
      hands: [[BONESKULL], [SMASH]],
      battlefield: [
        ...lands(FOREST, 2).map((land) => ({ card: land, controller: 0 as const })),
        ...lands(FOREST, 1).map((land) => ({ card: land, controller: 1 as const })),
      ],
    });
    const cast0 = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start.state, 0, 'Boneskull'),
      targets: [],
    });
    const withTrigger = pass(cast0, 2);
    expect(withTrigger.state.stack).toHaveLength(1);
    const [weapon] = named(withTrigger.state, 'Boneskull');
    const passed = pass(withTrigger, 1);
    const smashed = apply(passed, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(passed.state, 1, 'Smash'),
      targets: [{ kind: 'permanent', oid: weapon as ObjectId }],
    });
    const resolved = pass(smashed, 6);
    expect(eventsOfType(resolved.events, 'tokenCreated').map((event) => event.name)).toEqual([
      'Phyrexian Germ',
    ]);
    expect(named(resolved.state, 'Boneskull')).toEqual([]);
    expect(named(resolved.state, 'Phyrexian Germ')).toEqual([]);
  });

  it('leaves the Equipment on the battlefield, unattached, when the Germ dies', () => {
    const start = scenario({
      hands: [[BONESKULL], [BOLT]],
      battlefield: [
        ...lands(FOREST, 2).map((land) => ({ card: land, controller: 0 as const })),
        ...lands(FOREST, 1).map((land) => ({ card: land, controller: 1 as const })),
      ],
    });
    const cast0 = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start.state, 0, 'Boneskull'),
      targets: [],
    });
    const resolved = pass(cast0, 4);
    const [weapon] = named(resolved.state, 'Boneskull');
    const [germ] = named(resolved.state, 'Phyrexian Germ');
    expect(attachmentOf(resolved.state, weapon as ObjectId)).toBe(germ);
    const passed = pass(resolved, 1);
    const bolted = apply(passed, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(passed.state, 1, 'Lightning Strike'),
      targets: [{ kind: 'permanent', oid: germ as ObjectId }],
    });
    const after = pass(bolted, 2);
    expect(named(after.state, 'Phyrexian Germ')).toEqual([]);
    expect(named(after.state, 'Boneskull')).toEqual([weapon]);
    expect(attachmentOf(after.state, weapon as ObjectId)).toBeUndefined();
  });
});

describe('an Equipment that attaches itself when it enters', () => {
  it('attaches to the creature its controller targeted and applies the equip modifications', () => {
    const onStack = cast(MALLET, [BEAR]);
    const trigger = pass(onStack, 2);
    expect(trigger.state.stack).toHaveLength(1);
    const decision = pendingDecision(trigger.state);
    if (decision?.kind !== 'triggerTargets')
      throw new Error(`expected a target choice, got ${decision?.kind}`);
    expect(decision.options).toHaveLength(1);
    const chosen = apply(trigger, decision.options[0] as never);
    const resolved = pass(chosen, 2);
    const [weapon] = named(resolved.state, 'Mallet of the Sky');
    const [bear] = named(resolved.state, 'Bear');
    expect(attachmentOf(resolved.state, weapon as ObjectId)).toBe(bear);
    expect(characteristicsOf(resolved.state, bear as ObjectId)).toMatchObject({ power: 4, toughness: 4 });
  });

  it('cannot target an opponent creature, so with only one it attaches to nothing', () => {
    const onStack = cast(MALLET, [], [ENEMY]);
    const resolved = pass(onStack, 4);
    const [weapon] = named(resolved.state, 'Mallet of the Sky');
    expect(weapon).toBeDefined();
    expect(attachmentOf(resolved.state, weapon as ObjectId)).toBeUndefined();
    const [enemy] = named(resolved.state, 'Enemy Bear');
    expect(characteristicsOf(resolved.state, enemy as ObjectId)).toMatchObject({ power: 2, toughness: 2 });
  });
});
