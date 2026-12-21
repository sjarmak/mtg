import { mana, parseCard, type EnchantmentCard } from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  legalActions,
  lookupObject,
  scenario,
  withObjects,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { artifact, creature, FOREST, instant, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { apply, oidOf, playCombat } from './helpers';

const SET = { code: 'P41', collectorNumber: 1 };

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 30; i += 1) {
    if (current.state.result !== null) break;
    const actions = legalActions(current.state);
    const acceptOpt = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept,
    );
    if (acceptOpt) {
      current = apply(current, acceptOpt);
      continue;
    }
    const trigTargets = actions.filter((a) => a.type === 'chooseTriggerTargets');
    if (trigTargets.length > 0) {
      current = apply(current, trigTargets[0]!);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 41A kernel execution: trigger.event, trigger.entry & trigger.step', () => {
  it('solo attacker rule prevents multi-attack and sets unblocked defender life to 1 with no combat damage', () => {
    const solo = creature('Solo Attacker', 1, 4, {
      cost: { generic: 3, B: 1, R: 1 },
      keywords: ['firstStrike', 'deathtouch'],
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'selfCanOnlyAttackAlone' },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacksAndIsntBlocked' },
          effects: [
            { kind: 'pareto41aTriggerAttackAndCombat', mode: 'soloUnblockedLifeToOneAndNoCombatDamage' },
          ],
        },
      ],
    });
    const bear = creature('Grizzly Bears', 2, 2);
    const base = scenario({
      seed: 'p41a-solo-attacker',
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: solo, controller: 0 },
        { card: bear, controller: 0 },
      ],
    });

    const soloOid = oidOf(base.state, 'Solo Attacker');
    const bearOid = oidOf(base.state, 'Grizzly Bears');
    expect(() =>
      apply(base, {
        type: 'declareAttackers',
        player: 0,
        attackers: [
          { oid: soloOid, defender: 1 },
          { oid: bearOid, defender: 1 },
        ],
      }),
    ).toThrow();

    const after = playCombat(base, { attackers: [soloOid], blocks: [] });
    expect(after.state.players[1].life).toBe(1);
  });

  it('chosen-color mana artifact buffs creatures of chosen color and adds bonus mana for basic lands', () => {
    const gauntlet = parseCard({
      id: 'p41a-gauntlet',
      name: 'Color Amplifier',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 5 }),
      colors: [],
      entryReplacement: { kind: 'chooseColor' },
      printedEntryReference: 'thisArtifact',
      abilities: [
        {
          kind: 'static',
          scope: 'allCreatures',
          modification: { kind: 'statBonusOfChosenColor', power: 1, toughness: 1 },
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'tapsForMana',
            basicOnly: true,
            chosenColorMana: true,
            subject: { filter: { cardTypes: ['land'] } },
          },
          effects: [{ kind: 'addManaOfChosenColor' }],
        },
      ],
    });
    const redBear = creature('Red Bear', 2, 2, { cost: { generic: 1, R: 1 } });
    const whiteBear = creature('White Bear', 2, 2, { cost: { generic: 1, W: 1 } });
    const start = scenario({
      seed: 'p41a-gauntlet',
      active: 0,
      step: 'precombatMain',
      hands: [[gauntlet], []],
      battlefield: [
        { card: redBear, controller: 0 },
        { card: whiteBear, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });

    const castGauntlet = legalActions(start.state).find((a) => a.type === 'castSpell')!;
    let cur = apply(start, castGauntlet);
    cur = passUntilEmpty(cur);
    const pickRed = legalActions(cur.state).find((a) => JSON.stringify(a).includes('"R"'));
    if (pickRed) {
      cur = apply(cur, pickRed);
      cur = passUntilEmpty(cur);
    }
    expect(characteristicsOf(cur.state, oidOf(cur.state, 'Red Bear')).power).toBe(3);
    expect(characteristicsOf(cur.state, oidOf(cur.state, 'White Bear')).power).toBe(2);

    const mtOid = oidOf(cur.state, 'Mountain');
    const tapMountain = legalActions(cur.state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === mtOid,
    )!;
    cur = apply(cur, tapMountain);
    expect(cur.state.players[0].pool.R).toBeGreaterThanOrEqual(2);
  });

  it('noncreature discount and counter-unless-sacrifice triggers correctly', () => {
    const funnel = parseCard({
      id: 'p41a-blood-funnel',
      name: 'Sacrifice Funnel',
      kind: 'enchantment',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'noncreatureSpellsCostTwoLess' },
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'casts',
            subject: { controller: 'you', filter: { excludeCardTypes: ['creature'] } },
          },
          effects: [{ kind: 'pareto41aTriggerCastAndFlow', mode: 'counterSpellUnlessSacrificeCreature' }],
        },
      ],
    }) as EnchantmentCard;
    const divination = instant(
      'Arcane Draw',
      [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
      { generic: 2, B: 1 },
    );

    const start = scenario({
      seed: 'p41a-blood-funnel',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: funnel, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[divination], []],
      libraries: [
        [PLAINS, PLAINS, PLAINS],
        [PLAINS, PLAINS, PLAINS],
      ],
    });

    const castAction = legalActions(start.state).find((a) => a.type === 'castSpell');
    expect(castAction).toBeDefined();
    let cur = apply(start, castAction!);
    cur = passUntilEmpty(cur);
    // No creatures to sacrifice, so the noncreature spell was countered and player 0 drew 0 cards.
    expect(cur.state.players[0].hand.length).toBe(0);
    expect(cur.state.players[0].graveyard.length).toBe(1);
  });

  it('power 4+ creature discount reduces cast cost and pumps power 4+ attackers on attack', () => {
    const goreclaw = creature('Ferocious Alpha', 4, 3, {
      cost: { generic: 3, G: 1 },
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'creatureSpellsPower4OrMoreCostTwoLess' },
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [
            {
              kind: 'pareto41aTriggerAttackAndCombat',
              mode: 'attackControlledMinPowerPumpAndKeyword',
              amount: 4,
              powerDelta: 1,
              toughnessDelta: 1,
              keyword: 'trample',
            },
          ],
          printedSourceReference: 'cardNameBeforeComma',
        },
      ],
    });
    const bigBear = creature('Big Bear', 4, 4, { cost: { generic: 2, G: 1 } });
    const start = scenario({
      seed: 'p41a-goreclaw',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: goreclaw, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[bigBear], []],
    });

    const startGeneric = scenario({
      seed: 'p41a-goreclaw-cast',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: goreclaw, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[bigBear], []],
    });
    const castBigBear = legalActions(startGeneric.state).find((a) => a.type === 'castSpell');
    expect(castBigBear).toBeDefined();

    const combatStart = scenario({
      seed: 'p41a-goreclaw-combat',
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: goreclaw, controller: 0 },
        { card: creature('Small Bear', 2, 2), controller: 0 },
      ],
    });
    const gOid = oidOf(combatStart.state, 'Ferocious Alpha');
    const after = playCombat(combatStart, { attackers: [gOid], blocks: [] });
    expect(after.state.players[1].life).toBe(15);
    expect(characteristicsOf(start.state, oidOf(start.state, 'Ferocious Alpha')).power).toBe(4);
  });

  it('chosen-type entry/attack trigger draws when a creature of the chosen type enters', () => {
    const discovery = parseCard({
      id: 'p41a-kindred-discovery',
      name: 'Tribal Banner',
      kind: 'enchantment',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 3, U: 2 }),
      colors: ['U'],
      entryReplacement: { kind: 'chooseCreatureType' },
      printedEntryReference: 'thisEnchantment',
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'controlledChosenTypeEntersOrAttacks' },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as EnchantmentCard;
    const goblin = creature('Goblin Piker', 2, 1, { subtypes: ['Goblin'], cost: { generic: 0 } });
    const baseStart = scenario({
      seed: 'p41a-kindred-discovery',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: discovery, controller: 0 }],
      hands: [[goblin], []],
      libraries: [
        [PLAINS, PLAINS, PLAINS],
        [PLAINS, PLAINS],
      ],
    });
    const discOid = oidOf(baseStart.state, 'Tribal Banner');
    const start: ReduceResult = {
      ...baseStart,
      state: {
        ...baseStart.state,
        objects: withObjects(baseStart.state.objects, {
          [discOid]: { ...lookupObject(baseStart.state.objects, discOid)!, chosenCreatureType: 'Goblin' },
        }),
      },
    };

    const castGoblin = legalActions(start.state).find((a) => a.type === 'castSpell')!;
    let cur = apply(start, castGoblin);
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].hand.length).toBe(1);
  });

  it('nontoken artifact creature combat damage trigger gives two poison counters', () => {
    const silencer = creature('Poison Construct', 2, 3, {
      artifact: true,
      subtypes: ['Assassin'],
      cost: { generic: 3 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'combatDamageToPlayer',
            subject: {
              controller: 'you',
              nontoken: true,
              filter: { allCardTypes: ['artifact', 'creature'] },
            },
          },
          effects: [
            { kind: 'pareto41aTriggerAttackAndCombat', mode: 'combatDamagePoisonCounters', amount: 2 },
          ],
        },
      ],
    });
    const start = scenario({
      seed: 'p41a-virulent-silencer',
      active: 0,
      step: 'declareAttackers',
      battlefield: [{ card: silencer, controller: 0 }],
    });
    const oid = oidOf(start.state, 'Poison Construct');
    const after = playCombat(start, { attackers: [oid], blocks: [] });
    expect(after.state.players[1].poison).toBe(2);
  });

  it('turn-scoped delayed cast trigger counters creature on cast this turn', () => {
    const giver = instant(
      'Delayed Counter Giver',
      [
        {
          kind: 'pareto41aTriggerCastAndFlow',
          mode: 'grantTurnDelayedTrigger',
          delayedKind: 'castSpellPutCounterTargetControlled',
        },
      ],
      { generic: 0 },
    );
    const bear = creature('Test Bear', 2, 2, { cost: { generic: 0 } });
    const cheapSpell = instant('Ping', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {
      generic: 0,
    });
    const start = scenario({
      seed: 'p41a-delayed-cast',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: bear, controller: 0 }],
      hands: [[giver, cheapSpell], []],
    });

    const castGiver = legalActions(start.state).find((a) => a.type === 'castSpell')!;
    let cur = apply(start, castGiver);
    cur = passUntilEmpty(cur);
    const castPing = legalActions(cur.state).find((a) => a.type === 'castSpell')!;
    cur = apply(cur, castPing);
    cur = passUntilEmpty(cur);
    expect(
      counterCount(
        lookupObject(cur.state.objects, oidOf(cur.state, 'Test Bear'))!.counters,
        'plusOnePlusOne',
      ),
    ).toBe(1);
  });

  it('point counter combat-damage artifact adds a counter on combat damage to an opponent', () => {
    const stadium = artifact('Point Artifact', { generic: 3 }, [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'combatDamageToPlayer',
          subject: { controller: 'you', filter: { cardTypes: ['creature'] } },
          recipient: 'opponent',
        },
        effects: [
          {
            kind: 'pareto41aTriggerAttackAndCombat',
            mode: 'combatDamagePointCounterWinCheck',
            sourceNoun: 'artifact',
          },
        ],
      },
    ]);
    const bear = creature('Attacker', 2, 2);
    const start = scenario({
      seed: 'p41a-stadium',
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: stadium, controller: 0 },
        { card: bear, controller: 0 },
      ],
    });
    const after = playCombat(start, { attackers: [oidOf(start.state, 'Attacker')], blocks: [] });
    expect(
      counterCount(
        lookupObject(after.state.objects, oidOf(after.state, 'Point Artifact'))!.counters,
        'charge',
      ),
    ).toBe(1);
  });
});
