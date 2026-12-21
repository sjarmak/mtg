/**
 * Events, actions and decisions in English, over the kernel's own types.
 *
 * A replay whose detail panel prints JSON is a log viewer, not a replay viewer.
 * Every kernel event gets one sentence here, naming cards and players rather
 * than object ids, because the question this vocabulary exists to answer — why
 * did this game go the way it did — is asked in words.
 *
 * The functions are total: a `LogNames` book always returns something for an
 * id, and the switch over each union is exhaustive, so no branch can fall
 * through to a raw record.
 *
 * # Why this is not in `routes/replay/`
 *
 * It was, and the move is `mtg-bz2` phase 0. There are three event streams in
 * this repository and this renderer was on the wrong one. It took the replay
 * route's zod-parsed `LogEvent`, which is structurally parallel to but nominally
 * distinct from `@mtg/kernel`'s `GameEvent`; a live game log (`mtg-bz2.12`)
 * renders `GameEvent`, and had three ways out. Fork the renderer, which is what
 * `prompt.ts` and `board/Graveyard.ts` both name as the failure they are
 * avoiding — two functions that can disagree. Write a `GameEvent` to `LogEvent`
 * adapter, which is a third derivation of the same union and one more thing to
 * keep level. Or generalize the renderer onto the type the other two are copies
 * of, which is this.
 *
 * It costs nothing to do, because it is already true: `LogEvent`, `LogAction`
 * and `LogResult` are assignable to `GameEvent`, `Action` and `GameResult`, so
 * the replay route hands its parsed records straight in. The reverse is not
 * assignable and does not need to be — the kernel's arrays are `readonly` and
 * zod's are not — which is why this file is typed on the kernel's side of the
 * pair rather than the log's. `test/replay/record.test.ts` already proves the
 * two unions cover each other variant for variant at compile time.
 *
 * # Why the replay route can still not reach the engine
 *
 * `test/replay/record.test.ts` asserts that nothing under `src/routes/replay/`
 * imports `@mtg/kernel` or `@mtg/sim`, so that a view which cannot reach the
 * engine cannot accidentally re-run it. That property is intact: this module
 * imports the kernel's *types* and nothing else, so the import erases and no
 * engine code enters the replay bundle. `test/log/narrate.test.ts` holds that
 * as its own assertion rather than leaving it to inspection.
 */
import {
  assertNever,
  COLOR_WORDS,
  COUNTER_DECLARATIONS,
  formatManaCost,
  GRANTABLE_KEYWORD_PRINT_NAMES,
} from '@mtg/dsl';
import type { Action, Decision, GameEvent, GameResult, PlayerId, Step, Target } from '@mtg/kernel';
import { seatMention, seatOwn, seatPossessive, seatPossessiveLeading, seatVerb } from '../seat';

/**
 * What to call the two players and every object, so a sentence names cards
 * rather than ids.
 *
 * A book rather than a lookup argument, because the answers come from different
 * places on the two surfaces: the replay route builds it from the log's own
 * object table (`routes/replay/narrate.ts`'s `namesFor`), and a live log builds
 * it from the state it is already holding.
 */
export interface LogNames {
  player(id: PlayerId): string;
  /**
   * A permanent or a spell where the sentence is speaking *for* it: the subject
   * of `Gloom Hand untaps.`, the source of `Sandmark Gate Guard deals 2 damage`,
   * the attackers a seat declares. Its printed name and nothing else.
   */
  card(oid: string): string;
  /**
   * The same object where the sentence is pointing *at* it, said as its
   * controller's: `deals 2 combat damage to Player one's Gloom Hand.`
   *
   * `mtg-h9s`. The log had one answer to "what is this object called" while the
   * rail one column to its left had two (`routes/play/naming.ts`), so a board
   * with two Gloom Hands on it read `Player one's Gloom Hand (4/4)` and
   * `Player one's Gloom Hand (4/4 · 2 damage marked)` in the ask column and
   * `Sandmark Gate Guard deals 2 combat damage to Gloom Hand.` in the log.
   *
   * A second method rather than a possessive on `card`, because the split is per
   * slot and not per object: threading the possessive through every mention
   * would print `Player one casts Player one's Skyborn Wingscout.` The rule is the
   * rail's — a target carries the possessive, a source does not — and it is one
   * rule stated in two places because neither module can call the other's
   * version of it (`naming.ts` reads `GameState` through kernel *values*, and
   * this file may import kernel types only).
   *
   * What it deliberately does *not* carry is the rail's twin qualifier
   * (`3/5 · 2 damage marked`). That phrase is read off the board as it stands
   * now, which is the right answer for a decision being made now and a false one
   * in a sentence about turn 3: the log is re-narrated from the finished state
   * on every render, so a historical line would quote a damage mark the
   * permanent picked up six turns later. Two same-named permanents under one
   * controller are therefore still one phrase in the log, which is `mtg-47o`.
   */
  target(oid: string): string;
}

/**
 * The half of the book a sentence about a seat needs, and nothing else.
 *
 * A result or a life total names no card, and a caller that has only two seat
 * labels in hand should not have to invent a card lookup to say who won. Every
 * `LogNames` is one of these, so nothing at a call site changes.
 */
export type SeatBook = Pick<LogNames, 'player'>;

const STEP_WORDS: Readonly<Record<Step, string>> = {
  untap: 'untap',
  upkeep: 'upkeep',
  draw: 'draw',
  precombatMain: 'precombat main',
  beginCombat: 'begin combat',
  declareAttackers: 'declare attackers',
  declareBlockers: 'declare blockers',
  firstStrikeDamage: 'first-strike damage',
  combatDamage: 'combat damage',
  endCombat: 'end of combat',
  postcombatMain: 'postcombat main',
  end: 'end',
  cleanup: 'cleanup',
};

export function stepWords(step: Step): string {
  return STEP_WORDS[step];
}

const MANA_WORDS: Readonly<Record<string, string>> = {
  ...COLOR_WORDS,
  C: 'colorless',
};

function manaWord(color: string): string {
  return MANA_WORDS[color] ?? color;
}

const END_WORDS = {
  lifeZero: 'life reached zero',
  emptyLibrary: 'drew from an empty library',
  poison: 'reached ten poison counters',
  spellOrAbility: 'a spell or ability caused the loss',
  concede: 'conceded',
  turnLimit: 'the turn limit was reached',
  commanderDamage: 'one commander dealt 21 or more combat damage',
  mandatoryLoop: 'only mandatory actions were left, repeating forever',
} as const;

const DESTROY_WORDS = {
  lethalDamage: 'lethal damage',
  deathtouch: 'deathtouch',
  zeroToughness: 'zero toughness',
  destroyEffect: 'a destroy effect',
} as const;

const LIFE_WORDS = {
  damage: 'damage',
  lifelink: 'lifelink',
  gainLife: 'a life-gain effect',
  lifeLoss: 'a life-loss effect',
} as const;

/** CR 603 conditions as the clause a sentence about the source can end with. */
const TRIGGER_WORDS = {
  structured: 'its printed condition',
  selfEnters: 'entering the battlefield',
  selfAttacks: 'attacking',
  selfAttacksAlone: 'attacking alone',
  selfAndThreeOthersAttack: 'attacking with at least three other creatures',
  selfAndTwoOthersAttack: 'attacking with at least two other creatures',
  selfBecomesUntapped: 'becoming untapped',
  selfDies: 'dying',
  selfLeavesBattlefield: 'leaving the battlefield',
  selfPutIntoGraveyardFromBattlefield: 'being put into a graveyard from the battlefield',
  selfPutIntoGraveyardFromAnywhere: 'being put into a graveyard from anywhere',
  enchantedCreatureDies: 'its enchanted creature dying',
  enchantedPermanentLeavesBattlefield: 'its enchanted permanent leaving the battlefield',
  selfPutIntoGraveyardFromLibrary: 'being put into a graveyard from a library',
  oneOrMoreControlledCreaturesAttack: 'one or more controlled creatures attacking',
  enchantedLandBecomesTapped: 'its enchanted land becoming tapped',
  controlledCreatureDealsCombatDamageToPlayer:
    'a creature its controller controls dealing combat damage to a player',
  selfBecomesTarget: 'becoming the target of a spell or ability',
  selfBecomesTargetByOpponent: 'becoming the target of an opposing spell or ability',
  selfDiesNotSacrificed: 'dying without having been sacrificed',
  controlledCreatureAttacksAlone: 'a controlled creature attacking alone',
  selfDealsCombatDamageToCreature: 'dealing combat damage to a creature',
  beginningOfYourUpkeep: "the beginning of its controller's upkeep",
  beginningOfEachPlayersUpkeep: "the beginning of each player's upkeep",
  beginningOfEachPlayersDrawStep: "the beginning of each player's draw step",
  beginningOfYourEndStep: "the beginning of its controller's end step",
  beginningOfEndStep: 'the beginning of the end step',
  selfBecomesMonstrous: 'becoming monstrous',
  selfBecomesRenowned: 'becoming renowned',
  controlledCreatureBecomesRenowned: 'a creature its controller controls becoming renowned',
  anotherControlledPermanentEnters: 'another permanent its controller controls entering the battlefield',
  controlledLandEnters: 'a land its controller controls entering the battlefield',
  controlledLandSubtypeEnters: 'a land of the declared type entering under its control',
  controlledCreatureEnters: 'a creature its controller controls entering',
  anotherControlledCreatureEnters: 'another creature its controller controls entering the battlefield',
  anotherCreatureEnters: 'another creature entering the battlefield',
  controlledCreatureDies: 'a creature its controller controlled dying',
  youCastSpell: 'its controller casting a spell',
  youCastThisSpell: 'its controller casting it',
  youCastSpellTargetingSelf: 'its controller casting a spell that targets it',
  youCastInstantOrSorcery: 'its controller casting an instant or sorcery spell',
  youCastNoncreatureSpell: 'its controller casting a noncreature spell',
  selfDealsCombatDamageToPlayer: 'dealing combat damage to a player',
  selfBlocks: 'blocking',
  enchantedCreatureAttacksOrBlocks: 'its enchanted creature attacking or blocking',
  enchantedCreatureAttacks: 'its enchanted creature attacking',
  selfSacrificed: 'being sacrificed',
  selfIsCycled: 'being cycled',
  youExertACreature: 'its controller exerting a creature',
  enchantedPermanentBecomesTapped: 'its enchanted permanent becoming tapped',
  combatDamageDealtToYouOrPlaneswalkerYouControl:
    'combat damage being dealt to its controller or a planeswalker they control',
  opponentDealtDamageBySpellOrPlaneswalkerYouControl:
    'an opponent being dealt damage by a matching spell or planeswalker they control',
  permanentDealsDamageToYou: 'a permanent dealing damage to its controller',
  opponentCastsSpell: 'an opponent casting a spell',
  youSacrificeAnotherPermanent: 'its controller sacrificing another permanent',
  artifactPutIntoOpponentGraveyardFromBattlefield:
    "an artifact being put into an opponent's graveyard from the battlefield",
  nontokenCreatureDies: 'a nontoken creature dying',
  nontokenCreaturePutIntoYourGraveyardFromBattlefield:
    "a nontoken creature being put into its controller's graveyard from the battlefield",
  opponentLandEnters: "a land entering under an opponent's control",
  equippedCreatureBecomesBlocked: 'its equipped creature becoming blocked',
  equipmentBecomesUnattached: 'this Equipment becoming unattached',
  aPlayerCastsInstantOrSorceryTargetingSingleSubtype:
    'a player casting an instant or sorcery targeting only a single matching creature',
  equippedCreatureDealsCombatDamageToPlayer: 'its equipped creature dealing combat damage to a player',
  equippedCreatureIsDealtDamage: 'its equipped creature being dealt damage',
  equippedCreatureDies: 'its equipped creature dying',
  equippedCreatureAttacksAlone: 'its equipped creature attacking alone',
  enchantedCreatureBecomesTarget: 'its enchanted creature becoming the target of a spell or ability',
  selfBlocksCreature: 'blocking a creature',
  selfBlocksOrIsBlockedByGreaterPower: 'meeting a creature with greater power in a block',
  selfBlocksOrIsBlockedByCreature: 'meeting a creature in a block',
  youGainLife: 'its controller gaining life',
  youDrawCard: 'its controller drawing a card',
  opponentDrawsCard: 'an opponent drawing a card',
  opponentDiscardsCard: 'an opponent discarding a card',
  aPlayerTapsLandForMana: 'a player tapping a land for mana',
  selfPlusOnePlusOneCounterRemoved: 'a +1/+1 counter being removed from it',
  creatureAttacksYouOrPlaneswalkerYouControl:
    'a creature attacking its controller or a planeswalker they control',
  selfIsDealtDamage: 'being dealt damage',
  selfEntersOrAttacks: 'entering the battlefield or attacking',
  selfTransformsInto: 'transforming into its other face',
  selfEntersOrTransformsInto: 'entering the battlefield or transforming into this face',
  youCreatureCardsPutIntoGraveyardFromLibrary:
    'creature cards being put into your graveyard from your library',
  aPlayerCastsWhiteSpell: 'a player casting a white spell',
  aPlayerCastsBlueSpell: 'a player casting a blue spell',
  aPlayerCastsBlackSpell: 'a player casting a black spell',
  aPlayerCastsRedSpell: 'a player casting a red spell',
  aPlayerCastsGreenSpell: 'a player casting a green spell',
  opponentDealtNoncombatDamage: 'an opponent of its controller being dealt noncombat damage',
  opponentDealtDamageByControlledSource:
    'an opponent being dealt damage by a matching source its controller controls',
  controlledCreatureWithPowerFourOrGreaterEnters:
    'a creature its controller controls with power 4 or greater entering the battlefield',
  anotherControlledCreatureWithPowerThreeOrGreaterEnters:
    'another creature its controller controls with power 3 or greater entering the battlefield',
  anotherControlledCreatureSubtypeEnters:
    'another creature of the declared type entering under its controller control',
  controllerControlsNoPermanentWithCounter:
    'its controller controlling no permanent with the required counter',
  selfLoyaltyAtMost: 'having two or fewer loyalty counters on it',
  selfCountersAtLeast: 'having enough counters on it',
  controllerIsNotOwner: 'being controlled by another player',
  siegeDefeated: 'its last defense counter being removed',
  selfBecomesBlocked: 'this creature becoming blocked',
  selfEntersFromGraveyard: 'entering the battlefield from a graveyard',
  selfBecomesBlockedByCreature: 'becoming blocked by a creature',
  selfAttacksOrBlocks: 'attacking or blocking',
  controlledCreatureAttacks: 'a creature you control attacking',
  opponentLosesLife: 'an opponent losing life',
  controlledCreatureBecomesTargetOfInstantOrSorcerySpell:
    'a creature you control becoming the target of an instant or sorcery spell',
  equippedCreatureAttacks: 'equipped creature attacking',
  enchantedCreatureBecomesTargetOfSpell: 'enchanted creature becoming the target of a spell',
  selfDiesDuringCombat: 'dying during combat',
  opponentShufflesLibrary: 'an opponent shuffling their library',
  enchantedPermanentPutIntoGraveyard: 'its enchanted permanent being put into a graveyard',
  beginningOfEnchantedPermanentsControllersUpkeep:
    "the beginning of its enchanted permanent's controller's upkeep",
  landWithLinkedExileNameEntersUnderOpponent:
    "a land with the same name as the exiled card entering under an opponent's control",
  youTapLandForMana: 'its controller tapping a land for mana',
  opponentTapsLandForMana: 'an opponent tapping a land for mana',
  landAbilityAddsChosenColorMana: "a land's ability adding mana of the chosen color",
  youCastPhyrexianSpell: 'its controller casting a spell with Phyrexian mana in its cost',
  youAreDealtDamage: 'its controller being dealt damage',
  youBecomeTargetOfSpell: 'its controller becoming the target of a spell',
  opponentSacrificesNontokenPermanent: 'an opponent sacrificing a nontoken permanent',
  playerSacrificesCreature: 'a player sacrificing a creature',
  playerCastsSpellOfChosenColor: 'a player casting a spell of the chosen color',
  creatureWithFlyingAttacks: 'a creature with flying attacking',
  oneOrMoreCreaturesAttack: 'one or more creatures attacking',
  controlledCreatureWithPowerAtMostAttacks: 'a creature its controller controls with low power attacking',
  controlledSpellOrAbilityCountersSpell: 'a spell or ability you control countering a spell',
  cardPutIntoYourGraveyardFromAnywhere: 'a card being put into your graveyard from anywhere',
  cardPutIntoOpponentsGraveyardFromAnywhere: "a card being put into an opponent's graveyard from anywhere",
  controlledSourceDealsDamageToOpponent: 'a source you control dealing damage to an opponent',
  selfDealsDamageToOpponent: 'dealing damage to an opponent',
  controlledCreatureDealsCombatDamageToCreature: 'a creature you control dealing combat damage to a creature',
  beginningOfEachOpponentsEndStep: "the beginning of each opponent's end step",
  beginningOfEachPlayersEndStep: "the beginning of each player's end step",
  enchantedCreatureDealsCombatDamageToPlayer: 'enchanted creature dealing combat damage to a player',
  enchantedCreatureIsDealtDamage: 'enchanted creature being dealt damage',
  controlledInstantOrSorcerySameNameInGraveyard:
    'casting an instant or sorcery matching a card in your graveyard',
  enchantedCreatureBlocks: 'enchanted creature blocking',
  enchantedPlayerUpkeep: "the beginning of enchanted player's upkeep",
  enchantedPlayerCastsInstantOrSorcery: 'enchanted player casting an instant or sorcery spell',
  aPlayerLosesTheGame: 'a player losing the game',
  subtypeCreatureDealsDamageToYou: 'a matching creature dealing damage to its controller',
  creatureEntersFromYourGraveyard: 'a creature entering from its controller graveyard',
  selfMutates: 'mutating',
  selfPutIntoHandFromGraveyard: 'being put into your hand from your graveyard',
} as const;

/*
 * Every seat word this file says comes from `../seat.ts`, which is the one copy
 * of the rule that the label decides. The five functions below only bind that
 * vocabulary to a `SeatBook`, because a seat arrives here as an id and a
 * `routes/play` sentence has the label in hand already; the rule itself is not
 * restated. It lived in this file until `mtg-crv`, which was filed rather than
 * fixed precisely because the sentence that needed `whom` was in another
 * package directory and this was the log viewer.
 */

function verbFor(id: PlayerId, names: SeatBook, third: string, second: string): string {
  return seatVerb(names.player(id), third, second);
}

function acts(id: PlayerId, names: SeatBook, third: string, second: string): string {
  return `${names.player(id)} ${verbFor(id, names, third, second)}`;
}

/** A seat's possessive: `your hand`, `Bot's hand`. */
function whose(id: PlayerId, names: SeatBook): string {
  return seatPossessive(names.player(id));
}

/** The same possessive opening a sentence, where only the pronoun shifts. */
function whoseLeading(id: PlayerId, names: SeatBook): string {
  return seatPossessiveLeading(names.player(id));
}

/** The possessive that refers back to the sentence's own subject. */
function ownFor(id: PlayerId, names: SeatBook): string {
  return seatOwn(names.player(id));
}

/** A seat a sentence points at rather than speaks for: `damage to you`. */
function whom(id: PlayerId, names: SeatBook): string {
  return seatMention(names.player(id));
}

/**
 * `['a', 'b', 'c']` → `'a, b and c'`, and an empty list → `'nothing'`.
 *
 * Exported because the rail's death beat says the same kind of sentence about
 * the same kind of list (`routes/play/rail.ts`), and a second copy of "how this
 * surface joins names" is how two lines about one board start reading
 * differently.
 */
export function listPhrase(parts: readonly string[]): string {
  if (parts.length === 0) return 'nothing';
  if (parts.length === 1) return parts[0] ?? 'nothing';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1] ?? ''}`;
}

export function describeTarget(target: Target | null, names: LogNames): string {
  if (target === null) return 'no target';
  if (target.kind === 'player') return whom(target.player, names);
  return names.target(target.oid);
}

function targetClause(
  targets: readonly (Target | null)[],
  names: LogNames,
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: Readonly<Record<number, readonly number[]>>,
): string {
  const named: { target: Target; amount: number | undefined }[] = targets.flatMap((target) =>
    target === null ? [] : [{ target, amount: undefined }],
  );
  for (const [slot, choices] of Object.entries(multiTargets ?? {}).sort(
    ([left], [right]) => Number(left) - Number(right),
  )) {
    const allocations = damageAllocations?.[Number(slot)];
    named.push(...choices.map((target, index) => ({ target, amount: allocations?.[index] })));
  }
  if (named.length === 0) return '';
  return ` targeting ${listPhrase(
    named.map(
      ({ target, amount }) =>
        `${describeTarget(target, names)}${amount === undefined ? '' : ` for ${String(amount)}`}`,
    ),
  )}`;
}

function chosenXClause(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : ` for X=${String(value)}`;
}

function damageTargetWords(
  target: { kind: 'player'; player: PlayerId } | { kind: 'permanent'; oid: string },
  names: LogNames,
): string {
  return target.kind === 'player' ? whom(target.player, names) : names.target(target.oid);
}

/** One sentence per kernel event, in the order the reducer emitted them. */
export function describeEvent(event: GameEvent, names: LogNames): string {
  switch (event.type) {
    case 'gameStarted':
      // Who goes first, and nothing else. The seed used to close this sentence
      // in parentheses, and the 2026-08-23 sweep photographed it as event 1 of
      // a replay: "Wield the Obliterator plays first (seed
      // lab/v2/XMP/wield-the-obliterator-sky-islands/1)." the playtester's interface
      // pass puts technical information under *Game details*, and both surfaces
      // that draw this log already carry the seed there under one label
      // (`../routes/game-details.ts`). Nothing is lost: the event still carries
      // it, and it is what `#/play?seed=` takes. `mtg-dcxg.10`.
      return `${acts(event.startingPlayer, names, 'plays', 'play')} first.`;
    case 'libraryShuffled':
      return `${acts(event.player, names, 'shuffles', 'shuffle')} a ${event.cards}-card library.`;
    case 'cardDrawn':
      return `${acts(event.player, names, 'draws', 'draw')} ${names.card(event.oid)}.`;
    case 'drawFromEmptyLibrary':
      return `${acts(event.player, names, 'tries', 'try')} to draw from an empty library.`;
    case 'turnBegan':
      return `Turn ${event.turn} begins. ${acts(event.active, names, 'is', 'are')} active.`;
    case 'stepBegan':
      return `${stepWords(event.step)} step begins.`;
    case 'stepEnded':
      return `${stepWords(event.step)} step ends.`;
    case 'permanentUntapped':
      return `${names.card(event.oid)} untaps.`;
    case 'untapSkipped':
      return `${names.card(event.oid)} stays tapped and does not untap.`;
    case 'permanentTapped':
      return `${names.card(event.oid)} taps.`;
    case 'permanentTransformed':
      return `${event.from} transforms into ${event.to}.`;
    case 'summoningSicknessCleared':
      return `${names.card(event.oid)} loses summoning sickness.`;
    case 'priorityGained':
      return `${acts(event.player, names, 'gets', 'get')} priority.`;
    case 'priorityPassed':
      return `${acts(event.player, names, 'passes', 'pass')} priority.`;
    case 'landPlayed':
      return `${acts(event.player, names, 'plays', 'play')} ${names.card(event.oid)}.`;
    case 'manaProduced':
      return `${names.card(event.sourceOid)} makes ${event.amount} ${manaWord(event.color)} mana for ${whom(event.player, names)}.`;
    case 'manaPoolEmptied':
      return event.wasted === 0
        ? `${whoseLeading(event.player, names)} mana pool empties.`
        : `${whoseLeading(event.player, names)} mana pool empties, wasting ${event.wasted}.`;
    case 'manaPaid':
      return `${acts(event.player, names, 'pays', 'pay')} ${formatManaCost(event.cost)}.`;
    case 'spellCast':
      return `${acts(event.player, names, 'casts', 'cast')} ${names.card(event.oid)}${chosenXClause(event.chosenX)}${targetClause(event.targets, names, event.multiTargets, event.damageAllocations)}.`;
    case 'spellCopied':
      return `${acts(event.player, names, 'copies', 'copy')} ${names.card(event.copiedFrom)}${chosenXClause(event.chosenX)}${targetClause(event.targets, names, event.multiTargets, event.damageAllocations)}.`;
    case 'spellTargetsChanged':
      return `${acts(event.player, names, 'changes', 'change')} the targets of ${names.card(event.oid)}${targetClause(event.targets, names)}.`;
    case 'abilityActivated':
      return `${acts(event.player, names, 'activates', 'activate')} ${names.card(event.source)} ability ${event.index + 1}${chosenXClause(event.chosenX)}${targetClause(event.targets, names)}.`;
    case 'abilityTriggered':
      if (event.condition === 'cascade') return `${names.card(event.source)}'s Cascade triggers.`;
      if (event.condition === 'persist') return `${names.card(event.source)}'s Persist triggers.`;
      if (event.condition === 'undying') return `${names.card(event.source)}'s Undying triggers.`;
      if (event.condition === 'evoke') return `${names.card(event.source)}'s evoke sacrifice triggers.`;
      if (event.condition === 'echo') return `${names.card(event.source)}'s Echo triggers.`;
      if (event.condition === 'vanishingTick')
        return `${names.card(event.source)}'s Vanishing removes a time counter.`;
      if (event.condition === 'vanishingSacrifice')
        return `${names.card(event.source)}'s Vanishing sacrifice triggers.`;
      if (event.condition === 'suspendTick')
        return `${names.card(event.source)}'s suspend removes a time counter.`;
      if (event.condition === 'suspendCast')
        return `${names.card(event.source)}'s suspend lets its controller cast it.`;
      if (event.condition === 'miracle') return `${names.card(event.source)}'s Miracle triggers.`;
      if (event.condition === 'rebound') return `${names.card(event.source)}'s Rebound triggers.`;
      if (event.condition === 'haunt') return `${names.card(event.source)}'s Haunt triggers.`;
      if (event.condition === 'livingWeapon') return `${names.card(event.source)}'s Living weapon triggers.`;
      if (event.condition === 'forMirrodin') return `${names.card(event.source)}'s For Mirrodin! triggers.`;
      if (event.condition === 'jobSelect') return `${names.card(event.source)}'s Job select triggers.`;
      if (event.condition === 'bushido') return `${names.card(event.source)}'s Bushido triggers.`;
      if (event.condition === 'flanking') return `${names.card(event.source)}'s Flanking triggers.`;
      if (event.condition === 'soulshift') return `${names.card(event.source)}'s Soulshift triggers.`;
      if (event.condition === 'afterlife') return `${names.card(event.source)}'s Afterlife triggers.`;
      if (event.condition === 'mobilize') return `${names.card(event.source)}'s Mobilize triggers.`;
      if (event.condition === 'mentor') return `${names.card(event.source)}'s Mentor triggers.`;
      if (event.condition === 'training') return `${names.card(event.source)}'s Training triggers.`;
      if (event.condition === 'stonehewer') return `${names.card(event.source)}'s Stonehewer triggers.`;
      if (event.condition === 'reflexiveSacrifice')
        return `${names.card(event.source)}'s destruction ability triggers after the sacrifice.`;
      if (event.condition === 'selfExerted') return `${names.card(event.source)}'s exert ability triggers.`;
      if (event.condition === 'replicate') return `${names.card(event.source)}'s Replicate triggers.`;
      if (event.condition === 'cipher') return `${names.card(event.source)}'s Cipher triggers.`;
      if (event.condition === 'cumulativeUpkeep')
        return `${names.card(event.source)}'s cumulative upkeep triggers.`;
      if (event.condition === 'exploit') return `${names.card(event.source)}'s exploit triggers.`;
      if (event.condition === 'partnerWith') return `${names.card(event.source)}'s partner with triggers.`;
      return `${names.card(event.source)}'s ability ${event.index + 1} triggers on ${TRIGGER_WORDS[event.condition]}, under ${whose(event.player, names)} control.`;
    case 'cardSuspended':
      return `${acts(event.player, names, 'suspends', 'suspend')} ${names.card(event.oid)} with ${String(event.time)} time counter${event.time === 1 ? '' : 's'}.`;
    case 'cardForetold':
      return `${acts(event.player, names, 'foretells', 'foretell')} a card face down.`;
    case 'creatureExploited':
      return `${names.card(event.exploiter)} exploits ${names.card(event.exploited)}.`;
    case 'timeCounterRemoved':
      return `A time counter is removed from ${names.card(event.oid)}; ${String(event.remaining)} left.`;
    case 'triggerModeChosen':
      return `${names.card(event.source)}'s triggered ability goes on the stack with mode ${String(event.mode + 1)} chosen.`;
    case 'triggerTargetsChosen':
      return `${names.card(event.source)}'s triggered ability goes on the stack${targetClause(event.targets, names, event.multiTargets, event.damageAllocations)}.`;
    case 'triggerDeclined':
      return `${names.card(event.source)}'s controller declines its triggered ability.`;
    case 'triggerRemoved':
      return `${names.card(event.source)}'s triggered ability is removed from the stack: ${event.why}.`;
    case 'spellCountered':
      return `${names.card(event.oid)} is countered by ${names.card(event.by)}.`;
    case 'abilityCountered':
      return `${names.card(event.oid)} is countered by ${names.card(event.by)}.`;
    case 'freeCastDeclined':
      return `${acts(event.player, names, 'leaves', 'leave')} ${names.card(event.oid)} in exile.`;
    case 'spellFizzled':
      return `${names.card(event.oid)} fizzles: every target is gone.`;
    case 'spellDeclined':
      return `${acts(event.player, names, 'declines', 'decline')} to resolve ${names.card(event.oid)}.`;
    case 'unlessPaid':
      return event.source === undefined
        ? `${acts(event.player, names, 'pays', 'pay')} the cost, and ${names.card(event.oid)} does nothing.`
        : `${acts(event.player, names, 'pays', 'pay')} the cost, and ${names.card(event.source)}'s ability does nothing.`;
    case 'resolutionBegan':
      return `${names.card(event.oid)} resolves.`;
    case 'effectSkipped':
      return `${names.card(event.oid)} skips effect ${event.index + 1}: ${event.why}.`;
    case 'zoneChanged':
      return `${names.card(event.oid)} moves from ${event.from} to ${event.to}.`;
    case 'permanentEntered':
      return `${names.card(event.oid)} enters the battlefield under ${whose(event.controller, names)} control.`;
    case 'tokenCreated':
      return `${acts(event.controller, names, 'creates', 'create')} a ${event.name} token.`;
    case 'damageDealt':
      return `${names.card(event.sourceOid)} deals ${event.amount}${event.deathtouch ? ' deathtouch' : ''}${event.combat ? ' combat' : ''} damage to ${damageTargetWords(event.target, names)}.`;
    case 'damagePrevented':
      return `${event.amount} damage from ${names.card(event.sourceOid)} to ${damageTargetWords(event.target, names)} is prevented.`;
    case 'replacementApplied':
      return `A replacement effect rewrote a ${event.event} event.`;
    case 'countersChanged':
      return event.defense !== undefined
        ? `${names.card(event.oid)} now has ${event.defense} defense counter${event.defense === 1 ? '' : 's'}.`
        : event.loyalty === undefined
          ? `${names.card(event.oid)} now has ${event.plusOnePlusOne} +1/+1 and ${event.minusOneMinusOne} -1/-1 counters.`
          : `${names.card(event.oid)} now has ${event.loyalty} loyalty counter${event.loyalty === 1 ? '' : 's'}.`;
    case 'countersPlaced':
      return `${names.player(event.by)} ${acts(event.by, names, 'puts', 'put')} ${event.count} ${COUNTER_DECLARATIONS[event.counter].printName} counter${event.count === 1 ? '' : 's'} on ${names.card(event.oid)}.`;
    case 'battleDefeated':
      return `${names.card(event.oid)} is defeated.`;
    case 'counterRemoved':
      return `${event.count} ${COUNTER_DECLARATIONS[event.counter].printName} counter${event.count === 1 ? '' : 's'} ${event.count === 1 ? 'is' : 'are'} removed from ${names.card(event.oid)}.`;
    case 'lifeChanged':
      return `${
        event.delta < 0
          ? acts(event.player, names, 'loses', 'lose')
          : acts(event.player, names, 'gains', 'gain')
      } ${Math.abs(event.delta)} life to ${event.life} (${LIFE_WORDS[event.reason]}).`;
    // Two sentences, because two layers. A layer-7c record is a delta and
    // "gets +1/+1" is what Magic calls it; a layer-7b record is a set and the
    // same words about it are simply false — Diminish on a 5/5 does not give
    // it +1/+1, it makes its base 1/1. The `layer` field is what the event
    // carries to tell them apart, so the log branches on it rather than on the
    // sign of the numbers, which cannot distinguish `+1/+1` from `base 1/1`.
    case 'continuousEffectAdded':
      return event.layer === '7b'
        ? `${names.card(event.targetOid)} has base power and toughness ${event.power}/${event.toughness} in layer ${event.layer}.`
        : `${names.card(event.targetOid)} gets ${event.power >= 0 ? '+' : ''}${event.power}/${event.toughness >= 0 ? '+' : ''}${event.toughness} in layer ${event.layer}.`;
    case 'permanentAnimated': {
      const colors = event.colors.map((color) => COLOR_WORDS[color]).join(' and ');
      const traits = [colors, ...event.subtypes].filter((word) => word !== '').join(' ');
      return `${names.card(event.targetOid)} becomes a ${event.power}/${event.toughness} ${traits === '' ? '' : `${traits} `}creature in addition to its other types for as long as ${names.card(event.sourceOid)} remains on the battlefield.`;
    }
    case 'controlEffectAdded':
      return `${names.player(event.controller)} gains control of ${names.card(event.targetOid)} in layer ${event.layer}.`;
    case 'subtypeAdded':
      return `${names.card(event.targetOid)} becomes a ${event.subtype} in addition to its other types in layer ${event.layer}.`;
    case 'keywordGranted':
      return `${names.card(event.targetOid)} gains ${GRANTABLE_KEYWORD_PRINT_NAMES[event.keyword]} in layer ${event.layer}.`;
    case 'becameMonstrous':
      return `${names.card(event.oid)} becomes monstrous with ${String(event.count)} +1/+1 counter${event.count === 1 ? '' : 's'}.`;
    case 'becameRenowned':
      return `${names.card(event.oid)} becomes renowned with ${String(event.count)} +1/+1 counter${event.count === 1 ? '' : 's'}.`;
    case 'protectionGranted':
      return `${names.card(event.targetOid)} gains protection from ${COLOR_WORDS[event.color]} in layer ${event.layer}.`;
    case 'playerProtectionGranted':
      return `${acts(event.player, names, 'gains', 'gain')} protection from ${COLOR_WORDS[event.color]} until end of turn.`;
    case 'keywordAbilityRemoved':
      return `${names.card(event.targetOid)} loses defender in layer ${event.layer}.`;
    case 'continuousEffectsExpired':
      return `${event.ids.length} continuous effect${event.ids.length === 1 ? '' : 's'} expire.`;
    case 'permanentDestroyed':
      return `${names.card(event.oid)} is destroyed by ${DESTROY_WORDS[event.reason]}.`;
    case 'permanentSacrificed':
      return `${acts(event.player, names, 'sacrifices', 'sacrifice')} ${names.card(event.oid)}.`;
    case 'permanentRegenerated':
      return `${names.card(event.oid)} regenerates.`;
    case 'attackersDeclared':
      return event.attacks.length === 0
        ? `${acts(event.player, names, 'attacks', 'attack')} with nothing.`
        : `${acts(event.player, names, 'attacks', 'attack')} with ${listPhrase(
            event.attacks.map(
              (attack) =>
                `${names.card(attack.oid)} at ${
                  typeof attack.defender === 'number'
                    ? whom(attack.defender, names)
                    : names.target(attack.defender.oid)
                }`,
            ),
          )}.`;
    case 'blockersDeclared':
      return event.blocks.length === 0
        ? `${acts(event.player, names, 'blocks', 'block')} with nothing.`
        : // The attacker is the other seat's and the blockers are this one's, so
          // the possessive falls on exactly the half the sentence is pointing at.
          `${acts(event.player, names, 'blocks', 'block')} ${listPhrase(event.blocks.map((block) => `${names.target(block.attacker)} with ${listPhrase(block.blockers.map((oid) => names.card(oid)))}`))}.`;
    case 'blockerOrderChosen':
      return `${names.card(event.attacker)} assigns damage to ${listPhrase(event.blockers.map((oid) => names.target(oid)))} in that order.`;
    case 'attackerOrderChosen':
      return `${names.card(event.blocker)} assigns damage to ${listPhrase(event.attackers.map((oid) => names.target(oid)))} in that order.`;
    case 'combatDamageStep':
      return event.firstStrike ? 'First-strike combat damage is dealt.' : 'Combat damage is dealt.';
    case 'cardsMilled':
      return `${acts(event.player, names, 'mills', 'mill')} ${listPhrase(event.oids.map((oid) => names.card(oid)))}.`;
    case 'cardsScried':
      return `${acts(event.player, names, 'scries', 'scry')} ${event.count}, putting ${event.bottom} on the bottom.`;
    case 'creaturesPaired':
      return `${names.card(event.oid)} becomes paired with ${names.card(event.partner)}.`;
    case 'explored':
      return `${names.card(event.oid)} explores${event.land ? ', revealing a land card' : ', revealing a nonland card'}.`;
    case 'cardsSurveilled':
      return `${acts(event.player, names, 'surveils', 'surveil')} ${event.count}, putting ${event.graveyard} in the graveyard.`;
    case 'coinFlipped':
      return `${acts(event.player, names, event.result === 'win' ? 'wins' : 'loses', event.result === 'win' ? 'win' : 'lose')} the coin flip for ${names.card(event.sourceOid)}.`;
    case 'dieRolled':
      return `${acts(event.player, names, 'rolls', 'roll')} a ${event.natural} on a d${event.sides} for ${names.card(event.sourceOid)}, ${event.total} in total.`;
    case 'popularityGained':
      return `${acts(event.player, names, 'gains', 'gain')} ${event.amount} popularity, ${event.total} in all.`;
    case 'monarchChanged':
      return `${acts(event.player, names, 'becomes', 'become')} the monarch.`;
    case 'dayNightChanged':
      return `It becomes ${event.next}.`;
    case 'ringTempted':
      return event.ringBearer === null
        ? `The Ring tempts ${names.player(event.player)} (tier ${String(Math.min(4, event.count))}).`
        : `The Ring tempts ${names.player(event.player)} (tier ${String(Math.min(4, event.count))}); ${names.card(event.ringBearer)} becomes Ring-bearer.`;
    case 'cardsDiscarded':
      return `${acts(event.player, names, 'discards', 'discard')} ${listPhrase(event.oids.map((oid) => names.card(oid)))}.`;
    case 'handRevealed':
      return event.oids.length === 0
        ? `${acts(event.player, names, 'reveals', 'reveal')} an empty hand.`
        : `${acts(event.player, names, 'reveals', 'reveal')} ${listPhrase(event.oids.map((oid) => names.card(oid)))}.`;
    case 'libraryTopRevealed':
      return `${acts(event.player, names, 'reveals', 'reveal')} ${listPhrase(
        event.oids.map((oid) => names.card(oid)),
      )} off the top of ${ownFor(event.player, names)} library.`;
    case 'libraryCardsRevealed':
      return `${acts(event.player, names, 'reveals', 'reveal')} ${listPhrase(
        event.oids.map((oid) => names.card(oid)),
      )} from among cards looked at in ${ownFor(event.player, names)} library.`;
    // Named cards where `librarySearched` below has none, and the difference is
    // the card's own clause: this event exists only because the card said
    // "reveal", so printing the names is the effect rather than a leak.
    case 'librarySearchRevealed':
      return `${acts(event.player, names, 'reveals', 'reveal')} ${listPhrase(
        event.oids.map((oid) => names.card(oid)),
      )} from ${ownFor(event.player, names)} library.`;
    case 'librarySearched':
      // No card name, because the event carries none: what a search found is
      // announced by the move that follows it when it becomes public, and is
      // never announced when it does not. A line that named the card here would
      // be the narrator leaking what the kernel deliberately did not log.
      return event.found
        ? `${acts(event.player, names, 'searches', 'search')} ${ownFor(event.player, names)} library and ${verbFor(
            event.player,
            names,
            'finds',
            'find',
          )} a card.`
        : `${acts(event.player, names, 'searches', 'search')} ${ownFor(event.player, names)} library and ${verbFor(
            event.player,
            names,
            'finds',
            'find',
          )} nothing.`;
    case 'handMulliganed':
      return `${acts(event.player, names, 'shuffles', 'shuffle')} ${ownFor(event.player, names)} opening hand back and ${verbFor(
        event.player,
        names,
        'draws',
        'draw',
      )} a new one (mulligan ${event.mulligans}).`;
    case 'handKept':
      return event.bottomed.length === 0
        ? `${acts(event.player, names, 'keeps', 'keep')} ${ownFor(event.player, names)} opening hand.`
        : `${acts(event.player, names, 'keeps', 'keep')}, putting ${listPhrase(
            event.bottomed.map((oid) => names.card(oid)),
          )} on the bottom of ${ownFor(event.player, names)} library.`;
    case 'damageCleared':
      return `Marked damage wears off at the end of turn ${event.turn}.`;
    case 'cardCycled':
      return `${acts(event.player, names, 'cycles', 'cycle')} ${names.card(event.oid)}.`;
    case 'creatureExerted':
      return `${acts(event.player, names, 'exerts', 'exert')} ${names.card(event.oid)}.`;
    case 'energyChanged':
      return event.delta >= 0
        ? `${acts(event.player, names, 'gets', 'get')} ${String(event.delta)} energy (now ${String(event.total)}).`
        : `${acts(event.player, names, 'pays', 'pay')} ${String(-event.delta)} energy (now ${String(event.total)}).`;
    case 'creatureCrewedVehicle':
      return `${names.card(event.crewOid)} crews ${names.card(event.vehicleOid)}.`;
    case 'turnedFaceUp':
      return `${acts(event.controller, names, 'turns', 'turn')} ${names.card(event.oid)} face up.`;
    case 'doorUnlocked':
      return `${acts(event.controller, names, 'unlocks', 'unlock')} door ${String(event.door + 1)} of ${names.card(event.oid)}.`;
    case 'outlastActivated':
      return `${acts(event.controller, names, 'activates', 'activate')} ${names.card(event.oid)}'s outlast ability.`;
    case 'cardsExiledFromGraveyard':
      return `${String(event.count)} card${event.count === 1 ? '' : 's'} exiled from ${names.player(event.player)}'s graveyard.`;
    case 'lookedAt':
      return event.aspect === 'hand'
        ? `${acts(event.player, names, 'looks', 'look')} at ${names.player(event.target as PlayerId)}'s hand.`
        : `${acts(event.player, names, 'looks', 'look')} at a face-down permanent.`;
    case 'emblemCreated':
      return `${acts(event.player, names, 'gets', 'get')} ${event.name}.`;
    case 'delayedZoneChangeScheduled':
      return `${names.card(event.source)} schedules ${names.card(event.target)} to return tapped under its owner's control at the beginning of turn ${event.dueTurn}'s end step.`;
    case 'delayedCounterPlacementScheduled':
      return `${names.card(event.source)} schedules ${event.count} ${COUNTER_DECLARATIONS[event.counter].printName} counter${event.count === 1 ? '' : 's'} for ${names.card(event.target)} at the beginning of turn ${event.dueTurn}'s end step.`;
    case 'delayedSpellCopyScheduled':
      return `${names.card(event.source)} schedules a copy of ${ownFor(event.player, names)} next instant or sorcery spell this turn.`;
    case 'creatureMutated':
      return `${names.card(event.oid)} mutates under ${whose(event.controller, names)} control.`;
    case 'playerLost':
      return `${acts(event.player, names, 'loses', 'lose')} the game: ${END_WORDS[event.reason]}.`;
    case 'gameEnded':
      return event.winner === null
        ? `The game is a draw on turn ${event.turn}: ${END_WORDS[event.reason]}.`
        : `${acts(event.winner, names, 'wins', 'win')} on turn ${event.turn}: ${END_WORDS[event.reason]}.`;
    default:
      return assertNever(event, 'describeEvent');
  }
}

/** The announced casting price, shared by complete and staged cast narration. */
function castingCostWords(
  castingCost: NonNullable<Extract<Action, { type: 'castSpell' }>['castingCost']>,
): string {
  switch (castingCost) {
    case 'mana':
      return 'printed mana';
    case 'alternative':
      return 'the alternative cost';
    case 'overload':
      return 'its overload cost';
    case 'bestow':
      return 'its bestow cost';
    case 'flashback':
    case 'grantedFlashback':
      return 'its flashback cost';
    case 'retrace':
      return 'retrace';
    case 'jumpStart':
      return 'jump-start';
    case 'escape':
      return 'its escape cost';
    case 'evoke':
      return 'its evoke cost';
    case 'foretell':
      return 'its foretell cost';
    case 'madness':
      return 'its madness cost';
    case 'disturb':
      return 'its disturb cost';
    case 'mutate':
      return 'its mutate cost';
    case 'miracle':
      return 'its miracle cost';
    case 'withoutMana':
      return 'no mana payment';
    default:
      return assertNever(castingCost, 'castingCostWords');
  }
}

/** One phrase per action, written as the choice the player or bot made. */
export function describeAction(action: Action, names: LogNames): string {
  switch (action.type) {
    case 'passPriority':
      return 'pass priority';
    case 'suspendCard':
      return `suspend ${names.card(action.oid)}`;
    case 'foretellCard':
      return `foretell ${names.card(action.oid)}`;
    case 'castMorph':
      return `cast ${names.card(action.oid)} face down`;
    case 'turnFaceUp':
      return `turn ${names.card(action.oid)} face up`;
    case 'unlockDoor':
      return `unlock door ${String(action.door + 1)} of ${names.card(action.oid)}`;
    case 'activateNinjutsu':
      return `ninjutsu ${names.card(action.oid)} returning ${names.card(action.returnAttacker)}`;
    case 'answerEntryRevealSubtype':
      return action.reveal ? 'reveal a matching card from hand' : 'do not reveal';
    case 'activateMomir':
      return `activate Momir (X=${String(action.x)}), discarding ${names.card(action.discard)}`;
    case 'activateJhoira':
      return `activate Jhoira (${action.kind}), discarding ${names.card(action.discard)}`;
    case 'playLand':
      return `play ${names.card(action.oid)}`;
    case 'castSpell': {
      const cost = action.castingCost === undefined ? '' : ` using ${castingCostWords(action.castingCost)}`;
      const paid = action.sacrifices ?? [];
      const sacrifice =
        paid.length === 0 ? '' : ` sacrificing ${paid.map((oid) => names.card(oid)).join(', ')}`;
      const discarded = action.discards ?? [];
      const discard =
        discarded.length === 0 ? '' : ` discarding ${listPhrase(discarded.map((oid) => names.card(oid)))}`;
      const exiled = action.exiles ?? [];
      const exile =
        exiled.length === 0
          ? ''
          : ` exiling ${listPhrase(exiled.map((oid) => names.card(oid)))} from ${action.castingCost === 'evoke' ? 'hand' : 'graveyard'}`;
      const revealed = action.reveals ?? [];
      const reveal =
        revealed.length === 0
          ? ''
          : ` revealing ${listPhrase(revealed.map((oid) => names.card(oid)))} from hand`;
      return `cast ${names.card(action.oid)}${chosenXClause(action.x)}${cost}${sacrifice}${discard}${exile}${reveal}${targetClause(action.targets, names, action.multiTargets, action.damageAllocations)}`;
    }
    case 'activateManaAbility': {
      const taps = action.taps ?? [];
      const sacrifices = action.sacrifices ?? [];
      const tapped = taps.length === 0 ? '' : ` tapping ${listPhrase(taps.map((oid) => names.target(oid)))}`;
      const sacrificed =
        sacrifices.length === 0
          ? ''
          : ` sacrificing ${listPhrase(sacrifices.map((oid) => names.target(oid)))}`;
      return `tap ${names.card(action.oid)} for ${action.amount === undefined ? '' : `${String(action.amount)} `}${manaWord(action.color)}${tapped}${sacrificed}`;
    }
    case 'activateAbility':
      // The index rather than the printed line: a viewer holds a card
      // dictionary, not a renderer, and a log that re-derived oracle text
      // would be a second printer that can disagree with the card face.
      return `activate ${names.card(action.oid)} ability ${action.abilityIndex + 1}${action.mode === undefined ? '' : ` mode ${String(action.mode + 1)}`}${targetClause(action.targets, names, action.multiTargets, action.damageAllocations)}`;
    case 'declareAttackers':
      return action.attackers.length === 0
        ? 'attack with nothing'
        : `attack with ${listPhrase(
            action.attackers.map(
              (attack) =>
                `${names.card(attack.oid)} at ${
                  typeof attack.defender === 'number'
                    ? whom(attack.defender, names)
                    : names.target(attack.defender.oid)
                }`,
            ),
          )}`;
    case 'declareBlockers':
      return action.blocks.length === 0
        ? 'block with nothing'
        : `block ${listPhrase(action.blocks.map((block) => `${names.target(block.attacker)} with ${names.card(block.blocker)}`))}`;
    case 'orderBlockers':
      return `order blockers ${listPhrase(action.orders.map((order) => `${names.card(order.attacker)}: ${listPhrase(order.blockers.map((oid) => names.target(oid)))}`))}`;
    case 'orderAttackers':
      return `order attackers ${listPhrase(action.orders.map((order) => `${names.card(order.blocker)}: ${listPhrase(order.attackers.map((oid) => names.target(oid)))}`))}`;
    case 'discard':
    case 'chooseDiscards':
      // One line for two actions, which the arms above never share, and it is
      // right here for the reason it would be wrong in the referee's frames:
      // this is a *log* line, read after the fact beside the seat that took the
      // move, and "player 1 discards Shock" says the same true thing whichever
      // seat chose it. Who chose is already in the line's subject.
      return `discard ${listPhrase(action.oids.map((oid) => names.card(oid)))}`;
    case 'mulligan':
      return 'mulligan this hand';
    case 'keepHand':
      return action.bottom.length === 0
        ? 'keep this hand'
        : `keep this hand, bottoming ${listPhrase(action.bottom.map((oid) => names.card(oid)))}`;
    case 'chooseOpeningHandAction':
      return action.oid === null
        ? 'finish opening-hand actions'
        : `begin with ${names.card(action.oid)} on the battlefield`;
    case 'chooseTriggerMode':
      return `choose mode ${String(action.mode + 1)} for ${names.card(action.oid)}`;
    case 'answerMiracleReveal':
      return action.reveal
        ? `reveal ${names.card(action.oid)} for its miracle cost`
        : `keep ${names.card(action.oid)} hidden`;
    case 'chooseTriggerTargets':
      return `aim ${names.card(action.oid)}${targetClause(action.targets, names, action.multiTargets, action.damageAllocations)}`;
    case 'answerOptionalTrigger':
      return action.accept ? `take ${names.card(action.oid)}` : `decline ${names.card(action.oid)}`;
    case 'answerMay':
      return action.accept ? `resolve ${names.card(action.oid)}` : `decline ${names.card(action.oid)}`;
    case 'answerUnless':
      return action.pay ? `pay to stop ${names.card(action.oid)}` : `let ${names.card(action.oid)} resolve`;
    case 'declineFreeCast':
      return `leave ${names.card(action.oid)} in exile`;
    case 'chooseCommanderReturn':
      return action.returnToCommand
        ? 'move the commander to the command zone'
        : 'leave the commander in the destination zone';
    case 'chooseExert':
      return action.exert ? 'exert the attacking creature' : 'do not exert the attacking creature';
    case 'keepLegend':
      // Every option under this decision names the same card, so this line is
      // one `optionLabels` always disambiguates by object id. That is right: the
      // id is the only thing separating two copies in a record that holds no
      // board.
      return `keep ${names.card(action.oid)}`;
    // CR 701.17a: the log names the creature that left, not the caster who
    // made it happen — the seat in the subject is the one who chose.
    case 'sacrificePermanent':
      return `sacrifice ${names.card(action.oid)}`;
    case 'chooseOptionalSacrifice':
      return action.oid === null ? 'decline to sacrifice' : `sacrifice ${names.card(action.oid)}`;
    case 'choosePermanentToKeep':
      return `keep ${names.card(action.oid)}`;
    case 'assignPermanentToPile':
      return `put ${names.card(action.oid)} in ${action.pile === 0 ? 'the first' : 'the second'} pile`;
    case 'chooseSacrificePile':
      return `sacrifice ${action.pile === 0 ? 'the first' : 'the second'} pile`;
    case 'choosePermanentToUntap':
      return action.oid === null ? 'finish choosing permanents to untap' : `untap ${names.card(action.oid)}`;
    case 'chooseProliferate':
      if (action.choice === null) return 'finish proliferating';
      return `choose ${action.choice.kind === 'permanent' ? names.card(action.choice.oid) : names.player(action.choice.player)} for proliferate`;
    case 'scry':
      return `keep ${String(action.top.length)} on top and put ${String(action.bottom.length)} on the bottom`;
    case 'surveil':
      return `keep ${String(action.top.length)} on top and put ${String(action.graveyard.length)} in the graveyard`;
    case 'orderTopLibrary':
      return `put ${String(action.cards.length)} cards back in order`;
    case 'chooseTopLibraryShuffle':
      return action.shuffle ? 'shuffle their library' : 'leave their library in order';
    case 'selectFromTopLibrary':
      if (action.alsoChosen !== undefined)
        return `put ${String(1 + action.alsoChosen.length)} cards into their hand`;
      return action.chosen === null
        ? 'take no card and order the rest'
        : `take ${names.card(action.chosen)} and order the rest`;
    case 'separateTopLibraryPiles':
      return `make piles of ${String(action.first.length)} and ${String(action.second.length)}`;
    case 'chooseTopLibraryPile':
      return `choose pile ${String(action.pile + 1)}`;
    case 'searchLibrary':
      return action.answer === 'decline'
        ? 'decline to search'
        : action.answer === 'accept'
          ? 'search their library'
          : action.found === null
            ? 'find nothing'
            : `take ${names.card(action.found)}`;
    case 'chooseSearchDestination':
      return `assign ${names.card(action.one)} to the one-card destination`;
    // "take nothing", where the search above says "find nothing": failing to
    // find is CR 701.19c's licensed answer to a hidden zone, and a graveyard
    // is public, so declining here is a decision anybody watching could have
    // predicted rather than a fact the searcher alone knows.
    case 'chooseFromGraveyard':
      return action.chosen === null ? 'take nothing' : `take ${names.card(action.chosen)}`;
    case 'chooseFromRevealedHand':
      return action.chosen === null
        ? 'choose no card from hand'
        : `choose ${names.card(action.chosen)} from hand`;
    case 'chooseSoulbondPair':
      return action.partner === null ? 'decline to pair' : `pair with ${names.card(action.partner)}`;
    case 'chooseFromBattlefield':
      return `return ${names.card(action.chosen)} to its owner's hand`;
    case 'choosePopulateToken':
      return `create a copy of ${names.card(action.token)}`;
    case 'chooseCardName':
      return `name ${action.name}`;
    case 'chooseNamedZoneExile':
      return action.oid === null ? 'finish choosing named cards' : `exile ${names.card(action.oid)}`;
    case 'chooseSpellTargets':
      return `choose targets for ${names.card(action.oid)}${targetClause(action.targets, names, action.multiTargets, action.damageAllocations)}`;
    case 'beginCastSpell': {
      const cost = action.castingCost === undefined ? '' : ` using ${castingCostWords(action.castingCost)}`;
      const paid = action.sacrifices ?? [];
      const sacrifice =
        paid.length === 0 ? '' : ` sacrificing ${paid.map((oid) => names.card(oid)).join(', ')}`;
      const discarded = action.discards ?? [];
      const discard =
        discarded.length === 0 ? '' : ` discarding ${listPhrase(discarded.map((oid) => names.card(oid)))}`;
      return `begin casting ${names.card(action.oid)}${chosenXClause(action.x)}${cost}${sacrifice}${discard}${targetClause(action.targets, names)}`;
    }
    case 'choosePluralTarget':
      return action.target === null
        ? `finish choosing targets for ${names.card(action.oid)}`
        : `add a target for ${names.card(action.oid)}${targetClause([action.target], names)}`;
    case 'allocateDividedDamage':
      return `assign ${String(action.amount)} damage for ${names.card(action.oid)}`;
    case 'chooseEntryCopy':
      return action.copyOf === null
        ? `have ${names.card(action.oid)} enter normally`
        : `have ${names.card(action.oid)} enter as a copy of ${names.card(action.copyOf)}`;
    case 'chooseEntryCounterPermanent':
      return `put the entry counter on ${names.card(action.permanent)}`;
    case 'chooseEntryAuraHost':
      return `have ${names.card(action.oid)} enter attached to ${names.card(action.host)}`;
    case 'chooseTriggerNext':
      return `put trigger ${String(action.position + 1)} on the stack next`;
    case 'chooseEntryTimestampNext':
      return `give ${names.card(action.oid)} the next timestamp among simultaneous entrants`;
    case 'chooseEntryCharacteristics':
      return `have ${names.card(action.oid)} enter in characteristic mode ${String(action.mode + 1)}`;
    case 'chooseEntryOptionalCounter':
      return action.accept
        ? `have ${names.card(action.oid)} enter with a +1/+1 counter`
        : `have ${names.card(action.oid)} enter without a counter`;
    case 'chooseEntryPayLife': {
      return action.pay
        ? `pay ${String(action.life)} life as ${names.card(action.oid)} enters`
        : `have ${names.card(action.oid)} enter tapped without paying ${String(action.life)} life`;
    }
    case 'chooseEntryLandSacrifice':
      return action.sacrifices === null
        ? `put ${names.card(action.oid)} into its owner's graveyard without entering`
        : `sacrifice ${listPhrase(action.sacrifices.map((oid) => names.target(oid)))} to put ${names.card(action.oid)} onto the battlefield`;
    case 'chooseEntryCreatureType':
      return `choose ${action.creatureType} as ${names.card(action.oid)} enters`;
    case 'chooseEntryBasicLandType':
      return `choose ${action.basicLandType} as ${names.card(action.oid)} enters`;
    case 'chooseEntryPlayer':
      return `choose ${names.player(action.chosen)} as ${names.card(action.oid)} enters`;
    case 'chooseEntryColors':
      return `choose ${action.colors.join(' and ')} as ${names.card(action.oid)} enters`;
    case 'chooseManaColor':
      return `choose {${action.color}} for the resolving mana effect`;
    case 'chooseProtectionColor':
      return `choose protection from ${COLOR_WORDS[action.color]}`;
    case 'chooseBasicLandType':
      return `choose ${action.landType}`;
    case 'chooseGrantKeyword':
      return `choose ${action.keyword}`;
    case 'chooseDredge':
      return action.oid === null ? 'draw normally' : `dredge ${names.card(action.oid)}`;
    case 'chooseDamageSource':
      return `choose ${names.card(action.oid)} as the source of the damage`;
    case 'chooseTapOrUntap':
      return action.choice === 'decline' ? 'leave the permanent as it is' : `${action.choice} the permanent`;
    case 'adjustCounterKind':
      return `${action.direction === 'add' ? 'put' : 'remove'} a ${COUNTER_DECLARATIONS[action.counter].printName} counter ${
        action.direction === 'add' ? 'on' : 'from'
      } ${names.card(action.oid)}`;
    case 'payEnergy':
      return action.amount === 0 ? 'pay no energy' : `pay ${'{E}'.repeat(action.amount)}`;
    case 'payXReveal':
      return action.x === 0 ? 'pay nothing' : `pay {${String(action.x)}} and reveal top ${String(action.x)}`;
    case 'crewVehicle':
      return `crew ${names.card(action.oid)}`;
    case 'saddleMount':
      return `saddle ${names.card(action.oid)}`;
    case 'chooseLinkedExileCreature':
      return `put ${names.card(action.oid)} onto the battlefield`;
    case 'allocateDamagePrevention':
      return action.recipient === undefined
        ? `prevent ${String(action.amount)} damage from ${names.card(action.sourceOid)}`
        : `redirect ${String(action.amount)} damage from ${names.card(action.sourceOid)} to ${action.recipient.kind === 'player' ? `player ${String(action.recipient.player)}` : names.card(action.recipient.oid)}`;
    case 'concede':
      return 'concede';
    case 'answerResolutionChoice':
      if (action.option.startsWith('put:')) {
        return `put ${names.card(action.option.slice(4))} onto the battlefield`;
      }
      return action.option;
    default:
      return assertNever(action, 'describeAction');
  }
}

function actionOid(action: Action): string | null {
  switch (action.type) {
    case 'playLand':
    case 'castSpell':
    case 'beginCastSpell':
    case 'choosePluralTarget':
    case 'allocateDividedDamage':
    case 'activateManaAbility':
    case 'activateAbility':
    case 'keepLegend':
    case 'sacrificePermanent':
    case 'choosePermanentToKeep':
    case 'assignPermanentToPile':
    case 'chooseSpellTargets':
    case 'chooseEntryCopy':
    case 'chooseEntryCounterPermanent':
    case 'chooseEntryAuraHost':
    case 'chooseEntryTimestampNext':
    case 'chooseEntryCharacteristics':
    case 'chooseEntryOptionalCounter':
    case 'chooseEntryPayLife':
    case 'chooseEntryLandSacrifice':
    case 'chooseEntryCreatureType':
    case 'chooseEntryBasicLandType':
    case 'chooseEntryPlayer':
      return action.oid;
    case 'chooseOptionalSacrifice':
    case 'choosePermanentToUntap':
      return action.oid;
    case 'chooseProliferate':
      return action.choice?.kind === 'permanent' ? action.choice.oid : null;
    case 'chooseOpeningHandAction':
      return action.oid;
    case 'chooseFromRevealedHand':
      return action.chosen;
    case 'choosePopulateToken':
      return action.token;
    default:
      return null;
  }
}

/**
 * Option labels for one decision, disambiguated.
 *
 * Two untapped Plains produce two identical "tap Plains for white" options, and
 * a list that prints the same line twice hides the fact that the kernel offered
 * a real choice between distinct objects. Duplicates get their object id.
 */
export function optionLabels(options: readonly Action[], names: LogNames): readonly string[] {
  const labels = options.map((option) => describeAction(option, names));
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  return labels.map((label, index) => {
    if ((counts.get(label) ?? 0) < 2) return label;
    const option = options[index];
    const oid = option === undefined ? null : actionOid(option);
    return `${label} (${oid ?? `option ${index + 1}`})`;
  });
}

/**
 * The questions the kernel can ask, read off `Decision` rather than listed
 * again, so a tenth kind fails to compile here instead of narrating as
 * `undefined`.
 */
export type DecisionKind = Decision['kind'];

const DECISION_QUESTIONS: Readonly<Record<DecisionKind, string>> = {
  cardName: 'chooses a card name',
  namedZoneExile: 'chooses matching cards to exile from the named-card search',
  mulligan: 'decides whether to keep their opening hand',
  openingHandAction: 'chooses which eligible opening-hand cards begin on the battlefield',
  priority: 'holds priority and may act',
  manaColor: 'chooses which color a resolving mana effect produces',
  tapOrUntap: 'chooses whether to tap, untap, or leave a permanent as it is',
  resolutionChoice: 'makes a resolution choice',
  adjustCounterKind: 'chooses whether to add or remove a counter of a kind on a permanent',
  payEnergy: 'chooses how much energy to pay',
  payXReveal: 'chooses X mana to pay and reveal',
  linkedExileCreature: 'chooses an exiled creature card to put onto the battlefield',
  protectionColor: 'chooses the color a resolving protection grant names',
  basicLandType: 'chooses the basic land type a resolving land-type override names',
  grantKeyword: 'chooses the keyword a resolving grant names',
  dredge: 'decides whether to draw normally or dredge from their graveyard',
  damageSource: 'chooses the source a resolving damage redirect applies to',
  declareAttackers: 'declares attackers',
  declareBlockers: 'declares blockers',
  orderBlockers: 'orders blockers for damage assignment',
  orderAttackers: 'orders attackers for damage assignment',
  discard: 'discards down to hand size',
  triggerMode: 'chooses a mode for a triggered ability',
  triggerTargets: 'chooses targets for a triggered ability',
  pluralTargets: 'chooses members of a plural target list',
  damageAllocation: 'divides damage among chosen targets',
  optionalTrigger: 'decides whether to take an optional triggered ability',
  may: 'decides whether to resolve a spell whose effect is optional',
  unless: 'decides whether to pay the cost a spell aimed at them printed',
  legendRule: 'chooses which of their same-named legendary permanents to keep',
  commanderReturn: 'decides whether to move their commander to the command zone',
  exertChoice: 'decides whether to exert an attacking creature',
  scry: 'orders the cards they looked at while scrying',
  surveil: 'chooses which looked-at cards to put in the graveyard',
  topLibraryOrder: 'orders the cards they looked at',
  topLibraryShuffle: 'decides whether to shuffle their library',
  topLibrarySelect: 'chooses from the cards they looked at',
  topLibraryPartition: 'separates revealed cards into piles',
  topLibraryPile: 'chooses one of two piles',
  freeCast: 'chooses how to cast the revealed card without paying its mana cost',
  miracleReveal: 'decides whether to reveal the card they drew for its miracle cost',
  searchLibrary: 'chooses which card to take out of their library, or to find nothing',
  searchDestination: 'chooses which found card goes to the one-card destination',
  // "a graveyard", not "their graveyard": the effect may read either seat's,
  // and a log line that named the wrong one would be read by the seat that
  // just lost the card.
  graveyardChoice: 'chooses which card to take out of a graveyard, or to take none',
  revealedHandChoice: 'chooses from a hand',
  battlefieldChoice: 'chooses which controlled permanent a resolving effect returns',
  soulbondPair: 'chooses whether to pair a soulbond creature, and with which creature',
  populate: 'chooses which controlled creature token to copy with Populate',
  // Deliberately not "discards down to hand size", which is what `discard`
  // above says: this one is a resolving effect's discard and the seat asked is
  // not always the seat losing the cards. One sentence covers both readings by
  // naming the choice rather than the loss.
  handDiscard: 'chooses which cards a resolving effect discards',
  // Deliberately "their own creatures", not "a creature": CR 701.17a fixes
  // this choice with the permanent's controller, unlike `handDiscard`, whose
  // asked seat is sometimes choosing about somebody else's hand.
  permanentSacrifice: 'chooses which of their own permanents a resolving effect sacrifices',
  optionalSacrifice: 'chooses whether to sacrifice a creature they control',
  permanentToKeep: 'chooses a permanent of the required type to keep before sacrificing the rest',
  permanentPiles: 'separates permanents into two piles, or chooses which pile is sacrificed',
  permanentUntap: 'chooses which permanents a resolving effect untaps, or stops choosing',
  proliferate: 'chooses which permanents and players receive more counters',
  entryCopy: 'chooses copied values for an entering permanent',
  entryCounter: 'chooses a permanent to receive an entry counter',
  entryAura: 'chooses what a non-targeted Aura enters attached to',
  triggerOrder: 'orders their simultaneous triggered abilities',
  entryTimestampOrder: 'orders simultaneous entrants they control by timestamp',
  entryCharacteristics: 'chooses how a creature enters',
  entryOptionalCounter: 'chooses whether a permanent enters with a +1/+1 counter',
  entryPayLife: 'chooses whether to pay life as a permanent enters',
  entryRevealSubtype: 'chooses whether to reveal a card from hand as a permanent enters',
  entryLandSacrifice: 'chooses whether to sacrifice two untapped lands before a land enters',
  entryPlayer: 'chooses a player as a permanent enters',
  entryCreatureType: 'chooses a creature type as a permanent enters',
  entryBasicLandType: 'chooses a basic land type as a permanent enters',
  entryColors: 'chooses two colors as a permanent enters',
  spellTargets: 'chooses new targets for a spell',
  damagePrevention: 'allocates a finite prevention shield among simultaneous damage sources',
};

/**
 * The question the kernel asked, as a sentence.
 *
 * It takes the two members it reads rather than a whole `Decision`, so the same
 * function serves the replay route's parsed record and a live `Decision`
 * without either one having to be converted into the other.
 */
export function describeDecision(
  decision: { readonly kind: DecisionKind; readonly player: PlayerId },
  names: LogNames,
): string {
  return `${names.player(decision.player)} ${DECISION_QUESTIONS[decision.kind]}.`;
}

/** How the game finished, for the header badge and the last step. */
export function describeResult(result: GameResult, names: SeatBook): string {
  if (result.winner === null) {
    return `Draw on turn ${result.endedOnTurn}: ${END_WORDS[result.reason]}.`;
  }
  return `${acts(result.winner, names, 'wins', 'win')} on turn ${result.endedOnTurn}: ${END_WORDS[result.reason]}.`;
}
