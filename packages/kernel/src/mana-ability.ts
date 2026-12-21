/**
 * Activating a mana source: the land's printed choice, and a card's printed
 * mana ability.
 *
 * One entry point for both, because CR 605.3a gives them one shape — a mana
 * ability does not use the stack and does not target, so it resolves inside the
 * activation itself and the player keeps priority. A land tapping for `{G}` and
 * a Llanowar-style creature tapping for `{G}` differ only in where the answer
 * is printed, and a second execution path would be a second place for the pool
 * to disagree with the log.
 *
 * The color rides in on the action, already chosen. That is the same mechanism
 * a dual land has always used: `activateManaAbility` carries `color`, the
 * enumerator offers one action per color the source can make, and the agent
 * picks between them the way it picks between any two actions. So "a mana
 * ability that produces a color chosen on resolution" needs no pause in
 * resolution and no second interruptible mechanism beside `PendingScry` — the
 * choice was made before the ability existed, which is exactly what CR 605.1a's
 * "no stack" leaves room for.
 *
 * What the ability path adds over the land path is a cost that is not only the
 * tap: Cabal Coffers charges `{2}`, a mana filter charges a pip. That is paid
 * here through the ordinary payment planner, excluding the source itself so the
 * planner cannot propose tapping the very permanent whose tap is the cost.
 *
 * `planPayment` reaches past a land as of `mtg-nhyv.27`: `mana.ts`'s
 * `tapPromise` is the whole of what the planner may believe about a source — a
 * chosen color and a fixed count of it — so a board of two Gilded Lotuses pays
 * `{5}` without anybody activating anything by hand. Widening those candidates
 * changes which permanents an existing game taps for an existing cost, which is
 * why it was a lane rather than a line.
 *
 * What still routes through here is a player activating a source by hand, and
 * every source the planner refuses: an amount it cannot read ahead, or a cost
 * beyond the tap and mana. A filter's or Cabal Coffers' mana cost is paid here
 * when a player activates it; the planner also activates one on its own when
 * no tap-only plan pays a cost (#135), and pays its cost in `executePayment`.
 */
import { cardManaValue, isManaAbility, type ActivatedAbility } from '@mtg/dsl';
import { counterCount } from './continuous';
import { placeCounters, removeCounters } from './counters';
import { sacrificePermanent } from './destruction';
import { applyEffect } from './effects';
import type { ObjectId, PlayerId } from './ids';
import {
  abilitiesOf,
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasKeywordAbility,
  powerOf,
} from './layers';
import {
  addManaToPool,
  executePayment,
  fireTriggeredManaAbilities,
  landProducesOnBattlefield,
  planPayment,
  produceMana,
  resolveManaProduces,
} from './mana';
import type { GameState, ManaColor } from './state';
import type { Trace } from './trace';
import { withState } from './trace';
import { activationLimitKey } from './transform';
import { millCards, tapObject } from './zones';
import { lookupObject, withObjects } from './object-table';
import { loseLife } from './life';

/** Live quantity for the closed any-color-combination mana bundle. */
export function anyColorCombinationAmount(
  state: GameState,
  player: PlayerId,
  ability: ActivatedAbility,
): number | null {
  const effect = ability.effects[0];
  if (effect?.kind !== 'addMana' || effect.distribution !== 'anyCombinationOfColors') return null;
  if (typeof effect.amount === 'number') return effect.amount;
  return state.battlefield.filter(
    (candidate) =>
      controllerOf(state, candidate) === player &&
      hasCardType(state, candidate, 'creature') &&
      hasKeywordAbility(state, candidate, 'defender'),
  ).length;
}

/**
 * Resolves an activated mana source: the cost is paid, the source is tapped,
 * and the mana is in the pool when this returns.
 *
 * `color` is the one the agent picked out of what the source offers;
 * `validateManaAbility` has already refused a color the source cannot make, so
 * the effect is applied with `produces` narrowed to exactly that one. Narrowing
 * here rather than threading a choice through `ApplyContext` keeps the effect
 * executor's contract unchanged: it still reads position zero of `produces`,
 * which for a resolving mana ability is now the chosen color by construction.
 */
export function activateManaSource(
  trace: Trace,
  player: PlayerId,
  oid: ObjectId,
  color: ManaColor,
  abilityIndex?: number,
  taps: readonly ObjectId[] = [],
  sacrifices: readonly ObjectId[] = [],
): Trace {
  const object = lookupObject(trace.state.objects, oid);
  if (object === undefined) throw new Error('mana source is not an object in this game');
  const intrinsic = landProducesOnBattlefield(trace.state, oid);
  if (abilityIndex === undefined && intrinsic.includes(color)) {
    return produceMana(trace, player, oid, color);
  }
  const indexed = abilitiesOf(trace.state, oid).flatMap((ability, index) =>
    ability.kind === 'activated' && isManaAbility(ability) ? [{ ability, index }] : [],
  );
  const selected =
    abilityIndex === undefined
      ? indexed.length === 1
        ? indexed[0]
        : undefined
      : indexed.find((entry) => entry.index === abilityIndex);
  if (selected === undefined) throw new Error('mana source does not identify one mana ability');
  const ability = selected.ability;
  const plan = planPayment(trace.state, player, ability.cost.mana, undefined, [oid, ...taps, ...sacrifices]);
  if (plan === null) throw new Error('cannot pay the mana ability cost');
  const manaPaid = executePayment(trace, player, ability.cost.mana, plan);
  const paid =
    ability.cost.payLife === undefined ? manaPaid : loseLife(manaPaid, player, ability.cost.payLife);
  let tapped = ability.cost.tapSelf ? tapObject(paid, oid) : paid;
  for (const payer of taps) tapped = tapObject(tapped, payer);
  if (ability.cost.removeCounter !== undefined) {
    tapped = removeCounters(
      tapped,
      oid,
      ability.cost.removeCounter.counter,
      ability.cost.removeCounter.count,
    ).trace;
  }
  if (ability.cost.putCounterOnSelf !== undefined) {
    tapped = placeCounters(
      tapped,
      oid,
      ability.cost.putCounterOnSelf.counter,
      ability.cost.putCounterOnSelf.count,
      player,
    );
  }
  if (ability.cost.millSelf !== undefined) {
    tapped = millCards(tapped, player, ability.cost.millSelf);
  }
  if (ability.activateOnlyOnceEachTurn === true) {
    const current = lookupObject(tapped.state.objects, oid);
    if (current === undefined) throw new Error('mana source left before its activation limit was recorded');
    tapped = withState(tapped, {
      ...tapped.state,
      objects: withObjects(tapped.state.objects, {
        [oid]: {
          ...current,
          activationLimitedTurns: {
            ...current.activationLimitedTurns,
            [activationLimitKey(current, selected.index)]: tapped.state.turn.number,
          },
        },
      }),
    });
  }
  const effect = ability.effects[0];
  if (effect === undefined) {
    throw new Error('a mana ability carries an effect');
  }
  if (effect.kind === 'addManaBasePlusRemovedCounters') {
    const obj = lookupObject(tapped.state.objects, oid);
    const available = obj === undefined ? 0 : counterCount(obj.counters, effect.counter);
    if (available > 0) {
      tapped = removeCounters(tapped, oid, effect.counter, available).trace;
    }
    return addManaToPool(tapped, player, oid, effect.color, 1 + available);
  }
  if (effect.kind === 'addManaEqualSacrificedArtifactMv') {
    let mv = 0;
    for (const payer of sacrifices) {
      const obj = lookupObject(tapped.state.objects, payer);
      if (obj !== undefined) mv += cardManaValue(obj.card);
      tapped = sacrificePermanent(tapped, payer, player);
    }
    return mv > 0 ? addManaToPool(tapped, player, oid, effect.color, mv) : tapped;
  }
  if (effect.kind === 'pareto41bManaAction') {
    for (const payer of sacrifices) tapped = sacrificePermanent(tapped, payer, player);
    if (effect.mode === 'faeburrowAddMana') {
      const sourceIncarnation = lookupObject(tapped.state.objects, oid)?.incarnation ?? 0;
      return applyEffect(
        tapped,
        oid,
        player,
        effect,
        null,
        tapped.events.length,
        null,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        sourceIncarnation,
      );
    }
    const maxPower = tapped.state.battlefield.reduce((best, candidate) => {
      if (
        controllerOf(tapped.state, candidate) !== player ||
        !hasCardType(tapped.state, candidate, 'creature')
      ) {
        return best;
      }
      return Math.max(best, powerOf(tapped.state, candidate));
    }, 0);
    if (maxPower <= 0 || color === 'C') return tapped;
    let produced = addManaToPool(tapped, player, oid, color, 1);
    if (ability.cost.tapSelf) produced = fireTriggeredManaAbilities(produced, player, oid, color);
    if (maxPower === 1) return produced;
    return withState(produced, {
      ...produced.state,
      pendingManaCombination: {
        player,
        sourceOid: oid,
        abilityIndex: selected.index,
        colors: ['W', 'U', 'B', 'R', 'G'],
        remaining: maxPower - 1,
      },
    });
  }
  if (effect.kind === 'addManaUrzaTron' || effect.kind === 'addManaDifferentColors') {
    for (const payer of sacrifices) tapped = sacrificePermanent(tapped, payer, player);
    const sourceIncarnation = lookupObject(tapped.state.objects, oid)?.incarnation ?? 0;
    return applyEffect(
      tapped,
      oid,
      player,
      effect,
      null,
      tapped.events.length,
      null,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      sourceIncarnation,
    );
  }
  if (effect.kind === 'addManaConditional') {
    for (const payer of sacrifices) tapped = sacrificePermanent(tapped, payer, player);
    const sourceIncarnation = lookupObject(tapped.state.objects, oid)?.incarnation ?? 0;
    return applyEffect(
      tapped,
      oid,
      player,
      {
        ...effect,
        baseProduces: effect.baseProduces.includes(color) ? [color] : effect.baseProduces,
        bonusProduces: effect.bonusProduces.includes(color) ? [color] : effect.bonusProduces,
      },
      null,
      tapped.events.length,
      null,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      sourceIncarnation,
    );
  }
  if (effect.kind === 'addManaWithSpendRule') {
    for (const payer of sacrifices) tapped = sacrificePermanent(tapped, payer, player);
    const sourceIncarnation = lookupObject(tapped.state.objects, oid)?.incarnation ?? 0;
    return applyEffect(
      tapped,
      oid,
      player,
      effect.distribution === 'fixed'
        ? effect
        : {
            ...effect,
            produces: effect.produces.includes(color) ? [color] : effect.produces,
          },
      null,
      tapped.events.length,
      null,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      sourceIncarnation,
    );
  }
  if (effect.kind === 'addManaChosenColorEqualChosenTypeCount') {
    for (const payer of sacrifices) tapped = sacrificePermanent(tapped, payer, player);
    const sourceObj = lookupObject(tapped.state.objects, oid);
    const chosenType = sourceObj?.chosenCreatureType;
    const count =
      chosenType === undefined
        ? 0
        : tapped.state.battlefield.filter(
            (cid) =>
              controllerOf(tapped.state, cid) === player &&
              characteristicsOf(tapped.state, cid).cardTypes.includes('creature') &&
              characteristicsOf(tapped.state, cid).subtypes.includes(chosenType),
          ).length;
    return count > 0 ? addManaToPool(tapped, player, oid, color, count) : tapped;
  }
  if (effect.kind === 'addManaOfChosenColorPerCounter') {
    for (const payer of sacrifices) tapped = sacrificePermanent(tapped, payer, player);
    const sourceObj = lookupObject(tapped.state.objects, oid);
    const count = sourceObj === undefined ? 0 : counterCount(sourceObj.counters, effect.counter);
    return count > 0 ? addManaToPool(tapped, player, oid, color, count) : tapped;
  }
  if (effect.kind !== 'addMana') {
    throw new Error('a mana ability carries exactly one addMana effect');
  }
  const produces = resolveManaProduces(trace.state, player, effect.produces, new Set(), oid);
  if (effect.distribution === 'anyCombinationOfColors') {
    const amount = anyColorCombinationAmount(trace.state, player, ability);
    if (amount === null || amount < 1 || color === 'C' || !produces.includes(color)) {
      throw new Error('any-combination mana activation has no legal color quantity');
    }
    const restrictedSubtype =
      effect.spendRestriction === 'flashbackSpellsFromGraveyard'
        ? '@flashbackFromGraveyard'
        : typeof effect.spendRestriction === 'object' &&
            effect.spendRestriction.kind === 'onlyForSubtypeSpellsOrAbilities'
          ? effect.spendRestriction.subtype
          : undefined;
    let produced = addManaToPool(tapped, player, oid, color, 1, false, false, undefined, restrictedSubtype);
    if (ability.cost.tapSelf) produced = fireTriggeredManaAbilities(produced, player, oid, color);
    if (amount === 1) return produced;
    return withState(produced, {
      ...produced.state,
      pendingManaCombination: {
        player,
        sourceOid: oid,
        abilityIndex: selected.index,
        colors: produces,
        remaining: amount - 1,
        ...(restrictedSubtype === undefined ? {} : { restrictedSubtype }),
      },
    });
  }
  if (effect.distribution !== 'fixed' && !produces.includes(color)) {
    throw new Error(`mana source cannot produce ${color}`);
  }
  for (const payer of sacrifices) tapped = sacrificePermanent(tapped, payer, player);
  const sourceIncarnation = lookupObject(tapped.state.objects, oid)?.incarnation ?? 0;
  const sourcePaid = ability.cost.sacrificeSelf ? sacrificePermanent(tapped, oid, player) : tapped;
  const produced = applyEffect(
    sourcePaid,
    oid,
    player,
    effect.distribution === 'fixed' ? effect : { ...effect, produces: [color] },
    null,
    sourcePaid.events.length,
    null,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    sourceIncarnation,
  );
  // CR 605.3b: paired secondary effects (damage, counters, life, skip-untap, sacrifice-if-empty)
  // resolve immediately with the mana without using the stack.
  const secondary = ability.effects[1];
  return secondary !== undefined &&
    (secondary.kind === 'dealDamage' ||
      secondary.kind === 'putCounters' ||
      secondary.kind === 'gainLife' ||
      secondary.kind === 'skipSelfNextUntap' ||
      secondary.kind === 'sacrificeSelfIfNoCounters')
    ? applyEffect(produced, oid, player, secondary, null, sourcePaid.events.length)
    : produced;
}

/** Supplies one later color of an already-paid, uninterruptible mana combination. */
export function continueManaCombination(
  trace: Trace,
  player: PlayerId,
  oid: ObjectId,
  color: Exclude<ManaColor, 'C'>,
): Trace {
  const pending = trace.state.pendingManaCombination;
  if (pending === undefined || pending.player !== player || pending.sourceOid !== oid) {
    throw new Error('no matching mana combination is pending');
  }
  if (!pending.colors.includes(color)) throw new Error('mana combination cannot produce that color');
  const produced = addManaToPool(
    trace,
    player,
    oid,
    color,
    1,
    false,
    false,
    undefined,
    pending.restrictedSubtype,
  );
  const { pendingManaCombination: _pending, ...withoutPending } = produced.state;
  return pending.remaining === 1
    ? withState(produced, withoutPending)
    : withState(produced, {
        ...produced.state,
        pendingManaCombination: { ...pending, remaining: pending.remaining - 1 },
      });
}
