// @vitest-environment jsdom
/**
 * Unit tests for Chaos Draft, Supreme Draft (18×2), and Pack Wars (30-card 1-tap
 * Mini-Master) UI flows and seeded session start.
 */
import { createElement as h, useState } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { PackCollation } from '@mtg/deckbuild';
import type { Card } from '@mtg/dsl';
import { BASIC_LAND_TYPES, parseCard } from '@mtg/dsl';
import { DraftRoute } from '../../src/routes/DraftRoute';
import type {
  ChaosSetOption,
  DraftRouteParams,
  DraftSetState,
  LoadedChaosSet,
} from '../../src/routes/DraftRoute';
import {
  DRAFT_CHAOS_LABEL,
  DRAFT_CHAOS_RANDOM_LABEL,
  DRAFT_CHAOS_START_LABEL,
  DRAFT_SUPREME_LABEL,
} from '../../src/routes/draft/DraftChooser';
import { PlayRoute } from '../../src/routes/PlayRoute';
import { dealPackWarsGame } from '../../src/routes/play/deal';
import { PACK_WARS_BACK_LABEL, PACK_WARS_REMATCH_LABEL } from '../../src/routes/play/PackWarsGame';
import { PLAY_PACK_WARS_LABEL, PLAY_SEALED_LABEL } from '../../src/routes/play/SealedChooser';
import { clearDraftSession } from '../../src/routes/draft/draft-session';
import { clearSealedSession } from '../../src/routes/play/sealed-session';

afterEach(() => {
  cleanup();
  clearDraftSession();
  clearSealedSession();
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

const BASE_SET: readonly Card[] = (
  JSON.parse(readFileSync(SET_FIXTURE, 'utf8')) as { readonly cards: readonly unknown[] }
).cards.map((card) => parseCard(card));

function cloneSet(code: string, prefix: string): readonly Card[] {
  return BASE_SET.map((card) => ({
    ...card,
    id: `${prefix}-${card.id}`,
    name: `${code} ${card.name}`,
    set: { ...card.set, code },
  }));
}

function makeCollation(cards: readonly Card[], packSize: number): PackCollation {
  const weights: Record<string, number> = {};
  for (const card of cards.slice(0, 20)) weights[card.id] = 1;
  return {
    sheets: [{ name: 'main', balanceColors: false, weights }],
    boosters: [{ weight: 1, contents: { main: packSize } }],
  };
}

interface ElementLike {
  readonly querySelector: (selector: string) => ElementLike | null;
  readonly getAttribute: (name: string) => string | null;
  readonly textContent: string | null;
}

function ChaosTab(props: {
  readonly options: readonly ChaosSetOption[];
  readonly loaded: readonly LoadedChaosSet[];
  readonly initial?: DraftRouteParams;
}): ReturnType<typeof h> {
  const [params, setParams] = useState<DraftRouteParams>(props.initial ?? {});
  const ready: DraftSetState = { status: 'ready', cards: BASE_SET };
  const firstStem = props.options[0]?.stem;
  return h(DraftRoute, {
    set: ready,
    params,
    chaosOptions: props.options,
    ...(firstStem === undefined ? {} : { defaultChaosStem: firstStem }),
    chaosSets: { status: 'ready', sets: props.loaded },
    onSetParams: (next: Readonly<Record<string, string>>): void => {
      setParams((current) => {
        const merged: Record<string, string> = { ...(current as Record<string, string>), ...next };
        for (const [k, v] of Object.entries(merged)) {
          if (v === '') delete merged[k];
        }
        return merged as DraftRouteParams;
      });
    },
  });
}

describe('Chaos Draft UI', () => {
  const alphaCards = cloneSet('ALP', 'alpha');
  const betaCards = cloneSet('BET', 'beta');
  const gammaCards = cloneSet('GAM', 'gamma');
  const options: readonly ChaosSetOption[] = [
    { stem: 'alpha', name: 'Alpha Realm', code: 'ALP', origin: 'custom' },
    { stem: 'beta', name: 'Beta Wastes', code: 'BET', origin: 'official' },
    { stem: 'gamma', name: 'Gamma Spire', code: 'GAM', origin: 'official' },
  ];
  const loaded: readonly LoadedChaosSet[] = [
    { stem: 'alpha', name: 'Alpha Realm', cards: alphaCards, collation: makeCollation(alphaCards, 4) },
    { stem: 'beta', name: 'Beta Wastes', cards: betaCards, collation: makeCollation(betaCards, 4) },
    { stem: 'gamma', name: 'Gamma Spire', cards: gammaCards, collation: makeCollation(gammaCards, 4) },
  ];

  it('lets players pick Pack 1 / Pack 2 / Pack 3 sets and deals authentic per-pack collated cards', () => {
    render(h(ChaosTab, { options, loaded }));

    // Chaos pack selectors are hidden until toggled so the lobby stays uncluttered.
    expect(screen.queryByRole('combobox', { name: 'Pack 1 set' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: DRAFT_CHAOS_LABEL }));

    const pack1 = screen.getByRole('combobox', { name: 'Pack 1 set' });
    const pack2 = screen.getByRole('combobox', { name: 'Pack 2 set' });
    const pack3 = screen.getByRole('combobox', { name: 'Pack 3 set' });

    fireEvent.change(pack1, { target: { value: 'beta' } });
    fireEvent.change(pack2, { target: { value: 'gamma' } });
    fireEvent.change(pack3, { target: { value: 'alpha' } });

    fireEvent.click(screen.getByRole('button', { name: DRAFT_CHAOS_START_LABEL }));

    expect(screen.getByText('Chaos · Beta Wastes')).toBeTruthy();
    const pack = screen.getByRole('group', { name: /Draft pack 1, pick 1/ }) as unknown as ElementLike;
    expect(pack.textContent ?? '').toContain('BET ');
  });

  it('launches immediately on 1-tap Random Chaos', () => {
    render(h(ChaosTab, { options, loaded }));
    fireEvent.click(screen.getByRole('button', { name: DRAFT_CHAOS_LABEL }));
    fireEvent.click(screen.getByRole('button', { name: DRAFT_CHAOS_RANDOM_LABEL }));

    expect(screen.getByRole('group', { name: /Draft pack 1, pick 1/ })).toBeTruthy();
    expect(screen.getByText(/^Chaos · /)).toBeTruthy();
  });
});

describe('Supreme Draft UI (18×2 solo flow)', () => {
  function SupremeTab(props: { readonly initial?: DraftRouteParams }): ReturnType<typeof h> {
    const [params, setParams] = useState<DraftRouteParams>(props.initial ?? {});
    return h(DraftRoute, {
      set: { status: 'ready', cards: BASE_SET },
      params,
      onSetParams: (next: Readonly<Record<string, string>>): void => {
        setParams((current) => {
          const merged: Record<string, string> = { ...(current as Record<string, string>), ...next };
          for (const [k, v] of Object.entries(merged)) {
            if (v === '') delete merged[k];
          }
          return merged as DraftRouteParams;
        });
      },
    });
  }

  it('completes an 18×2 solo draft with zero bot waiting and enters play vs Strong Bot', () => {
    render(h(SupremeTab, {}));
    fireEvent.click(screen.getByRole('button', { name: DRAFT_SUPREME_LABEL }));

    expect(screen.getByText('Pack 1/18 · Pick 1/2')).toBeTruthy();
    expect(screen.getByText(/Supreme · pick 2, discard rest/)).toBeTruthy();

    for (let pick = 0; pick < 36; pick += 1) {
      const round = Math.floor(pick / 2) + 1;
      const withinPack = (pick % 2) + 1;
      expect(screen.getByText(`Pack ${String(round)}/18 · Pick ${String(withinPack)}/2`)).toBeTruthy();
      const pack = screen.getByRole('group', { name: /Draft pack/i }) as unknown as ElementLike;
      const choice = pack.querySelector('button');
      if (choice === null)
        throw new Error(`Supreme pack ${String(round)} pick ${String(withinPack)} missing card`);
      fireEvent.click(choice as never);
      fireEvent.click(screen.getByRole('button', { name: /^Pick .+/ }));
    }

    expect(screen.getByText(/Supreme Draft finished · 36 picks \(18×2\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a build' }));
    let play = screen.getByRole('button', { name: 'Play drafted deck' }) as unknown as ElementLike;
    for (let guard = 0; guard < 36 && play.getAttribute('disabled') !== null; guard += 1) {
      const sideboard = screen.getByRole('group', { name: 'Drafted pool' }) as unknown as ElementLike;
      const choice = sideboard.querySelector('button');
      if (choice === null) throw new Error('the Supreme Draft pool ran out before the deck became legal');
      fireEvent.click(choice as never);
      fireEvent.click(screen.getByRole('button', { name: 'Add selected' }));
      play = screen.getByRole('button', { name: 'Play drafted deck' }) as unknown as ElementLike;
    }
    expect(play.getAttribute('disabled')).toBeNull();
    fireEvent.click(play as never);

    expect(screen.getByRole('button', { name: 'Side panel' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to draft deckbuilding' })).toBeTruthy();
  }, 15_000);
});

describe('Pack Wars (Mini-Master) UI and seeded session start', () => {
  it('deals a deterministic 30-card Pack Wars session vs Strong Bot by default', () => {
    const first = dealPackWarsGame(BASE_SET, { seed: 'packwars-session/v1' });
    const repeat = dealPackWarsGame(BASE_SET, { seed: 'packwars-session/v1' });

    expect(first.config.botPolicy).toBe('strong');
    expect(first.config.botThinks).toBe(true);
    expect(first.playerBooster).toHaveLength(15);
    expect(first.opponentBooster).toHaveLength(15);
    expect(first.config.setup.decks[0].cards).toHaveLength(30);
    expect(first.config.setup.decks[1].cards).toHaveLength(30);
    expect(first.config.setup.decks[0].cards.map((c) => c.id)).toEqual(
      repeat.config.setup.decks[0].cards.map((c) => c.id),
    );
    for (const landType of BASIC_LAND_TYPES) {
      expect(
        first.config.setup.decks[0].cards.filter((c) => c.kind === 'land' && c.basicLandType === landType),
      ).toHaveLength(3);
    }
  });

  it('starts a seeded Pack Wars game vs Strong Bot in one tap from Sealed and supports rematch/back', () => {
    render(
      h(PlayRoute, {
        sub: 'sealed',
        set: { status: 'ready', cards: BASE_SET },
        seed: 'packwars-ui/v1',
        setName: 'Tideglass Reach',
        setKind: 'Custom set',
      }),
    );

    const setup = within(screen.getByRole('region', { name: PLAY_SEALED_LABEL }));
    const packWarsButton = setup.getByRole('button', { name: PLAY_PACK_WARS_LABEL });
    fireEvent.click(packWarsButton);

    // Launches straight into a live kernel table (zero deckbuilder screen, zero lobby header).
    expect(screen.queryByRole('heading', { name: 'Tideglass Reach' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Side panel' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Game' }));
    expect(screen.getByRole('button', { name: PACK_WARS_REMATCH_LABEL })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: PACK_WARS_BACK_LABEL }));
    expect(screen.getByRole('region', { name: PLAY_SEALED_LABEL })).toBeTruthy();
  });
});
