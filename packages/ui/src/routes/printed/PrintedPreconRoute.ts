import { createElement as h, Fragment, useLayoutEffect, useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { DeckRef, GameBackend, SessionSpec } from '@mtg/engine';
import { checkCommanderDeck, checkStandardDeck } from '@mtg/printed-card';
import type { CommanderDeckVerdict, PrintedConstructedDeck, StandardDeckVerdict } from '@mtg/printed-card';
import type { UiRoute } from '../../app/router';
import type { LoadedPrintedConstructedFormat } from '../../lab/printed-constructed-format';
import { BackendGame } from '../play/BackendGame';
import { ObservedSeat, OBSERVED_SUBMIT_DECK_LABEL } from '../play/ObservedSeat';
import type { ObservedSeatLink } from '../play/ObservedSeat';
import { newSeed } from '../play/seed';
import { PrintedCardsGallery } from './PrintedCardsGallery';
import { CommanderRoster } from './CommanderRoster';
import { printedPlayPage } from './page';
import type { PrintedPage } from './page';
import { preconDeckRef, preconMatchRules, preparePreconMatch } from './precon-match';
import { PrintedPreconDeckView, viewDeckLabel } from './PrintedPreconDeckView';
import { deckScreen } from '../deck/deck-screen';
import type { PreconLanPlay } from './lan-precon';
import { FORGE_LOADING_MESSAGE } from '../../net/gateway-readiness';
import type { GatewayReadiness } from '../../net/gateway-readiness';
import { printedPlayAvailabilityCopy } from './play-availability-copy';
import { PLAY_DECKS_LABEL } from '../play/PlayChooser';
import { playSection } from '../play/PlayLanding';
import { PrintedPreconPicker } from './PrintedPreconPicker';
import { deckSelect } from '../play/DeckMatchSetup';
import { BotChoice } from '../play/opponent';
import { printedPreconFacts } from './printed-precon-facts';
import { momirFormatCopy } from './momir-format-copy';
import { everyPresentationNote, useEveryPresentation } from './every-presentation';
import type { PrintedCardPresentation } from '@mtg/printed-card';
import { PRECON_PLAY_LABEL } from '../play/PreconPicker';
import type { Card } from '@mtg/dsl';
import { NATIVE_CONSTRUCTED_FORMATS, validateNativeConstructedDeck } from '../../lab/native-constructed';
import type { NativeConstructedDeckSelection } from '../../lab/native-constructed';
import { NativeConstructedEditor } from './NativeConstructedEditor';
import {
  NATIVE_MATCH_PARAM,
  listNativeMatches,
  readNativeSavedDecks,
  saveNativeDeck,
  unreadableShelf,
} from './native-saved-decks';

export interface NativeConstructedLaunch {
  readonly formatId: string;
  readonly parityVerified: boolean;
  readonly availableDeckIds: readonly string[];
  readonly cards?: ReadonlyMap<string, Card>;
  readonly onPlay: (
    deckIds: readonly [NativeConstructedDeckSelection, NativeConstructedDeckSelection],
  ) => void;
}

interface Props {
  readonly loaded: LoadedPrintedConstructedFormat;
  readonly title: string;
  readonly sourceCode: string | undefined;
  readonly page: PrintedPage;
  readonly route: UiRoute;
  readonly onSetParams: (params: Readonly<Record<string, string>>) => void;
  readonly backend?: GameBackend;
  /**
   * Told when a match takes the page and when it gives it back.
   *
   * `mtg-a982g.5`. The Commander section draws this route as the bot column of
   * the landing (`../play/PlayLanding.ts`), and the landing's furniture -- the
   * set's name, the chips, the two cells -- does not belong over a board. The
   * table is state here rather than a hash param, so nothing above it can read
   * it off the route; this is how it is said.
   */
  readonly onPlayingChange?: (playing: boolean) => void;
  /** The seat at a Forge table over the network the hash names, when it names one. */
  readonly observed?: ObservedSeatLink;
  /** Hands the chosen deck to that table; the play button then submits instead of seating a bot. */
  readonly onSubmitDeck?: (deck: DeckRef) => void;
  /**
   * The second press: a Forge table two people reach over the network.
   *
   * `mtg-r9vgk`. It is a value the lab builds rather than a section this route
   * mounts (`./lan-precon.ts`), because what it needs -- the address, the
   * format the lab advertises, and whether its Forge serves it -- are the lab's
   * facts and not this format's. Absent on every host that cannot seat one, and
   * the button is then not drawn at all.
   */
  readonly lanPlay?: PreconLanPlay;
  readonly gatewayReadiness?: GatewayReadiness;
  readonly nativeConstructed?: NativeConstructedLaunch;
}

const printedCardsOf = (
  catalogs: LoadedPrintedConstructedFormat['catalogs'],
  rarities: LoadedPrintedConstructedFormat['rarities'],
) =>
  catalogs.flatMap((source) =>
    source.catalog.cards.map((card) => ({
      ...card,
      setCode: source.code,
      ...(rarities[card.physicalId] === undefined ? {} : { rarity: rarities[card.physicalId] }),
    })),
  );

/**
 * The way out of an opened Commander deck.
 *
 * `mtg-r9vgk`. `../deck/deck-screen.ts` says `All decks` by default, which is
 * the shelf the deck library and the Constructed builder came from; this route
 * came from the Commander section's picker, and the button has to name it.
 * Exported so the test reads one spelling rather than a second copy of it.
 */
export const PRECON_BACK_LABEL = 'Back to Commander decks';
export const CONSTRUCTED_BACK_LABEL = 'Back to Constructed decks';

/** The route parameter naming the deck you play, and the one across the table. */
export const PRECON_DECK_PARAM = 'deck';
export const PRECON_OPPONENT_PARAM = 'against';

function identityLabel(identity: readonly string[]): string {
  return identity.length === 0 ? 'colorless' : identity.join('');
}

function commanderNames(deck: PrintedConstructedDeck): string {
  return deck.commanders.map((slot) => slot.name).join(' and ');
}

type DeckVerdict = CommanderDeckVerdict | StandardDeckVerdict;

function deckFacts(deck: PrintedConstructedDeck, verdict: DeckVerdict, commander: boolean): ReactElement {
  return h(
    'li',
    { key: deck.id },
    h('strong', null, deck.name),
    h(
      'p',
      { className: 'mtg-fact__value' },
      commander && 'colorIdentity' in verdict
        ? `${commanderNames(deck)} · ${identityLabel(verdict.colorIdentity)} · ${String(verdict.cards)} cards`
        : `${String(verdict.cards)} cards`,
    ),
    verdict.legal
      ? null
      : h(
          'ul',
          { role: 'alert' },
          verdict.findings.map((finding, index) => h('li', { key: index }, finding.detail)),
        ),
  );
}

/**
 * Every finding against the decks at the table, or nothing at all.
 *
 * `mtg-r9vgk`. A legal deck says nothing here: the play page's band names the
 * refusal in one sentence and this is the detail behind it, so a table with
 * nothing wrong draws no row rather than a row saying so.
 */
function seatedFindings(
  seated: readonly PrintedConstructedDeck[],
  verdicts: ReadonlyMap<string, DeckVerdict>,
): ReactElement | null {
  const rows = [...new Map(seated.map((deck) => [deck.id, deck])).values()].flatMap((deck) =>
    verdicts
      .get(deck.id)!
      .findings.map((finding, index) =>
        h('li', { key: `${deck.id}/${String(index)}` }, `${deck.name}: ${finding.detail}`),
      ),
  );
  return rows.length === 0 ? null : h('ul', { role: 'alert' }, rows);
}

const NO_PRESENTATIONS: readonly PrintedCardPresentation[] = [];

/** The page, or the seat at a table over the network with the page as its deck chooser. */
export function PrintedPreconRoute(props: Props): ReactElement {
  const { observed, ...page } = props;
  if (observed === undefined || !printedPlayPage(props.page)) return h(PreconPage, page);
  const { catalogs, format, rarities, presentationSource, tokens } = props.loaded;
  return h(ObservedSeat, {
    key: observed.token,
    base: observed.base,
    token: observed.token,
    printedCards: [...printedCardsOf(catalogs, rarities), ...tokens],
    presentationSource,
    rules: preconMatchRules(format),
    builder: (_seating, submitDeck) => h(PreconPage, { ...page, onSubmitDeck: submitDeck }),
    onLeave: () => props.onSetParams({ table: '' }),
  });
}

function PreconPage(props: Props): ReactElement {
  const { availability, catalogs, format, presentationSource, printings, rarities, tokens } = props.loaded;
  const [table, setTable] = useState<SessionSpec | null>(null);
  const [playError, setPlayError] = useState<string | null>(null);
  const [shelf, setShelf] = useState(() => readNativeSavedDecks(format.id));
  const savedDecks = shelf ?? [];
  const [editing, setEditing] = useState<string | null>(null);
  // Which deck is open for reading, or none. `mtg-r9vgk`: transient, for the
  // reason `../deck/PreconDeckScreen.ts` keeps its selection transient -- a
  // reload that reopened a card list nobody asked for is a page that did not
  // come back where it was left.
  const [openDeckId, setOpenDeck] = useState<string | null>(null);
  const [inspectedId, setInspected] = useState('');
  const { onPlayingChange } = props;
  // An open deck takes the page the way a table does. The landing's set name,
  // source chips and opponent cells stayed drawn under an open deck, and on a
  // phone they left its frame a sliver under the bottom bar with the list out
  // of reach; the deck screen's own back button is the way out of both. Read
  // off state in an effect rather than told from each handler, so a deck id
  // the format does not have and a route that unmounts with a deck open (a tab
  // switch) both give the landing its furniture back. A layout effect, so the
  // landing never paints one frame of furniture over a table.
  const takesPage =
    table !== null || (openDeckId !== null && format.decks.some((deck) => deck.id === openDeckId));
  useLayoutEffect(() => {
    onPlayingChange?.(takesPage);
  }, [onPlayingChange, takesPage]);
  useLayoutEffect(() => () => onPlayingChange?.(false), [onPlayingChange]);
  const commanderTable = format.rules.variant === 'commander';
  const momirTable = format.rules.variant === 'momir';
  const verdicts = useMemo(() => {
    const check = commanderTable ? checkCommanderDeck : checkStandardDeck;
    return new Map(format.decks.map((deck) => [deck.id, check(deck, printings)]));
  }, [commanderTable, format, printings]);
  const facts = useMemo(
    () =>
      commanderTable || momirTable
        ? null
        : new Map(format.decks.map((deck) => [deck.id, printedPreconFacts(deck, printings, rarities)])),
    [commanderTable, momirTable, format, printings, rarities],
  );
  const printedCards = useMemo(() => printedCardsOf(catalogs, rarities), [catalogs, rarities]);
  const gallery = useEveryPresentation(props.page === 'gallery' ? presentationSource : undefined);
  const presentations = gallery.status === 'ready' ? gallery.cards : NO_PRESENTATIONS;
  const presentedCards = useMemo(() => [...printedCards, ...presentations], [printedCards, presentations]);
  const presentedRarities = useMemo(
    () => ({
      ...rarities,
      ...Object.fromEntries(presentations.map((card) => [card.physicalId, card.rarity])),
    }),
    [presentations, rarities],
  );
  if (props.page === 'gallery') {
    const galleryNote = everyPresentationNote(gallery);
    return h(PrintedCardsGallery, {
      cards: presentedCards.filter(
        (card) => props.sourceCode === undefined || card.setCode === props.sourceCode,
      ),
      rarities: presentedRarities,
      title: props.title,
      description: [
        'Printed source cards',
        'Preconstructed decks name which cards are played',
        availability.play.reason,
        ...(galleryNote === null ? [] : [galleryNote]),
      ].join(' · '),
      route: props.route,
      onSetParams: props.onSetParams,
    });
  }
  if (props.page === 'draft') {
    return h(
      'section',
      null,
      h('h1', null, `${format.name} draft`),
      h('p', { role: 'status' }, 'Draft is not available for this printed format.'),
    );
  }
  const requestedSaved = (param: string) => {
    const id = props.route.params[param];
    return props.page === 'constructed' &&
      NATIVE_CONSTRUCTED_FORMATS.has(format.id) &&
      props.onSubmitDeck === undefined &&
      id?.startsWith('saved/')
      ? id
      : undefined;
  };
  const nativeOnly =
    props.page === 'constructed' &&
    props.route.mode === 'play' &&
    props.route.sub === 'constructed' &&
    NATIVE_CONSTRUCTED_FORMATS.has(format.id) &&
    props.onSubmitDeck === undefined &&
    props.nativeConstructed?.formatId === format.id &&
    props.nativeConstructed.parityVerified;
  const compiledDecks = nativeOnly
    ? format.decks.filter((deck) => props.nativeConstructed!.availableDeckIds.includes(deck.id))
    : [];
  const defaultDecks = compiledDecks.length > 0 ? compiledDecks : format.decks;
  const deckOf = (param: string, fallback: number): PrintedConstructedDeck | undefined => {
    const id = props.route.params[param];
    return id === undefined || requestedSaved(param) !== undefined
      ? (defaultDecks[fallback] ?? defaultDecks[0])
      : format.decks.find((deck) => deck.id === id);
  };
  const human = deckOf(PRECON_DECK_PARAM, 0);
  const opponent = deckOf(PRECON_OPPONENT_PARAM, 1);
  if (human === undefined || opponent === undefined) {
    return h(
      'section',
      null,
      h('h1', null, format.name),
      format.decks.length === 0
        ? h('p', { role: 'status' }, 'This format ships no decks.')
        : h('p', { role: 'alert' }, 'This link names an unknown preset deck.'),
      format.decks.length === 0
        ? null
        : h(
            'button',
            {
              type: 'button',
              className: 'mtg-btn',
              onClick: () =>
                props.onSetParams({
                  ...(human === undefined ? { [PRECON_DECK_PARAM]: '' } : {}),
                  ...(opponent === undefined ? { [PRECON_OPPONENT_PARAM]: '' } : {}),
                }),
            },
            'Choose decks',
          ),
    );
  }
  if (table !== null && props.backend !== undefined) {
    const newMatch = (): void => {
      setTable(
        preparePreconMatch(
          format,
          { human, opponent },
          { seed: newSeed(`${format.id}/match`), humanSeat: 0 },
        ),
      );
    };
    return h(BackendGame, {
      key: table.seed,
      backend: props.backend,
      table,
      printedCards: [...printedCards, ...tokens],
      presentationSource,
      onNewGame: newMatch,
      onClose: () => {
        setTable(null);
      },
      onOpenFailure: (message) => {
        setPlayError(message);
        setTable(null);
      },
    });
  }
  const submit = props.onSubmitDeck;
  const illegal = (submit === undefined ? [human, opponent] : [human]).filter(
    (deck) => !verdicts.get(deck.id)!.legal,
  );
  const qualified =
    props.page === 'constructed' &&
    props.route.mode === 'play' &&
    props.route.sub === 'constructed' &&
    NATIVE_CONSTRUCTED_FORMATS.has(format.id) &&
    submit === undefined &&
    props.nativeConstructed?.formatId === format.id &&
    props.nativeConstructed.parityVerified
      ? props.nativeConstructed
      : undefined;
  const cards = qualified?.cards;
  const yourRequest = requestedSaved(PRECON_DECK_PARAM);
  const theirRequest = requestedSaved(PRECON_OPPONENT_PARAM);
  const yourSaved = cards === undefined ? undefined : savedDecks.find(({ id }) => id === yourRequest);
  const theirSaved = cards === undefined ? undefined : savedDecks.find(({ id }) => id === theirRequest);
  const yourId = yourRequest ?? human.id;
  const theirId = theirRequest ?? opponent.id;
  const hasSavedSelection = yourRequest !== undefined || theirRequest !== undefined;
  const savedOptions =
    cards === undefined ? [] : savedDecks.map(({ id, deck }) => ({ id, name: `${deck.name} (saved)` }));
  for (const id of new Set([yourRequest, theirRequest])) {
    if (id !== undefined && !savedOptions.some((option) => option.id === id))
      savedOptions.push({ id, name: 'Unavailable saved deck' });
  }
  const unavailableDeckIds = nativeOnly
    ? new Set(format.decks.filter((deck) => !compiledDecks.includes(deck)).map((deck) => deck.id))
    : undefined;
  const matchupDecks = [
    ...format.decks.map((deck) =>
      unavailableDeckIds === undefined || !unavailableDeckIds.has(deck.id)
        ? deck
        : { ...deck, name: `${deck.name} (not on DSL yet)`, disabled: true },
    ),
    ...savedOptions,
  ];
  const native =
    qualified !== undefined &&
    (yourSaved !== undefined || qualified.availableDeckIds.includes(human.id)) &&
    (theirSaved !== undefined || qualified.availableDeckIds.includes(opponent.id))
      ? qualified
      : undefined;
  const savedRefusal =
    (yourRequest !== undefined && yourSaved === undefined) ||
    (theirRequest !== undefined && theirSaved === undefined)
      ? shelf === null
        ? unreadableShelf(format.id)
        : `A selected saved ${format.id.toUpperCase()} deck is unavailable. Choose another deck.`
      : hasSavedSelection &&
          (native === undefined ||
            cards === undefined ||
            [yourSaved, theirSaved].some(
              (row) => row !== undefined && !validateNativeConstructedDeck(cards, format.id, row.deck).ok,
            ))
        ? 'Choose legal decks available for native play.'
        : null;
  const sharedPlayRefusal =
    submit === undefined && availability.play.status === 'unavailable'
      ? availability.play.reason
      : illegal.length > 0
        ? `${illegal.map((deck) => deck.name).join(' and ')} ${illegal.length === 1 ? 'is' : 'are'} not a legal ${commanderTable ? 'Commander' : 'constructed'} deck.`
        : submit === undefined && props.backend === undefined
          ? 'No Forge backend is connected.'
          : null;
  const playRefusal =
    savedRefusal ??
    (native !== undefined && (hasSavedSelection || illegal.length === 0)
      ? null
      : nativeOnly && native === undefined
        ? 'This deck is not compiled for the DSL kernel yet. Choose another deck.'
        : (sharedPlayRefusal ??
          (submit === undefined && props.gatewayReadiness?.status === 'loading'
            ? FORGE_LOADING_MESSAGE
            : null)));
  const playEnabled = playRefusal === null;
  const playAvailabilityCopy = printedPlayAvailabilityCopy(availability.play);
  const playLabel =
    submit !== undefined
      ? OBSERVED_SUBMIT_DECK_LABEL
      : native !== undefined
        ? PRECON_PLAY_LABEL
        : nativeOnly
          ? 'DSL play unavailable'
          : availability.play.status === 'supported'
            ? 'Play Forge match'
            : availability.play.status === 'experimental'
              ? 'Try experimental Forge match'
              : 'Forge play unavailable';
  const play = (): void => {
    if (!playEnabled) {
      setPlayError(playRefusal ?? availability.play.reason);
      return;
    }
    try {
      setPlayError(null);
      if (submit !== undefined) submit(preconDeckRef(human));
      else if (native !== undefined)
        native.onPlay([yourSaved?.deck ?? human.id, theirSaved?.deck ?? opponent.id]);
      else
        setTable(
          preparePreconMatch(
            format,
            { human, opponent },
            { seed: newSeed(`${format.id}/match`), humanSeat: 0 },
          ),
        );
    } catch (cause) {
      setPlayError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const choose = (param: string) => (value: string) =>
    props.onSetParams({ [param]: value, ...(cards === undefined ? {} : { [NATIVE_MATCH_PARAM]: '' }) });
  const lan = props.lanPlay;
  const lanEnabled = lan !== undefined && lan.refusal === null && sharedPlayRefusal === null;
  const lanPlay =
    submit === undefined && lan !== undefined && !hasSavedSelection
      ? h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            key: 'lan',
            'aria-label': lan.label,
            ...(commanderTable ? {} : { 'data-variant': 'primary' }),
            disabled: !lanEnabled,
            onClick: () => {
              setPlayError(null);
              void lan.onPress(human.id, preconDeckRef(opponent)).then((message) => {
                if (message !== null) setPlayError(message);
              });
            },
          },
          commanderTable ? 'LAN' : lan.label,
        )
      : null;
  // Drawn in the Forge refusal's own channel, so the reason why a dark button
  // is dark keeps its one place on the band.
  const lanRefusal = lanPlay === null || lan === undefined ? null : lan.refusal;
  /**
   * Who sits where, and the button that seats them.
   *
   * `mtg-r9vgk`. It is a value rather than an expression in the tree because the
   * open deck draws it too: the playtester asked that reading a deck not cost the way
   * back to starting a match with it ("a back button of some kind that doesnt
   * require you to click away from the tab and back to the commander tab"), and
   * that the two opponent cells above "resolve to the play forge match or play
   * over network options for that selected deck". Both are the same answer --
   * the band that chooses an opponent and seats the table travels with the deck
   * into its own screen, so the screen is a place to play from and not only a
   * place to read.
   */
  const playButton = h(
    'button',
    {
      key: 'play',
      'aria-label': playLabel,
      type: 'button',
      className: 'mtg-btn',
      'data-variant': 'primary',
      disabled: !playEnabled,
      onClick: play,
    },
    commanderTable && submit === undefined ? 'Play' : playLabel,
  );
  const status: readonly ReactNode[] = [
    nativeOnly ||
    native !== undefined ||
    availability.play.status === 'unavailable' ||
    (commanderTable && availability.play.status !== 'experimental')
      ? null
      : h('span', { key: 'copy' }, playAvailabilityCopy),
    playRefusal === null ? null : h('span', { key: 'refusal' }, playRefusal),
    playRefusal === FORGE_LOADING_MESSAGE && props.gatewayReadiness?.status === 'loading'
      ? h(
          'button',
          { key: 'retry', type: 'button', className: 'mtg-btn', onClick: props.gatewayReadiness.retry },
          'Retry',
        )
      : null,
    lanRefusal === null ? null : h('span', { key: 'lan-refusal' }, lanRefusal),
    playError === null ? null : h('span', { key: 'error', role: 'alert' }, playError),
  ];
  const controls: readonly ReactNode[] = [
    submit === undefined && !commanderTable && !nativeOnly && native === undefined
      ? h(BotChoice, { key: 'bot', engine: 'forge' })
      : null,
    playButton,
    lanPlay,
    ...status,
  ];
  if (editing !== null && cards !== undefined) {
    return h(NativeConstructedEditor, {
      key: editing,
      cards,
      formatId: format.id,
      initial: savedDecks.find(({ id }) => id === editing)?.deck,
      onCancel: () => setEditing(null),
      onSave: (deck) => {
        const id = editing === '' ? newSeed('saved') : editing;
        const next = saveNativeDeck(format.id, { id, deck });
        if (typeof next === 'string') return next;
        setShelf(next);
        setEditing(null);
        if (editing === '') choose(PRECON_DECK_PARAM)(id);
        return null;
      },
    });
  }
  const viewButton = (deck: PrintedConstructedDeck): ReactElement =>
    h(
      'button',
      { key: 'view', type: 'button', className: 'mtg-btn', onClick: () => setOpenDeck(deck.id) },
      viewDeckLabel(deck),
    );
  const playBand = (extra: readonly ReactNode[]): ReactElement =>
    !printedPlayPage(props.page)
      ? deckSelect('Deck', human.id, format.decks, choose(PRECON_DECK_PARAM))
      : momirTable
        ? h('div', { className: 'mtg-printed-pool-status' }, ...controls, ...extra)
        : facts === null
          ? h(
              'div',
              { className: 'mtg-printed-pool-status' },
              deckSelect('Your deck', yourId, matchupDecks, choose(PRECON_DECK_PARAM)),
              submit === undefined
                ? deckSelect('Across the table', theirId, matchupDecks, choose(PRECON_OPPONENT_PARAM))
                : null,
              ...controls,
            )
          : h(
              'div',
              { className: 'mtg-printed-pool-status' },
              deckSelect('Your deck', yourId, matchupDecks, choose(PRECON_DECK_PARAM)),
              submit === undefined
                ? deckSelect('Opponent deck', theirId, matchupDecks, choose(PRECON_OPPONENT_PARAM))
                : null,
              ...controls,
              ...extra,
            );
  const openDeck = openDeckId === null ? null : (format.decks.find((deck) => deck.id === openDeckId) ?? null);
  if (openDeck !== null) {
    return deckScreen(
      openDeck.name,
      h(PrintedPreconDeckView, { deck: openDeck, printings: printedCards }),
      () => {
        setOpenDeck(null);
      },
      playBand([]),
      undefined,
      commanderTable ? PRECON_BACK_LABEL : CONSTRUCTED_BACK_LABEL,
    );
  }
  if (!printedPlayPage(props.page)) {
    return h(
      'section',
      { style: { overflowWrap: 'anywhere' } },
      h('h1', { className: 'mtg-page-title' }, format.name),
      h(
        'ul',
        { 'aria-label': 'Decks' },
        format.decks.map((deck) => deckFacts(deck, verdicts.get(deck.id)!, commanderTable)),
      ),
      playBand([]),
      viewButton(human),
    );
  }
  if (momirTable) {
    return h(
      'section',
      { style: { overflowWrap: 'anywhere' } },
      props.page === 'commander' ? null : h('h1', { className: 'mtg-page-title' }, format.name),
      momirFormatCopy(format.rules, human).map((line, index) =>
        h('p', { key: index, className: 'mtg-playsection__blurb' }, line),
      ),
      playBand([viewButton(human)]),
      seatedFindings([human, opponent], verdicts),
    );
  }
  if (facts !== null) {
    const shelfActions =
      cards === undefined
        ? undefined
        : h(
            Fragment,
            null,
            h(
              'button',
              { type: 'button', className: 'mtg-btn', onClick: () => setEditing('') },
              `New ${format.id.toUpperCase()} deck`,
            ),
            ...savedDecks.map(({ id, deck }) =>
              h(
                'button',
                { key: id, type: 'button', className: 'mtg-btn', onClick: () => setEditing(id) },
                `Edit ${deck.name}`,
              ),
            ),
            ...listNativeMatches(format.id).map(({ id, requested, decks }) => {
              const nameOf = (deck: NativeConstructedDeckSelection): string =>
                typeof deck === 'string'
                  ? (format.decks.find((entry) => entry.id === deck)?.name ?? deck)
                  : deck.name;
              return h(
                'button',
                {
                  key: `resume-${id}`,
                  type: 'button',
                  className: 'mtg-btn',
                  onClick: () =>
                    props.onSetParams({
                      [PRECON_DECK_PARAM]: requested[0] ?? '',
                      [PRECON_OPPONENT_PARAM]: requested[1] ?? '',
                      [NATIVE_MATCH_PARAM]: id,
                    }),
                },
                `Resume ${nameOf(decks[0])} vs ${nameOf(decks[1])}`,
              );
            }),
          );
    return h(
      'section',
      { style: { overflowWrap: 'anywhere' } },
      h('h1', { className: 'mtg-page-title' }, format.name),
      cards !== undefined && shelf === null && savedRefusal !== unreadableShelf(format.id)
        ? h(
            'div',
            { className: 'mtg-printed-pool-status' },
            h('span', { role: 'alert' }, unreadableShelf(format.id)),
          )
        : null,
      playSection(
        { label: PLAY_DECKS_LABEL, titled: true, boxed: false },
        h(PrintedPreconPicker, {
          decks: format.decks,
          facts,
          setLabel: format.id.toUpperCase(),
          yourDeckId: yourId,
          opponentDeckId: submit === undefined ? theirId : null,
          onChooseYours: choose(PRECON_DECK_PARAM),
          onChooseTheirs: choose(PRECON_OPPONENT_PARAM),
          onOpenDeck: setOpenDeck,
          savedDecks: savedOptions,
          ...(unavailableDeckIds === undefined ? {} : { unavailableDeckIds }),
          ...(shelfActions === undefined ? {} : { shelfActions }),
          children: controls,
        }),
      ),
      seatedFindings([human, opponent], verdicts),
    );
  }
  const findings = seatedFindings(submit === undefined ? [human, opponent] : [human], verdicts);
  return h(CommanderRoster, {
    loaded: props.loaded,
    cards: printedCards,
    human,
    opponent: submit === undefined ? opponent : null,
    inspectedId,
    onInspect: setInspected,
    onSeatYou: choose(PRECON_DECK_PARAM),
    onSeatOpp: choose(PRECON_OPPONENT_PARAM),
    onSwap: () => props.onSetParams({ [PRECON_DECK_PARAM]: opponent.id, [PRECON_OPPONENT_PARAM]: human.id }),
    onOpen: setOpenDeck,
    actions: [lanPlay, playButton],
    status:
      status.some((item) => item !== null) || findings !== null
        ? h('div', { className: 'mtg-roster__status' }, ...status, findings)
        : null,
  });
}
