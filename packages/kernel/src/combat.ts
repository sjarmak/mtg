/**
 * Combat: legality of attacks and blocks, and the damage steps.
 *
 * Every evergreen keyword in the pinned vocabulary lands here:
 *
 *  - vigilance  — attacking does not tap (CR 702.20b)
 *  - haste      — ignores summoning sickness when attacking (CR 702.10b)
 *  - flying     — blockable only by flying or reach (CR 702.9b)
 *  - reach      — may block flyers (CR 702.17b)
 *  - menace     — must be blocked by two or more creatures (CR 702.110b)
 *  - firstStrike— damage in its own earlier step (CR 510.4)
 *  - deathtouch — any nonzero damage counts as lethal, both for the
 *                 state-based kill and for lethal-damage assignment (CR 702.2b/c)
 *  - trample    — excess over lethal assignment goes to the player (CR 702.19b)
 *  - lifelink   — damage also gains that much life (CR 702.15b)
 *
 * And one `KeywordAbility` kind, which lands here for the same reason the
 * evergreen nine do rather than because it is spelled differently:
 *
 *  - doubleStrike — damage in the first-strike step *and* the regular one
 *                   (CR 702.4b). `vocabulary.ts` says why it is a keyword
 *                   ability rather than a tenth entry in `KEYWORDS`.
 */
import type { AttackAdmission, CombatModification, Keyword, StaticAbility } from '@mtg/dsl';
import { assertNever, isAuraCard, isCombatStaticModification } from '@mtg/dsl';
import {
  assignsCombatDamageByToughness,
  briberyCountersCantAttackOrBlockApplies,
  creaturesAssignCombatDamageByToughness,
} from './game-rules';
import type { ObjectId, PlayerId } from './ids';
import { opponentOf } from './ids';
import { isRingBearer, ringTierOf } from './ring';
import {
  abilitiesOf,
  isCreatureObject,
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasKeyword,
  hasKeywordAbility,
  hasSubtype,
  keywordAbilitiesOf,
  powerOf,
  toughnessOf,
} from './layers';
import type { Attack, AttackerOrder, Block, CombatDefender, GameState, TurnCombatRule } from './state';
import type { Trace } from './trace';
import { emit, withState } from './trace';
import type { DamageInstance } from './damage';
import { applyDamage } from './damage';
import { creaturesControlledBy, getObject, isOnBattlefield, landsControlledBy, tapObject } from './zones';
import { copiableCardOf } from './state';
import {
  attachedSources,
  auraForbidsBlock,
  auraForbidsBlocker,
  equipmentForbidsBlocker,
  auraRestrictsHostToSubtype,
  countAttachmentModifications,
  hasAttachmentModification,
  hasAuraModification,
} from './attach';
import { bestowAuraOf } from './bestow';
import { isProtectedFrom } from './keyword-abilities';
import { staticPlayerRuleApplies, staticPlayerRuleInstances } from './player-rules';
import { liveStaticAbilityAffects } from './live-static';
import { counterCount } from './continuous';
import { isDetained } from './detention';
import { lookupObject } from './object-table';
import { satisfiesTargetFilter } from './target-filter';
import { isAttackDefenderProhibitedByAura, isAttackDefenderProhibitedByStatic } from './combat-state';
import { canPayBlockTaxes } from './attack-tax';

/**
 * Whether some static ability printed on any battlefield permanent currently
 * imposes `kind` on `target` — the general form of `attach.ts`'s
 * `hasAuraModification`, over printed statics rather than the attachment
 * relation.
 *
 * `mtg-t3ik` added this alongside the existing query rather than folding the
 * two together: an Aura's restriction is relative to what it is attached to
 * (`source.attachedTo === host`), a plain static's is relative to its own
 * printed scope (`matchesStaticScope`), and the two live queries read
 * different fields off a different kind of source. Both stay live rather than
 * registered, for `hasAuraModification`'s reason: `attachAuraTo` (`attach.ts`)
 * and `registerStatics` (`abilities.ts`) already fall through with no
 * `ContinuousEffect` for these combat kinds, because none of them changes a
 * printed characteristic — there is nothing for a layer to hold.
 */
export function hasCombatModification(
  state: GameState,
  target: ObjectId,
  kind: CombatModification['kind'],
): boolean {
  return hasCombatModificationMatching(state, target, (modification) => modification.kind === kind);
}

function countCombatModifications(
  state: GameState,
  target: ObjectId,
  kind: CombatModification['kind'],
): number {
  let count = 0;
  for (const { source, ability } of battlefieldStatics(state)) {
    if (
      isCombatStaticModification(ability.modification) &&
      ability.modification.kind === kind &&
      liveStaticAbilityAffects(state, ability, source, target)
    ) {
      if (
        ability.modification.kind === 'canBlockAdditionalCreature' &&
        ability.modification.perEquipment === true
      ) {
        count += state.battlefield.filter(
          (candidate) =>
            getObject(state, candidate).attachedTo === target && hasSubtype(state, candidate, 'Equipment'),
        ).length;
      } else {
        count +=
          ability.modification.kind === 'canBlockAdditionalCreature' ? (ability.modification.count ?? 1) : 1;
      }
    }
  }
  return count;
}

/**
 * Whether some static ability printed on any battlefield permanent currently
 * imposes a combat modification satisfying `matches` on `target`.
 *
 * The predicate form of `hasCombatModification` for the one combat kind that
 * carries a sentence of its own (`mustBeBlockedIfAble`'s `printedSentence`):
 * the Lure sentence means every able blocker must take this attacker (CR
 * 509.1c all-able), while `printedSentence: 'mustBeBlocked'` means one block
 * suffices, and the two need different requirements in `block-requirements.ts`.
 */
export function hasCombatModificationMatching(
  state: GameState,
  target: ObjectId,
  matches: (modification: CombatModification) => boolean,
): boolean {
  return battlefieldStatics(state).some(
    ({ source, ability }) =>
      isCombatStaticModification(ability.modification) &&
      matches(ability.modification) &&
      liveStaticAbilityAffects(state, ability, source, target),
  );
}

interface BattlefieldStatic {
  readonly source: ObjectId;
  readonly ability: StaticAbility;
}

const BATTLEFIELD_STATICS = new WeakMap<GameState, readonly BattlefieldStatic[]>();

/**
 * Every static ability on the battlefield right now, with its source, in
 * battlefield order and then ability order.
 *
 * The combat questions ask it once per creature, and they used to read every
 * permanent's abilities each time, so one attack declaration cost the creatures
 * times the board (#309). The list is a pure function of an immutable state, so
 * it is collected once per state, which is how `layers.ts` caches its own walks.
 */
function battlefieldStatics(state: GameState): readonly BattlefieldStatic[] {
  const cached = BATTLEFIELD_STATICS.get(state);
  if (cached !== undefined) return cached;
  const found: BattlefieldStatic[] = [];
  for (const source of state.battlefield) {
    if (lookupObject(state.objects, source) === undefined) continue;
    for (const ability of abilitiesOf(state, source)) {
      if (ability.kind === 'static') found.push({ source, ability });
    }
  }
  BATTLEFIELD_STATICS.set(state, found);
  return found;
}

/** Whether a creature is prohibited from attacking by any live restriction. */
function cannotAttack(state: GameState, target: ObjectId): boolean {
  const cantWithoutMaxSpeed =
    (state.speed?.[controllerOf(state, target)] ?? 0) < 4 &&
    abilitiesOf(state, target).some(
      (ability) => ability.kind === 'staticPlayerRule' && ability.rule === 'cantAttackOrBlockUnlessMaxSpeed',
    );
  return (
    cantWithoutMaxSpeed ||
    isDetained(state, target) ||
    hasTurnCombatRule(state, target, 'cantAttackThisTurn') ||
    hasAttachmentModification(state, target, 'cantAttack') ||
    auraRestrictsHostToSubtype(state, target) ||
    hasCombatModification(state, target, 'cantAttack') ||
    hasCombatModification(state, target, 'cantAttackOrBlock') ||
    (briberyCountersCantAttackOrBlockApplies(state) &&
      counterCount(getObject(state, target).counters, 'bribery') > 0)
  );
}

/** Whether a creature is prohibited from blocking by any live restriction. */
function cannotBlock(state: GameState, target: ObjectId): boolean {
  const cantWithoutMaxSpeed =
    (state.speed?.[controllerOf(state, target)] ?? 0) < 4 &&
    abilitiesOf(state, target).some(
      (ability) => ability.kind === 'staticPlayerRule' && ability.rule === 'cantAttackOrBlockUnlessMaxSpeed',
    );
  const blackBlocked =
    characteristicsOf(state, target).colors.includes('B') &&
    state.battlefield.some((sourceOid) =>
      abilitiesOf(state, sourceOid).some(
        (ab) => ab.kind === 'staticPlayerRule' && ab.rule === 'blackCreaturesCantBlock',
      ),
    );
  return (
    blackBlocked ||
    cantWithoutMaxSpeed ||
    hasKeywordAbility(state, target, 'decayed') ||
    isDetained(state, target) ||
    getObject(state, target).suspected === true ||
    (hasKeywordAbility(state, target, 'unleash') &&
      counterCount(getObject(state, target).counters, 'plusOnePlusOne') > 0) ||
    hasAttachmentModification(state, target, 'cantBlock') ||
    auraRestrictsHostToSubtype(state, target) ||
    hasCombatModification(state, target, 'cantBlock') ||
    hasCombatModification(state, target, 'cantAttackOrBlock') ||
    (briberyCountersCantAttackOrBlockApplies(state) &&
      counterCount(getObject(state, target).counters, 'bribery') > 0)
  );
}

/**
 * Whether a creature may not take this combat role without a companion. "Can't attack alone"
 * (Bonded Construct) is the attack half only, so a block-role question ignores it.
 */
export function cannotActAlone(state: GameState, target: ObjectId, role: 'attack' | 'block'): boolean {
  if (
    hasAuraModification(state, target, 'cantAttackOrBlockAlone') &&
    (role === 'attack' ||
      attachedSources(state, target).some((oid) => {
        const src = lookupObject(state.objects, oid);
        const copied = copiableValuesOf(state, oid);
        const card = src?.bestowed === true ? (bestowAuraOf(copied) ?? copied) : copied;
        return (
          isAuraCard(card) &&
          card.aura.modifications.some(
            (mod) => mod.kind === 'cantAttackOrBlockAlone' && mod.only !== 'attack',
          )
        );
      }))
  ) {
    return true;
  }
  return battlefieldStatics(state).some(
    ({ source, ability }) =>
      isCombatStaticModification(ability.modification) &&
      ability.modification.kind === 'cantAttackOrBlockAlone' &&
      (role === 'attack' || ability.modification.only !== 'attack') &&
      liveStaticAbilityAffects(state, ability, source, target),
  );
}

/** A whole attack declaration's cross-creature restriction, if it violates one. */
export function attackCohortRestriction(state: GameState, attackers: readonly ObjectId[]): string | null {
  if (attackers.length > 1) {
    for (const attacker of attackers) {
      const ctrl = controllerOf(state, attacker);
      if (
        staticPlayerRuleInstances(state, ctrl, 'selfCanOnlyAttackAlone').some(
          (inst) => inst.sourceOid === attacker,
        )
      ) {
        return `${attacker} can only attack alone`;
      }
    }
  }
  const only = attackers.length === 1 ? attackers[0] : undefined;
  return only !== undefined &&
    (hasCombatModification(state, only, 'cantAttackOrBlockAlone') ||
      hasAuraModification(state, only, 'cantAttackOrBlockAlone'))
    ? `${only} can't attack alone`
    : null;
}

/** A whole block declaration's cross-creature restriction, if it violates one. */
export function blockCohortRestriction(
  state: GameState,
  assignments: readonly { readonly blocker: ObjectId }[],
): string | null {
  const blockers = [...new Set(assignments.map((assignment) => assignment.blocker))];
  const only = blockers.length === 1 ? blockers[0] : undefined;
  return only !== undefined && cannotActAlone(state, only, 'block') ? `${only} can't block alone` : null;
}

/**
 * Whether a turn-scoped CR 508/509 rule of `rule` is currently imposed on
 * `subject` (`state.turnCombatRules`, `state.ts`).
 *
 * The read side of the third parallel array, and deliberately the same shape
 * as `hasCombatModification` so a caller in `legal.ts` or `canBlock` asks one
 * question of both. The difference is where the answer comes from: the static
 * query re-reads printed abilities off the battlefield, this one reads a
 * record written when an effect resolved. A permanent's printed static outlives
 * the turn; this does not.
 */
export function hasTurnCombatRule(
  state: GameState,
  subject: ObjectId,
  rule: TurnCombatRule['rule'],
): boolean {
  return state.turnCombatRules.some(
    (imposed) => 'subject' in imposed && imposed.subject === subject && imposed.rule === rule,
  );
}

/**
 * The players a turn-scoped `attacksYouThisTurnIfAble` on `subject` names as
 * acceptable defenders.
 *
 * A list rather than one player because two Sirens under different controllers
 * can lure the same creature in one turn. CR 508.1d then asks only that the
 * declaration satisfy the maximum number of requirements it can, and a single
 * attack satisfies whichever requirement names the player it attacked; the
 * creature cannot attack two players at once, so the list is what a legality
 * check intersects against rather than a set it must cover.
 *
 * Empty means no such rule is on `subject`. It does not mean the requirement is
 * satisfiable: a named player who is not a legal defender of the attack being
 * declared is CR 508.1a's unobeyable requirement, and `legal.ts` is where that
 * collapses back to no requirement at all.
 */
export function luredDefenders(state: GameState, subject: ObjectId): readonly PlayerId[] {
  const players: PlayerId[] = [];
  for (const imposed of state.turnCombatRules) {
    if (!('subject' in imposed) || imposed.subject !== subject) continue;
    if (imposed.rule !== 'attacksYouThisTurnIfAble') continue;
    if (!players.includes(imposed.defender)) players.push(imposed.defender);
  }
  return players;
}

/**
 * Every keyword a `blockOnlyCreaturesWithKeyword` static (CR 509.1b) requires
 * `blocker` to see in an attacker, from every source whose scope covers it.
 *
 * Plural rather than one winning restriction, because CR 509.1b's combined
 * restrictions AND: a blocker under two such statics at once must satisfy
 * both named keywords, not either — `card.ts`'s `AuraCombatModificationSchema`
 * docblock (and this ability's own on `ability-shape.ts`) state the same rule
 * for the reason it generalizes here.
 */
function requiredBlockKeywords(state: GameState, blocker: ObjectId): readonly Keyword[] {
  const keywords: Keyword[] = [];
  for (const source of state.battlefield) {
    const object = lookupObject(state.objects, source);
    if (object === undefined) continue;
    if (object.attachedTo === blocker) {
      const copied = copiableValuesOf(state, source);
      const card = object.bestowed === true ? (bestowAuraOf(copied) ?? copied) : copied;
      if (isAuraCard(card)) {
        for (const mod of card.aura.modifications) {
          if (mod.kind === 'blockOnlyCreaturesWithKeyword') keywords.push(mod.keyword);
        }
      }
    }
    for (const ability of abilitiesOf(state, source)) {
      if (ability.kind !== 'static') continue;
      if (ability.modification.kind !== 'blockOnlyCreaturesWithKeyword') continue;
      if (!liveStaticAbilityAffects(state, ability, source, blocker)) continue;
      keywords.push(ability.modification.keyword);
    }
    if (object.attachedTo === blocker) {
      const card = copiableCardOf(object);
      if (card.kind === 'enchantment' && card.aura !== undefined) {
        for (const mod of card.aura.modifications) {
          if (mod.kind === 'blockOnlyCreaturesWithKeyword') keywords.push(mod.keyword);
        }
      }
    }
  }
  return keywords;
}

/**
 * Every creature subtype a `cantBeBlockedBySubtype` static (CR 509.1b) forbids
 * from blocking `attacker`, from every source whose scope covers it.
 *
 * `requiredBlockKeywords`'s mirror, and the mirroring is exact except for which
 * end of the block the scope names: that one walks the statics that reach the
 * *blocker* and collects what the attacker must have, this one walks the statics
 * that reach the *attacker* and collects what the blocker must not be.
 *
 * Plural for the same reason and under the same rule. CR 509.1b asks that no
 * restriction be disobeyed, so a Juggernaut printing two of these forbids the
 * union of the subtypes they name rather than whichever the reader hit first.
 * The union here against the intersection there is not two rules: one member
 * states a permission and this one states a prohibition, and complementing a
 * permission is what turns an AND over restrictions into a union of what they
 * exclude.
 */
function hasBlockerRestriction(state: GameState, attacker: ObjectId, blocker: ObjectId): boolean {
  const fromStatics = battlefieldStatics(state).some(({ source, ability }) => {
    const modification = ability.modification;
    if (modification.kind === 'cantBlockWithPowerAtMost') {
      const power = powerOf(state, attacker);
      return (
        liveStaticAbilityAffects(state, ability, source, blocker) &&
        (modification.atLeast === true ? power >= modification.maxPower : power <= modification.maxPower)
      );
    }
    if (modification.kind === 'cantBeBlockedByLowerPowerThanSource') {
      return (
        liveStaticAbilityAffects(state, ability, source, attacker) &&
        (ability.scope === 'self' || controllerOf(state, blocker) !== controllerOf(state, source)) &&
        powerOf(state, blocker) < powerOf(state, source)
      );
    }
    if (modification.kind === 'cantBeBlockedByPowerLessThanLandCount') {
      if (!liveStaticAbilityAffects(state, ability, source, attacker)) return false;
      const attackerCtrl = controllerOf(state, source);
      const landCount = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === attackerCtrl && hasSubtype(state, oid, modification.landType),
      ).length;
      return powerOf(state, blocker) < landCount;
    }
    if (modification.kind === 'cantBlockSubtype') {
      return (
        liveStaticAbilityAffects(state, ability, source, blocker) &&
        hasSubtype(state, attacker, modification.subtype)
      );
    }
    if (modification.kind === 'cantBeBlockedByKeyword') {
      return (
        liveStaticAbilityAffects(state, ability, source, attacker) &&
        hasKeyword(state, blocker, modification.keyword)
      );
    }
    if (modification.kind === 'cantBeBlockedExceptBySubtype') {
      return (
        liveStaticAbilityAffects(state, ability, source, attacker) &&
        !hasSubtype(state, blocker, modification.subtype)
      );
    }
    if (
      modification.kind !== 'cantBeBlockedBySubtype' &&
      modification.kind !== 'cantBeBlockedBySubtypes' &&
      modification.kind !== 'cantBeBlockedByFilter'
    )
      return false;
    if (modification.kind === 'cantBeBlockedByFilter' && modification.asBlocker === true) {
      return (
        liveStaticAbilityAffects(state, ability, source, blocker) &&
        satisfiesTargetFilter(state, attacker, modification.blocker)
      );
    }
    return (
      liveStaticAbilityAffects(state, ability, source, attacker) &&
      (modification.kind === 'cantBeBlockedBySubtype'
        ? hasSubtype(state, blocker, modification.subtype)
        : modification.kind === 'cantBeBlockedBySubtypes'
          ? modification.subtypes.some((subtype) => hasSubtype(state, blocker, subtype))
          : satisfiesTargetFilter(state, blocker, modification.blocker))
    );
  });
  if (fromStatics) return true;
  return attachedSources(state, attacker).some((oid) => {
    const card = copiableValuesOf(state, oid);
    return card.abilities.some(
      (ability) =>
        ability.kind === 'activated' &&
        ability.attach !== undefined &&
        ability.attach.modifications.some(
          (modification) =>
            modification.kind === 'cantBeBlockedByFilter' &&
            satisfiesTargetFilter(state, blocker, modification.blocker),
        ),
    );
  });
}

/** Whether one current creature ability admits it through a global restriction. */
function attackAdmissionHolds(state: GameState, creature: ObjectId, admission: AttackAdmission): boolean {
  switch (admission.kind) {
    case 'keyword':
      return hasKeyword(state, creature, admission.keyword);
    case 'landwalk':
      return keywordAbilitiesOf(state, creature).some(
        (ability) => ability.kind === 'landwalk' && ability.landType === admission.landType,
      );
    default:
      return assertNever(admission, 'attackAdmissionHolds');
  }
}

/** CR 508.1c: every live global restriction must independently admit the creature. */
function satisfiesGlobalAttackRestrictions(state: GameState, creature: ObjectId): boolean {
  for (const { source, ability } of battlefieldStatics(state)) {
    if (!liveStaticAbilityAffects(state, ability, source, creature)) continue;
    if (ability.modification.kind === 'cantAttackDuringExtraTurns' && state.turn.isExtraTurn === true) {
      return false;
    }
    if (ability.modification.kind === 'cantAttackUnlessDefendingControls') {
      const defender = opponentOf(controllerOf(state, creature));
      const subtype = ability.modification.subtype;
      const controlsIt = state.battlefield.some(
        (oid) => controllerOf(state, oid) === defender && hasSubtype(state, oid, subtype),
      );
      if (!controlsIt) return false;
    }
    if (ability.modification.kind === 'cantAttackUnlessReturnPermanent') {
      const attackerCtrl = controllerOf(state, creature);
      const cardType = ability.modification.cardType;
      const hasBounceable = state.battlefield.some(
        (oid) => controllerOf(state, oid) === attackerCtrl && hasCardType(state, oid, cardType),
      );
      if (!hasBounceable) return false;
    }
    if (ability.modification.kind === 'cantAttackUnlessDefendingControlsEnchantmentOrEnchanted') {
      const defender = opponentOf(controllerOf(state, creature));
      const satisfies = state.battlefield.some((oid) => {
        if (controllerOf(state, oid) !== defender) return false;
        if (hasCardType(state, oid, 'enchantment')) return true;
        return state.battlefield.some(
          (aOid) => lookupObject(state.objects, aOid)?.attachedTo === oid && hasSubtype(state, aOid, 'Aura'),
        );
      });
      if (!satisfies) return false;
    }
    if (ability.modification.kind !== 'cantAttackWithoutAnyOf') continue;
    if (!ability.modification.anyOf.some((admission) => attackAdmissionHolds(state, creature, admission))) {
      return false;
    }
  }
  return true;
}

function minBlockersRequired(state: GameState, attacker: ObjectId): number {
  let min = hasKeyword(state, attacker, 'menace') ? 2 : 0;
  for (const { source, ability } of battlefieldStatics(state)) {
    if (
      ability.modification.kind === 'cantBeBlockedExceptByMinBlockers' &&
      liveStaticAbilityAffects(state, ability, source, attacker)
    ) {
      min = Math.max(min, ability.modification.minBlockers);
    }
  }
  return min;
}

/** The opposing player and each planeswalker they currently control. */
export function combatDefenders(state: GameState, attacker: PlayerId): readonly CombatDefender[] {
  const opponent = opponentOf(attacker);
  const walkers = state.battlefield
    .filter((oid) => controllerOf(state, oid) === opponent)
    .filter((oid) => hasCardType(state, oid, 'planeswalker'))
    .map((oid): CombatDefender => ({ kind: 'planeswalker', oid }));
  const battles = state.battlefield
    .filter((oid) => lookupObject(state.objects, oid)?.protector === opponent)
    .filter((oid) => hasCardType(state, oid, 'battle'))
    .map((oid): CombatDefender => ({ kind: 'battle', oid }));
  return [opponent, ...walkers, ...battles];
}

export function isLegalCombatDefender(
  state: GameState,
  attacker: PlayerId,
  defender: CombatDefender,
): boolean {
  if (typeof defender === 'number') return defender === opponentOf(attacker);
  if (!isOnBattlefield(state, defender.oid)) return false;
  if (defender.kind === 'planeswalker') {
    return (
      controllerOf(state, defender.oid) === opponentOf(attacker) &&
      hasCardType(state, defender.oid, 'planeswalker')
    );
  }
  return (
    lookupObject(state.objects, defender.oid)?.protector === opponentOf(attacker) &&
    hasCardType(state, defender.oid, 'battle')
  );
}

/** Creatures the active player could legally declare as attackers. */
export function eligibleAttackers(
  state: GameState,
  defenders = combatDefenders(state, state.turn.active),
): readonly ObjectId[] {
  const active = state.turn.active;
  if (staticPlayerRuleApplies(state, active, 'cantAttackWithCreaturesIfCastSpellThisTurn')) {
    return [];
  }
  return creaturesControlledBy(state, active)
    .filter((object) => !object.tapped)
    .filter((object) => !object.summoningSick || hasKeyword(state, object.oid, 'haste'))
    .filter(
      (object) =>
        !hasKeywordAbility(state, object.oid, 'defender') ||
        hasCombatModification(state, object.oid, 'canAttackAsThoughNoDefender') ||
        hasTurnCombatRule(state, object.oid, 'canAttackAsThoughNoDefender'),
    )
    .filter((object) => !cannotAttack(state, object.oid))
    .filter((object) => satisfiesGlobalAttackRestrictions(state, object.oid))
    .filter(
      (object) =>
        !(
          hasKeyword(state, object.oid, 'flying') &&
          staticPlayerRuleApplies(state, opponentOf(active), 'flyingCreaturesCantAttackYou')
        ),
    )
    .filter((object) => {
      const bridges = staticPlayerRuleInstances(state, active, 'creaturesPowerGreaterThanHandCantAttack');
      for (const bridge of bridges) {
        const handLen = state.players[bridge.sourceController].hand.length;
        if (powerOf(state, object.oid) > handLen) return false;
      }
      return true;
    })
    .filter((object) =>
      defenders.some(
        (defender) =>
          !isAttackDefenderProhibitedByAura(state, object.oid, defender) &&
          !isAttackDefenderProhibitedByStatic(state, object.oid, defender),
      ),
    )
    .map((object) => object.oid);
}

/** Creatures the defending player could legally declare as blockers. */
export function eligibleBlockers(state: GameState): readonly ObjectId[] {
  const defender = opponentOf(state.turn.active);
  return creaturesControlledBy(state, defender)
    .filter((object) => !object.tapped)
    .filter((object) => !cannotBlock(state, object.oid))
    .filter(
      (object) =>
        !hasTurnCombatRule(state, object.oid, 'cantBlockThisTurn') &&
        !(
          state.turn.nonartifactCreaturesCantBlockThisTurn === true &&
          !hasCardType(state, object.oid, 'artifact')
        ),
    )
    .map((object) => object.oid);
}

/** Can `blocker` legally be assigned to `attacker`, ignoring count rules? */
export function canBlock(state: GameState, blocker: ObjectId, attacker: ObjectId): boolean {
  if (!isOnBattlefield(state, blocker) || !isOnBattlefield(state, attacker)) return false;
  if (!hasCardType(state, blocker, 'creature') || !hasCardType(state, attacker, 'creature')) return false;
  if (getObject(state, blocker).tapped) return false;
  if (cannotBlock(state, blocker)) return false;
  if (hasTurnCombatRule(state, blocker, 'cantBlockThisTurn')) return false;
  if (state.turn.nonartifactCreaturesCantBlockThisTurn === true && !hasCardType(state, blocker, 'artifact')) {
    return false;
  }
  if (
    state.turnCombatRules.some(
      (imposed) =>
        imposed.rule === 'cantBlockAttackerThisTurn' &&
        imposed.subject === blocker &&
        imposed.attacker === attacker,
    )
  ) {
    return false;
  }
  if (hasAttachmentModification(state, attacker, 'cantBeBlocked')) return false;
  if (auraForbidsBlocker(state, attacker, blocker)) return false;
  if (auraForbidsBlock(state, attacker, blocker)) return false;
  if (equipmentForbidsBlocker(state, attacker, blocker)) return false;
  if (hasCombatModification(state, attacker, 'cantBeBlocked')) return false;
  if (hasTurnCombatRule(state, attacker, 'cantBeBlockedThisTurn')) return false;
  if (
    hasTurnCombatRule(state, attacker, 'cantBeBlockedByTokensThisTurn') &&
    getObject(state, blocker).token
  ) {
    return false;
  }
  if (
    state.turnCombatRules.some(
      (imposed) =>
        imposed.rule === 'cantBeBlockedByMaxPowerThisTurn' &&
        imposed.subject === attacker &&
        powerOf(state, blocker) <= imposed.maxPower,
    )
  ) {
    return false;
  }
  if (
    state.turnCombatRules.some(
      (imposed) =>
        imposed.rule === 'cantBlockWithoutKeywordThisTurn' && !hasKeyword(state, blocker, imposed.keyword),
    )
  ) {
    return false;
  }
  if (state.turnCombatRules.some((imposed) => imposed.rule === 'creaturesCantBeBlockedThisTurn'))
    return false;
  // CR 701.52b Tier 1: Your Ring-bearer can't be blocked by creatures with greater power.
  if (
    isRingBearer(state, attacker) &&
    ringTierOf(state, controllerOf(state, attacker)) >= 1 &&
    powerOf(state, blocker) > powerOf(state, attacker)
  ) {
    return false;
  }
  // The Black Gate: target creature can't be blocked by creatures controlled by chosen player this turn.
  if (
    state.cantBeBlockedByPlayerThisTurn?.some(
      (entry) => entry.oid === attacker && entry.player === controllerOf(state, blocker),
    ) === true
  ) {
    return false;
  }
  if (isProtectedFrom(state, attacker, blocker)) return false;
  const defender = controllerOf(state, blocker);
  const landwalk = keywordAbilitiesOf(state, attacker).filter((ability) => ability.kind === 'landwalk');
  if (
    landwalk.some((ability) =>
      landsControlledBy(state, defender).some((land) => hasSubtype(state, land.oid, ability.landType)),
    )
  ) {
    return false;
  }
  const hasNonbasicLandwalk = battlefieldStatics(state).some(
    ({ source, ability }) =>
      ability.modification.kind === 'nonbasicLandwalk' &&
      liveStaticAbilityAffects(state, ability, source, attacker),
  );
  if (
    hasNonbasicLandwalk &&
    landsControlledBy(state, defender).some(
      (land) => !getObject(state, land.oid).card.supertypes?.includes('basic'),
    )
  ) {
    return false;
  }
  if (hasKeyword(state, attacker, 'flying')) {
    if (!hasKeyword(state, blocker, 'flying') && !hasKeyword(state, blocker, 'reach')) return false;
  }
  if (hasKeywordAbility(state, attacker, 'intimidate')) {
    const artifactCreature = hasCardType(state, blocker, 'artifact');
    const attackerColors = characteristicsOf(state, attacker).colors;
    const blockerColors = characteristicsOf(state, blocker).colors;
    if (!artifactCreature && !attackerColors.some((color) => blockerColors.includes(color))) return false;
  }
  if (hasKeywordAbility(state, attacker, 'fear')) {
    const artifactCreature = hasCardType(state, blocker, 'artifact');
    if (!artifactCreature && !characteristicsOf(state, blocker).colors.includes('B')) return false;
  }
  // CR 702.28a: Shadow — can block or be blocked by only creatures with shadow.
  if (hasKeywordAbility(state, attacker, 'shadow') !== hasKeywordAbility(state, blocker, 'shadow')) {
    return false;
  }
  // CR 702.31a: Horsemanship — can't be blocked except by creatures with horsemanship.
  if (
    hasKeywordAbility(state, attacker, 'horsemanship') &&
    !hasKeywordAbility(state, blocker, 'horsemanship')
  ) {
    return false;
  }
  // CR 702.118a: Skulk — can't be blocked by creatures with greater power.
  if (hasKeywordAbility(state, attacker, 'skulk') && powerOf(state, blocker) > powerOf(state, attacker)) {
    return false;
  }
  const required = requiredBlockKeywords(state, blocker);
  if (required.length > 0 && !required.every((keyword) => hasKeyword(state, attacker, keyword))) return false;
  // CR 509.1b from the attacker's side. `hasSubtype` rather than a read of
  // `card.subtypes`, because it is the layer-aware query the scope filter above
  // already goes through: a permanent that gained or lost Wall to a CR 613
  // layer-4 effect is or is not a Wall for this restriction too, and CR 205.3i's
  // basic-land-type fold comes along with it.
  if (hasBlockerRestriction(state, attacker, blocker)) return false;
  return true;
}

/** Whether CR 509.1a lets this creature appear in more than one block pair. */
export function canBlockAnyNumber(state: GameState, blocker: ObjectId): boolean {
  return (
    hasCombatModification(state, blocker, 'canBlockAnyNumber') ||
    state.turnCombatRules.some(
      (entry) => entry.rule === 'canBlockAnyNumberThisTurn' && entry.subject === blocker,
    )
  );
}

/**
 * Maximum number of attackers `blocker` may simultaneously block (CR 509.1a).
 * Returns `Infinity` for `canBlockAnyNumber`; otherwise `1` plus each active
 * static, attachment, and turn-scoped additional-block permission.
 */
export function blockerCapacity(state: GameState, blocker: ObjectId): number {
  if (canBlockAnyNumber(state, blocker)) return Infinity;
  const fromStatics = countCombatModifications(state, blocker, 'canBlockAdditionalCreature');
  const fromAttachments = countAttachmentModifications(state, blocker, 'canBlockAdditionalCreature');
  let fromTurn = 0;
  for (const entry of state.turnCombatRules) {
    if (entry.rule === 'canBlockAdditionalCreatureThisTurn' && entry.subject === blocker) {
      fromTurn += 1;
    }
  }
  return 1 + fromStatics + fromAttachments + fromTurn;
}

export interface BlockAssignment {
  readonly blocker: ObjectId;
  readonly attacker: ObjectId;
}

/**
 * Validates a whole block declaration. Returns a reason string when it is
 * illegal, `null` when it is legal. Evasion is checked per pair; menace is a
 * property of the finished declaration, so it is checked over the grouping.
 *
 * `whole` is what a prefix of a declaration passes false (`mtg-tb7v` stage 2).
 * Menace is the one rule here that a prefix can fail while every completion of
 * it is legal, so a declaration being announced one creature at a time is held
 * to the per-pair rules now and to the menace rule when the last creature has
 * been asked. What keeps that from being a hole is `legal.ts`, which offers a
 * prefix only when some completion exists; skipping the check here is not
 * skipping the rule.
 */
export function validateBlocks(
  state: GameState,
  defender: PlayerId,
  assignments: readonly BlockAssignment[],
  whole = true,
): string | null {
  const attacking = new Set(state.combat.attacks.map((attack) => attack.oid));
  const seenPairs = new Set<string>();
  const blocksBy = new Map<ObjectId, number>();
  const perAttacker = new Map<ObjectId, number>();

  for (const assignment of assignments) {
    if (!attacking.has(assignment.attacker)) return `${assignment.attacker} is not attacking`;
    const pair = `${assignment.blocker}>${assignment.attacker}`;
    if (seenPairs.has(pair)) return `${assignment.blocker} already blocks ${assignment.attacker}`;
    seenPairs.add(pair);
    const priorBlocks = blocksBy.get(assignment.blocker) ?? 0;
    const capacity = blockerCapacity(state, assignment.blocker);
    if (priorBlocks >= capacity) {
      return capacity === 1
        ? `${assignment.blocker} cannot block twice`
        : `${assignment.blocker} cannot block more than ${String(capacity)} creatures`;
    }
    blocksBy.set(assignment.blocker, priorBlocks + 1);
    const blocker = lookupObject(state.objects, assignment.blocker);
    if (blocker === undefined || blocker.zone !== 'battlefield') {
      return `${assignment.blocker} is not on the battlefield`;
    }
    if (controllerOf(state, assignment.blocker) !== defender) {
      return `${assignment.blocker} is not controlled by the defender`;
    }
    if (!hasCardType(state, assignment.blocker, 'creature')) return `${assignment.blocker} is not a creature`;
    if (blocker.tapped) return `${assignment.blocker} is tapped`;
    if (!canBlock(state, assignment.blocker, assignment.attacker)) {
      return `${assignment.blocker} cannot block ${assignment.attacker} (evasion)`;
    }
    perAttacker.set(assignment.attacker, (perAttacker.get(assignment.attacker) ?? 0) + 1);
  }

  for (const [attacker, count] of perAttacker) {
    if (count > 1 && hasCombatModification(state, attacker, 'cantBeBlockedByMoreThanOne')) {
      return `${attacker} can't be blocked by more than one creature`;
    }
  }

  if (!whole) return null;
  const cohort = blockCohortRestriction(state, assignments);
  if (cohort !== null) return cohort;
  if (!canPayBlockTaxes(state, defender, blocksBy.size, [...blocksBy.keys()])) {
    return 'cannot pay blocking tax';
  }
  for (const [attacker, count] of perAttacker) {
    const required = minBlockersRequired(state, attacker);
    if (required > 0 && count < required) {
      return `${attacker} must be blocked by ${String(required)} or more creatures`;
    }
    if (
      count > 1 &&
      battlefieldStatics(state).some(
        ({ source, ability }) =>
          ability.modification.kind === 'cantBeBlockedByMoreThanOne' &&
          liveStaticAbilityAffects(state, ability, source, attacker),
      )
    ) {
      return `${attacker} can't be blocked by more than one creature`;
    }
    if (count > 1 && hasAuraModification(state, attacker, 'cantBeBlockedByMoreThanOne')) {
      return `${attacker} can't be blocked by more than one creature`;
    }
    for (const ability of abilitiesOf(state, attacker)) {
      if (
        ability.kind === 'static' &&
        ability.modification.kind === 'cantBeBlockedUnlessAllBlock' &&
        count > 0
      ) {
        const defenderCreatures = state.battlefield.filter(
          (oid) => controllerOf(state, oid) === defender && isCreatureObject(state, oid),
        );
        if (count < defenderCreatures.length) {
          return `${attacker} can't be blocked unless all creatures defending player controls block it`;
        }
      }
      if (
        ability.kind === 'static' &&
        ((ability.modification.kind === 'cantBeBlockedExceptByAtLeast' &&
          count > 0 &&
          count < ability.modification.count) ||
          (ability.modification.kind === 'cantBeBlockedExceptByCount' &&
            count < ability.modification.count &&
            liveStaticAbilityAffects(state, ability, attacker, attacker)))
      ) {
        return `${attacker} can't be blocked except by ${String(ability.modification.count)} or more creatures`;
      }
    }
  }
  for (const pair of state.turn.forcedBlockerPairs ?? []) {
    if (
      isOnBattlefield(state, pair.blocker) &&
      isOnBattlefield(state, pair.attacker) &&
      controllerOf(state, pair.blocker) === defender &&
      state.combat.attacks.some((a) => a.oid === pair.attacker) &&
      canBlock(state, pair.blocker, pair.attacker) &&
      !assignments.some((a) => a.blocker === pair.blocker && a.attacker === pair.attacker)
    ) {
      return `${pair.blocker} must block ${pair.attacker} this turn if able`;
    }
  }
  return null;
}

/** Groups a flat declaration into per-attacker ordered blocker lists. */
export function groupBlocks(assignments: readonly BlockAssignment[]): readonly Block[] {
  const order: ObjectId[] = [];
  const grouped = new Map<ObjectId, ObjectId[]>();
  for (const assignment of assignments) {
    const existing = grouped.get(assignment.attacker);
    if (existing === undefined) {
      order.push(assignment.attacker);
      grouped.set(assignment.attacker, [assignment.blocker]);
    } else {
      existing.push(assignment.blocker);
    }
  }
  return order.map((attacker) => ({ attacker, blockers: grouped.get(attacker) ?? [] }));
}

/** The reverse combat relation, retained only for blockers facing several attackers. */
export function groupAttackerOrders(blocks: readonly Block[]): readonly AttackerOrder[] {
  const order: ObjectId[] = [];
  const grouped = new Map<ObjectId, ObjectId[]>();
  for (const block of blocks) {
    for (const blocker of block.blockers) {
      const existing = grouped.get(blocker);
      if (existing === undefined) {
        order.push(blocker);
        grouped.set(blocker, [block.attacker]);
      } else {
        existing.push(block.attacker);
      }
    }
  }
  return order.flatMap((blocker) => {
    const attackers = grouped.get(blocker) ?? [];
    return attackers.length > 1 ? [{ blocker, attackers }] : [];
  });
}

export function attackersNeedingOrder(state: GameState): readonly Block[] {
  return state.combat.blocks.filter((block) => block.blockers.length > 1);
}

/** CR 509.3: blockers assigned to several attackers need the reverse order. */
export function blockersNeedingAttackerOrder(state: GameState): readonly AttackerOrder[] {
  return state.combat.attackerOrders?.filter((order) => order.attackers.length > 1) ?? [];
}

/** Taps the declared attackers that lack vigilance. */
export function tapAttackers(trace: Trace, attacks: readonly Attack[]): Trace {
  let current = trace;
  for (const attack of attacks) {
    if (hasKeyword(current.state, attack.oid, 'vigilance')) continue;
    current = tapObject(current, attack.oid);
  }
  return current;
}

export function isBlocked(state: GameState, attacker: ObjectId): boolean {
  return state.combat.blocks.some((block) => block.attacker === attacker);
}

function livingBlockers(state: GameState, attacker: ObjectId): readonly ObjectId[] {
  const block = state.combat.blocks.find((entry) => entry.attacker === attacker);
  if (block === undefined) return [];
  return block.blockers.filter((oid) => isOnBattlefield(state, oid));
}

function livingAttackers(state: GameState, blocker: ObjectId): readonly ObjectId[] {
  const ordered = state.combat.attackerOrders?.find((entry) => entry.blocker === blocker)?.attackers;
  const attackers =
    ordered ??
    state.combat.blocks.flatMap((block) => (block.blockers.includes(blocker) ? [block.attacker] : []));
  return attackers.filter((oid) => isOnBattlefield(state, oid));
}

/** Damage needed to finish a creature off, respecting deathtouch (CR 702.2b). */
export function lethalDamageFor(state: GameState, oid: ObjectId, deathtouch: boolean): number {
  const remaining = toughnessOf(state, oid) - getObject(state, oid).damage;
  if (remaining <= 0) return 0;
  return deathtouch ? Math.min(1, remaining) : remaining;
}

interface Assignment {
  readonly recipient: ObjectId | 'defender';
  readonly amount: number;
}

interface AssignedCombatDamage {
  readonly amount: number;
  readonly deathtouch: boolean;
}

/**
 * Lethal still owed after damage assigned by earlier creatures in this step.
 *
 * CR 510.1c-d counts marked damage and simultaneous assignments. Deathtouch is
 * retained on the assignment that supplied it: one ordinary point assigned by
 * an earlier creature does not become lethal merely because the next creature
 * assigning damage has deathtouch.
 */
function lethalDamageStillOwed(
  state: GameState,
  oid: ObjectId,
  deathtouch: boolean,
  assigned: AssignedCombatDamage | undefined,
): number {
  const marked = getObject(state, oid).damage;
  const alreadyAssigned = assigned?.amount ?? 0;
  if (marked + alreadyAssigned >= toughnessOf(state, oid)) return 0;
  if (assigned?.deathtouch === true && alreadyAssigned > 0) return 0;
  return deathtouch ? 1 : toughnessOf(state, oid) - marked - alreadyAssigned;
}

/**
 * Splits an attacker's combat damage across its blockers and, with trample,
 * the defending player. Lethal is assigned in blocker order (CR 510.1c-d);
 * deathtouch makes 1 lethal, which is what lets a 1/1 deathtouch trampler push
 * almost all of its damage through.
 *
 * Deliberate v0 simplification with a seam: the *order* is a genuine agent
 * decision (`orderBlockers`), but the per-blocker *amounts* are computed here
 * as minimum-lethal-then-spill rather than being asked for. That is the
 * optimal assignment for every card the slice can express, so making it a
 * decision would only add branching. When a card arrives that rewards
 * over-assigning (damage-triggered abilities), this function becomes the
 * enumerator behind a new `assignCombatDamage` decision instead of a rule.
 */
export function assignAttackerDamage(
  state: GameState,
  attacker: ObjectId,
  power: number,
): readonly Assignment[] {
  return assignAttackerDamageWithLedger(state, attacker, power, new Map());
}

function assignAttackerDamageWithLedger(
  state: GameState,
  attacker: ObjectId,
  power: number,
  assignedDamage: ReadonlyMap<ObjectId, AssignedCombatDamage>,
): readonly Assignment[] {
  if (power <= 0) return [];
  const trample = hasKeyword(state, attacker, 'trample');
  const deathtouch = hasKeyword(state, attacker, 'deathtouch');
  const blockers = livingBlockers(state, attacker);

  if (
    !isBlocked(state, attacker) ||
    hasCombatModification(state, attacker, 'assignCombatDamageAsThoughUnblocked') ||
    state.turn.predatoryFocusControllers?.includes(controllerOf(state, attacker)) === true
  ) {
    return [{ recipient: 'defender', amount: power }];
  }
  if (blockers.length === 0) {
    // Blocked but every blocker has left combat: only trample gets through.
    return trample ? [{ recipient: 'defender', amount: power }] : [];
  }

  const assignments: Assignment[] = [];
  let remaining = power;
  for (const blocker of blockers) {
    if (remaining <= 0) break;
    const lethal = lethalDamageStillOwed(state, blocker, deathtouch, assignedDamage.get(blocker));
    const amount = Math.min(remaining, lethal);
    if (amount > 0) assignments.push({ recipient: blocker, amount });
    remaining -= amount;
  }
  if (remaining <= 0) return assignments;

  if (trample) {
    assignments.push({ recipient: 'defender', amount: remaining });
    return assignments;
  }
  // Without trample the excess has to stay on a blocker: the last one in order.
  const last = assignments[assignments.length - 1];
  const fallback = blockers[blockers.length - 1];
  if (last !== undefined) {
    return [...assignments.slice(0, -1), { recipient: last.recipient, amount: last.amount + remaining }];
  }
  if (fallback === undefined) return assignments;
  return [{ recipient: fallback, amount: remaining }];
}

/**
 * Splits one blocker's single power budget across every attacker it blocks.
 * CR 510.1d uses the reverse order announced under CR 509.3 and the same
 * lethal-before-later rule as an attacker assigning among several blockers.
 */
export function assignBlockerDamage(
  state: GameState,
  blocker: ObjectId,
  power: number,
): readonly Assignment[] {
  return assignBlockerDamageWithLedger(state, blocker, power, new Map());
}

function assignBlockerDamageWithLedger(
  state: GameState,
  blocker: ObjectId,
  power: number,
  assignedDamage: ReadonlyMap<ObjectId, AssignedCombatDamage>,
): readonly Assignment[] {
  if (power <= 0) return [];
  const deathtouch = hasKeyword(state, blocker, 'deathtouch');
  const attackers = livingAttackers(state, blocker);
  if (attackers.length === 0) return [];
  const assignments: Assignment[] = [];
  let remaining = power;
  for (const attacker of attackers) {
    if (remaining <= 0) break;
    const lethal = lethalDamageStillOwed(state, attacker, deathtouch, assignedDamage.get(attacker));
    const amount = Math.min(remaining, lethal);
    if (amount > 0) assignments.push({ recipient: attacker, amount });
    remaining -= amount;
  }
  if (remaining <= 0) return assignments;
  const last = assignments[assignments.length - 1];
  const fallback = attackers[attackers.length - 1];
  if (last !== undefined) {
    return [...assignments.slice(0, -1), { recipient: last.recipient, amount: last.amount + remaining }];
  }
  return fallback === undefined ? [] : [{ recipient: fallback, amount: remaining }];
}

function participatesInStep(state: GameState, oid: ObjectId, firstStrike: boolean): boolean {
  if (!isOnBattlefield(state, oid)) return false;
  if (hasKeywordAbility(state, oid, 'doubleStrike')) return true;
  return firstStrike
    ? hasKeyword(state, oid, 'firstStrike')
    : state.combat.firstStrikeParticipants?.includes(oid) !== true;
}

/**
 * True when any creature in combat has first or double strike, so an extra step
 * is needed (CR 510.4).
 *
 * Double strike has to be asked here as well as in `participatesInStep`, and it
 * is the half that is easy to leave out: a lone double striker with no first
 * striker anywhere would otherwise skip straight to the regular step, deal its
 * damage once, and look exactly like a creature without the keyword.
 */
export function combatNeedsFirstStrikeStep(state: GameState): boolean {
  const inCombat: ObjectId[] = [
    ...state.combat.attacks.map((attack) => attack.oid),
    ...state.combat.blocks.flatMap((block) => block.blockers),
  ];
  return inCombat.some(
    (oid) =>
      isOnBattlefield(state, oid) &&
      (hasKeyword(state, oid, 'firstStrike') || hasKeywordAbility(state, oid, 'doubleStrike')),
  );
}

/**
 * One combat damage step. Every instance is computed against the state at the
 * start of the step and then applied at once, so trades resolve simultaneously.
 */
export function dealCombatDamage(trace: Trace, firstStrike: boolean): Trace {
  const state = firstStrike
    ? {
        ...trace.state,
        combat: {
          ...trace.state.combat,
          firstStrikeParticipants: [
            ...new Set([
              ...trace.state.combat.attacks.map((attack) => attack.oid),
              ...trace.state.combat.blocks.flatMap((block) => block.blockers),
            ]),
          ].filter((oid) => participatesInStep(trace.state, oid, true)),
        },
      }
    : trace.state;
  const instances: DamageInstance[] = [];
  let assignedDamage: ReadonlyMap<ObjectId, AssignedCombatDamage> = new Map();

  const retainAssignment = (recipient: ObjectId, amount: number, deathtouch: boolean): void => {
    const existing = assignedDamage.get(recipient);
    assignedDamage = new Map(assignedDamage).set(recipient, {
      amount: (existing?.amount ?? 0) + amount,
      deathtouch: existing?.deathtouch === true || deathtouch,
    });
  };

  const assignsNoCombatDamage = (oid: ObjectId): boolean => {
    const inc = lookupObject(state.objects, oid)?.incarnation ?? 0;
    return (state.turn.assignsNoCombatDamageThisTurn ?? []).some(
      (entry) => entry.oid === oid && entry.incarnation === inc,
    );
  };
  const useToughness = assignsCombatDamageByToughness(state) || creaturesAssignCombatDamageByToughness(state);
  for (const attack of state.combat.attacks) {
    if (!participatesInStep(state, attack.oid, firstStrike)) continue;
    if (assignsNoCombatDamage(attack.oid)) continue;
    const attackController = controllerOf(state, attack.oid);
    const power =
      useToughness || staticPlayerRuleApplies(state, attackController, 'assignCombatDamageEqualToToughness')
        ? toughnessOf(state, attack.oid)
        : powerOf(state, attack.oid);
    const deathtouch = hasKeyword(state, attack.oid, 'deathtouch');
    const lifelink = hasKeyword(state, attack.oid, 'lifelink');
    for (const assignment of assignAttackerDamageWithLedger(state, attack.oid, power, assignedDamage)) {
      instances.push({
        sourceOid: attack.oid,
        sourceIncarnation: lookupObject(state.objects, attack.oid)?.incarnation ?? 0,
        controller: controllerOf(state, attack.oid),
        recipient:
          assignment.recipient === 'defender'
            ? typeof attack.defender === 'number'
              ? { kind: 'player', player: attack.defender }
              : { kind: 'permanent', oid: attack.defender.oid }
            : { kind: 'permanent', oid: assignment.recipient },
        amount: assignment.amount,
        deathtouch,
        lifelink,
        combat: true,
        preventable: true,
      });
      if (assignment.recipient !== 'defender') {
        retainAssignment(assignment.recipient, assignment.amount, deathtouch);
      }
    }
  }

  const blockers = new Set(state.combat.blocks.flatMap((block) => block.blockers));
  for (const blockerOid of blockers) {
    if (!participatesInStep(state, blockerOid, firstStrike)) continue;
    if (assignsNoCombatDamage(blockerOid)) continue;
    const blockerController = controllerOf(state, blockerOid);
    const power =
      useToughness || staticPlayerRuleApplies(state, blockerController, 'assignCombatDamageEqualToToughness')
        ? toughnessOf(state, blockerOid)
        : powerOf(state, blockerOid);
    if (power <= 0) continue;
    const deathtouch = hasKeyword(state, blockerOid, 'deathtouch');
    for (const assignment of assignBlockerDamageWithLedger(state, blockerOid, power, assignedDamage)) {
      instances.push({
        sourceOid: blockerOid,
        sourceIncarnation: lookupObject(state.objects, blockerOid)?.incarnation ?? 0,
        controller: controllerOf(state, blockerOid),
        recipient: { kind: 'permanent', oid: assignment.recipient as ObjectId },
        amount: assignment.amount,
        deathtouch,
        lifelink: hasKeyword(state, blockerOid, 'lifelink'),
        combat: true,
        preventable: true,
      });
      if (assignment.recipient !== 'defender') {
        retainAssignment(assignment.recipient, assignment.amount, deathtouch);
      }
    }
  }

  const stepped = emit(withState(trace, state), { type: 'combatDamageStep', firstStrike });
  const damaged = applyDamage(stepped, instances);
  const marked = firstStrike
    ? { ...damaged.state.combat, firstStrikeDamageDone: true }
    : { ...damaged.state.combat, regularDamageDone: true };
  return withState(damaged, { ...damaged.state, combat: marked });
}
