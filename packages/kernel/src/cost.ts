/**
 * The cost-modification seam (CR 601.2f, CR 601.2b/107.3f for X): the one
 * place a spell's mana cost is computed, so `canPay`, `planPayment`,
 * `castOptions`, `validateCast` and `onCastSpell` are always handed what a
 * spell actually costs rather than what it is printed for.
 *
 * ## Why this is not `state.continuous`
 *
 * `@mtg/dsl`'s `cost-reduction.ts` argues the DSL side of this at length: a
 * `StaticModification` compiles one-to-one to a `ContinuousEffect`
 * (`effectForModification`, `abilities.ts`), and five files `assertNever` on
 * `StaticModification['kind']`, so folding cost reduction in there means a new
 * case in all five or a broken invariant. It is also the wrong layer
 * semantically: CR 613 resolves what an object *is*, and a spell's cost is
 * decided before the spell exists as an object the layer walk could reach. So
 * this is a parallel array (`GameState.costModifiers`, `state.ts`) and a
 * parallel compiler, registered and expired through the same two choke points
 * `abilities.ts` uses for `state.continuous` — `completeArrival` (`zones.ts`)
 * registers, `moveObject` (`zones.ts`) expires — because a printed cost
 * reduction exists exactly while its source is on the battlefield, the same
 * CR 604.3 lifetime a static ability has.
 *
 * ## Order: X first, then the reduction
 *
 * CR 601.2b fixes X as part of the cost before CR 601.2f reduces it, so
 * `effectiveManaCost` resolves X into `generic` first and reduces the total
 * afterward. Reducing first and resolving X second would double-count a
 * reduction bigger than the printed generic cost: an `{X}{R}` spell under a
 * cost-2 reducer would float from a floored `{R}` back up toward `{X}{R}` as
 * soon as X > 0, which is not what "this costs {2} less" means.
 *
 * ## What this does not do
 *
 * Only the generic part of a cost is ever reduced, because that is the only
 * shape `@mtg/dsl`'s `CostReductionSchema` prints — a generated set's
 * vocabulary keeps rarer colored-mana reductions out the same way
 * `checkCostReduction` keeps a reduction off an instant or sorcery. And this
 * seam is spell costs only: an activated ability's cost is a different call
 * site (`legal.ts`'s `activationBlocker`), never routed through here, because
 * `CostReduction.cardType` names card types (CR 300.1), not the abilities
 * printed on them — nothing in the DSL claims to reduce what a permanent's own
 * ability costs to activate.
 *
 * No dedicated expiry event is emitted when a modifier drops off, unlike
 * `continuousEffectsExpired`: `state.replacements` manages its own array the
 * same silent way, and wiring a new `GameEvent` variant here would pull
 * `@mtg/ui`'s exhaustive event-log switches (`narrate.ts`, `group.ts`,
 * `visibility.ts`, `replay/log-schema.ts`) into this bead's diff for no
 * requirement this seam has. `state.costModifiers` itself is the record a test
 * or a future log line can read.
 */
import type { Card, CastableCard, ManaCost } from '@mtg/dsl';
import { printedCardTypes, resolveX, ZERO_MANA_COST } from '@mtg/dsl';
import type { CastingCostChoice } from './actions';
import { costModifierId } from './ids';
import type { ObjectId, PlayerId } from './ids';
import { controllerOf, hasCardType } from './layers';
import { availableMana, canPay } from './mana';
import { lifeLostByOpponentsThisTurn } from './life-history';
import { copiableCardOf } from './state';
import type { GameState, RegisteredCostModifier } from './state';
import { lookupObject } from './object-table';

export interface CostModifierRegistration {
  readonly modifiers: readonly RegisteredCostModifier[];
  /** The state's id counter after minting one id per registered modifier. */
  readonly nextId: number;
}

/**
 * The cost modifier one card's printed reduction registers on entry, plus the
 * counter the caller must write back. Mirrors `staticEffectsFor`
 * (`abilities.ts`), narrowed to at most one modifier per card: unlike
 * `card.abilities`, `Card.costReduction` is a single field, not a list.
 */
function costModifiersFor(
  card: Card,
  source: ObjectId,
  /** Asked only when the card registers a modifier: answering it is a layer-2 read (#310). */
  controller: () => PlayerId,
  nextId: number,
): CostModifierRegistration {
  const turnLifeLossBundle = card.kind === 'creature' && card.opponentsLifeLostThisTurnCasting === true;
  const reduction = turnLifeLossBundle
    ? ({ amount: { kind: 'opponentsLifeLostThisTurn' }, cardTypes: ['creature'] } as const)
    : card.costReduction;
  if (reduction === null) return { modifiers: [], nextId };
  const modifier: RegisteredCostModifier = {
    id: costModifierId(nextId),
    sourceOid: source,
    controller: controller(),
    amount: reduction.amount,
    ...('withKeyword' in reduction && reduction.withKeyword !== undefined
      ? { withKeyword: reduction.withKeyword }
      : {}),
    cardTypes:
      'cardTypes' in reduction
        ? reduction.cardTypes
        : reduction.cardType === null
          ? null
          : [reduction.cardType],
  };
  return { modifiers: [modifier], nextId: nextId + 1 };
}

/**
 * Adds one battlefield permanent's cost modifier to a state, if it prints
 * one. One owner rather than two call sites doing it themselves:
 * `completeArrival` is the choke point every real arrival goes through, and
 * `scenario()` writes battlefield objects directly, so both must register the
 * same record or a scenario-built reducer does nothing in exactly the tests
 * written to prove it works (`registerStatics`' docblock states the identical
 * reason for the identical shape).
 */
export function registerCostModifiers(state: GameState, oid: ObjectId): GameState {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) return state;
  const registration = costModifiersFor(
    copiableCardOf(object),
    oid,
    () => controllerOf(state, oid),
    state.nextId,
  );
  if (registration.modifiers.length === 0) return state;
  return {
    ...state,
    costModifiers: [...state.costModifiers, ...registration.modifiers],
    nextId: registration.nextId,
  };
}

/** Modifiers a permanent registered on entry, dropped when it leaves. */
export function costModifiersRegisteredBy(
  modifiers: readonly RegisteredCostModifier[],
  source: ObjectId,
): readonly RegisteredCostModifier[] {
  return modifiers.filter((modifier) => modifier.sourceOid === source);
}

/**
 * What `card` actually costs `player` to cast right now: CR 601.2b's X
 * resolved first, then every registered CR 601.2f reduction that applies to
 * this player and this card's type, folded into generic mana and floored at
 * zero (CR 601.2f: a reduction never touches colored requirements and never
 * goes negative). The one seam `canPay`, `planPayment` and `onCastSpell` are
 * handed instead of `card.manaCost` directly.
 *
 * `x` is ignored when the cost has no X — `resolveX` is a no-op there — so a
 * caller that has not yet decided whether a cost needs one can always pass it
 * through unconditionally.
 */
export function effectiveManaCost(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  x?: number,
  targetCount = 0,
): ManaCost {
  return effectiveSelectedManaCost(state, player, card, card.manaCost, x, 1, targetCount);
}

function effectiveSelectedManaCost(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  base: ManaCost,
  x: number | undefined,
  xSymbols: number,
  targetCount: number,
  tax = 0,
): ManaCost {
  const withX = resolveX(base, x ?? 0, xSymbols);
  const targetIncrease =
    (card.kind === 'instant' || card.kind === 'sorcery') && card.targetCostIncrease !== undefined
      ? Math.max(0, targetCount - 1) * card.targetCostIncrease.genericPerTargetBeyondFirst
      : 0;
  const increase = targetIncrease + tax;
  const increased = increase === 0 ? withX : { ...withX, generic: withX.generic + increase };
  let reduction = card.keywordAbilities?.some((ability) => ability.kind === 'artifactAffinity')
    ? state.battlefield.filter(
        (oid) => controllerOf(state, oid) === player && hasCardType(state, oid, 'artifact'),
      ).length
    : 0;
  for (const modifier of state.costModifiers) {
    if (modifier.controller !== player) continue;
    // Read through `printedCardTypes` rather than off `card.kind`, so an
    // artifact creature spell is reduced by "artifact spells you cast cost {1}
    // less". Its discriminant is `creature` and its type line reads both, and
    // the comparison against the discriminant skipped half the artifacts a
    // generated set prints (`mtg-0zhm`, the CR 205.1a class of `mtg-6y4g`).
    if (
      modifier.cardTypes !== null &&
      !modifier.cardTypes.some((cardType) => printedCardTypes(card).includes(cardType))
    ) {
      continue;
    }
    if (modifier.withKeyword !== undefined && !card.keywords.includes(modifier.withKeyword)) continue;
    reduction +=
      typeof modifier.amount === 'number'
        ? modifier.amount
        : lifeLostByOpponentsThisTurn(state, modifier.controller);
  }
  if (reduction === 0) return increased;
  return { ...increased, generic: Math.max(0, increased.generic - reduction) };
}

/**
 * The mana component of the casting price the action selected.
 *
 * CR 118.9 replaces the printed mana cost rather than reducing it, so an
 * alternative selected here bypasses X and every cost modifier together. Its
 * life and permanent payments stay outside `ManaCost` and are charged by the
 * same cast transaction after legality has checked all of them.
 */
export function selectedCastingManaCost(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  x: number | undefined,
  choice: CastingCostChoice,
  targetCount = 0,
  oid?: ObjectId,
): ManaCost {
  const tax =
    oid !== undefined &&
    state.commander?.cards[player] === oid &&
    lookupObject(state.objects, oid)?.zone === 'command'
      ? 2 * state.commander.casts[player]
      : 0;
  if (choice === 'mana')
    return effectiveSelectedManaCost(state, player, card, card.manaCost, x, 1, targetCount, tax);
  if (
    choice === 'overload' &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.overload !== undefined
  ) {
    return effectiveSelectedManaCost(
      state,
      player,
      card,
      card.overload.cost,
      x,
      card.overload.xSymbols ?? 1,
      targetCount,
      tax,
    );
  }
  return tax === 0
    ? ZERO_MANA_COST
    : effectiveSelectedManaCost(state, player, card, ZERO_MANA_COST, 0, 1, 0, tax);
}

/**
 * The largest X this player could announce for `card` right now, or `null`
 * when the cost has no X, or when even X = 0 is unpayable.
 *
 * `availableMana` (pool plus untapped sources) is an upper bound rather than
 * an answer on its own — it ignores which colors those sources produce — so
 * the search still checks `canPay` at every candidate counting down from it.
 * That makes this at most `availableMana + 1` calls to the same blind planner
 * `canPay` already runs at every priority, not a new algorithm.
 */
export function maxPayableX(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  oid?: ObjectId,
): number | null {
  if (!card.manaCost.hasX) return null;
  const ceiling = availableMana(state, player);
  for (let x = ceiling; x >= 0; x -= 1) {
    if (canPay(state, player, selectedCastingManaCost(state, player, card, x, 'mana', 0, oid))) return x;
  }
  return null;
}
