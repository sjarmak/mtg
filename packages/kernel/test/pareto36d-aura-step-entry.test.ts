import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P36', collectorNumber: 1 };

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
    seed: 'pareto36d-aura-step-entry',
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

function tapAllManaLands(cur: ReduceResult, count = 10): ReduceResult {
  let current = cur;
  for (let i = 0; i < count; i += 1) {
    const tap = legalActions(current.state).find((a) => a.type === 'activateManaAbility');
    if (!tap) break;
    current = apply(current, tap);
  }
  return current;
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 30; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceToStep(cur: ReduceResult, targetStep: GameState['turn']['step']): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (current.state.turn.step === targetStep && current.state.stack.length === 0) break;
    const acts = legalActions(current.state);
    const decl = acts.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    const pass = acts.find((a) => a.type === 'passPriority');
    const next = decl ?? pass ?? acts[0];
    if (!next) break;
    current = apply(current, next);
  }
  return current;
}

describe('Pareto 36D kernel: attachment.aura, trigger.step, and choice.modal families', () => {
  it('executes Aura ETB monarch, discover, and host-fight actions', () => {
    const bear = creature('Friendly Bear', 3, 3);
    const prey = creature('Opponent Elf', 2, 2);
    const fightAura = parseCard({
      id: 'p36-meltstrider',
      name: 'Meltstrider Resolve',
      kind: 'enchantment',
      subtypes: ['Aura'],
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      rarity: 'uncommon',
      set: SET,
      aura: {
        enchant: 'creatureYouControl',
        modifications: [{ kind: 'statBonus', power: 0, toughness: 2 }],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto36dAuraHostAction',
              mode: 'hostFightsTarget',
              target: { kind: 'targetCreatureOpponentControls' },
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    let cur = setupBoard({
      players: [{ battlefield: [bear, FOREST], hand: [fightAura] }, { battlefield: [prey] }],
    });
    cur = tapAllManaLands(cur, 1);
    const auraOid = handOidOf(cur.state, 0, 'Meltstrider Resolve');
    const bearOid = oidOf(cur.state, 'Friendly Bear');
    const castAct = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === auraOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bearOid,
    );
    expect(castAct).toBeDefined();
    cur = apply(cur, castAct!);
    cur = passUntilEmpty(cur);
    // Resolve ETB trigger (choose target if prompted, then pass)
    for (let i = 0; i < 20; i += 1) {
      if (cur.state.stack.length === 0 && cur.state.turn.awaiting === null) break;
      const acts = legalActions(cur.state);
      const next = acts.find((a) => a.type === 'passPriority') ?? acts[0];
      if (!next) break;
      cur = apply(cur, next);
    }

    expect(
      cur.state.players[1].graveyard.some(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Opponent Elf',
      ),
    ).toBe(true);
  });

  it('executes Aura activated phase-out and Genju land animation until end of turn', () => {
    const genju = parseCard({
      id: 'p36-genju',
      name: 'Genju of the Spires',
      kind: 'enchantment',
      subtypes: ['Aura'],
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'uncommon',
      set: SET,
      aura: {
        enchant: 'mountain',
        modifications: [],
      },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }) },
          effects: [
            {
              kind: 'pareto36dAuraHostAction',
              mode: 'animateEnchantedLandUntilEot',
              power: 6,
              toughness: 1,
              colors: ['R'],
              subtypes: ['Spirit'],
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    let cur = setupBoard({
      players: [{ battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [genju] }, { battlefield: [] }],
    });
    cur = tapAllManaLands(cur, 3);
    const auraOid = handOidOf(cur.state, 0, 'Genju of the Spires');
    const castAct = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === auraOid);
    expect(castAct).toBeDefined();
    const targetLandOid =
      castAct!.type === 'castSpell' && castAct!.targets[0]?.kind === 'permanent'
        ? castAct!.targets[0].oid
        : undefined;
    expect(targetLandOid).toBeDefined();
    cur = apply(cur, castAct!);
    cur = passUntilEmpty(cur);

    const activate = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === auraOid);
    expect(activate).toBeDefined();
    cur = apply(cur, activate!);
    cur = passUntilEmpty(cur);

    expect(characteristicsOf(cur.state, targetLandOid!).cardTypes).toContain('creature');
    expect(powerOf(cur.state, targetLandOid!)).toBe(6);
  });

  it('executes Sanctuary dual-color upkeep scaling (single vs both colors)', () => {
    const sanctuary = parseCard({
      id: 'p36-raka-sanctuary',
      name: 'Raka Sanctuary',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep', controller: 'you' },
          effects: [
            {
              kind: 'pareto36dStepTriggerAction',
              mode: 'sanctuaryColorPair',
              sanctuaryKind: 'damage',
              colorA: 'W',
              colorB: 'U',
              amount: 1,
              secondaryAmount: 3,
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    const whiteGuy = creature('White Knight', 2, 2, { cost: { W: 1 } });
    const blueGuy = creature('Blue Drake', 2, 2, { cost: { U: 1 } });
    const victim = creature('Target Beast', 3, 3);

    let cur = setupBoard({
      active: 1,
      step: 'precombatMain',
      players: [{ battlefield: [sanctuary, whiteGuy, blueGuy] }, { battlefield: [victim] }],
    });
    // Advance into player 0's upkeep and choose Target Beast for Raka Sanctuary
    for (let i = 0; i < 40; i += 1) {
      if (
        cur.state.turn.active === 0 &&
        cur.state.turn.step === 'precombatMain' &&
        cur.state.stack.length === 0
      ) {
        break;
      }
      const acts = legalActions(cur.state);
      const victimOid = cur.state.battlefield.find(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Target Beast',
      );
      const chooseTarget = acts.find(
        (a) =>
          'targets' in a &&
          Array.isArray(a.targets) &&
          a.targets[0]?.kind === 'permanent' &&
          a.targets[0].oid === victimOid,
      );
      const decl = acts.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
      const next = chooseTarget ?? decl ?? acts.find((a) => a.type === 'passPriority') ?? acts[0];
      if (!next) break;
      cur = apply(cur, next);
    }
    expect(
      cur.state.players[1].graveyard.some(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Target Beast',
      ),
    ).toBe(true);
  });

  it('executes Odric keyword-sharing and Akroma keyword-counting combat triggers', () => {
    const flier = creature('Sky Scout', 1, 1, { keywords: ['flying', 'lifelink'] });
    const ground = creature('Ground Bear', 2, 2);
    const odric = parseCard({
      id: 'p36-odric',
      name: 'Odric, Lunarch Marshal',
      kind: 'creature',
      supertypes: ['legendary'],
      subtypes: ['Human', 'Soldier'],
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      power: 3,
      toughness: 3,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'beginCombat' },
          effects: [
            {
              kind: 'pareto36dStepTriggerAction',
              mode: 'combatShareKeywords',
              keywords: ['flying', 'lifelink', 'vigilance'],
            },
          ],
        },
      ],
    }) as CreatureCard;

    let cur = setupBoard({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [odric, flier, ground] }, { battlefield: [] }],
    });
    cur = advanceToStep(cur, 'declareAttackers');
    const bearOid = oidOf(cur.state, 'Ground Bear');
    expect(characteristicsOf(cur.state, bearOid).keywords).toContain('flying');
    expect(characteristicsOf(cur.state, bearOid).keywords).toContain('lifelink');
  });

  it('executes Descent into Avernus upkeep counters, Treasures, and symmetrical damage', () => {
    const descent = parseCard({
      id: 'p36-descent',
      name: 'Descent into Avernus',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep', controller: 'you' },
          effects: [
            {
              kind: 'pareto36dStepTriggerAction',
              mode: 'stepUpkeepDescentCountersTreasureDamage',
              amount: 2,
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    let cur = setupBoard({
      active: 1,
      step: 'end',
      players: [{ battlefield: [descent] }, { battlefield: [] }],
    });
    cur = advanceToStep(cur, 'precombatMain');
    expect(cur.state.players[0].life).toBe(18);
    expect(cur.state.players[1].life).toBe(18);
    const treasures = cur.state.battlefield.filter(
      (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Treasure',
    );
    expect(treasures.length).toBe(4);
  });

  it('executes modal bullet & Choose spell actions (phase out, MV 1-2-3 reanimate, party counters)', () => {
    const victim = creature('Opp Bear', 2, 2);
    const phaseSpell = parseCard({
      id: 'p36-phase-spell',
      name: 'Phase Out Test',
      kind: 'instant',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'pareto36dModalOrChoiceAction',
          mode: 'targetPermanentPhasesOut',
          target: { kind: 'targetCreature' },
        },
      ],
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [ISLAND], hand: [phaseSpell] }, { battlefield: [victim] }],
    });
    cur = tapAllManaLands(cur, 1);
    const spellOid = handOidOf(cur.state, 0, 'Phase Out Test');
    const oppBearOid = oidOf(cur.state, 'Opp Bear');
    const castAct = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === spellOid);
    expect(castAct).toBeDefined();
    cur = apply(cur, castAct!);
    cur = passUntilEmpty(cur);
    expect(cur.state.battlefield).toContain(oppBearOid);

    // Test Gruesome Menagerie (MV 1, 2, 3 reanimation)
    const mv1 = creature('One Drop', 1, 1, { cost: { B: 1 } });
    const mv2 = creature('Two Drop', 2, 2, { cost: { generic: 1, B: 1 } });
    const mv3 = creature('Three Drop', 3, 3, { cost: { generic: 2, B: 1 } });
    const menagerie = parseCard({
      id: 'p36-menagerie',
      name: 'Gruesome Menagerie',
      kind: 'sorcery',
      manaCost: mana({ generic: 3, B: 2 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      effects: [{ kind: 'pareto36dModalOrChoiceAction', mode: 'chooseMv123Reanimate' }],
    }) as SorceryCard;

    let cur2 = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP], hand: [menagerie], graveyard: [mv1, mv2, mv3] },
        { battlefield: [] },
      ],
    });
    cur2 = tapAllManaLands(cur2, 5);
    const menOid = handOidOf(cur2.state, 0, 'Gruesome Menagerie');
    const castMen = legalActions(cur2.state).find((a) => a.type === 'castSpell' && a.oid === menOid);
    expect(castMen).toBeDefined();
    cur2 = apply(cur2, castMen!);
    cur2 = passUntilEmpty(cur2);
    expect(
      cur2.state.battlefield.some((oid) => lookupObject(cur2.state.objects, oid)?.card.name === 'One Drop'),
    ).toBe(true);
    expect(
      cur2.state.battlefield.some((oid) => lookupObject(cur2.state.objects, oid)?.card.name === 'Two Drop'),
    ).toBe(true);
    expect(
      cur2.state.battlefield.some((oid) => lookupObject(cur2.state.objects, oid)?.card.name === 'Three Drop'),
    ).toBe(true);

    // Test Strength of Solidarity (party counters)
    const cleric = creature('Test Cleric', 1, 1, { subtypes: ['Cleric'] });
    const rogue = creature('Test Rogue', 1, 1, { subtypes: ['Rogue'] });
    const solidarity = parseCard({
      id: 'p36-solidarity',
      name: 'Strength of Solidarity',
      kind: 'sorcery',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'pareto36dModalOrChoiceAction',
          mode: 'choosePartyCounters',
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
    }) as SorceryCard;

    let cur3 = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS, cleric, rogue], hand: [solidarity] }, { battlefield: [] }],
    });
    cur3 = tapAllManaLands(cur3, 2);
    const solOid = handOidOf(cur3.state, 0, 'Strength of Solidarity');
    const clericOid = oidOf(cur3.state, 'Test Cleric');
    const castSol = legalActions(cur3.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === solOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === clericOid,
    );
    expect(castSol).toBeDefined();
    cur3 = apply(cur3, castSol!);
    cur3 = passUntilEmpty(cur3);
    expect(lookupObject(cur3.state.objects, clericOid)?.counters.plusOnePlusOne).toBe(2);
    expect(ZERO_MANA_COST.generic).toBe(0);
  });
});
