import { createElement as h, Fragment, useContext, useId, useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { COLORS } from '@mtg/dsl';
import { deckWinRate, rankHeadToHeadByCloseness, rankOpponentsByCloseness } from '@mtg/printed-card';
import type { PrintedConstructedDeck } from '@mtg/printed-card';
import { colorToIdentity } from '../../card/identity';
import { registryPip } from '../../card/ManaPips';
import { PrintedCardFace } from '../../card/PrintedCardFace';
import type { PrintedCardFaceProps } from '../../card/PrintedCardFace';
import { colorWord, DEFAULT_SYMBOL_SET } from '../../card/symbols';
import type { LoadedPrintedConstructedFormat } from '../../lab/printed-constructed-format';
import { CommanderPoolChoice, CommanderPools } from '../play/SourceChoice';
import { viewDeckLabel } from './PrintedPreconDeckView';
import { printedPreconFacts } from './printed-precon-facts';

type Sort = 'A–Z' | '4P' | 'H2H';
type Pip = (typeof COLORS)[number] | 'C';
type PrintedCard = PrintedCardFaceProps['card'];

interface Props {
  readonly loaded: LoadedPrintedConstructedFormat;
  readonly cards: readonly PrintedCard[];
  readonly human: PrintedConstructedDeck;
  readonly opponent: PrintedConstructedDeck | null;
  readonly inspectedId: string;
  readonly onInspect: (id: string) => void;
  readonly onSeatYou: (id: string) => void;
  readonly onSeatOpp: (id: string) => void;
  readonly onSwap: () => void;
  readonly onOpen: (id: string) => void;
  readonly actions: ReactNode;
  readonly status: ReactNode;
}

function metrics(props: Props) {
  const { human, opponent, loaded } = props;
  const { winRates, headToHead } = loaded;
  const others = loaded.format.decks.filter((deck) => deck.id !== human.id);
  const pod = winRates === undefined ? null : rankOpponentsByCloseness(human, others, winRates);
  const h2h =
    opponent === null || headToHead === undefined ? [] : rankHeadToHeadByCloseness(human, others, headToHead);
  const you = winRates === undefined ? undefined : deckWinRate(winRates, human.id)?.winRatePercent;
  const rows = loaded.format.decks.map((deck) => {
    const rate = winRates === undefined ? undefined : deckWinRate(winRates, deck.id)?.winRatePercent;
    const pair = h2h.find((entry) => entry.deck.id === deck.id);
    return {
      deck,
      rate,
      delta: rate === undefined || you === undefined ? undefined : rate - you,
      share: pair?.measured === true ? pair.mineShare : undefined,
    };
  });
  return {
    rows,
    closest:
      h2h.find((entry) => entry.measured)?.deck ??
      (pod?.kind === 'ranked' ? pod.opponents.find((entry) => entry.measured)?.deck : undefined),
  };
}

type Row = ReturnType<typeof metrics>['rows'][number];

function rosterButton(
  label: string,
  onClick: () => void,
  props: Readonly<Record<string, unknown>> = {},
): ReactElement {
  return h('button', { type: 'button', className: 'mtg-btn', onClick, ...props }, label);
}

function pip(color: Pip): ReactElement {
  return registryPip(
    color,
    color,
    color === 'C' ? 'generic' : colorToIdentity(color),
    DEFAULT_SYMBOL_SET,
    color,
  );
}

function podValue(row: Row): ReactNode {
  return row.rate === undefined
    ? '—'
    : h(
        Fragment,
        null,
        `${row.rate.toFixed(1)}%`,
        row.delta === undefined || row.delta === 0
          ? null
          : h(
              'small',
              { className: 'mtg-roster__delta' },
              `${row.delta > 0 ? '+' : ''}${row.delta.toFixed(1)}`,
            ),
      );
}

function shareValue(share: number | undefined): ReactNode {
  if (share === undefined) return '—';
  const percent = `${(share * 100).toFixed(1).replace(/\.0$/, '')}%`;
  return h(
    Fragment,
    null,
    h('span', { className: 'mtg-roster__meter', style: { '--share': percent }, 'aria-hidden': true }),
    percent,
  );
}

function seatButton(
  props: Props,
  deck: PrintedConstructedDeck,
  seat: 'You' | 'Opp',
  expanded = false,
): ReactElement {
  const selected = (seat === 'You' ? props.human : props.opponent)?.id === deck.id;
  return rosterButton(
    expanded ? `Seat ${seat}` : seat,
    () => {
      (seat === 'You' ? props.onSeatYou : props.onSeatOpp)(deck.id);
    },
    { 'aria-label': `Seat ${deck.name} as ${seat}`, 'aria-pressed': selected },
  );
}

function matchup(
  props: Props,
  selected: Row | undefined,
  closest: PrintedConstructedDeck | undefined,
): ReactElement {
  const { human, opponent, onInspect } = props;
  const seat = (label: string, deck: PrintedConstructedDeck) =>
    rosterButton(`${label}: ${deck.name}`, () => onInspect(deck.id));
  return h(
    'header',
    { className: 'mtg-roster__matchup', 'aria-label': 'Matchup' },
    h(
      'div',
      { className: 'mtg-roster__pair' },
      seat('You', human),
      opponent === null ? null : seat('Opp', opponent),
      opponent === null
        ? null
        : h(
            'span',
            { className: 'mtg-roster__number' },
            selected?.share !== undefined
              ? h(Fragment, null, 'H2H ', shareValue(selected.share))
              : selected?.delta !== undefined
                ? h(Fragment, null, '4P ', podValue(selected))
                : 'H2H —',
          ),
    ),
    h(
      'div',
      { className: 'mtg-roster__actions' },
      opponent === null ? null : rosterButton('⇄', props.onSwap, { 'aria-label': 'Swap decks' }),
      opponent === null || closest === undefined
        ? null
        : rosterButton(
            'Closest',
            () => {
              props.onSeatOpp(closest.id);
              onInspect(closest.id);
            },
            { disabled: closest.id === opponent.id },
          ),
      props.actions,
    ),
    props.status,
  );
}

function rosterDecks(props: Props) {
  const { format, printings, rarities } = props.loaded;
  const cards = new Map(props.cards.map((card) => [card.physicalId, card]));
  return new Map(
    format.decks.map((deck) => {
      const facts = printedPreconFacts(
        { ...deck, cards: [...deck.commanders, ...deck.cards] },
        printings,
        rarities,
      );
      const commanders = deck.commanders.flatMap((slot) => {
        const card = cards.get(slot.physicalId);
        return card === undefined ? [] : [card];
      });
      const colors = COLORS.filter((color) =>
        deck.commanders.some((slot) => printings.get(slot.physicalId)?.colorIdentity.includes(color)),
      );
      return [deck.id, { facts, commanders, colors }] as const;
    }),
  );
}

type DeckDetails = ReturnType<typeof rosterDecks> extends Map<string, infer Details> ? Details : never;

function inspector(props: Props, row: Row, details: DeckDetails, expanded: boolean): ReactElement {
  const { deck } = row;
  const { creatures, spells, lands } = details.facts;
  return h(
    'section',
    {
      className: expanded ? 'mtg-roster__expanded' : 'mtg-roster__inspector',
      'aria-label': `Inspecting ${deck.name}`,
    },
    rosterButton(viewDeckLabel(deck), () => props.onOpen(deck.id)),
    h(
      'small',
      null,
      `${String(creatures)} creatures · ${String(spells - creatures)} spells · ${String(lands)} lands`,
    ),
    details.commanders.map((card) =>
      h(PrintedCardFace, { key: card.physicalId, card, size: 'full', deferArt: true }),
    ),
    expanded
      ? h(
          'div',
          { className: 'mtg-roster__number' },
          '4P ',
          podValue(row),
          props.opponent === null ? null : h(Fragment, null, ' · H2H ', shareValue(row.share)),
        )
      : null,
    expanded
      ? h(
          'div',
          { className: 'mtg-roster__actions' },
          seatButton(props, deck, 'You', true),
          props.opponent === null ? null : seatButton(props, deck, 'Opp', true),
        )
      : null,
  );
}

function rosterRow(
  props: Props,
  row: Row,
  details: DeckDetails,
  inspected: boolean,
  toggle: () => void,
): ReactElement {
  const { deck } = row;
  const single = props.opponent === null;
  return h(
    Fragment,
    { key: deck.id },
    h(
      'tr',
      {
        'data-inspected': inspected,
        'data-you': props.human.id === deck.id,
        'data-opp': props.opponent?.id === deck.id,
        onClick: toggle,
      },
      h(
        'td',
        null,
        h(
          'button',
          { type: 'button', className: 'mtg-roster__inspect', 'aria-expanded': inspected },
          h('strong', null, deck.name),
          h('small', null, deck.commanders.map((slot) => slot.name).join(' / ')),
        ),
      ),
      h(
        'td',
        { className: 'mtg-roster__set' },
        [...new Set(details.commanders.map((card) => card.setCode))].join('/') || '—',
      ),
      h(
        'td',
        { className: 'mtg-roster__identity' },
        details.colors.length === 0 ? pip('C') : details.colors.map(pip),
      ),
      h('td', { className: 'mtg-roster__number' }, podValue(row)),
      single ? null : h('td', { className: 'mtg-roster__number' }, shareValue(row.share)),
      h(
        'td',
        { className: 'mtg-roster__seats', onClick: (event) => event.stopPropagation() },
        seatButton(props, deck, 'You'),
        single ? null : seatButton(props, deck, 'Opp'),
      ),
    ),
    inspected
      ? h(
          'tr',
          { className: 'mtg-roster__detail-row' },
          h('td', { colSpan: single ? 5 : 6 }, inspector(props, row, details, true)),
        )
      : null,
  );
}

function compareRows(sort: Sort, a: Row, b: Row): number {
  const distance = (row: Row) =>
    sort === 'H2H'
      ? row.share === undefined
        ? Infinity
        : Math.abs(row.share - 0.5)
      : Math.abs(row.delta ?? Infinity);
  const order = sort === 'A–Z' ? 0 : distance(a) - distance(b);
  return order || a.deck.name.localeCompare(b.deck.name, 'en');
}

export function CommanderRoster(props: Props): ReactElement {
  const [sort, setSort] = useState<Sort>(props.opponent === null ? 'A–Z' : 'H2H');
  const [colors, setColors] = useState<readonly Pip[]>([]);
  const [query, setQuery] = useState('');
  const [note, setNote] = useState(false);
  const noteId = useId();
  const pool = useContext(CommanderPoolChoice);
  const details = useMemo(() => rosterDecks(props), [props.loaded, props.cards]);
  const { rows, closest } = metrics(props);
  const inspected = rows.find((row) => row.deck.id === props.inspectedId);
  const shown = rows
    .filter(({ deck }) => {
      const identity = details.get(deck.id)!.colors;
      const search = [deck.name, ...deck.commanders.map((slot) => slot.name)].join(' ').toLowerCase();
      return (
        search.includes(query.trim().toLowerCase()) &&
        colors.every((color) => (color === 'C' ? identity.length === 0 : identity.includes(color)))
      );
    })
    .sort((a, b) => compareRows(sort, a, b));
  const sortButton = (value: Sort, text: string = value) =>
    rosterButton(text, () => setSort(value), { 'aria-pressed': sort === value, key: value });
  return h(
    'section',
    { className: 'mtg-roster', 'aria-label': 'Commander roster' },
    h(
      'div',
      { className: 'mtg-roster__filters' },
      pool === null ? null : h(CommanderPools, pool),
      h(
        'div',
        { className: 'mtg-roster__colors', role: 'group', 'aria-label': 'Color identity' },
        [...COLORS, 'C' as const].map((color) =>
          h(
            'button',
            {
              key: color,
              type: 'button',
              className: 'mtg-btn',
              'aria-pressed': colors.includes(color),
              'aria-label': color === 'C' ? 'Colorless' : colorWord(color),
              onClick: () =>
                setColors(
                  colors.includes(color) ? colors.filter((other) => other !== color) : [...colors, color],
                ),
            },
            pip(color),
          ),
        ),
      ),
      h('input', {
        className: 'mtg-roster__search',
        type: 'search',
        'aria-label': 'Filter decks',
        placeholder: 'Filter decks',
        value: query,
        onChange: (event: { target: { value: string } }) => setQuery(event.target.value),
      }),
      h(
        'div',
        { className: 'mtg-roster__sort', role: 'group', 'aria-label': 'Sort decks' },
        (props.opponent === null ? (['4P', 'A–Z'] as const) : (['H2H', '4P', 'A–Z'] as const)).map((value) =>
          sortButton(value),
        ),
      ),
      rosterButton('?', () => setNote(!note), {
        'aria-label': 'Metric sources',
        'aria-expanded': note,
        'aria-controls': noteId,
      }),
    ),
    h(
      'p',
      { id: noteId, hidden: !note, className: 'mtg-roster__note' },
      props.opponent === null
        ? '4P: Playgroup.gg four-player pod win rate.'
        : '4P: Playgroup.gg four-player pod win rate. H2H: your win share in 40-game Forge 1v1 simulations.',
    ),
    h(
      'div',
      { className: 'mtg-roster__main' },
      h(
        'div',
        { className: 'mtg-roster__list' },
        h(
          'table',
          { 'aria-label': 'Commander decks' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', { scope: 'col' }, sortButton('A–Z', 'Deck / Commander')),
              h('th', { scope: 'col', className: 'mtg-roster__set' }, 'Set'),
              h('th', { scope: 'col', className: 'mtg-roster__identity' }, 'ID'),
              h('th', { scope: 'col', className: 'mtg-roster__number' }, sortButton('4P')),
              props.opponent === null
                ? null
                : h('th', { scope: 'col', className: 'mtg-roster__number' }, sortButton('H2H')),
              h('th', { scope: 'col', className: 'mtg-roster__seats' }, 'Seat'),
            ),
          ),
          h(
            'tbody',
            null,
            shown.map((row) =>
              rosterRow(props, row, details.get(row.deck.id)!, inspected === row, () =>
                props.onInspect(inspected === row ? '' : row.deck.id),
              ),
            ),
          ),
        ),
        shown.length === 0
          ? h('p', { className: 'mtg-roster__note', role: 'status' }, 'No matching decks')
          : null,
      ),
      inspector(
        props,
        inspected ?? rows.find((row) => row.deck.id === props.human.id)!,
        details.get(inspected?.deck.id ?? props.human.id)!,
        false,
      ),
    ),
    matchup(
      props,
      rows.find((row) => row.deck.id === props.opponent?.id),
      closest,
    ),
  );
}
