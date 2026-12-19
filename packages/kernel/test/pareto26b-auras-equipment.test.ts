/**
 * Pareto 26B kernel tests: CR-faithful runtime behavior for Equipment, Auras,
 * and Enchant-Player Curses.
 */
import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
} from '@mtg/dsl';
import {
  attachmentOf,
  characteristicsOf,
  controllerOf,
  hasKeyword,
  hasKeywordAbility,
  isLegalAuraHost,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P26', collectorNumber: 1 };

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
    seed: 'pareto26b-auras-equipment',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 30; i += 1) {
    const actions = legalActions(current.state);
    const nonPass = actions.find((a) => a.type === 'chooseEntryColors');
    if (nonPass) {
      current = apply(current, nonPass);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceToStep(
  cur: ReduceResult,
  targetStep: GameState['turn']['step'],
  active: 0 | 1,
): ReduceResult {
  let current = cur;
  for (let i = 0; i < 80; i += 1) {
    if (
      current.state.turn.step === targetStep &&
      current.state.turn.active === active &&
      current.state.stack.length === 0
    ) {
      return current;
    }
    const actions = legalActions(current.state);
    const declareNone = actions.find(
      (a) =>
        (a.type === 'declareAttackers' && a.attackers.length === 0) ||
        (a.type === 'declareBlockers' && a.blocks.length === 0),
    );
    if (declareNone) {
      current = apply(current, declareNone);
      continue;
    }
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function equipCard(cur: ReduceResult, equipName: string, targetName: string): ReduceResult {
  const equipOid = oidOf(cur.state, equipName);
  const targetOid = oidOf(cur.state, targetName);
  const act = legalActions(cur.state).find(
    (a) =>
      a.type === 'activateAbility' &&
      a.oid === equipOid &&
      a.targets.some((t) => t?.kind === 'permanent' && t.oid === targetOid),
  );
  expect(act, `Expected equip activation for ${equipName} -> ${targetName}`).toBeDefined();
  return passUntilEmpty(apply(cur, act!));
}

function castAuraOnObject(cur: ReduceResult, auraName: string, targetName: string): ReduceResult {
  const auraOid = handOidOf(cur.state, 0, auraName);
  const targetOid = oidOf(cur.state, targetName);
  const cast = legalActions(cur.state).find(
    (a) =>
      a.type === 'castSpell' &&
      a.oid === auraOid &&
      a.targets.some((t) => t?.kind === 'permanent' && t.oid === targetOid),
  );
  expect(cast, `Expected castSpell for ${auraName} -> ${targetName}`).toBeDefined();
  return passUntilEmpty(apply(cur, cast!));
}

function castAuraOnPlayer(cur: ReduceResult, auraName: string, targetPlayer: 0 | 1): ReduceResult {
  const auraOid = handOidOf(cur.state, 0, auraName);
  const cast = legalActions(cur.state).find(
    (a) =>
      a.type === 'castSpell' &&
      a.oid === auraOid &&
      a.targets.some((t) => t?.kind === 'player' && t.player === targetPlayer),
  );
  expect(cast, `Expected castSpell for ${auraName} -> player ${String(targetPlayer)}`).toBeDefined();
  return passUntilEmpty(apply(cur, cast!));
}

describe('Pareto 26B kernel: Equipment', () => {
  it('Shield of the Avatar prevents X damage to equipped creature where X is creatures you control', () => {
    const shield = parseCard({
      kind: 'artifact',
      id: 'p26-shield-avatar',
      name: 'Shield of the Avatar',
      manaCost: mana({ generic: 1 }),
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }) },
          attach: {
            modifications: [{ kind: 'preventDamageToEquipped', amount: 'creaturesYouControl' }],
          },
          effects: [],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as ArtifactCard;

    const bear = creature('Silver Bear', 2, 2);
    const ally = creature('Town Squire', 1, 1);
    const bolt = instant('Test Bolt', [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }], {
      R: 1,
    });

    let res = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS, MOUNTAIN, shield, bear, ally], hand: [bolt] }, {}],
    });
    res = equipCard(res, 'Shield of the Avatar', 'Silver Bear');

    // Controller controls 2 creatures -> Shield prevents 2 of the 3 damage -> Bear survives with 1 damage marked!
    const boltOid = handOidOf(res.state, 0, 'Test Bolt');
    const bearOid = oidOf(res.state, 'Silver Bear');
    const castBolt = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === boltOid &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === bearOid),
    );
    expect(castBolt).toBeDefined();
    res = passUntilEmpty(apply(res, castBolt!));
    const bearObj = lookupObject(res.state.objects, bearOid);
    expect(bearObj?.zone).toBe('battlefield');
    expect(bearObj?.damage).toBe(1);
  });

  it('Siren Song Lyre grants an activated ability to equipped creature', () => {
    const lyre = parseCard({
      kind: 'artifact',
      id: 'p26-siren-lyre',
      name: 'Siren Song Lyre',
      manaCost: mana({ generic: 2 }),
      subtypes: ['Equipment'],
      equippedGrantedAbilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: true },
          effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
        },
      ],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }) },
          attach: { modifications: [] },
          effects: [],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as ArtifactCard;

    const bearer = creature('Lyre Bearer', 2, 2);
    const foe = creature('Foe Ogre', 3, 3);
    let res = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, lyre, bearer] }, { battlefield: [foe] }],
    });
    res = equipCard(res, 'Siren Song Lyre', 'Lyre Bearer');

    const bearerOid = oidOf(res.state, 'Lyre Bearer');
    const foeOid = oidOf(res.state, 'Foe Ogre');
    const tapFoe = legalActions(res.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === bearerOid &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === foeOid),
    );
    expect(tapFoe).toBeDefined();
    res = passUntilEmpty(apply(res, tapFoe!));
    expect(lookupObject(res.state.objects, foeOid)?.tapped).toBe(true);
  });

  it("Champion's Helm grants hexproof only as long as equipped creature is legendary", () => {
    const helm = parseCard({
      kind: 'artifact',
      id: 'p26-champions-helm',
      name: "Champion's Helm",
      manaCost: mana({ generic: 3 }),
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }) },
          attach: {
            modifications: [
              { kind: 'statBonus', power: 2, toughness: 2 },
              {
                kind: 'asLongAsEquippedHost',
                condition: 'legendary',
                modification: { kind: 'grantKeyword', keyword: 'hexproof' },
              },
            ],
          },
          effects: [],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as ArtifactCard;

    const ordinary = creature('Ordinary Knight', 2, 2);
    const legend = parseCard({
      kind: 'creature',
      id: 'p26-legend-knight',
      name: 'Legend Knight',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Knight'],
      power: 2,
      toughness: 2,
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS, helm, ordinary, legend] }, {}],
    });

    // Attach to non-legendary creature: gets +2/+2 but NOT hexproof.
    res = equipCard(res, "Champion's Helm", 'Ordinary Knight');
    const ordOid = oidOf(res.state, 'Ordinary Knight');
    const legOid = oidOf(res.state, 'Legend Knight');
    expect(powerOf(res.state, ordOid)).toBe(4);
    expect(hasKeywordAbility(res.state, ordOid, 'hexproof')).toBe(false);

    // Re-equip to legendary creature: gets +2/+2 AND hexproof!
    res = equipCard(res, "Champion's Helm", 'Legend Knight');
    expect(powerOf(res.state, legOid)).toBe(4);
    expect(hasKeywordAbility(res.state, legOid, 'hexproof')).toBe(true);
  });

  it("Giant's Amulet pays mana on ETB to create a 4/4 Giant Wizard and attach, granting hexproof while untapped", () => {
    const amulet = parseCard({
      kind: 'artifact',
      id: 'p26-giants-amulet',
      name: "Giant's Amulet",
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'createTokenAndAttachSelf',
              payMana: mana({ generic: 3, U: 1 }),
              token: {
                power: 4,
                toughness: 4,
                colors: ['U'],
                subtypes: ['Giant', 'Wizard'],
                keywords: [],
              },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }) },
          attach: {
            modifications: [
              { kind: 'statBonus', power: 0, toughness: 1 },
              {
                kind: 'asLongAsEquippedHost',
                condition: 'untapped',
                modification: { kind: 'grantKeyword', keyword: 'hexproof' },
              },
            ],
          },
          effects: [],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as ArtifactCard;

    let res = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND], hand: [amulet] }, {}],
    });
    const amuletHandOid = handOidOf(res.state, 0, "Giant's Amulet");
    const cast = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === amuletHandOid);
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));

    const amuletOid = oidOf(res.state, "Giant's Amulet");
    const hostOid = attachmentOf(res.state, amuletOid);
    expect(hostOid).not.toBeNull();
    expect(powerOf(res.state, hostOid!)).toBe(4);
    expect(toughnessOf(res.state, hostOid!)).toBe(5);
    expect(hasKeywordAbility(res.state, hostOid!, 'hexproof')).toBe(true);
  });

  it('Bloodthorn Flail can equip by discarding a card when controller has no mana', () => {
    const flail = parseCard({
      kind: 'artifact',
      id: 'p26-bloodthorn-flail',
      name: 'Bloodthorn Flail',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {} },
          attach: {
            modifications: [{ kind: 'statBonus', power: 2, toughness: 1 }],
            equipCostAlternative: { kind: 'payManaOrDiscardCard', mana: mana({ generic: 3 }) },
          },
          effects: [],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as ArtifactCard;

    const bear = creature('Flail Bear', 2, 2);
    let res = setupBoard({
      players: [{ battlefield: [flail, bear], hand: [SWAMP] }, {}],
    });
    // Zero lands, 1 card in hand -> can equip by discarding Swamp!
    res = equipCard(res, 'Bloodthorn Flail', 'Flail Bear');
    const bearOid = oidOf(res.state, 'Flail Bear');
    expect(powerOf(res.state, bearOid)).toBe(4);
    expect(toughnessOf(res.state, bearOid)).toBe(3);
    expect(res.state.players[0].hand).toHaveLength(0);
    expect(res.state.players[0].graveyard).toHaveLength(1);
  });

  it("Conqueror's Flail scales by controlled colors and prevents opponents casting spells during your turn", () => {
    const flail = parseCard({
      kind: 'artifact',
      id: 'p26-conquerors-flail',
      name: "Conqueror's Flail",
      manaCost: mana({ generic: 2 }),
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }) },
          attach: {
            modifications: [
              { kind: 'statBonusPerControlledColors', power: 1, toughness: 1 },
              { kind: 'opponentsCantCastDuringYourTurnWhileAttached' },
            ],
          },
          effects: [],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as ArtifactCard;

    const whiteBear = parseCard({
      kind: 'creature',
      id: 'p26-white-bear',
      name: 'White Bear',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Bear'],
      power: 2,
      toughness: 2,
      rarity: 'common',
      set: SET,
    }) as CreatureCard;
    const blueBird = parseCard({
      kind: 'creature',
      id: 'p26-blue-bird',
      name: 'Blue Bird',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Bird'],
      power: 1,
      toughness: 1,
      rarity: 'common',
      set: SET,
    }) as CreatureCard;
    const oppInstant = instant(
      'Opp Bolt',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
      { R: 1 },
    );

    let res = setupBoard({
      players: [
        { battlefield: [PLAINS, ISLAND, flail, whiteBear, blueBird] },
        { battlefield: [MOUNTAIN], hand: [oppInstant] },
      ],
    });
    res = equipCard(res, "Conqueror's Flail", 'White Bear');
    const bearOid = oidOf(res.state, 'White Bear');
    // 2 colors controlled (W, U) -> +2/+2 -> 4/4!
    expect(powerOf(res.state, bearOid)).toBe(4);
    expect(toughnessOf(res.state, bearOid)).toBe(4);

    // Pass priority to opponent during our turn: opponent cannot cast Opp Bolt!
    const pass = legalActions(res.state).find((a) => a.type === 'passPriority');
    expect(pass).toBeDefined();
    res = apply(res, pass!);
    expect(res.state.turn.priority).toBe(1);
    expect(legalActions(res.state).some((a) => a.type === 'castSpell')).toBe(false);
  });
});

describe('Pareto 26B kernel: Auras', () => {
  it('Utopia Sprawl enchants Forest, chooses a color on entry, and adds extra mana of that color', () => {
    const sprawl = parseCard({
      kind: 'enchantment',
      id: 'p26-utopia-sprawl',
      name: 'Utopia Sprawl',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'forest',
        asEntersChooseColor: true,
        modifications: [],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'enchantedLandTappedForMana' },
          effects: [{ kind: 'addMana', produces: { kind: 'chosenColor' }, amount: 1 }],
        },
      ],
      rarity: 'common',
      set: SET,
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [{ battlefield: [FOREST, FOREST], hand: [sprawl] }, {}],
    });
    const forests = res.state.battlefield.filter(
      (id) => lookupObject(res.state.objects, id)?.card.name === 'Forest',
    );
    const targetForest = forests[1]!;
    const sprawlOid = handOidOf(res.state, 0, 'Utopia Sprawl');
    const cast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === sprawlOid &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === targetForest),
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));

    const bfSprawl = oidOf(res.state, 'Utopia Sprawl');
    const chosen = lookupObject(res.state.objects, bfSprawl)?.chosenColors?.[0];
    expect(chosen).toBeDefined();
    expect(attachmentOf(res.state, bfSprawl)).toBe(targetForest);
  });

  it('Threads of Disloyalty enforces MV <= 2 and gains control of enchanted creature', () => {
    const threads = parseCard({
      kind: 'enchantment',
      id: 'p26-threads',
      name: 'Threads of Disloyalty',
      manaCost: mana({ generic: 1, U: 2 }),
      colors: ['U'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        enchantMaxManaValue: 2,
        modifications: [{ kind: 'gainControl' }],
      },
      rarity: 'rare',
      set: SET,
    }) as EnchantmentCard;

    const cheapFoe = creature('Cheap Bear', 2, 2, { cost: { generic: 2 } });
    const bigFoe = creature('Big Ogre', 4, 4, { cost: { generic: 4 } });

    let res = setupBoard({
      players: [
        { battlefield: [ISLAND, ISLAND, ISLAND], hand: [threads] },
        { battlefield: [cheapFoe, bigFoe] },
      ],
    });
    const cheapOid = oidOf(res.state, 'Cheap Bear');
    const bigOid = oidOf(res.state, 'Big Ogre');
    expect(isLegalAuraHost(res.state, threads, cheapOid, 0)).toBe(true);
    expect(isLegalAuraHost(res.state, threads, bigOid, 0)).toBe(false);

    res = castAuraOnObject(res, 'Threads of Disloyalty', 'Cheap Bear');
    expect(controllerOf(res.state, cheapOid)).toBe(0);
  });

  it('Saving Grace redirects damage dealt to controller to enchanted creature this turn', () => {
    const grace = parseCard({
      kind: 'enchantment',
      id: 'p26-saving-grace',
      name: 'Saving Grace',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Aura'],
      keywordAbilities: [{ kind: 'flash' }],
      aura: {
        enchant: 'creatureYouControl',
        modifications: [{ kind: 'statBonus', power: 0, toughness: 3 }],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'redirectControllerAndPermanentsDamageToEnchantedThisTurn' }],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as EnchantmentCard;

    const protector = creature('Protector', 2, 2);
    const shock = instant('Self Shock', [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }], {
      R: 1,
    });

    let res = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS, MOUNTAIN, protector], hand: [grace, shock] }, {}],
    });
    res = castAuraOnObject(res, 'Saving Grace', 'Protector');
    const protOid = oidOf(res.state, 'Protector');
    expect(toughnessOf(res.state, protOid)).toBe(5);

    // Deal 3 damage to player 0 -> redirected to Protector!
    const shockOid = handOidOf(res.state, 0, 'Self Shock');
    const castShock = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === shockOid &&
        a.targets.some((t) => t?.kind === 'player' && t.player === 0),
    );
    expect(castShock).toBeDefined();
    res = passUntilEmpty(apply(res, castShock!));
    expect(res.state.players[0].life).toBe(20);
    expect(lookupObject(res.state.objects, protOid)?.damage).toBe(3);
  });

  it('Oppressive Rays taxes activated abilities of enchanted creature by {3}', () => {
    const rays = parseCard({
      kind: 'enchantment',
      id: 'p26-oppressive-rays',
      name: 'Oppressive Rays',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [
          { kind: 'cantAttackOrBlockUnlessPay', generic: 3 },
          { kind: 'activatedAbilitiesCostMore', generic: 3 },
        ],
      },
      rarity: 'common',
      set: SET,
    }) as EnchantmentCard;

    const pinger = parseCard({
      kind: 'creature',
      id: 'p26-pinger',
      name: 'Pinger',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Wizard'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ],
      rarity: 'common',
      set: SET,
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [PLAINS, pinger], hand: [rays] }, {}],
    });
    const pingerOid = oidOf(res.state, 'Pinger');
    // Before Oppressive Rays: Pinger can activate for {0} + {T}.
    expect(legalActions(res.state).some((a) => a.type === 'activateAbility' && a.oid === pingerOid)).toBe(
      true,
    );

    // Enchant Pinger with Oppressive Rays -> now costs {3} + {T}, and we have 0 untapped lands!
    res = castAuraOnObject(res, 'Oppressive Rays', 'Pinger');
    expect(legalActions(res.state).some((a) => a.type === 'activateAbility' && a.oid === pingerOid)).toBe(
      false,
    );
  });

  it('Sunbond grants a life-gain trigger that puts that many +1/+1 counters on enchanted creature', () => {
    const sunbond = parseCard({
      kind: 'enchantment',
      id: 'p26-sunbond',
      name: 'Sunbond',
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [
          {
            kind: 'grantTriggeredAbility',
            ability: {
              kind: 'triggered',
              condition: 'youGainLife',
              effects: [{ kind: 'putCountersEqualToLifeGainedOnSelf' }],
            },
          },
        ],
      },
      rarity: 'uncommon',
      set: SET,
    }) as EnchantmentCard;

    const healer = creature('Sunbound Bear', 2, 2);
    const salve = instant('Healing Drop', [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }], {
      W: 1,
    }) as InstantCard;

    let res = setupBoard({
      players: [
        { battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, healer], hand: [sunbond, salve] },
        {},
      ],
    });
    res = castAuraOnObject(res, 'Sunbond', 'Sunbound Bear');

    const salveOid = handOidOf(res.state, 0, 'Healing Drop');
    const castSalve = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === salveOid);
    expect(castSalve).toBeDefined();
    res = passUntilEmpty(apply(res, castSalve!));

    const bearOid = oidOf(res.state, 'Sunbound Bear');
    expect(res.state.players[0].life).toBe(23);
    expect(powerOf(res.state, bearOid)).toBe(5);
    expect(toughnessOf(res.state, bearOid)).toBe(5);
  });

  it('Darksteel Mutation turns enchanted creature into a 0/1 Insect artifact creature with indestructible', () => {
    const mutation = parseCard({
      kind: 'enchantment',
      id: 'p26-darksteel-mutation',
      name: 'Darksteel Mutation',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [{ kind: 'becomesDarksteelInsect' }],
      },
      rarity: 'uncommon',
      set: SET,
    }) as EnchantmentCard;

    const dragon = creature('Fierce Dragon', 5, 5, { keywords: ['flying'] });
    let res = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS], hand: [mutation] }, { battlefield: [dragon] }],
    });
    res = castAuraOnObject(res, 'Darksteel Mutation', 'Fierce Dragon');
    const dragonOid = oidOf(res.state, 'Fierce Dragon');
    const chars = characteristicsOf(res.state, dragonOid);
    expect(powerOf(res.state, dragonOid)).toBe(0);
    expect(toughnessOf(res.state, dragonOid)).toBe(1);
    expect(hasKeyword(res.state, dragonOid, 'flying')).toBe(false);
    expect(hasKeywordAbility(res.state, dragonOid, 'indestructible')).toBe(true);
    expect(chars.subtypes).toEqual(['Insect']);
    expect(chars.cardTypes).toContain('artifact');
  });
});

describe('Pareto 26B kernel: Enchant-Player Curses', () => {
  it("Trespasser's Curse drains 1 life whenever a creature enchanted player controls enters", () => {
    const curse = parseCard({
      kind: 'enchantment',
      id: 'p26-trespassers-curse',
      name: "Trespasser's Curse",
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Aura', 'Curse'],
      aura: { enchant: 'player', modifications: [] },
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'enchantedPlayerPermanentEnters', cardType: 'creature' },
          effects: [{ kind: 'enchantedPlayerLosesLifeAndYouGainLife', amount: 1 }],
        },
      ],
      rarity: 'common',
      set: SET,
    }) as EnchantmentCard;

    const oppBear = creature('Opp Bear', 2, 2, { cost: { generic: 1 } });
    let res = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP], hand: [curse] },
        { battlefield: [FOREST, FOREST], hand: [oppBear] },
      ],
    });
    res = castAuraOnPlayer(res, "Trespasser's Curse", 1);

    // Advance to player 1's precombatMain and have player 1 cast Opp Bear.
    res = advanceToStep(res, 'precombatMain', 1);
    const bearHandOid = handOidOf(res.state, 1, 'Opp Bear');
    const castBear = legalActions(res.state).find((a) => a.type === 'castSpell' && a.oid === bearHandOid);
    expect(castBear).toBeDefined();
    res = passUntilEmpty(apply(res, castBear!));

    expect(res.state.players[1].life).toBe(19);
    expect(res.state.players[0].life).toBe(21);
  });

  it('Cruel Reality makes enchanted player sacrifice a creature on upkeep, or lose 5 life if none', () => {
    const cruel = parseCard({
      kind: 'enchantment',
      id: 'p26-cruel-reality',
      name: 'Cruel Reality',
      manaCost: mana({ generic: 5, B: 2 }),
      colors: ['B'],
      subtypes: ['Aura', 'Curse'],
      aura: { enchant: 'player', modifications: [] },
      abilities: [
        {
          kind: 'triggered',
          condition: 'enchantedPlayerUpkeep',
          effects: [
            {
              kind: 'enchantedPlayerSacrificeOrLoseLife',
              cardTypes: ['creature', 'planeswalker'],
              lifeLoss: 5,
            },
          ],
        },
      ],
      rarity: 'mythic',
      set: SET,
    }) as EnchantmentCard;

    // Case 1: opponent has no creatures/planeswalkers -> loses 5 life.
    let res = setupBoard({
      players: [{ battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP], hand: [cruel] }, {}],
    });
    res = castAuraOnPlayer(res, 'Cruel Reality', 1);
    res = advanceToStep(res, 'precombatMain', 1);
    expect(res.state.players[1].life).toBe(15);

    // Case 2: opponent has a creature -> sacrifices it and stays at 20 life.
    const victim = creature('Unlucky Victim', 2, 2);
    let res2 = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP], hand: [cruel] },
        { battlefield: [victim] },
      ],
    });
    res2 = castAuraOnPlayer(res2, 'Cruel Reality', 1);
    res2 = advanceToStep(res2, 'precombatMain', 1);
    expect(res2.state.players[1].life).toBe(20);
    expect(res2.state.players[1].graveyard).toHaveLength(1);
  });

  it('Fraying Sanity mills enchanted player at end step equal to cards put into their graveyard this turn', () => {
    const sanity = parseCard({
      kind: 'enchantment',
      id: 'p26-fraying-sanity',
      name: 'Fraying Sanity',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      subtypes: ['Aura', 'Curse'],
      aura: { enchant: 'player', modifications: [] },
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfEndStep',
          effects: [{ kind: 'millEnchantedPlayerForGraveyardThisTurn' }],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as EnchantmentCard;

    const millSpell = instant(
      'Mill Helper',
      [{ kind: 'millCards', count: 2, target: { kind: 'targetPlayer' } }],
      { B: 1 },
    );

    let res = setupBoard({
      players: [
        { battlefield: [ISLAND, ISLAND, ISLAND, SWAMP], hand: [sanity, millSpell] },
        { library: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS] },
      ],
    });
    res = castAuraOnPlayer(res, 'Fraying Sanity', 1);

    // Mill player 1 for 2 cards this turn.
    const millOid = handOidOf(res.state, 0, 'Mill Helper');
    const castMill = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === millOid &&
        a.targets.some((t) => t?.kind === 'player' && t.player === 1),
    );
    expect(castMill).toBeDefined();
    res = passUntilEmpty(apply(res, castMill!));
    expect(res.state.players[1].graveyard).toHaveLength(2);

    // Advance past end step -> Fraying Sanity mills 2 more (total 4 in graveyard)!
    res = advanceToStep(res, 'upkeep', 1);
    expect(res.state.players[1].graveyard).toHaveLength(4);
  });

  it('Overwhelming Splendor sets enchanted player creatures to 1/1 with no abilities and blocks non-mana activations', () => {
    const splendor = parseCard({
      kind: 'enchantment',
      id: 'p26-overwhelming-splendor',
      name: 'Overwhelming Splendor',
      manaCost: mana({ generic: 6, W: 2 }),
      colors: ['W'],
      subtypes: ['Aura', 'Curse'],
      aura: {
        enchant: 'player',
        enchantedPlayerCantActivateNonManaNonLoyalty: true,
        modifications: [
          {
            kind: 'enchantedPlayerCreaturesLoseAbilitiesAndBasePt',
            power: 1,
            toughness: 1,
          },
        ],
      },
      rarity: 'mythic',
      set: SET,
    }) as EnchantmentCard;

    const angel = creature('Opp Angel', 4, 4, { keywords: ['flying'] });
    const artifactPinger = parseCard({
      kind: 'artifact',
      id: 'p26-artifact-pinger',
      name: 'Artifact Pinger',
      manaCost: mana({ generic: 2 }),
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as ArtifactCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
          hand: [splendor],
        },
        { battlefield: [angel, artifactPinger] },
      ],
    });
    res = castAuraOnPlayer(res, 'Overwhelming Splendor', 1);

    const angelOid = oidOf(res.state, 'Opp Angel');
    expect(powerOf(res.state, angelOid)).toBe(1);
    expect(toughnessOf(res.state, angelOid)).toBe(1);
    expect(hasKeyword(res.state, angelOid, 'flying')).toBe(false);

    // Advance to player 1's main phase: Artifact Pinger cannot be activated!
    res = advanceToStep(res, 'precombatMain', 1);
    const pingerOid = oidOf(res.state, 'Artifact Pinger');
    expect(legalActions(res.state).some((a) => a.type === 'activateAbility' && a.oid === pingerOid)).toBe(
      false,
    );
  });

  it('Curse of Vitality gains 2 life when enchanted player is attacked', () => {
    const vitality = parseCard({
      kind: 'enchantment',
      id: 'p26-curse-vitality',
      name: 'Curse of Vitality',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      subtypes: ['Aura', 'Curse'],
      aura: { enchant: 'player', modifications: [] },
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'enchantedPlayerIsAttacked' },
          effects: [{ kind: 'curseAttackedSharedReward', reward: 'gainLife2' }],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as EnchantmentCard;

    const attacker = creature('Eager Knight', 2, 2);
    let res = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS, PLAINS, attacker], hand: [vitality] }, {}],
    });
    res = castAuraOnPlayer(res, 'Curse of Vitality', 1);
    res = advanceToStep(res, 'declareAttackers', 0);

    const atkOid = oidOf(res.state, 'Eager Knight');
    const atkAction = legalActions(res.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.some((att) => att.oid === atkOid),
    );
    expect(atkAction).toBeDefined();
    res = passUntilEmpty(apply(res, atkAction!));
    expect(res.state.players[0].life).toBe(22);
  });
});
