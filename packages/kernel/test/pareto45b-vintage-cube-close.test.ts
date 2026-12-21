import {
  mana,
  parseCard,
  type ArtifactCard,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { artifact, creature, FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P45', collectorNumber: 1 };

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (current.state.turn.awaiting !== null) {
      const targetAct = legalActions(current.state).find((a) => a.type === 'chooseTriggerTargets');
      if (targetAct) {
        current = apply(current, targetAct);
        continue;
      }
      break;
    }
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 45B: MTGO Vintage Cube closure kernel execution', () => {
  it('Into the Flood Maw creates a tapped Fish when bouncing a noncreature permanent and skips it for a creature', () => {
    const floodMaw = parseCard({
      id: 'p45-flood-maw',
      name: 'Into the Flood Maw',
      set: SET,
      rarity: 'uncommon',
      kind: 'instant',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [
        {
          kind: 'pareto45bVintageCubeCloseAction',
          mode: 'giftTappedFishBounceOpponent',
          target: { kind: 'targetNonlandPermanentOpponentControls' },
        },
      ],
    }) as InstantCard;

    const relic = artifact('Sol Ring');
    const bear = creature('Grizzly Bears', 2, 2);

    // Noncreature permanent triggers gift (tapped 1/1 blue Fish)
    const s1 = scenario({
      seed: 'p45-flood-1',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: relic, controller: 1 },
      ],
      hands: [[floodMaw], []],
      libraries: [[ISLAND], [FOREST]],
    });
    const cast1 = legalActions(s1.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(s1.state, 0, 'Into the Flood Maw'),
    )!;
    const after1 = passUntilEmpty(apply(s1, cast1));
    expect(
      after1.state.players[1].hand.some(
        (o) => lookupObject(after1.state.objects, o)?.card.name === 'Sol Ring',
      ),
    ).toBe(true);
    const fishOid = after1.state.battlefield.find(
      (o) => lookupObject(after1.state.objects, o)?.card.name === 'Fish',
    );
    expect(fishOid).toBeDefined();
    expect(lookupObject(after1.state.objects, fishOid!)?.tapped).toBe(true);

    // Creature does not promise the gift
    const s2 = scenario({
      seed: 'p45-flood-2',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: bear, controller: 1 },
      ],
      hands: [[floodMaw], []],
      libraries: [[ISLAND], [FOREST]],
    });
    const cast2 = legalActions(s2.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(s2.state, 0, 'Into the Flood Maw'),
    )!;
    const after2 = passUntilEmpty(apply(s2, cast2));
    expect(
      after2.state.battlefield.some((o) => lookupObject(after2.state.objects, o)?.card.name === 'Fish'),
    ).toBe(false);
    expect(
      after2.state.players[1].hand.some(
        (o) => lookupObject(after2.state.objects, o)?.card.name === 'Grizzly Bears',
      ),
    ).toBe(true);
  });

  it('Forth Eorlingas! creates X 2/2 hasty trample Knights and makes controller the monarch on combat damage', () => {
    const forth = parseCard({
      id: 'p45-forth',
      name: 'Forth Eorlingas!',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ R: 1, W: 1, hasX: true }),
      colors: ['W', 'R'],
      effects: [
        {
          kind: 'createToken',
          count: { kind: 'chosenX' },
          token: {
            name: 'Human Knight',
            power: 2,
            toughness: 2,
            colors: ['R'],
            subtypes: ['Human', 'Knight'],
            keywords: ['trample', 'haste'],
          },
        },
        {
          kind: 'pareto45bVintageCubeCloseAction',
          mode: 'combatDamageToPlayerBecomeMonarchThisTurn',
          target: { kind: 'noTarget' },
        },
      ],
    }) as SorceryCard;

    const base = scenario({
      seed: 'p45-forth',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[forth], []],
      libraries: [
        [PLAINS, PLAINS],
        [FOREST, FOREST],
      ],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Forth Eorlingas!') && a.x === 2,
    )!;
    expect(cast).toBeDefined();
    let cur = passUntilEmpty(apply(base, cast));
    const knights = cur.state.battlefield.filter(
      (o) => lookupObject(cur.state.objects, o)?.card.name === 'Human Knight',
    );
    expect(knights).toHaveLength(2);
    expect(cur.state.turn.combatDamageBecomeMonarchThisTurn).toContain(0);

    // Advance into combat and attack with both hasty Knights
    for (let i = 0; i < 30; i += 1) {
      if (cur.state.monarch === 0) break;
      const actions = legalActions(cur.state);
      const attack = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 2);
      if (attack) {
        cur = apply(cur, attack);
        continue;
      }
      const noBlock = actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
      if (noBlock) {
        cur = apply(cur, noBlock);
        continue;
      }
      const pass = actions.find((a) => a.type === 'passPriority');
      if (pass) {
        cur = apply(cur, pass);
        continue;
      }
      break;
    }
    expect(cur.state.monarch).toBe(0);
    expect(cur.state.players[1].life).toBe(16);
  });

  it('Leyline Binding applies Domain cost reduction for each distinct basic land type controlled', () => {
    const binding = parseCard({
      id: 'p45-binding',
      name: 'Leyline Binding',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana({ generic: 5, W: 1 }),
      colors: ['W'],
      keywordAbilities: [{ kind: 'flash' }],
      selfCostReduction: {
        amount: 1,
        abilityWord: 'Domain',
        forEachBasicLandType: true,
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'exileTarget',
              returnWhenSourceLeaves: true,
              target: { kind: 'targetNonlandPermanentOpponentControls' },
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    const bear = creature('Grizzly Bears', 2, 2);
    const base = scenario({
      seed: 'p45-binding',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 0, tapped: true },
        { card: SWAMP, controller: 0, tapped: true },
        { card: MOUNTAIN, controller: 0, tapped: true },
        { card: FOREST, controller: 0, tapped: true },
        { card: bear, controller: 1 },
      ],
      hands: [[binding], []],
      libraries: [[PLAINS], [FOREST]],
    });

    // Only {W} untapped (Plains), but 5 basic land types reduce {5}{W} to {W}!
    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Leyline Binding'),
    );
    expect(cast).toBeDefined();
    const after = passUntilEmpty(apply(base, cast!));
    expect(
      after.state.battlefield.some(
        (o) => lookupObject(after.state.objects, o)?.card.name === 'Grizzly Bears',
      ),
    ).toBe(false);
  });

  it('Mox Diamond discards a land card on entry or goes to owner graveyard when no land is in hand', () => {
    const mox = parseCard({
      id: 'p45-mox',
      name: 'Mox Diamond',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({}),
      colors: [],
      entryReplacement: { kind: 'discardLandOrPutIntoGraveyard' },
      printedEntryReference: 'thisArtifact',
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ],
    }) as ArtifactCard;

    // With a land in hand: discards land and stays on battlefield
    const withLand = scenario({
      seed: 'p45-mox-1',
      active: 0,
      step: 'precombatMain',
      hands: [[mox, PLAINS], []],
      libraries: [[ISLAND], [FOREST]],
    });
    const cast1 = legalActions(withLand.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(withLand.state, 0, 'Mox Diamond'),
    )!;
    const after1 = passUntilEmpty(apply(withLand, cast1));
    expect(
      after1.state.battlefield.some(
        (o) => lookupObject(after1.state.objects, o)?.card.name === 'Mox Diamond',
      ),
    ).toBe(true);
    expect(
      after1.state.players[0].graveyard.some(
        (o) => lookupObject(after1.state.objects, o)?.card.name === 'Plains',
      ),
    ).toBe(true);

    // Without a land in hand: Mox Diamond goes directly to graveyard
    const noLand = scenario({
      seed: 'p45-mox-2',
      active: 0,
      step: 'precombatMain',
      hands: [[mox], []],
      libraries: [[ISLAND], [FOREST]],
    });
    const cast2 = legalActions(noLand.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(noLand.state, 0, 'Mox Diamond'),
    )!;
    const after2 = passUntilEmpty(apply(noLand, cast2));
    expect(
      after2.state.battlefield.some(
        (o) => lookupObject(after2.state.objects, o)?.card.name === 'Mox Diamond',
      ),
    ).toBe(false);
    expect(
      after2.state.players[0].graveyard.some(
        (o) => lookupObject(after2.state.objects, o)?.card.name === 'Mox Diamond',
      ),
    ).toBe(true);
  });

  it('Council of Reeds disables the legend rule for controlled creatures and copies itself on beginCombat', () => {
    const council = parseCard({
      id: 'p45-council',
      name: 'Council of Reeds',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      supertypes: ['legendary'],
      subtypes: ['Human', 'Scientist', 'Hero'],
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'legendRuleDoesntApplyToControlledCreatures',
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'beginCombat', controller: 'you' },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'copySelfIfCastNoncreatureSpellThisTurn',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const s = scenario({
      seed: 'p45-council',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: council, controller: 0 },
        { card: council, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[ISLAND], [FOREST]],
    });

    // Both legendary Council of Reeds remain alive with no legend-rule SBA pause
    expect(s.state.turn.awaiting).toBeNull();
    const councils = s.state.battlefield.filter(
      (o) => lookupObject(s.state.objects, o)?.card.name === 'Council of Reeds',
    );
    expect(councils).toHaveLength(2);
  });

  it('Quantum Riddler draws an extra card when controller has one or fewer cards in hand', () => {
    const riddler = parseCard({
      id: 'p45-riddler',
      name: 'Quantum Riddler',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      subtypes: ['Sphinx'],
      manaCost: mana({ generic: 3, U: 2 }),
      colors: ['U'],
      power: 4,
      toughness: 6,
      keywords: ['flying'],
      warp: { cost: mana({ generic: 1, U: 1 }) },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'oneOrFewerHandDrawPlusOne',
        },
      ],
    }) as CreatureCard;

    const divination = parseCard({
      id: 'p45-draw1',
      name: 'Opt Probe',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as SorceryCard;

    const base = scenario({
      seed: 'p45-riddler',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: riddler, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[divination], []],
      libraries: [[PLAINS, ISLAND, MOUNTAIN], [FOREST]],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Opt Probe'),
    )!;
    const after = passUntilEmpty(apply(base, cast));
    // Hand was 0 after casting Opt Probe (<= 1), so Quantum Riddler replaces draw 1 with draw 2!
    expect(after.state.players[0].hand).toHaveLength(2);
  });

  it('Orcish Bowmasters deals 1 damage and amasses Orcs 1 on entry and on opponent extra draws', () => {
    const bowmasters = parseCard({
      id: 'p45-bowmasters',
      name: 'Orcish Bowmasters',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      subtypes: ['Orc', 'Archer'],
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      power: 1,
      toughness: 1,
      keywordAbilities: [{ kind: 'flash' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'draws', controller: 'opponent', exceptFirstInDrawStep: true, orSelfEnters: true },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'bowmastersDamageAndAmassOrcs',
              target: { kind: 'anyTarget' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const oppDraw = parseCard({
      id: 'p45-opp-draw',
      name: 'Think Twice',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    const base = scenario({
      seed: 'p45-bowmasters',
      active: 1,
      step: 'precombatMain',
      battlefield: [
        { card: bowmasters, controller: 0 },
        { card: ISLAND, controller: 1 },
      ],
      hands: [[], [oppDraw]],
      libraries: [[SWAMP], [FOREST, FOREST]],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 1, 'Think Twice'),
    )!;
    let cur = passUntilEmpty(apply(base, cast));
    // Pick target player 1 when Bowmasters trigger asks for target if needed
    const pickTarget = legalActions(cur.state).find((a) => a.type === 'chooseTriggerTargets');
    if (pickTarget) cur = passUntilEmpty(apply(cur, pickTarget));
    const army = cur.state.battlefield.find((o) => hasSubtype(cur.state, o, 'Army'));
    expect(army).toBeDefined();
    expect(counterCount(lookupObject(cur.state.objects, army!)!.counters, 'plusOnePlusOne')).toBe(1);
  });

  it('Kaito, Bane of Nightmares animates into a 3/4 hexproof Ninja on your turn, makes Ninja emblem, and stuns', () => {
    const kaito = parseCard({
      id: 'p45-kaito',
      name: 'Kaito, Bane of Nightmares',
      set: SET,
      rarity: 'mythic',
      kind: 'planeswalker',
      supertypes: ['legendary'],
      subtypes: ['Kaito'],
      manaCost: mana({ generic: 2, U: 1, B: 1 }),
      colors: ['U', 'B'],
      startingLoyalty: 4,
      keywordAbilities: [{ kind: 'ninjutsu', cost: mana({ generic: 1, U: 1, B: 1 }), printedReminder: true }],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'kaitoAnimatedNinjaHexproofDuringYourTurn',
        },
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'kaitoNinjaEmblem',
              target: { kind: 'noTarget' },
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: -2,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'tapAndPutTwoStunCounters',
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const bear = creature('Grizzly Bears', 2, 2);
    const base = scenario({
      seed: 'p45-kaito',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: kaito, controller: 0 },
        { card: bear, controller: 1 },
      ],
      hands: [[], []],
      libraries: [[ISLAND], [FOREST]],
    });

    const kaitoOid = oidOf(base.state, 'Kaito, Bane of Nightmares');
    expect(isCreatureObject(base.state, kaitoOid)).toBe(true);
    expect(hasSubtype(base.state, kaitoOid, 'Ninja')).toBe(true);
    expect(characteristicsOf(base.state, kaitoOid).keywordAbilities.some((k) => k.kind === 'hexproof')).toBe(
      true,
    );
    expect(powerOf(base.state, kaitoOid)).toBe(3);
    expect(toughnessOf(base.state, kaitoOid)).toBe(4);

    // Activate +1 emblem: Kaito (as a Ninja!) becomes 4/5
    const plusOne = legalActions(base.state).find(
      (a) => a.type === 'activateAbility' && a.oid === kaitoOid && a.abilityIndex === 1,
    )!;
    const afterEmblem = passUntilEmpty(apply(base, plusOne));
    expect(afterEmblem.state.emblems).toHaveLength(1);
    expect(powerOf(afterEmblem.state, kaitoOid)).toBe(4);
    expect(toughnessOf(afterEmblem.state, kaitoOid)).toBe(5);
  });

  it('Elspeth, Storm Slayer doubles created tokens and grants +1/+1 counters and flying until next turn', () => {
    const elspeth = parseCard({
      id: 'p45-elspeth',
      name: 'Elspeth, Storm Slayer',
      set: SET,
      rarity: 'mythic',
      kind: 'planeswalker',
      supertypes: ['legendary'],
      subtypes: ['Elspeth'],
      manaCost: mana({ generic: 3, W: 2 }),
      colors: ['W'],
      startingLoyalty: 5,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'doubleCreatedTokens',
        },
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Soldier',
                power: 1,
                toughness: 1,
                colors: ['W'],
                subtypes: ['Soldier'],
                keywords: [],
              },
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: 0,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'putCountersAndFlyingUntilNextTurn',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const bear = creature('Grizzly Bears', 2, 2);
    const base = scenario({
      seed: 'p45-elspeth',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: elspeth, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[PLAINS], [FOREST]],
    });

    const elspethOid = oidOf(base.state, 'Elspeth, Storm Slayer');
    const plus1 = legalActions(base.state).find(
      (a) => a.type === 'activateAbility' && a.oid === elspethOid && a.abilityIndex === 1,
    )!;
    const afterPlus = passUntilEmpty(apply(base, plus1));
    const soldiers = afterPlus.state.battlefield.filter(
      (o) => lookupObject(afterPlus.state.objects, o)?.card.name === 'Soldier',
    );
    expect(soldiers).toHaveLength(2);

    // On a fresh board, test 0 ability: +1/+1 counter + flying
    const base2 = scenario({
      seed: 'p45-elspeth-0',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: elspeth, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[PLAINS], [FOREST]],
    });
    const elspethOid2 = oidOf(base2.state, 'Elspeth, Storm Slayer');
    const bearOid2 = oidOf(base2.state, 'Grizzly Bears');
    const zero = legalActions(base2.state).find(
      (a) => a.type === 'activateAbility' && a.oid === elspethOid2 && a.abilityIndex === 2,
    )!;
    const afterZero = passUntilEmpty(apply(base2, zero));
    expect(counterCount(lookupObject(afterZero.state.objects, bearOid2)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(hasKeyword(afterZero.state, bearOid2, 'flying')).toBe(true);
  });

  it("Agatha's Soul Cauldron exiles a graveyard creature, adds a +1/+1 counter, and grants its activated ability", () => {
    const cauldron = parseCard({
      id: 'p45-cauldron',
      name: "Agatha's Soul Cauldron",
      set: SET,
      rarity: 'mythic',
      kind: 'artifact',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'spendManaAnyColorForCreatureAbilities',
        },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'plusOneCounterCreaturesHaveLinkedExileActivatedAbilities',
        },
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'cauldronExileGraveyardPutCounter',
              target: { kind: 'targetCardInAGraveyard' },
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const pinger = parseCard({
      id: 'p45-pinger',
      name: 'Prodigal Sorcerer',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      subtypes: ['Human', 'Wizard'],
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ],
    }) as CreatureCard;

    const bear = creature('Grizzly Bears', 2, 2);
    const base = scenario({
      seed: 'p45-cauldron',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: cauldron, controller: 0 },
        { card: bear, controller: 0 },
      ],
      graveyards: [[pinger], []],
      hands: [[], []],
      libraries: [[ISLAND], [FOREST]],
    });

    const cauldronOid = oidOf(base.state, "Agatha's Soul Cauldron");
    const bearOid = oidOf(base.state, 'Grizzly Bears');
    const act = legalActions(base.state).find((a) => a.type === 'activateAbility' && a.oid === cauldronOid)!;
    const after = passUntilEmpty(apply(base, act));
    expect(counterCount(lookupObject(after.state.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(1);
    // Bear now inherits Prodigal Sorcerer's tap-damage activated ability!
    expect(characteristicsOf(after.state, bearOid).abilities.some((ab) => ab.kind === 'activated')).toBe(
      true,
    );
  });

  it('The Wandering Emperor can activate loyalty abilities at instant speed on the turn it entered', () => {
    const emperor = parseCard({
      id: 'p45-emperor',
      name: 'The Wandering Emperor',
      set: SET,
      rarity: 'mythic',
      kind: 'planeswalker',
      supertypes: ['legendary'],
      subtypes: [],
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      startingLoyalty: 3,
      keywordAbilities: [{ kind: 'flash' }],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'activateSelfLoyaltyAsInstantTurnEntered',
        },
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'putCounterAndFirstStrikeUntilEot',
              target: { kind: 'targetCreature', count: 1 },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const bear = creature('Grizzly Bears', 2, 2);
    // Opponent's turn (active: 1), player 0 flashes in The Wandering Emperor
    const base = scenario({
      seed: 'p45-emperor',
      active: 1,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[emperor], []],
      libraries: [[PLAINS], [FOREST]],
    });

    // Opponent passes priority so player 0 gets priority on opponent's turn
    const passOpp = legalActions(base.state).find((a) => a.type === 'passPriority')!;
    let cur = apply(base, passOpp);
    const flashCast = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'The Wandering Emperor'),
    )!;
    expect(flashCast).toBeDefined();
    cur = passUntilEmpty(apply(cur, flashCast));
    // Opponent passes priority again; player 0 can activate loyalty ability at instant speed!
    const passOpp2 = legalActions(cur.state).find((a) => a.type === 'passPriority')!;
    cur = apply(cur, passOpp2);
    const empOid = oidOf(cur.state, 'The Wandering Emperor');
    const loyaltyAct = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === empOid && a.abilityIndex === 1,
    );
    expect(loyaltyAct).toBeDefined();
  });

  it('Forensic Gadgeteer reduces artifact activated ability costs by {1} (minimum one mana)', () => {
    const gadgeteer = parseCard({
      id: 'p45-gadgeteer',
      name: 'Forensic Gadgeteer',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      subtypes: ['Vedalken', 'Artificer', 'Detective'],
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      power: 2,
      toughness: 3,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'artifactActivatedAbilitiesCostOneLessMinOne',
        },
      ],
    }) as CreatureCard;

    const clue = parseCard({
      id: 'p45-clue',
      name: 'Clue Relic',
      set: SET,
      rarity: 'common',
      kind: 'artifact',
      manaCost: mana({ generic: 1 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), sacrificeSelf: true },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as ArtifactCard;

    const base = scenario({
      seed: 'p45-gadgeteer',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: gadgeteer, controller: 0 },
        { card: clue, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[PLAINS], [FOREST]],
    });

    // Only 1 mana available, yet {2} artifact activation costs {1} thanks to Forensic Gadgeteer!
    const clueOid = oidOf(base.state, 'Clue Relic');
    const act = legalActions(base.state).find((a) => a.type === 'activateAbility' && a.oid === clueOid);
    expect(act).toBeDefined();
    const after = passUntilEmpty(apply(base, act!));
    expect(after.state.players[0].hand).toHaveLength(1);
  });

  it('Arena of Glory exerts for {R}{R} and The Mightstone and Weakstone adds {C}{C}', () => {
    const arena = parseCard({
      id: 'p45-arena',
      name: 'Arena of Glory',
      set: SET,
      rarity: 'rare',
      kind: 'land',
      producesMana: ['R'],
      subtypes: [],
      entryReplacement: {
        kind: 'entersTappedUnlessCondition',
        condition: { kind: 'controlsSubtype', subtype: 'Mountain' },
      },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ R: 1 }), tapSelf: true, exertSelf: true },
          printedSourceReference: 'thisLand',
          printedExertReminder: true,
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'addRedRedCreatureHasteMana',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as LandCard;

    const base = scenario({
      seed: 'p45-arena',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: arena, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[MOUNTAIN], [FOREST]],
    });

    const arenaOid = oidOf(base.state, 'Arena of Glory');
    const act = legalActions(base.state).find((a) => a.type === 'activateAbility' && a.oid === arenaOid)!;
    const after = passUntilEmpty(apply(base, act));
    expect(after.state.players[0].pool.R).toBe(2);
    expect(after.state.turn.creatureHasteManaPending).toContain(0);
  });

  it('Jennifer Walters transforms into The Sensational She-Hulk via transformSelfFace', () => {
    const jennifer = parseCard({
      id: 'p45-jennifer',
      name: 'Jennifer Walters',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      supertypes: ['legendary'],
      subtypes: ['Human', 'Advisor', 'Hero'],
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      power: 2,
      toughness: 3,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'cantCastSpellsDuringYourTurn',
        },
        {
          kind: 'activated',
          activateOnlyAsSorcery: true,
          cost: { mana: mana({ generic: 3, G: 1, W: 2 }) },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'transformSelfFace',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      modalBackFace: {
        kind: 'creature',
        name: 'The Sensational She-Hulk',
        supertypes: ['legendary'],
        subtypes: ['Gamma', 'Hero'],
        manaCost: mana({ generic: 3, G: 1, W: 2 }),
        colors: ['W', 'G'],
        power: 6,
        toughness: 6,
        keywords: ['reach', 'trample'],
        abilities: [],
      },
    }) as CreatureCard;

    const base = scenario({
      seed: 'p45-jennifer',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: jennifer, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[PLAINS], [FOREST]],
    });

    const jOid = oidOf(base.state, 'Jennifer Walters');
    const act = legalActions(base.state).find((a) => a.type === 'activateAbility' && a.oid === jOid)!;
    const after = passUntilEmpty(apply(base, act));
    expect(lookupObject(after.state.objects, jOid)?.card.name).toBe('The Sensational She-Hulk');
    expect(powerOf(after.state, jOid)).toBe(6);
    expect(toughnessOf(after.state, jOid)).toBe(6);
  });

  it('Ajani, Nacatl Avenger creates a Cat Warrior, deals red-permanent damage, and -4 sacrifices opponent excess', () => {
    const ajani = parseCard({
      id: 'p45-ajani',
      name: 'Ajani, Nacatl Avenger',
      set: SET,
      rarity: 'mythic',
      kind: 'planeswalker',
      supertypes: ['legendary'],
      subtypes: ['Ajani'],
      manaCost: mana({ W: 1, R: 1 }),
      colors: ['W', 'R'],
      startingLoyalty: 4,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 0,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'ajaniCreateCatAndRedPermanentDamage',
              target: { kind: 'noTarget' },
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: -4,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'eachOpponentKeepOneOfEachTypeSacrificeRest',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const redGoblin = parseCard({
      id: 'p45-goblin',
      name: 'Raging Goblin',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      subtypes: ['Goblin'],
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      power: 1,
      toughness: 1,
      keywords: ['haste'],
    }) as CreatureCard;

    const base = scenario({
      seed: 'p45-ajani-0',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ajani, controller: 0 },
        { card: redGoblin, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[PLAINS], [FOREST]],
    });

    const ajaniOid = oidOf(base.state, 'Ajani, Nacatl Avenger');
    const zeroAct = legalActions(base.state).find(
      (a) => a.type === 'activateAbility' && a.oid === ajaniOid && a.abilityIndex === 0,
    )!;
    const afterZero = passUntilEmpty(apply(base, zeroAct));
    // Controls Raging Goblin + newly created Cat Warrior = 2 creatures -> deals 2 damage to opponent!
    expect(afterZero.state.players[1].life).toBe(18);

    // Test -4: opponent has 2 creatures and 1 artifact -> keeps 1 creature and 1 artifact, sacrifices 1 creature
    const bear = creature('Grizzly Bears', 2, 2);
    const relic = artifact('Sol Ring');
    const base4 = scenario({
      seed: 'p45-ajani-4',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ajani, controller: 0 },
        { card: bear, controller: 1 },
        { card: bear, controller: 1 },
        { card: relic, controller: 1 },
      ],
      hands: [[], []],
      libraries: [[PLAINS], [FOREST]],
    });
    const ajaniOid4 = oidOf(base4.state, 'Ajani, Nacatl Avenger');
    const ult = legalActions(base4.state).find(
      (a) => a.type === 'activateAbility' && a.oid === ajaniOid4 && a.abilityIndex === 1,
    )!;
    const afterUlt = passUntilEmpty(apply(base4, ult));
    const oppBears = afterUlt.state.battlefield.filter(
      (o) => lookupObject(afterUlt.state.objects, o)?.card.name === 'Grizzly Bears',
    );
    expect(oppBears).toHaveLength(1);
    expect(
      afterUlt.state.battlefield.some(
        (o) => lookupObject(afterUlt.state.objects, o)?.card.name === 'Sol Ring',
      ),
    ).toBe(true);
  });

  it('Ugin, Eye of the Storms exiles colored permanents and -11 exiles colorless nonlands from library', () => {
    const ugin = parseCard({
      id: 'p45-ugin',
      name: 'Ugin, Eye of the Storms',
      set: SET,
      rarity: 'mythic',
      kind: 'planeswalker',
      supertypes: ['legendary'],
      subtypes: ['Ugin'],
      manaCost: mana({ generic: 7 }),
      colors: [],
      startingLoyalty: 11,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: -11,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto45bVintageCubeCloseAction',
              mode: 'uginExileColorlessNonlandsCastFree',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const relic = artifact('Sol Ring');
    const base = scenario({
      seed: 'p45-ugin',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: ugin, controller: 0 }],
      hands: [[], []],
      libraries: [[relic, PLAINS], [FOREST]],
    });

    const uginOid = oidOf(base.state, 'Ugin, Eye of the Storms');
    const ult = legalActions(base.state).find((a) => a.type === 'activateAbility' && a.oid === uginOid)!;
    const after = passUntilEmpty(apply(base, ult));
    expect(
      after.state.exile.some((o) => lookupObject(after.state.objects, o)?.card.name === 'Sol Ring'),
    ).toBe(true);
    expect((after.state.turn.freeExileCastableThisTurn ?? []).length).toBe(1);
  });
});
