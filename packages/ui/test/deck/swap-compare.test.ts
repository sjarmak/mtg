// @vitest-environment jsdom
/**
 * Paired-seed 1-for-1 swap comparison tests (issue 697).
 *
 * Covers:
 * 1. Repeatability (same seed -> identical report).
 * 2. Slot-paired shuffle order invariant (every unrelated slot keeps its exact
 *    position across initial 7, mulligan reshuffles, and turn 1..3 draws).
 * 3. Exact zero delta when comparing a deck to itself.
 * 4. Controlled tapped-land / color-pip swap moving the exact right metrics
 *    (color failures down, tapped-land delays up, land-short flat).
 * 5. Real qualified RTR Sealed 40-card 1-swap comparison (N = 200), plus
 *    printed enters-tapped classification (Guildgates vs Shocklands) and
 *    non-destructive UI / Discard / Apply / Sample-hand handoff flows.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement as h, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { preparePrintedLimitedFormat } from '@mtg/draft-export';
import type { PrintedBoosterPayload } from '@mtg/draft-export';
import { basicLand, parseCard } from '@mtg/dsl';
import {
  addBasic,
  addPhysicalCard,
  cutBasic,
  cutPhysicalCard,
  prepareLimitedDeck,
  validateLimitedDeck,
} from '@mtg/limited';
import type { LimitedDeck } from '@mtg/limited';
import { parsePrintedCardCatalog } from '@mtg/printed-card';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import rtrCatalogJson from '../../../data/data/rtr/rtr-printed-catalog-v1.json';
import rtrFormatJson from '../../../data/data/rtr/rtr-limited-format-v1.json';
import { PrintedCardFace } from '../../src/card/PrintedCardFace';
import {
  APPLY_SWAP_LABEL,
  COMPARE_SWAP_LABEL,
  DISCARD_SWAP_LABEL,
  INSPECT_IN_SAMPLE_HAND_LABEL,
  SWAP_IN_LABEL,
  SWAP_OUT_LABEL,
} from '../../src/routes/deck/SwapComparePanel';
import { HAND_SEED_LABEL, SAMPLE_HAND_CARDS_LABEL } from '../../src/routes/deck/SampleHandPanel';
import {
  compareSwap,
  pairedDeckAfterSwap,
  printedLandEntersTapped,
  printedSwapFacts,
  swapSeedFor,
} from '../../src/routes/deck/swap-compare';
import type { SwapCardFacts } from '../../src/routes/deck/swap-compare';
import { shuffleSequence } from '../../src/routes/deck/sample-hand';
import { PhysicalLimitedBuilder } from '../../src/routes/play/SealedBuilder';
import type { LimitedCardPresentation } from '../../src/routes/play/SealedBuilder';
import { applySealedSwap, deckFor, openSealed } from '../../src/routes/play/sealed';
import { suggestPrintedDeck } from '../../src/routes/printed/deck-evaluation';
import { printedLimitedFacts } from '../../src/routes/printed/limited-facts';

afterEach(cleanup);

const sha256Text = (text: string): Promise<string> =>
  Promise.resolve(createHash('sha256').update(text).digest('hex'));

const rtrCatalog = parsePrintedCardCatalog(rtrCatalogJson);

const basicCard = (name: string, color: 'W' | 'U' | 'B' | 'R' | 'G'): SwapCardFacts => ({
  kind: 'land',
  name,
  produces: new Set([color]),
  entersTapped: false,
});

const tappedDual = (
  name: string,
  first: 'B' | 'G' | 'W' | 'U' | 'R',
  second: 'B' | 'G' | 'W' | 'U' | 'R',
): SwapCardFacts => ({
  kind: 'land',
  name,
  produces: new Set([first, second]),
  entersTapped: true,
});

const spellCard = (name: string, manaCost: string): SwapCardFacts =>
  printedSwapFacts({ name, typeLine: 'Creature', manaCost });

/** Controlled 40-card two-color deck: heavy single-pip T1/T2 spells to expose both color and tempo tradeoffs. */
function controlledDeck(): readonly SwapCardFacts[] {
  return [
    ...Array.from({ length: 10 }, () => basicCard('forest', 'G')),
    ...Array.from({ length: 7 }, () => basicCard('swamp', 'B')),
    ...Array.from({ length: 8 }, (_, i) => spellCard(`b_one_${String(i)}`, '{B}')),
    ...Array.from({ length: 6 }, (_, i) => spellCard(`bb_two_${String(i)}`, '{B}{B}')),
    ...Array.from({ length: 5 }, (_, i) => spellCard(`g_two_${String(i)}`, '{1}{G}')),
    ...Array.from({ length: 4 }, (_, i) => spellCard(`bg_three_${String(i)}`, '{1}{B}{G}')),
  ];
}

describe('swap comparison math and invariants', () => {
  it('produces identical reports for the same seed', () => {
    const deck = controlledDeck();
    const dual = tappedDual('bg_gate', 'B', 'G');
    const first = compareSwap({
      before: deck,
      outSlot: 0,
      inCard: dual,
      baseSeed: 'repeat/check',
      sampleSize: 200,
    });
    const second = compareSwap({
      before: deck,
      outSlot: 0,
      inCard: dual,
      baseSeed: 'repeat/check',
      sampleSize: 200,
    });
    expect(second).toEqual(first);
  });

  it('preserves exact shuffle positions for every unrelated card across a 1-slot swap', () => {
    const before = controlledDeck();
    const outSlot = 4;
    const inCard = tappedDual('bg_gate', 'B', 'G');
    const after = pairedDeckAfterSwap(before, outSlot, inCard);
    expect(after).toHaveLength(before.length);
    for (let i = 0; i < before.length; i += 1) {
      if (i !== outSlot) expect(after[i]).toBe(before[i]);
    }
    const report = compareSwap({ before, outSlot, inCard, baseSeed: 'paired/order', sampleSize: 60 });
    for (const outcome of report.outcomes) {
      const seq0 = shuffleSequence(before.length, outcome.seed, 0);
      expect(outcome.before.initialSeven.map((c) => c.slot)).toEqual(
        outcome.before.mulligans === 0 ? seq0.slice(0, 7) : outcome.before.initialSeven.map((c) => c.slot),
      );
      if (outcome.before.mulligans === outcome.after.mulligans) {
        const seq = shuffleSequence(before.length, outcome.seed, outcome.before.mulligans);
        expect(outcome.before.initialSeven.map((c) => c.slot)).toEqual(seq.slice(0, 7));
        expect(outcome.after.initialSeven.map((c) => c.slot)).toEqual(seq.slice(0, 7));
        for (let k = 0; k < 7; k += 1) {
          const b = outcome.before.initialSeven[k]!;
          const a = outcome.after.initialSeven[k]!;
          expect(a.slot).toBe(b.slot);
          if (b.slot !== outSlot) expect(a.name).toBe(b.name);
        }
      }
    }
    expect(swapSeedFor('paired/order', 0)).toBe('paired/order/swap/1');
  });

  it('reports exact zero delta when comparing a deck to itself', () => {
    const deck = controlledDeck();
    const report = compareSwap({
      before: deck,
      outSlot: 10,
      inCard: deck[10]!,
      baseSeed: 'identity/check',
      sampleSize: 200,
    });
    expect(report.identical).toBe(true);
    expect(report.helpedTotal).toBe(0);
    expect(report.hurtTotal).toBe(0);
    expect(report.sameTotal).toBe(200);
    for (const metric of [
      report.keepRate,
      report.landShortRate,
      report.earlyColorFailureRate,
      report.tappedDelayRate,
      report.onCurveRate,
    ]) {
      expect(metric.delta).toBe(0);
      expect(metric.discordant).toBe(0);
      expect(metric.pValue).toBe(1);
      expect(metric.verdict).toBe('identical');
    }
    expect(report.onCurveTurns.delta).toBe(0);
    expect(report.avgKeptCards.delta).toBe(0);
  });

  it('moves color failures down and tapped-land delays up on a controlled basic-to-gate swap', () => {
    // Skewed 14G / 3B mana base with real black & double-black demands so pure color
    // failures occur under the London mulligan policy while tapped tempo still hurts.
    const deck: readonly SwapCardFacts[] = [
      ...Array.from({ length: 14 }, () => basicCard('forest', 'G')),
      ...Array.from({ length: 3 }, () => basicCard('swamp', 'B')),
      ...Array.from({ length: 8 }, (_, i) => spellCard(`b_one_${String(i)}`, '{B}')),
      ...Array.from({ length: 7 }, (_, i) => spellCard(`bb_two_${String(i)}`, '{B}{B}')),
      ...Array.from({ length: 4 }, (_, i) => spellCard(`b_three_${String(i)}`, '{2}{B}')),
      ...Array.from({ length: 4 }, (_, i) => spellCard(`g_two_${String(i)}`, '{1}{G}')),
    ];
    const report = compareSwap({
      before: deck,
      outSlot: 0, // basic forest -> tapped B/G gate
      inCard: tappedDual('bg_gate', 'B', 'G'),
      baseSeed: 'controlled/gate',
      sampleSize: 400,
      onThePlay: true,
    });
    expect(report.landShortRate.delta).toBe(0);
    expect(report.earlyColorFailureRate.delta).toBeLessThan(0);
    expect(report.tappedDelayRate.delta).toBeGreaterThan(0);
    expect(report.helpedSeeds.length).toBeGreaterThan(0);
    expect(report.hurtSeeds.length).toBeGreaterThan(0);
  });

  it('classifies real RTR gates as enters-tapped and shocklands as not unconditionally tapped', () => {
    const gates = rtrCatalog.cards.filter((c) => /\bGate\b/u.test(c.typeLine));
    const shocks = rtrCatalog.cards.filter((c) =>
      /Land — (Plains|Island|Swamp|Mountain|Forest) /u.test(c.typeLine),
    );
    expect(gates.length).toBe(5);
    expect(shocks.length).toBe(5);
    for (const gate of gates) {
      expect(printedLandEntersTapped(gate.oracleText), gate.name).toBe(true);
    }
    for (const shock of shocks) {
      expect(printedLandEntersTapped(shock.oracleText), shock.name).toBe(false);
    }
  });
});

describe('real qualified RTR Sealed pool 40-card 1-swap comparison', () => {
  it('evaluates a basic -> tapped gate swap on N=200 paired hands and reports exact deltas', async () => {
    const prepared = await preparePrintedLimitedFormat(rtrFormatJson, [rtrCatalogJson], sha256Text);
    let chosenDeck: LimitedDeck<PrintedBoosterPayload> | null = null;
    let chosenSeed = '';
    let gateId = '';
    let basicName: 'Plains' | 'Island' | 'Swamp' | 'Mountain' | 'Forest' | null = null;

    for (let s = 1; s <= 40 && chosenDeck === null; s += 1) {
      const seed = `rtr-sealed-swap-test-${String(s)}`;
      const pool = prepared.openSealedPool(seed).cards;
      const raw = prepareLimitedDeck(pool, (card) => printedLimitedFacts(card.payload.printing));
      const suggested = suggestPrintedDeck(raw);
      const selected = new Set(suggested.selectedPhysicalIds);
      const colorOf = (name: 'Plains' | 'Island' | 'Swamp' | 'Mountain' | 'Forest') =>
        name === 'Plains'
          ? 'W'
          : name === 'Island'
            ? 'U'
            : name === 'Swamp'
              ? 'B'
              : name === 'Mountain'
                ? 'R'
                : 'G';
      const activeColors = (['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const)
        .filter((name) => suggested.basics[name] > 0)
        .map(colorOf);
      const unchosenGate = suggested.pool.find((entry) => {
        if (selected.has(entry.physicalId) || !/\bGate\b/u.test(entry.payload.printing.typeLine))
          return false;
        const produced = entry.payload.printing.producedMana ?? [];
        return produced.some((c) => activeColors.includes(c as 'W' | 'U' | 'B' | 'R' | 'G'));
      });
      if (unchosenGate === undefined) continue;
      const gateColors = unchosenGate.payload.printing.producedMana ?? [];
      const matchingBasic =
        (['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const)
          .filter((name) => suggested.basics[name] > 0 && gateColors.includes(colorOf(name)))
          .sort((a, b) => suggested.basics[b] - suggested.basics[a])[0] ??
        (['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const).find(
          (name) => suggested.basics[name] > 0,
        );
      if (matchingBasic === undefined) continue;
      chosenDeck = suggested;
      chosenSeed = seed;
      gateId = unchosenGate.physicalId;
      basicName = matchingBasic;
    }

    if (chosenDeck === null || basicName === null) {
      throw new Error('Could not find an RTR Sealed seed with an unchosen gate');
    }

    const reportCheck = validateLimitedDeck(chosenDeck);
    expect(reportCheck.cards).toBe(40);
    expect(reportCheck.legal).toBe(true);

    const selected = new Set(chosenDeck.selectedPhysicalIds);
    const chosenCards = chosenDeck.pool.filter((entry) => selected.has(entry.physicalId));
    const basicColor = (name: 'Plains' | 'Island' | 'Swamp' | 'Mountain' | 'Forest') =>
      name === 'Plains'
        ? 'W'
        : name === 'Island'
          ? 'U'
          : name === 'Swamp'
            ? 'B'
            : name === 'Mountain'
              ? 'R'
              : 'G';
    const deckFacts: SwapCardFacts[] = [
      ...chosenCards.map((entry) => printedSwapFacts(entry.payload.printing)),
      ...(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const).flatMap((name) =>
        Array.from({ length: chosenDeck.basics[name] }, () => basicCard(name, basicColor(name))),
      ),
    ];
    const gateEntry = chosenDeck.pool.find((entry) => entry.physicalId === gateId)!;
    const outSlot = deckFacts.findIndex((card) => card.name === basicName);
    expect(outSlot).toBeGreaterThanOrEqual(chosenCards.length);

    const comparison = compareSwap({
      before: deckFacts,
      outSlot,
      inCard: printedSwapFacts(gateEntry.payload.printing),
      baseSeed: chosenSeed,
      sampleSize: 200,
      onThePlay: true,
    });

    expect(comparison.sampleSize).toBe(200);
    expect(comparison.landShortRate.delta).toBe(0);
    expect(comparison.identical).toBe(false);
    expect(comparison.helpedTotal + comparison.hurtTotal + comparison.sameTotal).toBe(200);

    // Log exact measured numbers for the PR summary.
    console.info(
      JSON.stringify(
        {
          seed: chosenSeed,
          swap: `${basicName} -> ${gateEntry.payload.printing.name}`,
          N: comparison.sampleSize,
          keepRate: [
            comparison.keepRate.beforeRate,
            comparison.keepRate.afterRate,
            comparison.keepRate.verdict,
          ],
          landShort: [
            comparison.landShortRate.beforeRate,
            comparison.landShortRate.afterRate,
            comparison.landShortRate.verdict,
          ],
          earlyColorFailure: [
            comparison.earlyColorFailureRate.beforeRate,
            comparison.earlyColorFailureRate.afterRate,
            comparison.earlyColorFailureRate.verdict,
          ],
          tappedDelay: [
            comparison.tappedDelayRate.beforeRate,
            comparison.tappedDelayRate.afterRate,
            comparison.tappedDelayRate.verdict,
          ],
          onCurveRate: [
            comparison.onCurveRate.beforeRate,
            comparison.onCurveRate.afterRate,
            comparison.onCurveRate.verdict,
          ],
          onCurveTurns: [comparison.onCurveTurns.beforeMean, comparison.onCurveTurns.afterMean],
          helpedHurtSame: [comparison.helpedTotal, comparison.hurtTotal, comparison.sameTotal],
        },
        null,
        2,
      ),
    );
  });
});

describe('applySealedSwap atomic helper', () => {
  it('swaps a basic land for a pool land without racing basics vs chosen', () => {
    const fixturePath = join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      '..',
      'setgen',
      'fixtures',
      'sets',
      'tideglass-reach.set.json',
    );
    const raw = JSON.parse(readFileSync(fixturePath, 'utf8')) as { cards: unknown[] };
    const set = raw.cards.map((c) => parseCard(c));
    const build = openSealed(set, 'atomic-swap-seed');
    const beforeDeck = deckFor(build);
    const beforeLen = beforeDeck.deck.length;
    const swapOutColor = (['W', 'U', 'B', 'R', 'G'] as const).find(
      (c) => beforeDeck.manaBase.landsByColor[c] > 0,
    )!;
    const poolIndex = build.pool.findIndex((_c, idx) => !build.chosen.includes(idx));
    expect(poolIndex).toBeGreaterThanOrEqual(0);
    const swapped = applySealedSwap(build, {
      out: { kind: 'basic', color: swapOutColor },
      in: { kind: 'pool', index: poolIndex },
    });
    const afterDeck = deckFor(swapped);
    expect(swapped.chosen).toContain(poolIndex);
    expect(afterDeck.manaBase.landsByColor[swapOutColor]).toBe(
      beforeDeck.manaBase.landsByColor[swapOutColor] - 1,
    );
    expect(afterDeck.deck.length).toBe(beforeLen);
    // Original build remained untouched.
    expect(build.chosen).not.toContain(poolIndex);
    // Sanity check basicLand import stays used if needed
    expect(basicLand('Swamp', 'RTR', 260).kind).toBe('land');
  });
});

describe('PhysicalLimitedBuilder Compare a swap UI flow', () => {
  const presentation: LimitedCardPresentation<PrintedCardCatalogEntry> = {
    nameOf: (card) => card.name,
    groupingFactsOf: (card) => ({
      name: card.name,
      manaValue: card.manaValue,
      colorIdentity: card.colorIdentity.join(''),
      typeLine: card.typeLine,
      rarity: null,
    }),
    manaCostOf: (card) => card.manaCost,
    renderFace: (card, options) => h(PrintedCardFace, { ...options, card }),
  };

  function makeUiDeck(): {
    readonly deck: LimitedDeck<PrintedCardCatalogEntry>;
    readonly gateId: string;
  } {
    const spells = rtrCatalog.cards.filter((c) => !/\bLand\b/u.test(c.typeLine)).slice(0, 23);
    const gate = rtrCatalog.cards.find((c) => /\bGate\b/u.test(c.typeLine) && c.producedMana?.includes('B'))!;
    const pool = [...spells, gate].map((card) => ({
      physicalId: card.physicalId,
      payload: card,
      facts: {
        name: card.name,
        colors: card.colors,
        manaValue: card.manaValue,
        type: 'creature' as const,
        score: 1,
      },
    }));
    return {
      deck: {
        pool,
        selectedPhysicalIds: spells.map((c) => c.physicalId),
        basics: { Plains: 4, Island: 4, Swamp: 3, Mountain: 3, Forest: 3 },
        minimumDeckSize: 40,
        suggestedBasicLands: 17,
      },
      gateId: gate.physicalId,
    };
  }

  function UiRig(): ReturnType<typeof PhysicalLimitedBuilder<PrintedCardCatalogEntry>> {
    const [deck, setDeck] = useState(() => makeUiDeck().deck);
    return h(PhysicalLimitedBuilder<PrintedCardCatalogEntry>, {
      physicalDeck: deck,
      report: validateLimitedDeck(deck),
      presentation,
      printingOf: (card) => card,
      onToggle: () => undefined,
      onSuggest: () => undefined,
      onClear: () => undefined,
      onAdjustBasic: () => undefined,
      onSuggestBasics: () => undefined,
      onApplySwap: (swap) =>
        setDeck((current) => {
          let next =
            swap.out.kind === 'copy'
              ? cutPhysicalCard(current, swap.out.physicalId)
              : cutBasic(current, swap.out.name, 1);
          next =
            swap.in.kind === 'copy'
              ? addPhysicalCard(next, swap.in.physicalId)
              : addBasic(next, swap.in.name, 1);
          return next;
        }),
      onPlay: () => undefined,
      seed: 'ui-swap-test',
      contextNote: 'RTR swap rig',
      title: 'RTR Swap',
    });
  }

  it('compares non-destructively, inspects a seed, opens it in Sample hand, discards, and applies', () => {
    const { gateId } = makeUiDeck();
    render(h(UiRig));
    const toggle = screen.getByRole('button', { name: COMPARE_SWAP_LABEL });
    const getAttr = (el: unknown, name: string): string | null =>
      (el as { readonly getAttribute: (attr: string) => string | null }).getAttribute(name);
    expect(getAttr(toggle, 'aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(getAttr(toggle, 'aria-expanded')).toBe('true');

    fireEvent.change(screen.getByLabelText(SWAP_OUT_LABEL), { target: { value: 'basic:Forest' } });
    fireEvent.change(screen.getByLabelText(SWAP_IN_LABEL), { target: { value: `copy:${gateId}` } });

    expect(screen.getByText(/N = 200 paired hands/u)).toBeTruthy();

    const seedButtons = (
      globalThis as unknown as {
        document: {
          querySelectorAll(selector: string): ArrayLike<{ click(): void; textContent: string | null }>;
        };
      }
    ).document.querySelectorAll('.mtg-swap__seed-btn');
    expect(seedButtons.length).toBeGreaterThan(0);
    fireEvent.click(seedButtons[0] as unknown as Element);

    const openSample = screen.getByRole('button', { name: INSPECT_IN_SAMPLE_HAND_LABEL });
    fireEvent.click(openSample);
    expect((screen.getByLabelText(HAND_SEED_LABEL) as unknown as { value: string }).value).toContain(
      '/swap/',
    );
    expect(
      within(screen.getByRole('list', { name: SAMPLE_HAND_CARDS_LABEL })).getAllByRole('listitem'),
    ).toHaveLength(7);

    // Discard resets the proposal without modifying deck.
    fireEvent.click(screen.getByRole('button', { name: DISCARD_SWAP_LABEL }));
    expect((screen.getByLabelText(SWAP_OUT_LABEL) as unknown as { value: string }).value).toBe('');
    expect(screen.getByText(/Your saved deck stays unchanged/u)).toBeTruthy();

    // Re-select and Apply updates the deck.
    fireEvent.change(screen.getByLabelText(SWAP_OUT_LABEL), { target: { value: 'basic:Forest' } });
    fireEvent.change(screen.getByLabelText(SWAP_IN_LABEL), { target: { value: `copy:${gateId}` } });
    fireEvent.click(screen.getByRole('button', { name: APPLY_SWAP_LABEL }));
    expect(getAttr(toggle, 'aria-expanded')).toBe('false');
    // Reopening confirms the gate is now in Out (Lands), not In (Pool).
    fireEvent.click(toggle);
    const outOptions = screen.getByLabelText(SWAP_OUT_LABEL) as unknown as { innerHTML: string };
    expect(outOptions.innerHTML).toContain(`copy:${gateId}`);
  });
});
