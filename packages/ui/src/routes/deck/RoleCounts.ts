/**
 * How many cards in the deck carry each role in the format's role file
 * (issue 305), drawn in the deck pane beside the mana base.
 *
 * Three rules, and each is a refusal:
 *
 * - **No file, no line.** A format without a role file, and every kernel
 *   builder, draws nothing at all. Zero interaction is a claim about a deck;
 *   an absent file is a fact about the lab, and drawing the first for the
 *   second would be a false sentence.
 * - **No baseline.** There is no measured number for how many of a role a
 *   Limited deck of this format should hold, so none is printed. The panel's
 *   rule is `ManaBasePanel`'s: a number appears with the inputs it came from.
 * - **Its inputs travel with it.** The roles are a model's reading of each
 *   card's rules text, so the line names the model and how many deck cards it
 *   read, rather than presenting the counts as rules facts.
 */
import { createElement } from 'react';
import type { ReactElement } from 'react';
import type { CardRole, PrintedCardRoles } from '@mtg/draft-export';
import { printedCardRolesOf } from '@mtg/draft-export';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import { plural } from '../../copy';

export const ROLE_COUNTS_LABEL = 'Card roles';

const ROLE_NAMES: Readonly<Record<CardRole, string>> = {
  interaction: 'Interaction',
  draw: 'Card draw',
  fixing: 'Mana fixing',
};

export interface RoleCount {
  readonly role: CardRole;
  readonly cards: number;
}

/** One count per role in the file's vocabulary, in that order, over these printings. */
export function countRoles(
  roles: PrintedCardRoles,
  printings: readonly PrintedCardCatalogEntry[],
): readonly RoleCount[] {
  const held = printings.map((printing) => printedCardRolesOf(roles, printing));
  return roles.source.vocabulary.map((role) => ({
    role,
    cards: held.filter((cardRoles) => cardRoles.includes(role)).length,
  }));
}

export function roleSourceNote(roles: PrintedCardRoles, read: number): string {
  return `Read by ${roles.source.model} from the rules text of ${plural(read, 'deck card')}; no target count is measured for this format.`;
}

export interface RoleCountsProps {
  readonly roles: PrintedCardRoles | undefined;
  /** The deck's chosen printings, basics excluded (the file labels no basic). */
  readonly printings: readonly PrintedCardCatalogEntry[];
}

export function RoleCounts(props: RoleCountsProps): ReactElement | null {
  const roles = props.roles;
  if (roles === undefined) return null;
  const counts = countRoles(roles, props.printings);
  return createElement(
    'div',
    { className: 'mtg-roles', role: 'group', 'aria-label': ROLE_COUNTS_LABEL },
    createElement(
      'ul',
      { className: 'mtg-roles__list', role: 'list' },
      ...counts.map((count) =>
        createElement(
          'li',
          { key: count.role, className: 'mtg-roles__count', 'data-role': count.role },
          createElement('span', { className: 'mtg-roles__name' }, ROLE_NAMES[count.role]),
          createElement('span', { className: 'mtg-roles__value' }, String(count.cards)),
        ),
      ),
    ),
    createElement('p', { className: 'mtg-roles__note' }, roleSourceNote(roles, props.printings.length)),
  );
}
