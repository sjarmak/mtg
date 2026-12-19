import {
  cardManaValue,
  mana,
  STANDARD_CLUE_TOKEN,
  type Color,
  type DisjunctivePermanentBranch,
  type EffectOf,
  type TokenSpec,
} from '@mtg/dsl';
import { stackedAbilityAt } from '../abilities';
import { matchesFilter, printedCardCharacteristics } from '../characteristics';
import { targetObjectFilter, type AbilityChangeEffect } from '../continuous';
import { counterStackEntry } from '../counter';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import { destroyPermanent, destroyPermanents } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool, executePayment, planPayment } from '../mana';
import { spellCard } from '../stack-spell';
import type { GameState, StackEntry } from '../state';
import { satisfiesTargetFilter, spellSatisfiesFilter } from '../target-filter';
import { emit, playerOf, withState, type Trace } from '../trace';
import { createToken, moveObject, shuffleLibrary, tryObject, untapObject, updateObject } from '../zones';

const PARTY_TYPES = ['Cleric', 'Rogue', 'Warrior', 'Wizard'] as const;

/** Evaluate one disjunctive permanent predicate against live battlefield characteristics. */
export function matchesDisjunctivePermanentBranch(
  state: GameState,
  oid: ObjectId,
  branch: DisjunctivePermanentBranch,
  controller: PlayerId,
): boolean {
  const obj = tryObject(state, oid);
  if (obj?.zone !== 'battlefield') return false;
  const chars = characteristicsOf(state, oid);
  if (branch.cardType !== undefined && !chars.cardTypes.includes(branch.cardType)) return false;
  if (branch.allCardTypes !== undefined && !branch.allCardTypes.every((k) => chars.cardTypes.includes(k))) {
    return false;
  }
  if (branch.subtype !== undefined && !chars.subtypes.includes(branch.subtype)) return false;
  if (branch.excludeColors !== undefined && branch.excludeColors.some((c) => chars.colors.includes(c))) {
    return false;
  }
  if (
    branch.excludeSupertypes !== undefined &&
    branch.excludeSupertypes.some((s) => chars.supertypes.includes(s))
  ) {
    return false;
  }
  if (branch.withKeyword !== undefined && !chars.keywords.includes(branch.withKeyword)) return false;
  if (branch.minPower !== undefined && powerOf(state, oid) < branch.minPower) return false;
  if (branch.tapped === true && !obj.tapped) return false;
  if (branch.multicolored === true && chars.colors.length < 2) return false;
  if (branch.enchanted === true) {
    const hasAura = state.battlefield.some((cand) => {
      const candObj = tryObject(state, cand);
      return candObj?.attachedTo === oid && characteristicsOf(state, cand).subtypes.includes('Aura');
    });
    if (!hasAura) return false;
  }
  if (branch.attachedToCardType !== undefined) {
    if (obj.attachedTo === null || obj.attachedTo === undefined) return false;
    const hostChars = characteristicsOf(state, obj.attachedTo);
    if (!hostChars.cardTypes.includes(branch.attachedToCardType)) return false;
    if (branch.attachedToController === 'you' && hostChars.controller !== controller) return false;
  }
  if (branch.landwalkType !== undefined) {
    const hasLandwalk = chars.keywordAbilities.some(
      (ka) => ka.kind === 'landwalk' && ka.landType === branch.landwalkType,
    );
    if (!hasLandwalk) return false;
  }
  if (branch.hasDisturb === true) {
    const card = obj.faceCard ?? obj.copiableCard ?? obj.card;
    const hasDisturb = card.kind === 'creature' && card.backFace !== undefined;
    if (!hasDisturb) return false;
  }
  if (branch.activatedThisTurn === true) {
    if (obj.loyaltyActivatedTurn !== state.turn.number) return false;
  }
  return true;
}

/** Check whether a stack entry is a legal target for `counterAbilityFiltered`. */
export function matchesCounterAbilityFiltered(
  state: GameState,
  entry: StackEntry,
  effect: EffectOf<'counterAbilityFiltered'>,
  controller: PlayerId,
): boolean {
  if (effect.opponentsOnly === true && entry.controller === controller) return false;
  if (effect.targetSubject === 'landYouControl') {
    const allTargets = [...entry.targets, ...Object.values(entry.multiTargets ?? {}).flat()].filter(
      (t): t is NonNullable<typeof t> => t !== null,
    );
    const hitsOwnLand = allTargets.some(
      (t) =>
        t.kind === 'permanent' &&
        controllerOf(state, t.oid) === controller &&
        hasCardType(state, t.oid, 'land'),
    );
    if (!hitsOwnLand) return false;
  }
  if (entry.ability === null) {
    if (effect.alsoSpell === undefined) return false;
    if (effect.alsoSpell === 'any') return true;
    const card = spellCard(state, entry);
    return card !== null && card.supertypes.includes('legendary');
  }
  const printed = stackedAbilityAt(state, entry);
  const isActivated = printed !== undefined && printed.kind === 'activated';
  const isTriggered = !isActivated;
  if (isActivated && !effect.abilityKinds.includes('activated')) return false;
  if (isTriggered && !effect.abilityKinds.includes('triggered')) return false;
  if (effect.sourceFilter !== undefined) {
    const sourceOid = entry.ability.sourceOid;
    const sourceObj = tryObject(state, sourceOid);
    if (sourceObj?.zone === 'battlefield') {
      return satisfiesTargetFilter(state, sourceOid, effect.sourceFilter);
    }
    const sourceCard = entry.sourceCard ?? sourceObj?.card;
    if (sourceCard === undefined) return false;
    const printedChars = printedCardCharacteristics(sourceCard, entry.controller);
    const chars = entry.sourceCharacteristics;
    return matchesFilter(
      targetObjectFilter(effect.sourceFilter),
      sourceOid,
      chars === null
        ? printedChars
        : {
            ...printedChars,
            ...(chars.name !== undefined ? { name: chars.name } : {}),
            ...(chars.cardTypes !== undefined ? { cardTypes: chars.cardTypes } : {}),
            subtypes: chars.subtypes,
            colors: chars.colors,
            ...(chars.keywords !== undefined ? { keywords: chars.keywords } : {}),
          },
      sourceObj?.token ?? false,
    );
  }
  return true;
}

function makeTokenSpec(spec: {
  readonly power: number;
  readonly toughness: number;
  readonly colors: readonly Color[];
  readonly subtypes: readonly string[];
  readonly keywords?:
    | readonly (
        | 'flying'
        | 'firstStrike'
        | 'deathtouch'
        | 'haste'
        | 'lifelink'
        | 'menace'
        | 'reach'
        | 'trample'
        | 'vigilance'
      )[]
    | undefined;
}): TokenSpec {
  const name = spec.subtypes.join(' ');
  return {
    name,
    colors: [...spec.colors],
    power: spec.power,
    toughness: spec.toughness,
    subtypes: [...spec.subtypes],
    keywords: spec.keywords !== undefined ? [...spec.keywords] : [],
  };
}

function devotionToColor(state: GameState, player: PlayerId, color: Color): number {
  let total = 0;
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player) continue;
    const card = copiableValuesOf(state, oid);
    if (card.kind === 'land') continue;
    total += card.manaCost[color];
    for (const [pair, count] of Object.entries(card.manaCost.hybrid ?? {})) {
      if (pair.includes(color) && typeof count === 'number') total += count;
    }
  }
  return total;
}

function partySize(state: GameState, player: PlayerId): number {
  const creatures = state.battlefield
    .filter((oid) => controllerOf(state, oid) === player && hasCardType(state, oid, 'creature'))
    .map((oid) => characteristicsOf(state, oid).subtypes);
  // Maximum bipartite matching of creatures to the 4 party roles (exact for <= 4 roles).
  let best = 0;
  const search = (idx: number, mask: number, count: number): void => {
    if (count > best) best = count;
    if (best === 4 || idx >= creatures.length) return;
    if (count + (creatures.length - idx) <= best) return;
    const subs = creatures[idx]!;
    let matchedAny = false;
    for (let r = 0; r < PARTY_TYPES.length; r += 1) {
      if ((mask & (1 << r)) === 0 && subs.includes(PARTY_TYPES[r]!)) {
        matchedAny = true;
        search(idx + 1, mask | (1 << r), count + 1);
      }
    }
    if (!matchedAny) search(idx + 1, mask, count);
    else search(idx + 1, mask, count);
  };
  search(0, 0, 0);
  return best;
}

function proliferateOnce(trace: Trace, controller: PlayerId): Trace {
  let current = trace;
  for (const oid of current.state.battlefield) {
    const obj = tryObject(current.state, oid);
    if (obj === undefined) continue;
    const isOwn = controllerOf(current.state, oid) === controller;
    for (const [counterKind, count] of Object.entries(obj.counters)) {
      if ((count ?? 0) <= 0) continue;
      const beneficial =
        counterKind === 'plusOnePlusOne' || counterKind === 'loyalty' || counterKind === 'charge';
      const harmful = counterKind === 'minusOneMinusOne' || counterKind === 'stun';
      if ((isOwn && beneficial) || (!isOwn && harmful)) {
        current = placeCounters(current, oid, counterKind as never, 1);
      }
    }
  }
  return current;
}

function exileUntilSourceLeaves(
  trace: Trace,
  sourceOid: ObjectId,
  sourceIncarnation: number | undefined,
  oids: readonly ObjectId[],
): Trace {
  const source = tryObject(trace.state, sourceOid);
  if (
    sourceIncarnation === undefined ||
    source?.zone !== 'battlefield' ||
    (source.incarnation ?? 0) !== sourceIncarnation
  ) {
    return trace;
  }
  let current = trace;
  const returnedRefs: { readonly oid: ObjectId; readonly incarnation: number }[] = [];
  for (const oid of oids) {
    const before = tryObject(current.state, oid);
    if (before === undefined) continue;
    current = moveObject(current, oid, 'exile');
    const after = tryObject(current.state, oid);
    const inc = (before.incarnation ?? 0) + 1;
    if (after?.zone === 'exile' && after.incarnation === inc && !after.token) {
      returnedRefs.push({ oid, incarnation: inc });
    }
  }
  if (returnedRefs.length === 0) return current;
  return withState(
    current,
    updateObject(current.state, sourceOid, (cur) => ({
      ...cur,
      returnFromExileOnDeparture: [...(cur.returnFromExileOnDeparture ?? []), ...returnedRefs],
    })),
  );
}

export const pareto24bRemovalCounterExecution = {
  removeDisjunctivePermanent: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const matches = effect.alternatives.some((branch) =>
        matchesDisjunctivePermanentBranch(ctx.trace.state, oid, branch, ctx.controller),
      );
      if (!matches) return ctx.trace;
      const mv = cardManaValue(copiableValuesOf(ctx.trace.state, oid));
      let next =
        effect.action === 'destroy'
          ? destroyPermanent(ctx.trace, oid, 'destroyEffect', effect.noRegenerate)
          : moveObject(ctx.trace, oid, 'exile');
      if (effect.proliferateIfManaValueAtMost !== undefined && mv <= effect.proliferateIfManaValueAtMost) {
        next = proliferateOnce(next, ctx.controller);
      }
      return next;
    },
  },

  removeTargetAndSameName: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind === 'card' && effect.sameNameScope === 'allGraveyardsAndBattlefield') {
        const cardObj = tryObject(ctx.trace.state, ctx.target.oid);
        if (cardObj?.zone !== 'graveyard') return ctx.trace;
        const targetName = cardObj.card.name;
        let current = moveObject(ctx.trace, ctx.target.oid, 'exile');
        for (const seat of [0, 1] as const) {
          for (const gid of [...playerOf(current.state, seat).graveyard]) {
            const gObj = tryObject(current.state, gid);
            if (gObj?.card.name === targetName) current = moveObject(current, gid, 'exile');
          }
        }
        for (const bfOid of [...current.state.battlefield]) {
          if (characteristicsOf(current.state, bfOid).name === targetName) {
            current = moveObject(current, bfOid, 'exile');
          }
        }
        return current;
      }
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const targetObj = tryObject(ctx.trace.state, oid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      const targetName = characteristicsOf(ctx.trace.state, oid).name;
      const targetController = controllerOf(ctx.trace.state, oid);
      const others = ctx.trace.state.battlefield.filter((cand) => {
        if (cand === oid) return false;
        const candObj = tryObject(ctx.trace.state, cand);
        if (candObj === undefined) return false;
        if (characteristicsOf(ctx.trace.state, cand).name !== targetName) return false;
        if (effect.tokensOnly === true && !candObj.token) return false;
        if (
          effect.sameNameScope === 'targetControllerPermanents' &&
          controllerOf(ctx.trace.state, cand) !== targetController
        ) {
          return false;
        }
        if (
          effect.sameNameScope === 'opponentsPermanents' &&
          controllerOf(ctx.trace.state, cand) === ctx.controller
        ) {
          return false;
        }
        if (
          effect.matchFilter !== undefined &&
          !satisfiesTargetFilter(ctx.trace.state, cand, effect.matchFilter)
        ) {
          return false;
        }
        return true;
      });
      const cohort = [oid, ...others];
      let current: Trace;
      if (effect.action === 'destroy') {
        current = destroyPermanents(
          ctx.trace,
          cohort.map((c) => ({ oid: c, reason: 'destroyEffect' as const })),
        );
      } else if (effect.untilSourceLeaves === true) {
        current = exileUntilSourceLeaves(ctx.trace, ctx.sourceOid, ctx.sourceBattlefieldIncarnation, cohort);
      } else {
        const nontokenCount = cohort.filter((c) => tryObject(ctx.trace.state, c)?.token === false).length;
        current = cohort.reduce((acc, c) => moveObject(acc, c, 'exile'), ctx.trace);
        if (effect.investigatePerNontoken === true) {
          for (let i = 0; i < nontokenCount; i += 1) {
            current = createToken(current, targetController, STANDARD_CLUE_TOKEN);
          }
        }
        if (effect.exileHandAndGraveyardCopies === true) {
          for (const hid of [...playerOf(current.state, targetController).hand]) {
            if (tryObject(current.state, hid)?.card.name === targetName) {
              current = moveObject(current, hid, 'exile');
            }
          }
          for (const gid of [...playerOf(current.state, targetController).graveyard]) {
            if (tryObject(current.state, gid)?.card.name === targetName) {
              current = moveObject(current, gid, 'exile');
            }
          }
        }
      }
      return current;
    },
  },

  removeTargetWithFollowup: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const targetObj = tryObject(ctx.trace.state, oid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      const targetController = controllerOf(ctx.trace.state, oid);
      const targetChars = characteristicsOf(ctx.trace.state, oid);
      const targetCard = copiableValuesOf(ctx.trace.state, oid);
      const mv = cardManaValue(targetCard);
      const targetPower = powerOf(ctx.trace.state, oid);
      const targetToughness = toughnessOf(ctx.trace.state, oid);
      const isNonbasicLand =
        targetChars.cardTypes.includes('land') && !targetChars.supertypes.includes('basic');

      if (effect.followup.kind === 'delayedDestroyAtEndOfCombat') {
        return destroyPermanent(ctx.trace, oid, 'destroyEffect', effect.noRegenerate);
      }

      const attachedEquip =
        effect.followup.kind === 'exileAttachedEquipment'
          ? ctx.trace.state.battlefield.filter((cand) => {
              const candObj = tryObject(ctx.trace.state, cand);
              return (
                candObj?.attachedTo === oid &&
                characteristicsOf(ctx.trace.state, cand).subtypes.includes('Equipment')
              );
            })
          : [];

      const beforeEvents = ctx.trace.events.length;
      let current: Trace;
      if (effect.action === 'destroy') {
        current = destroyPermanent(ctx.trace, oid, 'destroyEffect', effect.noRegenerate);
      } else if (effect.untilSourceLeaves === true) {
        current = exileUntilSourceLeaves(ctx.trace, ctx.sourceOid, ctx.sourceBattlefieldIncarnation, [oid]);
      } else {
        current = moveObject(ctx.trace, oid, 'exile');
      }

      const followup = effect.followup;
      switch (followup.kind) {
        case 'controllerLosesLifeEqualToManaValue':
          return mv > 0 ? loseLife(current, ctx.controller, mv) : current;
        case 'targetControllerBasicLandFetch': {
          const lib = playerOf(current.state, targetController).library;
          const found = lib.find((lid) => {
            const lObj = tryObject(current.state, lid);
            return (
              lObj?.card.kind === 'land' &&
              (lObj.card.supertypes.includes('basic') || lObj.card.basicLandType !== undefined)
            );
          });
          if (found !== undefined) {
            if (followup.toHand === true) {
              current = moveObject(current, found, 'hand');
            } else {
              current = moveObject(current, found, 'battlefield', {
                controller: targetController,
                ...(followup.tapped === true ? { tapped: true } : {}),
              });
            }
          }
          return shuffleLibrary(current, targetController);
        }
        case 'damageTargetControllerPerGraveyardCardType': {
          const count = playerOf(current.state, targetController).graveyard.filter(
            (gid) => tryObject(current.state, gid)?.card.kind === followup.cardType,
          ).length;
          if (count <= 0) return current;
          return applyDamage(current, [
            {
              sourceOid: ctx.sourceOid,
              ...(ctx.sourceCard !== undefined ? { sourceCard: ctx.sourceCard } : {}),
              controller: ctx.controller,
              recipient: { kind: 'player', player: targetController },
              amount: count,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            },
          ]);
        }
        case 'untapSourceIfNonbasicLand':
          return isNonbasicLand && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? untapObject(current, ctx.sourceOid)
            : current;
        case 'damageTargetControllerEqualToManaValue':
          return mv <= 0
            ? current
            : applyDamage(current, [
                {
                  sourceOid: ctx.sourceOid,
                  ...(ctx.sourceCard !== undefined ? { sourceCard: ctx.sourceCard } : {}),
                  controller: ctx.controller,
                  recipient: { kind: 'player', player: targetController },
                  amount: mv,
                  deathtouch: false,
                  lifelink: false,
                  combat: false,
                  preventable: true,
                },
              ]);
        case 'damageSourceEqualToManaValue':
          return mv <= 0 || tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield'
            ? current
            : applyDamage(current, [
                {
                  sourceOid: oid,
                  controller: targetController,
                  recipient: { kind: 'permanent', oid: ctx.sourceOid },
                  amount: mv,
                  deathtouch: false,
                  lifelink: false,
                  combat: false,
                  preventable: true,
                },
              ]);
        case 'damageTargetControllerEqualToPowerIfDies': {
          const died = current.events
            .slice(beforeEvents)
            .some(
              (e) =>
                e.type === 'zoneChanged' && e.oid === oid && e.from === 'battlefield' && e.to === 'graveyard',
            );
          if (!died || targetPower <= 0) return current;
          return applyDamage(current, [
            {
              sourceOid: ctx.sourceOid,
              ...(ctx.sourceCard !== undefined ? { sourceCard: ctx.sourceCard } : {}),
              controller: ctx.controller,
              recipient: { kind: 'player', player: targetController },
              amount: targetPower,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            },
          ]);
        }
        case 'gainLifeEqualToStat': {
          const amount = followup.stat === 'power' ? targetPower : targetToughness;
          const seat = followup.recipient === 'you' ? ctx.controller : targetController;
          return amount > 0 ? gainLife(current, seat, amount, false) : current;
        }
        case 'targetControllerMayPutPermanentFromHand': {
          const handPerm = playerOf(current.state, targetController).hand.find((hid) => {
            const hObj = tryObject(current.state, hid);
            return hObj !== undefined && hObj.card.kind !== 'instant' && hObj.card.kind !== 'sorcery';
          });
          return handPerm !== undefined
            ? moveObject(current, handPerm, 'battlefield', { controller: targetController })
            : current;
        }
        case 'putPlusOneCounterOnSourceIfPowerAtMost':
          return targetPower <= followup.maxPower &&
            tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1)
            : current;
        case 'revealUntilSharesCardTypeToBattlefield': {
          const lib = [...playerOf(current.state, targetController).library];
          const hit = lib.find((lid) => {
            const c = tryObject(current.state, lid)?.card;
            if (c === undefined || c.kind === 'instant' || c.kind === 'sorcery') return false;
            return targetChars.cardTypes.includes(c.kind);
          });
          if (hit !== undefined) {
            current = moveObject(current, hit, 'battlefield', { controller: targetController });
          }
          return shuffleLibrary(current, targetController);
        }
        case 'exileAttachedEquipment':
          return attachedEquip.reduce((acc, eqOid) => moveObject(acc, eqOid, 'exile'), current);
        case 'exileWithTimeCountersAndSuspend':
          return tryObject(current.state, oid)?.zone === 'exile'
            ? placeCounters(current, oid, 'time', followup.count)
            : current;
        default:
          return current;
      }
    },
  },

  conditionalRemovePermanent: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const chars = characteristicsOf(ctx.trace.state, oid);
      const targetController = controllerOf(ctx.trace.state, oid);
      const mv = cardManaValue(copiableValuesOf(ctx.trace.state, oid));
      const cond = effect.condition;
      let holds = false;
      switch (cond.kind) {
        case 'hasColor':
          holds = chars.colors.includes(cond.color);
          break;
        case 'manaValueAtMost': {
          const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
          const kicked = (sourceObj?.kicked ?? 0) > 0;
          const cap = kicked && cond.kickedMax !== undefined ? cond.kickedMax : cond.max;
          holds = mv <= cap;
          break;
        }
        case 'manaValueAtMostControllerGraveyard':
          holds = mv <= playerOf(ctx.trace.state, targetController).graveyard.length;
          break;
        case 'manaValueAtMostYourHandSize':
          holds = mv <= playerOf(ctx.trace.state, ctx.controller).hand.length;
          break;
        case 'toughnessAtMostYourGraveyard':
          holds =
            toughnessOf(ctx.trace.state, oid) <= playerOf(ctx.trace.state, ctx.controller).graveyard.length;
          break;
        case 'manaValueAtMostControlledSubtype': {
          const count = ctx.trace.state.battlefield.filter(
            (b) =>
              controllerOf(ctx.trace.state, b) === ctx.controller &&
              characteristicsOf(ctx.trace.state, b).subtypes.includes(cond.subtype),
          ).length;
          holds = mv <= count;
          break;
        }
        case 'powerAtMostBattlefieldSubtype': {
          const count = ctx.trace.state.battlefield.filter((b) =>
            characteristicsOf(ctx.trace.state, b).subtypes.includes(cond.subtype),
          ).length;
          holds = powerOf(ctx.trace.state, oid) <= count;
          break;
        }
        case 'powerAtLeastYourLife':
          holds = powerOf(ctx.trace.state, oid) >= playerOf(ctx.trace.state, ctx.controller).life;
          break;
        case 'anotherPermanentSharesName':
          holds = ctx.trace.state.battlefield.some(
            (b) => b !== oid && characteristicsOf(ctx.trace.state, b).name === chars.name,
          );
          break;
        case 'leastPowerOnBattlefield': {
          const targetPower = powerOf(ctx.trace.state, oid);
          holds = ctx.trace.state.battlefield.every(
            (b) => !hasCardType(ctx.trace.state, b, 'creature') || powerOf(ctx.trace.state, b) >= targetPower,
          );
          break;
        }
        case 'isCreatureOrSpentColors': {
          const spent = tryObject(ctx.trace.state, ctx.sourceOid)?.manaColorsSpent ?? [];
          holds = chars.cardTypes.includes('creature') || cond.colors.every((c) => spent.includes(c));
          break;
        }
        case 'enteredThisTurn':
          holds = obj.enteredTurn === ctx.trace.state.turn.number;
          break;
      }
      if (!holds) return ctx.trace;
      let next =
        effect.action === 'destroy'
          ? destroyPermanent(ctx.trace, oid, 'destroyEffect', effect.noRegenerate)
          : moveObject(ctx.trace, oid, 'exile');
      if (effect.targetControllerGainsLife !== undefined) {
        next = gainLife(next, targetController, effect.targetControllerGainsLife, false);
      }
      return next;
    },
  },

  destroyPermanentUnlessPenalty: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const targetController = controllerOf(ctx.trace.state, oid);
      if (effect.penalty.kind === 'payLifeEqualToToughness') {
        const life = toughnessOf(ctx.trace.state, oid);
        if (life > 0 && playerOf(ctx.trace.state, targetController).life > life + 4) {
          return loseLife(ctx.trace, targetController, life);
        }
        return destroyPermanent(ctx.trace, oid, 'destroyEffect', effect.noRegenerate);
      }
      const dmg = effect.penalty.amount;
      if (playerOf(ctx.trace.state, targetController).life > dmg + 4) {
        return applyDamage(ctx.trace, [
          {
            sourceOid: ctx.sourceOid,
            ...(ctx.sourceCard !== undefined ? { sourceCard: ctx.sourceCard } : {}),
            controller: ctx.controller,
            recipient: { kind: 'player', player: targetController },
            amount: dmg,
            deathtouch: false,
            lifelink: false,
            combat: false,
            preventable: true,
          },
        ]);
      }
      return destroyPermanent(ctx.trace, oid, 'destroyEffect', effect.noRegenerate);
    },
  },

  counterAbilityFiltered: {
    recheck: 'stackObject',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'spell') return ctx.trace;
      const targetOid = ctx.target.oid;
      const index = ctx.trace.state.stack.findIndex((entry) => entry.oid === targetOid);
      if (index < 0) return ctx.trace;
      const entry = ctx.trace.state.stack[index]!;
      if (!matchesCounterAbilityFiltered(ctx.trace.state, entry, effect, ctx.controller)) return ctx.trace;
      let current: Trace;
      if (entry.ability === null) {
        current = counterStackEntry(
          ctx.trace,
          entry.oid,
          ctx.sourceOid,
          ctx.sourceCard ?? ctx.sourceOid,
          'graveyard',
        );
      } else {
        const nextStack = ctx.trace.state.stack.filter((_, i) => i !== index);
        current = emit(withState(ctx.trace, { ...ctx.trace.state, stack: nextStack }), {
          type: 'spellCountered',
          oid: entry.oid,
          by: ctx.sourceOid,
        });
        if (
          effect.destroySourcePermanent === true &&
          tryObject(current.state, entry.ability.sourceOid)?.zone === 'battlefield'
        ) {
          current = destroyPermanent(current, entry.ability.sourceOid, 'destroyEffect');
        }
        if (
          effect.cantActivateSourceThisTurn === true &&
          tryObject(current.state, entry.ability.sourceOid)?.zone === 'battlefield'
        ) {
          const counter = current.state.nextId + 1;
          const lock: AbilityChangeEffect = {
            id: continuousEffectId(counter),
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            timestamp: counter,
            affects: targetObjectFilter({}),
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: true,
            removeAll: false,
          };
          const targetedLock: AbilityChangeEffect = {
            ...lock,
            affects: { ...lock.affects, oids: [entry.ability.sourceOid] },
          };
          current = withState(current, {
            ...current.state,
            nextId: counter,
            continuous: [...current.state.continuous, targetedLock],
          });
        }
      }
      if (effect.controllerLosesLifePerCreatureYouControl === true) {
        const creatures = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller &&
            hasCardType(current.state, oid, 'creature'),
        ).length;
        if (creatures > 0) {
          current = loseLife(current, entry.controller, creatures);
        }
      }
      return current;
    },
  },

  counterSpellUnlessDynamicToll: {
    recheck: 'spellOnStack',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'spell') return ctx.trace;
      const targetOid = ctx.target.oid;
      const entry = ctx.trace.state.stack.find((e) => e.oid === targetOid && e.ability === null);
      if (entry === undefined) return ctx.trace;
      if (
        effect.spellFilter !== undefined &&
        !spellSatisfiesFilter(ctx.trace.state, entry.oid, effect.spellFilter, ctx.controller)
      ) {
        return ctx.trace;
      }
      let units = 0;
      const src = effect.tollSource;
      switch (src.kind) {
        case 'devotion':
          units = devotionToColor(ctx.trace.state, ctx.controller, src.color);
          break;
        case 'creaturePower': {
          units = ctx.number({ kind: 'sourcePower' });
          break;
        }
        case 'targetSpellManaValue': {
          const card = spellCard(ctx.trace.state, entry);
          const xCount =
            card !== null && card.kind !== 'land' && card.manaCost.hasX
              ? (card.manaCost.xSymbols ?? 1) * (entry.x ?? 0)
              : 0;
          units = card === null ? 0 : cardManaValue(card) + xCount;
          break;
        }
        case 'yourHandSize':
          units = playerOf(ctx.trace.state, ctx.controller).hand.length;
          break;
        case 'matchingPermanents':
          units = ctx.trace.state.battlefield.filter(
            (oid) =>
              (src.whose === 'any' || controllerOf(ctx.trace.state, oid) === ctx.controller) &&
              satisfiesTargetFilter(ctx.trace.state, oid, src.filter),
          ).length;
          break;
        case 'namedCardsInAllGraveyards':
          for (const seat of [0, 1] as const) {
            units += playerOf(ctx.trace.state, seat).graveyard.filter(
              (gid) => tryObject(ctx.trace.state, gid)?.card.name === src.name,
            ).length;
          }
          break;
        case 'yourPartySize':
          units = partySize(ctx.trace.state, ctx.controller);
          break;
      }
      const tax = Math.max(0, effect.baseGeneric + effect.perUnitGeneric * units);
      if (tax === 0) return ctx.trace;
      const taxCost = mana({ generic: tax });
      const plan = planPayment(ctx.trace.state, entry.controller, taxCost);
      if (plan !== null) {
        return executePayment(ctx.trace, entry.controller, taxCost, plan);
      }
      return counterStackEntry(
        ctx.trace,
        entry.oid,
        ctx.sourceOid,
        ctx.sourceCard ?? ctx.sourceOid,
        'graveyard',
      );
    },
  },

  conditionalCounterSpell: {
    recheck: 'spellOnStack',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'spell') return ctx.trace;
      const targetOid = ctx.target.oid;
      const entry = ctx.trace.state.stack.find((e) => e.oid === targetOid && e.ability === null);
      if (entry === undefined) return ctx.trace;
      if (
        effect.spellFilter !== undefined &&
        !spellSatisfiesFilter(ctx.trace.state, entry.oid, effect.spellFilter, ctx.controller)
      ) {
        return ctx.trace;
      }
      const card = spellCard(ctx.trace.state, entry);
      if (card === null) return ctx.trace;
      const xCount =
        card.kind !== 'land' && card.manaCost.hasX ? (card.manaCost.xSymbols ?? 1) * (entry.x ?? 0) : 0;
      const mv = cardManaValue(card) + xCount;
      if (effect.condition !== undefined) {
        const cond = effect.condition;
        let holds = false;
        switch (cond.kind) {
          case 'hasColor':
            holds = card.colors.includes(cond.color);
            break;
          case 'manaValueAtMost': {
            const kicked = (tryObject(ctx.trace.state, ctx.sourceOid)?.kicked ?? 0) > 0;
            const cap = kicked && cond.kickedMax !== undefined ? cond.kickedMax : cond.max;
            holds = mv <= cap;
            break;
          }
          case 'manaValueAtMostControllerGraveyard':
            holds = mv <= playerOf(ctx.trace.state, entry.controller).graveyard.length;
            break;
          case 'manaValueAtMostGreatestControlledManaValue': {
            let greatest = 0;
            for (const oid of ctx.trace.state.battlefield) {
              if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
              const permMv = cardManaValue(copiableValuesOf(ctx.trace.state, oid));
              if (permMv > greatest) greatest = permMv;
            }
            holds = mv <= greatest;
            break;
          }
          case 'sharesColorWithControlledCreature':
            holds = ctx.trace.state.battlefield.some((oid) => {
              if (controllerOf(ctx.trace.state, oid) !== ctx.controller) return false;
              const chars = characteristicsOf(ctx.trace.state, oid);
              return (
                chars.cardTypes.includes('creature') && card.colors.some((c) => chars.colors.includes(c))
              );
            });
            break;
        }
        if (!holds) return ctx.trace;
      }
      let next = counterStackEntry(
        ctx.trace,
        entry.oid,
        ctx.sourceOid,
        ctx.sourceCard ?? ctx.sourceOid,
        'graveyard',
      );
      if (effect.controllerCreatesToken !== undefined) {
        next = createToken(next, entry.controller, makeTokenSpec(effect.controllerCreatesToken));
      }
      return next;
    },
  },

  counterSpellUnlessPenalty: {
    recheck: 'spellOnStack',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'spell') return ctx.trace;
      const targetOid = ctx.target.oid;
      const entry = ctx.trace.state.stack.find((e) => e.oid === targetOid && e.ability === null);
      if (entry === undefined) return ctx.trace;
      if (
        effect.spellFilter !== undefined &&
        !spellSatisfiesFilter(ctx.trace.state, entry.oid, effect.spellFilter, ctx.controller)
      ) {
        return ctx.trace;
      }
      const penalty = effect.penalty;
      if (penalty.kind === 'damage') {
        if (playerOf(ctx.trace.state, entry.controller).life > penalty.amount + 4) {
          return applyDamage(ctx.trace, [
            {
              sourceOid: ctx.sourceOid,
              ...(ctx.sourceCard !== undefined ? { sourceCard: ctx.sourceCard } : {}),
              controller: ctx.controller,
              recipient: { kind: 'player', player: entry.controller },
              amount: penalty.amount,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            },
          ]);
        }
      } else if (penalty.kind === 'exileGraveyard') {
        const gy = [...playerOf(ctx.trace.state, entry.controller).graveyard];
        if (gy.length > 0 && gy.length <= 3) {
          return gy.reduce((acc, gid) => moveObject(acc, gid, 'exile'), ctx.trace);
        }
      } else if (penalty.kind === 'discardHand') {
        const hand = [...playerOf(ctx.trace.state, entry.controller).hand];
        if (hand.length === 0) return ctx.trace;
      }
      return counterStackEntry(
        ctx.trace,
        entry.oid,
        ctx.sourceOid,
        ctx.sourceCard ?? ctx.sourceOid,
        'graveyard',
      );
    },
  },

  exileGraveyardWithFollowup: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (effect.wholeGraveyard === true && ctx.target?.kind === 'player') {
        const seat = ctx.target.player;
        const gy = [...playerOf(ctx.trace.state, seat).graveyard];
        let creatureCount = 0;
        let current = ctx.trace;
        for (const gid of gy) {
          if (tryObject(current.state, gid)?.card.kind === 'creature') creatureCount += 1;
          current = moveObject(current, gid, 'exile');
        }
        if (effect.followup.kind === 'createTokensPerExiledCreature') {
          const spec = makeTokenSpec(effect.followup.token);
          for (let i = 0; i < creatureCount; i += 1) {
            current = createToken(current, ctx.controller, spec);
          }
        }
        return current;
      }
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      const exiledCard = obj.card;
      const isPermanentCard = exiledCard.kind !== 'instant' && exiledCard.kind !== 'sorcery';
      const power = exiledCard.kind === 'creature' ? exiledCard.power : 0;
      const toughness = exiledCard.kind === 'creature' ? exiledCard.toughness : 0;
      let current = moveObject(ctx.trace, oid, 'exile');
      const followup = effect.followup;
      switch (followup.kind) {
        case 'createTokensEqualToToughness': {
          const spec = makeTokenSpec(followup.token);
          for (let i = 0; i < toughness; i += 1) {
            current = createToken(current, ctx.controller, spec);
          }
          return current;
        }
        case 'createTokenWithExiledStats':
          return createToken(current, ctx.controller, {
            name: followup.subtypes.join(' '),
            colors: [...followup.colors],
            power: Math.max(0, power),
            toughness: Math.max(1, toughness),
            subtypes: [...followup.subtypes],
            keywords: [],
          });
        case 'searchLibraryAnySameNameToHand': {
          const lib = [...playerOf(current.state, ctx.controller).library];
          for (const lid of lib) {
            if (tryObject(current.state, lid)?.card.name === exiledCard.name) {
              current = moveObject(current, lid, 'hand');
            }
          }
          return shuffleLibrary(current, ctx.controller);
        }
        case 'addManaAnyColor':
          return addManaToPool(current, ctx.controller, ctx.sourceOid, 'G', 1);
        case 'putPlusOneCounterOnSourceIfPermanent':
          return isPermanentCard && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1)
            : current;
        case 'mayCastExiled': {
          const exiledObj = tryObject(current.state, oid);
          if (exiledObj?.zone !== 'exile') return current;
          const expiresTurn =
            followup.untilNextEndStep === true ? current.state.turn.number + 2 : current.state.turn.number;
          return withState(
            current,
            updateObject(current.state, oid, (cur) => ({
              ...cur,
              ...(followup.exileInsteadOfGraveyard === true
                ? { exileIfWouldGoToGraveyard: true as const }
                : {}),
              exilePlayPermission: {
                player: ctx.controller,
                turn: expiresTurn,
                ...(followup.playLandToo === true ? {} : { castOnly: true as const }),
                ...(followup.anyMana === true ? { anyManaType: true as const } : {}),
              },
            })),
          );
        }
        default:
          return current;
      }
    },
  },
} satisfies {
  readonly removeDisjunctivePermanent: EffectExecution<'removeDisjunctivePermanent'>;
  readonly removeTargetAndSameName: EffectExecution<'removeTargetAndSameName'>;
  readonly removeTargetWithFollowup: EffectExecution<'removeTargetWithFollowup'>;
  readonly conditionalRemovePermanent: EffectExecution<'conditionalRemovePermanent'>;
  readonly destroyPermanentUnlessPenalty: EffectExecution<'destroyPermanentUnlessPenalty'>;
  readonly counterAbilityFiltered: EffectExecution<'counterAbilityFiltered'>;
  readonly counterSpellUnlessDynamicToll: EffectExecution<'counterSpellUnlessDynamicToll'>;
  readonly conditionalCounterSpell: EffectExecution<'conditionalCounterSpell'>;
  readonly counterSpellUnlessPenalty: EffectExecution<'counterSpellUnlessPenalty'>;
  readonly exileGraveyardWithFollowup: EffectExecution<'exileGraveyardWithFollowup'>;
};
