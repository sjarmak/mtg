/**
 * The declaration one effect kind makes about itself, in a file of its own.
 *
 * An effect primitive used to be written into the shared files one row at a
 * time: a schema option in `effects.ts`, a `case` in `oracle.ts`, a row in
 * `validate/effects.ts` and another in `effect-capabilities.ts`. Every lane that
 * added a primitive edited all of them, so every pair of lanes conflicted. A
 * declaration states all four facts in one place, and `./index.ts` is the only
 * shared file a new family touches.
 *
 * This module is a leaf: types and one identity function, importing nothing that
 * reaches `effects.ts` at run time. A declaration's handlers are typed against
 * the effect *its own schema* infers, never against `Effect`, because `Effect`
 * is computed from the declarations and a handler typed by it would be a type
 * that contains itself.
 */
import type { z, ZodType } from 'zod';
import type { CardFilter } from '../card-filter';
import type { Condition } from '../condition';
import type { EffectCapability } from '../effect-capabilities';
import type { TargetKind, TargetSpec } from '../targets';
import type { Violation } from '../violations';
import type { CardKind, Color } from '../vocabulary';

/** A schema for one effect: an object whose `kind` is a string literal. */
export type EffectKindSchema = ZodType<{ readonly kind: string }>;

/** What a family's renderer may ask of the shared sentence writer in `oracle.ts`. */
export interface EffectRenderContext {
  readonly cardName: string;
  readonly sourceKind: CardKind | undefined;
  /** The noun phrase `renderEffect` would use for this target, as the shared arms do. */
  readonly who: (target: TargetSpec) => string;
  readonly cardFilterPhrase: (filter: CardFilter) => string;
  readonly conditionPhrase: (condition: Condition) => string;
}

/**
 * What the validator knows about one effect primitive: where it may point and
 * what its own parameters must be. `validate/effects.ts` states what each field
 * means; this is the same shape, typed against the declaring schema's effect.
 */
export interface EffectKindRules<E> {
  readonly generatableTargets: readonly TargetKind[];
  readonly handAuthoredTargets?: readonly TargetKind[];
  checkParams(effect: E, path: string, cardColors: readonly Color[]): Violation[];
}

/**
 * The kinds a declaration adds to the lists that `effects.ts` keeps by hand.
 *
 * Each field is a flag, not a list, because a declaration speaks only for its
 * own kind: "my target slot may carry a count" is a fact about this primitive.
 */
export interface EffectKindListings {
  /** The target slot may carry `TargetSpec.count`; joins `TARGET_COUNT_EFFECT_KINDS`. */
  readonly targetCount?: true;
  /** The target slot may be an any-number slot; joins `ANY_NUMBER_TARGET_EFFECT_KINDS`. */
  readonly anyNumberTarget?: true;
  /** The primitive needs its source's body; joins `SOURCE_BODY_EFFECT_KINDS`. */
  readonly sourceBody?: true;
  /** The primitive adds mana; joins `MANA_EFFECT_KINDS`. */
  readonly mana?: true;
}

export interface EffectKindDeclaration<
  S extends EffectKindSchema = EffectKindSchema,
  C extends EffectCapability = EffectCapability,
> {
  /** The schema option a card's own effect list may print. Appended to `cardEffectOptions`. */
  readonly schema: S;
  /** The printed sentence. */
  render(effect: z.infer<S>, ctx: EffectRenderContext): string;
  /** Targeting legality and parameter checks; the row `EFFECT_RULES` would carry. */
  readonly rules: EffectKindRules<z.infer<S>>;
  /** The row `EFFECT_CAPABILITIES` would carry. */
  readonly capability: C;
  readonly listings?: EffectKindListings;
}

/**
 * Identity, so the schema type is inferred and every handler is checked against it.
 * The capability keeps its literal type, because `DeclaredPartialEffectKind` is read off it.
 */
export function defineEffectKind<S extends EffectKindSchema, const C extends EffectCapability>(
  declaration: EffectKindDeclaration<S, C>,
): EffectKindDeclaration<S, C> {
  return declaration;
}

/**
 * A family is one or more declarations kept together in one file.
 *
 * Handlers are declared as methods so that a declaration for one schema is
 * assignable here: method parameters are bivariant, property functions are not.
 */
export type EffectFamily = readonly EffectKindDeclaration<EffectKindSchema>[];
