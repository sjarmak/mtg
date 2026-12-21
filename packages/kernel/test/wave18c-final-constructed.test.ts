import { mana, type Card, type CreatureCard, type InstantCard, type SorceryCard } from '@mtg/dsl';
import {
  canBlock,
  counterCount,
  creaturesAssignCombatDamageByToughness,
  hasKeyword,
  hasKeywordAbility,
  hasSubtype,
  landProducesOnBattlefield,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type PlayerId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const set = { code: 'W18', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: { readonly players: readonly [SeatSpec, SeatSpec] }): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'w18c-test',
    active: 0,
    step: 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [[...(p0.library ?? [ISLAND, ISLAND, ISLAND])], [...(p1.library ?? [ISLAND, ISLAND, ISLAND])]],
  });
}

function passBoth(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 8; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') break;
    if (current.state.stack.length === 0) break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function advanceToStep(
  cur: ReduceResult,
  targetStep: GameState['turn']['step'],
  activePlayer?: PlayerId,
): ReduceResult {
  let current = cur;
  for (let i = 0; i < 160; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null) return current;
    if (
      current.state.turn.step === targetStep &&
      (activePlayer === undefined || current.state.turn.active === activePlayer) &&
      decision.kind === 'priority'
    ) {
      return current;
    }
    if (decision.kind === 'priority') {
      current = apply(current, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'declareAttackers') {
      current = apply(current, { type: 'declareAttackers', player: decision.player, attackers: [] });
    } else if (decision.kind === 'declareBlockers') {
      current = apply(current, { type: 'declareBlockers', player: decision.player, blocks: [] });
    } else if (decision.kind === 'discard') {
      current = apply(current, {
        type: 'discard',
        player: decision.player,
        oids: decision.hand.slice(0, decision.count),
      });
    } else {
      const opt = decision.options[0];
      if (opt === undefined) break;
      current = apply(current, opt);
    }
  }
  return current;
}

// ---------- Target Cards ----------

const empyrealVoyager: Card = {
  ...creature('Empyreal Voyager', 2, 3, { cost: { generic: 1, G: 1, U: 1 } }),
  id: 'w18-voyager',
  subtypes: ['Vedalken', 'Scout'],
  keywords: ['flying', 'trample'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfDealsCombatDamageToPlayer',
      effects: [{ kind: 'getEnergy', amount: { kind: 'triggeringDamageAmount' }, printedReminder: true }],
    },
  ],
};

const shieldedAetherThief: Card = {
  ...creature('Shielded Aether Thief', 0, 4, { cost: { generic: 1, U: 1 } }),
  id: 'w18-thief',
  subtypes: ['Vedalken', 'Rogue'],
  keywordAbilities: [{ kind: 'flash' }],
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'blocks', subject: { self: true, filter: {} } },
      effects: [{ kind: 'getEnergy', amount: 1, printedReminder: true }],
    },
    {
      kind: 'activated',
      cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false, payEnergy: 3 },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
};

const doran: Card = {
  ...creature('Doran, the Siege Tower', 0, 5, { cost: { W: 1, B: 1, G: 1 } }),
  id: 'w18-doran',
  supertypes: ['legendary'],
  subtypes: ['Treefolk', 'Shaman'],
  abilities: [{ kind: 'staticGameRule', rule: 'creaturesAssignCombatDamageByToughness' }],
};

const timberProtector: Card = {
  ...creature('Timber Protector', 4, 6, { cost: { generic: 4, G: 1 } }),
  id: 'w18-timber-protector',
  subtypes: ['Treefolk', 'Warrior'],
  abilities: [
    {
      kind: 'static',
      scope: 'otherCreaturesYouControl',
      subtype: 'Treefolk',
      modification: { kind: 'statBonus', power: 1, toughness: 1 },
    },
    {
      kind: 'static',
      scope: 'otherPermanentsYouControl',
      subtype: null,
      filter: { subtypes: ['Treefolk', 'Forest'] },
      modification: { kind: 'grantKeyword', keyword: 'indestructible' },
    },
  ],
};

const dauntlessDourbark: CreatureCard = {
  id: 'w18-dourbark',
  name: 'Dauntless Dourbark',
  kind: 'creature',
  artifact: false,
  manaCost: mana({ generic: 3, G: 1 }),
  colors: ['G'],
  supertypes: [],
  subtypes: ['Treefolk', 'Warrior'],
  power: 0,
  toughness: 0,
  keywords: [],
  characteristicPowerToughness: {
    kind: 'sumOfCountedStats',
    axes: 'both',
    counts: [
      { kind: 'filteredCount', zone: 'battlefield', whose: 'you', filter: { subtypes: ['Forest'] } },
      { kind: 'filteredCount', zone: 'battlefield', whose: 'you', filter: { subtypes: ['Treefolk'] } },
    ],
  },
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      enabledWhile: {
        kind: 'countComparison',
        comparison: 'GE',
        threshold: 1,
        count: {
          kind: 'filteredCount',
          zone: 'battlefield',
          whose: 'you',
          filter: { subtypes: ['Treefolk'] },
          excludeSource: true,
        },
      },
      modification: { kind: 'grantKeyword', keyword: 'trample' },
    },
  ],
  effects: [],
  costReduction: null,
  set,
  rarity: 'rare',
};

const forestTreefolkLand: Card = {
  id: 'w18-forest-treefolk',
  name: 'Murmuring Bosk Test',
  kind: 'land',
  colors: [],
  supertypes: [],
  subtypes: ['Forest', 'Treefolk'],
  producesMana: ['G'],
  keywords: [],
  abilities: [],
  effects: [],
  costReduction: null,
  set,
  rarity: 'rare',
};

const cribSwap: InstantCard = {
  id: 'w18-crib-swap',
  name: 'Crib Swap',
  kind: 'instant',
  kindred: true,
  manaCost: mana({ generic: 2, W: 1 }),
  colors: ['W'],
  supertypes: [],
  subtypes: ['Shapeshifter'],
  keywords: [],
  keywordAbilities: [{ kind: 'changeling' }],
  abilities: [],
  effects: [
    { kind: 'exileTarget', target: { kind: 'targetCreature' } },
    {
      kind: 'createToken',
      count: 1,
      target: { kind: 'thatCreaturesController' },
      token: {
        name: 'Shapeshifter',
        power: 1,
        toughness: 1,
        colors: [],
        subtypes: ['Shapeshifter'],
        keywords: [],
        keywordAbilities: [{ kind: 'changeling' }],
      },
    },
  ],
  costReduction: null,
  set,
  rarity: 'uncommon',
};

const faerieTrickery: InstantCard = {
  id: 'w18-faerie-trickery',
  name: 'Faerie Trickery',
  kind: 'instant',
  kindred: true,
  manaCost: mana({ generic: 1, U: 2 }),
  colors: ['U'],
  supertypes: [],
  subtypes: ['Faerie'],
  keywords: [],
  abilities: [],
  effects: [
    {
      kind: 'counterSpell',
      spellFilter: { excludeSubtypes: ['Faerie'] },
      destination: 'exile',
    },
  ],
  costReduction: null,
  set,
  rarity: 'common',
};

const silvergillAdept: CreatureCard = {
  ...(creature('Silvergill Adept', 2, 1, { cost: { generic: 1, U: 1 } }) as CreatureCard),
  id: 'w18-silvergill',
  subtypes: ['Merfolk', 'Wizard'],
  additionalCost: {
    revealMatchingOrPayMana: {
      filter: { subtypes: ['Merfolk'] },
      mana: mana({ generic: 3 }),
    },
  },
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
};

const tideshaperMystic: Card = {
  ...creature('Tideshaper Mystic', 1, 1, { cost: { U: 1 } }),
  id: 'w18-tideshaper',
  subtypes: ['Merfolk', 'Wizard'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
      activateOnlyDuringYourTurn: true,
      effects: [
        {
          kind: 'becomeChosenBasicLandTypeUntilEndOfTurn',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] } },
        },
      ],
    },
  ],
};

const deeptreadMerrow: Card = {
  ...creature('Deeptread Merrow', 2, 1, { cost: { generic: 1, U: 1 } }),
  id: 'w18-deeptread',
  subtypes: ['Merfolk', 'Rogue'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'grantLandwalkUntilEndOfTurn',
          landType: 'Island',
          target: { kind: 'selfCreature' },
          printedReminder: true,
        },
      ],
    },
  ],
};

const syggRiverGuide: Card = {
  ...creature('Sygg, River Guide', 2, 2, { cost: { W: 1, U: 1 } }),
  id: 'w18-sygg',
  supertypes: ['legendary'],
  subtypes: ['Merfolk', 'Wizard'],
  keywordAbilities: [{ kind: 'landwalk', landType: 'Island' }],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 1, W: 1 }), tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'grantProtectionFromChosenColorUntilEndOfTurn',
          target: { kind: 'targetPermanentYouControl', filter: { subtypes: ['Merfolk'] } },
        },
      ],
    },
  ],
};

const mirrorEntity: Card = {
  ...creature('Mirror Entity', 1, 1, { cost: { generic: 2, W: 1 } }),
  id: 'w18-mirror-entity',
  subtypes: ['Shapeshifter'],
  keywordAbilities: [{ kind: 'changeling' }],
  abilities: [
    {
      kind: 'activated',
      cost: {
        mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: true },
        tapSelf: false,
        sacrificeSelf: false,
      },
      effects: [
        {
          kind: 'setControlledCreaturesBasePtAndAllTypesUntilEndOfTurn',
          power: { kind: 'chosenX' },
          toughness: { kind: 'chosenX' },
        },
      ],
    },
  ],
};

const jaceFlipWalker: CreatureCard = {
  ...(creature("Jace, Vryn's Prodigy", 0, 2, { cost: { generic: 1, U: 1 } }) as CreatureCard),
  id: 'w18-jace',
  supertypes: ['legendary'],
  subtypes: ['Human', 'Wizard'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
      effects: [
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
        { kind: 'discardCards', count: 1, target: { kind: 'noTarget' } },
        {
          kind: 'exileAndReturnSelfTransformed',
          printedPronoun: 'him',
          printedSourceReference: 'cardNameBeforeComma',
          onlyIf: {
            condition: {
              kind: 'countComparison',
              comparison: 'GE',
              threshold: 5,
              count: { kind: 'filteredCount', zone: 'graveyard', whose: 'you', filter: {} },
            },
          },
        },
      ],
    },
  ],
  backFace: {
    kind: 'planeswalker',
    name: 'Jace, Telepath Unbound',
    colors: ['U'],
    supertypes: ['legendary'],
    subtypes: ['Jace'],
    startingLoyalty: 5,
    abilities: [
      {
        kind: 'activated',
        loyaltyCost: 1,
        cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: -2,
            toughness: 0,
            duration: 'untilYourNextTurn',
            target: { kind: 'targetCreature', count: 1 },
          },
        ],
      },
      {
        kind: 'activated',
        loyaltyCost: -3,
        cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
        effects: [
          {
            kind: 'grantCastFromGraveyardThisTurn',
            target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['instant', 'sorcery'] } },
            exileIfWouldGoToGraveyard: true,
          },
        ],
      },
      {
        kind: 'activated',
        loyaltyCost: -9,
        cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
        effects: [
          {
            kind: 'createEmblem',
            emblem: {
              name: 'Jace Emblem',
              triggers: [
                {
                  kind: 'triggered',
                  event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
                  effects: [{ kind: 'millCards', count: 5, target: { kind: 'targetOpponent' } }],
                },
              ],
            },
          },
        ],
      },
    ],
  },
};

const possessedSkaab: Card = {
  ...creature('Possessed Skaab', 3, 2, { cost: { generic: 3, U: 1, B: 1 } }),
  id: 'w18-skaab',
  subtypes: ['Zombie'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [
        {
          kind: 'returnToHand',
          target: {
            kind: 'targetCardInYourGraveyard',
            filter: { cardTypes: ['instant', 'sorcery', 'creature'] },
          },
        },
      ],
    },
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'thisCreature',
      modification: { kind: 'exileInsteadOfDying' },
    },
  ],
};

const undeadServant: Card = {
  ...creature('Undead Servant', 3, 2, { cost: { generic: 3, B: 1 } }),
  id: 'w18-undead-servant',
  subtypes: ['Zombie'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [
        {
          kind: 'createToken',
          count: {
            kind: 'filteredCount',
            zone: 'graveyard',
            whose: 'you',
            filter: { sameNameAsSource: true },
            printed: 'forEach',
          },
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
};

const macabreWaltz: SorceryCard = {
  id: 'w18-waltz',
  name: 'Macabre Waltz',
  kind: 'sorcery',
  manaCost: mana({ generic: 1, B: 1 }),
  colors: ['B'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [
    {
      kind: 'returnToHand',
      target: {
        kind: 'targetCardInYourGraveyard',
        filter: { cardTypes: ['creature'] },
        count: 2,
      },
    },
    { kind: 'discardCards', count: 1, target: { kind: 'noTarget' }, printedThenWithPrevious: true },
  ],
  costReduction: null,
  set,
  rarity: 'common',
};

const necromanticSummons: SorceryCard = {
  id: 'w18-summons',
  name: 'Necromantic Summons',
  kind: 'sorcery',
  manaCost: mana({ generic: 4, B: 1 }),
  colors: ['B'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [
    {
      kind: 'returnFromGraveyard',
      control: 'you',
      target: { kind: 'targetCardInAGraveyard', filter: { cardTypes: ['creature'] } },
      entersWithCountersIf: {
        condition: {
          kind: 'countComparison',
          comparison: 'GE',
          threshold: 2,
          count: {
            kind: 'filteredCount',
            zone: 'graveyard',
            whose: 'you',
            filter: { cardTypes: ['instant', 'sorcery'] },
          },
        },
        counter: 'plusOnePlusOne',
        count: 2,
        abilityWord: 'Spell mastery',
      },
    },
  ],
  costReduction: null,
  set,
  rarity: 'uncommon',
};

const shockSpell: InstantCard = {
  id: 'w18-shock',
  name: 'Shock',
  kind: 'instant',
  manaCost: mana({ R: 1 }),
  colors: ['R'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
  costReduction: null,
  set,
  rarity: 'common',
};

const destroyPermanentSpell: InstantCard = {
  id: 'w18-destroy',
  name: 'Vindicate Test',
  kind: 'instant',
  manaCost: mana({ B: 1 }),
  colors: ['B'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [{ kind: 'destroyPermanent', target: { kind: 'targetPermanent' } }],
  costReduction: null,
  set,
  rarity: 'rare',
};

const merfolkBear: Card = {
  ...creature('Merfolk Bear', 2, 2, { cost: { generic: 1, U: 1 } }),
  id: 'w18-merfolk-bear',
  subtypes: ['Merfolk'],
};

const treefolkBear: Card = {
  ...creature('Treefolk Bear', 2, 2, { cost: { generic: 1, G: 1 } }),
  id: 'w18-treefolk-bear',
  subtypes: ['Treefolk'],
};

const zeroZeroCreature: CreatureCard = {
  id: 'w18-zero-zero',
  name: 'Walking Ballista Test',
  kind: 'creature',
  artifact: true,
  manaCost: mana({ generic: 1 }),
  colors: [],
  supertypes: [],
  subtypes: ['Construct'],
  power: 0,
  toughness: 0,
  keywords: [],
  abilities: [],
  effects: [],
  costReduction: null,
  set,
  rarity: 'rare',
};

describe('Wave 18C kernel mechanics', () => {
  it('Empyreal Voyager grants energy equal to combat damage dealt to a player and Shielded Aether Thief blocks for energy and draws for 3 energy', () => {
    let cur = setupBoard({
      players: [
        { battlefield: [empyrealVoyager], library: [ISLAND, ISLAND] },
        { battlefield: [shieldedAetherThief], library: [ISLAND, ISLAND] },
      ],
    });
    const voyagerOid = oidOf(cur.state, 'Empyreal Voyager');
    cur = advanceToStep(cur, 'beginCombat', 0);
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: voyagerOid, defender: 1 }],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    cur = apply(cur, { type: 'declareBlockers', player: 1, blocks: [] });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    cur = passBoth(cur);
    expect(cur.state.players[1].life).toBe(18);
    expect(cur.state.players[0].energy ?? 0).toBe(2);

    // Shielded Aether Thief blocks an attacker -> gains 1 energy; cannot activate {T}, Pay {E}{E}{E} with only 1 energy
    let cur2 = setupBoard({
      players: [
        { battlefield: [merfolkBear], library: [ISLAND, ISLAND] },
        { battlefield: [shieldedAetherThief], library: [ISLAND, ISLAND] },
      ],
    });
    const attacker = oidOf(cur2.state, 'Merfolk Bear');
    const thief = oidOf(cur2.state, 'Shielded Aether Thief');
    cur2 = advanceToStep(cur2, 'beginCombat', 0);
    cur2 = apply(cur2, { type: 'passPriority', player: 0 });
    cur2 = apply(cur2, { type: 'passPriority', player: 1 });
    cur2 = apply(cur2, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: attacker, defender: 1 }],
    });
    cur2 = apply(cur2, { type: 'passPriority', player: 0 });
    cur2 = apply(cur2, { type: 'passPriority', player: 1 });
    cur2 = apply(cur2, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker: thief, attacker }],
    });
    cur2 = passBoth(cur2);
    expect(cur2.state.players[1].energy ?? 0).toBe(1);
    const p1Acts = legalActions(cur2.state).filter((a) => a.type === 'activateAbility' && a.oid === thief);
    expect(p1Acts).toHaveLength(0);
  });

  it('Doran, the Siege Tower makes all creatures assign combat damage equal to toughness', () => {
    const fourOne = creature('Glass Cannon', 4, 1, { cost: { R: 1 } });
    let cur = setupBoard({
      players: [
        { battlefield: [doran, fourOne], library: [FOREST, FOREST] },
        { battlefield: [shieldedAetherThief], library: [ISLAND, ISLAND] },
      ],
    });
    expect(creaturesAssignCombatDamageByToughness(cur.state)).toBe(true);
    const doranOid = oidOf(cur.state, 'Doran, the Siege Tower');
    const cannonOid = oidOf(cur.state, 'Glass Cannon');
    const thiefOid = oidOf(cur.state, 'Shielded Aether Thief');
    cur = advanceToStep(cur, 'beginCombat', 0);
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: doranOid, defender: 1 },
        { oid: cannonOid, defender: 1 },
      ],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    // Thief (0/4) blocks Glass Cannon (4/1) -> Thief deals 4 (kills 4/1), Glass Cannon deals 1 (Thief lives!)
    cur = apply(cur, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker: thiefOid, attacker: cannonOid }],
    });
    cur = passBoth(cur);
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    // Doran (0/5) unblocked deals 5 combat damage!
    expect(cur.state.players[1].life).toBe(15);
    expect(lookupObject(cur.state.objects, cannonOid)?.zone).toBe('graveyard');
    expect(lookupObject(cur.state.objects, thiefOid)?.zone).toBe('battlefield');
    expect(lookupObject(cur.state.objects, thiefOid)?.damage).toBe(1);
  });

  it('Timber Protector buffs other Treefolk and gives other Treefolk and Forests indestructible, while Dauntless Dourbark double-counts a Forest Treefolk', () => {
    let cur = setupBoard({
      players: [
        {
          battlefield: [timberProtector, dauntlessDourbark, forestTreefolkLand, FOREST, SWAMP],
          hand: [destroyPermanentSpell],
          library: [FOREST, FOREST],
        },
        { battlefield: [SWAMP], hand: [destroyPermanentSpell], library: [SWAMP, SWAMP] },
      ],
    });
    const protectorOid = oidOf(cur.state, 'Timber Protector');
    const dourbarkOid = oidOf(cur.state, 'Dauntless Dourbark');
    const boskOid = oidOf(cur.state, 'Murmuring Bosk Test');
    const forestOid = oidOf(cur.state, 'Forest');

    // Forests = 2 (Murmuring Bosk + Forest), Treefolk = 3 (Timber Protector + Dauntless Dourbark + Murmuring Bosk)
    // Sum = 5/5 base CDA + 1/1 from Timber Protector = 6/6!
    expect(powerOf(cur.state, dourbarkOid)).toBe(6);
    expect(toughnessOf(cur.state, dourbarkOid)).toBe(6);
    expect(hasKeyword(cur.state, dourbarkOid, 'trample')).toBe(true);

    // Timber Protector grants indestructible to OTHER Treefolk and Forests, NOT to itself
    expect(hasKeywordAbility(cur.state, dourbarkOid, 'indestructible')).toBe(true);
    expect(hasKeywordAbility(cur.state, boskOid, 'indestructible')).toBe(true);
    expect(hasKeywordAbility(cur.state, forestOid, 'indestructible')).toBe(true);
    expect(hasKeywordAbility(cur.state, protectorOid, 'indestructible')).toBe(false);

    // Destroying the Forest fails because it is indestructible
    const destroyOid = handOidOf(cur.state, 0, 'Vindicate Test');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: destroyOid,
      targets: [{ kind: 'permanent', oid: forestOid }],
    });
    cur = passBoth(cur);
    expect(lookupObject(cur.state.objects, forestOid)?.zone).toBe('battlefield');
  });

  it('Crib Swap creates a Changeling token for target controller and Faerie Trickery cannot target Faerie or Changeling spells', () => {
    let cur = setupBoard({
      players: [
        {
          battlefield: [PLAINS, PLAINS, PLAINS, ISLAND, ISLAND, MOUNTAIN],
          hand: [cribSwap, shockSpell],
          library: [PLAINS, PLAINS],
        },
        {
          battlefield: [treefolkBear, ISLAND, ISLAND, ISLAND, MOUNTAIN],
          hand: [faerieTrickery],
          library: [ISLAND, ISLAND],
        },
      ],
    });
    const bearOid = oidOf(cur.state, 'Treefolk Bear');
    const cribOid = handOidOf(cur.state, 0, 'Crib Swap');
    const trickeryOid = handOidOf(cur.state, 1, 'Faerie Trickery');

    // Cast Crib Swap targeting opponent's Treefolk Bear
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: cribOid,
      targets: [{ kind: 'permanent', oid: bearOid }, null],
    });
    // Pass priority to player 1: Faerie Trickery CANNOT target Crib Swap because Crib Swap has Changeling (is a Faerie)!
    cur = apply(cur, { type: 'passPriority', player: 0 });
    const counterCrib = legalActions(cur.state).filter(
      (a) => a.type === 'castSpell' && a.oid === trickeryOid,
    );
    expect(counterCrib).toHaveLength(0);

    // Resolve Crib Swap -> Treefolk Bear exiled, opponent gets a 1/1 Shapeshifter token with Changeling (all creature types)
    cur = apply(cur, { type: 'passPriority', player: 1 });
    expect(lookupObject(cur.state.objects, bearOid)?.zone).toBe('exile');
    const tokenOid = cur.state.battlefield.find(
      (oid) => lookupObject(cur.state.objects, oid)?.token === true,
    );
    expect(tokenOid).toBeDefined();
    expect(lookupObject(cur.state.objects, tokenOid!)?.controller).toBe(1);
    expect(hasKeywordAbility(cur.state, tokenOid!, 'changeling')).toBe(true);
    expect(hasSubtype(cur.state, tokenOid!, 'Merfolk')).toBe(true);
    expect(hasSubtype(cur.state, tokenOid!, 'Treefolk')).toBe(true);

    // Now player 0 casts Shock (non-Faerie): player 1 CAN counter it with Faerie Trickery and it gets EXILED!
    const shockOid = handOidOf(cur.state, 0, 'Shock');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: shockOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    const trickeryCast = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === trickeryOid);
    expect(trickeryCast).toBeDefined();
    cur = apply(cur, trickeryCast!);
    cur = passBoth(cur);
    expect(lookupObject(cur.state.objects, shockOid)?.zone).toBe('exile');
  });

  it('Silvergill Adept can be cast for {1}{U} by revealing a Merfolk or for {4}{U} without revealing', () => {
    // Case 1: Only {1}{U} available + Merfolk in hand -> legal ONLY with reveal
    let cur1 = setupBoard({
      players: [
        { battlefield: [ISLAND, ISLAND], hand: [silvergillAdept, merfolkBear], library: [ISLAND, ISLAND] },
        { library: [ISLAND, ISLAND] },
      ],
    });
    const adept1 = handOidOf(cur1.state, 0, 'Silvergill Adept');
    const merfolk1 = handOidOf(cur1.state, 0, 'Merfolk Bear');
    const casts1 = legalActions(cur1.state).filter((a) => a.type === 'castSpell' && a.oid === adept1);
    expect(casts1).toHaveLength(1);
    expect(casts1[0]?.type === 'castSpell' && casts1[0].reveals).toEqual([merfolk1]);
    cur1 = apply(cur1, casts1[0]!);
    cur1 = passBoth(cur1);
    expect(cur1.state.players[0].hand).toHaveLength(2);

    // Case 2: Only {1}{U} available + NO Merfolk in hand -> NOT legal
    const cur2 = setupBoard({
      players: [
        { battlefield: [ISLAND, ISLAND], hand: [silvergillAdept, treefolkBear], library: [ISLAND] },
        { library: [ISLAND] },
      ],
    });
    const adept2 = handOidOf(cur2.state, 0, 'Silvergill Adept');
    expect(legalActions(cur2.state).filter((a) => a.type === 'castSpell' && a.oid === adept2)).toHaveLength(
      0,
    );

    // Case 3: {4}{U} available + NO Merfolk in hand -> legal by paying {3} extra!
    let cur3 = setupBoard({
      players: [
        {
          battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
          hand: [silvergillAdept],
          library: [ISLAND, ISLAND],
        },
        { library: [ISLAND] },
      ],
    });
    const adept3 = handOidOf(cur3.state, 0, 'Silvergill Adept');
    const casts3 = legalActions(cur3.state).filter((a) => a.type === 'castSpell' && a.oid === adept3);
    expect(casts3).toHaveLength(1);
    expect(casts3[0]?.type === 'castSpell' && casts3[0].reveals).toBeUndefined();
    cur3 = apply(cur3, casts3[0]!);
    cur3 = passBoth(cur3);
    expect(lookupObject(cur3.state.objects, adept3)?.zone).toBe('battlefield');
    expect(cur3.state.players[0].hand).toHaveLength(1);
  });

  it('Tideshaper Mystic turns a Forest into an Island (CR 305.7), enabling Deeptread Merrow islandwalk, and Sygg grants protection from chosen color', () => {
    let cur = setupBoard({
      players: [
        {
          battlefield: [tideshaperMystic, deeptreadMerrow, syggRiverGuide, ISLAND, PLAINS, PLAINS],
          library: [ISLAND, ISLAND],
        },
        {
          battlefield: [FOREST, treefolkBear],
          library: [FOREST, FOREST],
        },
      ],
    });
    const mysticOid = oidOf(cur.state, 'Tideshaper Mystic');
    const merrowOid = oidOf(cur.state, 'Deeptread Merrow');
    const syggOid = oidOf(cur.state, 'Sygg, River Guide');
    const oppForest = oidOf(cur.state, 'Forest');
    const oppBear = oidOf(cur.state, 'Treefolk Bear');

    expect(landProducesOnBattlefield(cur.state, oppForest)).toEqual(['G']);
    expect(canBlock(cur.state, oppBear, syggOid)).toBe(true);

    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: mysticOid,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: oppForest }],
      sacrifices: [],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    expect(pendingDecision(cur.state)?.kind).toBe('basicLandType');
    cur = apply(cur, { type: 'chooseBasicLandType', player: 0, landType: 'Island' });

    expect(hasSubtype(cur.state, oppForest, 'Island')).toBe(true);
    expect(hasSubtype(cur.state, oppForest, 'Forest')).toBe(false);
    expect(landProducesOnBattlefield(cur.state, oppForest)).toEqual(['U']);
    expect(canBlock(cur.state, oppBear, syggOid)).toBe(false);

    expect(canBlock(cur.state, oppBear, merrowOid)).toBe(true);
    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: merrowOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    });
    cur = passBoth(cur);
    expect(canBlock(cur.state, oppBear, merrowOid)).toBe(false);

    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: syggOid,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: merrowOid }],
      sacrifices: [],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    expect(pendingDecision(cur.state)?.kind).toBe('protectionColor');
    cur = apply(cur, { type: 'chooseProtectionColor', player: 0, color: 'G' });
    expect(hasKeywordAbility(cur.state, merrowOid, 'protection')).toBe(true);

    // Tideshaper Mystic cannot activate during opponent's turn
    const oppTurn = advanceToStep(cur, 'precombatMain', 1);
    const mysticOnOppTurn = legalActions(oppTurn.state).filter(
      (a) => a.type === 'activateAbility' && a.oid === mysticOid,
    );
    expect(mysticOnOppTurn).toHaveLength(0);
    // And after cleanup, Forest reverted back to Forest producing {G}!
    expect(hasSubtype(oppTurn.state, oppForest, 'Forest')).toBe(true);
    expect(hasSubtype(oppTurn.state, oppForest, 'Island')).toBe(false);
    expect(landProducesOnBattlefield(oppTurn.state, oppForest)).toEqual(['G']);
  });

  it('Mirror Entity sets base P/T to X/X and grants all creature types (including X=4 and X=0)', () => {
    let cur = setupBoard({
      players: [
        {
          battlefield: [mirrorEntity, merfolkBear, PLAINS, PLAINS, PLAINS, PLAINS],
          library: [PLAINS, PLAINS],
        },
        { library: [PLAINS, PLAINS] },
      ],
    });
    const entityOid = oidOf(cur.state, 'Mirror Entity');
    const bearOid = oidOf(cur.state, 'Merfolk Bear');
    expect(hasSubtype(cur.state, bearOid, 'Treefolk')).toBe(false);

    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: entityOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
      x: 4,
    });
    cur = passBoth(cur);
    expect(powerOf(cur.state, bearOid)).toBe(4);
    expect(toughnessOf(cur.state, bearOid)).toBe(4);
    expect(powerOf(cur.state, entityOid)).toBe(4);
    expect(hasSubtype(cur.state, bearOid, 'Treefolk')).toBe(true);
    expect(hasSubtype(cur.state, bearOid, 'Dragon')).toBe(true);

    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: entityOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
      x: 0,
    });
    cur = passBoth(cur);
    expect(lookupObject(cur.state.objects, bearOid)?.zone).toBe('graveyard');
    expect(lookupObject(cur.state.objects, entityOid)?.zone).toBe('graveyard');
  });

  it("Jace, Vryn's Prodigy loots and transforms at 5+ graveyard cards into Jace, Telepath Unbound with +1 and -3 graveyard cast + exile replacement", () => {
    let cur = setupBoard({
      players: [
        {
          battlefield: [jaceFlipWalker, MOUNTAIN, MOUNTAIN],
          hand: [PLAINS],
          graveyard: [shockSpell, ISLAND, ISLAND, ISLAND],
          library: [PLAINS, PLAINS, PLAINS],
        },
        {
          battlefield: [merfolkBear],
          library: [FOREST, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST],
        },
      ],
    });
    const jaceOid = oidOf(cur.state, "Jace, Vryn's Prodigy");
    const bearOid = oidOf(cur.state, 'Merfolk Bear');
    const gyShockOid = cur.state.players[0].graveyard.find(
      (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Shock',
    )!;

    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: jaceOid,
      abilityIndex: 0,
      targets: [null, null, null],
      sacrifices: [],
    });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    const discardDec = pendingDecision(cur.state);
    expect(discardDec?.kind).toBe('handDiscard');
    cur = apply(cur, discardDec!.options[0]!);

    const jaceObj = lookupObject(cur.state.objects, jaceOid);
    expect(jaceObj?.zone).toBe('battlefield');
    expect(jaceObj?.faceCard?.name).toBe('Jace, Telepath Unbound');
    expect(counterCount(jaceObj!.counters, 'loyalty')).toBe(5);

    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: jaceOid,
      abilityIndex: 1,
      targets: [{ kind: 'card', oid: gyShockOid }],
      sacrifices: [],
    });
    cur = passBoth(cur);
    expect(counterCount(lookupObject(cur.state.objects, jaceOid)!.counters, 'loyalty')).toBe(2);

    const gyCast = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === gyShockOid &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(gyCast).toBeDefined();
    cur = apply(cur, gyCast!);
    cur = passBoth(cur);
    expect(cur.state.players[1].life).toBe(18);
    expect(lookupObject(cur.state.objects, gyShockOid)?.zone).toBe('exile');

    // Advance to player 0's next precombatMain and activate +1 on opponent's Merfolk Bear (-2/-0 until your next turn)
    cur = advanceToStep(cur, 'precombatMain', 1);
    cur = advanceToStep(cur, 'precombatMain', 0);
    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: jaceOid,
      abilityIndex: 0,
      targets: [null],
      multiTargets: { 0: [{ kind: 'permanent', oid: bearOid }] },
      sacrifices: [],
    });
    cur = passBoth(cur);
    expect(powerOf(cur.state, bearOid)).toBe(0);
    expect(toughnessOf(cur.state, bearOid)).toBe(2);
    cur = advanceToStep(cur, 'precombatMain', 1);
    expect(powerOf(cur.state, bearOid)).toBe(0);
    cur = advanceToStep(cur, 'precombatMain', 0);
    expect(powerOf(cur.state, bearOid)).toBe(2);
  });

  it('Possessed Skaab exiles itself instead of dying, Undead Servant scales tokens by same-name graveyard cards, Macabre Waltz returns up to 2 then discards, and Necromantic Summons applies Spell mastery entry counters', () => {
    // 1. Possessed Skaab exiles itself instead of dying
    let skaabCur = setupBoard({
      players: [
        { battlefield: [possessedSkaab, SWAMP], hand: [destroyPermanentSpell], library: [SWAMP] },
        { library: [SWAMP] },
      ],
    });
    const skaabOid = oidOf(skaabCur.state, 'Possessed Skaab');
    const killOid = handOidOf(skaabCur.state, 0, 'Vindicate Test');
    skaabCur = apply(skaabCur, {
      type: 'castSpell',
      player: 0,
      oid: killOid,
      targets: [{ kind: 'permanent', oid: skaabOid }],
    });
    skaabCur = passBoth(skaabCur);
    expect(lookupObject(skaabCur.state.objects, skaabOid)?.zone).toBe('exile');

    // 2. Undead Servant creates 2/2 Zombies equal to copies of Undead Servant in your graveyard
    let servantCur = setupBoard({
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP, SWAMP],
          hand: [undeadServant],
          graveyard: [undeadServant, undeadServant, merfolkBear],
          library: [SWAMP],
        },
        { library: [SWAMP] },
      ],
    });
    const servantOid = handOidOf(servantCur.state, 0, 'Undead Servant');
    servantCur = apply(servantCur, {
      type: 'castSpell',
      player: 0,
      oid: servantOid,
      targets: [],
    });
    servantCur = passBoth(servantCur);
    const zombieTokens = servantCur.state.battlefield.filter(
      (oid) => lookupObject(servantCur.state.objects, oid)?.token === true,
    );
    expect(zombieTokens).toHaveLength(2);

    // 3. Macabre Waltz returns up to 2 target creature cards then discards a card
    let waltzCur = setupBoard({
      players: [
        {
          battlefield: [SWAMP, SWAMP],
          hand: [macabreWaltz],
          graveyard: [merfolkBear, treefolkBear],
          library: [SWAMP],
        },
        { library: [SWAMP] },
      ],
    });
    const waltzOid = handOidOf(waltzCur.state, 0, 'Macabre Waltz');
    const gyCreatures = [...waltzCur.state.players[0].graveyard];
    waltzCur = apply(waltzCur, {
      type: 'castSpell',
      player: 0,
      oid: waltzOid,
      targets: [null, null],
      multiTargets: {
        0: gyCreatures.map((oid) => ({ kind: 'card' as const, oid })),
      },
    });
    waltzCur = apply(waltzCur, { type: 'passPriority', player: 0 });
    waltzCur = apply(waltzCur, { type: 'passPriority', player: 1 });
    const waltzDiscard = pendingDecision(waltzCur.state);
    expect(waltzDiscard?.kind).toBe('handDiscard');
    expect(waltzCur.state.players[0].hand).toHaveLength(2);
    waltzCur = apply(waltzCur, waltzDiscard!.options[0]!);
    expect(waltzCur.state.players[0].hand).toHaveLength(1);

    // 4. Necromantic Summons with Spell mastery (2 instants/sorceries in graveyard) rescues a 0/0 from opponent's graveyard as a 2/2!
    let summonsCur = setupBoard({
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP],
          hand: [necromanticSummons],
          graveyard: [shockSpell, macabreWaltz],
          library: [SWAMP],
        },
        { graveyard: [zeroZeroCreature], library: [SWAMP] },
      ],
    });
    const summonsOid = handOidOf(summonsCur.state, 0, 'Necromantic Summons');
    const targetZeroZero = summonsCur.state.players[1].graveyard[0]!;
    summonsCur = apply(summonsCur, {
      type: 'castSpell',
      player: 0,
      oid: summonsOid,
      targets: [{ kind: 'card', oid: targetZeroZero }],
    });
    summonsCur = passBoth(summonsCur);
    const raised = lookupObject(summonsCur.state.objects, targetZeroZero);
    expect(raised?.zone).toBe('battlefield');
    expect(raised?.controller).toBe(0);
    expect(counterCount(raised!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(summonsCur.state, targetZeroZero)).toBe(2);
    expect(toughnessOf(summonsCur.state, targetZeroZero)).toBe(2);
  });
});
