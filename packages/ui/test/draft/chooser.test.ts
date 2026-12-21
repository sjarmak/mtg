// @vitest-environment jsdom
/**
 * What the Draft tab is before a draft.
 *
 * `mtg-tewc.7`. Opening the tab used to deal pack 1 pick 1 from a seed invented
 * on mount, so there was no state in which a person chose to draft and no way
 * back to the draft they left. These tests hold the three states apart: no
 * draft, a draft this set can reopen, and a stored draft it cannot.
 */
import { createElement as h, useState } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import { runHumanDraft } from '@mtg/draft-export';
import { DraftRoute } from '../../src/routes/DraftRoute';
import type { DraftRouteParams, DraftSetState } from '../../src/routes/DraftRoute';
import {
  DRAFT_CONFIRM_NEW_LABEL,
  DRAFT_NEW_LABEL,
  DRAFT_RESUME_BUTTON_LABEL,
  DRAFT_RESUME_LABEL,
  draftResumeNote,
} from '../../src/routes/draft/DraftChooser';
import { clearDraftSession, readDraftSession, writeDraftSession } from '../../src/routes/draft/draft-session';
import { clearDraftSessionSource, writeDraftSessionSource } from '../../src/routes/play/play-library-model';

afterEach(() => {
  cleanup();
  clearDraftSession();
  clearDraftSessionSource();
});

const SET_FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'setgen',
  'fixtures',
  'sets',
  'tideglass-reach.set.json',
);

function loadSet(): readonly Card[] {
  const raw: unknown = JSON.parse(readFileSync(SET_FIXTURE, 'utf8'));
  const { cards } = raw as { cards: unknown[] };
  return cards.map((card) => parseCard(card));
}

const SET = loadSet();
const READY: DraftSetState = { status: 'ready', cards: SET };
const SEED = 'draft-chooser-test';

/** No `lib: dom` in this workspace, so the one shape this file reaches for is spelled out. */
interface ElementLike {
  readonly querySelector: (selector: string) => ElementLike | null;
}

function packIds(seed: string): readonly string[] {
  return runHumanDraft(SET, { seed }).nextPick?.cards.map((card) => card.id) ?? [];
}

/** The tab as the lab drives it: params live in state and the route writes them. */
function Tab(): ReturnType<typeof h> {
  const [params, setParams] = useState<DraftRouteParams>({});
  return h(DraftRoute, {
    set: READY,
    params,
    onSetParams: (next: Readonly<Record<string, string>>): void => {
      setParams(next as DraftRouteParams);
    },
  });
}

describe('the Draft tab before a draft', () => {
  it('offers only a new draft on the first visit', () => {
    render(h(Tab, {}));
    expect(screen.getByRole('button', { name: DRAFT_NEW_LABEL })).toBeTruthy();
    expect(screen.queryByText(/8 seats/)).toBeNull();
    expect(screen.queryByRole('combobox', { name: DRAFT_RESUME_LABEL })).toBeNull();
  });

  it('deals pack 1 pick 1 when the new draft is asked for', () => {
    render(h(Tab, {}));
    fireEvent.click(screen.getByRole('button', { name: DRAFT_NEW_LABEL }));
    expect(screen.getByRole('group', { name: /Draft pack 1, pick 1/ })).toBeTruthy();
  });

  it('offers the draft the browser is holding, and says where it stopped', () => {
    const opened = packIds(SEED);
    const first = opened[0];
    if (first === undefined) throw new Error('the fixture set cannot fill a pack');
    writeDraftSession(SEED, [first], opened);
    render(h(Tab, {}));
    expect(screen.getByRole('combobox', { name: DRAFT_RESUME_LABEL })).toBeTruthy();
    expect(
      screen.getByText(draftResumeNote(1, opened.length * runHumanDraft(SET, { seed: SEED }).rounds)),
    ).toBeTruthy();
  });

  it('puts the stored draft back on the page, one pick in', () => {
    const opened = packIds(SEED);
    const first = opened[0];
    if (first === undefined) throw new Error('the fixture set cannot fill a pack');
    writeDraftSession(SEED, [first], opened);
    render(h(Tab, {}));
    fireEvent.change(screen.getByRole('combobox', { name: DRAFT_RESUME_LABEL }), {
      target: { value: 'resume' },
    });
    expect(screen.queryByRole('combobox', { name: DRAFT_RESUME_LABEL })).toBeNull();
    expect(screen.getByRole('group', { name: /Draft pack 1, pick 2/ })).toBeTruthy();
  });

  it('offers no saved-run picker or notice for a different set', () => {
    writeDraftSession(SEED, [], ['a card this set does not hold']);
    render(h(Tab, {}));
    expect(screen.queryByText(/another set/i)).toBeNull();
    expect(screen.queryByRole('combobox', { name: DRAFT_RESUME_LABEL })).toBeNull();
    expect(screen.getByRole('button', { name: DRAFT_NEW_LABEL })).toBeTruthy();
  });

  it('forgets the stored draft only after 2-tap confirmation when starting a new one over it', () => {
    writeDraftSession(SEED, [], packIds(SEED));
    render(h(Tab, {}));
    fireEvent.click(screen.getByRole('button', { name: DRAFT_NEW_LABEL }));
    expect(readDraftSession()).not.toBeNull();
    const confirmBtn = screen.getByRole('button', { name: DRAFT_CONFIRM_NEW_LABEL });
    expect(confirmBtn).toBeTruthy();

    // Escape cancels without clearing the saved draft
    const doc = (globalThis as { readonly document?: unknown }).document;
    fireEvent.keyDown(doc as never, { key: 'Escape' });
    expect(readDraftSession()).not.toBeNull();
    expect(screen.getByRole('button', { name: DRAFT_NEW_LABEL })).toBeTruthy();

    // 2-tap confirmation replaces the saved draft
    fireEvent.click(screen.getByRole('button', { name: DRAFT_NEW_LABEL }));
    fireEvent.click(screen.getByRole('button', { name: DRAFT_CONFIRM_NEW_LABEL }));
    expect(readDraftSession()).toBeNull();
    expect(screen.getByRole('group', { name: /Draft pack 1, pick 1/ })).toBeTruthy();
  });

  it('shows a prominent Resume saved draft button even when another set is selected in the picker', () => {
    writeDraftSession('ktk-draft-seed', ['ktk-001', 'ktk-002'], ['ktk-001', 'ktk-002', 'ktk-003']);
    writeDraftSessionSource({ sourceStem: 'ktk', setCode: 'KTK', setName: 'Khans of Tarkir' });
    let captured: Readonly<Record<string, string>> | null = null;
    render(
      h(DraftRoute, {
        set: READY,
        params: {},
        onSetParams: (next) => {
          captured = next;
        },
      }),
    );

    expect(screen.queryByRole('combobox', { name: DRAFT_RESUME_LABEL })).toBeNull();
    const resumeBtn = screen.getByRole('button', { name: DRAFT_RESUME_BUTTON_LABEL });
    fireEvent.click(resumeBtn);
    expect(captured).toMatchObject({
      source: 'ktk',
      seed: 'ktk-draft-seed',
    });
  });

  it('keeps the draft as it is picked, so a reload has something to continue', () => {
    render(h(Tab, {}));
    fireEvent.click(screen.getByRole('button', { name: DRAFT_NEW_LABEL }));
    expect(readDraftSession()).toBeNull();
    const pack = screen.getByRole('group', { name: /Draft pack 1, pick 1/ });
    const first = (pack as unknown as ElementLike).querySelector('button, [role="button"]');
    if (first === null) throw new Error('the pack drew no pickable card');
    fireEvent.click(first as unknown as Element);
    fireEvent.click(screen.getByRole('button', { name: /^Pick / }));
    const stored = readDraftSession();
    if (stored === null) throw new Error('the pick was not kept');
    expect(stored.picks).toHaveLength(1);
    expect(stored.packIds.length).toBeGreaterThan(0);
  });

  it('switches cleanly between Set Draft, Chaos Draft, and Cubes modes', () => {
    render(
      h(DraftRoute, {
        set: READY,
        setRef: { name: 'Return to Ravnica', origin: 'official' },
        setCode: 'RTR',
        params: {},
        chaosOptions: [
          { stem: 'rtr', name: 'Return to Ravnica', code: 'RTR', origin: 'official' },
          { stem: 'ktk', name: 'Khans of Tarkir', code: 'KTK', origin: 'official' },
        ],
        defaultChaosStem: 'rtr',
        onSetParams: () => undefined,
        onSelectCube: () => undefined,
        onExploreCubeCards: () => undefined,
      }),
    );

    const chooser = screen.getByRole('region', { name: 'Draft' }) as unknown as {
      getAttribute(name: string): string | null;
    };
    expect(chooser.getAttribute('data-draft-mode')).toBe('set');
    expect(screen.getByRole('heading', { level: 2, name: 'Return to Ravnica' })).toBeTruthy();
    expect(screen.getByRole('button', { name: DRAFT_NEW_LABEL })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Supreme Draft' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cubes' }));
    expect(chooser.getAttribute('data-draft-mode')).toBe('cubes');
    expect(screen.getByRole('region', { name: 'Popular Cubes' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: DRAFT_NEW_LABEL })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Chaos Draft' }));
    expect(chooser.getAttribute('data-draft-mode')).toBe('chaos');
    expect(screen.queryByRole('region', { name: 'Popular Cubes' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Chaos Draft setup' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Set Draft' }));
    expect(chooser.getAttribute('data-draft-mode')).toBe('set');
    expect(screen.getByRole('button', { name: DRAFT_NEW_LABEL })).toBeTruthy();
  });
});
