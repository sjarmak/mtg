import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  canBlock,
  characteristicsOf,
  legalActions,
  lookupObject,
  pendingDecision,
  playerOf,
  powerOf,
  reduceAll,
  scenario,
  toughnessOf,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, creature, instant, sorcery } from './cards';
import { handOidOf, oidOf } from './helpers';

const apply = reduceAll;

function giantSolifuge(): Card {
  return parseCard({
    id: 'gpt-giant-solifuge',
    name: 'Giant Solifuge',
    rarity: 'rare',
    set: { code: 'GPT', collectorNumber: 143 },
    colors: ['R', 'G'],
    kind: 'creature',
    subtypes: ['Insect'],
    manaCost: { generic: 2, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false, hybrid: { 'R/G': 2 } },
    power: 4,
    toughness: 1,
    keywords: ['trample', 'haste'],
    keywordAbilities: [{ kind: 'shroud' }],
  });
}

function silhanaLedgewalker(): Card {
  return parseCard({
    id: 'gpt-silhana-ledgewalker',
    name: 'Silhana Ledgewalker',
    rarity: 'common',
    set: { code: 'GPT', collectorNumber: 94 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Elf', 'Rogue'],
    manaCost: mana({ generic: 1, G: 1 }),
    power: 1,
    toughness: 1,
    keywordAbilities: [{ kind: 'hexproof' }],
    printedKeywordReminders: ['hexproof'],
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: {
          kind: 'cantBeBlockedByFilter',
          blocker: { excludeKeywords: ['flying'] },
          printedExceptBy: true,
        },
      },
    ],
  });
}

function burningTreeBloodscale(): Card {
  return parseCard({
    id: 'gpt-burning-tree-bloodscale',
    name: 'Burning-Tree Bloodscale',
    rarity: 'common',
    set: { code: 'GPT', collectorNumber: 104 },
    colors: ['R', 'G'],
    kind: 'creature',
    subtypes: ['Lizard', 'Berserker'],
    manaCost: mana({ generic: 2, R: 1, G: 1 }),
    power: 2,
    toughness: 2,
    entryReplacement: {
      kind: 'entersWithCounters',
      counter: 'plusOnePlusOne',
      count: 1,
      onlyIfOpponentDealtDamageThisTurn: true,
    },
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 2, R: 1 }), tapSelf: false, sacrificeSelf: false },
        effects: [{ kind: 'cantBlockSourceThisTurn', target: { kind: 'targetCreature' } }],
      },
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 2, G: 1 }), tapSelf: false, sacrificeSelf: false },
        effects: [{ kind: 'blocksSourceThisTurnIfAble', target: { kind: 'targetCreature' } }],
      },
    ],
  });
}

function fearsomeTemper(): Card {
  return parseCard({
    id: 'bng-fearsome-temper',
    name: 'Fearsome Temper',
    rarity: 'common',
    set: { code: 'BNG', collectorNumber: 95 },
    colors: ['R'],
    kind: 'enchantment',
    subtypes: ['Aura'],
    manaCost: mana({ generic: 2, R: 1 }),
    aura: {
      enchant: 'creature',
      modifications: [
        { kind: 'statBonus', power: 2, toughness: 2 },
        {
          kind: 'grantActivatedAbility',
          ability: {
            kind: 'activated',
            cost: { mana: mana({ generic: 2, R: 1 }), tapSelf: false, sacrificeSelf: false },
            effects: [{ kind: 'cantBlockSourceThisTurn', target: { kind: 'targetCreature' } }],
          },
        },
      ],
    },
  });
}

function burningTreeShaman(): Card {
  return parseCard({
    id: 'gpt-burning-tree-shaman',
    name: 'Burning-Tree Shaman',
    rarity: 'rare',
    set: { code: 'GPT', collectorNumber: 105 },
    colors: ['R', 'G'],
    kind: 'creature',
    subtypes: ['Centaur', 'Shaman'],
    manaCost: mana({ generic: 1, R: 1, G: 1 }),
    power: 3,
    toughness: 4,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'activatesNonManaAbility' },
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'triggeringPlayer' } }],
      },
    ],
  });
}

function highlandBerserker(): Card {
  return parseCard({
    id: 'zen-highland-berserker',
    name: 'Highland Berserker',
    rarity: 'common',
    set: { code: 'ZEN', collectorNumber: 132 },
    colors: ['R'],
    kind: 'creature',
    subtypes: ['Human', 'Berserker', 'Ally'],
    manaCost: mana({ generic: 1, R: 1 }),
    power: 2,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'enters',
          subject: { controller: 'you', other: true, filter: { orSelf: true, subtypes: ['Ally'] } },
        },
        optional: true,
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'grantKeywordUntilEndOfTurn',
            keyword: 'firstStrike',
            target: { kind: 'noTarget' },
            scope: 'permanentsYouControl',
            scopeFilter: { subtypes: ['Ally'] },
            printedSubtypeCreatures: true,
          },
        ],
      },
    ],
  });
}

function akoumBattlesinger(): Card {
  return parseCard({
    id: 'wwk-akoum-battlesinger',
    name: 'Akoum Battlesinger',
    rarity: 'common',
    set: { code: 'WWK', collectorNumber: 71 },
    colors: ['R'],
    kind: 'creature',
    subtypes: ['Human', 'Berserker', 'Ally'],
    manaCost: mana({ generic: 1, R: 1 }),
    power: 1,
    toughness: 1,
    keywords: ['haste'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'enters',
          subject: { controller: 'you', other: true, filter: { orSelf: true, subtypes: ['Ally'] } },
        },
        optional: true,
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: 1,
            toughness: 0,
            target: { kind: 'noTarget' },
            scope: 'permanentsYouControl',
            scopeFilter: { subtypes: ['Ally'] },
            printedSubtypeCreatures: true,
          },
        ],
      },
    ],
  });
}

function hagraDiabolist(): Card {
  return parseCard({
    id: 'zen-hagra-diabolist',
    name: 'Hagra Diabolist',
    rarity: 'uncommon',
    set: { code: 'ZEN', collectorNumber: 95 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Ogre', 'Shaman', 'Ally'],
    manaCost: mana({ generic: 4, B: 1 }),
    power: 3,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'enters',
          subject: { controller: 'you', other: true, filter: { orSelf: true, subtypes: ['Ally'] } },
        },
        optional: true,
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'loseLife',
            amount: { kind: 'countMatching', filter: { subtypes: ['Ally'] } },
            target: { kind: 'targetPlayer' },
          },
        ],
      },
    ],
  });
}

function halimarExcavator(): Card {
  return parseCard({
    id: 'wwk-halimar-excavator',
    name: 'Halimar Excavator',
    rarity: 'common',
    set: { code: 'WWK', collectorNumber: 29 },
    colors: ['U'],
    kind: 'creature',
    subtypes: ['Human', 'Wizard', 'Ally'],
    manaCost: mana({ generic: 1, U: 1 }),
    power: 1,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'enters',
          subject: { controller: 'you', other: true, filter: { orSelf: true, subtypes: ['Ally'] } },
        },
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'millCards',
            count: { kind: 'countMatching', filter: { subtypes: ['Ally'] } },
            target: { kind: 'targetPlayer' },
            printedVariable: 'X',
          },
        ],
      },
    ],
  });
}

function turntimberRanger(): Card {
  return parseCard({
    id: 'zen-turntimber-ranger',
    name: 'Turntimber Ranger',
    rarity: 'rare',
    set: { code: 'ZEN', collectorNumber: 191 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Elf', 'Scout', 'Ranger', 'Ally'],
    manaCost: mana({ generic: 3, G: 2 }),
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'enters',
          subject: { controller: 'you', other: true, filter: { orSelf: true, subtypes: ['Ally'] } },
        },
        optional: true,
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'createToken',
            token: {
              name: 'Wolf',
              power: 2,
              toughness: 2,
              colors: ['G'],
              subtypes: ['Wolf'],
              keywords: [],
            },
            count: 1,
          },
          { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
        ],
      },
    ],
  });
}

function hadaFreeblade(): Card {
  return parseCard({
    id: 'wwk-hada-freeblade',
    name: 'Hada Freeblade',
    rarity: 'uncommon',
    set: { code: 'WWK', collectorNumber: 7 },
    colors: ['W'],
    kind: 'creature',
    subtypes: ['Human', 'Soldier', 'Ally'],
    manaCost: mana({ W: 1 }),
    power: 0,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'enters',
          subject: { controller: 'you', other: true, filter: { orSelf: true, subtypes: ['Ally'] } },
        },
        optional: true,
        effects: [
          { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
        ],
      },
    ],
  });
}

function passBoth(state: ReduceResult['state']): ReduceResult {
  const first = state.turn.priority;
  if (first === null) throw new Error('expected a player to hold priority');
  const second = first === 0 ? 1 : 0;
  return apply(state, [
    { type: 'passPriority', player: first },
    { type: 'passPriority', player: second },
  ]);
}

function answerOptional(state: ReduceResult['state'], accept: boolean): ReduceResult {
  const action = legalActions(state).find(
    (a): a is Extract<Action, { type: 'answerOptionalTrigger' }> =>
      a.type === 'answerOptionalTrigger' && a.accept === accept,
  );
  if (action === undefined) throw new Error(`no answerOptionalTrigger(${String(accept)}) action legal`);
  return apply(state, [action]);
}

function advanceToStep(
  state: ReduceResult['state'],
  targetStep: string,
  targetActive?: 0 | 1,
): ReduceResult['state'] {
  let current = state;
  for (let guard = 0; guard < 60; guard++) {
    if (
      current.turn.step === targetStep &&
      (targetActive === undefined || current.turn.active === targetActive)
    ) {
      return current;
    }
    const decision = pendingDecision(current);
    if (decision === null) break;
    const actions = legalActions(current);
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass !== undefined) {
      current = apply(current, [pass]).state;
      continue;
    }
    const noAttack = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    if (noAttack !== undefined) {
      current = apply(current, [noAttack]).state;
      continue;
    }
    const noBlock = actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
    if (noBlock !== undefined) {
      current = apply(current, [noBlock]).state;
      continue;
    }
    break;
  }
  return current;
}

describe('Wave 11A: Giant Solifuge and CR 702.18 Shroud', () => {
  it('casts with hybrid {R/G} mana and prevents targeting by both opponents and its own controller', () => {
    const solifuge = giantSolifuge();
    const pump = instant(
      'Giant Growth',
      [{ kind: 'pumpUntilEndOfTurn', power: 3, toughness: 3, target: { kind: 'targetCreature' } }],
      { G: 1 },
    );
    const bolt = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const bear = creature('Grizzly Bears', 2, 2);

    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[solifuge, pump], [bolt]],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: bear, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
      ],
    });

    // Cast Giant Solifuge using hybrid {2}{R/G}{R/G}.
    const solifugeHand = handOidOf(start.state, 0, solifuge.name);
    const cast = apply(start.state, [{ type: 'castSpell', player: 0, oid: solifugeHand, targets: [] }]);
    const entered = passBoth(cast.state);
    const solifugeOid = oidOf(entered.state, solifuge.name);
    const bearOid = oidOf(entered.state, bear.name);

    expect(characteristicsOf(entered.state, solifugeOid).keywords).toContain('haste');
    expect(characteristicsOf(entered.state, solifugeOid).keywords).toContain('trample');
    expect(characteristicsOf(entered.state, solifugeOid).keywordAbilities).toEqual([{ kind: 'shroud' }]);

    // Own controller can target Grizzly Bears with Giant Growth, NOT Giant Solifuge (CR 702.18a).
    const p0Actions = legalActions(entered.state);
    const pumpHand = handOidOf(entered.state, 0, pump.name);
    const pumpTargets = p0Actions
      .filter(
        (a): a is Extract<Action, { type: 'castSpell' }> => a.type === 'castSpell' && a.oid === pumpHand,
      )
      .map((a) => (a.targets[0]?.kind === 'permanent' ? a.targets[0].oid : null));
    expect(pumpTargets).toContain(bearOid);
    expect(pumpTargets).not.toContain(solifugeOid);

    // Opponent also cannot target Giant Solifuge with Shock.
    const passed = apply(entered.state, [{ type: 'passPriority', player: 0 }]);
    const boltHand = handOidOf(passed.state, 1, bolt.name);
    const boltTargets = legalActions(passed.state)
      .filter(
        (a): a is Extract<Action, { type: 'castSpell' }> => a.type === 'castSpell' && a.oid === boltHand,
      )
      .map((a) => (a.targets[0]?.kind === 'permanent' ? a.targets[0].oid : null));
    expect(boltTargets).toContain(bearOid);
    expect(boltTargets).not.toContain(solifugeOid);
  });

  it('fizzles a targeted spell under CR 608.2b if the target gains shroud in response, while board sweepers still affect it', () => {
    const solifuge = giantSolifuge();
    const bear = creature('Grizzly Bears', 2, 2);
    const bolt = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const grantShroud = instant(
      'Veil Instant',
      [{ kind: 'grantKeywordUntilEndOfTurn', keyword: 'shroud', target: { kind: 'targetCreature' } }],
      { U: 1 },
    );
    const wrath = sorcery(
      'Wrath Effect',
      [
        {
          kind: 'destroyPermanent',
          target: { kind: 'noTarget' },
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'] },
        },
      ],
      { generic: 2, W: 2 },
    );

    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[bolt, wrath], [grantShroud]],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 1 },
        { card: bear, controller: 1 },
        { card: solifuge, controller: 1 },
      ],
    });

    const bearOid = oidOf(start.state, bear.name);
    const solifugeOid = oidOf(start.state, solifuge.name);
    const boltHand = handOidOf(start.state, 0, bolt.name);
    const veilHand = handOidOf(start.state, 1, grantShroud.name);

    // P0 casts Shock targeting P1's Bear; P1 responds by granting Bear shroud -> Shock fizzles.
    const castBolt = apply(start.state, [
      { type: 'castSpell', player: 0, oid: boltHand, targets: [{ kind: 'permanent', oid: bearOid }] },
      { type: 'passPriority', player: 0 },
      { type: 'castSpell', player: 1, oid: veilHand, targets: [{ kind: 'permanent', oid: bearOid }] },
    ]);
    const afterVeil = passBoth(castBolt.state);
    const afterBolt = passBoth(afterVeil.state);

    // Bear survived because Shock was countered by CR 608.2b on resolution.
    expect(afterBolt.state.battlefield).toContain(bearOid);
    expect(lookupObject(afterBolt.state.objects, bearOid)?.damage).toBe(0);

    // Non-targeting Wrath still destroys both the shrouded Bear and Giant Solifuge.
    const wrathHand = handOidOf(afterBolt.state, 0, wrath.name);
    const castWrath = apply(afterBolt.state, [
      { type: 'castSpell', player: 0, oid: wrathHand, targets: [null] },
    ]);
    const afterWrath = passBoth(castWrath.state);
    expect(afterWrath.state.battlefield).not.toContain(bearOid);
    expect(afterWrath.state.battlefield).not.toContain(solifugeOid);
  });
});

describe('Wave 11A: Silhana Ledgewalker flying-only evasion (CR 509.1b)', () => {
  it('renders exact Oracle text and allows blocking only by creatures with flying (not reach)', () => {
    const ledgewalker = silhanaLedgewalker();
    expect(renderOracleText(ledgewalker)).toBe(
      "Hexproof (This creature can't be the target of spells or abilities your opponents control.)\nThis creature can't be blocked except by creatures with flying.",
    );

    const bear = creature('Ground Bear', 2, 2);
    const spider = creature('Giant Spider', 2, 4, { keywords: ['reach'] });
    const drake = creature('Wind Drake', 2, 2, { keywords: ['flying'] });

    const start = scenario({
      step: 'precombatMain',
      active: 0,
      battlefield: [
        { card: ledgewalker, controller: 0 },
        { card: bear, controller: 1 },
        { card: spider, controller: 1 },
        { card: drake, controller: 1 },
      ],
    });

    const lwOid = oidOf(start.state, ledgewalker.name);
    const bearOid = oidOf(start.state, bear.name);
    const spiderOid = oidOf(start.state, spider.name);
    const drakeOid = oidOf(start.state, drake.name);

    expect(canBlock(start.state, bearOid, lwOid)).toBe(false);
    expect(canBlock(start.state, spiderOid, lwOid)).toBe(false);
    expect(canBlock(start.state, drakeOid, lwOid)).toBe(true);
  });
});

describe('Wave 11A: Burning-Tree Bloodscale & Fearsome Temper pairwise block restriction (CR 509.1b / 509.1c)', () => {
  it('renders exact Oracle text, forbids blocking only the source, beats forced-block requirement, and expires at cleanup', () => {
    const bloodscale = burningTreeBloodscale();
    expect(renderOracleText(bloodscale)).toBe(
      "Bloodthirst 1 (If an opponent was dealt damage this turn, this creature enters with a +1/+1 counter on it.)\n{2}{R}: Target creature can't block this creature this turn.\n{2}{G}: Target creature blocks this creature this turn if able.",
    );

    const allyAttacker = creature('Hill Giant', 3, 3);
    const defender = creature('Wall Defender', 2, 4);

    const start = scenario({
      step: 'precombatMain',
      active: 0,
      battlefield: [
        { card: bloodscale, controller: 0 },
        { card: allyAttacker, controller: 0 },
        { card: defender, controller: 1 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    });

    const bloodscaleOid = oidOf(start.state, bloodscale.name);
    const allyOid = oidOf(start.state, allyAttacker.name);
    const defenderOid = oidOf(start.state, defender.name);

    expect(canBlock(start.state, defenderOid, bloodscaleOid)).toBe(true);
    expect(canBlock(start.state, defenderOid, allyOid)).toBe(true);

    // Activate {2}{R}: Target creature can't block this creature this turn.
    const actCantBlock = apply(start.state, [
      {
        type: 'activateAbility',
        player: 0,
        oid: bloodscaleOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: defenderOid }],
        sacrifices: [],
      },
    ]);
    const afterCantBlock = passBoth(actCantBlock.state);

    // Pairwise: defender cannot block Bloodscale, CAN still block Hill Giant.
    expect(canBlock(afterCantBlock.state, defenderOid, bloodscaleOid)).toBe(false);
    expect(canBlock(afterCantBlock.state, defenderOid, allyOid)).toBe(true);

    // Also activate {2}{G}: Target creature blocks this creature this turn if able.
    // CR 101.2 / CR 509.1b-c: restriction overrides requirement.
    const actMustBlock = apply(afterCantBlock.state, [
      {
        type: 'activateAbility',
        player: 0,
        oid: bloodscaleOid,
        abilityIndex: 1,
        targets: [{ kind: 'permanent', oid: defenderOid }],
        sacrifices: [],
      },
    ]);
    const afterBoth = passBoth(actMustBlock.state);
    expect(canBlock(afterBoth.state, defenderOid, bloodscaleOid)).toBe(false);

    // Advance to P1's precombatMain (past cleanup): restriction has expired.
    const nextTurn = advanceToStep(afterBoth.state, 'precombatMain', 1);
    expect(nextTurn.turnCombatRules).toHaveLength(0);
    expect(canBlock(nextTurn, defenderOid, bloodscaleOid)).toBe(true);
  });

  it('Fearsome Temper renders exact Oracle text and grants pairwise can-not-block to the enchanted creature', () => {
    const temper = fearsomeTemper();
    expect(renderOracleText(temper)).toBe(
      'Enchant creature\nEnchanted creature gets +2/+2 and has "{2}{R}: Target creature can\'t block this creature this turn."',
    );

    const host = creature('Grizzly Bears', 2, 2);
    const other = creature('Hill Giant', 3, 3);
    const defender = creature('Wall Defender', 2, 4);

    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[temper], []],
      battlefield: [
        { card: host, controller: 0 },
        { card: other, controller: 0 },
        { card: defender, controller: 1 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });

    const hostOid = oidOf(start.state, host.name);
    const otherOid = oidOf(start.state, other.name);
    const defenderOid = oidOf(start.state, defender.name);

    const cast = apply(start.state, [
      {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, temper.name),
        targets: [{ kind: 'permanent', oid: hostOid }],
      },
    ]);
    const attached = passBoth(cast.state);
    expect(powerOf(attached.state, hostOid)).toBe(4);
    expect(toughnessOf(attached.state, hostOid)).toBe(4);

    // Activate granted ability on the enchanted creature.
    const act = apply(attached.state, [
      {
        type: 'activateAbility',
        player: 0,
        oid: hostOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: defenderOid }],
        sacrifices: [],
      },
    ]);
    const resolved = passBoth(act.state);
    expect(canBlock(resolved.state, defenderOid, hostOid)).toBe(false);
    expect(canBlock(resolved.state, defenderOid, otherOid)).toBe(true);
  });
});

describe('Wave 11A: Burning-Tree Shaman non-mana ability trigger (CR 602.2 / 605.1a)', () => {
  it('renders exact Oracle text, ignores mana abilities, and damages whichever player activates a non-mana ability', () => {
    const shaman = burningTreeShaman();
    expect(renderOracleText(shaman)).toBe(
      "Whenever a player activates an ability that isn't a mana ability, this creature deals 1 damage to that player.",
    );

    const manaElf = parseCard({
      id: 'tst-llanowar-elves',
      name: 'Llanowar Elves',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 901 },
      colors: ['G'],
      kind: 'creature',
      subtypes: ['Elf', 'Druid'],
      manaCost: mana({ G: 1 }),
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
        },
      ],
    });

    const pinger = parseCard({
      id: 'tst-prodigal-pyromancer',
      name: 'Prodigal Pyromancer',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 902 },
      colors: ['R'],
      kind: 'creature',
      subtypes: ['Human', 'Wizard'],
      manaCost: mana({ generic: 2, R: 1 }),
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ],
    });

    const p1Pumper = parseCard({
      id: 'tst-rootwalla',
      name: 'Basking Rootwalla',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 903 },
      colors: ['G'],
      kind: 'creature',
      subtypes: ['Lizard'],
      manaCost: mana({ G: 1 }),
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'pumpUntilEndOfTurn', power: 2, toughness: 2, target: { kind: 'selfCreature' } }],
        },
      ],
    });

    const start = scenario({
      step: 'precombatMain',
      active: 0,
      battlefield: [
        { card: shaman, controller: 0 },
        { card: manaElf, controller: 0 },
        { card: pinger, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: p1Pumper, controller: 1 },
        { card: FOREST, controller: 1 },
        { card: FOREST, controller: 1 },
      ],
    });

    const forestOid = start.state.battlefield.find(
      (oid) =>
        lookupObject(start.state.objects, oid)?.card.name === 'Forest' &&
        lookupObject(start.state.objects, oid)?.controller === 0,
    )!;
    const elfOid = oidOf(start.state, manaElf.name);
    const pingerOid = oidOf(start.state, pinger.name);
    const pumperOid = oidOf(start.state, p1Pumper.name);

    // 1. Mana abilities (land tap + Llanowar Elves) do NOT trigger Burning-Tree Shaman.
    const afterMana = apply(start.state, [
      { type: 'activateManaAbility', player: 0, oid: forestOid, color: 'G' },
      { type: 'activateManaAbility', player: 0, oid: elfOid, color: 'G' },
    ]);
    expect(afterMana.state.stack).toHaveLength(0);
    expect(playerOf(afterMana.state, 0).life).toBe(20);
    expect(playerOf(afterMana.state, 1).life).toBe(20);

    // 2. Controller activates a non-mana ability -> Shaman triggers on top of stack and deals 1 damage to P0.
    const afterP0Act = apply(afterMana.state, [
      {
        type: 'activateAbility',
        player: 0,
        oid: pingerOid,
        abilityIndex: 0,
        targets: [{ kind: 'player', player: 1 }],
        sacrifices: [],
      },
    ]);
    expect(afterP0Act.state.stack).toHaveLength(2);
    const afterShamanRes = passBoth(afterP0Act.state);
    expect(playerOf(afterShamanRes.state, 0).life).toBe(19);
    expect(playerOf(afterShamanRes.state, 1).life).toBe(20);
    const afterPingerRes = passBoth(afterShamanRes.state);
    expect(playerOf(afterPingerRes.state, 1).life).toBe(19);

    // 3. Opponent activates a non-mana ability -> Shaman deals 1 damage to P1.
    const p1Priority = apply(afterPingerRes.state, [{ type: 'passPriority', player: 0 }]);
    const afterP1Act = apply(p1Priority.state, [
      {
        type: 'activateAbility',
        player: 1,
        oid: pumperOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      },
    ]);
    expect(afterP1Act.state.stack).toHaveLength(2);
    const afterP1Shaman = passBoth(afterP1Act.state);
    expect(playerOf(afterP1Shaman.state, 1).life).toBe(18);
    expect(playerOf(afterP1Shaman.state, 0).life).toBe(19);
  });

  it('triggers on planeswalker loyalty abilities under CR 605.1a', () => {
    const shaman = burningTreeShaman();
    const walker = parseCard({
      id: 'tst-test-walker',
      name: 'Chandra, Flame Walker',
      rarity: 'mythic',
      set: { code: 'TST', collectorNumber: 904 },
      colors: ['R'],
      kind: 'planeswalker',
      supertypes: ['legendary'],
      subtypes: ['Chandra'],
      manaCost: mana({ generic: 2, R: 2 }),
      startingLoyalty: 4,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
          loyaltyCost: 1,
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'targetPlayer' } }],
        },
      ],
    });

    const start = scenario({
      step: 'precombatMain',
      active: 0,
      battlefield: [
        { card: shaman, controller: 1 },
        { card: walker, controller: 0 },
      ],
    });

    const walkerOid = oidOf(start.state, walker.name);
    const activated = apply(start.state, [
      {
        type: 'activateAbility',
        player: 0,
        oid: walkerOid,
        abilityIndex: 0,
        targets: [{ kind: 'player', player: 1 }],
        sacrifices: [],
      },
    ]);
    expect(activated.state.stack).toHaveLength(2);
    const afterShaman = passBoth(activated.state);
    expect(playerOf(afterShaman.state, 0).life).toBe(19);
  });
});

describe('Wave 11A: Highland Berserker, Akoum Battlesinger, Hagra Diabolist, Halimar Excavator, and Turntimber Ranger', () => {
  it('Highland Berserker renders exact Oracle text and optionally grants first strike only to Allies you control until cleanup', () => {
    const berserker = highlandBerserker();
    const freeblade = hadaFreeblade();
    const bear = creature('Grizzly Bears', 2, 2);
    const enemyAlly = creature('Enemy Ally', 2, 2, { subtypes: ['Human', 'Ally'] });

    expect(renderOracleText(berserker)).toBe(
      'Whenever this creature or another Ally you control enters, you may have Ally creatures you control gain first strike until end of turn.',
    );

    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[berserker, freeblade], []],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: bear, controller: 0 },
        { card: enemyAlly, controller: 1 },
      ],
    });

    // Cast Highland Berserker -> self enters -> triggers optional grant.
    const castHb = apply(start.state, [
      { type: 'castSpell', player: 0, oid: handOidOf(start.state, 0, berserker.name), targets: [] },
    ]);
    const enteredHb = passBoth(castHb.state);
    expect(enteredHb.state.stack).toHaveLength(1);
    const resolveHb = passBoth(enteredHb.state);
    expect(pendingDecision(resolveHb.state)?.kind).toBe('optionalTrigger');

    // Accept: Highland Berserker gains first strike; Bear and enemy Ally do NOT.
    const accepted = answerOptional(resolveHb.state, true);
    const hbOid = oidOf(accepted.state, berserker.name);
    const bearOid = oidOf(accepted.state, bear.name);
    const enemyAllyOid = oidOf(accepted.state, enemyAlly.name);

    expect(characteristicsOf(accepted.state, hbOid).keywords).toContain('firstStrike');
    expect(characteristicsOf(accepted.state, bearOid).keywords).not.toContain('firstStrike');
    expect(characteristicsOf(accepted.state, enemyAllyOid).keywords).not.toContain('firstStrike');

    // Advance to P1's precombatMain (past cleanup): first strike expires!
    const nextTurn = advanceToStep(accepted.state, 'precombatMain', 1);
    expect(characteristicsOf(nextTurn, hbOid).keywords).not.toContain('firstStrike');

    // Advance back to P0's precombatMain and cast a second Ally (Hada Freeblade); declining grants nothing.
    const p0Turn2 = advanceToStep(nextTurn, 'precombatMain', 0);
    const castFreeblade = apply(p0Turn2, [
      { type: 'castSpell', player: 0, oid: handOidOf(p0Turn2, 0, freeblade.name), targets: [] },
    ]);
    const enteredFreeblade = passBoth(castFreeblade.state);
    // Both Highland Berserker and Hada Freeblade triggered on another Ally entering.
    let stateAfterOrder = enteredFreeblade.state;
    const orderPick = legalActions(stateAfterOrder).find((a) => a.type === 'chooseTriggerNext');
    if (orderPick !== undefined) {
      stateAfterOrder = apply(stateAfterOrder, [orderPick]).state;
    }
    expect(stateAfterOrder.stack).toHaveLength(2);
    // Resolve both triggers, declining both: neither Ally gains first strike.
    const firstPrompt = passBoth(stateAfterOrder);
    const firstDeclined = answerOptional(firstPrompt.state, false);
    const secondPrompt = passBoth(firstDeclined.state);
    const secondDeclined = answerOptional(secondPrompt.state, false);
    expect(characteristicsOf(secondDeclined.state, hbOid).keywords).not.toContain('firstStrike');
    expect(
      characteristicsOf(secondDeclined.state, oidOf(secondDeclined.state, freeblade.name)).keywords,
    ).not.toContain('firstStrike');
  });

  it('Akoum Battlesinger, Hagra Diabolist, and Halimar Excavator render exact Oracle text and scale with Allies you control', () => {
    const singer = akoumBattlesinger();
    const diabolist = hagraDiabolist();
    const excavator = halimarExcavator();

    expect(renderOracleText(singer)).toBe(
      'Haste\nWhenever this creature or another Ally you control enters, you may have Ally creatures you control get +1/+0 until end of turn.',
    );
    expect(renderOracleText(diabolist)).toBe(
      'Whenever this creature or another Ally you control enters, you may have target player lose life equal to the number of Allies you control.',
    );
    expect(renderOracleText(excavator)).toBe(
      'Whenever this creature or another Ally you control enters, target player mills X cards, where X is the number of Allies you control.',
    );

    const bear = creature('Grizzly Bears', 2, 2);
    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[singer], []],
      libraries: [[], [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS]],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: bear, controller: 0 },
        { card: diabolist, controller: 0 },
        { card: excavator, controller: 0 },
      ],
    });

    // Casting Akoum Battlesinger with Diabolist + Excavator already out -> 3 Allies total!
    const cast = apply(start.state, [
      { type: 'castSpell', player: 0, oid: handOidOf(start.state, 0, singer.name), targets: [] },
    ]);
    let current = passBoth(cast.state).state;
    // Put all 3 simultaneous Ally triggers on the stack, choosing target player 1 for Diabolist & Excavator.
    for (let guard = 0; guard < 16; guard++) {
      const actions = legalActions(current);
      const orderPick = actions.find((a) => a.type === 'chooseTriggerNext');
      if (orderPick !== undefined) {
        current = apply(current, [orderPick]).state;
        continue;
      }
      const targetPick = actions.find(
        (a): a is Extract<Action, { type: 'chooseTriggerTargets' }> =>
          a.type === 'chooseTriggerTargets' && a.targets[0]?.kind === 'player' && a.targets[0].player === 1,
      );
      if (targetPick !== undefined) {
        current = apply(current, [targetPick]).state;
        continue;
      }
      break;
    }
    // Resolve all 3 triggers, accepting all optional choices.
    for (
      let guard = 0;
      guard < 12 && (current.stack.length > 0 || pendingDecision(current)?.kind === 'optionalTrigger');
      guard++
    ) {
      const dec = pendingDecision(current);
      if (dec?.kind === 'optionalTrigger') {
        current = answerOptional(current, true).state;
      } else {
        current = passBoth(current).state;
      }
    }

    const singerOid = oidOf(current, singer.name);
    const bearOid = oidOf(current, bear.name);
    // Akoum Battlesinger pumped all 3 Allies +1/+0 (not Bear).
    expect(powerOf(current, singerOid)).toBe(2);
    expect(toughnessOf(current, singerOid)).toBe(1);
    expect(powerOf(current, bearOid)).toBe(2);
    // Hagra Diabolist made P1 lose 3 life (3 Allies controlled).
    expect(playerOf(current, 1).life).toBe(17);
    // Halimar Excavator milled 3 cards from P1's library.
    expect(playerOf(current, 1).graveyard).toHaveLength(3);
  });

  it('Turntimber Ranger renders exact Oracle text, optionally creates a 2/2 Wolf + +1/+1 counter, declines both when rejected, and still makes the Wolf if Ranger leaves before resolution', () => {
    const ranger = turntimberRanger();
    const ally = creature('Ally Scout', 1, 1, { cost: { G: 1 }, subtypes: ['Elf', 'Ally'] });
    const destroy = instant(
      'Doom Blade Effect',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { generic: 1 },
    );

    expect(renderOracleText(ranger)).toBe(
      'Whenever this creature or another Ally you control enters, you may create a 2/2 green Wolf creature token. If you do, put a +1/+1 counter on this creature.',
    );

    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[ranger, ally], [destroy]],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 1 },
      ],
    });

    // 1. Cast Turntimber Ranger -> enters -> accept -> creates 2/2 green Wolf + puts +1/+1 counter on Ranger.
    const castRanger = apply(start.state, [
      { type: 'castSpell', player: 0, oid: handOidOf(start.state, 0, ranger.name), targets: [] },
    ]);
    const enteredRanger = passBoth(castRanger.state);
    const prompt1 = passBoth(enteredRanger.state);
    expect(pendingDecision(prompt1.state)?.kind).toBe('optionalTrigger');

    const accepted1 = answerOptional(prompt1.state, true);
    const rangerOid = oidOf(accepted1.state, ranger.name);
    const wolves1 = accepted1.state.battlefield.filter(
      (oid) => lookupObject(accepted1.state.objects, oid)?.card.name === 'Wolf',
    );
    expect(wolves1).toHaveLength(1);
    expect(powerOf(accepted1.state, wolves1[0]!)).toBe(2);
    expect(toughnessOf(accepted1.state, wolves1[0]!)).toBe(2);
    expect(powerOf(accepted1.state, rangerOid)).toBe(3);
    expect(toughnessOf(accepted1.state, rangerOid)).toBe(3);
    // Wolf is not an Ally, so no recursive re-trigger occurred.
    expect(accepted1.state.stack).toHaveLength(0);

    // 2. Cast another Ally -> decline -> no second Wolf AND no second +1/+1 counter.
    const castAlly = apply(accepted1.state, [
      { type: 'castSpell', player: 0, oid: handOidOf(accepted1.state, 0, ally.name), targets: [] },
    ]);
    const enteredAlly = passBoth(castAlly.state);
    const prompt2 = passBoth(enteredAlly.state);
    const declined = answerOptional(prompt2.state, false);
    const wolves2 = declined.state.battlefield.filter(
      (oid) => lookupObject(declined.state.objects, oid)?.card.name === 'Wolf',
    );
    expect(wolves2).toHaveLength(1);
    expect(powerOf(declined.state, rangerOid)).toBe(3);

    // 3. CR 113.7a: if Turntimber Ranger is destroyed while its trigger is on the stack, accepting STILL creates the Wolf token.
    const startLeave = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[ally], [destroy]],
      battlefield: [
        { card: ranger, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 1 },
      ],
    });
    const rangerOid2 = oidOf(startLeave.state, ranger.name);
    const castAlly2 = apply(startLeave.state, [
      { type: 'castSpell', player: 0, oid: handOidOf(startLeave.state, 0, ally.name), targets: [] },
    ]);
    const triggered = passBoth(castAlly2.state);
    expect(triggered.state.stack).toHaveLength(1);

    const responded = apply(triggered.state, [
      { type: 'passPriority', player: 0 },
      {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(triggered.state, 1, destroy.name),
        targets: [{ kind: 'permanent', oid: rangerOid2 }],
      },
    ]);
    const afterDestroy = passBoth(responded.state);
    expect(afterDestroy.state.battlefield).not.toContain(rangerOid2);

    const prompt3 = passBoth(afterDestroy.state);
    const accepted3 = answerOptional(prompt3.state, true);
    const wolves3 = accepted3.state.battlefield.filter(
      (oid) => lookupObject(accepted3.state.objects, oid)?.card.name === 'Wolf',
    );
    expect(wolves3).toHaveLength(1);
    expect(powerOf(accepted3.state, wolves3[0]!)).toBe(2);
    expect(toughnessOf(accepted3.state, wolves3[0]!)).toBe(2);
  });
});
