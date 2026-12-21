/**
 * The route out of this browser: the deck as text, a file to save it to, and a
 * box to paste one back into.
 *
 * `./saved-decks.ts` keeps a deck for the next time this page is opened *here*.
 * This is the other half — the only way a deck reaches another browser, another
 * machine, or another person — and it makes three decisions.
 *
 * # The text is always on screen, and the file is laid over it
 *
 * `./browser-file.ts` explains what a page-initiated download can claim
 * (that the browser was asked) and why it may quietly do nothing: the built app
 * is a static page opened from `file://` as often as from a server, and a
 * download from that origin is one a browser is entitled to drop without a word.
 * So the box holding the whole deck is the route, and *Save this to a file* is a
 * convenience over it. Nothing is hidden behind the button, and the sentence
 * after a press says the download may not have happened rather than saying
 * "saved".
 *
 * # One box, both directions
 *
 * The same textarea shows the deck on screen and accepts a pasted one. Two boxes
 * would mean deciding which one an opened file lands in, and a person who has
 * just exported a list and wants to change a line before sending it would have
 * to move it across. Until somebody types, the box is a *derived* view of the
 * build — it follows the deck and the name box with no press — and the first
 * keystroke or the first opened file turns it into an edit that stays put. Press
 * *Show the deck on screen* to go back.
 *
 * # Loading hands the build up rather than opening it here
 *
 * A parsed list becomes a `SavedDeck` and goes through `restoreBuild`, which is
 * the same function the saved-deck list uses, so the copy limit, the basics and
 * the refusals are checked once for both routes. The panel does not write to the
 * store: importing a list puts it on screen under its name and leaves saving it
 * to the person, because a file somebody pasted to look at is not yet a deck
 * they have decided to keep.
 */
import { createElement, useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { readClipboardText } from '../../clipboard';
import { pickedFile, saveTextFile } from './browser-file';
import { deckFileName, formatDeckFile, parseDeckFile, resolutionNotes, resolveDeckFile } from './deck-file';
import { newSavedDeckId, restoreBuild, savedBasics, savedEntries } from './saved-decks';
import type { ConstructedBuild } from './build';

export const DECK_FILE_TITLE = 'Move this deck to another browser';

export const DECK_IMPORT_TITLE = 'Import a decklist';

export const DECK_TEXT_LABEL = 'Deck as text';

export const SAVE_FILE_LABEL = 'Save this to a file';

export const OPEN_FILE_LABEL = 'Open a deck file';

export const LOAD_TEXT_LABEL = 'Load this list';

export const PASTE_TEXT_LABEL = 'Paste';

export const RESET_TEXT_LABEL = 'Show the deck on screen';

export const DONE_IMPORT_LABEL = 'View deck';

const DECK_TEXT_PLACEHOLDER = 'Paste a decklist, e.g.\n4 Lightning Bolt\n20 Mountain';

/**
 * Said after a press, and deliberately not the word "saved".
 *
 * `./browser-file.ts` has the argument: the click was dispatched and that is the
 * end of what this code can know. A page opened from the disk may have had the
 * download refused without an error, and the person needs to be told to look
 * rather than to trust.
 */
export const DOWNLOAD_ASKED_NOTE =
  'Asked the browser for a file. If no file appeared, copy the decklist above.';

export const DOWNLOAD_REFUSED_NOTE = 'Downloads unavailable. Copy the decklist above.';

interface PanelMessage {
  readonly text: string;
  readonly tone: 'error' | 'ok';
}

export interface DeckFilePanelProps {
  readonly build: ConstructedBuild;
  /** Whatever the name box holds, so an exported list carries the name on screen. */
  readonly name: string;
  /** Hands an imported list up as a build and the name it arrived under. */
  readonly onImport: (build: ConstructedBuild, name: string) => void;
  /** True when opened from *Import deck* so the box starts blank and ready to paste into. */
  readonly importing?: boolean;
  /** Closes the import panel once the person is done reviewing the loaded list. */
  readonly onDone?: () => void;
}

export function DeckFilePanel(props: DeckFilePanelProps): ReactElement {
  const { build, name, onImport, importing = false, onDone } = props;
  const startEmpty = importing && savedEntries(build).length === 0 && savedBasics(build) === null;
  /** Null while the box is following the build; a string once somebody edited it (or blank on import). */
  const [edited, setEdited] = useState<string | null>(() => (startEmpty ? '' : null));
  const [message, setMessage] = useState<PanelMessage | null>(null);
  const [imported, setImported] = useState(false);

  const shown = edited ?? formatDeckFile(name, savedEntries(build), savedBasics(build));
  const heading = importing ? DECK_IMPORT_TITLE : DECK_FILE_TITLE;

  const save = useCallback((): void => {
    const asked = saveTextFile(deckFileName(name), shown);
    setMessage({ text: asked ? DOWNLOAD_ASKED_NOTE : DOWNLOAD_REFUSED_NOTE, tone: asked ? 'ok' : 'error' });
  }, [name, shown]);

  const paste = useCallback((): void => {
    void readClipboardText().then((text) => {
      if (text === null || text.trim() === '') {
        setMessage({
          text: 'Clipboard paste is unavailable here. Tap the box above and paste your decklist.',
          tone: 'error',
        });
        return;
      }
      setEdited(text);
      setImported(false);
      setMessage({ text: `Pasted from clipboard. Press ${LOAD_TEXT_LABEL} to build it here.`, tone: 'ok' });
    });
  }, []);

  const open = useCallback((files: unknown): void => {
    const file = pickedFile(files);
    if (file === null) return;
    file.text().then(
      (text: string): void => {
        setEdited(text);
        setImported(false);
        setMessage({ text: `Read “${file.name}”. Press ${LOAD_TEXT_LABEL} to build it here.`, tone: 'ok' });
      },
      (): void => {
        setMessage({
          text: `This browser could not read “${file.name}”. Open it in a text editor and paste it in.`,
          tone: 'error',
        });
      },
    );
  }, []);

  const load = useCallback((): void => {
    const parsed = parseDeckFile(shown);
    if (!parsed.ok) {
      setMessage({ text: parsed.message, tone: 'error' });
      setImported(false);
      return;
    }
    const resolved = resolveDeckFile(
      build.pool,
      parsed.document,
      newSavedDeckId(Date.now(), Math.random()),
      new Date().toISOString(),
    );
    if (!resolved.ok) {
      setMessage({ text: resolved.message, tone: 'error' });
      setImported(false);
      return;
    }
    const restored = restoreBuild(build.pool, resolved.deck);
    if (!restored.ok) {
      setMessage({ text: restored.message, tone: 'error' });
      setImported(false);
      return;
    }
    onImport(restored.build, resolved.deck.name);
    setEdited(null);
    setImported(true);
    const notes = resolutionNotes(resolved.renamed, resolved.byName, parsed.document.sideboardCount ?? 0);
    setMessage({
      text: [`Built “${resolved.deck.name}” from the list. It is not saved yet.`, ...notes].join(' '),
      tone: 'ok',
    });
  }, [build.pool, onImport, shown]);

  const showReset = edited !== null && (!startEmpty || edited !== '');

  return createElement(
    'div',
    { className: 'mtg-panel' },
    createElement(
      'div',
      { className: 'mtg-panel__head' },
      createElement('span', { className: 'mtg-panel__title' }, heading),
    ),
    createElement(
      'div',
      { className: 'mtg-panel__body' },
      createElement('label', { className: 'mtg-fact__label', htmlFor: 'mtg-deck-text' }, DECK_TEXT_LABEL),
      createElement('textarea', {
        id: 'mtg-deck-text',
        className: 'mtg-decklist',
        rows: importing ? 8 : 12,
        spellCheck: false,
        placeholder: DECK_TEXT_PLACEHOLDER,
        value: shown,
        onChange: (event: { readonly target: { readonly value: string } }): void => {
          setEdited(event.target.value);
          setImported(false);
        },
        // Focusing selects the whole list only while showing the exported deck,
        // so tapping back into a pasted list on touch/desktop never wipes the selection.
        onFocus: (event: { readonly target: { readonly select?: () => void } }): void => {
          if (edited === null) event.target.select?.();
        },
      }),
      createElement(
        'div',
        { className: 'mtg-toolbar', role: 'group', 'aria-label': heading },
        createElement(
          'button',
          { type: 'button', className: 'mtg-btn', 'data-variant': 'primary', onClick: load },
          LOAD_TEXT_LABEL,
        ),
        importing
          ? createElement(
              'button',
              { type: 'button', className: 'mtg-btn', onClick: paste },
              PASTE_TEXT_LABEL,
            )
          : null,
        imported && onDone !== undefined
          ? createElement(
              'button',
              { type: 'button', className: 'mtg-btn', onClick: onDone },
              DONE_IMPORT_LABEL,
            )
          : null,
        createElement('button', { type: 'button', className: 'mtg-btn', onClick: save }, SAVE_FILE_LABEL),
        showReset
          ? createElement(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                onClick: (): void => {
                  setEdited(null);
                  setMessage(null);
                  setImported(false);
                },
              },
              RESET_TEXT_LABEL,
            )
          : null,
        createElement('label', { className: 'mtg-fact__label', htmlFor: 'mtg-deck-file' }, OPEN_FILE_LABEL),
        createElement('input', {
          id: 'mtg-deck-file',
          type: 'file',
          accept: '.txt,text/plain',
          className: 'mtg-input',
          onChange: (event: { readonly target: { readonly files?: unknown } }): void => {
            open(event.target.files);
          },
        }),
      ),
      message === null
        ? null
        : createElement(
            'p',
            {
              className: 'mtg-saved-decks__note',
              role: message.tone === 'error' ? 'alert' : 'status',
              'data-tone': message.tone === 'ok' ? 'positive' : 'negative',
            },
            message.text,
          ),
    ),
  );
}
