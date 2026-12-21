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
import type { ActivatedAbility, Card, CastableCard, Color, ManaCost } from '@mtg/dsl';
import {
  addManaCost,
  cardManaValue,
  manaValue,
  selectedSpellModes,
  isCyclingFamilyAbility,
  printedCardTypes,
  resolveX,
  settlePhyrexian,
  ZERO_MANA_COST,
} from '@mtg/dsl';
import { counterCount } from './continuous';
import type { CastingCostChoice } from './actions';
import { costModifierId, objectId } from './ids';
import type { ObjectId, PlayerId } from './ids';
import { conditionHolds, filteredCountValue, graveyardCardTypeCount } from './characteristics';
import {
  abilitiesOf,
  controllerOf,
  derivedCharacteristics,
  hasCardType,
  hasSubtype,
  isCreatureObject,
} from './layers';
import { paintersServantAddedColors } from './families/wave21-kld-aer-helpers';
import type { Target } from './state';
import { availableMana, canPay } from './mana';
import { lifeGainedThisTurn, lifeLostByOpponentsThisTurn } from './life-history';
import { devotionAmount } from './amount-evaluation';
import { copiableCardOf } from './state';
import type { GameState, RegisteredCostModifier } from './state';
import { canSpendManaOfAnyTypeOnExiledCast, manaCostAsAnyType } from './exile-casting';
import { lookupObject } from './object-table';
import { bestowAuraOf } from './bestow';
import { maySpendAnyColorForExiledCard } from './exile-casting';
import { auraActivationCostIncreaseFor } from './attach';
import { hasGrantedElementalEvokeFour, wave4SpellCostReduction } from './families/pareto43b-commander-wave4';
import { wave5SpellCostReduction } from './families/pareto44c-commander-wave5';
import { grandArbiterSpellCostReduction } from './game-rules';
import {
  spellCostIncreaseAmount,
  staticPlayerRuleApplies,
  staticPlayerRuleInstances,
  targetingTaxAmount,
} from './player-rules';
import { satisfiesTargetFilter } from './target-filter';
import { cardHasImprovise, improviseArtifactCount } from './improvise';
import { playersInSweep } from './player-sweep';
import { selectPrintedByCardFilter } from './zone-filter';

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
  if ('sharesCardTypeWithLinkedExile' in reduction) {
    // Imprint populates `linkedExile` on resolution after arrival; evaluated live when costing spells.
    return { modifiers: [], nextId };
  }
  const modifier: RegisteredCostModifier = {
    id: costModifierId(nextId),
    sourceOid: source,
    controller: controller(),
    amount: reduction.amount,
    ...('colorless' in reduction && reduction.colorless === true ? { colorless: true as const } : {}),
    ...('minManaValue' in reduction && reduction.minManaValue !== undefined
      ? { minManaValue: reduction.minManaValue }
      : {}),
    ...('historic' in reduction && reduction.historic === true ? { historic: true as const } : {}),
    ...('subtypes' in reduction && reduction.subtypes !== undefined ? { subtypes: reduction.subtypes } : {}),
    ...('colors' in reduction && reduction.colors !== undefined ? { colors: reduction.colors } : {}),
    ...('whose' in reduction && reduction.whose === 'each' ? { eachPlayer: true as const } : {}),
    ...('reducesColored' in reduction && reduction.reducesColored !== undefined
      ? { reducesColored: reduction.reducesColored }
      : {}),
    ...('perSourceCounter' in reduction && reduction.perSourceCounter !== undefined
      ? { perSourceCounter: reduction.perSourceCounter }
      : {}),
    ...('subtype' in reduction && reduction.subtype !== undefined ? { subtype: reduction.subtype } : {}),
    ...('color' in reduction && reduction.color !== undefined ? { color: reduction.color } : {}),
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
  return effectiveSelectedManaCost(state, player, card, card.manaCost, x, undefined, targetCount);
}

function effectiveSelectedManaCost(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  base: ManaCost,
  x: number | undefined,
  xSymbols: number | undefined,
  targetCount: number,
  tax = 0,
  targets?: readonly (Target | null)[],
  extraGenericReduction = 0,
  castingOid?: ObjectId,
): ManaCost {
  const resolvedBase = resolveX(base, x ?? 0, xSymbols);
  const chorusExtra =
    card.kind === 'creature' &&
    !base.hasX &&
    x !== undefined &&
    x > 0 &&
    staticPlayerRuleApplies(state, player, 'creatureSpellsMayPayExtraManaForCounters')
      ? x
      : 0;
  const resolved =
    chorusExtra > 0 ? { ...resolvedBase, generic: resolvedBase.generic + chorusExtra } : resolvedBase;
  // "Spend only black mana on X": the X share of the payment is that many pips of the color.
  const spent =
    base.hasX && card.xSpendColor !== undefined
      ? Math.max(0, x ?? 0) * Math.max(1, xSymbols ?? base.xSymbols ?? 1)
      : 0;
  const withX =
    spent === 0 || card.xSpendColor === undefined
      ? resolved
      : {
          ...resolved,
          generic: resolved.generic - spent,
          [card.xSpendColor]: resolved[card.xSpendColor] + spent,
        };
  const perTarget =
    (card.kind === 'instant' || card.kind === 'sorcery') && card.targetCostIncrease !== undefined
      ? card.targetCostIncrease
      : undefined;
  const beyondFirst = Math.max(0, targetCount - 1);
  const targetIncrease =
    perTarget !== undefined && 'genericPerTargetBeyondFirst' in perTarget
      ? beyondFirst * perTarget.genericPerTargetBeyondFirst
      : 0;
  // Strive (a casting-cost increase from the chosen targets): each target beyond the first
  // adds the printed mana cost, colored pips included, to the total cost (CR 601.2f).
  const striven: Partial<ManaCost> =
    perTarget !== undefined && 'manaPerTargetBeyondFirst' in perTarget
      ? {
          generic: withX.generic + beyondFirst * perTarget.manaPerTargetBeyondFirst.generic,
          W: withX.W + beyondFirst * perTarget.manaPerTargetBeyondFirst.W,
          U: withX.U + beyondFirst * perTarget.manaPerTargetBeyondFirst.U,
          B: withX.B + beyondFirst * perTarget.manaPerTargetBeyondFirst.B,
          R: withX.R + beyondFirst * perTarget.manaPerTargetBeyondFirst.R,
          G: withX.G + beyondFirst * perTarget.manaPerTargetBeyondFirst.G,
        }
      : {};
  const staticIncrease =
    spellCostIncreaseAmount(state, player, card) + targetingTaxAmount(state, player, targets, 'spell');
  const flashExtra =
    card.flashWithAdditionalCost !== undefined &&
    card.kind !== 'instant' &&
    card.keywordAbilities?.some((ability) => ability.kind === 'flash') !== true &&
    !(
      state.turn.active === player &&
      (state.turn.step === 'precombatMain' || state.turn.step === 'postcombatMain') &&
      state.stack.length === 0
    )
      ? card.flashWithAdditionalCost.mana
      : undefined;
  const increase = targetIncrease + tax + staticIncrease + (flashExtra?.generic ?? 0);
  const increased = {
    ...withX,
    ...striven,
    generic: (striven.generic ?? withX.generic) + increase,
    ...(flashExtra === undefined
      ? {}
      : {
          W: (striven.W ?? withX.W) + flashExtra.W,
          U: (striven.U ?? withX.U) + flashExtra.U,
          B: (striven.B ?? withX.B) + flashExtra.B,
          R: (striven.R ?? withX.R) + flashExtra.R,
          G: (striven.G ?? withX.G) + flashExtra.G,
        }),
  };
  let reduction = card.keywordAbilities?.some((ability) => ability.kind === 'artifactAffinity')
    ? state.battlefield.filter(
        (oid) => controllerOf(state, oid) === player && hasCardType(state, oid, 'artifact'),
      ).length
    : 0;
  // CR 724.4 / Racers' Scoreboard: Max speed — Spells you cast cost {1} less to cast.
  if ((state.speed?.[player] ?? 0) >= 4) {
    reduction += staticPlayerRuleInstances(state, player, 'maxSpeedSpellsCostOneLess').length;
  }
  // CR 724.1 / Samut, the Driving Force: Noncreature spells you cast cost {X} less to cast, where X is your speed.
  if (card.kind !== 'creature') {
    const speed = state.speed?.[player] ?? 0;
    if (speed > 0) {
      reduction += speed * staticPlayerRuleInstances(state, player, 'noncreatureSpellsCostSpeedLess').length;
    }
    reduction += 2 * staticPlayerRuleInstances(state, player, 'noncreatureSpellsCostTwoLess').length;
  } else if (card.power >= 4) {
    reduction += 2 * staticPlayerRuleInstances(state, player, 'creatureSpellsPower4OrMoreCostTwoLess').length;
  }
  if (
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    staticPlayerRuleApplies(state, player, 'instantSorceryCostsLessPerCreatureTarget')
  ) {
    const instances = staticPlayerRuleInstances(
      state,
      player,
      'instantSorceryCostsLessPerCreatureTarget',
    ).length;
    const creatureTargets =
      targets !== undefined
        ? targets.filter((t) => t?.kind === 'permanent' && isCreatureObject(state, t.oid)).length
        : targetCount;
    reduction += instances * creatureTargets;
  }
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player) continue;
    const source = lookupObject(state.objects, oid);
    if (source === undefined || (source.linkedExile?.length ?? 0) === 0) continue;
    const sourceCard = source.card;
    const cr = sourceCard.costReduction;
    if (cr === null || !('sharesCardTypeWithLinkedExile' in cr)) continue;
    const spellTypes = printedCardTypes(card);
    const shares = source.linkedExile!.some((ref) => {
      const exiled = lookupObject(state.objects, ref.oid);
      if (exiled?.zone !== 'exile' || exiled.linkedExileId !== ref.linkId) return false;
      return printedCardTypes(exiled.card).some((t) => spellTypes.includes(t));
    });
    if (shares) reduction += cr.amount;
  }
  for (const instance of staticPlayerRuleInstances(state, player, 'chosenNameSpellsYouCastCostTwoLess')) {
    const chosen = lookupObject(state.objects, instance.sourceOid)?.chosenCardName;
    if (
      chosen !== undefined &&
      chosen.trim().normalize('NFKC').toLowerCase() === card.name.trim().normalize('NFKC').toLowerCase()
    ) {
      reduction += 2;
    }
  }
  const self = card.selfCostReduction;
  if (self !== undefined) {
    const context = { state, battlefield: state.battlefield, map: derivedCharacteristics(state) };
    if (self.forEach !== undefined) {
      reduction += self.amount * filteredCountValue(context, self.forEach, player);
    } else if (self.forEachDiscardedThisTurn === true) {
      const discarded = (state.turn.discardedThisTurn ?? []).filter(
        (entry) => entry.player === player,
      ).length;
      reduction += self.amount * discarded;
    } else if (self.forEachCardTypeInYourGraveyard === true) {
      reduction += self.amount * graveyardCardTypeCount(state, player);
    } else if (self.forEachAttackingCreature === true) {
      const attacking = state.combat.attacks.filter(
        (attack) => controllerOf(state, attack.oid) === player,
      ).length;
      reduction += self.amount * attacking;
    } else if (self.forEachAttackingCreatureAny === true) {
      reduction += self.amount * state.combat.attacks.length;
    } else if (self.forEachCreatureYouAttackedWithThisTurn === true) {
      const attacked = (state.turn.attackedThisTurn ?? []).filter((entry) => {
        const obj = lookupObject(state.objects, entry.oid);
        return obj !== undefined && (obj.controller ?? obj.owner) === player;
      }).length;
      reduction += self.amount * attacked;
    } else if (self.forEachLifeGainedThisTurn === true) {
      reduction += self.amount * lifeGainedThisTurn(state, player);
    } else if (self.forEachBasicLandType === true) {
      const basicTypes = new Set<string>();
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== player || !hasCardType(state, oid, 'land')) continue;
        for (const sub of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']) {
          if (hasSubtype(state, oid, sub)) basicTypes.add(sub);
        }
      }
      reduction += self.amount * basicTypes.size;
    } else if (self.ifTargetsControlledSubtype !== undefined) {
      if (
        targets?.some(
          (target) =>
            target?.kind === 'permanent' &&
            controllerOf(state, target.oid) === player &&
            hasSubtype(state, target.oid, self.ifTargetsControlledSubtype!),
        ) === true
      ) {
        reduction += self.amount;
      }
    } else if (self.ifTargetsTapped !== undefined) {
      if (
        targets?.some(
          (target) =>
            target?.kind === 'permanent' &&
            lookupObject(state.objects, target.oid)?.tapped === true &&
            (self.ifTargetsTapped === 'permanent' || hasCardType(state, target.oid, 'creature')),
        ) === true
      ) {
        reduction += self.amount;
      }
    } else if (self.devotion !== undefined) {
      reduction += devotionAmount(state, player, self.devotion);
    } else if (self.greatestControlledCreaturePower === true) {
      let maxPower = 0;
      for (const permOid of state.battlefield) {
        if (controllerOf(state, permOid) !== player) continue;
        if (!hasCardType(state, permOid, 'creature')) continue;
        const derived = context.map.get(permOid);
        if (derived?.power !== undefined && derived.power > maxPower) {
          maxPower = derived.power;
        }
      }
      reduction += maxPower;
    } else if (self.undaunted === true) {
      reduction += self.amount * playersInSweep(state, 'eachOpponent', player).length;
    } else if (self.condition !== undefined && conditionHolds(context, self.condition, objectId(0), player)) {
      reduction += self.amount;
    }
  }
  reduction += extraGenericReduction;
  const coloredReduction: Color[] = [];
  for (const modifier of state.costModifiers) {
    if (modifier.eachPlayer !== true && controllerOf(state, modifier.sourceOid) !== player) continue;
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
    if (
      modifier.subtype !== undefined &&
      !(('subtypes' in card ? card.subtypes : undefined) ?? []).includes(modifier.subtype)
    ) {
      continue;
    }
    if (
      modifier.subtypes !== undefined &&
      !modifier.subtypes.some((subtype) =>
        (('subtypes' in card ? card.subtypes : undefined) ?? []).includes(subtype),
      )
    ) {
      continue;
    }
    const extraColors = paintersServantAddedColors(state);
    const effectiveCardColors =
      extraColors.length === 0 ? card.colors : [...new Set([...card.colors, ...extraColors])];
    if (
      modifier.colors !== undefined &&
      !modifier.colors.some((color) => effectiveCardColors.includes(color))
    )
      continue;
    if (modifier.color !== undefined && !effectiveCardColors.includes(modifier.color)) continue;
    if (modifier.colorless === true && effectiveCardColors.length !== 0) continue;
    if (modifier.minManaValue !== undefined && cardManaValue(card) < modifier.minManaValue) continue;
    if (
      modifier.historic === true &&
      !printedCardTypes(card).includes('artifact') &&
      !card.supertypes.includes('legendary') &&
      !card.subtypes.includes('Saga')
    ) {
      continue;
    }
    if (modifier.reducesColored !== undefined) {
      coloredReduction.push(...modifier.reducesColored);
      continue;
    }
    const unit =
      typeof modifier.amount === 'number' ? modifier.amount : lifeLostByOpponentsThisTurn(state, player);
    if (modifier.perSourceCounter !== undefined) {
      const src = lookupObject(state.objects, modifier.sourceOid);
      const count = src === undefined ? 0 : counterCount(src.counters, modifier.perSourceCounter);
      reduction += unit * count;
    } else {
      reduction += unit;
    }
  }
  reduction += wave4SpellCostReduction(state, player, card, castingOid);
  reduction += wave5SpellCostReduction(state, player, card);
  reduction += grandArbiterSpellCostReduction(state, player, card.colors);
  const reducedColors = { ...increased };
  for (const color of coloredReduction) reducedColors[color] = Math.max(0, reducedColors[color] - 1);
  const afterReduction =
    reduction === 0
      ? reducedColors
      : { ...reducedColors, generic: Math.max(0, reducedColors.generic - reduction) };
  return applyMinimumSpellCost(state, afterReduction);
}

function hasActiveTrinisphere(state: GameState): boolean {
  return state.battlefield.some((oid) => {
    const obj = lookupObject(state.objects, oid);
    if (obj === undefined || obj.tapped) return false;
    return abilitiesOf(state, oid).some(
      (ab) => ab.kind === 'staticGameRule' && ab.rule === 'trinisphereMinimumCostThree',
    );
  });
}

function applyMinimumSpellCost(state: GameState, cost: ManaCost): ManaCost {
  if (!hasActiveTrinisphere(state)) return cost;
  const total = manaValue(cost);
  if (total >= 3) return cost;
  return { ...cost, generic: cost.generic + (3 - total) };
}

/**
 * CR 602.2b / 601.2f: effective mana cost to activate an ability, after resolving X and
 * applying any self-contained activation cost reduction (reducing only generic mana, floored at 0).
 */
export function effectiveActivationManaCost(
  state: GameState,
  player: PlayerId,
  sourceOid: ObjectId,
  ability: ActivatedAbility,
  x = 0,
  targets?: readonly (Target | null)[],
): ManaCost {
  if (
    isCyclingFamilyAbility(ability) &&
    state.players[player].hand.length >= 7 &&
    staticPlayerRuleApplies(state, player, 'cyclingCostsZeroWithSevenInHand')
  ) {
    return ZERO_MANA_COST;
  }
  const altEquip = ability.attach?.alternateEquip;
  if (altEquip !== undefined && targets !== undefined && targets.length > 0) {
    const first = targets[0];
    if (
      first !== null &&
      first !== undefined &&
      first.kind === 'permanent' &&
      satisfiesTargetFilter(state, first.oid, altEquip.filter)
    ) {
      const altBase = resolveX(altEquip.cost, x);
      const altTax = targetingTaxAmount(state, player, targets, 'ability');
      return altTax > 0 ? { ...altBase, generic: altBase.generic + altTax } : altBase;
    }
  }
  const altCost = ability.attach?.equipCostAlternative;
  if (altCost !== undefined) {
    if (altCost.kind === 'payManaOrDiscardCard' || altCost.kind === 'payManaOrEnergy') {
      const altMana = resolveX(altCost.mana, x);
      const altTax =
        targetingTaxAmount(state, player, targets, 'ability') +
        auraActivationCostIncreaseFor(state, sourceOid);
      const taxedMana = altTax > 0 ? { ...altMana, generic: altMana.generic + altTax } : altMana;
      if (canPay(state, player, taxedMana)) return taxedMana;
      return altTax > 0 ? { ...ZERO_MANA_COST, generic: altTax } : ZERO_MANA_COST;
    }
    if (altCost.kind === 'payManaOrMana') {
      const altTax =
        targetingTaxAmount(state, player, targets, 'ability') +
        auraActivationCostIncreaseFor(state, sourceOid);
      const first = resolveX(altCost.mana, x);
      const firstTaxed = altTax > 0 ? { ...first, generic: first.generic + altTax } : first;
      if (canPay(state, player, firstTaxed)) return firstTaxed;
      const second = resolveX(altCost.alternateMana, x);
      return altTax > 0 ? { ...second, generic: second.generic + altTax } : second;
    }
    const altTax =
      targetingTaxAmount(state, player, targets, 'ability') + auraActivationCostIncreaseFor(state, sourceOid);
    return altTax > 0 ? { ...ZERO_MANA_COST, generic: altTax } : ZERO_MANA_COST;
  }
  const suppressionTax =
    2 * staticPlayerRuleInstances(state, player, 'nonmanaActivatedAbilitiesCostTwoMore').length;
  const base = resolveX(ability.cost.mana, x);
  const tax =
    targetingTaxAmount(state, player, targets, 'ability') +
    auraActivationCostIncreaseFor(state, sourceOid) +
    suppressionTax;
  const taxed = tax > 0 ? { ...base, generic: base.generic + tax } : base;
  let reduction = 0;
  const self = ability.costReduction;
  if (self !== undefined) {
    const context = { state, battlefield: state.battlefield, map: derivedCharacteristics(state) };
    if (self.forEach !== undefined) {
      reduction += self.amount * filteredCountValue(context, self.forEach, player);
    } else if (self.ifTargetsColorlessCreature === true) {
      const first = targets?.[0];
      if (
        first?.kind === 'permanent' &&
        context.map.get(first.oid)?.cardTypes.includes('creature') &&
        (context.map.get(first.oid)?.colors.length ?? 1) === 0
      ) {
        reduction += self.amount;
      }
    } else if (self.ifTargetsTwoCreaturesYouControl === true) {
      if (
        targets !== undefined &&
        targets.length === 2 &&
        targets.every(
          (t) =>
            t?.kind === 'permanent' &&
            context.map.get(t.oid)?.cardTypes.includes('creature') &&
            context.map.get(t.oid)?.controller === player,
        )
      ) {
        reduction += self.amount;
      }
    } else if (self.condition !== undefined && conditionHolds(context, self.condition, sourceOid, player)) {
      reduction += self.amount;
    }
  }
  if (ability.activationZone === 'graveyard') {
    const obj = lookupObject(state.objects, sourceOid);
    if (obj !== undefined && obj.card.kind === 'creature') {
      reduction += staticPlayerRuleInstances(state, player, 'graveyardCreatureAbilitiesCostOneLess').length;
    }
  }
  if (ability.boast === true) {
    const map = derivedCharacteristics(state);
    for (const oid of state.battlefield) {
      const traits = map.get(oid);
      if (traits === undefined || traits.controller !== player) continue;
      for (const staticAb of traits.abilities) {
        if (
          staticAb.kind === 'static' &&
          staticAb.modification.kind === 'reduceActivatedAbilityCost' &&
          staticAb.modification.boastOnly === true
        ) {
          const perSubtype = staticAb.modification.perControlledSubtype;
          if (perSubtype !== undefined) {
            let matching = 0;
            for (const cand of state.battlefield) {
              const ct = map.get(cand);
              if (ct !== undefined && ct.controller === player && ct.subtypes.includes(perSubtype)) {
                matching += 1;
              }
            }
            reduction += staticAb.modification.amount * matching;
          } else {
            reduction += staticAb.modification.amount;
          }
        }
      }
    }
  }
  const snowPip = ability.cost.snowMana ?? 0;
  let minOneReduction = 0;
  if (hasCardType(state, sourceOid, 'artifact') && controllerOf(state, sourceOid) === player) {
    minOneReduction += staticPlayerRuleInstances(
      state,
      player,
      'artifactActivatedAbilitiesCostOneLessMinOne',
    ).length;
  }
  const isManaAbility =
    ability.loyaltyCost === undefined &&
    ability.effects.length > 0 &&
    ability.effects.every((e) => e.kind === 'addMana');
  if (!isManaAbility) {
    minOneReduction +=
      2 *
      staticPlayerRuleInstances(state, player, 'nonmanaActivatedAbilitiesYouActivateCostTwoLessMinOne')
        .length;
  }
  const afterPlain = Math.max(0, taxed.generic - reduction);
  const coloredTotal = taxed.W + taxed.U + taxed.B + taxed.R + taxed.G + (taxed.C ?? 0) + snowPip;
  const minGenericFloor = coloredTotal > 0 ? 0 : Math.min(afterPlain, 1);
  const finalGeneric =
    minOneReduction > 0 ? Math.max(minGenericFloor, afterPlain - minOneReduction) : afterPlain;
  if (reduction === 0 && minOneReduction === 0 && snowPip === 0) return taxed;
  return { ...taxed, generic: finalGeneric + snowPip };
}

/**
 * The mana component of the casting price the action selected.
 *
 * CR 118.9 replaces the printed mana cost rather than reducing it, so an
 * alternative selected here bypasses X and every cost modifier together. Its
 * life and permanent payments stay outside `ManaCost` and are charged by the
 * same cast transaction after legality has checked all of them.
 */
/**
 * CR 702.34a: the flashback mana cost available for `oid` under `choice`
 * (`'flashback'` for the card's printed flashback, `'grantedFlashback'` for a
 * live turn-scoped grant), or `undefined` when unavailable.
 */
export function effectiveFlashbackCost(
  state: GameState,
  oid: ObjectId | undefined,
  card: CastableCard,
  choice: 'flashback' | 'grantedFlashback',
): ManaCost | undefined {
  if (card.kind !== 'instant' && card.kind !== 'sorcery') return undefined;
  if (choice === 'flashback') return card.flashback;
  if (oid === undefined) return undefined;
  const grant = lookupObject(state.objects, oid)?.flashbackGrant;
  return grant !== undefined && grant.turn === state.turn.number ? grant.cost : undefined;
}

/**
 * CR 702.56: the replicate unit mana cost for an instant or sorcery cast by
 * `player` with announced `x`, or `undefined` when the spell has no replicate
 * (neither printed nor granted by a controlled permanent with `grantReplicate`).
 */
export function replicateUnitCost(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  x: number | undefined,
): ManaCost | undefined {
  if (card.kind !== 'instant' && card.kind !== 'sorcery') return undefined;
  if (card.replicate !== undefined) return card.replicate;
  const grants = state.battlefield.some((id) => {
    const object = lookupObject(state.objects, id);
    return (
      object?.zone === 'battlefield' &&
      object.controller === player &&
      object.card.kind === 'creature' &&
      object.faceCard === undefined &&
      object.card.grantReplicate?.spellTypes === 'instantOrSorcery'
    );
  });
  if (!grants) return undefined;
  const base = card.manaCost;
  if (!base.hasX) return base;
  const { hasX: _hasX, xSymbols, ...fixed } = base;
  return { ...fixed, hasX: false, generic: fixed.generic + (x ?? 0) * (xSymbols ?? 1) };
}

export function selectedCastingManaCost(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  x: number | undefined,
  choice: CastingCostChoice,
  targetCount = 0,
  oid?: ObjectId,
  kicked = 0,
  lifePaid: readonly Color[] = [],
  replicate = 0,
  targets?: readonly (Target | null)[],
  revealPaid = false,
  buyback = false,
  entwined = false,
  extraGenericReduction = 0,
  mode?: number,
  kickerBranch?: 'first' | 'second' | 'both',
): ManaCost {
  const cost = selectedPrintedManaCost(
    state,
    player,
    card,
    x,
    choice,
    targetCount,
    oid,
    kicked,
    replicate,
    targets,
    revealPaid,
    buyback,
    entwined,
    extraGenericReduction,
    mode,
    kickerBranch,
  );
  const settled = settlePhyrexian(cost, lifePaid) ?? settlePhyrexian(cost) ?? cost;
  return oid !== undefined && canSpendManaOfAnyTypeOnExiledCast(state, player, oid)
    ? manaCostAsAnyType(settled)
    : settled;
}

function selectedPrintedManaCost(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  x: number | undefined,
  choice: CastingCostChoice,
  targetCount = 0,
  oid?: ObjectId,
  kicked = 0,
  replicate = 0,
  targets?: readonly (Target | null)[],
  revealPaid = false,
  buyback = false,
  entwined = false,
  extraGenericReduction = 0,
  mode?: number,
  kickerBranch?: 'first' | 'second' | 'both',
): ManaCost {
  const tax =
    oid !== undefined &&
    state.commander?.cards[player] === oid &&
    lookupObject(state.objects, oid)?.zone === 'command'
      ? 2 * state.commander.casts[player]
      : 0;
  const kicker = kicked > 0 ? card.kicker?.cost : undefined;
  const entwineCost =
    entwined && (card.kind === 'instant' || card.kind === 'sorcery') ? card.entwine?.cost : undefined;
  const chosenModes =
    mode !== undefined && (card.kind === 'instant' || card.kind === 'sorcery')
      ? selectedSpellModes(card, mode)
      : undefined;
  const escalateCount =
    chosenModes !== undefined &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.escalate?.mana !== undefined &&
    chosenModes.length > 1
      ? chosenModes.length - 1
      : 0;
  const escalateMana =
    escalateCount > 0 && (card.kind === 'instant' || card.kind === 'sorcery')
      ? card.escalate?.mana
      : undefined;
  const spreeCosts =
    chosenModes !== undefined &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.spree !== undefined
      ? chosenModes.map((m) => m.spreeCost).filter((c): c is ManaCost => c !== undefined)
      : [];
  const replicateCost = replicate > 0 ? replicateUnitCost(state, player, card, x) : undefined;
  const buybackMana = buyback ? card.buyback?.mana : undefined;
  const revealOrPayMana =
    choice !== 'alternative' &&
    !revealPaid &&
    card.additionalCost !== undefined &&
    'revealMatchingOrPayMana' in card.additionalCost
      ? card.additionalCost.revealMatchingOrPayMana.mana
      : undefined;
  const withKicker = (base: ManaCost): ManaCost => {
    const withAdditional = revealOrPayMana === undefined ? base : addManaCost(base, revealOrPayMana, 1);
    let kickedBase = withAdditional;
    if (kickerBranch !== undefined && card.kicker !== undefined) {
      if (kickerBranch === 'first') {
        kickedBase = addManaCost(withAdditional, card.kicker.cost, 1);
      } else if (kickerBranch === 'second' && card.kicker.secondCost !== undefined) {
        kickedBase = addManaCost(withAdditional, card.kicker.secondCost, 1);
      } else if (kickerBranch === 'both' && card.kicker.secondCost !== undefined) {
        kickedBase = addManaCost(addManaCost(withAdditional, card.kicker.cost, 1), card.kicker.secondCost, 1);
      }
    } else if (kicker !== undefined) {
      kickedBase = addManaCost(withAdditional, kicker, kicked);
    }
    const entwinedBase = entwineCost === undefined ? kickedBase : addManaCost(kickedBase, entwineCost, 1);
    const escalatedBase =
      escalateMana === undefined ? entwinedBase : addManaCost(entwinedBase, escalateMana, escalateCount);
    const spreeBase = spreeCosts.reduce((acc, c) => addManaCost(acc, c, 1), escalatedBase);
    const withBuyback = buybackMana === undefined ? spreeBase : addManaCost(spreeBase, buybackMana, 1);
    const repBase =
      replicateCost === undefined ? withBuyback : addManaCost(withBuyback, replicateCost, replicate);
    if (card.additionalCost !== undefined && 'revealMatchingOrPay' in card.additionalCost) {
      const otherHand = state.players[player].hand.filter((id) => id !== oid);
      const matches = selectPrintedByCardFilter(
        state,
        otherHand,
        card.additionalCost.revealMatchingOrPay.filter,
      );
      if (matches.length === 0) {
        return addManaCost(repBase, card.additionalCost.revealMatchingOrPay.mana, 1);
      }
    }
    return repBase;
  };
  if (choice === 'mana' || choice === 'retrace' || choice === 'jumpStart') {
    const baseCost =
      choice === 'mana' &&
      oid !== undefined &&
      lookupObject(state.objects, oid)?.zone === 'graveyard' &&
      card.castFromGraveyard?.altManaCost !== undefined
        ? card.castFromGraveyard.altManaCost
        : choice === 'mana' && oid !== undefined && maySpendAnyColorForExiledCard(state, player, oid)
          ? { ...ZERO_MANA_COST, generic: cardManaValue(card) }
          : card.manaCost;
    return effectiveSelectedManaCost(
      state,
      player,
      card,
      withKicker(baseCost),
      x,
      undefined,
      targetCount,
      tax,
      targets,
      extraGenericReduction,
      oid,
    );
  }
  if (choice === 'escape' && card.escape !== undefined) {
    return effectiveSelectedManaCost(
      state,
      player,
      card,
      withKicker(card.escape.mana),
      x,
      undefined,
      targetCount,
      tax,
      targets,
    );
  }
  if (choice === 'bestow' && card.kind === 'creature' && card.bestow !== undefined) {
    return effectiveSelectedManaCost(
      state,
      player,
      bestowAuraOf(card)!,
      card.bestow.manaCost,
      x,
      undefined,
      targetCount,
      tax,
    );
  }
  if (choice === 'evoke') {
    const evoke = card.keywordAbilities?.find((ability) => ability.kind === 'evoke');
    if (evoke?.kind === 'evoke') {
      return effectiveSelectedManaCost(
        state,
        player,
        card,
        evoke.cost,
        x,
        undefined,
        targetCount,
        tax,
        targets,
        extraGenericReduction,
        oid,
      );
    }
    if (oid !== undefined && hasGrantedElementalEvokeFour(state, player, oid, card)) {
      return effectiveSelectedManaCost(
        state,
        player,
        card,
        { generic: 4, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
        x,
        undefined,
        targetCount,
        tax,
        targets,
        extraGenericReduction,
        oid,
      );
    }
  }
  if (choice === 'mutate') {
    const mutate = card.keywordAbilities?.find((ability) => ability.kind === 'mutate');
    if (mutate?.kind === 'mutate') {
      return effectiveSelectedManaCost(state, player, card, mutate.cost, x, undefined, targetCount, tax);
    }
  }
  if (choice === 'foretell') {
    const foretell = card.keywordAbilities?.find((ability) => ability.kind === 'foretell');
    if (foretell?.kind === 'foretell') {
      return effectiveSelectedManaCost(state, player, card, foretell.cost, x, undefined, targetCount, tax);
    }
  }
  if (choice === 'madness') {
    const madness = card.keywordAbilities?.find((ability) => ability.kind === 'madness');
    if (madness?.kind === 'madness') {
      return effectiveSelectedManaCost(state, player, card, madness.cost, x, undefined, targetCount, tax);
    }
  }
  if (choice === 'disturb') {
    const disturb = card.keywordAbilities?.find((ability) => ability.kind === 'disturb');
    if (disturb?.kind === 'disturb') {
      return effectiveSelectedManaCost(state, player, card, disturb.cost, x, undefined, targetCount, tax);
    }
  }
  if (choice === 'flashback' || choice === 'grantedFlashback') {
    const flashback = effectiveFlashbackCost(state, oid, card, choice);
    if (flashback !== undefined) {
      let flashbackReduction = 0;
      if (
        choice === 'flashback' &&
        (card.kind === 'instant' || card.kind === 'sorcery') &&
        card.flashbackCost?.commanderDiscount === true
      ) {
        const cmdOid = state.commander?.cards[player];
        if (cmdOid !== undefined) {
          const cmdObj = lookupObject(state.objects, cmdOid);
          if (cmdObj !== undefined && (cmdObj.zone === 'battlefield' || cmdObj.zone === 'command')) {
            flashbackReduction += cardManaValue(cmdObj.card);
          }
        }
      }
      flashbackReduction +=
        2 * staticPlayerRuleInstances(state, player, 'flashbackCostsYouPayTwoLess').length;
      const flashbackTax =
        2 * staticPlayerRuleInstances(state, player, 'flashbackCostsOpponentsPayTwoMore').length;
      return effectiveSelectedManaCost(
        state,
        player,
        card,
        withKicker(flashback),
        x,
        undefined,
        targetCount,
        tax + flashbackTax,
        undefined,
        flashbackReduction,
      );
    }
  }
  if (
    choice === 'miracle' &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.miracle !== undefined
  ) {
    return effectiveSelectedManaCost(state, player, card, card.miracle, x, undefined, targetCount, tax);
  }
  if (
    choice === 'overload' &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.overload !== undefined
  ) {
    return effectiveSelectedManaCost(
      state,
      player,
      card,
      withKicker(card.overload.cost),
      x,
      card.overload.xSymbols,
      targetCount,
      tax,
    );
  }
  if (choice === 'alternative' && card.alternativeCost?.kind === 'conditionalMana') {
    return effectiveSelectedManaCost(
      state,
      player,
      card,
      withKicker(card.alternativeCost.mana),
      x,
      undefined,
      targetCount,
      tax,
    );
  }
  if (choice === 'alternative' && card.alternativeCost?.kind === 'manaAndTapMatching') {
    return effectiveSelectedManaCost(
      state,
      player,
      card,
      withKicker(card.alternativeCost.mana),
      x,
      undefined,
      targetCount,
      tax,
    );
  }
  if (
    choice === 'alternative' &&
    card.alternativeCost?.kind === 'returnPermanentToHand' &&
    card.alternativeCost.mana !== undefined
  ) {
    return effectiveSelectedManaCost(
      state,
      player,
      card,
      withKicker(card.alternativeCost.mana),
      x,
      undefined,
      targetCount,
      tax,
    );
  }
  if (choice === 'alternative' && card.alternativeCost === undefined) {
    const dash = card.keywordAbilities?.find((ability) => ability.kind === 'dash');
    if (dash?.kind === 'dash') {
      const dashReduction = 2 * staticPlayerRuleInstances(state, player, 'dashCostsYouPayTwoLess').length;
      return effectiveSelectedManaCost(
        state,
        player,
        card,
        withKicker(dash.cost),
        x,
        undefined,
        targetCount,
        tax,
        undefined,
        dashReduction,
      );
    }
  }
  const unkicked =
    tax === 0 ? ZERO_MANA_COST : effectiveSelectedManaCost(state, player, card, ZERO_MANA_COST, 0, 1, 0, tax);
  return applyMinimumSpellCost(state, withKicker(unkicked));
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
  const delveFodder =
    card.delve === true
      ? state.players[player].graveyard.filter(
          (id) => id !== oid && lookupObject(state.objects, id)?.zone === 'graveyard',
        ).length
      : 0;
  const improviseFodder = cardHasImprovise(state, player, card) ? improviseArtifactCount(state, player) : 0;
  const genericAssist = delveFodder + improviseFodder;
  const ceiling = availableMana(state, player) + genericAssist;
  for (let x = ceiling; x >= 0; x -= 1) {
    const cost = selectedCastingManaCost(state, player, card, x, 'mana', 0, oid);
    const payable =
      genericAssist > 0 ? { ...cost, generic: Math.max(0, cost.generic - genericAssist) } : cost;
    if (canPay(state, player, payable, [], card)) return x;
  }
  return null;
}
