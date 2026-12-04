/**
 * Targeting policy: score one candidate target tuple for one spell.
 *
 * The kernel enumerates target tuples for us (`targetChoicesFor`, folded into
 * the priority decision's cast options), so this policy never has to know what
 * is legal — only what is *good*. Each effect is scored independently against
 * the target chosen for it and the scores are summed, which is what makes
 * multi-effect cards (pump + gain life, counter + draw) come out sensibly.
 */
import type {
  Aura,
  AuraModification,
  Card,
  CountFilter,
  CounterKind,
  Effect,
  EffectOf,
  EffectScope,
  OverloadEffect,
  PlayerScope,
  PumpAmount,
  TargetFilter,
  TokenSpec,
} from '@mtg/dsl';
import {
  assertNever,
  counterStatBonus,
  EFFECT_CAPABILITIES,
  effectsForActivatedAbility,
  hasTarget,
  isAuraCard,
  isCreatureTokenSpec,
  isLiteralAmount,
  isOverloadOnlyEffect,
  isPermanentCard,
  isSourceBodyOnlyTarget,
  overloadEffectForMember,
  spellEffectsFor,
} from '@mtg/dsl';
import type { CastingCostChoice, GameState, ObjectId, PlayerId, StackEntry, Target } from '@mtg/kernel';
import {
  abilityAt,
  canCounterStackEntry,
  counterCount,
  countZoneCards,
  derivedCharacteristics,
  devotionAmount,
  controllerOf,
  filteredCountValue,
  hasGrantableKeyword,
  hasKeyword,
  hasKeywordAbility,
  isOnBattlefield,
  objectFilter,
  objectsInEffectScope,
  opponentOf,
  scopedDamageGroup,
  scopedGroup,
  PLAYER_IDS,
  powerOf,
  selectMatching,
  satisfiesTargetFilter,
  spellCardByOid,
  targetChoicesForEffects,
  targetSlotEffect,
  toughnessOf,
  tryObject,
} from '@mtg/kernel';
import type { CastPolicyConfig, RacePolicyConfig, TargetPolicyConfig } from '../config';
import { boardCreatureValue, isLethalDamage, modificationValueOn, printedCardValue } from '../evaluate';
import { isAttacking } from './combat';
import type { RaceAssessment } from './race';
import { assessRace } from './race';

interface TargetContext {
  readonly state: GameState;
  readonly me: PlayerId;
  readonly target: TargetPolicyConfig;
  readonly cast: CastPolicyConfig;
  readonly race: RacePolicyConfig;
  readonly assessment: RaceAssessment;
  /** The cast spell's retained X; zero for abilities and fixed-cost spells. */
  readonly chosenX: number;
  /** A spell being cast may still be in hand while its targets are scored. */
  readonly castingOid?: ObjectId | undefined;
  /**
   * The body the effect is printed on, when there is one.
   *
   * `fight` reads its power and a retained self target reads its object. Both
   * are values an activated or triggered ability already carries rather than
   * CR 115 choices. `undefined` for a spell, whose stack object is not a
   * battlefield permanent.
   */
  readonly sourceOid: ObjectId | undefined;
  /**
   * The permanents this cast option pays its additional sacrifice with, which
   * `paidSacrificePower` is the total power of.
   *
   * Empty for every other decision. It is a property of the *option* rather
   * than of the board — the kernel enumerates one cast option per legal
   * sacrifice set (`legal.ts`), so two options for one Fling differ in nothing
   * else — which is why it is carried here beside `chosenX` rather than derived
   * from the state.
   */
  readonly sacrifices: readonly ObjectId[];
}

function isMine(state: GameState, oid: ObjectId, me: PlayerId): boolean {
  const object = tryObject(state, oid);
  return object !== undefined && controllerOf(state, oid) === me;
}

/**
 * How much this opposing creature is worth removing *beyond its body*, given
 * what it is doing to the game.
 *
 * The body value alone answers "how good is this creature", which is the wrong
 * question for removal: the right question is "which creature is closest to
 * winning the game for its controller". Three named terms answer it — the share
 * of our remaining life its power represents, whether it is attacking us right
 * now, and whether it is the blocker standing between our own clock and their
 * life total.
 */
function threatValue(context: TargetContext, oid: ObjectId): number {
  const { state, me, race } = context;
  const object = tryObject(state, oid);
  if (object === undefined || object.card.kind !== 'creature') return 0;
  const power = Math.max(0, powerOf(state, oid));
  const life = Math.max(1, state.players[me].life);
  let value = race.threatWeight * Math.min(1, power / life);
  if (isAttacking(state, oid)) value += race.attackerRemovalBonus;
  if (context.assessment.winning && !object.tapped) value += race.blockerRemovalBonus;
  return value;
}

/**
 * What taking this body off the board is worth, before anything about what it
 * is doing to us right now.
 *
 * The anchor every removal-shaped score on this page is built from, and the
 * anchor an Aura's non-body clauses are priced as a share of
 * (`auraCombatDenialShare`). One owner rather than four copies of the same sum:
 * a burn spell that kills, a destroy, a lethal negative pump and an Aura that
 * shrinks a creature to nothing all take exactly one creature off the board,
 * and pricing any of them differently is the drift the shared evaluators exist
 * to prevent.
 */
function bodyRemovalValue(context: TargetContext, oid: ObjectId): number {
  return boardCreatureValue(context.cast, context.state, oid) + context.target.killBonus;
}

/** That, plus what this particular creature is doing to us (`threatValue`). */
function answerValue(context: TargetContext, oid: ObjectId): number {
  return bodyRemovalValue(context, oid) + threatValue(context, oid);
}

function lifeOf(state: GameState, player: PlayerId): number {
  return state.players[player].life;
}

/** Read the announced payload, including an ability whose source was sacrificed. */
function pendingEffects(state: GameState, entry: StackEntry): readonly Effect[] {
  if (entry.ability === null) {
    const card = spellCardByOid(state, entry.oid);
    return card === null || entry.castingCost === 'overload'
      ? []
      : spellEffectsFor(card, entry.mode, 'ordinary');
  }
  const ability =
    entry.sourceCard === undefined
      ? abilityAt(state, entry.ability.sourceOid, entry.ability.index)
      : entry.sourceCard.abilities[entry.ability.index];
  // Triggers can still be optional or conditional, so leave them out of this estimate.
  return ability?.kind === 'activated' ? effectsForActivatedAbility(ability, entry.mode) : [];
}

/** Own committed, still-legal single-target damage; not a prediction of an opponent's play. */
function pendingDamageAt(context: TargetContext, oid: ObjectId): number {
  const { state, me } = context;
  const object = tryObject(state, oid);
  if (object === undefined) return 0;
  let total = 0;
  for (const entry of state.stack) {
    if (
      entry.controller !== me ||
      !entry.targets.some((target) => target?.kind === 'permanent' && target.oid === oid)
    )
      continue;
    const sourceOid = entry.ability?.sourceOid;
    const source =
      entry.copiedSpell?.card ??
      (sourceOid === undefined
        ? entry.oid
        : tryObject(state, sourceOid)?.zone === 'battlefield'
          ? sourceOid
          : (entry.sourceCharacteristics ?? sourceOid));
    for (const [index, effect] of pendingEffects(state, entry).entries()) {
      const target = entry.targets[index];
      if (
        effect.kind !== 'dealDamage' ||
        effect.division !== undefined ||
        target?.kind !== 'permanent' ||
        target.oid !== oid
      )
        continue;
      const incarnation = entry.targetIncarnations?.[index];
      if (incarnation !== undefined && incarnation !== null && incarnation !== (object.incarnation ?? 0))
        continue;
      if (
        !targetChoicesForEffects(state, [effect], me, source)[0]?.some(
          (candidate) => candidate?.kind === 'permanent' && candidate.oid === oid,
        )
      )
        continue;
      total +=
        !isLiteralAmount(effect.amount) && effect.amount.kind === 'paidSacrificePower'
          ? Math.max(0, entry.paidSacrificePower ?? 0)
          : predictAmount(
              { ...context, chosenX: entry.x ?? 0, sourceOid, castingOid: undefined, sacrifices: [] },
              effect.amount,
              NOTHING_PREDICTED_EXILED,
              target,
            );
    }
  }
  return total;
}

/**
 * `deathtouch` defaults to false because a spell has none — every `dealDamage`
 * caller leaves it alone, so no burn spell's score moves. `fight` passes the
 * fighting body's own, since CR 702.2b is about the source of the damage and
 * a fight's source is a creature that can carry the keyword.
 */
function damageScore(
  context: TargetContext,
  amount: number,
  target: Target | null,
  deathtouch = false,
): number {
  const { state, me, target: weights } = context;
  if (target === null) return 0;
  if (target.kind === 'player') {
    if (target.player === me) return -weights.ownGoalPenalty;
    const lethal = amount >= lifeOf(state, target.player) ? weights.lethalBonus : 0;
    return amount * weights.faceDamageWeight + lethal;
  }
  if (target.kind === 'spell') return 0;
  const mine = isMine(state, target.oid, me);
  if (mine) return -weights.ownGoalPenalty;
  const pending = pendingDamageAt(context, target.oid);
  // Do not spend another removal effect on a body our stack already kills.
  if (
    !isLethalDamage(state, target.oid, pending, false) &&
    isLethalDamage(state, target.oid, pending + amount, deathtouch)
  )
    return answerValue(context, target.oid);
  return amount * weights.damageChipWeight;
}

function destroyScore(context: TargetContext, target: Target | null): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  if (isMine(state, target.oid, me)) return -weights.ownGoalPenalty;
  return answerValue(context, target.oid);
}

/**
 * `destroyScore`'s sign flipped, because a shield is the opposite of removal:
 * this policy wants it aimed at its own board and penalized the same
 * `ownGoalPenalty` for aiming it at the opponent's, which is a body this seat
 * would rather see through combat or a burn spell than protected from one.
 * No `killBonus` and no `threatValue` — those price a body coming *off* the
 * board, and this effect keeps one on it.
 */
function preventDamageScore(context: TargetContext, target: Target | null): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  if (!isMine(state, target.oid, me)) return -weights.ownGoalPenalty;
  return boardCreatureValue(context.cast, state, target.oid);
}

/**
 * A fight is removal that can answer back, and it is scored as both halves.
 *
 * The outgoing half is `damageScore` with the source's power as the amount, so
 * a fight that kills is priced exactly as a burn spell that kills and one that
 * merely bruises is priced exactly as a burn spell that bruises. Nothing about
 * the second reading is new; the whole point of routing through the existing
 * evaluator is that a 3-power fight and a Shock for 3 do not come out of two
 * different arithmetics.
 *
 * The returning half is what separates a fight from removal: our own body takes
 * the target's power back (CR 701.12a), so when that is lethal the score loses
 * the creature it kills with. That subtraction is why a 2/2's fight aimed at a
 * 5/5 comes out negative and the bot declines it, which is the behavior the
 * printed card has and a plain `destroyScore` arm would not.
 *
 * Deathtouch is read on both bodies, because a fight is the one place in this
 * policy where the source of the damage is a creature and can carry it (CR
 * 702.2b). A deathtouched 1/1 fighting a 6/6 kills it and dies, and both of
 * those facts are in the score.
 *
 * `sourceOid` absent scores zero rather than guessing. A fight only ever prints
 * on a creature's own enters trigger (`checkSourceBodyEffectInTrigger`), so the
 * source is known wherever this can actually be reached.
 */
function fightScore(context: TargetContext, target: Target | null): number {
  const { state, me, sourceOid, target: weights } = context;
  if (target === null || target.kind !== 'permanent' || sourceOid === undefined) return 0;
  if (tryObject(state, sourceOid)?.zone !== 'battlefield') return 0;
  if (isMine(state, target.oid, me)) return -weights.ownGoalPenalty;
  const dealt = damageScore(
    context,
    Math.max(0, powerOf(state, sourceOid)),
    target,
    hasKeyword(state, sourceOid, 'deathtouch'),
  );
  const struckBack = Math.max(0, powerOf(state, target.oid));
  const lost = isLethalDamage(state, sourceOid, struckBack, hasKeyword(state, target.oid, 'deathtouch'))
    ? boardCreatureValue(context.cast, state, sourceOid)
    : 0;
  return dealt - lost;
}

/**
 * A sweep is worth what it takes, measured rather than assumed, and what it is
 * worth depends on the zone it reaches into.
 *
 * The group comes from the kernel's own `objectsInEffectScope`, so the policy
 * scores exactly the objects the resolution would move. A board sweep prices
 * each member with the same `destroyScore` a single-target removal spell gets,
 * which is also what makes a sweep aimed at a board holding our own creatures
 * come out negative rather than merely small. A hand sweep cannot use that
 * function at all — `boardCreatureValue` and `threatValue` both read a
 * permanent, and a card in a hand is not one — so it is priced as the cards it
 * denies, at the same rate this policy values drawing one.
 */
/**
 * A board sweep is worth the sum of what it does to each body it reaches.
 *
 * The group comes from the kernel's own `objectsInEffectScope`, so the policy
 * scores exactly the objects the resolution would reach; deriving it a second
 * way here would let the bot value a sweep the kernel does not perform. The
 * per-member scorer is passed in because five primitives sweep the battlefield
 * now and each is worth what its *unscoped* form is worth, once per body — a
 * one-sided wrath is N destroys, "tap all creatures target opponent controls"
 * is N taps, and Overrun is N pumps. That is also what makes a sweep aimed at a
 * board holding our own creatures come out negative rather than merely small.
 *
 * Battlefield scopes only, and the call sites are what guarantee it: the four
 * primitives that reach here admit no other scope (`SCOPES_LEGAL_ON`,
 * `@mtg/dsl`), and `scopedExileScore` switches on the zone before delegating.
 * Every scorer this takes reads a permanent, and a card in a hand is not one.
 */
function scopedBoardScore(
  context: TargetContext,
  scope: EffectScope,
  filter: TargetFilter | undefined,
  target: Target | null,
  perMember: (context: TargetContext, member: Target) => number,
  additionalFilter?: TargetFilter,
): number {
  return scopedDamageGroup(context.state, scope, filter, additionalFilter, target, context.me).reduce(
    (sum, oid) => sum + perMember(context, { kind: 'permanent', oid }),
    0,
  );
}

function scopedExileScore(
  context: TargetContext,
  scope: EffectScope,
  filter: TargetFilter | undefined,
  target: Target | null,
): number {
  switch (scope) {
    // A battlefield scope is worth what a one-sided wrath over its filtered
    // group is worth. Mass Polymorph is the controller-relative, targetless
    // member; the targeted-player scope shares the same arithmetic.
    case 'creaturesThatPlayerControls':
    case 'allPermanents':
    case 'permanentsYouControl':
    case 'permanentsOpponentsControl':
      return scopedBoardScore(context, scope, filter, target, destroyScore);
    case 'creatureCardsInPlayerHand': {
      if (target === null || target.kind !== 'player') return 0;
      const group = objectsInEffectScope(context.state, scope, target.player);
      return harmfulPlayerScore(context, target, group.length * context.target.cardDrawValue);
    }
    // The same "the graveyard is a zone nothing here reads" stance
    // `effectScore`'s `destroyPermanent` comment states below: this policy has
    // no term for what a card sitting in a graveyard denies (recursion,
    // flashback, delve), so a graveyard sweep scores as doing nothing rather
    // than as a guess this evaluator cannot check.
    case 'creatureCardsInPlayerGraveyard':
    case 'creatureCardsInAllGraveyards':
      return 0;
    // Strict DSL validation reserves this linked target-and-group scope for
    // damage. Keep the total switch honest without assigning an exile policy
    // to an effect shape no card can parse.
    case 'targetAndPermanentsItsPlayerControls':
      return 0;
    default:
      return assertNever(scope, 'scopedExileScore');
  }
}

function pumpScore(context: TargetContext, power: number, toughness: number, target: Target | null): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  const mine = isMine(state, target.oid, me);
  const object = tryObject(state, target.oid);
  if (object === undefined) return 0;
  // A negative toughness modification is removal in disguise: score it as a kill.
  const wouldDie = toughnessOf(state, target.oid) + toughness - object.damage <= 0;
  const delta = power * weights.pumpPowerWeight + toughness * weights.pumpToughnessWeight;
  // A modification that kills nothing and lands the wrong way round is an own
  // goal, and stays negative so a spell is held for a better moment. But a
  // trigger that must be aimed still has to tell the lesser own goal from the
  // greater: shrinking their survivor beats shrinking ours (#360), so each
  // own goal is offset by the stats it moves rather than flat.
  if (!mine) {
    if (wouldDie) return answerValue(context, target.oid);
    return -weights.ownGoalPenalty - delta;
  }
  if (wouldDie) return -weights.ownGoalPenalty;
  return delta < 0 ? -weights.ownGoalPenalty + delta : delta;
}

/**
 * A layer-7b base P/T set, priced as the board it leaves rather than as a pump.
 *
 * The numbers on the card say nothing on their own: "base 1/1" is removal on a
 * 5/5 and a gift on a 0/1, so this reads the creature it is pointed at and
 * prices the difference. That much it shares with `pumpScore`. What it does not
 * share is that function's verdict on a debuff that does not kill, which is
 * `-ownGoalPenalty` — right for `-1/-1`, wrong here, because a set to base 0
 * takes the whole of a creature's power out of the combat whether or not the
 * body dies. Delegating to `pumpScore` made the bot refuse to cast Diminish at
 * any creature it could not kill, which is every creature the probe deck
 * fields, and the calibration corpus caught it as an unreached card.
 *
 * The delta ignores what applies *after* layer 7b: a +1/+1 counter (7d) and any
 * 7c modifier survive the set, so a 5/5 that is 5/5 because of a counter reads
 * one point low here. Approximate on purpose — re-deriving the layers for a
 * hypothetical record is `characteristics.ts`'s job, and this is a scoring
 * heuristic rather than the board.
 */
function baseSetScore(
  context: TargetContext,
  power: number,
  toughness: number,
  target: Target | null,
): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  const object = tryObject(state, target.oid);
  if (object === undefined) return 0;
  const powerDelta = power - powerOf(state, target.oid);
  const toughnessDelta = toughness - toughnessOf(state, target.oid);
  const wouldDie = toughness - object.damage <= 0;
  if (isMine(state, target.oid, me)) {
    if (wouldDie) return -weights.ownGoalPenalty;
    return powerDelta * weights.pumpPowerWeight + toughnessDelta * weights.pumpToughnessWeight;
  }
  if (wouldDie) return answerValue(context, target.oid);
  // Their creature, still alive, and smaller: worth what the power and
  // toughness taken off it would have been worth added to one of mine. A set
  // that leaves it bigger is the gift, and costs what any own goal costs.
  const gain = -powerDelta * weights.pumpPowerWeight + -toughnessDelta * weights.pumpToughnessWeight;
  return gain > 0 ? gain : -weights.ownGoalPenalty;
}

function playerScore(context: TargetContext, target: Target | null, valueForMe: number): number {
  const { me, target: weights } = context;
  if (target === null || target.kind !== 'player') return valueForMe;
  return target.player === me ? valueForMe : -Math.abs(valueForMe) - weights.ownGoalPenalty;
}

function harmfulPlayerScore(context: TargetContext, target: Target | null, valueAgainstThem: number): number {
  const { me, target: weights } = context;
  if (target === null || target.kind !== 'player') return 0;
  return target.player === opponentOf(me) ? valueAgainstThem : -weights.ownGoalPenalty;
}

/**
 * Which way a player sweep lands, from the scoring seat's side of the table.
 *
 * `+1` when the whole of it falls on this seat, `-1` when the whole of it falls
 * on the opponent, `0` when it falls on both and cancels. That is the entire
 * shape of a differential policy's answer to a sweep: the three arms that read
 * it keep their own arithmetic (a draw is worth `cardDrawValue` a card whoever
 * draws it), and only the sign and the cancellation differ between scopes.
 *
 * Zero for `eachPlayer` is arithmetic rather than a shrug — the same cards come
 * off both libraries and the two terms cancel — and it is what Temple Bell and
 * Howling Banshee have always scored. What makes those cards is that their
 * controller chose the moment, and this policy has no term for tempo.
 *
 * Total over `PLAYER_SCOPES`, which is the point: the day a third scope arrives
 * this stops compiling rather than inheriting an answer nobody checked.
 */
function sweepDirection(scope: PlayerScope): number {
  switch (scope) {
    case 'eachPlayer':
      return 0;
    case 'eachOpponent':
      return -1;
    default:
      return assertNever(scope, 'sweepDirection');
  }
}

/** Number of cards a literal or whole-hand discard removes from one seat. */
function discardCount(state: GameState, player: PlayerId, count: number | 'all'): number {
  const handSize = state.players[player].hand.length;
  return count === 'all' ? handSize : Math.min(count, handSize);
}

/** Differential value of an untargeted discard across its named seats. */
function discardSweepScore(
  context: TargetContext,
  scope: PlayerScope,
  count: number | 'all',
  valuePerCard: number,
): number {
  const opponent = opponentOf(context.me);
  if (scope === 'eachOpponent') {
    return discardCount(context.state, opponent, count) * valuePerCard;
  }
  return (
    (discardCount(context.state, opponent, count) - discardCount(context.state, context.me, count)) *
    valuePerCard
  );
}

function tapScore(context: TargetContext, target: Target | null): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  if (isMine(state, target.oid, me)) return -weights.ownGoalPenalty;
  const object = tryObject(state, target.oid);
  if (object !== undefined && object.tapped) return 0;
  return weights.tapValue + threatValue(context, target.oid);
}

/**
 * `tapScore` read backwards, and the three sign flips are the whole of it.
 *
 * The permanent has to be the scoring seat's own, so an untap aimed across the
 * table is the own goal a tap aimed at its own board is. The permanent has to
 * be *tapped*, and an untap aimed at one that is not scores zero rather than
 * `tapValue` — `untapObject` no-ops there, so a score above zero would be this
 * policy paying for an event the kernel is about to decline to emit.
 *
 * What it is worth is `tapValue` plus the body, and the body is
 * `boardCreatureValue` rather than `threatValue` because the permanent belongs
 * to the seat doing the scoring: a threat is measured from across the table and
 * there is no table between these two. A land or a Voltaic Key scores the flat
 * `tapValue` alone, which is the honest reading — this policy prices boards in
 * bodies, and the mana an untapped artifact is about to make is spent by a cast
 * this function never sees, exactly as `addMana`'s arm says.
 */
/**
 * A keyword the creature already has is worth nothing, which is `untapScore`'s
 * rule about an untapped permanent and for the identical reason: the layer-6
 * record still gets built, but `hasGrantableKeyword` answered the same before
 * and after, so a score above zero would be this policy paying for a board that
 * did not move.
 *
 * `hasGrantableKeyword` rather than `hasKeyword`, because the field reaches the
 * grantable keyword *abilities* too and those land in the other half of
 * `Characteristics`: asking `hasKeyword` about double strike answers no on a
 * creature that already has it, and the policy would pay twice for one grant.
 *
 * Aimed across the table it is an own goal, with no `wouldDie` escape hatch of
 * the sort `pumpScore` has. A negative pump is removal in disguise; nothing on
 * `GRANTABLE_KEYWORDS` is a drawback, so this one has no second reading.
 *
 * What it is worth to its own side is one point of power, and that is a
 * deliberate flat rate rather than a table. Trample on a 7/7 into a chump
 * blocker wins a game and trample on a 1/1 does nothing, deathtouch is a
 * removal spell on a creature that must be blocked and nothing on one that
 * will not be, and every one of those readings needs the *combat* this policy
 * is scoring a target for and does not yet model. A per-keyword table here
 * would be nine guesses where the vocabulary already declined to make one
 * (`UNPRICED_EFFECT_KINDS`); one honest unit keeps the grant preferred over
 * doing nothing and beaten by anything the policy can actually measure.
 */
function grantKeywordScore(
  context: TargetContext,
  effect: Extract<Effect, { kind: 'grantKeywordUntilEndOfTurn' }>,
  target: Target | null,
): number {
  const { state, me, target: weights } = context;
  const oid =
    target?.kind === 'permanent'
      ? target.oid
      : effect.target.kind === 'selfCreature'
        ? context.sourceOid
        : undefined;
  if (oid === undefined) return 0;
  if (!isMine(state, oid, me)) return -weights.ownGoalPenalty;
  if (tryObject(state, oid) === undefined) return 0;
  const grant = hasGrantableKeyword(state, oid, effect.keyword) ? 0 : weights.pumpPowerWeight;
  const removal =
    effect.removeKeywordAbility === 'defender' && hasKeywordAbility(state, oid, 'defender')
      ? weights.pumpPowerWeight
      : 0;
  return grant + removal;
}

/**
 * `grantKeywordScore` with the keyword check dropped, because there is nothing
 * to check: "can't be blocked this turn" is a turn-scoped record rather than a
 * keyword, so it cannot already be on the creature and there is no
 * already-has-it zero to return. Aimed across the table it is the same own goal
 * for the same reason — no reading of unblockable helps the seat being attacked.
 *
 * One flat `pumpPowerWeight`, which is `grantKeywordScore`'s deliberate flat
 * rate and its argument verbatim: what evasion is worth is the combat it wins,
 * this policy scores a target rather than a combat, and a table of guesses here
 * would be worse than one honest unit that keeps the effect preferred over
 * nothing and beaten by anything measurable.
 */
function unblockableScore(context: TargetContext, target: Target | null): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  if (!isMine(state, target.oid, me)) return -weights.ownGoalPenalty;
  if (tryObject(state, target.oid) === undefined) return 0;
  return weights.pumpPowerWeight;
}

/**
 * The sign is flipped from every other arm in this group, and that is the whole
 * content of the row: a lure is aimed at a creature the *opponent* controls, so
 * `isMine` is the own goal here rather than the good outcome.
 *
 * `tapValue` is what it is worth, borrowed from `untapScore` because the trade
 * is the same one seen from the other side — an opposing creature spends the
 * turn where this seat put it instead of where its controller wanted it. It is
 * not worth the body on top of that, the way an untap is worth the body it
 * frees: the creature is still on the battlefield, still blocking nothing this
 * seat cares about only if this seat then attacks, and whether the attack
 * happens is a combat this policy does not model.
 */
function lureScore(context: TargetContext, target: Target | null): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  if (isMine(state, target.oid, me)) return -weights.ownGoalPenalty;
  if (tryObject(state, target.oid) === undefined) return 0;
  return weights.tapValue;
}

function untapScore(context: TargetContext, target: Target | null): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  if (!isMine(state, target.oid, me)) return -weights.ownGoalPenalty;
  const object = tryObject(state, target.oid);
  if (object === undefined || !object.tapped) return 0;
  return weights.tapValue + boardCreatureValue(context.cast, state, target.oid);
}

/** Temporary theft gets the opponent's body for one turn without removing it. */
function temporaryControlScore(context: TargetContext, target: Target | null): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  if (isMine(state, target.oid, me)) return -weights.ownGoalPenalty;
  if (tryObject(state, target.oid) === undefined) return 0;
  return boardCreatureValue(context.cast, state, target.oid) + threatValue(context, target.oid);
}

/**
 * Value of handing an opponent a source whose controller takes recurring upkeep damage.
 *
 * The swing is counted in both directions: this seat stops taking the damage
 * and the opponent starts taking it. One firing is certain if the source
 * remains there; `triggerValue` supplies the existing confidence in one more
 * firing rather than introducing a Jinxed-Idol-only horizon constant.
 */
function sourceControlTransferScore(context: TargetContext, target: Target | null): number {
  if (
    target === null ||
    target.kind !== 'player' ||
    target.player === context.me ||
    context.sourceOid === undefined
  ) {
    return 0;
  }
  const source = tryObject(context.state, context.sourceOid);
  if (source?.zone !== 'battlefield') return 0;
  const controllerDamage = source.card.abilities.reduce((sum, ability) => {
    if (ability.kind !== 'triggered' || ability.condition !== 'beginningOfYourUpkeep') return sum;
    return (
      sum +
      ability.effects.reduce((abilitySum, effect) => {
        if (
          effect.kind !== 'dealDamage' ||
          !isLiteralAmount(effect.amount) ||
          effect.target.kind !== 'noTarget' ||
          effect.scope !== undefined ||
          effect.players !== undefined
        ) {
          return abilitySum;
        }
        return abilitySum + effect.amount;
      }, 0)
    );
  }, 0);
  const expectedFirings = 1 + context.cast.triggerValue.beginningOfYourUpkeep;
  return controllerDamage * context.target.faceDamageWeight * 2 * expectedFirings;
}

function bounceScore(context: TargetContext, target: Target | null): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  if (isMine(state, target.oid, me)) return -weights.ownGoalPenalty;
  return (
    boardCreatureValue(context.cast, state, target.oid) * 0.6 +
    weights.bounceValue +
    threatValue(context, target.oid)
  );
}

/** Value of moving a targeted object to its owner's hand from its current zone. */
function returnToHandScore(context: TargetContext, target: Target | null): number {
  if (target?.kind !== 'card') return bounceScore(context, target);
  const object = tryObject(context.state, target.oid);
  if (object === undefined) return 0;
  return object.owner === context.me ? context.target.cardDrawValue : -context.target.cardDrawValue;
}

/** Value of one graveyard card becoming a permanent on the battlefield. */
function graveyardPermanentValue(context: TargetContext, card: Card): number {
  if (!isPermanentCard(card)) return 0;
  if (card.kind === 'creature') {
    return context.cast.creatureBaseValue + card.power * context.cast.powerWeight;
  }
  return Math.max(context.target.cardDrawValue, printedCardValue(context.cast, card));
}

function counterScore(context: TargetContext, target: Target | null): number {
  const { state, target: weights } = context;
  if (target === null || target.kind !== 'spell') return 0;
  const entry = state.stack.find((item) => item.oid === target.oid);
  if (entry === undefined) return 0;
  if (entry.controller === context.me) return -weights.ownGoalPenalty;
  return weights.counterValue + boardCreatureValue(context.cast, state, target.oid);
}

/**
 * What one token adds to the board, as this policy measures a board: bodies.
 *
 * A token with no body adds none. That is not the policy shrugging — a part
 * token is an artifact that waits to be spent, and the swing it eventually
 * causes is the counter it places, which this evaluator has no term for any
 * more than it has one for a keyword (see `putCounters` below). Scoring it as a
 * 0-power creature would be the same arithmetic and a claim that a Trophy Horn
 * is a creature.
 */
function tokenScore(context: TargetContext, token: TokenSpec): number {
  if (!isCreatureTokenSpec(token)) return 0;
  return context.cast.creatureBaseValue + token.power * context.cast.powerWeight;
}

interface PredictedExileTally {
  readonly cards: number;
  readonly permanents: number;
}

const NOTHING_PREDICTED_EXILED: PredictedExileTally = { cards: 0, permanents: 0 };

/**
 * What this effect would exile, split the same way as the kernel's two
 * resolution tallies.
 *
 * The prediction is necessary because the policy runs before the spell
 * resolves. `scopedGroup` is the kernel's own group derivation, including the
 * controller-relative space scopes that choose no target. Cards exclude
 * tokens; permanents include them but only while the predicted move starts on
 * the battlefield. That distinction is Mass Polymorph's "that many."
 */
function exiledBy(context: TargetContext, effect: Effect, target: Target | null): PredictedExileTally {
  if (effect.kind !== 'exileTarget') return NOTHING_PREDICTED_EXILED;
  const oids =
    effect.scope !== undefined
      ? scopedGroup(context.state, effect.scope, effect.scopeFilter, target, context.me)
      : target?.kind === 'permanent'
        ? [target.oid]
        : [];
  return oids.reduce<PredictedExileTally>((tally, oid) => {
    const object = tryObject(context.state, oid);
    if (object === undefined) return tally;
    return {
      cards: tally.cards + (object.token ? 0 : 1),
      permanents: tally.permanents + (object.zone === 'battlefield' ? 1 : 0),
    };
  }, NOTHING_PREDICTED_EXILED);
}

/**
 * How many cards sit in a graveyard right now, `whose` this policy's `Amount`
 * evaluator is given.
 *
 * `'you'` is the caster's own, mirroring how the kernel resolves the same word
 * against the effect's controller (`kernel/effects.ts`'s `evaluateAmount`,
 * `amount.ts`'s docblock on `CardsInGraveyardSchema`); `'each'` sums both, in
 * the same `PLAYER_IDS` order the kernel walks.
 */
function graveyardCount(context: TargetContext, whose: 'you' | 'each'): number {
  const { state, me } = context;
  if (whose === 'each') {
    return PLAYER_IDS.reduce<number>((total, player) => total + state.players[player].graveyard.length, 0);
  }
  return state.players[me].graveyard.length;
}

/**
 * How many permanents in `controller`'s domain match `filter`, read off the
 * board this policy is looking at right now. `null` means both sides.
 *
 * `countMatching` (CR 107.3h) is a snapshot of the board, not an event log,
 * so unlike `exiledCardsBy` there is nothing to predict across the rest of
 * the spell's own effect list — the pre-resolution board is already the
 * right count for every tuple this policy scores, except the one where an
 * earlier effect of the same spell changes the board first, which a scoring
 * heuristic can afford to miss. `objectFilter` and `selectMatching` are the
 * same public primitives `@mtg/kernel`'s own evaluator builds `countMatching`
 * on, so this reads the identical shape the resolution will, the same
 * reasoning `objectsInEffectScope` above was exported for.
 */
function countMatching(
  state: GameState,
  controller: PlayerId | null,
  filter: CountFilter,
  excludeSource = false,
  sourceOid?: ObjectId,
): number {
  if (excludeSource && sourceOid === undefined) {
    throw new Error('a predicted count excluding its source has no source object');
  }
  return selectMatching(
    state,
    state.battlefield,
    derivedCharacteristics(state),
    objectFilter({
      cardTypes: filter.cardTypes ?? null,
      subtypes: filter.subtypes ?? null,
      names: filter.names ?? null,
      controller,
      excludeOids: excludeSource && sourceOid !== undefined ? [sourceOid] : null,
    }),
  ).length;
}

/**
 * The same count, narrowed to the permanents carrying one of the named
 * counters.
 *
 * Its own helper rather than an optional argument to `countMatching` above,
 * because the narrowing is answered against a different source: the filter is
 * a question for `derivedCharacteristics`, and a counter is not a derived
 * characteristic (layer 7d derives P/T from it, which is why `@mtg/dsl`'s
 * `countWithCounter` is a member and not a filter field). `counterCount` is the
 * same public primitive the kernel's own evaluator uses, so this policy
 * predicts the number the resolution will read rather than a second reading of
 * it.
 */
function countWithCounter(
  state: GameState,
  me: PlayerId,
  filter: CountFilter,
  counters: readonly CounterKind[],
): number {
  const matching = selectMatching(
    state,
    state.battlefield,
    derivedCharacteristics(state),
    objectFilter({
      cardTypes: filter.cardTypes ?? null,
      subtypes: filter.subtypes ?? null,
      names: filter.names ?? null,
      controller: me,
    }),
  );
  return matching.filter((oid) => {
    const object = tryObject(state, oid);
    if (object === undefined) return false;
    return counters.some((kind) => counterCount(object.counters, kind) > 0);
  }).length;
}

/**
 * The greatest power among the permanents `filter` names on `me`'s side, or 0
 * when it names none.
 *
 * A reduction beside the two counters above rather than a mode on either, for
 * the reason `@mtg/dsl`'s `GreatestPowerAmongSchema` gives: `max` over an empty
 * set is not what `count` over one is, and CR 107.3 pins the empty answer at 0.
 * Power comes off `derivedCharacteristics`, so the policy predicts the number
 * the kernel will read after the layer walk rather than the printed one.
 */
function greatestPowerAmong(state: GameState, me: PlayerId, filter: CountFilter): number {
  const map = derivedCharacteristics(state);
  let greatest = 0;
  for (const oid of selectMatching(
    state,
    state.battlefield,
    map,
    objectFilter({
      cardTypes: filter.cardTypes ?? null,
      subtypes: filter.subtypes ?? null,
      names: filter.names ?? null,
      controller: me,
    }),
  )) {
    const power = map.get(oid)?.power ?? 0;
    if (power > greatest) greatest = power;
  }
  return greatest;
}

/**
 * Lands of one basic type, on one side of the table or on both.
 *
 * A second counter beside `countMatching` rather than a filter fed into it,
 * because `landsWithSubtype`'s `each` axis has no `CountFilter` spelling: the
 * filter above always reads one player's half of the battlefield, and "on the
 * battlefield" is a null controller. Mirrors the kernel's own helper of the
 * same name — this policy predicts what the kernel will compute, so the two
 * count the same permanents.
 */
function countLandsWithSubtype(state: GameState, subtype: string, controller: PlayerId | null): number {
  return selectMatching(
    state,
    state.battlefield,
    derivedCharacteristics(state),
    objectFilter({ cardTypes: ['land'], subtypes: [subtype], controller }),
  ).length;
}

/**
 * A printed quantity, as this policy expects it to come out.
 *
 * `exiled` is the pair of card and permanent counts earlier effects of the
 * same spell are predicted to have produced by the time this one applies — the
 * policy's version of the kernel's resolution tally. Without it a spell whose
 * result counts its own sweep scores the linked result as zero.
 *
 * `cardsInGraveyard` reads the graveyard as the board stands before the spell
 * resolves, not as an earlier effect in the same list would leave it after
 * milling into it. That gap is the same one `destroyPermanent`'s comment below
 * names for the graveyard generally, here on the one path that actually counts
 * it; a card pairing "mill N" with "gain life equal to cards in your
 * graveyard" is rare enough that a stale count on it costs less than the
 * per-player mill bookkeeping `exiled`-style plumbing would add everywhere
 * else to avoid it.
 *
 * `PumpAmount` rather than `Amount` because the pump's stat deltas admit a rate
 * as well as a count, and this policy has to price Mutilate before it decides
 * where to aim it.
 */
function predictAmount(
  context: TargetContext,
  amount: PumpAmount,
  exiled: PredictedExileTally,
  target: Target | null,
): number {
  if (isLiteralAmount(amount)) return amount;
  switch (amount.kind) {
    case 'exiledThisResolution':
      return exiled.cards;
    case 'permanentsExiledThisResolution':
      return exiled.permanents;
    case 'cardsInGraveyard':
      return graveyardCount(context, amount.whose);
    case 'countZoneCards':
      return countZoneCards(context.state, context.me, amount, context.castingOid);
    case 'devotion': {
      const count = devotionAmount(context.state, context.me, amount.color);
      return 'negative' in amount ? -count : count;
    }
    case 'filteredCount': {
      const state = context.state;
      const map = amount.zone === 'battlefield' ? derivedCharacteristics(state) : new Map();
      return filteredCountValue(
        { state, battlefield: state.battlefield, map },
        amount,
        context.me,
        context.sourceOid,
        context.castingOid,
      );
    }
    case 'controllerLifeTotal':
      return context.state.players[context.me].life;
    case 'countMatching':
      return countMatching(
        context.state,
        amount.whose === 'each' ? null : context.me,
        amount.filter,
        amount.excludeSource === true,
        context.sourceOid,
      );
    case 'countWithCounter':
      return countWithCounter(context.state, context.me, amount.filter, amount.counters);
    case 'countMatchingOpponent':
      return countMatching(context.state, opponentOf(context.me), amount.filter);
    case 'landsWithSubtype':
      return countLandsWithSubtype(
        context.state,
        amount.subtype,
        amount.whose === 'each' ? null : context.me,
      );
    case 'greatestPowerAmong':
      return greatestPowerAmong(context.state, context.me, amount.among);
    case 'damageDealtThisResolution':
      // What this resolution has already dealt, which a targeting policy runs
      // *before* any of it has happened: the span is empty at decision time, so
      // there is no number here to predict. Zero is the true prediction rather
      // than a shrug — the policy is choosing a target for the clause that will
      // deal the damage, and Corrupt's life-gain clause takes no target at all.
      return 0;
    case 'cardsShuffledFromGraveyardThisResolution':
      // The count is created by an earlier resolving instruction and cannot distinguish target tuples now.
      return 0;
    case 'lifeLostThisResolution':
      // Like the damage-linked rider above, this amount is read after the
      // targeting policy has finished. Blood Tithe's life-gain clause is
      // untargeted, so zero is the honest pre-resolution prediction here.
      return 0;
    case 'thatCreatureToughness':
      // The value belongs to an earlier target slot, while this scorer is
      // called one tuple member at a time and the referent slot itself carries
      // null. The linked life-gain clause cannot change which creature the
      // spell may target, so zero is the honest neutral prediction here; the
      // kernel retains and applies the exact layered value at resolution.
      return 0;
    case 'paidSacrificePower':
      // The payment choice belongs to the complete cast action, and the option
      // carries it: `context.sacrifices` is the set this option pays with, so
      // the power is the layered power of those permanents right now. It read
      // zero until `mtg-sejo`, which made Fling's whole payload score nothing
      // and let the bot pick between its sacrifice options by enumeration
      // order. A caller with no payment to name still gets zero.
      return context.sacrifices.reduce((sum, oid) => sum + Math.max(0, powerOf(context.state, oid)), 0);
    case 'sourcePower':
      return context.sourceOid !== undefined && isOnBattlefield(context.state, context.sourceOid)
        ? powerOf(context.state, context.sourceOid)
        : 0;
    case 'sacrificedPermanentPowerThisResolution':
      // The permanent is chosen during resolution, after this target scorer has
      // finished. It therefore cannot distinguish target tuples here.
      return 0;
    case 'revealedCardManaValueThisResolution':
      // This value is fixed only after the untargeted reveal-to-hand link has
      // resolved, so it cannot distinguish target tuples at choice time.
      return 0;
    case 'triggeringCreaturePower':
      // Fixed by the triggering event and unavailable to a cast-time scorer.
      return 0;
    case 'triggeringCreatureToughness':
      // Fixed by the triggering event and unavailable to a cast-time scorer.
      return 0;
    case 'triggeringDamageAmount':
      // Fixed by the triggering event and unavailable to a cast-time scorer.
      return 0;
    case 'halfTargetLibraryRoundedDown':
      return target?.kind === 'player'
        ? Math.floor(context.state.players[target.player].library.length / 2)
        : 0;
    case 'paidSacrificeToughness':
      // Fixed by the activation payment and not represented in target-scoring context.
      return 0;
    case 'paidDiscardManaValue':
      // The payment is fixed by the complete activation option, outside this target-only context.
      return 0;
    case 'triggeringSpellChosenColorCount':
      return 0;
    case 'ratePer':
      // The rate the board is standing at right now, which is also the number
      // the kernel will fix at resolution unless something changes in between —
      // and nothing does, between choosing a target and putting the spell on
      // the stack. So this is a prediction only in the sense that every other
      // arm here is one.
      return amount.rate * predictAmount(context, amount.each, exiled, target);
    case 'chosenX':
      return context.chosenX;
    default:
      return assertNever(amount, 'predictAmount');
  }
}

function effectOf<K extends Effect['kind']>(effect: Effect, kind: K): EffectOf<K> {
  if (effect.kind !== kind) {
    throw new Error(
      `${EFFECT_CAPABILITIES[effect.kind].targetScoring} scoring cannot read ${effect.kind} as ${kind}`,
    );
  }
  return effect as EffectOf<K>;
}

function effectScore(
  context: TargetContext,
  effect: Effect,
  target: Target | null,
  exiled: PredictedExileTally,
  dividedDamage?: number,
): number {
  const weights = context.target;
  const number = (amount: PumpAmount): number => predictAmount(context, amount, exiled, target);
  const family = EFFECT_CAPABILITIES[effect.kind].targetScoring;
  switch (family) {
    case 'damage': {
      if (effect.kind === 'preventNextDamageToYouAndRetaliate') {
        return damageScore(context, number(effect.amount), target);
      }
      const scored = effectOf(effect, 'dealDamage');
      const amount = dividedDamage ?? number(scored.amount);
      if (scored.scope === undefined) return damageScore(context, amount, target);
      const scopeAmount = scored.scopeAmount === undefined ? amount : number(scored.scopeAmount);
      const group = scopedBoardScore(
        context,
        scored.scope,
        scored.scopeFilter,
        target,
        (inner, member) => damageScore(inner, scopeAmount, member),
        scored.additionalScopeFilter,
      );
      return scored.scope === 'targetAndPermanentsItsPlayerControls'
        ? damageScore(context, amount, target) + group
        : group;
    }
    case 'destroy': {
      if (effect.kind === 'destroyPermanent') {
        return effect.scope === undefined
          ? destroyScore(context, target)
          : scopedBoardScore(context, effect.scope, effect.scopeFilter, target, destroyScore);
      }
      if (effect.kind !== 'petrifyCreature' && effect.kind !== 'returnSourceAuraAttached') {
        throw new Error(`destroy scoring cannot read ${effect.kind}`);
      }
      return destroyScore(context, target);
    }
    case 'exile': {
      const scored = effectOf(effect, 'exileTarget');
      return scored.scope === undefined
        ? destroyScore(context, target)
        : scopedExileScore(context, scored.scope, scored.scopeFilter, target);
    }
    case 'pump': {
      const scored = effectOf(effect, 'pumpUntilEndOfTurn');
      const power = number(scored.power);
      const toughness = number(scored.toughness);
      return scored.scope === undefined
        ? pumpScore(context, power, toughness, target)
        : scopedBoardScore(context, scored.scope, scored.scopeFilter, target, (inner, member) =>
            pumpScore(inner, power, toughness, member),
          );
    }
    case 'draw': {
      const scored = effectOf(effect, 'drawCards');
      return scored.players !== undefined
        ? sweepDirection(scored.players) * number(scored.count) * weights.cardDrawValue
        : playerScore(context, target, number(scored.count) * weights.cardDrawValue);
    }
    case 'gainLife': {
      const scored = effectOf(effect, 'gainLife');
      return playerScore(context, target, number(scored.amount) * weights.lifeGainValue);
    }
    case 'counterSpell':
      return counterScore(context, target);
    case 'token': {
      const scored = effectOf(effect, 'createToken');
      return number(scored.count) * tokenScore(context, scored.token);
    }
    case 'tap':
      if (effect.kind === 'tapPermanent' && effect.scope !== undefined) {
        return scopedBoardScore(context, effect.scope, effect.scopeFilter, target, tapScore);
      }
      if (
        effect.kind !== 'tapPermanent' &&
        effect.kind !== 'detainPermanent' &&
        effect.kind !== 'skipNextUntap'
      ) {
        throw new Error(`tap scoring cannot read ${effect.kind}`);
      }
      return tapScore(context, target);
    case 'bounce':
      return bounceScore(context, target);
    case 'returnToHand':
      return returnToHandScore(context, target);
    case 'fight':
      return fightScore(context, target);
    case 'mill': {
      const scored = effectOf(effect, 'millCards');
      return harmfulPlayerScore(context, target, number(scored.count) * weights.millValue);
    }
    case 'graveyardPurge':
      return harmfulPlayerScore(context, target, 0.2);
    case 'counters': {
      const scored = effectOf(effect, 'putCounters');
      const bonus = counterStatBonus(scored.counter);
      const placed = number(scored.count);
      const per = (at: Target | null): number =>
        pumpScore(context, placed * bonus.power, placed * bonus.toughness, at);
      if (scored.scope === undefined) return per(target);
      if (target === null || target.kind !== 'player') return 0;
      return objectsInEffectScope(context.state, scored.scope, target.player).reduce(
        (sum, oid) => sum + per({ kind: 'permanent', oid }),
        0,
      );
    }
    case 'reanimate': {
      const scored = effectOf(effect, 'returnFromGraveyard');
      if (scored.scope === undefined) {
        if (target === null || target.kind !== 'card') return 0;
        if (scored.destination === 'hand') return returnToHandScore(context, target);
        const object = tryObject(context.state, target.oid);
        if (object === undefined) return 0;
        const permanent = graveyardPermanentValue(context, object.card);
        return scored.control === 'you' || object.owner === context.me ? permanent : -permanent;
      }
      if (target === null || target.kind !== 'player') return 0;
      const members = objectsInEffectScope(context.state, scored.scope, target.player);
      if (scored.destination === 'hand') {
        const drawn = members.length * weights.cardDrawValue;
        return target.player === context.me ? drawn : -drawn;
      }
      const bodies = members.reduce((sum, oid) => {
        const card = tryObject(context.state, oid)?.card;
        if (card === undefined || card.kind !== 'creature') return sum;
        return sum + context.cast.creatureBaseValue + card.power * context.cast.powerWeight;
      }, 0);
      return target.player === context.me ? bodies : -bodies;
    }
    case 'graveyardExile':
      if (effect.kind !== 'exileGraveyard') throw new Error(`graveyard scoring cannot read ${effect.kind}`);
      if (!('target' in effect) || target === null || target.kind !== 'player') return 0;
      if (target.player === context.me) return -weights.ownGoalPenalty;
      return context.state.players[target.player].graveyard.length * weights.cardDrawValue;
    case 'discard': {
      const scored = effectOf(effect, 'discardCards');
      return scored.players !== undefined
        ? discardSweepScore(context, scored.players, scored.count, weights.cardDrawValue)
        : harmfulPlayerScore(
            context,
            target,
            target?.kind === 'player'
              ? discardCount(context.state, target.player, scored.count) * weights.cardDrawValue
              : 0,
          );
    }
    case 'chooseDiscard': {
      const scored = effectOf(effect, 'chooseDiscard');
      return harmfulPlayerScore(context, target, scored.count * weights.cardDrawValue);
    }
    case 'chooseFromRevealedHand':
      return harmfulPlayerScore(context, target, weights.cardDrawValue);
    case 'loseLife': {
      const scored = effectOf(effect, 'loseLife');
      return scored.players !== undefined
        ? -sweepDirection(scored.players) * number(scored.amount) * weights.faceDamageWeight
        : damageScore(context, number(scored.amount), target);
    }
    case 'loseGame':
      return harmfulPlayerScore(context, target, weights.lethalBonus);
    case 'setLife': {
      const scored = effectOf(effect, 'setLife');
      return (number(scored.amount) - lifeOf(context.state, context.me)) * weights.lifeGainValue;
    }
    case 'flipCoin': {
      const scored = effectOf(effect, 'flipCoin');
      const branchValue = (effects: readonly Effect[] | undefined): number => {
        const branch = effects ?? [];
        const slotEffect = targetSlotEffect(effect);
        const branchTargets: readonly (Target | null)[] = branch.map((nested) =>
          nested === slotEffect
            ? target
            : hasTarget(nested) &&
                isSourceBodyOnlyTarget(nested.target.kind) &&
                context.sourceOid !== undefined
              ? { kind: 'permanent', oid: context.sourceOid }
              : null,
        );
        return scoreEffectList(context, branch, branchTargets);
      };
      return (branchValue(scored.winEffects) + branchValue(scored.loseEffects)) / 2;
    }
    case 'preventDamage':
      return preventDamageScore(context, target);
    case 'untap':
      return untapScore(context, target);
    case 'grantKeyword':
      return grantKeywordScore(context, effectOf(effect, 'grantKeywordUntilEndOfTurn'), target);
    case 'control':
      return temporaryControlScore(context, target);
    case 'sourceControlTransfer':
      return sourceControlTransferScore(context, target);
    case 'unblockable':
      return unblockableScore(context, target);
    case 'lure':
      return lureScore(context, target);
    case 'basePt': {
      const scored = effectOf(effect, 'setBasePtUntilEndOfTurn');
      return baseSetScore(context, scored.power, scored.toughness, target);
    }
    case 'animateLand': {
      const scored = effectOf(effect, 'animateLandWhileSourceOnBattlefield');
      return target?.kind === 'permanent' && isMine(context.state, target.oid, context.me)
        ? scored.power * weights.pumpPowerWeight + scored.toughness * weights.pumpToughnessWeight
        : -weights.ownGoalPenalty;
    }
    case 'sacrifice':
      return harmfulPlayerScore(context, target, weights.killBonus);
    case 'zero':
      return 0;
    default:
      return assertNever(family, 'scoreEffectByCapability');
  }
}

/**
 * How much the enchanted creature's toughness moves under this clause.
 *
 * Only the two P/T members move it: `grantKeyword` is layer 6, `definePt` is
 * unreachable on an Aura by construction (`AuraStaticModificationSchema` does
 * not admit it, because a CDA sets its *source's* P/T and an enchanted creature
 * is a different permanent), and the combat and untap clauses are rules
 * permissions rather than characteristics. So this is a sum over the clause and
 * needs no layer walk of its own — the same reading `policies/activate.ts`'s
 * `clauseToughness` takes of an equip clause, one member wider because an Aura
 * may print a rate and an equip clause may not.
 */
function auraToughnessDelta(context: TargetContext, modifications: readonly AuraModification[]): number {
  let total = 0;
  for (const modification of modifications) {
    if (modification.kind === 'statBonus') total += modification.toughness;
    if (modification.kind === 'statBonusPer') {
      total +=
        modification.toughness * predictAmount(context, modification.each, NOTHING_PREDICTED_EXILED, null);
    }
  }
  return total;
}

function grantedEffectReferent(effect: Effect, host: ObjectId, controller: PlayerId): Target | null {
  if (!hasTarget(effect)) return null;
  if (isSourceBodyOnlyTarget(effect.target.kind)) return { kind: 'permanent', oid: host };
  return effect.target.kind === 'noTarget' ? { kind: 'player', player: controller } : null;
}

function grantedAbilityHostValue(
  context: TargetContext,
  host: ObjectId,
  ability:
    | Extract<AuraModification, { kind: 'grantTriggeredAbility' }>['ability']
    | Extract<AuraModification, { kind: 'grantActivatedAbility' }>['ability'],
): number {
  const controller = controllerOf(context.state, host);
  const hostContext = targetContext(
    context.state,
    controller,
    context.cast,
    context.target,
    context.race,
    context.chosenX,
    host,
  );
  let value = 0;
  for (const effect of ability.effects) {
    value +=
      effect.kind === 'sacrificeSelf'
        ? -bodyRemovalValue(hostContext, host)
        : effectScore(
            hostContext,
            effect,
            grantedEffectReferent(effect, host, controller),
            NOTHING_PREDICTED_EXILED,
          );
  }
  return ability.kind === 'triggered' && ability.optional === true ? Math.max(0, value) : value;
}

/**
 * What one clause of an Aura does **to the creature it lands on** — positive if
 * the host is better off carrying it, negative if it is worse off, in the units
 * `bodyRemovalValue` measures a body in.
 *
 * The sign is the whole of this function, and it is the one thing
 * `@mtg/deckbuild`'s `auraModificationValue` deliberately throws away: that file
 * takes `Math.abs` because it is asking how much *card* an Aura is, and the
 * caster gains exactly what the host loses either way. A target policy is asking
 * the question the absolute value erased — which side of the table the host
 * should be on — so it takes the case list and the argument from there and none
 * of the numbers, which are a deck evaluator's scale and not this one's.
 *
 * Two of the nine members come back signed and already on the right scale from
 * `modificationValueOn`, which is `@mtg/sim`'s own evaluator and reads the board
 * (a keyword the creature already has is worth nothing to grant it again). The
 * rate member is that same arithmetic with the tally counted live rather than at
 * `definePtAssumedCount`: Quag Sickness is `-1/-1` per Swamp, and how many
 * Swamps are actually out is the difference between a debuff and a kill.
 *
 * The other six are priced here because that evaluator has nothing to say about
 * them. Three of them are not a `StaticModification` at all — `grantLandwalk`,
 * `doesNotUntap` and `gainControl` are Aura vocabulary and nothing else prints
 * them — and the three combat restrictions are members it answers 0 for, on the
 * stated ground that it has a body-shaped scale and a combat permission is not
 * a body. So the five that are not `gainControl` are priced against this
 * policy's own removal anchor and its own keyword table.
 *
 * `gainControl` is not priced here at all. It is worth the same on every host
 * and its value is not a property of the host but of the *move*, which
 * `auraScore` handles in a branch of its own.
 */
function auraModificationHostValue(
  context: TargetContext,
  host: ObjectId,
  modification: AuraModification,
): number {
  const { state, cast, target: weights } = context;
  switch (modification.kind) {
    case 'statBonus':
    case 'grantKeyword':
      return modificationValueOn(cast, state, host, modification);
    case 'statBonusPer': {
      const count = predictAmount(context, modification.each, NOTHING_PREDICTED_EXILED, null);
      return (
        modification.power * count * cast.powerWeight + modification.toughness * count * cast.toughnessWeight
      );
    }
    case 'cantAttack':
    case 'cantBlock':
    case 'cantActivateAbilities':
      return -weights.auraCombatDenialShare * bodyRemovalValue(context, host);
    case 'cantAttackAuraControllerOrPlaneswalkers':
      return isMine(state, host, context.me)
        ? 0
        : -weights.auraCombatDenialShare * bodyRemovalValue(context, host);
    case 'doesNotUntap':
      // The whole anchor rather than a share of it, and `@mtg/deckbuild`'s
      // argument for the same choice holds here unchanged: a creature held
      // tapped cannot attack, cannot block and cannot pay a tap cost either, so
      // it is strictly more than the two combat clauses together.
      return -bodyRemovalValue(context, host);
    case 'cantBeBlocked':
      return cast.keywordValue.flying;
    case 'grantLandwalk':
      return weights.auraLandwalkShare * cast.keywordValue.flying;
    case 'grantTriggeredAbility':
    case 'grantActivatedAbility':
      return grantedAbilityHostValue(context, host, modification.ability);
    case 'gainControl':
      return 0;
    default:
      return assertNever(modification, 'auraModificationHostValue');
  }
}

/**
 * What attaching this Aura to this host is worth to the seat casting it.
 *
 * An Aura prints no effect (CR 303.4), so the sum `scoreEffectTargets` takes
 * over the effect list is zero on every legal host and the choice fell through
 * to enumeration order — which is battlefield order, which is arrival order.
 * `ownGoalPenalty` did not catch it either, because that is charged per effect
 * and there are none. This is the arm that prices the host instead, and it is
 * `destroyScore` and `preventDamageScore` in one function because an Aura is
 * either of those depending on what its clause says.
 *
 * Four branches, in the order the rules resolve them:
 *
 *  - the clause takes the host's toughness to 0 or below (CR 704.5e), which is
 *    removal wearing an enchantment's frame — Quag Sickness on a small body is
 *    a destroy-target-creature and is priced as one, and pointed at our own
 *    board it is the own goal that started this;
 *  - the clause moves the host to our side (CR 613.1b, layer 2). Worth the
 *    answer plus the body, because the swing is two creatures wide where a
 *    destroy is one — the argument `@mtg/deckbuild`'s `auraControlMultiple`
 *    makes, reached here through numbers this policy already has rather than a
 *    new weight. Aimed at a creature we already control it buys nothing, and is
 *    refused for what `preventDamageScore` refuses a shield on the opponent's
 *    board for: the wrong side is the wrong side even when nothing of ours dies
 *    for it;
 *  - the clause helps the host, so we want it on ours;
 *  - the clause hurts the host, so we want it on theirs, and `threatValue`
 *    breaks the tie between two of theirs exactly as it does for removal.
 *
 * One stated limit. Between two of *our* creatures a beneficial Aura is worth
 * the same on both unless a keyword lands redundantly, so which one carries it
 * is enumeration order — the tie `policies/activate.ts`'s `hostQuality` breaks
 * for an equip by reading what the defending board can block. The same term
 * would break it here and is not in this change: nothing in the reported play
 * or in the bead turns on it, and an added constant per host is the bug that
 * file's docblock warns about.
 */
function auraScore(context: TargetContext, aura: Aura, target: Target | null): number {
  const { state, me, target: weights } = context;
  if (target === null || target.kind !== 'permanent') return 0;
  const object = tryObject(state, target.oid);
  if (object === undefined) return 0;
  const mine = isMine(state, target.oid, me);
  const modifications = aura.modifications;

  const toughness = auraToughnessDelta(context, modifications);
  if (toughnessOf(state, target.oid) + toughness - object.damage <= 0) {
    return mine ? -weights.ownGoalPenalty : answerValue(context, target.oid);
  }
  if (modifications.some((modification) => modification.kind === 'gainControl')) {
    return mine
      ? -weights.ownGoalPenalty
      : answerValue(context, target.oid) + boardCreatureValue(context.cast, state, target.oid);
  }

  let hostValue = 0;
  for (const modification of modifications) {
    hostValue += auraModificationHostValue(context, target.oid, modification);
  }
  // A clause worth nothing on this host — a keyword it already has — is worth
  // nothing on either side, and charging the penalty would claim otherwise.
  if (hostValue === 0) return 0;
  if (hostValue > 0) return mine ? hostValue : -weights.ownGoalPenalty;
  return mine ? -weights.ownGoalPenalty : -hostValue + threatValue(context, target.oid);
}

/**
 * The board and the weights every scorer on this page reads, in one record.
 *
 * Built in one place because both entry points below need the identical one and
 * `assessRace` is not free: a second literal here would be a second chance for
 * the two arms of a cast decision to score against different readings of the
 * same race.
 */
function targetContext(
  state: GameState,
  me: PlayerId,
  castConfig: CastPolicyConfig,
  targetConfig: TargetPolicyConfig,
  race: RacePolicyConfig,
  chosenX: number,
  sourceOid: ObjectId | undefined,
  sacrifices: readonly ObjectId[] = [],
): TargetContext {
  return {
    state,
    me,
    target: targetConfig,
    cast: castConfig,
    race,
    assessment: assessRace(state, me, race),
    chosenX,
    sourceOid,
    sacrifices,
  };
}

/**
 * Total value of resolving an effect list against this exact target tuple. The
 * tuple is parallel to the list, matching the kernel's `StackEntry.targets`.
 *
 * Written over an effect list rather than over a card because an activated
 * ability's payload is the same ten primitives a spell's is, aimed by the same
 * enumeration at the same board. A second copy of this switch, scoring an
 * ability's damage differently from a spell's, is exactly the drift the shared
 * evaluators exist to prevent.
 */
export function scoreEffectTargets(
  state: GameState,
  me: PlayerId,
  effects: readonly Effect[],
  targets: readonly (Target | null)[],
  castConfig: CastPolicyConfig,
  targetConfig: TargetPolicyConfig,
  race: RacePolicyConfig,
  chosenX = 0,
  sourceOid?: ObjectId,
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: Readonly<Record<number, readonly number[]>>,
  sacrifices?: readonly ObjectId[],
): number {
  const context = targetContext(state, me, castConfig, targetConfig, race, chosenX, sourceOid, sacrifices);
  return scoreEffectList(context, effects, targets, multiTargets, damageAllocations);
}

/** Scores one sequential effect list against an already-derived board context. */
function scoreEffectList(
  context: TargetContext,
  effects: readonly Effect[],
  targets: readonly (Target | null)[],
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: Readonly<Record<number, readonly number[]>>,
): number {
  let total = 0;
  // The policy's resolution mark: effects are scored in printed order and each
  // one sees what the earlier ones are predicted to have exiled, exactly as the
  // kernel's resolution loop does.
  let exiled = NOTHING_PREDICTED_EXILED;
  for (const [index, effect] of effects.entries()) {
    const selected = multiTargets?.[index] ?? [targets[index] ?? null];
    if (effect.kind === 'exchangeControl') {
      const creatures = selected.filter(
        (target): target is Extract<Target, { readonly kind: 'permanent' }> =>
          target?.kind === 'permanent' && tryObject(context.state, target.oid)?.zone === 'battlefield',
      );
      if (creatures.length === 2) {
        const [first, second] = creatures;
        if (first !== undefined && second !== undefined) {
          const firstMine = isMine(context.state, first.oid, context.me);
          const secondMine = isMine(context.state, second.oid, context.me);
          if (firstMine !== secondMine) {
            const gained = firstMine ? second.oid : first.oid;
            const given = firstMine ? first.oid : second.oid;
            total +=
              boardCreatureValue(context.cast, context.state, gained) -
              boardCreatureValue(context.cast, context.state, given);
          }
        }
      }
      continue;
    }
    for (const [targetIndex, target] of selected.entries()) {
      const dividedDamage =
        effect.kind !== 'dealDamage' || effect.division === undefined
          ? undefined
          : effect.division.kind === 'asYouChoose'
            ? damageAllocations?.[index]?.[targetIndex]
            : Math.floor(predictAmount(context, effect.amount, exiled, target) / selected.length);
      total += effectScore(context, effect, target, exiled, dividedDamage);
      const moved = exiledBy(context, effect, target);
      exiled = {
        cards: exiled.cards + moved.cards,
        permanents: exiled.permanents + moved.permanents,
      };
    }
  }
  return total;
}

/**
 * Total value of casting `card` with this exact target tuple. The tuple is
 * parallel to `effectsFor(card, mode)`, matching the kernel's
 * `StackEntry.targets` — which for a modal card (`legal.ts`'s `castOptions`)
 * is the chosen mode's effect list, never `card.effects`, which a modal card
 * leaves empty by construction (CR 700.2, `@mtg/dsl`'s `checkEffects`). Read
 * `card.effects` here instead and every modal cast option scores zero on
 * every target tuple regardless of what the chosen mode does, because the
 * effect loop below has nothing to iterate.
 *
 * An Aura is the same sentence about a different empty list, and it is answered
 * here rather than inside `scoreEffectTargets` for the reason `legal.ts`'s
 * `castOptions` answers it before it reads the effect list: an Aura's whole text
 * is `card.aura`, its host is `targets[0]` off `targetChoicesFor` rather than
 * off any effect's target, and there is no effect list to hand the loop. The
 * split falls on the same line in both files, so the enumeration and the policy
 * agree about what a cast of this card is. `scoreEffectTargets` keeps no aura
 * arm because an ability is the other caller and no ability attaches an Aura —
 * an equip clause is `policies/activate.ts`'s `attachmentValue`.
 */
export function scoreTargets(
  state: GameState,
  me: PlayerId,
  card: Card,
  targets: readonly (Target | null)[],
  castConfig: CastPolicyConfig,
  targetConfig: TargetPolicyConfig,
  race: RacePolicyConfig,
  chosenX = 0,
  mode: number | null = null,
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: Readonly<Record<number, readonly number[]>>,
  sacrifices?: readonly ObjectId[],
  castingCost?: CastingCostChoice,
  castingOid?: ObjectId,
): number {
  if (isAuraCard(card)) {
    return auraScore(
      targetContext(state, me, castConfig, targetConfig, race, chosenX, undefined, sacrifices),
      card.aura,
      targets[0] ?? null,
    );
  }
  if (castingCost === 'overload') {
    return scoreOverloadEffects(
      targetContext(state, me, castConfig, targetConfig, race, chosenX, undefined, sacrifices),
      card,
      spellEffectsFor(card, null, 'overload'),
    );
  }
  const context = targetContext(state, me, castConfig, targetConfig, race, chosenX, undefined, sacrifices);
  return scoreEffectList(
    { ...context, castingOid },
    spellEffectsFor(card, mode, 'ordinary'),
    targets,
    multiTargets,
    damageAllocations,
  );
}

/** Scores the same exact current-board cohort the Overload resolver will read. */
function scoreOverloadEffects(
  context: TargetContext,
  sourceCard: Card,
  effects: readonly OverloadEffect[],
): number {
  let total = 0;
  for (const effect of effects) {
    if (!isOverloadOnlyEffect(effect)) {
      total += scoreEffectList(context, [effect], [null]);
      continue;
    }
    if (effect.kind === 'counterSpell') {
      const ordinary: Effect = { kind: 'counterSpell' };
      for (const entry of context.state.stack) {
        if (entry.ability !== null || entry.controller === context.me) continue;
        if (!canCounterStackEntry(context.state, entry.oid, sourceCard)) continue;
        total += scoreEffectList(context, [ordinary], [{ kind: 'spell', oid: entry.oid }]);
      }
      continue;
    }
    const ownSide = effect.kind === 'cantBeBlockedThisTurn';
    const memberEffect = overloadEffectForMember(effect);
    for (const oid of context.state.battlefield) {
      if ((controllerOf(context.state, oid) === context.me) !== ownSide) continue;
      if (!satisfiesTargetFilter(context.state, oid, effect.scopeFilter)) continue;
      total += scoreEffectList(context, [memberEffect], [{ kind: 'permanent', oid }]);
    }
  }
  return total;
}
