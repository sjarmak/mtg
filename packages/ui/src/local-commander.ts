import { createElement } from 'react';
import { z } from 'zod';
import { CardSchema } from '@mtg/dsl';
import { simpleAgent } from '@mtg/kernel';
import { mount } from './mount';
import { LiveGame } from './routes/play/LiveGame';
import { GlobalStyles } from './styles/index';
import { ROUTE_SCOPE_ATTRIBUTE, SUB_SCOPE_ATTRIBUTE } from './styles/tokens';

const Deck = z.object({
  id: z.string(),
  name: z.string(),
  commander: CardSchema,
  cards: z.array(CardSchema),
});

try {
  const location = (globalThis as { readonly location?: { readonly search: string } }).location;
  const query = new URLSearchParams(location?.search);
  const response = await fetch('/commander-table.json');
  if (!response.ok) throw new Error(`Table request failed (${String(response.status)})`);
  const [first, second] = z.tuple([Deck, Deck]).parse(await response.json());
  const chosen = query.get('deck') ?? first.id;
  if (chosen !== first.id && chosen !== second.id) throw new Error(`Unknown deck: ${chosen}`);
  const [you, opponent] = chosen === first.id ? [first, second] : [second, first];
  const links = createElement(
    'nav',
    { className: 'mtg-playhead', 'aria-label': 'Choose your commander' },
    createElement('strong', { className: 'mtg-playhead__name' }, 'Local Commander'),
    createElement('span', { className: 'mtg-playhead__kind' }, 'Rule 0 · vs. bot'),
    ...[first, second].map((deck) =>
      createElement(
        'a',
        {
          key: deck.id,
          href: `?deck=${deck.id}`,
          'aria-current': deck.id === chosen ? 'page' : undefined,
        },
        deck.name,
      ),
    ),
  );
  mount(
    'root',
    createElement(
      'div',
      {
        className: 'mtg-shell',
        [ROUTE_SCOPE_ATTRIBUTE]: 'play',
        [SUB_SCOPE_ATTRIBUTE]: 'decks',
      },
      createElement(GlobalStyles),
      createElement(
        'main',
        { className: 'mtg-shell__main' },
        createElement(
          'div',
          { className: 'mtg-play-route' },
          links,
          createElement(LiveGame, {
            report: null,
            config: {
              setup: { seed: query.get('seed') ?? 'local-commander', decks: [you, opponent] },
              seats: [
                { kind: 'human', name: 'You' },
                { kind: 'bot', agent: simpleAgent(opponent.name) },
              ],
              names: ['You', opponent.name],
              viewer: 0,
            },
          }),
        ),
      ),
    ),
  );
} catch (cause: unknown) {
  mount(
    'root',
    createElement('p', { role: 'alert' }, cause instanceof Error ? cause.message : String(cause)),
  );
}
