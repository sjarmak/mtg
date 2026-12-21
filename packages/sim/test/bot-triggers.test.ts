/**
 * The bot has to want to cast a trigger.
 *
 * `bot-statics.test.ts` makes this argument for slice A and its opening
 * paragraph is the whole reason this file exists for slice B: `mtg-bc2.132`'s
 * risk 3 is a balance gate that plays 10,035 seeded games, reports healthy
 * win-rate bands, and never once had a bot use the set's mechanic, because the
 * cast policy scores a printed trigger exactly as it scores the vanilla body
 * under it. `config.ts` says so where `triggerValue` is declared: "a balance run
 * over a set whose mechanic never fires reports healthy numbers for a format
 * nobody played".
 *
 * `printedAbilityValue`'s triggered branch was the half nothing reached.
 * Deleting it, which is returning 0 for every condition, left `@mtg/sim`
 * green, which means the weight and the branch that reads it were both
 * decoration. The assertion that fixes that is `bot-statics`': not "the number
 * is bigger" but "the action the bot submits is the trigger card", taken from a
 * real `pendingDecision` and checked with `validateAction`.
 */
import { describe, expect, it } from 'vitest';
import type { AbilityInput, Card, CardInput, TriggerCondition } from '@mtg/dsl';
import { KEYWORDS, parseCard } from '@mtg/dsl';
import type { Action, GameState } from '@mtg/kernel';
import { pendingDecision, scenario, validateAction, lookupObject } from '@mtg/kernel';
import { observeState } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, decideGreedy, printedCardValue } from '@mtg/sim';
import { creature, PLAINS } from './cards';

const config = DEFAULT_GREEDY_CONFIG;

function gainTwo(condition: TriggerCondition): AbilityInput {
  return {
    kind: 'triggered',
    condition,
    effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
  };
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/** A 2/2 for `1W` whose only text is one trigger, so the body is the control. */
function herald(name: string, condition: TriggerCondition, collectorNumber: number): Card {
  const input: CardInput = {
    kind: 'creature',
    id: `tst-${slug(name)}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    abilities: [gainTwo(condition)],
    power: 2,
    toughness: 2,
  };
  return parseCard(input);
}

const ON_ENTER = herald('Tide Herald', 'selfEnters', 620);
const ON_ATTACK = herald('Dawn Herald', 'selfAttacks', 621);
const ON_DEATH = herald('Dusk Herald', 'selfDies', 622);
const VANILLA = creature('Plain Body', 2, 2, [], { generic: 1, W: 1 }, ['W']);

/** Every condition worth nothing: the bot that reads a trigger as text it cannot use. */
const BLIND = {
  ...config.cast,
  triggerValue: {
    structured: 0,
    selfEnters: 0,
    selfAttacks: 0,
    selfDies: 0,
    selfLeavesBattlefield: 0,
    selfPutIntoGraveyardFromBattlefield: 0,
    selfPutIntoGraveyardFromAnywhere: 0,
    youCreatureCardsPutIntoGraveyardFromLibrary: 0,
    enchantedCreatureDies: 0,
    equippedCreatureIsDealtDamage: 0,
    equippedCreatureDies: 0,
    enchantedLandBecomesTapped: 0,
    controlledCreatureDealsCombatDamageToPlayer: 0,
    selfBecomesTarget: 0,
    enchantedCreatureBecomesTarget: 0,
    selfBecomesTargetByOpponent: 0,
    selfDiesNotSacrificed: 0,
    controlledCreatureAttacksAlone: 0,
    selfAttacksAlone: 0,
    selfAndThreeOthersAttack: 0,
    selfAndTwoOthersAttack: 0,
    selfBecomesUntapped: 0,
    selfDealsCombatDamageToCreature: 0,
    beginningOfYourUpkeep: 0,
    beginningOfEachPlayersUpkeep: 0,
    beginningOfEachPlayersDrawStep: 0,
    beginningOfYourEndStep: 0,
    anotherControlledPermanentEnters: 0,
    controlledLandEnters: 0,
    controlledLandSubtypeEnters: 0,
    controlledCreatureEnters: 0,
    controlledCreatureWithPowerFourOrGreaterEnters: 0,
    anotherControlledCreatureSubtypeEnters: 0,
    anotherControlledCreatureEnters: 0,
    anotherCreatureEnters: 0,
    controlledCreatureDies: 0,
    youCastSpell: 0,
    youCastThisSpell: 0,
    youCastSpellTargetingSelf: 0,
    youCastInstantOrSorcery: 0,
    youCastNoncreatureSpell: 0,
    selfDealsCombatDamageToPlayer: 0,
    selfBlocks: 0,
    enchantedCreatureAttacksOrBlocks: 0,
    enchantedCreatureAttacks: 0,
    selfSacrificed: 0,
    selfBlocksCreature: 0,
    selfBlocksOrIsBlockedByGreaterPower: 0,
    selfBlocksOrIsBlockedByCreature: 0,
    youGainLife: 0,
    youDrawCard: 0,
    opponentDrawsCard: 0,
    selfEntersOrAttacks: 0,
    selfTransformsInto: 0,
    selfEntersOrTransformsInto: 0,
    aPlayerCastsWhiteSpell: 0,
    aPlayerCastsBlueSpell: 0,
    aPlayerCastsBlackSpell: 0,
    aPlayerCastsRedSpell: 0,
    aPlayerCastsGreenSpell: 0,
    opponentDealtNoncombatDamage: 0,
    oneOrMoreControlledCreaturesAttack: 0,
    opponentDealtDamageByControlledSource: 0,
    opponentDiscardsCard: 0,
    aPlayerTapsLandForMana: 0,
    selfPlusOnePlusOneCounterRemoved: 0,
    creatureAttacksYouOrPlaneswalkerYouControl: 0,
    selfIsDealtDamage: 0,
    selfBecomesMonstrous: 0,
    selfBecomesRenowned: 0,
    controlledCreatureBecomesRenowned: 0,
    equippedCreatureDealsCombatDamageToPlayer: 0,
    anotherControlledCreatureWithPowerThreeOrGreaterEnters: 0,
    beginningOfEndStep: 0,
    selfIsCycled: 0,
    youExertACreature: 0,
    enchantedPermanentBecomesTapped: 0,
    combatDamageDealtToYouOrPlaneswalkerYouControl: 0,
    opponentDealtDamageBySpellOrPlaneswalkerYouControl: 0,
    selfEntersFromGraveyard: 0,
    selfBecomesBlockedByCreature: 0,
    selfAttacksOrBlocks: 0,
    controlledCreatureAttacks: 0,
    opponentLosesLife: 0,
    controlledCreatureBecomesTargetOfInstantOrSorcerySpell: 0,
    equippedCreatureAttacks: 0,
    enchantedCreatureBecomesTargetOfSpell: 0,
    permanentDealsDamageToYou: 0,
    opponentCastsSpell: 0,
    youSacrificeAnotherPermanent: 0,
    artifactPutIntoOpponentGraveyardFromBattlefield: 0,
    nontokenCreatureDies: 0,
    nontokenCreaturePutIntoYourGraveyardFromBattlefield: 0,
    opponentLandEnters: 0,
    equippedCreatureBecomesBlocked: 0,
    equipmentBecomesUnattached: 0,
    aPlayerCastsInstantOrSorceryTargetingSingleSubtype: 0,
    selfDiesDuringCombat: 0,
    opponentShufflesLibrary: 0,
    enchantedPermanentPutIntoGraveyard: 0,
    beginningOfEnchantedPermanentsControllersUpkeep: 0,
    landWithLinkedExileNameEntersUnderOpponent: 0,
    youTapLandForMana: 0,
    opponentTapsLandForMana: 0,
    landAbilityAddsChosenColorMana: 0,
    youCastPhyrexianSpell: 0,
    youAreDealtDamage: 0,
    youBecomeTargetOfSpell: 0,
    opponentSacrificesNontokenPermanent: 0,
    playerSacrificesCreature: 0,
    playerCastsSpellOfChosenColor: 0,
    creatureWithFlyingAttacks: 0,
    oneOrMoreCreaturesAttack: 0,
    controlledCreatureWithPowerAtMostAttacks: 0,
    controlledSpellOrAbilityCountersSpell: 0,
    cardPutIntoYourGraveyardFromAnywhere: 0,
    cardPutIntoOpponentsGraveyardFromAnywhere: 0,
    controlledSourceDealsDamageToOpponent: 0,
    selfDealsDamageToOpponent: 0,
    controlledCreatureDealsCombatDamageToCreature: 0,
    beginningOfEachOpponentsEndStep: 0,
    beginningOfEachPlayersEndStep: 0,
    enchantedCreatureDealsCombatDamageToPlayer: 0,
    enchantedCreatureIsDealtDamage: 0,
    controlledInstantOrSorcerySameNameInGraveyard: 0,
    enchantedCreatureBlocks: 0,
    enchantedPlayerUpkeep: 0,
    enchantedPlayerCastsInstantOrSorcery: 0,
    aPlayerLosesTheGame: 0,
    subtypeCreatureDealsDamageToYou: 0,
    creatureEntersFromYourGraveyard: 0,
    selfMutates: 0,
    selfPutIntoHandFromGraveyard: 0,
    enchantedPermanentLeavesBattlefield: 0,
    selfPutIntoGraveyardFromLibrary: 0,
    equippedCreatureAttacksAlone: 0,
  },
};

function decide(state: GameState, player: 0 | 1 = 0): Action {
  const decision = pendingDecision(state, 512);
  if (decision === null) throw new Error('no decision pending');
  const action = decideGreedy(
    { state: observeState(state, player, 'test/bot-triggers.test.ts:122'), player, decision },
    config,
  );
  expect(validateAction(state, action)).toBeNull();
  return action;
}

describe('a creature with a printed trigger in hand', () => {
  it('is worth more than the identical vanilla body, whichever condition it carries', () => {
    const vanilla = printedCardValue(config.cast, VANILLA);
    for (const card of [ON_ENTER, ON_ATTACK, ON_DEATH]) {
      expect(printedCardValue(config.cast, card), card.name).toBeGreaterThan(vanilla);
    }
  });

  it('is worth exactly the vanilla body to a bot whose trigger values are zero', () => {
    const vanilla = printedCardValue(BLIND, VANILLA);
    for (const card of [ON_ENTER, ON_ATTACK, ON_DEATH]) {
      expect(printedCardValue(BLIND, card), card.name).toBe(vanilla);
    }
  });

  /**
   * The risk-3 assertion. Two 2/2s for `1W`, two Plains, and one of them says
   * something: a policy that cannot read the trigger picks by the pool order
   * that happens to be there, and the mechanic never reaches the board in
   * 10,035 games.
   */
  it('is the card the bot casts when it can afford only one of the two', () => {
    const start = scenario({
      seed: 'sim/trigger/choice',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[VANILLA, ON_ENTER], []],
    });
    const action = decide(start.state);
    expect(action.type).toBe('castSpell');
    if (action.type !== 'castSpell') return;
    expect(lookupObject(start.state.objects, action.oid)?.card.name).toBe('Tide Herald');
  });
});

/**
 * `DEFAULT_TRIGGER_VALUE`'s docblock states an order and says the order matters
 * more than the magnitudes: an attack trigger repeats, an enter trigger is
 * certain and immediate, a death trigger arrives late and on the opponent's
 * terms. An order argued in prose and asserted nowhere is three numbers anybody
 * may retune in any direction.
 */
describe('what each condition is worth', () => {
  it('ranks a repeating attack trigger over a certain enter trigger over a late death trigger', () => {
    const values = config.cast.triggerValue;
    expect(values.selfAttacks).toBeGreaterThan(values.selfEnters);
    expect(values.selfEnters).toBeGreaterThan(values.selfDies);
  });

  it('carries that ranking through to the card the bot is holding', () => {
    expect(printedCardValue(config.cast, ON_ATTACK)).toBeGreaterThan(printedCardValue(config.cast, ON_ENTER));
    expect(printedCardValue(config.cast, ON_ENTER)).toBeGreaterThan(printedCardValue(config.cast, ON_DEATH));
  });

  /**
   * The table has two ceilings, and the config's prose names both.
   *
   * `selfAttacks` is the most a condition that pays once is worth, and it is
   * what every keyword is priced against. `selfEntersOrAttacks` sits above it
   * because it is the only condition that pays twice from one card — the
   * arrival the moment the spell resolves, then every attack after it — so the
   * table's outright maximum is no longer the number the keyword partition is
   * read against. Asserting one of the two would let the other move silently.
   */
  it('prices the disjunctive condition above every condition that pays once', () => {
    const values = config.cast.triggerValue;
    const paysOnce = Object.entries(values).filter(([condition]) => condition !== 'selfEntersOrAttacks');
    expect(Math.max(...Object.values(values))).toBe(values.selfEntersOrAttacks);
    expect(Math.max(...paysOnce.map(([, value]) => value))).toBe(values.selfAttacks);
  });

  /**
   * Where the trigger table sits against the keyword table, as a partition
   * rather than a bound.
   *
   * "Held below a keyword's" was the docblock's claim and it was true only
   * against the most valuable keyword, which is the reading a single
   * `toBeLessThan(max)` cannot tell apart from the stronger one. Six of the
   * nine keywords are priced at or under the best single-event trigger. Naming
   * the three lists is what makes a later edit to either table show up as a
   * decision.
   */
  it('splits the keyword table around its best single-event condition, the way the config says', () => {
    const keywords = config.cast.keywordValue;
    const best = config.cast.triggerValue.selfAttacks;
    expect(KEYWORDS.filter((keyword) => keywords[keyword] > best).sort()).toEqual([
      'deathtouch',
      'firstStrike',
      'flying',
    ]);
    expect(KEYWORDS.filter((keyword) => keywords[keyword] === best).sort()).toEqual(['lifelink']);
    expect(KEYWORDS.filter((keyword) => keywords[keyword] < best).sort()).toEqual([
      'haste',
      'menace',
      'reach',
      'trample',
      'vigilance',
    ]);
  });
});
