import { createElement } from 'react';
import { z } from 'zod';
import { CardSchema } from '@mtg/dsl';
import { simpleAgent } from '@mtg/kernel';
import { artResolver, readArtManifest } from './lab/art-manifest';
import { mount } from './mount';
import { LiveGame } from './routes/play/LiveGame';
import { GlobalStyles } from './styles/index';
import { ROUTE_SCOPE_ATTRIBUTE, SUB_SCOPE_ATTRIBUTE } from './styles/tokens';

const Deck = z.object({
  id: z.string(),
  name: z.string(),
  commander: CardSchema,
  alternativeCommanders: z.array(CardSchema),
  cards: z.array(CardSchema),
});
type Deck = z.infer<typeof Deck>;

/** The deck as the kernel seats it: one commander, the chosen one, and its 99. */
function seated(deck: Deck, commanderId: string | null) {
  const commander =
    [deck.commander, ...deck.alternativeCommanders].find((card) => card.id === commanderId) ?? deck.commander;
  return { name: deck.name, commander, cards: deck.cards };
}

try {
  const location = (globalThis as { readonly location?: { readonly search: string } }).location;
  const query = new URLSearchParams(location?.search);
  const response = await fetch('/commander-table.json');
  if (!response.ok) throw new Error(`Table request failed (${String(response.status)})`);
  const [first, second] = z.tuple([Deck, Deck]).parse(await response.json());
  const artResponse = await fetch('/commander-art.json');
  const art =
    artResponse.ok && artResponse.headers.get('content-type')?.includes('application/json')
      ? readArtManifest(await artResponse.json(), '/commander-art.json')
      : null;
  if (art !== null && !art.ok) console.warn(art.message);
  const chosen = query.get('deck') ?? first.id;
  if (chosen !== first.id && chosen !== second.id) throw new Error(`Unknown deck: ${chosen}`);
  const [mine, theirs] = chosen === first.id ? [first, second] : [second, first];
  const you = seated(mine, query.get('commander'));
  const opponent = seated(theirs, null);
  const links = createElement(
    'nav',
    { className: 'mtg-playhead', 'aria-label': 'Choose your commander' },
    createElement('strong', { className: 'mtg-playhead__name' }, 'Local Commander'),
    createElement('span', { className: 'mtg-playhead__kind' }, 'Rule 0 · vs. bot'),
    ...[first, second].flatMap((deck) =>
      [deck.commander, ...deck.alternativeCommanders].map((commander) =>
        createElement(
          'a',
          {
            key: commander.id,
            href:
              commander === deck.commander
                ? `?deck=${deck.id}`
                : `?deck=${deck.id}&commander=${encodeURIComponent(commander.id)}`,
            'aria-current': deck.id === chosen && commander.id === you.commander.id ? 'page' : undefined,
          },
          commander.name,
        ),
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
            artFor: art?.ok === true ? artResolver(art.manifest) : null,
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
