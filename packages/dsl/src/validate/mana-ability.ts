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
 *     mana, does not target, and is not a loyalty ability. A trigger that adds
 *     mana would have to use the stack, which CR 605.3a says a mana ability
 *     never does, so it is refused rather than run down a second path.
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
import { isManaEffect } from '../effects';
import { isManaAbility } from '../mana-ability';
import { manaValue } from '../mana';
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
  const distinct = new Set(effect.produces);
  return COLORS.every((color) => distinct.has(color)) && distinct.size === COLORS.length;
}

function invalid(path: string, message: string): Violation {
  return violation('MANA_ABILITY_INVALID', path, message);
}

/** The one source-attested any-combination bundle currently admitted by the engine. */
function checkAnyColorCombination(effect: AddManaEffect, path: string, activated: boolean): Violation[] {
  if (effect.distribution === undefined) return [];
  if (!activated) {
    return [
      invalid(
        `${path}.distribution`,
        'a resolving spell has no activation action carrying an exact color distribution',
      ),
    ];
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
  if (effect.produces.join('') !== 'WUBRG' || !exactCount) {
    return [
      invalid(
        `${path}.distribution`,
        'anyCombinationOfColors is the closed Axebane bundle: WUBRG distributed across the live number of creatures you control with defender',
      ),
    ];
  }
  return [];
}

/** The distinct-colors rule and the choice-implies-one-mana rule, wherever printed. */
function checkProduces(effect: AddManaEffect, path: string, activated: boolean): Violation[] {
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
  const found: Violation[] = [...checkAnyColorCombination(effect, path, activated)];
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
  if (effect.amount !== 1 && !offersEveryColor(effect)) {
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
  if (card.kind === 'land' && card.producesMana.join('') === 'C' && abilities.length === 1) {
    colored = first;
  } else if (card.kind === 'artifact' && abilities.length === 2 && first?.kind === 'activated') {
    const safe = first.effects[0];
    if (
      first.effects.length === 1 &&
      hasFreeTap(first) &&
      safe?.kind === 'addMana' &&
      safe.amount === 1 &&
      safe.produces.join('') === 'C' &&
      safe.distribution === undefined
    ) {
      colored = second;
    }
  }
  if (colored?.kind !== 'activated' || colored.effects.length !== 2 || !hasFreeTap(colored)) return;
  const [mana, damage] = colored.effects;
  if (
    mana?.kind === 'addMana' &&
    mana.amount === 1 &&
    mana.distribution === undefined &&
    (mana.produces.length === 2 || mana.produces.length === 5) &&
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
): Violation[] {
  if (ability.kind !== 'activated') return [];
  const found: Violation[] = [];
  if (ability.effects.length !== 1 && !isDamagingTap) {
    found.push(
      invalid(
        `${path}.effects`,
        `a mana ability resolves without using the stack, so everything it does happens the instant it is activated; this one prints ${String(ability.effects.length)} effects and a mana ability prints exactly one`,
      ),
    );
  }
  const chargeLimited =
    !ability.cost.tapSelf &&
    ability.activateOnlyOnceEachTurn === true &&
    ability.cost.removeCounter?.counter === 'charge' &&
    ability.cost.removeCounter.count === 1;
  if (!ability.cost.tapSelf && !chargeLimited) {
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
    ability.cost.payLife !== undefined ||
    ability.cost.sacrificeOther !== undefined ||
    ability.cost.sacrificeMatching !== undefined ||
    ability.cost.sacrificeLandSubtypePair !== undefined ||
    ability.cost.tapMatching !== undefined ||
    ability.cost.discard !== undefined ||
    ability.cost.discardMatching !== undefined ||
    (ability.cost.removeCounter !== undefined && !chargeLimited)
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

/** Rule 4: one mana source per card, except for a safe/damaging pair. */
function checkOneSource(card: Card, abilities: readonly Ability[]): Violation[] {
  const found: Violation[] = [];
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

/** Every `addMana` printed on the card, wherever it is printed. */
export function checkManaAbilities(card: Card, allowSacrificeSelf = false): Violation[] {
  const sources = card.abilities.filter(isManaAbility);
  const damagingTap = pairedDamagingTap(card, sources);
  const found: Violation[] = damagingTap === undefined ? checkOneSource(card, sources) : [];

  for (const [index, effect] of card.effects.entries()) {
    if (effect.kind !== 'addMana') continue;
    found.push(...checkProduces(effect, `effects[${index}]`, false));
  }
  for (const [modeIndex, mode] of (card.modes ?? []).entries()) {
    for (const [index, effect] of mode.effects.entries()) {
      if (effect.kind !== 'addMana') continue;
      found.push(...checkProduces(effect, `modes[${modeIndex}].effects[${index}]`, false));
    }
  }

  for (const [abilityIndex, ability] of card.abilities.entries()) {
    if (!hasAbilityEffects(ability)) continue;
    const path = `abilities[${abilityIndex}]`;
    const mana = ability.effects.filter((effect) => isManaEffect(effect.kind));
    if (mana.length === 0) continue;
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
      found.push(...checkManaAbilityShape(ability, path, ability === damagingTap, allowSacrificeSelf));
    for (const [index, effect] of ability.effects.entries()) {
      if (effect.kind !== 'addMana') continue;
      found.push(...checkProduces(effect, `${path}.effects[${index}]`, true));
    }
  }
  return found;
}
