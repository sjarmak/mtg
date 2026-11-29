/**
 * Two questions the layer code asks of every battlefield permanent's copiable
 * card, kept here so the object table can count the answers on each write
 * (#310) and `layers.ts` can still walk with the same predicates when a count
 * cannot settle the question.
 */
import type { Card } from '@mtg/dsl';

/**
 * A card that changes characteristics with no continuous effect registered:
 * a characteristic-defining P/T, or a static ability the layer walk applies.
 * One of these on the battlefield means the full layer walk cannot be skipped.
 */
export function blocksLayerWalkSkip(card: Card): boolean {
  return (
    (card.kind === 'creature' &&
      (card.characteristicPowerToughness !== undefined || card.levelUp !== undefined)) ||
    card.abilities.some(
      (ability) =>
        ability.kind === 'staticBundle' ||
        (ability.kind === 'static' &&
          (ability.modification.kind === 'addSubtype' ||
            ability.modification.kind === 'grantTriggeredAbility' ||
            ability.modification.kind === 'grantAnyColorManaAbility')),
    )
  );
}

/**
 * States whose battlefield list was rebuilt from a stored list rather than kept
 * by the zone moves, so the object table's battlefield counts do not bound it
 * (`entryBatchEvaluationState`). The layer code walks these instead.
 */
const rebuiltBattlefields = new WeakSet<object>();

export function markRebuiltBattlefield<T extends object>(state: T): T {
  rebuiltBattlefields.add(state);
  return state;
}

export function hasRebuiltBattlefield(state: object): boolean {
  return rebuiltBattlefields.has(state);
}

/** A card that prints a triggered ability, so a trigger scan has to consider it. */
export function bearsTriggeredAbility(card: Card): boolean {
  return card.abilities.some((ability) => ability.kind === 'triggered');
}
