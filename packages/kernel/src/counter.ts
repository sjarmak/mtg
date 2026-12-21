/** Countering one stack object, with the spell/ability zone difference owned once. */
import type { ObjectId } from './ids';
import { opponentOf } from './ids';
import { lookupObject } from './object-table';
import type { RulesSource } from './rules-source';
import { rulesSourceQualities } from './rules-source';
import type { GameState } from './state';
import type { Trace } from './trace';
import { emit, withState } from './trace';
import { moveObject, tryObject } from './zones';
import { clearSiegeDefeatPending } from './siege';
import { spellCard } from './stack-spell';
import { staticPlayerRuleApplies, staticPlayerRuleInstances } from './player-rules';
import { printedCardSubtypes } from './characteristics';
import { cardMatchesCardFilter } from './zone-filter';
import { abilitiesOf } from './layers';
import { hasCounterExileRule } from './game-rules';

/** Whether the named stack entry can be countered by this rules source now. */
export function canCounterStackEntry(state: GameState, oid: ObjectId, source: RulesSource): boolean {
  const entry = state.stack.find((candidate) => candidate.oid === oid);
  if (entry === undefined) return false;
  if (entry.ability !== null) return true;
  if (entry.cannotBeCountered === true) return false;
  const card = spellCard(state, entry);
  if (card?.cannotBeCountered === true) return false;
  if (card?.cannotBeCounteredIf !== undefined) {
    const cond = card.cannotBeCounteredIf.condition;
    if (cond.kind === 'spellMastery') {
      const instantsSorceries = state.players[entry.controller].graveyard.filter((gid) => {
        const gc = lookupObject(state.objects, gid)?.card;
        return gc !== undefined && (gc.kind === 'instant' || gc.kind === 'sorcery');
      }).length;
      if (instantsSorceries >= 2) return false;
    }
  }
  if (
    card !== null &&
    staticPlayerRuleInstances(state, entry.controller, 'spellsCantBeCountered').some((instance) => {
      const ability = abilitiesOf(state, instance.sourceOid)[instance.abilityIndex];
      if (ability?.kind !== 'staticPlayerRule') return false;
      return (
        ability.spellFilter === undefined ||
        cardMatchesCardFilter(card, entry.controller, ability.spellFilter)
      );
    })
  ) {
    return false;
  }
  if (
    card !== null &&
    staticPlayerRuleApplies(state, entry.controller, 'instantSorceryAndDragonSpellsCantBeCountered') &&
    (card.kind === 'instant' ||
      card.kind === 'sorcery' ||
      printedCardSubtypes(card, true).includes('Dragon') ||
      card.keywordAbilities?.some((k) => k.kind === 'changeling') === true)
  ) {
    return false;
  }
  if (tryObject(state, oid)?.cantBeCountered === true) return false;
  if (state.turn.determinedNoCounterControllers?.includes(entry.controller) === true) return false;
  if (
    card !== null &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.effects.some((e) => e.kind === 'pareto45aRgdCloseAction' && e.mode === 'demonfireDamage') &&
    state.players[entry.controller].hand.length === 0
  ) {
    return false;
  }
  const qualities = rulesSourceQualities(state, source);
  return !(
    qualities?.kind === 'spell' &&
    state.turnPlayerRules.some(
      (rule) =>
        rule.rule === 'spellsCantBeCounteredBySpellColors' &&
        rule.player === entry.controller &&
        qualities.colors.some((color) => rule.colors.includes(color)),
    )
  );
}

export function counterStackEntry(
  trace: Trace,
  oid: ObjectId,
  by: ObjectId,
  source: RulesSource = by,
  destination: 'graveyard' | 'exile' | 'hand' = 'graveyard',
): Trace {
  const entry = trace.state.stack.find((candidate) => candidate.oid === oid);
  if (entry === undefined) return trace;
  if (!canCounterStackEntry(trace.state, oid, source)) return trace;
  if (entry.ability !== null) {
    const countered = emit(trace, { type: 'abilityCountered', oid, by });
    const withoutEntry = {
      ...countered.state,
      stack: countered.state.stack.filter((candidate) => candidate.oid !== oid),
    };
    return withState(
      countered,
      entry.siegeDefeat === true
        ? clearSiegeDefeatPending(withoutEntry, entry.ability.sourceOid, entry.sourceBattlefieldIncarnation)
        : withoutEntry,
    );
  }
  const countered = emit(trace, { type: 'spellCountered', oid, by });
  const counterer = lookupObject(countered.state.objects, by);
  const byOpponent =
    counterer !== undefined
      ? counterer.owner === opponentOf(entry.controller) ||
        (counterer.zone === 'battlefield' && counterer.controller === opponentOf(entry.controller))
      : false;
  const card = spellCard(countered.state, entry);
  const withTrapFlag =
    byOpponent && card?.kind === 'creature'
      ? withState(countered, {
          ...countered.state,
          turn: {
            ...countered.state.turn,
            playersWithCreatureSpellCounteredByOpponentThisTurn: [
              ...(countered.state.turn.playersWithCreatureSpellCounteredByOpponentThisTurn ?? []),
              entry.controller,
            ],
          },
        })
      : countered;
  if (entry.copiedSpell !== undefined) {
    return withState(withTrapFlag, {
      ...withTrapFlag.state,
      stack: withTrapFlag.state.stack.filter((candidate) => candidate.oid !== oid),
    });
  }
  const byEntry = trace.state.stack.find((candidate) => candidate.oid === by);
  const counterController = byEntry?.controller ?? lookupObject(trace.state.objects, by)?.controller;
  const effectiveDestination =
    destination === 'graveyard' &&
    counterController !== undefined &&
    hasCounterExileRule(withTrapFlag.state, counterController)
      ? 'exile'
      : destination;
  return moveObject(withTrapFlag, oid, effectiveDestination);
}
