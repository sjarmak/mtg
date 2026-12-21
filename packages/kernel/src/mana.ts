/**
 * Mana pools, mana abilities and cost payment.
 *
 * Two honest pieces of machinery, both required by the rules and both visible
 * in the event log:
 *
 *  - a real pool per player that empties at the end of every step and phase
 *    (CR 106.4), with the wasted amount logged;
 *  - a payment planner that decides which untapped sources to tap for a cost.
 *
 * Tapping a source for mana is available to agents as its own action, because
 * mana abilities are a legal thing to do with priority. Casting additionally
 * auto-taps whatever the pool is short by, using the plan below, so the agent's
 * action space stays about *plays* rather than about clicking lands.
 *
 * Which sources that plan spends is decided against the rest of the payer's own
 * hand — spend what the hand needs least — because a planner that sees only the
 * cost in front of it will pay a generic pip with the only Forest while a green
 * one-drop sits in hand. `planPayment` states the model and its limits.
 *
 * A source is *not* one mana. `tapPromise` is the whole of what the planner is
 * allowed to believe about a permanent, and it is deliberately a promise rather
 * than a reading of the board: a chosen color and a fixed count of it. Gilded
 * Lotus adds three of one color the player picks, so a planner whose candidate
 * model was `landProduces` — lands only, one mana per tap — could not pay `{5}`
 * off two of them and had no reason to give for the refusal, because it never
 * saw them. What `tapPromise` refuses to promise is listed on it.
 *
 * Still fully deterministic: same state, same taps, every time. The choice
 * among equally good lands is the first of them in board order — not a random
 * one and not a seeded one, which `firstOfEquals` explains — so `replaySession`
 * reproduces a game byte for byte and two identical Plains tap in the order
 * they were played.
 */
import { hasAttachmentModification } from './attach';
import { effectiveCardColors } from './families/wave21-kld-aer-helpers';
import type { ActivatedAbility, Amount, Card, Color, ManaCost, ManaProduces } from '@mtg/dsl';
import {
  BASIC_LAND_COLOR,
  BASIC_LAND_TYPES,
  cardColorIdentity,
  COLORS,
  isArtifact,
  isManaAbility,
  isPermanentCard,
  isStaticManaProduces,
  isTriggeredManaAbility,
  manaSourceColors,
  manaValue,
  renderAbility,
} from '@mtg/dsl';
import type { Action } from './actions';
import { counterCount } from './continuous';
import { printedCardSubtypes } from './characteristics';
import { evaluateAmount } from './effects';
import type { ObjectId, PlayerId } from './ids';
import { opponentOf } from './ids';
import {
  abilitiesOf,
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
} from './layers';
import { satisfiesTargetFilter } from './target-filter';
import { staticPlayerRuleApplies } from './player-rules';
import type { GameObject, GameState, ManaColor } from './state';
import { EMPTY_MANA_POOL, NOTHING_TALLIED } from './state';
import type { Trace } from './trace';
import { beginTrace, emit, playerOf, updatePlayer, withState } from './trace';
import { battlefieldObjects, tapObject } from './zones';
import { lookupObject } from './object-table';
import type { Candidate, PaymentPlan, PricedCandidate } from './mana-plan';
import {
  addMana,
  bonusManaTotal,
  buildPlanForCost,
  firstOfEquals,
  handReserve,
  NO_RESERVE,
  payFromPool,
  planWithPriced,
  poolTotal,
} from './mana-plan';

export type { PaymentPlan } from './mana-plan';
export { addMana, payFromPool, poolTotal } from './mana-plan';

/** Mana choices printed on a land, with colorless `C` explicit. */
export function landProduces(card: Card): readonly ManaColor[] {
  if (card.kind !== 'land') return [];
  return card.producesMana;
}

/**
 * Colors supplied by a land's current basic land types, beside every printed
 * land-mana choice it retains. CR 305.6 grants the intrinsic ability from the
 * current subtype, so this query deliberately goes through the layer walk.
 */
export function landProducesOnBattlefield(state: GameState, oid: ObjectId): readonly ManaColor[] {
  const object = lookupObject(state.objects, oid);
  if (object === undefined || !hasCardType(state, oid, 'land')) return [];
  // CR 305.7: a basic-land-type replacement removes printed land mana abilities.
  const derived = characteristicsOf(state, oid);
  const replacedByBasicLandType =
    derived.printedLandManaSuppressed || hasAttachmentModification(state, oid, 'becomesBasicLandType');
  const colors = new Set<ManaColor>(
    replacedByBasicLandType ? [] : landProduces(copiableValuesOf(state, oid)),
  );
  for (const landType of BASIC_LAND_TYPES) {
    if (hasSubtype(state, oid, landType)) colors.add(BASIC_LAND_COLOR[landType]);
  }
  return [...colors];
}

/**
 * Color identity of `player`'s designated commander (CR 903.4), in canonical
 * WUBRG order, regardless of which zone that commander currently occupies.
 * Empty when the game has no commander or the commander is colorless.
 */
export function commanderColorIdentityOf(state: GameState, player: PlayerId): readonly Color[] {
  const commander = state.commander;
  if (commander === undefined) return [];
  if (commander.colorIdentities !== undefined) return commander.colorIdentities[player];
  const object = lookupObject(state.objects, commander.cards[player]);
  return object === undefined ? [] : cardColorIdentity(object.card);
}

const ALL_MANA_COLORS_ORDER: readonly ManaColor[] = ['W', 'U', 'B', 'R', 'G', 'C'];

/**
 * CR 106.7: every mana type (`includeColorless: true`) or color (`includeColorless: false`)
 * that a land controlled by `targetPlayer` could produce right now, ignoring whether
 * activation costs can be paid and guarding against recursive land-mana references.
 */
function landCouldProduceOf(
  state: GameState,
  targetPlayer: PlayerId,
  includeColorless: boolean,
  visited: ReadonlySet<ObjectId>,
): readonly ManaColor[] {
  const found = new Set<ManaColor>();
  for (const oid of state.battlefield) {
    if (visited.has(oid)) continue;
    if (controllerOf(state, oid) !== targetPlayer || !hasCardType(state, oid, 'land')) continue;
    for (const color of landProducesOnBattlefield(state, oid)) {
      if (includeColorless || color !== 'C') found.add(color);
    }
    const nextVisited = new Set(visited);
    nextVisited.add(oid);
    for (const ability of abilitiesOf(state, oid)) {
      if (ability.kind !== 'activated' || !isManaAbility(ability)) continue;
      for (const effect of ability.effects) {
        if (effect.kind !== 'addMana') continue;
        const produced = isStaticManaProduces(effect.produces)
          ? effect.produces
          : resolveManaProduces(state, targetPlayer, effect.produces, nextVisited);
        for (const color of produced) {
          if (includeColorless || color !== 'C') found.add(color);
        }
      }
    }
  }
  return ALL_MANA_COLORS_ORDER.filter((color) => found.has(color));
}

/**
 * Resolves an `addMana` effect's `produces` field for `controller`.
 * Static color lists return unchanged; `commanderColorIdentity` reads
 * `controller`'s designated commander's color identity; `landCouldProduce`
 * computes CR 106.7 land mana types/colors with cycle protection.
 */
export function resolveManaProduces(
  state: GameState,
  controller: PlayerId,
  produces: ManaProduces,
  visited: ReadonlySet<ObjectId> = new Set(),
  sourceOid?: ObjectId,
): readonly ManaColor[] {
  if (isStaticManaProduces(produces)) return produces;
  if (produces.kind === 'landCouldProduce') {
    const targetPlayer = produces.controller === 'you' ? controller : opponentOf(controller);
    return landCouldProduceOf(state, targetPlayer, produces.includeColorless, visited);
  }
  if (produces.kind === 'colorsAmongControlled') {
    const colors = new Set<ManaColor>();
    for (const oid of state.battlefield) {
      if (controllerOf(state, oid) !== controller) continue;
      if (!satisfiesTargetFilter(state, oid, produces.filter)) continue;
      for (const color of characteristicsOf(state, oid).colors) colors.add(color);
    }
    return COLORS.filter((color) => colors.has(color));
  }
  if (produces.kind === 'chosenColor') {
    const source = sourceOid === undefined ? undefined : lookupObject(state.objects, sourceOid);
    const result = new Set<ManaColor>();
    if (produces.fixed !== undefined) result.add(produces.fixed);
    for (const color of source?.chosenColors ?? []) result.add(color);
    return [...result];
  }
  if (produces.kind === 'exiledCardsColors') {
    const source = sourceOid === undefined ? undefined : lookupObject(state.objects, sourceOid);
    const colors = new Set<ManaColor>();
    for (const ref of source?.linkedExile ?? []) {
      const exiled = lookupObject(state.objects, ref.oid);
      if (exiled?.zone !== 'exile' || exiled.linkedExileId !== ref.linkId) continue;
      for (const color of effectiveCardColors(state, exiled.card)) colors.add(color);
    }
    return COLORS.filter((color) => colors.has(color));
  }
  if (produces.kind === 'graveyardColors') {
    const colors = new Set<ManaColor>();
    for (const cardOid of state.players[controller].graveyard) {
      const obj = lookupObject(state.objects, cardOid);
      if (obj === undefined) continue;
      if (
        produces.legendaryCreatureOnly === true &&
        (obj.card.kind !== 'creature' || !obj.card.supertypes.includes('legendary'))
      ) {
        continue;
      }
      for (const color of obj.card.colors) colors.add(color);
    }
    return COLORS.filter((color) => colors.has(color));
  }
  return commanderColorIdentityOf(state, controller);
}

/** Every color a current permanent can produce through the existing action seam. */
export function manaSourceColorsOf(state: GameState, oid: ObjectId): readonly ManaColor[] {
  const intrinsic = landProducesOnBattlefield(state, oid);
  const object = lookupObject(state.objects, oid);
  if (object === undefined) return [];
  const controller = controllerOf(state, oid);
  const colors = new Set<ManaColor>([...intrinsic, ...manaSourceColors(copiableValuesOf(state, oid))]);
  const visited = new Set<ObjectId>([oid]);
  for (const ability of abilitiesOf(state, oid)) {
    if (ability.kind !== 'activated' || !isManaAbility(ability)) continue;
    for (const effect of ability.effects) {
      if (effect.kind === 'addMana' && !isStaticManaProduces(effect.produces)) {
        for (const color of resolveManaProduces(state, controller, effect.produces, visited, oid))
          colors.add(color);
      }
    }
  }
  return [...colors];
}

/** Display a fixed bundle as printed, not as the first pip in the action payload. */
export function fixedManaActivationText(
  state: GameState,
  action: Extract<Action, { type: 'activateManaAbility' }>,
): string | undefined {
  const { oid, abilityIndex } = action;
  if (state.pendingManaCombination !== undefined) return;
  const abilities = abilitiesOf(state, oid);
  const ability = abilityIndex === undefined ? abilities.find(isManaAbility) : abilities[abilityIndex];
  if (ability?.kind !== 'activated') return;
  const effect = ability.effects[0];
  if (effect?.kind === 'addMana' && effect.distribution === 'fixed') {
    if (abilityIndex === undefined && landProducesOnBattlefield(state, oid).length !== 0) return;
    return renderAbility(ability, copiableValuesOf(state, oid).name);
  }
}

/** True when tapping is the entire activation cost — no mana, nothing else. */
function costIsOnlyTheTap(ability: ActivatedAbility): boolean {
  // `hasX` is asked beside the value because an `{X}` cost has a mana value of
  // zero and is not free; nothing prints one on a mana ability today, and a
  // guard that reads the flag cannot be surprised by the first card that does.
  if (ability.cost.mana.hasX || manaValue(ability.cost.mana) > 0) return false;
  return costIsTheTapBesideMana(ability);
}

/**
 * True when the activation cost is `{T}` and a fixed amount of mana, the mana
 * not nothing.
 */
function costIsTheTapAndMana(ability: ActivatedAbility): boolean {
  if (ability.cost.mana.hasX || manaValue(ability.cost.mana) === 0) return false;
  return costIsTheTapBesideMana(ability);
}

/**
 * True when nothing but the tap is charged beside the mana part of the cost,
 * and no zone, timing or activation-limit restriction gates it.
 */
function costIsTheTapBesideMana(ability: ActivatedAbility): boolean {
  if (!ability.cost.tapSelf) return false;
  if (ability.cost.payLife !== undefined) return false;
  if (ability.cost.sacrificeSelf) return false;
  if (ability.cost.exileSelf) return false;
  if (ability.cost.discardSelf) return false;
  if (ability.cost.exileControlledInstantOrSorcerySpell) return false;
  if (ability.cost.sacrificeOther !== undefined) return false;
  if (ability.cost.sacrificeMatching !== undefined) return false;
  if (ability.cost.sacrificeLandSubtypePair !== undefined) return false;
  if (ability.cost.tapMatching !== undefined) return false;
  if (ability.cost.discard !== undefined) return false;
  if (ability.cost.discardFilter !== undefined) return false;
  if (ability.cost.discardMatching !== undefined) return false;
  if (ability.cost.exileFromGraveyard !== undefined) return false;
  if (ability.cost.removeCounter !== undefined) return false;
  if (ability.cost.removeCounterFromControlledCreature !== undefined) return false;
  if (ability.cost.removeOneOrMoreCounters !== undefined) return false;
  if (ability.cost.millSelf !== undefined) return false;
  if (ability.cost.payEnergy !== undefined) return false;
  if (ability.cost.discardHand === true) return false;
  if (ability.cost.returnLandSubtypeToHand !== undefined) return false;
  if (ability.cost.putCardFromHandOnTopOfLibrary === true) return false;
  if (ability.cost.putCounterOnSelf !== undefined) return false;
  if (ability.cost.exertSelf === true) return false;
  if (ability.cost.untapSelf === true) return false;
  if (ability.cost.snowMana !== undefined) return false;
  if (ability.activateOnlyOnceEachTurn === true) return false;
  if (ability.activationZone !== undefined) return false;
  if (ability.activateOnlyAsSorcery === true) return false;
  if (ability.activateOnlyWhileAttacking === true) return false;
  if (ability.instantOrSorceryCastThisTurn === true) return false;
  if (ability.activateOnlyIfHandSizeAtMost !== undefined) return false;
  if (ability.activateOnlyIf !== undefined) return false;
  if (ability.cost.exileCreatureFromGraveyardAndPayManaCost === true) return false;
  return ability.loyaltyCost === undefined;
}

/**
 * What this permanent promises if the planner taps it now, or `null` when it
 * promises nothing the planner may act on.
 *
 * A land's promise is CR 605.1a's intrinsic ability: one mana, from the printed
 * choices. Everything else prints an activated mana ability, and the promise is
 * that ability's `produces` and `amount`.
 *
 * Four things it deliberately refuses to promise rather than guess at:
 *
 *  - **An amount it cannot read ahead.** A board count, such as Elvish
 *    Archdruid's one per Elf, is read now by `promisedAmount`, because no tap
 *    in the plan can change it. An amount that reads a resolution, a trigger or
 *    a paid cost is a guess, and a plan built on a guess is a plan
 *    `executePayment` throws on, so it is not a candidate.
 *  - **A cost that is more than the tap.** A mana ability that also charges
 *    mana is not a promise of this kind: `pricedPromise` makes it one of its
 *    own, which only `mana-plan.ts`'s `planWithPriced` spends, and only when
 *    no tap-only plan pays (#135). Chosen or stateful non-mana costs are
 *    rejected by the DSL because that action carries no payment payload for
 *    them.
 *  - **A tap that is not legal now.** CR 302.6: a summoning-sick creature
 *    cannot pay `{T}` unless it has haste (CR 702.10c). `activationBlocker` says
 *    the same thing for the action; a plan that tapped one anyway would be a
 *    plan the reducer refuses.
 *  - **A repeatable source.** Nothing here promises mana without turning
 *    sideways, because the planner spends each candidate once and a source that
 *    never taps is not spent by being used.
 */
function tapPromise(state: GameState, object: GameObject, spell?: Card): Candidate | null {
  if (!mayTapNow(state, object)) return null;

  const candidates: Candidate[] = [];
  const intrinsic = landProducesOnBattlefield(state, object.oid);
  if (intrinsic.length > 0 && hasCardType(state, object.oid, 'land')) {
    candidates.push({ oid: object.oid, colors: intrinsic, amount: 1 });
  }
  for (const ability of abilitiesOf(state, object.oid)) {
    if (ability.kind !== 'activated' || !isManaAbility(ability) || !costIsOnlyTheTap(ability)) continue;
    // Automatic payment can use the safe tap, but never choose damage for the player.
    if (ability.effects.length !== 1) continue;
    // A fixed bundle is planned only as a priced source (`pricedPromise`).
    if (ability.effects[0]?.kind === 'addMana' && ability.effects[0].distribution === 'fixed') continue;
    const promise = abilityPromise(state, object.oid, ability);
    if (promise !== null) {
      if (
        promise.restrictedCreatureType !== undefined &&
        (spell === undefined ||
          spell.kind !== 'creature' ||
          !spell.subtypes.includes(promise.restrictedCreatureType))
      ) {
        continue;
      }
      candidates.push(promise);
    }
  }
  const chosen = bestPromise(candidates);
  if (chosen === null) return null;
  const bonusMana: Partial<Record<ManaColor, number>> = {};
  const bonusColor = chosen.colors.length === 1 ? chosen.colors[0] : undefined;
  for (const bonus of triggeredManaBonusesFor(
    state,
    controllerOf(state, object.oid),
    object.oid,
    bonusColor,
  )) {
    bonusMana[bonus.color] = (bonusMana[bonus.color] ?? 0) + bonus.amount;
  }
  return Object.keys(bonusMana).length > 0 ? { ...chosen, bonusMana } : chosen;
}

const ARTIFACT_ABILITIES_BLOCKED = new WeakMap<GameState, boolean>();
const TRIGGERED_MANA_SOURCES = new WeakMap<
  GameState,
  {
    readonly attachedEnchantedLandBonus: ReadonlyMap<ObjectId, readonly GameObject[]>;
    readonly tapsForManaSources: readonly {
      readonly oid: ObjectId;
      readonly abilities: readonly ActivatedOrTriggeredMana[];
    }[];
  }
>();

type ActivatedOrTriggeredMana = Extract<
  ReturnType<typeof abilitiesOf>[number],
  { readonly kind: 'triggered' }
>;

function triggeredManaSourceIndex(state: GameState) {
  const cached = TRIGGERED_MANA_SOURCES.get(state);
  if (cached !== undefined) return cached;
  const attachedEnchantedLandBonus = new Map<ObjectId, GameObject[]>();
  const tapsForManaSources: { readonly oid: ObjectId; readonly abilities: ActivatedOrTriggeredMana[] }[] = [];
  for (const permanentOid of state.battlefield) {
    const permanentObj = lookupObject(state.objects, permanentOid);
    const abilities = abilitiesOf(state, permanentOid);
    if (permanentObj?.attachedTo !== undefined) {
      if (
        abilities.some((ab) => ab.kind === 'triggered' && ab.event?.kind === 'enchantedLandTappedForMana')
      ) {
        let list = attachedEnchantedLandBonus.get(permanentObj.attachedTo);
        if (list === undefined) {
          list = [];
          attachedEnchantedLandBonus.set(permanentObj.attachedTo, list);
        }
        list.push(permanentObj);
      }
    }
    const matching = abilities.filter(
      (ability): ability is ActivatedOrTriggeredMana =>
        ability.kind === 'triggered' &&
        isTriggeredManaAbility(ability) &&
        ability.event?.kind === 'tapsForMana',
    );
    if (matching.length > 0) {
      tapsForManaSources.push({ oid: permanentOid, abilities: matching });
    }
  }
  const index = { attachedEnchantedLandBonus, tapsForManaSources };
  TRIGGERED_MANA_SOURCES.set(state, index);
  return index;
}

function artifactAbilitiesBlockedByStatic(state: GameState, oid: ObjectId): boolean {
  if (!hasCardType(state, oid, 'artifact')) return false;
  const cached = ARTIFACT_ABILITIES_BLOCKED.get(state);
  if (cached !== undefined) return cached;
  const blocked = state.battlefield.some((sourceOid) =>
    abilitiesOf(state, sourceOid).some(
      (ability) =>
        ability.kind === 'staticActivationRule' && ability.rule === 'artifactAbilitiesCantActivate',
    ),
  );
  ARTIFACT_ABILITIES_BLOCKED.set(state, blocked);
  return blocked;
}

/** CR 302.6 and 702.10c: whether this permanent may pay `{T}` now. */
function mayTapNow(state: GameState, object: GameObject): boolean {
  if (artifactAbilitiesBlockedByStatic(state, object.oid)) return false;
  return !(
    isCreatureObject(state, object.oid) &&
    object.summoningSick &&
    !hasKeyword(state, object.oid, 'haste')
  );
}

/** What one printed mana ability promises, read now, or `null` when it cannot be read ahead. */
function abilityPromise(state: GameState, oid: ObjectId, ability: ActivatedAbility): Candidate | null {
  const effect = ability.effects.find((candidate) => candidate.kind === 'addMana');
  if (effect === undefined) return null;
  if (
    effect.spendRestriction === 'onlyForInstantOrSorcerySpells' ||
    effect.spendRestriction === 'onlyForKickedSpells' ||
    (typeof effect.spendRestriction === 'object' &&
      effect.spendRestriction.kind === 'onlyForSubtypeSpellsOrAbilities')
  ) {
    return null;
  }
  const colors = resolveManaProduces(state, controllerOf(state, oid), effect.produces, new Set(), oid);
  if (colors.length === 0) return null;
  const amount = promisedAmount(state, oid, effect.amount);
  if (amount === null || amount <= 0) return null;
  return {
    oid,
    colors,
    amount,
    ...(effect.spendRestriction === 'notForNonartifactSpells' ? { restricted: true } : {}),
    ...(effect.spendRestriction === 'creatureSpellOfChosenType'
      ? { restrictedCreatureType: lookupObject(state.objects, oid)?.chosenCreatureType ?? '' }
      : {}),
  };
}

/** The most mana, then the widest choice of colors; the first of equals otherwise. */
function bestPromise<T extends Candidate>(candidates: readonly T[]): T | null {
  return (
    [...candidates].sort((left, right) =>
      left.amount !== right.amount ? right.amount - left.amount : right.colors.length - left.colors.length,
    )[0] ?? null
  );
}

/**
 * What a permanent promises when its mana ability costs mana beside the tap,
 * such as a filter's `{1}, {T}: Add {G}{G}` or a Signet's `{1}, {T}: Add {W}{U}`,
 * or `null` when it promises nothing of that kind.
 *
 * A permanent can promise this beside a tap-only promise, such as a land that
 * also taps for `{C}`; the planner spends its `{T}` on one or the other, never
 * both. The amount and the tap are refused by the same rules as `tapPromise`'s,
 * and so is a second effect such as a pain land's damage. A fixed bundle adds
 * every printed pip, so it is carried as `bundle`; a distributed amount, such as
 * Axebane Guardian's, is refused because nobody chose its colors.
 */
function pricedPromise(state: GameState, object: GameObject): PricedCandidate | null {
  if (!mayTapNow(state, object)) return null;
  const candidates: PricedCandidate[] = [];
  for (const ability of abilitiesOf(state, object.oid)) {
    if (ability.kind !== 'activated' || !isManaAbility(ability)) continue;
    const effect = ability.effects[0];
    if (ability.effects.length !== 1 || effect?.kind !== 'addMana') continue;
    const tapOnlyBundle = effect.distribution === 'fixed' && costIsOnlyTheTap(ability);
    if (!tapOnlyBundle && !costIsTheTapAndMana(ability)) continue;
    if (effect.distribution === 'fixed') {
      if (!isStaticManaProduces(effect.produces)) continue;
      const bundle = effect.produces;
      if (bundle.length === 0 || effect.spendRestriction !== undefined) continue;
      candidates.push({
        oid: object.oid,
        colors: bundle,
        amount: bundle.length,
        cost: ability.cost.mana,
        bundle,
      });
      continue;
    }
    if (effect.distribution !== undefined) continue;
    const promise = abilityPromise(state, object.oid, ability);
    if (promise !== null) candidates.push({ ...promise, cost: ability.cost.mana });
  }
  const chosen = bestPromise(candidates);
  if (chosen === null) return null;
  const bonusMana: Partial<Record<ManaColor, number>> = {};
  const bonusColor = chosen.colors.length === 1 ? chosen.colors[0] : undefined;
  for (const bonus of triggeredManaBonusesFor(
    state,
    controllerOf(state, object.oid),
    object.oid,
    bonusColor,
  )) {
    bonusMana[bonus.color] = (bonusMana[bonus.color] ?? 0) + bonus.amount;
  }
  return Object.keys(bonusMana).length > 0 ? { ...chosen, bonusMana } : chosen;
}

/**
 * The amount a mana ability adds, read now, or `null` when it cannot be read
 * ahead of its activation.
 *
 * A board count reads the same before and after a payment's taps, because
 * nothing it counts is tapped status (`CountFilterSchema` has no such field),
 * so this one reading is the number each activation in the plan resolves with,
 * through the same `evaluateAmount` and source. Every other computed kind reads
 * a resolution, a trigger or a paid cost and is still refused.
 */
function promisedAmount(state: GameState, oid: ObjectId, amount: Amount): number | null {
  if (typeof amount === 'number') return amount;
  switch (amount.kind) {
    case 'countMatching':
    case 'countMatchingOpponent':
    case 'landsWithSubtype':
    case 'cardsInGraveyard':
      return evaluateAmount(beginTrace(state), amount, 0, controllerOf(state, oid), NOTHING_TALLIED, oid);
    case 'sourceCounterCount': {
      const source = lookupObject(state.objects, oid);
      return source === undefined ? 0 : counterCount(source.counters, amount.counter);
    }
    case 'sourcePower':
      return Math.max(0, characteristicsOf(state, oid).power);
    default:
      return null;
  }
}

function untappedManaSources(
  state: GameState,
  player: PlayerId,
  excluded: readonly ObjectId[] = [],
  spell?: Card,
): readonly Candidate[] {
  return battlefieldObjects(state)
    .filter(
      (object) =>
        !object.tapped && !excluded.includes(object.oid) && controllerOf(state, object.oid) === player,
    )
    .flatMap((object) => {
      const candidate = tapPromise(state, object, spell);
      return candidate === null ? [] : [candidate];
    })
    .sort((a, b) => (a.colors.length !== b.colors.length ? a.colors.length - b.colors.length : 0));
}

/** Untapped priced sources the player controls, in board order. */
function untappedPricedSources(
  state: GameState,
  player: PlayerId,
  excluded: readonly ObjectId[] = [],
): readonly PricedCandidate[] {
  return battlefieldObjects(state).flatMap((object) => {
    if (object.tapped || excluded.includes(object.oid) || controllerOf(state, object.oid) !== player) {
      return [];
    }
    const candidate = pricedPromise(state, object);
    return candidate === null ? [] : [candidate];
  });
}

/** Colors referenced by `manaColorSpent` conditions on a spell or its ETB triggers. */
function preferredSpentColorsOf(card?: Card): readonly Color[] {
  if (card === undefined) return [];
  const colors = new Set<Color>();
  const inspectEffect = (effect: Card['effects'][number]): void => {
    if (
      'onlyIf' in effect &&
      effect.onlyIf !== undefined &&
      effect.onlyIf.condition.kind === 'manaColorSpent'
    ) {
      colors.add(effect.onlyIf.condition.color);
    }
  };
  for (const effect of card.effects) inspectEffect(effect);
  if ('modes' in card && card.modes !== undefined) {
    for (const mode of card.modes) {
      for (const effect of mode.effects) inspectEffect(effect);
    }
  }
  for (const ability of card.abilities) {
    if (ability.kind === 'triggered') {
      if (ability.interveningIf?.kind === 'manaColorSpent') colors.add(ability.interveningIf.color);
      for (const effect of ability.effects) inspectEffect(effect);
    }
  }
  return COLORS.filter((color) => colors.has(color));
}

function augmentedCostForPreferredColors(cost: ManaCost, preferred: readonly Color[]): ManaCost | null {
  if (preferred.length === 0 || cost.generic <= 0) return null;
  let generic = cost.generic;
  const added: Partial<Record<Color, number>> = {};
  let changed = false;
  for (const color of preferred) {
    if (generic <= 0) break;
    if (cost[color] > 0) continue;
    added[color] = cost[color] + 1;
    generic -= 1;
    changed = true;
  }
  if (!changed) return null;
  return { ...cost, ...added, generic };
}

function spendRestrictionTags(
  spell: Card | undefined,
  kicked = false,
  flashbackFromGraveyard = false,
): readonly string[] {
  const flashback = flashbackFromGraveyard ? ['@flashbackFromGraveyard'] : [];
  if (spell === undefined) return [...(kicked ? ['__kicked__'] : []), ...flashback];
  return [
    ...printedCardSubtypes(spell, true),
    ...(spell.kind === 'instant' || spell.kind === 'sorcery' ? ['__instantOrSorcery__'] : []),
    ...(kicked ? ['__kicked__'] : []),
    ...flashback,
  ];
}

/**
 * Follow-up mana costs on a permanent spell being cast: non-mana activated
 * abilities usable the turn it enters (ignoring `{T}` abilities on
 * summoning-sick creatures without printed haste) and optional/unless ETB
 * trigger payments.
 */
function spellFollowUpCosts(spell?: Card): readonly ManaCost[] {
  if (spell === undefined || !isPermanentCard(spell)) return [];
  const costs: ManaCost[] = [];
  const hasPrintedHaste = spell.keywords.includes('haste');
  for (const ability of spell.abilities) {
    if (
      ability.kind === 'activated' &&
      ability.activationZone === undefined &&
      !isManaAbility(ability) &&
      (!ability.cost.tapSelf || spell.kind !== 'creature' || hasPrintedHaste)
    ) {
      costs.push(ability.cost.mana);
      continue;
    }
    if (
      ability.kind === 'triggered' &&
      (ability.condition === 'selfEnters' ||
        ability.condition === 'selfEntersOrAttacks' ||
        ability.condition === 'selfEntersOrTransformsInto')
    ) {
      if (ability.optionalControllerPayment !== undefined) {
        costs.push(ability.optionalControllerPayment.cost);
      }
      if (ability.sacrificeSelfUnlessControllerPays !== undefined) {
        costs.push(ability.sacrificeSelfUnlessControllerPays.cost);
      }
      for (const effect of ability.effects) {
        if ('mayPay' in effect && effect.mayPay !== undefined) costs.push(effect.mayPay);
        if ('payMana' in effect && effect.payMana !== undefined) costs.push(effect.payMana);
        if ('mayPayMana' in effect && effect.mayPayMana !== undefined) costs.push(effect.mayPayMana);
      }
    }
  }
  return costs;
}

export function planPayment(
  state: GameState,
  player: PlayerId,
  cost: ManaCost,
  casting?: ObjectId,
  excludedSources: readonly ObjectId[] = [],
  spell = casting === undefined ? undefined : lookupObject(state.objects, casting)?.card,
  kicked = false,
): PaymentPlan | null {
  if (spell?.kind === 'creature' && spell.cantSpendManaToCast === true) {
    return manaValue(cost) === 0 ? { taps: [], produces: [], amounts: [] } : null;
  }
  const seat = playerOf(state, player);
  const sources = untappedManaSources(state, player, excludedSources, spell);
  const nonartifact = spell !== undefined && !isArtifact(spell);
  const spellSubtypes = spell === undefined ? undefined : spell.kind === 'creature' ? spell.subtypes : null;
  const castingObj = casting === undefined ? undefined : lookupObject(state.objects, casting);
  const isFlashbackCast =
    castingObj?.zone === 'graveyard' &&
    (castingObj.card.kind === 'instant' || castingObj.card.kind === 'sorcery') &&
    (castingObj.card.flashback !== undefined || castingObj.flashbackGrant !== undefined);
  const spendSubtypes = spendRestrictionTags(spell, kicked, isFlashbackCast);
  const hand = seat.hand
    .filter((oid) => oid !== casting)
    .map((oid) => lookupObject(state.objects, oid)?.card)
    .filter((card): card is Card => card !== undefined);

  const activationCosts = [
    ...battlefieldObjects(state)
      .filter((object) => controllerOf(state, object.oid) === player)
      .flatMap((object) =>
        abilitiesOf(state, object.oid).flatMap((ability) =>
          ability.kind === 'activated' && ability.activationZone === undefined && !isManaAbility(ability)
            ? [ability.cost.mana]
            : [],
        ),
      ),
    ...spellFollowUpCosts(spell),
  ];
  const reserve = handReserve(hand, seat.pool, sources, activationCosts, cost);
  const preferredCost = augmentedCostForPreferredColors(cost, preferredSpentColorsOf(spell));
  if (preferredCost !== null) {
    const bonusPlan =
      buildPlanForCost(seat.pool, sources, preferredCost, reserve, firstOfEquals, nonartifact)?.plan ??
      buildPlanForCost(seat.pool, sources, preferredCost, NO_RESERVE, firstOfEquals, nonartifact)?.plan;
    if (bonusPlan !== undefined) return bonusPlan;
    const priced = untappedPricedSources(state, player, excludedSources);
    if (priced.length > 0) {
      const bonusPriced =
        planWithPriced(seat.pool, sources, priced, preferredCost, reserve, nonartifact) ??
        planWithPriced(seat.pool, sources, priced, preferredCost, NO_RESERVE, nonartifact);
      if (bonusPriced !== null) return bonusPriced;
    }
  }
  const preferred = buildPlanForCost(
    seat.pool,
    sources,
    cost,
    reserve,
    firstOfEquals,
    nonartifact,
    spellSubtypes,
    spendSubtypes,
  );
  const direct =
    preferred?.plan ??
    buildPlanForCost(
      seat.pool,
      sources,
      cost,
      NO_RESERVE,
      firstOfEquals,
      nonartifact,
      spellSubtypes,
      spendSubtypes,
    )?.plan;
  if (direct !== undefined) return direct;
  const priced = untappedPricedSources(state, player, excludedSources);
  if (priced.length === 0) return null;
  return (
    planWithPriced(seat.pool, sources, priced, cost, reserve, nonartifact) ??
    planWithPriced(seat.pool, sources, priced, cost, NO_RESERVE, nonartifact)
  );
}

/**
 * Whether the cost can be paid at all.
 *
 * Asks the blind planner on purpose. Preference never changes payability, and
 * this runs over every card in hand at every priority — `legal.ts` enumerates
 * with it — so it stays the cheap question it was.
 */
export function canPay(
  state: GameState,
  player: PlayerId,
  cost: ManaCost,
  excludedSources: readonly ObjectId[] = [],
  spell?: Card,
  casting?: ObjectId,
  kicked = false,
): boolean {
  if (spell?.kind === 'creature' && spell.cantSpendManaToCast === true) {
    return manaValue(cost) === 0;
  }
  const seat = playerOf(state, player);
  const sources = untappedManaSources(state, player, excludedSources, spell);
  const nonartifact = spell !== undefined && !isArtifact(spell);
  const spellSubtypes = spell === undefined ? undefined : spell.kind === 'creature' ? spell.subtypes : null;
  const castingObj = casting === undefined ? undefined : lookupObject(state.objects, casting);
  const isFlashbackCast =
    castingObj?.zone === 'graveyard' &&
    (castingObj.card.kind === 'instant' || castingObj.card.kind === 'sorcery') &&
    (castingObj.card.flashback !== undefined || castingObj.flashbackGrant !== undefined);
  const spendSubtypes = spendRestrictionTags(spell, kicked, isFlashbackCast);
  if (
    buildPlanForCost(
      seat.pool,
      sources,
      cost,
      NO_RESERVE,
      firstOfEquals,
      nonartifact,
      spellSubtypes,
      spendSubtypes,
    ) !== null
  )
    return true;
  const priced = untappedPricedSources(state, player, excludedSources);
  return (
    priced.length > 0 && planWithPriced(seat.pool, sources, priced, cost, NO_RESERVE, nonartifact) !== null
  );
}

/**
 * Puts mana in a player's pool, without tapping anything.
 *
 * Split out of `produceMana` for the `addMana` effect, which produces mana in
 * two situations that have no tap in them: a ritual, where the source is a
 * spell on the stack and there is nothing to turn sideways, and a mana ability
 * whose source was already tapped as the cost was paid. The tap and the mana
 * were one function while a land was the only mana source, because a land's
 * intrinsic ability is exactly "turn sideways, get one".
 *
 * `manaProduced` already carried `amount`, so a source that produces two
 * reports one event with a two in it rather than two events — which is what a
 * counter over the log wants, and what CR 106.1 describes.
 */
export function addManaToPool(
  trace: Trace,
  player: PlayerId,
  sourceOid: ObjectId,
  color: ManaColor,
  amount: number,
  restricted = false,
  hasted = false,
  restrictedCreatureType?: string,
  restrictedSubtype?: string,
  restrictedEntry?: NonNullable<GameState['players'][PlayerId]['pool']['restrictedMana']>[number],
): Trace {
  const state = updatePlayer(trace.state, player, (seat) => ({
    ...seat,
    pool: addMana(
      seat.pool,
      color,
      amount,
      restricted,
      hasted,
      restrictedCreatureType,
      restrictedSubtype,
      restrictedEntry,
    ),
  }));
  return emit(withState(trace, state), {
    type: 'manaProduced',
    player,
    sourceOid,
    color,
    amount,
  });
}

interface TriggeredManaBonus {
  readonly sourceOid: ObjectId;
  readonly color: ManaColor;
  readonly amount: number;
}

/**
 * Resolves the immediate CR 605.1b triggered mana bonuses produced when `player`
 * taps `sourceOid` for mana (such as Wild Growth, Utopia Sprawl, or Crypt Ghast),
 * shared by both auto-tap planning (`tapPromise`) and execution (`fireTriggeredManaAbilities`).
 */
function triggeredManaBonusesFor(
  state: GameState,
  player: PlayerId,
  sourceOid: ObjectId,
  producedColor?: ManaColor,
): readonly TriggeredManaBonus[] {
  const { attachedEnchantedLandBonus, tapsForManaSources } = triggeredManaSourceIndex(state);
  const bonuses: TriggeredManaBonus[] = [];
  const attached = attachedEnchantedLandBonus.get(sourceOid);
  if (attached !== undefined) {
    for (const permanentObj of attached) {
      for (const ability of abilitiesOf(state, permanentObj.oid)) {
        if (ability.kind === 'triggered' && ability.event?.kind === 'enchantedLandTappedForMana') {
          const manaEffect = ability.effects.find((e) => e.kind === 'addMana');
          if (manaEffect !== undefined && manaEffect.kind === 'addMana') {
            const amount = typeof manaEffect.amount === 'number' ? manaEffect.amount : 1;
            const color: ManaColor =
              !Array.isArray(manaEffect.produces) && manaEffect.produces.kind === 'chosenColor'
                ? (permanentObj.chosenColors?.[0] ?? 'G')
                : isStaticManaProduces(manaEffect.produces) && manaEffect.produces[0] !== undefined
                  ? manaEffect.produces[0]
                  : 'G';
            bonuses.push({ sourceOid: permanentObj.oid, color, amount });
          } else {
            bonuses.push({ sourceOid: permanentObj.oid, color: 'G', amount: 1 });
          }
        }
      }
    }
  }
  for (const { oid: permanentOid, abilities } of tapsForManaSources) {
    const permController = controllerOf(state, permanentOid);
    for (const ability of abilities) {
      const event = ability.event;
      if (event?.kind !== 'tapsForMana') continue;
      if (event.subject.controller === 'you' && permController !== player) continue;
      if (event.subject.controller === 'opponent' && permController === player) continue;
      const filter = event.subject.filter;
      const matchesTypes =
        filter.cardTypes === undefined || filter.cardTypes.every((t) => hasCardType(state, sourceOid, t));
      const matchesSubtypes =
        filter.subtypes === undefined || filter.subtypes.every((s) => hasSubtype(state, sourceOid, s));
      const matchesOrSubtypes =
        event.subject.orSubtypes === undefined ||
        event.subject.orSubtypes.length === 0 ||
        event.subject.orSubtypes.some((s) => hasSubtype(state, sourceOid, s));
      const matchesBasic =
        event.basicOnly !== true || characteristicsOf(state, sourceOid).supertypes.includes('basic');
      const matchesChosenMana =
        event.chosenColorMana !== true ||
        (producedColor !== undefined &&
          lookupObject(state.objects, permanentOid)?.chosenColors?.includes(producedColor as Color) === true);
      const matchesColorlessMana = event.colorlessMana !== true || producedColor === 'C';
      const matchesSameNameAsExiled =
        event.sameNameAsLinkedExile !== true ||
        (lookupObject(state.objects, permanentOid)?.linkedExile?.some((ref) => {
          const exiled = lookupObject(state.objects, ref.oid);
          return (
            exiled?.zone === 'exile' &&
            exiled.linkedExileId === ref.linkId &&
            exiled.card.name === copiableValuesOf(state, sourceOid).name
          );
        }) ??
          false);
      if (
        !matchesTypes ||
        !matchesSubtypes ||
        !matchesOrSubtypes ||
        !matchesBasic ||
        !matchesChosenMana ||
        !matchesColorlessMana ||
        !matchesSameNameAsExiled
      ) {
        continue;
      }
      for (const effect of ability.effects) {
        if (effect.kind === 'addManaOfChosenColor') {
          if (producedColor !== undefined && event.chosenColorMana === true) {
            bonuses.push({ sourceOid: permanentOid, color: producedColor, amount: 1 });
          }
          continue;
        }
        if (effect.kind === 'addOneManaOfAnyTypeLandProduced') {
          if (producedColor !== undefined) {
            bonuses.push({ sourceOid: permanentOid, color: producedColor, amount: 1 });
          }
          continue;
        }
        if (effect.kind === 'addBonusManaFromTappedLand' && effect.alsoDamagePlayer === undefined) {
          if (effect.recipient === 'you' && permController !== player) continue;
          if (effect.mode === 'sameTypeLandProduced' && producedColor !== undefined) {
            bonuses.push({ sourceOid: permanentOid, color: producedColor, amount: 1 });
          } else if (effect.mode === 'anyColor') {
            bonuses.push({ sourceOid: permanentOid, color: producedColor ?? 'G', amount: 1 });
          } else if (effect.mode === 'fixedMana' && effect.mana !== undefined) {
            for (const c of ['W', 'U', 'B', 'R', 'G'] as const) {
              if (effect.mana[c] > 0) {
                bonuses.push({ sourceOid: permanentOid, color: c, amount: effect.mana[c] });
              }
            }
          }
          continue;
        }
        if (permController !== player) continue;
        if (effect.kind !== 'addMana' || !isStaticManaProduces(effect.produces)) continue;
        const amount = typeof effect.amount === 'number' ? effect.amount : 0;
        if (amount <= 0) continue;
        const color = effect.produces[0];
        if (color !== undefined) bonuses.push({ sourceOid: permanentOid, color, amount });
      }
    }
  }
  return bonuses;
}

/**
 * CR 605.1b: executes triggered mana abilities immediately without using the
 * stack whenever `player` taps `sourceOid` for mana (Crypt Ghast).
 */
export function fireTriggeredManaAbilities(
  trace: Trace,
  player: PlayerId,
  sourceOid: ObjectId,
  producedColor: ManaColor = 'G',
): Trace {
  let current = trace;
  for (const bonus of triggeredManaBonusesFor(current.state, player, sourceOid, producedColor)) {
    current = addManaToPool(current, player, bonus.sourceOid, bonus.color, bonus.amount);
  }
  return current;
}

/**
 * Taps one permanent for mana of the given color.
 *
 * `amount` defaults to one because a land's intrinsic ability adds one and that
 * is most of the callers; a source that adds three passes three, and one
 * `manaProduced` event carries the quantity either way.
 */
export function produceMana(
  trace: Trace,
  player: PlayerId,
  sourceOid: ObjectId,
  color: ManaColor,
  amount = 1,
  restricted = false,
  restrictedCreatureType?: string,
): Trace {
  const damped =
    amount >= 2 &&
    hasCardType(trace.state, sourceOid, 'land') &&
    staticPlayerRuleApplies(trace.state, player, 'multiManaLandsProduceColorless');
  const produced = addManaToPool(
    tapObject(trace, sourceOid),
    player,
    sourceOid,
    damped ? 'C' : color,
    damped ? 1 : amount,
    restricted,
    false,
    restrictedCreatureType,
  );
  return fireTriggeredManaAbilities(produced, player, sourceOid, damped ? 'C' : color);
}

/**
 * Executes a plan and then spends the cost. Throws when the plan does not
 * actually cover the cost, which would mean `planPayment` and `payFromPool`
 * had drifted apart.
 */
export function executePaymentWithSpentColors(
  trace: Trace,
  player: PlayerId,
  cost: ManaCost,
  plan: PaymentPlan,
  spell?: Card,
  flashbackFromGraveyard = false,
  kicked = false,
): { readonly trace: Trace; readonly spentColors: readonly Color[]; readonly spentColorless: number } {
  let current = trace;
  for (const [index, oid] of plan.taps.entries()) {
    const color = plan.produces[index];
    if (color === undefined) throw new Error('payment plan is missing a color for a tapped source');
    const amount = plan.amounts[index];
    if (amount === undefined) throw new Error('payment plan is missing an amount for a tapped source');
    const activation = plan.activations?.[index] ?? null;
    if (activation === null) {
      const restrictedCreatureType = plan.restrictedCreatureTypeTaps?.[oid];
      current = produceMana(
        current,
        player,
        oid,
        color,
        amount,
        plan.restrictedTaps?.includes(oid),
        restrictedCreatureType,
      );
      continue;
    }
    current = tapObject(
      manaValue(activation.cost) === 0 ? current : spendFromPool(current, player, activation.cost),
      oid,
    );
    // A bundle adds one mana per printed pip, as its effect does when activated by hand.
    const each = activation.bundle === undefined ? amount : 1;
    for (const pip of activation.bundle ?? [color]) {
      current = addManaToPool(current, player, oid, pip, each);
    }
  }
  const poolBefore = playerOf(current.state, player).pool;
  const spendSubtypes = spendRestrictionTags(spell, kicked, flashbackFromGraveyard);
  const after = spendFromPool(
    current,
    player,
    cost,
    spell !== undefined && !isArtifact(spell),
    spell?.kind === 'creature',
    preferredSpentColorsOf(spell),
    spendSubtypes,
    spell === undefined ? undefined : spell.kind === 'creature' ? spell.subtypes : null,
  );
  const poolAfter = playerOf(after.state, player).pool;
  const spentColors = COLORS.filter((color) => poolBefore[color] > poolAfter[color]);
  const restrictedCBefore = (poolBefore.restrictedMana ?? [])
    .filter((entry) => entry.color === 'C')
    .reduce((sum, entry) => sum + entry.amount, 0);
  const restrictedCAfter = (poolAfter.restrictedMana ?? [])
    .filter((entry) => entry.color === 'C')
    .reduce((sum, entry) => sum + entry.amount, 0);
  const spentColorless =
    Math.max(0, poolBefore.C - poolAfter.C) +
    Math.max(0, (poolBefore.hasteC ?? 0) - (poolAfter.hasteC ?? 0)) +
    Math.max(0, restrictedCBefore - restrictedCAfter);
  return { trace: after, spentColors, spentColorless };
}

export function executePayment(
  trace: Trace,
  player: PlayerId,
  cost: ManaCost,
  plan: PaymentPlan,
  spell?: Card,
): Trace {
  return executePaymentWithSpentColors(trace, player, cost, plan, spell).trace;
}

/**
 * Spends `cost` out of the pool and logs it: a priced source's activation, or
 * the cost a plan was built for. Throws when the pool cannot cover it, which
 * would mean `planPayment` and `payFromPool` had drifted apart.
 */
function spendFromPool(
  trace: Trace,
  player: PlayerId,
  cost: ManaCost,
  nonartifact = false,
  creatureSpell = false,
  preferredColors: readonly Color[] = [],
  spendSubtypes: readonly string[] = [],
  spellCreatureSubtypes?: readonly string[] | null,
): Trace {
  const remaining = payFromPool(
    playerOf(trace.state, player).pool,
    cost,
    nonartifact,
    creatureSpell,
    preferredColors,
    spendSubtypes,
    spellCreatureSubtypes,
  );
  if (remaining === null) throw new Error('payment plan did not cover the cost it was built for');
  const state = updatePlayer(trace.state, player, (seat) => ({ ...seat, pool: remaining }));
  return emit(withState(trace, state), { type: 'manaPaid', player, cost });
}

/** Empties both pools; called at the end of every step and phase. */
export function emptyManaPools(trace: Trace): Trace {
  let current = trace;
  for (const seat of current.state.players) {
    const wasted = poolTotal(seat.pool);
    if (wasted === 0) continue;
    const keepUnspentColorless = staticPlayerRuleApplies(
      current.state,
      seat.id,
      'unspentManaBecomesColorless',
    );
    const keepUnspentGreen = staticPlayerRuleApplies(current.state, seat.id, 'unspentGreenManaDoesntEmpty');
    const keepUnspentRed = current.state.turn.retainedRedManaUntilEotPlayers?.includes(seat.id) === true;
    if (keepUnspentColorless || keepUnspentGreen || keepUnspentRed) {
      const keptGreen = keepUnspentGreen ? seat.pool.G : 0;
      const keptRed = keepUnspentRed ? seat.pool.R : 0;
      const converted = keepUnspentColorless
        ? seat.pool.W +
          seat.pool.U +
          seat.pool.B +
          (keepUnspentRed ? 0 : seat.pool.R) +
          (keepUnspentGreen ? 0 : seat.pool.G)
        : 0;
      const keptColorless = keepUnspentColorless ? seat.pool.C + converted : 0;
      const remainingPool = { ...EMPTY_MANA_POOL, G: keptGreen, R: keptRed, C: keptColorless };
      const keptTotal = keptGreen + keptRed + keptColorless;
      const lost = wasted - keptTotal;
      if (converted > 0 || keptTotal !== wasted) {
        const state = updatePlayer(current.state, seat.id, (player) => ({
          ...player,
          pool: remainingPool,
        }));
        current = withState(current, state);
      }
      if (lost > 0) {
        current = emit(current, {
          type: 'manaPoolEmptied',
          player: seat.id,
          wasted: lost,
        });
      }
      continue;
    }
    const state = updatePlayer(current.state, seat.id, (player) => ({ ...player, pool: EMPTY_MANA_POOL }));
    current = emit(withState(current, state), {
      type: 'manaPoolEmptied',
      player: seat.id,
      wasted,
    });
  }
  return current;
}

/**
 * Convenience for tests and bots: total mana a player could produce right now.
 *
 * A sum of what each untapped source promises rather than a count of them, for
 * the reason `tapPromise` exists: a board of two Gilded Lotuses has six mana
 * available and two sources, and `cost.ts` reads this as the ceiling on X.
 * A priced source adds what it nets over its tap-only use, never less than
 * nothing, which keeps this a ceiling: a filter that turns `{1}` into `{G}{G}`
 * adds one.
 */
export function availableMana(state: GameState, player: PlayerId): number {
  const plain = untappedManaSources(state, player).reduce(
    (total, candidate) => total + candidate.amount + bonusManaTotal(candidate.bonusMana),
    poolTotal(playerOf(state, player).pool),
  );
  const tapOnly = new Map(
    untappedManaSources(state, player).map((candidate) => [candidate.oid, candidate.amount]),
  );
  return untappedPricedSources(state, player).reduce(
    (total, candidate) =>
      total + Math.max(0, candidate.amount - manaValue(candidate.cost) - (tapOnly.get(candidate.oid) ?? 0)),
    plain,
  );
}

export function producibleColors(state: GameState, player: PlayerId): readonly Color[] {
  const colors = new Set<Color>();
  const sources = [
    ...untappedManaSources(state, player),
    ...untappedPricedSources(state, player).filter((candidate) => manaValue(candidate.cost) === 0),
  ];
  for (const candidate of sources) {
    for (const color of candidate.colors) {
      if (color !== 'C') colors.add(color);
    }
    for (const [color, amount] of Object.entries(candidate.bonusMana ?? {})) {
      if ((amount ?? 0) > 0 && color !== 'C') colors.add(color as Color);
    }
  }
  return COLORS.filter((color) => colors.has(color));
}
