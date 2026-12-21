import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  getObject,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  spellCardByOid,
  toughnessOf,
  validateAction,
  type GameState,
} from '@mtg/kernel';
import { agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';
import { describe, expect, it } from 'vitest';
import { PLAINS, SWAMP, creature, instant } from './cards';
import { handOidOf, oidOf } from './helpers';

function step(state: GameState, action: Parameters<typeof reduce>[1]): GameState {
  return reduce(state, action).state;
}

function passPriority(state: GameState): GameState {
  const decision = pendingDecision(state);
  if (decision?.kind !== 'priority') throw new Error(`expected priority, got ${decision?.kind ?? 'none'}`);
  return reduce(state, { type: 'passPriority', player: decision.player }).state;
}

function resolveAll(state: GameState): GameState {
  let current = state;
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = pendingDecision(current);
    if (decision === null || (current.stack.length === 0 && decision.kind === 'priority')) return current;
    if (decision.kind !== 'priority') {
      throw new Error(`unexpected decision ${decision.kind} while resolving stack`);
    }
    current = passPriority(current);
  }
  throw new Error('stack did not resolve');
}

function neverReturn(): Card {
  return parseCard({
    id: 'akh-212-never-return',
    name: 'Never // Return',
    rarity: 'rare',
    set: { code: 'AKH', collectorNumber: 212 },
    colors: ['B'],
    kind: 'sorcery',
    manaCost: mana({ generic: 4, B: 3 }),
    splitSpell: {
      aftermath: true,
      faces: [
        {
          name: 'Never',
          kind: 'sorcery',
          colors: ['B'],
          manaCost: mana({ generic: 1, B: 2 }),
          effects: [
            {
              kind: 'destroyPermanent',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['creature', 'planeswalker'] } },
            },
          ],
        },
        {
          name: 'Return',
          kind: 'sorcery',
          colors: ['B'],
          manaCost: mana({ generic: 3, B: 1 }),
          effects: [
            { kind: 'exileTarget', target: { kind: 'targetCardInAGraveyard' } },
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
              },
            },
          ],
        },
      ],
    },
  });
}

function korDuelist(): Card {
  return parseCard({
    id: 'zen-19-kor-duelist',
    name: 'Kor Duelist',
    rarity: 'uncommon',
    set: { code: 'ZEN', collectorNumber: 19 },
    colors: ['W'],
    kind: 'creature',
    subtypes: ['Kor', 'Soldier'],
    manaCost: mana({ W: 1 }),
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        enabledWhile: { kind: 'selfIsEquipped' },
        printedReminder: true,
        modification: { kind: 'grantKeyword', keyword: 'doubleStrike' },
      },
    ],
  });
}

function adventuringGear(): Card {
  return parseCard({
    id: 'zen-197-adventuring-gear',
    name: 'Adventuring Gear',
    rarity: 'common',
    set: { code: 'ZEN', collectorNumber: 197 },
    colors: [],
    kind: 'artifact',
    subtypes: ['Equipment'],
    manaCost: mana({ generic: 1 }),
    abilities: [
      {
        kind: 'triggered',
        condition: 'controlledLandEnters',
        effects: [
          { kind: 'pumpUntilEndOfTurn', power: 2, toughness: 2, target: { kind: 'equippedCreature' } },
        ],
      },
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
        effects: [],
        attach: { modifications: [], printedReminder: true },
      },
    ],
  });
}

function armamentMaster(): Card {
  return parseCard({
    id: 'zen-1-armament-master',
    name: 'Armament Master',
    rarity: 'rare',
    set: { code: 'ZEN', collectorNumber: 1 },
    colors: ['W'],
    kind: 'creature',
    subtypes: ['Kor', 'Soldier'],
    manaCost: mana({ W: 2 }),
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'static',
        scope: 'otherCreaturesYouControl',
        subtype: 'Kor',
        modification: {
          kind: 'statBonusPer',
          power: 2,
          toughness: 2,
          each: { kind: 'sourceAttachments', attachment: 'Equipment' },
        },
      },
    ],
  });
}

function windborneCharge(): Card {
  return parseCard({
    id: 'zen-38-windborne-charge',
    name: 'Windborne Charge',
    rarity: 'uncommon',
    set: { code: 'ZEN', collectorNumber: 38 },
    colors: ['W'],
    kind: 'sorcery',
    manaCost: mana({ generic: 2, W: 2 }),
    effects: [
      {
        kind: 'pumpUntilEndOfTurn',
        power: 2,
        toughness: 2,
        keyword: 'flying',
        target: { kind: 'targetCreatureYouControl', count: 2, minimum: 2 },
      },
    ],
  });
}

function plainEquipment(id: string, name: string): Card {
  return parseCard({
    id,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors: [],
    kind: 'artifact',
    subtypes: ['Equipment'],
    manaCost: mana({ generic: 1 }),
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
        effects: [],
        attach: { modifications: [{ kind: 'statBonus', power: 1, toughness: 0 }] },
      },
    ],
  });
}

function plainAura(): Card {
  return parseCard({
    id: 'tst-aura',
    name: 'Test Aura',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 2 },
    colors: ['W'],
    kind: 'enchantment',
    subtypes: ['Aura'],
    manaCost: mana({ W: 1 }),
    aura: {
      enchant: 'creature',
      modifications: [{ kind: 'statBonus', power: 0, toughness: 1 }],
    },
  });
}

function korAlly(name = 'Kor Scout'): Card {
  return parseCard({
    id: `tst-${name.toLowerCase().replace(/\s+/gu, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 3 },
    colors: ['W'],
    kind: 'creature',
    subtypes: ['Kor'],
    manaCost: mana({ W: 1 }),
    power: 1,
    toughness: 1,
  });
}

describe('wave 15b Aftermath & ZEN Kor Armory mechanics', () => {
  it('renders exact Oracle text for Never // Return and all 4 Kor Armory cards', () => {
    expect(renderOracleText(neverReturn())).toBe(
      [
        'Destroy target creature or planeswalker.',
        '//',
        'Aftermath (Cast this spell only from your graveyard. Then exile it.)',
        'Exile target card from a graveyard. Create a 2/2 black Zombie creature token.',
      ].join('\n'),
    );
    expect(renderOracleText(korDuelist())).toBe(
      'As long as this creature is equipped, it has double strike. (It deals both first-strike and regular combat damage.)',
    );
    expect(renderOracleText(adventuringGear())).toBe(
      'Landfall — Whenever a land you control enters, equipped creature gets +2/+2 until end of turn.\nEquip {1} ({1}: Attach to target creature you control. Equip only as a sorcery.)',
    );
    expect(renderOracleText(armamentMaster())).toBe(
      'Other Kor creatures you control get +2/+2 for each Equipment attached to this creature.',
    );
    expect(renderOracleText(windborneCharge())).toBe(
      'Two target creatures you control each get +2/+2 and gain flying until end of turn.',
    );
  });

  it('casts Never from hand to destroy a creature, then casts Return from graveyard to exile a card, create a 2/2 Zombie, and exile itself', () => {
    const split = neverReturn();
    const prey = creature('Target Bear', 2, 2);
    let { state } = scenario({
      hands: [[split], []],
      libraries: [[SWAMP], [PLAINS]],
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: prey, controller: 1 },
      ],
    });
    const splitOid = handOidOf(state, 0, 'Never // Return');
    const preyOid = oidOf(state, 'Target Bear');

    const handCasts = legalActions(state).filter((a) => a.type === 'castSpell' && a.oid === splitOid);
    expect(handCasts.map((a) => Reflect.get(a, 'splitFace'))).toEqual([0]);

    const illegalFromHand = {
      type: 'castSpell',
      player: 0,
      oid: splitOid,
      splitFace: 1,
      targets: [{ kind: 'card', oid: preyOid }, null],
    } as const;
    expect(validateAction(state, illegalFromHand)).toMatch(/cannot be cast from this zone/);

    state = step(state, handCasts[0]!);
    expect(spellCardByOid(state, splitOid)).toMatchObject({ name: 'Never', kind: 'sorcery' });
    state = resolveAll(state);

    expect(getObject(state, preyOid).zone).toBe('graveyard');
    expect(getObject(state, splitOid).zone).toBe('graveyard');

    const gyCasts = legalActions(state).filter((a) => a.type === 'castSpell' && a.oid === splitOid);
    expect(gyCasts.length).toBeGreaterThan(0);
    expect(gyCasts.every((a) => Reflect.get(a, 'splitFace') === 1)).toBe(true);

    const exilePreyCast = gyCasts.find(
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'card' && a.targets[0].oid === preyOid,
    );
    expect(exilePreyCast).toBeDefined();

    state = step(state, exilePreyCast!);
    expect(spellCardByOid(state, splitOid)).toMatchObject({ name: 'Return', kind: 'sorcery' });
    state = resolveAll(state);

    expect(getObject(state, preyOid).zone).toBe('exile');
    expect(getObject(state, splitOid).zone).toBe('exile');
    const zombie = state.battlefield.find((oid) => getObject(state, oid).card.name === 'Zombie');
    expect(zombie).toBeDefined();
    expect(powerOf(state, zombie!)).toBe(2);
    expect(toughnessOf(state, zombie!)).toBe(2);
  });

  it('grants Kor Duelist double strike only while an Equipment is attached (not an Aura) and removes it when unequipped', () => {
    const duelist = korDuelist();
    const sword = plainEquipment('tst-sword', 'Short Sword');
    const aura = plainAura();
    const ally = korAlly();
    let { state } = scenario({
      hands: [[aura], []],
      libraries: [[PLAINS], [PLAINS]],
      battlefield: [
        { card: duelist, controller: 0 },
        { card: ally, controller: 0 },
        { card: sword, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const duelistOid = oidOf(state, 'Kor Duelist');
    const allyOid = oidOf(state, 'Kor Scout');
    const swordOid = oidOf(state, 'Short Sword');

    expect(hasKeywordAbility(state, duelistOid, 'doubleStrike')).toBe(false);

    // Enchanting Kor Duelist with an Aura must NOT turn on selfIsEquipped.
    const castAura = legalActions(state).find(
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === duelistOid,
    );
    expect(castAura).toBeDefined();
    state = resolveAll(step(state, castAura!));
    expect(hasKeywordAbility(state, duelistOid, 'doubleStrike')).toBe(false);

    // Equipping Short Sword to Kor Duelist turns on double strike.
    const equipDuelist = legalActions(state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === swordOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === duelistOid,
    );
    expect(equipDuelist).toBeDefined();
    state = resolveAll(step(state, equipDuelist!));
    expect(hasKeywordAbility(state, duelistOid, 'doubleStrike')).toBe(true);
    expect(powerOf(state, duelistOid)).toBe(2);

    // Moving the Equipment to another creature immediately turns off double strike.
    const equipAlly = legalActions(state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === swordOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === allyOid,
    );
    expect(equipAlly).toBeDefined();
    state = resolveAll(step(state, equipAlly!));
    expect(hasKeywordAbility(state, duelistOid, 'doubleStrike')).toBe(false);
  });

  it('triggers Adventuring Gear on controller landfall to pump equipped creature and resolves cleanly when unequipped', () => {
    const gear = adventuringGear();
    const ally = korAlly();
    let { state } = scenario({
      hands: [[PLAINS], [PLAINS]],
      libraries: [[PLAINS], [PLAINS]],
      battlefield: [
        { card: gear, controller: 0 },
        { card: ally, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const gearOid = oidOf(state, 'Adventuring Gear');
    const allyOid = oidOf(state, 'Kor Scout');

    // Equip Adventuring Gear to Kor Scout.
    const equip = legalActions(state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === gearOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === allyOid,
    );
    expect(equip).toBeDefined();
    state = resolveAll(step(state, equip!));
    expect(powerOf(state, allyOid)).toBe(1);
    expect(toughnessOf(state, allyOid)).toBe(1);

    // Playing a land triggers Landfall -> equipped creature gets +2/+2 until EOT (becomes 3/3).
    const playLand = legalActions(state).find((a) => a.type === 'playLand');
    expect(playLand).toBeDefined();
    state = resolveAll(step(state, playLand!));
    expect(powerOf(state, allyOid)).toBe(3);
    expect(toughnessOf(state, allyOid)).toBe(3);

    // Unequipped Adventuring Gear triggering on landfall resolves cleanly as a no-op.
    const unequipped = scenario({
      hands: [[PLAINS], []],
      libraries: [[PLAINS], [PLAINS]],
      battlefield: [{ card: gear, controller: 0 }],
    });
    const playLandUnequipped = legalActions(unequipped.state).find((a) => a.type === 'playLand')!;
    const afterUnequipped = resolveAll(step(unequipped.state, playLandUnequipped));
    expect(afterUnequipped.stack).toHaveLength(0);
  });

  it('scales Armament Master bonus (+2/+2 per attached Equipment) only to other Kor creatures you control', () => {
    const master = armamentMaster();
    const ownKor = korAlly('Own Kor');
    const oppKor = korAlly('Opp Kor');
    const nonKor = creature('Human Soldier', 1, 1);
    const sword1 = plainEquipment('tst-eq-1', 'Sword One');
    const sword2 = plainEquipment('tst-eq-2', 'Sword Two');
    const aura = plainAura();
    let { state } = scenario({
      hands: [[aura], []],
      libraries: [[PLAINS], [PLAINS]],
      battlefield: [
        { card: master, controller: 0 },
        { card: ownKor, controller: 0 },
        { card: nonKor, controller: 0 },
        { card: oppKor, controller: 1 },
        { card: sword1, controller: 0 },
        { card: sword2, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const masterOid = oidOf(state, 'Armament Master');
    const ownKorOid = oidOf(state, 'Own Kor');
    const nonKorOid = oidOf(state, 'Human Soldier');
    const oppKorOid = oidOf(state, 'Opp Kor');
    const sword1Oid = oidOf(state, 'Sword One');
    const sword2Oid = oidOf(state, 'Sword Two');

    expect(powerOf(state, ownKorOid)).toBe(1);
    expect(toughnessOf(state, ownKorOid)).toBe(1);

    // Attach an Aura to Armament Master -> does NOT count as Equipment.
    const castAura = legalActions(state).find(
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === masterOid,
    )!;
    state = resolveAll(step(state, castAura));
    expect(powerOf(state, ownKorOid)).toBe(1);

    // Attach 1st Equipment -> Own Kor gets +2/+2 (becomes 3/3); others unchanged.
    const equip1 = legalActions(state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === sword1Oid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === masterOid,
    )!;
    state = resolveAll(step(state, equip1));
    expect(powerOf(state, ownKorOid)).toBe(3);
    expect(toughnessOf(state, ownKorOid)).toBe(3);
    expect(powerOf(state, nonKorOid)).toBe(1);
    expect(powerOf(state, oppKorOid)).toBe(1);
    // Armament Master itself gets only Sword One's +1/+0 (+ Aura's +0/+1), not its own +2/+2.
    expect(powerOf(state, masterOid)).toBe(3);
    expect(toughnessOf(state, masterOid)).toBe(3);

    // Attach 2nd Equipment -> Own Kor gets +4/+4 (becomes 5/5).
    const equip2 = legalActions(state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === sword2Oid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === masterOid,
    )!;
    state = resolveAll(step(state, equip2));
    expect(powerOf(state, ownKorOid)).toBe(5);
    expect(toughnessOf(state, ownKorOid)).toBe(5);
  });

  it('requires two creatures you control for Windborne Charge and buffs both with +2/+2 and flying (resolving for survivor on CR 608.2b)', () => {
    const charge = windborneCharge();
    const korA = korAlly('Kor Alpha');
    const korB = korAlly('Kor Beta');
    const oppCreature = creature('Opp Bear', 2, 2);
    const kill = instant('Doom Bolt', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
      B: 1,
    });

    // Only 1 controlled creature (even with opponent creature on board) -> Windborne Charge is NOT castable.
    const oneCreature = scenario({
      hands: [[charge], []],
      libraries: [[PLAINS], [PLAINS]],
      battlefield: [
        { card: korA, controller: 0 },
        { card: oppCreature, controller: 1 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const chargeOneOid = handOidOf(oneCreature.state, 0, 'Windborne Charge');
    expect(
      legalActions(oneCreature.state).filter(
        (a) => (a.type === 'castSpell' || a.type === 'beginCastSpell') && a.oid === chargeOneOid,
      ),
    ).toHaveLength(0);

    // With 2 controlled creatures, Windborne Charge can be cast; if opponent kills one in response, the other still gets +2/+2 and flying.
    let { state } = scenario({
      hands: [[charge], [kill]],
      libraries: [[PLAINS], [SWAMP]],
      battlefield: [
        { card: korA, controller: 0 },
        { card: korB, controller: 0 },
        { card: oppCreature, controller: 1 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 1 },
      ],
    });
    const chargeOid = handOidOf(state, 0, 'Windborne Charge');
    const korAOid = oidOf(state, 'Kor Alpha');
    const korBOid = oidOf(state, 'Kor Beta');

    const beginCast = legalActions(state).find(
      (a) => (a.type === 'castSpell' || a.type === 'beginCastSpell') && a.oid === chargeOid,
    );
    expect(beginCast).toBeDefined();
    state = step(state, beginCast!);

    // Staged plural targeting: pick Kor Alpha, then Kor Beta, then finish (if offered).
    if (pendingDecision(state)?.kind === 'pluralTargets') {
      const pickA = legalActions(state).find(
        (a) => a.type === 'choosePluralTarget' && a.target?.kind === 'permanent' && a.target.oid === korAOid,
      )!;
      state = step(state, pickA);
      // Cannot finish with only 1 target chosen (minimum is 2).
      expect(legalActions(state).some((a) => a.type === 'choosePluralTarget' && a.target === null)).toBe(
        false,
      );
      const pickB = legalActions(state).find(
        (a) => a.type === 'choosePluralTarget' && a.target?.kind === 'permanent' && a.target.oid === korBOid,
      )!;
      state = step(state, pickB);
    }

    // Active player passes priority so opponent can respond by destroying Kor Alpha.
    state = passPriority(state);
    const respondKill = legalActions(state).find(
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === korAOid,
    )!;
    state = resolveAll(step(state, respondKill));

    expect(getObject(state, korAOid).zone).toBe('graveyard');
    expect(powerOf(state, korBOid)).toBe(3);
    expect(toughnessOf(state, korBOid)).toBe(3);
    expect(hasKeyword(state, korBOid, 'flying')).toBe(true);
  });

  it('plays a seeded sim bot game using Never // Return and Kor Armory cards cleanly', () => {
    const split = neverReturn();
    const deck0 = {
      name: 'aftermath-test',
      cards: [
        ...Array<Card>(24).fill(SWAMP),
        ...Array<Card>(4).fill(split),
        ...Array<Card>(32).fill(creature('Swamp Grizzly', 2, 2, { cost: { B: 1 } })),
      ],
    };
    const deck1 = {
      name: 'kor-test',
      cards: [
        ...Array<Card>(24).fill(PLAINS),
        ...Array<Card>(4).fill(korDuelist()),
        ...Array<Card>(4).fill(adventuringGear()),
        ...Array<Card>(4).fill(armamentMaster()),
        ...Array<Card>(4).fill(windborneCharge()),
        ...Array<Card>(20).fill(korAlly('Kor Trooper')),
      ],
    };
    const outcome = playSimGame({
      index: 0,
      seed: gameSeed('wave15b/unit-sim', 0),
      decks: [deck0, deck1],
      agents: [
        createBot(greedySpec('aftermath-test'), agentSeed('wave15b/unit-sim', 0, 0), 0),
        createBot(greedySpec('kor-test'), agentSeed('wave15b/unit-sim', 0, 1), 1),
      ],
      startingPlayer: 0,
    });
    expect(outcome.turns).toBeGreaterThan(0);
  });
});
