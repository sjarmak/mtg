/**
 * The framed decision: everything the model is allowed to read, and nothing
 * else.
 *
 * This is a pure function of an `AgentView`, and it is the whole of the
 * referee's read access. Two properties are load-bearing.
 *
 * The first is redaction. The kernel's state holds both libraries and both
 * hands because it has to; the seat being asked can see neither library nor the
 * opponent's hand. A frame that leaked them would make a refereed game a game
 * with a cheat in it, and the leak would be invisible — the ruling would still
 * be legal. So hidden zones are reported as counts, and the count is stated
 * rather than omitted, because "your opponent holds three cards" is public and
 * knowing it matters.
 *
 * The second is that the options are the kernel's own list, numbered in its
 * order. When the list has to be shortened it is shortened by taking a prefix,
 * so every index the model can see still addresses the action the kernel put
 * there. `enumerationComplete` carries the kernel's own admission that a capped
 * enumeration is a subset of the legal space, which is the one place where a
 * deterministic handler is genuinely missing something.
 */
import { formatManaCost } from '@mtg/dsl';
import type { AgentView, Decision, GameState, PlayerId, PlayerState } from '@mtg/kernel';
import { describeAction, describeHandCard, describePermanent, describeSeat } from './describe';
import { lookupObject } from '@mtg/kernel';

/** Options past this many are dropped from the frame, to bound prompt size. */
const DEFAULT_MAX_OPTIONS = 40;

export interface FramedOption {
  /** The index into `decision.options`; this is what a ruling names. */
  readonly index: number;
  readonly summary: string;
}

export interface FramedPlayer {
  readonly player: PlayerId;
  readonly life: number;
  readonly handSize: number;
  /** Card lines, or `null` when this hand is hidden from the asking seat. */
  readonly hand: readonly string[] | null;
  readonly librarySize: number;
  readonly graveyard: readonly string[];
  readonly battlefield: readonly string[];
}

export interface FramedTurn {
  readonly number: number;
  readonly step: string;
  readonly active: PlayerId;
  readonly priority: PlayerId | null;
}

export interface RefereeFrame {
  readonly asking: PlayerId;
  readonly kind: Decision['kind'];
  readonly question: string;
  readonly turn: FramedTurn;
  /** Indexed by seat, as `GameState.players` is. */
  readonly players: readonly [FramedPlayer, FramedPlayer];
  readonly stack: readonly string[];
  readonly exile: readonly string[];
  readonly combat: readonly string[];
  readonly options: readonly FramedOption[];
  /** Options dropped from the tail to bound prompt size. */
  readonly omittedOptions: number;
  /** The kernel's own report that its enumeration covered the legal space. */
  readonly enumerationComplete: boolean;
}

export interface FrameOptions {
  /** Defaults to 40, which is what bounds the prompt on a wide board. */
  readonly maxOptions?: number;
}

export function frameDecision(view: AgentView, options: FrameOptions = {}): RefereeFrame {
  const { state, player, decision } = view;
  const limit = options.maxOptions ?? DEFAULT_MAX_OPTIONS;
  if (!Number.isInteger(limit) || limit < 1) {
    // Zero options is a frame that can only be answered wrongly, so it is a
    // caller bug rather than a small prompt.
    throw new Error(`frameDecision: maxOptions must be an integer >= 1, got ${String(limit)}`);
  }
  const shown = decision.options.slice(0, limit);

  return {
    asking: player,
    kind: decision.kind,
    question: questionFor(state, decision),
    turn: {
      number: state.turn.number,
      step: state.turn.step,
      active: state.turn.active,
      priority: state.turn.priority,
    },
    players: [framePlayer(state, 0, player), framePlayer(state, 1, player)],
    stack: state.stack.map(
      (entry) => `${describePermanent(state, entry.oid)} (controlled by ${describeSeat(entry.controller)})`,
    ),
    exile: state.exile.map((oid) => describePermanent(state, oid)),
    combat: frameCombat(state),
    options: shown.map((action, index) => ({ index, summary: describeAction(state, action) })),
    omittedOptions: decision.options.length - shown.length,
    enumerationComplete: decision.complete,
  };
}

function framePlayer(state: GameState, seat: PlayerId, asking: PlayerId): FramedPlayer {
  const player: PlayerState = state.players[seat];
  const own = seat === asking;
  return {
    player: seat,
    life: player.life,
    handSize: player.hand.length,
    hand: own ? player.hand.map((oid) => describeHandCard(state, oid)) : null,
    librarySize: player.library.length,
    graveyard: player.graveyard.map((oid) => {
      const object = lookupObject(state.objects, oid);
      return object === undefined ? oid : object.card.name;
    }),
    battlefield: state.battlefield
      .filter((oid) => lookupObject(state.objects, oid)?.controller === seat)
      .map((oid) => describePermanent(state, oid)),
  };
}

function frameCombat(state: GameState): readonly string[] {
  const lines = state.combat.attacks.map(
    (attack) =>
      `${describePermanent(state, attack.oid)} is attacking ${
        typeof attack.defender === 'number'
          ? describeSeat(attack.defender)
          : describePermanent(state, attack.defender.oid)
      }`,
  );
  const blocks = state.combat.blocks.map(
    (block) =>
      `${describePermanent(state, block.attacker)} is blocked by ` +
      block.blockers.map((blocker) => describePermanent(state, blocker)).join(', '),
  );
  return [...lines, ...blocks];
}

/** The question this decision kind actually poses, in the seat's own terms. */
function questionFor(state: GameState, decision: Decision): string {
  switch (decision.kind) {
    case 'resolutionChoice':
      return decision.prompt;
    case 'mulligan':
      return (
        `You are deciding your opening hand (CR 103.4) after ${String(decision.mulligans)} mulligan(s), ` +
        `so keeping puts ${String(decision.count)} card(s) on the bottom of your library. ` +
        'Do you keep this hand, and which cards go to the bottom?'
      );
    case 'openingHandAction':
      return 'You may begin the game with an eligible card on the battlefield, or finish your opening-hand actions. Which do you choose?';
    case 'priority':
      return (
        `You hold priority in the ${state.turn.step} step of turn ${String(state.turn.number)}. ` +
        'Which action do you take?'
      );
    case 'declareAttackers':
      return `You are declaring attackers against ${decision.defenders
        .map((defender) =>
          typeof defender === 'number' ? describeSeat(defender) : describePermanent(state, defender.oid),
        )
        .join(' or ')}. Which attack do you declare?`;
    case 'declareBlockers':
      return (
        `You are declaring blockers against ${String(decision.attackers.length)} attacker(s). ` +
        'Which blocks do you declare?'
      );
    case 'orderBlockers':
      return 'Order the blockers for damage assignment (CR 509.2). Which order do you choose?';
    case 'orderAttackers':
      return 'Order the attackers for damage assignment (CR 509.3). Which order do you choose?';
    case 'discard':
      return `You are over your maximum hand size and must discard ${String(decision.count)} card(s). Which do you discard?`;
    case 'triggerMode':
      return (
        'A modal triggered ability you control is being put on the stack and chooses its mode now (CR 603.3c). ' +
        'Which mode do you choose?'
      );
    case 'triggerTargets':
      return (
        'A triggered ability you control is being put on the stack and chooses its targets now (CR 603.3d). ' +
        'Which targets do you choose?'
      );
    case 'pluralTargets':
      return `You have chosen ${String(decision.selected.length)} target(s). Choose another legal target or finish this target list.`;
    case 'damageAllocation':
      return `Divide ${String(decision.total)} damage among the chosen targets. Assign the next positive share.`;
    case 'miracleReveal':
      return (
        'You drew a card with miracle as the first card you drew this turn (CR 702.94a). ' +
        'Do you reveal it? Revealing lets you cast it for its miracle cost as the linked trigger resolves.'
      );
    case 'optionalTrigger':
      return (
        'A triggered ability you control says "you may" and is resolving (CR 603.3b). ' +
        'Do you carry it out?'
      );
    case 'may':
      return 'A spell says "you may" and is resolving (CR 601.2c). Do you carry it out?';
    case 'unless': {
      const parts: string[] = [];
      const manaText = formatManaCost(decision.cost);
      if (manaText !== '{0}') parts.push(`pay ${manaText}`);
      if (decision.lifeCost !== undefined) parts.push(`pay ${String(decision.lifeCost)} life`);
      if (decision.discardCards !== undefined) {
        parts.push(
          decision.discardCards === 1 ? 'discard a card' : `discard ${String(decision.discardCards)} cards`,
        );
      }
      const price = parts.length === 0 ? `pay ${manaText}` : parts.join(' and ');
      const subject =
        decision.lifeCost === undefined && decision.discardCards === undefined ? 'A spell' : 'An ability';
      return `${subject} aimed at you says it happens unless you ${price} (CR 118.8), and it is resolving. Do you pay?`;
    }
    case 'commanderReturn':
      return 'Do you move your commander to the command zone?';
    case 'exertChoice':
      return 'Do you exert this attacking creature?';
    case 'legendRule':
      return (
        `You control ${String(decision.candidates.length)} legendary permanents named ${decision.name} ` +
        "(CR 704.5j). Which one do you keep? The rest go to their owners' graveyards."
      );
    case 'cardName':
      return decision.chosen.length === 0
        ? 'A resolving effect asks each player to choose a card name (CR 201.4). Which card name do you choose?'
        : `A resolving effect asks each player to choose a card name (CR 201.4). Earlier choices are ${decision.chosen
            .map((choice) => `${describeSeat(choice.player)}: ${choice.name}`)
            .join(', ')}. Which card name do you choose?`;
    case 'namedZoneExile':
      return `You found ${String(decision.cards.length)} remaining card(s) named ${decision.name} across the target opponent's graveyard, hand, and library. Which do you exile, or do you stop?`;
    case 'scry':
      return `You looked at ${String(decision.cards.length)} card(s). Which stay on top, which go to the bottom, and in what order?`;
    case 'surveil':
      return `You looked at ${String(decision.cards.length)} card(s). Which go to your graveyard, and in what order do you put the rest on top?`;
    case 'manaColor':
      return `A resolving mana effect offers ${decision.colors.map((color) => `{${color}}`).join(', ')}. Which color do you choose?`;
    case 'protectionColor':
      return 'Which color does the resolving protection grant name?';
    case 'basicLandType':
      return 'Which basic land type does the resolving effect name?';
    case 'grantKeyword':
      return 'Which keyword does the resolving grant name?';
    case 'dredge':
      return 'Do you draw a card normally or dredge a card from your graveyard instead?';
    case 'damageSource':
      return 'Which source does the resolving damage redirect apply to?';
    case 'tapOrUntap':
      return 'Do you tap the permanent, untap it, or leave it as it is?';
    case 'adjustCounterKind':
      return 'Do you put another counter of that kind on that permanent or remove one from it?';
    case 'payEnergy':
      return 'How much energy do you pay?';
    case 'payXReveal':
      return 'How much mana do you pay for X?';
    case 'linkedExileCreature':
      return 'Which creature card exiled with this permanent do you put onto the battlefield?';
    case 'topLibraryOrder':
      return `You looked at ${String(decision.cards.length)} cards. In what order do you put them back?`;
    case 'topLibraryShuffle':
      return 'Do you shuffle your library before drawing?';
    case 'topLibrarySelect':
      return `You looked at ${String(decision.cards.length)} cards. Which eligible card do you take, and how do you order the rest?`;
    case 'topLibraryPartition':
      return `Separate the ${String(decision.cards.length)} revealed cards into two piles.`;
    case 'topLibraryPile':
      return 'Which pile do you put into your hand?';
    case 'searchLibrary':
      return `You searched your library and ${String(decision.cards.length)} card(s) match. Which do you take, or do you find nothing?`;
    case 'searchDestination':
      return `You found ${String(decision.cards.length)} cards. Which one goes to the search's one-card destination?`;
    // "in a graveyard", not "in your graveyard", because `whose: 'each'` reads
    // both — and no CR 701.19 cite, because this is not a search: a graveyard
    // is a public zone (CR 400.2), so nothing was revealed and nothing is
    // shuffled afterwards.
    case 'graveyardChoice':
      return `${String(decision.cards.length)} card(s) in a graveyard match a resolving effect. Which do you take, or do you take none?`;
    case 'battlefieldChoice':
      return `${String(decision.permanents.length)} permanent(s) you control match a mandatory resolving effect. Which do you choose?`;
    case 'soulbondPair':
      return `${String(decision.partners.length)} unpaired creature(s) you control may be paired by soulbond (CR 702.95a). Which do you pair, or do you decline?`;
    case 'populate':
      return `${String(decision.tokens.length)} creature token(s) you control may be copied by Populate (CR 701.30). Which do you choose?`;
    case 'entryCopy':
      return `${String(decision.creatures.length)} creature(s) may supply this permanent's copiable values. Which do you copy, or does it enter normally?`;
    case 'entryCounter':
      return `${String(decision.permanents.length)} controlled permanent(s) may receive this mandatory entry counter. Which one receives it?`;
    case 'entryAura':
      return `${String(decision.permanents.length)} permanent(s) may legally host this non-targeted Aura entry. Which one does it enter attached to?`;
    case 'triggerOrder':
      return `${String(decision.remaining.length)} triggered abilities you control went on hold together. Which goes on the stack next? The last one you put on the stack resolves first.`;
    case 'entryTimestampOrder':
      return `${String(decision.remaining.length)} simultaneous entrants you control still need relative timestamps. Which receives the next timestamp?`;
    case 'entryCharacteristics':
      return `This creature has ${String(decision.modes.length)} complete characteristic forms as it enters. Which form do you choose?`;
    case 'entryOptionalCounter':
      return 'Do you have this permanent enter with its optional +1/+1 counter?';
    case 'entryPayLife':
      return `Do you pay ${String(decision.life)} life as ${lookupObject(state.objects, decision.oid)?.card.name ?? decision.oid} enters?`;
    case 'entryRevealSubtype':
      return `Do you reveal a ${decision.subtype} card from your hand as ${lookupObject(state.objects, decision.oid)?.card.name ?? decision.oid} enters?`;
    case 'entryLandSacrifice':
      return "Do you sacrifice two untapped lands you control before this land enters, or put it into its owner's graveyard without entering?";
    case 'entryCreatureType':
      return 'Which creature type do you choose as this permanent enters?';
    case 'entryBasicLandType':
      return 'Which basic land type do you choose as this permanent enters?';
    case 'entryPlayer':
      return 'Which player do you choose as this permanent enters?';
    case 'entryColors':
      return 'Which two colors do you choose as this permanent enters?';
    case 'handDiscard':
      // Two questions off one decision, and the frame has to pick the right one
      // outright rather than hedge: a model told "you must discard" about an
      // opponent's revealed hand would rule on the wrong seat's cards. `owner`
      // decides, and the reveal is named in the second because CR 701.16a is
      // why the seat can see what it is choosing from.
      return decision.owner === decision.player
        ? `A resolving effect makes you discard ${String(decision.count)} card(s) (CR 701.8). Which do you discard?`
        : `A resolving effect revealed ${describeSeat(decision.owner)}'s hand (CR 701.16a) and you choose ` +
            `${String(decision.count)} card(s) for them to discard (CR 701.8). Which do you choose?`;
    case 'revealedHandChoice':
      return decision.options.some(
        (action) => action.type === 'chooseFromRevealedHand' && action.chosen === null,
      )
        ? `${describeSeat(decision.owner)} revealed their hand. Which eligible card do you choose, or do you choose none?`
        : `${describeSeat(decision.owner)} revealed their hand. Which eligible card do you choose?`;
    // "control", not "own", because CR 701.17a fixes the choice with the
    // permanent's controller, and no CR 701.19 cite for the same reason
    // `graveyardChoice` above has none: the battlefield is a public zone (CR
    // 403.2), so nothing here was revealed either.
    case 'optionalSacrifice':
      return 'A resolving ability lets you sacrifice a creature you control; if you do, a separate ability triggers to destroy target creature or planeswalker. Which creature do you sacrifice, or do you decline?';
    case 'permanentSacrifice':
      return `A resolving effect makes you sacrifice a creature you control (CR 701.17a). Which do you sacrifice?`;
    case 'permanentPiles':
      return decision.next === null
        ? 'A resolving effect separated your permanents into two piles (CR 700.3). Which pile do you sacrifice?'
        : "A resolving effect has you separate a player's permanents into two piles (CR 700.3). Which pile does the next permanent join?";
    case 'permanentToKeep':
      return `A resolving effect makes you keep one ${decision.cardType} you control and sacrifice the rest. Which do you keep?`;
    case 'permanentUntap':
      return `A resolving effect lets you choose up to ${String(decision.remaining)} more permanent(s) to untap. Which do you choose, or do you stop?`;
    case 'proliferate':
      return 'Choose any number of permanents or players with counters, then give each another counter of each kind already there.';
    case 'spellTargets':
      return `A resolving effect lets you keep or replace any legal subset of the targets of spell ${decision.oid}. Which target tuple do you choose?`;
    case 'freeCast':
      if (state.pendingFreeCast?.rebound === true) {
        return `Rebound lets you cast card ${decision.oid} from exile without paying its mana cost, or leave it in exile. Which do you choose?`;
      }
      return decision.optional
        ? `A resolving effect lets you cast card ${decision.oid} transformed without paying its mana cost, or leave it in exile. Which do you choose?`
        : `A resolving effect requires you to cast revealed card ${decision.oid} without paying its mana cost. Which complete declaration do you choose?`;
    case 'damagePrevention':
      return `A finite prevention shield has ${String(decision.remaining)} damage left to allocate among simultaneous sources (CR 615.7). How much prevents damage from ${describePermanent(state, decision.source.sourceOid)}?`;
  }
}
