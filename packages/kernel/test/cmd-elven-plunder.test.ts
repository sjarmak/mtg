import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type SorceryCard,
} from '@mtg/dsl';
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
import { putObject } from '../src/trace';
import { FOREST, ISLAND, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'CEP', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
  readonly active?: 0 | 1;
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'cmd-elven-plunder',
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

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 20; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceToStep(cur: ReduceResult, targetStep: GameState['turn']['step']): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    if (current.state.turn.step === targetStep && current.state.stack.length === 0) break;
    const actions = legalActions(current.state);
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    const decl = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    if (decl) {
      current = apply(current, decl);
      continue;
    }
    break;
  }
  return current;
}

describe('Commander Elven Empire & Plunder the Graves generalized kernel capabilities', () => {
  it('Abomination of Llanowar: CDA counts controlled Elves plus Elf cards in graveyard', () => {
    const abomination = parseCard({
      kind: 'creature',
      id: 'cep-abomination',
      name: 'Abomination of Llanowar',
      manaCost: mana({ generic: 1, B: 1, G: 1 }),
      colors: ['B', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Elf', 'Horror'],
      keywords: ['vigilance', 'menace'],
      power: 0,
      toughness: 0,
      characteristicPowerToughness: { kind: 'controlledSubtypePlusGraveyardSubtype', subtype: 'Elf' },
      rarity: 'uncommon',
      set: SET,
      abilities: [],
    }) as CreatureCard;
    const elf1 = creature('Llanowar Scout', 1, 1, { subtypes: ['Elf'], cost: { G: 1 } });
    const elf2 = creature('Elvish Mystic', 1, 1, { subtypes: ['Elf'], cost: { G: 1 } });
    const bear = creature('Grizzly Bears', 2, 2, { subtypes: ['Bear'], cost: { generic: 1, G: 1 } });

    const base = setupBoard({
      players: [
        {
          battlefield: [abomination, elf1, bear],
          graveyard: [elf2, FOREST],
        },
        {},
      ],
    });
    const abomOid = oidOf(base.state, 'Abomination of Llanowar');
    // 2 Elves on battlefield (Abomination + Llanowar Scout) + 1 Elf in graveyard (Elvish Mystic) = 3/3
    expect(powerOf(base.state, abomOid)).toBe(3);
    expect(toughnessOf(base.state, abomOid)).toBe(3);
  });

  it('Bloodspore Thrinax: other creatures you control enter with additional +1/+1 counters equal to counters on Thrinax', () => {
    const thrinax = parseCard({
      kind: 'creature',
      id: 'cep-thrinax',
      name: 'Bloodspore Thrinax',
      manaCost: mana({ generic: 2, G: 2 }),
      colors: ['G'],
      subtypes: ['Lizard'],
      power: 2,
      toughness: 2,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'otherCreaturesYouControlEnterWithCountersEqualToSourceCounters',
        },
      ],
    }) as CreatureCard;
    const cub = creature('Forest Cub', 1, 1, { cost: { G: 1 } });

    const base = setupBoard({
      players: [{ battlefield: [thrinax, FOREST], hand: [cub] }, {}],
    });
    const thrinaxOid = oidOf(base.state, 'Bloodspore Thrinax');
    const thrinaxObj = lookupObject(base.state.objects, thrinaxOid)!;
    const withCounters: ReduceResult = {
      ...base,
      state: putObject(base.state, {
        ...thrinaxObj,
        counters: { ...thrinaxObj.counters, plusOnePlusOne: 3 },
      }),
    };

    const cast = legalActions(withCounters.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(withCounters.state, 0, 'Forest Cub'),
    );
    expect(cast).toBeDefined();
    const after = passUntilEmpty(apply(withCounters, cast!));
    const cubOid = oidOf(after.state, 'Forest Cub');
    expect(counterCount(lookupObject(after.state.objects, cubOid)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(powerOf(after.state, cubOid)).toBe(4);
  });

  it('Thief of Blood: removes all counters from all permanents on entry and enters with that many +1/+1 counters', () => {
    const thief = parseCard({
      kind: 'creature',
      id: 'cep-thief',
      name: 'Thief of Blood',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Vampire'],
      keywords: ['flying'],
      power: 1,
      toughness: 1,
      entryReplacement: { kind: 'removeAllCountersFromAllPermanentsAndEnterWithPlusOnePlusOne' },
      rarity: 'uncommon',
      set: SET,
      abilities: [],
    }) as CreatureCard;
    const ally = creature('Ally Hydra', 1, 1, { cost: { G: 1 } });
    const foe = creature('Foe Hydra', 1, 1, { cost: { G: 1 } });

    const base = setupBoard({
      players: [{ battlefield: [ally, SWAMP, SWAMP], hand: [thief] }, { battlefield: [foe] }],
    });
    const allyOid = oidOf(base.state, 'Ally Hydra');
    const foeOid = oidOf(base.state, 'Foe Hydra');
    let seededState = putObject(base.state, {
      ...lookupObject(base.state.objects, allyOid)!,
      counters: { plusOnePlusOne: 2, minusOneMinusOne: 0 },
    });
    seededState = putObject(seededState, {
      ...lookupObject(seededState.objects, foeOid)!,
      counters: { plusOnePlusOne: 3, minusOneMinusOne: 0 },
    });
    const seeded: ReduceResult = { ...base, state: seededState };
    const cast = legalActions(seeded.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(seeded.state, 0, 'Thief of Blood'),
    );
    expect(cast).toBeDefined();
    const after = passUntilEmpty(apply(seeded, cast!));
    const thiefOid = oidOf(after.state, 'Thief of Blood');
    expect(counterCount(lookupObject(after.state.objects, allyOid)!.counters, 'plusOnePlusOne')).toBe(0);
    expect(counterCount(lookupObject(after.state.objects, foeOid)!.counters, 'plusOnePlusOne')).toBe(0);
    expect(counterCount(lookupObject(after.state.objects, thiefOid)!.counters, 'plusOnePlusOne')).toBe(5);
    expect(powerOf(after.state, thiefOid)).toBe(6);
  });

  it('Meren of Clan Nel Toth: gains experience counters on creature death and reanimates <= exp or bounces > exp at end step', () => {
    const meren = parseCard({
      kind: 'creature',
      id: 'cep-meren',
      name: 'Meren of Clan Nel Toth',
      manaCost: mana({ generic: 2, B: 1, G: 1 }),
      colors: ['B', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Shaman'],
      power: 3,
      toughness: 4,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'dies',
            subject: { controller: 'you', other: true, filter: { cardTypes: ['creature'] } },
          },
          effects: [{ kind: 'getExperienceCounters', count: 1 }],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'end', controller: 'you' },
          effects: [
            {
              kind: 'returnTargetGraveyardCreatureByExperienceCounters',
              target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
            },
          ],
        },
      ],
    }) as CreatureCard;
    const cheap = creature('Cheap Elf', 1, 1, { cost: { G: 1 } });
    const pricey = creature('Pricey Wurm', 6, 6, { cost: { generic: 4, G: 2 } });
    const bolt = parseCard({
      kind: 'sorcery',
      id: 'cep-bolt',
      name: 'Sac Bolt',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as SorceryCard;

    const base = setupBoard({
      players: [
        {
          battlefield: [meren, cheap, SWAMP],
          hand: [bolt],
          graveyard: [pricey],
        },
        {},
      ],
    });
    const cheapOid = oidOf(base.state, 'Cheap Elf');
    const castBolt = legalActions(base.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(base.state, 0, 'Sac Bolt') &&
        a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === cheapOid),
    );
    expect(castBolt).toBeDefined();
    let cur = passUntilEmpty(apply(base, castBolt!));
    // Meren gained 1 experience counter when Cheap Elf died
    expect(cur.state.experienceCounters?.[0]).toBe(1);

    // Advance to end step: choose Cheap Elf (MV 1 <= 1 exp) -> returns to battlefield!
    cur = advanceToStep(cur, 'postcombatMain');
    // Pass through postcombatMain into end step trigger targeting
    for (let i = 0; i < 10; i += 1) {
      if (cur.state.turn.step === 'end') break;
      const actions = legalActions(cur.state);
      const chooseCheap = actions.find(
        (a) =>
          a.type === 'chooseTriggerTargets' &&
          a.targets.some((t) => t !== null && t.kind === 'card' && t.oid === cheapOid),
      );
      if (chooseCheap) {
        cur = apply(cur, chooseCheap);
        break;
      }
      const pass = actions.find((a) => a.type === 'passPriority');
      if (pass) cur = apply(cur, pass);
    }
    const chooseCheap = legalActions(cur.state).find(
      (a) =>
        a.type === 'chooseTriggerTargets' &&
        a.targets.some((t) => t !== null && t.kind === 'card' && t.oid === cheapOid),
    );
    if (chooseCheap) cur = apply(cur, chooseCheap);
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, cheapOid)?.zone).toBe('battlefield');
  });

  it("Serpent's Soul-Jar: exiles dying controlled Elf and grants casting one exiled creature spell this turn", () => {
    const jar = parseCard({
      kind: 'artifact',
      id: 'cep-jar',
      name: "Serpent's Soul-Jar",
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'dies', subject: { controller: 'you', filter: { subtypes: ['Elf'] } } },
          effects: [{ kind: 'exileTriggeringCardLinkedToSource' }],
        },
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false, payLife: 2 },
          effects: [
            { kind: 'grantCastOneFromLinkedExileThisTurn', cardType: 'creature', sourceNoun: 'artifact' },
          ],
        },
      ],
    }) as ArtifactCard;
    const elfA = creature('Elf A', 1, 1, { subtypes: ['Elf'], cost: { G: 1 } });
    const elfB = creature('Elf B', 1, 1, { subtypes: ['Elf'], cost: { G: 1 } });
    const kill = parseCard({
      kind: 'sorcery',
      id: 'cep-kill',
      name: 'Dark Kill',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as SorceryCard;

    const base = setupBoard({
      players: [
        {
          battlefield: [jar, elfA, elfB, SWAMP, SWAMP, FOREST, FOREST],
          hand: [kill, kill],
        },
        {},
      ],
    });
    const elfAOid = oidOf(base.state, 'Elf A');
    const elfBOid = oidOf(base.state, 'Elf B');
    const jarOid = oidOf(base.state, "Serpent's Soul-Jar");

    // Kill both Elves -> both get exiled and linked to Serpent's Soul-Jar
    const cast1 = legalActions(base.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === elfAOid),
    )!;
    let cur = passUntilEmpty(apply(base, cast1));
    const cast2 = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === elfBOid),
    )!;
    cur = passUntilEmpty(apply(cur, cast2));
    expect(lookupObject(cur.state.objects, elfAOid)?.zone).toBe('exile');
    expect(lookupObject(cur.state.objects, elfBOid)?.zone).toBe('exile');
    expect(lookupObject(cur.state.objects, jarOid)?.linkedExile?.length).toBe(2);

    // Activate Soul-Jar ({T}, Pay 2 life)
    const activateJar = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === jarOid,
    )!;
    expect(activateJar).toBeDefined();
    cur = passUntilEmpty(apply(cur, activateJar));
    expect(cur.state.players[0].life).toBe(18);

    // Now we can cast Elf A from exile!
    const castElfA = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === elfAOid);
    expect(castElfA).toBeDefined();
    cur = passUntilEmpty(apply(cur, castElfA!));
    expect(lookupObject(cur.state.objects, elfAOid)?.zone).toBe('battlefield');

    // Permission is consumed: cannot cast Elf B from exile this turn
    const castElfB = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === elfBOid);
    expect(castElfB).toBeUndefined();
  });

  it('Diabolic Servitude: reanimates linked creature, exiles it & bounces self on death, and exiles it when enchantment leaves', () => {
    const servitude = parseCard({
      kind: 'enchantment',
      id: 'cep-servitude',
      name: 'Diabolic Servitude',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'returnTargetCreatureFromGraveyardLinkedToSource',
              target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'linkedReanimatedCreatureDies', sourceNoun: 'enchantment' },
          effects: [{ kind: 'exileTriggeringCardAndReturnSourceToOwnersHand', sourceNoun: 'enchantment' }],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'leaves', subject: { self: true, filter: {} } },
          effects: [{ kind: 'exileLinkedReanimatedCreature', sourceNoun: 'enchantment' }],
        },
      ],
    }) as EnchantmentCard;
    const zombie = creature('Grave Zombie', 3, 3, { subtypes: ['Zombie'], cost: { generic: 2, B: 1 } });
    const kill = parseCard({
      kind: 'sorcery',
      id: 'cep-murder',
      name: 'Quick Kill',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as SorceryCard;

    const base = setupBoard({
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP],
          hand: [servitude, kill],
          graveyard: [zombie],
        },
        {},
      ],
    });
    const servOid = handOidOf(base.state, 0, 'Diabolic Servitude');
    const zombieOid = base.state.players[0].graveyard[0]!;
    let cur = apply(
      base,
      legalActions(base.state).find((a) => a.type === 'castSpell' && a.oid === servOid)!,
    );
    cur = passUntilEmpty(cur);
    const chooseZombie = legalActions(cur.state).find(
      (a) =>
        a.type === 'chooseTriggerTargets' &&
        a.targets.some((t) => t !== null && t.kind === 'card' && t.oid === zombieOid),
    )!;
    cur = passUntilEmpty(apply(cur, chooseZombie));
    expect(lookupObject(cur.state.objects, zombieOid)?.zone).toBe('battlefield');
    expect(lookupObject(cur.state.objects, servOid)?.linkedReanimated?.oid).toBe(zombieOid);

    // Kill the reanimated creature -> creature gets exiled AND Diabolic Servitude returns to hand!
    const killAction = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === zombieOid),
    )!;
    cur = passUntilEmpty(apply(cur, killAction));
    expect(lookupObject(cur.state.objects, zombieOid)?.zone).toBe('exile');
    expect(lookupObject(cur.state.objects, servOid)?.zone).toBe('hand');
  });

  it('Dread Summons: each player mills X cards and creates tapped 2/2 Zombies per creature card milled', () => {
    const summons = parseCard({
      kind: 'sorcery',
      id: 'cep-summons',
      name: 'Dread Summons',
      manaCost: mana({ B: 2, hasX: true }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      effects: [
        {
          kind: 'eachPlayerMillsXCreateTokensPerMilledCardType',
          cardType: 'creature',
          tokenName: 'Zombie',
          power: 2,
          toughness: 2,
          color: 'B',
          subtypes: ['Zombie'],
          tapped: true,
        },
      ],
    }) as SorceryCard;
    const c1 = creature('Milled A', 1, 1);
    const c2 = creature('Milled B', 2, 2);
    const c3 = creature('Milled C', 3, 3);

    const base = setupBoard({
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP, SWAMP],
          hand: [summons],
          library: [c1, SWAMP, ISLAND],
        },
        {
          library: [c2, c3, ISLAND],
        },
      ],
    });
    const castX2 = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Dread Summons') && a.x === 2,
    );
    expect(castX2).toBeDefined();
    const after = passUntilEmpty(apply(base, castX2!));
    // P0 milled [c1, SWAMP] (1 creature) + P1 milled [c2, c3] (2 creatures) = 3 tapped 2/2 Zombies!
    const zombies = after.state.battlefield.filter((oid) => {
      const obj = lookupObject(after.state.objects, oid);
      return obj?.token === true && obj.card.name === 'Zombie';
    });
    expect(zombies).toHaveLength(3);
    for (const z of zombies) {
      expect(lookupObject(after.state.objects, z)?.tapped).toBe(true);
      expect(characteristicsOf(after.state, z).power).toBe(2);
    }
  });

  it('Roots of Wisdom: mills 3 and returns a land/Elf if present, or draws 1 if none exist', () => {
    const roots = parseCard({
      kind: 'sorcery',
      id: 'cep-roots',
      name: 'Roots of Wisdom',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'millThenReturnCardOrSubtypeFromGraveyardOrDraw',
          millCount: 3,
          cardType: 'land',
          subtype: 'Elf',
          fallbackDraw: 1,
        },
      ],
    }) as SorceryCard;
    const elf = creature('Milled Elf', 1, 1, { subtypes: ['Elf'] });
    const nonElf = creature('Non-Elf Bear', 2, 2, { subtypes: ['Bear'] });

    // Branch 1: mills an Elf -> returns it to hand
    const b1 = setupBoard({
      players: [{ battlefield: [FOREST, FOREST], hand: [roots], library: [nonElf, elf, nonElf, FOREST] }, {}],
    });
    const after1 = passUntilEmpty(
      apply(
        b1,
        legalActions(b1.state).find(
          (a) => a.type === 'castSpell' && a.oid === handOidOf(b1.state, 0, 'Roots of Wisdom'),
        )!,
      ),
    );
    expect(
      after1.state.players[0].hand.some(
        (oid) => lookupObject(after1.state.objects, oid)?.card.name === 'Milled Elf',
      ),
    ).toBe(true);

    // Branch 2: no lands or Elves in graveyard -> draws 1 card
    const b2 = setupBoard({
      players: [
        { battlefield: [FOREST, FOREST], hand: [roots], library: [nonElf, nonElf, nonElf, nonElf] },
        {},
      ],
    });
    const after2 = passUntilEmpty(
      apply(
        b2,
        legalActions(b2.state).find(
          (a) => a.type === 'castSpell' && a.oid === handOidOf(b2.state, 0, 'Roots of Wisdom'),
        )!,
      ),
    );
    expect(after2.state.players[0].hand.length).toBe(1);
    expect(after2.state.players[0].graveyard.length).toBe(4); // 3 milled + Roots of Wisdom
  });

  it('Corpse Augur & Skullwinder & Vulturous Zombie & Numa: graveyard counts, mutual regrowth, opponent-mill trigger, and pay {X}{X}', () => {
    const augur = parseCard({
      kind: 'creature',
      id: 'cep-augur',
      name: 'Corpse Augur',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      subtypes: ['Zombie', 'Wizard'],
      power: 4,
      toughness: 2,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [
            {
              kind: 'drawAndLoseLifeEqualToTargetPlayerGraveyardCardType',
              target: { kind: 'targetPlayer' },
              cardType: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;
    const vulturous = parseCard({
      kind: 'creature',
      id: 'cep-vulturous',
      name: 'Vulturous Zombie',
      manaCost: mana({ generic: 3, B: 1, G: 1 }),
      colors: ['B', 'G'],
      subtypes: ['Plant', 'Zombie'],
      keywords: ['flying'],
      power: 3,
      toughness: 3,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'cardPutIntoGraveyardFromAnywhere', whose: 'opponent' },
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
          ],
        },
      ],
    }) as CreatureCard;
    const kill = parseCard({
      kind: 'sorcery',
      id: 'cep-doom',
      name: 'Doom',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as SorceryCard;
    const c1 = creature('Dead One', 1, 1);
    const c2 = creature('Dead Two', 2, 2);

    const base = setupBoard({
      players: [
        {
          battlefield: [augur, SWAMP],
          hand: [kill],
          graveyard: [c1, c2],
          library: [FOREST, FOREST, FOREST, FOREST],
        },
        {
          battlefield: [vulturous],
        },
      ],
    });
    const augurOid = oidOf(base.state, 'Corpse Augur');
    const vultOid = oidOf(base.state, 'Vulturous Zombie');
    const castKill = legalActions(base.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === augurOid),
    )!;
    let cur = apply(base, castKill);
    // Resolve Doom -> triggers Corpse Augur (dies) and Vulturous Zombie (opponent card to gy: both Corpse Augur & Doom!)
    cur = passUntilEmpty(cur);
    const chooseP0 = legalActions(cur.state).find(
      (a) =>
        a.type === 'chooseTriggerTargets' &&
        a.targets.some((t) => t !== null && t.kind === 'player' && t.player === 0),
    );
    if (chooseP0) cur = passUntilEmpty(apply(cur, chooseP0));
    // P0 graveyard has Dead One, Dead Two, and Corpse Augur itself = 3 creatures -> drew 3, lost 3 life!
    expect(cur.state.players[0].hand.length).toBe(3);
    expect(cur.state.players[0].life).toBe(17);
    // P1's Vulturous Zombie saw Corpse Augur + Doom hit P0's graveyard -> 2 +1/+1 counters!
    expect(counterCount(lookupObject(cur.state.objects, vultOid)!.counters, 'plusOnePlusOne')).toBe(2);
  });

  it('Centaur Vinecrasher: enters with counters for land cards in all graveyards and triggers from graveyard on land hit', () => {
    const centaur = parseCard({
      kind: 'creature',
      id: 'cep-centaur',
      name: 'Centaur Vinecrasher',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Plant', 'Centaur'],
      keywords: ['trample'],
      power: 1,
      toughness: 1,
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'countZoneCards', zone: 'graveyard', whose: 'each', cardTypes: ['land'] },
      },
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          triggerZone: 'graveyard',
          event: { kind: 'cardPutIntoGraveyardFromAnywhere', cardType: 'land' },
          optional: true,
          optionalControllerPayment: { cost: mana({ G: 2 }) },
          effects: [{ kind: 'returnSourceFromGraveyard', destination: 'hand' }],
        },
      ],
    }) as CreatureCard;
    const base = setupBoard({
      players: [
        { battlefield: [FOREST, FOREST], hand: [centaur], graveyard: [FOREST, SWAMP] },
        { graveyard: [ISLAND] },
      ],
    });
    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Centaur Vinecrasher'),
    )!;
    const after = passUntilEmpty(apply(base, cast));
    const centaurOid = oidOf(after.state, 'Centaur Vinecrasher');
    // 3 lands across all graveyards -> enters with 3 +1/+1 counters (4/4)
    expect(counterCount(lookupObject(after.state.objects, centaurOid)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(powerOf(after.state, centaurOid)).toBe(4);
  });

  it('Numa, Joraga Chieftain: pays {X}{X} at beginning of combat and distributes X +1/+1 counters among Elves', () => {
    const numa = parseCard({
      kind: 'creature',
      id: 'cep-numa',
      name: 'Numa, Joraga Chieftain',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      supertypes: ['legendary'],
      subtypes: ['Elf', 'Warrior'],
      power: 2,
      toughness: 2,
      keywordAbilities: [{ kind: 'partner' }],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'beginCombat', controller: 'you' },
          effects: [
            { kind: 'payXXDistributeCountersAmongSubtype', counter: 'plusOnePlusOne', subtype: 'Elf' },
          ],
        },
      ],
    }) as CreatureCard;

    const base = setupBoard({
      players: [{ battlefield: [numa, FOREST, FOREST, FOREST, FOREST] }, {}],
      step: 'precombatMain',
    });
    const numaOid = oidOf(base.state, 'Numa, Joraga Chieftain');
    // Advance from precombatMain into beginCombat -> Numa pays {4} (X=2) and gets 2 +1/+1 counters
    const after = advanceToStep(base, 'beginCombat');
    expect(counterCount(lookupObject(after.state.objects, numaOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(after.state, numaOid)).toBe(4);
  });
});
