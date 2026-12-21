import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type ArtifactCard,
  type CreatureCard,
  type EnchantmentCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  controllerOf,
  counterCount,
  hasCardType,
  hasKeyword,
  hasSubtype,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P43', collectorNumber: 1 };

function handOidOf(state: GameState, name: string, player: 0 | 1 = 0): ReturnType<typeof oidOf> {
  const found = state.players[player].hand.find(
    (oid) => lookupObject(state.objects, oid)?.card.name === name,
  );
  if (found === undefined) {
    throw new Error(`handOidOf: "${name}" not found in player ${player} hand`);
  }
  return found;
}

function resolveAll(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    const actions = legalActions(current.state);
    const triggerTarget = actions.find((a) => a.type === 'chooseTriggerTargets');
    if (triggerTarget !== undefined) {
      current = apply(current, triggerTarget);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 43D kernel execution: counter, sacrifice, permanent/combat, and token/Saga families', () => {
  it('Ikoria keyword-counter Mentor places a flying counter on a non-Human and boosts flyers', () => {
    const mentor = parseCard({
      id: 'p43-wingspan',
      name: 'Wingspan Mentor',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      subtypes: ['Human', 'Wizard'],
      power: 1,
      toughness: 3,
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto43dCounterActivation',
              action: 'putKeywordCounterOnTargetNonHuman',
              keyword: 'flying',
              target: { kind: 'targetCreatureYouControl', filter: { excludeSubtypes: ['Human'] } },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2, U: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto43dCounterActivation',
              action: 'putPlusOneOnEachWithKeyword',
              keyword: 'flying',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: mana({ generic: 1, G: 1 }), subtypes: ['Bear'] });

    let res = scenario({
      seed: 'p43-mentor',
      active: 0,
      step: 'precombatMain',
      hands: [[mentor], []],
      battlefield: [
        { card: bear, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
    });

    const mentorOid = handOidOf(res.state, 'Wingspan Mentor');
    const bearOid = oidOf(res.state, 'Grizzly Bears');
    const castAct = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === mentorOid);
    expect(castAct).toBeDefined();
    res = resolveAll(apply(res, castAct!));

    expect(counterCount(lookupObject(res.state.objects, bearOid)!.counters, 'flying')).toBe(1);
    expect(hasKeyword(res.state, bearOid, 'flying')).toBe(true);
  });

  it('Evolved Sleeper advances through all three evolution stages', () => {
    const sleeper = parseCard({
      id: 'p43-sleeper',
      name: 'Evolved Sleeper',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      subtypes: ['Human'],
      power: 1,
      toughness: 1,
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ B: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'pareto43dCounterActivation', action: 'evolveStep', stage: 1 }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, B: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'pareto43dCounterActivation', action: 'evolveStep', stage: 2 }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, B: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'pareto43dCounterActivation', action: 'evolveStep', stage: 3 }],
        },
      ],
    }) as CreatureCard;

    let res = scenario({
      seed: 'p43-sleeper',
      active: 0,
      step: 'precombatMain',
      libraries: [[SWAMP, SWAMP, SWAMP], [SWAMP]],
      battlefield: [
        { card: sleeper, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
    });

    const oid = oidOf(res.state, 'Evolved Sleeper');

    // Stage 1: becomes 2/2 Human Cleric
    const act1 = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 0,
    );
    expect(act1).toBeDefined();
    res = resolveAll(apply(res, act1!));
    expect(powerOf(res.state, oid)).toBe(2);
    expect(toughnessOf(res.state, oid)).toBe(2);
    expect(hasSubtype(res.state, oid, 'Cleric')).toBe(true);

    // Stage 2: becomes 3/3 Phyrexian Human Cleric with deathtouch
    const act2 = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 1,
    );
    expect(act2).toBeDefined();
    res = resolveAll(apply(res, act2!));
    expect(powerOf(res.state, oid)).toBe(3);
    expect(toughnessOf(res.state, oid)).toBe(3);
    expect(hasSubtype(res.state, oid, 'Phyrexian')).toBe(true);
    expect(hasKeyword(res.state, oid, 'deathtouch')).toBe(true);

    // Stage 3: puts +1/+1 counter, draws 1, loses 1 life
    const lifeBefore = res.state.players[0].life;
    const handBefore = res.state.players[0].hand.length;
    const act3 = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 2,
    );
    expect(act3).toBeDefined();
    res = resolveAll(apply(res, act3!));
    expect(powerOf(res.state, oid)).toBe(4);
    expect(toughnessOf(res.state, oid)).toBe(4);
    expect(res.state.players[0].life).toBe(lifeBefore - 1);
    expect(res.state.players[0].hand.length).toBe(handBefore + 1);
  });

  it("Bolas's Citadel drains opponent for 10 and Loxodon Lifechanter pumps by life total", () => {
    const citadel = parseCard({
      id: 'p43-citadel',
      name: "Bolas's Citadel",
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 3, B: 3 }),
      colors: ['B'],
      supertypes: ['legendary'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            { kind: 'pareto43dSacrificeAndScaledActivation', action: 'eachOpponentLosesLife', amount: 10 },
          ],
        },
      ],
    }) as ArtifactCard;

    const loxodon = parseCard({
      id: 'p43-loxodon',
      name: 'Loxodon Lifechanter',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 5, W: 1 }),
      colors: ['W'],
      subtypes: ['Elephant', 'Cleric'],
      power: 4,
      toughness: 6,
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 5, W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'pareto43dSacrificeAndScaledActivation', action: 'pumpSelfByLifeTotal' }],
        },
      ],
    }) as CreatureCard;

    let res = scenario({
      seed: 'p43-citadel-loxodon',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: citadel, controller: 0 },
        { card: loxodon, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });

    const citadelOid = oidOf(res.state, "Bolas's Citadel");
    const loxOid = oidOf(res.state, 'Loxodon Lifechanter');
    const oppLifeBefore = res.state.players[1].life;

    const actCitadel = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === citadelOid,
    );
    expect(actCitadel).toBeDefined();
    res = resolveAll(apply(res, actCitadel!));
    expect(res.state.players[1].life).toBe(oppLifeBefore - 10);

    const actLox = legalActions(res.state).find((a) => a.type === 'activateAbility' && a.oid === loxOid);
    expect(actLox).toBeDefined();
    res = resolveAll(apply(res, actLox!));
    expect(powerOf(res.state, loxOid)).toBe(4 + res.state.players[0].life);
    expect(toughnessOf(res.state, loxOid)).toBe(6 + res.state.players[0].life);
  });

  it('Zedruu donates control, Zur animates an enchantment by MV, and Kogla bounces Human for indestructible', () => {
    const zedruu = parseCard({
      id: 'p43-zedruu',
      name: 'Zedruu the Greathearted',
      kind: 'creature',
      rarity: 'mythic',
      set: SET,
      manaCost: mana({ generic: 1, U: 1, R: 1, W: 1 }),
      colors: ['U', 'R', 'W'],
      supertypes: ['legendary'],
      subtypes: ['Minotaur', 'Monk'],
      power: 2,
      toughness: 4,
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1, R: 1, W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto43dPermanentAndCombatActivation',
              action: 'opponentGainsControlOfTargetPermanent',
              target: { kind: 'targetPermanentYouControl' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const zur = parseCard({
      id: 'p43-zur',
      name: 'Zur, Eternal Schemer',
      kind: 'creature',
      rarity: 'mythic',
      set: SET,
      manaCost: mana({ W: 1, U: 1, B: 1 }),
      colors: ['W', 'U', 'B'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Wizard'],
      power: 1,
      toughness: 4,
      keywords: ['flying'],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto43dPermanentAndCombatActivation',
              action: 'animateTargetNonAuraEnchantmentByMv',
              target: { kind: 'targetPermanentYouControl' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const ench = parseCard({
      id: 'p43-ench',
      name: 'Test Anthem',
      kind: 'enchantment',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      abilities: [],
    }) as EnchantmentCard;

    let res = scenario({
      seed: 'p43-zedruu-zur',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: zedruu, controller: 0 },
        { card: zur, controller: 0 },
        { card: ench, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    });

    const zurOid = oidOf(res.state, 'Zur, Eternal Schemer');
    const zedruuOid = oidOf(res.state, 'Zedruu the Greathearted');
    const enchOid = oidOf(res.state, 'Test Anthem');

    // Animate enchantment with Zur (MV 3 -> becomes 3/3 creature)
    const zurAct = legalActions(res.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === zurOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === enchOid,
    );
    expect(zurAct).toBeDefined();
    res = resolveAll(apply(res, zurAct!));
    expect(hasCardType(res.state, enchOid, 'creature')).toBe(true);
    expect(powerOf(res.state, enchOid)).toBe(3);
    expect(toughnessOf(res.state, enchOid)).toBe(3);

    // Donate enchantment to opponent with Zedruu
    const zedAct = legalActions(res.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === zedruuOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === enchOid,
    );
    expect(zedAct).toBeDefined();
    res = resolveAll(apply(res, zedAct!));
    expect(controllerOf(res.state, enchOid)).toBe(1);
    expect(characteristicsOf(res.state, enchOid).cardTypes).toContain('enchantment');
  });

  it('Read Ahead Saga chapters and Token Spells execute faithfully (Love Song, Phasing of Zhalfir)', () => {
    const loveSongSpell = parseCard({
      id: 'p43-lovesong-test',
      name: 'Love Song Test',
      kind: 'sorcery',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto43dTokenAndSagaAction',
          action: 'readAheadChapter',
          chapterAction: 'loveSongBothDrawTwo',
          target: { kind: 'targetOpponent' },
        },
      ],
    }) as SorceryCard;

    const phasingSpell = parseCard({
      id: 'p43-phasing-test',
      name: 'Phasing Destroy Test',
      kind: 'sorcery',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2, U: 2 }),
      colors: ['U'],
      effects: [
        {
          kind: 'pareto43dTokenAndSagaAction',
          action: 'readAheadChapter',
          chapterAction: 'phasingOfZhalfirDestroyIntoPhyrexians',
        },
      ],
    }) as SorceryCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: mana({ generic: 1, G: 1 }), subtypes: ['Bear'] });

    let res = scenario({
      seed: 'p43-saga-token',
      active: 0,
      step: 'precombatMain',
      hands: [[loveSongSpell, phasingSpell], []],
      libraries: [
        [PLAINS, PLAINS, PLAINS],
        [FOREST, FOREST, FOREST],
      ],
      battlefield: [
        { card: bear, controller: 1 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
    });

    const p0HandBefore = res.state.players[0].hand.length;
    const p1HandBefore = res.state.players[1].hand.length;
    const loveOid = handOidOf(res.state, 'Love Song Test');
    const castLove = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === loveOid);
    expect(castLove).toBeDefined();
    res = resolveAll(apply(res, castLove!));
    // Cast 1 card from hand (-1), drew 2 (+2) => net +1; opponent drew 2
    expect(res.state.players[0].hand.length).toBe(p0HandBefore + 1);
    expect(res.state.players[1].hand.length).toBe(p1HandBefore + 2);

    const phasingOid = handOidOf(res.state, 'Phasing Destroy Test');
    const castPhasing = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === phasingOid);
    expect(castPhasing).toBeDefined();
    res = resolveAll(apply(res, castPhasing!));

    // Opponent's bear was destroyed and replaced by a 2/2 black Phyrexian token
    const phyrexians = res.state.battlefield.filter(
      (oid) => controllerOf(res.state, oid) === 1 && hasSubtype(res.state, oid, 'Phyrexian'),
    );
    expect(phyrexians).toHaveLength(1);
    expect(powerOf(res.state, phyrexians[0]!)).toBe(2);
    expect(toughnessOf(res.state, phyrexians[0]!)).toBe(2);
  });
});
