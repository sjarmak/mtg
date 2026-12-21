/**
 * The kernel's pending decision, in words a person can act on.
 *
 * This module labels; it never decides. Enumerated choices remain indices into
 * `decision.options`. A free-text decision carries the kernel's own bounded
 * input descriptor instead, because enumerating names would leak hidden decks
 * and still omit legal names. The rail constructs only the matching typed
 * answer and `validateAction` rechecks it at the kernel boundary.
 *
 * `truncated` matters and is not decoration. `pendingDecision` caps enumeration,
 * and a capped list means legal moves exist that are not on screen. Saying so is
 * the honest option; quietly showing 200 of 4,000 blocker assignments as though
 * they were all of them is not.
 */
import {
  COLOR_WORDS,
  GRANTABLE_KEYWORD_PRINT_NAMES,
  addManaCost,
  adventureFaceOf,
  fusedSplitSpellFaceOf,
  modalBackFaceOf,
  cardFilterPhrase,
  effectsFor,
  effectsForActivatedAbility,
  formatManaCost,
  formatOverloadCost,
  isAttachingAbility,
  hasTarget,
  isCastable,
  isSpellCard,
  isSplitRoom,
  isTargetedFight,
  modalLandFaceOf,
  renderAbility,
  renderEffect,
  settlePhyrexian,
  splitRoomFaceOf,
  splitSpellFaceOf,
  spellEffectsFor,
  targetCountOf,
  targetMinimumOf,
} from '@mtg/dsl';
import type { Card, CardFilter, ManaCost, SearchDestination } from '@mtg/dsl';
import type { Action, Decision, GameState, ObjectId, PlayerId, Step } from '@mtg/kernel';
import {
  currentAbilityAt,
  currentActivatedAbilityAt,
  copiableValuesOf,
  fixedManaActivationText,
  jhoiraAvatarId,
  momirAvatarId,
  opponentOf,
  spellCardByOid,
  triggerOnStack,
  triggerOrderWords,
  tryObject,
  lookupObject,
} from '@mtg/kernel';
import { shownOracleText } from '../../card/shown-oracle-text';
import type { PositionArt } from './position';
import { seatMention, seatOwn, seatPossessive, seatVerb } from '../../seat';
import { describeTarget, distinguishingLine, nameOf, permanentName, targetName } from './naming';
import type { SeatNames } from './position';
import {
  collectDslColors,
  collectDslCreatureTypes,
  orderCreatureTypeChoices,
  orderEntryColorChoices,
  orderManaColorChoices,
  visibleCardNameSuggestions,
} from './choice-order';

export type PlayChoiceKind = Action['type'] | 'other';

export interface PlayChoice {
  /** Index into `decision.options`; free-text answers live beside this list. */
  readonly index: number;
  readonly label: string;
  readonly detail: string | null;
  /** Visual grouping on the shared play surface; `other` is the neutral fallback. */
  readonly kind: PlayChoiceKind;
  readonly oids: readonly ObjectId[];
  readonly aimedAt?: readonly ObjectId[];
  /** Explicit section heading when a decision partitions its own options (e.g. `In play`, `In your deck`). */
  readonly section?: string;
}

export interface PromptSearch {
  readonly label: string;
  readonly placeholder: string;
}

export interface PlayPrompt {
  /** What the game is waiting for, as a heading. */
  readonly headline: string;
  /** One sentence of context under it. */
  readonly explain: string;
  readonly choices: readonly PlayChoice[];
  /** A constructed free-text answer when the rules cannot enumerate the domain. */
  readonly textInput: {
    readonly kind: 'cardName';
    readonly player: PlayerId;
    readonly label: string;
    readonly minLength: number;
    readonly maxLength: number;
    readonly suggestions?: readonly string[];
  } | null;
  /** Optional type-to-search descriptor for large choice lists (e.g. creature types). */
  readonly searchable?: PromptSearch | null;
  /** True when the kernel capped enumeration and legal moves are off-screen. */
  readonly truncated: boolean;
  /** Optional engine-specific wording; the shared panel owns its placement. */
  readonly truncationWarning?: string;
}

function searchDestinationWords(destination: SearchDestination | null | undefined): string {
  switch (destination) {
    case 'hand':
      return 'into hand';
    case 'battlefield':
      return 'onto the battlefield';
    case 'battlefieldTapped':
      return 'onto the battlefield tapped';
    case 'exile':
      return 'into exile';
    case 'graveyard':
      return 'into graveyard';
    case 'libraryTop':
      return 'on top of the library';
    case null:
    case undefined:
      return 'into the one-card destination';
  }
}

const STEP_LABELS: Readonly<Record<Step, string>> = {
  untap: 'untap',
  upkeep: 'upkeep',
  draw: 'draw step',
  precombatMain: 'main phase',
  beginCombat: 'beginning of combat',
  declareAttackers: 'declare attackers',
  declareBlockers: 'declare blockers',
  firstStrikeDamage: 'first-strike damage',
  combatDamage: 'combat damage',
  endCombat: 'end of combat',
  postcombatMain: 'second main phase',
  end: 'end step',
  cleanup: 'cleanup',
};

/**
 * One step, in the words the board header already uses for it.
 *
 * Exported so the stop-set controls label their rows from the same table the
 * header reads. Two surfaces naming the same step differently is how a player
 * ends up unable to find the setting for the thing the game just said.
 */
export function stepLabel(step: Step): string {
  return STEP_LABELS[step];
}

/**
 * The same thirteen steps in the words a phase bar has room for.
 *
 * The playtester's own list (`mtg-bz2.1`), which is what a Magic player calls these
 * steps when they are naming them rather than reading a sentence about one:
 * `UNTAP UPKEEP DRAW MAIN 1 BEGIN COMBAT ATTACK BLOCK DAMAGE END COMBAT MAIN 2
 * END CLEANUP`. First-strike damage is the thirteenth and is not on her list,
 * because it is entered only when a creature with first or double strike is in
 * combat; `PhaseBar.ts` says what the bar does about that.
 *
 * A second wording of a step is a real risk and this is the second half of the
 * answer to it. The bar's own accessible name carries this word *and*
 * `stepLabel`'s wherever the two differ, so nothing on screen names a step in
 * words the board header would not use — the abbreviation is a visual
 * shortening, not a second vocabulary, and it lives in this table beside the one
 * it shortens rather than in the component that draws it.
 */
const STEP_ABBREVIATIONS: Readonly<Record<Step, string>> = {
  untap: 'Untap',
  upkeep: 'Upkeep',
  draw: 'Draw',
  precombatMain: 'Main 1',
  beginCombat: 'Begin combat',
  declareAttackers: 'Attack',
  declareBlockers: 'Block',
  firstStrikeDamage: 'First strike',
  combatDamage: 'Damage',
  endCombat: 'End combat',
  postcombatMain: 'Main 2',
  end: 'End',
  cleanup: 'Cleanup',
};

/** One step, short enough to sit on a bar of all thirteen of them. */
export function stepAbbreviation(step: Step): string {
  return STEP_ABBREVIATIONS[step];
}

/**
 * `Turn 7 · main phase · Player one` for the board header, the last field being
 * the seat whose turn it is.
 *
 * Named rather than relative. "Your turn" is a sentence with two answers once
 * two people share a screen, and the seat it would resolve against now changes
 * hands mid-turn, because the board follows whoever is being asked: the header
 * would have reworded itself every time priority crossed the table while the
 * turn it describes stayed exactly where it was.
 */
export function describeStep(state: GameState, names: SeatNames): string {
  const step = STEP_LABELS[state.turn.step];
  return `Turn ${String(state.turn.number)} · ${step} · ${names[state.turn.active]}`;
}

/**
 * `Ended on turn 7 · main phase · Player one` — the same three facts, told as a
 * thing that happened.
 *
 * A finished game draws no step bar (`mtg-a1d6`), so where it ended goes back to
 * game details as a plain badge, and `mtg-rgc.13` was right that dropping it
 * there would leave a finished game saying less about itself than it said while
 * it ran. What it kept was the live sentence: `Turn 36 · combat damage · Bot`
 * over a session the kernel had already settled, which reads as a game waiting
 * at combat damage for a player who will never be asked again (`mtg-qfv1`).
 *
 * The step is the reason this is not simply dropped in favor of the result
 * panel under it. That panel prints `Bot wins on turn 36: life reached zero`, so
 * the turn is said twice either way; the step is said once, here, and it is the
 * only record on the surface of where in the turn play stopped.
 */
export function describeEnd(state: GameState, names: SeatNames): string {
  const step = STEP_LABELS[state.turn.step];
  return `Ended on turn ${String(state.turn.number)} · ${step} · ${names[state.turn.active]}`;
}

/**
 * `Turn 7: You` — the same sentence with the step taken out of it.
 *
 * For the strip badge, which sits beside a bar that names all thirteen steps and
 * boxes the one the game is in (`mtg-rgc.2`). Repeating the step there is the
 * same fact twice in the widest element on the row, and the row is short of
 * width. Magic Online writes exactly this and nothing more: `Turn 18: BswizzM…`.
 *
 * The seat is named rather than relative, for the reason `describeStep` gives.
 */
export function describeTurn(state: GameState, names: SeatNames): string {
  return `Turn ${String(state.turn.number)}: ${names[state.turn.active]}`;
}

/**
 * A run of permanents in one label, each named so no two of them read alike.
 *
 * `permanentName` rather than `nameOf`: an attack declaration lists the seat's
 * own creatures, and two copies of one creature under one controller are the
 * case `mtg-cee`'s possessive cannot separate. `Attack with Emberflow Raider,
 * Emberflow Raider` is two enumerated moves' worth of ambiguity inside a single
 * label.
 */
function listNames(state: GameState, oids: readonly ObjectId[]): string {
  return oids.map((oid) => permanentName(state, oid)).join(', ');
}

/** A scry group names its ordered cards, or says explicitly that it is empty. */
function scryGroupNames(state: GameState, oids: readonly ObjectId[]): string {
  return oids.length === 0 ? 'nothing' : listNames(state, oids);
}

/**
 * What a label puts between the act and the objects the act is aimed at.
 *
 * Exported because `rail.ts` reads it: twelve activations of one ability are
 * twelve labels that differ only after this separator, and the rail prints the
 * part before it once. A separator two files spell for themselves is a
 * separator they can disagree about, and the disagreement would be silent —
 * the rail would simply stop folding and nobody would know why.
 */
export const TARGET_ARROW = ' → ';

function targetSuffix(state: GameState, names: SeatNames, action: Action): string {
  if (
    action.type !== 'castSpell' &&
    action.type !== 'activateAbility' &&
    action.type !== 'chooseTriggerTargets' &&
    action.type !== 'chooseSpellTargets'
  ) {
    return '';
  }
  const hasPlural = action.multiTargets !== undefined;
  const plural = hasPlural
    ? Object.entries(action.multiTargets)
        .sort(([left], [right]) => Number(left) - Number(right))
        .flatMap(([slot, targets]) => {
          const allocations = action.damageAllocations?.[Number(slot)];
          return targets.map((target, index) => ({ target, amount: allocations?.[index] }));
        })
    : [];
  const chosen = [
    ...action.targets.flatMap((target) => (target === null ? [] : [{ target, amount: undefined }])),
    ...plural,
  ];
  if (chosen.length === 0) {
    return hasPlural ? `${TARGET_ARROW}no targets` : '';
  }
  return `${TARGET_ARROW}${chosen
    .map(
      ({ target, amount }) =>
        `${describeTarget(state, names, target)}${amount === undefined ? '' : ` (${String(amount)})`}`,
    )
    .join(', ')}`;
}

/**
 * The printed line of a triggered ability sitting on the stack, or `null` when
 * the entry has gone.
 *
 * Read off the source's card by the same `renderAbility` both card faces print
 * from, for the reason `abilityWords` reads an activation's line the same way: a
 * button that says "choose targets" is a button that has told the player
 * nothing, and the sentence they are aiming is printed on the permanent that
 * triggered.
 */
/**
 * The printed text of one mode of a modal trigger (mtg-lab issue 145), which is
 * what tells two mode options apart: every option names the same ability.
 */
function triggerModeLine(state: GameState, oid: ObjectId, mode: number): string {
  const pending = triggerOnStack(state, oid);
  const ability = pending?.ability ?? null;
  const effects = ability !== null && 'modes' in ability ? (ability.modes?.[mode]?.effects ?? []) : [];
  const name = pending === null ? '' : copiableValuesOf(state, pending.source).name;
  const text = effects.map((effect) => renderEffect(effect, name)).join(' ');
  return text.length === 0 ? `Choose mode ${String(mode + 1)}` : `Choose: ${text}`;
}

function triggerLine(state: GameState, oid: ObjectId): string | null {
  const pending = triggerOnStack(state, oid);
  if (pending === null) return null;
  if (pending.ability === null) return 'Destroy target creature or planeswalker.';
  const source = tryObject(state, pending.source);
  return source === undefined
    ? null
    : renderAbility(pending.ability, copiableValuesOf(state, pending.source).name);
}

/**
 * `triggerLine`'s reason applied to a spell rather than an ability: the button
 * label already says which spell, but not what it does, and a "you may" spell
 * offers no other line on screen that says so.
 */
function spellLine(state: GameState, oid: ObjectId, artFor: PositionArt): string | null {
  const card = castCard(state, oid);
  return card === null ? null : shownOracleText(card, artFor?.(card) ?? null);
}

/** Selected or active spell face, not necessarily the card's physical front. */
function castCard(
  state: GameState,
  oid: ObjectId,
  adventure?: true,
  splitFace?: 0 | 1 | 'both',
  modalBack?: true,
): Card | null {
  const pending = state.pendingFreeCast?.oid === oid ? state.pendingFreeCast.card : undefined;
  if (splitFace !== undefined) {
    const card = pending ?? lookupObject(state.objects, oid)?.card;
    if (card === undefined) return null;
    if (splitFace === 'both') return fusedSplitSpellFaceOf(card);
    return isSplitRoom(card) ? splitRoomFaceOf(card, splitFace) : splitSpellFaceOf(card, splitFace);
  }
  if (adventure === true) {
    const front = lookupObject(state.objects, oid)?.card;
    return front === undefined ? null : adventureFaceOf(front);
  }
  if (modalBack === true) {
    const front = pending ?? lookupObject(state.objects, oid)?.card;
    return front === undefined ? null : modalBackFaceOf(front);
  }
  return pending ?? spellCardByOid(state, oid) ?? lookupObject(state.objects, oid)?.card ?? null;
}

/** Descriptive only: the pending decision supplies the legal adds and Done. */
export function pluralTargetPrompt(
  state: GameState,
  decision: Extract<Decision, { kind: 'pluralTargets' }>,
): string {
  const pending = state.pendingPluralTargets;
  const at = decision.effectIndex;
  let effect;
  if (pending?.origin === 'cast') {
    const card = castCard(state, pending.oid, pending.adventure, pending.splitFace, pending.modalBack);
    if (card !== null && isCastable(card))
      effect = spellEffectsFor(card, pending.mode ?? null, 'ordinary')[at];
  } else if (pending?.origin === 'activation') {
    const ability = currentActivatedAbilityAt(state, pending.oid, pending.abilityIndex ?? -1);
    if (ability !== undefined) effect = effectsForActivatedAbility(ability, pending.mode ?? null)[at];
  } else if (pending?.origin === 'trigger') {
    effect = triggerOnStack(state, pending.oid)?.effects[at];
  }
  const spec = effect !== undefined && hasTarget(effect) ? effect.target : undefined;
  const fight = effect !== undefined && isTargetedFight(effect);
  const max = fight ? 2 : spec === undefined ? null : targetCountOf(spec);
  const upTo = !fight && spec !== undefined && max !== null && targetMinimumOf(spec) < max;
  const selected = String(decision.selected.length);
  return max === null
    ? `Choose targets: ${selected} selected`
    : `Choose ${upTo ? 'up to ' : ''}${String(max)} targets: ${selected}/${String(max)}`;
}

/**
 * CR 601.2b's announced mode, in the words the staged cast panel already offers
 * it (`cast.ts`'s `CastOption.effects`), or `''` on a cast that announced none.
 *
 * A mode carries only its own `effects` list — `@mtg/dsl`'s `Mode` has no
 * separate printed line to read — so this is the one derivation of what a mode
 * says rather than a second phrasing invented for this file. It has to be a
 * second *call* of that derivation regardless, because `cast.ts` builds
 * `CastOption` from `Decision.options` before a card is chosen and this label is
 * built from a bare `Action`; the two are read off the same `effectsFor` and
 * `renderEffect` so the words agree even though the code does not share a line.
 *
 * `mtg-rvi8`: without this, two casts of one modal card that differ only in the
 * mode announced print one label for both — `Cast Split Decision` twice over,
 * on a board where one option burns a creature and the other gains life. The
 * mode is not an object, so `oidsOf` never lists it and nothing else in this
 * file's vocabulary said which mode a row was.
 */
function isEntwineCast(card: Card | null | undefined, mode: number | undefined): boolean {
  return (
    card !== null &&
    card !== undefined &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.entwine !== undefined &&
    card.modes !== undefined &&
    mode === card.modes.length
  );
}

function castingCostLabelTag(castingCost: Extract<Action, { type: 'castSpell' }>['castingCost']): string {
  switch (castingCost) {
    case 'overload':
      return ' — Overload';
    case 'bestow':
      return ' — Bestow';
    case 'flashback':
    case 'grantedFlashback':
      return ' — Flashback';
    case 'foretell':
      return ' — Foretell';
    case 'madness':
      return ' — Madness';
    case 'disturb':
      return ' — Disturb';
    case 'escape':
      return ' — Escape';
    case 'evoke':
      return ' — Evoke';
    case 'miracle':
      return ' — Miracle';
    case 'retrace':
      return ' — Retrace';
    case 'jumpStart':
      return ' — Jump-start';
    case 'alternative':
      return ' — Alternative cost';
    default:
      return '';
  }
}

function castingCostDetailTag(castingCost: Extract<Action, { type: 'castSpell' }>['castingCost']): string {
  switch (castingCost) {
    case 'overload':
      return ' (Overload)';
    case 'bestow':
      return ' (Bestow)';
    case 'flashback':
    case 'grantedFlashback':
      return ' (Flashback)';
    case 'foretell':
      return ' (Foretell)';
    case 'madness':
      return ' (Madness)';
    case 'disturb':
      return ' (Disturb)';
    case 'escape':
      return ' (Escape)';
    case 'evoke':
      return ' (Evoke)';
    case 'miracle':
      return ' (Miracle)';
    case 'retrace':
      return ' (Retrace)';
    case 'jumpStart':
      return ' (Jump-start)';
    default:
      return '';
  }
}

function modeWords(state: GameState, action: Extract<Action, { type: 'castSpell' }>): string {
  if (action.mode === undefined) return '';
  const card = castCard(state, action.oid, action.adventure, action.splitFace, action.modalBack);
  if (card === null) return '';
  const sentences = effectsFor(card, action.mode).map((effect) => renderEffect(effect, card.name));
  return ` — ${sentences.length === 0 ? 'No modes' : sentences.join(' ')}`;
}

/** An activation as a button reads it: what it does, and why you would press it. */
interface AbilityWords {
  /** The label. Always the move itself, never the state it leaves behind. */
  readonly act: string;
  /** What the label does not already say, or null when it says everything. */
  readonly note: string | null;
}

/**
 * The printed line of the ability an activation pays for.
 *
 * Read off the source's own card rather than carried in the action, because the
 * action holds an index and a button holding an index is the blank button this
 * function exists to prevent. `renderAbility` is the same function both card
 * faces print from, so the text on the button is the text on the card.
 *
 * An equip ability is the one that does not fit on one line, and printing it as
 * though it did is what this split fixes. CR 702.6b's clause carries its meaning
 * in `attach` and prints as Magic's two lines — `Equipped creature gets +2/+0.`
 * then `Equip {2}` — so before the split the rail offered
 * `Activate Equipped creature gets +2/+0. Equip {2} → Merfolk Sentry`, a button
 * that opens by announcing a static ability nobody is activating. The keyword
 * line is the move; the grant clause is the reason, and it rides in the detail
 * beside the weapon's name.
 *
 * The rendered text is split rather than rebuilt from `ability.attach`, because
 * `renderAbility` is the one printer on this surface and a second one here could
 * disagree with the card face about the same clause. The last line is the equip
 * line — it is the half carrying the cost — and everything before it is the
 * grant, which holds whatever `modificationClause` produced without this
 * function needing to know what that was.
 */
function abilityWords(state: GameState, action: Extract<Action, { type: 'activateAbility' }>): AbilityWords {
  const object = tryObject(state, action.oid);
  const ability = currentAbilityAt(state, action.oid, action.abilityIndex);
  if (object === undefined || ability === undefined) {
    return { act: `Activate ability ${String(action.abilityIndex + 1)}`, note: null };
  }
  const printed = renderAbility(ability, copiableValuesOf(state, action.oid).name);
  if (action.mode !== undefined) {
    const lines = printed.split('\n');
    const chosen = lines[action.mode + 1] ?? `Mode ${String(action.mode + 1)}`;
    return { act: `Activate ${lines[0] ?? printed} ${chosen}`, note: null };
  }
  if (!isAttachingAbility(ability)) return { act: `Activate ${printed}`, note: null };
  const lines = printed.split('\n');
  const act = lines[lines.length - 1] ?? printed;
  const grant = lines.slice(0, -1).join(' ');
  return { act, note: grant.length === 0 ? null : grant };
}

/**
 * The objects a choice acts on, which is what makes a card on the table
 * clickable.
 *
 * It takes the state for one branch only: an `answerOptionalTrigger` names an
 * ability object, and an ability on the stack has no card and is drawn nowhere,
 * so the clickable thing is the permanent that printed it.
 */
function oidsOf(state: GameState, action: Action): readonly ObjectId[] {
  switch (action.type) {
    case 'activateMomir':
      return [momirAvatarId(action.player)];
    case 'activateJhoira':
      return [jhoiraAvatarId(action.player)];
    case 'playLand':
    case 'suspendCard':
    case 'foretellCard':
    case 'castMorph':
    case 'turnFaceUp':
    case 'unlockDoor':
    case 'activateNinjutsu':
    case 'answerEntryRevealSubtype':
    case 'castSpell':
    case 'beginCastSpell':
    case 'activateManaAbility':
    case 'activateAbility':
      return [action.oid];
    case 'chooseDamageSource':
    case 'adjustCounterKind':
    case 'chooseLinkedExileCreature':
      return [action.oid];
    case 'crewVehicle':
      return [action.oid, ...action.crewOids];
    case 'saddleMount':
      return [action.oid, ...action.saddleOids];
    case 'payEnergy':
    case 'payXReveal':
      return [];
    case 'chooseDredge':
      return action.oid === null ? [] : [action.oid];
    case 'chooseManaColor':
    case 'chooseProtectionColor':
    case 'chooseBasicLandType':
    case 'chooseGrantKeyword':
    case 'chooseTapOrUntap':
      return [];
    case 'answerResolutionChoice': {
      const oid = resolutionChoiceOid(state, action.option);
      return oid === null ? [] : [oid];
    }
    case 'choosePluralTarget':
      return action.target !== null && action.target.kind !== 'player' ? [action.target.oid] : [];
    case 'allocateDividedDamage':
      return [action.oid];
    case 'chooseOpeningHandAction':
      return action.oid === null ? [] : [action.oid];
    case 'chooseTriggerMode':
      return [];
    case 'chooseTriggerTargets':
      // The targets rather than the ability, which is what makes aiming a
      // trigger a click on the creature being aimed at. The ability object has
      // no card and is drawn nowhere, so naming it here would produce a picker
      // hanging off nothing.
      return [...action.targets, ...Object.values(action.multiTargets ?? {}).flat()].flatMap((target) =>
        target !== null && target.kind !== 'player' ? [target.oid] : [],
      );
    case 'chooseSpellTargets':
      return [
        action.oid,
        ...[...action.targets, ...Object.values(action.multiTargets ?? {}).flat()].flatMap((target) =>
          target !== null && target.kind !== 'player' ? [target.oid] : [],
        ),
      ];
    case 'chooseEntryCopy':
      return action.copyOf === null ? [action.oid] : [action.oid, action.copyOf];
    case 'chooseEntryCounterPermanent':
      return [action.oid, action.permanent];
    case 'chooseEntryAuraHost':
      return [action.oid, action.host];
    case 'chooseEntryTimestampNext':
      return [action.oid];
    case 'chooseTriggerNext': {
      const trigger = state.pendingTriggerOrder?.remaining[action.position];
      return trigger === undefined ? [] : [trigger.sourceOid];
    }
    case 'chooseEntryCharacteristics':
      return [action.oid];
    case 'chooseEntryOptionalCounter':
      return [action.oid];
    case 'chooseEntryPayLife':
      return [action.oid];
    case 'chooseEntryLandSacrifice':
      return [action.oid, ...(action.sacrifices ?? [])];
    case 'chooseEntryPlayer':
    case 'chooseEntryCreatureType':
    case 'chooseEntryBasicLandType':
    case 'chooseEntryColors':
      return [action.oid];
    case 'allocateDamagePrevention':
      return [action.sourceOid];
    case 'answerOptionalTrigger': {
      // The permanent that triggered, so both answers hang off the card whose
      // printed line is being answered.
      const pending = triggerOnStack(state, action.oid);
      return pending === null ? [] : [pending.source];
    }
    case 'answerMiracleReveal':
      // The drawn card is in hand, and it is the thing being asked about.
      return [action.oid];
    case 'answerMay':
    case 'answerUnless':
    case 'declineFreeCast':
      // Unlike a triggered ability, a spell answering "you may" is a card
      // object in its own right (`getObject` finds it directly), so the click
      // target is `oid` itself rather than a source it points back to. A toll
      // is answered on the same card for the same reason, even though the
      // player clicking is the one it is aimed at rather than its caster.
      return [action.oid];
    case 'declareAttackers':
      return action.attackers.map((attack) => attack.oid);
    case 'declareBlockers':
      return action.blocks.flatMap((block) => [block.blocker, block.attacker]);
    case 'orderBlockers':
      return action.orders.flatMap((order) => [order.attacker, ...order.blockers]);
    case 'orderAttackers':
      return action.orders.flatMap((order) => [order.blocker, ...order.attackers]);
    case 'discard':
    case 'chooseDiscards':
      return action.oids;
    case 'keepHand':
      // The cards going to the bottom, so a keep is a click on the card it pays
      // with, exactly as a discard is.
      return action.bottom;
    case 'keepLegend':
      // The survivor, so choosing which legend to keep is a click on it.
      return [action.oid];
    case 'sacrificePermanent':
      // The permanent named, so choosing which one to sacrifice is a click on
      // it — `keepLegend`'s reason above, aimed at the opposite outcome.
      return [action.oid];
    case 'chooseOptionalSacrifice':
      return action.oid === null ? [] : [action.oid];
    case 'choosePermanentToKeep':
      return [action.oid];
    case 'assignPermanentToPile':
      return [action.oid];
    case 'chooseSacrificePile':
      return [];
    case 'choosePermanentToUntap':
      return action.oid === null ? [] : [action.oid];
    case 'chooseProliferate':
      return action.choice?.kind === 'permanent' ? [action.choice.oid] : [];
    case 'scry':
      return [...action.top, ...action.bottom];
    case 'surveil':
      return [...action.top, ...action.graveyard];
    case 'orderTopLibrary':
      return action.cards;
    case 'chooseTopLibraryShuffle':
      return [];
    case 'selectFromTopLibrary':
      return [
        ...(action.chosen === null ? [] : [action.chosen]),
        ...(action.alsoChosen ?? []),
        ...action.rest,
      ];
    case 'separateTopLibraryPiles':
      return [...action.first, ...action.second];
    case 'chooseTopLibraryPile':
      return state.pendingTopLibrary?.piles?.[action.pile] ?? [];
    case 'searchLibrary':
      // Failing to find names no object, so that option hangs off nothing and
      // is clicked in the list rather than on the table.
      return action.found === null ? [] : [action.found];
    case 'chooseSearchDestination':
      return [action.one];
    case 'chooseFromGraveyard':
      // Same shape, and here the click has somewhere real to land: a graveyard
      // is drawn, so the card being taken back is on the table already.
      return action.chosen === null ? [] : [action.chosen];
    case 'chooseFromRevealedHand':
      return action.chosen === null ? [] : [action.chosen];
    case 'chooseFromBattlefield':
      return [action.chosen];
    case 'chooseSoulbondPair':
      return action.partner === null ? [] : [action.partner];
    case 'choosePopulateToken':
      return [action.token];
    case 'chooseCardName':
      return [];
    case 'chooseNamedZoneExile':
      return action.oid === null ? [] : [action.oid];
    case 'mulligan':
    case 'passPriority':
    case 'concede':
    case 'chooseCommanderReturn':
    case 'chooseExert':
      return [];
  }
}

function resolutionChoiceOid(state: GameState, option: string): ObjectId | null {
  const colon = option.indexOf(':');
  if (colon <= 0) return null;
  const oid = option.slice(colon + 1);
  return lookupObject(state.objects, oid) !== undefined ? oid : null;
}

const RESOLUTION_CHOICE_LABELS: Readonly<Record<string, string>> = {
  decline: 'Decline',
  done: 'Done',
  pay: 'Pay',
  payLife: 'Pay life',
  sacrifice: 'Sacrifice',
  takeDamage: 'Take damage',
  putOntoBattlefield: 'Put onto the battlefield',
  exileSelf: 'Exile this permanent',
  shuffle: 'Shuffle library',
  creature: 'Creature',
  land: 'Land',
};

function describeResolutionChoiceOption(state: GameState, option: string): string {
  const simple = RESOLUTION_CHOICE_LABELS[option];
  if (simple !== undefined) return simple;
  const oid = resolutionChoiceOid(state, option);
  if (oid === null) return option;
  const prefix = option.slice(0, option.indexOf(':'));
  const cardName = nameOf(state, oid);
  switch (prefix) {
    case 'hand':
      return cardName;
    case 'bf':
    case 'put':
      return `Put ${cardName} onto the battlefield`;
    case 'top':
      return `Put ${cardName} on top`;
    case 'bottom':
      return `Put ${cardName} on bottom`;
    case 'mill':
      return `Put ${cardName} into graveyard`;
    case 'exile':
      return `Exile ${cardName}`;
    case 'gy':
      return `Return ${cardName}`;
    case 'keep':
      return `Keep ${cardName}`;
    case 'sac':
      return `Sacrifice ${cardName}`;
    case 'attach':
      return `Attach ${cardName}`;
    case 'take':
      return `Put ${cardName} into hand`;
    case 'perm':
      return `Exile ${cardName}`;
    default:
      return `${prefix}: ${cardName}`;
  }
}

function labelOf(state: GameState, names: SeatNames, action: Action): string {
  switch (action.type) {
    case 'passPriority':
      return state.stack.length > 0 ? 'Let it resolve' : 'Pass';
    case 'suspendCard':
      return `Suspend ${nameOf(state, action.oid)}`;
    case 'foretellCard':
      return `Foretell ${nameOf(state, action.oid)}`;
    case 'castMorph':
      return `Cast ${nameOf(state, action.oid)} face down`;
    case 'turnFaceUp':
      return `Turn ${nameOf(state, action.oid)} face up`;
    case 'unlockDoor': {
      const card = lookupObject(state.objects, action.oid)?.card;
      const doorFace = card === undefined ? null : splitRoomFaceOf(card, action.door);
      return doorFace === null
        ? `Unlock door ${String(action.door + 1)} of ${nameOf(state, action.oid)}`
        : `Unlock ${doorFace.name} (${action.door === 0 ? 'Left door' : 'Right door'})`;
    }
    case 'activateNinjutsu':
      return `Ninjutsu ${nameOf(state, action.oid)} (${nameOf(state, action.returnAttacker)})`;
    case 'answerEntryRevealSubtype':
      return action.reveal ? 'Reveal card' : 'Enter tapped';
    case 'activateMomir':
      return `Activate Momir (X=${String(action.x)})${TARGET_ARROW}discard ${nameOf(state, action.discard)}`;
    case 'activateJhoira':
      return `Activate Jhoira (${action.kind})${TARGET_ARROW}discard ${nameOf(state, action.discard)}`;
    case 'chooseCardName':
      return `Name ${action.name}`;
    case 'chooseManaColor':
      return `Choose {${action.color}}`;
    case 'chooseProtectionColor':
      return `Protection from ${COLOR_WORDS[action.color]}`;
    case 'chooseBasicLandType':
      return `Become ${action.landType}`;
    case 'chooseGrantKeyword':
      return `Gain ${GRANTABLE_KEYWORD_PRINT_NAMES[action.keyword]}`;
    case 'chooseDredge':
      return action.oid === null ? 'Draw a card' : `Dredge ${nameOf(state, action.oid)}`;
    case 'chooseDamageSource':
      return `Source: ${nameOf(state, action.oid)}`;
    case 'chooseTapOrUntap':
      return action.choice === 'tap' ? 'Tap' : action.choice === 'untap' ? 'Untap' : 'Leave as is';
    case 'answerResolutionChoice':
      return describeResolutionChoiceOption(state, action.option);
    case 'adjustCounterKind':
      return `${action.direction === 'add' ? 'Add' : 'Remove'} a ${action.counter} counter`;
    case 'payEnergy':
      return action.amount === 0 ? 'Pay no energy' : `Pay ${'{E}'.repeat(action.amount)}`;
    case 'payXReveal':
      return action.x === 0 ? 'Pay nothing' : `Pay {${String(action.x)}} and reveal top ${String(action.x)}`;
    case 'crewVehicle':
      return `Crew ${nameOf(state, action.oid)}`;
    case 'saddleMount':
      return `Saddle ${nameOf(state, action.oid)}`;
    case 'chooseLinkedExileCreature':
      return `Put ${nameOf(state, action.oid)} onto the battlefield`;
    case 'chooseNamedZoneExile':
      return action.oid === null ? 'Finish choosing cards' : `Exile ${nameOf(state, action.oid)}`;
    case 'playLand': {
      const card = lookupObject(state.objects, action.oid)?.card;
      const face = action.modalLand === true && card !== undefined ? modalLandFaceOf(card) : null;
      return `Play ${face?.name ?? nameOf(state, action.oid)}`;
    }
    case 'castSpell':
    case 'beginCastSpell': {
      const rawCard =
        state.pendingFreeCast?.oid === action.oid
          ? state.pendingFreeCast.card
          : lookupObject(state.objects, action.oid)?.card;
      const face =
        action.adventure === true || action.modalBack === true || action.splitFace !== undefined
          ? castCard(state, action.oid, action.adventure, action.splitFace, action.modalBack)
          : null;
      const name = (() => {
        if (face === null) return nameOf(state, action.oid);
        if (action.adventure === true) return `${face.name} — Adventure`;
        if (action.modalBack === true) return `${face.name} — Back face`;
        if (rawCard !== undefined && isSplitRoom(rawCard)) {
          return `${face.name} (${action.splitFace === 0 ? 'Left door' : 'Right door'})`;
        }
        if (rawCard !== undefined && isSpellCard(rawCard) && rawCard.splitSpell !== undefined) {
          if (action.splitFace === 'both') return `${rawCard.name} — Fuse`;
          if (action.splitFace === 1 && rawCard.splitSpell.aftermath === true) {
            return `${face.name} — Aftermath`;
          }
          if (action.splitFace === 0) return `${face.name} (Left)`;
          if (action.splitFace === 1) return `${face.name} (Right)`;
        }
        return face.name;
      })();
      const routeTag = castingCostLabelTag(action.castingCost);
      const entwineTag = isEntwineCast(face ?? rawCard, action.mode) ? ' — Entwine' : '';
      const buybackTag = action.type === 'castSpell' && action.buyback === true ? ' — Buyback' : '';
      const kickedTag =
        action.type === 'castSpell' && action.kicked !== undefined && action.kicked > 0
          ? action.kicked === 1
            ? ' — Kicked'
            : ` — Kicked ×${String(action.kicked)}`
          : '';
      const replicateTag =
        action.type === 'castSpell' && action.replicate !== undefined && action.replicate > 0
          ? ` — Replicate ×${String(action.replicate)}`
          : '';
      const lifeTag =
        action.type === 'castSpell' && action.lifePaid !== undefined && action.lifePaid.length > 0
          ? ` — Pay ${String(action.lifePaid.length * 2)} life`
          : '';
      const x = action.x === undefined ? '' : ` (X=${String(action.x)})`;
      const suffixes = `${routeTag}${entwineTag}${buybackTag}${kickedTag}${replicateTag}${lifeTag}`;
      return action.type === 'castSpell'
        ? `Cast ${name}${suffixes}${modeWords(state, action)}${x}${targetSuffix(state, names, action)}`
        : `Cast ${name}${suffixes}${x}`;
    }
    case 'choosePluralTarget':
      return action.target === null
        ? 'Finish choosing targets'
        : `Add ${
            action.target.kind === 'player'
              ? names[action.target.player]
              : targetName(state, names, action.target.oid)
          }`;
    case 'allocateDividedDamage':
      return `Assign ${String(action.amount)} damage`;
    case 'chooseSpellTargets': {
      const aimed = targetSuffix(state, names, action);
      return aimed.length === 0 ? 'Keep the current targets' : `Aim${aimed}`;
    }
    case 'chooseEntryCopy':
      return action.copyOf === null
        ? 'Enter normally'
        : `Enter as a copy of ${permanentName(state, action.copyOf)}`;
    case 'chooseEntryCounterPermanent':
      return `Put the counter on ${permanentName(state, action.permanent)}`;
    case 'chooseEntryAuraHost':
      return `Enter attached to ${permanentName(state, action.host)}`;
    case 'chooseEntryTimestampNext':
      return `Give ${permanentName(state, action.oid)} the next timestamp`;
    case 'chooseTriggerNext': {
      const trigger = state.pendingTriggerOrder?.remaining[action.position];
      return trigger === undefined
        ? `Put trigger ${String(action.position + 1)} on the stack next`
        : `Put ${permanentName(state, trigger.sourceOid)}'s ${triggerOrderWords(trigger.condition)} on the stack next`;
    }
    case 'chooseEntryCharacteristics': {
      const mode = state.pendingEntryCharacteristicsChoice?.modes[action.mode];
      return mode === undefined
        ? `Choose form ${String(action.mode + 1)}`
        : `Enter as ${String(mode.power)}/${String(mode.toughness)}`;
    }
    case 'chooseEntryOptionalCounter':
      return action.accept ? 'Enter with a +1/+1 counter' : 'Enter without a counter';
    case 'chooseEntryPayLife': {
      const forcedTapped =
        state.pendingEntryPayLifeChoice?.forcedTapped === true ||
        state.pendingEntryPayLifeChoice?.entry.tapped === true;
      if (forcedTapped) {
        return action.pay
          ? `Pay ${String(action.life)} life (still enters tapped)`
          : `Keep ${String(action.life)} life (enters tapped)`;
      }
      return action.pay ? `Pay ${String(action.life)} life` : 'Enter tapped';
    }
    case 'chooseEntryLandSacrifice':
      return action.sacrifices === null
        ? `Put ${nameOf(state, action.oid)} into its owner's graveyard without entering`
        : `Sacrifice ${action.sacrifices.map((oid) => targetName(state, names, oid)).join(' and ')} to put ${nameOf(state, action.oid)} onto the battlefield`;
    case 'chooseEntryCreatureType':
      return `Choose ${action.creatureType}`;
    case 'chooseEntryBasicLandType':
      return `Choose ${action.basicLandType}`;
    case 'chooseEntryPlayer':
      return `Choose ${names[action.chosen]}`;
    case 'chooseEntryColors':
      return `Choose ${action.colors.join(' and ')}`;
    case 'activateManaAbility': {
      const fixed = fixedManaActivationText(state, action);
      const payments = [
        ...(action.taps?.length
          ? [`tap ${action.taps.map((oid) => targetName(state, names, oid)).join(', ')}`]
          : []),
        ...(action.sacrifices?.length
          ? [`sacrifice ${action.sacrifices.map((oid) => targetName(state, names, oid)).join(', ')}`]
          : []),
      ];
      const paid = payments.length === 0 ? '' : ` — ${payments.join('; ')}`;
      if (fixed !== undefined) return `Activate ${permanentName(state, action.oid)}: ${fixed}${paid}`;
      // Two untapped basic Plains print one line twice, and that is right: they
      // are the same card in the same state, so the kernel's two options are
      // interchangeable and a player cannot pick the wrong one. `permanentName`
      // is what makes that a measured statement rather than a hopeful one — the
      // moment one of them is holding something or carrying damage, the two
      // lines come apart.
      return `Tap ${permanentName(state, action.oid)} for ${action.amount === undefined ? action.color : `${String(action.amount)} ${action.color}`}${paid}`;
    }
    case 'activateAbility':
      // The cost and the effect, in the card's own words. The source is named
      // in the detail line rather than here, because an effect that says
      // nothing about its source ("You gain 1 life.") still has to say which
      // permanent is being paid for, and one that does say it twice reads as a
      // stutter.
      //
      // The announced X is appended for the reason the cast arm appends it: the
      // card's own words are the same words for every value of it, so an
      // `{X}{G}{G}` ability offered at seven values would otherwise print seven
      // identical buttons and the player could not aim at six.
      return `${abilityWords(state, action).act}${action.x === undefined ? '' : ` (X=${String(action.x)})`}${targetSuffix(state, names, action)}`;
    case 'declareAttackers': {
      if (action.attackers.length === 0) return 'Attack with nothing';
      const attackers = `Attack with ${listNames(
        state,
        action.attackers.map((attack) => attack.oid),
      )}`;
      return action.attackers.some((attack) => typeof attack.defender !== 'number')
        ? `${attackers} — ${action.attackers
            .map(
              (attack) =>
                `${nameOf(state, attack.oid)} attacks ${
                  typeof attack.defender === 'number'
                    ? names[attack.defender]
                    : targetName(state, names, attack.defender.oid)
                }`,
            )
            .join('; ')}`
        : attackers;
    }
    case 'declareBlockers':
      return action.blocks.length === 0
        ? 'No blocks'
        : action.blocks
            .map((block) => `${nameOf(state, block.blocker)} blocks ${nameOf(state, block.attacker)}`)
            .join('; ');
    case 'orderBlockers':
      return action.orders
        .map((order) => `${nameOf(state, order.attacker)}: ${listNames(state, order.blockers)}`)
        .join('; ');
    case 'orderAttackers':
      return action.orders
        .map((order) => `${nameOf(state, order.blocker)}: ${listNames(state, order.attackers)}`)
        .join('; ');
    case 'discard':
      return `Discard ${listNames(state, action.oids)}`;
    case 'mulligan':
      return 'Mulligan';
    case 'keepHand':
      return action.bottom.length === 0
        ? 'Keep this hand'
        : `Keep, bottoming ${listNames(state, action.bottom)}`;
    case 'chooseOpeningHandAction':
      return action.oid === null ? 'Finish opening-hand actions' : `Begin with ${nameOf(state, action.oid)}`;
    case 'chooseTriggerMode':
      return triggerModeLine(state, action.oid, action.mode);
    case 'chooseTriggerTargets': {
      // The targets are the whole of this choice — every option on screen is
      // the same ability — so they are the label, and the printed line is the
      // detail underneath.
      //
      // The arrow is kept rather than sliced off, and that is the difference
      // between this decision folding and never folding. It is definitionally
      // one ability aimed N ways, which is the exact shape `rail.ts` prints
      // once above a run; written as `Aim at X` it carried no `TARGET_ARROW`,
      // so `sharedKey` returned null on every option and every run was a run of
      // one. An untargeted slot names nobody and has no arrow to keep, which
      // happens when one of two effects targets and the other does not.
      const aimed = targetSuffix(state, names, action);
      return aimed.length === 0 ? 'Choose no targets' : `Aim${aimed}`;
    }
    case 'answerOptionalTrigger':
      return action.accept ? 'Take the trigger' : 'Decline the trigger';
    case 'answerMiracleReveal':
      return action.reveal
        ? `Reveal ${nameOf(state, action.oid)} for its miracle cost`
        : `Keep ${nameOf(state, action.oid)} hidden`;
    case 'answerMay':
      return action.accept ? `Resolve ${nameOf(state, action.oid)}` : `Decline ${nameOf(state, action.oid)}`;
    case 'answerUnless':
      // The price is not in the label. It is the same on both buttons, so it
      // belongs in the sentence above them where it is said once, and a label
      // reading "Pay {2}" beside one reading "Let it resolve" invites the
      // reading that declining is the free one.
      return action.pay ? 'Pay the cost' : `Let ${nameOf(state, action.oid)} resolve`;
    case 'declineFreeCast':
      if (state.pendingFreeCast?.cascade !== undefined)
        return `Put ${nameOf(state, action.oid)} on the bottom`;
      return `Leave ${nameOf(state, action.oid)} in exile`;
    case 'chooseCommanderReturn':
      return action.returnToCommand ? 'Move to command zone' : 'Leave in destination zone';
    case 'chooseExert':
      return action.exert ? 'Exert' : "Don't exert";
    case 'keepLegend':
      // Every option here is the same card name, so the name alone would print
      // the same line once per copy. `optionLabels`-style disambiguation lives
      // in the replay viewer; here the detail line carries what separates them,
      // which is why this one keeps the bare name while every other label takes
      // `permanentName` — the qualifier would be printed twice on one button.
      return `Keep this ${nameOf(state, action.oid)}`;
    case 'sacrificePermanent':
      // `keepLegend`'s reasoning above at the opposite word: every option here
      // is a creature on this player's own board, so the bare name is what
      // distinguishes the buttons and `distinguishingLine` (`detailOf` below)
      // carries the rest.
      return `Sacrifice ${nameOf(state, action.oid)}`;
    case 'chooseOptionalSacrifice':
      return action.oid === null ? 'Decline to sacrifice' : `Sacrifice ${nameOf(state, action.oid)}`;
    case 'choosePermanentToKeep':
      return `Keep ${nameOf(state, action.oid)}`;
    case 'assignPermanentToPile':
      return action.pile === 0 ? 'First pile' : 'Second pile';
    case 'chooseSacrificePile':
      return action.pile === 0 ? 'Sacrifice the first pile' : 'Sacrifice the second pile';
    case 'choosePermanentToUntap':
      return action.oid === null ? 'Finish choosing' : `Untap ${nameOf(state, action.oid)}`;
    case 'chooseProliferate':
      if (action.choice === null) return 'Finish proliferating';
      return `Choose ${action.choice.kind === 'permanent' ? targetName(state, names, action.choice.oid) : names[action.choice.player]}`;
    case 'scry':
      return `Keep ${scryGroupNames(state, action.top)} on top; put ${scryGroupNames(state, action.bottom)} on the bottom`;
    case 'surveil':
      return `Keep ${scryGroupNames(state, action.top)} on top; put ${scryGroupNames(state, action.graveyard)} in the graveyard`;
    case 'orderTopLibrary':
      return `Put ${scryGroupNames(state, action.cards)} back in this order`;
    case 'chooseTopLibraryShuffle':
      return action.shuffle ? 'Shuffle your library' : 'Keep the chosen order';
    case 'selectFromTopLibrary':
      if (action.chosen !== null && action.alsoChosen !== undefined)
        return `Take ${scryGroupNames(state, [action.chosen, ...action.alsoChosen])}; put on bottom in order: ${scryGroupNames(state, action.rest)}`;
      return action.chosen === null
        ? 'Take nothing; order the rest'
        : `Take ${nameOf(state, action.chosen)}; order the rest`;
    case 'separateTopLibraryPiles':
      return `Pile 1: ${scryGroupNames(state, action.first)}; pile 2: ${scryGroupNames(state, action.second)}`;
    case 'chooseTopLibraryPile': {
      const cards = state.pendingTopLibrary?.piles?.[action.pile] ?? [];
      return `Take pile ${String(action.pile + 1)}: ${scryGroupNames(state, cards)}`;
    }
    case 'searchLibrary':
      return action.answer === 'decline'
        ? 'Decline to search'
        : action.answer === 'accept'
          ? 'Search library'
          : action.found === null
            ? 'Find nothing'
            : `Take ${nameOf(state, action.found)}`;
    case 'chooseSearchDestination': {
      const destination = state.pendingSearch?.destination;
      const one = typeof destination === 'string' ? null : destination?.one;
      return `Put ${nameOf(state, action.one)} ${searchDestinationWords(one)}`;
    }
    case 'chooseFromGraveyard':
      return action.chosen === null ? 'Take nothing' : `Take ${nameOf(state, action.chosen)}`;
    case 'chooseFromRevealedHand':
      return action.chosen === null ? 'Choose no card' : `Choose ${nameOf(state, action.chosen)}`;
    case 'chooseFromBattlefield':
      return `Return ${nameOf(state, action.chosen)}`;
    case 'chooseSoulbondPair':
      return action.partner === null ? 'Do not pair' : `Pair with ${nameOf(state, action.partner)}`;
    case 'choosePopulateToken':
      return `Copy ${nameOf(state, action.token)}`;
    case 'chooseDiscards':
      return `Discard ${listNames(state, action.oids)}`;
    case 'allocateDamagePrevention':
      return action.recipient === undefined
        ? `Prevent ${String(action.amount)} from ${nameOf(state, action.sourceOid)}`
        : `Redirect ${String(action.amount)} of ${nameOf(state, action.sourceOid)}'s damage to ${action.recipient.kind === 'player' ? `player ${String(action.recipient.player)}` : nameOf(state, action.recipient.oid)}`;
    case 'concede':
      return 'Concede';
  }
}

type PaymentAction = Extract<Action, { type: 'castSpell' | 'beginCastSpell' | 'activateAbility' }>;

function baseCastingMana(
  state: GameState,
  action: Extract<Action, { type: 'castSpell' }>,
  card: Card,
): ManaCost | null {
  if (card.kind === 'land') return null;
  switch (action.castingCost) {
    case undefined:
    case 'mana':
    case 'retrace':
    case 'jumpStart':
      return card.manaCost;
    case 'bestow':
      return card.kind === 'creature' && card.bestow !== undefined ? card.bestow.manaCost : null;
    case 'flashback':
      return card.kind === 'instant' || card.kind === 'sorcery' ? (card.flashback ?? null) : null;
    case 'grantedFlashback':
      return lookupObject(state.objects, action.oid)?.flashbackGrant?.cost ?? null;
    case 'foretell':
      return card.keywordAbilities?.find((ability) => ability.kind === 'foretell')?.cost ?? null;
    case 'escape':
      return card.escape?.mana ?? null;
    case 'evoke':
      return card.keywordAbilities?.find((ability) => ability.kind === 'evoke')?.cost ?? null;
    case 'miracle':
      return card.kind === 'instant' || card.kind === 'sorcery' ? (card.miracle ?? null) : null;
    case 'overload':
    case 'alternative':
    case 'withoutMana':
    default:
      return null;
  }
}

/** The named objects and route that pay for one cast or activation. */
function paymentDetails(state: GameState, action: PaymentAction): readonly string[] {
  const mana = (() => {
    if (action.type !== 'castSpell') return null;
    const rawCard = lookupObject(state.objects, action.oid)?.card;
    const card =
      castCard(state, action.oid, action.adventure, action.splitFace, action.modalBack) ?? undefined;
    if (action.castingCost === 'alternative' && card !== undefined && card.kind !== 'land') {
      return card.alternativeCost === undefined
        ? 'Pay the alternative cost'
        : card.alternativeCost.kind === 'conditionalMana'
          ? `Pay ${formatManaCost(card.alternativeCost.mana)}`
          : card.alternativeCost.kind === 'exileFromHand'
            ? card.alternativeCost.manaValueEqualsX === true
              ? `Exile a ${COLOR_WORDS[card.alternativeCost.color]} card with mana value X from hand`
              : card.alternativeCost.payLife !== undefined
                ? `Pay ${String(card.alternativeCost.payLife)} life and exile a ${COLOR_WORDS[card.alternativeCost.color]} card from hand`
                : `Exile a ${COLOR_WORDS[card.alternativeCost.color]} card from hand`
            : card.alternativeCost.kind === 'returnPermanentToHand'
              ? 'Return permanents you control to hand'
              : card.alternativeCost.kind === 'manaAndTapMatching'
                ? `Pay ${formatManaCost(card.alternativeCost.mana)} and tap permanents`
                : card.alternativeCost.payLife === undefined
                  ? 'Sacrifice permanents'
                  : `Pay ${String(card.alternativeCost.payLife)} life`;
    }
    if (action.castingCost === 'withoutMana') return 'Pay no mana';
    if (
      action.castingCost === 'overload' &&
      card !== undefined &&
      (card.kind === 'instant' || card.kind === 'sorcery') &&
      card.overload !== undefined
    ) {
      return `Pay ${formatOverloadCost(card.overload)} (Overload)`;
    }
    if (card === undefined || card.kind === 'land') return null;
    const entwined = isEntwineCast(card, action.mode);
    const hasAdditionalChoice =
      action.splitFace !== undefined ||
      entwined ||
      action.buyback === true ||
      (action.kicked !== undefined && action.kicked > 0) ||
      (action.replicate !== undefined && action.replicate > 0) ||
      (action.lifePaid !== undefined && action.lifePaid.length > 0);
    if (action.castingCost === undefined && !hasAdditionalChoice) return null;
    const base = baseCastingMana(state, action, card);
    if (base === null) return null;
    let total = base;
    if (action.kicked !== undefined && action.kicked > 0 && card.kicker !== undefined) {
      total = addManaCost(total, card.kicker.cost, action.kicked);
    }
    if (action.buyback === true && card.buyback?.mana !== undefined) {
      total = addManaCost(total, card.buyback.mana, 1);
    }
    if (
      entwined &&
      (card.kind === 'instant' || card.kind === 'sorcery') &&
      card.entwine?.cost !== undefined
    ) {
      total = addManaCost(total, card.entwine.cost, 1);
    }
    if (
      action.replicate !== undefined &&
      action.replicate > 0 &&
      (card.kind === 'instant' || card.kind === 'sorcery')
    ) {
      const unit = card.replicate ?? card.manaCost;
      total = addManaCost(total, unit, action.replicate);
    }
    const lifePaid = action.lifePaid ?? [];
    const settled = settlePhyrexian(total, lifePaid) ?? total;
    const manaText = formatManaCost(settled);
    const lifeAmount = lifePaid.length * 2;
    const tags: string[] = [];
    const costTag = castingCostDetailTag(action.castingCost);
    if (costTag.length > 0) tags.push(costTag.slice(2, -1));
    if (action.splitFace === 'both') tags.push('Fuse both halves');
    else if (
      action.splitFace === 1 &&
      rawCard !== undefined &&
      isSpellCard(rawCard) &&
      rawCard.splitSpell?.aftermath === true
    ) {
      tags.push('Aftermath from graveyard');
    }
    if (entwined) tags.push('Entwine');
    if (action.buyback === true) tags.push('Buyback');
    if (action.kicked !== undefined && action.kicked > 0) {
      tags.push(action.kicked === 1 ? 'Kicked' : `Kicked ×${String(action.kicked)}`);
    }
    const suffix = tags.length === 0 ? '' : ` (${tags.join(', ')})`;
    if (lifeAmount > 0) {
      return manaText === '{0}'
        ? `Pay ${String(lifeAmount)} life${suffix}`
        : `Pay ${manaText} and ${String(lifeAmount)} life${suffix}`;
    }
    return `Pay ${manaText}${suffix}`;
  })();
  const taps = action.type === 'activateAbility' ? (action.taps ?? []) : [];
  const discards = action.discards ?? [];
  const sacrifices = action.sacrifices ?? [];
  const exiles = action.type === 'castSpell' ? (action.exiles ?? []) : [];
  const exiledFromGraveyard = action.type === 'castSpell' ? (action.exiledFromGraveyard ?? []) : [];
  const reveals = action.type === 'castSpell' ? (action.reveals ?? []) : [];
  const convoke = action.type === 'castSpell' ? action.convoke : undefined;
  const delve = action.type === 'castSpell' ? action.delve : undefined;
  const improvise = action.type === 'castSpell' ? action.improvise : undefined;
  const flashbackLife = (() => {
    if (action.type !== 'castSpell' || action.castingCost !== 'flashback') return null;
    const raw = lookupObject(state.objects, action.oid)?.card;
    if (raw === undefined || (raw.kind !== 'instant' && raw.kind !== 'sorcery')) return null;
    const payLife = raw.flashbackCost?.payLife;
    return payLife === undefined ? null : `Pay ${String(payLife)} life`;
  })();
  return [
    mana,
    flashbackLife,
    ...(convoke ?? []).map(
      ({ oid, pip }) => `Convoke: tap ${permanentName(state, oid)} for {${pip === 'generic' ? '1' : pip}}`,
    ),
    delve === undefined || delve.length === 0
      ? null
      : `Delve: exile ${listNames(state, delve)} from your graveyard`,
    improvise === undefined || improvise.length === 0
      ? null
      : `Improvise: tap ${listNames(state, improvise)}`,
    taps.length === 0 ? null : `Tap ${listNames(state, taps)}`,
    discards.length === 0 ? null : `Discard ${listNames(state, discards)}`,
    sacrifices.length === 0 ? null : `Sacrifice ${listNames(state, sacrifices)}`,
    exiles.length === 0
      ? null
      : `Exile ${listNames(state, exiles)} from your ${
          action.type === 'castSpell' && action.castingCost === 'evoke' ? 'hand' : 'graveyard'
        }`,
    exiledFromGraveyard.length === 0
      ? null
      : `Exile ${listNames(state, exiledFromGraveyard)} from your graveyard`,
    reveals.length === 0 ? null : `Reveal ${listNames(state, reveals)} from your hand`,
  ].filter((part): part is string => part !== null);
}

/**
 * The restriction a `chooseDiscard` prints, in the card's own words.
 *
 * `mtg-7mrf`. The prompt used to say "chooses 1 card for them to discard" and
 * stop, so a player resolving Duress was told to pick one of four revealed
 * cards while the picker offered two, with no sentence anywhere saying why the
 * other two were refused. The picker was right — it enumerates the kernel's
 * `choosable` list — so what was missing was prose, not options.
 *
 * The phrase is `@mtg/dsl`'s own (`cardFilterPhrase`), threaded rather than
 * rewritten: the card face already prints "a noncreature, nonland card" from
 * this filter, and a second assembly here would be a second chance for the
 * prompt and the face to disagree about one clause.
 *
 * `null` in three cases, and each leaves the old sentence standing rather than
 * guessing: the source is not in this seat's state (`visibility.ts` strips
 * the pending record from everyone but the chooser, so the *opponent's* line is
 * unchanged), the effect prints no filter, or the card reaches more than one
 * `chooseDiscard` and nothing here can say which one paused. The last is not a
 * card this project prints today; it is the arm that keeps a future one honest.
 */
function discardRestriction(state: GameState): string | null {
  const pending = state.pendingHandDiscard;
  if (pending === undefined) return null;
  // `sourceCard` is set only for a copied spell (`stack.ts` passes the copy's
  // own card and nothing else does), so the ordinary case reads the source
  // object, which is still in `objects` after the spell left the stack.
  const card = pending.sourceCard ?? lookupObject(state.objects, pending.sourceOid)?.card;
  if (card === undefined) return null;
  if (card.kind !== 'instant' && card.kind !== 'sorcery') return null;
  const reachable = [card.effects ?? [], ...(card.modes ?? []).map((mode) => mode.effects)].flat();
  const chooses = reachable.filter((effect) => effect.kind === 'chooseDiscard');
  const only = chooses.length === 1 ? chooses[0] : undefined;
  if (only === undefined || only.kind !== 'chooseDiscard' || only.filter === undefined) return null;
  return cardFilterPhrase(only.filter);
}

/**
 * A filter's phrase, or `null` when the filter restricts nothing.
 *
 * `mtg-la2p`. The search and graveyard sentences both count *matching* cards,
 * and "2 cards match" with no stated predicate is an unfinished sentence: a
 * player looking at two buttons out of a forty-card library is told the number
 * and never the rule. Naming the restriction finishes it.
 *
 * The unrestricted case is dropped rather than printed, because "searches the
 * library for a card. 40 cards match" states a rule that refuses nothing and
 * makes the count read as a restriction it is not. Whether a filter is
 * unrestricted is asked of `cardFilterPhrase` itself rather than of the filter's
 * fields, so a clause added to `CardFilter` later is handled here on the day it
 * is added rather than the day somebody notices.
 */
function restrictionPhrase(filter: CardFilter | undefined): string | null {
  if (filter === undefined) return null;
  const phrase = cardFilterPhrase(filter);
  return phrase === cardFilterPhrase({}) ? null : phrase;
}

function detailOf(state: GameState, action: Action, artFor: PositionArt): string | null {
  switch (action.type) {
    case 'passPriority':
      return state.stack.length > 0 ? `${String(state.stack.length)} on the stack` : null;
    case 'foretellCard':
      return 'Pay {2} to exile face down';
    case 'unlockDoor': {
      const card = lookupObject(state.objects, action.oid)?.card;
      const doorFace = card === undefined ? null : splitRoomFaceOf(card, action.door);
      return doorFace === null ? null : `Pay ${formatManaCost(doorFace.manaCost)}`;
    }
    case 'castSpell':
    case 'beginCastSpell': {
      const detail = paymentDetails(state, action).join(' · ');
      return detail.length === 0 ? null : detail;
    }
    case 'choosePluralTarget':
    case 'allocateDividedDamage':
      return null;
    case 'activateAbility': {
      // `permanentName`, so two copies of one permanent offering one ability do
      // not produce two runs of buttons under two identical shared lines. The
      // rail folds a run on its label *and its detail* together, so this string
      // is half of what tells one fold from the next (`rail.ts`).
      const source = permanentName(state, action.oid);
      const note = abilityWords(state, action).note;
      // `sacrificeOther` (CR 601.2g) is paid by naming permanents, and
      // `legal.ts`'s `oneAbilityOptions` enumerates one activation per way of
      // paying it — so two activations of one ability can differ only in which
      // permanents this cost eats. `oidsOf` never lists a payment, only the
      // source, so without this line two such activations printed one detail
      // for both, whatever told the sacrificed permanents apart.
      return [source, note, ...paymentDetails(state, action)]
        .filter((part): part is string => part !== null)
        .join(' · ');
    }
    case 'chooseTriggerMode':
    case 'chooseTriggerTargets':
    case 'answerOptionalTrigger':
      return triggerLine(state, action.oid);
    case 'answerMay':
    case 'answerUnless':
    case 'declineFreeCast':
    case 'answerMiracleReveal':
    case 'chooseSpellTargets':
      return spellLine(state, action.oid, artFor);
    case 'chooseEntryCopy':
      return action.copyOf === null
        ? spellLine(state, action.oid, artFor)
        : distinguishingLine(state, action.copyOf);
    case 'chooseEntryCounterPermanent':
      return distinguishingLine(state, action.permanent);
    case 'chooseEntryAuraHost':
      return distinguishingLine(state, action.host);
    case 'chooseEntryTimestampNext':
      return distinguishingLine(state, action.oid);
    case 'chooseTriggerNext': {
      const trigger = state.pendingTriggerOrder?.remaining[action.position];
      return trigger === undefined ? null : distinguishingLine(state, trigger.sourceOid);
    }
    case 'chooseEntryCharacteristics':
      return spellLine(state, action.oid, artFor);
    case 'chooseEntryOptionalCounter':
      return spellLine(state, action.oid, artFor);
    case 'chooseEntryLandSacrifice':
    case 'chooseEntryPlayer':
    case 'chooseEntryCreatureType':
    case 'chooseEntryBasicLandType':
    case 'chooseEntryColors':
      return spellLine(state, action.oid, artFor);
    case 'chooseOpeningHandAction': {
      if (action.oid === null) return null;
      const card = lookupObject(state.objects, action.oid)?.card;
      return card === undefined ? null : shownOracleText(card, artFor?.(card) ?? null);
    }
    case 'keepLegend':
      // The label is the same word on every option, so this line carries the
      // whole difference: which of two identically named permanents this is.
      return distinguishingLine(state, action.oid);
    case 'sacrificePermanent':
      // Two candidates can share a name the same way two legends never do —
      // nothing in CR 701.17a requires the target's creatures to be distinct —
      // so this line carries the same disambiguation `keepLegend` needs.
      return distinguishingLine(state, action.oid);
    case 'chooseOptionalSacrifice':
      return action.oid === null ? null : distinguishingLine(state, action.oid);
    case 'choosePermanentToKeep':
      return distinguishingLine(state, action.oid);
    case 'assignPermanentToPile':
    case 'chooseSacrificePile':
      return null;
    case 'choosePermanentToUntap':
      return action.oid === null ? null : distinguishingLine(state, action.oid);
    case 'chooseProliferate':
      return action.choice?.kind === 'permanent' ? distinguishingLine(state, action.choice.oid) : null;
    case 'declareAttackers':
      return action.attackers.length === 0 ? null : `${String(action.attackers.length)} attacking`;
    case 'declareBlockers':
      return action.blocks.length === 0 ? null : `${String(action.blocks.length)} blocking`;
    case 'orderAttackers':
    case 'chooseCardName':
    case 'chooseNamedZoneExile':
    default:
      return null;
  }
}

function headlineFor(state: GameState, decision: Decision): string {
  switch (decision.kind) {
    case 'cardName':
      return 'Name a card';
    case 'namedZoneExile':
      return 'Choose cards to exile';
    case 'mulligan':
      return 'Opening hand';
    case 'openingHandAction':
      return 'Opening-hand actions';
    case 'priority':
      // The other four headlines name the act, not the actor. This one said
      // "Your priority", which was the only second person left on the surface
      // once the seats stopped being called "you" and "the opponent"; the seat
      // holding priority is named in the sentence under it instead.
      return 'Priority';
    case 'declareAttackers':
      return 'Declare attackers';
    case 'declareBlockers':
      return 'Declare blockers';
    case 'orderBlockers':
      return 'Order blockers';
    case 'orderAttackers':
      return 'Order attackers';
    case 'discard':
      return 'Discard down to hand size';
    case 'triggerMode':
      return 'Choose a mode';
    case 'triggerTargets':
      return 'Choose targets';
    case 'pluralTargets':
      return 'Choose targets';
    case 'damageAllocation':
      return 'Divide damage';
    case 'miracleReveal':
      return 'Miracle';
    case 'optionalTrigger':
      return 'Triggered ability';
    case 'may':
      // `optionalTrigger`'s headline just above names the mechanism rather
      // than quoting the card ("Triggered ability", not "You may"), and this
      // one has to for the same hotseat reason: the seat this headline is
      // for is not fixed the way it would be at a table with one player.
      return 'Optional spell';
    case 'unless':
      // `may`'s headline names the mechanism rather than quoting the card, and
      // this one names the act instead, because the mechanism has no name a
      // player would recognize: "unless clause" is a rules term and "Pay to
      // stop it" is the question.
      return 'Pay to stop it';
    case 'legendRule':
      return 'Legend rule';
    case 'commanderReturn':
      return 'Commander return';
    case 'exertChoice':
      return `Exert ${nameOf(state, decision.oid)}`;
    case 'scry':
      return 'Scry';
    case 'surveil':
      return 'Surveil';
    case 'topLibraryOrder':
      return 'Order library cards';
    case 'topLibraryShuffle':
      return 'Shuffle library?';
    case 'topLibrarySelect':
      return decision.options.some(
        (option) => option.type === 'selectFromTopLibrary' && option.alsoChosen !== undefined,
      )
        ? 'Choose two cards'
        : 'Choose a card';
    case 'topLibraryPartition':
      return 'Make two piles';
    case 'topLibraryPile':
      return 'Choose a pile';
    case 'searchLibrary':
      // "Search your library" is what the card prints and what the neutral
      // contract's prompt says, and neither is this surface: a hotseat table
      // has two seats reading one screen, so the possessive names whichever of
      // them happens to be looking. The seat is named in the sentence below.
      return 'Search library';
    case 'searchDestination':
      return 'Choose where the found cards go';
    case 'graveyardChoice':
      // No possessive here either, and for a second reason on top of the
      // hotseat one: `whose: 'each'` reads both graveyards, so "your
      // graveyard" would be wrong about half the cards on offer rather than
      // merely wrong about which seat is reading.
      return 'Choose from a graveyard';
    case 'revealedHandChoice':
      return decision.privatePlacement ? 'Put a card onto the battlefield' : 'Choose from the revealed hand';
    case 'battlefieldChoice':
      return 'Choose a permanent to return';
    case 'soulbondPair':
      return 'Soulbond pairing';
    case 'populate':
      return 'Populate';
    case 'handDiscard':
      // Not "Discard down to hand size", which is `discard`'s headline above
      // and describes a different rule. Two headlines here rather than one,
      // because the two effects that reach this decision cost opposite seats
      // their cards and a hotseat table has both of them reading the screen.
      return decision.owner === decision.player ? 'Discard' : 'Choose their discard';
    case 'permanentSacrifice':
      return decision.remaining === 1
        ? 'Sacrifice a permanent'
        : `Choose ${String(decision.remaining)} permanents`;
    case 'optionalSacrifice':
      return 'Sacrifice a creature?';
    case 'permanentToKeep':
      return `Keep a permanent: ${decision.cardType}`;
    case 'permanentPiles':
      return decision.next === null ? 'Choose a pile to sacrifice' : 'Separate into two piles';
    case 'permanentUntap':
      return `Untap up to ${String(decision.remaining)} more`;
    case 'proliferate':
      return 'Proliferate';
    case 'spellTargets':
      return 'Choose new targets';
    case 'freeCast':
      if (state.pendingFreeCast?.jhoira !== undefined) return 'Jhoira';
      if (state.pendingFreeCast?.cascade !== undefined) return 'Cascade';
      if (state.pendingFreeCast?.rebound === true) return 'Rebound';
      return decision.optional ? 'Cast transformed or leave in exile' : 'Cast without paying mana';
    case 'entryCopy':
      return 'Enter as a copy';
    case 'entryCounter':
      return 'Choose a counter bearer';
    case 'entryAura':
      return 'Choose an Aura host';
    case 'entryTimestampOrder':
      return 'Order entry timestamps';
    case 'triggerOrder':
      return 'Order triggers';
    case 'entryCharacteristics':
      return 'Choose an entry form';
    case 'entryOptionalCounter':
      return 'Optional entry counter';
    case 'entryPayLife':
      return decision.forcedTapped === true
        ? `Enters tapped anyway — pay ${String(decision.life)} life?`
        : 'Pay life or enter tapped';
    case 'entryRevealSubtype':
      return `Reveal a ${decision.subtype} or enter tapped`;
    case 'entryLandSacrifice':
      return 'Sacrifice two untapped lands or decline';
    case 'entryPlayer':
      return 'Choose a player';
    case 'entryCreatureType':
      return 'Choose a creature type';
    case 'entryBasicLandType':
      return 'Choose a basic land type';
    case 'entryColors':
      return 'Choose two colors';
    case 'damagePrevention':
      return 'Allocate damage prevention';
    case 'manaColor':
      return 'Choose a mana color';
    case 'protectionColor':
      return 'Choose a color for protection';
    case 'basicLandType':
      return 'Choose a basic land type';
    case 'grantKeyword':
      return 'Choose a keyword to grant';
    case 'dredge':
      return 'Draw or dredge';
    case 'damageSource':
      return 'Choose a source of damage';
    case 'tapOrUntap':
      return 'Tap, untap, or leave as is';
    case 'resolutionChoice':
      return decision.prompt;
    case 'adjustCounterKind':
      return 'Add or remove a counter';
    case 'payEnergy':
      return 'Choose energy to pay';
    case 'payXReveal':
      return 'Choose X mana to pay';
    case 'linkedExileCreature':
      return 'Choose an exiled creature card';
  }
}

/**
 * Every seat by name, never by pronoun.
 *
 * A prompt is written for one seat, so second person was accurate per viewer
 * and still wrong here: two people share this screen and the seat the sentence
 * addresses changes with every decision. `decision.player` is the seat the
 * kernel is waiting on, which is exactly who the sentence is about.
 *
 * Naming the seat is not the same as choosing the verb, and this file used to
 * do only the first. The label is `You` on every ordinary table, so the very
 * first sentence of every sealed game read `You keeps this hand, or shuffles it
 * back for a new one.` and the second read `You has mulliganed 1 time`. That is
 * `mtg-1ih` again, one route over: the rule that a seat called `You` takes a
 * second-person verb lives in `../../log/narrate.ts` as `seatVerb`, exported at
 * the label for exactly the surfaces that hold a `SeatNames` rather than a
 * `SeatBook`. Both forms are spelled out at each site, because that file argues
 * why a de-conjugator would be worse than the two words.
 */
function explainFor(state: GameState, decision: Decision, names: SeatNames): string {
  const asked = names[decision.player];
  const verb = (third: string, second: string): string => seatVerb(asked, third, second);
  const revealedHand = (owner: PlayerId): string => {
    const label = names[owner];
    return `${label} revealed ${seatOwn(label)} hand`;
  };
  switch (decision.kind) {
    case 'manaColor':
      return `${asked} ${verb('chooses', 'choose')} which color the resolving mana effect produces.`;
    case 'protectionColor':
      return `${asked} ${verb('chooses', 'choose')} the color the resolving protection grant names.`;
    case 'basicLandType':
      return `${asked} ${verb('chooses', 'choose')} the basic land type the resolving effect names.`;
    case 'grantKeyword':
      return `${asked} ${verb('chooses', 'choose')} the keyword the resolving grant names.`;
    case 'dredge':
      return `${asked} ${verb('decides', 'decide')} whether to draw normally or dredge from the graveyard.`;
    case 'damageSource':
      return `${asked} ${verb('chooses', 'choose')} the source the resolving damage redirect applies to.`;
    case 'tapOrUntap':
      return `${asked} ${verb('chooses', 'choose')} whether to tap, untap, or leave the permanent as it is.`;
    case 'resolutionChoice':
      return `${asked}: ${decision.prompt}`;
    case 'adjustCounterKind':
      return `${asked} ${verb('chooses', 'choose')} whether to put another ${decision.counter} counter on the permanent or remove one.`;
    case 'payEnergy':
      return `${asked} ${verb('chooses', 'choose')} how much energy to pay.`;
    case 'payXReveal':
      return `${asked} ${verb('chooses', 'choose')} how much mana to pay for X.`;
    case 'linkedExileCreature':
      return `${asked} ${verb('chooses', 'choose')} a creature card exiled with this permanent to put onto the battlefield.`;
    case 'cardName': {
      const earlier = decision.chosen
        .map((choice) => `${names[choice.player]} named ${choice.name}`)
        .join('; ');
      return `${asked} ${verb('chooses', 'choose')} a card name.${
        earlier.length === 0 ? '' : ` Earlier choices: ${earlier}.`
      }`;
    }
    case 'namedZoneExile':
      return `${asked} ${verb('chooses', 'choose')} any number of the remaining cards named ${decision.name} to exile.`;
    case 'mulligan':
      // The cost of a mulligan is stated in the sentence rather than left to be
      // inferred from the option list, because it is the whole of the decision:
      // a new seven, and one more card off the top of it every time.
      return decision.count === 0
        ? `${asked} ${verb('keeps', 'keep')} this hand, or ${verb(
            'shuffles',
            'shuffle',
          )} it back for a new one.`
        : `${asked} ${verb('has', 'have')} mulliganed ${String(decision.mulligans)} time${
            decision.mulligans === 1 ? '' : 's'
          }, so keeping puts ${String(decision.count)} card${
            decision.count === 1 ? '' : 's'
          } on the bottom of the library.`;
    case 'openingHandAction':
      return `${asked} may begin the game with an eligible card on the battlefield, or finish opening-hand actions.`;
    case 'priority':
      return state.stack.length > 0
        ? `${asked} may respond, or let the top of the stack resolve.`
        : `${asked} may act, or pass and move the game on.`;
    case 'declareAttackers':
      // Only the attacking player is ever asked this, so the second-person
      // branch that used to be here was unreachable.
      return `Choose which creatures attack ${decision.defenders
        .map((defender) =>
          typeof defender === 'number'
            ? seatMention(names[defender])
            : targetName(state, names, defender.oid),
        )
        .join(' or ')}. Attacking taps them unless they have vigilance.`;
    case 'declareBlockers':
      // The gesture is stated because nothing else on the surface states it
      // (`mtg-cqut`). An eligible blocker wears the amber ring the rest of this
      // table spends on "you may act on this", and a person who learned the
      // attack gesture reaches for the attacker first, where nothing happens at
      // all: `declare.ts` argues at length why blocker-first is the right
      // direction, and an undiscoverable right direction is still undiscovered.
      return (
        `Assign blockers to the ${String(decision.attackers.length)} attacking creature${
          decision.attackers.length === 1 ? '' : 's'
        }. Press one of ${seatPossessive(asked)} creatures to block with it, then the attacker it blocks; a press on an ` +
        `attacker first does nothing. Unblocked attackers deal their damage to ${seatMention(
          names[opponentOf(state.turn.active)],
        )}.`
      );
    case 'orderBlockers':
      return 'Set the order damage is assigned to the blockers, first in the list first.';
    case 'orderAttackers':
      return 'Set the order this blocker assigns damage to the attackers, first in the list first.';
    case 'discard':
      return `Choose ${String(decision.count)} card${decision.count === 1 ? '' : 's'} to discard.`;
    case 'triggerMode':
      return `${nameOf(state, decision.source)} triggered. ${asked} ${verb(
        'chooses',
        'choose',
      )} one of its modes now, before its targets.`;
    case 'triggerTargets':
      if (triggerOnStack(state, decision.oid)?.entry.reflexiveDestroy === true)
        return `${asked} ${verb('chooses', 'choose')} a creature or planeswalker to destroy before either player can respond.`;
      if (triggerOnStack(state, decision.oid)?.entry.haunt !== undefined)
        return `${nameOf(state, decision.source)}'s Haunt triggered. ${asked} ${verb('chooses', 'choose')} a creature to haunt before either player can respond.`;
      // Named rather than "your trigger", for the reason every other sentence
      // here names the seat: two people share this screen, and a trigger's
      // controller is not always the player whose turn it is.
      return `${nameOf(state, decision.source)} triggered. ${asked} ${verb(
        'chooses',
        'choose',
      )} its targets now, before either player can respond.`;
    case 'pluralTargets':
      return `${asked} ${verb('chooses', 'choose')} another target, or finishes with ${String(decision.selected.length)} selected.`;
    case 'damageAllocation':
      return `${asked} ${verb('assigns', 'assign')} the next positive share of ${String(decision.total)} divided damage.`;
    case 'miracleReveal':
      return `${nameOf(state, decision.oid)} was the first card ${seatMention(
        asked,
      )} drew this turn, and may be revealed to cast it for its miracle cost.`;
    case 'optionalTrigger':
      return `${nameOf(state, decision.source)}'s triggered ability is resolving, and ${seatMention(
        asked,
      )} may decline it.`;
    case 'may':
      // `optionalTrigger`'s sibling sentence just above states the same shape
      // in the third person, and this one has to as well: `spellLine` already
      // puts the card's own printed "You may..." text on screen (exempt,
      // because it is what the card prints), so quoting the words here would
      // be the surface's own sentence borrowing that phrasing rather than
      // reporting it, and a hotseat table names a seat instead of saying
      // "you" no matter which sentence is speaking.
      return `${nameOf(state, decision.oid)} is optional, and ${seatMention(asked)} decides whether to resolve it.`;
    case 'unless': {
      // The price is stated here rather than on the buttons, for `mulligan`'s
      // reason: it is the whole of the decision, and a sentence that leaves it
      // out asks whether the player would like the spell to happen.
      const parts: string[] = [];
      const manaText = formatManaCost(decision.cost);
      if (manaText !== '{0}' || (decision.lifeCost === undefined && decision.discardCards === undefined)) {
        parts.push(`paying ${manaText}`);
      }
      if (decision.lifeCost !== undefined) parts.push(`paying ${String(decision.lifeCost)} life`);
      if (decision.discardCards !== undefined) {
        parts.push(
          decision.discardCards === 1
            ? 'discarding a card'
            : `discarding ${String(decision.discardCards)} cards`,
        );
      }
      return `${nameOf(state, decision.oid)} is aimed at ${seatMention(asked)}, who ${verb(
        'stops',
        'stop',
      )} it by ${parts.join(' and ')}.`;
    }
    case 'commanderReturn':
      return `${asked} ${verb('chooses', 'choose')} whether to move the commander to the command zone.`;
    case 'exertChoice':
      return `${asked} ${verb('chooses', 'choose')} whether to exert ${nameOf(state, decision.oid)} as it attacks.`;
    case 'legendRule':
      return `${asked} ${verb('controls', 'control')} ${String(
        decision.candidates.length,
      )} legendary permanents named ${decision.name}, and ${verb(
        'keeps',
        'keep',
      )} one. The rest go to their owners' graveyards.`;
    case 'scry':
      return `${asked} ${verb('orders', 'order')} ${String(decision.cards.length)} card${
        decision.cards.length === 1 ? '' : 's'
      } between the top and bottom of the library.`;
    case 'surveil':
      return `${asked} ${verb('chooses', 'choose')} which of ${String(decision.cards.length)} looked-at cards to put in the graveyard, then ${verb('orders', 'order')} the rest on top.`;
    case 'topLibraryOrder':
      return `${asked} ${verb('orders', 'order')} the looked-at cards.`;
    case 'topLibraryShuffle':
      return `${asked} ${verb('chooses', 'choose')} whether to shuffle before drawing.`;
    case 'topLibrarySelect':
      return decision.options.some(
        (option) => option.type === 'selectFromTopLibrary' && option.alsoChosen !== undefined,
      )
        ? `${asked} ${verb('chooses', 'choose')} two cards to take and ${verb('orders', 'order')} the rest.`
        : `${asked} ${verb('chooses', 'choose')} an eligible card and ${verb('orders', 'order')} the rest.`;
    case 'topLibraryPartition':
      return `${asked} ${verb('separates', 'separate')} the revealed cards into two piles.`;
    case 'topLibraryPile':
      return `${asked} ${verb('chooses', 'choose')} one pile for their hand.`;
    case 'searchLibrary': {
      // The cards themselves are on the buttons under it, and only this seat is
      // handed them (`seatState` strips the pending search from the other one).
      // Failing to find is stated only when the pending rule offers it. An
      // unrestricted one-card search must take a card from a nonempty library,
      // and claiming otherwise would put a button in the player's head that the
      // decision deliberately omits.
      //
      // The quota's restriction before the search's, because on a heterogeneous
      // search the quota is the question actually being asked right now and the
      // search's own filter is absent (`PendingSearch.filter`).
      const restriction = restrictionPhrase(
        state.pendingSearch?.activeFilterQuota?.filter ?? state.pendingSearch?.filter,
      );
      const searches = `${verb('searches', 'search')} the library${
        restriction === null ? '' : ` for ${restriction}`
      }`;
      if (state.pendingSearch?.optional === true && state.pendingSearch.accepted !== true) {
        return `${asked} may search the library${
          restriction === null ? '' : ` for ${restriction}`
        }. Declining searches nothing and does not shuffle the library.`;
      }
      return `${asked} ${searches}. ${String(decision.cards.length)} card${
        decision.cards.length === 1 ? '' : 's'
      } match${
        state.pendingSearch?.mayFail === true
          ? ', and finding nothing is allowed'
          : ', and one must be chosen'
      }. The library is shuffled ${state.pendingSearch?.mayFail === true ? 'either way' : 'afterwards'}.`;
    }
    case 'searchDestination': {
      const destination = state.pendingSearch?.destination;
      const one = typeof destination === 'string' ? null : destination?.one;
      const rest = typeof destination === 'string' ? null : destination?.rest;
      return `${asked} ${verb('chooses', 'choose')} one found card to put ${searchDestinationWords(
        one,
      )}; the rest go ${searchDestinationWords(rest)}.`;
    }
    case 'graveyardChoice': {
      // The search sentence above with both of its parenthetical facts
      // dropped, because neither is true here: a graveyard is public (CR
      // 400.2), so both seats are handed the same cards and nothing is
      // shuffled after. What survives is the count and the permission to take
      // none, which is the same missing-option problem the search has.
      //
      // The restriction replaces the bare noun rather than trailing the verb,
      // because "takes a creature card out of a graveyard" is how the clause is
      // printed and "takes a card out of a graveyard for a creature card" is
      // not English.
      const restriction = restrictionPhrase(state.pendingGraveyardChoice?.filter);
      return `${asked} ${verb('takes', 'take')} ${restriction ?? 'a card'} out of a graveyard. ${String(
        decision.cards.length,
      )} card${decision.cards.length === 1 ? '' : 's'} match, and taking none is allowed.`;
    }
    case 'revealedHandChoice': {
      if (decision.privatePlacement) {
        return `${asked} may put a card from their hand onto the battlefield.`;
      }
      const mayDecline = decision.options.some(
        (action) => action.type === 'chooseFromRevealedHand' && action.chosen === null,
      );
      return `${revealedHand(decision.owner)}, and ${asked} ${verb(
        'chooses',
        'choose',
      )} one of ${String(decision.cards.length)} eligible card${
        decision.cards.length === 1 ? '' : 's'
      }${mayDecline ? ', or chooses none' : ''}.`;
    }
    case 'soulbondPair':
      return `${asked} may pair this creature with one of ${String(decision.partners.length)} unpaired creature${decision.partners.length === 1 ? '' : 's'} they control, or decline.`;
    case 'battlefieldChoice':
      return `${asked} must choose one of ${String(decision.permanents.length)} matching permanent${decision.permanents.length === 1 ? '' : 's'} they control to return to its owner's hand.`;
    case 'populate':
      return `${asked} must choose one of ${String(decision.tokens.length)} creature token${decision.tokens.length === 1 ? '' : 's'} they control to copy.`;
    case 'handDiscard': {
      // The restriction, when the card prints one, in place of the bare noun:
      // "chooses a noncreature, nonland card" rather than "chooses 1 card"
      // (`mtg-7mrf`). Only the singular takes it, because `cardFilterPhrase` is
      // the singular noun phrase and a count in front of it would read as two
      // quantities; a filtered discard of more than one card is not printed in
      // this project and gets the count sentence it always had.
      const restriction = decision.count === 1 ? discardRestriction(state) : null;
      const cards = restriction ?? `${String(decision.count)} card${decision.count === 1 ? '' : 's'}`;
      // The reveal is stated in the second branch and not the first, because it
      // is what makes the second question askable: without CR 701.16a this seat
      // would be choosing out of a zone it cannot see. `seatState` hands the
      // cards to this seat alone, exactly as it does for a search.
      return decision.owner === decision.player
        ? `${asked} ${verb('discards', 'discard')} ${cards}.`
        : `${revealedHand(decision.owner)}, and ${asked} ${verb(
            'chooses',
            'choose',
          )} ${cards} for them to discard.`;
    }
    case 'permanentSacrifice':
      // No decline arm: the effect has already fixed how many of this filtered
      // group the seat must name. A wide sacrifice is asked one permanent at a
      // time so each click stays the same public action as the singular edict.
      return `${asked} ${verb('chooses', 'choose')} ${String(decision.remaining)} more permanent${decision.remaining === 1 ? '' : 's'} to sacrifice. ${String(decision.permanents.length)} legal permanent${decision.permanents.length === 1 ? '' : 's'} remain.`;
    case 'optionalSacrifice':
      return `${asked} may sacrifice a creature. If ${asked === 'You' ? 'you do' : 'they do'}, choose a creature or planeswalker to destroy when the ability triggers.`;
    case 'permanentPiles':
      return decision.next === null
        ? `${asked} ${verb('chooses', 'choose')} which of the two piles to sacrifice.`
        : `${asked} ${verb('separates', 'separate')} a player's permanents into two piles. ${String(decision.piles[0].length)} in the first, ${String(decision.piles[1].length)} in the second; one permanent is still to place.`;
    case 'permanentToKeep':
      return `${asked} ${verb('chooses', 'choose')} a permanent of type ${decision.cardType} to keep. Choices for all types are made before the rest are sacrificed; a permanent may be chosen for more than one type.`;
    case 'permanentUntap':
      return `${asked} may choose up to ${String(decision.remaining)} more permanent${decision.remaining === 1 ? '' : 's'} to untap, or finish now. ${String(decision.permanents.length)} legal permanent${decision.permanents.length === 1 ? '' : 's'} remain.`;
    case 'proliferate':
      return `${asked} may choose any number of permanents and players with counters, or finish now.`;
    case 'spellTargets':
      return `${asked} may keep or replace any legal subset of this spell's targets.`;
    case 'freeCast':
      if (state.pendingFreeCast?.jhoira !== undefined) {
        return `${asked} may cast one of the ${String(state.pendingFreeCast.jhoira.offers.length)} random ${state.pendingFreeCast.jhoira.kind} copies without paying its mana cost, or decline.`;
      }
      if (state.pendingFreeCast?.cascade !== undefined) {
        return `${asked} may cast ${nameOf(state, decision.oid)} without paying its mana cost. Put the remaining exiled cards on the bottom of the library in a random order.`;
      }
      if (state.pendingFreeCast?.rebound === true) {
        return `${asked} may cast ${nameOf(state, decision.oid)} from exile without paying its mana cost, or leave it in exile.`;
      }
      return decision.optional
        ? `${asked} may cast the transformed card without paying its mana cost, or leave it in exile.`
        : `${asked} ${verb('casts', 'cast')} the revealed card without paying its mana cost and chooses its targets and other required declarations now.`;
    case 'entryCopy':
      return `${asked} may have ${nameOf(state, decision.oid)} enter as a copy of a creature on the battlefield, or enter normally.`;
    case 'entryCounter':
      return `${asked} ${verb('chooses', 'choose')} a permanent to receive the counter as ${nameOf(state, decision.oid)} enters.`;
    case 'entryAura':
      return `${asked} ${verb('chooses', 'choose')} what ${nameOf(state, decision.oid)} enters attached to. This choice does not target.`;
    case 'triggerOrder':
      return `${asked} ${verb('chooses', 'choose')} which of ${String(decision.remaining.length)} triggered abilities goes on the stack next.`;
    case 'entryTimestampOrder':
      return `${asked} ${verb('chooses', 'choose')} which of ${String(decision.remaining.length)} simultaneous entrants receives the next timestamp.`;
    case 'entryCharacteristics':
      return `${asked} ${verb('chooses', 'choose')} one of ${String(decision.modes.length)} complete forms as ${nameOf(state, decision.oid)} enters.`;
    case 'entryOptionalCounter':
      return `${asked} may have ${nameOf(state, decision.oid)} enter with a +1/+1 counter on it.`;
    case 'entryPayLife':
      return decision.forcedTapped === true
        ? `${nameOf(state, decision.oid)} will enter tapped either way. ${asked} may still pay ${String(decision.life)} life as it enters.`
        : `${asked} may pay ${String(decision.life)} life as ${nameOf(state, decision.oid)} enters. Otherwise it enters tapped.`;
    case 'entryRevealSubtype':
      return `${asked} may reveal a ${decision.subtype} card from hand as ${nameOf(state, decision.oid)} enters. Otherwise it enters tapped.`;
    case 'entryLandSacrifice':
      return `${asked} may sacrifice two untapped lands they control to put ${nameOf(state, decision.oid)} onto the battlefield. Otherwise it goes to its owner's graveyard without entering.`;
    case 'entryCreatureType':
      return `${asked} ${verb('chooses', 'choose')} a creature type as ${nameOf(state, decision.oid)} enters.`;
    case 'entryBasicLandType':
      return `${asked} ${verb('chooses', 'choose')} a basic land type as ${nameOf(state, decision.oid)} enters.`;
    case 'entryPlayer':
      return `${asked} ${verb('chooses', 'choose')} a player as ${nameOf(state, decision.oid)} enters.`;
    case 'entryColors':
      return `${asked} ${verb('chooses', 'choose')} two colors as ${nameOf(state, decision.oid)} enters.`;
    case 'damagePrevention':
      return `${asked} ${verb('allocates', 'allocate')} ${String(decision.remaining)} damage of prevention among simultaneous sources.`;
  }
}

/** The two lines a button prints for one move, without the index that submits it. */
export interface ChoiceText {
  readonly label: string;
  readonly detail: string | null;
}

/**
 * What a move is called, for a move that has no place in the enumeration.
 *
 * Exported for the one caller that has an action and no index: a combat
 * declaration built out of clicks past the 512-option cap (`declare.ts`) is a
 * legal move the kernel never listed, and its confirm has to announce itself in
 * the same words the flat list would have given it. A second vocabulary for the
 * same move would be a second name for it on the same screen.
 */
export function choiceText(
  state: GameState,
  names: SeatNames,
  action: Action,
  artFor: PositionArt = null,
): ChoiceText {
  return { label: labelOf(state, names, action), detail: detailOf(state, action, artFor) };
}

/** The pending decision as a headline plus one clickable choice per legal option. */
export function buildPrompt(
  state: GameState,
  decision: Decision,
  names: SeatNames,
  artFor: PositionArt = null,
): PlayPrompt {
  const rawChoices = decision.options.map((action, index): PlayChoice => ({
    index,
    ...choiceText(state, names, action, artFor),
    kind: action.type,
    oids: oidsOf(state, action),
  }));
  let choices: readonly PlayChoice[] = rawChoices;
  let searchable: PromptSearch | null = null;
  if (decision.kind === 'entryCreatureType') {
    const tagged = decision.options.flatMap((action, index) =>
      action.type === 'chooseEntryCreatureType'
        ? [{ choice: rawChoices[index]!, creatureType: action.creatureType }]
        : [],
    );
    const { inPlay, inDeck } = collectDslCreatureTypes(state, decision.player);
    choices = orderCreatureTypeChoices(tagged, inPlay, inDeck);
    searchable = { label: 'Search creature types', placeholder: 'Search creature types…' };
  } else if (decision.kind === 'entryColors') {
    const tagged = decision.options.flatMap((action, index) =>
      action.type === 'chooseEntryColors' ? [{ choice: rawChoices[index]!, colors: action.colors }] : [],
    );
    const { inPlay, inDeck } = collectDslColors(state, decision.player);
    choices = orderEntryColorChoices(tagged, inPlay, inDeck);
    searchable = { label: 'Search colors', placeholder: 'Search colors…' };
  } else if (decision.kind === 'manaColor') {
    const tagged = decision.options.flatMap((action, index) =>
      action.type === 'chooseManaColor' ? [{ choice: rawChoices[index]!, color: action.color }] : [],
    );
    if (tagged.length === rawChoices.length && tagged.length > 1) {
      choices = orderManaColorChoices(tagged, state, decision.player);
    }
  }
  return {
    headline: headlineFor(state, decision),
    explain: explainFor(state, decision, names),
    choices,
    textInput:
      decision.kind === 'cardName'
        ? {
            kind: 'cardName',
            player: decision.player,
            label: decision.input.label,
            minLength: decision.input.minLength,
            maxLength: decision.input.maxLength,
            suggestions: visibleCardNameSuggestions(state, decision.player),
          }
        : null,
    ...(searchable === null ? {} : { searchable }),
    truncated: !decision.complete,
  };
}

/**
 * The hand cards at least one offered choice would play.
 *
 * What makes a hand card a button: `Hand` drops `onSelect` on every card
 * outside this set, so such a card stays as legible as any other and stops
 * being both a click target and a tab stop. Nothing is faded and nothing is
 * labeled, because not being pressable already says it. It is derived from the
 * enumeration rather than from a re-implementation of castability, so the hand
 * can never offer a card the kernel would refuse.
 */
export function playableFromHand(prompt: PlayPrompt): ReadonlySet<ObjectId> {
  const playable = new Set<ObjectId>();
  for (const choice of prompt.choices) {
    if (choice.kind !== 'playLand' && choice.kind !== 'castSpell') continue;
    for (const oid of choice.oids) playable.add(oid);
  }
  return playable;
}

/**
 * Every offered choice that acts on a given object, keyed by that object.
 *
 * What makes a card on the table clickable, and it is the rail's own list read
 * from the other end: `PlayChoice.oids` already names the objects a choice acts
 * on, so a click is a lookup. One entry plays on the spot; several open a picker
 * holding exactly those entries. Nothing here judges whether a move is legal or
 * worth offering, so a card can never be clickable for a move the kernel did not
 * enumerate, and no enumerated move loses the card it belongs to.
 *
 * An object appears once per choice however many of that choice's slots name it.
 * `orderBlockers` lists an attacker beside each of its blockers, and a picker
 * that offered one option twice would be a picker that had counted rather than
 * looked.
 *
 * `passPriority` and an empty `declareAttackers` name no object at all, so they
 * reach the player through the rail only. That is where they belong: neither one
 * is a move you make by pointing at something.
 */
export function choicesByObject(prompt: PlayPrompt): ReadonlyMap<ObjectId, readonly PlayChoice[]> {
  const byObject = new Map<ObjectId, PlayChoice[]>();
  for (const choice of prompt.choices) {
    for (const oid of new Set([...choice.oids, ...(choice.aimedAt ?? [])])) {
      const held = byObject.get(oid);
      if (held === undefined) byObject.set(oid, [choice]);
      else held.push(choice);
    }
  }
  return byObject;
}
