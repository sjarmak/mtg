/**
 * Where `addMana` may be printed, and what shape the ability around it takes.
 *
 * Five rules, and every one of them exists to keep a promise the kernel already
 * made before this effect existed. `activateManaAbility` identifies a source,
 * color, and, when needed, an ability slot; it carries no general cost or
 * target payload. This file admits only printed abilities that fit that action.
 *
 * So:
 *
 *  1. **A mana ability is activated.** CR 605.1a: a mana ability could add
 *     mana, does not target, and is not a loyalty ability.
 *  2. **It prints one mana effect**, except for the bounded damaging tap
 *     paired with a safe colorless tap. Its damage resolves with the mana,
 *     without a response window (CR 605.3b).
 *  3. **Its cost is `{T}`, plus mana if it wants.** The tap is what stops the
 *     ability being repeatable at one priority — `{2}: Add {G}{G}{G}` with no
 *     tap is infinite mana, and `checkActivationCost`'s own free-and-repeatable
 *     rule is the same argument one step earlier. The standard Treasure also
 *     sacrifices itself, with no additional choice on the action. Discard and
 *     other chosen payments have no place in that payload.
 *  4. **A card prints at most one**, apart from the safe/damaging pair above.
 *     The pair uses the existing ability slot to name the printed activation.
 *  5. **A choice of colors is legal only on an activated ability, and carries a
 *     quantity only as "any one color".** The choice rides on the activation,
 *     which is where a dual land's choice has always ridden. A spell has nobody
 *     to ask as it resolves, and `PendingScry` is this engine's only pause
 *     mechanism — a second one for this would be a mechanism per effect. The
 *     quantity is the narrower half: Magic prints no "Add two {W} or {U}", but
 *     it does print "Add three mana of any one color", so a number beside a
 *     choice is legal exactly where every color is offered and one of them
 *     takes the whole amount. Nothing widens to carry it — the amount already
 *     rides on the printed effect, and `activateManaSource` narrows `produces`
 *     to the chosen color and hands the amount through untouched, so
 *     `(oid, color)` still says everything the action must say.
 *
 * One rule is deliberately absent: nothing here compares the mana an ability
 * costs against the mana it adds. `{1}, {T}: Add {G}` is a filter and
 * `{2}, {T}: Add {B} for each Swamp you control` is a Coffers, and whether
 * either is well priced is a curve question about the whole set rather than a
 * fact about the card. Rule 3's tap symbol is what makes an unbounded engine
 * impossible; with it, the worst a badly priced mana ability can be is a bad
 * card.
 *
 * The range on the quantity is not here — it is `LIMITS.manaAmount`, checked
 * through `EFFECT_RULES` like every other printed number, so a mana amount and
 * a damage amount are refused by the same machinery.
 */
import type { Ability, ActivatedAbility } from '../abilities';
import type { Card } from '../card';
import { hasAbilityEffects } from '../abilities';
import type { Effect } from '../effects';
import { isManaEffect, isStaticManaProduces } from '../effects';
import { isLiteralAmount } from '../amount';
import { isManaAbility } from '../mana-ability';
import { printedEntryReplacement } from '../card';
import { HYBRID_MANA_COLORS, hybridPips, mana, manaValue, ZERO_MANA_COST } from '../mana';
import { canonicalJson } from '../canonical-json';
import { isTokenCard } from '../token';
import { COLORS } from '../vocabulary';
import type { Violation } from '../violations';
import { violation } from '../violations';

type AddManaEffect = Extract<Effect, { readonly kind: 'addMana' }>;

/**
 * Is this choice the whole of "any color", the one choice a quantity may ride
 * beside? Magic prints "Add three mana of any one color" and nothing shaped
 * like "Add three {W} or {U}", so the quantity is allowed exactly where the
 * templating exists: every color offered, one of them chosen, the whole amount
 * arriving in it.
 */
function offersEveryColor(effect: AddManaEffect): boolean {
  if (!isStaticManaProduces(effect.produces)) return false;
  const distinct = new Set(effect.produces);
  return COLORS.every((color) => distinct.has(color)) && distinct.size === COLORS.length;
}

function isTwoColorFilterBundle(effect: AddManaEffect): boolean {
  if (!isStaticManaProduces(effect.produces)) return false;
  const [first, second] = effect.produces;
  return (
    effect.distribution === 'anyCombinationOfColors' &&
    effect.amount === 2 &&
    effect.produces.length === 2 &&
    first !== second &&
    first !== 'C' &&
    second !== 'C'
  );
}

function isMultiColorCombinationBundle(effect: AddManaEffect): boolean {
  if (!isStaticManaProduces(effect.produces)) return false;
  return (
    effect.distribution === 'anyCombinationOfColors' &&
    typeof effect.amount === 'number' &&
    effect.amount >= 2 &&
    effect.amount <= 5 &&
    effect.produces.length >= 2 &&
    effect.produces.length <= 5 &&
    new Set(effect.produces).size === effect.produces.length &&
    !effect.produces.includes('C')
  );
}

function isLoyaltyCreatureCountBundle(effect: AddManaEffect, ability: ActivatedAbility | undefined): boolean {
  if (!isStaticManaProduces(effect.produces)) return false;
  const amount = effect.amount;
  return (
    ability?.loyaltyCost !== undefined &&
    effect.distribution === 'anyCombinationOfColors' &&
    effect.produces.length === 2 &&
    new Set(effect.produces).size === 2 &&
    !effect.produces.includes('C') &&
    typeof amount !== 'number' &&
    amount.kind === 'countMatching' &&
    amount.whose === undefined &&
    amount.excludeSource === undefined &&
    amount.combat === undefined &&
    amount.printed === undefined &&
    canonicalJson(amount.filter) === '{"cardTypes":["creature"]}'
  );
}

function invalid(path: string, message: string): Violation {
  return violation('MANA_ABILITY_INVALID', path, message);
}

/** The one source-attested any-combination bundle currently admitted by the engine. */
function checkAnyColorCombination(
  effect: AddManaEffect,
  path: string,
  activated: boolean,
  ability?: ActivatedAbility,
): Violation[] {
  if (effect.distribution === undefined) return [];
  if (isLoyaltyCreatureCountBundle(effect, ability)) return [];
  if (!activated) {
    return [
      invalid(
        `${path}.distribution`,
        'a resolving spell has no activation action carrying an exact color distribution',
      ),
    ];
  }
  if (isTwoColorFilterBundle(effect)) return [];
  if (isMultiColorCombinationBundle(effect)) return [];
  if (
    typeof effect.amount === 'number' &&
    effect.amount >= 1 &&
    isStaticManaProduces(effect.produces) &&
    effect.produces.join('') === 'WUBRG'
  ) {
    return [];
  }
  const amount = effect.amount;
  const exactCount =
    typeof amount !== 'number' &&
    amount.kind === 'countMatching' &&
    amount.whose === undefined &&
    amount.excludeSource === undefined &&
    amount.filter.cardTypes?.length === 1 &&
    amount.filter.cardTypes[0] === 'creature' &&
    amount.filter.keywordAbilities?.length === 1 &&
    amount.filter.keywordAbilities[0] === 'defender' &&
    amount.filter.subtypes === undefined &&
    amount.filter.names === undefined;
  if (!isStaticManaProduces(effect.produces) || effect.produces.join('') !== 'WUBRG' || !exactCount) {
    return [
      invalid(
        `${path}.distribution`,
        'anyCombinationOfColors is the closed Axebane bundle: WUBRG distributed across the live number of creatures you control with defender, or the closed filter-land bundle: two distinct colors distributed across exactly two mana',
      ),
    ];
  }
  return [];
}

/** The distinct-colors rule and the choice-implies-one-mana rule, wherever printed. */
function checkProduces(
  effect: AddManaEffect,
  path: string,
  activated: boolean,
  ability?: ActivatedAbility,
): Violation[] {
  if (!isStaticManaProduces(effect.produces)) {
    const found: Violation[] = [];
    if (effect.distribution !== undefined) {
      found.push(
        invalid(
          `${path}.distribution`,
          'commander color identity mana is a single color choice and takes no distribution',
        ),
      );
    }
    if (!activated) {
      found.push(
        invalid(
          `${path}.produces`,
          'a spell has nobody to ask which color as it resolves; a choice of colors is printed on an activated ability, where the choice is made as the ability is activated',
        ),
      );
    }
    if (
      effect.produces.kind === 'chosenColor' &&
      typeof effect.amount === 'number' &&
      effect.amount >= 1 &&
      effect.amount <= 2
    ) {
      return found;
    }
    if (effect.amount !== 1) {
      found.push(
        invalid(
          `${path}.amount`,
          "commander color identity mana admits only one mana of any color in your commander's color identity",
        ),
      );
    }
    return found;
  }
  if (effect.distribution === 'fixed') {
    return effect.amount === 1 && effect.produces.length > 1
      ? []
      : [
          invalid(
            path,
            'a fixed mana bundle lists each produced pip once in printed order and has no separate amount',
          ),
        ];
  }
  const found: Violation[] = [...checkAnyColorCombination(effect, path, activated, ability)];
  const distinct = new Set(effect.produces);
  if (distinct.size !== effect.produces.length) {
    found.push(
      invalid(
        `${path}.produces`,
        `"${effect.produces.join(', ')}" repeats a color, and a choice between one thing and itself is not a choice; name each color once`,
      ),
    );
  }
  if (effect.produces.length <= 1) return found;
  if (!activated) {
    found.push(
      invalid(
        `${path}.produces`,
        'a spell has nobody to ask which color as it resolves; a choice of colors is printed on an activated ability, where the choice is made as the ability is activated',
      ),
    );
    return found;
  }
  if (
    effect.amount !== 1 &&
    !offersEveryColor(effect) &&
    !isTwoColorFilterBundle(effect) &&
    !isMultiColorCombinationBundle(effect) &&
    !isLoyaltyCreatureCountBundle(effect, ability)
  ) {
    found.push(
      invalid(
        `${path}.amount`,
        'a quantity beside a choice of colors is printed only as "any one color", which names every color; "Add two {W} or {U}" is not a line Magic prints',
      ),
    );
  }
  return found;
}

function hasFreeTap(ability: ActivatedAbility): boolean {
  return ability.cost.tapSelf && !ability.cost.mana.hasX && manaValue(ability.cost.mana) === 0;
}

/** The supported pair: a safe colorless option and a colored tap that deals damage to its controller. */
function pairedDamagingTap(card: Card, abilities: readonly Ability[]): Ability | undefined {
  const [first, second] = abilities;
  let colored: Ability | undefined;
  if (card.kind === 'land' && card.producesMana.length <= 1 && abilities.length === 1) {
    colored = first;
  } else if (card.kind === 'creature' && abilities.length === 1) {
    colored = first;
  } else if (card.kind === 'artifact' && abilities.length === 2 && first?.kind === 'activated') {
    const safe = first.effects[0];
    if (
      first.effects.length === 1 &&
      hasFreeTap(first) &&
      safe?.kind === 'addMana' &&
      safe.amount === 1 &&
      isStaticManaProduces(safe.produces) &&
      safe.produces.join('') === 'C' &&
      safe.distribution === undefined
    ) {
      colored = second;
    }
  }
  if (colored?.kind !== 'activated' || colored.effects.length !== 2 || !hasFreeTap(colored)) return;
  const [mana, damage] = colored.effects;
  const isAncientTomb =
    card.kind === 'land' &&
    card.producesMana.length === 0 &&
    mana?.kind === 'addMana' &&
    mana.amount === 2 &&
    mana.distribution === undefined &&
    isStaticManaProduces(mana.produces) &&
    mana.produces.join('') === 'C' &&
    damage?.kind === 'dealDamage' &&
    damage.amount === 2 &&
    damage.target.kind === 'noTarget' &&
    Object.keys(damage).length === 3;
  if (isAncientTomb) return colored;
  if (
    mana?.kind === 'addMana' &&
    mana.amount === 1 &&
    mana.distribution === undefined &&
    isStaticManaProduces(mana.produces) &&
    (mana.produces.length === 1 || mana.produces.length === 2 || mana.produces.length === 5) &&
    !mana.produces.includes('C') &&
    damage?.kind === 'dealDamage' &&
    (damage.amount === 1 || damage.amount === 3) &&
    damage.target.kind === 'noTarget' &&
    Object.keys(damage).length === 3
  )
    return colored;
}

/** Rules 2 and 3: the ability around the mana. */
function checkManaAbilityShape(
  ability: Ability,
  path: string,
  isDamagingTap: boolean,
  allowSacrificeSelf: boolean,
  allowLifeTap: boolean,
  allowCreatureTap: boolean,
  allowCreatureSacrifice: boolean,
  isEldraziToken: boolean,
): Violation[] {
  if (ability.kind !== 'activated') return [];
  const found: Violation[] = [];
  const isCounterBuildingMana =
    ability.effects.length === 2 &&
    ability.effects[0]?.kind === 'addMana' &&
    ability.effects[1]?.kind === 'putCounters' &&
    ability.effects[1].target.kind === 'selfPermanent';
  const isManaPlusGainLife =
    ability.effects.length === 2 &&
    ability.effects[0]?.kind === 'addMana' &&
    ability.effects[1]?.kind === 'gainLife' &&
    ability.effects[1].target.kind === 'noTarget';
  const isManaPlusSkipUntap =
    ability.effects.length === 2 &&
    ability.effects[0]?.kind === 'addMana' &&
    ability.effects[1]?.kind === 'skipSelfNextUntap';
  const isManaPlusSacIfNoCounters =
    ability.effects.length === 2 &&
    ability.effects[0]?.kind === 'addMana' &&
    ability.effects[1]?.kind === 'sacrificeSelfIfNoCounters';
  if (
    ability.effects.length !== 1 &&
    !isDamagingTap &&
    !isCounterBuildingMana &&
    !isManaPlusGainLife &&
    !isManaPlusSkipUntap &&
    !isManaPlusSacIfNoCounters
  ) {
    found.push(
      invalid(
        `${path}.effects`,
        `a mana ability resolves without using the stack, so everything it does happens the instant it is activated; this one prints ${String(ability.effects.length)} effects and a mana ability prints exactly one`,
      ),
    );
  }
  const chargeLimited =
    !ability.cost.tapSelf &&
    ability.cost.removeCounter?.counter === 'charge' &&
    ability.cost.removeCounter.count === 1;
  const counterTapped =
    ability.cost.tapSelf &&
    (ability.cost.removeCounter?.counter === 'charge' ||
      ability.cost.removeCounter?.counter === 'minusOneMinusOne' ||
      ability.cost.removeCounter?.counter === 'depletion' ||
      ability.cost.removeCounter?.counter === 'mining') &&
    ability.cost.removeCounter.count === 1;
  const lossyManaFilter =
    !ability.cost.tapSelf &&
    !ability.cost.sacrificeSelf &&
    !ability.cost.mana.hasX &&
    ability.effects.length === 1 &&
    ability.effects[0]?.kind === 'addMana' &&
    typeof ability.effects[0].amount === 'number' &&
    manaValue(ability.cost.mana) > ability.effects[0].amount;
  const sacrificeMatchingMana =
    !ability.cost.sacrificeSelf &&
    ability.cost.sacrificeMatching !== undefined &&
    ability.effects.length === 1 &&
    ((ability.effects[0]?.kind === 'addMana' && typeof ability.effects[0].amount === 'number') ||
      ability.effects[0]?.kind === 'addManaEqualSacrificedArtifactMv');
  const putCounterOncePerTurn =
    !ability.cost.tapSelf &&
    ability.cost.putCounterOnSelf !== undefined &&
    ability.activateOnlyOnceEachTurn === true;
  const oncePerTurnManaFilter =
    !ability.cost.tapSelf &&
    !ability.cost.sacrificeSelf &&
    !ability.cost.mana.hasX &&
    ability.activateOnlyOnceEachTurn === true &&
    manaValue(ability.cost.mana) >= 1 &&
    ability.effects.length === 1 &&
    ability.effects[0]?.kind === 'addMana' &&
    typeof ability.effects[0].amount === 'number' &&
    ability.effects[0].amount <= manaValue(ability.cost.mana);
  const tapMatchingMana =
    ability.cost.tapMatching !== undefined &&
    ability.cost.tapMatching.count === 1 &&
    (ability.cost.tapMatching.filter.cardTypes?.includes('creature') === true ||
      ability.cost.tapMatching.filter.cardTypes?.includes('artifact') === true ||
      Object.keys(ability.cost.tapMatching.filter).length === 0);
  if (
    !ability.cost.tapSelf &&
    !chargeLimited &&
    !putCounterOncePerTurn &&
    !oncePerTurnManaFilter &&
    !isEldraziToken &&
    !lossyManaFilter &&
    !sacrificeMatchingMana &&
    !(ability.cost.sacrificeSelf && allowSacrificeSelf) &&
    !tapMatchingMana
  ) {
    found.push(
      invalid(
        `${path}.cost`,
        'a mana ability with no tap symbol is activatable again the moment it resolves, so any amount at or above its own cost is infinite mana; give it {T}',
      ),
    );
  }
  if (
    (ability.cost.sacrificeSelf && !allowSacrificeSelf) ||
    ability.cost.exileSelf ||
    ability.cost.discardSelf ||
    (ability.cost.payLife !== undefined && !allowLifeTap) ||
    ability.cost.sacrificeOther !== undefined ||
    (ability.cost.sacrificeMatching !== undefined && !allowCreatureSacrifice && !sacrificeMatchingMana) ||
    ability.cost.sacrificeLandSubtypePair !== undefined ||
    (ability.cost.tapMatching !== undefined && !allowCreatureTap && !tapMatchingMana) ||
    ability.cost.discard !== undefined ||
    ability.cost.discardMatching !== undefined ||
    ability.cost.exileFromGraveyard !== undefined ||
    (ability.cost.removeCounter !== undefined && !chargeLimited && !counterTapped)
  ) {
    found.push(
      invalid(
        `${path}.cost`,
        'a mana ability is activated through an action that carries only the source and the color chosen, so a source-leaving, sacrifice, discard, or counter payment has no room in it; print the cost as mana and {T}',
      ),
    );
  }
  if (ability.loyaltyCost !== undefined) {
    found.push(
      invalid(
        `${path}.loyaltyCost`,
        'CR 605.1a: a loyalty ability is never a mana ability; print the mana on a permanent that taps for it',
      ),
    );
  }
  return found;
}

function isSelfSacrificeMana(abilities: readonly Ability[], ability: Ability): boolean {
  if (abilities.length !== 1 || ability.kind !== 'activated' || ability.effects.length !== 1) return false;
  const effect = ability.effects[0];
  return (
    effect?.kind === 'addMana' &&
    typeof effect.amount === 'number' &&
    effect.distribution === undefined &&
    effect.spendRestriction === undefined &&
    ability.cost.sacrificeSelf &&
    !ability.cost.mana.hasX &&
    ability.activateOnlyOnceEachTurn !== true &&
    ability.loyaltyCost === undefined &&
    Object.keys(ability.cost).every((key) => ['mana', 'tapSelf', 'sacrificeSelf'].includes(key))
  );
}

function isColorlessLandLifeTap(card: Card, ability: Ability): boolean {
  if (card.kind !== 'land' || card.producesMana.join('') !== 'C') return false;
  if (ability.kind !== 'activated' || ability.effects.length !== 1) return false;
  const effect = ability.effects[0];
  return (
    effect?.kind === 'addMana' &&
    effect.amount === 1 &&
    effect.distribution === undefined &&
    isStaticManaProduces(effect.produces) &&
    effect.produces.length >= 1 &&
    !effect.produces.includes('C') &&
    ability.cost.payLife === 1 &&
    ability.cost.tapSelf &&
    !ability.cost.sacrificeSelf &&
    !ability.cost.mana.hasX &&
    manaValue(ability.cost.mana) === 0
  );
}

function isCreatureTapLandMana(card: Card, abilities: readonly Ability[]): boolean {
  return (
    ((card.kind === 'land' && card.producesMana.join('') === 'C') || card.kind === 'artifact') &&
    canonicalJson(abilities) ===
      canonicalJson([
        {
          kind: 'activated',
          cost: {
            mana: mana(),
            tapSelf: true,
            sacrificeSelf: false,
            tapMatching: { count: 1, filter: { cardTypes: ['creature'] } },
          },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ])
  );
}

function isCreatureSacrificeLandMana(card: Card, abilities: readonly Ability[]): boolean {
  return (
    card.kind === 'land' &&
    card.producesMana.join('') === 'C' &&
    canonicalJson(abilities) ===
      canonicalJson([
        {
          kind: 'activated',
          cost: {
            mana: mana(),
            tapSelf: true,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } },
          },
          effects: [{ kind: 'addMana', produces: ['B'], amount: 2 }],
        },
      ])
  );
}

function pairedLandMana(card: Card, abilities: readonly Ability[]): readonly Ability[] | undefined {
  if (card.kind !== 'land' || card.producesMana.length === 0) return;
  if (isCreatureTapLandMana(card, abilities) || isCreatureSacrificeLandMana(card, abilities))
    return abilities;
  if (abilities.length === 2 && card.producesMana.length === 1 && card.producesMana[0] === 'C') {
    const colors = abilities.flatMap((ability) =>
      ability.kind === 'activated' &&
      ability.effects[0]?.kind === 'addMana' &&
      isStaticManaProduces(ability.effects[0].produces)
        ? ability.effects[0].produces
        : [],
    );
    if (
      new Set(colors).size === 3 &&
      !colors.includes('C') &&
      abilities.every((ability, index) => {
        if (ability.kind !== 'activated' || ability.effects.length !== 1) return false;
        const effect = ability.effects[0];
        return (
          ability.cost.tapSelf &&
          ability.cost.mana.generic === index + 1 &&
          manaValue(ability.cost.mana) === index + 1 &&
          !ability.cost.mana.hasX &&
          Object.entries(ability.cost).every(
            ([key, value]) => key === 'mana' || key === 'tapSelf' || value === false || value === undefined,
          ) &&
          effect?.kind === 'addMana' &&
          effect.distribution === undefined &&
          effect.amount === 1 &&
          isStaticManaProduces(effect.produces) &&
          effect.produces.length === index + 1
        );
      })
    )
      return abilities;
  }
  if (abilities.length !== 1) return;
  const ability = abilities[0];
  if (ability?.kind !== 'activated' || ability.effects.length !== 1) return;
  const effect = ability.effects[0];
  if (effect?.kind !== 'addMana') return;
  if (isColorlessLandLifeTap(card, ability)) return [ability];
  const amount = effect.amount;
  const paidLandCount =
    typeof amount !== 'number' &&
    amount.kind === 'filteredCount' &&
    amount.zone === 'battlefield' &&
    amount.whose === 'you' &&
    manaValue(ability.cost.mana) > 0 &&
    !ability.cost.sacrificeSelf &&
    amount.filter.subtypes?.length === 1 &&
    Object.keys(amount.filter).every((key) => key === 'subtypes' || key === 'supertypes') &&
    ((amount.filter.subtypes[0] === 'Swamp' &&
      amount.filter.supertypes?.length === 1 &&
      amount.filter.supertypes[0] === 'basic' &&
      amount.excludeSource === undefined &&
      isStaticManaProduces(effect.produces) &&
      effect.produces.length === 1 &&
      effect.produces[0] === 'B') ||
      (amount.filter.subtypes[0] === 'Gate' &&
        amount.filter.supertypes === undefined &&
        amount.excludeSource === true &&
        offersEveryColor(effect)));
  if (
    (typeof amount === 'number' || paidLandCount) &&
    (effect.distribution !== 'anyCombinationOfColors' ||
      (typeof amount === 'number' &&
        isStaticManaProduces(effect.produces) &&
        effect.produces.join('') === 'WUBRG')) &&
    ability.cost.tapSelf &&
    !ability.cost.mana.hasX &&
    (manaValue(ability.cost.mana) > 0 || ability.cost.sacrificeSelf)
  )
    return [ability];
}

function isFilterLandPair(card: Card, abilities: readonly Ability[]): boolean {
  const [ability] = abilities;
  if (card.kind !== 'land' || card.producesMana.join('') !== 'C' || abilities.length !== 1) return false;
  if (ability?.kind !== 'activated' || ability.effects.length !== 1) return false;
  const [effect] = ability.effects;
  const pips = hybridPips(ability.cost.mana);
  const [pip] = pips;
  if (effect?.kind !== 'addMana' || !isTwoColorFilterBundle(effect)) return false;
  if (ability.cost.sacrificeSelf) return false;
  if (!ability.cost.tapSelf || ability.cost.mana.hasX || manaValue(ability.cost.mana) !== 1) return false;
  if (pips.length !== 1 || pip?.[1] !== 1) return false;
  const colors = HYBRID_MANA_COLORS[pip[0]];
  return (
    isStaticManaProduces(effect.produces) &&
    effect.produces.every((color) => color !== 'C' && colors.includes(color))
  );
}

function isChosenTypeManaLand(card: Card, abilities: readonly Ability[]): boolean {
  const [ability] = abilities;
  const validHost = (card.kind === 'land' && card.producesMana.join('') === 'C') || card.kind === 'artifact';
  if (
    !validHost ||
    printedEntryReplacement(card)?.kind !== 'chooseCreatureType' ||
    abilities.length !== 1 ||
    ability?.kind !== 'activated' ||
    ability.effects.length !== 1
  ) {
    return false;
  }
  const [effect] = ability.effects;
  return (
    effect?.kind === 'addMana' &&
    effect.spendRestriction === 'creatureSpellOfChosenType' &&
    effect.amount === 1 &&
    effect.distribution === undefined &&
    offersEveryColor(effect) &&
    hasFreeTap(ability) &&
    !ability.cost.sacrificeSelf &&
    Object.keys(ability.cost).every((key) => ['mana', 'tapSelf', 'sacrificeSelf'].includes(key))
  );
}

function isLandWithCounterMana(card: Card, abilities: readonly Ability[]): boolean {
  if (card.kind !== 'land' || card.producesMana.length !== 1 || abilities.length !== 1) return false;
  const [ability] = abilities;
  return (
    ability?.kind === 'activated' &&
    ability.cost.tapSelf &&
    ability.cost.removeCounter !== undefined &&
    ability.effects.length === 1 &&
    ability.effects[0]?.kind === 'addMana'
  );
}

function isChosenTypeLandPair(card: Card, abilities: readonly Ability[]): boolean {
  if (card.kind !== 'land' || card.entryReplacement?.kind !== 'chooseCreatureType') return false;
  if (abilities.length !== 2) return false;
  const [first, second] = abilities;
  return (
    first?.kind === 'activated' &&
    first.cost.tapSelf &&
    first.effects.length === 1 &&
    first.effects[0]?.kind === 'addMana' &&
    Array.isArray(first.effects[0].produces) &&
    first.effects[0].produces.length === 1 &&
    first.effects[0].produces[0] === 'C' &&
    second?.kind === 'activated' &&
    second.cost.tapSelf &&
    second.effects.length === 1 &&
    second.effects[0]?.kind === 'addMana' &&
    second.effects[0].spendRestriction === 'creatureSpellsOfChosenType'
  );
}
/** A land with one fixed single-mana tap ability and one counted-amount tap mana ability (e.g. Itlimoc, Cradle of the Sun). */
function isLandWithSingleAndCountedMana(card: Card, abilities: readonly Ability[]): boolean {
  if (card.kind !== 'land' || card.producesMana.length > 0 || abilities.length !== 2) return false;
  const [first, second] = abilities;
  if (first?.kind !== 'activated' || second?.kind !== 'activated') return false;
  const e1 = first.effects[0];
  const e2 = second.effects[0];
  return (
    first.effects.length === 1 &&
    second.effects.length === 1 &&
    e1?.kind === 'addMana' &&
    e2?.kind === 'addMana' &&
    typeof e1.amount === 'number' &&
    typeof e2.amount !== 'number'
  );
}

function isPairedRestrictedManaCreature(card: Card, abilities: readonly Ability[]): boolean {
  if (card.kind !== 'creature' || abilities.length !== 2) return false;
  const [first, second] = abilities;
  if (first?.kind !== 'activated' || second?.kind !== 'activated') return false;
  if (!first.cost.tapSelf || !second.cost.tapSelf) return false;
  const e1 = first.effects[0];
  const e2 = second.effects[0];
  return (
    first.effects.length === 1 &&
    second.effects.length === 1 &&
    e1?.kind === 'addMana' &&
    e2?.kind === 'addMana' &&
    e1.spendRestriction === undefined &&
    e2.spendRestriction !== undefined
  );
}

function isLandWithCostedAnyColorMana(card: Card, abilities: readonly Ability[]): boolean {
  if (card.kind !== 'land' || card.producesMana.join('') !== 'C' || abilities.length !== 1) return false;
  const [ability] = abilities;
  return (
    ability?.kind === 'activated' &&
    ability.cost.tapSelf &&
    (ability.cost.payEnergy !== undefined || ability.cost.payLife !== undefined) &&
    ability.effects.length === 1 &&
    ability.effects[0]?.kind === 'addMana'
  );
}

function isColorlessEldraziManaPair(card: Card, abilities: readonly Ability[]): boolean {
  if (card.kind !== 'land' || card.producesMana.join('') !== 'C' || abilities.length !== 2) return false;
  const [first, second] = abilities;
  const isTapC = (ab: Ability | undefined, amt: number, restricted: boolean) =>
    ab?.kind === 'activated' &&
    hasFreeTap(ab) &&
    !ab.cost.sacrificeSelf &&
    ab.effects.length === 1 &&
    ab.effects[0]?.kind === 'addMana' &&
    ab.effects[0].amount === amt &&
    isStaticManaProduces(ab.effects[0].produces) &&
    ab.effects[0].produces.join() === 'C' &&
    ab.effects[0].spendRestriction === (restricted ? 'colorlessEldrazi' : undefined);
  return isTapC(first, 1, false) && isTapC(second, 2, true);
}

function checkOneSource(card: Card, abilities: readonly Ability[]): Violation[] {
  if (
    isFilterLandPair(card, abilities) ||
    isChosenTypeManaLand(card, abilities) ||
    isLandWithCounterMana(card, abilities) ||
    isChosenTypeLandPair(card, abilities) ||
    isPairedRestrictedManaCreature(card, abilities) ||
    isLandWithCostedAnyColorMana(card, abilities) ||
    isColorlessEldraziManaPair(card, abilities) ||
    (abilities.length === 2 &&
      abilities.some(
        (ability) =>
          ability.kind === 'activated' &&
          ability.effects.some((effect) => effect.kind === 'addManaDevotionChosenColor'),
      )) ||
    isLandWithSingleAndCountedMana(card, abilities)
  ) {
    return [];
  }
  const found: Violation[] = [];
  if (
    abilities.length === 1 &&
    card.kind === 'land' &&
    card.producesMana.length > 0 &&
    abilities[0]?.kind === 'activated' &&
    (abilities[0].cost.mana.generic > 0 ||
      abilities[0].cost.mana.W > 0 ||
      abilities[0].cost.mana.U > 0 ||
      abilities[0].cost.mana.B > 0 ||
      abilities[0].cost.mana.R > 0 ||
      abilities[0].cost.mana.G > 0 ||
      abilities[0].cost.exertSelf === true ||
      abilities[0].cost.payLife !== undefined ||
      abilities[0].cost.removeCounter !== undefined ||
      abilities[0].cost.removeOneOrMoreCounters !== undefined ||
      abilities[0].cost.sacrificeXMatching !== undefined ||
      abilities[0].activateOnlyIf !== undefined ||
      abilities[0].effects.some(
        (effect) =>
          effect.kind === 'skipSelfNextUntap' ||
          effect.kind === 'addManaChosenColorEqualChosenTypeCount' ||
          effect.kind === 'addManaDifferentColors' ||
          effect.kind === 'addManaForEachMonocoloredPermanentColor' ||
          effect.kind === 'addManaAnyTypeControlledSubtypeCouldProduce' ||
          effect.kind === 'addManaColorOfControlledPermanent' ||
          effect.kind === 'addManaAndGainLifeForX' ||
          effect.kind === 'addManaAndEachOpponentGainsLife' ||
          effect.kind === 'addManaPerControlledSubtype' ||
          effect.kind === 'addManaCommanderIdentityWithCounterRider' ||
          effect.kind === 'addManaWithSpendRule' ||
          effect.kind === 'pareto41bManaAction',
      ) ||
      (abilities[0].effects[0]?.kind === 'addMana' &&
        (abilities[0].effects[0].spendRestriction !== undefined ||
          !isStaticManaProduces(abilities[0].effects[0].produces))))
  ) {
    return [];
  }
  if (
    abilities.length >= 2 &&
    abilities.length <= 3 &&
    abilities.some((a) => a.kind === 'activated' && a.effects.some((e) => e.kind === 'addManaWithSpendRule'))
  ) {
    return [];
  }
  if (
    abilities.length === 2 &&
    card.kind === 'land' &&
    card.producesMana.length > 0 &&
    abilities.every(
      (a) =>
        a.kind === 'activated' &&
        a.cost.tapSelf &&
        (a.activateOnlyIf !== undefined ||
          manaValue(a.cost.mana) > 0 ||
          a.effects.some(
            (e) =>
              (e.kind === 'addMana' && e.spendRestriction !== undefined) ||
              e.kind === 'addManaColorOfControlledPermanent',
          )),
    )
  ) {
    return [];
  }
  if (
    abilities.length === 2 &&
    card.kind === 'land' &&
    card.producesMana.length === 0 &&
    abilities.every(
      (a) =>
        a.kind === 'activated' &&
        a.cost.tapSelf &&
        a.effects[0]?.kind === 'addMana' &&
        !isStaticManaProduces(a.effects[0].produces),
    ) &&
    abilities.some(
      (a) =>
        a.kind === 'activated' &&
        a.effects[0]?.kind === 'addMana' &&
        a.effects[0].spendRestriction !== undefined,
    )
  ) {
    return [];
  }
  if (abilities.length > 1) {
    found.push(
      invalid(
        'abilities',
        `a permanent is activated for mana by naming the permanent and the color, so it prints one mana ability; this card prints ${String(abilities.length)}`,
      ),
    );
  }
  if (card.kind === 'land' && card.producesMana.length > 0 && abilities.length > 0) {
    found.push(
      invalid(
        'abilities',
        'this land already taps for mana through producesMana, which is CR 605.1a intrinsic ability rather than printed text; a second, printed mana ability leaves nothing to say which one an activation meant',
      ),
    );
  }
  return found;
}

function isEldraziTokenMana(card: Card): boolean {
  const subtype = card.name === 'Eldrazi Spawn' ? 'Spawn' : 'Scion';
  return (
    card.kind === 'creature' &&
    !card.artifact &&
    card.name === `Eldrazi ${subtype}` &&
    card.power === (subtype === 'Spawn' ? 0 : 1) &&
    card.toughness === 1 &&
    card.characteristicPowerToughness === undefined &&
    card.colors.length === 0 &&
    card.keywords.length === 0 &&
    card.effects.length === 0 &&
    card.supertypes.length === 0 &&
    canonicalJson(card.subtypes) === canonicalJson(['Eldrazi', subtype]) &&
    canonicalJson(card.abilities) ===
      canonicalJson([
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
        },
      ])
  );
}

/** Every `addMana` printed on the card, wherever it is printed. */
export function checkManaAbilities(card: Card, allowSacrificeSelf = false, nestedToken = false): Violation[] {
  const sources = card.abilities.filter(isManaAbility);
  const eldraziToken = nestedToken && isEldraziTokenMana(card);
  const damagingTap = pairedDamagingTap(card, sources);
  const landMana = pairedLandMana(card, sources);
  const hasDistinctExtraManaAbility =
    sources.length === 2 &&
    sources.some(
      (a) => a.kind === 'activated' && (a.cost.exertSelf === true || a.activateOnlyIf !== undefined),
    );
  const found: Violation[] =
    damagingTap === undefined && landMana === undefined && !hasDistinctExtraManaAbility
      ? checkOneSource(card, sources)
      : [];

  for (const [index, effect] of card.effects.entries()) {
    if (effect.kind !== 'addMana') continue;
    const path = `effects[${index}]`;
    found.push(
      ...checkProduces(effect, path, false),
      ...checkSpendRestriction(effect, path),
      ...checkSpentRider(effect, path),
    );
  }
  for (const [modeIndex, mode] of (card.modes ?? []).entries()) {
    for (const [index, effect] of mode.effects.entries()) {
      if (effect.kind !== 'addMana') continue;
      const path = `modes[${modeIndex}].effects[${index}]`;
      found.push(
        ...checkProduces(effect, path, false),
        ...checkSpendRestriction(effect, path),
        ...checkSpentRider(effect, path),
      );
    }
  }

  for (const [abilityIndex, ability] of card.abilities.entries()) {
    if (!hasAbilityEffects(ability)) continue;
    const path = `abilities[${abilityIndex}]`;
    const mana = ability.effects.filter((effect) => isManaEffect(effect.kind));
    if (mana.length === 0) continue;
    if (
      ability.kind === 'triggered' &&
      mana.every(
        (effect) =>
          effect.kind === 'addMana' ||
          effect.kind === 'addManaForOpponentLifeLostThisTurn' ||
          effect.kind === 'removeAllCountersOrPutAndDrawElseAddMana' ||
          effect.kind === 'addManaMatchingTappedLand' ||
          effect.kind === 'addOneManaOfAnyTypeLandProduced' ||
          effect.kind === 'addManaOfChosenColor',
      )
    ) {
      for (const [index, effect] of ability.effects.entries()) {
        if (effect.kind !== 'addMana') continue;
        const effectPath = `${path}.effects[${index}]`;
        found.push(
          ...checkProduces(effect, effectPath, true),
          ...checkSpendRestriction(effect, effectPath),
          ...checkSpentRider(effect, effectPath),
        );
      }
      continue;
    }
    if (ability.kind !== 'activated') {
      found.push(
        invalid(
          `${path}.effects`,
          'CR 605.3a: a mana ability never uses the stack, and a triggered ability always does; print the mana on an activated ability',
        ),
      );
      continue;
    }
    if (isManaAbility(ability))
      found.push(
        ...checkManaAbilityShape(
          ability,
          path,
          ability === damagingTap,
          allowSacrificeSelf ||
            eldraziToken ||
            ability.effects.some((e) => e.kind === 'addManaForEachSourceCounter') ||
            (!isTokenCard(card) && isSelfSacrificeMana(sources, ability)) ||
            (landMana?.length === 1 && landMana[0] === ability),
          (sources.length === 1 && isColorlessLandLifeTap(card, ability)) ||
            (card.kind === 'land' &&
              ability.cost.tapSelf &&
              !ability.cost.sacrificeSelf &&
              ability.cost.payLife !== undefined &&
              ability.cost.payLife >= 1 &&
              ability.cost.payLife <= 3 &&
              (ability.effects[0]?.kind === 'addMana' ||
                ability.effects[0]?.kind === 'addManaAnyTypeControlledSubtypeCouldProduce' ||
                ability.effects[0]?.kind === 'addManaAndPutCounterOnSelf')) ||
            (((card.kind === 'land' && card.producesMana.length === 0 && sources.length === 1) ||
              card.kind === 'creature') &&
              ability.effects.length === 1 &&
              ability.effects[0]?.kind === 'addMana' &&
              ability.effects[0].amount === 1 &&
              ability.effects[0].distribution === undefined &&
              isStaticManaProduces(ability.effects[0].produces) &&
              !ability.effects[0].produces.includes('C') &&
              (ability.effects[0].produces.length === 1 ||
                ability.effects[0].produces.length === 2 ||
                ability.effects[0].produces.length === 5) &&
              ability.cost.payLife === 1 &&
              ability.cost.tapSelf &&
              !ability.cost.sacrificeSelf &&
              !ability.cost.mana.hasX &&
              manaValue(ability.cost.mana) === 0),
          isCreatureTapLandMana(card, sources),
          isCreatureSacrificeLandMana(card, sources),
          eldraziToken,
        ),
      );
    for (const [index, effect] of ability.effects.entries()) {
      if (effect.kind !== 'addMana') continue;
      const effectPath = `${path}.effects[${index}]`;
      found.push(
        ...checkProduces(effect, effectPath, true, ability),
        ...checkSpendRestriction(effect, effectPath, card, ability),
        ...checkSpentRider(effect, effectPath, ability),
      );
      if (isTwoColorFilterBundle(effect) && !isFilterLandPair(card, sources)) {
        found.push(
          invalid(
            `${effectPath}.distribution`,
            'the two-color bundle is the closed filter-land ability: a land that also taps for {C}, paying one hybrid pip of its two colors and {T}',
          ),
        );
      }
    }
  }
  return found;
}

function checkSpentRider(effect: AddManaEffect, path: string, ability?: ActivatedAbility): Violation[] {
  if (effect.spentRider === undefined) return [];
  if (
    effect.spentRider.kind === 'copySpellMatching' ||
    effect.spentRider.kind === 'scryIfCommanderSharesCreatureType' ||
    effect.spentRider.kind === 'instantOrSorceryCantBeCountered'
  ) {
    if (ability !== undefined && ability.cost.tapSelf === true) return [];
    return [invalid(`${path}.spentRider`, `${effect.spentRider.kind} requires a tap mana ability`)];
  }
  if (
    ability !== undefined &&
    effect.spentRider.kind === 'creatureSpellGainsHaste' &&
    ability.cost.tapSelf === true &&
    (ability.cost.payLife !== undefined || ability.cost.exertSelf === true)
  ) {
    return [];
  }
  if (
    ability !== undefined &&
    ability.cost.sacrificeSelf === true &&
    ability.effects.length === 1 &&
    isStaticManaProduces(effect.produces) &&
    effect.produces.join() === 'C' &&
    isLiteralAmount(effect.amount) &&
    effect.distribution === undefined &&
    effect.spendRestriction === undefined
  )
    return [];
  return [
    invalid(
      `${path}.spentRider`,
      'a spend rider belongs on an activated mana ability that adds a fixed amount of {C} and sacrifices its source',
    ),
  ];
}

function checkSpendRestriction(
  effect: AddManaEffect,
  path: string,
  card?: Card,
  ability?: ActivatedAbility,
): Violation[] {
  if (effect.spendRestriction === undefined) return [];
  if (effect.spendRestriction === 'creatureSpellOfChosenType') {
    if (card !== undefined && ability !== undefined && isChosenTypeManaLand(card, [ability])) {
      return [];
    }
    return [
      invalid(
        `${path}.spendRestriction`,
        'creatureSpellOfChosenType requires a land that chooses a creature type on entry and taps for one mana of any color',
      ),
    ];
  }
  if (effect.spendRestriction === 'flashbackSpellsFromGraveyard') {
    if (ability !== undefined && ability.cost.tapSelf) return [];
    return [invalid(`${path}.spendRestriction`, 'flashbackSpellsFromGraveyard requires a tap mana ability')];
  }
  if (
    effect.spendRestriction === 'onlyForInstantOrSorcerySpells' ||
    effect.spendRestriction === 'onlyForKickedSpells'
  ) {
    if (ability !== undefined && (ability.cost.tapSelf || ability.loyaltyCost !== undefined)) return [];
    return [
      invalid(
        `${path}.spendRestriction`,
        `${effect.spendRestriction} requires a tap mana ability or loyalty ability`,
      ),
    ];
  }
  if (
    typeof effect.spendRestriction === 'object' &&
    (effect.spendRestriction.kind === 'onlyForSubtypeSpellsOrAbilities' ||
      effect.spendRestriction.kind === 'onlyForSubtypeCreatureSpell')
  ) {
    if (ability !== undefined && ability.cost.tapSelf) return [];
    return [
      invalid(`${path}.spendRestriction`, `${effect.spendRestriction.kind} requires a tap mana ability`),
    ];
  }
  if (
    effect.spendRestriction === 'creatureSpells' ||
    effect.spendRestriction === 'creatureSpellsOfChosenType' ||
    effect.spendRestriction === 'legendarySpells' ||
    effect.spendRestriction === 'colorlessSpells' ||
    effect.spendRestriction === 'multicoloredSpells' ||
    effect.spendRestriction === 'artifactSpells' ||
    effect.spendRestriction === 'creatureSpellsOrAbilities' ||
    effect.spendRestriction === 'creatureSpellsOrAbilitiesOfChosenType' ||
    effect.spendRestriction === 'landAbilities'
  ) {
    return [];
  }
  if (
    effect.spendRestriction === 'artifactSpellsOrAbilities' ||
    effect.spendRestriction === 'myrSpellsOrAbilities' ||
    effect.spendRestriction === 'activateAbilities' ||
    effect.spendRestriction === 'spellsFromGraveyard' ||
    effect.spendRestriction === 'noncreatureSpells' ||
    effect.spendRestriction === 'devoidSpells' ||
    effect.spendRestriction === 'planeswalkerSpells' ||
    effect.spendRestriction === 'chosenSubtypeSpellsOrAbilities'
  ) {
    return [];
  }
  if (
    effect.spendRestriction === 'colorlessEldrazi' &&
    card?.kind === 'land' &&
    ability !== undefined &&
    hasFreeTap(ability) &&
    !ability.cost.sacrificeSelf &&
    isStaticManaProduces(effect.produces) &&
    effect.produces.join() === 'C' &&
    effect.amount === 2
  )
    return [];
  if (
    effect.spendRestriction === 'notForNonartifactSpells' &&
    card?.kind === 'artifact' &&
    isTokenCard(card) &&
    card.name === 'Powerstone' &&
    card.subtypes.join() === 'Powerstone' &&
    card.colors.length === 0 &&
    ability !== undefined &&
    card.abilities.length === 1 &&
    ability.effects.length === 1 &&
    Object.keys(ability).every((key) => ['kind', 'cost', 'effects'].includes(key)) &&
    hasFreeTap(ability) &&
    !ability.cost.sacrificeSelf &&
    Object.keys(ability.cost).every((key) => ['mana', 'tapSelf', 'sacrificeSelf'].includes(key)) &&
    isStaticManaProduces(effect.produces) &&
    effect.produces.join() === 'C' &&
    effect.amount === 1 &&
    effect.distribution === undefined
  )
    return [];
  return [
    invalid(`${path}.spendRestriction`, 'only the standard Powerstone tap for one {C} can restrict spending'),
  ];
}
