/**
 * A move with several choices, walked one choice at a time (`mtg-lab` stepwise
 * selection, 2026-11-29).
 *
 * # Why
 *
 * The kernel enumerates a move once per combination of its choices. An ability
 * (`{2}, {T}, Sacrifice a creature: Destroy target creature an opponent
 * controls.`) with three creatures to sacrifice and three to destroy is nine
 * options that agree for a hundred characters and differ in two names each, and
 * The playtester read them in the side panel as a wall of permutations. Every
 * product the enumeration takes has the same shape: a cost paid with a chosen
 * permanent or card, a second target slot, a member of an "up to two" group, a
 * mode, an X, the order cards go back on the library.
 *
 * So the choices are asked one at a time, in the order a player thinks of
 * them, and the board answers each one: the legal answers light, a click
 * records one, Back takes it back and Cancel drops the move. The last press is
 * a confirm.
 *
 * # Nothing here decides legality
 *
 * This is `./cast.ts`'s rule, widened from one cast to any enumerated move.
 * A plan holds the enumerated options of one family (one source's moves, or
 * one decision's), each read as an ordered list of *facets* — the choices it
 * announced. A pick narrows the live options to those that agree with it; the
 * next question is the first facet on which the live options still differ; its
 * candidates are the values those options actually carry. When one option is
 * left, the confirm submits its index, so the move reaching the kernel is the
 * enumerated action itself and a game played this way replays from its
 * integers like any other. When the facets run out with more than one option
 * still live (a damage division this module does not name, say), the stage
 * lists those options by their own labels rather than guessing, so no
 * enumerated move is ever unreachable.
 *
 * # Facet order
 *
 * The move first (which ability, which way of casting), then the mode and X,
 * then the costs that pick objects (sacrifice, discard, tap), then the targets
 * slot by slot, then anything residual. Costs before targets is the order
 * The playtester asked for — "click a creature to sacrifice, then click the target"
 * — and it is safe to differ from CR 601.2's announcement order here because
 * nothing reaches the kernel until the confirm: the order of the questions
 * changes which options are narrowed first and never which option is
 * submitted.
 *
 * `./cast.ts`'s staged cast is kept for the casts it already covers, because it
 * names the lands the payment will tap; this module covers every family it
 * refuses (sacrifice, discard, X, plural targets, alternative costs) and every
 * other source of a product.
 */
import {
  adventureFaceOf,
  effectsFor,
  formatManaCost,
  fusedSplitSpellFaceOf,
  isSplitRoom,
  modalBackFaceOf,
  modalLandFaceOf,
  renderAbility,
  renderEffect,
  splitRoomFaceOf,
  splitSpellFaceOf,
} from '@mtg/dsl';
import type { Ability, Card, Effect } from '@mtg/dsl';
import type { Action, Decision, GameState, ObjectId, Target } from '@mtg/kernel';
import {
  JHOIRA_AVATAR_NAME,
  MOMIR_AVATAR_NAME,
  copiableValuesOf,
  currentAbilityAt,
  jhoiraAvatarId,
  momirAvatarId,
  tryObject,
} from '@mtg/kernel';
import { describeTarget, nameOf } from './naming';
import type { SeatNames } from './position';
import { choiceText } from './prompt';

/** What the step strip calls the stage a facet belongs to. */
export type StepName = 'Ability' | 'Mode' | 'X' | 'Cost' | 'Targets' | 'Order' | 'Choice' | 'Confirm';

/**
 * A facet's arity. `one` is a single value (a target slot, a mode); `set` is an
 * unordered group built one member at a time (a sacrifice of two, "up to two
 * target creatures"); `sequence` is an ordered one (cards put back on top).
 */
export type FacetKind = 'one' | 'set' | 'sequence';

/** One value a facet can take, as the board and the panel read it. */
export interface StepMember {
  /** Identity for comparison; two spellings of one value share it. */
  readonly key: string;
  /** What the board lights for it, or null when it is not an object on the table. */
  readonly target: Target | null;
  readonly label: string;
  readonly face?: Card;
}

/** One question a family of options can be asked. */
export interface Facet {
  readonly id: string;
  readonly kind: FacetKind;
  readonly step: StepName;
  readonly explicit?: boolean;
  /** The question, in a sentence. */
  readonly ask: string;
  /** What a confirmed answer is called on the summary line. */
  readonly title: string;
  /** Position in the walk; lower is asked first. */
  readonly rank: number;
}

type FacetValue =
  | { readonly kind: 'one'; readonly member: StepMember }
  | { readonly kind: 'set' | 'sequence'; readonly members: readonly StepMember[] };

/** One enumerated option, read as the facets it announced. */
export interface StepOption {
  /** Index into `decision.options`; the only thing a confirm submits. */
  readonly index: number;
  readonly kind: Action['type'];
  readonly label: string;
  readonly detail: string | null;
  readonly values: ReadonlyMap<string, FacetValue>;
}

/** Everything a stepwise walk over one family needs, derived once per decision. */
export interface StepPlan {
  /** `obj:<oid>` for a source's moves, `decision:<type>` for a whole decision. */
  readonly family: string;
  /** The object the walk hangs off, or null for a decision-wide family. */
  readonly source: ObjectId | null;
  readonly title: string;
  /** The confirm button's words. */
  readonly verb: string;
  readonly facets: readonly Facet[];
  readonly options: readonly StepOption[];
  /**
   * Whether the options are a product: two or more questions vary within one
   * move, or one of them is a group. Only a product is folded into a launcher
   * in the side panel; one ability aimed N ways is already printed once over
   * its N aims by `./rail.ts`'s fold, which is the one-question walk in words.
   */
  readonly product: boolean;
}

/**
 * One answer. A member pick adds a value (or, for `one`, sets it); a `done`
 * pick closes a `set` or `sequence` facet at the members picked so far.
 */
export type StepPick =
  | { readonly facet: string; readonly kind: 'member'; readonly key: string }
  | { readonly facet: string; readonly kind: 'done' };

/** A question on screen. */
export interface StepAsk {
  readonly kind: 'ask';
  readonly steps: readonly StepName[];
  readonly step: StepName;
  readonly facet: Facet;
  readonly candidates: readonly StepMember[];
  /** Members already picked for this facet, in the order they were picked. */
  readonly chosen: readonly StepMember[];
  /** Whether the facet may be closed at `chosen` ("up to", or an exact count reached). */
  readonly canFinish: boolean;
  readonly targetCount?: { readonly min: number; readonly max: number };
  /** An exact, multi-card selection that stays editable up to confirmation. */
  readonly cardCount?: number;
  /** Answers already settled, one line each, for the summary under the question. */
  readonly summary: readonly string[];
}

export type StepStage =
  | StepAsk
  | {
      readonly kind: 'confirm';
      readonly steps: readonly StepName[];
      readonly option: StepOption;
      readonly summary: readonly string[];
    }
  | {
      /** The facets ran out with several options live; list them by their own labels. */
      readonly kind: 'choose';
      readonly steps: readonly StepName[];
      readonly options: readonly StepOption[];
      readonly summary: readonly string[];
    };

// ---------------------------------------------------------------------------
// Reading an action as facets
// ---------------------------------------------------------------------------

const RANK = {
  move: 0,
  mode: 10,
  x: 20,
  sacrifices: 30,
  discards: 31,
  taps: 32,
  convoke: 33,
  delve: 34,
  improvise: 35,
  targets: 40,
  allocations: 80,
  library: 90,
} as const;

function targetKey(target: Target | null): string {
  if (target === null) return 'none';
  return target.kind === 'player' ? `player:${String(target.player)}` : `${target.kind}:${target.oid}`;
}

function targetMember(state: GameState, names: SeatNames, target: Target | null): StepMember {
  return {
    key: targetKey(target),
    target,
    label: target === null ? 'No target' : describeTarget(state, names, target),
  };
}

/** A permanent on the table, lit for its own click. */
function permanentMember(state: GameState, names: SeatNames, oid: ObjectId): StepMember {
  return targetMember(state, names, { kind: 'permanent', oid });
}

/** A card off the battlefield (in a hand or library), named by its printed name. */
function cardMember(state: GameState, oid: ObjectId): StepMember {
  return { key: `card:${oid}`, target: { kind: 'card', oid }, label: nameOf(state, oid) };
}

function plainMember(key: string, label: string): StepMember {
  return { key, target: null, label };
}

/**
 * The noun for a group of objects, so a sacrifice reads "Choose a creature to
 * sacrifice" when every candidate is a creature. A mixed group is a permanent.
 */
function nounFor(state: GameState, oids: readonly ObjectId[], fallback: string): string {
  const kinds = new Set(oids.map((oid) => tryObject(state, oid)?.card.kind ?? 'unknown'));
  const only = kinds.size === 1 ? [...kinds][0] : undefined;
  return only === 'creature' || only === 'artifact' || only === 'land' || only === 'enchantment'
    ? only
    : fallback;
}

function countWords(count: number, noun: string): string {
  if (count === 1) return `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`;
  return `${String(count)} ${noun}s`;
}

/** The ability an activation pays for, and the effect list its targets are parallel to. */
function abilityOf(
  state: GameState,
  action: Extract<Action, { type: 'activateAbility' }>,
): { readonly ability: Ability; readonly name: string; readonly effects: readonly Effect[] } | null {
  if (tryObject(state, action.oid) === undefined) return null;
  const ability = currentAbilityAt(state, action.oid, action.abilityIndex);
  if (ability === undefined) return null;
  const name = copiableValuesOf(state, action.oid).name;
  const effects: readonly Effect[] =
    'effects' in ability && Array.isArray(ability.effects) ? (ability.effects as readonly Effect[]) : [];
  return { ability, name, effects };
}

function sentence(effects: readonly Effect[], slot: number, name: string): string | null {
  const effect = effects[slot];
  if (effect === undefined) return null;
  try {
    return renderEffect(effect, name);
  } catch {
    return null;
  }
}

interface Read {
  readonly facet: Facet;
  readonly value: FacetValue;
}

function one(facet: Omit<Facet, 'kind'>, member: StepMember): Read {
  return { facet: { ...facet, kind: 'one' }, value: { kind: 'one', member } };
}

function group(facet: Omit<Facet, 'kind'>, kind: 'set' | 'sequence', members: readonly StepMember[]): Read {
  return { facet: { ...facet, kind }, value: { kind, members } };
}

/** The target slots an action announces: single slots and plural groups. */
function targetReads(
  state: GameState,
  names: SeatNames,
  targets: readonly (Target | null)[],
  multiTargets: Readonly<Record<number, readonly Target[]>> | undefined,
  allocations: Readonly<Record<number, readonly number[]>> | undefined,
  ask: (slot: number) => string | null,
): readonly Read[] {
  const reads: Read[] = [];
  const plural = new Set(Object.keys(multiTargets ?? {}).map(Number));
  for (const [slot, target] of targets.entries()) {
    if (plural.has(slot)) continue;
    const said = ask(slot);
    reads.push(
      one(
        {
          id: `target:${String(slot)}`,
          step: 'Targets',
          ask: said === null ? 'Choose a target' : `Choose a target — ${said}`,
          title: 'Target',
          rank: RANK.targets + slot,
        },
        targetMember(state, names, target),
      ),
    );
  }
  for (const [raw, members] of Object.entries(multiTargets ?? {})) {
    const slot = Number(raw);
    const said = ask(slot);
    reads.push(
      group(
        {
          id: `target:${String(slot)}`,
          step: 'Targets',
          ask: said === null ? 'Choose targets' : `Choose targets — ${said}`,
          title: 'Targets',
          rank: RANK.targets + slot,
        },
        'set',
        members.map((target) => targetMember(state, names, target)),
      ),
    );
  }
  if (allocations !== undefined && Object.keys(allocations).length > 0) {
    const text = Object.entries(allocations)
      .map(([raw, shares]) => {
        const members = multiTargets?.[Number(raw)] ?? [];
        return shares
          .map((share, at) => {
            const target = members[at];
            return `${String(share)} to ${target === undefined ? '?' : describeTarget(state, names, target)}`;
          })
          .join(', ');
      })
      .join('; ');
    reads.push(
      one(
        {
          id: 'allocations',
          step: 'Targets',
          ask: 'Divide it among the targets',
          title: 'Division',
          rank: RANK.allocations,
        },
        plainMember(`alloc:${JSON.stringify(allocations)}`, text),
      ),
    );
  }
  return reads;
}

function costReads(
  state: GameState,
  names: SeatNames,
  action: {
    readonly sacrifices?: readonly ObjectId[] | undefined;
    readonly discards?: readonly ObjectId[] | undefined;
    readonly taps?: readonly ObjectId[] | undefined;
  },
): readonly Read[] {
  const reads: Read[] = [];
  const sacrifices = action.sacrifices ?? [];
  if (action.sacrifices !== undefined) {
    const noun = nounFor(state, sacrifices, 'permanent');
    reads.push(
      group(
        {
          id: 'sacrifices',
          step: 'Cost',
          ask: `Choose ${countWords(Math.max(1, sacrifices.length), noun)} to sacrifice`,
          title: 'Sacrifice',
          rank: RANK.sacrifices,
        },
        'set',
        sacrifices.map((oid) => permanentMember(state, names, oid)),
      ),
    );
  }
  if (action.discards !== undefined) {
    const count = Math.max(1, action.discards.length);
    reads.push(
      group(
        {
          id: 'discards',
          step: 'Cost',
          ask: `Choose ${countWords(count, 'card')} to discard`,
          title: 'Discard',
          rank: RANK.discards,
        },
        'set',
        action.discards.map((oid) => cardMember(state, oid)),
      ),
    );
  }
  if (action.taps !== undefined) {
    const noun = nounFor(state, action.taps, 'permanent');
    reads.push(
      group(
        {
          id: 'taps',
          step: 'Cost',
          ask: `Choose ${countWords(Math.max(1, action.taps.length), `untapped ${noun}`)} to tap`,
          title: 'Tap',
          rank: RANK.taps,
        },
        'set',
        action.taps.map((oid) => permanentMember(state, names, oid)),
      ),
    );
  }
  return reads;
}

function xRead(x: number | undefined, explicit = false): readonly Read[] {
  if (x === undefined) return [];
  return [
    one(
      { id: 'x', step: 'X', ask: 'Choose a value for X', title: 'X', rank: RANK.x, explicit },
      plainMember(`x:${String(x)}`, `X = ${String(x)}`),
    ),
  ];
}

function moveRead(key: string, label: string, face?: Card): Read {
  return one(
    { id: 'move', step: 'Ability', ask: 'Choose an action', title: 'Move', rank: RANK.move },
    { ...plainMember(`move:${key}`, label), ...(face === undefined ? {} : { face }) },
  );
}

/**
 * The facets one enumerated action announces, or null for an action type this
 * walk does not read (it stays a flat choice).
 */
function readAction(
  state: GameState,
  names: SeatNames,
  action: Action,
  label: string,
): readonly Read[] | null {
  switch (action.type) {
    case 'activateAbility': {
      const found = abilityOf(state, action);
      const name = found?.name ?? nameOf(state, action.oid);
      const lines = found === null ? [] : renderAbilitySafe(found.ability, name).split('\n');
      const printed = lines.join(' ');
      const modeEffects =
        action.mode !== undefined && found !== null && 'modes' in found.ability
          ? ((found.ability as { readonly modes?: readonly { readonly effects: readonly Effect[] }[] })
              .modes?.[action.mode]?.effects ?? null)
          : null;
      const effects = modeEffects ?? found?.effects ?? [];
      return [
        moveRead(
          `ability:${String(action.abilityIndex)}`,
          printed.length === 0 ? label : `Activate ${printed}`,
        ),
        ...(action.mode === undefined
          ? []
          : [
              one(
                { id: 'mode', step: 'Mode', ask: 'Choose a mode', title: 'Mode', rank: RANK.mode },
                plainMember(
                  `mode:${String(action.mode)}`,
                  lines[action.mode + 1] ?? `Mode ${String(action.mode + 1)}`,
                ),
              ),
            ]),
        ...xRead(action.x),
        ...costReads(state, names, action),
        ...targetReads(state, names, action.targets, action.multiTargets, action.damageAllocations, (slot) =>
          sentence(effects, slot, name),
        ),
      ];
    }
    case 'castSpell':
    case 'beginCastSpell': {
      const card = tryObject(state, action.oid)?.card;
      const splitFace =
        action.splitFace === 'both'
          ? card === undefined
            ? null
            : fusedSplitSpellFaceOf(card)
          : action.splitFace !== undefined && card !== undefined
            ? isSplitRoom(card)
              ? splitRoomFaceOf(card, action.splitFace)
              : splitSpellFaceOf(card, action.splitFace)
            : null;
      const routeFace =
        card === undefined
          ? undefined
          : action.adventure === true
            ? (adventureFaceOf(card) ?? undefined)
            : action.modalBack === true
              ? (modalBackFaceOf(card) ?? undefined)
              : splitFace !== null
                ? splitFace
                : ('adventure' in card && card.adventure !== undefined) ||
                    ('modalBackFace' in card && card.modalBackFace !== undefined)
                  ? card
                  : undefined;
      const route = [
        action.type,
        action.castingCost ?? '',
        action.adventure === true ? 'adventure' : '',
        action.modalBack === true ? 'modalBack' : '',
        action.splitFace === undefined ? '' : `face${String(action.splitFace)}`,
        action.type === 'castSpell' && action.buyback === true ? 'buyback' : '',
        action.type === 'castSpell' && action.kicked !== undefined ? `kicked${String(action.kicked)}` : '',
        action.type === 'castSpell' && action.replicate !== undefined ? `rep${String(action.replicate)}` : '',
        action.type === 'castSpell' && action.lifePaid !== undefined && action.lifePaid.length > 0
          ? `life:${action.lifePaid.join('')}`
          : '',
      ].join('|');
      // The move's own words without what it is aimed at: the label up to the
      // target arrow, which `prompt.ts` puts between the act and the aim. The
      // route is only asked when two routes are on offer (an Adventure, a split
      // face, Overload), and then the label's route words are the answer.
      const act = (label.split(' → ')[0] ?? label).replace(/ \(X=\d+\)$/, '');
      return [
        moveRead(route, act, routeFace),
        ...(action.mode === undefined
          ? []
          : [
              one(
                { id: 'mode', step: 'Mode', ask: 'Choose a mode', title: 'Mode', rank: RANK.mode },
                plainMember(`mode:${String(action.mode)}`, spellModeLabel(state, action.oid, action.mode)),
              ),
            ]),
        ...xRead(action.x),
        ...costReads(state, names, action),
        ...(action.type === 'castSpell' && action.convoke !== undefined
          ? [
              group(
                {
                  id: 'convoke',
                  step: 'Cost',
                  ask: 'Choose creatures to convoke with',
                  title: 'Convoke',
                  rank: RANK.convoke,
                },
                'set',
                action.convoke.map(({ oid, pip }) => ({
                  ...permanentMember(state, names, oid),
                  key: `convoke:${oid}:${pip}`,
                  label: `${permanentMember(state, names, oid).label}: pay {${pip === 'generic' ? '1' : pip}}`,
                })),
              ),
            ]
          : []),
        ...(action.type === 'castSpell' && action.delve !== undefined
          ? [
              group(
                {
                  id: 'delve',
                  step: 'Cost',
                  ask: 'Choose cards to exile from your graveyard',
                  title: 'Delve',
                  rank: RANK.delve,
                },
                'set',
                action.delve.map((oid) => cardMember(state, oid)),
              ),
            ]
          : []),
        ...(action.type === 'castSpell' && action.improvise !== undefined
          ? [
              group(
                {
                  id: 'improvise',
                  step: 'Cost',
                  ask: 'Choose artifacts to tap for improvise',
                  title: 'Improvise',
                  rank: RANK.improvise,
                },
                'set',
                action.improvise.map((oid) => cardMember(state, oid)),
              ),
            ]
          : []),
        ...targetReads(
          state,
          names,
          action.targets,
          action.type === 'castSpell' ? action.multiTargets : undefined,
          action.type === 'castSpell' ? action.damageAllocations : undefined,
          () => null,
        ),
      ];
    }
    case 'playLand': {
      const card = tryObject(state, action.oid)?.card;
      const back = card === undefined ? null : modalLandFaceOf(card);
      return [
        moveRead(
          `playLand|${action.modalLand === true ? 'modal' : ''}`,
          label,
          back === null ? undefined : action.modalLand === true ? back : card,
        ),
      ];
    }
    case 'activateMomir':
      return [
        ...xRead(action.x, true),
        one(
          {
            id: 'discard',
            step: 'Cost',
            ask: 'Choose a card in your hand to discard',
            title: 'Discard',
            rank: RANK.discards,
            explicit: true,
          },
          cardMember(state, action.discard),
        ),
      ];
    case 'activateJhoira':
      return [
        one(
          {
            id: 'jhoiraKind',
            step: 'Choice',
            ask: 'Choose Instant or Sorcery for Jhoira ({3}, discard a card)',
            title: 'Type',
            rank: RANK.mode,
            explicit: true,
          },
          plainMember(action.kind, action.kind === 'instant' ? '3 random Instants' : '3 random Sorceries'),
        ),
        one(
          {
            id: 'discard',
            step: 'Cost',
            ask: 'Choose a card in your hand to discard',
            title: 'Discard',
            rank: RANK.discards,
            explicit: true,
          },
          cardMember(state, action.discard),
        ),
      ];
    case 'chooseEntryLandSacrifice':
      return [
        one(
          {
            id: 'entryPayment',
            step: 'Choice',
            ask: 'Choose entry payment',
            title: 'Entry',
            rank: RANK.mode,
          },
          plainMember(
            action.sacrifices === null ? 'decline' : 'pay',
            action.sacrifices === null ? label : 'Sacrifice two untapped lands',
          ),
        ),
        ...(action.sacrifices === null ? [] : costReads(state, names, { sacrifices: action.sacrifices })),
      ];
    case 'activateManaAbility': {
      const { taps, sacrifices, ...mana } = action;
      return [
        moveRead(
          `mana|${String(action.abilityIndex ?? '')}|${action.color}|${String(action.amount ?? '')}`,
          choiceText(state, names, mana).label,
        ),
        ...costReads(state, names, { taps, sacrifices }),
      ];
    }
    case 'chooseTriggerTargets':
      return targetReads(
        state,
        names,
        action.targets,
        action.multiTargets,
        action.damageAllocations,
        () => null,
      );
    case 'scry':
    case 'surveil': {
      const rest = action.type === 'scry' ? action.bottom : action.graveyard;
      const where = action.type === 'scry' ? 'on the bottom' : 'into your graveyard';
      return [
        group(
          {
            id: 'top',
            step: 'Order',
            ask: 'Choose the cards to keep on top, top card first',
            title: 'On top',
            rank: RANK.library,
          },
          'sequence',
          action.top.map((oid) => cardMember(state, oid)),
        ),
        group(
          {
            id: 'rest',
            step: 'Order',
            ask: `Choose the order of the cards going ${where}`,
            title: action.type === 'scry' ? 'On the bottom' : 'Into the graveyard',
            rank: RANK.library + 1,
          },
          'sequence',
          rest.map((oid) => cardMember(state, oid)),
        ),
      ];
    }
    case 'orderTopLibrary':
      return [
        group(
          {
            id: 'top',
            step: 'Order',
            ask: 'Choose the order to put them back, top card first',
            title: 'Order',
            rank: RANK.library,
          },
          'sequence',
          action.cards.map((oid) => cardMember(state, oid)),
        ),
      ];
    case 'selectFromTopLibrary':
      return [
        action.chosen !== null && action.alsoChosen !== undefined
          ? group(
              {
                id: 'chosen',
                step: 'Choice',
                ask: 'Choose two cards to take',
                title: 'Take',
                rank: RANK.library,
              },
              'set',
              [action.chosen, ...action.alsoChosen].map((oid) => cardMember(state, oid)),
            )
          : one(
              {
                id: 'chosen',
                step: 'Choice',
                ask: 'Choose a card to take',
                title: 'Take',
                rank: RANK.library,
              },
              action.chosen === null
                ? plainMember('take:none', 'Take nothing')
                : cardMember(state, action.chosen),
            ),
        group(
          {
            id: 'rest',
            step: 'Order',
            ask: 'Choose the order of the rest, first card first',
            title: 'The rest',
            rank: RANK.library + 1,
          },
          'sequence',
          action.rest.map((oid) => cardMember(state, oid)),
        ),
      ];
    case 'separateTopLibraryPiles':
      return [
        group(
          {
            id: 'first',
            step: 'Choice',
            ask: 'Choose the cards for pile 1',
            title: 'Pile 1',
            rank: RANK.library,
          },
          'set',
          action.first.map((oid) => cardMember(state, oid)),
        ),
      ];
    case 'searchLibrary':
      if (action.answer !== undefined) return null;
      return [
        one(
          {
            id: 'found',
            step: 'Choice',
            ask: 'Choose a card from your library',
            title: 'Found',
            rank: RANK.library,
          },
          action.found === null ? plainMember('find:none', 'Find nothing') : cardMember(state, action.found),
        ),
      ];
    case 'chooseSearchDestination':
      return [
        one(
          {
            id: 'one',
            step: 'Choice',
            ask: 'Choose a found card',
            title: 'Chosen',
            rank: RANK.library,
          },
          cardMember(state, action.one),
        ),
      ];
    case 'chooseFromGraveyard':
      return [
        one(
          {
            id: 'chosen',
            step: 'Choice',
            ask: 'Choose a card from a graveyard',
            title: 'Chosen',
            rank: RANK.library,
          },
          action.chosen === null
            ? plainMember('choose:none', 'Take nothing')
            : cardMember(state, action.chosen),
        ),
      ];
    case 'chooseFromRevealedHand':
      return [
        one(
          {
            id: 'chosen',
            step: 'Choice',
            ask: 'Choose a card from the revealed hand',
            title: 'Chosen',
            rank: RANK.library,
          },
          action.chosen === null
            ? plainMember('choose:none', 'Choose no card')
            : cardMember(state, action.chosen),
        ),
      ];
    case 'chooseNamedZoneExile':
      return [
        one(
          {
            id: 'exile',
            step: 'Choice',
            ask: 'Choose a card to exile',
            title: 'Exile',
            rank: RANK.library,
          },
          action.oid === null
            ? plainMember('exile:done', 'Finish choosing cards')
            : cardMember(state, action.oid),
        ),
      ];
    default:
      return null;
  }
}

/** The printed line, as the card face prints it; empty when it cannot be rendered. */
function renderAbilitySafe(ability: Ability, name: string): string {
  try {
    return renderAbility(ability, name);
  } catch {
    return '';
  }
}

/** A modal spell's mode, in its own printed sentences. */
function spellModeLabel(state: GameState, oid: ObjectId, mode: number): string {
  const card = tryObject(state, oid)?.card;
  if (card === undefined || card.kind === 'land') return `Mode ${String(mode + 1)}`;
  try {
    const sentences = effectsFor(card, mode).map((effect) => renderEffect(effect, card.name));
    const text = sentences.length === 0 ? `Mode ${String(mode + 1)}` : sentences.join(' ');
    if (
      (card.kind === 'instant' || card.kind === 'sorcery') &&
      card.entwine !== undefined &&
      card.modes !== undefined &&
      mode === card.modes.length
    ) {
      const costText =
        card.entwine.cost === undefined ? 'sacrifice lands' : formatManaCost(card.entwine.cost);
      return `Entwine (${costText}): ${text}`;
    }
    return text;
  } catch {
    return `Mode ${String(mode + 1)}`;
  }
}

/** Which family an action belongs to, or null when it is never walked. */
function familyOf(action: Action): { readonly family: string; readonly source: ObjectId | null } | null {
  switch (action.type) {
    case 'activateAbility':
    case 'castSpell':
    case 'beginCastSpell':
    case 'playLand':
    case 'activateManaAbility':
      return { family: `obj:${action.oid}`, source: action.oid };
    case 'activateMomir': {
      const source = momirAvatarId(action.player);
      return { family: `obj:${source}`, source };
    }
    case 'activateJhoira': {
      const source = jhoiraAvatarId(action.player);
      return { family: `obj:${source}`, source };
    }
    case 'chooseTriggerTargets':
      return { family: `trigger:${action.oid}`, source: null };
    case 'scry':
    case 'surveil':
    case 'orderTopLibrary':
    case 'selectFromTopLibrary':
    case 'separateTopLibraryPiles':
    case 'chooseSearchDestination':
    case 'chooseFromGraveyard':
    case 'chooseFromRevealedHand':
    case 'chooseNamedZoneExile':
    case 'chooseEntryLandSacrifice':
      return { family: `decision:${action.type}`, source: null };
    case 'searchLibrary':
      return action.answer === undefined ? { family: `decision:${action.type}`, source: null } : null;
    default:
      return null;
  }
}

/**
 * Whether a family needs a staged picker for its moves, costs or targets.
 */
function hasChoices(options: readonly StepOption[]): boolean {
  return (
    varying(options) > 0 ||
    (options.length > 1 &&
      options.some((option) => {
        const move = option.values.get('move');
        return move?.kind === 'one' && (move.member.face !== undefined || option.kind === 'activateAbility');
      }))
  );
}

/**
 * The most questions that vary among options that are the same move, counting
 * a varying group ("up to two", a sacrifice of several) as two, since each
 * member is its own press.
 */
function varying(options: readonly StepOption[]): number {
  const byMove = new Map<string, StepOption[]>();
  for (const option of options) {
    const move = valueKey(option.values.get('move'));
    byMove.set(move, [...(byMove.get(move) ?? []), option]);
  }
  let most = 0;
  for (const same of byMove.values()) {
    if (same.length < 2) continue;
    let count = 0;
    const ids = new Set(same.flatMap((option) => [...option.values.keys()]));
    for (const id of ids) {
      if (id === 'move') continue;
      if (new Set(same.map((option) => valueKey(option.values.get(id)))).size < 2) continue;
      const grouped = same.some((option) => {
        const value = option.values.get(id);
        return value !== undefined && value.kind !== 'one' && value.members.length > 1;
      });
      count += grouped ? 2 : 1;
    }
    most = Math.max(most, count);
  }
  return most;
}

function valueKey(value: FacetValue | undefined): string {
  if (value === undefined) return 'absent';
  if (value.kind === 'one') return value.member.key;
  const keys = value.members.map((member) => member.key);
  return value.kind === 'set' ? [...keys].sort().join(',') : keys.join(',');
}

/**
 * Every family in the decision that is worth walking, keyed by family.
 *
 * A family is walked when it has at least two options and they differ on a
 * choice other than which move they are; a source whose options differ only in
 * the move (two abilities, nothing else to choose) keeps the ordinary picker,
 * where one press plays one move. `exclude` is the set of sources a staged
 * cast already owns.
 */
export function stepPlansFor(
  state: GameState,
  decision: Decision,
  names: SeatNames,
  exclude: ReadonlySet<string> = new Set(),
): ReadonlyMap<string, StepPlan> {
  const byFamily = new Map<
    string,
    { source: ObjectId | null; options: StepOption[]; facets: Map<string, Facet> }
  >();
  for (const [index, action] of decision.options.entries()) {
    const family = familyOf(action);
    if (family === null) continue;
    if (family.source !== null && exclude.has(family.source)) continue;
    const text = choiceText(state, names, action);
    const reads = readAction(state, names, action, text.label);
    if (reads === null) continue;
    let held = byFamily.get(family.family);
    if (held === undefined) {
      held = { source: family.source, options: [], facets: new Map() };
      byFamily.set(family.family, held);
    }
    for (const read of reads) if (!held.facets.has(read.facet.id)) held.facets.set(read.facet.id, read.facet);
    held.options.push({
      index,
      kind: action.type,
      label: text.label,
      detail: text.detail,
      values: new Map(reads.map((read) => [read.facet.id, read.value])),
    });
  }
  const plans = new Map<string, StepPlan>();
  for (const [family, held] of byFamily) {
    const momir = held.options[0]?.kind === 'activateMomir';
    const jhoira = held.options[0]?.kind === 'activateJhoira';
    const cardDecision =
      held.source === null &&
      held.options.some((option) =>
        [...option.values.values()].some(
          (value) => value.kind === 'one' && value.member.target?.kind === 'card',
        ),
      );
    if (!momir && !jhoira && !cardDecision && (held.options.length < 2 || !hasChoices(held.options)))
      continue;
    const name = momir
      ? MOMIR_AVATAR_NAME
      : jhoira
        ? JHOIRA_AVATAR_NAME
        : held.source === null
          ? null
          : nameOf(state, held.source);
    plans.set(family, {
      family,
      source: held.source,
      title: name ?? titleOf(decision),
      verb: verbOf(decision, held.options, name),
      facets: [...held.facets.values()].sort((a, b) => a.rank - b.rank),
      options: held.options,
      product: varying(held.options) > 1,
    });
  }
  return plans;
}

function titleOf(decision: Decision): string {
  const first = decision.options.find((action) => familyOf(action) !== null);
  switch (first?.type) {
    case 'chooseTriggerTargets':
      return 'Choose targets';
    case 'scry':
      return 'Scry';
    case 'surveil':
      return 'Surveil';
    case 'chooseEntryLandSacrifice':
      return 'Choose entry payment';
    case 'orderTopLibrary':
    case 'selectFromTopLibrary':
    case 'separateTopLibraryPiles':
      return 'Top of library';
    case 'searchLibrary':
      return 'Search library';
    case 'chooseSearchDestination':
      return 'Choose card destination';
    case 'chooseFromGraveyard':
      return 'Choose from graveyard';
    case 'chooseFromRevealedHand':
      return 'Revealed hand';
    case 'chooseNamedZoneExile':
      return 'Choose cards to exile';
    default:
      return 'Choose';
  }
}

function verbOf(decision: Decision, options: readonly StepOption[], name: string | null): string {
  const action = decision.options[options[0]?.index ?? -1];
  switch (action?.type) {
    case 'activateAbility':
      return `Activate ${name ?? 'ability'}`;
    case 'castSpell':
    case 'beginCastSpell':
      return `Cast ${name ?? 'spell'}`;
    case 'playLand':
      return `Play ${name ?? 'land'}`;
    default:
      return 'Confirm';
  }
}

// ---------------------------------------------------------------------------
// Walking a plan
// ---------------------------------------------------------------------------

function membersOf(value: FacetValue | undefined): readonly StepMember[] {
  if (value === undefined) return [];
  return value.kind === 'one' ? [value.member] : value.members;
}

/** Whether one option agrees with every pick, read facet by facet. */
function agrees(option: StepOption, facets: ReadonlyMap<string, Facet>, picks: readonly StepPick[]): boolean {
  const position = new Map<string, number>();
  for (const pick of picks) {
    const facet = facets.get(pick.facet);
    if (facet === undefined) return false;
    const members = membersOf(option.values.get(pick.facet));
    const at = position.get(pick.facet) ?? 0;
    if (pick.kind === 'done') {
      if (members.length !== at) return false;
      continue;
    }
    position.set(pick.facet, at + 1);
    if (facet.kind === 'one') {
      if ((members[0]?.key ?? 'absent') !== pick.key) return false;
    } else if (facet.kind === 'set') {
      if (!members.some((member) => member.key === pick.key)) return false;
    } else if (members[at]?.key !== pick.key) {
      return false;
    }
  }
  return true;
}

/** The options still consistent with every pick. */
export function liveOptions(plan: StepPlan, picks: readonly StepPick[]): readonly StepOption[] {
  const facets = new Map(plan.facets.map((facet) => [facet.id, facet]));
  return plan.options.filter((option) => agrees(option, facets, picks));
}

function distinct(members: readonly StepMember[]): readonly StepMember[] {
  const seen = new Map<string, StepMember>();
  for (const member of members) if (!seen.has(member.key)) seen.set(member.key, member);
  return [...seen.values()];
}

/** The summary line for one facet's settled value. */
function summaryLine(facet: Facet, option: StepOption): string | null {
  if (facet.id === 'move') return null;
  const members = membersOf(option.values.get(facet.id)).filter(
    (member) => facet.kind !== 'one' || member.key !== 'none',
  );
  if (members.length === 0) return null;
  return `${facet.title}: ${members.map((member) => member.label).join(', ')}`;
}

function stepsOf(plan: StepPlan, live: readonly StepOption[]): readonly StepName[] {
  const steps: StepName[] = [];
  for (const facet of plan.facets) {
    const keys = new Set(live.map((option) => valueKey(option.values.get(facet.id))));
    if (keys.size < 2 && !facet.explicit && !steps.includes(facet.step)) {
      // A facet with one value is never asked, but it is part of what the move
      // is, so the strip still names its stage when any facet of that stage was
      // a real question in the plan as a whole.
      const anywhere = new Set(plan.options.map((option) => valueKey(option.values.get(facet.id))));
      if (anywhere.size < 2) continue;
    }
    if (!steps.includes(facet.step)) steps.push(facet.step);
  }
  steps.push('Confirm');
  return steps;
}

/**
 * What to ask next, or null when the picks name no enumerated option (a stale
 * walk carried into a different position; `./cast.ts`'s `castStage` argues the
 * same guard).
 */
export function stepStage(plan: StepPlan, picks: readonly StepPick[]): StepStage | null {
  const live = liveOptions(plan, picks);
  const first = live[0];
  if (first === undefined) return null;
  const steps = stepsOf(plan, live);
  const summary: string[] = [];
  for (const facet of plan.facets) {
    const facetPicks = picks.filter((pick) => pick.facet === facet.id);
    const done = facetPicks.some((pick) => pick.kind === 'done');
    const chosenKeys = facetPicks.flatMap((pick) => (pick.kind === 'member' ? [pick.key] : []));
    const values = live.map((option) => option.values.get(facet.id));
    const settled = new Set(values.map(valueKey)).size < 2;
    if (facet.kind === 'one') {
      if (chosenKeys.length > 0 || (settled && !facet.explicit)) {
        const line = summaryLine(facet, first);
        if (line !== null) summary.push(line);
        continue;
      }
      return {
        kind: 'ask',
        steps,
        step: facet.step,
        facet,
        candidates: distinct(values.flatMap(membersOf)),
        chosen: [],
        canFinish: false,
        summary,
      };
    }
    // Don't silently add the last remaining target after an explicit board pick.
    const lengths = values.map((value) => membersOf(value).length);
    const max = Math.max(...lengths);
    const targetCount = facet.step === 'Targets' ? { min: Math.min(...lengths), max } : undefined;
    const pickingTargets = targetCount !== undefined && chosenKeys.length > 0 && chosenKeys.length < max;
    // Only explicitly chosen groups stay open when just one combination remains.
    // That combination must not silently add a card or prevent deselection.
    const exactCards =
      facet.kind === 'set' &&
      max > 1 &&
      (chosenKeys.length === 0
        ? live
        : liveOptions(
            plan,
            picks.filter((pick) => pick.facet !== facet.id),
          )
      ).every((option) => {
        const members = membersOf(option.values.get(facet.id));
        return (
          members.length === max &&
          members.every(({ target }) => target?.kind === 'card' || target?.kind === 'permanent')
        );
      });
    if (done || (settled && !pickingTargets && !(exactCards && chosenKeys.length > 0))) {
      const line = summaryLine(facet, first);
      if (line !== null) summary.push(line);
      continue;
    }
    const chosen = chosenKeys.flatMap((key) => {
      const found = values.flatMap(membersOf).find((member) => member.key === key);
      return found === undefined ? [] : [found];
    });
    const candidates =
      facet.kind === 'set'
        ? distinct(values.flatMap(membersOf).filter((member) => !chosenKeys.includes(member.key)))
        : distinct(values.flatMap((value) => membersOf(value).slice(chosen.length, chosen.length + 1)));
    const canFinish = values.some((value) => membersOf(value).length === chosen.length);
    return {
      kind: 'ask',
      steps,
      step: facet.step,
      facet,
      candidates,
      chosen,
      canFinish,
      summary,
      ...(targetCount === undefined ? {} : { targetCount }),
      ...(exactCards ? { cardCount: max } : {}),
    };
  }
  if (live.length === 1) return { kind: 'confirm', steps, option: first, summary };
  return { kind: 'choose', steps, options: live, summary };
}

/**
 * A pick from the board: the member of the open question whose target names
 * this key, or null when the key is not one of its answers. For a `set` facet
 * a member already chosen is returned too, so a second press can take it back.
 */
export function memberFor(stage: StepAsk, matches: (target: Target) => boolean): StepMember | null {
  const all = [...stage.candidates, ...(stage.facet.kind === 'set' ? stage.chosen : [])];
  return all.find((member) => member.target !== null && matches(member.target)) ?? null;
}

/**
 * The picks after pressing a member: a new member is added; for a `set` facet,
 * pressing a member already chosen removes it (a toggle, the gesture a board
 * click on a selected card reads as).
 */
export function withMember(
  picks: readonly StepPick[],
  stage: StepAsk,
  member: StepMember,
): readonly StepPick[] {
  const facet = stage.facet.id;
  const already = picks.some(
    (pick) => pick.facet === facet && pick.kind === 'member' && pick.key === member.key,
  );
  if (already && stage.facet.kind === 'set') {
    return picks.filter(
      (pick) => !(pick.facet === facet && pick.kind === 'member' && pick.key === member.key),
    );
  }
  if (already) return picks;
  return [...picks, { facet, kind: 'member', key: member.key }];
}
