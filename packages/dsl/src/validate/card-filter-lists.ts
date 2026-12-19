import type { CardFilter } from '../card-filter';
import { violation } from '../violations';
import type { Violation } from '../violations';

/**
 * A `CardFilter` that cannot be satisfied, or that says one thing twice.
 *
 * `checkFilterLists` for the other filter, and only the two rules that survive
 * the move. That function also refuses card types the *slot* can never hold —
 * a permanent is never an instant — and there is no such rule here: this filter
 * reads a library, a graveyard or a revealed hand, and every card type reaches
 * all three. What is left is the pair of mistakes that are wrong about the
 * filter itself rather than about where it points.
 *
 * One function for all three effects that carry a `CardFilter`, which is
 * `asPrintedFilter`'s argument in `kernel/src/scry.ts` said on the validation
 * side: `searchLibrary`, `chooseFromGraveyard` and `chooseDiscard` read one
 * shape, so a rule wired into one of them and not the others would make the
 * same printed mistake legal on two cards out of three.
 *
 * It arrived with `excludeCardTypes` and it is why that field could be added
 * without widening a gap. Before it, this filter had no validator at all, on
 * the stated ground that "a `CardFilter` whose every field is absent is Demonic
 * Tutor rather than a mistake" — true of an *empty* filter, and no argument at
 * all about a filter that wants and refuses the same card type. That one names
 * the empty set while reading as though it selects, which is exactly the class
 * of card this lane was opened to stop shipping.
 */
export function checkCardFilterLists(filter: CardFilter, path: string): Violation[] {
  const found: Violation[] = [];
  if (filter.anyOf !== undefined) {
    return filter.anyOf.flatMap((alternative, index) =>
      checkCardFilterLists(alternative, `${path}.anyOf[${String(index)}]`),
    );
  }
  const lists: readonly (readonly [string, readonly string[] | undefined])[] = [
    ['cardTypes', filter.cardTypes],
    ['excludeCardTypes', filter.excludeCardTypes],
    ['subtypes', filter.subtypes],
    ['supertypes', filter.supertypes],
    ['colors', filter.colors],
    ['keywords', filter.keywords],
    ['names', filter.names],
  ];
  for (const [field, list] of lists) {
    if (list === undefined) continue;
    if (new Set(list).size !== list.length) {
      found.push(
        violation('ILLEGAL_CARD_FILTER', `${path}.${field}`, `"${field}" names the same value twice`),
      );
    }
  }
  const both = (filter.cardTypes ?? []).filter((kind) => (filter.excludeCardTypes ?? []).includes(kind));
  if (both.length > 0) {
    found.push(
      violation(
        'ILLEGAL_CARD_FILTER',
        path,
        `card type "${both.join(', ')}" is listed as both wanted and excluded, so nothing can ever satisfy this filter`,
      ),
    );
  }
  if (
    filter.maxPower !== undefined &&
    ((filter.cardTypes !== undefined && !filter.cardTypes.includes('creature')) ||
      (filter.excludeCardTypes?.includes('creature') ?? false))
  ) {
    found.push(
      violation(
        'ILLEGAL_CARD_FILTER',
        path,
        'a power ceiling matches only creature cards, so a filter that rules out creatures can never be satisfied',
      ),
    );
  }
  return found;
}
