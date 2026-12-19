/**
 * Modal effects (CR 700.2): "Choose one —" and its "choose two", "choose
 * three" siblings. One card, several mutually exclusive effect lists stated
 * at design time; which one resolves is a choice the player makes when the
 * spell is cast.
 *
 * ## Why this is a sibling field and not an `Effect` member
 *
 * `Effect`'s own union is closed over by three separate compile-time gates:
 * the kernel's `EFFECT_EXECUTION` and the validator's `EFFECT_RULES` (both
 * total mapped types over `AnyEffectKind`), and `exhaustive.ts`'s
 * `EffectKindsCovered` mutual-assignability proof against `vocabulary.ts`'s
 * `ALL_EFFECT_KINDS`. Any of those failing to gain a real, working row is a
 * compile error, so adding `modal` as an `Effect` member would force the
 * kernel to actually resolve "which mode did the player pick" as part of
 * this change. That mechanism — threading a choice through casting, the
 * stack and replay — is `mtg-bc2.152.4`'s scope, run deliberately after this
 * one rather than beside it.
 *
 * A `Card`-level field sidesteps all three gates. A mode's own effects are
 * typed `Effect[]`, exactly as `card.effects` is, so every existing check
 * (`checkEffectParams`, `checkEffectTarget`, `checkEffectScope`,
 * `checkDistinctTargets`, `checkDuplicateEffects`) already knows how to read
 * one, and the kernel owes this file nothing until `.152.4` gives it a
 * choice to resolve.
 *
 * ## The bound
 *
 * A mode's effect list is typed with `CardEffectSchema`, while `modes` is a
 * sibling field on `Card` rather than an effect member. Modes therefore cannot
 * nest by construction. There is no runtime recursion check because there is
 * no code path that could produce a second level: `Mode` has only `effects`,
 * and an `Effect` has no `modes` field.
 *
 * `MIN_MODES`/`MAX_MODES` are a width bound, not a depth one, and are
 * measured rather than guessed: of 38,623 oracle cards, 782 print a "Choose
 * one/two/three —" clause with at least one `•`, and the histogram of bullet
 * counts among them is 2 (499 cards), 3 (212), 4 (58), 5 (6), 6 (5). A single
 * 12-bullet outlier (`Into the Story: Assassin Edition`) is a choose-your-
 * own-adventure joke card, not a real modal spell, and is excluded. Six is
 * therefore the ceiling every genuine printed mode count has ever needed, and
 * it is enforced in the schema itself (`.max(MAX_MODES)`) rather than left to
 * a coded violation — the same device `card.ts` uses for its independently
 * named hand-authored ability cap. CR 700.2 requires at least two modes, so
 * `MIN_MODES` is 2.
 */
import { z } from 'zod';
import { CardEffectSchema } from './effects';
import type { Effect } from './effects';
import type { Card } from './card';
import { ManaCostSchema } from './mana';
import { SUBTYPE_PATTERN } from './vocabulary';

export const MIN_MODES = 2;
export const MAX_MODES = 6;

/**
 * One of a modal spell's choices: its own effect list, checked exactly as a
 * non-modal spell's `effects` is (see `checkEffectList` in
 * `validate/effects.ts`).
 */
export const ModeSchema = z.strictObject({
  flavorWord: z.string().min(1).optional(),
  /** CR 702.172a: per-mode additional mana cost on a Spree spell (`+ {M} — ...`). */
  spreeCost: ManaCostSchema.optional(),
  effects: z.array(CardEffectSchema).min(1),
});
export type Mode = z.infer<typeof ModeSchema>;

/** CR 702.120a: Escalate additional cost paid for each mode chosen beyond the first. */
export const EscalateSchema = z.strictObject({
  mana: ManaCostSchema.optional(),
  discardCards: z.int().min(1).max(3).optional(),
  tapControlledCreatures: z.int().min(1).max(3).optional(),
  printedReminder: z.literal(true).optional(),
});
export type Escalate = z.infer<typeof EscalateSchema>;

/** CR 702.172a: Spree — each mode carries an additional mana cost (`spreeCost`). */
export const SpreeSchema = z.strictObject({
  printedReminder: z.literal(true).optional(),
});
export type Spree = z.infer<typeof SpreeSchema>;

/**
 * A modal spell's mode list. `card.ts` carries this beside `effects`, and
 * `checkEffects` refuses a card that populates both, or that carries `modes`
 * on anything that is not a spell.
 */
export const ModesSchema = z.array(ModeSchema).min(MIN_MODES).max(MAX_MODES);
export type Modes = z.infer<typeof ModesSchema>;

export const ModeRangeSchema = z.strictObject({
  min: z.int().min(0).max(MAX_MODES),
  max: z.int().min(1).max(MAX_MODES),
  /** CR 700.2d: "You may choose the same mode more than once." (Confluences, Unite the Coalition). */
  allowRepeat: z.literal(true).optional(),
});
export type ModeRange = z.infer<typeof ModeRangeSchema>;

/** CR 700.2: conditional extra-mode unlock ("Choose one. If <condition>, [you may] choose <both|two|any number> instead."). */
export const ModalBonusConditionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('controlCommander') }),
  z.strictObject({ kind: z.literal('controlSubtype'), subtype: z.string().regex(SUBTYPE_PATTERN) }),
  z.strictObject({ kind: z.literal('controlArtifactAndEnchantment') }),
  z.strictObject({ kind: z.literal('kicked') }),
  z.strictObject({ kind: z.literal('descendedThisTurn'), printedReminder: z.literal(true).optional() }),
  z.strictObject({ kind: z.literal('opponentGraveyardAtLeast'), count: z.int().min(1).max(20) }),
]);
export type ModalBonusCondition = z.infer<typeof ModalBonusConditionSchema>;

export const ModalBonusSchema = z.strictObject({
  condition: ModalBonusConditionSchema,
  unlockedMax: z.union([z.literal(2), z.literal('anyNumber')]),
  optional: z.boolean(),
});
export type ModalBonus = z.infer<typeof ModalBonusSchema>;

/**
 * CR 700.2 / CR 601.2b: conditional modal upgrade ("Choose one. If <condition>,
 * [you may ]choose <both / two / any number> instead."), used by Commander Wills,
 * Inscriptions (Kicker), Flame of Anor, Soul Transfer, Molten Collapse, See Double.
 */
export const ConditionalModesSchema = z.strictObject({
  condition: z.enum([
    'controlCommander',
    'kicked',
    'controlWizard',
    'controlArtifactAndEnchantment',
    'descendedThisTurn',
    'opponentGraveyardAtLeastEight',
    'additionalCostPaid',
  ]),
  min: z.int().min(1).max(MAX_MODES),
  max: z.int().min(2).max(MAX_MODES),
  optional: z.literal(true).optional(),
  printedReminder: z.literal(true).optional(),
});
export type ConditionalModes = z.infer<typeof ConditionalModesSchema>;

/**
 * Enumerates canonical base-`modeCount` encodings for `pickCount` repeatable mode
 * choices in non-decreasing printed order (CR 700.2c).
 */
export function repeatableModeChoices(modeCount: number, pickCount: number): readonly number[] {
  if (modeCount < MIN_MODES || pickCount < 1) return [];
  const results: number[] = [];
  const walk = (depth: number, minIndex: number, acc: number, factor: number): void => {
    if (depth === pickCount) {
      results.push(acc);
      return;
    }
    for (let index = minIndex; index < modeCount; index += 1) {
      walk(depth + 1, index, acc + index * factor, factor * modeCount);
    }
  };
  walk(0, 0, 0, 1);
  return results;
}

function decodeRepeatableModes(
  modes: readonly Mode[],
  choice: number,
  pickCount: number,
): readonly Mode[] | undefined {
  const base = modes.length;
  const maxChoice = base ** pickCount;
  if (!Number.isInteger(choice) || choice < 0 || choice >= maxChoice) return undefined;
  const selected: Mode[] = [];
  let rem = choice;
  let prev = 0;
  for (let i = 0; i < pickCount; i += 1) {
    const idx = rem % base;
    rem = Math.floor(rem / base);
    if (idx < prev) return undefined;
    prev = idx;
    const mode = modes[idx];
    if (mode === undefined) return undefined;
    selected.push(mode);
  }
  return selected;
}

/** Ranged, `modalBonus`, and `conditionalModes` spells record a bit set of distinct modes in printed order.
 * Repeatable-mode spells (CR 700.2d) record a canonical non-decreasing base-`modes.length` tuple.
 * Choose-one spells keep their original zero-based index, including in existing replays.
 * Entwine spells (CR 702.42) use `choice === modes.length` to select all modes. */
export function selectedSpellModes(card: Card, choice: number): readonly Mode[] | undefined {
  const { modes, modeRange } = card;
  if (modes === undefined || !Number.isInteger(choice) || choice < 0) return undefined;
  if (modeRange !== undefined) {
    if (modeRange.allowRepeat === true) {
      if (modeRange.min !== modeRange.max) return undefined;
      return decodeRepeatableModes(modes, choice, modeRange.min);
    }
    if (choice >= 2 ** modes.length) return undefined;
    const selected = modes.filter((_, index) => (choice & (1 << index)) !== 0);
    return selected.length < modeRange.min || selected.length > modeRange.max ? undefined : selected;
  }
  const modalBonus = card.kind === 'instant' || card.kind === 'sorcery' ? card.modalBonus : undefined;
  if (modalBonus !== undefined) {
    if (choice === 0 || choice >= 2 ** modes.length) return undefined;
    const selected = modes.filter((_, index) => (choice & (1 << index)) !== 0);
    const maxAllowed = modalBonus.unlockedMax === 'anyNumber' ? modes.length : modalBonus.unlockedMax;
    return selected.length < 1 || selected.length > maxAllowed ? undefined : selected;
  }
  if ((card.kind === 'instant' || card.kind === 'sorcery') && card.conditionalModes !== undefined) {
    if (choice >= 2 ** modes.length) return undefined;
    const selected = modes.filter((_, index) => (choice & (1 << index)) !== 0);
    return selected.length < 1 || selected.length > card.conditionalModes.max ? undefined : selected;
  }
  if (
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.entwine !== undefined &&
    choice === modes.length
  ) {
    return modes;
  }
  const mode = modes[choice];
  return mode === undefined ? undefined : [mode];
}

/**
 * The narrow shape `effectsFor` needs: a printed effect list and, maybe, a
 * mode list beside it. Every `Card` variant satisfies this structurally, and
 * `effectsFor` takes `Card` itself (a type-only import back from `card.ts`,
 * which imports `ModesSchema` from here) rather than a hand-rolled lookalike
 * interface — a second, separately-inferred `{ effects, modes }` shape looks
 * identical to `Card`'s own fields when printed, but is a distinct type as far
 * as structural comparison is concerned, and comparing it against `Card`'s
 * `effects`/`modes` union (`CardEffectSchema` runs to a dozen-plus variants)
 * is exactly the case where `tsc` gives up mid-comparison and reports two
 * textually-identical object types as unrelated rather than proving the
 * subtype relation. Importing the type itself sidesteps the comparison
 * instead of arguing with it: a `Card` (or `CastableCard`, `Extract`'s
 * subset of it) passed to a `Card`-typed parameter is the same declaration on
 * both ends, so there is nothing left to reconcile. The cycle this creates is
 * type-only and erased at compile time; nothing about it reaches runtime.
 */
export type ModalCard = Card;

/**
 * Which effect list is in play: the card's own `effects`, or one mode's, for
 * whichever mode was chosen at cast time (`mtg-bc2.152.4`). Every call site
 * that used to read `card.effects` for a spell reads this instead —
 * `legal.ts`'s `castOptions`/`validateCast` (enumerating and validating a cast)
 * and `stack.ts`'s resolution (`planResolution`, `resolveTop`) — so a modal
 * card and a fixed-effects card resolve through one path.
 *
 * `mode` is `null` for a non-modal card, matching the convention `oid`/`x` use
 * elsewhere in this codebase for "no such choice on this card" rather than
 * `undefined`, since this value is threaded through kernel state
 * (`StackEntry.mode`) that must `structuredClone` and fingerprint cleanly.
 */
export function effectsFor(card: ModalCard, mode: number | null): readonly Effect[] {
  if (card.modes === undefined) return card.effects;
  if (mode === null) {
    throw new Error('effectsFor: a modal card requires a chosen mode');
  }
  const chosen = selectedSpellModes(card, mode);
  if (chosen === undefined) {
    throw new Error(`effectsFor: mode ${mode} is out of range for a ${card.modes.length}-mode card`);
  }
  return chosen.flatMap((entry) => entry.effects);
}
