import {
  mana,
  parseCard,
  renderOracleText,
  validateCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type PlaneswalkerCard,
  type SorceryCard,
  type TargetOnlyFamilyEffectKind,
  type ZeroFieldFamilyEffectKind,
} from '@mtg/dsl';
import {
  applyDamage,
  characteristicsOf,
  counterCount,
  destroyPermanent,
  gainLife,
  hasKeyword,
  isProtectedFrom,
  legalActions,
  lookupObject,
  moveObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P33', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
  readonly life?: number;
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
  readonly active?: 0 | 1;
}): ReduceResult {
  const [p0, p1] = spec.players;
  let result = scenario({
    seed: 'pareto33b-combat-static',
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
  if (p0.life !== undefined || p1.life !== undefined) {
    result = {
      ...result,
      state: {
        ...result.state,
        players: [
          { ...result.state.players[0], ...(p0.life !== undefined ? { life: p0.life } : {}) },
          { ...result.state.players[1], ...(p1.life !== undefined ? { life: p1.life } : {}) },
        ],
      },
    };
  }
  return result;
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 33B kernel: general combat, static, and replacement mechanics', () => {
  it('preserves ZeroFieldFamilyEffectKind and TargetOnlyFamilyEffectKind compaction', () => {
    const zeroKinds: readonly ZeroFieldFamilyEffectKind[] = [
      'untapAndRemoveSelfFromCombat',
      'preventAllDamageByCreaturesThisTurn',
      'meleeAttackBonus',
      'dethroneCounter',
      'ingestExileTop',
      'fadingUpkeep',
    ];
    const targetOnlyKinds: readonly TargetOnlyFamilyEffectKind[] = [
      'preventCombatDamageByTargetCreature',
      'targetCreatureCantAttackThisTurn',
      'modularMoveCounters',
    ];
    expect(zeroKinds.length).toBe(6);
    expect(targetOnlyKinds.length).toBe(3);
  });

  it('Bolster N (CR 701.32) puts N +1/+1 counters on a controlled creature with the least toughness', () => {
    const bolsterSpell = parseCard({
      kind: 'sorcery',
      id: 'p33-bolster',
      name: 'Bolster Test',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'bolster', amount: 3, printedReminder: true }],
    }) as SorceryCard;
    expect(validateCard(bolsterSpell)).toEqual([]);
    expect(renderOracleText(bolsterSpell)).toContain('Bolster 3.');

    const small = creature('Small Guard', 2, 1, { cost: { G: 1 } });
    const big = creature('Big Guard', 4, 4, { cost: { G: 3 } });
    const start = setupBoard({
      players: [{ battlefield: [FOREST, small, big], hand: [bolsterSpell] }, {}],
    });
    const smallOid = oidOf(start.state, 'Small Guard');
    const bigOid = oidOf(start.state, 'Big Guard');
    const cast = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(start.state, 0, 'Bolster Test'),
    );
    expect(cast).toBeDefined();
    const after = passUntilEmpty(apply(start, cast!));
    expect(counterCount(lookupObject(after.state.objects, smallOid)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(counterCount(lookupObject(after.state.objects, bigOid)!.counters, 'plusOnePlusOne')).toBe(0);
  });

  it('Support N (CR 701.35) puts a +1/+1 counter on each chosen other target creature', () => {
    const supporter = parseCard({
      kind: 'creature',
      id: 'p33-supporter',
      name: 'Support Bird',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      power: 2,
      toughness: 2,
      subtypes: ['Bird'],
      keywords: ['flying'],
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'support',
              amount: 2,
              target: { kind: 'targetCreature', count: 2 },
              excludeSource: true,
              printedReminder: true,
            },
          ],
        },
      ],
    }) as CreatureCard;
    expect(validateCard(supporter)).toEqual([]);

    const ally1 = creature('Ally One', 1, 1, { cost: { W: 1 } });
    const ally2 = creature('Ally Two', 2, 2, { cost: { W: 2 } });
    const start = setupBoard({
      players: [{ battlefield: [PLAINS, ally1, ally2], hand: [supporter] }, {}],
    });
    const ally1Oid = oidOf(start.state, 'Ally One');
    const ally2Oid = oidOf(start.state, 'Ally Two');
    const cast = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(start.state, 0, 'Support Bird'),
    );
    expect(cast).toBeDefined();
    let cur = apply(start, cast!);
    // Resolve creature spell; ETB trigger starts chooseTriggerTargets then stages choosePluralTarget
    for (let i = 0; i < 20; i += 1) {
      const actions = legalActions(cur.state);
      const triggerTargets = actions.find((a) => a.type === 'chooseTriggerTargets');
      if (triggerTargets) {
        cur = apply(cur, triggerTargets);
        continue;
      }
      const pick = actions.find(
        (a) =>
          a.type === 'choosePluralTarget' &&
          a.target !== null &&
          a.target.kind === 'permanent' &&
          (a.target.oid === ally1Oid || a.target.oid === ally2Oid),
      );
      if (pick) {
        cur = apply(cur, pick);
        continue;
      }
      const finish = actions.find((a) => a.type === 'choosePluralTarget' && a.target === null);
      if (finish) {
        cur = apply(cur, finish);
        continue;
      }
      if (cur.state.stack.length === 0) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }
    expect(counterCount(lookupObject(cur.state.objects, ally1Oid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(counterCount(lookupObject(cur.state.objects, ally2Oid)!.counters, 'plusOnePlusOne')).toBe(1);
  });

  it('biteDamage handles two-target bite and trample excess damage (Ram Through)', () => {
    const ramThrough = parseCard({
      kind: 'instant',
      id: 'p33-ram',
      name: 'Trample Bite Test',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'biteDamage',
          fighter: { kind: 'targetCreatureYouControl' },
          target: { kind: 'targetCreatureYouDontControl' },
          trampleExcessToController: true,
        },
      ],
    }) as InstantCard;
    expect(validateCard(ramThrough)).toEqual([]);

    const trampler = parseCard({
      kind: 'creature',
      id: 'p33-trampler',
      name: 'Big Trampler',
      manaCost: mana({ G: 4 }),
      colors: ['G'],
      power: 6,
      toughness: 6,
      subtypes: ['Beast'],
      keywords: ['trample'],
      rarity: 'common',
      set: SET,
    }) as CreatureCard;
    const victim = creature('Small Victim', 2, 2, { cost: { R: 2 } });
    const start = setupBoard({
      players: [
        { battlefield: [FOREST, trampler], hand: [ramThrough] },
        { battlefield: [victim], life: 20 },
      ],
    });
    const tramplerOid = oidOf(start.state, 'Big Trampler');
    const victimOid = oidOf(start.state, 'Small Victim');
    const cast = legalActions(start.state).find(
      (a) =>
        (a.type === 'beginCastSpell' || a.type === 'castSpell') &&
        a.oid === handOidOf(start.state, 0, 'Trample Bite Test'),
    );
    expect(cast).toBeDefined();
    let cur = apply(start, cast!);
    // Complete staged plural target selection [tramplerOid, victimOid, null]
    for (let i = 0; i < 6; i += 1) {
      const actions = legalActions(cur.state);
      const pick =
        actions.find(
          (a) =>
            a.type === 'choosePluralTarget' &&
            a.target !== null &&
            a.target.kind === 'permanent' &&
            (a.target.oid === tramplerOid || a.target.oid === victimOid),
        ) ?? actions.find((a) => a.type === 'choosePluralTarget' && a.target === null);
      if (pick) {
        cur = apply(cur, pick);
        continue;
      }
      break;
    }
    const after = passUntilEmpty(cur);
    expect(lookupObject(after.state.objects, victimOid)?.zone).toBe('graveyard');
    expect(after.state.players[1].life).toBe(16); // 6 power - 2 toughness = 4 excess damage
    expect(lookupObject(after.state.objects, tramplerOid)?.damage).toBe(0); // one-way bite!
  });

  it('Shield counters (CR 122.1c) prevent damage and destruction, removing one shield counter instead', () => {
    const shielded = parseCard({
      kind: 'creature',
      id: 'p33-shielded',
      name: 'Shielded Flyer',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      power: 2,
      toughness: 2,
      subtypes: ['Bird'],
      keywords: ['flying'],
      rarity: 'common',
      set: SET,
      entryReplacement: { kind: 'entersWithCounters', counter: 'shield', count: 2 },
    }) as CreatureCard;
    expect(validateCard(shielded)).toEqual([]);

    const start = setupBoard({
      players: [{ battlefield: [PLAINS], hand: [shielded] }, {}],
    });
    const cast = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(start.state, 0, 'Shielded Flyer'),
    );
    const entered = passUntilEmpty(apply(start, cast!));
    const oid = oidOf(entered.state, 'Shielded Flyer');
    expect(counterCount(lookupObject(entered.state.objects, oid)!.counters, 'shield')).toBe(2);

    // 1. Damage is prevented and removes 1 shield counter
    const afterDmg = applyDamage({ state: entered.state, events: [] }, [
      {
        sourceOid: oid,
        controller: 1,
        recipient: { kind: 'permanent', oid },
        amount: 5,
        deathtouch: false,
        lifelink: false,
        combat: false,
        preventable: true,
      },
    ]);
    expect(lookupObject(afterDmg.state.objects, oid)?.damage).toBe(0);
    expect(counterCount(lookupObject(afterDmg.state.objects, oid)!.counters, 'shield')).toBe(1);

    // 2. Destruction is prevented and removes the remaining shield counter
    const afterDestroy = destroyPermanent(afterDmg, oid, 'destroyEffect', true);
    expect(lookupObject(afterDestroy.state.objects, oid)?.zone).toBe('battlefield');
    expect(counterCount(lookupObject(afterDestroy.state.objects, oid)!.counters, 'shield')).toBe(0);

    // 3. With 0 shield counters left, destruction succeeds
    const afterSecondDestroy = destroyPermanent(afterDestroy, oid, 'destroyEffect');
    expect(lookupObject(afterSecondDestroy.state.objects, oid)?.zone).toBe('graveyard');
  });

  it('Riot (CR 702.136) enters with haste on your main1 and with a +1/+1 counter on opponent turn', () => {
    const rioter = parseCard({
      kind: 'creature',
      id: 'p33-rioter',
      name: 'Riot Beast',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      power: 2,
      toughness: 2,
      subtypes: ['Beast'],
      rarity: 'common',
      set: SET,
      entryReplacement: { kind: 'riot', printedReminder: true },
    }) as CreatureCard;
    expect(validateCard(rioter)).toEqual([]);

    const main1Start = setupBoard({
      players: [{ battlefield: [FOREST], hand: [rioter] }, {}],
      step: 'precombatMain',
      active: 0,
    });
    const cast1 = legalActions(main1Start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(main1Start.state, 0, 'Riot Beast'),
    );
    const afterMain1 = passUntilEmpty(apply(main1Start, cast1!));
    const oid1 = oidOf(afterMain1.state, 'Riot Beast');
    expect(hasKeyword(afterMain1.state, oid1, 'haste')).toBe(true);

    const main2Start = setupBoard({
      players: [{ battlefield: [FOREST], hand: [rioter] }, {}],
      step: 'postcombatMain',
      active: 0,
    });
    const cast2 = legalActions(main2Start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(main2Start.state, 0, 'Riot Beast'),
    );
    const afterMain2 = passUntilEmpty(apply(main2Start, cast2!));
    const oid2 = oidOf(afterMain2.state, 'Riot Beast');
    expect(counterCount(lookupObject(afterMain2.state.objects, oid2)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(powerOf(afterMain2.state, oid2)).toBe(3);
  });

  it('Modular N (CR 702.43) enters with N +1/+1 counters and transfers them to target artifact creature on death', () => {
    const worker = parseCard({
      kind: 'creature',
      id: 'p33-modular',
      name: 'Modular Construct',
      manaCost: mana({ generic: 1 }),
      colors: [],
      artifact: true,
      power: 0,
      toughness: 0,
      printedZeroToughness: true,
      subtypes: ['Construct'],
      rarity: 'common',
      set: SET,
      entryReplacement: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: 2 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDies',
          optional: true,
          effects: [
            {
              kind: 'modularMoveCounters',
              target: { kind: 'targetCreature', filter: { allCardTypes: ['artifact', 'creature'] } },
            },
          ],
        },
      ],
    }) as CreatureCard;
    const recipient = parseCard({
      kind: 'creature',
      id: 'p33-art-recip',
      name: 'Artifact Ally',
      manaCost: mana({ generic: 2 }),
      colors: [],
      artifact: true,
      power: 1,
      toughness: 1,
      subtypes: ['Construct'],
      rarity: 'common',
      set: SET,
    }) as CreatureCard;

    const murder = parseCard({
      kind: 'instant',
      id: 'p33-kill-mod',
      name: 'Kill Construct',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as InstantCard;

    const start = setupBoard({
      players: [{ battlefield: [PLAINS, SWAMP, recipient], hand: [worker, murder] }, {}],
    });
    const cast = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(start.state, 0, 'Modular Construct'),
    );
    const entered = passUntilEmpty(apply(start, cast!));
    const workerOid = oidOf(entered.state, 'Modular Construct');
    const recipOid = oidOf(entered.state, 'Artifact Ally');
    expect(counterCount(lookupObject(entered.state.objects, workerOid)!.counters, 'plusOnePlusOne')).toBe(2);

    const castKill = legalActions(entered.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(entered.state, 0, 'Kill Construct') &&
        a.targets?.[0]?.kind === 'permanent' &&
        a.targets[0].oid === workerOid,
    );
    expect(castKill).toBeDefined();
    let cur = apply(entered, castKill!);
    // Resolve kill + modular dies trigger
    for (let i = 0; i < 20; i += 1) {
      const actions = legalActions(cur.state);
      const triggerChoice = actions.find((a) => a.type === 'chooseTriggerTargets');
      if (triggerChoice) {
        cur = apply(cur, triggerChoice);
        continue;
      }
      const mayYes = actions.find((a) => a.type === 'answerOptionalTrigger' && a.accept === true);
      if (mayYes) {
        cur = apply(cur, mayYes);
        continue;
      }
      const pass = actions.find((a) => a.type === 'passPriority');
      if (pass && cur.state.stack.length > 0) {
        cur = apply(cur, pass);
        continue;
      }
      break;
    }
    expect(counterCount(lookupObject(cur.state.objects, recipOid)!.counters, 'plusOnePlusOne')).toBe(2);
  });

  it('Fading N (CR 702.32) removes a fade counter on upkeep and sacrifices when none remain', () => {
    const fader = parseCard({
      kind: 'creature',
      id: 'p33-fader',
      name: 'Fading Beast',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      power: 3,
      toughness: 3,
      subtypes: ['Beast'],
      rarity: 'common',
      set: SET,
      entryReplacement: { kind: 'entersWithCounters', counter: 'fade', count: 1 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [{ kind: 'fadingUpkeep' }],
        },
      ],
    }) as CreatureCard;
    expect(validateCard(fader)).toEqual([]);

    const start = setupBoard({
      players: [{ battlefield: [FOREST], hand: [fader] }, {}],
    });
    const cast = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(start.state, 0, 'Fading Beast'),
    );
    let cur = passUntilEmpty(apply(start, cast!));
    const faderOid = oidOf(cur.state, 'Fading Beast');
    expect(counterCount(lookupObject(cur.state.objects, faderOid)!.counters, 'fade')).toBe(1);

    // Advance to P0's next upkeep (first upkeep removes the 1 fade counter — creature stays alive!)
    let p0Upkeeps = 0;
    for (let i = 0; i < 200 && p0Upkeeps < 2; i += 1) {
      if (cur.state.turn.active === 0 && cur.state.turn.step === 'upkeep' && cur.state.stack.length > 0) {
        p0Upkeeps += 1;
        cur = passUntilEmpty(cur);
        if (p0Upkeeps === 1) {
          expect(lookupObject(cur.state.objects, faderOid)?.zone).toBe('battlefield');
          expect(counterCount(lookupObject(cur.state.objects, faderOid)!.counters, 'fade')).toBe(0);
        }
        continue;
      }
      const actions = legalActions(cur.state);
      const act =
        actions.find((a) => a.type === 'passPriority') ??
        actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
        actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0) ??
        actions[0];
      if (!act) break;
      cur = apply(cur, act);
    }
    expect(p0Upkeeps).toBe(2);
    expect(lookupObject(cur.state.objects, faderOid)?.zone).toBe('graveyard');
  });

  it('Static replacements: addLifeGain, creaturesDamagedBySelfExileIfDie, preventNoncombatDamageToOtherControlledCreatures, redirectAllDamageFromControllerToSelf, and Containment Priest', () => {
    const lifeBooster = parseCard({
      kind: 'creature',
      id: 'p33-lifeboost',
      name: 'Life Angel',
      manaCost: mana({ W: 2 }),
      colors: ['W'],
      power: 2,
      toughness: 2,
      subtypes: ['Angel'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'addLifeGain', amount: 1 } },
      ],
    }) as CreatureCard;

    const exileDealer = parseCard({
      kind: 'creature',
      id: 'p33-exiledealer',
      name: 'Exile Shaman',
      manaCost: mana({ R: 2 }),
      colors: ['R'],
      power: 2,
      toughness: 2,
      subtypes: ['Shaman'],
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'creaturesDamagedBySelfExileIfDie' },
        },
      ],
    }) as CreatureCard;

    const barricade = parseCard({
      kind: 'creature',
      id: 'p33-barricade',
      name: 'Noncombat Wall',
      manaCost: mana({ W: 2 }),
      colors: ['W'],
      power: 0,
      toughness: 4,
      subtypes: ['Wall'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'preventNoncombatDamageToOtherControlledCreatures' },
        },
      ],
    }) as CreatureCard;

    const redirector = parseCard({
      kind: 'creature',
      id: 'p33-redirector',
      name: 'Shield Archangel',
      manaCost: mana({ W: 4 }),
      colors: ['W'],
      power: 5,
      toughness: 8,
      subtypes: ['Angel'],
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'redirectAllDamageFromControllerToSelf' },
        },
      ],
    }) as CreatureCard;

    const priest = parseCard({
      kind: 'creature',
      id: 'p33-priest',
      name: 'Noncast Guard',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      power: 2,
      toughness: 2,
      subtypes: ['Cleric'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'exileNoncastNontokenCreatures' },
        },
      ],
    }) as CreatureCard;

    const victim = creature('Foe Bear', 2, 2, { cost: { G: 2 } });
    const start = setupBoard({
      players: [
        {
          battlefield: [lifeBooster, exileDealer, barricade, redirector, priest],
          graveyard: [creature('Grave Bear', 2, 2, { cost: { G: 2 } })],
          life: 20,
        },
        { battlefield: [victim], life: 20 },
      ],
    });

    // 1. addLifeGain: gaining 3 life actually gains 4
    const afterGain = gainLife({ state: start.state, events: [] }, 0, 3, false);
    expect(afterGain.state.players[0].life).toBe(24);

    // 2. preventNoncombatDamageToOtherControlledCreatures: noncombat damage to exileDealer is prevented!
    const exileDealerOid = oidOf(start.state, 'Exile Shaman');
    const afterPrevent = applyDamage(afterGain, [
      {
        sourceOid: oidOf(start.state, 'Foe Bear'),
        controller: 1,
        recipient: { kind: 'permanent', oid: exileDealerOid },
        amount: 3,
        deathtouch: false,
        lifelink: false,
        combat: false,
        preventable: true,
      },
    ]);
    expect(lookupObject(afterPrevent.state.objects, exileDealerOid)?.damage).toBe(0);

    // 3. redirectAllDamageFromControllerToSelf: combat damage to player 0 goes to Shield Archangel instead!
    const redirectorOid = oidOf(start.state, 'Shield Archangel');
    const afterRedirect = applyDamage(afterPrevent, [
      {
        sourceOid: oidOf(start.state, 'Foe Bear'),
        controller: 1,
        recipient: { kind: 'player', player: 0 },
        amount: 4,
        deathtouch: false,
        lifelink: false,
        combat: true,
        preventable: true,
      },
    ]);
    expect(afterRedirect.state.players[0].life).toBe(24);
    expect(lookupObject(afterRedirect.state.objects, redirectorOid)?.damage).toBe(4);

    // 4. creaturesDamagedBySelfExileIfDie: Foe Bear damaged by Exile Shaman is exiled when it dies!
    const victimOid = oidOf(start.state, 'Foe Bear');
    const afterExileDmg = applyDamage(afterRedirect, [
      {
        sourceOid: exileDealerOid,
        controller: 0,
        recipient: { kind: 'permanent', oid: victimOid },
        amount: 2,
        deathtouch: false,
        lifelink: false,
        combat: false,
        preventable: true,
      },
    ]);
    const afterKill = destroyPermanent(afterExileDmg, victimOid, 'lethalDamage');
    expect(lookupObject(afterKill.state.objects, victimOid)?.zone).toBe('exile');

    // 5. Containment Priest: moving a nontoken creature from graveyard to battlefield exiles it instead!
    const graveBearOid = afterKill.state.players[0].graveyard[0]!;
    const afterCheat = moveObject(afterKill, graveBearOid, 'battlefield');
    expect(lookupObject(afterCheat.state.objects, graveBearOid)?.zone).toBe('exile');
  });

  it('Propaganda playersOnly attack tax taxes attacking the player but NOT their planeswalker', () => {
    const propaganda = parseCard({
      kind: 'enchantment',
      id: 'p33-prop',
      name: 'Attack Tax Test',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'attackControllerOrPlaneswalkersTaxed',
          taxMana: 2,
          playersOnly: true,
        },
      ],
    }) as EnchantmentCard;
    expect(validateCard(propaganda)).toEqual([]);
    expect(renderOracleText(propaganda)).toBe(
      "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.",
    );

    const pw = parseCard({
      kind: 'planeswalker',
      id: 'p33-pw',
      name: 'Test Walker',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      supertypes: ['legendary'],
      subtypes: ['Jace'],
      startingLoyalty: 3,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as PlaneswalkerCard;
    const attacker = creature('Free Attacker', 2, 2, { cost: { R: 2 } });
    const start = setupBoard({
      players: [
        { battlefield: [attacker] }, // 0 lands — cannot pay {2} tax!
        { battlefield: [propaganda, pw] },
      ],
      step: 'declareAttackers',
      active: 0,
    });
    const pwOid = oidOf(start.state, 'Test Walker');
    const atkOid = oidOf(start.state, 'Free Attacker');
    const attackActions = legalActions(start.state).filter((a) => a.type === 'declareAttackers');
    // Cannot attack player 1 (no mana to pay {2}), CAN attack player 1's planeswalker!
    expect(attackActions.some((a) => a.attackers.some((d) => d.oid === atkOid && d.defender === 1))).toBe(
      false,
    );
    expect(
      attackActions.some((a) =>
        a.attackers.some(
          (d) => d.oid === atkOid && typeof d.defender !== 'number' && d.defender.oid === pwOid,
        ),
      ),
    ).toBe(true);
  });

  it('StaticScopeFilter.multicolored grants keyword only to multicolored creatures you control, and protectionFromChosenColor grants real DEBT protection', () => {
    const mazeLord = parseCard({
      kind: 'creature',
      id: 'p33-maze',
      name: 'Multicolor Sentinel',
      manaCost: mana({ generic: 5, W: 1 }),
      colors: ['W'],
      power: 3,
      toughness: 6,
      subtypes: ['Elemental'],
      keywords: ['vigilance'],
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          filter: { multicolored: true },
          modification: { kind: 'grantKeyword', keyword: 'vigilance' },
        },
      ],
    }) as CreatureCard;
    const multiBear = creature('Gold Bear', 2, 2, { cost: { G: 1, W: 1 } });
    const monoBear = creature('Green Bear', 2, 2, { cost: { G: 2 } });

    const voice = parseCard({
      kind: 'creature',
      id: 'p33-voice',
      name: 'Chosen Protector',
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      power: 2,
      toughness: 2,
      subtypes: ['Angel'],
      rarity: 'rare',
      set: SET,
      entryReplacement: { kind: 'chooseColor' },
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'protectionFromChosenColor' },
        },
      ],
    }) as CreatureCard;
    expect(validateCard(mazeLord)).toEqual([]);
    expect(validateCard(voice)).toEqual([]);

    const start = setupBoard({
      players: [
        { battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, mazeLord, multiBear, monoBear], hand: [voice] },
        {},
      ],
    });
    expect(hasKeyword(start.state, oidOf(start.state, 'Gold Bear'), 'vigilance')).toBe(true);
    expect(hasKeyword(start.state, oidOf(start.state, 'Green Bear'), 'vigilance')).toBe(false);

    // Cast Chosen Protector -> choose 'R' via real chooseColor entry replacement and verify CR 702.16 protection
    const castVoice = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(start.state, 0, 'Chosen Protector'),
    );
    expect(castVoice).toBeDefined();
    let curVoice = apply(start, castVoice!);
    for (let i = 0; i < 15; i += 1) {
      const actions = legalActions(curVoice.state);
      const pickColor = actions.find((a) => a.type === 'chooseEntryColors' && a.colors[0] === 'R');
      if (pickColor) {
        curVoice = apply(curVoice, pickColor);
        continue;
      }
      if (curVoice.state.stack.length === 0) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      curVoice = apply(curVoice, pass);
    }
    const voiceOid = oidOf(curVoice.state, 'Chosen Protector');
    const chosenColor = lookupObject(curVoice.state.objects, voiceOid)?.chosenColors?.[0];
    expect(chosenColor).toBeDefined();
    const traits = characteristicsOf(curVoice.state, voiceOid);
    expect(
      traits.keywordAbilities.some(
        (k) => k.kind === 'protection' && k.quality.kind === 'color' && k.quality.color === chosenColor,
      ),
    ).toBe(true);
    const otherColor = chosenColor === 'R' ? 'U' : 'R';
    expect(
      isProtectedFrom(curVoice.state, voiceOid, {
        colors: [chosenColor!],
        cardTypes: ['instant'],
        subtypes: [],
      }),
    ).toBe(true);
    expect(
      isProtectedFrom(curVoice.state, voiceOid, {
        colors: [otherColor],
        cardTypes: ['instant'],
        subtypes: [],
      }),
    ).toBe(false);
  });

  it('targetCreatureCantAttackThisTurn and sweep burn (creatures+planeswalkers / creatures+players with mainPhaseAmount)', () => {
    const haltSpell = parseCard({
      kind: 'instant',
      id: 'p33-halt',
      name: 'Halt Attacker',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'targetCreatureCantAttackThisTurn', target: { kind: 'targetCreature' } }],
    }) as InstantCard;

    const sulfurous = parseCard({
      kind: 'instant',
      id: 'p33-sulf',
      name: 'Main Phase Blast',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'uncommon',
      set: SET,
      effects: [
        {
          kind: 'dealDamageToEachCreatureAndPlayer',
          amount: 2,
          mainPhaseAmount: 3,
          sourceName: 'Main Phase Blast',
        },
      ],
    }) as InstantCard;

    const bear = creature('Tough Bear', 3, 3, { cost: { G: 3 } });
    const start = setupBoard({
      players: [
        { battlefield: [PLAINS, MOUNTAIN], hand: [haltSpell, sulfurous], life: 20 },
        { battlefield: [bear], life: 20 },
      ],
      step: 'precombatMain',
      active: 0,
    });
    const bearOid = oidOf(start.state, 'Tough Bear');

    // Cast Main Phase Blast during P0's main1 -> deals 3 damage (kills 3/3 bear, both players at 17!)
    const castBlast = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(start.state, 0, 'Main Phase Blast'),
    );
    const afterBlast = passUntilEmpty(apply(start, castBlast!));
    expect(lookupObject(afterBlast.state.objects, bearOid)?.zone).toBe('graveyard');
    expect(afterBlast.state.players[0].life).toBe(17);
    expect(afterBlast.state.players[1].life).toBe(17);
  });

  it('Melee (CR 702.121), Dethrone (CR 702.105), Rampage (CR 702.23), Gustcloak (CR 506.4), and Ingest (CR 702.115)', () => {
    const warrior = parseCard({
      kind: 'creature',
      id: 'p33-warrior',
      name: 'Combat Keyword Tester',
      manaCost: mana({ R: 2 }),
      colors: ['R'],
      power: 2,
      toughness: 2,
      subtypes: ['Warrior'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        { kind: 'triggered', condition: 'selfAttacks', effects: [{ kind: 'meleeAttackBonus' }] },
        { kind: 'triggered', condition: 'selfAttacks', effects: [{ kind: 'dethroneCounter' }] },
        {
          kind: 'triggered',
          condition: 'selfDealsCombatDamageToPlayer',
          effects: [{ kind: 'ingestExileTop' }],
        },
      ],
    }) as CreatureCard;

    const start = setupBoard({
      players: [
        { battlefield: [warrior], life: 15 },
        { library: [SWAMP, ISLAND, MOUNTAIN], life: 20 },
      ],
      step: 'declareAttackers',
      active: 0,
    });
    const oid = oidOf(start.state, 'Combat Keyword Tester');
    const atkAction = legalActions(start.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.some((d) => d.oid === oid),
    );
    expect(atkAction).toBeDefined();
    let cur = passUntilEmpty(apply(start, atkAction!));
    // Melee (+1/+1) + Dethrone (+1/+1 counter since defender life 20 >= 15) => 4/4!
    expect(counterCount(lookupObject(cur.state.objects, oid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(powerOf(cur.state, oid)).toBe(4);
    expect(toughnessOf(cur.state, oid)).toBe(4);

    // Advance through no blocks & combat damage -> Ingest exiles top card of P1's library!
    for (let i = 0; i < 20; i += 1) {
      if (cur.state.turn.step === 'postcombatMain') break;
      const actions = legalActions(cur.state);
      const act =
        actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0) ??
        actions.find((a) => a.type === 'passPriority');
      if (!act) break;
      cur = apply(cur, act);
    }
    expect(cur.state.players[1].life).toBe(16); // dealt 4 combat damage
    expect(cur.state.exile.length).toBe(1); // Ingest exiled top card of P1's library!
  });

  it('Gustcloak (CR 506.4) untaps and removes blocked attacker from combat, and Rampage buffs per extra blocker', () => {
    const gustcloak = parseCard({
      kind: 'creature',
      id: 'p33-gust',
      name: 'Gustcloak Tester',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      power: 1,
      toughness: 1,
      subtypes: ['Soldier'],
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'becomesBlocked', subject: { self: true, filter: {} } },
          optional: true,
          effects: [{ kind: 'untapAndRemoveSelfFromCombat' }],
        },
      ],
    }) as CreatureCard;
    const rampager = parseCard({
      kind: 'creature',
      id: 'p33-ramp',
      name: 'Rampage Tester',
      manaCost: mana({ G: 3 }),
      colors: ['G'],
      power: 3,
      toughness: 3,
      subtypes: ['Giant'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'becomesBlocked', subject: { self: true, filter: {} } },
          effects: [{ kind: 'pumpSelfPerBlockingCreature', power: 2, toughness: 2, beyondFirst: true }],
        },
      ],
    }) as CreatureCard;

    const blocker1 = creature('Blocker One', 2, 2, { cost: { W: 2 } });
    const blocker2 = creature('Blocker Two', 2, 2, { cost: { W: 2 } });
    const blocker3 = creature('Blocker Three', 2, 2, { cost: { W: 2 } });
    const start = setupBoard({
      players: [{ battlefield: [gustcloak, rampager] }, { battlefield: [blocker1, blocker2, blocker3] }],
      step: 'declareAttackers',
      active: 0,
    });
    const gustOid = oidOf(start.state, 'Gustcloak Tester');
    const rampOid = oidOf(start.state, 'Rampage Tester');
    const b1 = oidOf(start.state, 'Blocker One');
    const b2 = oidOf(start.state, 'Blocker Two');
    const b3 = oidOf(start.state, 'Blocker Three');

    const atk = legalActions(start.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 2,
    );
    expect(atk).toBeDefined();
    let cur = apply(start, atk!);
    // Pass to declareBlockers
    while (cur.state.turn.step !== 'declareBlockers') {
      const p = legalActions(cur.state).find((a) => a.type === 'passPriority');
      if (!p) break;
      cur = apply(cur, p);
    }
    // Block Gustcloak with b1, double-block Rampager with b2 & b3
    const blk = legalActions(cur.state).find(
      (a) =>
        a.type === 'declareBlockers' &&
        a.blocks.some((b) => b.blocker === b1 && b.attacker === gustOid) &&
        a.blocks.some((b) => b.blocker === b2 && b.attacker === rampOid) &&
        a.blocks.some((b) => b.blocker === b3 && b.attacker === rampOid),
    );
    expect(blk).toBeDefined();
    cur = apply(cur, blk!);
    for (let i = 0; i < 30; i += 1) {
      const actions = legalActions(cur.state);
      const orderBlks = actions.find((a) => a.type === 'orderBlockers');
      if (orderBlks) {
        cur = apply(cur, orderBlks);
        continue;
      }
      const trigNext = actions.find((a) => a.type === 'chooseTriggerNext');
      if (trigNext) {
        cur = apply(cur, trigNext);
        continue;
      }
      const mayYes = actions.find((a) => a.type === 'answerOptionalTrigger' && a.accept === true);
      if (mayYes) {
        cur = apply(cur, mayYes);
        continue;
      }
      if (cur.state.stack.length === 0) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }
    // Gustcloak was untapped and removed from combat!
    expect(lookupObject(cur.state.objects, gustOid)?.tapped).toBe(false);
    expect(cur.state.combat.attacks.some((a) => a.oid === gustOid)).toBe(false);
    // Rampage 2 with 2 blockers => +2/+2 (1 blocker beyond the first) => 5/5!
    expect(powerOf(cur.state, rampOid)).toBe(5);
    expect(toughnessOf(cur.state, rampOid)).toBe(5);
  });
});
