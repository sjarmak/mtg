import {
  mana,
  parseCard,
  type BattleCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  pendingDecision,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { selectedCastingManaCost } from '../src/cost';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P29', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly commanders?: readonly [Card, Card];
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto29d-battles-speed-flashback',
    active: 0,
    step: spec.step ?? 'precombatMain',
    ...(spec.commanders ? { commanders: spec.commanders } : {}),
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({
        card,
        controller: 0 as const,
        enteredTurn: 0,
      })),
      ...(p1.battlefield ?? []).map((card) => ({
        card,
        controller: 1 as const,
        enteredTurn: 0,
      })),
    ],
    hands: [p0.hand ?? [], p1.hand ?? []],
    graveyards: [p0.graveyard ?? [], p1.graveyard ?? []],
    libraries: [
      p0.library ?? [PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST],
      p1.library ?? [PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST],
    ],
  });
}

function passBoth(result: ReduceResult): ReduceResult {
  const after0 = apply(result, { type: 'passPriority', player: 0 });
  return apply(after0, { type: 'passPriority', player: 1 });
}

const BURNOUT_BASHTRONAUT = parseCard({
  kind: 'creature',
  id: 'p29d-burnout-bashtronaut',
  name: 'Burnout Bashtronaut',
  manaCost: mana({ R: 1 }),
  colors: ['R'],
  subtypes: ['Goblin', 'Warrior'],
  keywords: ['menace'],
  keywordAbilities: [{ kind: 'startYourEngines', printedReminder: true }],
  power: 1,
  toughness: 1,
  rarity: 'rare',
  set: SET,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
      effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } }],
    },
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'thisCreature',
      enabledWhile: { kind: 'hasMaxSpeed' },
      modification: { kind: 'grantKeyword', keyword: 'doubleStrike' },
    },
  ],
}) as CreatureCard;

const MOMENTUM_BREAKER = parseCard({
  kind: 'enchantment',
  id: 'p29d-momentum-breaker',
  name: 'Momentum Breaker',
  manaCost: mana({ generic: 1, B: 1 }),
  colors: ['B'],
  subtypes: [],
  keywordAbilities: [{ kind: 'startYourEngines', printedReminder: true }],
  rarity: 'uncommon',
  set: SET,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisEnchantment',
      effects: [{ kind: 'speedEngineAction', mode: 'momentumBreakerEtb', target: { kind: 'noTarget' } }],
    },
    {
      kind: 'activated',
      printedSourceReference: 'thisEnchantment',
      cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: true },
      effects: [{ kind: 'gainLife', amount: { kind: 'playerSpeed' }, target: { kind: 'noTarget' } }],
    },
  ],
}) as EnchantmentCard;

const SHOCK = parseCard({
  kind: 'instant',
  id: 'p29d-shock',
  name: 'Shock',
  manaCost: mana({ R: 1 }),
  colors: ['R'],
  rarity: 'common',
  set: SET,
  effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
}) as InstantCard;

const HAZORET_GODSEEKER = parseCard({
  kind: 'creature',
  id: 'p29d-hazoret',
  name: 'Hazoret, Godseeker',
  supertypes: ['legendary'],
  manaCost: mana({ generic: 1, R: 1 }),
  colors: ['R'],
  subtypes: ['God'],
  keywords: ['haste'],
  keywordAbilities: [{ kind: 'indestructible' }, { kind: 'startYourEngines' }],
  power: 5,
  toughness: 3,
  rarity: 'mythic',
  set: SET,
  abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: 'cantAttackOrBlockUnlessMaxSpeed' }],
}) as CreatureCard;

const INVASION_OF_AZGOL = parseCard({
  kind: 'battle',
  id: 'p29d-invasion-of-azgol',
  name: 'Invasion of Azgol',
  manaCost: mana({ B: 1, R: 1 }),
  colors: ['B', 'R'],
  subtypes: ['Siege'],
  defense: 4,
  printedSiegeReminder: true,
  rarity: 'uncommon',
  set: SET,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisSiege',
      effects: [{ kind: 'siegeFrontAction', mode: 'azgol', target: { kind: 'targetPlayer' } }],
    },
  ],
  backFace: {
    kind: 'creature',
    name: 'Ashen Reaper',
    colors: ['B', 'R'],
    subtypes: ['Zombie', 'Elemental'],
    keywords: ['menace'],
    power: 2,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'beginningOfYourEndStep',
        effects: [{ kind: 'siegeBackAction', mode: 'ashenReaperEndStep', target: { kind: 'noTarget' } }],
      },
    ],
  },
}) as BattleCard;

const COMMODORE_GUFF = parseCard({
  kind: 'planeswalker',
  id: 'p29d-commodore-guff',
  name: 'Commodore Guff',
  supertypes: ['legendary'],
  subtypes: ['Guff'],
  manaCost: mana({ generic: 1, U: 1, R: 1, W: 1 }),
  colors: ['U', 'R', 'W'],
  startingLoyalty: 5,
  printedLoyaltyUnbracketed: true,
  deckConstruction: { kind: 'canBeYourCommander' },
  rarity: 'mythic',
  set: SET,
  abilities: [
    {
      kind: 'activated',
      loyaltyCost: 1,
      cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
      effects: [{ kind: 'commanderWalkerAction', mode: 'guffPlus', target: { kind: 'noTarget' } }],
    },
    {
      kind: 'activated',
      loyaltyCost: -3,
      cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
      effects: [{ kind: 'commanderWalkerAction', mode: 'guffMinus', target: { kind: 'noTarget' } }],
    },
  ],
}) as PlaneswalkerCard;

const ROTTEN_REUNION = parseCard({
  kind: 'instant',
  id: 'p29d-rotten-reunion',
  name: 'Rotten Reunion',
  manaCost: mana({ B: 1 }),
  colors: ['B'],
  flashback: mana({ generic: 1, B: 1 }),
  printedFlashbackReminder: 'standard',
  rarity: 'common',
  set: SET,
  effects: [
    {
      kind: 'flashbackBoardSpellAction',
      mode: 'rottenReunion',
      target: { kind: 'targetCardInAGraveyard' },
    },
  ],
}) as InstantCard;

const RITE_OF_THE_MOTH = parseCard({
  kind: 'sorcery',
  id: 'p29d-rite-of-the-moth',
  name: 'Rite of the Moth',
  manaCost: mana({ generic: 1, W: 1, B: 2 }),
  colors: ['W', 'B'],
  flashback: mana({ generic: 3, W: 2, B: 1 }),
  printedFlashbackReminder: 'standard',
  rarity: 'uncommon',
  set: SET,
  effects: [
    {
      kind: 'flashbackBoardSpellAction',
      mode: 'riteOfTheMoth',
      target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
    },
  ],
}) as SorceryCard;

const VISIONS_OF_GLORY = parseCard({
  kind: 'sorcery',
  id: 'p29d-visions-of-glory',
  name: 'Visions of Glory',
  manaCost: mana({ generic: 4, W: 1 }),
  colors: ['W'],
  flashback: mana({ generic: 8, W: 2 }),
  flashbackCost: { commanderDiscount: true },
  printedFlashbackReminder: 'standard',
  rarity: 'rare',
  set: SET,
  effects: [
    {
      kind: 'createToken',
      count: {
        kind: 'filteredCount',
        zone: 'battlefield',
        whose: 'you',
        filter: { cardTypes: ['creature'] },
        printed: 'forEach',
      },
      token: { name: 'Human', power: 1, toughness: 1, colors: ['W'], subtypes: ['Human'], keywords: [] },
    },
  ],
}) as SorceryCard;

describe('Pareto 29D kernel: Battles/Sieges, Speed/Start your engines!, Commander Planeswalkers, and Flashback', () => {
  it('CR 702.179 / CR 724: Start your engines! initializes speed to 1, increases once per turn on opponent life loss, and unlocks Max speed at 4', () => {
    let cur = setupBoard({
      players: [
        { battlefield: [BURNOUT_BASHTRONAUT, MOUNTAIN, MOUNTAIN], hand: [SHOCK, SHOCK] },
        { battlefield: [] },
      ],
    });
    // Pass priority once to trigger SBA Start your engines! initialization (0 -> 1)
    const bashtronautOid = oidOf(cur.state, 'Burnout Bashtronaut');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Shock'),
      targets: [{ kind: 'player', player: 1 }],
    });
    cur = passBoth(cur);
    expect(cur.state.speed?.[0]).toBe(2);
    expect(hasKeywordAbility(cur.state, bashtronautOid, 'doubleStrike')).toBe(false);

    // Second life loss in the same turn does NOT increase speed again (CR 724.3)
    const secondShock = cur.state.players[0].hand[0]!;
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: secondShock,
      targets: [{ kind: 'player', player: 1 }],
    });
    cur = passBoth(cur);
    expect(cur.state.speed?.[0]).toBe(2);

    // At max speed (4), Burnout Bashtronaut gains double strike
    const atMax: GameState = { ...cur.state, speed: [4, 0] };
    expect(hasKeywordAbility(atMax, bashtronautOid, 'doubleStrike')).toBe(true);
  });

  it('CR 724: Momentum Breaker forces opponent sacrifice/discard on ETB and gains life equal to speed on sacrifice', () => {
    const oppBear = creature('Opp Bear', 2, 2);
    let cur = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP], hand: [MOMENTUM_BREAKER] },
        { battlefield: [oppBear] },
      ],
    });
    const startLife = cur.state.players[0].life;
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Momentum Breaker'),
      targets: [],
    });
    cur = passBoth(cur); // resolves enchantment, queues ETB
    cur = passBoth(cur); // resolves ETB -> opponent sacrifices Opp Bear
    expect(cur.state.speed?.[0]).toBe(1);
    expect(
      cur.state.battlefield.some((oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Opp Bear'),
    ).toBe(false);

    // Raise speed to 3 and sacrifice Momentum Breaker -> gain 3 life
    const spedResult: ReduceResult = { state: { ...cur.state, speed: [3, 0] }, events: cur.events };
    const mbOid = oidOf(spedResult.state, 'Momentum Breaker');
    cur = apply(spedResult, {
      type: 'activateAbility',
      player: 0,
      oid: mbOid,
      abilityIndex: 1,
      targets: [null],
      sacrifices: [],
    });
    cur = passBoth(cur);
    expect(cur.state.players[0].life).toBe(startLife + 3);
  });

  it('CR 724.4: Hazoret, Godseeker cannot attack until controller has max speed', () => {
    const start = setupBoard({
      step: 'declareAttackers',
      players: [{ battlefield: [HAZORET_GODSEEKER, creature('Bear', 2, 2)] }, { battlefield: [] }],
    });
    const hazOid = oidOf(start.state, 'Hazoret, Godseeker');
    const actionsLowSpeed = legalActions(start.state, 0);
    expect(
      actionsLowSpeed.some(
        (a) => a.type === 'declareAttackers' && a.attackers.some((atk) => atk.oid === hazOid),
      ),
    ).toBe(false);

    const maxSpeedState: GameState = { ...start.state, speed: [4, 0] };
    const actionsMaxSpeed = legalActions(maxSpeedState, 0);
    expect(
      actionsMaxSpeed.some(
        (a) => a.type === 'declareAttackers' && a.attackers.some((atk) => atk.oid === hazOid),
      ),
    ).toBe(true);
  });

  it('CR 310 / CR 712: Invasion of Azgol resolves ETB sacrifice + life loss and enters protected by opponent with 4 defense', () => {
    const oppBear = creature('Opp Bear', 2, 2);
    let cur = setupBoard({
      players: [{ battlefield: [SWAMP, MOUNTAIN], hand: [INVASION_OF_AZGOL] }, { battlefield: [oppBear] }],
    });
    const oppLifeBefore = cur.state.players[1].life;
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Invasion of Azgol'),
      targets: [],
    });
    cur = passBoth(cur); // Siege enters with 4 defense, protected by opponent (1); ETB queues
    const siegeOid = oidOf(cur.state, 'Invasion of Azgol');
    expect(lookupObject(cur.state.objects, siegeOid)?.protector).toBe(1);
    expect(lookupObject(cur.state.objects, siegeOid)?.counters.defense).toBe(4);
    // Choose target player 1 for ETB trigger if paused, else resolve
    const dec = pendingDecision(cur.state);
    if (dec?.kind === 'triggerTargets') {
      const targetAction = legalActions(cur.state, 0).find(
        (a) =>
          a.type === 'chooseTriggerTargets' && a.targets[0]?.kind === 'player' && a.targets[0].player === 1,
      );
      expect(targetAction).toBeDefined();
      cur = apply(cur, targetAction!);
    }
    cur = passBoth(cur);
    expect(cur.state.players[1].life).toBe(oppLifeBefore - 1);
    expect(
      cur.state.battlefield.some((oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Opp Bear'),
    ).toBe(false);
  });

  it('CR 903.3d: Commodore Guff is a legal commander and creates a 1/1 red Wizard token on +1', () => {
    let cur = setupBoard({
      commanders: [COMMODORE_GUFF, creature('Opp Cmdr', 3, 3)],
      players: [{ battlefield: [COMMODORE_GUFF] }, { battlefield: [] }],
    });
    const guffOid = oidOf(cur.state, 'Commodore Guff');
    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: guffOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    });
    cur = passBoth(cur);
    expect(lookupObject(cur.state.objects, guffOid)?.counters.loyalty).toBe(6);
    const wizardOid = cur.state.battlefield.find(
      (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Wizard',
    );
    expect(wizardOid).toBeDefined();
    expect(characteristicsOf(cur.state, wizardOid!).colors).toContain('R');
  });

  it('CR 702.34 + CR 903.3: Visions of Glory reduces flashback cost by greatest owned commander mana value', () => {
    const cur = setupBoard({
      commanders: [COMMODORE_GUFF, creature('Opp Cmdr', 3, 3)],
      players: [{ battlefield: [COMMODORE_GUFF], graveyard: [VISIONS_OF_GLORY] }, { battlefield: [] }],
    });
    const visionsOid = cur.state.players[0].graveyard[0]!;
    // Printed flashback {8}{W}{W}; Commodore Guff has MV 4 -> effective flashback cost {4}{W}{W}
    const cost = selectedCastingManaCost(
      cur.state,
      0,
      VISIONS_OF_GLORY,
      undefined,
      'flashback',
      0,
      visionsOid,
    );
    expect(cost.generic).toBe(4);
    expect(cost.W).toBe(2);
  });

  it('CR 702.147: Rotten Reunion creates a 2/2 black Zombie with decayed that cannot block', () => {
    const gyCard = creature('Dead Bear', 2, 2);
    let cur = setupBoard({
      players: [{ battlefield: [SWAMP], hand: [ROTTEN_REUNION], graveyard: [gyCard] }, { battlefield: [] }],
    });
    const gyOid = cur.state.players[0].graveyard[0]!;
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Rotten Reunion'),
      targets: [{ kind: 'card', oid: gyOid }],
    });
    cur = passBoth(cur);
    expect(cur.state.exile).toContain(gyOid);
    const zombieOid = cur.state.battlefield.find(
      (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Zombie',
    );
    expect(zombieOid).toBeDefined();
    expect(hasKeywordAbility(cur.state, zombieOid!, 'decayed')).toBe(true);
  });

  it('CR 122.1h: Rite of the Moth reanimates with a finality counter that exiles the creature when it would die', () => {
    const deadBear = creature('Dead Bear', 2, 2);
    const bolt = parseCard({
      kind: 'instant',
      id: 'p29d-bolt',
      name: 'Lightning Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    let cur = setupBoard({
      players: [
        {
          battlefield: [PLAINS, SWAMP, SWAMP, SWAMP, MOUNTAIN],
          hand: [RITE_OF_THE_MOTH, bolt],
          graveyard: [deadBear],
        },
        { battlefield: [] },
      ],
    });
    const bearOid = cur.state.players[0].graveyard[0]!;
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Rite of the Moth'),
      targets: [{ kind: 'card', oid: bearOid }],
    });
    cur = passBoth(cur);
    expect(cur.state.battlefield).toContain(bearOid);
    expect(lookupObject(cur.state.objects, bearOid)?.counters.finality).toBe(1);

    // Lethal damage kills Dead Bear -> finality counter replaces graveyard with exile!
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Lightning Bolt'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    cur = passBoth(cur);
    expect(cur.state.exile).toContain(bearOid);
    expect(cur.state.players[0].graveyard).not.toContain(bearOid);
  });
});
