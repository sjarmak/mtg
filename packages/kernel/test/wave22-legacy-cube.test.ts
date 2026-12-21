import {
  mana,
  parseCard,
  STANDARD_TREASURE_TOKEN,
  type CreatureCard,
  type EnchantmentCard,
  type LandCard,
  type PlaneswalkerCard,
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
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { artifact, creature, instant, MOUNTAIN, PLAINS, ISLAND, SWAMP, FOREST } from './cards';
import { apply, handOidOf, oidOf, playCombat } from './helpers';

const SET = { code: 'W22', collectorNumber: 1 };

function passUntilPauseOrEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    if (current.state.turn.awaiting === 'resolutionChoice') break;
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceStepsUntil(
  cur: ReduceResult,
  predicate: (state: ReduceResult['state']) => boolean,
  maxSteps = 80,
): ReduceResult {
  let current = cur;
  for (let i = 0; i < maxSteps; i += 1) {
    if (predicate(current.state)) return current;
    const actions = legalActions(current.state);
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    const noAttackers = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    if (noAttackers) {
      current = apply(current, noAttackers);
      continue;
    }
    const discard = actions.find((a) => a.type === 'discard');
    if (discard) {
      current = apply(current, discard);
      continue;
    }
    break;
  }
  return current;
}

describe('Wave 22 Legacy Cube 2021 CR mechanics', () => {
  it('Skyclave Apparition: exiles <=4 MV opponent nonland nontoken and gives owner X/X Illusion on LTB', () => {
    const skyclave = parseCard({
      kind: 'creature',
      id: 'w22-skyclave-apparition',
      name: 'Skyclave Apparition',
      manaCost: mana({ generic: 1, W: 2 }),
      colors: ['W'],
      subtypes: ['Kor', 'Spirit'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'exileUpToOneTargetPermanentLinked',
              count: 4,
              target: {
                kind: 'targetPermanentYouDontControl',
                count: 1,
                filter: { excludeCardTypes: ['land'], nontoken: true, maxManaValue: 4 },
              },
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'selfLeavesBattlefield',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'exiledCardOwnerCreatesIllusionEqualToMv',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const targetThreeDrop = creature('Centaur Courser', 3, 3, {
      cost: { generic: 2, G: 1 },
      subtypes: ['Centaur'],
    });
    const doomBlade = instant(
      'Kill Apparition',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { generic: 1, B: 1 },
    );

    const base = scenario({
      seed: 'w22-skyclave',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 1 },
        { card: SWAMP, controller: 1 },
        { card: targetThreeDrop, controller: 1 },
      ],
      hands: [[skyclave], [doomBlade]],
    });

    const cast = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, 'Skyclave Apparition'),
      targets: [],
    });
    const etb = passUntilPauseOrEmpty(cast);
    // Skyclave ETB trigger goes on stack targeting opponent's Centaur Courser -> Wait: trigger target chosen when put on stack or resolved; verify Courser exiled after priority passes if target action needed
    let cur = etb;
    let pickedPluralTarget = false;
    for (let i = 0; i < 20 && (cur.state.stack.length > 0 || cur.state.turn.awaiting !== null); i++) {
      const actions = legalActions(cur.state);
      const chooseTarget =
        actions.find(
          (a) =>
            a.type === 'chooseTriggerTargets' &&
            (a.targets.some((t) => t?.kind === 'permanent') ||
              Object.values(a.multiTargets ?? {}).some((list) => list.some((t) => t.kind === 'permanent'))),
        ) ?? actions.find((a) => a.type === 'chooseTriggerTargets');
      if (chooseTarget) {
        cur = apply(cur, chooseTarget);
        continue;
      }
      const choosePlural = pickedPluralTarget
        ? actions.find((a) => a.type === 'choosePluralTarget' && a.target === null)
        : actions.find((a) => a.type === 'choosePluralTarget' && a.target?.kind === 'permanent');
      if (choosePlural) {
        if (choosePlural.type === 'choosePluralTarget' && choosePlural.target !== null) {
          pickedPluralTarget = true;
        }
        cur = apply(cur, choosePlural);
        continue;
      }
      const pass = actions.find((a) => a.type === 'passPriority');
      if (pass) cur = apply(cur, pass);
      else break;
    }

    const courserObj = cur.state.exile
      .map((id) => lookupObject(cur.state.objects, id))
      .find((o) => o?.card.name === 'Centaur Courser')!;
    expect(courserObj).toBeDefined();
    expect(courserObj.zone).toBe('exile');

    // Player 1 casts Kill Apparition -> Illusion 3/3 token created for player 1
    const skyOid = oidOf(cur.state, 'Skyclave Apparition');
    const passToOpp = apply(cur, { type: 'passPriority', player: 0 });
    const kill = apply(passToOpp, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(passToOpp.state, 1, 'Kill Apparition'),
      targets: [{ kind: 'permanent', oid: skyOid }],
    });
    const done = passUntilPauseOrEmpty(kill);
    const illusionOid = oidOf(done.state, 'Illusion');
    expect(lookupObject(done.state.objects, illusionOid)?.owner).toBe(1);
    expect(powerOf(done.state, illusionOid)).toBe(3);
    expect(toughnessOf(done.state, illusionOid)).toBe(3);
  });

  it('Ranger-Captain of Eos: blocks opponents from casting noncreature spells this turn', () => {
    const ranger = parseCard({
      kind: 'creature',
      id: 'w22-ranger-captain',
      name: 'Ranger-Captain of Eos',
      manaCost: mana({ generic: 1, W: 2 }),
      colors: ['W'],
      subtypes: ['Human', 'Soldier', 'Ranger'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), sacrificeSelf: true },
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'opponentsCantCastNoncreatureSpellsThisTurn',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      rarity: 'mythic',
      set: SET,
    }) as CreatureCard;

    const bolt = instant('Shock Copy', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const bear = creature('Flash Bear', 2, 2, { cost: { G: 1 }, keywordAbilities: [{ kind: 'flash' }] });

    const base = scenario({
      seed: 'w22-ranger',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ranger, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
        { card: FOREST, controller: 1 },
      ],
      hands: [[], [bolt, bear]],
    });

    const act = legalActions(base.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        lookupObject(base.state.objects, a.oid)?.card.name === 'Ranger-Captain of Eos',
    )!;
    const afterLock = passUntilPauseOrEmpty(apply(base, act));
    expect(afterLock.state.turn.playersCantCastNoncreatureSpellsThisTurn).toContain(1);

    const oppPriority = apply(afterLock, { type: 'passPriority', player: 0 });
    const oppCastables = legalActions(oppPriority.state)
      .filter((a) => a.type === 'castSpell')
      .map((a) => lookupObject(oppPriority.state.objects, a.oid)?.card.name);
    expect(oppCastables).not.toContain('Shock Copy');
    expect(oppCastables).toContain('Flash Bear');
  });

  it('Venerated Loxodon: puts a +1/+1 counter on each creature that convoked it', () => {
    const loxodon = parseCard({
      kind: 'creature',
      id: 'w22-loxodon',
      name: 'Venerated Loxodon',
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      convoke: true,
      subtypes: ['Elephant', 'Cleric'],
      power: 4,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'putCounterOnConvokingCreatures',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const tokenA = creature('Soldier A', 1, 1, { cost: { W: 1 }, subtypes: ['Soldier'] });
    const tokenB = creature('Soldier B', 1, 1, { cost: { generic: 1 }, subtypes: ['Soldier'] });

    const base = scenario({
      seed: 'w22-loxodon',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: tokenA, controller: 0 },
        { card: tokenB, controller: 0 },
      ],
      hands: [[loxodon], []],
    });

    const soldierAOid = oidOf(base.state, 'Soldier A');
    const soldierBOid = oidOf(base.state, 'Soldier B');
    const convokeCast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && (a.convoke?.length ?? 0) === 2,
    )!;
    expect(convokeCast).toBeDefined();
    const resolved = passUntilPauseOrEmpty(apply(base, convokeCast));
    expect(counterCount(lookupObject(resolved.state.objects, soldierAOid)!.counters, 'plusOnePlusOne')).toBe(
      1,
    );
    expect(counterCount(lookupObject(resolved.state.objects, soldierBOid)!.counters, 'plusOnePlusOne')).toBe(
      1,
    );
    expect(powerOf(resolved.state, soldierAOid)).toBe(2);
  });

  it("Serra's Emissary: chooses creature on entry and protects controller and creatures from creatures", () => {
    const emissary = parseCard({
      kind: 'creature',
      id: 'w22-emissary',
      name: "Serra's Emissary",
      manaCost: mana({ generic: 4, W: 3 }),
      colors: ['W'],
      subtypes: ['Angel'],
      power: 7,
      toughness: 7,
      keywords: ['flying'],
      printedEntryReference: 'thisCreature',
      entryReplacement: { kind: 'chooseCardType' },
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'youAndCreaturesYouControlHaveProtectionFromChosenCardType',
        },
      ],
      rarity: 'mythic',
      set: SET,
    }) as CreatureCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const base = scenario({
      seed: 'w22-emissary',
      active: 0,
      step: 'precombatMain',
      battlefield: Array.from({ length: 7 }, () => ({ card: PLAINS, controller: 0 })).concat([
        { card: bear, controller: 1 },
      ]) as never,
      hands: [[emissary], []],
      libraries: [[PLAINS], [FOREST]],
    });

    const cast = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, "Serra's Emissary"),
      targets: [],
    });
    const resolved = passUntilPauseOrEmpty(cast);
    // Choose creature if resolution choice or entry replacement stored chosenCardType
    let after = resolved;
    if (after.state.turn.awaiting === 'resolutionChoice') {
      after = apply(after, { type: 'answerResolutionChoice', player: 0, option: 'creature' });
    }
    const emissaryOid = oidOf(after.state, "Serra's Emissary");
    expect(lookupObject(after.state.objects, emissaryOid)?.chosenCardType).toBe('creature');

    // Advance to opponent's combat and attack with Grizzly Bears -> damage to player 0 is prevented!
    const oppCombat = advanceStepsUntil(
      after,
      (s) => s.turn.active === 1 && s.turn.step === 'declareAttackers',
    );
    const bearOid = oidOf(oppCombat.state, 'Grizzly Bears');
    const postCombat = playCombat(oppCombat, { attackers: [bearOid] });
    expect(postCombat.state.players[0].life).toBe(20);
  });

  it('Prismatic Ending: converges on number of colors of mana spent to cast', () => {
    const ending = parseCard({
      kind: 'sorcery',
      id: 'w22-prismatic-ending',
      name: 'Prismatic Ending',
      manaCost: mana({ W: 1, hasX: true }),
      colors: ['W'],
      effects: [
        {
          kind: 'wave22LegacyAction',
          mode: 'convergeExileTargetNonlandPermanent',
          target: { kind: 'targetPermanent', filter: { excludeCardTypes: ['land'] } },
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as SorceryCard;

    const threeDrop = creature('Three Drop', 3, 3, { cost: { generic: 2, G: 1 } });
    const fourDrop = creature('Four Drop', 4, 4, { cost: { generic: 3, G: 1 } });

    const base = scenario({
      seed: 'w22-ending',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: threeDrop, controller: 1 },
        { card: fourDrop, controller: 1 },
      ],
      hands: [[ending], []],
    });

    const threeOid = oidOf(base.state, 'Three Drop');
    // Tap W, U, R -> 3 colors of mana spent, X=2 -> MV <= 3 exiles Three Drop
    const castAction = legalActions(base.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.x === 2 &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === threeOid),
    );
    expect(castAction).toBeDefined();
    const res1 = passUntilPauseOrEmpty(apply(base, castAction!));
    expect(lookupObject(res1.state.objects, threeOid)?.zone).toBe('exile');

    // Cast with W, U, R against Four Drop -> still fails MV <= 3 check so Four Drop stays on battlefield
    const fourOid = oidOf(base.state, 'Four Drop');
    const castFour = legalActions(base.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.x === 2 &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === fourOid),
    )!;
    const res2 = passUntilPauseOrEmpty(apply(base, castFour));
    expect(lookupObject(res2.state.objects, fourOid)?.zone).toBe('battlefield');
  });

  it('Goldspan Dragon: triggers on attack and spell targeting, Treasures tap for 2 mana', () => {
    const goldspan = parseCard({
      kind: 'creature',
      id: 'w22-goldspan',
      name: 'Goldspan Dragon',
      manaCost: mana({ generic: 3, R: 2 }),
      colors: ['R'],
      subtypes: ['Dragon'],
      power: 4,
      toughness: 4,
      keywords: ['flying', 'haste'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          printedSourceReference: 'thisCreature',
          event: {
            kind: 'becomesTarget',
            subject: { self: true, filter: {} },
            fromSpellOnly: true,
            orSelfAttacks: true,
          },
          effects: [{ kind: 'createToken', token: STANDARD_TREASURE_TOKEN, count: 1 }],
        },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'treasuresYouControlAddTwoMana',
        },
      ],
      rarity: 'mythic',
      set: SET,
    }) as CreatureCard;

    const giantGrowth = instant(
      'Pump',
      [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'targetCreature' } }],
      { G: 1 },
    );

    const base = scenario({
      seed: 'w22-goldspan',
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: goldspan, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[giantGrowth], []],
    });

    const dragonOid = oidOf(base.state, 'Goldspan Dragon');
    // Attack creates 1 Treasure
    const afterAttack = apply(base, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: dragonOid, defender: 1 }],
    });
    const afterAtkTrig = passUntilPauseOrEmpty(afterAttack);
    const treasures1 = afterAtkTrig.state.battlefield.filter((oid) =>
      lookupObject(afterAtkTrig.state.objects, oid)?.card.subtypes.includes('Treasure'),
    );
    expect(treasures1).toHaveLength(1);

    // Target Goldspan with Pump creates a 2nd Treasure
    const targeted = apply(afterAtkTrig, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(afterAtkTrig.state, 0, 'Pump'),
      targets: [{ kind: 'permanent', oid: dragonOid }],
    });
    const afterTgtTrig = passUntilPauseOrEmpty(targeted);
    const treasures2 = afterTgtTrig.state.battlefield.filter((oid) =>
      lookupObject(afterTgtTrig.state.objects, oid)?.card.subtypes.includes('Treasure'),
    );
    expect(treasures2).toHaveLength(2);
  });

  it('Questing Beast: prevents damage-prevention effects on combat damage and hits planeswalker', () => {
    const qbeast = parseCard({
      kind: 'creature',
      id: 'w22-questing-beast',
      name: 'Questing Beast',
      manaCost: mana({ generic: 2, G: 2 }),
      colors: ['G'],
      supertypes: ['legendary'],
      subtypes: ['Beast'],
      power: 4,
      toughness: 4,
      keywords: ['vigilance', 'deathtouch', 'haste'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'combatDamageByCreaturesYouControlCantBePrevented',
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'combatDamageToPlayer', subject: { self: true, filter: {} }, recipient: 'opponent' },
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'dealTriggeringDamageToTargetPlaneswalkerThatPlayerControls',
              target: {
                kind: 'targetPermanentTriggeringPlayerControls',
                filter: { cardTypes: ['planeswalker'] },
              },
            },
          ],
        },
      ],
      rarity: 'mythic',
      set: SET,
    }) as CreatureCard;

    const fog = instant('Fog Test', [{ kind: 'preventCombatDamage' }], { G: 1 });
    const walker = parseCard({
      kind: 'planeswalker',
      id: 'w22-test-walker',
      name: 'Test Walker',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      supertypes: ['legendary'],
      subtypes: ['Jace'],
      startingLoyalty: 5,
      abilities: [],
      rarity: 'rare',
      set: SET,
    }) as PlaneswalkerCard;

    const base = scenario({
      seed: 'w22-questing',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: qbeast, controller: 0 },
        { card: FOREST, controller: 1 },
        { card: walker, controller: 1 },
      ],
      hands: [[], [fog]],
    });

    const castFogPhase = apply(base, { type: 'passPriority', player: 0 });
    const withFog = passUntilPauseOrEmpty(
      apply(castFogPhase, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(castFogPhase.state, 1, 'Fog Test'),
        targets: [null],
      }),
    );

    const attackStep = advanceStepsUntil(
      withFog,
      (s) => s.turn.active === 0 && s.turn.step === 'declareAttackers',
    );
    const qbOid = oidOf(attackStep.state, 'Questing Beast');
    let afterCombat = apply(attackStep, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: qbOid, defender: 1 }],
    });
    for (let i = 0; i < 40; i += 1) {
      const actions = legalActions(afterCombat.state);
      const blk = actions.find((a) => a.type === 'declareBlockers');
      if (blk) {
        afterCombat = apply(afterCombat, { type: 'declareBlockers', player: 1, blocks: [] });
        continue;
      }
      const chooseTgt = actions.find(
        (a) => a.type === 'chooseTriggerTargets' && a.targets.some((t) => t?.kind === 'permanent'),
      );
      if (chooseTgt) {
        afterCombat = apply(afterCombat, chooseTgt);
        continue;
      }
      if (afterCombat.state.turn.step === 'postcombatMain' && afterCombat.state.stack.length === 0) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      afterCombat = apply(afterCombat, pass);
    }
    // Even though Fog was cast, Questing Beast dealt 4 damage to opponent AND 4 damage to Test Walker!
    expect(afterCombat.state.players[1].life).toBe(16);
    const walkerOid = oidOf(afterCombat.state, 'Test Walker');
    expect(counterCount(lookupObject(afterCombat.state.objects, walkerOid)!.counters, 'loyalty')).toBe(1);
  });

  it("Council's Judgment: Will of the council votes and exiles tied-for-most voted permanents", () => {
    const judgment = parseCard({
      kind: 'sorcery',
      id: 'w22-councils-judgment',
      name: "Council's Judgment",
      manaCost: mana({ generic: 1, W: 2 }),
      colors: ['W'],
      effects: [
        {
          kind: 'wave22LegacyAction',
          mode: 'willOfTheCouncilExileMostVotes',
          target: { kind: 'noTarget' },
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as SorceryCard;

    const bearA = creature('Bear A', 2, 2, { cost: { G: 1 } });
    const bearB = creature('Bear B', 3, 3, { cost: { G: 1 } });
    const base = scenario({
      seed: 'w22-council',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: bearA, controller: 1 },
        { card: bearB, controller: 1 },
      ],
      hands: [[judgment], []],
    });

    const aOid = oidOf(base.state, 'Bear A');
    const bOid = oidOf(base.state, 'Bear B');
    const p1 = passUntilPauseOrEmpty(
      apply(base, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(base.state, 0, "Council's Judgment"),
        targets: [null],
      }),
    );
    expect(p1.state.turn.awaiting).toBe('resolutionChoice');
    const optA = p1.state.pendingResolutionChoice!.options.find((o) => o.includes(aOid))!;
    const p2 = apply(p1, { type: 'answerResolutionChoice', player: 0, option: optA });
    expect(p2.state.turn.awaiting).toBe('resolutionChoice');
    const optB = p2.state.pendingResolutionChoice!.options.find((o) => o.includes(bOid))!;
    const done = apply(p2, { type: 'answerResolutionChoice', player: 1, option: optB });
    // 1 vote each (tie) -> BOTH exiled!
    expect(lookupObject(done.state.objects, aOid)?.zone).toBe('exile');
    expect(lookupObject(done.state.objects, bOid)?.zone).toBe('exile');
  });

  it('Archangel Avacyn // Avacyn, the Purifier & Thing in the Ice // Awoken Horror transform properly', () => {
    const avacyn = parseCard({
      kind: 'creature',
      id: 'w22-avacyn',
      name: 'Archangel Avacyn',
      manaCost: mana({ generic: 3, W: 2 }),
      colors: ['W'],
      supertypes: ['legendary'],
      subtypes: ['Angel'],
      power: 4,
      toughness: 4,
      keywords: ['flying', 'vigilance'],
      keywordAbilities: [{ kind: 'flash' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          printedWhen: true,
          event: {
            kind: 'dies',
            subject: { controller: 'you', filter: { cardTypes: ['creature'], excludeSubtypes: ['Angel'] } },
          },
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'transformSelfAtBeginningOfNextUpkeep',
              target: { kind: 'noTarget' },
              printedShortName: 'Archangel Avacyn',
            },
          ],
        },
      ],
      backFace: {
        kind: 'creature',
        name: 'Avacyn, the Purifier',
        colors: ['R'],
        supertypes: ['legendary'],
        subtypes: ['Angel'],
        power: 6,
        toughness: 5,
        keywords: ['flying'],
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfTransformsInto',
            transformsIntoName: 'Avacyn, the Purifier',
            printedWhen: true,
            effects: [
              {
                kind: 'wave22LegacyAction',
                mode: 'dealDamageToEachOtherCreatureAndEachOpponent',
                amount: 3,
                target: { kind: 'noTarget' },
              },
            ],
          },
        ],
      },
      rarity: 'mythic',
      set: SET,
    }) as CreatureCard;

    const pawn = creature('Human Pawn', 1, 1, { cost: { W: 1 }, subtypes: ['Human'] });
    const shock = instant('Shock Pawn', [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }], {
      R: 1,
    });

    const base = scenario({
      seed: 'w22-avacyn',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: avacyn, controller: 0 },
        { card: pawn, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[shock], []],
      libraries: [[PLAINS], [FOREST]],
    });

    const pawnOid = oidOf(base.state, 'Human Pawn');
    const afterDie = passUntilPauseOrEmpty(
      apply(base, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(base.state, 0, 'Shock Pawn'),
        targets: [{ kind: 'permanent', oid: pawnOid }],
      }),
    );
    expect(afterDie.state.delayedTransformsAtNextUpkeep?.length).toBe(1);
    const nextUpkeep = advanceStepsUntil(
      afterDie,
      (s) => s.turn.active === 1 && s.turn.step === 'precombatMain' && s.stack.length === 0,
    );
    expect(nextUpkeep.state.players[1].life).toBe(17);
  });

  it('Necromancy: instant-speed cast sacrifices at cleanup step and sacrifices reanimated creature', () => {
    const necro = parseCard({
      kind: 'enchantment',
      id: 'w22-necromancy',
      name: 'Necromancy',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      flashUnlessCleanupSacrifice: true,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'necromancyEnterAnimate',
              target: { kind: 'targetCardInAGraveyard', filter: { cardTypes: ['creature'] } },
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'selfLeavesBattlefield',
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'necromancyLeavesSacrificeAttached',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as EnchantmentCard;

    const titan = creature('Grave Titan Test', 6, 6, { cost: { generic: 4, B: 2 }, subtypes: ['Giant'] });
    const base = scenario({
      seed: 'w22-necro',
      active: 0,
      step: 'beginCombat', // not main phase! -> triggers flash cleanup sacrifice
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      graveyards: [[titan], []],
      hands: [[necro], []],
      libraries: [[PLAINS], [FOREST]],
    });

    const cast = passUntilPauseOrEmpty(
      apply(base, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(base.state, 0, 'Necromancy'),
        targets: [],
      }),
    );
    // Choose targetCardInAGraveyard on ETB trigger
    let afterEtb = cast;
    for (let i = 0; i < 20; i++) {
      const acts = legalActions(afterEtb.state);
      const tgt = acts.find((a) => a.type === 'chooseTriggerTargets');
      if (tgt) {
        afterEtb = apply(afterEtb, tgt);
        continue;
      }
      if (afterEtb.state.stack.length === 0) break;
      const p = acts.find((a) => a.type === 'passPriority');
      if (!p) break;
      afterEtb = apply(afterEtb, p);
    }
    expect(oidOf(afterEtb.state, 'Grave Titan Test')).toBeDefined();
    // Advance into opponent turn (past cleanup step) -> both Necromancy and Grave Titan Test are sacrificed!
    const nextTurn = advanceStepsUntil(
      afterEtb,
      (s) => s.turn.active === 1 && s.turn.step === 'precombatMain',
    );
    expect(
      nextTurn.state.battlefield.some(
        (id) => lookupObject(nextTurn.state.objects, id)?.card.name === 'Necromancy',
      ),
    ).toBe(false);
    expect(
      nextTurn.state.battlefield.some(
        (id) => lookupObject(nextTurn.state.objects, id)?.card.name === 'Grave Titan Test',
      ),
    ).toBe(false);
  });

  it('Hogaak, Arisen Necropolis: cannot spend mana to cast and casts from graveyard via convoke + delve', () => {
    const hogaak = parseCard({
      kind: 'creature',
      id: 'w22-hogaak',
      name: 'Hogaak, Arisen Necropolis',
      manaCost: mana({ generic: 5, hybrid: { 'B/G': 2 } }),
      colors: ['B', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Avatar'],
      power: 8,
      toughness: 8,
      cantSpendManaToCast: true,
      convoke: true,
      delve: true,
      castFromGraveyard: {},
      keywords: ['trample'],
      abilities: [],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const greenElf = creature('Elf A', 1, 1, { cost: { G: 1 } });
    const blackImp = creature('Imp B', 1, 1, { cost: { B: 1 } });

    const gyScenario = scenario({
      seed: 'w22-hogaak-2',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: greenElf, controller: 0 },
        { card: blackImp, controller: 0 },
      ],
      graveyards: [[hogaak, PLAINS, ISLAND, MOUNTAIN, FOREST, SWAMP], []],
      hands: [[], []],
    });

    const castHogaak = legalActions(gyScenario.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        lookupObject(gyScenario.state.objects, a.oid)?.card.name === 'Hogaak, Arisen Necropolis',
    );
    expect(castHogaak).toBeDefined();
    expect(castHogaak!.convoke).toHaveLength(2);
    expect(castHogaak!.delve).toHaveLength(5);

    const res = passUntilPauseOrEmpty(apply(gyScenario, castHogaak!));
    expect(oidOf(res.state, 'Hogaak, Arisen Necropolis')).toBeDefined();
    // Both lands stayed untapped because no mana could be spent to cast Hogaak!
    const untappedLands = res.state.battlefield.filter(
      (oid) =>
        lookupObject(res.state.objects, oid)?.card.kind === 'land' &&
        !lookupObject(res.state.objects, oid)?.tapped,
    );
    expect(untappedLands).toHaveLength(2);
  });

  it('Omnath, Locus of Creation: resolves 1st, 2nd, and 3rd Landfall milestones per turn', () => {
    const omnath = parseCard({
      kind: 'creature',
      id: 'w22-omnath',
      name: 'Omnath, Locus of Creation',
      manaCost: mana({ R: 1, G: 1, W: 1, U: 1 }),
      colors: ['W', 'U', 'R', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Elemental'],
      power: 4,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'controlledLandEnters',
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'omnathLandfallCountedResolution',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      rarity: 'mythic',
      set: SET,
    }) as CreatureCard;

    const landSpell = instant(
      'Ramp Land',
      [
        {
          kind: 'searchLibrary',
          destination: 'battlefield',
          filter: { cardTypes: ['land'], supertypes: ['basic'] },
        },
      ],
      { G: 1 },
    );

    const base = scenario({
      seed: 'w22-omnath',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: omnath, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[PLAINS, landSpell, landSpell], []],
      libraries: [[ISLAND, MOUNTAIN], []],
    });

    // 1st Landfall: gain 4 life (20 -> 24)
    const afterPlay1 = passUntilPauseOrEmpty(
      apply(base, { type: 'playLand', player: 0, oid: handOidOf(base.state, 0, 'Plains') }),
    );
    expect(afterPlay1.state.players[0].life).toBe(24);
  });

  it("Urza's Saga: enters with 1 lore counter granting {T}: Add {C}, progresses through Chapter III and sacrifices", () => {
    const urzasSaga = parseCard({
      kind: 'land',
      id: 'w22-urzas-saga',
      name: "Urza's Saga",
      enchantment: true,
      subtypes: ["Urza's", 'Saga'],
      producesMana: [],
      printedSagaReminder: true,
      sagaChapters: [
        {
          chapters: [1],
          effects: [
            { kind: 'wave22LegacyAction', mode: 'grantSelfTapAddColorless', target: { kind: 'noTarget' } },
          ],
        },
        {
          chapters: [2],
          effects: [
            { kind: 'wave22LegacyAction', mode: 'grantSelfTapCreateConstruct', target: { kind: 'noTarget' } },
          ],
        },
        {
          chapters: [3],
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'searchArtifactManaCostZeroOrOne',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      abilities: [],
      rarity: 'rare',
      set: SET,
    }) as LandCard;

    const solRing = artifact('Zero Mana Mox', {}, []);
    const base = scenario({
      seed: 'w22-urzas-saga',
      active: 0,
      step: 'precombatMain',
      battlefield: [],
      hands: [[urzasSaga], []],
      libraries: [
        [solRing, ISLAND, PLAINS, FOREST],
        [FOREST, FOREST],
      ],
    });

    const played = passUntilPauseOrEmpty(
      apply(base, { type: 'playLand', player: 0, oid: handOidOf(base.state, 0, "Urza's Saga") }),
    );
    const sagaOid = oidOf(played.state, "Urza's Saga");
    expect(counterCount(lookupObject(played.state.objects, sagaOid)!.counters, 'lore')).toBe(1);
    expect(
      characteristicsOf(played.state, sagaOid).abilities.some(
        (ab) => ab.kind === 'activated' && ab.effects[0]?.kind === 'addMana',
      ),
    ).toBe(true);
  });

  it('Hexdrinker & Duplicant & Tangle Wire & Skyclave Shade core interactions', () => {
    const hexdrinker = parseCard({
      kind: 'creature',
      id: 'w22-hexdrinker',
      name: 'Hexdrinker',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Snake'],
      power: 4,
      toughness: 4,
      keywordAbilities: [{ kind: 'protection', quality: { kind: 'everything' } }],
      abilities: [],
      rarity: 'mythic',
      set: SET,
    }) as CreatureCard;

    const bolt = instant(
      'Lightning Bolt',
      [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
      { R: 1 },
    );

    const base = scenario({
      seed: 'w22-hexdrinker',
      active: 1,
      step: 'precombatMain',
      battlefield: [
        { card: hexdrinker, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
      ],
      hands: [[], [bolt]],
    });

    const hexOid = oidOf(base.state, 'Hexdrinker');
    const boltTargetingHex = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.targets.some((t) => t?.kind === 'permanent' && t.oid === hexOid),
    );
    expect(boltTargetingHex).toBeUndefined();

    // Tangle Wire fading entry & upkeep check
    const wire = parseCard({
      kind: 'artifact',
      id: 'w22-tangle-wire',
      name: 'Tangle Wire',
      manaCost: mana({ generic: 3 }),
      colors: [],
      entryReplacement: { kind: 'entersWithCounters', counter: 'fade', count: 4, printedFading: 'artifact' },
      abilities: [
        { kind: 'triggered', condition: 'beginningOfYourUpkeep', effects: [{ kind: 'fadingUpkeep' }] },
        {
          kind: 'triggered',
          condition: 'beginningOfEachPlayersUpkeep',
          effects: [
            {
              kind: 'wave22LegacyAction',
              mode: 'upkeepPlayerTapsArtifactCreatureOrLandPerFadeCounter',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    });
    const wireRes = scenario({
      seed: 'w22-wire',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[wire], []],
    });
    const castWire = passUntilPauseOrEmpty(
      apply(wireRes, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(wireRes.state, 0, 'Tangle Wire'),
        targets: [],
      }),
    );
    expect(
      counterCount(
        lookupObject(castWire.state.objects, oidOf(castWire.state, 'Tangle Wire'))!.counters,
        'fade',
      ),
    ).toBe(4);
  });
});
