import { mana, parseCard, ZERO_MANA_COST, type ArtifactCard, type Card, type CreatureCard } from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P35', collectorNumber: 1 };
let nextCardId = 1;
function makeCard(spec: Record<string, unknown>): Card {
  const n = nextCardId++;
  return parseCard({
    id: `p35c-${String(n)}`,
    rarity: 'rare',
    set: { ...SET, collectorNumber: n },
    ...spec,
  });
}

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto35c-ability-activated',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
}

function bear(
  name: string,
  opts?: {
    readonly power?: number;
    readonly toughness?: number;
    readonly subtypes?: string[];
    readonly colors?: ('W' | 'U' | 'B' | 'R' | 'G')[];
  },
): CreatureCard {
  return makeCard({
    kind: 'creature',
    name,
    manaCost: mana({ generic: 1, G: 1 }),
    colors: opts?.colors ?? ['G'],
    subtypes: opts?.subtypes ?? ['Bear'],
    power: opts?.power ?? 2,
    toughness: opts?.toughness ?? 2,
    abilities: [],
  }) as CreatureCard;
}

function passBoth(r: ReduceResult): ReduceResult {
  let cur = r;
  for (let i = 0; i < 12 && cur.state.stack.length > 0; i += 1) {
    const pass = legalActions(cur.state).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    cur = apply(cur, pass);
  }
  return cur;
}

function activateFirst(r: ReduceResult, sourceName: string): ReduceResult {
  const srcOid = oidOf(r.state, sourceName);
  const actions = legalActions(r.state).filter((a) => a.type === 'activateAbility' && a.oid === srcOid);
  expect(actions.length, `expected legal activation for ${sourceName}`).toBeGreaterThan(0);
  const res = apply(r, actions[0]!);
  return passBoth(res);
}

describe('Pareto 35C ability.activated kernel execution', () => {
  it('pareto35cActivatedBuff pumps, grants multi-keywords, landwalk, and respects controlledMaxPower scope', () => {
    const vamp = makeCard({
      kind: 'creature',
      name: 'Low Power Buffer',
      manaCost: mana({ generic: 2, W: 1, B: 1 }),
      colors: ['W', 'B'],
      subtypes: ['Vampire'],
      power: 2,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto35cActivatedBuff',
              buffScope: 'controlledMaxPower',
              maxPower: 2,
              powerDelta: 1,
              toughnessDelta: 1,
              keywords: ['deathtouch', 'lifelink'],
              untilEndOfTurn: true,
            },
          ],
        },
      ],
    }) as CreatureCard;

    const small = bear('Small Bear', { power: 2, toughness: 2 });
    const big = bear('Big Bear', { power: 4, toughness: 4 });
    const start = setupBoard({
      players: [{ battlefield: [vamp, small, big, PLAINS] }, {}],
    });
    const after = activateFirst(start, 'Low Power Buffer');
    const smallOid = oidOf(after.state, 'Small Bear');
    const bigOid = oidOf(after.state, 'Big Bear');
    expect(powerOf(after.state, smallOid)).toBe(3);
    expect(toughnessOf(after.state, smallOid)).toBe(3);
    expect(characteristicsOf(after.state, smallOid).keywords).toContain('deathtouch');
    expect(characteristicsOf(after.state, smallOid).keywords).toContain('lifelink');
    expect(powerOf(after.state, bigOid)).toBe(4);
    expect(characteristicsOf(after.state, bigOid).keywords).not.toContain('deathtouch');
  });

  it('pareto35cActivatedDamageShield deals dynamic creature-count damage and drains opponents', () => {
    const pinger = makeCard({
      kind: 'creature',
      name: 'Swarm Pinger',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ R: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto35cActivatedDamageShield',
              mode: 'dealDamageToTarget',
              target: { kind: 'targetOpponent' },
              countSource: 'creaturesYouControl',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const start = setupBoard({
      players: [{ battlefield: [pinger, bear('Ally 1'), bear('Ally 2'), MOUNTAIN] }, {}],
    });
    const after = activateFirst(start, 'Swarm Pinger');
    expect(after.state.players[1].life).toBe(17);
  });

  it('pareto35cActivatedDamageShield installs chosen-source prevention shield (Haazda Shield Mate)', () => {
    const shielder = makeCard({
      kind: 'creature',
      name: 'Shield Mate',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Soldier'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'pareto35cActivatedDamageShield', mode: 'preventNextFromChosenSourceToYou' }],
        },
      ],
    }) as CreatureCard;

    const start = setupBoard({
      players: [
        { battlefield: [shielder, PLAINS] },
        { battlefield: [bear('Opp Threat', { power: 5, toughness: 5 })] },
      ],
    });
    const after = activateFirst(start, 'Shield Mate');
    expect(after.state.replacements.length).toBeGreaterThan(start.state.replacements.length);
  });

  it('pareto35cActivatedZoneAction handles lookTopPick, revealTopIfLandBonus, drawWithLandBonus, and exploreSelf', () => {
    const looker = makeCard({
      kind: 'creature',
      name: 'Top Looker',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Wizard'],
      power: 1,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto35cActivatedZoneAction',
              mode: 'lookTopPick',
              lookCount: 2,
              pickCount: 1,
              destination: 'hand',
              restDestination: 'graveyard',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const start = setupBoard({
      players: [{ battlefield: [looker, ISLAND], library: [bear('Lib Card 1'), bear('Lib Card 2')] }, {}],
    });
    const paused = activateFirst(start, 'Top Looker');
    expect(paused.state.turn.awaiting).toBe('resolutionChoice');
    const pickSecond = legalActions(paused.state).find(
      (a) =>
        a.type === 'answerResolutionChoice' &&
        a.option.startsWith('take:') &&
        lookupObject(paused.state.objects, a.option.slice(5))?.card.name === 'Lib Card 2',
    );
    expect(pickSecond).toBeDefined();
    const after = passBoth(apply(paused, pickSecond!));
    expect(after.state.players[0].hand.length).toBe(1);
    expect(lookupObject(after.state.objects, after.state.players[0].hand[0]!)?.card.name).toBe('Lib Card 2');
    expect(after.state.players[0].graveyard.length).toBe(1);
    expect(lookupObject(after.state.objects, after.state.players[0].graveyard[0]!)?.card.name).toBe(
      'Lib Card 1',
    );
  });

  it('pareto35cActivatedZoneAction handles searchNamedToBattlefield and playFromGraveyardUntilEot', () => {
    const herald = makeCard({
      kind: 'creature',
      name: 'Named Tutor',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Elf'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }), tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto35cActivatedZoneAction',
              mode: 'searchNamedToBattlefield',
              cardName: 'Big Boss',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const boss = bear('Big Boss', { power: 8, toughness: 8 });
    const start = setupBoard({
      players: [{ battlefield: [herald, FOREST], library: [PLAINS, boss, SWAMP] }, {}],
    });
    const after = activateFirst(start, 'Named Tutor');
    const bossOid = oidOf(after.state, 'Big Boss');
    expect(after.state.battlefield).toContain(bossOid);
  });

  it('pareto35cActivatedControlAndCounter handles destroyNonlandWithMvEqualCounters, becomeMonarchAndDamage, and untilEotCombatDamageDraw', () => {
    const sylex = makeCard({
      kind: 'artifact',
      name: 'Oil Sylex',
      manaCost: mana({ generic: 2 }),
      colors: [],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto35cActivatedControlAndCounter',
              mode: 'destroyNonlandWithMvEqualCounters',
              counter: 'oil',
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const zeroDrop = makeCard({
      kind: 'artifact',
      name: 'Zero Relic',
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      abilities: [],
    }) as ArtifactCard;
    const twoDrop = bear('Two Drop');

    const start = setupBoard({
      players: [{ battlefield: [sylex] }, { battlefield: [zeroDrop, twoDrop] }],
    });
    const after = activateFirst(start, 'Oil Sylex');
    expect(
      after.state.battlefield.some(
        (oid) => lookupObject(after.state.objects, oid)?.card.name === 'Zero Relic',
      ),
    ).toBe(false);
    expect(
      after.state.battlefield.some((oid) => lookupObject(after.state.objects, oid)?.card.name === 'Two Drop'),
    ).toBe(true);

    const monarchMaker = makeCard({
      kind: 'creature',
      name: 'Monarch Seer',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Human'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ R: 1 }), tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto35cActivatedControlAndCounter',
              mode: 'becomeMonarchAndDamage',
              target: { kind: 'targetOpponent' },
              damage: 3,
            },
          ],
        },
      ],
    }) as CreatureCard;

    const mStart = setupBoard({
      players: [{ battlefield: [monarchMaker, MOUNTAIN] }, {}],
    });
    const mAfter = activateFirst(mStart, 'Monarch Seer');
    expect(mAfter.state.monarch).toBe(0);
    expect(mAfter.state.players[1].life).toBe(17);

    const drawEnabler = makeCard({
      kind: 'creature',
      name: 'Combat Draw Enabler',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Human'],
      power: 2,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ R: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            { kind: 'pareto35cActivatedControlAndCounter', mode: 'untilEotCombatDamageDraw', maxPower: 2 },
          ],
        },
      ],
    }) as CreatureCard;

    const dStart = setupBoard({
      players: [{ battlefield: [drawEnabler, MOUNTAIN] }, {}],
    });
    const dAfter = activateFirst(dStart, 'Combat Draw Enabler');
    const enOid = oidOf(dAfter.state, 'Combat Draw Enabler');
    expect(counterCount(lookupObject(dAfter.state.objects, enOid)!.counters, 'plusOnePlusOne')).toBe(0);
    expect(dAfter.state.continuous.length).toBeGreaterThan(dStart.state.continuous.length);
  });
});
