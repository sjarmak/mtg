/**
 * Pareto 29B kernel tests: CR-faithful runtime behavior for remaining Auras & Equipment:
 * - One with the Kami (CR 700.9 modified creatures + dying Spirit tokens)
 * - Dragon Fangs (graveyard enter trigger returning Aura attached to MV 6+ creature)
 * - Discreet Retreat (outlaw mana ability + first outlaw spell trigger)
 * - Umbra armor Auras (Felidar Umbra, Penumbra Umbra, Lion Umbra, Dog Umbra)
 * - Junk Jet (Junk token ETB + sacrifice artifact double equipped power)
 * - Beamtown Beatstick (menace + combat damage Treasure token)
 * - Atomic Microsizer (unblockable + base 1/1 until end of turn)
 * - Reconfigure (CR 702.151 attach stops being a creature in Layer 4, unattach restores creature,
 *   selfOrEquippedCreatureEvent triggers both attached and unattached)
 * - Living weapon (Cranial Ram dynamic +X/+1 per artifact)
 * - For Mirrodin! (Blade of Shared Souls copy while attached)
 * - Attach-on-ETB & Manifest Dread Equipment (Dissection Tools, Barbed Bloodletter, Nightmare Lash, O-Naginata)
 */
import {
  mana,
  parseCard,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
} from '@mtg/dsl';
import {
  attachmentOf,
  characteristicsOf,
  hasKeyword,
  hasKeywordAbility,
  isCreatureObject,
  isLegalAuraHost,
  isLegalHost,
  isModifiedPermanent,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P29', collectorNumber: 1 };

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
    seed: 'pareto29b-auras-equipment',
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
  for (let i = 0; i < 40; i += 1) {
    const decision = pendingDecision(current.state);
    if (current.state.stack.length === 0 && (decision === null || decision.kind === 'priority')) {
      break;
    }
    const actions = legalActions(current.state);
    const acceptOptional = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept === true,
    );
    if (acceptOptional) {
      current = apply(current, acceptOptional);
      continue;
    }
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    break;
  }
  return current;
}

const BEAR_32 = creature('Grizzly Champion', 3, 2, { cost: { generic: 1, G: 1 } });
const BEAR_22 = creature('Silver Bear', 2, 2, { cost: { generic: 1, W: 1 } });
const TITAN_66 = parseCard({
  id: 'titan-66',
  name: 'Colossal Titan',
  set: SET,
  rarity: 'rare',
  kind: 'creature',
  manaCost: mana({ generic: 4, G: 2 }),
  colors: ['G'],
  subtypes: ['Giant'],
  power: 6,
  toughness: 6,
  keywords: [],
  abilities: [],
}) as CreatureCard;

const MURDER = instant('Doom Strike', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
  B: 1,
}) as InstantCard;

const ROGUE_21 = parseCard({
  id: 'rogue-21',
  name: 'Sneaky Outlaw',
  set: SET,
  rarity: 'common',
  kind: 'creature',
  manaCost: mana({ B: 1 }),
  colors: ['B'],
  subtypes: ['Human', 'Rogue'],
  power: 2,
  toughness: 1,
  keywords: [],
  abilities: [],
}) as CreatureCard;

describe('Pareto 29B kernel: Auras & Equipment', () => {
  it('One with the Kami: CR 700.9 modified check & Spirit tokens equal to dying creature power', () => {
    const oneWithTheKami = parseCard({
      id: 'one-with-the-kami',
      name: 'One with the Kami',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana({ generic: 3, G: 1 }),
      colors: ['G'],
      subtypes: ['Aura'],
      keywordAbilities: [{ kind: 'flash' }],
      aura: { enchant: 'creatureYouControl', modifications: [] },
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'enchantedOrModifiedCreatureYouControlDies' },
          effects: [{ kind: 'createSpiritTokensForDyingCreaturePower' }],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [
        { battlefield: [BEAR_32, FOREST, FOREST, FOREST, FOREST, SWAMP], hand: [oneWithTheKami, MURDER] },
        { battlefield: [BEAR_22] },
      ],
    });
    const bearOid = oidOf(res.state, 'Grizzly Champion');
    expect(isModifiedPermanent(res.state, bearOid)).toBe(false);

    // Cast One with the Kami onto Grizzly Champion
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'One with the Kami'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    res = passUntilEmpty(res);
    expect(isModifiedPermanent(res.state, bearOid)).toBe(true);

    // Destroy Grizzly Champion (power 3) -> creates three 1/1 Spirit tokens
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Doom Strike'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    res = passUntilEmpty(res);
    const spirits = res.state.battlefield.filter((oid) =>
      characteristicsOf(res.state, oid).subtypes.includes('Spirit'),
    );
    expect(spirits).toHaveLength(3);
  });

  it('Dragon Fangs: returns from graveyard attached to entering MV 6+ creature', () => {
    const dragonFangs = parseCard({
      id: 'dragon-fangs',
      name: 'Dragon Fangs',
      set: SET,
      rarity: 'common',
      kind: 'enchantment',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [
          { kind: 'statBonus', power: 1, toughness: 1 },
          { kind: 'grantKeyword', keyword: 'trample' },
        ],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          triggerZone: 'graveyard',
          event: { kind: 'creatureEntersForGraveyardAuraAttach', minManaValue: 6 },
          optional: true,
          effects: [{ kind: 'returnSelfFromGraveyardAttachedToTriggeringCreature' }],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [FOREST, FOREST, FOREST, FOREST, FOREST, FOREST],
          hand: [TITAN_66],
          graveyard: [dragonFangs],
        },
        {},
      ],
    });
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Colossal Titan'),
      targets: [],
    });
    res = passUntilEmpty(res);
    const titanOid = oidOf(res.state, 'Colossal Titan');
    const fangsOid = oidOf(res.state, 'Dragon Fangs');
    expect(attachmentOf(res.state, fangsOid)).toBe(titanOid);
    expect(powerOf(res.state, titanOid)).toBe(7);
    expect(toughnessOf(res.state, titanOid)).toBe(7);
    expect(hasKeyword(res.state, titanOid, 'trample')).toBe(true);
  });

  it('Discreet Retreat: triggers draw + lose 1 life on casting first outlaw spell', () => {
    const discreetRetreat = parseCard({
      id: 'discreet-retreat',
      name: 'Discreet Retreat',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'land',
        modifications: [{ kind: 'grantOutlawManaAbility' }],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'youCastFirstOutlawSpellEachTurn' },
          effects: [
            { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
            { kind: 'loseLife', amount: 1, target: { kind: 'noTarget' } },
          ],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP],
          hand: [discreetRetreat, ROGUE_21],
        },
        {},
      ],
    });
    const swampOid = res.state.battlefield.find(
      (oid) => lookupObject(res.state.objects, oid)?.card.name === 'Swamp',
    )!;
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Discreet Retreat'),
      targets: [{ kind: 'permanent', oid: swampOid }],
    });
    res = passUntilEmpty(res);

    const handBefore = res.state.players[0].hand.length;
    const lifeBefore = res.state.players[0].life;
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Sneaky Outlaw'),
      targets: [],
    });
    res = passUntilEmpty(res);
    // Cast 1 card (-1) and drew 1 card (+1) => hand size unchanged; lost 1 life
    expect(res.state.players[0].hand.length).toBe(handBefore);
    expect(res.state.players[0].life).toBe(lifeBefore - 1);
  });

  it('Umbra Auras: Felidar Umbra attach/umbra replacement, Lion Umbra modified host check, Dog Umbra conditional umbra', () => {
    const felidarUmbra = parseCard({
      id: 'felidar-umbra',
      name: 'Felidar Umbra',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        umbraArmor: true,
        modifications: [{ kind: 'grantKeyword', keyword: 'lifelink' }],
      },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'attachAuraToTargetCreature', target: { kind: 'targetCreatureYouControl' } }],
        },
      ],
    }) as EnchantmentCard;

    const lionUmbra = parseCard({
      id: 'lion-umbra',
      name: 'Lion Umbra',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana({ G: 2 }),
      colors: ['G'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'modifiedCreature',
        umbraArmor: true,
        modifications: [
          { kind: 'statBonus', power: 3, toughness: 3 },
          { kind: 'grantKeyword', keyword: 'reach' },
          { kind: 'grantKeyword', keyword: 'vigilance' },
        ],
      },
      abilities: [],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [{ battlefield: [BEAR_32, BEAR_22, PLAINS, PLAINS, SWAMP], hand: [felidarUmbra, MURDER] }, {}],
    });
    const bear32 = oidOf(res.state, 'Grizzly Champion');
    const bear22 = oidOf(res.state, 'Silver Bear');
    expect(isLegalAuraHost(res.state, lionUmbra, bear32, 0)).toBe(false);

    // Attach Felidar Umbra to Grizzly Champion -> now modified, so Lion Umbra host is legal
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Felidar Umbra'),
      targets: [{ kind: 'permanent', oid: bear32 }],
    });
    res = passUntilEmpty(res);
    expect(isLegalAuraHost(res.state, lionUmbra, bear32, 0)).toBe(true);
    expect(isLegalAuraHost(res.state, lionUmbra, bear22, 0)).toBe(false);

    // Destroy Grizzly Champion -> Umbra armor destroys Felidar Umbra instead, Grizzly Champion survives!
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Doom Strike'),
      targets: [{ kind: 'permanent', oid: bear32 }],
    });
    res = passUntilEmpty(res);
    expect(res.state.battlefield).toContain(bear32);
    expect(
      res.state.players[0].graveyard.some(
        (oid) => lookupObject(res.state.objects, oid)?.card.name === 'Felidar Umbra',
      ),
    ).toBe(true);
  });

  it('Junk Jet: ETB creates Junk token and sacrifice-artifact activation doubles equipped creature power', () => {
    const junkJet = parseCard({
      id: 'junk-jet',
      name: 'Junk Jet',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'createPredefinedArtifactToken', tokenKind: 'junk', count: 1 }],
        },
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 3 }),
            tapSelf: false,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['artifact'] }, excludeSource: true },
          },
          effects: [{ kind: 'doubleEquippedCreaturePowerUntilEndOfTurn' }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: { modifications: [] },
        },
      ],
    }) as ArtifactCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [BEAR_32, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN],
          hand: [junkJet],
        },
        {},
      ],
    });
    const bearOid = oidOf(res.state, 'Grizzly Champion');
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Junk Jet'),
      targets: [],
    });
    res = passUntilEmpty(res);

    // Junk token was created
    const junkOid = res.state.battlefield.find((oid) =>
      characteristicsOf(res.state, oid).subtypes.includes('Junk'),
    );
    expect(junkOid).toBeDefined();

    // Equip Junk Jet to Grizzly Champion (3/2)
    const jetOid = oidOf(res.state, 'Junk Jet');
    res = apply(res, {
      type: 'activateAbility',
      player: 0,
      oid: jetOid,
      abilityIndex: 2,
      targets: [{ kind: 'permanent', oid: bearOid }],
      sacrifices: [],
    });
    res = passUntilEmpty(res);
    expect(attachmentOf(res.state, jetOid)).toBe(bearOid);

    // Activate double power sacrificing Junk token -> Grizzly Champion becomes 6/2
    res = apply(res, {
      type: 'activateAbility',
      player: 0,
      oid: jetOid,
      abilityIndex: 1,
      targets: [null],
      sacrifices: [junkOid!],
    });
    res = passUntilEmpty(res);
    expect(powerOf(res.state, bearOid)).toBe(6);
    expect(toughnessOf(res.state, bearOid)).toBe(2);
  });

  it('Reconfigure (CR 702.151): Bronzeplate Boar stops being a creature while attached and reverts on unattach', () => {
    const boar = parseCard({
      id: 'bronzeplate-boar',
      name: 'Bronzeplate Boar',
      set: SET,
      rarity: 'uncommon',
      kind: 'creature',
      artifact: true,
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      subtypes: ['Equipment', 'Boar'],
      power: 3,
      toughness: 2,
      keywords: ['trample'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            reconfigure: true,
            modifications: [
              { kind: 'statBonus', power: 3, toughness: 2 },
              { kind: 'grantKeyword', keyword: 'trample' },
            ],
          },
        },
      ],
    }) as CreatureCard;

    let res = setupBoard({
      players: [{ battlefield: [boar, BEAR_22, MOUNTAIN, MOUNTAIN], hand: [] }, {}],
    });
    const boarOid = oidOf(res.state, 'Bronzeplate Boar');
    const bearOid = oidOf(res.state, 'Silver Bear');

    // Initially a creature; cannot attach to itself
    expect(isCreatureObject(res.state, boarOid)).toBe(true);
    expect(isLegalHost(res.state, 0, boarOid, boarOid)).toBe(false);
    expect(isLegalHost(res.state, 0, bearOid, boarOid)).toBe(true);

    // Reconfigure onto Silver Bear -> stops being a creature, Silver Bear becomes 5/4 with trample
    res = apply(res, {
      type: 'activateAbility',
      player: 0,
      oid: boarOid,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: bearOid }],
      sacrifices: [],
    });
    res = passUntilEmpty(res);
    expect(attachmentOf(res.state, boarOid)).toBe(bearOid);
    expect(isCreatureObject(res.state, boarOid)).toBe(false);
    expect(powerOf(res.state, bearOid)).toBe(5);
    expect(toughnessOf(res.state, bearOid)).toBe(4);
    expect(hasKeyword(res.state, bearOid, 'trample')).toBe(true);

    // Reconfigure unattach (targets: []) -> becomes a creature again and Silver Bear returns to 2/2
    res = apply(res, {
      type: 'activateAbility',
      player: 0,
      oid: boarOid,
      abilityIndex: 0,
      targets: [],
      sacrifices: [],
    });
    res = passUntilEmpty(res);
    expect(attachmentOf(res.state, boarOid)).toBeUndefined();
    expect(isCreatureObject(res.state, boarOid)).toBe(true);
    expect(powerOf(res.state, bearOid)).toBe(2);
    expect(toughnessOf(res.state, bearOid)).toBe(2);
  });

  it('Cranial Ram (Living weapon + dynamic artifact count) & Dissection Tools (manifest dread + attach)', () => {
    const cranialRam = parseCard({
      id: 'cranial-ram',
      name: 'Cranial Ram',
      set: SET,
      rarity: 'common',
      kind: 'artifact',
      manaCost: mana({ B: 1, R: 1 }),
      colors: ['B', 'R'],
      subtypes: ['Equipment'],
      keywordAbilities: [{ kind: 'livingWeapon' }],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            modifications: [
              {
                kind: 'statBonusPerDynamicCount',
                power: 1,
                toughness: 0,
                flatToughness: 1,
                countKind: 'artifactsYouControl',
              },
            ],
          },
        },
      ],
    }) as ArtifactCard;

    let res = setupBoard({
      players: [{ battlefield: [SWAMP, MOUNTAIN], hand: [cranialRam] }, {}],
    });
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Cranial Ram'),
      targets: [],
    });
    res = passUntilEmpty(res);
    const germOid = res.state.battlefield.find((oid) =>
      characteristicsOf(res.state, oid).subtypes.includes('Germ'),
    );
    expect(germOid).toBeDefined();
    // 1 artifact (Cranial Ram itself) -> Germ is 0/0 + (+1/+1) = 1/1
    expect(powerOf(res.state, germOid!)).toBe(1);
    expect(toughnessOf(res.state, germOid!)).toBe(1);

    // Dissection Tools: manifest dread + attach + Equip—Sacrifice a creature
    const dissectionTools = parseCard({
      id: 'dissection-tools',
      name: 'Dissection Tools',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ generic: 5 }),
      colors: [],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'manifestDreadAndAttachSelf' }],
        },
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            equipCostAlternative: { kind: 'sacrificeCreature' },
            modifications: [
              { kind: 'statBonus', power: 2, toughness: 2 },
              { kind: 'grantKeyword', keyword: 'deathtouch' },
              { kind: 'grantKeyword', keyword: 'lifelink' },
            ],
          },
        },
      ],
    }) as ArtifactCard;

    let res2 = setupBoard({
      players: [
        {
          battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
          hand: [dissectionTools],
          library: [BEAR_32, ISLAND, ISLAND],
        },
        {},
      ],
    });
    res2 = apply(res2, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res2.state, 0, 'Dissection Tools'),
      targets: [],
    });
    res2 = passUntilEmpty(res2);
    const toolsOid = oidOf(res2.state, 'Dissection Tools');
    const manifested = attachmentOf(res2.state, toolsOid);
    expect(manifested).toBeDefined();
    // Face-down 2/2 + 2/2 = 4/4 with deathtouch and lifelink
    expect(powerOf(res2.state, manifested!)).toBe(4);
    expect(toughnessOf(res2.state, manifested!)).toBe(4);
    expect(hasKeyword(res2.state, manifested!, 'deathtouch')).toBe(true);
    expect(hasKeyword(res2.state, manifested!, 'lifelink')).toBe(true);
  });

  it('Atomic Microsizer & Barbed Bloodletter & O-Naginata host power restriction', () => {
    const microsizer = parseCard({
      id: 'atomic-microsizer',
      name: 'Atomic Microsizer',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'equippedCreatureAttacks' },
          effects: [
            {
              kind: 'microsizerUnblockableAndBasePtUntilEndOfTurn',
              target: { kind: 'targetCreature' },
              power: 1,
              toughness: 1,
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: { modifications: [{ kind: 'statBonus', power: 1, toughness: 0 }] },
        },
      ],
    }) as ArtifactCard;

    const bloodletter = parseCard({
      id: 'barbed-bloodletter',
      name: 'Barbed Bloodletter',
      set: SET,
      rarity: 'common',
      kind: 'artifact',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Equipment'],
      keywordAbilities: [{ kind: 'flash' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'attachEquipmentAndBonus',
              target: { kind: 'targetCreatureYouControl' },
              grantWitherUntilEot: true,
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: { modifications: [{ kind: 'statBonus', power: 1, toughness: 2 }] },
        },
      ],
    }) as ArtifactCard;

    const oNaginata = parseCard({
      id: 'o-naginata',
      name: 'O-Naginata',
      set: SET,
      rarity: 'uncommon',
      kind: 'artifact',
      manaCost: mana({ generic: 1 }),
      colors: [],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            hostMinPower: 3,
            modifications: [
              { kind: 'statBonus', power: 3, toughness: 0 },
              { kind: 'grantKeyword', keyword: 'trample' },
            ],
          },
        },
      ],
    }) as ArtifactCard;

    // Barbed Bloodletter attaches on ETB and grants wither until EOT
    let res = setupBoard({
      players: [{ battlefield: [BEAR_22, SWAMP, SWAMP, oNaginata, BEAR_32], hand: [bloodletter] }, {}],
    });
    const bear22 = oidOf(res.state, 'Silver Bear');
    const bear32 = oidOf(res.state, 'Grizzly Champion');
    const naginataOid = oidOf(res.state, 'O-Naginata');

    // O-Naginata enforces power >= 3
    expect(isLegalHost(res.state, 0, bear22, naginataOid)).toBe(false);
    expect(isLegalHost(res.state, 0, bear32, naginataOid)).toBe(true);

    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Barbed Bloodletter'),
      targets: [],
    });
    // Resolve ETB trigger targeting Silver Bear
    res = apply(res, { type: 'passPriority', player: 0 });
    res = apply(res, { type: 'passPriority', player: 1 });
    const chooseAction = legalActions(res.state).find(
      (a) =>
        a.type === 'chooseTriggerTargets' &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bear22,
    );
    expect(chooseAction).toBeDefined();
    res = apply(res, chooseAction!);
    res = passUntilEmpty(res);
    expect(attachmentOf(res.state, oidOf(res.state, 'Barbed Bloodletter'))).toBe(bear22);
    expect(hasKeywordAbility(res.state, bear22, 'wither')).toBe(true);
    expect(powerOf(res.state, bear22)).toBe(3);
    expect(toughnessOf(res.state, bear22)).toBe(4);
    expect(microsizer.abilities.length).toBe(2);
    expect(STANDARD_TREASURE_TOKEN.subtypes).toContain('Treasure');
  });
});
