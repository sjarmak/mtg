// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { canonicalJson, CardSchema, EXAMPLE_CARDS } from '@mtg/dsl';
import { botSeat, createSession, replaySession, stateFingerprint } from '@mtg/kernel';
import { strongBot } from '@mtg/sim/strong';
import { hashSource } from '../../src/app/router';
import { LabApp } from '../../src/dev/LabApp';
import { sha256Text } from '../../src/routes/analysis/calibration-read';
import { PlayLibrary, PLAY_LIBRARY_CLASSIC_SHELF } from '../../src/routes/play/PlayLibrary';
import { getMatchupBriefing } from '../../src/routes/play/play-library-briefings';
import { buildPlayLibraryCatalog } from '../../src/routes/play/play-library-catalog';
import type { PlayLibraryDeviceSnapshot } from '../../src/routes/play/play-library-model';
import {
  CLASSIC_LIMITED_BUNDLE,
  CLASSIC_LIMITED_COHORT_PREFIX,
  CLASSIC_LIMITED_DECK_SIZE,
  CLASSIC_LIMITED_ENTRY_PREFIX,
  CLASSIC_LIMITED_EVENT_SPECS,
  CLASSIC_LIMITED_LAND_COUNT,
  CLASSIC_LIMITED_SPELL_COUNT,
  ClassicLimitedBundleSchema,
  dealLimitedShowcaseMatch,
  isClassicLimitedCohortId,
  isClassicLimitedEventEntry,
  matchesClassicFormatFilter,
  resolveClassicLimitedDeckList,
} from '../../src/routes/play/classic-limited-events';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  const source = hashSource();
  if (source !== null) source.location.hash = '#/play';
});

function makeSnapshot(stagedSetIds: readonly string[]): PlayLibraryDeviceSnapshot {
  return {
    stagedSets: stagedSetIds.map((id) => ({
      stem: id,
      name: id.toUpperCase(),
      code: id.toUpperCase(),
      what: 'Full set',
      origin: 'official' as const,
      cardCount: 250,
      reduced: false,
      setUrl: `sets/${id}.json`,
      nativeLimitedModes: ['draft', 'sealed'],
    })),
    printedFormats: [],
    compiledMomir: null,
    compiledBattleBox: null,
    compiledHistoricalDecks: null,
    commanderTable: null,
    hasLegacyCube: false,
    nativeOnly: true,
    lanAvailable: false,
    qualifiedConstructedFormats: new Set<string>(),
  };
}

describe('Classic Limited GP / Pro Tour Showcase bundle verification & kernel play', () => {
  it('validates every 40-card Limited showcase matchup, card schema, digest, and staged set membership', async () => {
    expect(ClassicLimitedBundleSchema.safeParse(CLASSIC_LIMITED_BUNDLE).success).toBe(true);

    const digest = await sha256Text(canonicalJson(CLASSIC_LIMITED_BUNDLE.cards));
    expect(CLASSIC_LIMITED_BUNDLE.contentCode).toBe(`classic-limited-${digest}`);

    // At least 10 featured Limited event matchups including Top 5 + Core Set favorites + KLD-AER + DOM
    expect(CLASSIC_LIMITED_BUNDLE.events.length).toBeGreaterThanOrEqual(10);
    const coveredSets = new Set(CLASSIC_LIMITED_BUNDLE.events.map((event) => event.setId));
    for (const requiredSet of [
      'rtr',
      'isd',
      'akh-hou',
      'ktk',
      'roe',
      'ori',
      'm13',
      'm11',
      'kld-aer',
      'dom',
    ]) {
      expect(coveredSets.has(requiredSet)).toBe(true);
    }

    const bundleCardsByName = new Map(CLASSIC_LIMITED_BUNDLE.cards.map((card) => [card.name, card]));
    for (const card of CLASSIC_LIMITED_BUNDLE.cards) {
      expect(CardSchema.safeParse(card).success).toBe(true);
      expect(CLASSIC_LIMITED_BUNDLE.art[card.id]).toMatch(/^https:\/\/cards\.scryfall\.io\/art_crop\//u);
    }

    const printedSetNames = new Map<string, Set<string>>();
    const basicLands = new Set(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']);
    const loadSetNames = (setId: string): ReadonlySet<string> => {
      const cached = printedSetNames.get(setId);
      if (cached !== undefined) return cached;
      const setDir = resolve(process.cwd(), `packages/data/data/${setId}`);
      const catalogFiles = readdirSync(setDir).filter((file) => file.endsWith('-printed-catalog-v1.json'));
      const names = new Set<string>(basicLands);
      for (const file of catalogFiles) {
        const parsed = JSON.parse(readFileSync(resolve(setDir, file), 'utf8')) as {
          readonly cards: readonly {
            readonly name: string;
            readonly faces?: readonly { readonly name: string }[];
          }[];
        };
        for (const card of parsed.cards) {
          names.add(card.name);
          const front = card.faces?.[0]?.name;
          if (front !== undefined) names.add(front);
        }
      }
      printedSetNames.set(setId, names);
      return names;
    };

    for (const spec of CLASSIC_LIMITED_EVENT_SPECS) {
      if (spec.decks === undefined) continue;
      const setCardNames = loadSetNames(spec.setId);
      const bundleEvent = CLASSIC_LIMITED_BUNDLE.events.find((event) => event.id === spec.id);
      expect(bundleEvent, `Expected staged showcase event for "${spec.id}"`).toBeDefined();

      for (const deckSpec of spec.decks) {
        const totalCards = deckSpec.slots.reduce((sum, slot) => sum + slot.count, 0);
        const totalLands = deckSpec.slots
          .filter((slot) => slot.category === 'Land')
          .reduce((sum, slot) => sum + slot.count, 0);
        const totalSpells = deckSpec.slots
          .filter((slot) => slot.category !== 'Land')
          .reduce((sum, slot) => sum + slot.count, 0);

        expect(totalCards).toBe(CLASSIC_LIMITED_DECK_SIZE);
        expect(totalLands).toBe(CLASSIC_LIMITED_LAND_COUNT);
        expect(totalSpells).toBe(CLASSIC_LIMITED_SPELL_COUNT);

        const bundleDeck = bundleEvent!.decks.find((deck) => deck.id === deckSpec.id);
        expect(bundleDeck).toBeDefined();
        expect(bundleDeck!.slots.length).toBe(deckSpec.slots.length);

        for (const slot of bundleDeck!.slots) {
          expect(setCardNames.has(slot.name)).toBe(true);
          expect(bundleCardsByName.has(slot.name)).toBe(true);
        }
      }
    }
  });

  it('resolves exact 40-card DeckLists, deals playable kernel games via dealLimitedShowcaseMatch, and includes offline briefings', () => {
    for (const event of CLASSIC_LIMITED_BUNDLE.events) {
      const cohortId = `${CLASSIC_LIMITED_COHORT_PREFIX}${event.id}`;
      expect(isClassicLimitedCohortId(cohortId)).toBe(true);

      const [deckA, deckB] = event.decks;
      const resolvedA = resolveClassicLimitedDeckList(cohortId, deckA.id);
      const resolvedB = resolveClassicLimitedDeckList(cohortId, deckB.id);
      expect(resolvedA.list.cards).toHaveLength(CLASSIC_LIMITED_DECK_SIZE);
      expect(resolvedB.list.cards).toHaveLength(CLASSIC_LIMITED_DECK_SIZE);

      const dealt = dealLimitedShowcaseMatch(cohortId, deckA.id, deckB.id, {
        seed: `classic-limited-test-${event.id}`,
        opponent: 'strong',
      });
      expect(dealt.config.setup.decks[0].cards).toHaveLength(CLASSIC_LIMITED_DECK_SIZE);
      expect(dealt.config.setup.decks[1].cards).toHaveLength(CLASSIC_LIMITED_DECK_SIZE);

      const botSetup = {
        ...dealt.config.setup,
        maximumTurns: 4,
      };
      const seats = [
        botSeat(strongBot(deckA.name, { ownDeck: resolvedA.list.cards, opponentPool: resolvedB.list.cards })),
        botSeat(strongBot(deckB.name, { ownDeck: resolvedB.list.cards, opponentPool: resolvedA.list.cards })),
      ] as const;
      const session = createSession(botSetup, seats);
      const replayed = replaySession(botSetup, seats, session.choices);
      expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(session.state));

      const briefing = getMatchupBriefing(`${CLASSIC_LIMITED_ENTRY_PREFIX}${event.id}`);
      expect(briefing).not.toBeNull();
      expect(briefing!.decks[0].keyCards.length).toBeGreaterThanOrEqual(3);
      expect(briefing!.decks[1].keyCards.length).toBeGreaterThanOrEqual(3);
    }
  }, 60_000);
});

describe('Play a Classic Limited GP/PT filtering, favorite-set ordering, and grouping controls', () => {
  it('orders Limited GP/PT events by favorite hierarchy and labels curated matchups honestly', () => {
    const allSets = CLASSIC_LIMITED_EVENT_SPECS.map((spec) => spec.setId);
    const catalog = buildPlayLibraryCatalog(makeSnapshot(allSets));
    const limitedClassics = catalog.filter(
      (entry) => isClassicLimitedEventEntry(entry) && matchesClassicFormatFilter(entry, 'Limited GP/PT'),
    );

    expect(limitedClassics.length).toBe(CLASSIC_LIMITED_EVENT_SPECS.length);
    // Top 5 favorite sets lead in exact rank 1-5 order, followed by Core Set favorites ORI, M13, M11, then KLD-AER & DOM
    expect(limitedClassics.slice(0, 10).map((entry) => entry.id)).toEqual([
      'classic-limited:pt-rtr-2012',
      'classic-limited:pt-isd-2011',
      'classic-limited:pt-akh-2017',
      'classic-limited:pt-ktk-2014',
      'classic-limited:gp-roe-2010',
      'classic-limited:pt-ori-2015',
      'classic-limited:gp-m13-2012',
      'classic-limited:gp-m11-2010',
      'classic-limited:pt-kld-2016',
      'classic-limited:pt-dom-2018',
    ]);

    const rtrShowcase = limitedClassics[0]!;
    expect(rtrShowcase.provenance.pairingKind).toBe('app-curated');
    expect(rtrShowcase.provenance.pairingBadge).toBe('Curated Event Draft Matchup');
    expect(rtrShowcase.provenance.rulesNote).toMatch(/Pro Tour Return to Ravnica/i);
    expect(rtrShowcase.provenance.rulesNote).toMatch(/40-card Draft showcase/i);
  });

  it('supports Classic format sub-pills, By Tournament / By Sets Covered / By Year grouping, and Draft/Sealed/Showcase launches', () => {
    const onLaunch = vi.fn();
    const snapshot = makeSnapshot([
      'rtr',
      'isd',
      'ktk',
      'roe',
      'ori',
      'm13',
      'm11',
      'akh-hou',
      'kld-aer',
      'dom',
    ]);
    render(h(PlayLibrary, { snapshot, onLaunch }));

    // Enter Classics category
    const categories = screen.getByRole('group', { name: 'Categories' });
    fireEvent.click(within(categories).getByRole('button', { name: 'Classics' }));

    // Format sub-pills & Group-by controls appear
    const formatGroup = screen.getByRole('group', { name: 'Classic formats' });
    const groupByControl = screen.getByRole('group', { name: 'Group classics by' });
    expect(within(formatGroup).getByRole('button', { name: 'All Classics' })).toBeTruthy();
    expect(within(formatGroup).getByRole('button', { name: 'Standard' })).toBeTruthy();
    expect(within(formatGroup).getByRole('button', { name: 'Modern' })).toBeTruthy();
    expect(within(formatGroup).getByRole('button', { name: 'Limited GP/PT' })).toBeTruthy();
    expect(within(groupByControl).getByRole('button', { name: 'By Era' })).toBeTruthy();
    expect(within(groupByControl).getByRole('button', { name: 'By Tournament' })).toBeTruthy();
    expect(within(groupByControl).getByRole('button', { name: 'By Sets Covered' })).toBeTruthy();
    expect(within(groupByControl).getByRole('button', { name: 'By Year' })).toBeTruthy();

    // Filter to Limited GP/PT
    fireEvent.click(within(formatGroup).getByRole('button', { name: 'Limited GP/PT' }));
    const classicShelf = screen.getByRole('region', { name: PLAY_LIBRARY_CLASSIC_SHELF });
    const rtrCard = within(classicShelf).getByRole('article', {
      name: /Pro Tour Return to Ravnica \(2012\) featured setup/i,
    });
    expect(within(rtrCard).getByText('Curated Event Draft Matchup')).toBeTruthy();
    expect(within(rtrCard).getByText('Azorius Skies')).toBeTruthy();
    expect(within(rtrCard).getByText('Rakdos Unleash')).toBeTruthy();

    // Launch 40-Card Showcase Match (with Swap sides), Start Draft, and Start Sealed
    fireEvent.click(within(rtrCard).getByRole('button', { name: 'Swap sides' }));
    fireEvent.click(within(rtrCard).getByRole('button', { name: 'Play as Rakdos Unleash' }));
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'historical-match',
        cohortId: 'limited-event:pt-rtr-2012',
        deckId: 'rtr-rakdos-unleash',
        opponentDeckId: 'rtr-azorius-skies',
      }),
      'bot',
    );

    fireEvent.click(
      within(rtrCard).getByRole('button', { name: 'Start Draft — Pro Tour Return to Ravnica (2012)' }),
    );
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'draft', sourceStem: 'rtr' }),
      'bot',
    );

    fireEvent.click(
      within(rtrCard).getByRole('button', { name: 'Start Sealed — Pro Tour Return to Ravnica (2012)' }),
    );
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'sealed', sourceStem: 'rtr' }),
      'bot',
    );

    // Group By Tournament
    fireEvent.click(within(groupByControl).getByRole('button', { name: 'By Tournament' }));
    expect(
      within(classicShelf).getByRole('region', { name: 'Pro Tour Return to Ravnica (2012)' }),
    ).toBeTruthy();
    expect(within(classicShelf).getByRole('region', { name: 'Pro Tour Innistrad (2011)' })).toBeTruthy();

    // Group By Sets Covered
    fireEvent.click(within(groupByControl).getByRole('button', { name: 'By Sets Covered' }));
    expect(within(classicShelf).getByRole('region', { name: 'RTR · Return to Ravnica' })).toBeTruthy();
    expect(
      within(classicShelf).getByRole('region', { name: 'AKH + HOU · Amonkhet / Hour of Devastation' }),
    ).toBeTruthy();

    // Group By Year
    fireEvent.click(within(groupByControl).getByRole('button', { name: 'By Year' }));
    expect(within(classicShelf).getByRole('region', { name: '2010' })).toBeTruthy();
    expect(within(classicShelf).getByRole('region', { name: '2012' })).toBeTruthy();
    expect(within(classicShelf).getByRole('region', { name: '2017' })).toBeTruthy();
    expect(within(classicShelf).getByRole('region', { name: '2018' })).toBeTruthy();

    // Open detail sheet and confirm 30-Second Matchup Briefing and 40-card decklists appear
    const rtrCardInYear = within(classicShelf).getByRole('article', {
      name: /Pro Tour Return to Ravnica \(2012\) featured setup/i,
    });
    fireEvent.click(
      within(rtrCardInYear).getByRole('button', { name: 'Inspect Pro Tour Return to Ravnica (2012)' }),
    );
    const dialog = screen.getByRole('dialog', { name: /Pro Tour Return to Ravnica \(2012\) details/i });
    expect(within(dialog).getByText('30-Second Matchup Briefing')).toBeTruthy();
    expect(within(dialog).getAllByText('40 cards').length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByRole('button', { name: 'Play as Azorius Skies' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Play as Rakdos Unleash' })).toBeTruthy();
  });

  it('launches a 40-card Classic Limited Showcase Match cleanly from LabApp into LiveGame', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        headers: { get: () => 'text/html' },
      })),
    );
    render(h(LabApp, { cards: EXAMPLE_CARDS }));

    const categories = await screen.findByRole('group', { name: 'Categories' });
    fireEvent.click(within(categories).getByRole('button', { name: 'Classics' }));
    const formatGroup = screen.getByRole('group', { name: 'Classic formats' });
    fireEvent.click(within(formatGroup).getByRole('button', { name: 'Limited GP/PT' }));

    const rtrCard = await screen.findByRole('article', {
      name: /Pro Tour Return to Ravnica \(2012\) featured setup/i,
    });
    fireEvent.click(within(rtrCard).getByRole('button', { name: 'Play as Azorius Skies' }));

    await waitFor(() => {
      expect(hashSource()?.location.hash).toContain('#/play/constructed');
      expect(hashSource()?.location.hash).toContain('source=historical%3Alimited-event%3Apt-rtr-2012');
    });
    expect(await screen.findByRole('button', { name: 'Back to Play Library' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Keep/i }).length).toBeGreaterThan(0);
  });
});
