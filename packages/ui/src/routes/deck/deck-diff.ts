/**
 * What changed between two versions of one deck, said card by card.
 *
 * `issue 328`. Every builder in the lab holds its deck as an immutable value,
 * but the values are four different shapes: a Constructed build counts DSL card
 * ids, a sealed build lists pool indices, a printed Limited deck lists physical
 * ids, and an opened artifact keeps an edit map by entry name. None of those is
 * what a person reads. A person reads card names and counts, so that is the one
 * shape everything here compares: a `Tally`, copies by card name. Each deck
 * shape says how to tally itself, beside the type it owns.
 *
 * Comparing by **name** is the point and not a shortcut. Two pool indices that
 * hold the same common are one card to the person building, and swapping one
 * copy for the other changes nothing they can see. A difference by id would
 * report a cut and an add for that swap. The difference by name reports nothing,
 * which is the true statement.
 */
import type { LimitedDeck } from '@mtg/limited';

/** Copies by card name. A card the deck does not hold is absent rather than zero. */
export type Tally = ReadonlyMap<string, number>;

/** Counts names, one copy per occurrence. */
export function tallyNames(names: Iterable<string>): Tally {
  const tally = new Map<string, number>();
  for (const name of names) tally.set(name, (tally.get(name) ?? 0) + 1);
  return tally;
}

/** A printed Limited deck's tally: the chosen pool cards and the counted basics. */
export function limitedTally<Payload>(deck: LimitedDeck<Payload>): Tally {
  const byId = new Map(deck.pool.map((card) => [card.physicalId, card.facts.name]));
  const tally = new Map(tallyNames(deck.selectedPhysicalIds.map((id) => byId.get(id) ?? id)));
  for (const [name, count] of Object.entries(deck.basics)) {
    if (count > 0) tally.set(name, (tally.get(name) ?? 0) + count);
  }
  return tally;
}

/** One card whose count moved: positive when copies came in, negative when cut. */
export interface DeckChange {
  readonly name: string;
  readonly delta: number;
}

/**
 * The basic land names, which every deck shape here spells in English.
 *
 * Listed so the difference can put them last. A Constructed or Limited build
 * computes its mana base from the spells, so one white card in a red deck
 * moves four Mountains to Plains in the same edit, and a list that led with
 * the lands hid the one card the person pressed (measured on a 390x844 phone:
 * `Undo +4 Plains, +4 Swamp, −8 Mountain and 1 more`).
 */
export const BASIC_LAND_NAMES: ReadonlySet<string> = new Set([
  'Plains',
  'Island',
  'Swamp',
  'Mountain',
  'Forest',
  'Wastes',
]);

/**
 * The multiset difference from `before` to `after`.
 *
 * Every other card before the basics; within each, additions before cuts, each
 * in name order, so the same two decks always read the same way whichever order
 * the edits were made in.
 */
export function deckChanges(before: Tally, after: Tally): readonly DeckChange[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  const changes: DeckChange[] = [];
  for (const name of names) {
    const delta = (after.get(name) ?? 0) - (before.get(name) ?? 0);
    if (delta !== 0) changes.push({ name, delta });
  }
  return changes.sort((a, b) => {
    const basic = (change: DeckChange): boolean => BASIC_LAND_NAMES.has(change.name);
    if (basic(a) !== basic(b)) return basic(a) ? 1 : -1;
    if (a.delta > 0 !== b.delta > 0) return a.delta > 0 ? -1 : 1;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
}

/** Whether two tallies hold the same cards at the same counts. */
export function sameTally(a: Tally, b: Tally): boolean {
  return deckChanges(a, b).length === 0;
}

/** `+2 Lightning Lash` or `−1 Mountain`, with a true minus sign. */
export function changePhrase(change: DeckChange): string {
  return `${change.delta > 0 ? '+' : '\u2212'}${String(Math.abs(change.delta))} ${change.name}`;
}

/**
 * A short sentence for a list of changes, for a button's accessible name.
 *
 * Capped at `shown` phrases, because one press of *Clear the deck* moves sixty
 * cards and a button's name that reads all sixty is not a name.
 */
export function changesSentence(changes: readonly DeckChange[], shown = 3): string {
  const head = changes.slice(0, shown).map(changePhrase).join(', ');
  const rest = changes.length - shown;
  return rest > 0 ? `${head} and ${String(rest)} more` : head;
}
