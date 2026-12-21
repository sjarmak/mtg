import { describe, expect, it } from 'vitest';
import {
  mana,
  manaSourceColors,
  parseCard,
  withRenderedOracleText,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type PlaneswalkerCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  collectTriggers,
  eventsOfType,
  getObject,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  pendingDecision,
  playGame,
  putTriggersOnStack,
  reduce,
  scenario,
  simpleAgent,
  type Action,
  type GameState,
  type ReduceResult,
  type Trace,
} from '../src';
import { canTransformPermanent } from '../src/transform';
import { FOREST, MOUNTAIN } from './cards';
import { apply, oidOf } from './helpers';

function card<T extends Record<string, unknown>>(input: T): Card {
  return parseCard(
    withRenderedOracleText({
      keywords: [],
      abilities: [],
      effects: [],
      costReduction: null,
      ...input,
    } as unknown as Parameters<typeof withRenderedOracleText>[0]),
  );
}

function werewolfUpkeep(lastTurnSpells: 'none' | 'twoOrMoreByOnePlayer') {
  return {
    kind: 'triggered' as const,
    condition: 'beginningOfEachPlayersUpkeep' as const,
    transformSelf: true as const,
    lastTurnSpells,
    effects: [],
  };
}

const GATSTAF_SHEPHERD = card({
  id: 'w18a-gatstaf',
  set: { code: 'ISD', collectorNumber: 182 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Gatstaf Shepherd',
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  subtypes: ['Human', 'Werewolf'],
  power: 2,
  toughness: 2,
  abilities: [werewolfUpkeep('none')],
  backFace: {
    kind: 'creature',
    name: 'Gatstaf Howler',
    colors: ['G'],
    subtypes: ['Werewolf'],
    keywords: [],
    keywordAbilities: [{ kind: 'intimidate' }],
    printedKeywordReminders: ['intimidate'],
    power: 3,
    toughness: 3,
    abilities: [werewolfUpkeep('twoOrMoreByOnePlayer')],
  },
}) as CreatureCard;

const DAYBREAK_RANGER = card({
  id: 'w18a-daybreak',
  set: { code: 'ISD', collectorNumber: 176 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Daybreak Ranger',
  manaCost: mana({ generic: 2, G: 1 }),
  colors: ['G'],
  subtypes: ['Human', 'Archer', 'Ranger', 'Werewolf'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      printedSourceReference: 'thisCreature',
      cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
      effects: [
        {
          kind: 'dealDamage',
          amount: 2,
          target: { kind: 'targetCreature', filter: { keywords: ['flying'] } },
        },
      ],
    },
    werewolfUpkeep('none'),
  ],
  backFace: {
    kind: 'creature',
    name: 'Nightfall Predator',
    colors: ['G'],
    subtypes: ['Werewolf'],
    keywords: [],
    power: 4,
    toughness: 4,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { R: 1 }, tapSelf: true, sacrificeSelf: false },
        effects: [
          {
            kind: 'fight',
            target: { kind: 'targetCreature' },
            printedSourceReference: 'thisCreature',
            printedReminder: true,
          },
        ],
      },
      werewolfUpkeep('twoOrMoreByOnePlayer'),
    ],
  },
}) as CreatureCard;

const HANWEIR_WATCHKEEP = card({
  id: 'w18a-hanweir',
  set: { code: 'ISD', collectorNumber: 145 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Hanweir Watchkeep',
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  subtypes: ['Human', 'Warrior', 'Werewolf'],
  keywords: [],
  keywordAbilities: [{ kind: 'defender' }],
  power: 1,
  toughness: 5,
  abilities: [werewolfUpkeep('none')],
  backFace: {
    kind: 'creature',
    name: 'Bane of Hanweir',
    colors: ['R'],
    subtypes: ['Werewolf'],
    keywords: [],
    power: 5,
    toughness: 5,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: { kind: 'attacksEachCombatIfAble' },
      },
      werewolfUpkeep('twoOrMoreByOnePlayer'),
    ],
  },
}) as CreatureCard;

const SCORNED_VILLAGER = card({
  id: 'w18a-scorned',
  set: { code: 'DKA', collectorNumber: 125 },
  rarity: 'common',
  kind: 'creature',
  name: 'Scorned Villager',
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  subtypes: ['Human', 'Werewolf'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
    },
    werewolfUpkeep('none'),
  ],
  backFace: {
    kind: 'creature',
    name: 'Moonscarred Werewolf',
    colors: ['G'],
    subtypes: ['Werewolf'],
    keywords: ['vigilance'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
        effects: [{ kind: 'addMana', produces: ['G'], amount: 2 }],
      },
      werewolfUpkeep('twoOrMoreByOnePlayer'),
    ],
  },
}) as CreatureCard;

const FULL_MOONS_RISE = card({
  id: 'w18a-full-moons-rise',
  set: { code: 'ISD', collectorNumber: 180 },
  rarity: 'uncommon',
  kind: 'enchantment',
  name: "Full Moon's Rise",
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  abilities: [
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: 'Werewolf',
      printedStaticRunLength: 2,
      modification: { kind: 'statBonus', power: 1, toughness: 0 },
    },
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: 'Werewolf',
      modification: { kind: 'grantKeyword', keyword: 'trample' },
    },
    {
      kind: 'activated',
      printedSourceReference: 'thisEnchantment',
      cost: { mana: {}, tapSelf: false, sacrificeSelf: true },
      effects: [
        {
          kind: 'regeneratePermanent',
          target: { kind: 'noTarget' },
          scope: 'permanentsYouControl',
          scopeFilter: { subtypes: ['Werewolf'] },
          printedAll: true,
          printedSubtypeCreatures: true,
        },
      ],
    },
  ],
}) as EnchantmentCard;

const MOONMIST = card({
  id: 'w18a-moonmist',
  set: { code: 'ISD', collectorNumber: 195 },
  rarity: 'common',
  kind: 'instant',
  name: 'Moonmist',
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  effects: [
    {
      kind: 'transformMatching',
      filter: { subtypes: ['Human'] },
      printedReminderAtParagraphEnd: true,
    },
    {
      kind: 'preventCombatDamageExceptBySubtypes',
      excludedSubtypes: ['Werewolf', 'Wolf'],
    },
  ],
}) as InstantCard;

const IMMERWOLF = card({
  id: 'w18a-immerwolf',
  set: { code: 'DKA', collectorNumber: 141 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Immerwolf',
  manaCost: mana({ generic: 1, R: 1, G: 1 }),
  colors: ['R', 'G'],
  subtypes: ['Wolf'],
  keywords: [],
  keywordAbilities: [{ kind: 'intimidate' }],
  printedKeywordReminders: ['intimidate'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'static',
      scope: 'otherCreaturesYouControl',
      subtype: null,
      filter: { subtypes: ['Wolf', 'Werewolf'] },
      modification: { kind: 'statBonus', power: 1, toughness: 1 },
    },
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: 'Werewolf',
      filter: { excludeSubtypes: ['Human'] },
      modification: { kind: 'cantTransform' },
    },
  ],
}) as CreatureCard;

const HUNTMASTER = card({
  id: 'w18a-huntmaster',
  set: { code: 'DKA', collectorNumber: 140 },
  rarity: 'mythic',
  kind: 'creature',
  name: 'Huntmaster of the Fells',
  manaCost: mana({ generic: 2, R: 1, G: 1 }),
  colors: ['R', 'G'],
  subtypes: ['Human', 'Werewolf'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEntersOrTransformsInto',
      transformsIntoName: 'Huntmaster of the Fells',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: { name: 'Wolf', power: 2, toughness: 2, colors: ['G'], subtypes: ['Wolf'], keywords: [] },
        },
        { kind: 'gainLife', amount: 2, target: { kind: 'noTarget' }, printedJoinedWithPrevious: true },
      ],
    },
    werewolfUpkeep('none'),
  ],
  backFace: {
    kind: 'creature',
    name: 'Ravager of the Fells',
    colors: ['R', 'G'],
    subtypes: ['Werewolf'],
    keywords: ['trample'],
    power: 4,
    toughness: 4,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfTransformsInto',
        transformsIntoName: 'Ravager of the Fells',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'dealDamageToTargetAndControlledCreature',
            amount: 2,
            creatureAmount: 2,
            target: { kind: 'targetPlayerOrPlaneswalker' },
            opponentPlayerOrPlaneswalkerOnly: true,
          },
        ],
      },
      werewolfUpkeep('twoOrMoreByOnePlayer'),
    ],
  },
}) as CreatureCard;

const HUMAN_BEAR = card({
  id: 'w18a-human-bear',
  set: { code: 'TST', collectorNumber: 1 },
  rarity: 'common',
  kind: 'creature',
  name: 'Town Guard',
  manaCost: mana({ generic: 1, W: 1 }),
  colors: ['W'],
  subtypes: ['Human', 'Soldier'],
  power: 2,
  toughness: 2,
}) as CreatureCard;

const WOLF_BEAR = card({
  id: 'w18a-wolf-bear',
  set: { code: 'TST', collectorNumber: 2 },
  rarity: 'common',
  kind: 'creature',
  name: 'Pack Wolf',
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  subtypes: ['Wolf'],
  power: 2,
  toughness: 2,
}) as CreatureCard;

const RED_BEAR = card({
  id: 'w18a-red-bear',
  set: { code: 'TST', collectorNumber: 3 },
  rarity: 'common',
  kind: 'creature',
  name: 'Hill Ogre',
  manaCost: mana({ generic: 1, R: 1 }),
  colors: ['R'],
  subtypes: ['Ogre'],
  power: 3,
  toughness: 3,
}) as CreatureCard;

const WRATH = card({
  id: 'w18a-wrath',
  set: { code: 'TST', collectorNumber: 4 },
  rarity: 'rare',
  kind: 'sorcery',
  name: 'Sweeping Flame',
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  effects: [
    {
      kind: 'destroyPermanent',
      target: { kind: 'noTarget' },
      scope: 'allPermanents',
      scopeFilter: { cardTypes: ['creature'] },
    },
  ],
});

const FLYER = card({
  id: 'w18a-flyer',
  set: { code: 'TST', collectorNumber: 5 },
  rarity: 'common',
  kind: 'creature',
  name: 'Storm Hawk',
  manaCost: mana({ generic: 1, U: 1 }),
  colors: ['U'],
  subtypes: ['Bird'],
  keywords: ['flying'],
  power: 2,
  toughness: 2,
}) as CreatureCard;

const TEST_WALKER = card({
  id: 'w18a-walker',
  set: { code: 'TST', collectorNumber: 6 },
  rarity: 'mythic',
  kind: 'planeswalker',
  name: 'Test Wanderer',
  manaCost: mana({ generic: 3 }),
  colors: [],
  startingLoyalty: 4,
  abilities: [],
}) as PlaneswalkerCard;

const ARTIFACT_CRITTER = card({
  id: 'w18a-artifact-critter',
  set: { code: 'TST', collectorNumber: 7 },
  rarity: 'common',
  kind: 'creature',
  artifact: true,
  name: 'Iron Sentinel',
  manaCost: mana({ generic: 2 }),
  colors: [],
  subtypes: ['Construct'],
  power: 2,
  toughness: 2,
}) as CreatureCard;

function withPreviousTurn(state: GameState, previous: GameState['turn']['previousTurnSpells']): GameState {
  const { previousTurnSpells: _drop, ...turn } = state.turn;
  return { ...state, turn: previous === undefined ? turn : { ...turn, previousTurnSpells: previous } };
}

function fireUpkeepTransform(state: GameState): ReduceResult {
  const event = { type: 'stepBegan', turn: state.turn.number, step: 'upkeep', active: 0 } as const;
  const trace: Trace = { state, events: [event], eventStates: [state] };
  const triggers = collectTriggers(trace, 0);
  const stacked = putTriggersOnStack({ state, events: [] }, triggers);
  return resolveAll(stacked);
}

function resolveAll(start: ReduceResult): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 24 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null) break;
    if (decision.kind === 'priority') {
      current = apply(current, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'triggerTargets' || decision.kind === 'pluralTargets') {
      current = apply(current, decision.options[0]!);
    } else {
      break;
    }
  }
  return current;
}

function advanceToCombatStep(start: GameState, target: 'declareAttackers' | 'declareBlockers'): GameState {
  let state = start;
  for (let guard = 0; guard < 32 && state.result === null; guard += 1) {
    const dec = pendingDecision(state);
    if (!dec) break;
    if (dec.kind === target) return state;
    if (dec.kind === 'priority') {
      state = reduce(state, { type: 'passPriority', player: dec.player }).state;
    } else if (dec.kind === 'declareAttackers') {
      state = reduce(state, dec.options.at(-1)!).state;
    } else {
      break;
    }
  }
  return state;
}

describe('wave18a werewolves kernel semantics', () => {
  it('Gatstaf Shepherd transforms to Gatstaf Howler with intimidate and transforms back', () => {
    const start = scenario({
      battlefield: [{ card: GATSTAF_SHEPHERD, controller: 0 }],
    });
    const oid = oidOf(start.state, 'Gatstaf Shepherd');
    const transformed = fireUpkeepTransform(withPreviousTurn(start.state, 'none'));
    expect(characteristicsOf(transformed.state, oid).name).toBe('Gatstaf Howler');
    expect(characteristicsOf(transformed.state, oid).power).toBe(3);
    expect(characteristicsOf(transformed.state, oid).toughness).toBe(3);
    expect(hasKeywordAbility(transformed.state, oid, 'intimidate')).toBe(true);

    // Intimidate: non-green non-artifact cannot block, artifact can block.
    const combatState = scenario({
      step: 'precombatMain',
      battlefield: [
        { card: GATSTAF_SHEPHERD, controller: 0, summoningSick: false },
        { card: HUMAN_BEAR, controller: 1, summoningSick: false },
        { card: ARTIFACT_CRITTER, controller: 1, summoningSick: false },
      ],
    });
    const gOid = oidOf(combatState.state, 'Gatstaf Shepherd');
    const humanOid = oidOf(combatState.state, 'Town Guard');
    const artifactOid = oidOf(combatState.state, 'Iron Sentinel');
    const flipped = fireUpkeepTransform(withPreviousTurn(combatState.state, 'none'));
    expect(characteristicsOf(flipped.state, gOid).name).toBe('Gatstaf Howler');
    const atkState = advanceToCombatStep(flipped.state, 'declareAttackers');
    const atk = legalActions(atkState).find(
      (a): a is Extract<Action, { type: 'declareAttackers' }> =>
        a.type === 'declareAttackers' && a.attackers.some((entry) => entry.oid === gOid),
    );
    expect(atk).toBeDefined();
    const blkState = advanceToCombatStep(reduce(atkState, atk!).state, 'declareBlockers');
    const blkDec = pendingDecision(blkState);
    expect(blkDec?.kind).toBe('declareBlockers');
    if (blkDec?.kind === 'declareBlockers') {
      expect(
        blkDec.options.some(
          (o) => o.type === 'declareBlockers' && o.blocks.some((b) => b.blocker === humanOid),
        ),
      ).toBe(false);
      expect(
        blkDec.options.some(
          (o) => o.type === 'declareBlockers' && o.blocks.some((b) => b.blocker === artifactOid),
        ),
      ).toBe(true);
    }

    const back = fireUpkeepTransform(withPreviousTurn(transformed.state, 'twoOrMoreByOnePlayer'));
    expect(characteristicsOf(back.state, oid).name).toBe('Gatstaf Shepherd');
  });

  it('Daybreak Ranger shoots flyers and Nightfall Predator fights creatures for {R}, {T}', () => {
    const front = scenario({
      battlefield: [
        { card: DAYBREAK_RANGER, controller: 0 },
        { card: FLYER, controller: 1 },
      ],
    });
    const rangerOid = oidOf(front.state, 'Daybreak Ranger');
    const hawkOid = oidOf(front.state, 'Storm Hawk');
    const ping = legalActions(front.state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === rangerOid,
    );
    expect(ping).toBeDefined();
    const afterPing = resolveAll(apply({ state: front.state, events: [] }, ping!));
    expect(afterPing.state.battlefield).not.toContain(hawkOid);

    const back = scenario({
      battlefield: [
        { card: DAYBREAK_RANGER, controller: 0 },
        { card: RED_BEAR, controller: 1 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });
    const predatorOid = oidOf(back.state, 'Daybreak Ranger');
    const ogreOid = oidOf(back.state, 'Hill Ogre');
    const flipped = fireUpkeepTransform(withPreviousTurn(back.state, 'none'));
    expect(characteristicsOf(flipped.state, predatorOid).name).toBe('Nightfall Predator');

    const fightAct = legalActions(flipped.state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' &&
        a.oid === predatorOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === ogreOid,
    );
    expect(fightAct).toBeDefined();
    const afterFight = resolveAll(apply({ state: flipped.state, events: [] }, fightAct!));
    expect(afterFight.state.battlefield).not.toContain(ogreOid);
    expect(afterFight.state.battlefield).toContain(predatorOid);
    expect(getObject(afterFight.state, predatorOid).damage).toBe(3);
  });

  it('Hanweir Watchkeep has defender and Bane of Hanweir must attack each combat if able', () => {
    const start = scenario({
      step: 'precombatMain',
      battlefield: [{ card: HANWEIR_WATCHKEEP, controller: 0, summoningSick: false }],
    });
    const oid = oidOf(start.state, 'Hanweir Watchkeep');
    expect(hasKeywordAbility(start.state, oid, 'defender')).toBe(true);
    const frontAtkState = advanceToCombatStep(start.state, 'declareAttackers');
    const frontAttacks = legalActions(frontAtkState).filter(
      (a) => a.type === 'declareAttackers' && a.attackers.some((entry) => entry.oid === oid),
    );
    expect(frontAttacks).toEqual([]);

    const transformed = fireUpkeepTransform(withPreviousTurn(start.state, 'none'));
    expect(characteristicsOf(transformed.state, oid).name).toBe('Bane of Hanweir');
    const backAtkState = advanceToCombatStep(transformed.state, 'declareAttackers');
    const backAttackOptions = legalActions(backAtkState).filter(
      (a): a is Extract<Action, { type: 'declareAttackers' }> => a.type === 'declareAttackers',
    );
    expect(backAttackOptions.length).toBeGreaterThan(0);
    expect(backAttackOptions.every((opt) => opt.attackers.some((entry) => entry.oid === oid))).toBe(true);
  });

  it('Scorned Villager reports G producedMana and ramps to GG with vigilance when transformed', () => {
    expect(manaSourceColors(SCORNED_VILLAGER)).toEqual(['G']);
    const start = scenario({
      battlefield: [{ card: SCORNED_VILLAGER, controller: 0, summoningSick: false }],
    });
    const oid = oidOf(start.state, 'Scorned Villager');
    const transformed = fireUpkeepTransform(withPreviousTurn(start.state, 'none'));
    expect(characteristicsOf(transformed.state, oid).name).toBe('Moonscarred Werewolf');
    expect(characteristicsOf(transformed.state, oid).keywords).toContain('vigilance');
    const tapGG = legalActions(transformed.state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === oid,
    );
    expect(tapGG).toBeDefined();
    const afterMana = apply({ state: transformed.state, events: [] }, tapGG!);
    expect(afterMana.state.players[0].pool.G).toBe(2);
  });

  it("Full Moon's Rise buffs Werewolves and regenerates all Werewolf creatures you control", () => {
    const start = scenario({
      hands: [[WRATH], []],
      battlefield: [
        { card: FULL_MOONS_RISE, controller: 0 },
        { card: GATSTAF_SHEPHERD, controller: 0 },
        { card: HUMAN_BEAR, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });
    const riseOid = oidOf(start.state, "Full Moon's Rise");
    const wolfOid = oidOf(start.state, 'Gatstaf Shepherd');
    const humanOid = oidOf(start.state, 'Town Guard');

    expect(characteristicsOf(start.state, wolfOid).power).toBe(3);
    expect(characteristicsOf(start.state, wolfOid).toughness).toBe(2);
    expect(characteristicsOf(start.state, wolfOid).keywords).toContain('trample');
    expect(characteristicsOf(start.state, humanOid).power).toBe(2);

    const regenAct = legalActions(start.state).find((a) => a.type === 'activateAbility' && a.oid === riseOid);
    expect(regenAct).toBeDefined();
    const shielded = resolveAll(apply({ state: start.state, events: [] }, regenAct!));
    expect(shielded.state.battlefield).not.toContain(riseOid);

    const wrathAct = legalActions(shielded.state).find((a) => a.type === 'castSpell');
    expect(wrathAct).toBeDefined();
    const afterWrath = resolveAll(apply(shielded, wrathAct!));
    expect(afterWrath.state.battlefield).toContain(wolfOid);
    expect(getObject(afterWrath.state, wolfOid).tapped).toBe(true);
    expect(afterWrath.state.battlefield).not.toContain(humanOid);
  });

  it('Immerwolf buffs other Wolves/Werewolves and stops non-Human Werewolves from transforming', () => {
    const start = scenario({
      battlefield: [
        { card: IMMERWOLF, controller: 0 },
        { card: GATSTAF_SHEPHERD, controller: 0 },
        { card: WOLF_BEAR, controller: 0 },
        { card: HUMAN_BEAR, controller: 0 },
      ],
    });
    const immerOid = oidOf(start.state, 'Immerwolf');
    const gatstafOid = oidOf(start.state, 'Gatstaf Shepherd');
    const wolfOid = oidOf(start.state, 'Pack Wolf');
    const humanOid = oidOf(start.state, 'Town Guard');

    // Immerwolf does not buff itself, buffs other Wolves and Werewolves, does not buff plain Humans.
    expect(characteristicsOf(start.state, immerOid).power).toBe(2);
    expect(characteristicsOf(start.state, wolfOid).power).toBe(3);
    expect(characteristicsOf(start.state, wolfOid).toughness).toBe(3);
    expect(characteristicsOf(start.state, gatstafOid).power).toBe(3);
    expect(characteristicsOf(start.state, humanOid).power).toBe(2);

    // Front face IS a Human Werewolf, so Immerwolf allows it to transform into Gatstaf Howler.
    expect(canTransformPermanent(start.state, gatstafOid)).toBe(true);
    const flipped = fireUpkeepTransform(withPreviousTurn(start.state, 'none'));
    expect(characteristicsOf(flipped.state, gatstafOid).name).toBe('Gatstaf Howler');

    // Back face is a non-Human Werewolf, so Immerwolf prevents it from transforming back.
    expect(canTransformPermanent(flipped.state, gatstafOid)).toBe(false);
    const blocked = fireUpkeepTransform(withPreviousTurn(flipped.state, 'twoOrMoreByOnePlayer'));
    expect(characteristicsOf(blocked.state, gatstafOid).name).toBe('Gatstaf Howler');
  });

  it('Moonmist transforms all Humans and prevents combat damage only from non-Werewolves/non-Wolves', () => {
    const start = scenario({
      step: 'precombatMain',
      hands: [[MOONMIST], []],
      battlefield: [
        { card: GATSTAF_SHEPHERD, controller: 0, summoningSick: false },
        { card: WOLF_BEAR, controller: 0, summoningSick: false },
        { card: RED_BEAR, controller: 0, summoningSick: false },
        { card: GATSTAF_SHEPHERD, controller: 1, summoningSick: false },
        { card: HUMAN_BEAR, controller: 1, summoningSick: false },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    });
    const ownGatstaf = start.state.battlefield.find(
      (oid) =>
        getObject(start.state, oid).card.name === 'Gatstaf Shepherd' &&
        getObject(start.state, oid).owner === 0,
    )!;
    const oppGatstaf = start.state.battlefield.find(
      (oid) =>
        getObject(start.state, oid).card.name === 'Gatstaf Shepherd' &&
        getObject(start.state, oid).owner === 1,
    )!;
    const wolf = oidOf(start.state, 'Pack Wolf');
    const ogre = oidOf(start.state, 'Hill Ogre');
    const plainHuman = oidOf(start.state, 'Town Guard');

    const castMoonmist = legalActions(start.state).find((a) => a.type === 'castSpell');
    expect(castMoonmist).toBeDefined();
    const afterMist = resolveAll(apply({ state: start.state, events: [] }, castMoonmist!));
    expect(characteristicsOf(afterMist.state, ownGatstaf).name).toBe('Gatstaf Howler');
    expect(characteristicsOf(afterMist.state, oppGatstaf).name).toBe('Gatstaf Howler');
    expect(characteristicsOf(afterMist.state, plainHuman).name).toBe('Town Guard');

    // Declare attackers with transformed Werewolf (3), Wolf (2), and Ogre (3).
    let state = advanceToCombatStep(afterMist.state, 'declareAttackers');
    const atkAct = legalActions(state).find(
      (a): a is Extract<Action, { type: 'declareAttackers' }> =>
        a.type === 'declareAttackers' && a.attackers.length === 3,
    );
    expect(atkAct).toBeDefined();
    state = reduce(state, atkAct!).state;
    // Pass through declare blockers and combat damage.
    for (
      let guard = 0;
      guard < 12 && state.result === null && state.turn.step !== 'postcombatMain';
      guard += 1
    ) {
      const dec = pendingDecision(state);
      if (!dec) break;
      if (dec.kind === 'declareBlockers') {
        const noBlock = dec.options.find((o) => o.type === 'declareBlockers' && o.blocks.length === 0)!;
        state = reduce(state, noBlock).state;
      } else if (dec.kind === 'priority') {
        state = reduce(state, { type: 'passPriority', player: dec.player }).state;
      } else {
        break;
      }
    }
    expect(wolf).toBeDefined();
    expect(ogre).toBeDefined();
    // Gatstaf Howler (3) + Pack Wolf (2) deal 5 damage; Hill Ogre (3) is prevented.
    expect(state.players[1].life).toBe(15);
  });

  it('Huntmaster creates Wolf + gains 2 life on entry/transform and Ravager damages opponent/planeswalker + optional creature', () => {
    const start = scenario({
      hands: [[HUNTMASTER], []],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: TEST_WALKER, controller: 1 },
        { card: HUMAN_BEAR, controller: 1 },
      ],
    });
    const castAct = legalActions(start.state).find((a) => a.type === 'castSpell');
    expect(castAct).toBeDefined();
    const afterEntry = resolveAll(apply({ state: start.state, events: [] }, castAct!));
    const huntOid = oidOf(afterEntry.state, 'Huntmaster of the Fells');
    expect(afterEntry.state.players[0].life).toBe(22);
    expect(
      afterEntry.state.battlefield.filter((oid) =>
        characteristicsOf(afterEntry.state, oid).subtypes.includes('Wolf'),
      ),
    ).toHaveLength(1);

    // Transform into Ravager: kernel automatically triggers Ravager's transform-into ability!
    const toRavagerEvent = {
      type: 'stepBegan',
      turn: afterEntry.state.turn.number,
      step: 'upkeep',
      active: 0,
    } as const;
    const ready = withPreviousTurn(afterEntry.state, 'none');
    const upTriggers = collectTriggers({ state: ready, events: [toRavagerEvent], eventStates: [ready] }, 0);
    let ravState = putTriggersOnStack({ state: ready, events: [] }, upTriggers);
    const oppHuman = oidOf(ravState.state, 'Town Guard');
    const ravEvents: Trace['events'][number][] = [];
    // Step until Ravager's trigger prompts for plural targets, then pick opponent + Town Guard explicitly.
    for (let guard = 0; guard < 16; guard += 1) {
      ravEvents.push(...ravState.events);
      const dec = pendingDecision(ravState.state);
      if (dec === null) break;
      if (dec.kind === 'pluralTargets') {
        const pickOpp = dec.options.find(
          (o) => o.type === 'choosePluralTarget' && o.target?.kind === 'player' && o.target.player === 1,
        );
        if (pickOpp) {
          ravState = apply(ravState, pickOpp);
          continue;
        }
        const pickCreature = dec.options.find(
          (o) =>
            o.type === 'choosePluralTarget' && o.target?.kind === 'permanent' && o.target.oid === oppHuman,
        );
        if (pickCreature) {
          ravState = apply(ravState, pickCreature);
          continue;
        }
        ravState = apply(ravState, dec.options[0]!);
      } else if (dec.kind === 'triggerTargets') {
        ravState = apply(ravState, dec.options[0]!);
      } else if (dec.kind === 'priority' && ravState.state.stack.length > 0) {
        ravState = apply(ravState, { type: 'passPriority', player: dec.player });
      } else {
        break;
      }
    }
    expect(eventsOfType(ravEvents, 'permanentTransformed')[0]).toEqual({
      type: 'permanentTransformed',
      oid: huntOid,
      from: 'Huntmaster of the Fells',
      to: 'Ravager of the Fells',
    });
    expect(characteristicsOf(ravState.state, huntOid).name).toBe('Ravager of the Fells');
    expect(characteristicsOf(ravState.state, huntOid).keywords).toContain('trample');
    expect(ravState.state.players[1].life).toBe(18);
    expect(lookupObject(ravState.state.objects, oppHuman)?.zone).toBe('graveyard');

    // Transform back into Huntmaster -> second Wolf + 2 more life automatically.
    const backRes = fireUpkeepTransform(withPreviousTurn(ravState.state, 'twoOrMoreByOnePlayer'));
    expect(eventsOfType(backRes.events, 'permanentTransformed')[0]?.to).toBe('Huntmaster of the Fells');
    expect(backRes.state.players[0].life).toBe(24);
    expect(
      backRes.state.battlefield.filter((oid) =>
        characteristicsOf(backRes.state, oid).subtypes.includes('Wolf'),
      ),
    ).toHaveLength(2);
  });

  it('plays seeded bot games cleanly with all 8 werewolf cards', () => {
    const deck0: Card[] = [
      ...Array.from({ length: 4 }, () => GATSTAF_SHEPHERD),
      ...Array.from({ length: 4 }, () => DAYBREAK_RANGER),
      ...Array.from({ length: 4 }, () => HANWEIR_WATCHKEEP),
      ...Array.from({ length: 4 }, () => SCORNED_VILLAGER),
      ...Array.from({ length: 4 }, () => FULL_MOONS_RISE),
      ...Array.from({ length: 4 }, () => MOONMIST),
      ...Array.from({ length: 4 }, () => IMMERWOLF),
      ...Array.from({ length: 4 }, () => HUNTMASTER),
      ...Array.from({ length: 4 }, () => WOLF_BEAR),
      ...Array.from({ length: 12 }, () => FOREST),
      ...Array.from({ length: 12 }, () => MOUNTAIN),
    ];
    const deck1: Card[] = [
      ...Array.from({ length: 12 }, () => HUMAN_BEAR),
      ...Array.from({ length: 12 }, () => RED_BEAR),
      ...Array.from({ length: 12 }, () => FLYER),
      ...Array.from({ length: 12 }, () => FOREST),
      ...Array.from({ length: 12 }, () => MOUNTAIN),
    ];
    for (const seed of ['w18a-seed-1', 'w18a-seed-2', 'w18a-seed-3']) {
      const outcome = playGame(
        {
          decks: [
            { name: 'Werewolves', cards: deck0 },
            { name: 'Bears', cards: deck1 },
          ],
          seed,
        },
        [simpleAgent('werewolves'), simpleAgent('bears')],
        { maxDecisions: 10000 },
      );
      expect(outcome.state.turn.number).toBeGreaterThan(0);
    }
  });
});
