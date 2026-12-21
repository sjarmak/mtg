import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '@mtg/dsl';
import {
  characteristicsOf,
  devotionAmount,
  hasCardType,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
  type Action,
  type GameState,
} from '@mtg/kernel';
import { creature, ISLAND, lands, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { handOidOf, oidOf } from './helpers';

const CYCLOPS_GLADIATOR = parseCard({
  kind: 'creature',
  id: 'm11-cyclops-gladiator',
  name: 'Cyclops Gladiator',
  rarity: 'rare',
  set: { code: 'M11', collectorNumber: 131 },
  manaCost: { generic: 1, R: 3 },
  colors: ['R'],
  subtypes: ['Cyclops', 'Warrior'],
  power: 4,
  toughness: 4,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      optional: true,
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'dealDamage',
          amount: { kind: 'sourcePower' },
          target: { kind: 'targetCreatureDefendingPlayerControls' },
        },
        {
          kind: 'dealDamage',
          amount: { kind: 'thatCreaturePower' },
          target: { kind: 'selfPermanent' },
          source: 'thatCreature',
        },
      ],
    },
  ],
});

const MASS_POLYMORPH = parseCard({
  kind: 'sorcery',
  id: 'm11-mass-polymorph',
  name: 'Mass Polymorph',
  rarity: 'rare',
  set: { code: 'M11', collectorNumber: 64 },
  manaCost: { generic: 5, U: 1 },
  colors: ['U'],
  effects: [
    {
      kind: 'exileTarget',
      scope: 'permanentsYouControl',
      scopeFilter: { cardTypes: ['creature'] },
      target: { kind: 'noTarget' },
    },
    {
      kind: 'revealUntilCreatureCards',
      count: { kind: 'permanentsExiledThisResolution' },
    },
  ],
});

const MOGISS_MARAUDER = parseCard({
  kind: 'creature',
  id: 'ths-mogiss-marauder',
  name: "Mogis's Marauder",
  rarity: 'uncommon',
  set: { code: 'THS', collectorNumber: 97 },
  manaCost: { generic: 2, B: 1 },
  colors: ['B'],
  subtypes: ['Human', 'Berserker'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'intimidate',
          additionalKeywords: ['haste'],
          printedReminder: 'alternate',
          target: {
            kind: 'targetCreature',
            countDevotion: 'B',
            printedDevotionReminder: true,
          },
        },
      ],
    },
  ],
});

const THASSA = parseCard({
  kind: 'creature',
  id: 'ths-thassa',
  name: 'Thassa, God of the Sea',
  rarity: 'mythic',
  set: { code: 'THS', collectorNumber: 66 },
  supertypes: ['legendary'],
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  enchantment: true,
  subtypes: ['God'],
  power: 5,
  toughness: 5,
  keywordAbilities: [{ kind: 'indestructible' }],
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'cardNameBeforeComma',
      enabledWhile: {
        kind: 'devotionLessThan',
        colors: ['U'],
        lessThan: 5,
        printedReminder: true,
      },
      modification: { kind: 'notACreature' },
    },
    {
      kind: 'triggered',
      condition: 'beginningOfYourUpkeep',
      effects: [{ kind: 'scry', count: 1 }],
    },
    {
      kind: 'activated',
      cost: { mana: { generic: 1, U: 1 }, tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'cantBeBlockedThisTurn',
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
    },
  ],
});

const ATHREOS = parseCard({
  kind: 'creature',
  id: 'jou-athreos',
  name: 'Athreos, God of Passage',
  rarity: 'mythic',
  set: { code: 'JOU', collectorNumber: 146 },
  supertypes: ['legendary'],
  manaCost: { generic: 1, W: 1, B: 1 },
  colors: ['W', 'B'],
  enchantment: true,
  subtypes: ['God'],
  power: 5,
  toughness: 4,
  keywordAbilities: [{ kind: 'indestructible' }],
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'cardNameBeforeComma',
      enabledWhile: {
        kind: 'devotionLessThan',
        colors: ['W', 'B'],
        lessThan: 7,
      },
      modification: { kind: 'notACreature' },
    },
    {
      kind: 'triggered',
      condition: 'controlledCreatureDies',
      effects: [],
      returnOwnedCreatureUnlessOpponentPaysLife: { payLife: 3 },
    },
  ],
});

const MURDER = parseCard({
  kind: 'instant',
  id: 'test-murder',
  name: 'Murder',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 901 },
  manaCost: { generic: 1, B: 2 },
  colors: ['B'],
  effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
});

const ACT_OF_TREASON = parseCard({
  kind: 'sorcery',
  id: 'test-act-of-treason',
  name: 'Act of Treason',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 902 },
  manaCost: { generic: 2, R: 1 },
  colors: ['R'],
  effects: [
    { kind: 'gainControlUntilEndOfTurn', target: { kind: 'targetCreature' } },
    { kind: 'untapPermanent', target: { kind: 'thatCreature' } },
    { kind: 'grantKeywordUntilEndOfTurn', keyword: 'haste', target: { kind: 'thatCreature' } },
  ],
});

const BLUE_DEVOTION_THREE = creature('Blue Pillar', 2, 2, { cost: { U: 3 } });
const BLUE_DEVOTION_ONE = creature('Blue Spark', 1, 1, { cost: { U: 1 } });
const BLACK_DEVOTION_TWO = creature('Black Pillar', 2, 2, { cost: { B: 2 } });
const HYBRID_WB = parseCard({
  kind: 'creature',
  id: 'test-hybrid-wb',
  name: 'Orzhov Guildmage',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 903 },
  manaCost: { hybrid: { 'W/B': 2 } },
  colors: ['W', 'B'],
  subtypes: ['Human', 'Wizard'],
  power: 2,
  toughness: 2,
});
const WHITE_CREATURE = creature('White Knight', 2, 2, { cost: { W: 2 } });
const ARTIFACT_CREATURE = parseCard({
  kind: 'creature',
  id: 'test-artifact-creature',
  name: 'Iron Myr',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 904 },
  manaCost: { generic: 2 },
  colors: [],
  artifact: true,
  subtypes: ['Myr'],
  power: 1,
  toughness: 1,
});

function controlledLands(card: ReturnType<typeof parseCard>, count: number, controller: 0 | 1) {
  return lands(card, count).map((land) => ({ card: land, controller }));
}

function passBoth(state: GameState): GameState {
  const first = state.turn.priority;
  if (first === null) throw new Error('expected priority');
  const second = first === 0 ? 1 : 0;
  return reduceAll(state, [
    { type: 'passPriority', player: first },
    { type: 'passPriority', player: second },
  ]).state;
}

function requireDecision(state: GameState) {
  const decision = pendingDecision(state);
  if (decision === null) throw new Error('expected pending decision');
  return decision;
}

function advanceToStep(state: GameState, targetStep: GameState['turn']['step']): GameState {
  let current = state;
  for (let i = 0; i < 40 && current.turn.step !== targetStep; i += 1) {
    const decision = requireDecision(current);
    if (decision.kind === 'priority') {
      current = reduce(current, { type: 'passPriority', player: decision.player }).state;
    } else if (decision.kind === 'declareAttackers') {
      current = reduce(current, { type: 'declareAttackers', player: decision.player, attackers: [] }).state;
    } else {
      throw new Error(`unexpected decision ${decision.kind}`);
    }
  }
  expect(current.turn.step).toBe(targetStep);
  return current;
}

describe('M11 Draft 249/249 mechanics: Cyclops Gladiator & Mass Polymorph', () => {
  it('Cyclops Gladiator: accepting deals mutual power damage; declining deals none', () => {
    const defender = creature('Defender 3/5', 3, 5, { cost: { generic: 3 } });
    const start = scenario({
      step: 'declareAttackers',
      battlefield: [
        { card: CYCLOPS_GLADIATOR, controller: 0 },
        { card: defender, controller: 1 },
      ],
    }).state;
    const gladiatorOid = oidOf(start, 'Cyclops Gladiator');
    const defenderOid = oidOf(start, 'Defender 3/5');

    const attacked = reduce(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: gladiatorOid, defender: 1 }],
    }).state;
    const targetDecision = requireDecision(attacked);
    expect(targetDecision.kind).toBe('triggerTargets');
    if (targetDecision.kind !== 'triggerTargets') throw new Error('expected triggerTargets');

    const aimed = reduce(attacked, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: targetDecision.oid,
      targets: [{ kind: 'permanent', oid: defenderOid }, null],
    }).state;

    const awaiting = passBoth(aimed);
    const opt = requireDecision(awaiting);
    expect(opt.kind).toBe('optionalTrigger');
    if (opt.kind !== 'optionalTrigger') throw new Error('expected optionalTrigger');

    // Accept: Gladiator deals 4 to Defender (4/5), Defender deals 3 to Gladiator (3/4).
    const accepted = reduce(awaiting, {
      type: 'answerOptionalTrigger',
      player: 0,
      oid: opt.oid,
      accept: true,
    }).state;
    expect(lookupObject(accepted.objects, defenderOid)?.damage).toBe(4);
    expect(lookupObject(accepted.objects, gladiatorOid)?.damage).toBe(3);

    // Decline: neither takes damage.
    const declined = reduce(awaiting, {
      type: 'answerOptionalTrigger',
      player: 0,
      oid: opt.oid,
      accept: false,
    }).state;
    expect(lookupObject(declined.objects, defenderOid)?.damage).toBe(0);
    expect(lookupObject(declined.objects, gladiatorOid)?.damage).toBe(0);
  });

  it('Mass Polymorph exiles controlled creatures, puts that many library creatures into play, and shuffles rest', () => {
    const bearsA = creature('Grizzly A', 2, 2, { cost: { generic: 1, G: 1 } });
    const bearsB = creature('Grizzly B', 2, 2, { cost: { generic: 1, G: 1 } });
    const hitA = creature('Polymorph Hit A', 5, 5, { cost: { generic: 4 } });
    const hitB = creature('Polymorph Hit B', 6, 6, { cost: { generic: 5 } });
    const hitC = creature('Polymorph Hit C', 7, 7, { cost: { generic: 6 } });

    const start = scenario({
      battlefield: [
        ...controlledLands(ISLAND, 6, 0),
        { card: bearsA, controller: 0 },
        { card: bearsB, controller: 0 },
      ],
      hands: [[MASS_POLYMORPH], []],
      libraries: [[ISLAND, hitA, ISLAND, hitB, hitC], []],
    }).state;

    const spellOid = handOidOf(start, 0, 'Mass Polymorph');
    const cast = reduce(start, { type: 'castSpell', player: 0, oid: spellOid, targets: [null, null] }).state;
    const resolved = passBoth(cast);

    expect(resolved.exile.map((oid) => lookupObject(resolved.objects, oid)?.card.name)).toEqual([
      'Grizzly A',
      'Grizzly B',
    ]);
    const battlefieldCreatures = resolved.battlefield
      .map((oid) => lookupObject(resolved.objects, oid)?.card.name)
      .filter((name) => name !== 'Island');
    expect(battlefieldCreatures).toEqual(['Polymorph Hit A', 'Polymorph Hit B']);
    // Third creature card stays in library along with the 2 shuffled Islands = 3 cards in library.
    expect(resolved.players[0].library.length).toBe(3);
  });
});

describe("THS | Black-Red Minotaurs unlocker: Mogis's Marauder", () => {
  it('grants intimidate and haste to up to X creatures where X is devotion to black', () => {
    expect(renderOracleText(MOGISS_MARAUDER)).toBe(
      "When this creature enters, up to X target creatures each gain intimidate and haste until end of turn, where X is your devotion to black. (A creature with intimidate can't be blocked except by artifact creatures and/or creatures that share a color with it. Each {B} in the mana costs of permanents you control counts toward your devotion to black.)",
    );

    const redBear = creature('Red Raider', 2, 2, { cost: { generic: 1, R: 1 } });
    const greenBear = creature('Green Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      battlefield: [
        ...controlledLands(SWAMP, 3, 0),
        { card: BLACK_DEVOTION_TWO, controller: 0 },
        { card: redBear, controller: 0 },
        { card: greenBear, controller: 0 },
        { card: WHITE_CREATURE, controller: 1 },
        { card: ARTIFACT_CREATURE, controller: 1 },
      ],
      hands: [[MOGISS_MARAUDER], []],
    }).state;

    const marauderHandOid = handOidOf(start, 0, "Mogis's Marauder");
    const cast = reduce(start, { type: 'castSpell', player: 0, oid: marauderHandOid, targets: [] }).state;
    const entered = passBoth(cast);

    // Devotion to black is 3 (Black Pillar {B}{B} + Mogis's Marauder {2}{B}).
    expect(devotionAmount(entered, 0, 'B')).toBe(3);

    const triggerDecision = requireDecision(entered);
    expect(triggerDecision.kind).toBe('triggerTargets');
    if (triggerDecision.kind !== 'triggerTargets') throw new Error('expected triggerTargets');

    // Stage plural targets for the trigger.
    const staged = reduce(entered, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: triggerDecision.oid,
      targets: [null],
    }).state;

    const marauderOid = oidOf(staged, "Mogis's Marauder");
    const redOid = oidOf(staged, 'Red Raider');
    const pillarOid = oidOf(staged, 'Black Pillar');
    const whiteDefenderOid = oidOf(staged, 'White Knight');
    const artifactDefenderOid = oidOf(staged, 'Iron Myr');

    // Pick 3 targets (devotion = 3): Marauder, Red Raider, Black Pillar.
    let current = staged;
    for (const targetOid of [marauderOid, redOid, pillarOid]) {
      const dec = requireDecision(current);
      expect(dec.kind).toBe('pluralTargets');
      current = reduce(current, {
        type: 'choosePluralTarget',
        player: 0,
        oid: triggerDecision.oid,
        target: { kind: 'permanent', oid: targetOid },
      }).state;
    }

    // Slot finishes automatically once 3 targets (= devotion) are chosen.
    expect(requireDecision(current).kind).toBe('priority');
    const resolved = passBoth(current);

    for (const targetOid of [marauderOid, redOid, pillarOid]) {
      expect(hasKeyword(resolved, targetOid, 'haste')).toBe(true);
      expect(hasKeywordAbility(resolved, targetOid, 'intimidate')).toBe(true);
    }
    // 4th creature was not chosen and did not gain keywords.
    expect(hasKeyword(resolved, oidOf(resolved, 'Green Bear'), 'haste')).toBe(false);

    // Haste lets Mogis's Marauder (entered this turn) attack immediately, and intimidate blocks White Knight
    // while allowing Iron Myr (artifact creature) to block!
    const attackersStep = advanceToStep(resolved, 'declareAttackers');
    const attacked = reduce(attackersStep, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: marauderOid, defender: 1 }],
    }).state;
    const blockersStep = advanceToStep(attacked, 'declareBlockers');
    const blockActions = legalActions(blockersStep).filter(
      (action): action is Extract<Action, { type: 'declareBlockers' }> => action.type === 'declareBlockers',
    );
    const whiteCanBlock = blockActions.some((action) =>
      action.blocks.some((block) => block.blocker === whiteDefenderOid),
    );
    const artifactCanBlock = blockActions.some((action) =>
      action.blocks.some((block) => block.blocker === artifactDefenderOid),
    );
    expect(whiteCanBlock).toBe(false);
    expect(artifactCanBlock).toBe(true);
  });

  it('allows choosing fewer than X targets (early finish with 1 target)', () => {
    const start = scenario({
      battlefield: [...controlledLands(SWAMP, 3, 0), { card: BLACK_DEVOTION_TWO, controller: 0 }],
      hands: [[MOGISS_MARAUDER], []],
    }).state;
    const cast = reduce(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, "Mogis's Marauder"),
      targets: [],
    }).state;
    const entered = passBoth(cast);
    const triggerDecision = requireDecision(entered);
    if (triggerDecision.kind !== 'triggerTargets') throw new Error('expected triggerTargets');
    const staged = reduce(entered, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: triggerDecision.oid,
      targets: [null],
    }).state;
    const marauderOid = oidOf(staged, "Mogis's Marauder");
    const pickedOne = reduce(staged, {
      type: 'choosePluralTarget',
      player: 0,
      oid: triggerDecision.oid,
      target: { kind: 'permanent', oid: marauderOid },
    }).state;
    const finished = reduce(pickedOne, {
      type: 'choosePluralTarget',
      player: 0,
      oid: triggerDecision.oid,
      target: null,
    }).state;
    const resolved = passBoth(finished);
    expect(hasKeyword(resolved, marauderOid, 'haste')).toBe(true);
    expect(hasKeyword(resolved, oidOf(resolved, 'Black Pillar'), 'haste')).toBe(false);
  });
});

describe('JOU | Green-Blue Tempo unlocker: Thassa, God of the Sea', () => {
  it('toggles creature type and God subtype based on devotion to blue < 5 vs >= 5', () => {
    expect(renderOracleText(THASSA)).toBe(
      "Indestructible\nAs long as your devotion to blue is less than five, Thassa isn't a creature. (Each {U} in the mana costs of permanents you control counts toward your devotion to blue.)\nAt the beginning of your upkeep, scry 1.\n{1}{U}: Target creature you control can't be blocked this turn.",
    );

    // Devotion 4: Thassa ({U}) + Blue Pillar ({U}{U}{U}) -> NOT a creature!
    const lowDevotion = scenario({
      battlefield: [
        ...controlledLands(SWAMP, 3, 1),
        { card: THASSA, controller: 0 },
        { card: BLUE_DEVOTION_THREE, controller: 0 },
        // Opponent's blue permanent must NOT count toward player 0's devotion!
        { card: BLUE_DEVOTION_THREE, controller: 1 },
      ],
      hands: [[], [MURDER]],
    }).state;
    const thassaLow = oidOf(lowDevotion, 'Thassa, God of the Sea');
    expect(hasCardType(lowDevotion, thassaLow, 'enchantment')).toBe(true);
    expect(hasCardType(lowDevotion, thassaLow, 'creature')).toBe(false);
    expect(characteristicsOf(lowDevotion, thassaLow).subtypes).toEqual([]);
    expect(hasKeywordAbility(lowDevotion, thassaLow, 'indestructible')).toBe(true);

    // Opponent cannot target noncreature Thassa with Murder.
    const oppPriority = reduce(lowDevotion, { type: 'passPriority', player: 0 }).state;
    const murderCasts = legalActions(oppPriority).filter(
      (action): action is Extract<Action, { type: 'castSpell' }> => action.type === 'castSpell',
    );
    expect(
      murderCasts.some((action) =>
        action.targets.some((t) => t?.kind === 'permanent' && t.oid === thassaLow),
      ),
    ).toBe(false);

    // Devotion 5: Thassa ({U}) + Blue Pillar ({U}{U}{U}) + Blue Spark ({U}) -> IS a 5/5 God creature!
    const highDevotion = scenario({
      step: 'declareAttackers',
      battlefield: [
        { card: THASSA, controller: 0 },
        { card: BLUE_DEVOTION_THREE, controller: 0 },
        { card: BLUE_DEVOTION_ONE, controller: 0 },
        ...controlledLands(SWAMP, 3, 1),
      ],
      hands: [[], [MURDER]],
    }).state;
    const thassaHigh = oidOf(highDevotion, 'Thassa, God of the Sea');
    const sparkOid = oidOf(highDevotion, 'Blue Spark');
    expect(hasCardType(highDevotion, thassaHigh, 'creature')).toBe(true);
    expect(characteristicsOf(highDevotion, thassaHigh).subtypes).toEqual(['God']);

    // Attack with Thassa; opponent kills Blue Spark mid-combat -> devotion drops to 4 -> CR 506.4 removes Thassa from combat!
    const attacked = reduce(highDevotion, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: thassaHigh, defender: 1 }],
    }).state;
    const oppTurn = reduce(attacked, { type: 'passPriority', player: 0 }).state;
    const killSpark = reduce(oppTurn, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(oppTurn, 1, 'Murder'),
      targets: [{ kind: 'permanent', oid: sparkOid }],
    }).state;
    const afterMurder = passBoth(killSpark);
    expect(hasCardType(afterMurder, thassaHigh, 'creature')).toBe(false);
    expect(afterMurder.combat.attacks).toEqual([]);
  });

  it('triggers scry 1 on upkeep and activates unblockable for {1}{U}', () => {
    const start = scenario({
      active: 1,
      battlefield: [
        ...controlledLands(ISLAND, 2, 0),
        { card: THASSA, controller: 0 },
        { card: BLUE_DEVOTION_THREE, controller: 0 },
        { card: WHITE_CREATURE, controller: 1 },
      ],
      libraries: [
        [ISLAND, MOUNTAIN, PLAINS],
        [PLAINS, PLAINS],
      ],
    }).state;

    // Pass through player 1's end step into player 0's upkeep -> Thassa's upkeep scry 1 trigger fires!
    const upkeep = advanceToStep(start, 'upkeep');
    const scrying = passBoth(upkeep);
    const scryDec = requireDecision(scrying);
    expect(scryDec.kind).toBe('scry');
    if (scryDec.kind !== 'scry') throw new Error('expected scry');
    const scried = reduce(scrying, {
      type: 'scry',
      player: 0,
      top: [],
      bottom: [scryDec.cards[0]!],
    }).state;
    expect(lookupObject(scried.objects, scried.players[0].library[0]!)?.card.name).toBe('Mountain');

    // Move to precombatMain and activate Thassa's {1}{U} ability on Blue Pillar -> cannot be blocked!
    const main = advanceToStep(scried, 'precombatMain');
    const thassaOid = oidOf(main, 'Thassa, God of the Sea');
    const pillarOid = oidOf(main, 'Blue Pillar');
    const activated = reduce(main, {
      type: 'activateAbility',
      player: 0,
      oid: thassaOid,
      abilityIndex: 2,
      targets: [{ kind: 'permanent', oid: pillarOid }],
      sacrifices: [],
    }).state;
    const unblockable = passBoth(activated);
    const attackersStep = advanceToStep(unblockable, 'declareAttackers');
    const attacked = reduce(attackersStep, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: pillarOid, defender: 1 }],
    }).state;
    const blockersStep = advanceToStep(attacked, 'declareBlockers');
    const blockActions = legalActions(blockersStep).filter(
      (action): action is Extract<Action, { type: 'declareBlockers' }> => action.type === 'declareBlockers',
    );
    expect(blockActions.every((action) => action.blocks.length === 0)).toBe(true);
  });
});

describe('JOU | White-Black Constellation unlocker: Athreos, God of Passage', () => {
  it('counts two-color devotion with hybrid {W/B} counting once (CR 700.5)', () => {
    expect(renderOracleText(ATHREOS)).toBe(
      "Indestructible\nAs long as your devotion to white and black is less than seven, Athreos isn't a creature.\nWhenever another creature you own dies, return it to your hand unless target opponent pays 3 life.",
    );

    // Athreos ({W}{B} = 2) + 2x Orzhov Guildmage ({W/B}{W/B} = 2 each, NOT 4!) = devotion 6 < 7 -> NOT a creature!
    const sixDevotion = scenario({
      battlefield: [
        { card: ATHREOS, controller: 0 },
        { card: HYBRID_WB, controller: 0 },
        { card: HYBRID_WB, controller: 0 },
      ],
    }).state;
    expect(hasCardType(sixDevotion, oidOf(sixDevotion, 'Athreos, God of Passage'), 'creature')).toBe(false);

    // Adding White Knight ({W}{W} = 2) raises devotion to 8 >= 7 -> IS a 5/4 God creature!
    const eightDevotion = scenario({
      battlefield: [
        { card: ATHREOS, controller: 0 },
        { card: HYBRID_WB, controller: 0 },
        { card: HYBRID_WB, controller: 0 },
        { card: WHITE_CREATURE, controller: 0 },
      ],
    }).state;
    const athreosOid = oidOf(eightDevotion, 'Athreos, God of Passage');
    expect(hasCardType(eightDevotion, athreosOid, 'creature')).toBe(true);
    expect(characteristicsOf(eightDevotion, athreosOid).subtypes).toEqual(['God']);
  });

  it('asks target opponent to pay 3 life or return the dying owned creature to hand', () => {
    const start = scenario({
      battlefield: [
        ...controlledLands(SWAMP, 3, 0),
        { card: ATHREOS, controller: 0 },
        { card: WHITE_CREATURE, controller: 0 },
      ],
      hands: [[MURDER], []],
    }).state;
    const knightOid = oidOf(start, 'White Knight');
    const murderCast = reduce(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: knightOid }],
    }).state;
    const killed = passBoth(murderCast);

    // Athreos triggers and asks player 0 to target an opponent.
    const tgtDec = requireDecision(killed);
    expect(tgtDec.kind).toBe('triggerTargets');
    if (tgtDec.kind !== 'triggerTargets') throw new Error('expected triggerTargets');
    const aimed = reduce(killed, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: tgtDec.oid,
      targets: [{ kind: 'player', player: 1 }],
    }).state;

    // Resolving asks opponent (player 1) to pay 3 life.
    const awaiting = passBoth(aimed);
    const unlessDec = requireDecision(awaiting);
    expect(unlessDec.kind).toBe('unless');
    if (unlessDec.kind !== 'unless') throw new Error('expected unless');
    expect(unlessDec.player).toBe(1);
    expect(unlessDec.lifeCost).toBe(3);

    // Branch 1: Opponent pays 3 life -> life drops 20 -> 17, White Knight stays in graveyard.
    const paid = reduce(awaiting, {
      type: 'answerUnless',
      player: 1,
      oid: unlessDec.oid,
      pay: true,
    }).state;
    expect(paid.players[1].life).toBe(17);
    expect(lookupObject(paid.objects, knightOid)?.zone).toBe('graveyard');

    // Branch 2: Opponent declines -> life stays 20, White Knight returns to player 0's hand!
    const declined = reduce(awaiting, {
      type: 'answerUnless',
      player: 1,
      oid: unlessDec.oid,
      pay: false,
    }).state;
    expect(declined.players[1].life).toBe(20);
    expect(lookupObject(declined.objects, knightOid)?.zone).toBe('hand');
    expect(declined.players[0].hand).toContain(knightOid);
  });

  it('auto-returns without asking when opponent has less than 3 life', () => {
    const start = scenario({
      life: [20, 2],
      battlefield: [
        ...controlledLands(SWAMP, 3, 0),
        { card: ATHREOS, controller: 0 },
        { card: WHITE_CREATURE, controller: 0 },
      ],
      hands: [[MURDER], []],
    }).state;
    const knightOid = oidOf(start, 'White Knight');
    const killed = passBoth(
      reduce(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start, 0, 'Murder'),
        targets: [{ kind: 'permanent', oid: knightOid }],
      }).state,
    );
    const tgtDec = requireDecision(killed);
    if (tgtDec.kind !== 'triggerTargets') throw new Error('expected triggerTargets');
    const aimed = reduce(killed, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: tgtDec.oid,
      targets: [{ kind: 'player', player: 1 }],
    }).state;
    const resolved = passBoth(aimed);
    expect(requireDecision(resolved).kind).toBe('priority');
    expect(resolved.players[1].life).toBe(2);
    expect(lookupObject(resolved.objects, knightOid)?.zone).toBe('hand');
  });

  it('triggers on owned creature stolen by opponent and does NOT trigger on opponent-owned creature', () => {
    // Player 0 owns White Knight, Player 1 steals it with Act of Treason, then Player 0 kills it -> Athreos triggers for Player 0!
    const start = scenario({
      active: 1,
      battlefield: [
        ...controlledLands(MOUNTAIN, 3, 1),
        ...controlledLands(SWAMP, 3, 0),
        { card: ATHREOS, controller: 0 },
        { card: WHITE_CREATURE, controller: 0 },
        { card: BLACK_DEVOTION_TWO, controller: 1 },
      ],
      hands: [[MURDER], [ACT_OF_TREASON]],
    }).state;
    const knightOid = oidOf(start, 'White Knight');
    const stolen = passBoth(
      reduce(start, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(start, 1, 'Act of Treason'),
        targets: [{ kind: 'permanent', oid: knightOid }, null, null],
      }).state,
    );
    expect(characteristicsOf(stolen, knightOid).controller).toBe(1);
    const p0Priority = reduce(stolen, { type: 'passPriority', player: 1 }).state;
    const killed = passBoth(
      reduce(p0Priority, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(p0Priority, 0, 'Murder'),
        targets: [{ kind: 'permanent', oid: knightOid }],
      }).state,
    );
    const tgtDec = requireDecision(killed);
    expect(tgtDec.kind).toBe('triggerTargets');
    if (tgtDec.kind !== 'triggerTargets') throw new Error('expected triggerTargets');
    const aimed = reduce(killed, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: tgtDec.oid,
      targets: [{ kind: 'player', player: 1 }],
    }).state;
    const awaiting = passBoth(aimed);
    const unlessDec = requireDecision(awaiting);
    expect(unlessDec.kind).toBe('unless');
    if (unlessDec.kind !== 'unless') throw new Error('expected unless');
    const declined = reduce(awaiting, {
      type: 'answerUnless',
      player: 1,
      oid: unlessDec.oid,
      pay: false,
    }).state;
    expect(declined.players[0].hand).toContain(knightOid);

    // Opponent-owned creature dying must NOT trigger Player 0's Athreos!
    const oppDiesStart = scenario({
      battlefield: [
        ...controlledLands(SWAMP, 3, 0),
        { card: ATHREOS, controller: 0 },
        { card: BLACK_DEVOTION_TWO, controller: 1 },
      ],
      hands: [[MURDER], []],
    }).state;
    const oppKilled = passBoth(
      reduce(oppDiesStart, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(oppDiesStart, 0, 'Murder'),
        targets: [{ kind: 'permanent', oid: oidOf(oppDiesStart, 'Black Pillar') }],
      }).state,
    );
    expect(requireDecision(oppKilled).kind).toBe('priority');
    expect(oppKilled.stack).toEqual([]);
  });
});
