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
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant, lands } from './cards';
import { apply, damageOn, handOidOf, inGraveyard, oidOf, oidsOf } from './helpers';

const SET = { code: 'W22', collectorNumber: 1 };

function bfLands(card: Card, count: number, controller: 0 | 1 = 0) {
  return lands(card, count).map((c) => ({ card: c, controller }));
}

function advanceToNextPlayerUpkeep(cur: ReduceResult, player: 0 | 1): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (
      current.state.turn.active === player &&
      current.state.turn.step === 'upkeep' &&
      (current.state.turn.awaiting === 'resolutionChoice' || current.state.stack.length > 0)
    ) {
      break;
    }
    if (current.state.turn.awaiting === 'resolutionChoice') break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    if (current.state.turn.awaiting === 'attackers') {
      const noAtk = legalActions(current.state).find((a) => a.type === 'declareAttackers');
      if (noAtk) {
        current = apply(current, noAtk);
        continue;
      }
    }
    break;
  }
  return current;
}

function passUntil(cur: ReduceResult, stopWhen: (state: ReduceResult['state']) => boolean): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (stopWhen(current.state)) break;
    if (current.state.turn.awaiting === 'entryTimestampOrder') {
      const orderOpt = legalActions(current.state)[0];
      if (!orderOpt) break;
      current = apply(current, orderOpt);
      continue;
    }
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    if (current.state.turn.awaiting === 'attackers') {
      const noAtk = legalActions(current.state).find((a) => a.type === 'declareAttackers');
      if (noAtk) {
        current = apply(current, noAtk);
        continue;
      }
    }
    break;
  }
  return current;
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  return passUntil(cur, (s) => s.stack.length === 0 && s.turn.awaiting === null);
}

function finishPluralTargets(cur: ReduceResult, picks: readonly ObjectId[]): ReduceResult {
  let current = cur;
  let pickIndex = 0;
  for (let i = 0; i < 20; i += 1) {
    if (current.state.turn.awaiting === 'pluralTargets') {
      const want = picks[pickIndex];
      const opt =
        want !== undefined
          ? legalActions(current.state).find(
              (a) =>
                a.type === 'choosePluralTarget' && a.target?.kind === 'permanent' && a.target.oid === want,
            )
          : undefined;
      if (opt) {
        pickIndex += 1;
        current = apply(current, opt);
        continue;
      }
      const finish = legalActions(current.state).find(
        (a) => a.type === 'choosePluralTarget' && a.target === null,
      );
      if (!finish) break;
      current = apply(current, finish);
      continue;
    }
    if (current.state.turn.awaiting === 'triggerTargets') {
      const want = picks[pickIndex];
      const actions = legalActions(current.state).filter((a) => a.type === 'chooseTriggerTargets');
      const direct =
        want !== undefined
          ? actions.find(
              (a) =>
                (a.targets[0]?.kind === 'permanent' && a.targets[0].oid === want) ||
                a.multiTargets?.[0]?.some((t) => t.kind === 'permanent' && t.oid === want),
            )
          : undefined;
      const opt = direct ?? actions[0];
      if (!opt) break;
      if (direct !== undefined) pickIndex += 1;
      current = apply(current, opt);
      continue;
    }
    break;
  }
  return current;
}

describe('Wave 22 Commander precon mechanics', () => {
  it('Dark Salvation: creates X Zombie tokens for target player and shrinks up to one creature per Zombie they control', () => {
    const darkSalvation = parseCard({
      kind: 'sorcery',
      id: 'w22-dark-salvation',
      name: 'Dark Salvation',
      manaCost: mana({ B: 1, hasX: true }),
      colors: ['B'],
      effects: [
        {
          kind: 'wave22CommanderAction',
          mode: 'targetPlayerCreateTokens',
          target: { kind: 'targetPlayer' },
          tokenPower: 2,
          tokenToughness: 2,
          tokenColor: 'B',
          tokenSubtypes: ['Zombie'],
        },
        {
          kind: 'wave22CommanderAction',
          mode: 'pumpCreaturePerReferencedPlayerSubtype',
          target: { kind: 'targetCreature', count: 1 },
          powerDelta: -1,
          toughnessDelta: -1,
          subtype: 'Zombie',
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as SorceryCard;

    const existingZombie = creature('Walker', 2, 2, { cost: { B: 1 }, subtypes: ['Zombie'] });
    const foeTitan = creature('Foe Titan', 3, 3, { cost: { G: 1 } });

    const base = scenario({
      seed: 'w22-dark-salvation',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        ...bfLands(SWAMP, 5),
        { card: existingZombie, controller: 0 },
        { card: foeTitan, controller: 1 },
      ],
      hands: [[darkSalvation], []],
    });

    const foeOid = oidOf(base.state, 'Foe Titan');
    const castAct = legalActions(base.state).find(
      (a) =>
        a.type === 'beginCastSpell' &&
        a.oid === handOidOf(base.state, 0, 'Dark Salvation') &&
        a.x === 2 &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 0,
    );
    expect(castAct).toBeDefined();
    let cur = apply(base, castAct!);
    cur = finishPluralTargets(cur, [foeOid]);
    cur = passUntilEmpty(cur);

    expect(oidsOf(cur.state, 'Zombie').length).toBe(2);
    expect(inGraveyard(cur.state, foeOid)).toBe(true);
  });

  it('Death Baron: buffs Skeletons and other Zombies you control +1/+1 with deathtouch', () => {
    const deathBaron = parseCard({
      kind: 'creature',
      id: 'w22-death-baron',
      name: 'Death Baron',
      manaCost: mana({ generic: 1, B: 2 }),
      colors: ['B'],
      subtypes: ['Zombie', 'Wizard'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'skeletonsAndOtherZombiesGetPlusOneAndDeathtouch',
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const myZombie = creature('Shambler', 2, 2, { cost: { B: 1 }, subtypes: ['Zombie'] });
    const mySkeleton = creature('Boneguard', 1, 1, { cost: { B: 1 }, subtypes: ['Skeleton'] });
    const foeZombie = creature('Foe Zombie', 2, 2, { cost: { B: 1 }, subtypes: ['Zombie'] });

    const base = scenario({
      seed: 'w22-death-baron',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: deathBaron, controller: 0 },
        { card: myZombie, controller: 0 },
        { card: mySkeleton, controller: 0 },
        { card: foeZombie, controller: 1 },
      ],
    });

    const baronOid = oidOf(base.state, 'Death Baron');
    const zombieOid = oidOf(base.state, 'Shambler');
    const skelOid = oidOf(base.state, 'Boneguard');
    const foeOid = oidOf(base.state, 'Foe Zombie');

    expect(powerOf(base.state, baronOid)).toBe(2);
    expect(hasKeyword(base.state, baronOid, 'deathtouch')).toBe(false);
    expect(powerOf(base.state, zombieOid)).toBe(3);
    expect(hasKeyword(base.state, zombieOid, 'deathtouch')).toBe(true);
    expect(powerOf(base.state, skelOid)).toBe(2);
    expect(hasKeyword(base.state, skelOid, 'deathtouch')).toBe(true);
    expect(powerOf(base.state, foeOid)).toBe(2);
    expect(hasKeyword(base.state, foeOid, 'deathtouch')).toBe(false);
  });

  it('Diregraf Colossus: enters with +1/+1 counters per Zombie in graveyard and makes tapped Zombie token on Zombie cast', () => {
    const colossus = parseCard({
      kind: 'creature',
      id: 'w22-diregraf-colossus',
      name: 'Diregraf Colossus',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      subtypes: ['Zombie', 'Giant'],
      power: 2,
      toughness: 2,
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'graveyardSubtypeCount', subtype: 'Zombie' },
      },
      printedEntryReference: 'thisCreature',
      abilities: [
        {
          kind: 'triggered',
          condition: 'youCastSpell',
          castSpellSubtype: 'Zombie',
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Zombie',
                power: 2,
                toughness: 2,
                colors: ['B'],
                subtypes: ['Zombie'],
                keywords: [],
                entersTapped: true,
              },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const deadZombie = creature('Dead Zombie', 1, 1, { cost: { B: 1 }, subtypes: ['Zombie'] });
    const cheapZombie = creature('Cheap Zombie', 1, 1, { cost: { B: 1 }, subtypes: ['Zombie'] });

    const base = scenario({
      seed: 'w22-diregraf',
      active: 0,
      step: 'precombatMain',
      battlefield: bfLands(SWAMP, 5),
      hands: [[colossus, cheapZombie], []],
      graveyards: [[deadZombie, deadZombie], []],
    });

    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, 'Diregraf Colossus'),
      targets: [],
    });
    cur = passUntilEmpty(cur);

    const colOid = oidOf(cur.state, 'Diregraf Colossus');
    expect(counterCount(lookupObject(cur.state.objects, colOid)!.counters, 'plusOnePlusOne')).toBe(2);

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Cheap Zombie'),
      targets: [],
    });
    cur = passUntilEmpty(cur);

    const tokens = oidsOf(cur.state, 'Zombie');
    expect(tokens.length).toBe(1);
    expect(lookupObject(cur.state.objects, tokens[0]!)!.tapped).toBe(true);
  });

  it('Empty the Laboratory: sacrifices X Zombies, reveals until X Zombie creature cards enter, puts rest on bottom', () => {
    const emptyLab = parseCard({
      kind: 'sorcery',
      id: 'w22-empty-lab',
      name: 'Empty the Laboratory',
      manaCost: mana({ U: 2, hasX: true }),
      colors: ['U'],
      effects: [
        {
          kind: 'wave22CommanderAction',
          mode: 'sacrificeSubtypeRevealSubtypeCreatures',
          target: { kind: 'noTarget' },
          subtype: 'Zombie',
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as SorceryCard;

    const sacTarget = creature('Fodder Zombie', 1, 1, { cost: { B: 1 }, subtypes: ['Zombie'] });
    const hitZombie = creature('Hit Zombie', 3, 3, { cost: { B: 1 }, subtypes: ['Zombie'] });

    const base = scenario({
      seed: 'w22-empty-lab',
      active: 0,
      step: 'precombatMain',
      battlefield: [...bfLands(ISLAND, 4), { card: sacTarget, controller: 0 }],
      hands: [[emptyLab], []],
      libraries: [[ISLAND, hitZombie, FOREST], [FOREST]],
    });

    const act = legalActions(base.state).find(
      (a) =>
        a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Empty the Laboratory') && a.x === 1,
    );
    expect(act).toBeDefined();
    const resolved = passUntilEmpty(apply(base, act!));

    expect(oidsOf(resolved.state, 'Hit Zombie').length).toBe(1);
    expect(resolved.state.players[0].library.length).toBe(2);
  });

  it('Forgotten Creation: discards whole hand on upkeep and draws that many cards when accepted', () => {
    const forgotten = parseCard({
      kind: 'creature',
      id: 'w22-forgotten',
      name: 'Forgotten Creation',
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      subtypes: ['Zombie', 'Horror'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'mayCostThenEffect',
              cost: { kind: 'discard', filter: 'hand' },
              reflexiveWord: 'If',
              outcome: { kind: 'drawEqualToHandDiscarded' },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const base = scenario({
      seed: 'w22-forgotten',
      active: 1,
      step: 'precombatMain',
      battlefield: [{ card: forgotten, controller: 0 }],
      hands: [[PLAINS, MOUNTAIN], []],
      libraries: [
        [FOREST, ISLAND, SWAMP],
        [FOREST, FOREST],
      ],
    });

    const atUpkeep = advanceToNextPlayerUpkeep(base, 0);
    const after = passUntilEmpty(atUpkeep);
    expect(after.state.players[0].hand.length).toBe(2);
    expect(after.state.players[0].graveyard.length).toBe(2);
  });

  it("Ghouls' Night Out: reanimates one creature per player under your control as black Zombies with decayed", () => {
    const ghouls = parseCard({
      kind: 'sorcery',
      id: 'w22-ghouls-night-out',
      name: "Ghouls' Night Out",
      manaCost: mana({ generic: 3, B: 2 }),
      colors: ['B'],
      effects: [
        {
          kind: 'wave22CommanderAction',
          mode: 'forEachPlayerChooseGraveyardCreaturePutUnderYourControlWithDecayed',
          target: { kind: 'noTarget' },
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as SorceryCard;

    const myDead = creature('My Angel', 3, 3, { cost: { W: 1 }, subtypes: ['Angel'] });
    const oppDead = creature('Opp Giant', 4, 4, { cost: { R: 1 }, subtypes: ['Giant'] });

    const base = scenario({
      seed: 'w22-ghouls',
      active: 0,
      step: 'precombatMain',
      battlefield: bfLands(SWAMP, 5),
      hands: [[ghouls], []],
      graveyards: [[myDead], [oppDead]],
    });

    const cast = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, "Ghouls' Night Out"),
      targets: [null],
    });
    const resolved = passUntilEmpty(cast);

    const angelOid = oidOf(resolved.state, 'My Angel');
    const giantOid = oidOf(resolved.state, 'Opp Giant');
    expect(lookupObject(resolved.state.objects, angelOid)?.controller).toBe(0);
    expect(lookupObject(resolved.state.objects, giantOid)?.controller).toBe(0);
    expect(hasKeywordAbility(resolved.state, angelOid, 'decayed')).toBe(true);
    expect(hasKeywordAbility(resolved.state, giantOid, 'decayed')).toBe(true);
  });

  it('Gorex, the Tombshell: exiles creature cards from graveyard to reduce cost by {2} each and returns one on attack', () => {
    const gorex = parseCard({
      kind: 'creature',
      id: 'w22-gorex',
      name: 'Gorex, the Tombshell',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 6, B: 2 }),
      colors: ['B'],
      subtypes: ['Zombie', 'Turtle'],
      power: 4,
      toughness: 4,
      additionalCost: {
        optionalExileFromGraveyardForManaReduction: {
          filter: { cardTypes: ['creature'] },
          reductionPerExiled: 2,
        },
      },
      keywords: ['deathtouch'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} }, orSelfDies: true },
          printedSourceReference: 'cardNameBeforeComma',
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'putRandomLinkedExileCardIntoOwnersHand',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const deadBear = creature('Grave Bear', 2, 2, { cost: { G: 1 } });

    const base = scenario({
      seed: 'w22-gorex',
      active: 0,
      step: 'precombatMain',
      battlefield: bfLands(SWAMP, 4),
      hands: [[gorex], []],
      graveyards: [[deadBear, deadBear], []],
    });

    const castReduced = legalActions(base.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(base.state, 0, 'Gorex, the Tombshell') &&
        (a.exiledFromGraveyard?.length ?? 0) === 2,
    );
    expect(castReduced).toBeDefined();
    let cur = passUntilEmpty(apply(base, castReduced!));
    const gorexOid = oidOf(cur.state, 'Gorex, the Tombshell');
    expect(lookupObject(cur.state.objects, gorexOid)?.linkedExile?.length).toBe(2);

    // Advance into combat and attack with Gorex on a subsequent turn
    cur = {
      ...cur,
      state: {
        ...cur.state,
        objects: {
          ...cur.state.objects,
          [gorexOid]: { ...lookupObject(cur.state.objects, gorexOid)!, summoningSick: false },
        },
      },
    };
    cur = passUntil(cur, (s) => s.turn.active === 0 && s.turn.awaiting === 'attackers');
    const atk = legalActions(cur.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.some((entry) => entry.oid === gorexOid),
    );
    expect(atk).toBeDefined();
    cur = passUntilEmpty(apply(cur, atk!));
    expect(
      cur.state.players[0].hand.some(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Grave Bear',
      ),
    ).toBe(true);
  });

  it('Prowling Geistcatcher: exiles sacrificed nontoken creatures, gains +1/+1 for sacrificed tokens, and returns exiled cards when it leaves', () => {
    const geistcatcher = parseCard({
      kind: 'creature',
      id: 'w22-geistcatcher',
      name: 'Prowling Geistcatcher',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      subtypes: ['Human', 'Rogue'],
      power: 2,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'sacrifices',
            subject: { controller: 'you', other: true, filter: { cardTypes: ['creature'] } },
          },
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'exileSacrificedTriggeringCreatureOrPutCounterIfToken',
              target: { kind: 'noTarget' },
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'selfLeavesBattlefield',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'returnLinkedExiledCardsToBattlefieldUnderYourControl',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const sacOutlet = parseCard({
      kind: 'creature',
      id: 'w22-sac-outlet',
      name: 'Viscera Feeder',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      subtypes: ['Zombie'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({}),
            tapSelf: false,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } },
          },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
      rarity: 'common',
      set: SET,
    }) as CreatureCard;

    const nontokenAlly = creature('Sac Ally', 2, 2, { cost: { B: 1 } });
    const bounce = instant('Unsummon', [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }], {
      U: 1,
    });

    const base = scenario({
      seed: 'w22-geistcatcher',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: geistcatcher, controller: 0 },
        { card: sacOutlet, controller: 0 },
        { card: nontokenAlly, controller: 0 },
      ],
      hands: [[bounce], []],
    });

    const allyOid = oidOf(base.state, 'Sac Ally');
    const catcherOid = oidOf(base.state, 'Prowling Geistcatcher');
    const sacAct = legalActions(base.state).find(
      (a) => a.type === 'activateAbility' && a.sacrifices?.includes(allyOid),
    );
    expect(sacAct).toBeDefined();
    let cur = passUntilEmpty(apply(base, sacAct!));
    expect(lookupObject(cur.state.objects, allyOid)?.zone).toBe('exile');

    const bounceAct = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(cur.state, 0, 'Unsummon') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === catcherOid,
    );
    expect(bounceAct).toBeDefined();
    cur = passUntilEmpty(apply(cur, bounceAct!));
    expect(lookupObject(cur.state.objects, allyOid)?.zone).toBe('battlefield');
  });

  it('Shadow Kin: mills 3 each player on upkeep and becomes a copy of an exiled milled creature while keeping its ability', () => {
    const shadowKin = parseCard({
      kind: 'creature',
      id: 'w22-shadow-kin',
      name: 'Shadow Kin',
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      subtypes: ['Shapeshifter'],
      power: 2,
      toughness: 2,
      keywordAbilities: [{ kind: 'flash' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'eachPlayerMillsMayExileCreatureBecomeCopyExceptSelfAbility',
              target: { kind: 'noTarget' },
              count: 3,
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const milledTitan = creature('Milled Titan', 6, 6, { cost: { G: 1 }, subtypes: ['Giant'] });

    const base = scenario({
      seed: 'w22-shadow-kin',
      active: 1,
      step: 'precombatMain',
      battlefield: [{ card: shadowKin, controller: 0 }],
      libraries: [
        [ISLAND, ISLAND, ISLAND, ISLAND],
        [FOREST, milledTitan, FOREST, FOREST],
      ],
    });

    const atUpkeep = advanceToNextPlayerUpkeep(base, 0);
    const cur = passUntil(atUpkeep, (s) => s.turn.awaiting === 'resolutionChoice');
    expect(cur.state.turn.awaiting).toBe('resolutionChoice');
    const copyChoice = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('copy:'),
    );
    expect(copyChoice).toBeDefined();
    const after = passUntilEmpty(apply(cur, copyChoice!));
    const kinOid = oidOf(after.state, 'Shadow Kin');
    expect(characteristicsOf(after.state, kinOid).name).toBe('Milled Titan');
    expect(powerOf(after.state, kinOid)).toBe(6);
    expect(toughnessOf(after.state, kinOid)).toBe(6);
  });

  it('Apex Altisaur & Temple Altisaur: ETB fight + Enrage fight + prevent all but 1 damage to other Dinosaurs', () => {
    const apex = parseCard({
      kind: 'creature',
      id: 'w22-apex-altisaur',
      name: 'Apex Altisaur',
      manaCost: mana({ generic: 7, G: 2 }),
      colors: ['G'],
      subtypes: ['Dinosaur'],
      power: 10,
      toughness: 10,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'selfFightsUpToOneTargetCreatureYouDontControl',
              target: { kind: 'targetCreatureYouDontControl', count: 1 },
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          printedAbilityWord: 'Enrage',
          printedSourceReference: 'thisCreature',
          event: { kind: 'damageReceived' },
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'selfFightsUpToOneTargetCreatureYouDontControl',
              target: { kind: 'targetCreatureYouDontControl', count: 1 },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const temple = parseCard({
      kind: 'creature',
      id: 'w22-temple-altisaur',
      name: 'Temple Altisaur',
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      subtypes: ['Dinosaur'],
      power: 3,
      toughness: 4,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'preventAllButOneDamageToOtherDinosaurs',
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const foeFirst = creature('Foe Brute', 4, 4, { cost: { G: 1 } });
    const foeSecond = creature('Foe Runner', 3, 3, { cost: { R: 1 } });

    const base = scenario({
      seed: 'w22-altisaurs',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        ...bfLands(FOREST, 9),
        { card: temple, controller: 0 },
        { card: foeFirst, controller: 1 },
        { card: foeSecond, controller: 1 },
      ],
      hands: [[apex], []],
    });

    const firstOid = oidOf(base.state, 'Foe Brute');
    const secondOid = oidOf(base.state, 'Foe Runner');

    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, 'Apex Altisaur'),
      targets: [],
    });
    cur = passUntil(
      cur,
      (s) => s.turn.awaiting === 'triggerTargets' || (s.stack.length === 0 && s.turn.awaiting === null),
    );
    // Resolve ETB fight targeting Foe Brute
    cur = finishPluralTargets(cur, [firstOid]);
    cur = passUntil(
      cur,
      (s) => s.turn.awaiting === 'triggerTargets' || (s.stack.length === 0 && s.turn.awaiting === null),
    );
    // Enrage fires after Apex takes 1 prevented damage from fighting Foe Brute
    cur = finishPluralTargets(cur, [secondOid]);
    cur = passUntilEmpty(cur);

    const apexOid = oidOf(cur.state, 'Apex Altisaur');
    expect(inGraveyard(cur.state, firstOid)).toBe(true);
    expect(inGraveyard(cur.state, secondOid)).toBe(true);
    // Both 4-power and 3-power fights prevented to 1 damage each
    expect(damageOn(cur.state, apexOid)).toBe(2);
  });

  it('Bronzebeak Foragers: exiles opponent nonland permanent until it leaves and {X}{W} bins exiled card of MV X to gain X life', () => {
    const foragers = parseCard({
      kind: 'creature',
      id: 'w22-foragers',
      name: 'Bronzebeak Foragers',
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      subtypes: ['Dinosaur'],
      power: 3,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'forEachOpponentExileUpToOneNonlandUntilSourceLeaves',
              target: { kind: 'targetNonlandPermanentOpponentControls', count: 1 },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ W: 1, hasX: true }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'putExiledWithSourceMvXIntoGraveyardAndGainLife',
              target: { kind: 'targetExiledCardWithSource' },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const foeBear = creature('Foe ThreeDrop', 3, 3, { cost: { generic: 2, G: 1 } });

    const base = scenario({
      seed: 'w22-foragers',
      active: 0,
      step: 'precombatMain',
      battlefield: [...bfLands(PLAINS, 8), { card: foeBear, controller: 1 }],
      hands: [[foragers], []],
    });

    const bearOid = oidOf(base.state, 'Foe ThreeDrop');
    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, 'Bronzebeak Foragers'),
      targets: [],
    });
    cur = passUntil(cur, (s) => s.turn.awaiting === 'triggerTargets' || s.stack.length === 0);
    cur = finishPluralTargets(cur, [bearOid]);
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, bearOid)?.zone).toBe('exile');

    const binAct = legalActions(cur.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.x === 3 &&
        a.targets[0]?.kind === 'card' &&
        a.targets[0].oid === bearOid,
    );
    expect(binAct).toBeDefined();
    cur = passUntilEmpty(apply(cur, binAct!));
    expect(inGraveyard(cur.state, bearOid)).toBe(true);
    expect(cur.state.players[0].life).toBe(23);
  });

  it("Dinosaur Egg, Earthshaker Dreadmaw, Progenitor's Icon, Rampaging Brontodon, Rhythm of the Wild, Topiary Stomper, Wayta", () => {
    const icon = parseCard({
      kind: 'artifact',
      id: 'w22-icon',
      name: "Progenitor's Icon",
      manaCost: mana({ generic: 3 }),
      colors: [],
      entryReplacement: { kind: 'chooseCreatureType' },
      printedEntryReference: 'thisArtifact',
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'nextSpellOfChosenTypeFlashThisTurn',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as ArtifactCard;

    const rhythm = parseCard({
      kind: 'enchantment',
      id: 'w22-rhythm',
      name: 'Rhythm of the Wild',
      manaCost: mana({ generic: 1, R: 1, G: 1 }),
      colors: ['R', 'G'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'nontokenCreaturesYouControlHaveRiot',
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as EnchantmentCard;

    const wayta = parseCard({
      kind: 'creature',
      id: 'w22-wayta',
      name: 'Wayta, Trainer Prodigy',
      supertypes: ['legendary'],
      manaCost: mana({ R: 1, G: 1, W: 1 }),
      colors: ['R', 'G', 'W'],
      subtypes: ['Human', 'Warrior'],
      power: 1,
      toughness: 5,
      keywords: ['haste'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2, G: 1 }), tapSelf: true, sacrificeSelf: false },
          costReduction: { amount: 2, ifTargetsTwoCreaturesYouControl: true },
          effects: [
            {
              kind: 'fight',
              fighter: { kind: 'targetCreatureYouControl' },
              target: { kind: 'targetCreature', distinct: true },
              printedNoReminder: true,
            },
          ],
        },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'controlledCreatureDamageTriggersAdditionalTime',
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const dreadmaw = parseCard({
      kind: 'creature',
      id: 'w22-dreadmaw',
      name: 'Earthshaker Dreadmaw',
      manaCost: mana({ generic: 4, G: 2 }),
      colors: ['G'],
      subtypes: ['Dinosaur'],
      power: 6,
      toughness: 6,
      keywords: ['trample'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'drawPerOtherControlledSubtype',
              target: { kind: 'noTarget' },
              subtype: 'Dinosaur',
            },
          ],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as CreatureCard;

    const stomper = parseCard({
      kind: 'creature',
      id: 'w22-stomper',
      name: 'Topiary Stomper',
      manaCost: mana({ generic: 1, G: 2 }),
      colors: ['G'],
      subtypes: ['Plant', 'Dinosaur'],
      power: 4,
      toughness: 4,
      keywords: ['vigilance'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantAttackOrBlock' },
          enabledWhile: {
            kind: 'countComparison',
            comparison: 'LT',
            threshold: 7,
            count: {
              kind: 'filteredCount',
              zone: 'battlefield',
              whose: 'you',
              filter: { cardTypes: ['land'] },
            },
          },
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const brontodon = parseCard({
      kind: 'creature',
      id: 'w22-brontodon',
      name: 'Rampaging Brontodon',
      manaCost: mana({ generic: 5, G: 2 }),
      colors: ['G'],
      subtypes: ['Dinosaur'],
      power: 7,
      toughness: 7,
      keywords: ['trample'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'pumpSelfPerControlledLand',
              target: { kind: 'noTarget' },
              powerDelta: 1,
              toughnessDelta: 1,
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const egg = parseCard({
      kind: 'creature',
      id: 'w22-egg',
      name: 'Dinosaur Egg',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Dinosaur', 'Egg'],
      power: 0,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDies',
          optional: true,
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave22CommanderAction',
              mode: 'mayDiscoverSelfToughness',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const enrageBear = parseCard({
      kind: 'creature',
      id: 'w22-enrage-counter',
      name: 'Enrage Helper',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      subtypes: ['Dinosaur'],
      power: 2,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          printedAbilityWord: 'Enrage',
          printedSourceReference: 'thisCreature',
          event: { kind: 'damageReceived' },
          effects: [
            {
              kind: 'putCounters',
              counter: 'plusOnePlusOne',
              count: 1,
              target: { kind: 'selfCreature' },
            },
          ],
        },
      ],
      rarity: 'common',
      set: SET,
    }) as CreatureCard;

    const flashDino = creature('Flash Dino', 2, 2, { subtypes: ['Dinosaur'], cost: { G: 1 } });

    // 1) Topiary Stomper gated at 6 lands, enabled at 7 lands; Wayta fights + doubles Enrage; Dreadmaw draws 1
    const base = scenario({
      seed: 'w22-dino-suite',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        ...bfLands(FOREST, 7),
        { card: rhythm, controller: 0 },
        { card: wayta, controller: 0 },
        { card: stomper, controller: 0 },
        { card: enrageBear, controller: 0 },
      ],
      hands: [[dreadmaw], []],
      libraries: [[FOREST, FOREST], [FOREST]],
    });

    const waytaOid = oidOf(base.state, 'Wayta, Trainer Prodigy');
    const enrageOid = oidOf(base.state, 'Enrage Helper');
    const stomperOid = oidOf(base.state, 'Topiary Stomper');

    // Wayta fights Wayta vs Enrage Helper for reduced cost {G}
    const waytaAct = legalActions(base.state).find((a) => a.type === 'activateAbility' && a.oid === waytaOid);
    expect(waytaAct).toBeDefined();
    let cur = finishPluralTargets(apply(base, waytaAct!), [waytaOid, enrageOid]);
    cur = passUntilEmpty(cur);
    // Wayta doubled Enrage Helper's trigger -> 2 +1/+1 counters
    expect(counterCount(lookupObject(cur.state.objects, enrageOid)!.counters, 'plusOnePlusOne')).toBe(2);

    // Cast Earthshaker Dreadmaw -> enters with riot (+1/+1 or haste) and draws 2 cards (Stomper + Enrage Helper)
    cur = passUntilEmpty(
      apply(cur, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cur.state, 0, 'Earthshaker Dreadmaw'),
        targets: [],
      }),
    );
    expect(cur.state.players[0].hand.length).toBe(2);

    // Stomper can attack at 7 lands
    cur = passUntil(cur, (s) => s.turn.active === 0 && s.turn.awaiting === 'attackers');
    const atkStomper = legalActions(cur.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.some((entry) => entry.oid === stomperOid),
    );
    expect(atkStomper).toBeDefined();

    // 2) Rampaging Brontodon attack trigger + Progenitor's Icon flash on opponent's turn + Dinosaur Egg dies discover
    const iconBase = scenario({
      seed: 'w22-icon-egg-brontodon',
      active: 0,
      step: 'precombatMain',
      battlefield: [...bfLands(FOREST, 8), { card: brontodon, controller: 0 }],
      hands: [[icon, flashDino], []],
      libraries: [[FOREST, FOREST], [FOREST]],
    });
    const brontoOid = oidOf(iconBase.state, 'Rampaging Brontodon');
    let afterIcon = passUntil(
      apply(iconBase, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(iconBase.state, 0, "Progenitor's Icon"),
        targets: [],
      }),
      (s) => s.turn.awaiting === 'entryCreatureType' || (s.stack.length === 0 && s.turn.awaiting === null),
    );
    const pickDino = legalActions(afterIcon.state).find(
      (a) => a.type === 'chooseEntryCreatureType' && a.creatureType === 'Dinosaur',
    );
    expect(pickDino).toBeDefined();
    afterIcon = passUntilEmpty(apply(afterIcon, pickDino!));
    const iconOid = oidOf(afterIcon.state, "Progenitor's Icon");
    const actIcon = legalActions(afterIcon.state).find(
      (a) => a.type === 'activateAbility' && a.oid === iconOid,
    );
    expect(actIcon).toBeDefined();
    afterIcon = passUntilEmpty(apply(afterIcon, actIcon!));
    expect(afterIcon.state.turn.nextChosenTypeFlashPermissions?.length).toBe(1);

    // Attack with Brontodon -> +7/+7 until end of turn, and verify Flash Dino is castable in declareAttackers (instant timing)
    afterIcon = passUntil(afterIcon, (s) => s.turn.active === 0 && s.turn.awaiting === 'attackers');
    const atkBronto = legalActions(afterIcon.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.some((entry) => entry.oid === brontoOid),
    );
    expect(atkBronto).toBeDefined();
    afterIcon = apply(afterIcon, atkBronto!);
    expect(
      legalActions(afterIcon.state).some(
        (a) => a.type === 'castSpell' && a.oid === handOidOf(afterIcon.state, 0, 'Flash Dino'),
      ),
    ).toBe(true);
    afterIcon = passUntilEmpty(afterIcon);
    expect(powerOf(afterIcon.state, brontoOid)).toBe(15);

    // Dinosaur Egg trigger schema smoke check on battlefield -> destroyed
    const eggBase = scenario({
      seed: 'w22-egg-discover',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: egg, controller: 0 },
      ],
      hands: [
        [
          instant('Bolt Egg', [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } }], {
            B: 1,
          }),
        ],
        [],
      ],
      libraries: [[FOREST, creature('Discovered Dino', 2, 2, { cost: { generic: 2 } })], [FOREST]],
    });
    const eggOid = oidOf(eggBase.state, 'Dinosaur Egg');
    let afterBolt = passUntilEmpty(
      apply(eggBase, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(eggBase.state, 0, 'Bolt Egg'),
        targets: [{ kind: 'permanent', oid: eggOid }],
      }),
    );
    if (afterBolt.state.turn.awaiting === 'optionalTrigger') {
      const acceptOpt = legalActions(afterBolt.state).find(
        (a) => a.type === 'answerOptionalTrigger' && a.accept === true,
      );
      expect(acceptOpt).toBeDefined();
      afterBolt = passUntilEmpty(apply(afterBolt, acceptOpt!));
    }
    if (afterBolt.state.turn.awaiting === 'freeCast') {
      const decline = legalActions(afterBolt.state).find((a) => a.type === 'declineFreeCast');
      expect(decline).toBeDefined();
      afterBolt = passUntilEmpty(apply(afterBolt, decline!));
    }
    expect(inGraveyard(afterBolt.state, eggOid)).toBe(true);
    expect(afterBolt.state.players[0].hand.length).toBe(1);
  });
});
